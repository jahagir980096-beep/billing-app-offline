import type { OfflineErpSnapshot, OfflineSyncOperation, OfflineSyncOpStatus } from '../services/offlineDb';

export interface SnapshotValidationResult {
  valid: boolean;
  recordCount: number;
  masterCount: number;
  branchCount: number;
  checksum: string;
  savedAt: string;
  reason?: string;
}

export interface SnapshotReplacementDecision {
  accept: boolean;
  reason: string;
  existingRecordCount: number;
  incomingRecordCount: number;
}

export interface QueueErrorClassification {
  isPermissionDenied: boolean;
  isNetworkError: boolean;
  isQuotaError: boolean;
  isAuthError: boolean;
  errorCode: string;
  errorMessage: string;
}

export interface SyncActorContext {
  actorUid?: string | null;
  actorRole?: string | null;
  actorUserId?: string | null;
  activeBranchId?: string | null;
  lockedBranchId?: string | null;
  isAdmin: boolean;
  resolveBranchId?: (raw?: string) => string;
}

// Collections where Firestore rules enforce strict keys().hasOnly() schemas
const STRICT_KEY_COLLECTIONS = new Set([
  'active_sessions',
  'erp_audit_logs',
  'system_settings',
  'shop_money_access',
  'warranty_diary_entries',
  'warranty_diary_contacts',
]);

// Protected global backup/cloud settings keys restricted to Admin in firestore.rules
export const PROTECTED_BACKUP_SETTINGS_KEYS = new Set([
  'adminCloudConnected',
  'adminCloudEmail',
  'adminCloudConnectedAt',
  'adminCloudConnectedBy',
  'adminCloudRevokedNotice',
  'adminBackupEmail',
  'recoveryEmail',
  'autoDailyBackupEnabled',
  'autoWeeklyBackupEnabled',
  'googleDriveConnected',
  'googleDriveFolderId',
  'googleDriveFolderName',
]);

// Business collections counted toward snapshot richness / anti-empty-overwrite protection
const BUSINESS_SNAPSHOT_KEYS: (keyof OfflineErpSnapshot)[] = [
  'mobileInventory',
  'watchInventory',
  'accessoryInventory',
  'stockBatches',
  'noStockServices',
  'purchases',
  'sales',
  'heldInvoices',
  'serviceJobs',
  'parties',
  'partyTransactions',
  'paymentVouchers',
  'driverCollections',
  'driverCollectionTasks',
  'warrantyCollectionTasks',
  'salesReturns',
  'purchaseReturns',
  'warrantyTickets',
  'cashbook',
  'dailyCashRecords',
  'stockAdjustments',
  'stockCheckSessions',
  'stockShortageBills',
  'attendance',
  'advances',
  'salaries',
  'documents',
  'shopMoneyAccessRecords',
  'warrantyDiaryEntries',
  'warrantyDiaryContacts',
  'branchCashCollections',
  'dailyCashVouchers',
  'storeAccounts',
  'storePayments',
  'storePurchaseBills',
  'storeSettlements',
];

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Validates the structural and content integrity of an IndexedDB ERP snapshot
 * before hydrating on startup or replacing a previous valid recovery point.
 */
