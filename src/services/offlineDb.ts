import type {
  EmployeeUser,
  Branch,
  ShopSettings,
  MobileDevice,
  WatchItem,
  AccessoryItem,
  NoStockServiceItem,
  PurchaseInvoice,
  SalesInvoice,
  ServiceJob,
  Party,
  PartyTransaction,
  PaymentVoucher,
  DriverCollection,
  DriverCollectionTask,
  WarrantyCollectionTask,
  CashbookEntry,
  DailyCashRecord,
  StockAdjustment,
  SalesReturn,
  PurchaseReturn,
  WarrantyTicket,
  AttendanceRecord,
  AdvanceLoan,
  SalaryPayment,
  DocumentRecord,
  AuditLog,
  LoginHistoryEntry,
  CloudBackupRecord,
  RecoveryLogEntry,
  BranchPresence,
  StaffNotification,
  PasswordChangeRequest,
  ImportBatchLog,
  CustomRole,
  StockCheckSession,
  StockShortageBill,
  StockBatch,
  ShopMoneyAccessRecord,
  WarrantyDiaryEntry,
  WarrantyDiaryContact,
  BranchCashCollection,
  DailyCashVoucher,
  StoreAccount,
  StorePaymentEntry,
  StorePurchaseBill,
  StoreSettlementRecord,
  PortalActivityLog,
} from '../types/erp';
import {
  recoverStuckSyncingOps,
  selectBestValidSnapshot,
  shouldAcceptSnapshotReplacement,
  validateOfflineSnapshot,
} from '../utils/localFirstSync';

import { OFFLINE_IDB_NAME, OFFLINE_RECOVERY_META_KEY } from '../config/offlineAppConfig';

const DB_NAME = OFFLINE_IDB_NAME;
const DB_VERSION = 3;
const SNAPSHOT_STORE = 'snapshots';
const QUEUE_STORE = 'sync_queue';
const DRAFTS_STORE = 'drafts';
const AUDIT_LOGS_STORE = 'audit_logs';

const MAX_ROLLING_RECOVERY_SLOTS = 5;
const RECOVERY_META_KEY = 'recovery_meta';
const LOCAL_RECOVERY_META_LS_KEY = OFFLINE_RECOVERY_META_KEY;

export type OfflineSyncOpStatus = 'pending' | 'syncing' | 'synced' | 'failed';
export type SnapshotTrigger = 'immediate' | 'periodic' | 'exit' | 'pre_sync' | 'manual';

export interface OfflineSyncOperation {
  opId: string;
  collection: string;
  docId: string;
  payload: any;
  actionType: 'persist' | 'delete';
  operation?: 'create' | 'update' | 'set' | 'delete';
  status?: OfflineSyncOpStatus;
  timestamp: string;
  updatedAt?: string;
  branchId?: string;
  actorUid?: string;
  actorRole?: string;
  actorUserId?: string;
  description?: string;
  attempts: number;
  lastError?: string;
  errorCode?: string;
  failedAt?: string;
  quarantined?: boolean;
  syncedAt?: string;
  enqueuedOffline?: boolean;
}

export interface OfflineDraftRecord {
  draftKey: string;
  module: string;
  branchId: string;
  userId?: string;
  updatedAt: string;
  data: any;
}

export interface OfflineRecoveryPointMeta {
  slotKey: string;
  savedAt: string;
  trigger: SnapshotTrigger;
  recordCount: number;
  branchCount: number;
  checksum: string;
  valid: boolean;
}

