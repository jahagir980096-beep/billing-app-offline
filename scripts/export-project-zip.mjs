#!/usr/bin/env node
/**
 * MY ERP SHOP — Clean Full Project ZIP Exporter
 *
 * Exports the complete, updated MY ERP SHOP workspace (source code, updated package.json,
 * synchronized package-lock.json, version-meta.json, Electron config, icons, scripts,
 * Firebase rules/config) into `release-exports/MY-ERP-SHOP-Project-v<version>.zip` + `.sha256`.
 *
 * Strictly excludes:
 *   - node_modules/, dist/, release/, release-dev/, release-exports/, firebase-updates/
 *   - .erp-data/, .erp-backups/, .backups/, .aistudio/, .git/, .vite/, .cache/, workspace/
 *   - .env / local secrets / OS temp files
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT = path.resolve(__dirname, '..');

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  'release',
  'release-dev',
  'release-exports',
  'firebase-updates',
  '.erp-data',
  '.erp-backups',
  '.backups',
  '.aistudio',
  '.git',
  '.vite',
  '.cache',
  'coverage',
  'tmp',
  'workspace',
]);

const EXCLUDED_FILES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.DS_Store',
  'Thumbs.db',
  'bun.lock',
  'bun.lockb',
]);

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

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const d = date instanceof Date ? date : new Date();
  const year = Math.max(1980, d.getFullYear());
  const dosTime =
    ((d.getHours() & 0x1f) << 11) |
    ((d.getMinutes() & 0x3f) << 5) |
    ((Math.floor(d.getSeconds() / 2) & 0x1f));
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((d.getMonth() + 1) & 0x0f) << 5) |
    (d.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds a standards-compliant ZIP buffer (DEFLATE when beneficial, STORE otherwise).
 */
export function buildZipArchiveBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const rawBuf = entry.data;
    const checksum = crc32(rawBuf);
    const deflated = rawBuf.length > 64 ? zlib.deflateRawSync(rawBuf, { level: 6 }) : rawBuf;
    const useDeflate = deflated.length < rawBuf.length;
    const payload = useDeflate ? deflated : rawBuf;
    const method = useDeflate ? 8 : 0;
    const { dosTime, dosDate } = toDosTimeDate(entry.mtime);

    // Local File Header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function collectProjectFiles(rootDir, currentRel = '', acc = []) {
  const absDir = currentRel ? path.join(rootDir, currentRel) : rootDir;
  const items = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));

  for (const item of items) {
    const relPath = currentRel ? `${currentRel}/${item.name}` : item.name;
    const absPath = path.join(rootDir, relPath);

    if (item.isSymbolicLink()) continue;

    if (item.isDirectory()) {
      if (EXCLUDED_DIRS.has(item.name)) continue;
      if (
        relPath === 'public/assets/aistudio' ||
        relPath === 'android/.gradle' ||
        relPath === 'android/build' ||
        relPath === 'android/app/build' ||
        relPath === 'android/app/src/main/assets/public'
      ) {
        continue;
      }
      collectProjectFiles(rootDir, relPath, acc);
      continue;
    }

    if (item.isFile()) {
      if (EXCLUDED_FILES.has(item.name)) continue;
      if (item.name.endsWith('.log') || item.name.endsWith('.jks') || item.name.endsWith('.keystore')) continue;
      if (relPath === 'android/local.properties') continue;
      if (item.name.startsWith('.env.') && item.name !== '.env.example') continue;
      const stat = fs.statSync(absPath);
      acc.push({
        relPath,
        absPath,
        mtime: stat.mtime,
        size: stat.size,
      });
    }
  }
  return acc;
}

export function exportProjectZip(rootDir = ROOT) {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = String(pkg.version || '1.0.0').trim();
  const rootFolderName = `my-shop-erp-v${version}`;

  const files = collectProjectFiles(rootDir);
  const entries = files.map((f) => ({
    name: `${rootFolderName}/${f.relPath}`,
    data: fs.readFileSync(f.absPath),
    mtime: f.mtime,
  }));

  const zipBuf = buildZipArchiveBuffer(entries);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

  const outDir = path.join(rootDir, 'release-exports');
  fs.mkdirSync(outDir, { recursive: true });

  const fileName = `MY-ERP-SHOP-v${version}.zip`;
  const zipPath = path.join(outDir, fileName);
  const shaPath = `${zipPath}.sha256`;

  fs.writeFileSync(zipPath, zipBuf);
  fs.writeFileSync(shaPath, `${sha256}  ${fileName}\n`, 'utf8');

  return {
    version,
    fileName,
    zipPath,
    shaPath,
    sha256,
    fileCount: entries.length,
    sizeBytes: zipBuf.length,
    includedPaths: files.map((f) => f.relPath),
  };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  const result = exportProjectZip(ROOT);
  console.log('\n============================================================');
  console.log('MY ERP SHOP — Clean Updated Project ZIP Exported');
  console.log('============================================================');
  console.log(`Version        : v${result.version}`);
  console.log(`File Name      : ${result.fileName}`);
  console.log(`ZIP Path       : ${result.zipPath}`);
  console.log(`SHA-256 File   : ${result.shaPath}`);
  console.log(`Files Included : ${result.fileCount}`);
  console.log(`Archive Size   : ${(result.sizeBytes / (1024 * 1024)).toFixed(2)} MB (${result.sizeBytes} bytes)`);
  console.log(`SHA-256        : ${result.sha256}`);
  console.log('============================================================\n');
}