export function validateOfflineSnapshot(
  snap: OfflineErpSnapshot | null | undefined
): SnapshotValidationResult {
  if (!snap || typeof snap !== 'object') {
    return {
      valid: false,
      recordCount: 0,
      masterCount: 0,
      branchCount: 0,
      checksum: '00000000',
      savedAt: '',
      reason: 'Snapshot is null or not an object',
    };
  }

  const savedAt = typeof snap.savedAt === 'string' ? snap.savedAt.trim() : '';
  if (!savedAt || Number.isNaN(Date.parse(savedAt))) {
    return {
      valid: false,
      recordCount: 0,
      masterCount: 0,
      branchCount: 0,
      checksum: '00000000',
      savedAt: '',
      reason: 'Snapshot is missing a valid savedAt timestamp',
    };
  }

  // Verify core collections are arrays when present (detect corrupted serialization)
  const coreArrayKeys: (keyof OfflineErpSnapshot)[] = [
    'branches',
    'employees',
    'sales',
    'purchases',
    'mobileInventory',
    'watchInventory',
    'accessoryInventory',
    'stockBatches',
    'cashbook',
    'parties',
  ];
  for (const key of coreArrayKeys) {
    const val = snap[key];
    if (val !== undefined && !Array.isArray(val)) {
      return {
        valid: false,
        recordCount: 0,
        masterCount: 0,
        branchCount: 0,
        checksum: '00000000',
        savedAt,
        reason: `Corrupted collection field "${String(key)}" (expected array)`,
      };
    }
  }

  let recordCount = 0;
  const countParts: string[] = [];
  for (const key of BUSINESS_SNAPSHOT_KEYS) {
    const arr = snap[key];
    if (Array.isArray(arr)) {
      // Exclude built-in default party-cash when counting real business records
      const count =
        key === 'parties'
          ? arr.filter((p: any) => p && p.id !== 'party-cash').length
          : arr.length;
      recordCount += count;
      countParts.push(`${String(key)}:${count}`);
    }
  }

  const branchCount = Array.isArray(snap.branches) ? snap.branches.length : 0;
  const employeeCount = Array.isArray(snap.employees) ? snap.employees.length : 0;
  const masterCount = branchCount + employeeCount;

  if (masterCount === 0 && recordCount === 0 && !snap.settings) {
    return {
      valid: false,
      recordCount: 0,
      masterCount: 0,
      branchCount: 0,
      checksum: '00000000',
      savedAt,
      reason: 'Snapshot contains no branches, users, settings, or business records',
    };
  }

  const branchSig = Array.isArray(snap.branches)
    ? snap.branches.map((b) => b?.id || '').sort().join(',')
    : '';
  const checksum = fnv1aHex(`${savedAt}|${branchSig}|${masterCount}|${countParts.join('|')}`);

  return {
    valid: true,
    recordCount,
    masterCount,
    branchCount,
    checksum,
    savedAt,
  };
}

/**
 * Protects valid local snapshots from ever being overwritten by an empty,
 * corrupted, or drastically truncated state during boot/crash/offline errors.
 */
export function shouldAcceptSnapshotReplacement(
  existingSnap: OfflineErpSnapshot | null | undefined,
  incomingSnap: OfflineErpSnapshot | null | undefined,
  options?: { allowEmptyOverwrite?: boolean }
): SnapshotReplacementDecision {
  const incomingCheck = validateOfflineSnapshot(incomingSnap);
  const existingCheck = validateOfflineSnapshot(existingSnap);

  if (!incomingCheck.valid) {
    return {
      accept: false,
      reason: `Rejected invalid snapshot: ${incomingCheck.reason || 'failed schema validation'}`,
      existingRecordCount: existingCheck.recordCount,
      incomingRecordCount: incomingCheck.recordCount,
    };
  }

  if (
    !options?.allowEmptyOverwrite &&
    existingCheck.valid &&
    existingCheck.recordCount > 0 &&
    incomingCheck.recordCount === 0
  ) {
    return {
      accept: false,
      reason: `Blocked empty snapshot overwrite (preserving ${existingCheck.recordCount} existing local business records)`,
      existingRecordCount: existingCheck.recordCount,
      incomingRecordCount: 0,
    };
  }

  return {
    accept: true,
    reason: 'Snapshot validated cleanly',
    existingRecordCount: existingCheck.recordCount,
    incomingRecordCount: incomingCheck.recordCount,
  };
}

/**
 * Selects the newest valid snapshot with actual business records from a list of
 * candidates (e.g. `latest` + rolling recovery points). Falls back automatically
 * if `latest` is corrupted or unexpectedly empty.
 */
