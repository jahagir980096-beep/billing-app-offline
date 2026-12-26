import type {
  AccessoryItem,
  Branch,
  BranchAccessMode,
  BranchCashCollection,
  DailyCashRecord,
  DailyCashVoucher,
  DriverCollectionTask,
  EmployeeUser,
  MobileDevice,
  RecordEditHistoryEntry,
  SalesInvoice,
  ShopSettings,
  StockCheckSession,
  StoreAccount,
  StorePaymentEntry,
  StorePurchaseBill,
  SupervisorCashReceiveEntry,
  UserRole,
  WatchItem,
} from '../types/erp';
import { autoTranslateText } from './autoTranslate';

export interface ResolvedBranchScope {
  mode: BranchAccessMode;
  isAdmin: boolean;
  allowedBranchIds: string[];
  canSelectAll: boolean;
  canSelectMultiple: boolean;
  defaultBranchId: string;
}

export function isPortalAdminRole(role?: UserRole | string): boolean {
  return role === 'super_admin' || role === 'owner' || role === 'branch_admin';
}

/**
 * Resolves Admin-configured 3-mode Branch Access Permission ('single' | 'multiple' | 'all')
 * for Admin, Supervisor, Driver, and regular Branch Staff.
 * Strictly enforces that unauthorized branches are NEVER included.
 */
export function resolveUserBranchScope(
  user: EmployeeUser | null | undefined,
  branches: Branch[],
): ResolvedBranchScope {
  const activeBranches = branches.filter((b) => !b.isDeleted && b.isActive !== false);
  const activeIds = activeBranches.map((b) => b.id);

  if (!user) {
    return {
      mode: 'single',
      isAdmin: false,
      allowedBranchIds: [],
      canSelectAll: false,
      canSelectMultiple: false,
      defaultBranchId: '',
    };
  }

  if (isPortalAdminRole(user.role)) {
    return {
      mode: 'all',
      isAdmin: true,
      allowedBranchIds: activeIds,
      canSelectAll: true,
      canSelectMultiple: true,
      defaultBranchId: 'ALL',
    };
  }

  const normalizedAuthorized = Array.from(
    new Set(
      [
        ...(Array.isArray(user.authorizedBranchIds) ? user.authorizedBranchIds : []),
        ...(user.branchId && user.branchId !== 'ALL' ? [user.branchId] : []),
      ].filter((id) => id && id !== 'ALL' && (activeIds.length === 0 || activeIds.includes(id))),
    ),
  );

  if (user.role === 'supervisor') {
    const explicitMode = user.branchAccessMode;
    const isAll =
      explicitMode === 'all' ||
      user.branchId === 'ALL' ||
      (explicitMode !== 'single' && explicitMode !== 'multiple' && Boolean(user.supervisorPermissions?.viewAllBranches));

    if (isAll) {
      return {
        mode: 'all',
        isAdmin: false,
        allowedBranchIds: activeIds,
        canSelectAll: true,
        canSelectMultiple: true,
        defaultBranchId: 'ALL',
      };
    }

    const isMultiple = explicitMode === 'multiple' || normalizedAuthorized.length > 1;
    if (isMultiple && normalizedAuthorized.length > 0) {
      return {
        mode: 'multiple',
        isAdmin: false,
        allowedBranchIds: normalizedAuthorized,
        canSelectAll: true, // "All Authorized Branches" combined view
        canSelectMultiple: true,
        defaultBranchId: normalizedAuthorized.length > 1 ? 'ALL' : normalizedAuthorized[0],
      };
    }

    const singleId = normalizedAuthorized[0] || (user.branchId && user.branchId !== 'ALL' ? user.branchId : '');
    return {
      mode: 'single',
      isAdmin: false,
      allowedBranchIds: singleId ? [singleId] : [],
      canSelectAll: false,
      canSelectMultiple: false,
      defaultBranchId: singleId,
    };
  }

  if (user.role === 'driver') {
    const explicitMode = user.branchAccessMode;
    const isAll =
      explicitMode === 'all' ||
      user.branchId === 'ALL' ||
      (explicitMode !== 'single' && explicitMode !== 'multiple' && Boolean(user.driverPermissions?.viewAllAssignedBranches));

    if (isAll) {
      return {
        mode: 'all',
        isAdmin: false,
        allowedBranchIds: activeIds,
        canSelectAll: true,
        canSelectMultiple: true,
        defaultBranchId: 'ALL',
      };
    }

    const isMultiple = explicitMode === 'multiple' || normalizedAuthorized.length > 1;
    if (isMultiple && normalizedAuthorized.length > 0) {
      return {
        mode: 'multiple',
        isAdmin: false,
        allowedBranchIds: normalizedAuthorized,
        canSelectAll: true, // "All Assigned Branches" combined view
        canSelectMultiple: true,
        defaultBranchId: normalizedAuthorized.length > 1 ? 'ALL' : normalizedAuthorized[0],
      };
    }

    const singleId = normalizedAuthorized[0] || (user.branchId && user.branchId !== 'ALL' ? user.branchId : '');
    return {
      mode: 'single',
      isAdmin: false,
      allowedBranchIds: singleId ? [singleId] : [],
      canSelectAll: false,
      canSelectMultiple: false,
      defaultBranchId: singleId,
    };
  }

  // Standard branch staff remain strictly isolated to their assigned branch
  const singleBranch = user.branchId && user.branchId !== 'ALL' ? user.branchId : normalizedAuthorized[0] || '';
  return {
    mode: 'single',
    isAdmin: false,
    allowedBranchIds: singleBranch ? [singleBranch] : [],
    canSelectAll: false,
    canSelectMultiple: false,
    defaultBranchId: singleBranch,
  };
}

export function canUserAccessBranch(
  user: EmployeeUser | null | undefined,
  branchId: string,
  branches: Branch[],
): boolean {
  if (!user) return false;
  if (isPortalAdminRole(user.role)) return true;
  const scope = resolveUserBranchScope(user, branches);
  if (branchId === 'ALL') {
    return scope.canSelectAll;
  }
  if (scope.mode === 'all') return true;
  return scope.allowedBranchIds.includes(branchId);
}

export function filterRecordsBySelectedBranches<T extends { branchId?: string }>(
  records: T[],
  selectedBranchFilter: 'ALL' | string | string[],
  allowedBranchIds: string[],
  isAllMode: boolean,
  resolveBranchId?: (bId?: string) => string,
): T[] {
  const norm = (bId?: string): string => {
    if (!bId) return resolveBranchId ? resolveBranchId(undefined) : '';
    if (bId === 'ALL') return 'ALL';
    return resolveBranchId ? resolveBranchId(bId) : bId;
  };
  const allowedSet = new Set(allowedBranchIds.map((id) => norm(id)).filter(Boolean));
  const baseScoped = isAllMode
    ? records
    : records.filter((r) => {
        if (!r.branchId && !resolveBranchId) return true;
        const nb = norm(r.branchId);
        return !nb || nb === 'ALL' || allowedSet.has(nb);
      });

  if (selectedBranchFilter === 'ALL') {
    return baseScoped;
  }
  if (Array.isArray(selectedBranchFilter)) {
    if (selectedBranchFilter.length === 0) return baseScoped;
    const picked = new Set(selectedBranchFilter.map((id) => norm(id)).filter(Boolean));
    return baseScoped.filter((r) => {
      const nb = norm(r.branchId);
      return nb === 'ALL' || (nb ? picked.has(nb) : false);
    });
  }
  const target = norm(selectedBranchFilter);
  return baseScoped.filter((r) => {
    const nb = norm(r.branchId);
    return nb === target || nb === 'ALL';
  });
}

