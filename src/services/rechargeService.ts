import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  where,
  type Unsubscribe,
} from './offlineFirestoreShim';
import {
  classifyFirestoreFailure,
  db,
  ensureCloudSession,
  handleFirestoreError,
  isFirestoreQuotaCircuitOpen,
  onQuotaCircuitChange,
  OperationType,
} from '../firebase';
import {
  RechargeAuditActionType,
  RechargeAuditLog,
  RechargeBalanceTopup,
  RechargeColumnConfig,
  RechargeCommissionType,
  RechargeCustomColumn,
  RechargeDailyLedger,
  RechargeDailyOperatorRolloverSummary,
  RechargeDailyProfitTransferItem,
  RechargeDayClosing,
  RechargeMonthClosing,
  RechargeMonthClosingHistoryEntry,
  RechargeMonthClosingOperatorSummary,
  RechargeOperator,
  RechargeOperatorPreset,
  RechargePaymentMethod,
  RechargeRegisterEntry,
  RechargeRegisterLineConfig,
  RechargeRegisterOperatorKey,
  RechargeRegisterParentOperator,
  RechargeTransaction,
} from '../types/recharge';
import {
  AccessoryItem,
  CashbookEntry,
  EmployeeUser,
  LineItem,
  SalesInvoice,
} from '../types/erp';
import { erpStore } from './erpStore';
import {
  getQatarMonthKey,
  getQatarNowIso,
  getQatarTodayYmd,
  shiftMonthKey,
} from '../utils/qatarDate';
import { isAdminRole, isReadOnlySupervisor } from './security';

export function round2(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function formatQar(value: number, currencyCode: string = 'QAR'): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const cur = String(currencyCode || 'QAR').toUpperCase();
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${cur}`;
}

export function formatAmountPlain(value: number): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatMonthLabel(monthKey: string): string {
  const match = (monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey || '';
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return monthKey;
  }
}

export function getNextMonthKey(monthKey: string): string {
  return shiftMonthKey(monthKey || getQatarMonthKey(), 1);
}

export function getPrevMonthKey(monthKey: string): string {
  return shiftMonthKey(monthKey || getQatarMonthKey(), -1);
}

export function shiftYmdDate(ymd: string, deltaDays: number): string {
  const match = (ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return getQatarTodayYmd();
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateIdempotencyKey(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}_${Date.now()}_${rand}`;
}

export function calculateRechargeProfit(
  operator: Pick<RechargeOperator, 'commissionType' | 'commissionRate' | 'costRate'> | null | undefined,
  rechargeAmount: number,
  customerPaid: number
): number {
  const amt = Math.max(0, Number(rechargeAmount) || 0);
  const paid = Math.max(0, Number(customerPaid) || 0);
  if (!operator || amt <= 0) return 0;

  if (operator.commissionType === 'percentage') {
    const rate = Math.max(0, Number(operator.commissionRate) || 0);
    const commission = (amt * rate) / 100;
    const customerDiff = paid - amt;
    return round2(commission + customerDiff);
  }

  // Fixed margin / cost-rate mode
  const costRate = Number(operator.costRate);
  if (Number.isFinite(costRate) && costRate > 0 && costRate < 100) {
    const machineCost = (amt * costRate) / 100;
    return round2(paid - machineCost);
  }
  const fixedMargin = Math.max(0, Number(operator.commissionRate) || 0);
  return round2(fixedMargin + (paid - amt));
}

function buildSafeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function makeDailyLedgerId(branchId: string, operatorId: string, date: string): string {
  return buildSafeDocId(`${branchId}_${operatorId}_${date}`);
}

function makeMonthClosingId(branchId: string, monthKey: string): string {
  return buildSafeDocId(`${branchId}_${monthKey}`);
}

function makeDayClosingId(branchId: string, date: string): string {
  return buildSafeDocId(`${branchId}_${date}`);
}

function makeDailyProfitCashbookId(branchId: string, monthKey: string, txDate: string): string {
  return buildSafeDocId(`recharge_profit_${branchId}_${monthKey}_${txDate}`);
}

function makeAuditLogId(action: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return buildSafeDocId(`rch_aud_${action.toLowerCase()}_${Date.now()}_${rand}`);
}

function makeReceiptNumber(branchId: string): string {
  const branch = erpStore.branches.find((b) => erpStore.isSameBranch(b.id, branchId));
  const code = (branch?.branchCode || branchId).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'BR';
  const ymd = getQatarTodayYmd().replace(/-/g, '').slice(2);
  const tail = String(Date.now()).slice(-5);
  return `RCH-${code}-${ymd}-${tail}`;
}

function resolveBranchMeta(branchId: string) {
  const branch = erpStore.branches.find((b) => erpStore.isSameBranch(b.id, branchId));
  return {
    branchId,
    branchCode: (branch?.branchCode || branchId).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'BR',
    branchName: branch?.name || branch?.shopName || branchId,
    branchShopName: branch?.shopName || branch?.name || erpStore.settings.shopNameEn || 'MY SHOP ERP',
    branchPhone: branch?.phone || erpStore.settings.phone || '',
  };
}

function syncCashbookEntryInStore(entry: CashbookEntry): void {
  const idx = erpStore.cashbook.findIndex((c) => c.id === entry.id);
  if (idx >= 0) {
    erpStore.cashbook[idx] = { ...entry };
  } else {
    erpStore.cashbook.unshift({ ...entry });
  }
  const storeAny = erpStore as unknown as { notifyListenersOnly?: () => void };
  storeAny.notifyListenersOnly?.();
}

// ============================================================================
// ============================================================================
// LOCAL OFFLINE CACHE & FULL MULTI-BRANCH BACKUP / RESTORE FOR RECHARGE MODULE
// ============================================================================

const RECHARGE_LOCAL_CACHE_KEY = 'my_erp_recharge_local_cache_v1';

export interface RechargeBackupSnapshot {
  operators: RechargeOperator[];
  transactions: RechargeTransaction[];
  topups: RechargeBalanceTopup[];
  dailyLedgers: RechargeDailyLedger[];
  columnConfigs: RechargeColumnConfig[];
  dayClosings: RechargeDayClosing[];
  monthClosings: RechargeMonthClosing[];
  auditLogs: RechargeAuditLog[];
  registerLines: RechargeRegisterLineConfig[];
  registerEntries: RechargeRegisterEntry[];
}

function createEmptyRechargeCache(): RechargeBackupSnapshot {
  return {
    operators: [],
    transactions: [],
    topups: [],
    dailyLedgers: [],
    columnConfigs: [],
    dayClosings: [],
    monthClosings: [],
    auditLogs: [],
    registerLines: [],
    registerEntries: [],
  };
}

let rechargeLocalCache: RechargeBackupSnapshot | null = null;
const rechargeCacheListeners = new Set<() => void>();

function readRechargeLocalCache(): RechargeBackupSnapshot {
  if (rechargeLocalCache) return rechargeLocalCache;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(RECHARGE_LOCAL_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          rechargeLocalCache = {
            operators: Array.isArray(parsed.operators) ? parsed.operators : [],
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            topups: Array.isArray(parsed.topups) ? parsed.topups : [],
            dailyLedgers: Array.isArray(parsed.dailyLedgers) ? parsed.dailyLedgers : [],
            columnConfigs: Array.isArray(parsed.columnConfigs) ? parsed.columnConfigs : [],
            dayClosings: Array.isArray(parsed.dayClosings) ? parsed.dayClosings : [],
            monthClosings: Array.isArray(parsed.monthClosings) ? parsed.monthClosings : [],
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
            registerLines: Array.isArray(parsed.registerLines) ? parsed.registerLines : [],
            registerEntries: Array.isArray(parsed.registerEntries) ? parsed.registerEntries : [],
          };
          return rechargeLocalCache;
        }
      }
    }
  } catch {
    // ignore corrupt cache
  }
  rechargeLocalCache = createEmptyRechargeCache();
  return rechargeLocalCache;
}

function writeRechargeLocalCache(next: RechargeBackupSnapshot): void {
  rechargeLocalCache = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECHARGE_LOCAL_CACHE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore quota error in localStorage
  }
}

function notifyRechargeCacheListeners(): void {
  rechargeCacheListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

export function onRechargeLocalCacheChange(listener: () => void): Unsubscribe {
  rechargeCacheListeners.add(listener);
  return () => {
    rechargeCacheListeners.delete(listener);
  };
}

function mergeScopedCacheItems<T extends { id?: string; branchId?: string; monthKey?: string }>(
  existing: T[],
  incoming: T[],
  scope: { branchId: string; monthKey?: string }
): T[] {
  const retained = existing.filter((item) => {
    if (item.branchId !== scope.branchId) return true;
    if (scope.monthKey && item.monthKey !== scope.monthKey) return true;
    return false;
  });
  return [...retained, ...incoming];
}

function cacheRechargeCollection<
  K extends Exclude<keyof RechargeBackupSnapshot, 'columnConfigs'>
>(key: K, items: RechargeBackupSnapshot[K], scope: { branchId: string; monthKey?: string }): void {
  const cur = readRechargeLocalCache();
  const merged = mergeScopedCacheItems(cur[key] as any[], items as any[], scope) as RechargeBackupSnapshot[K];
  writeRechargeLocalCache({ ...cur, [key]: merged });
}

function cacheRechargeColumnConfig(config: RechargeColumnConfig): void {
  const cur = readRechargeLocalCache();
  const retained = cur.columnConfigs.filter((c) => c.branchId !== config.branchId);
  writeRechargeLocalCache({ ...cur, columnConfigs: [...retained, config] });
}

export function exportRechargeBackupSnapshot(): RechargeBackupSnapshot {
  const cur = readRechargeLocalCache();
  return {
    operators: [...cur.operators],
    transactions: [...cur.transactions],
    topups: [...cur.topups],
    dailyLedgers: [...cur.dailyLedgers],
    columnConfigs: [...cur.columnConfigs],
    dayClosings: [...cur.dayClosings],
    monthClosings: [...cur.monthClosings],
    auditLogs: [...cur.auditLogs],
    registerLines: [...cur.registerLines],
    registerEntries: [...cur.registerEntries],
  };
}

export function restoreRechargeBackupSnapshot(
  incoming: Partial<RechargeBackupSnapshot> | null | undefined,
  options?: {
    lockedBranch?: string | null;
    resolveBranchId?: (id: string) => string;
    replace?: boolean;
  }
): number {
  if (!incoming || typeof incoming !== 'object') return 0;
  const cur = readRechargeLocalCache();
  const lockedBranch = options?.lockedBranch || null;
  const resolveBr = options?.resolveBranchId || ((id: string) => id);
  const replace = Boolean(options?.replace && !lockedBranch);
  let restored = 0;

  const mergeById = <T extends { id?: string; branchId?: string }>(
    current: T[],
    next?: T[]
  ): T[] => {
    if (!Array.isArray(next)) return current;
    if (next.length === 0) return replace ? [] : current;
    const map = replace ? new Map<string, T>() : new Map(current.map((x) => [String(x.id || ''), x]));
    for (const item of next) {
      if (!item || !item.id) continue;
      if (lockedBranch) {
        const itemBr = item.branchId;
        if (!itemBr || resolveBr(itemBr) !== lockedBranch) continue;
      }
      map.set(String(item.id), item);
      restored += 1;
    }
    return Array.from(map.values());
  };

  const mergeConfigs = (
    current: RechargeColumnConfig[],
    next?: RechargeColumnConfig[]
  ): RechargeColumnConfig[] => {
    if (!Array.isArray(next)) return current;
    if (next.length === 0) return replace ? [] : current;
    const map = replace ? new Map<string, RechargeColumnConfig>() : new Map(current.map((x) => [x.branchId, x]));
    for (const cfg of next) {
      if (!cfg || !cfg.branchId) continue;
      if (lockedBranch && resolveBr(cfg.branchId) !== lockedBranch) continue;
      map.set(cfg.branchId, cfg);
      restored += 1;
    }
    return Array.from(map.values());
  };

  const nextState: RechargeBackupSnapshot = {
    operators: mergeById(cur.operators, incoming.operators),
    transactions: mergeById(cur.transactions, incoming.transactions),
    topups: mergeById(cur.topups, incoming.topups),
    dailyLedgers: mergeById(cur.dailyLedgers, incoming.dailyLedgers),
    columnConfigs: mergeConfigs(cur.columnConfigs, incoming.columnConfigs),
    dayClosings: mergeById(cur.dayClosings, incoming.dayClosings),
    monthClosings: mergeById(cur.monthClosings, incoming.monthClosings),
    auditLogs: mergeById(cur.auditLogs, incoming.auditLogs),
    registerLines: mergeById(cur.registerLines, incoming.registerLines),
    registerEntries: mergeById(cur.registerEntries, incoming.registerEntries),
  };

  writeRechargeLocalCache(nextState);
  notifyRechargeCacheListeners();
  return restored;
}

// ============================================================================
// REAL-TIME BOUNDED SUBSCRIPTIONS (Strictly Scoped by branchId & monthKey)
// ============================================================================

function attachQuotaGuardedListener(
  collectionName: string,
  attach: () => Unsubscribe,
  onError?: (message: string) => void,
  deliverCached?: () => void
): Unsubscribe {
  if (deliverCached) {
    try {
      deliverCached();
    } catch {
      // ignore
    }
  }
  const stopCacheWatch = deliverCached ? onRechargeLocalCacheChange(deliverCached) : () => {};
  if (isFirestoreQuotaCircuitOpen()) {
    onError?.('Cloud reads are paused briefly due to Firestore daily quota limits.');
    return () => {
      stopCacheWatch();
    };
  }
  let innerUnsub: Unsubscribe | null = attach();
  const stopQuotaWatch = onQuotaCircuitChange((open) => {
    if (open && innerUnsub) {
      try {
        innerUnsub();
      } catch {}
      innerUnsub = null;
      if (deliverCached) {
        try {
          deliverCached();
        } catch {}
      }
      onError?.(`Firestore quota limit reached (${collectionName}). Cloud listener paused safely.`);
    }
  });
  return () => {
    stopCacheWatch();
    stopQuotaWatch();
    if (innerUnsub) {
      try {
        innerUnsub();
      } catch {}
      innerUnsub = null;
    }
  };
}

export function subscribeRechargeOperators(
  branchId: string,
  onData: (items: RechargeOperator[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .operators.filter((x) => x.branchId === branchId)
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_operators'),
    where('branchId', '==', branchId),
    limit(100)
  );
  return attachQuotaGuardedListener(
    'recharge_operators',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeOperator, 'id'>) }))
            .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
          cacheRechargeCollection('operators', list, { branchId });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_operators' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeTransactions(
  branchId: string,
  monthKey: string,
  onData: (items: RechargeTransaction[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL' || !monthKey) {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .transactions.filter((x) => x.branchId === branchId && x.monthKey === monthKey)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_transactions'),
    where('branchId', '==', branchId),
    where('monthKey', '==', monthKey),
    limit(2000)
  );
  return attachQuotaGuardedListener(
    'recharge_transactions',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeTransaction, 'id'>) }))
            .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
          cacheRechargeCollection('transactions', list, { branchId, monthKey });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_transactions' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeTopups(
  branchId: string,
  monthKey: string,
  onData: (items: RechargeBalanceTopup[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL' || !monthKey) {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .topups.filter((x) => x.branchId === branchId && x.monthKey === monthKey)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_balance_topups'),
    where('branchId', '==', branchId),
    where('monthKey', '==', monthKey),
    limit(500)
  );
  return attachQuotaGuardedListener(
    'recharge_balance_topups',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeBalanceTopup, 'id'>) }))
            .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
          cacheRechargeCollection('topups', list, { branchId, monthKey });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_balance_topups' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeDailyLedgers(
  branchId: string,
  monthKey: string,
  onData: (items: RechargeDailyLedger[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL' || !monthKey) {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .dailyLedgers.filter((x) => x.branchId === branchId && x.monthKey === monthKey)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_daily_ledgers'),
    where('branchId', '==', branchId),
    where('monthKey', '==', monthKey),
    limit(1000)
  );
  return attachQuotaGuardedListener(
    'recharge_daily_ledgers',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeDailyLedger, 'id'>) }))
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          cacheRechargeCollection('dailyLedgers', list, { branchId, monthKey });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_daily_ledgers' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeColumnConfig(
  branchId: string,
  onData: (config: RechargeColumnConfig | null) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData(null);
    return () => {};
  }
  const deliverCached = () => {
    const found = readRechargeLocalCache().columnConfigs.find((c) => c.branchId === branchId);
    if (found) onData(found);
    else if (isFirestoreQuotaCircuitOpen()) onData({ branchId, columns: [], updatedAt: '', updatedBy: '' });
  };
  const ref = doc(db, 'recharge_column_configs', buildSafeDocId(branchId));
  return attachQuotaGuardedListener(
    'recharge_column_configs',
    () =>
      onSnapshot(
        ref,
        (snap) => {
          if (!snap.exists()) {
            if (snap.metadata?.fromCache) {
              deliverCached();
              return;
            }
            const emptyCfg: RechargeColumnConfig = { branchId, columns: [], updatedAt: '', updatedBy: '' };
            cacheRechargeColumnConfig(emptyCfg);
            onData(emptyCfg);
            return;
          }
          const raw = snap.data() as RechargeColumnConfig;
          const cols = Array.isArray(raw.columns)
            ? [...raw.columns].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            : [];
          const resolvedCfg: RechargeColumnConfig = { ...raw, branchId, columns: cols };
          cacheRechargeColumnConfig(resolvedCfg);
          onData(resolvedCfg);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_column_configs' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeDayClosings(
  branchId: string,
  monthKey: string,
  onData: (items: RechargeDayClosing[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL' || !monthKey) {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .dayClosings.filter((x) => x.branchId === branchId && x.monthKey === monthKey)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_day_closings'),
    where('branchId', '==', branchId),
    where('monthKey', '==', monthKey),
    limit(60)
  );
  return attachQuotaGuardedListener(
    'recharge_day_closings',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeDayClosing, 'id'>) }))
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          cacheRechargeCollection('dayClosings', list, { branchId, monthKey });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_day_closings' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeMonthClosings(
  branchId: string,
  onData: (items: RechargeMonthClosing[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .monthClosings.filter((x) => x.branchId === branchId)
      .sort((a, b) => (b.monthKey || '').localeCompare(a.monthKey || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_month_closings'),
    where('branchId', '==', branchId),
    limit(120)
  );
  return attachQuotaGuardedListener(
    'recharge_month_closings',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeMonthClosing, 'id'>) }))
            .sort((a, b) => (b.monthKey || '').localeCompare(a.monthKey || ''));
          cacheRechargeCollection('monthClosings', list, { branchId });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_month_closings' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeAuditLogs(
  branchId: string,
  onData: (items: RechargeAuditLog[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .auditLogs.filter((x) => x.branchId === branchId)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_audit_logs'),
    where('branchId', '==', branchId),
    limit(300)
  );
  return attachQuotaGuardedListener(
    'recharge_audit_logs',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeAuditLog, 'id'>) }))
            .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
          cacheRechargeCollection('auditLogs', list, { branchId });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_audit_logs' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