export function selectBestValidSnapshot(
  candidates: { id: string; snapshot: OfflineErpSnapshot | null | undefined }[]
): {
  id: string;
  snapshot: OfflineErpSnapshot;
  validation: SnapshotValidationResult;
  fallbackUsed: boolean;
} | null {
  const validEntries: {
    id: string;
    snapshot: OfflineErpSnapshot;
    validation: SnapshotValidationResult;
    index: number;
  }[] = [];

  candidates.forEach((cand, index) => {
    if (!cand.snapshot) return;
    const validation = validateOfflineSnapshot(cand.snapshot);
    if (validation.valid) {
      validEntries.push({
        id: cand.id,
        snapshot: cand.snapshot,
        validation,
        index,
      });
    }
  });

  if (validEntries.length === 0) return null;

  // Prefer the newest valid snapshot that actually has business records (> 0)
  const populated = validEntries
    .filter((e) => e.validation.recordCount > 0)
    .sort((a, b) => b.validation.savedAt.localeCompare(a.validation.savedAt));

  if (populated.length > 0) {
    const chosen = populated[0];
    return {
      id: chosen.id,
      snapshot: chosen.snapshot,
      validation: chosen.validation,
      fallbackUsed: chosen.id !== 'latest',
    };
  }

  // Otherwise choose newest valid master-only snapshot
  validEntries.sort((a, b) => b.validation.savedAt.localeCompare(a.validation.savedAt));
  const chosen = validEntries[0];
  return {
    id: chosen.id,
    snapshot: chosen.snapshot,
    validation: chosen.validation,
    fallbackUsed: chosen.id !== 'latest',
  };
}

/**
 * Deterministic operation ID per (collection, docId, actionType) to guarantee
 * idempotent queueing and zero duplicate invoices/transactions across retries.
 */
export function buildDeterministicOpId(
  collection: string,
  docId: string,
  actionType: 'persist' | 'delete' = 'persist'
): string {
  return `op:${collection}:${docId}:${actionType}`;
}

export function normalizeQueueOp(op: Partial<OfflineSyncOperation>): OfflineSyncOperation | null {
  if (!op || !op.collection || !op.docId) return null;
  const actionType: 'persist' | 'delete' = op.actionType === 'delete' ? 'delete' : 'persist';
  const nowIso = new Date().toISOString();
  const status: OfflineSyncOpStatus =
    op.status === 'syncing' || op.status === 'synced' || op.status === 'failed' || op.status === 'pending'
      ? op.status
      : op.quarantined
      ? 'failed'
      : 'pending';

  return {
    opId: op.opId || buildDeterministicOpId(op.collection, op.docId, actionType),
    collection: op.collection,
    docId: op.docId,
    payload: op.payload,
    actionType,
    operation: op.operation || (actionType === 'delete' ? 'delete' : 'set'),
    status,
    timestamp: op.timestamp || nowIso,
    updatedAt: op.updatedAt || op.payload?.updatedAt || op.timestamp || nowIso,
    branchId: op.branchId || op.payload?.branchId,
    actorUid: op.actorUid,
    actorRole: op.actorRole,
    actorUserId: op.actorUserId,
    description: op.description || `${op.collection}/${op.docId}`,
    attempts: typeof op.attempts === 'number' && Number.isFinite(op.attempts) ? op.attempts : 0,
    lastError: op.lastError,
    errorCode: op.errorCode,
    failedAt: op.failedAt,
    quarantined: Boolean(op.quarantined || status === 'failed'),
    syncedAt: op.syncedAt,
    enqueuedOffline: Boolean(op.enqueuedOffline),
  };
}

/**
 * Crash-recovery normalizer called on ERP startup:
 * - Resets any stuck `syncing` items (interrupted by tab close / crash) back to `pending`
 * - Preserves quarantined `failed` (permission-denied) items isolated so they never loop
 * - Deduplicates by `${collection}/${docId}`, keeping the newest payload/timestamp
 */
export function recoverStuckSyncingOps(rawOps: Partial<OfflineSyncOperation>[]): {
  ops: OfflineSyncOperation[];
  recoveredCount: number;
} {
  let recoveredCount = 0;
  const dedupMap = new Map<string, OfflineSyncOperation>();

  for (const raw of rawOps || []) {
    const normalized = normalizeQueueOp(raw);
    if (!normalized) continue;
    if (normalized.status === 'synced') continue;

    if (normalized.status === 'syncing') {
      normalized.status = 'pending';
      normalized.quarantined = false;
      recoveredCount += 1;
    }

    const key = `${normalized.collection}/${normalized.docId}`;
    const prev = dedupMap.get(key);
    if (!prev || (normalized.timestamp || '') >= (prev.timestamp || '')) {
      dedupMap.set(key, normalized);
    }
  }

  return {
    ops: Array.from(dedupMap.values()),
    recoveredCount,
  };
}