export function roundMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function getQatarDateTimeParts(iso?: string): { date: string; time: string; displayTime: string } {
  const d = iso ? new Date(iso) : new Date();
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const qatarOffsetMs = 3 * 60 * 60 * 1000;
  const qd = new Date(validDate.getTime() + qatarOffsetMs);
  const year = qd.getUTCFullYear();
  const month = String(qd.getUTCMonth() + 1).padStart(2, '0');
  const day = String(qd.getUTCDate()).padStart(2, '0');
  const hh = qd.getUTCHours();
  const mm = String(qd.getUTCMinutes()).padStart(2, '0');
  const ss = String(qd.getUTCSeconds()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = String(hh % 12 === 0 ? 12 : hh % 12).padStart(2, '0');
  return {
    date: `${year}-${month}-${day}`,
    time: `${String(hh).padStart(2, '0')}:${mm}:${ss}`,
    displayTime: `${h12}:${mm} ${ampm}`,
  };
}

export function generateSequenceRef(prefix: string, existingRefs: Array<string | undefined>): string {
  const year = getQatarDateTimeParts().date.slice(0, 4);
  const fullPrefix = `${prefix}-${year}-`;
  let maxSeq = 0;
  for (const ref of existingRefs) {
    if (!ref || !ref.startsWith(fullPrefix)) continue;
    const parsed = parseInt(ref.slice(fullPrefix.length), 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return `${fullPrefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function isLegacyDummyReceiptBookNumber(num?: string | null): boolean {
  if (!num) return false;
  const parsed = parseInt(String(num).replace(/\D/g, ''), 10);
  return Number.isFinite(parsed) && parsed >= 14736 && parsed <= 14799;
}

export function generateNextReceiptBookNumber(existingBookNumbers: Array<string | undefined>): string {
  let maxNum = 0;
  for (const num of existingBookNumbers) {
    if (!num || isLegacyDummyReceiptBookNumber(num)) continue;
    const parsed = parseInt(num.replace(/\D/g, ''), 10);
    if (Number.isFinite(parsed) && parsed > maxNum) maxNum = parsed;
  }
  return String(maxNum + 1).padStart(4, '0');
}

export function resolveVoucherSerialNumber(
  voucher: Pick<DailyCashVoucher, 'voucherNumber' | 'receiptBookNumber'>,
): string {
  const rawBook = String(voucher.receiptBookNumber || '').trim();
  if (rawBook && !isLegacyDummyReceiptBookNumber(rawBook)) {
    const digits = rawBook.replace(/\D/g, '');
    if (digits && digits === rawBook) {
      return digits.padStart(4, '0');
    }
    return rawBook;
  }
  const vNo = String(voucher.voucherNumber || '').trim();
  const tailMatch = vNo.match(/(\d+)\s*$/);
  if (tailMatch && tailMatch[1]) {
    return tailMatch[1].padStart(4, '0');
  }
  return vNo || '0001';
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function chunkToEnglishWords(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${EN_ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    parts.push(EN_TENS[Math.floor(n / 10)]);
    if (n % 10 > 0) parts.push(EN_ONES[n % 10]);
  } else if (n > 0) {
    parts.push(EN_ONES[n]);
  }
  return parts.join(' ');
}

export function amountToEnglishWordsQar(amount: number, currencyCode: string = 'QAR'): string {
  const safe = Math.max(0, roundMoney(amount));
  const majorVal = Math.floor(safe);
  const minorVal = Math.round((safe - majorVal) * 100);

  const toWords = (num: number): string => {
    if (num === 0) return 'Zero';
    const scales = ['', 'Thousand', 'Million', 'Billion'];
    const parts: string[] = [];
    let scaleIdx = 0;
    let rem = num;
    while (rem > 0) {
      const chunk = rem % 1000;
      if (chunk > 0) {
        const label = chunkToEnglishWords(chunk);
        parts.unshift(scales[scaleIdx] ? `${label} ${scales[scaleIdx]}` : label);
      }
      rem = Math.floor(rem / 1000);
      scaleIdx += 1;
    }
    return parts.join(' ');
  };

  const code = String(currencyCode || 'QAR').toUpperCase();
  const unitMap: Record<string, { major: string; majorPlural: string; minor: string; minorPlural: string }> = {
    QAR: { major: 'Qatari Riyal', majorPlural: 'Qatari Riyals', minor: 'Dirham', minorPlural: 'Dirhams' },
    INR: { major: 'Indian Rupee', majorPlural: 'Indian Rupees', minor: 'Paisa', minorPlural: 'Paise' },
    NPR: { major: 'Nepalese Rupee', majorPlural: 'Nepalese Rupees', minor: 'Paisa', minorPlural: 'Paise' },
    USD: { major: 'US Dollar', majorPlural: 'US Dollars', minor: 'Cent', minorPlural: 'Cents' },
    AED: { major: 'UAE Dirham', majorPlural: 'UAE Dirhams', minor: 'Fils', minorPlural: 'Fils' },
    SAR: { major: 'Saudi Riyal', majorPlural: 'Saudi Riyals', minor: 'Halala', minorPlural: 'Halalas' },
  };
  const units = unitMap[code] || { major: code, majorPlural: code, minor: 'Cents', minorPlural: 'Cents' };

  const majorText = `${toWords(majorVal)} ${majorVal === 1 ? units.major : units.majorPlural}`;
  if (minorVal > 0) {
    return `${majorText} and ${toWords(minorVal)} ${minorVal === 1 ? units.minor : units.minorPlural} Only`;
  }
  return `${majorText} Only`;
}

export function splitQarRiyalsDirhams(amount: number): { riyals: string; dirhams: string } {
  const safe = Math.max(0, roundMoney(amount));
  const riyals = Math.floor(safe);
  const dirhams = Math.round((safe - riyals) * 100);
  return {
    riyals: riyals.toLocaleString('en-US'),
    dirhams: String(dirhams).padStart(2, '0'),
  };
}

export function buildEditFieldDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fieldLabels: Record<string, string>,
): RecordEditHistoryEntry['fieldChanges'] {
  const changes: RecordEditHistoryEntry['fieldChanges'] = [];
  for (const [key, label] of Object.entries(fieldLabels)) {
    const oldVal = before[key] === undefined || before[key] === null ? '' : String(before[key]);
    const newVal = after[key] === undefined || after[key] === null ? '' : String(after[key]);
    if (oldVal !== newVal) {
      changes.push({ field: label, oldValue: oldVal || '—', newValue: newVal || '—' });
    }
  }
  return changes;
}

export interface DriverCashMetrics {
  pendingCollectionAmount: number;
  pendingCollectionCount: number;
  collectedTodayAmount: number;
  collectedTodayCount: number;
  handoverPendingAmount: number;
  handoverPendingCount: number;
  handoverCompletedAmount: number;
  handoverCompletedCount: number;
  cashInHandAmount: number;
  cashInHandCount: number;
}

export function computeDriverCashMetrics(
  branchCollections: BranchCashCollection[],
  codTasks: DriverCollectionTask[],
  todayDate: string,
): DriverCashMetrics {
  const activeCollections = branchCollections.filter((c) => c.status !== 'cancelled');

  let pendingCollectionAmount = 0;
  let pendingCollectionCount = 0;
  let collectedTodayAmount = 0;
  let collectedTodayCount = 0;
  let handoverPendingAmount = 0;
  let handoverPendingCount = 0;
  let handoverCompletedAmount = 0;
  let handoverCompletedCount = 0;
  let cashInHandAmount = 0;
  let cashInHandCount = 0;

  for (const c of activeCollections) {
    // Always count any remaining uncollected branch cash (even while a prior partial batch is handover_pending)
    if (
      roundMoney(c.remainingPendingAmount) > 0.009 &&
      c.status !== 'completed'
    ) {
      pendingCollectionAmount += roundMoney(c.remainingPendingAmount);
      pendingCollectionCount += 1;
    }

    const todayPartials = (c.partialCollections || []).filter((p) =>
      getQatarDateTimeParts(p.collectedAt).date === todayDate,
    );
    if (todayPartials.length > 0) {
      collectedTodayAmount += todayPartials.reduce((sum, p) => sum + roundMoney(p.amount), 0);
      collectedTodayCount += 1;
    } else if (c.closingDate === todayDate && c.driverReceivedAmount > 0) {
      collectedTodayAmount += roundMoney(c.driverReceivedAmount);
      collectedTodayCount += 1;
    }

    if (c.status === 'partial_collected' || c.status === 'driver_received') {
      const held = roundMoney(Math.max(0, c.driverReceivedAmount - c.supervisorReceivedAmount));
      if (held > 0) {
        cashInHandAmount += held;
        cashInHandCount += 1;
      }
    }

    if (c.status === 'handover_pending') {
      const awaiting = roundMoney(Math.max(0, c.driverReceivedAmount - c.supervisorReceivedAmount));
      handoverPendingAmount += awaiting;
      handoverPendingCount += 1;
      cashInHandAmount += awaiting;
      cashInHandCount += 1;
    }

    if (c.status === 'supervisor_received' || c.status === 'completed') {
      handoverCompletedAmount += roundMoney(c.supervisorReceivedAmount);
      handoverCompletedCount += 1;
    }
  }

  for (const t of codTasks) {
    if (t.status === 'assigned') {
      pendingCollectionAmount += roundMoney(t.collectionAmount);
      pendingCollectionCount += 1;
    } else if (t.status === 'cash_collected') {
      const amt = roundMoney(t.collectedCash ?? t.collectionAmount);
      cashInHandAmount += amt;
      cashInHandCount += 1;
      if (t.collectedAt && getQatarDateTimeParts(t.collectedAt).date === todayDate) {
        collectedTodayAmount += amt;
        collectedTodayCount += 1;
      }
    } else if (t.status === 'submitted_to_supervisor') {
      const amt = roundMoney(t.collectedCash ?? t.collectionAmount);
      handoverPendingAmount += amt;
      handoverPendingCount += 1;
    } else if (t.status === 'received_confirmed' || t.status === 'challan_approved') {
      handoverCompletedAmount += roundMoney(t.physicalCashReceived ?? t.collectedCash ?? t.collectionAmount);
      handoverCompletedCount += 1;
    }
  }

  return {
    pendingCollectionAmount: roundMoney(pendingCollectionAmount),
    pendingCollectionCount,
    collectedTodayAmount: roundMoney(collectedTodayAmount),
    collectedTodayCount,
    handoverPendingAmount: roundMoney(handoverPendingAmount),
    handoverPendingCount,
    handoverCompletedAmount: roundMoney(handoverCompletedAmount),
    handoverCompletedCount,
    cashInHandAmount: roundMoney(cashInHandAmount),
    cashInHandCount,
  };
}

export interface StoreLedgerRow {
  id: string;
  date: string;
  refNumber: string;
  entryType: 'opening' | 'purchase' | 'payment' | 'reversal';
  branchName: string;
  description: string;
  purchaseDebit: number;
  paymentCredit: number;
  runningBalance: number;
  status: string;
  actorName: string;
}

export interface StoreLedgerSummary {
  storeAccountId: string;
  storeName: string;
  openingBalance: number;
  totalPurchaseBills: number;
  totalActualStorePayments: number;
  remainingPayable: number;
  rows: StoreLedgerRow[];
}

/**
 * Dedicated Store Account Ledger:
 * Remaining Payable = Opening Balance + Active Purchase Bills - Actual Store Payments.
 * STRICT RULE: Driver Cash Collection and Supervisor Cash Receiving are NEVER automatically
 * deducted from Store Payable!
 */
export function computeStoreLedger(
  storeAccount: StoreAccount,
  purchaseBills: StorePurchaseBill[],
  storePayments: StorePaymentEntry[],
): StoreLedgerSummary {
  const billsForStore = purchaseBills.filter((b) => b.storeAccountId === storeAccount.id);
  const paymentsForStore = storePayments.filter((p) => p.storeAccountId === storeAccount.id);

  type RawEvent = {
    id: string;
    date: string;
    sortKey: string;
    refNumber: string;
    entryType: 'purchase' | 'payment' | 'reversal';
    branchName: string;
    description: string;
    purchaseDebit: number;
    paymentCredit: number;
    status: string;
    actorName: string;
  };

  const events: RawEvent[] = [];

  const linkedPaymentBillIds = new Set(
    paymentsForStore
      .filter((p) => p.status !== 'cancelled' && p.linkedPurchaseBillId)
      .map((p) => p.linkedPurchaseBillId as string),
  );

  for (const bill of billsForStore) {
    const active = bill.status !== 'cancelled';
    events.push({
      id: bill.id,
      date: bill.purchaseDate,
      sortKey: `${bill.purchaseDate}_${bill.createdAt}_1`,
      refNumber: bill.invoiceNumber || bill.billRefNumber,
      entryType: bill.isReversal ? 'reversal' : 'purchase',
      branchName: bill.branchName || 'Main Store',
      description: `Purchase Bill ${bill.invoiceNumber} (${bill.totalQuantity} qty)${!active ? ' [CANCELLED]' : ''}`,
      purchaseDebit: active ? roundMoney(bill.billAmount) : 0,
      paymentCredit: 0,
      status: bill.status,
      actorName: bill.createdByName,
    });
    // Credit any upfront paidAmount recorded on the active bill unless already represented by a linked StorePaymentEntry (zero double-counting)
    const upfrontPaid = active ? roundMoney(bill.paidAmount || 0) : 0;
    if (upfrontPaid > 0.009 && !linkedPaymentBillIds.has(bill.id)) {
      events.push({
        id: `${bill.id}_initpay`,
        date: bill.purchaseDate,
        sortKey: `${bill.purchaseDate}_${bill.createdAt}_2`,
        refNumber: bill.invoiceNumber || bill.billRefNumber,
        entryType: 'payment',
        branchName: bill.branchName || 'Main Store',
        description: `Initial Bill Payment (${bill.invoiceNumber})`,
        purchaseDebit: 0,
        paymentCredit: upfrontPaid,
        status: 'completed',
        actorName: bill.createdByName,
      });
    }
  }

  for (const pay of paymentsForStore) {
    const active = pay.status !== 'cancelled';
    events.push({
      id: pay.id,
      date: pay.paymentDate,
      sortKey: `${pay.paymentDate}_${pay.createdAt}_3`,
      refNumber: pay.receiptNumber || pay.paymentNumber,
      entryType: pay.isReversal ? 'reversal' : 'payment',
      branchName: pay.branchName || 'Main Store',
      description: `Store Payment (${pay.paymentMethod.toUpperCase()})${pay.referenceNumber ? ` Ref: ${pay.referenceNumber}` : ''}${!active ? ' [CANCELLED]' : ''}`,
      purchaseDebit: 0,
      paymentCredit: active ? roundMoney(pay.amount) : 0,
      status: pay.status,
      actorName: pay.createdByName,
    });
  }

  events.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  let running = roundMoney(storeAccount.openingBalance || 0);
  let totalPurchaseBills = 0;
  let totalActualStorePayments = 0;

  const rows: StoreLedgerRow[] = [
    {
      id: `opening_${storeAccount.id}`,
      date: storeAccount.createdAt.slice(0, 10),
      refNumber: 'OPENING',
      entryType: 'opening',
      branchName: storeAccount.branchName || 'All Branches',
      description: 'Opening Store Balance',
      purchaseDebit: running > 0 ? running : 0,
      paymentCredit: running < 0 ? Math.abs(running) : 0,
      runningBalance: running,
      status: 'active',
      actorName: storeAccount.createdBy || 'System',
    },
  ];

  for (const ev of events) {
    totalPurchaseBills = roundMoney(totalPurchaseBills + ev.purchaseDebit);
    totalActualStorePayments = roundMoney(totalActualStorePayments + ev.paymentCredit);
    running = roundMoney(running + ev.purchaseDebit - ev.paymentCredit);
    rows.push({
      id: ev.id,
      date: ev.date,
      refNumber: ev.refNumber,
      entryType: ev.entryType,
      branchName: ev.branchName,
      description: ev.description,
      purchaseDebit: ev.purchaseDebit,
      paymentCredit: ev.paymentCredit,
      runningBalance: running,
      status: ev.status,
      actorName: ev.actorName,
    });
  }

  return {
    storeAccountId: storeAccount.id,
    storeName: storeAccount.storeName,
    openingBalance: roundMoney(storeAccount.openingBalance || 0),
    totalPurchaseBills,
    totalActualStorePayments,
    remainingPayable: running,
    rows,
  };
}

export interface StoreSettlementPreview {
  openingBalance: number;
  previousOutstanding: number;
  periodCashCollection: number;
  supervisorReceivedCash: number;
  actualStorePayments: number;
  periodPurchaseBills: number;
  currentOutstanding: number;
  receiptDifference: number;
  hasDiscrepancy: boolean;
  voucherNumbers: string[];
  vouchersInPeriod: DailyCashVoucher[];
  paymentsInPeriod: StorePaymentEntry[];
  billsInPeriod: StorePurchaseBill[];
}

/**
 * Computes Weekly or Monthly Store Settlement with strict separation between
 * Driver Collection / Supervisor Cash Receiving and Actual Store Payments.
 * Never auto-adjusts Store Receipt differences silently!
 */
export function computeStoreSettlementPreview(params: {
  storeAccount: StoreAccount;
  branchCollections: BranchCashCollection[];
  vouchers: DailyCashVoucher[];
  purchaseBills: StorePurchaseBill[];
  storePayments: StorePaymentEntry[];
  periodStart: string;
  periodEnd: string;
  storeReceiptAmount?: number | null;
}): StoreSettlementPreview {
  const {
    storeAccount,
    branchCollections,
    vouchers,
    purchaseBills,
    storePayments,
    periodStart,
    periodEnd,
    storeReceiptAmount,
  } = params;

  const isInRange = (d: string) => d >= periodStart && d <= periodEnd;
  const isBefore = (d: string) => d < periodStart;

  const storeBills = purchaseBills.filter((b) => b.storeAccountId === storeAccount.id && b.status !== 'cancelled');
  const storePays = storePayments.filter((p) => p.storeAccountId === storeAccount.id && p.status !== 'cancelled');
  const linkedPaymentBillIds = new Set(
    storePays.filter((p) => p.linkedPurchaseBillId).map((p) => p.linkedPurchaseBillId as string),
  );
  const billUpfrontPaid = (b: StorePurchaseBill) =>
    linkedPaymentBillIds.has(b.id) ? 0 : roundMoney(Math.max(0, b.paidAmount || 0));

  const priorBills = storeBills.filter((b) => isBefore(b.purchaseDate)).reduce((s, b) => s + roundMoney(b.billAmount), 0);
  const priorPays =
    storePays.filter((p) => isBefore(p.paymentDate)).reduce((s, p) => s + roundMoney(p.amount), 0) +
    storeBills.filter((b) => isBefore(b.purchaseDate)).reduce((s, b) => s + billUpfrontPaid(b), 0);
  const previousOutstanding = roundMoney((storeAccount.openingBalance || 0) + priorBills - priorPays);

  const billsInPeriod = storeBills.filter((b) => isInRange(b.purchaseDate));
  const paymentsInPeriod = storePays.filter((p) => isInRange(p.paymentDate));

  const periodPurchaseBills = roundMoney(billsInPeriod.reduce((s, b) => s + roundMoney(b.billAmount), 0));
  const actualStorePayments = roundMoney(
    paymentsInPeriod.reduce((s, p) => s + roundMoney(p.amount), 0) +
      billsInPeriod.reduce((s, b) => s + billUpfrontPaid(b), 0),
  );

  // Informational branch cash flow figures for reconciliation visibility
  const activeCollections = branchCollections.filter(
    (c) =>
      c.status !== 'cancelled' &&
      isInRange(c.closingDate) &&
      (storeAccount.branchId === 'ALL' || c.branchId === storeAccount.branchId),
  );
  const periodCashCollection = roundMoney(activeCollections.reduce((s, c) => s + roundMoney(c.driverReceivedAmount), 0));
  const supervisorReceivedCash = roundMoney(
    activeCollections.reduce((s, c) => s + roundMoney(c.supervisorReceivedAmount), 0),
  );

  const vouchersInPeriod = vouchers.filter(
    (v) =>
      v.approvalStatus !== 'cancelled' &&
      isInRange(v.voucherDate) &&
      (storeAccount.branchId === 'ALL' || v.branchId === storeAccount.branchId),
  );

  const currentOutstanding = roundMoney(previousOutstanding + periodPurchaseBills - actualStorePayments);

  const hasReceiptInput = storeReceiptAmount !== undefined && storeReceiptAmount !== null && !Number.isNaN(storeReceiptAmount);
  const receiptDifference = hasReceiptInput
    ? roundMoney(Number(storeReceiptAmount) - actualStorePayments)
    : 0;

  return {
    openingBalance: roundMoney(storeAccount.openingBalance || 0),
    previousOutstanding,
    periodCashCollection,
    supervisorReceivedCash,
    actualStorePayments,
    periodPurchaseBills,
    currentOutstanding,
    receiptDifference,
    hasDiscrepancy: Math.abs(receiptDifference) > 0.009,
    voucherNumbers: vouchersInPeriod.map((v) => v.voucherNumber),
    vouchersInPeriod,
    paymentsInPeriod,
    billsInPeriod,
  };
}

export interface BranchStockCheckRow {
  id: string;
  branchId: string;
  branchName: string;
  module: 'mobile' | 'watch' | 'accessory';
  productName: string;
  itemCode: string;
  barcode: string;
  category: string;
  availableStock: number;
  soldQuantity: number;
  currentStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  lastPhysicalCount: number | null;
  stockDifference: number;
  lastUpdated: string;
}

export function buildBranchStockCheckRows(params: {
  branches: Branch[];
  allowedBranchIds: string[];
  isAllMode: boolean;
  selectedBranchFilter: 'ALL' | string | string[];
  mobiles: MobileDevice[];
  watches: WatchItem[];
  accessories: AccessoryItem[];
  sales: SalesInvoice[];
  stockCheckSessions: StockCheckSession[];
  resolveBranchId?: (bId?: string) => string;
}): BranchStockCheckRow[] {
  const {
    branches,
    allowedBranchIds,
    isAllMode,
    selectedBranchFilter,
    mobiles,
    watches,
    accessories,
    sales,
    stockCheckSessions,
    resolveBranchId,
  } = params;

  const norm = (bId?: string): string => {
    if (!bId) return resolveBranchId ? resolveBranchId(undefined) : '';
    if (bId === 'ALL') return 'ALL';
    return resolveBranchId ? resolveBranchId(bId) : bId;
  };

  const activeBranches = branches.filter((b) => !b.isDeleted && b.isActive !== false);
  const effectiveBranches = activeBranches.length > 0 ? activeBranches : branches;
  const activeBranchIdSet = new Set(effectiveBranches.map((b) => norm(b.id)));
  const branchNameMap = new Map<string, string>();
  for (const b of effectiveBranches) {
    branchNameMap.set(b.id, b.shopName || b.name);
    branchNameMap.set(norm(b.id), b.shopName || b.name);
  }

  // Prevent deleted or orphan branch IDs (e.g. legacy br-main / removed dummy branches) from leaking into stock checks
  const effectiveAllowedIds =
    effectiveBranches.length > 0
      ? isAllMode
        ? Array.from(activeBranchIdSet)
        : allowedBranchIds.map((id) => norm(id)).filter((id) => activeBranchIdSet.has(id))
      : allowedBranchIds.map((id) => norm(id));
  const effectiveIsAllMode = effectiveBranches.length > 0 ? false : isAllMode;

  const scopedSales = filterRecordsBySelectedBranches(
    sales.filter((s) => s.status !== 'cancelled'),
    selectedBranchFilter,
    effectiveAllowedIds,
    effectiveIsAllMode,
    resolveBranchId,
  );

  const soldByBranchAndKey = new Map<string, number>();
  for (const sale of scopedSales) {
    const bId = norm(sale.branchId);
    for (const line of sale.items || []) {
      const qty = Number(line.quantity || 0);
      if (line.itemId) {
        const k = `${bId}::${line.itemId}`;
        soldByBranchAndKey.set(k, (soldByBranchAndKey.get(k) || 0) + qty);
      }
      if (line.barcode) {
        const kb = `${bId}::bc::${line.barcode}`;
        soldByBranchAndKey.set(kb, (soldByBranchAndKey.get(kb) || 0) + qty);
      }
    }
  }

  // Latest physical count from stock check sessions per branch+itemId
  const latestCountMap = new Map<string, { physical: number | null; diff: number; updatedAt: string }>();
  const sortedSessions = [...stockCheckSessions].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  for (const sess of sortedSessions) {
    if (sess.status === 'cancelled') continue;
    const sbId = norm(sess.branchId);
    for (const item of sess.items || []) {
      const k = `${sbId}::${item.itemId}`;
      if (!latestCountMap.has(k)) {
        const diff = item.physicalCount !== null ? item.physicalCount - item.systemStock : 0;
        latestCountMap.set(k, {
          physical: item.physicalCount,
          diff,
          updatedAt: item.lastScannedAt || sess.updatedAt || sess.createdAt,
        });
      }
    }
  }

  const rows: BranchStockCheckRow[] = [];

  // Accessories
  const scopedAcc = filterRecordsBySelectedBranches(
    accessories.filter((a) => !a.isDeleted),
    selectedBranchFilter,
    effectiveAllowedIds,
    effectiveIsAllMode,
    resolveBranchId,
  );
  for (const acc of scopedAcc) {
    if (acc.noStockServiceWork) continue;
    const bId = norm(acc.branchId);
    const sold =
      soldByBranchAndKey.get(`${bId}::${acc.id}`) ||
      (acc.barcode ? soldByBranchAndKey.get(`${bId}::bc::${acc.barcode}`) || 0 : 0);
    const check = latestCountMap.get(`${bId}::${acc.id}`);
    const threshold = acc.minStockAlert ?? 3;
    rows.push({
      id: `acc_${acc.id}`,
      branchId: bId,
      branchName: branchNameMap.get(bId) || bId || 'Main Branch',
      module: 'accessory',
      productName: acc.nameEn,
      itemCode: acc.itemCode || acc.sku || acc.barcode,
      barcode: acc.barcode || '',
      category: acc.category || 'Accessories',
      availableStock: acc.stock,
      soldQuantity: sold,
      currentStock: acc.stock,
      lowStockThreshold: threshold,
      isLowStock: acc.stock <= threshold,
      lastPhysicalCount: check ? check.physical : null,
      stockDifference: check ? check.diff : 0,
      lastUpdated: check?.updatedAt || acc.createdAt || '',
    });
  }

  // Watches
  const scopedWatches = filterRecordsBySelectedBranches(
    watches.filter((w) => !w.isDeleted),
    selectedBranchFilter,
    effectiveAllowedIds,
    effectiveIsAllMode,
    resolveBranchId,
  );
  for (const w of scopedWatches) {
    const bId = norm(w.branchId);
    const sold =
      soldByBranchAndKey.get(`${bId}::${w.id}`) ||
      (w.barcode ? soldByBranchAndKey.get(`${bId}::bc::${w.barcode}`) || 0 : 0);
    const check = latestCountMap.get(`${bId}::${w.id}`);
    const threshold = w.minStockAlert ?? 2;
    rows.push({
      id: `watch_${w.id}`,
      branchId: bId,
      branchName: branchNameMap.get(bId) || bId || 'Main Branch',
      module: 'watch',
      productName: `${w.brand} ${w.model}`.trim(),
      itemCode: w.itemCode || w.barcode,
      barcode: w.barcode || '',
      category: 'Watch',
      availableStock: w.stock,
      soldQuantity: sold,
      currentStock: w.stock,
      lowStockThreshold: threshold,
      isLowStock: w.stock <= threshold,
      lastPhysicalCount: check ? check.physical : null,
      stockDifference: check ? check.diff : 0,
      lastUpdated: check?.updatedAt || w.createdAt || '',
    });
  }

  // Mobiles (grouped by branch + brand + model + storage so table is crisp)
  const scopedMobiles = filterRecordsBySelectedBranches(
    mobiles.filter((m) => !m.isDeleted),
    selectedBranchFilter,
    effectiveAllowedIds,
    effectiveIsAllMode,
    resolveBranchId,
  );
  const mobileGroups = new Map<
    string,
    { branchId: string; brand: string; model: string; storage: string; barcode: string; available: number; sold: number; updatedAt: string; itemId: string }
  >();
  for (const m of scopedMobiles) {
    const bId = norm(m.branchId);
    const key = `${bId}::${m.brand}::${m.model}::${m.storage || ''}`;
    const existing = mobileGroups.get(key) || {
      branchId: bId,
      brand: m.brand,
      model: m.model,
      storage: m.storage || '',
      barcode: m.barcode || m.imei1,
      available: 0,
      sold: 0,
      updatedAt: m.createdAt || '',
      itemId: m.id,
    };
    if (m.status === 'in_stock') existing.available += 1;
    if (m.status === 'sold') existing.sold += 1;
    if ((m.createdAt || '') > existing.updatedAt) existing.updatedAt = m.createdAt || '';
    mobileGroups.set(key, existing);
  }

  for (const [key, g] of mobileGroups.entries()) {
    const check = latestCountMap.get(`${g.branchId}::${g.itemId}`);
    rows.push({
      id: `mob_${key}`,
      branchId: g.branchId,
      branchName: branchNameMap.get(g.branchId) || g.branchId || 'Main Branch',
      module: 'mobile',
      productName: `${g.brand} ${g.model}${g.storage ? ` (${g.storage})` : ''}`.trim(),
      itemCode: g.barcode,
      barcode: g.barcode,
      category: 'Mobile',
      availableStock: g.available,
      soldQuantity: g.sold,
      currentStock: g.available,
      lowStockThreshold: 2,
      isLowStock: g.available <= 2,
      lastPhysicalCount: check ? check.physical : null,
      stockDifference: check ? check.diff : 0,
      lastUpdated: check?.updatedAt || g.updatedAt,
    });
  }

  return rows.sort((a, b) => a.branchName.localeCompare(b.branchName) || a.productName.localeCompare(b.productName));
}

export interface ResolvedSupervisorStoreHeader {
  shopEn: string;
  shopAr: string;
  subtitleEn: string;
  subtitleAr: string;
  divisionEn: string;
  divisionAr: string;
  phone: string;
  address: string;
  crNumber: string;
  logoUrl: string;
  supervisorName: string;
  fallbackMonogram: string;
  hasCustomStoreProfile: boolean;
}

/**
 * Resolves the Store & Supervisor Portal header branding for Official Cash Vouchers,
 * Thermal Receipts, Epson TM-U220 direct text, and Portal Header.
 * Prioritizes dedicated Store Profile settings before falling back to ERP/Branch defaults.
 */
export function resolveSupervisorStoreHeader(
  settings?: ShopSettings | null,
  voucher?: DailyCashVoucher | null,
  branch?: {
    shopName?: string;
    shopNameAr?: string;
    phone?: string;
    address?: string;
    taxGstNumber?: string;
    logoUrl?: string;
  } | null
): ResolvedSupervisorStoreHeader {
  const customNameEn = settings?.supervisorStoreNameEn?.trim() || '';
  const customNameAr = settings?.supervisorStoreNameAr?.trim() || '';
  const customPhone = settings?.supervisorStorePhone?.trim() || '';
  const customAddress = settings?.supervisorBillAddress?.trim() || '';
  const customCr = settings?.supervisorStoreCrNumber?.trim() || '';
  const customLogo = settings?.supervisorStoreLogoUrl?.trim() || '';
  const customSupervisor = settings?.supervisorDefaultName?.trim() || '';

  const hasCustomStoreProfile = Boolean(
    customNameEn ||
      customNameAr ||
      customPhone ||
      customAddress ||
      customCr ||
      customLogo ||
      customSupervisor ||
      settings?.supervisorStoreSubtitleEn !== undefined ||
      settings?.supervisorStoreDivisionEn !== undefined
  );

  const shopEn =
    customNameEn ||
    settings?.shopNameEn?.trim() ||
    voucher?.branchShopName?.trim() ||
    branch?.shopName?.trim() ||
    'STORE HEAD OFFICE';

  const shopAr =
    customNameAr ||
    (customNameEn ? autoTranslateText(customNameEn, 'ar') : '') ||
    settings?.shopNameAr?.trim() ||
    voucher?.branchShopNameAr?.trim() ||
    branch?.shopNameAr?.trim() ||
    '';

  const subtitleEn =
    settings?.supervisorStoreSubtitleEn !== undefined
      ? settings.supervisorStoreSubtitleEn.trim()
      : hasCustomStoreProfile
      ? ''
      : 'Mobiles, Accessories & Electronics';

  const subtitleAr =
    settings?.supervisorStoreSubtitleAr !== undefined
      ? settings.supervisorStoreSubtitleAr.trim()
      : subtitleEn
      ? autoTranslateText(subtitleEn, 'ar')
      : '';

  const divisionEn =
    settings?.supervisorStoreDivisionEn !== undefined
      ? settings.supervisorStoreDivisionEn.trim()
      : hasCustomStoreProfile
      ? ''
      : 'Store & Cash Division';

  const divisionAr =
    settings?.supervisorStoreDivisionAr !== undefined
      ? settings.supervisorStoreDivisionAr.trim()
      : divisionEn
      ? autoTranslateText(divisionEn, 'ar')
      : '';

  const phone =
    customPhone ||
    settings?.phone?.trim() ||
    voucher?.branchPhone?.trim() ||
    branch?.phone?.trim() ||
    '';

  const address =
    customAddress ||
    settings?.addressEn?.trim() ||
    voucher?.branchAddress?.trim() ||
    branch?.address?.trim() ||
    '';

  const crNumber =
    customCr ||
    settings?.crNumber?.trim() ||
    voucher?.branchCrNumber?.trim() ||
    branch?.taxGstNumber?.trim() ||
    '';

  const logoUrl =
    customLogo ||
    settings?.logoUrl?.trim() ||
    voucher?.branchLogoUrl?.trim() ||
    branch?.logoUrl?.trim() ||
    '';

  const supervisorName = customSupervisor || voucher?.supervisorName?.trim() || '';

  const words = shopEn
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const fallbackMonogram =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : shopEn.replace(/\s+/g, '').slice(0, 4).toUpperCase() || 'STORE';

  return {
    shopEn,
    shopAr,
    subtitleEn,
    subtitleAr,
    divisionEn,
    divisionAr,
    phone,
    address,
    crNumber,
    logoUrl,
    supervisorName,
    fallbackMonogram,
    hasCustomStoreProfile,
  };
}

/**
 * Generates direct text-only receipt formatted cleanly for Epson TM-U220 (40-char width, zero graphics).
 */
export function buildEpsonTmU220VoucherText(voucher: DailyCashVoucher, settings?: ShopSettings | null): string {
  const w = 40;
  const line = '-'.repeat(w);
  const dbl = '='.repeat(w);
  const center = (txt: string) => {
    const t = txt.slice(0, w);
    const pad = Math.max(0, Math.floor((w - t.length) / 2));
    return ' '.repeat(pad) + t;
  };
  const kv = (k: string, v: string) => {
    const gap = Math.max(1, w - k.length - v.length);
    return `${k}${' '.repeat(gap)}${v}`.slice(0, w);
  };

  const storeHeader = resolveSupervisorStoreHeader(settings, voucher);
  const shop = storeHeader.shopEn;
  const phone = storeHeader.phone;
  const addr = storeHeader.address;
  const crNo = storeHeader.crNumber;
  const displaySupervisor = voucher.supervisorName || storeHeader.supervisorName;

  const serialNo = resolveVoucherSerialNumber(voucher);
  const rows = [
    dbl,
    center(shop.toUpperCase()),
    storeHeader.divisionEn ? center(storeHeader.divisionEn) : '',
    addr ? center(addr) : '',
    phone ? center(`Tel: ${phone}`) : '',
    crNo ? center(`CR No: ${crNo}`) : '',
    dbl,
    center('CASH RECEIPT VOUCHER'),
    line,
    kv('Voucher No:', voucher.voucherNumber),
    serialNo ? kv('Serial No:', `#${serialNo}`) : '',
    kv('Date:', `${voucher.voucherDate} ${voucher.voucherTime}`),
    kv('Branch:', voucher.branchName),
    voucher.closingRefNumber ? kv('Closing Ref:', voucher.closingRefNumber) : '',
    kv('Salesman:', voucher.salesmanName),
    kv('Driver:', voucher.driverName),
    kv('Supervisor:', displaySupervisor),
    line,
    kv('Cash Closing:', `${settings?.currency || 'QAR'} ${voucher.cashClosingAmount.toFixed(2)}`),
    kv('Driver Recv:', `${settings?.currency || 'QAR'} ${voucher.driverReceivedAmount.toFixed(2)}`),
    kv('Sup. Recv:', `${settings?.currency || 'QAR'} ${voucher.supervisorReceivedAmount.toFixed(2)}`),
    kv('Prev Pending:', `${settings?.currency || 'QAR'} ${voucher.previousPendingAmount.toFixed(2)}`),
    kv('Remaining:', `${settings?.currency || 'QAR'} ${voucher.remainingAmount.toFixed(2)}`),
    Math.abs(voucher.cashDifference) > 0.009
      ? kv('Difference:', `${settings?.currency || 'QAR'} ${voucher.cashDifference.toFixed(2)}`)
      : '',
    ...(voucher.includedReceiveDetails && voucher.includedReceiveDetails.length > 0
      ? [
          line,
          `INCLUDED RECEIPTS (${voucher.includedReceiveDetails.length}):`,
          ...voucher.includedReceiveDetails.map((d) =>
            kv(`${d.receiveRefNumber} ${d.driverName.slice(0, 11)}`, `${settings?.currency || 'QAR'} ${d.amount.toFixed(2)}`),
          ),
          kv('TOTAL VOUCHER:', `${settings?.currency || 'QAR'} ${voucher.supervisorReceivedAmount.toFixed(2)}`),
        ]
      : []),
    line,
    `Status: ${voucher.approvalStatus.toUpperCase()}`,
    `Mode: ${voucher.paymentMode.toUpperCase()}`,
    voucher.inSettlementOf ? `For: ${voucher.inSettlementOf.slice(0, 35)}` : '',
    voucher.differenceReason ? `Diff Note: ${voucher.differenceReason.slice(0, 29)}` : '',
    '',
    'Driver Sign: ________  Sup Sign: _______',
    dbl,
    center(`${shop.slice(0, 20).toUpperCase()} - VERIFIED`),
    '',
    '',
  ];

  return rows.filter((r) => r !== undefined).join('\n');
}

/**
 * Generates 52x25mm (203 DPI: 416x200 dots) ZPL barcode sticker for Zebra GC420t.
 */
export function buildZebraVoucherZpl(voucher: DailyCashVoucher, currencyCode: string = 'QAR'): string {
  const code = voucher.voucherNumber.replace(/[^A-Za-z0-9-]/g, '');
  const branch = (voucher.branchName || 'BRANCH').slice(0, 22);
  const amt = `${currencyCode || 'QAR'} ${voucher.supervisorReceivedAmount.toFixed(2)}`;
  return [
    '^XA',
    '^PW416',
    '^LL200',
    '^CI28',
    `^FO16,12^A0N,22,22^FD${branch} | ${voucher.voucherDate}^FS`,
    `^FO16,38^A0N,24,24^FD${amt} (${voucher.approvalStatus.toUpperCase()})^FS`,
    `^FO24,72^BY2,2,62^BCN,62,Y,N,N^FD${code}^FS`,
    `^FO16,166^A0N,18,18^FDDRV: ${(voucher.driverName || '').slice(0, 14)} | SUP: ${(voucher.supervisorName || '').slice(0, 12)}^FS`,
    '^XZ',
  ].join('\n');
}

export interface ClosingPaymentBreakdown {
  record: DailyCashRecord | null;
  cashAmount: number;
  expectedCash: number;
  cashDiff: number;
  atmNet: number;
  atmGross: number;
  atmFee: number;
  bankTransfer: number;
  customerDues: number;
  dpTotal: number;
  creditUdhar: number;
  cashReturn: number;
  totalExpenses: number;
  teaExpenses: number;
  totalSales: number;
  combinedCashAtmDp: number;
}

/**
 * Resolves full Daily Cash Closing payment breakdown (Cash, ATM/Card, DP/Bank & Dues, Credit/Udhar, Total Sales)
 * for a BranchCashCollection by linking to its DailyCashRecord with graceful fallback to stored snapshots.
 */
export function resolveClosingPaymentBreakdown(
  col: BranchCashCollection,
  dailyCashRecords: DailyCashRecord[],
): ClosingPaymentBreakdown {
  const rec =
    dailyCashRecords.find((r) => col.closingRecordId && r.id === col.closingRecordId) ||
    dailyCashRecords.find(
      (r) =>
        r.status !== 'pending' &&
        r.branchId === col.branchId &&
        ((col.closingRefNumber && r.closingRefNumber === col.closingRefNumber) ||
          r.date === col.closingDate),
    ) ||
    null;

  const cashAmount = roundMoney(col.closingAmount ?? rec?.actualCountedCash ?? rec?.expectedClosingCash ?? 0);
  const expectedCash = roundMoney(rec?.expectedClosingCash ?? col.expectedCashAmount ?? cashAmount);
  const cashDiff = roundMoney(rec?.cashDifference ?? cashAmount - expectedCash);
  const atmGross = roundMoney(rec?.cardSalesTotal ?? col.atmGrossAmount ?? col.atmNetAmount ?? 0);
  const atmNet = roundMoney(
    typeof rec?.cardSalesNet === 'number'
      ? rec.cardSalesNet
      : typeof col.atmNetAmount === 'number'
      ? col.atmNetAmount
      : atmGross,
  );
  const atmFee = roundMoney(rec?.cardFeeTotal ?? col.atmFeeAmount ?? Math.max(0, atmGross - atmNet));
  const bankTransfer = roundMoney(rec?.bankSalesTotal ?? col.bankTransferAmount ?? 0);
  const customerDues = roundMoney(rec?.customerPayments ?? col.customerDuesAmount ?? 0);
  const dpTotal = roundMoney(bankTransfer + customerDues);
  const creditUdhar = roundMoney(rec?.creditSalesTotal ?? col.creditSalesAmount ?? 0);
  const cashReturn = roundMoney(
    Math.max(
      rec?.salesReturnCashRefunds ?? 0,
      rec?.salesReturnsTotal ?? 0,
      col.cashReturnAmount ?? 0,
    ),
  );
  const teaExpenses = roundMoney(rec?.teaExpenses ?? col.teaExpensesAmount ?? 0);
  const totalExpenses = roundMoney((rec?.cashExpenses ?? col.cashExpensesAmount ?? 0) + (rec?.cashPurchasesOnly ?? 0));
  const fallbackSales = roundMoney(cashAmount + atmNet + bankTransfer + creditUdhar);
  const totalSales = roundMoney(
    typeof rec?.grossSalesTotal === 'number'
      ? rec.grossSalesTotal
      : typeof col.totalSalesAmount === 'number'
      ? col.totalSalesAmount
      : fallbackSales,
  );
  const combinedCashAtmDp = roundMoney(cashAmount + atmNet + dpTotal);

  return {
    record: rec,
    cashAmount,
    expectedCash,
    cashDiff,
    atmNet,
    atmGross,
    atmFee,
    bankTransfer,
    customerDues,
    dpTotal,
    creditUdhar,
    cashReturn,
    totalExpenses,
    teaExpenses,
    totalSales,
    combinedCashAtmDp,
  };
}

/**
 * Builds a fallback DailyCashRecord from a BranchCashCollection when the original daily_cash document
 * is unavailable (e.g. manual F5 entry or offline cache), so CashClosingPrintModal always opens cleanly.
 */
export function buildFallbackDailyCashRecordFromCollection(
  col: BranchCashCollection,
  breakdown: ClosingPaymentBreakdown,
): DailyCashRecord {
  return {
    id: col.closingRecordId || col.id,
    branchId: col.branchId,
    branchName: col.branchName,
    date: col.closingDate,
    closingCategory: 'all',
    shiftSlot: 'full_day',
    shiftLabel: 'Daily Cash Closing',
    openedAt: col.createdAt,
    closedAt: col.createdAt,
    openedBy: col.salesmanName,
    closedBy: col.salesmanName,
    collectedByName: col.driverName || col.salesmanName,
    openingCash: 0,
    cashSales: roundMoney(col.cashSalesAmount ?? breakdown.cashAmount),
    customerPayments: breakdown.customerDues,
    driverCollections: 0,
    cashExpenses: breakdown.totalExpenses,
    teaExpenses: breakdown.teaExpenses,
    supplierPayments: 0,
    salesReturnsTotal: breakdown.cashReturn,
    salesReturnCashRefunds: breakdown.cashReturn,
    grossSalesTotal: breakdown.totalSales,
    cardSalesTotal: breakdown.atmGross,
    cardFeeTotal: breakdown.atmFee,
    cardSalesNet: breakdown.atmNet,
    bankSalesTotal: breakdown.bankTransfer,
    creditSalesTotal: breakdown.creditUdhar,
    expectedClosingCash: breakdown.expectedCash,
    actualCountedCash: breakdown.cashAmount,
    cashDifference: breakdown.cashDiff,
    status: breakdown.cashDiff < -0.009 ? 'shortage' : breakdown.cashDiff > 0.009 ? 'excess' : 'matched',
    closingRefNumber: col.closingRefNumber,
    driverCollectionId: col.id,
    driverCollectionStatus: col.status,
    notes: col.remarks,
    createdAt: col.createdAt,
  };
}

export interface BranchCashPersonBreakdown {
  personName: string;
  entriesCount: number;
  totalAmount: number;
  receiveRefs: string[];
}

export interface BranchCashVoucherLedgerSummary {
  branchId: string;
  branchName: string;
  branchCode: string;
  openEntries: SupervisorCashReceiveEntry[];
  openEntriesCount: number;
  openTotalReceived: number;
  personBreakdown: BranchCashPersonBreakdown[];
  voucheredTotal: number;
  voucheredCount: number;
  pendingHandoverCount: number;
  pendingHandoverAmount: number;
  recentVouchers: DailyCashVoucher[];
}

/**
 * Collects all open (un-vouchered) Supervisor Cash Receive entries for a given collection,
 * including backward-compatible support for legacy received collections without supervisorReceipts[].
 */
export function getOpenReceiveEntriesForCollection(col: BranchCashCollection): SupervisorCashReceiveEntry[] {
  if (col.status === 'cancelled') return [];
  const receipts = col.supervisorReceipts || [];
  if (receipts.length > 0) {
    return receipts.filter((r) => !r.voucherId && roundMoney(r.receivedAmount) > 0);
  }
  const hasActiveVoucher = Boolean(col.voucherId || (col.voucherIds && col.voucherIds.length > 0));
  if (!hasActiveVoucher && roundMoney(col.supervisorReceivedAmount) > 0.009) {
    const dtParts = getQatarDateTimeParts(col.supervisorConfirmedAt || col.updatedAt || col.createdAt);
    return [
      {
        id: `scr_legacy_${col.id}`,
        receiveRefNumber: col.collectionRefNumber || col.closingRefNumber,
        collectionId: col.id,
        closingRefNumber: col.closingRefNumber,
        closingDate: col.closingDate,
        branchId: col.branchId,
        branchName: col.branchName,
        salesmanName: col.salesmanName,
        driverId: col.driverId,
        driverName: col.driverName || col.salesmanName || 'Branch Staff',
        supervisorId: col.supervisorId || 'supervisor',
        supervisorName: col.supervisorName || 'Supervisor',
        expectedAmount: roundMoney(col.driverReceivedAmount || col.closingAmount),
        receivedAmount: roundMoney(col.supervisorReceivedAmount),
        cashDifference: roundMoney(col.cashDifference || 0),
        differenceReason: col.differenceReason,
        paymentMode: 'cash',
        remarks: col.remarks,
        receivedAt: col.supervisorConfirmedAt || col.updatedAt || col.createdAt,
        receivedDate: dtParts.date,
        receivedTime: dtParts.displayTime,
      },
    ];
  }
  return [];
}

/**
 * Builds Branch-Wise Cash Receive & Voucher Closing Ledgers across all authorized branches
 * (Branch 1, Branch 2, Branch 3, Branch 4...) showing person-wise totals & open cash waiting for manual Voucher Closing.
 */
export function buildBranchWiseCashReceiveLedgers(
  authorizedBranches: Branch[],
  scopedCollections: BranchCashCollection[],
  scopedVouchers: DailyCashVoucher[],
  resolveBranchId?: (bId?: string) => string,
): BranchCashVoucherLedgerSummary[] {
  const norm = (bId?: string): string => {
    if (!bId) return resolveBranchId ? resolveBranchId(undefined) : '';
    if (bId === 'ALL') return 'ALL';
    return resolveBranchId ? resolveBranchId(bId) : bId;
  };
  const branchMap = new Map<string, { branchId: string; branchName: string; branchCode: string }>();
  for (const br of authorizedBranches) {
    const nb = norm(br.id);
    branchMap.set(nb, {
      branchId: br.id,
      branchName: br.shopName || br.name,
      branchCode: br.branchCode || br.id,
    });
  }
  for (const c of scopedCollections) {
    const nb = norm(c.branchId);
    if (c.status !== 'cancelled' && nb && !branchMap.has(nb)) {
      branchMap.set(nb, {
        branchId: c.branchId,
        branchName: c.branchName,
        branchCode: c.branchId,
      });
    }
  }

  const summaries: BranchCashVoucherLedgerSummary[] = [];

  for (const [canonKey, br] of branchMap.entries()) {
    const brCols = scopedCollections.filter((c) => norm(c.branchId) === canonKey && c.status !== 'cancelled');
    const openEntries: SupervisorCashReceiveEntry[] = [];
    let pendingHandoverCount = 0;
    let pendingHandoverAmount = 0;

    for (const c of brCols) {
      openEntries.push(...getOpenReceiveEntriesForCollection(c));
      if (
        c.status === 'handover_pending' ||
        c.status === 'driver_received' ||
        (c.status === 'partial_collected' && c.driverReceivedAmount - c.supervisorReceivedAmount > 0.009)
      ) {
        const unconfirmed = roundMoney(Math.max(0, c.driverReceivedAmount - c.supervisorReceivedAmount));
        if (unconfirmed > 0.009) {
          pendingHandoverCount += 1;
          pendingHandoverAmount = roundMoney(pendingHandoverAmount + unconfirmed);
        }
      }
    }

    openEntries.sort((a, b) => (b.receivedAt || '').localeCompare(a.receivedAt || ''));
    const openTotalReceived = roundMoney(openEntries.reduce((sum, e) => sum + roundMoney(e.receivedAmount), 0));

    // Group open received cash by person (Driver / Direct Salesman) so Supervisor sees "कितना आदमी कितना पैसा दिया"
    const personMap = new Map<string, BranchCashPersonBreakdown>();
    for (const entry of openEntries) {
      const displayPerson =
        entry.driverName && entry.driverName !== 'Direct Branch Handover'
          ? entry.driverName
          : entry.salesmanName || 'Branch Staff';
      const key = displayPerson.trim().toLowerCase();
      const existing = personMap.get(key);
      if (existing) {
        existing.entriesCount += 1;
        existing.totalAmount = roundMoney(existing.totalAmount + roundMoney(entry.receivedAmount));
        existing.receiveRefs.push(entry.receiveRefNumber);
      } else {
        personMap.set(key, {
          personName: displayPerson.trim(),
          entriesCount: 1,
          totalAmount: roundMoney(entry.receivedAmount),
          receiveRefs: [entry.receiveRefNumber],
        });
      }
    }
    const personBreakdown = Array.from(personMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);

    const activeVouchers = scopedVouchers
      .filter((v) => norm(v.branchId) === canonKey && v.approvalStatus !== 'cancelled')
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const voucheredTotal = roundMoney(
      activeVouchers.reduce((sum, v) => sum + roundMoney(v.supervisorReceivedAmount), 0),
    );

    summaries.push({
      branchId: br.branchId,
      branchName: br.branchName,
      branchCode: br.branchCode,
      openEntries,
      openEntriesCount: openEntries.length,
      openTotalReceived,
      personBreakdown,
      voucheredTotal,
      voucheredCount: activeVouchers.length,
      pendingHandoverCount,
      pendingHandoverAmount,
      recentVouchers: activeVouchers.slice(0, 10),
    });
  }

  return summaries.sort(
    (a, b) => b.openTotalReceived - a.openTotalReceived || a.branchName.localeCompare(b.branchName),
  );
}


