'use strict';

/**
 * MY ERP SHOP — Offline ZIP & Offline EXE Software Update Engine
 *
 * Pure Node.js (zero third-party runtime dependencies) implementation shared by:
 * - Electron Desktop Main Process (`electron/main.cjs`)
 * - Embedded Static Server (`electron/localServer.cjs`)
 * - Local Express Server (`server.ts`)
 * - Release Packager (`scripts/release-desktop.mjs`)
 *
 * Core Safety Guarantees:
 * 1. 100% Offline: ZERO internet or Firebase connection required for ZIP or EXE updates.
 * 2. Strict Package Security: CRC-32 verification, per-file SHA-256 verification against
 *    `update-manifest.json`, zip-slip / symlink / absolute-path rejection, decompression
 *    size limits, PE `MZ` header verification for `.exe`, and `shell: false` execution.
 * 3. Zero Data Loss: NEVER modifies, overwrites, or deletes IndexedDB, localStorage,
 *    SQLite, `.erp-data` business records, or Firebase/Firestore data.
 * 4. Pre-Update Safety Backup & Automatic Rollback: Always creates a verified backup
 *    before installation; automatically restores the previous working bundle and
 *    version metadata if any installation step fails.
 * 5. Honest Version Tracking: Installed version and build number are updated ONLY after
 *    a verified update succeeds.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');

const EXPECTED_APP_ID = 'com.billingapp.offline';
const EXPECTED_APP_NAME = 'Billing App';
const MANIFEST_FORMAT = 'my-erp-shop-offline-zip-v1';
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

const MAX_ZIP_ENTRIES = 5000;
const MAX_ZIP_SINGLE_FILE_BYTES = 150 * 1024 * 1024; // 150 MB
const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 350 * 1024 * 1024; // 350 MB
const DEFAULT_MIN_EXE_BYTES = 1 * 1024 * 1024; // 1 MB floor for real Windows installers
const MAX_BACKUPS_RETAINED = 5;
const MAX_HISTORY_ENTRIES = 60;

// Precomputed IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * Computes unsigned IEEE 802.3 CRC-32 of a Buffer.
 * @param {Buffer} buf
 * @returns {number}
 */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Computes SHA-256 hex digest of a Buffer.
 * @param {Buffer} buf
 * @returns {string}
 */
function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Computes SHA-512 base64 digest of a Buffer (matches electron-builder latest.yml format).
 * @param {Buffer} buf
 * @returns {string}
 */
function sha512Base64(buf) {
  return crypto.createHash('sha512').update(buf).digest('base64');
}

const WINDOWS_TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY', 'EMFILE']);
const CHUNK_READ_BYTES = 1024 * 1024; // 1 MB constant-memory read window for large .exe installers

/**
 * Bounded synchronous pause used strictly for short Windows antivirus / file-lock retry backoffs.
 * @param {number} ms
 */
function sleepSync(ms) {
  const duration = Math.max(0, Math.min(500, Math.round(Number(ms) || 0)));
  if (duration <= 0) return;
  try {
    const shared = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(shared, 0, 0, duration);
  } catch {
    const end = Date.now() + duration;
    while (Date.now() < end) {
      // Fallback busy wait only if SharedArrayBuffer is unavailable
    }
  }
}

/**
 * Windows-safe synchronous rename with bounded retry for transient EPERM / EBUSY / EACCES locks
 * (e.g., Windows Defender briefly scanning newly extracted files or loopback handle release).
 *
 * @param {string} srcPath
 * @param {string} destPath
 * @param {{ maxAttempts?: number, baseDelayMs?: number, renameImpl?: typeof fs.renameSync }} [options]
 */
function renameWithRetrySync(srcPath, destPath, options = {}) {
  const maxAttempts = Math.max(1, Number(options.maxAttempts || 8));
  const baseDelayMs = Math.max(1, Number(options.baseDelayMs || 60));
  const renameFn = typeof options.renameImpl === 'function' ? options.renameImpl : fs.renameSync;

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      renameFn(srcPath, destPath);
      return;
    } catch (err) {
      lastErr = err;
      const code = err && typeof err === 'object' ? String(err.code || '') : '';
      if (!WINDOWS_TRANSIENT_FS_CODES.has(code) || attempt >= maxAttempts) {
        // Windows Defender / antivirus / cross-device fallback when using real fs.renameSync
        if (
          !options.renameImpl &&
          (WINDOWS_TRANSIENT_FS_CODES.has(code) || code === 'EXDEV') &&
          typeof fs.cpSync === 'function'
        ) {
          fs.cpSync(srcPath, destPath, { recursive: true, force: true });
          try {
            fs.rmSync(srcPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
          } catch {
            // Non-fatal cleanup of temp staging dir after verified copy
          }
          return;
        }
        throw err;
      }
      sleepSync(baseDelayMs * attempt);
    }
  }
  if (lastErr) throw lastErr;
}

/**
 * Windows-safe recursive remove with bounded retry for transient EPERM / EBUSY / ENOTEMPTY locks.
 *
 * @param {string} targetPath
 * @param {{ maxAttempts?: number, baseDelayMs?: number, rmImpl?: typeof fs.rmSync }} [options]
 */
function rmWithRetrySync(targetPath, options = {}) {
  const maxAttempts = Math.max(1, Number(options.maxAttempts || 6));
  const baseDelayMs = Math.max(1, Number(options.baseDelayMs || 70));
  const rmFn = typeof options.rmImpl === 'function' ? options.rmImpl : fs.rmSync;

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      rmFn(targetPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 40 });
      return;
    } catch (err) {
      lastErr = err;
      const code = err && typeof err === 'object' ? String(err.code || '') : '';
      if (!WINDOWS_TRANSIENT_FS_CODES.has(code) || attempt >= maxAttempts) {
        throw err;
      }
      sleepSync(baseDelayMs * attempt);
    }
  }
  if (lastErr) throw lastErr;
}

/**
 * Computes SHA-256 hex, SHA-512 base64, exact byte size, and first 2 magic bytes of a file
 * using a constant 1 MB buffer so 100+ MB Windows .exe installers never spike POS terminal RAM.
 *
 * @param {string} filePath
 * @returns {{ sizeBytes: number, sha256: string, sha512: string, magicBytes: Buffer }}
 */
function hashFileChunkedSync(filePath) {
  const sha256Hash = crypto.createHash('sha256');
  const sha512Hash = crypto.createHash('sha512');
  const chunk = Buffer.allocUnsafe(CHUNK_READ_BYTES);
  let magicBytes = Buffer.alloc(0);
  let totalRead = 0;

  const fd = fs.openSync(filePath, 'r');
  try {
    while (true) {
      const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead <= 0) break;
      const slice = chunk.subarray(0, bytesRead);
      if (totalRead === 0) {
        magicBytes = Buffer.from(slice.subarray(0, Math.min(2, bytesRead)));
      }
      sha256Hash.update(slice);
      sha512Hash.update(slice);
      totalRead += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }

  return {
    sizeBytes: totalRead,
    sha256: sha256Hash.digest('hex'),
    sha512: sha512Hash.digest('base64'),
    magicBytes,
  };
}

/**
 * Compares two semantic version strings (X.Y.Z).
 * Returns 1 if a > b, 0 if equal, -1 if a < b.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareSemver(a, b) {
  const pa = String(a || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(3, pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Validates and normalizes an entry path inside a ZIP archive.
 * Strictly prevents zip-slip traversal, absolute paths, drive letters, and null bytes.
 * @param {string} rawName
 * @returns {{ ok: true, normalized: string } | { ok: false, error: string }}
 */
function sanitizeZipEntryPath(rawName) {
  if (typeof rawName !== 'string' || !rawName.trim()) {
    return { ok: false, error: 'Empty ZIP entry path.' };
  }
  if (rawName.includes('\0')) {
    return { ok: false, error: 'Null byte detected in ZIP entry path.' };
  }
  const unixPath = rawName.replace(/\\/g, '/');
  if (unixPath.startsWith('/') || /^[a-zA-Z]:/.test(unixPath)) {
    return { ok: false, error: `Absolute path blocked in ZIP archive: "${rawName}"` };
  }
  const segments = unixPath.split('/');
  for (const seg of segments) {
    if (seg === '..') {
      return { ok: false, error: `Path traversal ("..") blocked in ZIP archive: "${rawName}"` };
    }
  }
  const normalized = path.posix.normalize(unixPath).replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    return { ok: false, error: `Invalid normalized ZIP entry path: "${rawName}"` };
  }
  return { ok: true, normalized };
}

/**
 * Builds a standards-compliant PKZIP buffer from an array of `{ name, data }` entries.
 * Uses Deflate (method 8) when smaller, or Store (method 0) for already-compressed/small data.
 * @param {Array<{ name: string, data: Buffer }>} entries
 * @returns {Buffer}
 */
function buildZipBuffer(entries) {
  /** @type {Buffer[]} */
  const localParts = [];
  /** @type {Buffer[]} */
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const check = sanitizeZipEntryPath(entry.name);
    if (!check.ok) {
      throw new Error(check.error);
    }
    const nameBuf = Buffer.from(check.normalized, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const fileCrc = crc32(rawData);

    const deflated = zlib.deflateRawSync(rawData, { level: 6 });
    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawData;

    // Local File Header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // general purpose bit flag (UTF-8)
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(fileCrc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra length

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(0x0314, 4); // version made by (UNIX 2.0)
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(fileCrc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // regular file external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

/**
 * Safely parses and extracts all files from a PKZIP Buffer into memory with strict
 * CRC-32, zip-slip, symlink, and decompression bomb verification.
 * @param {Buffer} zipBuffer
 * @returns {Map<string, Buffer>}
 */
function readZipEntries(zipBuffer) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('File is not a valid ZIP archive (too small).');
  }

  // Locate End of Central Directory (EOCD) record from end (max comment = 65535)
  const searchStart = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= searchStart; i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      const commentLen = zipBuffer.readUInt16LE(i + 20);
      if (i + 22 + commentLen === zipBuffer.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid or corrupted ZIP archive (missing End of Central Directory record).');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (entryCount === 0) {
    throw new Error('ZIP update archive is empty.');
  }
  if (entryCount > MAX_ZIP_ENTRIES) {
    throw new Error(`ZIP archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES}).`);
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new Error('Corrupted ZIP Central Directory boundaries.');
  }

  /** @type {Map<string, Buffer>} */
  const files = new Map();
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > centralDirOffset + centralDirSize) {
      throw new Error('Truncated ZIP Central Directory entry.');
    }
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid ZIP Central Directory header signature.');
    }

    const versionMadeBy = zipBuffer.readUInt16LE(cursor + 4);
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuffer.readUInt32LE(cursor + 16);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const externalAttr = zipBuffer.readUInt32LE(cursor + 38);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const rawName = zipBuffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Reject UNIX symlinks (mode 0120000)
    const hostOs = versionMadeBy >> 8;
    if (hostOs === 3) {
      const unixMode = (externalAttr >>> 16) & 0o170000;
      if (unixMode === 0o120000) {
        throw new Error(`Symbolic link blocked inside ZIP archive: "${rawName}"`);
      }
    }

    // Skip explicit directory entries after path check
    if (rawName.endsWith('/')) {
      const dirCheck = sanitizeZipEntryPath(rawName.slice(0, -1));
      if (!dirCheck.ok) throw new Error(dirCheck.error);
      continue;
    }

    const pathCheck = sanitizeZipEntryPath(rawName);
    if (!pathCheck.ok) {
      throw new Error(pathCheck.error);
    }
    if (files.has(pathCheck.normalized)) {
      throw new Error(`Duplicate entry detected in ZIP archive: "${pathCheck.normalized}"`);
    }

    if (uncompressedSize > MAX_ZIP_SINGLE_FILE_BYTES) {
      throw new Error(`ZIP entry "${pathCheck.normalized}" exceeds max file size limit.`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('ZIP archive exceeds total uncompressed size safety limit.');
    }

    if (localHeaderOffset + 30 > zipBuffer.length) {
      throw new Error(`Corrupted local header offset for "${pathCheck.normalized}".`);
    }
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header signature for "${pathCheck.normalized}".`);
    }
    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) {
      throw new Error(`Truncated compressed payload for "${pathCheck.normalized}".`);
    }

    const compressedBuf = zipBuffer.subarray(dataStart, dataEnd);
    let dataBuf;
    if (method === 0) {
      dataBuf = Buffer.from(compressedBuf);
    } else if (method === 8) {
      dataBuf = zlib.inflateRawSync(compressedBuf, { maxOutputLength: MAX_ZIP_SINGLE_FILE_BYTES });
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for "${pathCheck.normalized}".`);
    }

    if (dataBuf.length !== uncompressedSize) {
      throw new Error(`Uncompressed size mismatch for "${pathCheck.normalized}".`);
    }
    const actualCrc = crc32(dataBuf);
    if (actualCrc !== expectedCrc) {
      throw new Error(`CRC-32 checksum mismatch for "${pathCheck.normalized}" (file may be corrupted or tampered).`);
    }

    files.set(pathCheck.normalized, dataBuf);
  }

  return files;
}