/**
 * Classifies Firestore write errors precisely so `permission-denied` items are
 * immediately quarantined instead of infinite-looping, while transient network
 * errors remain `pending` for automatic retry when connectivity returns.
 */
export function classifyQueueWriteError(err: unknown): QueueErrorClassification {
  const rawCode = String((err as any)?.code || '').trim();
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : String((err as any)?.message || err || 'Unknown Firestore sync error');
  const combined = `${rawCode} ${rawMessage}`.toLowerCase();

  const isPermissionDenied =
    combined.includes('permission-denied') ||
    combined.includes('permission_denied') ||
    combined.includes('missing or insufficient permissions') ||
    combined.includes('insufficient permissions');

  const isQuotaError =
    combined.includes('resource-exhausted') ||
    combined.includes('resource_exhausted') ||
    combined.includes('quota exceeded') ||
    combined.includes('too many requests');

  const isAuthError =
    combined.includes('unauthenticated') ||
    combined.includes('auth_required') ||
    combined.includes('admin-restricted-operation') ||
    combined.includes('operation-not-allowed');

  const isNetworkError =
    !isPermissionDenied &&
    (combined.includes('unavailable') ||
      combined.includes('client is offline') ||
      combined.includes('network-request-failed') ||
      combined.includes('failed to fetch') ||
      combined.includes('deadline-exceeded') ||
      combined.includes('err_internet_disconnected'));

  const errorCode =
    rawCode ||
    (isPermissionDenied
      ? 'permission-denied'
      : isQuotaError
      ? 'resource-exhausted'
      : isAuthError
      ? 'unauthenticated'
      : isNetworkError
      ? 'unavailable'
      : 'sync-error');

  return {
    isPermissionDenied,
    isNetworkError,
    isQuotaError,
    isAuthError,
    errorCode,
    errorMessage: rawMessage,
  };
}

/**
 * Attaches required Firestore metadata (`branchId`, `updatedAt`, `actorUid`, `actorRole`)
 * before queueing or writing, while respecting strict-key collections and stripping
 * Admin-only protected settings keys for non-admin sessions.
 */
export function attachSyncMetadata<T extends Record<string, any>>(
  collectionName: string,
  payload: T,
  context: SyncActorContext,
  options?: {
    isBranchScoped?: boolean;
    allowAllBranch?: boolean;
    existingSettingsSnapshot?: Record<string, any>;
  }
): T {
  if (!payload || typeof payload !== 'object') return payload;
  const out: Record<string, any> = { ...payload };
  const nowIso = new Date().toISOString();

  // Enforce concrete branchId on branch-scoped records (never 'ALL' or empty unless explicitly allowed for non-locked portal store/activity records)
  if (options?.isBranchScoped) {
    const resolve = context.resolveBranchId || ((v?: string) => (v || '').trim());
    const rawBr = typeof out.branchId === 'string' ? out.branchId.trim() : '';
    if (context.lockedBranchId && context.lockedBranchId !== 'ALL') {
      out.branchId = resolve(context.lockedBranchId);
    } else if (options?.allowAllBranch && rawBr === 'ALL') {
      out.branchId = 'ALL';
    } else if (!rawBr || rawBr === 'ALL') {
      const candidate =
        (context.activeBranchId && context.activeBranchId !== 'ALL' ? context.activeBranchId : '') ||
        'br-main';
      out.branchId = resolve(candidate);
    } else {
      out.branchId = resolve(rawBr);
    }
  }

  // Non-admin writes to settings/general must never mutate protected Admin backup keys
  if (collectionName === 'settings' && !context.isAdmin) {
    const existing = options?.existingSettingsSnapshot;
    for (const key of PROTECTED_BACKUP_SETTINGS_KEYS) {
      if (existing && key in existing) {
        out[key] = existing[key];
      } else {
        delete out[key];
      }
    }
  }

  // Respect strict keys().hasOnly() collections so we never inject disallowed keys
  if (!STRICT_KEY_COLLECTIONS.has(collectionName)) {
    if (!out.updatedAt || typeof out.updatedAt !== 'string') {
      out.updatedAt = nowIso;
    }
    if (context.actorUid && !out.actorUid) {
      out.actorUid = context.actorUid;
    }
    if (context.actorRole && !out.actorRole) {
      out.actorRole = context.actorRole;
    }
  }

  return out as T;
}

