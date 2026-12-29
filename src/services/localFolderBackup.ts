// Local PC Backup Folder Service (File System Access API + IndexedDB handle persistence)
// Allows users to select a folder on any local drive (e.g. C:\ or D:\), persists the
// FileSystemDirectoryHandle in IndexedDB, and writes lightweight JSON backups directly
// into that folder with clean automatic .json file download fallback.

import { getQatarTodayYmd } from '../utils/qatarDate';
import { createZip } from '../utils/zipStore';
import { buildProtectedDailyExcelBackup } from './dailyExcelBackupService';
import { isLegacyDummyBranch } from '../utils/dummySeedGuard';

const HANDLE_DB_NAME = 'my_shop_erp_local_backup_handles_v1';
const HANDLE_DB_VERSION = 2;
const HANDLE_STORE_NAME = 'handles';
const SNAPSHOT_STORE_NAME = 'snapshots';
const HANDLE_KEY = 'backup_folder';
const META_STORAGE_KEY = 'my_erp_local_backup_meta_v1';

export interface LocalBackupFolderMeta {
  folderName: string;
  lastBackupAt?: string;
  lastBackupFileName?: string;
}

export interface LocalBackupFolderStatus {
  supported: boolean;
  hasHandle: boolean;
  folderName: string | null;
  permission: 'granted' | 'prompt' | 'denied' | 'none';
  lastBackupAt?: string;
  lastBackupFileName?: string;
}

export interface LocalBackupWriteResult {
  ok: boolean;
  mode: 'folder' | 'download' | 'electron-disk' | 'indexeddb' | 'skipped';
  fileName: string;
  folderName?: string;
  message: string;
}

interface WritableDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<WritableDirectoryHandle>;
};

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
  );
}

export function getLocalBackupMeta(): LocalBackupFolderMeta | null {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.folderName === 'string' && parsed.folderName.trim()) {
      return {
        folderName: parsed.folderName,
        lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : undefined,
        lastBackupFileName:
          typeof parsed.lastBackupFileName === 'string' ? parsed.lastBackupFileName : undefined,
      };
    }
  } catch {
    // Ignore storage read issues
  }
  return null;
}