// ============================================================================
// ATOMIC FIRESTORE MUTATIONS
// ============================================================================

export async function saveRechargeOperator(params: {
  operatorId?: string;
  branchId: string;
  operatorName: string;
  presetKey?: RechargeOperatorPreset;
  openingBalance: number;
  commissionType: RechargeCommissionType;
  commissionRate: number;
  costRate?: number;
  isActive: boolean;
  actor: EmployeeUser;
}): Promise<RechargeOperator> {
  if (!isAdminRole(params.actor.role)) {
    throw new Error('Only Admin can add or modify Recharge Operators / Machines.');
  }
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch before managing Recharge Operators.');
  }
  const cleanName = params.operatorName.trim();
  if (!cleanName) throw new Error('Operator / Machine name is required.');

  await ensureCloudSession();
  const now = getQatarNowIso();
  const meta = resolveBranchMeta(params.branchId);
  const isCreate = !params.operatorId;
  const docId = params.operatorId
    ? buildSafeDocId(params.operatorId)
    : buildSafeDocId(`rch_op_${params.branchId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const opRef = doc(db, 'recharge_operators', docId);
  const auditId = makeAuditLogId(isCreate ? 'OPERATOR_CREATED' : 'OPERATOR_UPDATED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(opRef);
      const opening = round2(params.openingBalance);
      const commRate = Math.max(0, round2(params.commissionRate));
      const cleanCostRate =
        params.costRate !== undefined && Number.isFinite(Number(params.costRate)) && Number(params.costRate) > 0
          ? round2(Number(params.costRate))
          : undefined;

      let nextOp: RechargeOperator;
      let beforeData: Record<string, unknown> | null = null;
      let actionType: RechargeAuditActionType = 'OPERATOR_CREATED';

      if (existingSnap.exists()) {
        const prev = existingSnap.data() as RechargeOperator;
        beforeData = {
          operatorName: prev.operatorName,
          openingBalance: prev.openingBalance,
          currentBalance: prev.currentBalance,
          commissionType: prev.commissionType,
          commissionRate: prev.commissionRate,
          costRate: prev.costRate ?? null,
          isActive: prev.isActive,
        };
        actionType = 'OPERATOR_UPDATED';
        const openingDelta = round2(opening - (Number(prev.openingBalance) || 0));
        const adjustedCurrent = round2((Number(prev.currentBalance) || 0) + openingDelta);
        nextOp = {
          ...prev,
          id: docId,
          branchId: prev.branchId,
          branchName: meta.branchName,
          operatorName: cleanName,
          presetKey: params.presetKey || prev.presetKey || 'custom',
          openingBalance: opening,
          currentBalance: adjustedCurrent,
          commissionType: params.commissionType,
          commissionRate: commRate,
          ...(cleanCostRate !== undefined ? { costRate: cleanCostRate } : {}),
          isActive: Boolean(params.isActive),
          updatedAt: now,
          updatedBy: params.actor.name,
        };
        if (cleanCostRate === undefined) {
          delete nextOp.costRate;
        }
      } else {
        nextOp = {
          id: docId,
          branchId: params.branchId,
          branchName: meta.branchName,
          operatorName: cleanName,
          presetKey: params.presetKey || 'custom',
          openingBalance: opening,
          currentBalance: opening,
          commissionType: params.commissionType,
          commissionRate: commRate,
          ...(cleanCostRate !== undefined ? { costRate: cleanCostRate } : {}),
          isActive: Boolean(params.isActive),
          createdAt: now,
          createdBy: params.actor.name,
          updatedAt: now,
          updatedBy: params.actor.name,
        };
      }

      tx.set(opRef, nextOp);
      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: nextOp.branchId,
        actionType,
        targetId: docId,
        performedById: params.actor.id,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: beforeData,
        after: {
          operatorName: nextOp.operatorName,
          openingBalance: nextOp.openingBalance,
          currentBalance: nextOp.currentBalance,
          commissionType: nextOp.commissionType,
          commissionRate: nextOp.commissionRate,
          isActive: nextOp.isActive,
        },
        summary: isCreate
          ? `Created operator "${nextOp.operatorName}" with opening balance ${formatQar(nextOp.openingBalance)}.`
          : `Updated operator "${nextOp.operatorName}" (${nextOp.commissionType}: ${nextOp.commissionRate}, active: ${nextOp.isActive}).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return nextOp;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.includes('permission') && !err.message.includes('Firestore')) {
      throw err;
    }
    handleFirestoreError(err, isCreate ? OperationType.CREATE : OperationType.UPDATE, `recharge_operators/${docId}`);
  }
}