/**
 * Extracts a comparable ISO timestamp string from any ERP record for deterministic
 * conflict resolution (`updatedAt` / `lastUpdatedAt` / `timestamp` / `createdAt`).
 */
export function extractRecordVersionTimestamp(record: any): string {
  if (!record || typeof record !== 'object') return '';
  const candidates = [
    record.updatedAt,
    record.lastUpdatedAt,
    record.modifiedAt,
    record.timestamp,
    record.createdAt,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      return c.trim();
    }
  }
  return '';
}

/**
 * Compares two version timestamps safely (ISO strings or epoch parseable dates).
 * Returns > 0 if `a` is strictly newer than `b`, < 0 if `a` is older, 0 if equal/incomparable.
 */
export function compareVersionTimestamps(a?: string, b?: string): number {
  const cleanA = (a || '').trim();
  const cleanB = (b || '').trim();
  if (!cleanA && !cleanB) return 0;
  if (cleanA && !cleanB) return 1;
  if (!cleanA && cleanB) return -1;
  const msA = Date.parse(cleanA);
  const msB = Date.parse(cleanB);
  if (!Number.isNaN(msA) && !Number.isNaN(msB)) {
    return msA - msB;
  }
  return cleanA.localeCompare(cleanB);
}

/**
 * Merges incoming Firestore collection documents with local records and pending/failed
 * offline operations while enforcing:
 * 1. Cloud Overwrite Protection: Never wipes valid local records when an empty or cached
 *    cloud snapshot arrives before server confirmation.
 * 2. Timestamp Conflict Resolution: Older local queued mutations NEVER overwrite newer
 *    server documents (`serverUpdatedAt > localUpdatedAt`).
 * 3. Strict Multi-Branch Isolation: Non-admin / branch-scoped merges strictly filter by
 *    `allowedBranchIds` so branches never mix stock, invoices, or cash/bank ledgers.
 */
export function mergeServerAndLocalCollection<T extends { id: string }>(params: {
  colName: string;
  serverDocs: T[];
  localDocs: T[];
  pendingOps: OfflineSyncOperation[];
  allowedBranchIds: Set<string> | null;
  isBranchScoped: boolean;
  isServerFromCache: boolean;
  hasHydratedFromServerBefore: boolean;
  resolveBranch: (raw?: string) => string;
}): {
  merged: T[];
  preservedLocalDueToEmptyCloud: boolean;
  skippedStaleLocalOpIds: string[];
} {
  const {
    colName,
    serverDocs,
    localDocs,
    pendingOps,
    allowedBranchIds,
    isBranchScoped,
    isServerFromCache,
    hasHydratedFromServerBefore,
    resolveBranch,
  } = params;

  const isAllowedByBranch = (record: any): boolean => {
    if (!allowedBranchIds || !isBranchScoped) return true;
    const rawBr = (record?.branchId || '').trim();
    if (!rawBr) return false;
    if (rawBr === 'ALL') return allowedBranchIds.has('ALL');
    return allowedBranchIds.has(resolveBranch(rawBr));
  };

  // Guard: If cloud delivers an empty snapshot from cache OR an empty first snapshot while
  // we already have valid local business records, preserve local records instead of wiping!
  const scopedLocalDocs = localDocs.filter(isAllowedByBranch);
  const preservedLocalDueToEmptyCloud =
    serverDocs.length === 0 &&
    scopedLocalDocs.length > 0 &&
    (isServerFromCache || !hasHydratedFromServerBefore);

  const mergedMap = new Map<string, T>();

  const localById = new Map<string, T>();
  for (const item of scopedLocalDocs) {
    if (item?.id) localById.set(item.id, item);
  }

  if (preservedLocalDueToEmptyCloud) {
    for (const item of scopedLocalDocs) {
      if (item?.id) mergedMap.set(item.id, item);
    }
  } else {
    for (const item of serverDocs) {
      if (!item?.id) continue;
      if (!isAllowedByBranch(item)) continue;
      // Monotonic soft-delete guard for branches/users: a stale cache snapshot cannot un-delete a deleted branch/worker
      if ((colName === 'branches' || colName === 'users') && isServerFromCache) {
        const localRec = localById.get(item.id) as any;
        if (localRec?.isDeleted === true && !(item as any)?.isDeleted) {
          mergedMap.set(item.id, localRec);
          continue;
        }
      }
      mergedMap.set(item.id, item);
    }
  }

  // Overlay unconfirmed local operations (`pending`, `syncing`, `failed`) respecting updatedAt
  const skippedStaleLocalOpIds: string[] = [];
  for (const op of pendingOps) {
    if (op.collection !== colName || !op.docId || op.status === 'synced') continue;

    if (op.actionType === 'delete') {
      const existingServer = mergedMap.get(op.docId);
      const serverTs = extractRecordVersionTimestamp(existingServer);
      const opTs = op.updatedAt || op.timestamp;
      if (existingServer && serverTs && compareVersionTimestamps(serverTs, opTs) > 0) {
        // Server was updated MORE RECENTLY than local delete -> keep newer server record
        skippedStaleLocalOpIds.push(op.opId);
        continue;
      }
      mergedMap.delete(op.docId);
      continue;
    }

    const payload =
      op.payload && typeof op.payload === 'object'
        ? ({ ...op.payload, id: op.docId } as Record<string, any>)
        : null;
    if (!payload) continue;

    if (isBranchScoped) {
      const opBr = resolveBranch(payload.branchId || op.branchId);
      if (allowedBranchIds && !allowedBranchIds.has(opBr)) {
        continue;
      }
      if (opBr && opBr !== 'ALL') {
        payload.branchId = opBr;
      }
    }

    const existingServer = mergedMap.get(op.docId);
    if (existingServer && !preservedLocalDueToEmptyCloud) {
      const serverTs = extractRecordVersionTimestamp(existingServer);
      const localTs = extractRecordVersionTimestamp(payload) || op.updatedAt || op.timestamp;
      if (serverTs && localTs && compareVersionTimestamps(serverTs, localTs) > 0) {
        // Newer server version wins -> older local data never overwrites newer server data
        skippedStaleLocalOpIds.push(op.opId);
        continue;
      }
    }

    mergedMap.set(op.docId, payload as T);
  }

  return {
    merged: Array.from(mergedMap.values()),
    preservedLocalDueToEmptyCloud,
    skippedStaleLocalOpIds,
  };
}