export interface OfflineErpSnapshot {
  savedAt: string;
  integrityChecksum?: string;
  recordCount?: number;
  trigger?: SnapshotTrigger;
  settings?: ShopSettings;
  branches?: Branch[];
  employees?: EmployeeUser[];
  mobileInventory?: MobileDevice[];
  watchInventory?: WatchItem[];
  accessoryInventory?: AccessoryItem[];
  stockBatches?: StockBatch[];
  noStockServices?: NoStockServiceItem[];
  purchases?: PurchaseInvoice[];
  sales?: SalesInvoice[];
  heldInvoices?: SalesInvoice[];
  serviceJobs?: ServiceJob[];
  parties?: Party[];
  partyTransactions?: PartyTransaction[];
  paymentVouchers?: PaymentVoucher[];
  driverCollections?: DriverCollection[];
  driverCollectionTasks?: DriverCollectionTask[];
  warrantyCollectionTasks?: WarrantyCollectionTask[];
  salesReturns?: SalesReturn[];
  purchaseReturns?: PurchaseReturn[];
  warrantyTickets?: WarrantyTicket[];
  cashbook?: CashbookEntry[];
  dailyCashRecords?: DailyCashRecord[];
  stockAdjustments?: StockAdjustment[];
  attendance?: AttendanceRecord[];
  advances?: AdvanceLoan[];
  salaries?: SalaryPayment[];
  documents?: DocumentRecord[];
  auditLogs?: AuditLog[];
  loginHistory?: LoginHistoryEntry[];
  cloudBackups?: CloudBackupRecord[];
  recoveryLogs?: RecoveryLogEntry[];
  branchPresences?: BranchPresence[];
  staffNotifications?: StaffNotification[];
  passwordRequests?: PasswordChangeRequest[];
  importLogs?: ImportBatchLog[];
  customRoles?: CustomRole[];
  stockCheckSessions?: StockCheckSession[];
  stockShortageBills?: StockShortageBill[];
  shopMoneyAccessRecords?: ShopMoneyAccessRecord[];
  warrantyDiaryEntries?: WarrantyDiaryEntry[];
  warrantyDiaryContacts?: WarrantyDiaryContact[];
  branchCashCollections?: BranchCashCollection[];
  dailyCashVouchers?: DailyCashVoucher[];
  storeAccounts?: StoreAccount[];
  storePayments?: StorePaymentEntry[];
  storePurchaseBills?: StorePurchaseBill[];
  storeSettlements?: StoreSettlementRecord[];
  portalActivityLogs?: PortalActivityLog[];
  barcodeRegistry?: any[];
  expenseProducts?: any[];
  expenseOutRecords?: any[];
  atmTransactions?: any[];
  branchAtmLedger?: Record<string, any>;
  rechargeBackup?: Record<string, any>;
}

export interface ValidatedSnapshotSaveResult {
  saved: boolean;
  rotatedRollingSlot?: string;
  recordCount: number;
  checksum: string;
  reason?: string;
}

export interface BestSnapshotLoadResult {
  snapshot: OfflineErpSnapshot | null;
  sourceSlotKey: string | null;
  fallbackUsed: boolean;
  recordCount: number;
  checksum: string;
  rollingPoints: OfflineRecoveryPointMeta[];
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let settled = false;
    const finishResolve = (db: IDBDatabase) => {
      if (settled) {
        try { db.close(); } catch {}
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(db);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      reject(err);
    };
    const timeoutId = window.setTimeout(() => {
      finishReject(new Error('IndexedDB open timed out'));
    }, 4000);

    let req: IDBOpenDBRequest;
    try {
      req = window.indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err: any) {
      finishReject(err instanceof Error ? err : new Error('Failed to open IndexedDB'));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE);
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE);
      }
      if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
        db.createObjectStore(DRAFTS_STORE);
      }
      if (!db.objectStoreNames.contains(AUDIT_LOGS_STORE)) {
        db.createObjectStore(AUDIT_LOGS_STORE, { keyPath: 'id' });
      }
    };
    req.onblocked = () => {
      finishReject(new Error('IndexedDB upgrade blocked by another tab'));
    };
    req.onsuccess = () => finishResolve(req.result);
    req.onerror = () => finishReject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function readSnapshotKey(db: IDBDatabase, key: string): Promise<any> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOT_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeSnapshotEntries(db: IDBDatabase, entries: [string, any][]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    const store = tx.objectStore(SNAPSHOT_STORE);
    for (const [k, v] of entries) {
      store.put(v, k);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to write snapshot entries'));
  });
}

function saveRecoveryMetaHint(meta: OfflineRecoveryPointMeta[]) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCAL_RECOVERY_META_LS_KEY, JSON.stringify(meta.slice(0, MAX_ROLLING_RECOVERY_SLOTS)));
    }
  } catch {
    // Non-fatal storage hint
  }
}

