'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BACKUP_FOLDER_NAME = 'MY_ERP_BACKUPS';
const VAULT_FOLDER_NAME = '.vault';
const HISTORY_FILE_NAME = 'backup-history.json';
const MAX_DISK_HISTORY = 365;

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isValidXlsxZipBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 128 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  );
}

function sanitizeDailyFileName(fileName, dateYmd) {
  if (typeof fileName === 'string' && /^ERP_BACKUP_\d{4}-\d{2}-\d{2}\.xlsx$/.test(fileName.trim())) {
    return fileName.trim();
  }
  const safeDate =
    typeof dateYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd.trim())
      ? dateYmd.trim()
      : new Date().toISOString().slice(0, 10);
  return `ERP_BACKUP_${safeDate}.xlsx`;
}

function getBackupPaths(baseDir) {
  const folderPath = path.join(baseDir, BACKUP_FOLDER_NAME);
  const vaultPath = path.join(folderPath, VAULT_FOLDER_NAME);
  const historyPath = path.join(vaultPath, HISTORY_FILE_NAME);
  return { folderPath, vaultPath, historyPath };
}

function safeMakeWritable(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.chmodSync(filePath, 0o644);
    }
  } catch {
    // Ignore on filesystems without chmod support
  }
}

function safeMakeReadOnly(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      fs.chmodSync(filePath, 0o444);
      return true;
    }
  } catch {
    // Ignore on filesystems without chmod support
  }
  return false;
}