/**
 * Compares the local IndexedDB snapshot against a silent disk/vault/folder auto-backup
 * and selects whichever valid non-empty snapshot is strictly newer (with >500ms skew guard).
 */
export function selectPreferredLocalSnapshot(
  offlineDbSnap: OfflineErpSnapshot | null | undefined,
  silentAutoSnap: OfflineErpSnapshot | null | undefined
): {
  chosen: 'offline_db' | 'silent_backup' | 'none';
  snapshot: OfflineErpSnapshot | null;
} {
  const offlineVal = offlineDbSnap ? validateOfflineSnapshot(offlineDbSnap) : null;
  const silentVal = silentAutoSnap ? validateOfflineSnapshot(silentAutoSnap) : null;

  const offlineUsable = Boolean(offlineDbSnap && offlineVal?.valid && offlineVal.recordCount > 0);
  const silentUsable = Boolean(silentAutoSnap && silentVal?.valid && silentVal.recordCount > 0);

  if (!offlineUsable && !silentUsable) {
    // Allow settings/branch-only snapshot if one exists
    if (offlineDbSnap && offlineVal?.valid && offlineVal.branchCount > 0) {
      return { chosen: 'offline_db', snapshot: offlineDbSnap };
    }
    if (silentAutoSnap && silentVal?.valid && silentVal.branchCount > 0) {
      return { chosen: 'silent_backup', snapshot: silentAutoSnap };
    }
    return { chosen: 'none', snapshot: null };
  }

  if (!offlineUsable && silentUsable) {
    return { chosen: 'silent_backup', snapshot: silentAutoSnap! };
  }
  if (offlineUsable && !silentUsable) {
    return { chosen: 'offline_db', snapshot: offlineDbSnap! };
  }

  // Both valid and non-empty: compare savedAt timestamps accurately
  const offMs = offlineDbSnap?.savedAt ? Date.parse(offlineDbSnap.savedAt) : Number.NaN;
  const silMs = silentAutoSnap?.savedAt ? Date.parse(silentAutoSnap.savedAt) : Number.NaN;

  if (!Number.isNaN(offMs) && !Number.isNaN(silMs)) {
    if (silMs - offMs > 500) {
      return { chosen: 'silent_backup', snapshot: silentAutoSnap! };
    }
    return { chosen: 'offline_db', snapshot: offlineDbSnap! };
  }

  if (Number.isNaN(offMs) && !Number.isNaN(silMs)) {
    return { chosen: 'silent_backup', snapshot: silentAutoSnap! };
  }
  if (!Number.isNaN(offMs) && Number.isNaN(silMs)) {
    return { chosen: 'offline_db', snapshot: offlineDbSnap! };
  }

  if ((silentVal?.recordCount || 0) > (offlineVal?.recordCount || 0)) {
    return { chosen: 'silent_backup', snapshot: silentAutoSnap! };
  }
  return { chosen: 'offline_db', snapshot: offlineDbSnap! };
}