export async function toggleRechargeOperatorActive(params: {
  operatorId: string;
  isActive: boolean;
  actor: EmployeeUser;
}): Promise<void> {
  if (!isAdminRole(params.actor.role)) {
    throw new Error('Only Admin can activate or deactivate Recharge Operators.');
  }
  await ensureCloudSession();
  const opRef = doc(db, 'recharge_operators', params.operatorId);
  const auditId = makeAuditLogId('OPERATOR_TOGGLED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);
  const now = getQatarNowIso();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(opRef);
      if (!snap.exists()) throw new Error('Operator not found.');
      const prev = snap.data() as RechargeOperator;
      const updated: RechargeOperator = {
        ...prev,
        isActive: params.isActive,
        updatedAt: now,
        updatedBy: params.actor.name,
      };
      tx.set(opRef, updated);
      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: prev.branchId,
        actionType: 'OPERATOR_TOGGLED',
        targetId: params.operatorId,
        performedById: params.actor.id,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: { isActive: prev.isActive },
        after: { isActive: params.isActive },
        summary: `${params.isActive ? 'Activated' : 'Deactivated'} operator "${prev.operatorName}".`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recharge_operators/${params.operatorId}`);
  }
}

export async function addRechargeTopup(params: {
  idempotencyKey: string;
  branchId: string;
  operatorId: string;
  amount: number;
  date?: string;
  referenceNo?: string;
  notes?: string;
  actor: EmployeeUser;
}): Promise<RechargeBalanceTopup> {
  if (isReadOnlySupervisor(params.actor.role)) {
    throw new Error('Read-Only Supervisor account cannot add balance / top up Recharge Machines.');
  }
  const addAmount = round2(params.amount);
  if (addAmount <= 0) throw new Error('Top-up amount must be greater than 0 QAR.');

  await ensureCloudSession();
  const dateStr = params.date || getQatarTodayYmd();
  const monthKey = dateStr.slice(0, 7);
  const now = getQatarNowIso();
  const meta = resolveBranchMeta(params.branchId);
  const topupId = buildSafeDocId(`rch_top_${params.idempotencyKey}`);
  const topupRef = doc(db, 'recharge_balance_topups', topupId);
  const opRef = doc(db, 'recharge_operators', params.operatorId);
  const dayClosingRef = doc(db, 'recharge_day_closings', makeDayClosingId(params.branchId, dateStr));
  const closingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
  const ledgerId = makeDailyLedgerId(params.branchId, params.operatorId, dateStr);
  const ledgerRef = doc(db, 'recharge_daily_ledgers', ledgerId);
  const auditId = makeAuditLogId('TOPUP_ADDED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const [existingTopup, opSnap, dayClosingSnap, closingSnap, ledgerSnap] = await Promise.all([
        tx.get(topupRef),
        tx.get(opRef),
        tx.get(dayClosingRef),
        tx.get(closingRef),
        tx.get(ledgerRef),
      ]);

      if (existingTopup.exists()) {
        return existingTopup.data() as RechargeBalanceTopup;
      }
      if (closingSnap.exists() && closingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(monthKey)} is CLOSED and locked. Unlock via Admin before adding money.`);
      }
      if (dayClosingSnap.exists() && dayClosingSnap.data()?.isLocked === true) {
        throw new Error(`Day ${dateStr} is CLOSED and locked. Reopen the day via Admin before adding money.`);
      }
      if (!opSnap.exists()) {
        throw new Error('Selected Recharge Operator not found.');
      }
      const op = opSnap.data() as RechargeOperator;
      if (op.branchId !== params.branchId) {
        throw new Error('Branch isolation mismatch: operator belongs to another branch.');
      }

      const balanceBefore = round2(op.currentBalance);
      const balanceAfter = round2(balanceBefore + addAmount);

      const topup: RechargeBalanceTopup = {
        id: topupId,
        idempotencyKey: params.idempotencyKey,
        branchId: params.branchId,
        branchName: meta.branchName,
        operatorId: op.id || params.operatorId,
        operatorName: op.operatorName,
        date: dateStr,
        monthKey,
        timestamp: now,
        amount: addAmount,
        balanceBefore,
        balanceAfter,
        referenceNo: (params.referenceNo || '').trim() || undefined,
        notes: (params.notes || '').trim() || undefined,
        createdById: params.actor.id,
        createdByName: params.actor.name,
        createdAt: now,
      };

      const prevLedger = ledgerSnap.exists() ? (ledgerSnap.data() as RechargeDailyLedger) : null;
      const openingBalance = prevLedger ? round2(prevLedger.openingBalance) : balanceBefore;
      const moneyAdded = round2((prevLedger?.moneyAdded || 0) + addAmount);
      const totalRecharge = round2(prevLedger?.totalRecharge || 0);
      const totalCollected = round2(prevLedger?.totalCollected || 0);
      const commissionProfit = round2(prevLedger?.commissionProfit || 0);
      const closingBalance = round2(openingBalance + moneyAdded - totalRecharge);

      const nextLedger: RechargeDailyLedger = {
        id: ledgerId,
        branchId: params.branchId,
        operatorId: op.id || params.operatorId,
        operatorName: op.operatorName,
        date: dateStr,
        monthKey,
        openingBalance,
        moneyAdded,
        totalRecharge,
        totalCollected,
        commissionProfit,
        closingBalance,
        transactionCount: prevLedger?.transactionCount || 0,
        updatedAt: now,
      };

      tx.set(opRef, {
        ...op,
        currentBalance: balanceAfter,
        updatedAt: now,
        updatedBy: params.actor.name,
      });
      tx.set(topupRef, topup);
      tx.set(ledgerRef, nextLedger);

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'TOPUP_ADDED',
        targetId: topupId,
        monthKey,
        performedById: params.actor.id,
        performedByUsername: params.actor.username || params.actor.email || params.actor.id,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: { currentBalance: balanceBefore },
        after: { currentBalance: balanceAfter, amountAdded: addAmount, referenceNo: topup.referenceNo || '' },
        summary: `Added ${formatQar(addAmount)} to ${op.operatorName} (Balance: ${formatQar(balanceBefore)} -> ${formatQar(balanceAfter)}).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return topup;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `recharge_balance_topups/${topupId}`);
  }
}

export async function createRechargeTransaction(params: {
  idempotencyKey: string;
  branchId: string;
  operatorId: string;
  date?: string;
  customerName?: string;
  customerMobile?: string;
  rechargeAmount: number;
  customerPaid: number;
  profitOverride?: number | null;
  paymentMethod: RechargePaymentMethod;
  customFields?: Record<string, string | number>;
  notes?: string;
  allowNegativeBalance?: boolean;
  actor: EmployeeUser;
}): Promise<RechargeTransaction> {
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch before saving a recharge entry.');
  }
  const amount = round2(params.rechargeAmount);
  const paid = round2(params.customerPaid);
  if (amount <= 0) throw new Error('Recharge Amount must be greater than 0 QAR.');
  if (paid < 0) throw new Error('Customer Paid cannot be negative.');

  await ensureCloudSession();
  const dateStr = params.date || getQatarTodayYmd();
  const monthKey = dateStr.slice(0, 7);
  const now = getQatarNowIso();
  const meta = resolveBranchMeta(params.branchId);
  const txId = buildSafeDocId(`rch_tx_${params.idempotencyKey}`);
  const txRef = doc(db, 'recharge_transactions', txId);
  const opRef = doc(db, 'recharge_operators', params.operatorId);
  const dayClosingRef = doc(db, 'recharge_day_closings', makeDayClosingId(params.branchId, dateStr));
  const closingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
  const ledgerId = makeDailyLedgerId(params.branchId, params.operatorId, dateStr);
  const ledgerRef = doc(db, 'recharge_daily_ledgers', ledgerId);
  const auditId = makeAuditLogId('TX_CREATED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const [existingTxSnap, opSnap, dayClosingSnap, closingSnap, ledgerSnap] = await Promise.all([
        tx.get(txRef),
        tx.get(opRef),
        tx.get(dayClosingRef),
        tx.get(closingRef),
        tx.get(ledgerRef),
      ]);

      // Idempotent guard — prevents duplicate deductions on double-click / network retries
      if (existingTxSnap.exists()) {
        return existingTxSnap.data() as RechargeTransaction;
      }
      if (closingSnap.exists() && closingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(monthKey)} is CLOSED and locked. Switch to the next open month or request Admin unlock.`);
      }
      if (dayClosingSnap.exists() && dayClosingSnap.data()?.isLocked === true) {
        throw new Error(`Day ${dateStr} is CLOSED and locked. Switch to an open date or ask Admin to reopen the day.`);
      }
      if (!opSnap.exists()) {
        throw new Error('Selected Recharge Operator / Machine was not found.');
      }
      const op = opSnap.data() as RechargeOperator;
      if (op.branchId !== params.branchId) {
        throw new Error('Branch isolation mismatch: operator belongs to another branch.');
      }
      if (!op.isActive) {
        throw new Error(`Operator "${op.operatorName}" is inactive and cannot be used for new recharges.`);
      }

      const balanceBefore = round2(op.currentBalance);
      const allowOverdraft = Boolean(params.allowNegativeBalance) && isAdminRole(params.actor.role);
      if (amount > balanceBefore && !allowOverdraft) {
        throw new Error(
          `Insufficient machine balance on ${op.operatorName}. Available: ${formatQar(balanceBefore)}, Requested: ${formatQar(amount)}.`
        );
      }
      const balanceAfter = round2(balanceBefore - amount);

      const computedProfit = calculateRechargeProfit(op, amount, paid);
      const finalProfit =
        params.profitOverride !== undefined &&
        params.profitOverride !== null &&
        Number.isFinite(Number(params.profitOverride))
          ? round2(Number(params.profitOverride))
          : computedProfit;

      const cleanCustomFields: Record<string, string | number> = {};
      if (params.customFields) {
        Object.entries(params.customFields).forEach(([k, v]) => {
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            cleanCustomFields[k] = typeof v === 'number' ? v : String(v).trim();
          }
        });
      }

      const newTx: RechargeTransaction = {
        id: txId,
        idempotencyKey: params.idempotencyKey,
        receiptNumber: makeReceiptNumber(params.branchId),
        branchId: params.branchId,
        branchName: meta.branchName,
        operatorId: op.id || params.operatorId,
        operatorName: op.operatorName,
        date: dateStr,
        monthKey,
        timestamp: now,
        customerName: (params.customerName || '').trim() || undefined,
        customerMobile: (params.customerMobile || '').trim() || undefined,
        rechargeAmount: amount,
        customerPaid: paid,
        profit: finalProfit,
        paymentMethod: params.paymentMethod,
        balanceBefore,
        balanceAfter,
        employeeId: params.actor.id,
        employeeName: params.actor.name,
        customFields: cleanCustomFields,
        notes: (params.notes || '').trim() || undefined,
        isEdited: false,
        createdAt: now,
        updatedAt: now,
      };

      const prevLedger = ledgerSnap.exists() ? (ledgerSnap.data() as RechargeDailyLedger) : null;
      const openingBalance = prevLedger ? round2(prevLedger.openingBalance) : balanceBefore;
      const moneyAdded = round2(prevLedger?.moneyAdded || 0);
      const totalRecharge = round2((prevLedger?.totalRecharge || 0) + amount);
      const totalCollected = round2((prevLedger?.totalCollected || 0) + paid);
      const commissionProfit = round2((prevLedger?.commissionProfit || 0) + finalProfit);
      const closingBalance = round2(openingBalance + moneyAdded - totalRecharge);

      const nextLedger: RechargeDailyLedger = {
        id: ledgerId,
        branchId: params.branchId,
        operatorId: op.id || params.operatorId,
        operatorName: op.operatorName,
        date: dateStr,
        monthKey,
        openingBalance,
        moneyAdded,
        totalRecharge,
        totalCollected,
        commissionProfit,
        closingBalance,
        transactionCount: (prevLedger?.transactionCount || 0) + 1,
        updatedAt: now,
      };

      tx.set(opRef, {
        ...op,
        currentBalance: balanceAfter,
        updatedAt: now,
        updatedBy: params.actor.name,
      });
      tx.set(txRef, newTx);
      tx.set(ledgerRef, nextLedger);

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'TX_CREATED',
        targetId: txId,
        monthKey,
        performedById: params.actor.id,
        performedByUsername: params.actor.username || params.actor.email || params.actor.id,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: { operatorBalance: balanceBefore },
        after: {
          receiptNumber: newTx.receiptNumber,
          operatorName: newTx.operatorName,
          rechargeAmount: amount,
          customerPaid: paid,
          profit: finalProfit,
          operatorBalance: balanceAfter,
        },
        summary: `Saved recharge ${newTx.receiptNumber} on ${op.operatorName}: ${formatQar(amount)} (Profit: ${formatQar(finalProfit)}).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return newTx;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `recharge_transactions/${txId}`);
  }
}

export async function editRechargeTransaction(params: {
  transactionId: string;
  branchId: string;
  operatorId: string;
  rechargeAmount: number;
  customerPaid: number;
  profitOverride?: number | null;
  paymentMethod: RechargePaymentMethod;
  customFields?: Record<string, string | number>;
  notes?: string;
  editReason?: string;
  allowNegativeBalance?: boolean;
  actor: EmployeeUser;
  verifiedAdmin?: EmployeeUser | null;
}): Promise<RechargeTransaction> {
  if (isReadOnlySupervisor(params.actor.role)) {
    throw new Error('Read-Only Supervisor account cannot edit recharge transactions.');
  }
  const editor =
    params.verifiedAdmin && isAdminRole(params.verifiedAdmin.role)
      ? params.verifiedAdmin
      : params.actor;

  const amount = round2(params.rechargeAmount);
  const paid = round2(params.customerPaid);
  if (amount <= 0) throw new Error('Recharge Amount must be greater than 0 QAR.');
  if (paid < 0) throw new Error('Amount Received cannot be negative.');

  await ensureCloudSession();
  const now = getQatarNowIso();
  const txRef = doc(db, 'recharge_transactions', params.transactionId);
  const auditId = makeAuditLogId('TX_EDITED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const oldTxSnap = await tx.get(txRef);
      if (!oldTxSnap.exists()) throw new Error('Transaction not found.');
      const oldTx = oldTxSnap.data() as RechargeTransaction;
      if (oldTx.branchId !== params.branchId) {
        throw new Error('Branch isolation violation: cannot edit another branch transaction.');
      }

      const dayClosingRef = doc(db, 'recharge_day_closings', makeDayClosingId(oldTx.branchId, oldTx.date));
      const closingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(oldTx.branchId, oldTx.monthKey));
      const [dayClosingSnap, closingSnap] = await Promise.all([tx.get(dayClosingRef), tx.get(closingRef)]);
      if (closingSnap.exists() && closingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(oldTx.monthKey)} is CLOSED and locked. Unlock via Admin before editing.`);
      }
      if (dayClosingSnap.exists() && dayClosingSnap.data()?.isLocked === true) {
        throw new Error(`Day ${oldTx.date} is CLOSED and locked. Reopen via Admin before editing entries on this date.`);
      }

      const sameOperator = oldTx.operatorId === params.operatorId;
      const oldOpRef = doc(db, 'recharge_operators', oldTx.operatorId);
      const newOpRef = sameOperator ? oldOpRef : doc(db, 'recharge_operators', params.operatorId);
      const oldLedgerRef = doc(db, 'recharge_daily_ledgers', makeDailyLedgerId(oldTx.branchId, oldTx.operatorId, oldTx.date));
      const newLedgerRef = sameOperator
        ? oldLedgerRef
        : doc(db, 'recharge_daily_ledgers', makeDailyLedgerId(oldTx.branchId, params.operatorId, oldTx.date));

      const reads = sameOperator
        ? await Promise.all([tx.get(oldOpRef), tx.get(oldLedgerRef)])
        : await Promise.all([tx.get(oldOpRef), tx.get(newOpRef), tx.get(oldLedgerRef), tx.get(newLedgerRef)]);

      const oldOpSnap = reads[0];
      const newOpSnap = sameOperator ? reads[0] : reads[1];
      const oldLedgerSnap = sameOperator ? reads[1] : reads[2];
      const newLedgerSnap = sameOperator ? reads[1] : reads[3];

      if (!oldOpSnap.exists() || !newOpSnap.exists()) {
        throw new Error('Operator record not found for balance recalculation.');
      }
      const oldOp = oldOpSnap.data() as RechargeOperator;
      const newOp = newOpSnap.data() as RechargeOperator;

      const computedProfit = calculateRechargeProfit(newOp, amount, paid);
      const finalProfit =
        params.profitOverride !== undefined &&
        params.profitOverride !== null &&
        Number.isFinite(Number(params.profitOverride))
          ? round2(Number(params.profitOverride))
          : computedProfit;

      let newBalanceBefore: number;
      let newBalanceAfter: number;

      if (sameOperator) {
        const restored = round2(oldOp.currentBalance + oldTx.rechargeAmount);
        if (amount > restored && !params.allowNegativeBalance) {
          throw new Error(
            `Insufficient balance on ${oldOp.operatorName} after adjustment. Available: ${formatQar(restored)}.`
          );
        }
        newBalanceBefore = restored;
        newBalanceAfter = round2(restored - amount);

        tx.set(oldOpRef, {
          ...oldOp,
          currentBalance: newBalanceAfter,
          updatedAt: now,
          updatedBy: editor.name,
        });

        const prevLedger = oldLedgerSnap?.exists() ? (oldLedgerSnap.data() as RechargeDailyLedger) : null;
        if (prevLedger) {
          const totalRecharge = Math.max(0, round2(prevLedger.totalRecharge - oldTx.rechargeAmount + amount));
          const totalCollected = Math.max(0, round2(prevLedger.totalCollected - oldTx.customerPaid + paid));
          const commissionProfit = round2(prevLedger.commissionProfit - oldTx.profit + finalProfit);
          const closingBalance = round2(prevLedger.openingBalance + prevLedger.moneyAdded - totalRecharge);
          tx.set(oldLedgerRef, {
            ...prevLedger,
            totalRecharge,
            totalCollected,
            commissionProfit,
            closingBalance,
            updatedAt: now,
          });
        }
      } else {
        // Reversing old operator & applying to new operator atomically
        const oldRestored = round2(oldOp.currentBalance + oldTx.rechargeAmount);
        const targetAvail = round2(newOp.currentBalance);
        if (amount > targetAvail && !params.allowNegativeBalance) {
          throw new Error(
            `Insufficient balance on ${newOp.operatorName}. Available: ${formatQar(targetAvail)}.`
          );
        }
        newBalanceBefore = targetAvail;
        newBalanceAfter = round2(targetAvail - amount);

        tx.set(oldOpRef, {
          ...oldOp,
          currentBalance: oldRestored,
          updatedAt: now,
          updatedBy: editor.name,
        });
        tx.set(newOpRef, {
          ...newOp,
          currentBalance: newBalanceAfter,
          updatedAt: now,
          updatedBy: editor.name,
        });

        const prevOldLedger = oldLedgerSnap?.exists() ? (oldLedgerSnap.data() as RechargeDailyLedger) : null;
        if (prevOldLedger) {
          const totalRecharge = Math.max(0, round2(prevOldLedger.totalRecharge - oldTx.rechargeAmount));
          const totalCollected = Math.max(0, round2(prevOldLedger.totalCollected - oldTx.customerPaid));
          const commissionProfit = round2(prevOldLedger.commissionProfit - oldTx.profit);
          const closingBalance = round2(prevOldLedger.openingBalance + prevOldLedger.moneyAdded - totalRecharge);
          tx.set(oldLedgerRef, {
            ...prevOldLedger,
            totalRecharge,
            totalCollected,
            commissionProfit,
            closingBalance,
            transactionCount: Math.max(0, (prevOldLedger.transactionCount || 1) - 1),
            updatedAt: now,
          });
        }

        const prevNewLedger = newLedgerSnap?.exists() ? (newLedgerSnap.data() as RechargeDailyLedger) : null;
        const nOpen = prevNewLedger ? round2(prevNewLedger.openingBalance) : targetAvail;
        const nAdded = round2(prevNewLedger?.moneyAdded || 0);
        const nTotalRech = round2((prevNewLedger?.totalRecharge || 0) + amount);
        const nTotalColl = round2((prevNewLedger?.totalCollected || 0) + paid);
        const nProfit = round2((prevNewLedger?.commissionProfit || 0) + finalProfit);
        const nClose = round2(nOpen + nAdded - nTotalRech);
        tx.set(newLedgerRef, {
          id: makeDailyLedgerId(oldTx.branchId, params.operatorId, oldTx.date),
          branchId: oldTx.branchId,
          operatorId: params.operatorId,
          operatorName: newOp.operatorName,
          date: oldTx.date,
          monthKey: oldTx.monthKey,
          openingBalance: nOpen,
          moneyAdded: nAdded,
          totalRecharge: nTotalRech,
          totalCollected: nTotalColl,
          commissionProfit: nProfit,
          closingBalance: nClose,
          transactionCount: (prevNewLedger?.transactionCount || 0) + 1,
          updatedAt: now,
        });
      }

      const cleanCustomFields: Record<string, string | number> = {};
      if (params.customFields) {
        Object.entries(params.customFields).forEach(([k, v]) => {
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            cleanCustomFields[k] = typeof v === 'number' ? v : String(v).trim();
          }
        });
      }

      const updatedTx: RechargeTransaction = {
        ...oldTx,
        operatorId: params.operatorId,
        operatorName: newOp.operatorName,
        rechargeAmount: amount,
        customerPaid: paid,
        profit: finalProfit,
        paymentMethod: params.paymentMethod,
        balanceBefore: newBalanceBefore,
        balanceAfter: newBalanceAfter,
        customFields: cleanCustomFields,
        notes: (params.notes || '').trim() || undefined,
        isEdited: true,
        editedAt: now,
        editedBy: editor.name,
        editReason: (params.editReason || 'Entry corrected').trim(),
        verifiedAdminId: isAdminRole(editor.role) ? editor.id : oldTx.verifiedAdminId,
        verifiedAdminRole: isAdminRole(editor.role) ? editor.role : oldTx.verifiedAdminRole,
        updatedAt: now,
      };

      tx.set(txRef, updatedTx);

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: oldTx.branchId,
        actionType: 'TX_EDITED',
        targetId: oldTx.id,
        monthKey: oldTx.monthKey,
        performedById: editor.id,
        performedByUsername: editor.username || editor.email || editor.id,
        performedByName: editor.name,
        performedByRole: editor.role,
        reason: updatedTx.editReason,
        before: {
          date: oldTx.date,
          operatorName: oldTx.operatorName,
          rechargeAmount: oldTx.rechargeAmount,
          customerPaid: oldTx.customerPaid,
          profit: oldTx.profit,
          paymentMethod: oldTx.paymentMethod,
        },
        after: {
          date: updatedTx.date,
          operatorName: updatedTx.operatorName,
          rechargeAmount: updatedTx.rechargeAmount,
          customerPaid: updatedTx.customerPaid,
          profit: updatedTx.profit,
          paymentMethod: updatedTx.paymentMethod,
        },
        summary: `Edited recharge ${oldTx.receiptNumber} (${editor.name} / @${editor.username || editor.id}): ${oldTx.operatorName} ${formatQar(oldTx.rechargeAmount)} -> ${updatedTx.operatorName} ${formatQar(updatedTx.rechargeAmount)} (Profit: ${formatQar(oldTx.profit)} -> ${formatQar(updatedTx.profit)}).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return updatedTx;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `recharge_transactions/${params.transactionId}`);
  }
}

export interface RechargeDateOperatorEditInput {
  operatorId: string;
  oldOpening: number;
  oldAddMoney: number;
  oldRecharge: number;
  oldProfit: number;
  oldClosing: number;
  newAddMoney: number;
  newRecharge: number;
  newProfit: number;
}

/**
 * Atomic Password-Verified Daily Register Row Edit:
 * - Works for ANY authenticated employee (Admin OR Salesman; blocks Read-Only Supervisor).
 * - Never overwrites or deletes original top-ups or permanent edit history.
 * - Recalculates operator live balance, target date ledger, and cascades opening/closing to any later saved dates in the month.
 * - Permanently records previous values, new values, employee username, employee name, and date/time in `recharge_audit_logs`.
 */
export async function saveEditedRechargeDateEntries(params: {
  branchId: string;
  date: string;
  edits: RechargeDateOperatorEditInput[];
  existingDayTransactions: RechargeTransaction[];
  existingMonthLedgers: RechargeDailyLedger[];
  editReason?: string;
  actor: EmployeeUser;
}): Promise<{ editedCount: number }> {
  if (isReadOnlySupervisor(params.actor.role)) {
    throw new Error('Read-Only Supervisor account cannot edit recharge entries.');
  }
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch before saving changes.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new Error('Invalid date format for edit.');
  }

  const changedEdits = params.edits.filter(
    (e) =>
      round2(e.newAddMoney) !== round2(e.oldAddMoney) ||
      round2(e.newRecharge) !== round2(e.oldRecharge) ||
      round2(e.newProfit) !== round2(e.oldProfit)
  );
  if (changedEdits.length === 0) {
    return { editedCount: 0 };
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const monthKey = params.date.slice(0, 7);
  const meta = resolveBranchMeta(params.branchId);
  const actorUsername = params.actor.username || params.actor.email || params.actor.id;
  const cleanReason = (params.editReason || 'Daily Register entry edited').trim();

  let editedCount = 0;

  for (const item of changedEdits) {
    const newAddMoney = Math.max(0, round2(item.newAddMoney));
    const newRecharge = Math.max(0, round2(item.newRecharge));
    const newProfit = round2(item.newProfit);
    const oldAddMoney = round2(item.oldAddMoney);
    const oldRecharge = round2(item.oldRecharge);
    const oldProfit = round2(item.oldProfit);
    const oldOpening = round2(item.oldOpening);
    const oldClosing = round2(item.oldClosing);
    const newClosing = round2(oldOpening + newAddMoney - newRecharge);

    const addDelta = round2(newAddMoney - oldAddMoney);
    const rechargeDelta = round2(newRecharge - oldRecharge);
    const profitDelta = round2(newProfit - oldProfit);
    const netBalanceDelta = round2(addDelta - rechargeDelta);

    const opRef = doc(db, 'recharge_operators', item.operatorId);
    const dayClosingRef = doc(db, 'recharge_day_closings', makeDayClosingId(params.branchId, params.date));
    const monthClosingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
    const ledgerId = makeDailyLedgerId(params.branchId, item.operatorId, params.date);
    const ledgerRef = doc(db, 'recharge_daily_ledgers', ledgerId);

    const opDayTxs = params.existingDayTransactions
      .filter((t) => t.operatorId === item.operatorId && t.date === params.date)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
    const primaryTx = opDayTxs[0] || null;
    const primaryTxRef = primaryTx ? doc(db, 'recharge_transactions', primaryTx.id) : null;

    const laterLedgers = params.existingMonthLedgers
      .filter((l) => l.operatorId === item.operatorId && l.date > params.date)
      .sort((a, b) => a.date.localeCompare(b.date));
    const laterLedgerRefs = laterLedgers.map((l) => doc(db, 'recharge_daily_ledgers', l.id));

    const auditId = makeAuditLogId(`EDIT_${item.operatorId.slice(0, 6)}`);
    const auditRef = doc(db, 'recharge_audit_logs', auditId);

    try {
      await runTransaction(db, async (tx) => {
        // ALL READS FIRST
        const baseSnaps = await Promise.all([
          tx.get(opRef),
          tx.get(dayClosingRef),
          tx.get(monthClosingRef),
          tx.get(ledgerRef),
        ]);
        const [opSnap, dayClosingSnap, monthClosingSnap, ledgerSnap] = baseSnaps;
        const primaryTxSnap = primaryTxRef ? await tx.get(primaryTxRef) : null;
        const laterSnaps = await Promise.all(laterLedgerRefs.map((r) => tx.get(r)));

        if (monthClosingSnap.exists() && monthClosingSnap.data()?.isLocked === true) {
          throw new Error(`Month ${formatMonthLabel(monthKey)} is CLOSED and locked.`);
        }
        if (dayClosingSnap.exists() && dayClosingSnap.data()?.isLocked === true) {
          throw new Error(`Day ${params.date} is CLOSED and locked. Reopen via Admin before editing.`);
        }
        if (!opSnap.exists()) {
          throw new Error('Recharge Operator not found.');
        }
        const op = opSnap.data() as RechargeOperator;
        if (op.branchId !== params.branchId) {
          throw new Error('Branch isolation mismatch: operator belongs to another branch.');
        }

        const prevBalance = round2(op.currentBalance);
        const nextBalance = round2(prevBalance + netBalanceDelta);

        // 1. Update live operator balance
        tx.set(opRef, {
          ...op,
          currentBalance: nextBalance,
          updatedAt: now,
          updatedBy: params.actor.name,
        });

        // 2. Append-only Add Money adjustment (NEVER overwrites or deletes original top-up records)
        if (addDelta !== 0) {
          const idemKey = generateIdempotencyKey(`topadj_${item.operatorId.slice(0, 6)}`);
          const topupId = buildSafeDocId(`rch_top_${idemKey}`);
          const topupRef = doc(db, 'recharge_balance_topups', topupId);
          const adjTopup: RechargeBalanceTopup = {
            id: topupId,
            idempotencyKey: idemKey,
            branchId: params.branchId,
            branchName: meta.branchName,
            operatorId: op.id || item.operatorId,
            operatorName: op.operatorName,
            date: params.date,
            monthKey,
            timestamp: now,
            amount: addDelta,
            balanceBefore: prevBalance,
            balanceAfter: round2(prevBalance + addDelta),
            notes: `Edit adjustment by ${params.actor.name} (@${actorUsername}): ${oldAddMoney} -> ${newAddMoney}. ${cleanReason}`,
            createdById: params.actor.id,
            createdByName: params.actor.name,
            createdAt: now,
          };
          tx.set(topupRef, adjTopup);
        }

        // 3. Update existing daily transaction OR append new transaction (never deletes original records)
        let nextTxCount = ledgerSnap.exists() ? (ledgerSnap.data() as RechargeDailyLedger).transactionCount || 0 : opDayTxs.length;
        if (rechargeDelta !== 0 || profitDelta !== 0) {
          if (primaryTxSnap && primaryTxSnap.exists() && primaryTxRef) {
            const oldTx = primaryTxSnap.data() as RechargeTransaction;
            const otherTxsRech = round2(oldRecharge - oldTx.rechargeAmount);
            const targetPrimaryRech = round2(newRecharge - otherTxsRech);
            if (targetPrimaryRech < 0) {
              throw new Error(
                `Cannot reduce ${op.operatorName} recharge below existing prior entries (${formatQar(otherTxsRech)}).`
              );
            }
            const otherTxsProf = round2(oldProfit - oldTx.profit);
            const targetPrimaryProf = round2(newProfit - otherTxsProf);
            const updatedTx: RechargeTransaction = {
              ...oldTx,
              rechargeAmount: targetPrimaryRech,
              customerPaid: targetPrimaryRech,
              profit: targetPrimaryProf,
              balanceAfter: round2(oldTx.balanceBefore - targetPrimaryRech),
              isEdited: true,
              editedAt: now,
              editedBy: params.actor.name,
              editReason: cleanReason,
              updatedAt: now,
            };
            tx.set(primaryTxRef, updatedTx);
          } else if (newRecharge > 0 || newProfit !== 0) {
            const idemKey = generateIdempotencyKey(`txedit_${item.operatorId.slice(0, 6)}`);
            const newTxId = buildSafeDocId(`rch_tx_${idemKey}`);
            const newTxRef = doc(db, 'recharge_transactions', newTxId);
            const createdTx: RechargeTransaction = {
              id: newTxId,
              idempotencyKey: idemKey,
              receiptNumber: makeReceiptNumber(params.branchId),
              branchId: params.branchId,
              branchName: meta.branchName,
              operatorId: op.id || item.operatorId,
              operatorName: op.operatorName,
              date: params.date,
              monthKey,
              timestamp: now,
              rechargeAmount: newRecharge,
              customerPaid: newRecharge,
              profit: newProfit,
              paymentMethod: 'cash',
              balanceBefore: oldOpening,
              balanceAfter: newClosing,
              employeeId: params.actor.id,
              employeeName: params.actor.name,
              customFields: {},
              notes: `Added during edit by ${params.actor.name} (@${actorUsername})`,
              isEdited: true,
              editedAt: now,
              editedBy: params.actor.name,
              editReason: cleanReason,
              createdAt: now,
              updatedAt: now,
            };
            tx.set(newTxRef, createdTx);
            nextTxCount += 1;
          }
        }

        // 4. Reconcile target date's daily ledger
        const prevLedger = ledgerSnap.exists() ? (ledgerSnap.data() as RechargeDailyLedger) : null;
        const ledgerOpening = prevLedger ? round2(prevLedger.openingBalance) : oldOpening;
        const ledgerClosing = round2(ledgerOpening + newAddMoney - newRecharge);
        const nextLedger: RechargeDailyLedger = {
          id: ledgerId,
          branchId: params.branchId,
          operatorId: op.id || item.operatorId,
          operatorName: op.operatorName,
          date: params.date,
          monthKey,
          openingBalance: ledgerOpening,
          moneyAdded: newAddMoney,
          totalRecharge: newRecharge,
          totalCollected: newRecharge,
          commissionProfit: newProfit,
          closingBalance: ledgerClosing,
          transactionCount: Math.max(nextTxCount, newRecharge > 0 ? 1 : 0),
          updatedAt: now,
        };
        tx.set(ledgerRef, nextLedger);

        // 5. Cascade net balance delta to any later saved daily ledgers in this month
        if (netBalanceDelta !== 0) {
          laterSnaps.forEach((lSnap, idx) => {
            if (!lSnap.exists()) return;
            const later = lSnap.data() as RechargeDailyLedger;
            const shiftedOpening = round2(later.openingBalance + netBalanceDelta);
            const shiftedClosing = round2(shiftedOpening + later.moneyAdded - later.totalRecharge);
            tx.set(laterLedgerRefs[idx], {
              ...later,
              openingBalance: shiftedOpening,
              closingBalance: shiftedClosing,
              updatedAt: now,
            });
          });
        }

        // 6. Permanently append immutable Edit History record to recharge_audit_logs (never overwritten/deleted)
        const changeParts: string[] = [];
        if (addDelta !== 0) changeParts.push(`Add Money: ${oldAddMoney} -> ${newAddMoney}`);
        if (rechargeDelta !== 0) changeParts.push(`Recharge: ${oldRecharge} -> ${newRecharge}`);
        if (profitDelta !== 0) changeParts.push(`Profit: ${oldProfit} -> ${newProfit}`);
        if (newClosing !== oldClosing) changeParts.push(`Closing: ${oldClosing} -> ${newClosing}`);

        const audit: RechargeAuditLog = {
          id: auditId,
          branchId: params.branchId,
          actionType: 'TX_EDITED',
          targetId: buildSafeDocId(`${params.date}_${item.operatorId}`),
          monthKey,
          performedById: params.actor.id,
          performedByUsername: actorUsername,
          performedByName: params.actor.name,
          performedByRole: params.actor.role,
          reason: cleanReason,
          before: {
            date: params.date,
            operatorName: op.operatorName,
            openingBalance: oldOpening,
            addMoney: oldAddMoney,
            rechargeAmount: oldRecharge,
            profit: oldProfit,
            closingBalance: oldClosing,
          },
          after: {
            date: params.date,
            operatorName: op.operatorName,
            openingBalance: oldOpening,
            addMoney: newAddMoney,
            rechargeAmount: newRecharge,
            profit: newProfit,
            closingBalance: newClosing,
          },
          summary: `Edited ${params.date} [${op.operatorName}] by ${params.actor.name} (@${actorUsername}): ${changeParts.join(' | ')}`,
          timestamp: now,
        };
        tx.set(auditRef, audit);
      });
      editedCount += 1;
    } catch (err) {
      if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `recharge_daily_ledgers/${ledgerId}`);
    }
  }

  return { editedCount };
}

export async function saveRechargeColumnConfig(params: {
  branchId: string;
  columns: RechargeCustomColumn[];
  actor: EmployeeUser;
}): Promise<void> {
  if (!isAdminRole(params.actor.role)) {
    throw new Error('Only Admin can configure custom Recharge columns.');
  }
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch to save custom columns.');
  }
  await ensureCloudSession();
  const now = getQatarNowIso();
  const normalized: RechargeCustomColumn[] = params.columns
    .map((c, idx): RechargeCustomColumn => ({
      key: buildSafeDocId(c.key || c.label.toLowerCase().replace(/\s+/g, '_')),
      label: c.label.trim(),
      type: c.type === 'number' ? 'number' : 'text',
      required: Boolean(c.required),
      visible: c.visible !== false,
      order: idx,
    }))
    .filter((c) => c.key && c.label);

  const docId = buildSafeDocId(params.branchId);
  const cfgRef = doc(db, 'recharge_column_configs', docId);
  const auditId = makeAuditLogId('COLUMN_CONFIG_UPDATED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    await setDoc(cfgRef, {
      branchId: params.branchId,
      columns: normalized,
      updatedAt: now,
      updatedBy: params.actor.name,
    } as RechargeColumnConfig);

    await setDoc(auditRef, {
      id: auditId,
      branchId: params.branchId,
      actionType: 'COLUMN_CONFIG_UPDATED',
      targetId: docId,
      performedById: params.actor.id,
      performedByName: params.actor.name,
      performedByRole: params.actor.role,
      after: { columnCount: normalized.length, labels: normalized.map((c) => c.label).join(', ') },
      summary: `Updated Recharge custom columns (${normalized.length} configured).`,
      timestamp: now,
    } as RechargeAuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `recharge_column_configs/${docId}`);
  }
}

export function buildMonthlyOperatorSummaries(params: {
  operators: RechargeOperator[];
  transactions: RechargeTransaction[];
  topups: RechargeBalanceTopup[];
  dailyLedgers: RechargeDailyLedger[];
}): RechargeMonthClosingOperatorSummary[] {
  const { operators, transactions, topups, dailyLedgers } = params;
  const opMap = new Map<string, RechargeOperator>();
  operators.forEach((op) => opMap.set(op.id, op));

  // Include any operator present in month transactions/topups even if later deactivated
  const allOpIds = new Set<string>([
    ...operators.map((o) => o.id),
    ...transactions.map((t) => t.operatorId),
    ...topups.map((t) => t.operatorId),
  ]);

  const summaries: RechargeMonthClosingOperatorSummary[] = [];
  allOpIds.forEach((opId) => {
    const op = opMap.get(opId);
    const opTxs = transactions.filter((t) => t.operatorId === opId);
    const opTops = topups.filter((t) => t.operatorId === opId);
    const opLedgers = dailyLedgers
      .filter((l) => l.operatorId === opId)
      .sort((a, b) => a.date.localeCompare(b.date));

    const moneyAdded = round2(opTops.reduce((s, t) => s + (Number(t.amount) || 0), 0));
    const totalRecharge = round2(opTxs.reduce((s, t) => s + (Number(t.rechargeAmount) || 0), 0));
    const totalCollected = round2(opTxs.reduce((s, t) => s + (Number(t.customerPaid) || 0), 0));
    const cashCollected = round2(
      opTxs
        .filter((t) => t.paymentMethod === 'cash')
        .reduce((s, t) => s + (Number(t.customerPaid) || 0), 0)
    );
    const totalProfit = round2(opTxs.reduce((s, t) => s + (Number(t.profit) || 0), 0));

    // Closing Balance = Opening Balance + Added Money - Total Recharge Deducted
    let openingBalance = 0;
    let closingBalance = 0;
    if (opLedgers.length > 0) {
      openingBalance = round2(opLedgers[0].openingBalance);
      closingBalance = round2(openingBalance + moneyAdded - totalRecharge);
    } else if (op) {
      closingBalance = round2(op.currentBalance);
      openingBalance = round2(closingBalance - moneyAdded + totalRecharge);
    }

    const opName = op?.operatorName || opTxs[0]?.operatorName || opTops[0]?.operatorName || opId;
    summaries.push({
      operatorId: opId,
      operatorName: opName,
      openingBalance,
      moneyAdded,
      totalRecharge,
      totalCollected,
      cashCollected,
      totalProfit,
      closingBalance,
      transactionCount: opTxs.length,
    });
  });

  return summaries.sort((a, b) => a.operatorName.localeCompare(b.operatorName));
}

/**
 * Day-by-Day Carry-Forward Calculator:
 * Carries prior day's closing machine balance into targetDate's Opening Balance,
 * starts fresh daily counters (Add Money, Recharge, Cash Should Have, Profit) for targetDate,
 * and computes Remaining Machine Balance = Opening + Added - Recharge.
 */
export function buildDailyOperatorRolloverSummaries(params: {
  operators: RechargeOperator[];
  transactions: RechargeTransaction[];
  topups: RechargeBalanceTopup[];
  dailyLedgers: RechargeDailyLedger[];
  targetDate: string;
}): RechargeDailyOperatorRolloverSummary[] {
  const { operators, transactions, topups, dailyLedgers, targetDate } = params;
  const opMap = new Map<string, RechargeOperator>();
  operators.forEach((op) => opMap.set(op.id, op));

  const allOpIds = new Set<string>([
    ...operators.map((o) => o.id),
    ...transactions.map((t) => t.operatorId),
    ...topups.map((t) => t.operatorId),
  ]);

  const summaries: RechargeDailyOperatorRolloverSummary[] = [];
  allOpIds.forEach((opId) => {
    const op = opMap.get(opId);
    const dayTxs = transactions.filter((t) => t.operatorId === opId && t.date === targetDate);
    const dayTops = topups.filter((t) => t.operatorId === opId && t.date === targetDate);
    const dayLedger = dailyLedgers.find((l) => l.operatorId === opId && l.date === targetDate) || null;
    const priorLedgers = dailyLedgers
      .filter((l) => l.operatorId === opId && l.date < targetDate)
      .sort((a, b) => b.date.localeCompare(a.date));
    const priorLedger = priorLedgers[0] || null;

    const moneyAdded = round2(dayTops.reduce((s, t) => s + (Number(t.amount) || 0), 0));
    const totalRecharge = round2(dayTxs.reduce((s, t) => s + (Number(t.rechargeAmount) || 0), 0));
    const totalCollected = round2(dayTxs.reduce((s, t) => s + (Number(t.customerPaid) || 0), 0));
    const cashShouldHave = round2(
      dayTxs
        .filter((t) => t.paymentMethod === 'cash')
        .reduce((s, t) => s + (Number(t.customerPaid) || 0), 0)
    );
    const nonCashCollected = round2(Math.max(0, totalCollected - cashShouldHave));
    const totalProfit = round2(dayTxs.reduce((s, t) => s + (Number(t.profit) || 0), 0));

    let openingBalance = 0;
    let priorClosingBalance = 0;
    let priorDate: string | undefined = priorLedger?.date;
    let closingBalance = 0;

    if (dayLedger) {
      openingBalance = round2(dayLedger.openingBalance);
      priorClosingBalance = priorLedger ? round2(priorLedger.closingBalance) : openingBalance;
      closingBalance = round2(openingBalance + moneyAdded - totalRecharge);
    } else if (priorLedger) {
      // Next-day automatic rollover: carry forward prior day's closing balance as today's Opening Balance
      openingBalance = round2(priorLedger.closingBalance);
      priorClosingBalance = round2(priorLedger.closingBalance);
      closingBalance = round2(openingBalance + moneyAdded - totalRecharge);
    } else if (op) {
      // No ledger on or before targetDate in this month — back-calculate cleanly from live machine balance
      const futureAdded = round2(
        topups
          .filter((t) => t.operatorId === opId && t.date > targetDate)
          .reduce((s, t) => s + (Number(t.amount) || 0), 0)
      );
      const futureRecharged = round2(
        transactions
          .filter((t) => t.operatorId === opId && t.date > targetDate)
          .reduce((s, t) => s + (Number(t.rechargeAmount) || 0), 0)
      );
      const laterNet = round2(futureAdded - futureRecharged);
      const dayNet = round2(moneyAdded - totalRecharge);
      closingBalance = round2((Number(op.currentBalance) || 0) - laterNet);
      openingBalance = round2(closingBalance - dayNet);
      priorClosingBalance = openingBalance;
    } else {
      closingBalance = round2(moneyAdded - totalRecharge);
    }

    const opName = op?.operatorName || dayTxs[0]?.operatorName || dayTops[0]?.operatorName || opId;
    summaries.push({
      operatorId: opId,
      operatorName: opName,
      targetDate,
      priorDate,
      priorClosingBalance,
      openingBalance,
      moneyAdded,
      totalRecharge,
      totalCollected,
      cashShouldHave,
      nonCashCollected,
      totalProfit,
      closingBalance,
      transactionCount: dayTxs.length,
    });
  });

  return summaries.sort((a, b) => a.operatorName.localeCompare(b.operatorName));
}

export async function closeRechargeDay(params: {
  branchId: string;
  date: string;
  closedByUser: EmployeeUser;
  closedByRole: 'Admin' | 'Salesman';
  operatorSummaries: RechargeDailyOperatorRolloverSummary[];
}): Promise<RechargeDayClosing> {
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch to close a Recharge day.');
  }
  if (isReadOnlySupervisor(params.closedByUser.role)) {
    throw new Error('Read-Only Supervisor cannot close a Recharge day.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new Error('Invalid date format for day closing.');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const monthKey = params.date.slice(0, 7);
  const meta = resolveBranchMeta(params.branchId);
  const dayClosingId = makeDayClosingId(params.branchId, params.date);
  const dayClosingRef = doc(db, 'recharge_day_closings', dayClosingId);
  const monthClosingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
  const auditId = makeAuditLogId('DAY_CLOSED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  const totalOpeningBalance = round2(params.operatorSummaries.reduce((s, o) => s + o.openingBalance, 0));
  const totalMoneyAdded = round2(params.operatorSummaries.reduce((s, o) => s + o.moneyAdded, 0));
  const totalRechargeSales = round2(params.operatorSummaries.reduce((s, o) => s + o.totalRecharge, 0));
  const totalCashShouldHave = round2(params.operatorSummaries.reduce((s, o) => s + o.cashShouldHave, 0));
  const totalProfit = round2(params.operatorSummaries.reduce((s, o) => s + o.totalProfit, 0));
  const totalClosingBalance = round2(params.operatorSummaries.reduce((s, o) => s + o.closingBalance, 0));
  const totalTransactions = params.operatorSummaries.reduce((s, o) => s + o.transactionCount, 0);

  try {
    return await runTransaction(db, async (tx) => {
      const [existingDaySnap, existingMonthSnap] = await Promise.all([
        tx.get(dayClosingRef),
        tx.get(monthClosingRef),
      ]);
      if (existingMonthSnap.exists() && existingMonthSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(monthKey)} is already CLOSED and locked.`);
      }
      if (existingDaySnap.exists() && existingDaySnap.data()?.isLocked === true) {
        throw new Error(`Day ${params.date} is already CLOSED and locked.`);
      }

      const dayRecord: RechargeDayClosing = {
        id: dayClosingId,
        branchId: params.branchId,
        branchName: meta.branchName,
        date: params.date,
        monthKey,
        status: 'CLOSED',
        isLocked: true,
        closedByUserId: params.closedByUser.id,
        closedByUserName: params.closedByUser.name,
        closedByRole: params.closedByRole,
        closedAt: now,
        operatorSummaries: params.operatorSummaries,
        totalOpeningBalance,
        totalMoneyAdded,
        totalRechargeSales,
        totalCashShouldHave,
        totalProfit,
        totalClosingBalance,
        totalTransactions,
        updatedAt: now,
      };

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'DAY_CLOSED',
        targetId: dayClosingId,
        monthKey,
        performedById: params.closedByUser.id,
        performedByName: params.closedByUser.name,
        performedByRole: params.closedByRole,
        after: {
          date: params.date,
          totalRechargeSales,
          totalProfit,
          totalClosingBalance,
          totalTransactions,
        },
        summary: `Closed Recharge day ${params.date} by ${params.closedByUser.name} (${params.closedByRole}). Sales: ${formatQar(totalRechargeSales)}, Profit: ${formatQar(totalProfit)}, Closing Bal: ${formatQar(totalClosingBalance)}.`,
        timestamp: now,
      };

      tx.set(dayClosingRef, dayRecord);
      tx.set(auditRef, audit);
      return dayRecord;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `recharge_day_closings/${dayClosingId}`);
  }
}