function saveLocalBackupMeta(meta: LocalBackupFolderMeta | null): void {
  try {
    if (!meta) {
      localStorage.removeItem(META_STORAGE_KEY);
    } else {
      localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage write issues
  }
}

function openHandleDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(HANDLE_DB_NAME, HANDLE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME);
        }
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
          db.createObjectStore(SNAPSHOT_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storeDirectoryHandle(handle: WritableDirectoryHandle): Promise<boolean> {
  const db = await openHandleDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, HANDLE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function loadDirectoryHandle(): Promise<WritableDirectoryHandle | null> {
  const db = await openHandleDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLE_STORE_NAME).get(HANDLE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as WritableDirectoryHandle) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function deleteDirectoryHandle(): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).delete(HANDLE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getSavedLocalBackupFolder(): Promise<LocalBackupFolderStatus> {
  const supported = isDirectoryPickerSupported();
  const meta = getLocalBackupMeta();
  const handle = await loadDirectoryHandle();

  if (!handle) {
    return {
      supported,
      hasHandle: false,
      folderName: null,
      permission: 'none',
      lastBackupAt: meta?.lastBackupAt,
      lastBackupFileName: meta?.lastBackupFileName,
    };
  }

  let permission: 'granted' | 'prompt' | 'denied' | 'none' = 'prompt';
  try {
    if (typeof handle.queryPermission === 'function') {
      permission = await handle.queryPermission({ mode: 'readwrite' });
    } else {
      permission = 'granted';
    }
  } catch {
    permission = 'prompt';
  }

  const folderName = handle.name || meta?.folderName || 'Selected Backup Folder';
  if (!meta || meta.folderName !== folderName) {
    saveLocalBackupMeta({
      folderName,
      lastBackupAt: meta?.lastBackupAt,
      lastBackupFileName: meta?.lastBackupFileName,
    });
  }

  return {
    supported,
    hasHandle: true,
    folderName,
    permission,
    lastBackupAt: meta?.lastBackupAt,
    lastBackupFileName: meta?.lastBackupFileName,
  };
}

export async function selectLocalBackupFolder(): Promise<LocalBackupFolderStatus> {
  const win = window as WindowWithDirectoryPicker;
  if (typeof win.showDirectoryPicker !== 'function') {
    throw new Error(
      'Direct PC folder selection requires Chrome or Edge (File System Access API). Automatic local JSON file download will be used as fallback.'
    );
  }

  const handle = await win.showDirectoryPicker({
    id: 'my-erp-shop-backup-folder',
    mode: 'readwrite',
  });

  if (typeof handle.requestPermission === 'function') {
    const state = await handle.requestPermission({ mode: 'readwrite' });
    if (state !== 'granted') {
      throw new Error('Folder write permission was not granted.');
    }
  }

  await storeDirectoryHandle(handle);
  const existingMeta = getLocalBackupMeta();
  saveLocalBackupMeta({
    folderName: handle.name,
    lastBackupAt: existingMeta?.lastBackupAt,
    lastBackupFileName: existingMeta?.lastBackupFileName,
  });

  return getSavedLocalBackupFolder();
}

export async function clearSavedLocalBackupFolder(): Promise<void> {
  await deleteDirectoryHandle();
  saveLocalBackupMeta(null);
}

export function buildBackupFileName(prefix = 'BILLING_APP_Backup'): string {
  const today = getQatarTodayYmd();
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${prefix}_${today}_${hh}-${mm}-${ss}.json`;
}

export function buildZipBackupFileName(prefix = 'BILLING_APP_Backup'): string {
  const today = getQatarTodayYmd();
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${prefix}_${today}_${hh}-${mm}-${ss}.zip`;
}

export function triggerLocalFileDownload(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function triggerLocalZipDownload(fileName: string, zipBytes: Uint8Array): void {
  const blob = new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.toLowerCase().endsWith('.zip') ? fileName : `${fileName}.zip`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

/**
 * Builds a complete MY ERP SHOP .zip archive containing:
 *  1. database.json (full canonical ERP database snapshot)
 *  2. Verified Daily Excel backup (.xlsx) when available
 */
export async function buildFullBackupZipBytes(
  jsonContent: string,
  options: { trigger?: 'manual' | 'exit' | 'startup' | 'daily_auto' } = {}
): Promise<{ zipBytes: Uint8Array; excelIncluded: boolean; excelFileName?: string }> {
  const entries: { name: string; data: Uint8Array }[] = [
    { name: 'database.json', data: new TextEncoder().encode(jsonContent) },
  ];
  let excelIncluded = false;
  let excelFileName: string | undefined;
  try {
    const excelTrigger = options.trigger === 'exit' ? 'app_close' : 'manual';
    const excel = await buildProtectedDailyExcelBackup(jsonContent, { trigger: excelTrigger });
    if (excel?.bytes && excel.bytes.length > 0) {
      entries.push({ name: excel.fileName, data: excel.bytes });
      excelIncluded = true;
      excelFileName = excel.fileName;
    }
  } catch {
    // Non-fatal: still produce a valid ZIP containing database.json
  }
  return {
    zipBytes: createZip(entries),
    excelIncluded,
    excelFileName,
  };
}

export async function writeZipBackupToLocalFolder(
  jsonContent: string,
  options: {
    allowDownloadFallback?: boolean;
    requestPermissionIfNeeded?: boolean;
    fileName?: string;
    trigger?: 'manual' | 'exit' | 'startup' | 'daily_auto';
  } = {}
): Promise<LocalBackupWriteResult> {
  const {
    allowDownloadFallback = true,
    requestPermissionIfNeeded = true,
    fileName = buildZipBackupFileName(),
    trigger = 'manual',
  } = options;
  const safeZipName = fileName.toLowerCase().endsWith('.zip')
    ? fileName
    : `${fileName.replace(/\.json$/i, '')}.zip`;

  const { zipBytes, excelIncluded } = await buildFullBackupZipBytes(jsonContent, { trigger });
  const contentsDesc = excelIncluded ? 'Database + Excel ZIP' : 'Database ZIP';

  // Priority 1: Electron Desktop silent native disk write directly into the user's chosen backup folder (ZERO Save As popup!)
  const electronBridge =
    typeof window !== 'undefined' ? (window as any).myErpDesktop : undefined;
  if (electronBridge?.isDesktop && typeof electronBridge?.autoBackup?.saveZip === 'function') {
    try {
      const diskRes = await electronBridge.autoBackup.saveZip(Array.from(zipBytes), safeZipName);
      if (diskRes && diskRes.ok) {
        const nowIso = new Date().toISOString();
        const folderLabel = diskRes.folderPath || 'BILLING_APP_BACKUPS';
        saveLocalBackupMeta({
          folderName: folderLabel,
          lastBackupAt: nowIso,
          lastBackupFileName: diskRes.fileName || safeZipName,
        });
        return {
          ok: true,
          mode: 'electron-disk',
          fileName: diskRes.fileName || safeZipName,
          folderName: folderLabel,
          message: `${contentsDesc} saved silently to "${folderLabel}" (${diskRes.fileName || safeZipName}).`,
        };
      }
    } catch {
      // Fall through to directory handle / silent fallback
    }
  }

  const handle = await loadDirectoryHandle();

  if (handle) {
    try {
      let perm: 'granted' | 'denied' | 'prompt' = 'granted';
      if (typeof handle.queryPermission === 'function') {
        perm = await handle.queryPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted' && requestPermissionIfNeeded && typeof handle.requestPermission === 'function') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }

      if (perm === 'granted') {
        const fileHandle = await handle.getFileHandle(safeZipName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' }));
        await writable.close();

        const nowIso = new Date().toISOString();
        saveLocalBackupMeta({
          folderName: handle.name,
          lastBackupAt: nowIso,
          lastBackupFileName: safeZipName,
        });

        return {
          ok: true,
          mode: 'folder',
          fileName: safeZipName,
          folderName: handle.name,
          message: `${contentsDesc} saved directly to local folder "${handle.name}" (${safeZipName}).`,
        };
      }
    } catch {
      // Fall through to clean ZIP download fallback when allowed
    }
  }

  // Never open Windows Save As popup on Electron Desktop for exit/auto triggers
  if (allowDownloadFallback && !(electronBridge?.isDesktop && trigger !== 'manual')) {
    triggerLocalZipDownload(safeZipName, zipBytes);
    const existingMeta = getLocalBackupMeta();
    if (existingMeta) {
      saveLocalBackupMeta({
        ...existingMeta,
        lastBackupAt: new Date().toISOString(),
        lastBackupFileName: safeZipName,
      });
    }
    return {
      ok: true,
      mode: 'download',
      fileName: safeZipName,
      message: handle
        ? `Folder permission needed re-approval — saved ${contentsDesc} "${safeZipName}" via browser download.`
        : `${contentsDesc} "${safeZipName}" saved to your local PC Downloads folder.`,
    };
  }

  return {
    ok: false,
    mode: 'skipped',
    fileName: safeZipName,
    message: 'No writable local folder handle ready.',
  };
}

export async function writeBackupToLocalFolder(
  jsonContent: string,
  options: {
    allowDownloadFallback?: boolean;
    requestPermissionIfNeeded?: boolean;
    fileName?: string;
  } = {}
): Promise<LocalBackupWriteResult> {
  const {
    allowDownloadFallback = true,
    requestPermissionIfNeeded = true,
    fileName = buildBackupFileName(),
  } = options;

  const handle = await loadDirectoryHandle();

  if (handle) {
    try {
      let perm: 'granted' | 'denied' | 'prompt' = 'granted';
      if (typeof handle.queryPermission === 'function') {
        perm = await handle.queryPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted' && requestPermissionIfNeeded && typeof handle.requestPermission === 'function') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }

      if (perm === 'granted') {
        const fileHandle = await handle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(jsonContent);
        await writable.close();

        const nowIso = new Date().toISOString();
        saveLocalBackupMeta({
          folderName: handle.name,
          lastBackupAt: nowIso,
          lastBackupFileName: fileName,
        });

        return {
          ok: true,
          mode: 'folder',
          fileName,
          folderName: handle.name,
          message: `Backup saved directly to local folder "${handle.name}" (${fileName}).`,
        };
      }
    } catch {
      // Fall through to clean download fallback when allowed
    }
  }

  if (allowDownloadFallback) {
    triggerLocalFileDownload(fileName, jsonContent);
    const existingMeta = getLocalBackupMeta();
    if (existingMeta) {
      saveLocalBackupMeta({
        ...existingMeta,
        lastBackupAt: new Date().toISOString(),
        lastBackupFileName: fileName,
      });
    }
    return {
      ok: true,
      mode: 'download',
      fileName,
      message: handle
        ? `Folder permission needed re-approval — saved backup "${fileName}" via browser download.`
        : `Backup file "${fileName}" saved to your local PC Downloads folder.`,
    };
  }

  return {
    ok: false,
    mode: 'skipped',
    fileName,
    message: 'No writable local folder handle ready.',
  };
}

const DAILY_AUTO_BACKUP_DATE_KEY = 'my_erp_last_daily_local_backup_ymd_v1';
const SNAPSHOT_LATEST_KEY = 'latest';
const MAX_ROLLING_VAULT_SNAPSHOTS = 5;

interface StoredVaultSnapshot {
  jsonContent: string;
  fileName: string;
  savedAt: string;
}

interface DesktopAutoBackupBridge {
  save?: (
    jsonContent: string,
    fileName?: string
  ) => Promise<{ ok: boolean; fileName?: string; dir?: string; savedAt?: string; error?: string }>;
  loadLatest?: () => Promise<{
    ok: boolean;
    fileName?: string;
    jsonContent?: string;
    savedAt?: string;
    error?: string;
  }>;
}

function getDesktopAutoBackupBridge(): DesktopAutoBackupBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { myErpDesktop?: { autoBackup?: DesktopAutoBackupBridge } })
    .myErpDesktop?.autoBackup;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

/**
 * Guard against overwriting valid local backups with an empty/unhydrated ERP state.
 * Returns true only when the JSON snapshot contains real operational ERP data.
 */
export function isNonEmptyErpSnapshot(jsonContent: string): boolean {
  if (typeof jsonContent !== 'string' || jsonContent.trim().length < 20) return false;
  try {
    const parsed = JSON.parse(jsonContent);
    const root = parsed?.database || parsed?.data || parsed?.snapshot || parsed;
    if (!root || typeof root !== 'object') return false;
    const hasArrayItems = (key: string): boolean => Array.isArray(root[key]) && root[key].length > 0;
    return (
      hasArrayItems('sales') ||
      hasArrayItems('purchases') ||
      hasArrayItems('accessories') ||
      hasArrayItems('accessoryInventory') ||
      hasArrayItems('mobilePhones') ||
      hasArrayItems('mobileInventory') ||
      hasArrayItems('watches') ||
      hasArrayItems('watchInventory') ||
      hasArrayItems('stockBatches') ||
      hasArrayItems('parties') ||
      hasArrayItems('cashbook') ||
      hasArrayItems('dailyCashRecords') ||
      hasArrayItems('serviceJobs') ||
      hasArrayItems('paymentVouchers') ||
      hasArrayItems('warrantyDiaryEntries') ||
      hasArrayItems('shopMoneyAccessRecords') ||
      hasArrayItems('storeAccounts') ||
      hasArrayItems('storePurchaseBills') ||
      hasArrayItems('branchCashCollections') ||
      hasArrayItems('dailyCashVouchers') ||
      hasArrayItems('expenses') ||
      hasArrayItems('rechargeEntries') ||
      (hasArrayItems('branches') &&
        (hasArrayItems('employees') || hasArrayItems('users') || hasArrayItems('noStockServices')))
    );
  } catch {
    return false;
  }
}

export function resolveBackupJsonTimestamp(jsonContent: string, fallbackIso?: string): string {
  try {
    const parsed = JSON.parse(jsonContent);
    const root = parsed?.database || parsed?.data || parsed?.snapshot || parsed;
    const candidates = [
      parsed?.exportedAt,
      parsed?.savedAt,
      root?.savedAt,
      root?.exportedAt,
      fallbackIso,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.trim() && !Number.isNaN(Date.parse(c.trim()))) {
        return c.trim();
      }
    }
  } catch {
    // Ignore parse error and use fallback
  }
  return fallbackIso && !Number.isNaN(Date.parse(fallbackIso)) ? fallbackIso : '';
}

async function loadLatestBackupFromGrantedLocalFolder(): Promise<{
  ok: boolean;
  jsonContent?: string;
  savedAt?: string;
  fileName?: string;
}> {
  try {
    const handle = await loadDirectoryHandle();
    if (!handle) return { ok: false };

    let perm: 'granted' | 'denied' | 'prompt' = 'granted';
    if (typeof handle.queryPermission === 'function') {
      perm = await handle.queryPermission({ mode: 'read' });
    }
    if (perm !== 'granted') {
      return { ok: false };
    }

    const entriesFn = (handle as unknown as {
      values?: () => AsyncIterable<FileSystemHandle>;
    }).values;
    if (typeof entriesFn !== 'function') return { ok: false };

    const jsonHandles: FileSystemFileHandle[] = [];
    for await (const entry of entriesFn.call(handle)) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.json')) {
        jsonHandles.push(entry as FileSystemFileHandle);
      }
    }
    if (jsonHandles.length === 0) return { ok: false };

    // Sort so auto-backups and newer date filenames are checked first (max 15 files)
    jsonHandles.sort((a, b) => b.name.localeCompare(a.name));
    const candidatesToRead = jsonHandles.slice(0, 15);

    let best: { jsonContent: string; savedAt: string; fileName: string; ms: number } | null = null;
    for (const fileHandle of candidatesToRead) {
      try {
        const file = await fileHandle.getFile();
        if (!file || file.size < 20 || file.size > 64 * 1024 * 1024) continue;
        const text = await file.text();
        if (!isNonEmptyErpSnapshot(text)) continue;
        const fileIso = file.lastModified ? new Date(file.lastModified).toISOString() : undefined;
        const savedAt = resolveBackupJsonTimestamp(text, fileIso);
        const ms = savedAt ? Date.parse(savedAt) : file.lastModified || 0;
        if (!best || ms > best.ms) {
          best = {
            jsonContent: text,
            savedAt: savedAt || fileIso || new Date().toISOString(),
            fileName: fileHandle.name,
            ms,
          };
        }
      } catch {
        // Ignore single corrupt/unreadable file and check remaining backups
      }
    }

    if (!best) return { ok: false };
    return {
      ok: true,
      jsonContent: best.jsonContent,
      savedAt: best.savedAt,
      fileName: best.fileName,
    };
  } catch {
    return { ok: false };
  }
}

async function saveSnapshotToIndexedDbVault(
  jsonContent: string,
  fileName: string
): Promise<boolean> {
  const db = await openHandleDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        db.close();
        resolve(false);
        return;
      }
      const savedAt = new Date().toISOString();
      const record: StoredVaultSnapshot = { jsonContent, fileName, savedAt };
      const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SNAPSHOT_STORE_NAME);
      store.put(record, SNAPSHOT_LATEST_KEY);
      const rollingKey = `snap_${Date.now()}`;
      store.put(record, rollingKey);

      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        try {
          const rollingKeys = (keysReq.result || [])
            .map((k) => String(k))
            .filter((k) => k.startsWith('snap_'))
            .sort();
          while (rollingKeys.length > MAX_ROLLING_VAULT_SNAPSHOTS) {
            const oldest = rollingKeys.shift();
            if (oldest) store.delete(oldest);
          }
        } catch {
          // ignore prune error
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function loadLatestSnapshotFromIndexedDbVault(): Promise<{
  ok: boolean;
  jsonContent?: string;
  savedAt?: string;
  fileName?: string;
}> {
  const db = await openHandleDb();
  if (!db) return { ok: false };
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        db.close();
        resolve({ ok: false });
        return;
      }
      const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readonly');
      const store = tx.objectStore(SNAPSHOT_STORE_NAME);
      const latestReq = store.get(SNAPSHOT_LATEST_KEY);
      latestReq.onsuccess = () => {
        const latest = latestReq.result as StoredVaultSnapshot | undefined;
        if (latest && typeof latest.jsonContent === 'string' && isNonEmptyErpSnapshot(latest.jsonContent)) {
          db.close();
          resolve({
            ok: true,
            jsonContent: latest.jsonContent,
            savedAt: latest.savedAt,
            fileName: latest.fileName,
          });
          return;
        }
        // Fallback to newest rolling snapshot
        const keysReq = store.getAllKeys();
        keysReq.onsuccess = () => {
          const rollingKeys = (keysReq.result || [])
            .map((k) => String(k))
            .filter((k) => k.startsWith('snap_'))
            .sort()
            .reverse();
          if (rollingKeys.length === 0) {
            db.close();
            resolve({ ok: false });
            return;
          }
          const newestReq = store.get(rollingKeys[0]);
          newestReq.onsuccess = () => {
            const rec = newestReq.result as StoredVaultSnapshot | undefined;
            db.close();
            if (rec && typeof rec.jsonContent === 'string' && isNonEmptyErpSnapshot(rec.jsonContent)) {
              resolve({
                ok: true,
                jsonContent: rec.jsonContent,
                savedAt: rec.savedAt,
                fileName: rec.fileName,
              });
            } else {
              resolve({ ok: false });
            }
          };
          newestReq.onerror = () => {
            db.close();
            resolve({ ok: false });
          };
        };
        keysReq.onerror = () => {
          db.close();
          resolve({ ok: false });
        };
      };
      latestReq.onerror = () => {
        db.close();
        resolve({ ok: false });
      };
    } catch {
      db.close();
      resolve({ ok: false });
    }
  });
}