/**
 * Overlays queued offline operations (`sync_queue`) on top of an already-hydrated local snapshot
 * so offline sales, purchases, and stock deductions captured in `sync_queue` immediately before
 * app close/crash are NEVER lost or reverted to older backup stock counts.
 */
export function overlayPendingOfflineOpsOntoCollection<T extends { id: string }>(params: {
  colName: string;
  currentDocs: T[];
  pendingOps: OfflineSyncOperation[];
  allowedBranchIds: Set<string> | null;
  isBranchScoped: boolean;
  snapshotSavedAt?: string;
  resolveBranch: (raw?: string) => string;
}): {
  merged: T[];
  appliedCount: number;
} {
  const {
    colName,
    currentDocs,
    pendingOps,
    allowedBranchIds,
    isBranchScoped,
    snapshotSavedAt,
    resolveBranch,
  } = params;

  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    return { merged: currentDocs, appliedCount: 0 };
  }

  const relevantOps = pendingOps.filter(
    (op) =>
      op &&
      op.collection === colName &&
      Boolean(op.docId) &&
      op.status !== 'synced' &&
      !op.quarantined
  );
  if (relevantOps.length === 0) {
    return { merged: currentDocs, appliedCount: 0 };
  }

  const map = new Map<string, T>();
  for (const docItem of currentDocs) {
    if (docItem?.id) map.set(docItem.id, docItem);
  }

  const isAllowedByBranch = (record: any): boolean => {
    if (!allowedBranchIds || !isBranchScoped) return true;
    const rawBr = (record?.branchId || '').trim();
    if (!rawBr) return false;
    if (rawBr === 'ALL') return allowedBranchIds.has('ALL');
    return allowedBranchIds.has(resolveBranch(rawBr));
  };

  let appliedCount = 0;
  for (const op of relevantOps) {
    if (op.actionType === 'delete') {
      const existing = map.get(op.docId);
      if (existing) {
        const existingTs = extractRecordVersionTimestamp(existing) || snapshotSavedAt || '';
        const opTs = op.updatedAt || op.timestamp || '';
        if (existingTs && opTs && compareVersionTimestamps(existingTs, opTs) > 0) {
          continue;
        }
        map.delete(op.docId);
        appliedCount += 1;
      }
      continue;
    }

    const payload =
      op.payload && typeof op.payload === 'object'
        ? ({ ...op.payload, id: op.docId } as Record<string, any>)
        : null;
    if (!payload) continue;

    if (isBranchScoped) {
      const rawBr = payload.branchId || op.branchId;
      const opBr = rawBr === 'ALL' ? 'ALL' : resolveBranch(rawBr);
      if (allowedBranchIds && !isAllowedByBranch({ branchId: opBr })) {
        continue;
      }
      if (opBr && opBr !== 'ALL') {
        payload.branchId = opBr;
      }
    }

    const existing = map.get(op.docId);
    if (existing) {
      const existingTs = extractRecordVersionTimestamp(existing) || '';
      const opTs = extractRecordVersionTimestamp(payload) || op.updatedAt || op.timestamp || '';
      if (existingTs && opTs && compareVersionTimestamps(existingTs, opTs) > 0) {
        // Snapshot already holds an even newer mutation for this record
        continue;
      }
    }

    map.set(op.docId, payload as T);
    appliedCount += 1;
  }

  return {
    merged: Array.from(map.values()),
    appliedCount,
  };
}