export async function reopenRechargeDay(params: {
  branchId: string;
  date: string;
  adminUser: EmployeeUser;
  unlockReason: string;
}): Promise<RechargeDayClosing> {
  if (!isAdminRole(params.adminUser.role)) {
    throw new Error('Only Admin can reopen a closed Recharge day.');
  }
  const cleanReason = params.unlockReason.trim();
  if (!cleanReason) {
    throw new Error('Reopen reason is mandatory.');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const monthKey = params.date.slice(0, 7);
  const dayClosingId = makeDayClosingId(params.branchId, params.date);
  const dayClosingRef = doc(db, 'recharge_day_closings', dayClosingId);
  const monthClosingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
  const auditId = makeAuditLogId('DAY_UNLOCKED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const [daySnap, monthSnap] = await Promise.all([tx.get(dayClosingRef), tx.get(monthClosingRef)]);
      if (monthSnap.exists() && monthSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(monthKey)} is CLOSED. Unlock the month first before reopening ${params.date}.`);
      }
      if (!daySnap.exists()) {
        throw new Error(`No closing record found for ${params.date}.`);
      }
      const prev = daySnap.data() as RechargeDayClosing;
      if (!prev.isLocked) {
        throw new Error(`Day ${params.date} is already open.`);
      }

      const unlocked: RechargeDayClosing = {
        ...prev,
        status: 'UNLOCKED',
        isLocked: false,
        unlockedByUserId: params.adminUser.id,
        unlockedByUserName: params.adminUser.name,
        unlockedAt: now,
        unlockReason: cleanReason,
        verifiedAdminId: params.adminUser.id,
        verifiedAdminRole: params.adminUser.role,
        updatedAt: now,
      };

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'DAY_UNLOCKED',
        targetId: dayClosingId,
        monthKey,
        performedById: params.adminUser.id,
        performedByName: params.adminUser.name,
        performedByRole: params.adminUser.role,
        reason: cleanReason,
        before: { status: prev.status, isLocked: prev.isLocked },
        after: { status: 'UNLOCKED', isLocked: false },
        summary: `Admin ${params.adminUser.name} reopened Recharge day ${params.date}. Reason: ${cleanReason}`,
        timestamp: now,
      };

      tx.set(dayClosingRef, unlocked);
      tx.set(auditRef, audit);
      return unlocked;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `recharge_day_closings/${dayClosingId}`);
  }
}

export async function closeRechargeMonth(params: {
  branchId: string;
  monthKey: string;
  closedByUser: EmployeeUser;
  closedByRole: 'Admin' | 'Salesman';
  operatorSummaries: RechargeMonthClosingOperatorSummary[];
  transactions: RechargeTransaction[];
}): Promise<RechargeMonthClosing> {
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch to close a Recharge month.');
  }
  if (isReadOnlySupervisor(params.closedByUser.role)) {
    throw new Error('Read-Only Supervisor cannot close a Recharge month.');
  }
  await ensureCloudSession();
  const now = getQatarNowIso();
  const closingDate = getQatarTodayYmd();
  const meta = resolveBranchMeta(params.branchId);
  const closingId = makeMonthClosingId(params.branchId, params.monthKey);
  const closingRef = doc(db, 'recharge_month_closings', closingId);

  const dailyPostId = buildSafeDocId(`recharge_post_${params.branchId}_${params.monthKey}`);
  const legacyCashPostId = buildSafeDocId(`recharge_monthly_cash_post_${params.branchId}_${params.monthKey}`);
  const legacyCashbookRef = doc(db, 'cashbook', legacyCashPostId);
  const auditId = makeAuditLogId('MONTH_CLOSED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  // Group real saved transactions strictly by their ORIGINAL transaction date (YYYY-MM-DD)
  const monthTxs = (params.transactions || []).filter(
    (t) => t.branchId === params.branchId && t.monthKey === params.monthKey
  );
  const dayMap = new Map<string, { sales: number; profit: number; count: number }>();
  monthTxs.forEach((t) => {
    const txDate = t.date;
    if (!txDate || !/^\d{4}-\d{2}-\d{2}$/.test(txDate)) return;
    const prev = dayMap.get(txDate) || { sales: 0, profit: 0, count: 0 };
    prev.sales = round2(prev.sales + (Number(t.rechargeAmount) || 0));
    prev.profit = round2(prev.profit + (Number(t.profit) || 0));
    prev.count += 1;
    dayMap.set(txDate, prev);
  });

  const sortedDates = Array.from(dayMap.keys()).sort((a, b) => a.localeCompare(b));
  const dailyBreakdown: RechargeDailyProfitTransferItem[] = sortedDates.map((txDate) => {
    const agg = dayMap.get(txDate)!;
    return {
      date: txDate,
      totalRechargeSales: agg.sales,
      totalRechargeProfit: agg.profit,
      transactionCount: agg.count,
      cashbookEntryId: makeDailyProfitCashbookId(params.branchId, params.monthKey, txDate),
    };
  });
  const postedDailyEntryIds = dailyBreakdown.map((d) => d.cashbookEntryId);

  const totalOpeningBalance = round2(params.operatorSummaries.reduce((s, o) => s + o.openingBalance, 0));
  const totalMoneyAdded = round2(params.operatorSummaries.reduce((s, o) => s + o.moneyAdded, 0));
  const totalRechargeSales = round2(params.operatorSummaries.reduce((s, o) => s + o.totalRecharge, 0));
  const totalCollected = round2(params.operatorSummaries.reduce((s, o) => s + o.totalCollected, 0));
  const totalMonthlyProfit = round2(params.operatorSummaries.reduce((s, o) => s + o.totalProfit, 0));
  const totalClosingBalance = round2(params.operatorSummaries.reduce((s, o) => s + o.closingBalance, 0));
  const totalTransactions = params.operatorSummaries.reduce((s, o) => s + o.transactionCount, 0);
  const baseInvoiceNumber = `RCH-MTH-${meta.branchCode}-${params.monthKey.replace('-', '')}`;

  try {
    const { closingRecord, syncedCashEntries } = await runTransaction(db, async (tx) => {
      // ALL READS BEFORE WRITES (Firestore transaction requirement)
      const [existingSnap, legacyCashSnap] = await Promise.all([
        tx.get(closingRef),
        tx.get(legacyCashbookRef),
      ]);
      if (existingSnap.exists() && existingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(params.monthKey)} is already closed and locked.`);
      }

      const prevClosing = existingSnap.exists() ? (existingSnap.data() as RechargeMonthClosing) : null;
      const prevPostedIds = Array.isArray(prevClosing?.postedDailyEntryIds) ? prevClosing.postedDailyEntryIds : [];
      const staleEntryIds = prevPostedIds.filter((id) => !postedDailyEntryIds.includes(id));

      const staleSnaps = await Promise.all(
        staleEntryIds.map((id) => tx.get(doc(db, 'cashbook', id)))
      );

      const priorHistory: RechargeMonthClosingHistoryEntry[] = Array.isArray(prevClosing?.invoiceHistory)
        ? [...prevClosing.invoiceHistory]
        : [];
      const revisionCount = priorHistory.length;
      const invoiceNumber = revisionCount > 0 ? `${baseInvoiceNumber}-R${revisionCount + 1}` : baseInvoiceNumber;

      const closingRecord: RechargeMonthClosing = {
        id: closingId,
        branchId: params.branchId,
        branchName: meta.branchName,
        monthKey: params.monthKey,
        invoiceNumber,
        status: 'CLOSED',
        isLocked: true,
        closedByUserId: params.closedByUser.id,
        closedByUserName: params.closedByUser.name,
        closedByRole: params.closedByRole,
        closedAt: now,
        closingDate,
        operatorSummaries: params.operatorSummaries,
        totalOpeningBalance,
        totalMoneyAdded,
        totalRechargeSales,
        totalCollected,
        totalMonthlyProfit,
        totalClosingBalance,
        totalTransactions,
        dailyPostId,
        cashPostId: postedDailyEntryIds[0] || legacyCashPostId,
        postedToDailySales: true,
        postedToDailyCash: true,
        dailyBreakdown,
        postedDailyEntryIds,
        transferStatus: 'TRANSFERRED',
        invoiceHistory: priorHistory,
        updatedAt: now,
      };

      const syncedCashEntries: CashbookEntry[] = [];

      // 1. Write one deterministic Cashbook entry per ORIGINAL transaction date (NEVER lumped on closingDate)
      dailyBreakdown.forEach((dayItem) => {
        const entryRef = doc(db, 'cashbook', dayItem.cashbookEntryId);
        const entry: CashbookEntry = {
          id: dayItem.cashbookEntryId,
          branchId: params.branchId,
          voucherNumber: invoiceNumber,
          type: 'cash_in',
          category: 'recharge_daily_profit',
          amount: dayItem.totalRechargeProfit,
          paymentMethod: 'cash',
          currency: 'QAR',
          baseAmountQar: dayItem.totalRechargeProfit,
          referenceId: closingId,
          referenceType: 'direct',
          partyName: `Recharge Profit — ${dayItem.date}`,
          description: `Recharge Profit (${dayItem.date}) | Invoice: ${invoiceNumber} | Recharge Sales: ${formatQar(dayItem.totalRechargeSales)} | Recharge Profit: ${formatQar(dayItem.totalRechargeProfit)} | Txns: ${dayItem.transactionCount} | Closed by ${params.closedByUser.name} (${params.closedByRole})`,
          approvedBy: params.closedByUser.name,
          date: dayItem.date,
          isDeleted: false,
          branchShopName: meta.branchShopName,
          branchName: meta.branchName,
          branchPhone: meta.branchPhone,
          employeeId: params.closedByUser.id,
          employeeName: params.closedByUser.name,
          rechargeMonthKey: params.monthKey,
          rechargeSalesTotal: dayItem.totalRechargeSales,
          rechargeProfitTotal: dayItem.totalRechargeProfit,
          rechargeInvoiceNumber: invoiceNumber,
          createdBy: params.closedByUser.name,
          createdAt: now,
        };
        tx.set(entryRef, entry);
        syncedCashEntries.push(entry);
      });

      // 2. Soft-delete any obsolete prior daily entries (if dates changed after an Admin reopen)
      staleSnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          const prevCash = snap.data() as CashbookEntry;
          if (!prevCash.isDeleted) {
            const retired: CashbookEntry = {
              ...prevCash,
              isDeleted: true,
              deletedAt: now,
              deletedBy: params.closedByUser.name,
              deleteReason: `Superseded on re-closing ${params.monthKey} (${invoiceNumber})`,
            };
            tx.set(doc(db, 'cashbook', staleEntryIds[idx]), retired);
            syncedCashEntries.push(retired);
          }
        }
      });

      // 3. Soft-delete legacy single-lump monthly cashbook record if it existed from an older closing version
      if (legacyCashSnap.exists()) {
        const legacyCash = legacyCashSnap.data() as CashbookEntry;
        if (!legacyCash.isDeleted) {
          const retiredLegacy: CashbookEntry = {
            ...legacyCash,
            isDeleted: true,
            deletedAt: now,
            deletedBy: params.closedByUser.name,
            deleteReason: `Migrated to original-date daily profit entries on ${invoiceNumber}`,
          };
          tx.set(legacyCashbookRef, retiredLegacy);
          syncedCashEntries.push(retiredLegacy);
        }
      }

      tx.set(closingRef, closingRecord);

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'MONTH_CLOSED',
        targetId: closingId,
        monthKey: params.monthKey,
        performedById: params.closedByUser.id,
        performedByName: params.closedByUser.name,
        performedByRole: params.closedByRole,
        after: {
          invoiceNumber,
          totalRechargeSales,
          totalMonthlyProfit,
          totalClosingBalance,
          totalTransactions,
          operatorsIncluded: params.operatorSummaries.length,
          dailyDatesTransferred: dailyBreakdown.length,
        },
        summary: `Closed month ${formatMonthLabel(params.monthKey)} (${invoiceNumber}) by ${params.closedByUser.name} (${params.closedByRole}). Sales: ${formatQar(totalRechargeSales)}, Profit: ${formatQar(totalMonthlyProfit)} transferred across ${dailyBreakdown.length} original transaction date(s).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return { closingRecord, syncedCashEntries };
    });

    syncedCashEntries.forEach((entry) => syncCashbookEntryInStore(entry));
    return closingRecord;
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `recharge_month_closings/${closingId}`);
  }
}

export async function unlockRechargeMonth(params: {
  branchId: string;
  monthKey: string;
  adminUser: EmployeeUser;
  unlockReason: string;
}): Promise<RechargeMonthClosing> {
  if (!isAdminRole(params.adminUser.role)) {
    throw new Error('Only Admin can unlock a closed Recharge month.');
  }
  const cleanReason = params.unlockReason.trim();
  if (!cleanReason) {
    throw new Error('Unlock reason is mandatory.');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const closingId = makeMonthClosingId(params.branchId, params.monthKey);
  const closingRef = doc(db, 'recharge_month_closings', closingId);
  const legacyCashPostId = buildSafeDocId(`recharge_monthly_cash_post_${params.branchId}_${params.monthKey}`);
  const legacyCashbookRef = doc(db, 'cashbook', legacyCashPostId);
  const auditId = makeAuditLogId('MONTH_UNLOCKED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    const { unlockedRecord, reversedEntries } = await runTransaction(db, async (tx) => {
      // ALL READS BEFORE WRITES
      const [closingSnap, legacyCashSnap] = await Promise.all([
        tx.get(closingRef),
        tx.get(legacyCashbookRef),
      ]);
      if (!closingSnap.exists()) {
        throw new Error(`No closing record found for ${formatMonthLabel(params.monthKey)}.`);
      }
      const prev = closingSnap.data() as RechargeMonthClosing;
      if (!prev.isLocked) {
        throw new Error(`Month ${formatMonthLabel(params.monthKey)} is already unlocked.`);
      }

      const postedIds = Array.isArray(prev.postedDailyEntryIds) ? prev.postedDailyEntryIds : [];
      const dailySnaps = await Promise.all(
        postedIds.map((id) => tx.get(doc(db, 'cashbook', id)))
      );

      const historyEntry: RechargeMonthClosingHistoryEntry = {
        invoiceNumber: prev.invoiceNumber,
        closedAt: prev.closedAt,
        closedByUserName: prev.closedByUserName,
        closedByRole: prev.closedByRole,
        totalRechargeSales: prev.totalRechargeSales,
        totalMonthlyProfit: prev.totalMonthlyProfit,
        totalClosingBalance: prev.totalClosingBalance,
        totalTransactions: prev.totalTransactions,
        unlockedAt: now,
        unlockedByUserName: params.adminUser.name,
        unlockReason: cleanReason,
      };
      const nextHistory = [
        ...(Array.isArray(prev.invoiceHistory) ? prev.invoiceHistory : []),
        historyEntry,
      ].slice(-50);

      const unlockedRecord: RechargeMonthClosing = {
        ...prev,
        status: 'UNLOCKED',
        isLocked: false,
        postedToDailySales: false,
        postedToDailyCash: false,
        transferStatus: 'REVERSED',
        invoiceHistory: nextHistory,
        unlockedByUserId: params.adminUser.id,
        unlockedByUserName: params.adminUser.name,
        unlockedAt: now,
        unlockReason: cleanReason,
        verifiedAdminId: params.adminUser.id,
        verifiedAdminRole: params.adminUser.role,
        updatedAt: now,
      };
      tx.set(closingRef, unlockedRecord);

      const reversedEntries: CashbookEntry[] = [];

      // Soft-delete every original-date daily profit cashbook entry linked to this month
      dailySnaps.forEach((snap, idx) => {
        if (snap.exists()) {
          const prevCash = snap.data() as CashbookEntry;
          const updated: CashbookEntry = {
            ...prevCash,
            isDeleted: true,
            deletedAt: now,
            deletedBy: params.adminUser.name,
            deleteReason: `Recharge month ${params.monthKey} (${prev.invoiceNumber}) unlocked by Admin: ${cleanReason}`,
          };
          tx.set(doc(db, 'cashbook', postedIds[idx]), updated);
          reversedEntries.push(updated);
        }
      });

      // Also soft-delete legacy single monthly cashbook entry if present
      if (legacyCashSnap.exists()) {
        const prevLegacy = legacyCashSnap.data() as CashbookEntry;
        if (!prevLegacy.isDeleted) {
          const updatedLegacy: CashbookEntry = {
            ...prevLegacy,
            isDeleted: true,
            deletedAt: now,
            deletedBy: params.adminUser.name,
            deleteReason: `Recharge month ${params.monthKey} (${prev.invoiceNumber}) unlocked by Admin: ${cleanReason}`,
          };
          tx.set(legacyCashbookRef, updatedLegacy);
          reversedEntries.push(updatedLegacy);
        }
      }

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'MONTH_UNLOCKED',
        targetId: closingId,
        monthKey: params.monthKey,
        performedById: params.adminUser.id,
        performedByName: params.adminUser.name,
        performedByRole: params.adminUser.role,
        reason: cleanReason,
        before: { status: prev.status, isLocked: prev.isLocked, invoiceNumber: prev.invoiceNumber },
        after: { status: 'UNLOCKED', isLocked: false, reversedDailyEntries: reversedEntries.length },
        summary: `Admin ${params.adminUser.name} unlocked closed month ${formatMonthLabel(params.monthKey)} (${prev.invoiceNumber}) and reversed ${reversedEntries.length} daily profit transfer(s). Reason: ${cleanReason}`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return { unlockedRecord, reversedEntries };
    });

    reversedEntries.forEach((entry) => syncCashbookEntryInStore(entry));
    voidRechargeMonthlyProfitInErp(params.branchId, params.monthKey, cleanReason);
    return unlockedRecord;
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `recharge_month_closings/${closingId}`);
  }
}

// ============================================================================
// NATIVE CSV EXPORT (Zero Heavy Library Dependencies)
// ============================================================================

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportRechargeCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// DAILY RECHARGE REGISTER — DEFAULT + DYNAMIC ADMIN-MANAGED OPERATOR LINES
// | DATE | OOREDOO | VODAFONE | PAYTHEM | ...DYNAMIC BRANCH LINES... |
// ============================================================================

export const RECHARGE_REGISTER_OPERATOR_ORDER: readonly RechargeRegisterOperatorKey[] = [
  'ooredoo',
  'vodafone',
  'paythem',
] as const;

export function getDefaultRegisterLines(branchId: string): RechargeRegisterLineConfig[] {
  return [
    {
      id: `default_${branchId}_ooredoo`,
      branchId,
      operatorKey: 'ooredoo',
      parentOperator: 'ooredoo',
      label: 'Ooredoo',
      shortCode: 'OO',
      sortOrder: 10,
      isActive: true,
      isDefault: true,
    },
    {
      id: `default_${branchId}_vodafone`,
      branchId,
      operatorKey: 'vodafone',
      parentOperator: 'vodafone',
      label: 'Vodafone',
      shortCode: 'VF',
      sortOrder: 20,
      isActive: true,
      isDefault: true,
    },
    {
      id: `default_${branchId}_paythem`,
      branchId,
      operatorKey: 'paythem',
      parentOperator: 'paythem',
      label: 'Paythem',
      shortCode: 'PT',
      sortOrder: 30,
      isActive: true,
      isDefault: true,
    },
  ];
}

export function inferParentOperatorFromKey(key: string): RechargeRegisterParentOperator {
  const low = (key || '').toLowerCase();
  if (low === 'ooredoo' || low.startsWith('ooredoo_')) return 'ooredoo';
  if (low === 'vodafone' || low.startsWith('vodafone_')) return 'vodafone';
  if (low === 'paythem' || low.startsWith('paythem_')) return 'paythem';
  return 'custom';
}

export function getRegisterOperatorLabel(
  key: RechargeRegisterOperatorKey,
  lines?: RechargeRegisterLineConfig[]
): string {
  if (lines && lines.length > 0) {
    const found = lines.find((l) => l.operatorKey === key);
    if (found?.label) return found.label;
  }
  if (key === 'ooredoo') return 'Ooredoo';
  if (key === 'vodafone') return 'Vodafone';
  if (key === 'paythem') return 'Paythem';
  return (key || 'Operator')
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getParentBaseOrder(parent: RechargeRegisterParentOperator): number {
  if (parent === 'ooredoo') return 10;
  if (parent === 'vodafone') return 20;
  if (parent === 'paythem') return 30;
  return 40;
}

function getOperatorSortRank(key?: string): number {
  if (!key) return 99;
  if (key === 'ooredoo') return 10;
  if (key.startsWith('ooredoo_')) return 15;
  if (key === 'vodafone') return 20;
  if (key.startsWith('vodafone_')) return 25;
  if (key === 'paythem') return 30;
  if (key.startsWith('paythem_')) return 35;
  return 50;
}

export function buildEffectiveBranchRegisterLines(
  branchId: string,
  customLines: RechargeRegisterLineConfig[],
  existingEntries?: RechargeRegisterEntry[]
): RechargeRegisterLineConfig[] {
  const defaults = getDefaultRegisterLines(branchId);
  const byKey = new Map<string, RechargeRegisterLineConfig>();
  defaults.forEach((d) => byKey.set(d.operatorKey, d));

  const savedKeys = new Set<string>();
  (existingEntries || []).forEach((e) => {
    if (e.operatorKey) savedKeys.add(e.operatorKey);
  });

  // Include all active custom lines for this branch, plus inactive custom lines that have saved entries in view
  (customLines || [])
    .filter((l) => l.branchId === branchId && typeof l.operatorKey === 'string' && l.operatorKey.length >= 2)
    .forEach((l) => {
      if (byKey.has(l.operatorKey)) return; // never override built-in defaults
      if (l.isActive || savedKeys.has(l.operatorKey)) {
        byKey.set(l.operatorKey, l);
      }
    });

  // Preserve any historical saved entry key that might not have a config doc anymore
  (existingEntries || []).forEach((e) => {
    if (!e.operatorKey || byKey.has(e.operatorKey)) return;
    const parent = inferParentOperatorFromKey(e.operatorKey);
    const label = e.operatorName || getRegisterOperatorLabel(e.operatorKey);
    const shortCode = label
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 4)
      .toUpperCase() || 'OP';
    byKey.set(e.operatorKey, {
      id: `hist_${branchId}_${e.operatorKey}`,
      branchId,
      operatorKey: e.operatorKey,
      parentOperator: parent,
      label,
      shortCode,
      sortOrder: getParentBaseOrder(parent) + 9,
      isActive: false,
      isDefault: false,
    });
  });

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    const cDiff = (a.createdAt || '').localeCompare(b.createdAt || '');
    if (cDiff !== 0) return cDiff;
    return a.label.localeCompare(b.label);
  });
}

function sanitizeOperatorKeySlug(raw: string, parent: RechargeRegisterParentOperator): string {
  const cleaned = (raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const prefix = parent === 'custom' ? 'op' : parent;
  let candidate = cleaned.startsWith(`${prefix}_`) ? cleaned : `${prefix}_${cleaned || 'extra'}`;
  if (candidate === 'ooredoo' || candidate === 'vodafone' || candidate === 'paythem') {
    candidate = `${candidate}_extra`;
  }
  return candidate.slice(0, 40);
}

function makeShortCodeFromLabel(label: string, parent: RechargeRegisterParentOperator): string {
  const prefix = parent === 'ooredoo' ? 'OO' : parent === 'vodafone' ? 'VF' : parent === 'paythem' ? 'PT' : '';
  const digits = label.match(/\d+/)?.[0] || '';
  if (prefix && digits) {
    return `${prefix}${digits}`.slice(0, 6).toUpperCase();
  }
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (initials.length >= 2) return initials.slice(0, 4);
  }
  const raw = label.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
  return raw || (prefix ? `${prefix}+` : 'OP');
}

export function subscribeRechargeRegisterLines(
  branchId: string,
  onData: (items: RechargeRegisterLineConfig[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .registerLines.filter((x) => x.branchId === branchId)
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_register_lines'),
    where('branchId', '==', branchId),
    limit(100)
  );
  return attachQuotaGuardedListener(
    'recharge_register_lines',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeRegisterLineConfig, 'id'>) }))
            .sort((a, b) => {
              if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
              return (a.createdAt || '').localeCompare(b.createdAt || '');
            });
          cacheRechargeCollection('registerLines', list, { branchId });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_register_lines' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export async function saveRechargeRegisterLine(params: {
  branchId: string;
  lineId?: string;
  parentOperator: RechargeRegisterParentOperator;
  label: string;
  shortCode?: string;
  existingLines?: RechargeRegisterLineConfig[];
  isActive?: boolean;
  actor: EmployeeUser;
}): Promise<RechargeRegisterLineConfig> {
  if (!isAdminRole(params.actor.role)) {
    throw new Error('Only Admin can add or manage Recharge Register operator lines.');
  }
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch before adding a Recharge Register line.');
  }
  const cleanLabel = params.label.trim().slice(0, 60);
  if (!cleanLabel) {
    throw new Error('Line display name is required (e.g., "Vodafone 2" or "Ooredoo Sim 2").');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const meta = resolveBranchMeta(params.branchId);
  const actorUsername = params.actor.username || params.actor.email || params.actor.id;
  const isCreate = !params.lineId;

  const cleanShortCode = (
    (params.shortCode || '').trim().replace(/[^A-Za-z0-9+_-]/g, '').toUpperCase() ||
    makeShortCodeFromLabel(cleanLabel, params.parentOperator)
  ).slice(0, 8);

  const existingKeys = new Set(
    (params.existingLines || []).map((l) => l.operatorKey)
  );
  let operatorKey = sanitizeOperatorKeySlug(cleanLabel, params.parentOperator);
  if (isCreate && (existingKeys.has(operatorKey) || RECHARGE_REGISTER_OPERATOR_ORDER.includes(operatorKey))) {
    const suffix = String(Date.now()).slice(-4);
    operatorKey = `${operatorKey.slice(0, 38)}_${suffix}`;
  }

  const docId = params.lineId
    ? buildSafeDocId(params.lineId)
    : buildSafeDocId(`rline_${params.branchId}_${operatorKey}`);
  const lineRef = doc(db, 'recharge_register_lines', docId);
  const auditId = makeAuditLogId(isCreate ? 'REGISTER_LINE_CREATED' : 'REGISTER_LINE_UPDATED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  const sameParentCount = (params.existingLines || []).filter(
    (l) => !l.isDefault && l.parentOperator === params.parentOperator
  ).length;
  const defaultSortOrder = getParentBaseOrder(params.parentOperator) + Math.min(8, sameParentCount + 1) + sameParentCount * 0.01;

  try {
    return await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(lineRef);

      let nextLine: RechargeRegisterLineConfig;
      let beforeData: Record<string, unknown> | null = null;
      let actionType: RechargeAuditActionType = 'REGISTER_LINE_CREATED';

      if (existingSnap.exists()) {
        const prev = existingSnap.data() as RechargeRegisterLineConfig;
        if (prev.branchId !== params.branchId) {
          throw new Error('Branch isolation violation: line belongs to another branch.');
        }
        beforeData = {
          label: prev.label,
          shortCode: prev.shortCode,
          parentOperator: prev.parentOperator,
          isActive: prev.isActive,
        };
        actionType = 'REGISTER_LINE_UPDATED';
        nextLine = {
          ...prev,
          id: docId,
          branchId: prev.branchId,
          branchName: meta.branchName,
          operatorKey: prev.operatorKey,
          parentOperator: params.parentOperator,
          label: cleanLabel,
          shortCode: cleanShortCode,
          isActive: params.isActive !== undefined ? Boolean(params.isActive) : prev.isActive,
          updatedAt: now,
          updatedBy: params.actor.name,
        };
      } else {
        nextLine = {
          id: docId,
          branchId: params.branchId,
          branchName: meta.branchName,
          operatorKey,
          parentOperator: params.parentOperator,
          label: cleanLabel,
          shortCode: cleanShortCode,
          sortOrder: round2(defaultSortOrder),
          isActive: params.isActive !== undefined ? Boolean(params.isActive) : true,
          createdAt: now,
          createdBy: params.actor.name,
          updatedAt: now,
          updatedBy: params.actor.name,
        };
      }

      tx.set(lineRef, nextLine);
      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: nextLine.branchId,
        actionType,
        targetId: docId,
        performedById: params.actor.id,
        performedByUsername: actorUsername,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: beforeData,
        after: {
          operatorKey: nextLine.operatorKey,
          parentOperator: nextLine.parentOperator,
          label: nextLine.label,
          shortCode: nextLine.shortCode,
          isActive: nextLine.isActive,
        },
        summary: isCreate
          ? `Admin added Recharge Register line "${nextLine.label}" (${nextLine.shortCode}) under ${nextLine.parentOperator.toUpperCase()} for ${meta.branchName}.`
          : `Admin updated Recharge Register line "${nextLine.label}" (${nextLine.shortCode}) for ${meta.branchName}.`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return nextLine;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, isCreate ? OperationType.CREATE : OperationType.UPDATE, `recharge_register_lines/${docId}`);
  }
}

export async function toggleRechargeRegisterLineActive(params: {
  lineId: string;
  isActive: boolean;
  actor: EmployeeUser;
}): Promise<void> {
  if (!isAdminRole(params.actor.role)) {
    throw new Error('Only Admin can activate or deactivate Recharge Register lines.');
  }
  await ensureCloudSession();
  const now = getQatarNowIso();
  const actorUsername = params.actor.username || params.actor.email || params.actor.id;
  const lineRef = doc(db, 'recharge_register_lines', params.lineId);
  const auditId = makeAuditLogId('REGISTER_LINE_TOGGLED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(lineRef);
      if (!snap.exists()) throw new Error('Recharge Register line not found.');
      const prev = snap.data() as RechargeRegisterLineConfig;
      const updated: RechargeRegisterLineConfig = {
        ...prev,
        isActive: Boolean(params.isActive),
        updatedAt: now,
        updatedBy: params.actor.name,
      };
      tx.set(lineRef, updated);
      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: prev.branchId,
        actionType: 'REGISTER_LINE_TOGGLED',
        targetId: params.lineId,
        performedById: params.actor.id,
        performedByUsername: actorUsername,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        before: { label: prev.label, isActive: prev.isActive },
        after: { label: prev.label, isActive: Boolean(params.isActive) },
        summary: `Admin ${params.isActive ? 'activated' : 'deactivated'} Recharge Register line "${prev.label}" (${prev.operatorKey}).`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `recharge_register_lines/${params.lineId}`);
  }
}

function makeRegisterEntryId(branchId: string, date: string, operatorKey: RechargeRegisterOperatorKey): string {
  return buildSafeDocId(`${branchId}_${date}_${operatorKey}`);
}

export function subscribeRechargeRegisterEntries(
  branchId: string,
  monthKey: string,
  onData: (items: RechargeRegisterEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL' || !monthKey) {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .registerEntries.filter((x) => x.branchId === branchId && x.monthKey === monthKey)
      .filter((e) => typeof e.operatorKey === 'string' && e.operatorKey.trim().length >= 2)
      .sort((a, b) => {
        const dateDiff = (a.date || '').localeCompare(b.date || '');
        if (dateDiff !== 0) return dateDiff;
        const rankDiff = getOperatorSortRank(a.operatorKey) - getOperatorSortRank(b.operatorKey);
        if (rankDiff !== 0) return rankDiff;
        return (a.operatorKey || '').localeCompare(b.operatorKey || '');
      });
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_register_entries'),
    where('branchId', '==', branchId),
    where('monthKey', '==', monthKey),
    limit(500)
  );
  return attachQuotaGuardedListener(
    'recharge_register_entries',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeRegisterEntry, 'id'>) }))
            .filter((e) => typeof e.operatorKey === 'string' && e.operatorKey.trim().length >= 2)
            .sort((a, b) => {
              const dateDiff = (a.date || '').localeCompare(b.date || '');
              if (dateDiff !== 0) return dateDiff;
              const rankDiff = getOperatorSortRank(a.operatorKey) - getOperatorSortRank(b.operatorKey);
              if (rankDiff !== 0) return rankDiff;
              return (a.operatorKey || '').localeCompare(b.operatorKey || '');
            });
          cacheRechargeCollection('registerEntries', list, { branchId, monthKey });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_register_entries' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

export function subscribeRechargeRegisterBranchHistory(
  branchId: string,
  onData: (items: RechargeRegisterEntry[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!branchId || branchId === 'ALL') {
    onData([]);
    return () => {};
  }
  const deliverCached = () => {
    const cached = readRechargeLocalCache()
      .registerEntries.filter((x) => x.branchId === branchId)
      .filter((e) => typeof e.operatorKey === 'string' && e.operatorKey.trim().length >= 2)
      .sort((a, b) => {
        const dateDiff = (a.date || '').localeCompare(b.date || '');
        if (dateDiff !== 0) return dateDiff;
        const rankDiff = getOperatorSortRank(a.operatorKey) - getOperatorSortRank(b.operatorKey);
        if (rankDiff !== 0) return rankDiff;
        return (a.operatorKey || '').localeCompare(b.operatorKey || '');
      });
    if (cached.length > 0 || isFirestoreQuotaCircuitOpen()) onData(cached);
  };
  const q = query(
    collection(db, 'recharge_register_entries'),
    where('branchId', '==', branchId),
    limit(1000)
  );
  return attachQuotaGuardedListener(
    'recharge_register_entries',
    () =>
      onSnapshot(
        q,
        (snap) => {
          if (snap.empty && snap.metadata?.fromCache) {
            deliverCached();
            return;
          }
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RechargeRegisterEntry, 'id'>) }))
            .filter((e) => typeof e.operatorKey === 'string' && e.operatorKey.trim().length >= 2)
            .sort((a, b) => {
              const dateDiff = (a.date || '').localeCompare(b.date || '');
              if (dateDiff !== 0) return dateDiff;
              const rankDiff = getOperatorSortRank(a.operatorKey) - getOperatorSortRank(b.operatorKey);
              if (rankDiff !== 0) return rankDiff;
              return (a.operatorKey || '').localeCompare(b.operatorKey || '');
            });
          cacheRechargeCollection('registerEntries', list, { branchId });
          onData(list);
        },
        (err) => {
          deliverCached();
          const diag = classifyFirestoreFailure(err, { collection: 'recharge_register_entries' });
          onError?.(diag.message);
        }
      ),
    onError,
    deliverCached
  );
}

/**
 * Atomic Save / Authorized Edit for a single Operator Line (Default or Admin-Added Dynamic Line) on a Date.
 * - Strictly separate from Invoice and Daily Cash during daily entry/edit (NEVER touches sales/cashbook).
 * - Deterministic doc ID `{branchId}_{YYYY-MM-DD}_{operatorKey}` guarantees zero duplicates.
 * - FINAL BALANCE = round2(machineBalance + cashBalance) — NEVER adds PROFIT again.
 * - On edit, preserves original created metadata and permanently logs date, operator, previous values,
 *   new values, employee username, employee name, and edit date/time in immutable `recharge_audit_logs`.
 */
export async function saveRechargeRegisterEntry(params: {
  branchId: string;
  date: string;
  operatorKey: RechargeRegisterOperatorKey;
  operatorName?: string;
  mode: 'NEW' | 'EDIT';
  prevMachineBalance: number;
  prevCashBalance: number;
  machineBalance: number;
  cashBalance: number;
  profit: number;
  notes?: string;
  editReason?: string;
  actor: EmployeeUser;
}): Promise<RechargeRegisterEntry> {
  if (isReadOnlySupervisor(params.actor.role)) {
    throw new Error('Read-Only Supervisor account cannot save or edit Recharge Register entries.');
  }
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch before saving Recharge Register entries.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new Error('Invalid date format.');
  }
  if (!params.operatorKey || !/^[a-z0-9_-]{2,48}$/.test(params.operatorKey)) {
    throw new Error('Invalid operator line identifier.');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const monthKey = params.date.slice(0, 7);
  const meta = resolveBranchMeta(params.branchId);
  const actorUsername = params.actor.username || params.actor.email || params.actor.id;
  const operatorName = (params.operatorName || getRegisterOperatorLabel(params.operatorKey)).trim().slice(0, 60);

  const machineBalance = round2(params.machineBalance);
  const cashBalance = round2(params.cashBalance);
  const profit = round2(params.profit);
  const finalBalance = round2(machineBalance + cashBalance); // Strictly Machine + Cash (never adds profit again)
  const prevMachineBalance = round2(params.prevMachineBalance);
  const prevCashBalance = round2(params.prevCashBalance);

  const entryId = makeRegisterEntryId(params.branchId, params.date, params.operatorKey);
  const entryRef = doc(db, 'recharge_register_entries', entryId);
  const dayClosingRef = doc(db, 'recharge_day_closings', makeDayClosingId(params.branchId, params.date));
  const monthClosingRef = doc(db, 'recharge_month_closings', makeMonthClosingId(params.branchId, monthKey));
  const auditId = makeAuditLogId(params.mode === 'NEW' ? 'TX_CREATED' : 'TX_EDITED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    return await runTransaction(db, async (tx) => {
      const [existingSnap, dayClosingSnap, monthClosingSnap] = await Promise.all([
        tx.get(entryRef),
        tx.get(dayClosingRef),
        tx.get(monthClosingRef),
      ]);

      if (monthClosingSnap.exists() && monthClosingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(monthKey)} is CLOSED and locked. Reopen via Admin before editing.`);
      }
      if (dayClosingSnap.exists() && dayClosingSnap.data()?.isLocked === true) {
        throw new Error(`Date ${params.date} is CLOSED and locked. Reopen via Admin before editing.`);
      }

      if (params.mode === 'NEW') {
        if (existingSnap.exists()) {
          throw new Error(`${operatorName} already has a saved entry for ${params.date}. Select that line and click Edit (F2) to verify your Password/PIN and edit it.`);
        }

        const newEntry: RechargeRegisterEntry = {
          id: entryId,
          branchId: params.branchId,
          branchName: meta.branchName,
          date: params.date,
          monthKey,
          operatorKey: params.operatorKey,
          operatorName,
          prevMachineBalance,
          prevCashBalance,
          machineBalance,
          cashBalance,
          profit,
          finalBalance,
          notes: (params.notes || '').trim() || undefined,
          createdById: params.actor.id,
          createdByUsername: actorUsername,
          createdByName: params.actor.name,
          createdAt: now,
          updatedById: params.actor.id,
          updatedByUsername: actorUsername,
          updatedByName: params.actor.name,
          updatedAt: now,
          isEdited: false,
          editCount: 0,
        };

        tx.set(entryRef, newEntry);
        const audit: RechargeAuditLog = {
          id: auditId,
          branchId: params.branchId,
          actionType: 'TX_CREATED',
          targetId: entryId,
          monthKey,
          performedById: params.actor.id,
          performedByUsername: actorUsername,
          performedByName: params.actor.name,
          performedByRole: params.actor.role,
          before: {
            date: params.date,
            operatorKey: params.operatorKey,
            operatorName,
            prevMachineBalance,
            prevCashBalance,
          },
          after: {
            date: params.date,
            operatorKey: params.operatorKey,
            operatorName,
            machineBalance,
            cashBalance,
            profit,
            finalBalance,
          },
          summary: `Saved ${operatorName} (${params.date}) by ${params.actor.name} (@${actorUsername}): Machine ${formatQar(machineBalance)}, Cash ${formatQar(cashBalance)}, Profit ${formatQar(profit)}, Final ${formatQar(finalBalance)}.`,
          timestamp: now,
        };
        tx.set(auditRef, audit);
        return newEntry;
      }

      // EDIT MODE
      if (!existingSnap.exists()) {
        throw new Error(`No saved ${operatorName} entry found for ${params.date} to edit.`);
      }
      const prev = existingSnap.data() as RechargeRegisterEntry;
      if (prev.branchId !== params.branchId) {
        throw new Error('Branch isolation violation: cannot edit another branch entry.');
      }

      const cleanReason = (params.editReason || `${operatorName} entry edited`).trim();
      const updatedEntry: RechargeRegisterEntry = {
        ...prev,
        operatorKey: params.operatorKey,
        operatorName,
        machineBalance,
        cashBalance,
        profit,
        finalBalance,
        notes: (params.notes !== undefined ? params.notes : prev.notes || '').trim() || undefined,
        updatedById: params.actor.id,
        updatedByUsername: actorUsername,
        updatedByName: params.actor.name,
        updatedAt: now,
        isEdited: true,
        editCount: (Number(prev.editCount) || 0) + 1,
        lastEditReason: cleanReason,
      };

      tx.set(entryRef, updatedEntry);

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'TX_EDITED',
        targetId: entryId,
        monthKey,
        performedById: params.actor.id,
        performedByUsername: actorUsername,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        reason: cleanReason,
        before: {
          date: prev.date,
          operatorKey: params.operatorKey,
          operatorName,
          machineBalance: prev.machineBalance,
          cashBalance: prev.cashBalance,
          profit: prev.profit,
          finalBalance: prev.finalBalance,
        },
        after: {
          date: updatedEntry.date,
          operatorKey: params.operatorKey,
          operatorName,
          machineBalance: updatedEntry.machineBalance,
          cashBalance: updatedEntry.cashBalance,
          profit: updatedEntry.profit,
          finalBalance: updatedEntry.finalBalance,
        },
        summary: `Edited ${operatorName} (${params.date}) by ${params.actor.name} (@${actorUsername}): Machine ${formatAmountPlain(prev.machineBalance)} -> ${formatAmountPlain(machineBalance)}, Cash ${formatAmountPlain(prev.cashBalance)} -> ${formatAmountPlain(cashBalance)}, Profit ${formatAmountPlain(prev.profit)} -> ${formatAmountPlain(profit)}, Final ${formatAmountPlain(prev.finalBalance)} -> ${formatAmountPlain(finalBalance)}.`,
        timestamp: now,
      };
      tx.set(auditRef, audit);
      return updatedEntry;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, params.mode === 'NEW' ? OperationType.CREATE : OperationType.UPDATE, `recharge_register_entries/${entryId}`);
  }
}