export function getCachedRecoveryMetaHint(): OfflineRecoveryPointMeta[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOCAL_RECOVERY_META_LS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Validated local-first snapshot writer with anti-empty-overwrite guard and
 * automatic rolling recovery point rotation (`recovery_slot_0..4`).
 */
export async function saveValidatedOfflineSnapshot(
  snapshot: OfflineErpSnapshot,
  options?: {
    trigger?: SnapshotTrigger;
    allowEmptyOverwrite?: boolean;
  }
): Promise<ValidatedSnapshotSaveResult> {
  const trigger: SnapshotTrigger = options?.trigger || 'immediate';
  const validation = validateOfflineSnapshot(snapshot);
  if (!validation.valid) {
    return {
      saved: false,
      recordCount: 0,
      checksum: '00000000',
      reason: validation.reason || 'Invalid snapshot payload',
    };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb();
    const existingLatest = (await readSnapshotKey(db, 'latest')) as OfflineErpSnapshot | null;
    const decision = shouldAcceptSnapshotReplacement(existingLatest, snapshot, {
      allowEmptyOverwrite: options?.allowEmptyOverwrite,
    });
    if (!decision.accept) {
      return {
        saved: false,
        recordCount: decision.existingRecordCount,
        checksum: validation.checksum,
        reason: decision.reason,
      };
    }

    const stamped: OfflineErpSnapshot = {
      ...snapshot,
      integrityChecksum: validation.checksum,
      recordCount: validation.recordCount,
      trigger,
    };

    const entriesToWrite: [string, any][] = [['latest', stamped]];
    let rotatedRollingSlot: string | undefined;

    const shouldRotateRolling =
      trigger === 'periodic' || trigger === 'exit' || trigger === 'pre_sync' || trigger === 'manual';

    if (shouldRotateRolling || !existingLatest) {
      const existingMetaRaw = await readSnapshotKey(db, RECOVERY_META_KEY);
      const existingMeta: OfflineRecoveryPointMeta[] = Array.isArray(existingMetaRaw)
        ? existingMetaRaw
        : [];
      const newestMeta = existingMeta[0];
      const sameChecksumAsNewest = newestMeta && newestMeta.checksum === validation.checksum;

      if (!sameChecksumAsNewest) {
        // Choose next ring-buffer slot so we keep up to MAX_ROLLING_RECOVERY_SLOTS distinct validated points
        const usedIndices = new Set(
          existingMeta
            .map((m) => Number(String(m.slotKey || '').replace('recovery_slot_', '')))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < MAX_ROLLING_RECOVERY_SLOTS)
        );
        let nextIndex = 0;
        if (usedIndices.size < MAX_ROLLING_RECOVERY_SLOTS) {
          while (usedIndices.has(nextIndex) && nextIndex < MAX_ROLLING_RECOVERY_SLOTS) {
            nextIndex += 1;
          }
        } else {
          // Overwrite the oldest slot
          const oldest = existingMeta[existingMeta.length - 1];
          const parsedOld = Number(String(oldest?.slotKey || '').replace('recovery_slot_', ''));
          nextIndex = Number.isInteger(parsedOld) && parsedOld >= 0 ? parsedOld : 0;
        }
        rotatedRollingSlot = `recovery_slot_${nextIndex}`;
        const newMetaEntry: OfflineRecoveryPointMeta = {
          slotKey: rotatedRollingSlot,
          savedAt: stamped.savedAt,
          trigger,
          recordCount: validation.recordCount,
          branchCount: validation.branchCount,
          checksum: validation.checksum,
          valid: true,
        };
        const updatedMeta = [
          newMetaEntry,
          ...existingMeta.filter((m) => m.slotKey !== rotatedRollingSlot),
        ].slice(0, MAX_ROLLING_RECOVERY_SLOTS);

        entriesToWrite.push([rotatedRollingSlot, stamped]);
        entriesToWrite.push([RECOVERY_META_KEY, updatedMeta]);
        saveRecoveryMetaHint(updatedMeta);
      }
    }

    await writeSnapshotEntries(db, entriesToWrite);
    return {
      saved: true,
      rotatedRollingSlot,
      recordCount: validation.recordCount,
      checksum: validation.checksum,
    };
  } catch (err: any) {
    return {
      saved: false,
      recordCount: validation.recordCount,
      checksum: validation.checksum,
      reason: err instanceof Error ? err.message : 'IndexedDB snapshot write failed',
    };
  } finally {
    if (db) {
      try { db.close(); } catch {}
    }
  }
}