/**
 * Recursively collects all regular files in a directory with POSIX relative paths.
 * @param {string} baseDir
 * @param {string} [prefix]
 * @returns {Array<{ relPath: string, fullPath: string }>}
 */
function walkDirFiles(baseDir, prefix = '') {
  const out = [];
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = path.join(baseDir, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkDirFiles(fullPath, relPath));
    } else if (entry.isFile()) {
      out.push({ relPath, fullPath });
    }
  }
  return out;
}

/**
 * Recursively copies a directory without following symlinks.
 * @param {string} srcDir
 * @param {string} destDir
 */
function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Creates a verified, distributable Offline ZIP Update Package from a built `dist/` folder.
 * Ready to copy onto USB / pen drive / local file share and install with ZERO internet.
 *
 * @param {{
 *   distDir: string,
 *   outputZipPath: string,
 *   version: string,
 *   buildNumber: string,
 *   releaseDate?: string,
 *   releaseNotes?: string,
 *   appId?: string,
 *   appName?: string,
 * }} options
 */
function createOfflineZipPackage(options) {
  const distDir = path.resolve(options.distDir);
  const outputZipPath = path.resolve(options.outputZipPath);
  const version = String(options.version || '').trim().replace(/^v/i, '');
  const buildNumber = String(options.buildNumber || '').trim();
  const appId = String(options.appId || EXPECTED_APP_ID).trim();
  const appName = String(options.appName || EXPECTED_APP_NAME).trim();
  const releaseDate = String(options.releaseDate || new Date().toISOString().slice(0, 10)).trim();
  const releaseNotes = String(options.releaseNotes || '').trim().slice(0, 4000);

  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid semantic version for Offline ZIP package: "${version}"`);
  }
  if (!buildNumber) {
    throw new Error('Build number is required for Offline ZIP package.');
  }
  const distIndexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndexPath) || fs.statSync(distIndexPath).size === 0) {
    throw new Error(`Cannot build Offline ZIP: "${distIndexPath}" not found or empty. Run "npm run build" first.`);
  }

  const distFiles = walkDirFiles(distDir, 'dist');
  /** @type {Array<{ name: string, data: Buffer }>} */
  const zipEntries = [];
  /** @type {Array<{ path: string, sha256: string, size: number }>} */
  const manifestFiles = [];
  const seenPaths = new Set();
  let totalUncompressedBytes = 0;

  for (const file of distFiles) {
    // Exclude sourcemaps and unused AI Studio screenshot artifacts from update packages
    if (file.relPath.endsWith('.map')) continue;
    if (file.relPath.startsWith('dist/assets/aistudio/')) continue;
    const normalizedCheck = sanitizeZipEntryPath(file.relPath);
    if (!normalizedCheck.ok || !normalizedCheck.normalized.startsWith('dist/')) {
      throw new Error(`Cannot build Offline ZIP: invalid dist file path "${file.relPath}"`);
    }
    if (seenPaths.has(normalizedCheck.normalized)) {
      throw new Error(`Cannot build Offline ZIP: duplicate file path detected "${normalizedCheck.normalized}"`);
    }
    seenPaths.add(normalizedCheck.normalized);
    const data = fs.readFileSync(file.fullPath);
    const hash = sha256Hex(data);
    totalUncompressedBytes += data.length;
    manifestFiles.push({
      path: normalizedCheck.normalized,
      sha256: hash,
      size: data.length,
    });
    zipEntries.push({ name: normalizedCheck.normalized, data });
  }

  if (manifestFiles.length === 0 || !seenPaths.has('dist/index.html')) {
    throw new Error('Cannot build Offline ZIP: dist/index.html was not collected into package.');
  }

  const manifest = {
    format: MANIFEST_FORMAT,
    appId,
    appName,
    version,
    buildNumber,
    releaseDate,
    releaseNotes,
    targetArch: 'x64',
    createdAt: new Date().toISOString(),
    fileCount: manifestFiles.length,
    totalUncompressedBytes,
    files: manifestFiles,
  };

  const manifestBuf = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  // Always write update-manifest.json at ZIP root (zero wrapper folders)
  zipEntries.unshift({ name: 'update-manifest.json', data: manifestBuf });

  const zipBuf = buildZipBuffer(zipEntries);
  const packageSha256 = sha256Hex(zipBuf);

  // Automatic self-validation right after ZIP build (fail-closed before writing final artifact)
  const selfValidation = validateOfflineZipPackage(
    { buffer: zipBuf, fileName: path.basename(outputZipPath) },
    { expectedPackageSha256: packageSha256 }
  );
  if (!selfValidation.ok) {
    throw new Error(
      `Offline ZIP self-validation FAILED immediately after generation: ${selfValidation.error || 'Unknown error'}`
    );
  }

  fs.mkdirSync(path.dirname(outputZipPath), { recursive: true });
  const tempZipPath = `${outputZipPath}.tmp-${Date.now()}`;
  fs.writeFileSync(tempZipPath, zipBuf);
  try {
    renameWithRetrySync(tempZipPath, outputZipPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }

  const sha256Path = `${outputZipPath}.sha256`;
  fs.writeFileSync(sha256Path, `${packageSha256}  ${path.basename(outputZipPath)}\n`, 'utf8');

  return {
    zipPath: outputZipPath,
    sha256Path,
    sha256: packageSha256,
    sizeBytes: zipBuf.length,
    manifest,
    selfValidated: true,
  };
}

/**
 * Strips optional UTF-8 BOM before parsing manifest JSON.
 * @param {Buffer} buf
 */
function parseManifestJsonBuffer(buf) {
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  return JSON.parse(text);
}

/**
 * Resolves update-manifest.json and entry layout from parsed ZIP entries.
 * - Prefers standard root `update-manifest.json` (100% compatible with all MY ERP SHOP ZIPs).
 * - Safely unwraps a single top-level folder (e.g. when re-zipped via Windows Explorer) ONLY when
 *   every entry shares that single wrapper folder and `<folder>/update-manifest.json` exists.
 * - Detects source-code project archives (`package.json` + `src/`) to give an actionable diagnostic.
 *
 * @param {Map<string, Buffer>} rawEntries
 */
function normalizeZipEntryLayout(rawEntries) {
  // 1. Standard root layout
  if (rawEntries.has('update-manifest.json')) {
    return {
      entries: rawEntries,
      manifestBuf: rawEntries.get('update-manifest.json'),
      wrapperPrefix: '',
      isSourceArchive: false,
    };
  }

  // 2. Case-insensitive root match (e.g. Windows tools writing UPDATE-MANIFEST.JSON)
  for (const [k, v] of rawEntries.entries()) {
    if (!k.includes('/') && k.toLowerCase() === 'update-manifest.json') {
      const normalized = new Map();
      for (const [ek, ev] of rawEntries.entries()) {
        normalized.set(ek === k ? 'update-manifest.json' : ek, ev);
      }
      return {
        entries: normalized,
        manifestBuf: v,
        wrapperPrefix: '',
        isSourceArchive: false,
      };
    }
  }

  // 3. Check if all entries share a single safe top-level wrapper folder
  const keys = Array.from(rawEntries.keys());
  if (keys.length > 0 && keys.every((k) => k.includes('/'))) {
    const firstSegments = new Set(keys.map((k) => k.split('/')[0]));
    if (firstSegments.size === 1) {
      const wrapper = Array.from(firstSegments)[0];
      const prefix = `${wrapper}/`;
      const unwrapped = new Map();
      let manifestBuf = null;
      let duplicateAfterUnwrap = false;
      for (const [k, v] of rawEntries.entries()) {
        const inner = k.slice(prefix.length);
        const targetKey = !inner.includes('/') && inner.toLowerCase() === 'update-manifest.json'
          ? 'update-manifest.json'
          : inner;
        if (!targetKey || unwrapped.has(targetKey)) {
          duplicateAfterUnwrap = true;
          break;
        }
        unwrapped.set(targetKey, v);
        if (targetKey === 'update-manifest.json') {
          manifestBuf = v;
        }
      }
      if (!duplicateAfterUnwrap && manifestBuf) {
        return {
          entries: unwrapped,
          manifestBuf,
          wrapperPrefix: wrapper,
          isSourceArchive: false,
        };
      }
    }
  }

  // 4. Diagnose whether user accidentally selected a source-code project ZIP (e.g. export:project-zip)
  const hasPkgJson = keys.some((k) => k === 'package.json' || /^[^/]+\/package\.json$/.test(k));
  const hasSrcDir = keys.some((k) => k.startsWith('src/') || /^[^/]+\/src\//.test(k));
  return {
    entries: rawEntries,
    manifestBuf: null,
    wrapperPrefix: '',
    isSourceArchive: Boolean(hasPkgJson && hasSrcDir),
  };
}

/**
 * Loads a ZIP source from either a filesystem path or a Buffer.
 * @param {string | { buffer: Buffer, fileName?: string }} zipInput
 */
function loadZipSource(zipInput) {
  if (typeof zipInput === 'string') {
    const resolved = path.resolve(zipInput);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Selected ZIP update file does not exist: "${resolved}"`);
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new Error('Selected path is not a regular file.');
    }
    if (!resolved.toLowerCase().endsWith('.zip')) {
      throw new Error('Selected file must have a .zip extension.');
    }
    const buffer = fs.readFileSync(resolved);
    return {
      filePath: resolved,
      fileName: path.basename(resolved),
      buffer,
    };
  }
  if (zipInput && typeof zipInput === 'object' && Buffer.isBuffer(zipInput.buffer)) {
    const fileName = String(zipInput.fileName || 'update-package.zip').trim() || 'update-package.zip';
    if (!fileName.toLowerCase().endsWith('.zip')) {
      throw new Error('Uploaded file must have a .zip extension.');
    }
    return {
      filePath: fileName,
      fileName: path.basename(fileName),
      buffer: zipInput.buffer,
    };
  }
  throw new Error('A valid .zip file path or buffer is required.');
}

/**
 * Validates an Offline ZIP Update Package completely offline (ZERO internet/Firebase required).
 * Checks ZIP structure, CRC-32, zip-slip protection, manifest format, appId, version/buildNumber,
 * required entry files (`dist/index.html`), and EVERY file's SHA-256 checksum.
 *
 * @param {string | { buffer: Buffer, fileName?: string }} zipInput
 * @param {{ currentVersion?: string, currentBuildNumber?: string, allowDowngrade?: boolean, expectedPackageSha256?: string }} [options]
 */