function writeBufferAtomic(targetPath, buffer, options = {}) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeSync(fd, buffer, 0, buffer.length, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    // Re-read temp file from disk and verify exact hash before atomic rename
    const writtenBuf = fs.readFileSync(tmpPath);
    if (writtenBuf.length !== buffer.length) {
      throw new Error('Disk write verification failed: truncated temp file.');
    }
    if (options.expectedSha256 && sha256Buffer(writtenBuf) !== options.expectedSha256) {
      throw new Error('Disk write verification failed: SHA-256 mismatch on temp file.');
    }

    safeMakeWritable(targetPath);
    fs.renameSync(tmpPath, targetPath);

    if (options.readOnly) {
      safeMakeReadOnly(targetPath);
    }
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

function readDiskHistory(historyPath) {
  try {
    if (!fs.existsSync(historyPath)) return [];
    const raw = fs.readFileSync(historyPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeDiskHistory(historyPath, entries) {
  const trimmed = Array.isArray(entries) ? entries.slice(0, MAX_DISK_HISTORY) : [];
  const buf = Buffer.from(JSON.stringify(trimmed, null, 2), 'utf8');
  writeBufferAtomic(historyPath, buf, { readOnly: false });
}

/**
 * Atomically save a daily Excel (.xlsx) backup into MY_ERP_BACKUPS/ERP_BACKUP_YYYY-MM-DD.xlsx
 * with strict temp-file verification, same-day vault archiving, immutable vault mirror,
 * SHA-256 integrity manifest, and OS read-only lock.
 *
 * NEVER deletes or overwrites previous days' backups.
 */
function saveDailyExcelAtomic(baseDir, payload) {
  try {
    const safePayload = payload && typeof payload === 'object' ? payload : {};
    const base64 = typeof safePayload.base64Content === 'string' ? safePayload.base64Content.trim() : '';
    if (!base64) {
      return { ok: false, error: 'Empty Excel backup payload.' };
    }

    const buffer = Buffer.from(base64, 'base64');
    if (!isValidXlsxZipBuffer(buffer)) {
      return { ok: false, error: 'Corrupt or invalid .xlsx ZIP header rejected before writing to disk.' };
    }

    const actualSha256 = sha256Buffer(buffer);
    if (
      typeof safePayload.sha256 === 'string' &&
      safePayload.sha256.trim() &&
      safePayload.sha256.trim().toLowerCase() !== actualSha256.toLowerCase()
    ) {
      return {
        ok: false,
        error: `SHA-256 verification failed before write (expected ${safePayload.sha256.slice(0, 12)}, got ${actualSha256.slice(0, 12)}).`,
      };
    }

    const meta = safePayload.metadata && typeof safePayload.metadata === 'object' ? safePayload.metadata : {};
    const rawBranchScope = typeof meta.branchId === 'string' ? meta.branchId.trim() : '';
    const safeBranchSubdir =
      rawBranchScope && rawBranchScope !== 'ALL'
        ? rawBranchScope.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)
        : '';
    const { folderPath: rootFolderPath, vaultPath: rootVaultPath, historyPath } = getBackupPaths(baseDir);
    const folderPath = safeBranchSubdir ? path.join(rootFolderPath, 'branches', safeBranchSubdir) : rootFolderPath;
    const vaultPath = safeBranchSubdir ? path.join(rootVaultPath, 'branches', safeBranchSubdir) : rootVaultPath;
    fs.mkdirSync(folderPath, { recursive: true });
    fs.mkdirSync(vaultPath, { recursive: true });

    const fileName = sanitizeDailyFileName(safePayload.fileName, safePayload.dateYmd);
    const finalPath = path.join(folderPath, fileName);
    const vaultMirrorPath = path.join(vaultPath, fileName);

    // If today's file already exists and is valid, preserve a versioned copy in .vault/ before atomic swap
    let archivedPreviousPath;
    if (fs.existsSync(finalPath)) {
      try {
        const existingBuf = fs.readFileSync(finalPath);
        if (isValidXlsxZipBuffer(existingBuf)) {
          const existingHash = sha256Buffer(existingBuf);
          if (existingHash !== actualSha256) {
            const stamp = new Date().toISOString().replace(/[:.]/g, '').slice(11, 17);
            const versionedName = fileName.replace(/\.xlsx$/i, `_v${stamp}.xlsx`);
            const versionedPath = path.join(vaultPath, versionedName);
            writeBufferAtomic(versionedPath, existingBuf, {
              expectedSha256: existingHash,
              readOnly: true,
            });
            archivedPreviousPath = versionedPath;
          }
        }
      } catch {
        // Proceed safely without destroying anything
      }
    }

    // 1. Atomic write + fsync + hash verify + read-only lock to MY_ERP_BACKUPS/ERP_BACKUP_YYYY-MM-DD.xlsx
    writeBufferAtomic(finalPath, buffer, {
      expectedSha256: actualSha256,
      readOnly: true,
    });

    // 2. Write immutable vault mirror copy + .sha256 digest in .vault/
    writeBufferAtomic(vaultMirrorPath, buffer, {
      expectedSha256: actualSha256,
      readOnly: true,
    });
    const shaFilePath = path.join(vaultPath, `${fileName}.sha256`);
    writeBufferAtomic(shaFilePath, Buffer.from(`${actualSha256}  ${fileName}\n`, 'utf8'), {
      readOnly: false,
    });

    // 3. Record verified entry in backup-history.json
    const history = readDiskHistory(historyPath);
    const entry = {
      ...meta,
      id: meta.id || `xlbk_${Date.now()}`,
      backupDate: meta.backupDate || fileName.replace('ERP_BACKUP_', '').replace('.xlsx', ''),
      timestamp: meta.timestamp || new Date().toISOString(),
      fileName,
      fileSizeBytes: buffer.length,
      sha256: actualSha256,
      status: meta.status || 'verified',
      readOnlyProtected: true,
      vaultCopySaved: true,
      vaultCopyPath: vaultMirrorPath,
      diskPath: finalPath,
      mode: 'electron-disk',
    };
    writeDiskHistory(historyPath, [entry, ...history.filter((e) => e.id !== entry.id)]);

    return {
      ok: true,
      diskPath: finalPath,
      vaultCopyPath: vaultMirrorPath,
      archivedPreviousPath,
      fileSizeBytes: buffer.length,
      sha256: actualSha256,
      readOnlyLocked: true,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save daily Excel backup.',
    };
  }
}

/**
 * Verify a specific daily Excel backup file on disk against ZIP integrity & stored SHA-256.
 * If corrupt/tampered and a valid immutable copy exists in .vault/, automatically restores it.
 */
function verifyDailyExcelFileOnDisk(baseDir, fileName, options = { autoRecoverFromVault: true }) {
  try {
    const { folderPath, vaultPath, historyPath } = getBackupPaths(baseDir);
    const safeName = sanitizeDailyFileName(fileName);
    const finalPath = path.join(folderPath, safeName);
    const vaultMirrorPath = path.join(vaultPath, safeName);
    const shaFilePath = path.join(vaultPath, `${safeName}.sha256`);

    let expectedSha256;
    if (fs.existsSync(shaFilePath)) {
      expectedSha256 = fs.readFileSync(shaFilePath, 'utf8').trim().split(/\s+/)[0];
    } else {
      const history = readDiskHistory(historyPath);
      const match = history.find((e) => e.fileName === safeName && (e.status === 'verified' || e.status === 'recovered'));
      expectedSha256 = match?.sha256;
    }

    let isValid = false;
    let actualSha256 = '';
    if (fs.existsSync(finalPath)) {
      const buf = fs.readFileSync(finalPath);
      actualSha256 = sha256Buffer(buf);
      const zipOk = isValidXlsxZipBuffer(buf);
      const hashOk = !expectedSha256 || expectedSha256.toLowerCase() === actualSha256.toLowerCase();
      isValid = zipOk && hashOk;
    }

    if (isValid) {
      return {
        ok: true,
        valid: true,
        corrupt: false,
        sha256: actualSha256,
        expectedSha256,
        recoveredFromVault: false,
      };
    }

    // Corrupt or missing primary file: attempt recovery from immutable .vault/ mirror
    if (options.autoRecoverFromVault && fs.existsSync(vaultMirrorPath)) {
      const vaultBuf = fs.readFileSync(vaultMirrorPath);
      const vaultSha = sha256Buffer(vaultBuf);
      const vaultZipOk = isValidXlsxZipBuffer(vaultBuf);
      const vaultHashOk = !expectedSha256 || expectedSha256.toLowerCase() === vaultSha.toLowerCase();
      if (vaultZipOk && vaultHashOk) {
        writeBufferAtomic(finalPath, vaultBuf, {
          expectedSha256: vaultSha,
          readOnly: true,
        });
        const history = readDiskHistory(historyPath);
        writeDiskHistory(historyPath, [
          {
            id: `xlrec_${Date.now()}`,
            backupDate: safeName.replace('ERP_BACKUP_', '').replace('.xlsx', ''),
            timestamp: new Date().toISOString(),
            fileName: safeName,
            trigger: 'recovery',
            branchId: 'ALL',
            branchName: 'ALL BRANCHES',
            totalRecords: 0,
            dbRecordCount: 0,
            excelRecordCount: 0,
            recordCountMatched: true,
            sheetCount: 0,
            fileSizeBytes: vaultBuf.length,
            status: 'recovered',
            sha256: vaultSha,
            payloadHash: '',
            readOnlyProtected: true,
            vaultCopySaved: true,
            vaultCopyPath: vaultMirrorPath,
            diskPath: finalPath,
            mode: 'electron-disk',
          },
          ...history,
        ]);
        return {
          ok: true,
          valid: true,
          corrupt: true,
          sha256: vaultSha,
          expectedSha256,
          recoveredFromVault: true,
        };
      }
    }

    return {
      ok: true,
      valid: false,
      corrupt: true,
      sha256: actualSha256,
      expectedSha256,
      recoveredFromVault: false,
      error: 'Excel backup file is corrupt or tampered and no valid vault copy was found.',
    };
  } catch (err) {
    return {
      ok: false,
      valid: false,
      corrupt: true,
      error: err instanceof Error ? err.message : 'Verification failed.',
    };
  }
}

/**
 * Startup scan & power-failure recovery:
 * 1. Cleans up any leftover orphaned *.tmp files from sudden power cuts/crashes.
 * 2. Verifies existing ERP_BACKUP_*.xlsx files and auto-recovers corrupt files from .vault/.
 * 3. Returns complete backup history and diagnostic counts.
 */
function scanAndListDailyExcelHistory(baseDir) {
  try {
    const { folderPath, vaultPath, historyPath } = getBackupPaths(baseDir);
    fs.mkdirSync(folderPath, { recursive: true });
    fs.mkdirSync(vaultPath, { recursive: true });

    const orphanedTempFilesCleaned = [];
    const corruptFilesDetected = [];

    const dirEntries = fs.readdirSync(folderPath);
    for (const name of dirEntries) {
      if (name.endsWith('.tmp')) {
        try {
          fs.unlinkSync(path.join(folderPath, name));
          orphanedTempFilesCleaned.push(name);
        } catch {
          // ignore
        }
        continue;
      }
      if (/^ERP_BACKUP_\d{4}-\d{2}-\d{2}\.xlsx$/.test(name)) {
        const check = verifyDailyExcelFileOnDisk(baseDir, name, { autoRecoverFromVault: true });
        if (check.corrupt) {
          corruptFilesDetected.push(name);
        }
      }
    }

    const entries = readDiskHistory(historyPath);
    return {
      ok: true,
      folderPath,
      entries,
      orphanedTempFilesCleaned,
      corruptFilesDetected,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to list daily Excel backups.',
    };
  }
}

module.exports = {
  BACKUP_FOLDER_NAME,
  VAULT_FOLDER_NAME,
  saveDailyExcelAtomic,
  verifyDailyExcelFileOnDisk,
  scanAndListDailyExcelHistory,
  sha256Buffer,
  isValidXlsxZipBuffer,
};