/**
 * Crash-safe, zero-popup silent PC auto-backup:
 * 1. Guards against empty/unhydrated snapshots so existing backups are NEVER deleted or overwritten.
 * 2. Saves to IndexedDB rolling vault (works in Browser + Electron, zero popups).
 * 3. On Electron PC app, atomically saves to userData/auto-backups/ (latest + 14-day rolling).
 * 4. If user previously granted a local backup folder, silently updates it (NO browser download popup).
 */
export async function saveSilentLocalAutoBackup(
  jsonContent: string,
  fileName = buildBackupFileName('BILLING_APP_Auto')
): Promise<LocalBackupWriteResult> {
  if (!isNonEmptyErpSnapshot(jsonContent)) {
    return {
      ok: false,
      mode: 'skipped',
      fileName,
      message: 'Skipped silent auto-backup because snapshot has no operational data.',
    };
  }

  let electronSaved = false;
  let electronFileName = fileName;
  const desktopBridge = getDesktopAutoBackupBridge();
  if (desktopBridge && typeof desktopBridge.save === 'function') {
    try {
      const diskRes = await desktopBridge.save(jsonContent, fileName);
      if (diskRes?.ok) {
        electronSaved = true;
        if (diskRes.fileName) electronFileName = diskRes.fileName;
      }
    } catch {
      // Continue to IndexedDB vault fallback
    }
  }

  const vaultSaved = await saveSnapshotToIndexedDbVault(jsonContent, fileName).catch(() => false);

  let folderResult: LocalBackupWriteResult | null = null;
  try {
    const res = await writeBackupToLocalFolder(jsonContent, {
      allowDownloadFallback: false,
      requestPermissionIfNeeded: false,
      fileName,
    });
    if (res.ok && res.mode === 'folder') {
      folderResult = res;
    }
  } catch {
    // Silent background write — ignore folder permission errors
  }

  if (electronSaved) {
    return {
      ok: true,
      mode: 'electron-disk',
      fileName: electronFileName,
      folderName: folderResult?.folderName,
      message: `Silent PC auto-backup saved atomically to disk (${electronFileName}).`,
    };
  }
  if (folderResult) {
    return folderResult;
  }
  if (vaultSaved) {
    return {
      ok: true,
      mode: 'indexeddb',
      fileName,
      message: `Silent offline auto-backup saved to local vault (${fileName}).`,
    };
  }
  return {
    ok: false,
    mode: 'skipped',
    fileName,
    message: 'Unable to persist silent auto-backup.',
  };
}