/**
 * Step 1 of Month Closing Flow (Default + Admin-Added Dynamic Operator Lines):
 * Locks the month in Firestore and prepares the Monthly Recharge Invoice (`transferStatus: 'PENDING_INVOICE'`)
 * with full per-line operator breakdown + original-date daily breakdown.
 */
export async function closeRechargeRegisterMonth(params: {
  branchId: string;
  monthKey: string;
  entries: RechargeRegisterEntry[];
  lines?: RechargeRegisterLineConfig[];
  closedByUser: EmployeeUser;
  closedByRole: 'Admin' | 'Salesman';
}): Promise<RechargeMonthClosing> {
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Select a specific branch to close a Recharge month.');
  }
  if (isReadOnlySupervisor(params.closedByUser.role)) {
    throw new Error('Read-Only Supervisor cannot close a Recharge month.');
  }
  await ensureCloudSession();
  const now = getQatarNowIso();
  const closingDate = getQatarTodayYmd();
  const meta = resolveBranchMeta(params.branchId);
  const actorUsername = params.closedByUser.username || params.closedByUser.email || params.closedByUser.id;
  const closingId = makeMonthClosingId(params.branchId, params.monthKey);
  const closingRef = doc(db, 'recharge_month_closings', closingId);
  const auditId = makeAuditLogId('MONTH_CLOSED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  const monthEntries = [...(params.entries || [])]
    .filter((e) => e.branchId === params.branchId && e.monthKey === params.monthKey)
    .sort((a, b) => {
      const d = a.date.localeCompare(b.date);
      if (d !== 0) return d;
      const r = getOperatorSortRank(a.operatorKey) - getOperatorSortRank(b.operatorKey);
      if (r !== 0) return r;
      return a.operatorKey.localeCompare(b.operatorKey);
    });

  const effectiveLines = buildEffectiveBranchRegisterLines(
    params.branchId,
    params.lines || [],
    monthEntries
  );

  // 1. Build per-line operator summaries (Ooredoo, Vodafone, Paythem + any Admin-added dynamic lines)
  const operatorSummaries: RechargeMonthClosingOperatorSummary[] = effectiveLines.map((line) => {
    const opEntries = monthEntries.filter((e) => e.operatorKey === line.operatorKey);
    const first = opEntries[0] || null;
    const last = opEntries[opEntries.length - 1] || null;
    const opening = first ? round2(first.prevMachineBalance + first.prevCashBalance) : 0;
    const latestMachine = last ? round2(last.machineBalance) : 0;
    const latestCash = last ? round2(last.cashBalance) : 0;
    const totalProfit = round2(opEntries.reduce((s, e) => s + (Number(e.profit) || 0), 0));
    const latestFinal = last ? round2(last.machineBalance + last.cashBalance) : 0;

    return {
      operatorId: line.operatorKey,
      operatorName: line.label,
      openingBalance: opening,
      moneyAdded: latestMachine, // Ending Machine Balance
      totalRecharge: latestCash, // Ending Cash Balance
      totalCollected: latestCash,
      cashCollected: latestCash,
      totalProfit,
      closingBalance: latestFinal, // Ending Final Balance (Machine + Cash)
      transactionCount: opEntries.length,
    };
  });

  // 2. Build original-date daily breakdown preserving exact dates & per-line profits
  const lineParentMap = new Map<string, RechargeRegisterParentOperator>();
  effectiveLines.forEach((l) => lineParentMap.set(l.operatorKey, l.parentOperator));

  const dayMap = new Map<
    string,
    {
      ooredooProfit: number;
      vodafoneProfit: number;
      paythemProfit: number;
      operatorProfits: Record<string, number>;
      totalProfit: number;
      machineSum: number;
      cashSum: number;
      finalSum: number;
      count: number;
    }
  >();

  monthEntries.forEach((entry) => {
    const cur = dayMap.get(entry.date) || {
      ooredooProfit: 0,
      vodafoneProfit: 0,
      paythemProfit: 0,
      operatorProfits: {},
      totalProfit: 0,
      machineSum: 0,
      cashSum: 0,
      finalSum: 0,
      count: 0,
    };
    const p = round2(entry.profit);
    cur.operatorProfits[entry.operatorKey] = round2((cur.operatorProfits[entry.operatorKey] || 0) + p);

    const parent = lineParentMap.get(entry.operatorKey) || inferParentOperatorFromKey(entry.operatorKey);
    if (parent === 'ooredoo') cur.ooredooProfit = round2(cur.ooredooProfit + p);
    else if (parent === 'vodafone') cur.vodafoneProfit = round2(cur.vodafoneProfit + p);
    else if (parent === 'paythem') cur.paythemProfit = round2(cur.paythemProfit + p);

    cur.totalProfit = round2(cur.totalProfit + p);
    cur.machineSum = round2(cur.machineSum + round2(entry.machineBalance));
    cur.cashSum = round2(cur.cashSum + round2(entry.cashBalance));
    cur.finalSum = round2(cur.finalSum + round2(entry.machineBalance + entry.cashBalance));
    cur.count += 1;
    dayMap.set(entry.date, cur);
  });

  const dailyBreakdown: RechargeDailyProfitTransferItem[] = Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({
      date,
      totalRechargeSales: agg.finalSum,
      totalRechargeProfit: agg.totalProfit,
      transactionCount: agg.count,
      cashbookEntryId: makeDailyProfitCashbookId(params.branchId, params.monthKey, date),
      machineBalance: agg.machineSum,
      cashBalance: agg.cashSum,
      finalBalance: agg.finalSum,
      ooredooProfit: agg.ooredooProfit,
      vodafoneProfit: agg.vodafoneProfit,
      paythemProfit: agg.paythemProfit,
      operatorProfits: agg.operatorProfits,
    }));

  const totalOpeningBalance = round2(operatorSummaries.reduce((s, o) => s + o.openingBalance, 0));
  const totalEndingMachine = round2(operatorSummaries.reduce((s, o) => s + o.moneyAdded, 0));
  const totalEndingCash = round2(operatorSummaries.reduce((s, o) => s + o.totalRecharge, 0));
  const totalMonthlyProfit = round2(operatorSummaries.reduce((s, o) => s + o.totalProfit, 0));
  const totalEndingFinal = round2(operatorSummaries.reduce((s, o) => s + o.closingBalance, 0));

  const baseInvoiceNumber = `RCH-INV-${meta.branchCode}-${params.monthKey.replace('-', '')}`;
  const dailyPostId = buildSafeDocId(`recharge_post_${params.branchId}_${params.monthKey}`);
  const cashPostId =
    dailyBreakdown[0]?.cashbookEntryId || buildSafeDocId(`recharge_cash_${params.branchId}_${params.monthKey}`);

  try {
    return await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(closingRef);
      if (existingSnap.exists() && existingSnap.data()?.isLocked === true) {
        throw new Error(`Month ${formatMonthLabel(params.monthKey)} is already closed and locked.`);
      }
      const prevClosing = existingSnap.exists() ? (existingSnap.data() as RechargeMonthClosing) : null;
      const priorHistory: RechargeMonthClosingHistoryEntry[] = Array.isArray(prevClosing?.invoiceHistory)
        ? [...prevClosing.invoiceHistory]
        : [];
      const revisionCount = priorHistory.length;
      const invoiceNumber = revisionCount > 0 ? `${baseInvoiceNumber}-R${revisionCount + 1}` : baseInvoiceNumber;

      const closingRecord: RechargeMonthClosing = {
        id: closingId,
        branchId: params.branchId,
        branchName: meta.branchName,
        monthKey: params.monthKey,
        invoiceNumber,
        status: 'CLOSED',
        isLocked: true,
        closedByUserId: params.closedByUser.id,
        closedByUserName: params.closedByUser.name,
        closedByRole: params.closedByRole,
        closedAt: now,
        closingDate,
        operatorSummaries,
        totalOpeningBalance,
        totalMoneyAdded: totalEndingMachine,
        totalRechargeSales: totalEndingCash,
        totalCollected: totalEndingCash,
        totalMonthlyProfit,
        totalClosingBalance: totalEndingFinal,
        totalTransactions: monthEntries.length,
        dailyPostId,
        cashPostId,
        postedToDailySales: false,
        postedToDailyCash: false,
        dailyBreakdown,
        postedDailyEntryIds: [],
        transferStatus: 'PENDING_INVOICE',
        invoiceHistory: priorHistory,
        updatedAt: now,
      };

      const opSummaryText = operatorSummaries
        .map((s) => `${s.operatorName}: ${formatAmountPlain(s.totalProfit)}`)
        .join(', ');

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'MONTH_CLOSED',
        targetId: closingId,
        monthKey: params.monthKey,
        performedById: params.closedByUser.id,
        performedByUsername: actorUsername,
        performedByName: params.closedByUser.name,
        performedByRole: params.closedByRole,
        after: {
          invoiceNumber,
          totalMonthlyProfit,
          operatorLinesCount: operatorSummaries.length,
          savedDaysCount: dailyBreakdown.length,
          transferStatus: 'PENDING_INVOICE',
        },
        summary: `Closed Recharge Month ${formatMonthLabel(params.monthKey)} (${invoiceNumber}) by ${params.closedByUser.name} (@${actorUsername}). Profit: ${formatQar(totalMonthlyProfit)} (${opSummaryText}) across ${dailyBreakdown.length} date(s).`.slice(0, 990),
        timestamp: now,
      };

      tx.set(closingRef, closingRecord);
      tx.set(auditRef, audit);
      return closingRecord;
    });
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `recharge_month_closings/${closingId}`);
  }
}