export async function saveOfflineSnapshot(snapshot: OfflineErpSnapshot): Promise<void> {
  await saveValidatedOfflineSnapshot(snapshot, { trigger: 'immediate' });
}

/**
 * Loads the newest valid local snapshot from IndexedDB.
 * Automatically validates `'latest'` and falls back to the newest valid rolling
 * recovery point (`recovery_slot_0..4`) if `'latest'` is missing, corrupted, or empty.
 */
export async function loadBestValidOfflineSnapshot(): Promise<BestSnapshotLoadResult> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb();
    const slotKeys = [
      'latest',
      ...Array.from({ length: MAX_ROLLING_RECOVERY_SLOTS }, (_, i) => `recovery_slot_${i}`),
    ];
    const [rawSnapshots, rawMeta] = await Promise.all([
      Promise.all(slotKeys.map(async (id) => ({ id, snapshot: (await readSnapshotKey(db!, id)) as OfflineErpSnapshot | null }))),
      readSnapshotKey(db, RECOVERY_META_KEY),
    ]);

    const rollingPoints: OfflineRecoveryPointMeta[] = [];
    const metaList: OfflineRecoveryPointMeta[] = Array.isArray(rawMeta) ? rawMeta : [];
    const metaByKey = new Map(metaList.map((m) => [m.slotKey, m]));

    for (const entry of rawSnapshots) {
      if (entry.id === 'latest' || !entry.snapshot) continue;
      const check = validateOfflineSnapshot(entry.snapshot);
      const prevMeta = metaByKey.get(entry.id);
      rollingPoints.push({
        slotKey: entry.id,
        savedAt: check.savedAt || prevMeta?.savedAt || '',
        trigger: entry.snapshot.trigger || prevMeta?.trigger || 'periodic',
        recordCount: check.recordCount,
        branchCount: check.branchCount,
        checksum: check.checksum,
        valid: check.valid,
      });
    }
    rollingPoints.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    if (rollingPoints.length > 0) {
      saveRecoveryMetaHint(rollingPoints);
    }

    const best = selectBestValidSnapshot(rawSnapshots);
    if (!best) {
      return {
        snapshot: null,
        sourceSlotKey: null,
        fallbackUsed: false,
        recordCount: 0,
        checksum: '00000000',
        rollingPoints,
      };
    }

    // If we had to recover from a rolling recovery slot, automatically self-heal `'latest'`
    if (best.fallbackUsed) {
      await writeSnapshotEntries(db, [['latest', best.snapshot]]).catch(() => {});
    }

    return {
      snapshot: best.snapshot,
      sourceSlotKey: best.id,
      fallbackUsed: best.fallbackUsed,
      recordCount: best.validation.recordCount,
      checksum: best.validation.checksum,
      rollingPoints,
    };
  } catch {
    return {
      snapshot: null,
      sourceSlotKey: null,
      fallbackUsed: false,
      recordCount: 0,
      checksum: '00000000',
      rollingPoints: getCachedRecoveryMetaHint(),
    };
  } finally {
    if (db) {
      try { db.close(); } catch {}
    }
  }
}

export async function loadOfflineSnapshot(): Promise<OfflineErpSnapshot | null> {
  const best = await loadBestValidOfflineSnapshot();
  return best.snapshot;
}

export async function listOfflineRecoveryPoints(): Promise<OfflineRecoveryPointMeta[]> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb();
    const rawMeta = await readSnapshotKey(db, RECOVERY_META_KEY);
    if (Array.isArray(rawMeta) && rawMeta.length > 0) {
      const sorted = [...(rawMeta as OfflineRecoveryPointMeta[])].sort((a, b) =>
        String(b?.savedAt || '').localeCompare(String(a?.savedAt || ''))
      );
      saveRecoveryMetaHint(sorted);
      return sorted;
    }
    const best = await loadBestValidOfflineSnapshot();
    return best.rollingPoints;
  } catch {
    return getCachedRecoveryMetaHint();
  } finally {
    if (db) {
      try { db.close(); } catch {}
    }
  }
}