/**
 * Loads the newest valid silent local auto-backup (Electron PC disk first, then IndexedDB vault)
 * for automatic offline recovery when Firebase is unreachable or local cache was cleared.
 */
export async function loadLatestSilentLocalAutoBackup(): Promise<{
  ok: boolean;
  jsonContent?: string;
  savedAt?: string;
  fileName?: string;
  source?: 'electron-disk' | 'indexeddb' | 'folder';
}> {
  const candidates: Array<{
    jsonContent: string;
    savedAt?: string;
    fileName?: string;
    source: 'electron-disk' | 'indexeddb' | 'folder';
    ms: number;
    priority: number;
  }> = [];

  const desktopBridge = getDesktopAutoBackupBridge();
  const [diskRes, vaultRes, folderRes] = await Promise.all([
    desktopBridge && typeof desktopBridge.loadLatest === 'function'
      ? desktopBridge.loadLatest().catch(() => ({ ok: false as const }))
      : Promise.resolve({ ok: false as const }),
    loadLatestSnapshotFromIndexedDbVault().catch(() => ({ ok: false as const })),
    loadLatestBackupFromGrantedLocalFolder().catch(() => ({ ok: false as const })),
  ]);

  if (
    diskRes?.ok &&
    typeof diskRes.jsonContent === 'string' &&
    isNonEmptyErpSnapshot(diskRes.jsonContent)
  ) {
    const resolvedSavedAt =
      resolveBackupJsonTimestamp(diskRes.jsonContent, diskRes.savedAt) || diskRes.savedAt;
    const ms = resolvedSavedAt ? Date.parse(resolvedSavedAt) || 0 : 0;
    candidates.push({
      jsonContent: diskRes.jsonContent,
      savedAt: resolvedSavedAt,
      fileName: diskRes.fileName,
      source: 'electron-disk',
      ms,
      priority: 3,
    });
  }

  if (vaultRes?.ok && vaultRes.jsonContent && isNonEmptyErpSnapshot(vaultRes.jsonContent)) {
    const resolvedSavedAt =
      resolveBackupJsonTimestamp(vaultRes.jsonContent, vaultRes.savedAt) || vaultRes.savedAt;
    const ms = resolvedSavedAt ? Date.parse(resolvedSavedAt) || 0 : 0;
    candidates.push({
      jsonContent: vaultRes.jsonContent,
      savedAt: resolvedSavedAt,
      fileName: vaultRes.fileName,
      source: 'indexeddb',
      ms,
      priority: 2,
    });
  }

  if (folderRes?.ok && folderRes.jsonContent && isNonEmptyErpSnapshot(folderRes.jsonContent)) {
    const resolvedSavedAt =
      resolveBackupJsonTimestamp(folderRes.jsonContent, folderRes.savedAt) || folderRes.savedAt;
    const ms = resolvedSavedAt ? Date.parse(resolvedSavedAt) || 0 : 0;
    candidates.push({
      jsonContent: folderRes.jsonContent,
      savedAt: resolvedSavedAt,
      fileName: folderRes.fileName,
      source: 'folder',
      ms,
      priority: 1,
    });
  }

  if (candidates.length === 0) {
    return { ok: false };
  }

  candidates.sort((a, b) => {
    const diff = b.ms - a.ms;
    if (Math.abs(diff) > 500) return diff;
    return b.priority - a.priority;
  });

  const winner = candidates[0];
  return {
    ok: true,
    jsonContent: winner.jsonContent,
    savedAt: winner.savedAt,
    fileName: winner.fileName,
    source: winner.source,
  };
}