/**
 * Step 2 of Month Closing Flow (Save Bill on Auto-Opened Invoice Screen -> Cash Closing):
 * Atomically creates deterministic Cashbook entries preserving each original transaction date,
 * keeps Recharge Profit strictly separate (`category: 'recharge_daily_profit'`), and prevents
 * duplicate posting both in app logic and Firestore Security Rules.
 */
export async function postRechargeMonthInvoiceToCashClosing(params: {
  branchId: string;
  monthKey: string;
  invoiceNotes?: string;
  actor: EmployeeUser;
}): Promise<RechargeMonthClosing> {
  if (!params.branchId || params.branchId === 'ALL') {
    throw new Error('Invalid branch for invoice posting.');
  }
  if (isReadOnlySupervisor(params.actor.role)) {
    throw new Error('Read-Only Supervisor cannot save or post Recharge invoices.');
  }

  await ensureCloudSession();
  const now = getQatarNowIso();
  const meta = resolveBranchMeta(params.branchId);
  const actorUsername = params.actor.username || params.actor.email || params.actor.id;
  const closingId = makeMonthClosingId(params.branchId, params.monthKey);
  const closingRef = doc(db, 'recharge_month_closings', closingId);
  const auditId = makeAuditLogId('MONTH_INVOICE_POSTED');
  const auditRef = doc(db, 'recharge_audit_logs', auditId);

  try {
    const { updatedClosing, syncedCashEntries } = await runTransaction(db, async (tx) => {
      const closingSnap = await tx.get(closingRef);
      if (!closingSnap.exists()) {
        throw new Error(`Month closing record not found for ${formatMonthLabel(params.monthKey)}.`);
      }
      const closing = closingSnap.data() as RechargeMonthClosing;
      if (closing.branchId !== params.branchId) {
        throw new Error('Branch isolation violation: invoice belongs to another branch.');
      }
      if (!closing.isLocked || closing.status !== 'CLOSED') {
        throw new Error(`Month ${formatMonthLabel(params.monthKey)} must be closed before saving the invoice bill.`);
      }
      if (closing.postedToDailyCash === true || closing.transferStatus === 'TRANSFERRED') {
        throw new Error(`Invoice ${closing.invoiceNumber} has already been saved and posted to Cash Closing (duplicate posting blocked).`);
      }

      const breakdown = Array.isArray(closing.dailyBreakdown) ? closing.dailyBreakdown : [];
      const postedDailyEntryIds: string[] = [];
      const syncedCashEntries: CashbookEntry[] = [];
      const cleanNotes = (params.invoiceNotes || '').trim();

      const dayRefs = breakdown.map((d) => doc(db, 'cashbook', d.cashbookEntryId));
      await Promise.all(dayRefs.map((ref) => tx.get(ref)));

      const summaryLabels = new Map<string, string>();
      (closing.operatorSummaries || []).forEach((s) => {
        summaryLabels.set(s.operatorId, s.operatorName);
      });

      // Consolidated single Daily Cash entry on Closing Date (never added during daily recharge entries;
      // added ONCE on Monthly Closing Confirm with deterministic ID for strict duplicate protection).
      const totalProfitAmount = round2(Number(closing.totalMonthlyProfit) || 0);
      const closingCashId = buildSafeDocId(`recharge_profit_cash_${params.branchId}_${params.monthKey}`);
      const closingCashRef = doc(db, 'cashbook', closingCashId);
      const existingCashSnap = await tx.get(closingCashRef);
      if (existingCashSnap.exists() && existingCashSnap.data()?.isDeleted !== true) {
        throw new Error(`Daily Cash profit entry for ${closing.invoiceNumber} already exists (duplicate posting blocked).`);
      }

      const opBreakdownText = (closing.operatorSummaries || [])
        .filter((s) => round2(Number(s.totalProfit) || 0) !== 0)
        .map((s) => `${s.operatorName} Profit: ${formatAmountPlain(s.totalProfit)}`)
        .join(', ');

      const closingCashEntry: CashbookEntry = {
        id: closingCashId,
        branchId: params.branchId,
        voucherNumber: closing.invoiceNumber,
        type: 'cash_in',
        category: 'recharge_monthly_closing',
        amount: totalProfitAmount,
        paymentMethod: 'cash',
        currency: 'QAR',
        baseAmountQar: totalProfitAmount,
        referenceId: closingId,
        referenceType: 'direct',
        partyName: `Recharge Monthly Profit — ${formatMonthLabel(params.monthKey)}`,
        description: `Recharge Monthly Profit ${closing.invoiceNumber} (${closing.closingDate}) | ${opBreakdownText || 'Monthly Profit'} | Total Profit: ${formatQar(totalProfitAmount)}${cleanNotes ? ` | Note: ${cleanNotes}` : ''} | Saved by ${params.actor.name}`,
        approvedBy: params.actor.name,
        date: closing.closingDate,
        isDeleted: false,
        branchShopName: meta.branchShopName,
        branchName: meta.branchName,
        branchPhone: meta.branchPhone,
        employeeId: params.actor.id,
        employeeName: params.actor.name,
        rechargeMonthKey: params.monthKey,
        rechargeSalesTotal: round2(closing.totalRechargeSales || 0),
        rechargeProfitTotal: totalProfitAmount,
        rechargeInvoiceNumber: closing.invoiceNumber,
        createdBy: params.actor.name,
        createdAt: now,
      };
      tx.set(closingCashRef, closingCashEntry);
      postedDailyEntryIds.push(closingCashId);
      syncedCashEntries.push(closingCashEntry);

      const updatedClosing: RechargeMonthClosing = {
        ...closing,
        postedToDailySales: true,
        postedToDailyCash: true,
        postedDailyEntryIds,
        transferStatus: 'TRANSFERRED',
        invoiceSavedAt: now,
        invoiceSavedByUserId: params.actor.id,
        invoiceSavedByUserName: params.actor.name,
        invoiceNotes: cleanNotes || undefined,
        updatedAt: now,
      };

      const audit: RechargeAuditLog = {
        id: auditId,
        branchId: params.branchId,
        actionType: 'MONTH_INVOICE_POSTED',
        targetId: closingId,
        monthKey: params.monthKey,
        performedById: params.actor.id,
        performedByUsername: actorUsername,
        performedByName: params.actor.name,
        performedByRole: params.actor.role,
        after: {
          invoiceNumber: closing.invoiceNumber,
          totalMonthlyProfit: closing.totalMonthlyProfit,
          postedDatesCount: postedDailyEntryIds.length,
          transferStatus: 'TRANSFERRED',
        },
        summary: `Saved Recharge Monthly Invoice ${closing.invoiceNumber} by ${params.actor.name} (@${actorUsername}) and posted ${formatQar(closing.totalMonthlyProfit)} to Daily Cash on ${closing.closingDate}.`,
        timestamp: now,
      };

      tx.set(closingRef, updatedClosing);
      tx.set(auditRef, audit);
      return { updatedClosing, syncedCashEntries };
    });

    syncedCashEntries.forEach((entry) => syncCashbookEntryInStore(entry));
    syncRechargeMonthlyProfitToErp(updatedClosing, params.actor);
    return updatedClosing;
  } catch (err) {
    if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `recharge_month_closings/${closingId}`);
  }
}