export async function saveOfflineQueue(queue: OfflineSyncOperation[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).put(queue, 'pending_ops');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    try {
      localStorage.setItem('my_shop_erp_offline_queue', JSON.stringify(queue));
    } catch {}
  }
}

export async function loadOfflineQueue(): Promise<OfflineSyncOperation[]> {
  let raw: Partial<OfflineSyncOperation>[] = [];
  try {
    const db = await openOfflineDb();
    const res = await new Promise<OfflineSyncOperation[]>((resolve) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const req = tx.objectStore(QUEUE_STORE).get('pending_ops');
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? req.result : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
    if (res.length > 0) {
      raw = res;
    }
  } catch {}

  if (raw.length === 0) {
    try {
      const lsRaw = localStorage.getItem('my_shop_erp_offline_queue');
      if (lsRaw) {
        const parsed = JSON.parse(lsRaw);
        if (Array.isArray(parsed)) raw = parsed;
      }
    } catch {}
  }

  if (raw.length === 0) return [];
  const { ops, recoveredCount } = recoverStuckSyncingOps(raw);
  if (recoveredCount > 0 || ops.length !== raw.length) {
    // Persist crash-recovered queue cleanly
    saveOfflineQueue(ops).catch(() => {});
  }
  return ops;
}

export async function saveDraftRecord(draft: OfflineDraftRecord): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DRAFTS_STORE, 'readwrite');
      tx.objectStore(DRAFTS_STORE).put(draft, draft.draftKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    try {
      localStorage.setItem(`erp_draft_${draft.draftKey}`, JSON.stringify(draft));
    } catch {}
  }
}

export async function loadDraftRecord(draftKey: string): Promise<OfflineDraftRecord | null> {
  try {
    const db = await openOfflineDb();
    const res = await new Promise<OfflineDraftRecord | null>((resolve) => {
      const tx = db.transaction(DRAFTS_STORE, 'readonly');
      const req = tx.objectStore(DRAFTS_STORE).get(draftKey);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as OfflineDraftRecord) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
    if (res) return res;
  } catch {}
  try {
    const raw = localStorage.getItem(`erp_draft_${draftKey}`);
    return raw ? (JSON.parse(raw) as OfflineDraftRecord) : null;
  } catch {
    return null;
  }
}

export async function deleteDraftRecord(draftKey: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DRAFTS_STORE, 'readwrite');
      tx.objectStore(DRAFTS_STORE).delete(draftKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {}
  try {
    localStorage.removeItem(`erp_draft_${draftKey}`);
  } catch {}
}

export async function listDraftRecords(): Promise<OfflineDraftRecord[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<OfflineDraftRecord[]>((resolve) => {
      const tx = db.transaction(DRAFTS_STORE, 'readonly');
      const store = tx.objectStore(DRAFTS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? req.result : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function saveOfflineAuditLogsBatch(logs: AuditLog[]): Promise<void> {
  if (!Array.isArray(logs) || logs.length === 0) return;
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUDIT_LOGS_STORE, 'readwrite');
      const store = tx.objectStore(AUDIT_LOGS_STORE);
      for (const entry of logs) {
        if (entry && entry.id) {
          store.put(entry);
        }
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Non-fatal local audit store write error
  }
}

export async function loadOfflineAuditLogs(limit = 500): Promise<AuditLog[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<AuditLog[]>((resolve) => {
      const tx = db.transaction(AUDIT_LOGS_STORE, 'readonly');
      const req = tx.objectStore(AUDIT_LOGS_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = Array.isArray(req.result) ? (req.result as AuditLog[]) : [];
        rows.sort((a, b) => String(b?.timestamp || '').localeCompare(String(a?.timestamp || '')));
        resolve(rows.slice(0, limit));
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function getBrowserStorageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
}> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      const usage = Number(est.usage || 0);
      const quota = Number(est.quota || 0);
      return {
        usageBytes: usage,
        quotaBytes: quota,
        usagePercent: quota > 0 ? Number(((usage / quota) * 100).toFixed(2)) : 0,
      };
    }
  } catch {}
  return { usageBytes: 0, quotaBytes: 0, usagePercent: 0 };
}