export interface DetectedLocalBackupSummary {
  fileName: string;
  source: 'electron-disk' | 'indexeddb' | 'folder';
  savedAt: string;
  branchCount: number;
  branchNames: string[];
  jsonContent: string;
}

/**
 * Pure read-only detection of the newest real local backup file (never creates any dummy file).
 * Returns active non-dummy branch names & count so LoginScreen can offer 1-click recovery when
 * Firebase quota is exhausted or the device is offline.
 */
export async function getDetectedLocalBackupSummary(): Promise<DetectedLocalBackupSummary | null> {
  const latest = await loadLatestSilentLocalAutoBackup().catch(() => ({ ok: false as const }));
  if (!latest.ok || !latest.jsonContent) return null;
  try {
    const parsed = JSON.parse(latest.jsonContent);
    const root = parsed?.database || parsed?.data || parsed?.snapshot || parsed;
    const rawBranches = Array.isArray(root?.branches) ? root.branches : [];
    const realBranches = rawBranches.filter(
      (b: any) =>
        b &&
        typeof b === 'object' &&
        b.id &&
        b.isActive !== false &&
        b.status !== 'inactive' &&
        !b.isDeleted &&
        !isLegacyDummyBranch(b)
    );
    const branchNames = realBranches
      .map((b: any) => String(b.name || b.branchCode || b.id).trim())
      .filter(Boolean);
    const savedAt =
      resolveBackupJsonTimestamp(latest.jsonContent, latest.savedAt) || latest.savedAt || '';

    return {
      fileName: latest.fileName || 'latest-auto-backup.json',
      source: latest.source || 'indexeddb',
      savedAt,
      branchCount: realBranches.length,
      branchNames,
      jsonContent: latest.jsonContent,
    };
  } catch {
    return null;
  }
}