/**
 * Ensures a dynamic Non-Stock Profit Item (e.g., "Vodafone Profit", "Ooredoo Profit",
 * or any newly added Recharge Type's "<Operator Name> Profit") exists in Item Master
 * (`erpStore.accessories`) with `noStockServiceWork: true` and `stock: 0`.
 * Never deducts stock quantity.
 */
export function ensureRechargeProfitNonStockItem(
  branchId: string,
  operatorId: string,
  operatorName: string
): AccessoryItem {
  const canonBranch = erpStore.resolveCanonicalBranchId(branchId);
  const cleanOp = String(operatorName || operatorId || 'Recharge').trim();
  const itemName = /profit$/i.test(cleanOp) ? cleanOp : `${cleanOp} Profit`;
  const normalizedTarget = itemName.toLowerCase().replace(/\s+/g, ' ').trim();
  const deterministicId = buildSafeDocId(`rch_profit_item_${canonBranch}_${operatorId || normalizedTarget}`);

  const existing = erpStore.accessories.find(
    (a) =>
      !a.isDeleted &&
      erpStore.isSameBranch(a.branchId, canonBranch) &&
      (a.id === deterministicId ||
        (Boolean(a.noStockServiceWork) &&
          String(a.nameEn || '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim() === normalizedTarget))
  );
  if (existing) {
    if (!existing.noStockServiceWork) {
      existing.noStockServiceWork = true;
      existing.stock = 0;
    }
    return existing;
  }

  const now = getQatarNowIso();
  const codeTag = `RCH-PRF-${String(operatorId || cleanOp).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8)}`;
  const created: AccessoryItem = {
    id: deterministicId,
    branchId: canonBranch,
    sku: codeTag,
    barcode: codeTag,
    nameEn: itemName,
    brand: cleanOp,
    category: 'Recharge Profit',
    purchasePrice: 0,
    sellingPrice: 0,
    stock: 0,
    minStockAlert: 0,
    noStockServiceWork: true,
    createdAt: now,
  };
  erpStore.accessories.push(created);
  return created;
}

/**
 * Synchronizes a confirmed Monthly Recharge Closing into Main ERP:
 * 1. Dynamically ensures Non-Stock Profit Items (`<Operator> Profit`, zero stock deduction) in Item Master.
 * 2. Creates ONE deterministic Automatic Profit Invoice in `erpStore.sales` with a separate line item
 *    per Recharge Type (duplicate-protected: calling twice for the same month never creates 2 invoices).
 * 3. Ensures ONE deterministic Daily Cash entry (`category: 'recharge_monthly_closing'`) on Closing Date
 *    for the combined monthly profit (duplicate-protected: never added twice, zero double-counting).
 */
export function syncRechargeMonthlyProfitToErp(
  closing: RechargeMonthClosing,
  actor: Pick<EmployeeUser, 'id' | 'name' | 'role'>
): {
  invoice: SalesInvoice;
  nonStockItems: AccessoryItem[];
  cashEntry: CashbookEntry;
  duplicateInvoicePrevented: boolean;
  duplicateCashPrevented: boolean;
} {
  const canonBranch = erpStore.resolveCanonicalBranchId(closing.branchId);
  const meta = resolveBranchMeta(canonBranch);
  const now = getQatarNowIso();
  const invoiceId = buildSafeDocId(`recharge_profit_inv_${canonBranch}_${closing.monthKey}`);
  const cashId = buildSafeDocId(`recharge_profit_cash_${canonBranch}_${closing.monthKey}`);

  const nonStockItems: AccessoryItem[] = [];
  const lineItems: LineItem[] = [];

  (closing.operatorSummaries || []).forEach((op) => {
    const profit = round2(Number(op.totalProfit) || 0);
    const nonStockItem = ensureRechargeProfitNonStockItem(canonBranch, op.operatorId, op.operatorName);
    nonStockItems.push(nonStockItem);
    if (profit !== 0) {
      lineItems.push({
        itemId: nonStockItem.id,
        itemType: 'accessory',
        category: 'service',
        nameEn: nonStockItem.nameEn,
        barcode: nonStockItem.barcode,
        quantity: 1,
        unitPrice: profit,
        purchaseCost: 0,
        discount: 0,
        total: profit,
        isNoStockService: true,
      });
    }
  });

  const totalProfit = round2(
    lineItems.length > 0
      ? lineItems.reduce((sum, li) => sum + li.total, 0)
      : Number(closing.totalMonthlyProfit) || 0
  );

  // Strict Duplicate Protection for Automatic Profit Invoice
  const existingInv = erpStore.sales.find(
    (s) =>
      s.status !== 'cancelled' &&
      (s.id === invoiceId ||
        (erpStore.isSameBranch(s.branchId, canonBranch) &&
          s.invoiceNumber === closing.invoiceNumber))
  );
  let duplicateInvoicePrevented = false;
  let invoice: SalesInvoice;
  if (existingInv) {
    duplicateInvoicePrevented = true;
    invoice = existingInv;
  } else {
    invoice = {
      id: invoiceId,
      invoiceNumber: closing.invoiceNumber,
      type: 'service',
      branchId: canonBranch,
      customerId: 'walkin',
      customerName: `Recharge Monthly Profit (${formatMonthLabel(closing.monthKey)})`,
      items: lineItems,
      subtotal: totalProfit,
      discount: 0,
      tax: 0,
      grandTotal: totalProfit,
      paidAmount: totalProfit,
      balance: 0,
      paymentMethod: 'cash',
      currency: 'QAR',
      saleDate: closing.closingDate,
      isFinalized: true,
      employeeName: actor.name,
      createdBy: actor.name,
      createdAt: now,
      status: 'posted',
      notes: `Automatic Recharge Monthly Profit Invoice (${formatMonthLabel(closing.monthKey)}) — Non-Stock Items (Zero Stock Deduction).`,
      branchShopName: meta.branchShopName,
      branchName: meta.branchName,
      branchPhone: meta.branchPhone,
      isRechargeMonthlyProfitInvoice: true,
    } as SalesInvoice & { isRechargeMonthlyProfitInvoice: boolean };
    erpStore.sales.unshift(invoice);
  }

  // Strict Duplicate Protection for Daily Cash Monthly Profit Entry
  const existingCash = erpStore.cashbook.find(
    (c) =>
      !c.isDeleted &&
      (c.id === cashId ||
        (erpStore.isSameBranch(c.branchId, canonBranch) &&
          c.category === 'recharge_monthly_closing' &&
          c.rechargeMonthKey === closing.monthKey))
  );
  let duplicateCashPrevented = false;
  let cashEntry: CashbookEntry;
  if (existingCash) {
    duplicateCashPrevented = true;
    cashEntry = existingCash;
  } else {
    const opSummaryText = lineItems.map((li) => `${li.nameEn}: ${formatAmountPlain(li.total)}`).join(', ');
    cashEntry = {
      id: cashId,
      branchId: canonBranch,
      voucherNumber: closing.invoiceNumber,
      type: 'cash_in',
      category: 'recharge_monthly_closing',
      amount: totalProfit,
      paymentMethod: 'cash',
      currency: 'QAR',
      baseAmountQar: totalProfit,
      referenceId: closing.id,
      referenceType: 'direct',
      partyName: `Recharge Monthly Profit — ${formatMonthLabel(closing.monthKey)}`,
      description: `Recharge Monthly Profit ${closing.invoiceNumber} (${closing.closingDate}) | ${opSummaryText || 'Monthly Profit'} | Total: ${formatQar(totalProfit)}`,
      approvedBy: actor.name,
      date: closing.closingDate,
      isDeleted: false,
      branchShopName: meta.branchShopName,
      branchName: meta.branchName,
      branchPhone: meta.branchPhone,
      employeeId: actor.id,
      employeeName: actor.name,
      rechargeMonthKey: closing.monthKey,
      rechargeSalesTotal: round2(closing.totalRechargeSales || 0),
      rechargeProfitTotal: totalProfit,
      rechargeInvoiceNumber: closing.invoiceNumber,
      createdBy: actor.name,
      createdAt: now,
    };
    syncCashbookEntryInStore(cashEntry);
  }

  return {
    invoice,
    nonStockItems,
    cashEntry,
    duplicateInvoicePrevented,
    duplicateCashPrevented,
  };
}

/**
 * Reverses/voids the automatic Monthly Recharge Profit Invoice and Daily Cash entry
 * when an Admin unlocks a closed month with Admin Password.
 */
export function voidRechargeMonthlyProfitInErp(
  branchId: string,
  monthKey: string,
  reason: string
): void {
  const canonBranch = erpStore.resolveCanonicalBranchId(branchId);
  const invoiceId = buildSafeDocId(`recharge_profit_inv_${canonBranch}_${monthKey}`);
  const cashId = buildSafeDocId(`recharge_profit_cash_${canonBranch}_${monthKey}`);

  const inv = erpStore.sales.find((s) => s.id === invoiceId);
  if (inv) {
    inv.status = 'cancelled';
    inv.notes = `${inv.notes || ''} [Voided on Admin Unlock: ${reason}]`.trim();
  }
  const cb = erpStore.cashbook.find((c) => c.id === cashId);
  if (cb) {
    cb.isDeleted = true;
    cb.deleteReason = reason;
  }
}