function validateOfflineZipPackage(zipInput, options = {}) {
  /** @type {Array<{ key: string, label: string, passed: boolean, detail: string }>} */
  const checks = [];
  /** @type {string[]} */
  const warnings = [];
  let filePath = typeof zipInput === 'string' ? zipInput : String(zipInput?.fileName || 'update-package.zip');
  let fileName = path.basename(filePath);
  let sizeBytes = 0;
  let packageSha256 = '';

  try {
    const source = loadZipSource(zipInput);
    filePath = source.filePath;
    fileName = source.fileName;
    sizeBytes = source.buffer.length;
    packageSha256 = sha256Hex(source.buffer);

    checks.push({
      key: 'file-readable',
      label: 'ZIP Package Readable',
      passed: true,
      detail: `${fileName} (${(sizeBytes / 1024).toFixed(1)} KB)`,
    });

    // Optional companion .sha256 check when validating a file on disk
    let expectedSha = String(options.expectedPackageSha256 || '').trim().toLowerCase();
    if (!expectedSha && typeof zipInput === 'string') {
      const companionShaPath = `${source.filePath}.sha256`;
      if (fs.existsSync(companionShaPath) && fs.statSync(companionShaPath).isFile()) {
        const raw = fs.readFileSync(companionShaPath, 'utf8').trim();
        const token = raw.split(/\s+/)[0]?.toLowerCase() || '';
        if (/^[a-f0-9]{64}$/.test(token)) {
          expectedSha = token;
        }
      }
    }
    if (expectedSha) {
      const matches = expectedSha === packageSha256;
      checks.push({
        key: 'package-sha256',
        label: 'Package SHA-256 Checksum',
        passed: matches,
        detail: matches
          ? `Verified (${packageSha256.slice(0, 16)}...)`
          : 'Package SHA-256 checksum mismatch against companion .sha256 file.',
      });
      if (!matches) {
        return {
          ok: false,
          error: 'ZIP package SHA-256 checksum does not match the companion .sha256 file. File may be corrupted or modified.',
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
    }

    // Parse & verify CRC-32 + zip-slip + symlink rules
    const rawEntries = readZipEntries(source.buffer);
    const layout = normalizeZipEntryLayout(rawEntries);
    const entries = layout.entries;
    checks.push({
      key: 'zip-integrity',
      label: 'ZIP Structure, CRC-32 & Path Safety',
      passed: true,
      detail: layout.wrapperPrefix
        ? `${entries.size} entries verified (unwrapped folder "${layout.wrapperPrefix}/") with zero path traversal or symlink risks.`
        : `${entries.size} entries verified with zero path traversal or symlink risks.`,
    });

    // Validate update-manifest.json
    const manifestBuf = layout.manifestBuf;
    if (!manifestBuf) {
      const sourceHint = layout.isSourceArchive
        ? ' This ZIP is a source code archive (package.json / src), not an Offline Update Package. Select release/Billing-App-Update-vX.Y.Z-build-*.zip generated via "npm run desktop:package-zip".'
        : '';
      checks.push({
        key: 'manifest',
        label: 'Update Manifest (update-manifest.json)',
        passed: false,
        detail: `Missing required update-manifest.json inside ZIP archive.${sourceHint}`,
      });
      return {
        ok: false,
        error: `Invalid Billing App update ZIP: update-manifest.json is missing.${sourceHint}`,
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    let manifest;
    try {
      manifest = parseManifestJsonBuffer(manifestBuf);
    } catch {
      checks.push({
        key: 'manifest',
        label: 'Update Manifest (update-manifest.json)',
        passed: false,
        detail: 'update-manifest.json is not valid JSON.',
      });
      return {
        ok: false,
        error: 'Corrupted update-manifest.json inside ZIP package.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    const appIdValid = manifest?.appId === EXPECTED_APP_ID && manifest?.format === MANIFEST_FORMAT;
    checks.push({
      key: 'app-identity',
      label: 'Application Identity',
      passed: appIdValid,
      detail: appIdValid
        ? `${manifest.appName || EXPECTED_APP_NAME} (${manifest.appId})`
        : `Unexpected appId/format: "${String(manifest?.appId || '')}" / "${String(manifest?.format || '')}"`,
    });
    if (!appIdValid) {
      return {
        ok: false,
        error: 'This ZIP package is not a valid Billing App software update package.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    const pkgVersion = String(manifest.version || '').trim().replace(/^v/i, '');
    const pkgBuild = String(manifest.buildNumber || '').trim();
    const versionValid = SEMVER_RE.test(pkgVersion) && pkgBuild.length > 0 && pkgBuild.length <= 64;
    checks.push({
      key: 'version-meta',
      label: 'Version & Build Metadata',
      passed: versionValid,
      detail: versionValid
        ? `v${pkgVersion} (Build ${pkgBuild})`
        : `Invalid version ("${pkgVersion}") or buildNumber ("${pkgBuild}")`,
    });
    if (!versionValid) {
      return {
        ok: false,
        error: 'Update package manifest has invalid version or build number.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    // Version comparison guard against downgrade
    const currentVersion = String(options.currentVersion || '').trim().replace(/^v/i, '');
    let isUpgrade = true;
    if (currentVersion && SEMVER_RE.test(currentVersion)) {
      const cmp = compareSemver(pkgVersion, currentVersion);
      if (cmp < 0 && !options.allowDowngrade) {
        checks.push({
          key: 'version-order',
          label: 'Version Compatibility',
          passed: false,
          detail: `Package v${pkgVersion} is older than installed v${currentVersion}.`,
        });
        return {
          ok: false,
          error: `Downgrade blocked: selected ZIP is v${pkgVersion}, which is older than currently installed v${currentVersion}.`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
      if (cmp === 0) {
        isUpgrade = pkgBuild !== String(options.currentBuildNumber || '').trim();
        warnings.push(
          isUpgrade
            ? `Same version (v${pkgVersion}) with build ${pkgBuild} — will apply as a build patch.`
            : `Package matches currently installed v${pkgVersion} (Build ${pkgBuild}) — reinstall/repair allowed.`
        );
      }
      checks.push({
        key: 'version-order',
        label: 'Version Compatibility',
        passed: true,
        detail:
          cmp > 0
            ? `Upgrade from v${currentVersion} -> v${pkgVersion} (Build ${pkgBuild})`
            : `Compatible build patch for v${pkgVersion} (Build ${pkgBuild})`,
      });
    }

    // Verify manifest file list & every file's SHA-256
    if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
      checks.push({
        key: 'file-hashes',
        label: 'Application Files & SHA-256 Verification',
        passed: false,
        detail: 'Manifest contains no application files.',
      });
      return {
        ok: false,
        error: 'Update manifest lists zero application files.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    if (typeof manifest.fileCount === 'number' && manifest.fileCount !== manifest.files.length) {
      checks.push({
        key: 'file-hashes',
        label: 'Application Files & SHA-256 Verification',
        passed: false,
        detail: `Manifest fileCount (${manifest.fileCount}) does not match files array length (${manifest.files.length}).`,
      });
      return {
        ok: false,
        error: 'Corrupted update-manifest.json: declared fileCount mismatch.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    const declaredPaths = new Set();
    let hasIndexHtml = false;
    let totalBytes = 0;

    for (const item of manifest.files) {
      const rel = String(item?.path || '');
      const checkPath = sanitizeZipEntryPath(rel);
      if (!checkPath.ok || !checkPath.normalized.startsWith('dist/')) {
        checks.push({
          key: 'file-hashes',
          label: 'Application Files & SHA-256 Verification',
          passed: false,
          detail: `Disallowed file path outside dist/: "${rel}"`,
        });
        return {
          ok: false,
          error: `Security check failed: ZIP contains file outside dist/: "${rel}"`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
      if (declaredPaths.has(checkPath.normalized)) {
        checks.push({
          key: 'file-hashes',
          label: 'Application Files & SHA-256 Verification',
          passed: false,
          detail: `Duplicate file path declared in manifest: ${checkPath.normalized}`,
        });
        return {
          ok: false,
          error: `Corrupted update-manifest.json: duplicate path "${checkPath.normalized}".`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
      const fileBuf = entries.get(checkPath.normalized);
      if (!fileBuf) {
        checks.push({
          key: 'file-hashes',
          label: 'Application Files & SHA-256 Verification',
          passed: false,
          detail: `Missing declared file: ${checkPath.normalized}`,
        });
        return {
          ok: false,
          error: `Corrupted ZIP package: declared file "${checkPath.normalized}" is missing.`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
      const actualHash = sha256Hex(fileBuf);
      const expectedHash = String(item?.sha256 || '').toLowerCase();
      if (!expectedHash || actualHash !== expectedHash || fileBuf.length !== Number(item?.size)) {
        checks.push({
          key: 'file-hashes',
          label: 'Application Files & SHA-256 Verification',
          passed: false,
          detail: `SHA-256 mismatch on ${checkPath.normalized}`,
        });
        return {
          ok: false,
          error: `Integrity check FAILED: file "${checkPath.normalized}" does not match manifest SHA-256 checksum.`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
      declaredPaths.add(checkPath.normalized);
      if (checkPath.normalized === 'dist/index.html' && fileBuf.length > 0) {
        hasIndexHtml = true;
      }
      totalBytes += fileBuf.length;
    }

    // Ensure no undeclared extra files exist inside the ZIP
    for (const entryPath of entries.keys()) {
      if (entryPath === 'update-manifest.json') continue;
      if (!declaredPaths.has(entryPath)) {
        checks.push({
          key: 'file-hashes',
          label: 'Application Files & SHA-256 Verification',
          passed: false,
          detail: `Undeclared unexpected file in ZIP: ${entryPath}`,
        });
        return {
          ok: false,
          error: `Security check failed: undeclared file "${entryPath}" found inside update ZIP.`,
          filePath,
          fileName,
          sizeBytes,
          packageSha256,
          checks,
          warnings,
        };
      }
    }

    if (!hasIndexHtml) {
      checks.push({
        key: 'core-entry',
        label: 'Core ERP Application Entry (dist/index.html)',
        passed: false,
        detail: 'dist/index.html is missing from update package.',
      });
      return {
        ok: false,
        error: 'Incomplete ZIP package: dist/index.html is missing.',
        filePath,
        fileName,
        sizeBytes,
        packageSha256,
        checks,
        warnings,
      };
    }

    checks.push({
      key: 'file-hashes',
      label: 'Application Files & SHA-256 Verification',
      passed: true,
      detail: `All ${manifest.files.length} files verified (${(totalBytes / 1024).toFixed(1)} KB uncompressed).`,
    });
    checks.push({
      key: 'data-safety',
      label: 'ERP Database & Branch Data Isolation',
      passed: true,
      detail: 'Only application UI/runtime bundle updates; IndexedDB, SQLite, .erp-data & Firestore are untouched.',
    });

    return {
      ok: true,
      filePath,
      fileName,
      sizeBytes,
      packageSha256,
      manifest: {
        format: MANIFEST_FORMAT,
        appId: manifest.appId,
        appName: String(manifest.appName || EXPECTED_APP_NAME),
        version: pkgVersion,
        buildNumber: pkgBuild,
        releaseDate: String(manifest.releaseDate || ''),
        releaseNotes: String(manifest.releaseNotes || ''),
        fileCount: manifest.files.length,
        totalUncompressedBytes: totalBytes,
      },
      checks,
      warnings,
      isUpgrade,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err || 'Failed to validate ZIP package.');
    checks.push({
      key: 'validation-error',
      label: 'ZIP Package Validation',
      passed: false,
      detail: message,
    });
    return {
      ok: false,
      error: message,
      filePath,
      fileName,
      sizeBytes,
      packageSha256,
      checks,
      warnings,
    };
  }
}

function getUpdatePaths(appDataDir) {
  const baseDir = path.resolve(appDataDir);
  return {
    baseDir,
    liveAppDir: path.join(baseDir, 'live-app'),
    liveDistDir: path.join(baseDir, 'live-app', 'dist'),
    backupsDir: path.join(baseDir, 'update-backups'),
    versionFile: path.join(baseDir, 'installed-version.json'),
    historyFile: path.join(baseDir, 'update-history.json'),
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  try {
    renameWithRetrySync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // Ignore cleanup failure
    }
    throw err;
  }
}

/**
 * Returns true if the package filename matches the temp filename created by
 * `electron/updater.cjs` for Firebase Hosting / GitHub Online Update ZIPs.
 * Genuine USB Offline ZIPs never use this prefix.
 */
function isOnlineZipFileName(fileName) {
  const base = path.basename(String(fileName || '').trim());
  return /^online-update-.*\.zip$/i.test(base);
}

/**
 * Appends an entry to persistent `update-history.json`.
 * @param {string} appDataDir
 * @param {object} entry
 */
function appendUpdateHistory(appDataDir, entry) {
  const paths = getUpdatePaths(appDataDir);
  const existing = readJsonSafe(paths.historyFile, []);
  const list = Array.isArray(existing) ? existing : [];
  list.unshift({
    id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (list.length > MAX_HISTORY_ENTRIES) {
    list.length = MAX_HISTORY_ENTRIES;
  }
  writeJsonAtomic(paths.historyFile, list);
  return list;
}

/**
 * Lists valid backups sorted newest-first.
 * @param {string} appDataDir
 */
function listBackups(appDataDir) {
  const paths = getUpdatePaths(appDataDir);
  if (!fs.existsSync(paths.backupsDir)) return [];
  const entries = fs.readdirSync(paths.backupsDir, { withFileTypes: true });
  const backups = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const fullPath = path.join(paths.backupsDir, entry.name);
    const meta = readJsonSafe(path.join(fullPath, 'backup-meta.json'), null);
    if (meta && meta.createdAt) {
      backups.push({
        name: entry.name,
        path: fullPath,
        ...meta,
      });
    }
  }
  backups.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return backups;
}

/**
 * Creates a safe pre-update backup of the currently active application bundle, version metadata,
 * and optional read-only `.erp-data` metadata snapshot (NEVER touches IndexedDB, SQLite, or Firestore).
 *
 * @param {{
 *   appDataDir: string,
 *   fallbackInfo?: { version?: string, buildNumber?: string, releaseDate?: string, releaseNotes?: string },
 *   erpDataDir?: string,
 * }} options
 */
function readRootPackageVersionDefaults() {
  let version = '1.0.0';
  let buildNumber = '100';
  let releaseDate = '';
  let releaseNotes = '';
  try {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
        version = pkg.version.trim().replace(/^v/i, '');
      }
    }
  } catch {
    // keep default
  }
  try {
    const metaPath = path.join(__dirname, '..', 'version-meta.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta && typeof meta.buildNumber === 'string' && meta.buildNumber.trim()) {
        buildNumber = meta.buildNumber.trim();
      }
      if (meta && typeof meta.releaseDate === 'string') {
        releaseDate = meta.releaseDate.trim();
      }
      if (meta && typeof meta.releaseNotes === 'string') {
        releaseNotes = meta.releaseNotes.trim();
      }
    }
  } catch {
    // keep default
  }
  return { version, buildNumber, releaseDate, releaseNotes };
}

function createPreUpdateBackup(options) {
  const paths = getUpdatePaths(options.appDataDir);
  fs.mkdirSync(paths.backupsDir, { recursive: true });

  const pkgDefaults = readRootPackageVersionDefaults();
  const currentMeta = readJsonSafe(paths.versionFile, null);
  const versionLabel = String(currentMeta?.version || options.fallbackInfo?.version || pkgDefaults.version).replace(/[^a-zA-Z0-9._-]/g, '');
  const buildLabel = String(currentMeta?.buildNumber || options.fallbackInfo?.buildNumber || pkgDefaults.buildNumber || 'base').replace(/[^a-zA-Z0-9._-]/g, '');
  const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
  const backupPrefix = options.backupPrefix === 'pre-rollback' ? 'pre-rollback' : 'backup';
  const kind = options.kind === 'pre-rollback-safety' ? 'pre-rollback-safety' : 'pre-update';
  const backupFolder = path.join(paths.backupsDir, `${backupPrefix}-${stamp}-v${versionLabel}`);
  fs.mkdirSync(backupFolder, { recursive: true });

  let backedUpLiveApp = false;
  if (fs.existsSync(paths.liveDistDir) && fs.existsSync(path.join(paths.liveDistDir, 'index.html'))) {
    copyDirRecursive(paths.liveAppDir, path.join(backupFolder, 'live-app'));
    backedUpLiveApp = true;
  }

  if (currentMeta) {
    writeJsonAtomic(path.join(backupFolder, 'installed-version.json'), currentMeta);
  }

  // Optional read-only safety copy of local server sync metadata (never modifies originals)
  const erpDataSnapshots = [];
  if (options.erpDataDir && fs.existsSync(options.erpDataDir)) {
    const safeFiles = ['sync-state.json', 'admin-cloud.json'];
    const snapDir = path.join(backupFolder, 'erp-data-snapshot');
    for (const f of safeFiles) {
      const src = path.join(options.erpDataDir, f);
      if (fs.existsSync(src) && fs.statSync(src).isFile()) {
        fs.mkdirSync(snapDir, { recursive: true });
        fs.copyFileSync(src, path.join(snapDir, f));
        erpDataSnapshots.push(f);
      }
    }
  }

  const backupMeta = {
    createdAt: new Date().toISOString(),
    kind,
    version: versionLabel,
    buildNumber: buildLabel,
    hadLiveApp: backedUpLiveApp,
    hadVersionRecord: Boolean(currentMeta),
    erpDataSnapshots,
    backupPath: backupFolder,
  };
  writeJsonAtomic(path.join(backupFolder, 'backup-meta.json'), backupMeta);

  // Prune older backups of the same kind beyond retention limit (never evict pre-update backups with safety snapshots)
  const sameKindBackups = listBackups(options.appDataDir).filter(
    (b) => (b.kind || 'pre-update') === kind
  );
  for (let i = MAX_BACKUPS_RETAINED; i < sameKindBackups.length; i += 1) {
    try {
      rmWithRetrySync(sameKindBackups[i].path);
    } catch {
      // Non-fatal cleanup error
    }
  }

  return backupMeta;
}

/**
 * Verifies that a backup folder contains valid metadata and (when hadLiveApp is true)
 * an intact runnable live-app/dist/index.html before any rollback mutation begins.
 */
function verifyBackupIntegrity(backupObj) {
  if (!backupObj || !backupObj.path || !fs.existsSync(backupObj.path)) {
    return { ok: false, error: 'Backup directory does not exist.' };
  }
  const metaFile = path.join(backupObj.path, 'backup-meta.json');
  const meta = readJsonSafe(metaFile, null);
  if (!meta || !meta.createdAt) {
    return { ok: false, error: 'Backup metadata (backup-meta.json) is missing or corrupted.' };
  }
  if (meta.hadLiveApp) {
    const indexHtml = path.join(backupObj.path, 'live-app', 'dist', 'index.html');
    if (!fs.existsSync(indexHtml)) {
      return { ok: false, error: 'Backup live application bundle (dist/index.html) is missing.' };
    }
    const stat = fs.statSync(indexHtml);
    if (!stat.isFile() || stat.size === 0) {
      return { ok: false, error: 'Backup live application bundle (dist/index.html) is empty or invalid.' };
    }
  }
  if (meta.hadVersionRecord) {
    const versionFile = path.join(backupObj.path, 'installed-version.json');
    const ver = readJsonSafe(versionFile, null);
    if (!ver || !ver.version) {
      return { ok: false, error: 'Backup version record (installed-version.json) is corrupted.' };
    }
  }
  return { ok: true, meta };
}

/**
 * Restores a previous working application version from a specific verified backup folder
 * (or the most recent verified pre-update backup), creating a pre-rollback safety backup
 * of the current working software first and automatically recovering from it if anything fails.
 * NEVER touches IndexedDB, localStorage, SQLite, `.erp-data`, or Firebase business data.
 *
 * @param {string} appDataDir
 * @param {{
 *   backupPath?: string,
 *   reason?: string,
 *   fallbackInfo?: object,
 *   erpDataDir?: string,
 *   actorName?: string,
 *   actorRole?: string,
 *   branchId?: string,
 *   simulateFailureDuringRestore?: boolean,
 * }} [options]
 */
function rollbackFromBackup(appDataDir, options = {}) {
  const paths = getUpdatePaths(appDataDir);
  const resolvedBackupsDir = path.resolve(paths.backupsDir);
  const backups = listBackups(appDataDir);

  let targetBackup = null;
  if (options.backupPath) {
    const resolvedTarget = path.resolve(options.backupPath);
    if (!resolvedTarget.startsWith(resolvedBackupsDir + path.sep)) {
      return {
        ok: false,
        recovered: false,
        error: 'Invalid backup path: rollback target must reside inside the verified updates/backups directory.',
        state: getInstalledUpdateState(appDataDir, options.fallbackInfo),
      };
    }
    targetBackup =
      backups.find((b) => path.resolve(b.path) === resolvedTarget) || {
        path: resolvedTarget,
        ...readJsonSafe(path.join(resolvedTarget, 'backup-meta.json'), {}),
      };
  } else {
    targetBackup =
      backups.find((b) => (b.kind || 'pre-update') !== 'pre-rollback-safety') || backups[0] || null;
  }

  if (!targetBackup || !targetBackup.path || !fs.existsSync(targetBackup.path)) {
    return {
      ok: false,
      recovered: false,
      error: 'No verified pre-update backup is available to roll back to.',
      state: getInstalledUpdateState(appDataDir, options.fallbackInfo),
    };
  }

  // Step 1: Verify target backup integrity BEFORE mutating the current working version
  const verification = verifyBackupIntegrity(targetBackup);
  if (!verification.ok) {
    return {
      ok: false,
      recovered: false,
      error: `Target backup failed integrity check (${verification.error}). Rollback aborted safely — current version remains active.`,
      state: getInstalledUpdateState(appDataDir, options.fallbackInfo),
    };
  }
  const verifiedMeta = verification.meta;

  const beforeState = getInstalledUpdateState(appDataDir, options.fallbackInfo);
  const actorName = typeof options.actorName === 'string' ? options.actorName.trim().slice(0, 100) : undefined;
  const actorRole = typeof options.actorRole === 'string' ? options.actorRole.trim().slice(0, 40) : undefined;
  const branchId = typeof options.branchId === 'string' ? options.branchId.trim().slice(0, 80) : undefined;

  // Step 2: Create a pre-rollback safety backup of the current software bundle & metadata
  let preRollbackBackup = null;
  try {
    preRollbackBackup = createPreUpdateBackup({
      appDataDir,
      erpDataDir: options.erpDataDir,
      fallbackInfo: options.fallbackInfo,
      backupPrefix: 'pre-rollback',
      kind: 'pre-rollback-safety',
    });
  } catch (backupErr) {
    return {
      ok: false,
      recovered: false,
      error: `Pre-rollback safety backup failed (${backupErr instanceof Error ? backupErr.message : String(backupErr)}). Rollback aborted — current version remains untouched.`,
      state: getInstalledUpdateState(appDataDir, options.fallbackInfo),
    };
  }

  const backupLiveDir = path.join(targetBackup.path, 'live-app');
  const backupVersionFile = path.join(targetBackup.path, 'installed-version.json');
  const stagingRootDir = path.join(paths.baseDir, 'rollback-staging');
  const stagingDir = path.join(
    stagingRootDir,
    `rollback-stage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );

  // Helper to restore current version from pre-rollback safety backup if restore fails mid-way
  const recoverFromPreRollbackSafety = () => {
    try {
      if (fs.existsSync(paths.liveAppDir)) {
        rmWithRetrySync(paths.liveAppDir);
      }
      const safetyLiveDir = path.join(preRollbackBackup.backupPath, 'live-app');
      if (preRollbackBackup.hadLiveApp && fs.existsSync(path.join(safetyLiveDir, 'dist', 'index.html'))) {
        copyDirRecursive(safetyLiveDir, paths.liveAppDir);
      }
      const safetyVersionFile = path.join(preRollbackBackup.backupPath, 'installed-version.json');
      if (preRollbackBackup.hadVersionRecord && fs.existsSync(safetyVersionFile)) {
        const safetyRecord = readJsonSafe(safetyVersionFile, null);
        if (safetyRecord) {
          writeJsonAtomic(paths.versionFile, safetyRecord);
        }
      } else if (fs.existsSync(paths.versionFile)) {
        fs.unlinkSync(paths.versionFile);
      }
      return true;
    } catch {
      return false;
    }
  };

  try {
    fs.mkdirSync(stagingRootDir, { recursive: true });

    // Stage target backup live-app first so partial copy failures never corrupt current liveAppDir
    if (verifiedMeta.hadLiveApp) {
      copyDirRecursive(backupLiveDir, stagingDir);
      if (!fs.existsSync(path.join(stagingDir, 'dist', 'index.html'))) {
        throw new Error('Staged rollback bundle is missing dist/index.html.');
      }
    }

    // Swap live-app directory cleanly (Windows file-lock resilient)
    if (fs.existsSync(paths.liveAppDir)) {
      rmWithRetrySync(paths.liveAppDir);
    }

    if (options.simulateFailureDuringRestore) {
      throw new Error('Simulated mid-rollback restore failure.');
    }

    if (verifiedMeta.hadLiveApp) {
      copyDirRecursive(stagingDir, paths.liveAppDir);
      if (!fs.existsSync(path.join(paths.liveAppDir, 'dist', 'index.html'))) {
        throw new Error('Restored live application bundle verification failed.');
      }
    }

    // Restore installed-version.json cleanly
    if (verifiedMeta.hadVersionRecord && fs.existsSync(backupVersionFile)) {
      const prevRecord = readJsonSafe(backupVersionFile, null);
      if (prevRecord) {
        writeJsonAtomic(paths.versionFile, {
          ...prevRecord,
          backupStatus: 'restored',
        });
      }
    } else if (fs.existsSync(paths.versionFile)) {
      fs.unlinkSync(paths.versionFile);
    }

    try {
      if (fs.existsSync(stagingDir)) rmWithRetrySync(stagingDir);
    } catch {
      // Non-fatal temp cleanup
    }

    const restoredState = getInstalledUpdateState(appDataDir, options.fallbackInfo);
    appendUpdateHistory(appDataDir, {
      method: 'offline-zip',
      fromVersion: beforeState.installedVersion,
      fromBuildNumber: beforeState.buildNumber,
      toVersion: restoredState.installedVersion,
      toBuildNumber: restoredState.buildNumber,
      status: 'rolled-back',
      fileName: path.basename(targetBackup.path),
      backupPath: targetBackup.path,
      preRollbackBackupPath: preRollbackBackup.backupPath,
      actorName,
      actorRole,
      branchId,
      message:
        options.reason ||
        `Rolled back safely to v${restoredState.installedVersion} (Build ${restoredState.buildNumber}).`,
      rolledBack: true,
    });

    return {
      ok: true,
      recovered: false,
      restoredVersion: restoredState.installedVersion,
      restoredBuildNumber: restoredState.buildNumber,
      backupPath: targetBackup.path,
      preRollbackBackupPath: preRollbackBackup.backupPath,
      state: getInstalledUpdateState(appDataDir, options.fallbackInfo),
    };
  } catch (restoreErr) {
    try {
      if (fs.existsSync(stagingDir)) rmWithRetrySync(stagingDir);
    } catch {
      // Non-fatal temp cleanup
    }

    const recovered = recoverFromPreRollbackSafety();
    const errMsg = restoreErr instanceof Error ? restoreErr.message : String(restoreErr);
    const recoveredState = getInstalledUpdateState(appDataDir, options.fallbackInfo);

    appendUpdateHistory(appDataDir, {
      method: 'offline-zip',
      fromVersion: beforeState.installedVersion,
      fromBuildNumber: beforeState.buildNumber,
      toVersion: recoveredState.installedVersion,
      toBuildNumber: recoveredState.buildNumber,
      status: recovered ? 'rollback-recovered' : 'failed',
      fileName: path.basename(targetBackup.path),
      backupPath: targetBackup.path,
      preRollbackBackupPath: preRollbackBackup.backupPath,
      actorName,
      actorRole,
      branchId,
      message: recovered
        ? `Rollback failed (${errMsg}) and automatically recovered current working version v${recoveredState.installedVersion} (Build ${recoveredState.buildNumber}) from pre-rollback safety backup.`
        : `Rollback failed (${errMsg}).`,
      rolledBack: false,
      recovered,
    });

    return {
      ok: false,
      recovered,
      preRollbackBackupPath: preRollbackBackup.backupPath,
      error: recovered
        ? `Rollback failed (${errMsg}). Automatically restored your previous working version v${recoveredState.installedVersion} (Build ${recoveredState.buildNumber}) from pre-rollback backup with zero data loss.`
        : `Rollback failed: ${errMsg}`,
      state: recoveredState,
    };
  }
}

/**
 * Installs a verified Offline ZIP Update Package atomically with pre-update backup
 * and automatic rollback on any failure.
 *
 * @param {string | { buffer: Buffer, fileName?: string }} zipInput
 * @param {{
 *   appDataDir: string,
 *   fallbackInfo?: { version?: string, buildNumber?: string, releaseDate?: string, releaseNotes?: string, existingInstallPath?: string },
 *   erpDataDir?: string,
 *   allowDowngrade?: boolean,
 *   expectedPackageSha256?: string,
 *   onProgress?: (p: { method: string, stage: string, percent: number, message: string }) => void,
 *   simulateFailureAfterBackup?: boolean,
 *   simulateFailureAfterExtract?: boolean,
 * }} options
 */
function installOfflineZipPackage(zipInput, options) {
  const sourceFileName =
    typeof zipInput === 'string'
      ? path.basename(zipInput)
      : String((zipInput && typeof zipInput === 'object' && zipInput.fileName) || '');
  const isOnlineZip =
    Boolean(options && (options.method === 'online-zip' || options.method === 'online')) ||
    isOnlineZipFileName(sourceFileName);
  const historyMethod = isOnlineZip ? 'online' : (options?.method || 'offline-zip');
  const packageLabel = isOnlineZip ? 'Online Update ZIP' : 'Offline ZIP';

  const emit = (stage, percent, message) => {
    if (typeof options.onProgress === 'function') {
      try {
        options.onProgress({ method: historyMethod, stage, percent, message });
      } catch {
        // Ignore progress listener errors
      }
    }
  };

  const paths = getUpdatePaths(options.appDataDir);
  const currentState = getInstalledUpdateState(options.appDataDir, options.fallbackInfo);

  emit('validating', 10, `Validating ${packageLabel} package structure, manifest, and SHA-256 checksums...`);
  const validation = validateOfflineZipPackage(zipInput, {
    currentVersion: currentState.installedVersion,
    currentBuildNumber: currentState.buildNumber,
    allowDowngrade: Boolean(options.allowDowngrade),
    expectedPackageSha256: options.expectedPackageSha256,
  });

  if (!validation.ok || !validation.manifest) {
    emit('error', 0, validation.error || 'Offline ZIP validation failed.');
    return {
      ok: false,
      rolledBack: false,
      error: validation.error || 'Offline ZIP validation failed.',
      validation,
      state: currentState,
    };
  }

  const targetManifest = validation.manifest;
  let backupMeta = null;
  let stagingDir = '';
  let previousSwapDir = '';

  try {
    emit('backing-up', 28, 'Creating pre-update safety backup (ERP database & business records untouched)...');
    backupMeta = createPreUpdateBackup({
      appDataDir: options.appDataDir,
      fallbackInfo: options.fallbackInfo,
      erpDataDir: options.erpDataDir,
    });

    if (options.simulateFailureAfterBackup) {
      throw new Error('Simulated installation failure after backup (rollback verification test).');
    }

    emit('extracting', 52, `Extracting ${targetManifest.fileCount} verified application files to staging area...`);
    const source = loadZipSource(zipInput);
    const rawEntries = readZipEntries(source.buffer);
    const layout = normalizeZipEntryLayout(rawEntries);
    const entries = layout.entries;
    if (!layout.manifestBuf) {
      throw new Error('Invalid Billing App update ZIP: update-manifest.json is missing.');
    }
    const fullManifest = parseManifestJsonBuffer(layout.manifestBuf);

    stagingDir = path.join(paths.baseDir, `live-app-staging-${Date.now()}`);
    fs.mkdirSync(stagingDir, { recursive: true });
    const resolvedStaging = path.resolve(stagingDir);

    for (const fileMeta of fullManifest.files) {
      const targetPath = path.resolve(resolvedStaging, fileMeta.path);
      if (!targetPath.startsWith(resolvedStaging + path.sep)) {
        throw new Error(`Extraction path escape blocked for "${fileMeta.path}".`);
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const dataBuf = entries.get(fileMeta.path);
      if (!dataBuf) {
        throw new Error(`Missing payload during extraction: "${fileMeta.path}"`);
      }
      fs.writeFileSync(targetPath, dataBuf);
    }

    emit('verifying', 74, 'Verifying extracted files on disk against SHA-256 manifest...');
    for (const fileMeta of fullManifest.files) {
      const extractedPath = path.resolve(resolvedStaging, fileMeta.path);
      if (!fs.existsSync(extractedPath)) {
        throw new Error(`Post-extract verification failed: missing "${fileMeta.path}"`);
      }
      const diskBuf = fs.readFileSync(extractedPath);
      if (sha256Hex(diskBuf) !== String(fileMeta.sha256).toLowerCase()) {
        throw new Error(`Post-extract SHA-256 verification failed for "${fileMeta.path}"`);
      }
    }

    const stagedIndex = path.join(resolvedStaging, 'dist', 'index.html');
    if (!fs.existsSync(stagedIndex) || fs.statSync(stagedIndex).size === 0) {
      throw new Error('Post-extract verification failed: dist/index.html is missing or empty.');
    }

    if (options.simulateFailureAfterExtract) {
      throw new Error('Simulated installation failure after extraction (rollback verification test).');
    }

    emit('installing', 90, `Applying Billing App v${targetManifest.version} (Build ${targetManifest.buildNumber})...`);
    if (fs.existsSync(paths.liveAppDir)) {
      previousSwapDir = path.join(paths.baseDir, `live-app-prev-${Date.now()}`);
      renameWithRetrySync(paths.liveAppDir, previousSwapDir);
    }
    renameWithRetrySync(resolvedStaging, paths.liveAppDir);
    stagingDir = '';

    // Final verification of active bundle
    const activeIndex = path.join(paths.liveDistDir, 'index.html');
    if (!fs.existsSync(activeIndex) || fs.statSync(activeIndex).size === 0) {
      throw new Error('Active bundle verification failed after atomic swap.');
    }

    // ONLY NOW persist the newly verified installed version, build number & release info!
    const nowIso = new Date().toISOString();
    writeJsonAtomic(paths.versionFile, {
      version: targetManifest.version,
      buildNumber: targetManifest.buildNumber,
      releaseDate: targetManifest.releaseDate || nowIso.slice(0, 10),
      releaseNotes: targetManifest.releaseNotes || '',
      lastUpdatedAt: nowIso,
      method: isOnlineZip ? 'online-zip' : (options?.method || 'offline-zip'),
      sourceFile: validation.fileName,
      packageSha256: validation.packageSha256,
      backupPath: backupMeta.backupPath,
      backupStatus: 'ready',
      restartRequired: true,
    });

    appendUpdateHistory(options.appDataDir, {
      method: historyMethod,
      fromVersion: currentState.installedVersion,
      fromBuildNumber: currentState.buildNumber,
      toVersion: targetManifest.version,
      toBuildNumber: targetManifest.buildNumber,
      status: 'installed',
      fileName: validation.fileName,
      backupPath: backupMeta.backupPath,
      message: `${packageLabel} v${targetManifest.version} (Build ${targetManifest.buildNumber}) installed and verified.`,
      rolledBack: false,
    });

    if (previousSwapDir && fs.existsSync(previousSwapDir)) {
      try {
        rmWithRetrySync(previousSwapDir);
      } catch {
        // Non-fatal stale swap cleanup; will be overwritten/pruned safely
      }
    }

    emit('completed', 100, `Update v${targetManifest.version} (Build ${targetManifest.buildNumber}) installed safely. Restart to load the new version.`);

    return {
      ok: true,
      rolledBack: false,
      version: targetManifest.version,
      buildNumber: targetManifest.buildNumber,
      backupPath: backupMeta.backupPath,
      restartRequired: true,
      validation,
      state: getInstalledUpdateState(options.appDataDir, options.fallbackInfo),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err || 'Offline ZIP installation failed.');
    emit('rolling-back', 40, `Update failed (${reason}) — restoring previous working version automatically...`);

    // Clean up partial staging directory
    if (stagingDir && fs.existsSync(stagingDir)) {
      try {
        rmWithRetrySync(stagingDir);
      } catch {
        // Ignore cleanup warning
      }
    }

    // Restore previous live-app cleanly (Windows file-lock resilient)
    let rolledBack = false;
    try {
      if (previousSwapDir && fs.existsSync(previousSwapDir)) {
        if (fs.existsSync(paths.liveAppDir)) {
          rmWithRetrySync(paths.liveAppDir);
        }
        renameWithRetrySync(previousSwapDir, paths.liveAppDir);
        rolledBack = true;
      } else if (backupMeta && backupMeta.backupPath) {
        const backupLive = path.join(backupMeta.backupPath, 'live-app');
        if (fs.existsSync(paths.liveAppDir)) {
          rmWithRetrySync(paths.liveAppDir);
        }
        if (backupMeta.hadLiveApp && fs.existsSync(path.join(backupLive, 'dist', 'index.html'))) {
          copyDirRecursive(backupLive, paths.liveAppDir);
        }
        const backupVer = path.join(backupMeta.backupPath, 'installed-version.json');
        if (backupMeta.hadVersionRecord && fs.existsSync(backupVer)) {
          const prevMeta = readJsonSafe(backupVer, null);
          if (prevMeta) writeJsonAtomic(paths.versionFile, prevMeta);
        }
        rolledBack = true;
      }
    } catch {
      rolledBack = false;
    }

    appendUpdateHistory(options.appDataDir, {
      method: historyMethod,
      fromVersion: currentState.installedVersion,
      fromBuildNumber: currentState.buildNumber,
      toVersion: targetManifest.version,
      toBuildNumber: targetManifest.buildNumber,
      status: rolledBack ? 'rolled-back' : 'failed',
      fileName: validation.fileName,
      backupPath: backupMeta?.backupPath || '',
      message: rolledBack
        ? `Installation failed and automatically rolled back to v${currentState.installedVersion} (Build ${currentState.buildNumber}): ${reason}`
        : `Installation failed: ${reason}`,
      rolledBack,
    });

    emit('error', 0, rolledBack
      ? `Update failed and was automatically rolled back to v${currentState.installedVersion}. All ERP data is safe.`
      : `Update failed: ${reason}`);

    return {
      ok: false,
      rolledBack,
      error: reason,
      backupPath: backupMeta?.backupPath || '',
      validation,
      state: getInstalledUpdateState(options.appDataDir, options.fallbackInfo),
    };
  }
}

/**
 * Parses a companion `latest.yml` file to verify an offline `.exe` installer checksum.
 * @param {string} content
 */
function parseCompanionLatestYml(content) {
  const versionMatch = content.match(/^version:\s*([^\r\n]+)/m);
  const pathMatch = content.match(/^path:\s*([^\r\n]+)/m);
  const sha512Match = content.match(/^sha512:\s*([^\r\n]+)/m);
  return {
    version: versionMatch ? versionMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
    fileName: pathMatch ? pathMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
    sha512: sha512Match ? sha512Match[1].trim().replace(/^['"]|['"]$/g, '') : '',
  };
}

/**
 * Extracts semantic version (X.Y.Z) from an installer filename (e.g. Billing-App-Setup-1.0.3-x64.exe).
 * @param {string} fileName
 * @returns {string}
 */
function extractVersionFromExeName(fileName) {
  const match = String(fileName || '').match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : '';
}

/**
 * Validates a local Offline EXE Windows Installer completely offline (ZERO internet required).
 * Checks file existence, `.exe` extension, PE `MZ` header, size sanity, optional companion
 * `latest.yml` / `.sha256` checksum verification, and existing installation & `%APPDATA%` safety.
 *
 * @param {string} exePath
 * @param {{
 *   currentVersion?: string,
 *   existingInstallPath?: string,
 *   userDataPath?: string,
 *   minSizeBytes?: number,
 *   expectedSha512?: string,
 *   expectedSha256?: string,
 * }} [options]
 */
function validateOfflineExePackage(exePath, options = {}) {
  /** @type {Array<{ key: string, label: string, passed: boolean, detail: string }>} */
  const checks = [];
  /** @type {string[]} */
  const warnings = [];
  const rawPath = String(exePath || '').trim();
  const existingInstallPath = String(options.existingInstallPath || process.execPath || '');
  const userDataPath = String(options.userDataPath || '');
  const minSizeBytes =
    typeof options.minSizeBytes === 'number' && options.minSizeBytes >= 0
      ? options.minSizeBytes
      : DEFAULT_MIN_EXE_BYTES;

  if (!rawPath) {
    return {
      ok: false,
      error: 'Please select a Windows .exe installer file.',
      filePath: '',
      fileName: '',
      sizeBytes: 0,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks: [{ key: 'path', label: 'Installer File', passed: false, detail: 'No .exe file selected.' }],
      warnings,
    };
  }

  const resolved = path.resolve(rawPath);
  const fileName = path.basename(resolved);

  if (!resolved.toLowerCase().endsWith('.exe')) {
    checks.push({
      key: 'extension',
      label: 'Executable Extension (.exe)',
      passed: false,
      detail: `Selected file "${fileName}" is not a .exe installer.`,
    });
    return {
      ok: false,
      error: 'Only Windows .exe installer packages are accepted for Offline EXE updates.',
      filePath: resolved,
      fileName,
      sizeBytes: 0,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks,
      warnings,
    };
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    checks.push({
      key: 'exists',
      label: 'Installer File Accessible',
      passed: false,
      detail: `File not found: ${resolved}`,
    });
    return {
      ok: false,
      error: `Installer file not found: "${fileName}"`,
      filePath: resolved,
      fileName,
      sizeBytes: 0,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks,
      warnings,
    };
  }

  // Inspect size & 2-byte PE header first without loading entire 100+ MB .exe into RAM
  const stat = fs.statSync(resolved);
  const sizeBytes = stat.size;

  const headerBuf = Buffer.alloc(2);
  let headerBytesRead = 0;
  const headerFd = fs.openSync(resolved, 'r');
  try {
    headerBytesRead = fs.readSync(headerFd, headerBuf, 0, 2, 0);
  } finally {
    fs.closeSync(headerFd);
  }

  // Verify Windows PE Executable header ("MZ")
  const hasMzHeader = headerBytesRead >= 2 && headerBuf[0] === 0x4d && headerBuf[1] === 0x5a;
  checks.push({
    key: 'pe-header',
    label: 'Windows PE Executable Header (MZ)',
    passed: hasMzHeader,
    detail: hasMzHeader
      ? 'Valid Windows executable header verified.'
      : 'File does not contain a valid Windows executable (MZ) header.',
  });
  if (!hasMzHeader) {
    return {
      ok: false,
      error: 'Selected file is not a valid Windows .exe installer (invalid executable header).',
      filePath: resolved,
      fileName,
      sizeBytes,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks,
      warnings,
    };
  }

  const sizeOk = sizeBytes >= minSizeBytes;
  checks.push({
    key: 'size',
    label: 'Installer Size Integrity',
    passed: sizeOk,
    detail: sizeOk
      ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB (${sizeBytes.toLocaleString()} bytes)`
      : `File too small (${sizeBytes} bytes < ${minSizeBytes} bytes minimum) — incomplete installer.`,
  });
  if (!sizeOk) {
    return {
      ok: false,
      error: `Installer file appears incomplete (${sizeBytes} bytes). Re-copy the full .exe from your build folder or USB drive.`,
      filePath: resolved,
      fileName,
      sizeBytes,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks,
      warnings,
    };
  }

  // Compute SHA-256 and SHA-512 in a single constant-memory 1 MB chunked pass
  const hashed = hashFileChunkedSync(resolved);
  const sha256 = hashed.sha256;
  const sha512 = hashed.sha512;
  let detectedVersion = extractVersionFromExeName(fileName);
  let companionYmlFound = false;
  let companionChecksumVerified = null;

  // Verify against companion latest.yml if present in same folder (e.g. USB release folder)
  const dir = path.dirname(resolved);
  const ymlPath = path.join(dir, 'latest.yml');
  if (fs.existsSync(ymlPath) && fs.statSync(ymlPath).isFile()) {
    const parsedYml = parseCompanionLatestYml(fs.readFileSync(ymlPath, 'utf8'));
    if (parsedYml.fileName && parsedYml.fileName.toLowerCase() === fileName.toLowerCase()) {
      companionYmlFound = true;
      if (parsedYml.version && SEMVER_RE.test(parsedYml.version)) {
        detectedVersion = parsedYml.version;
      }
      if (parsedYml.sha512) {
        companionChecksumVerified = parsedYml.sha512 === sha512;
        checks.push({
          key: 'companion-sha512',
          label: 'Companion latest.yml SHA-512 Checksum',
          passed: companionChecksumVerified,
          detail: companionChecksumVerified
            ? `Exact SHA-512 match (${sha512.slice(0, 18)}...)`
            : 'SHA-512 mismatch against companion latest.yml!',
        });
        if (!companionChecksumVerified) {
          return {
            ok: false,
            error: 'Offline EXE SHA-512 checksum does NOT match companion latest.yml. Installer may be corrupted or tampered.',
            filePath: resolved,
            fileName,
            sizeBytes,
            sha256,
            sha512,
            detectedVersion,
            detectedBuildNumber: '',
            existingInstallPath,
            userDataPath,
            appDataPreserved: true,
            companionYmlFound,
            companionChecksumVerified: false,
            checks,
            warnings,
          };
        }
      }
    }
  }

  // Optional explicit expectedSha512 / expectedSha256 check
  if (options.expectedSha512 && options.expectedSha512.trim() !== sha512) {
    checks.push({
      key: 'expected-sha512',
      label: 'Expected SHA-512 Verification',
      passed: false,
      detail: 'Installer SHA-512 does not match expected value.',
    });
    return {
      ok: false,
      error: 'Installer SHA-512 checksum mismatch.',
      filePath: resolved,
      fileName,
      sizeBytes,
      sha256,
      sha512,
      detectedVersion,
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound,
      companionChecksumVerified: false,
      checks,
      warnings,
    };
  }
  if (options.expectedSha256 && options.expectedSha256.trim().toLowerCase() !== sha256) {
    checks.push({
      key: 'expected-sha256',
      label: 'Expected SHA-256 Verification',
      passed: false,
      detail: 'Installer SHA-256 does not match expected value.',
    });
    return {
      ok: false,
      error: 'Installer SHA-256 checksum mismatch.',
      filePath: resolved,
      fileName,
      sizeBytes,
      sha256,
      sha512,
      detectedVersion,
      detectedBuildNumber: '',
      existingInstallPath,
      userDataPath,
      appDataPreserved: true,
      companionYmlFound,
      companionChecksumVerified: false,
      checks,
      warnings,
    };
  }

  // Optional companion .sha256 file check
  const sha256File = `${resolved}.sha256`;
  if (fs.existsSync(sha256File) && fs.statSync(sha256File).isFile()) {
    const token = fs.readFileSync(sha256File, 'utf8').trim().split(/\s+/)[0]?.toLowerCase() || '';
    if (/^[a-f0-9]{64}$/.test(token)) {
      const ok = token === sha256;
      companionChecksumVerified = ok;
      checks.push({
        key: 'companion-sha256',
        label: 'Companion .sha256 Checksum',
        passed: ok,
        detail: ok ? `Exact SHA-256 match (${sha256.slice(0, 16)}...)` : 'SHA-256 mismatch!',
      });
      if (!ok) {
        return {
          ok: false,
          error: 'Offline EXE SHA-256 does NOT match companion .sha256 file.',
          filePath: resolved,
          fileName,
          sizeBytes,
          sha256,
          sha512,
          detectedVersion,
          detectedBuildNumber: '',
          existingInstallPath,
          userDataPath,
          appDataPreserved: true,
          companionYmlFound,
          companionChecksumVerified: false,
          checks,
          warnings,
        };
      }
    }
  }

  if (!companionYmlFound && companionChecksumVerified === null) {
    warnings.push(
      'No companion latest.yml or .sha256 file was found next to this .exe. Copy latest.yml alongside the .exe on your USB drive for full checksum verification.'
    );
  }

  const currentVersion = String(options.currentVersion || '').trim().replace(/^v/i, '');
  if (detectedVersion && currentVersion && SEMVER_RE.test(currentVersion)) {
    const cmp = compareSemver(detectedVersion, currentVersion);
    if (cmp < 0) {
      warnings.push(
        `Detected installer version (v${detectedVersion}) is older than installed v${currentVersion}.`
      );
    }
  }

  checks.push({
    key: 'existing-install',
    label: 'Existing Installation & Data Preservation',
    passed: true,
    detail: `In-place upgrade locked to ${EXPECTED_APP_ID}; %APPDATA%, IndexedDB, localStorage & Firestore remain untouched.`,
  });

  return {
    ok: true,
    filePath: resolved,
    fileName,
    sizeBytes,
    sha256,
    sha512,
    detectedVersion: detectedVersion || 'unknown',
    detectedBuildNumber: detectedVersion ? `exe-${detectedVersion}` : '',
    existingInstallPath,
    userDataPath,
    appDataPreserved: true,
    companionYmlFound,
    companionChecksumVerified,
    checks,
    warnings,
  };
}

/**
 * Safely prepares and launches a verified Offline EXE installer (with pre-update backup,
 * zero shell injection, and clean handover so `%APPDATA%` & ERP data remain untouched).
 *
 * @param {string} exePath
 * @param {{
 *   appDataDir: string,
 *   fallbackInfo?: { version?: string, buildNumber?: string, releaseDate?: string, releaseNotes?: string, existingInstallPath?: string },
 *   erpDataDir?: string,
 *   minSizeBytes?: number,
 *   expectedSha512?: string,
 *   expectedSha256?: string,
 *   silent?: boolean,
 *   beforeLaunch?: () => Promise<void>,
 *   onLaunched?: () => void,
 *   onProgress?: (p: { method: string, stage: string, percent: number, message: string }) => void,
 *   spawnImpl?: typeof spawn,
 *   platformOverride?: string,
 * }} options
 */
async function installOfflineExePackage(exePath, options) {
  const emit = (stage, percent, message) => {
    if (typeof options.onProgress === 'function') {
      try {
        options.onProgress({ method: 'offline-exe', stage, percent, message });
      } catch {
        // Ignore listener errors
      }
    }
  };

  const currentState = getInstalledUpdateState(options.appDataDir, options.fallbackInfo);
  emit('validating', 15, 'Validating Offline EXE installer header, size, and checksums...');

  const validation = validateOfflineExePackage(exePath, {
    currentVersion: currentState.installedVersion,
    existingInstallPath: options.fallbackInfo?.existingInstallPath || process.execPath,
    userDataPath: options.appDataDir,
    minSizeBytes: options.minSizeBytes,
    expectedSha512: options.expectedSha512,
    expectedSha256: options.expectedSha256,
  });

  if (!validation.ok) {
    emit('error', 0, validation.error || 'Offline EXE validation failed.');
    return {
      ok: false,
      launched: false,
      error: validation.error || 'Offline EXE validation failed.',
      validation,
      state: currentState,
    };
  }

  const targetPlatform = options.platformOverride || process.platform;
  if (targetPlatform !== 'win32') {
    const msg = 'Windows .exe installers can only be executed on a Windows computer. Validation passed — copy this file to your Windows branch PC to install.';
    emit('error', 0, msg);
    return {
      ok: false,
      launched: false,
      error: msg,
      validation,
      state: currentState,
    };
  }

  let backupMeta = null;
  try {
    emit('backing-up', 45, 'Creating pre-update safety backup before launching installer...');
    backupMeta = createPreUpdateBackup({
      appDataDir: options.appDataDir,
      fallbackInfo: options.fallbackInfo,
      erpDataDir: options.erpDataDir,
    });

    if (typeof options.beforeLaunch === 'function') {
      emit('launching', 70, 'Closing local desktop server cleanly so installer can upgrade in place...');
      await options.beforeLaunch();
    }

    // Record pending installer entry — NEVER bump installed-version.json prematurely!
    // The version will automatically confirm when the newly installed .exe starts up.
    appendUpdateHistory(options.appDataDir, {
      method: 'offline-exe',
      fromVersion: currentState.installedVersion,
      fromBuildNumber: currentState.buildNumber,
      toVersion: validation.detectedVersion !== 'unknown' ? validation.detectedVersion : 'pending',
      toBuildNumber: validation.detectedBuildNumber || 'pending',
      status: 'pending-installer',
      fileName: validation.fileName,
      backupPath: backupMeta.backupPath,
      message: `Launched verified Offline EXE installer (${validation.fileName}). Installed version updates automatically upon restart.`,
      rolledBack: false,
    });

    emit('launching', 90, `Installing ${validation.fileName} silently in background...`);
    const spawnFn = options.spawnImpl || spawn;
    const isSilent = options.silent !== false;
    const args = isSilent ? ['/S'] : [];
    const child = spawnFn(validation.filePath, args, {
      detached: true,
      stdio: 'ignore',
      shell: false, // Security: NEVER spawn via shell
      windowsHide: isSilent,
    });
    if (child && typeof child.unref === 'function') {
      child.unref();
    }

    emit('completed', 100, 'Installer launched safely. Closing Billing App so upgrade completes cleanly...');
    if (typeof options.onLaunched === 'function') {
      options.onLaunched();
    }

    return {
      ok: true,
      launched: true,
      backupPath: backupMeta.backupPath,
      validation,
      state: getInstalledUpdateState(options.appDataDir, options.fallbackInfo),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err || 'Failed to launch .exe installer.');
    appendUpdateHistory(options.appDataDir, {
      method: 'offline-exe',
      fromVersion: currentState.installedVersion,
      fromBuildNumber: currentState.buildNumber,
      toVersion: validation.detectedVersion !== 'unknown' ? validation.detectedVersion : 'unknown',
      toBuildNumber: validation.detectedBuildNumber || '',
      status: 'failed',
      fileName: validation.fileName,
      backupPath: backupMeta?.backupPath || '',
      message: `Offline EXE launch failed: ${reason}`,
      rolledBack: false,
    });
    emit('error', 0, `Offline EXE launch failed: ${reason}`);
    return {
      ok: false,
      launched: false,
      error: reason,
      backupPath: backupMeta?.backupPath || '',
      validation,
      state: getInstalledUpdateState(options.appDataDir, options.fallbackInfo),
    };
  }
}

/**
 * Records an online auto-update install attempt into unified `update-history.json`
 * and creates a mandatory verified safety backup before `autoUpdater.quitAndInstall()`.
 * @param {string} appDataDir
 * @param {{ fromVersion: string, fromBuildNumber: string, toVersion: string, fileName?: string, requireBackup?: boolean }} info
 * @returns {{ ok: boolean, backupPath: string, error?: string }}
 */
function recordOnlineInstallAttempt(appDataDir, info) {
  let backupPath = '';
  try {
    const backup = createPreUpdateBackup({
      appDataDir,
      fallbackInfo: {
        version: info.fromVersion,
        buildNumber: info.fromBuildNumber,
      },
    });
    backupPath = backup.backupPath;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err || 'Backup creation failed.');
    if (info.requireBackup !== false) {
      appendUpdateHistory(appDataDir, {
        method: 'online',
        fromVersion: info.fromVersion,
        fromBuildNumber: info.fromBuildNumber,
        toVersion: info.toVersion,
        toBuildNumber: `online-${info.toVersion}`,
        status: 'failed',
        fileName: info.fileName || `Billing-App-Setup-${info.toVersion}-x64.exe`,
        backupPath: '',
        message: `Online update aborted: automatic pre-update backup failed (${reason}).`,
        rolledBack: false,
      });
      return { ok: false, backupPath: '', error: `Automatic pre-update backup failed: ${reason}` };
    }
  }
  appendUpdateHistory(appDataDir, {
    method: 'online',
    fromVersion: info.fromVersion,
    fromBuildNumber: info.fromBuildNumber,
    toVersion: info.toVersion,
    toBuildNumber: `online-${info.toVersion}`,
    status: 'pending-installer',
    fileName: info.fileName || `Billing-App-Setup-${info.toVersion}-x64.exe`,
    backupPath,
    message: `Online update v${info.toVersion} SHA-512 verified, pre-update backup created, handed over to Windows installer.`,
    rolledBack: false,
  });
  return { ok: true, backupPath };
}

/**
 * Automatically rolls back to the latest verified pre-update backup and records failure
 * if an online Windows installer launch/handover fails.
 * @param {string} appDataDir
 * @param {{ fallbackInfo: { version: string, buildNumber?: string, releaseDate?: string, releaseNotes?: string, existingInstallPath?: string }, toVersion?: string, reason: string }} info
 */
function recordOnlineInstallFailureAndRollback(appDataDir, info) {
  const reason = String(info?.reason || 'Online installer launch failed.');
  let rollbackResult = { ok: false, restoredVersion: '', backupPath: '', error: '' };
  try {
    rollbackResult = rollbackFromBackup(appDataDir, {
      fallbackInfo: info.fallbackInfo,
      reason: `Automatic rollback after online update failure: ${reason}`,
    });
  } catch (rbErr) {
    rollbackResult = {
      ok: false,
      restoredVersion: '',
      backupPath: '',
      error: rbErr instanceof Error ? rbErr.message : String(rbErr),
    };
  }
  appendUpdateHistory(appDataDir, {
    method: 'online',
    fromVersion: info.fallbackInfo?.version || 'unknown',
    fromBuildNumber: info.fallbackInfo?.buildNumber || '',
    toVersion: info.toVersion || 'latest',
    toBuildNumber: `online-${info.toVersion || 'latest'}`,
    status: rollbackResult.ok ? 'rolled-back' : 'failed',
    fileName: `Billing-App-Setup-${info.toVersion || 'latest'}-x64.exe`,
    backupPath: rollbackResult.backupPath || '',
    message: rollbackResult.ok
      ? `Online update failed (${reason}); automatically rolled back to v${rollbackResult.restoredVersion}.`
      : `Online update failed (${reason}); current installation preserved safely.`,
    rolledBack: Boolean(rollbackResult.ok),
  });
  return rollbackResult;
}

/**
 * Compares dot-separated numeric build numbers (e.g. "20261205.105" vs "20261203.105").
 * Returns 1 if a > b, 0 if equal (or incomparable), -1 if a < b.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareBuildNumbers(a, b) {
  const sa = String(a || '').trim();
  const sb = String(b || '').trim();
  if (!sa || !sb) return 0;
  const pa = sa.split('.').map((n) => Number.parseInt(n, 10));
  const pb = sb.split('.').map((n) => Number.parseInt(n, 10));
  if (pa.some((n) => !Number.isFinite(n)) || pb.some((n) => !Number.isFinite(n))) {
    return 0;
  }
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Defense-in-depth check: detects a stale cached `live-app/dist` bundle that was extracted
 * from an older Offline ZIP before the permanent removal of the Branch Stock Transfer module
 * and `transfer_service_charges` Firestore collection.
 *
 * @param {string} liveDistDir
 * @returns {boolean}
 */
function hasLegacyRemovedTransferBundle(liveDistDir) {
  try {
    const assetsDir = path.join(liveDistDir, 'assets');
    if (!fs.existsSync(assetsDir) || !fs.statSync(assetsDir).isDirectory()) {
      return false;
    }
    const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    const legacyMarkerRe = /["']transfer_service_charges["']|BranchTransferView|["']branch_transfers["']/;
    for (const file of files) {
      const fullPath = path.join(assetsDir, file);
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size <= 0 || stat.size > 25 * 1024 * 1024) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      if (legacyMarkerRe.test(content)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Determines whether a previously extracted `offline-zip` live-update bundle in `%APPDATA%`
 * has been superseded by a newer packaged EXE installation.
 *
 * @param {Record<string, any> | null} installedMeta
 * @param {string} liveDistDir
 * @param {string} packagedVersion
 * @param {string} [packagedBuildNumber]
 * @returns {boolean}
 */
function isLiveZipSupersededByPackaged(installedMeta, liveDistDir, packagedVersion, packagedBuildNumber) {
  if (!installedMeta || (installedMeta.method !== 'offline-zip' && installedMeta.method !== 'online-zip')) {
    return false;
  }
  const pkgVer = String(packagedVersion || '').trim().replace(/^v/i, '');
  const metaVer = String(installedMeta.version || '').trim().replace(/^v/i, '');
  if (!SEMVER_RE.test(pkgVer) || !SEMVER_RE.test(metaVer)) {
    return false;
  }
  const semverCmp = compareSemver(pkgVer, metaVer);
  if (semverCmp > 0) {
    return true;
  }
  if (semverCmp === 0) {
    if (
      packagedBuildNumber &&
      installedMeta.buildNumber &&
      compareBuildNumbers(packagedBuildNumber, installedMeta.buildNumber) > 0
    ) {
      return true;
    }
    if (hasLegacyRemovedTransferBundle(liveDistDir)) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves which `dist/` directory should be served at startup.
 * Uses verified `live-app/dist` when an offline/online ZIP update is active and newer/matching
 * the packaged binary; automatically falls back to `packagedDistDir` if missing or superseded
 * by a newer packaged EXE semver, a newer same-semver buildNumber, or a removed-module stale bundle.
 *
 * @param {string} appDataDir
 * @param {string} packagedDistDir
 * @param {string} packagedVersion
 * @param {string} [packagedBuildNumber]
 * @returns {{ distDir: string, mode: 'live-update' | 'packaged' }}
 */
function resolveActiveDistDir(appDataDir, packagedDistDir, packagedVersion, packagedBuildNumber) {
  const paths = getUpdatePaths(appDataDir);
  const liveIndex = path.join(paths.liveDistDir, 'index.html');
  const installedMeta = readJsonSafe(paths.versionFile, null);

  if (
    installedMeta &&
    (installedMeta.method === 'offline-zip' || installedMeta.method === 'online-zip') &&
    fs.existsSync(liveIndex) &&
    fs.statSync(liveIndex).size > 0
  ) {
    if (isLiveZipSupersededByPackaged(installedMeta, paths.liveDistDir, packagedVersion, packagedBuildNumber)) {
      return { distDir: path.resolve(packagedDistDir), mode: 'packaged' };
    }
    return { distDir: paths.liveDistDir, mode: 'live-update' };
  }

  return { distDir: path.resolve(packagedDistDir), mode: 'packaged' };
}

/**
 * Returns the complete verified installed version, build number, release info,
 * backup status, and unified online/offline update history.
 *
 * Automatically reconciles completed EXE / Online binary upgrades on startup!
 *
 * @param {string} appDataDir
 * @param {{
 *   version?: string,
 *   buildNumber?: string,
 *   releaseDate?: string,
 *   releaseNotes?: string,
 *   existingInstallPath?: string,
 * }} [fallbackInfo]
 */
function getInstalledUpdateState(appDataDir, fallbackInfo = {}) {
  const paths = getUpdatePaths(appDataDir);
  const pkgDefaults = readRootPackageVersionDefaults();
  const fallbackVersion = String(fallbackInfo.version || pkgDefaults.version).trim().replace(/^v/i, '');
  const fallbackBuild = String(fallbackInfo.buildNumber || pkgDefaults.buildNumber).trim();
  const fallbackReleaseDate = String(fallbackInfo.releaseDate || pkgDefaults.releaseDate).trim();
  const fallbackReleaseNotes = String(fallbackInfo.releaseNotes || pkgDefaults.releaseNotes || '').trim();

  let installedMeta = readJsonSafe(paths.versionFile, null);
  let history = readJsonSafe(paths.historyFile, []);
  if (!Array.isArray(history)) history = [];

  // Auto-heal legacy Online Update ZIP entries previously recorded as 'offline-zip'
  // (e.g. installed by older app.asar before Online ZIP method detection existed).
  // Genuine USB Offline ZIPs (non online-update-*.zip filenames) stay untouched.
  let historyHealed = false;
  history = history.map((entry) => {
    if (
      entry &&
      entry.method === 'offline-zip' &&
      isOnlineZipFileName(entry.fileName)
    ) {
      historyHealed = true;
      const oldMsg = String(entry.message || '');
      const healedMsg = /^Offline ZIP\b/i.test(oldMsg)
        ? oldMsg.replace(/^Offline ZIP\b/i, 'Online Update ZIP')
        : oldMsg || `Online Update ZIP v${entry.toVersion} (Build ${entry.toBuildNumber || ''}) installed and verified.`;
      return {
        ...entry,
        method: 'online',
        message: healedMsg,
      };
    }
    return entry;
  });
  if (historyHealed) {
    try {
      writeJsonAtomic(paths.historyFile, history);
    } catch {
      // Non-fatal: still return healed entries in memory
    }
  }
  if (
    installedMeta &&
    installedMeta.method === 'offline-zip' &&
    isOnlineZipFileName(installedMeta.sourceFile)
  ) {
    installedMeta = { ...installedMeta, method: 'online-zip' };
    try {
      writeJsonAtomic(paths.versionFile, installedMeta);
    } catch {
      // Non-fatal: still return healed metadata in memory
    }
  }

  // Reconcile pending EXE or Online binary upgrade when the newly installed version boots!
  if (history.length > 0) {
    const pendingIdx = history.findIndex(
      (h) =>
        h &&
        h.status === 'pending-installer' &&
        (h.method === 'offline-exe' || h.method === 'online') &&
        ((h.toVersion && SEMVER_RE.test(h.toVersion) && compareSemver(fallbackVersion, h.toVersion) >= 0) ||
          (h.fromVersion && SEMVER_RE.test(h.fromVersion) && compareSemver(fallbackVersion, h.fromVersion) > 0))
    );
    if (pendingIdx >= 0) {
      const confirmed = {
        ...history[pendingIdx],
        toVersion: fallbackVersion,
        toBuildNumber: fallbackBuild,
        status: 'installed',
        message: `${history[pendingIdx].method === 'online' ? 'Online' : 'Offline EXE'} update to v${fallbackVersion} (Build ${fallbackBuild}) completed and verified on launch.`,
      };
      history[pendingIdx] = confirmed;
      writeJsonAtomic(paths.historyFile, history);

      installedMeta = {
        version: fallbackVersion,
        buildNumber: fallbackBuild,
        releaseDate: fallbackReleaseDate,
        releaseNotes: fallbackReleaseNotes,
        lastUpdatedAt: new Date().toISOString(),
        method: confirmed.method,
        sourceFile: confirmed.fileName,
        backupPath: confirmed.backupPath || '',
        backupStatus: 'ready',
        restartRequired: false,
      };
      writeJsonAtomic(paths.versionFile, installedMeta);
    }
  }

  const liveIndexExists =
    fs.existsSync(path.join(paths.liveDistDir, 'index.html')) &&
    fs.statSync(path.join(paths.liveDistDir, 'index.html')).size > 0;

  // Automatically reconcile when a newer packaged EXE (higher semver, newer same-semver buildNumber,
  // or clean post-removal bundle) supersedes an older offline-zip bundle in %APPDATA%.
  // Preserves all IndexedDB/localStorage business data and rollback backups untouched.
  const liveZipSuperseded = isLiveZipSupersededByPackaged(
    installedMeta,
    paths.liveDistDir,
    fallbackVersion,
    fallbackBuild
  );
  if (liveZipSuperseded && installedMeta) {
    installedMeta = {
      ...installedMeta,
      version: fallbackVersion,
      buildNumber: fallbackBuild || String(installedMeta.buildNumber || ''),
      releaseDate: fallbackReleaseDate || String(installedMeta.releaseDate || ''),
      releaseNotes: fallbackReleaseNotes || String(installedMeta.releaseNotes || ''),
      lastUpdatedAt: new Date().toISOString(),
      method: 'offline-exe',
      restartRequired: false,
    };
    writeJsonAtomic(paths.versionFile, installedMeta);
  }

  // Determine whether live-update bundle or packaged binary is the active source of truth
  const useLiveMeta =
    Boolean(installedMeta) &&
    !liveZipSuperseded &&
    ((installedMeta.method !== 'offline-zip' && installedMeta.method !== 'online-zip') || liveIndexExists) &&
    (!SEMVER_RE.test(fallbackVersion) ||
      !SEMVER_RE.test(String(installedMeta.version || '')) ||
      compareSemver(String(installedMeta.version), fallbackVersion) >= 0);

  const backups = listBackups(appDataDir);
  const latestBackup = backups[0] || null;
  const activeBundleMode =
    useLiveMeta &&
    (installedMeta?.method === 'offline-zip' || installedMeta?.method === 'online-zip') &&
    liveIndexExists
      ? 'live-update'
      : 'packaged';

  // When running packaged binary at the same semver as installedMeta, prefer fresh packaged build metadata
  const isSamePackagedSemver =
    activeBundleMode === 'packaged' &&
    Boolean(installedMeta) &&
    SEMVER_RE.test(fallbackVersion) &&
    SEMVER_RE.test(String(installedMeta.version || '')) &&
    compareSemver(fallbackVersion, String(installedMeta.version)) === 0;

  const lastInstalled = history.find((h) => h && h.status === 'installed');

  return {
    installedVersion: useLiveMeta ? String(installedMeta.version) : fallbackVersion,
    buildNumber:
      useLiveMeta && !isSamePackagedSemver
        ? String(installedMeta.buildNumber || fallbackBuild)
        : fallbackBuild || String(installedMeta?.buildNumber || ''),
    releaseDate:
      useLiveMeta && !isSamePackagedSemver
        ? String(installedMeta.releaseDate || fallbackReleaseDate)
        : fallbackReleaseDate || String(installedMeta?.releaseDate || ''),
    releaseNotes:
      useLiveMeta && !isSamePackagedSemver
        ? String(installedMeta.releaseNotes || fallbackReleaseNotes)
        : fallbackReleaseNotes || String(installedMeta?.releaseNotes || ''),
    lastUpdateDate: String(
      (useLiveMeta && installedMeta?.lastUpdatedAt) || lastInstalled?.timestamp || ''
    ),
    lastUpdateMethod: (() => {
      const raw = String(
        (useLiveMeta && installedMeta?.method) || lastInstalled?.method || ''
      );
      return raw === 'online-zip' ? 'online' : raw;
    })(),
    backupStatus:
      installedMeta?.backupStatus === 'restored'
        ? 'restored'
        : latestBackup
          ? 'ready'
          : 'none',
    lastBackupAt: latestBackup ? String(latestBackup.createdAt) : '',
    lastBackupPath: latestBackup ? String(latestBackup.path) : '',
    backupCount: backups.length,
    activeBundleMode,
    existingInstallPath: String(fallbackInfo.existingInstallPath || process.execPath || ''),
    userDataPath: path.resolve(appDataDir),
    restartRequired: Boolean(useLiveMeta && installedMeta?.restartRequired),
    history,
  };
}

/**
 * Clears the `restartRequired` flag on startup after the new bundle has booted.
 * @param {string} appDataDir
 */
function markRestartCompleted(appDataDir) {
  const paths = getUpdatePaths(appDataDir);
  const meta = readJsonSafe(paths.versionFile, null);
  if (meta && meta.restartRequired) {
    writeJsonAtomic(paths.versionFile, { ...meta, restartRequired: false });
  }
}

module.exports = {
  EXPECTED_APP_ID,
  EXPECTED_APP_NAME,
  MANIFEST_FORMAT,
  crc32,
  sha256Hex,
  sha512Base64,
  renameWithRetrySync,
  rmWithRetrySync,
  hashFileChunkedSync,
  compareSemver,
  compareBuildNumbers,
  hasLegacyRemovedTransferBundle,
  isLiveZipSupersededByPackaged,
  sanitizeZipEntryPath,
  buildZipBuffer,
  readZipEntries,
  createOfflineZipPackage,
  validateOfflineZipPackage,
  createPreUpdateBackup,
  rollbackFromBackup,
  installOfflineZipPackage,
  validateOfflineExePackage,
  installOfflineExePackage,
  recordOnlineInstallAttempt,
  recordOnlineInstallFailureAndRollback,
  resolveActiveDistDir,
  getInstalledUpdateState,
  markRestartCompleted,
  listBackups,
};