export function hasRunDailySilentBackupToday(): boolean {
  try {
    const lastYmd = localStorage.getItem(DAILY_AUTO_BACKUP_DATE_KEY);
    return lastYmd === getQatarTodayYmd();
  } catch {
    return false;
  }
}

export function markDailySilentBackupCompletedToday(): void {
  try {
    localStorage.setItem(DAILY_AUTO_BACKUP_DATE_KEY, getQatarTodayYmd());
  } catch {
    // Ignore storage issues
  }
}

export async function runDailySilentLocalBackup(
  jsonContent: string
): Promise<LocalBackupWriteResult> {
  if (hasRunDailySilentBackupToday()) {
    return {
      ok: false,
      mode: 'skipped',
      fileName: '',
      message: 'Daily silent backup already completed today.',
    };
  }

  // Mark immediately to guarantee single execution per day across rapid events/tabs
  const prevYmd = (() => {
    try {
      return localStorage.getItem(DAILY_AUTO_BACKUP_DATE_KEY);
    } catch {
      return null;
    }
  })();
  markDailySilentBackupCompletedToday();

  try {
    const fileName = buildBackupFileName('BILLING_APP_DailyAuto');
    // Strictly zero-popup: saves to Electron disk / IndexedDB vault / granted local folder (NEVER browser Save As popup)
    const result = await saveSilentLocalAutoBackup(jsonContent, fileName);
    if (!result.ok) {
      try {
        if (prevYmd) localStorage.setItem(DAILY_AUTO_BACKUP_DATE_KEY, prevYmd);
        else localStorage.removeItem(DAILY_AUTO_BACKUP_DATE_KEY);
      } catch {}
    }
    return result;
  } catch (err) {
    try {
      if (prevYmd) localStorage.setItem(DAILY_AUTO_BACKUP_DATE_KEY, prevYmd);
      else localStorage.removeItem(DAILY_AUTO_BACKUP_DATE_KEY);
    } catch {}
    throw err;
  }
}

/**
 * Write a binary file (such as ERP_BACKUP_YYYY-MM-DD.xlsx) directly into the user-selected
 * local PC folder persisted in IndexedDB via File System Access API.
 */
export async function writeBinaryFileToLocalFolder(
  fileName: string,
  bytes: Uint8Array,
  options?: { requestPermissionIfNeeded?: boolean }
): Promise<{
  ok: boolean;
  folderName?: string;
  fileName: string;
  permissionNeeded?: boolean;
  error?: string;
}> {
  try {
    const handle = await loadDirectoryHandle();
    if (!handle) {
      return { ok: false, fileName, error: 'No local backup folder selected.' };
    }

    let perm: 'granted' | 'denied' | 'prompt' = 'granted';
    if (typeof handle.queryPermission === 'function') {
      perm = await handle.queryPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') {
      if (options?.requestPermissionIfNeeded && typeof handle.requestPermission === 'function') {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm !== 'granted') {
        return {
          ok: false,
          fileName,
          folderName: handle.name,
          permissionNeeded: true,
          error: 'Folder write permission required.',
        };
      }
    }

    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(bytes as unknown as BufferSource);
    await writable.close();

    const folderName = handle.name || getLocalBackupMeta()?.folderName || 'Selected Backup Folder';
    saveLocalBackupMeta({
      folderName,
      lastBackupAt: new Date().toISOString(),
      lastBackupFileName: fileName,
    });
    return { ok: true, folderName, fileName };
  } catch (err) {
    return {
      ok: false,
      fileName,
      error: err instanceof Error ? err.message : 'Failed to write file to selected local folder.',
    };
  }
}


