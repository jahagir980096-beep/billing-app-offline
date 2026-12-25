import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Lock,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser, ModuleId, StaffNotification } from '../types/erp';
import { isAdminRole, isReadOnlySupervisor, verifySecret } from '../services/security';
import { verifyAdminPasswordSecurely } from '../services/staffAuthService';
import {
  formatQatarDateTime,
  getQatarMonthKey,
  getQatarTodayYmd,
  getRecordQatarDateKey,
} from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { NotificationBell } from './NotificationBell';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { printElementInHiddenIframe } from '../utils/directPrint';

interface StatementOfAccountViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onNavigate?: (moduleId: ModuleId) => void;
}

type DocTypeCode = 'ALL' | 'PR' | 'SL' | 'CR' | 'PY' | 'SR' | 'PRN' | 'EX';

interface LedgerRow {
  id: string;
  branchId: string;
  branchName: string;
  date: string; // YYYY-MM-DD
  sortTs: number;
  type: Exclude<DocTypeCode, 'ALL'>;
  refNo: string;
  accountNo: string;
  accountName: string;
  accountCategory: 'party' | 'staff' | 'ledger';
  partyId?: string;
  particulars: string;
  jobNo: string;
  staffName: string;
  debit: number;
  credit: number;
}

interface DynamicAccountOption {
  accountName: string;
  accountNo: string;
  accountCategory: 'party' | 'staff' | 'ledger';
  partyId?: string;
  partyType?: 'customer' | 'supplier' | 'both' | 'staff' | 'ledger';
  openingBalance: number;
}

interface StatementVerificationRecord {
  id: string;
  scopeKey: string; // branchId::accountName::fromDate::toDate
  branchId: string;
  branchName: string;
  accountName: string; // '__ALL__' for Complete List or exact dynamic account name
  accountNo: string;
  fromDate: string;
  toDate: string;
  periodLabel: string;
  verifiedBy: string;
  verifiedByRole: string;
  verifiedAt: string;
  closingBalance: number;
  remark?: string;
  notificationMessage: string;
}

const STATEMENT_OK_STORAGE_KEY = 'my_shop_erp_statement_ok_verifications_v2';

function loadLocalVerifications(): StatementVerificationRecord[] {
  try {
    const raw = localStorage.getItem(STATEMENT_OK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalVerifications(records: StatementVerificationRecord[]) {
  try {
    localStorage.setItem(STATEMENT_OK_STORAGE_KEY, JSON.stringify(records.slice(0, 400)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatNum(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(ymd: string): string {
  const m = (ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd || '—';
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

function getCurrentMonthBounds(): { from: string; to: string } {
  const today = getQatarTodayYmd();
  const ym = getQatarMonthKey();
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endOfMonth = `${ym}-${String(lastDay).padStart(2, '0')}`;
  return { from: `${ym}-01`, to: today > endOfMonth ? endOfMonth : today };
}

function formatRoleLabel(role: string): string {
  const clean = (role || 'staff').toLowerCase();
  if (clean === 'super_admin' || clean === 'owner') return 'Super Admin';
  if (clean === 'branch_admin' || clean === 'admin') return 'Admin';
  if (clean === 'salesman' || clean === 'cashier') return 'Salesman';
  if (clean === 'supervisor') return 'Supervisor';
  if (clean === 'accountant') return 'Accountant';
  if (clean === 'branch_manager' || clean === 'manager') return 'Branch Manager';
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Exact unique verification key per (Branch + Dynamic Account + Date Range)
 * so verifying one dynamic account or date range NEVER falsely marks another account or period as OK.
 */
function makeScopeKey(
  branchId: string,
  accountName: string,
  fromDate: string,
  toDate: string
): string {
  const normAcc = (accountName || '').trim().toUpperCase() || '__ALL__';
  const normFrom = (fromDate || '').trim() || 'START';
  const normTo = (toDate || '').trim() || 'END';
  return `${branchId}::${normAcc}::${normFrom}::${normTo}`;
}

export const StatementOfAccountView: React.FC<StatementOfAccountViewProps> = ({
  currentUser,
  onBack,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const [tick, setTick] = useState(0);
  const isAdmin = isAdminRole(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canVerifyStatement = !isReadOnly; // Admin, Salesman, Branch Manager, Accountant can authenticate with their password

  useEffect(() => {
    const unsub = erpStore.subscribe(() => setTick((v) => v + 1));
    return () => unsub();
  }, []);

  // Dynamically load ALL active concrete branches (strictly isolated — NEVER mixed)
  const availableBranches = useMemo(() => {
    return erpStore.branches.filter(
      (b) => !b.isDeleted && b.isActive !== false && b.status !== 'inactive'
    );
  }, [erpStore.branches, tick]);

  const resolveInitialBranchId = (): string => {
    if (!isAdmin) {
      const locked = erpStore.getLockedBranchIdForUser(currentUser);
      if (locked && locked !== 'ALL') return locked;
      if (currentUser.branchId && currentUser.branchId !== 'ALL') {
        return erpStore.resolveCanonicalBranchId(currentUser.branchId);
      }
      return availableBranches[0]?.id || 'br-main';
    }
    if (erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL') {
      return erpStore.resolveCanonicalBranchId(erpStore.openedBranchId);
    }
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') {
      return erpStore.resolveCanonicalBranchId(erpStore.activeBranchId);
    }
    return availableBranches[0]?.id || 'br-main';
  };

  const [selectedBranchId, setSelectedBranchId] = useState<string>(resolveInitialBranchId);

  useEffect(() => {
    if (!isAdmin) {
      const locked = erpStore.getLockedBranchIdForUser(currentUser);
      if (locked && locked !== 'ALL' && locked !== selectedBranchId) {
        setSelectedBranchId(locked);
      }
    } else if (
      availableBranches.length > 0 &&
      !availableBranches.some((b) => b.id === selectedBranchId)
    ) {
      setSelectedBranchId(availableBranches[0].id);
    }
  }, [isAdmin, currentUser, availableBranches, selectedBranchId]);

  const activeBranch = useMemo(
    () => availableBranches.find((b) => b.id === selectedBranchId) || availableBranches[0] || null,
    [availableBranches, selectedBranchId]
  );

  const activeBranchLabel = useMemo(() => {
    if (!activeBranch) return erpStore.getBranchName(selectedBranchId) || 'MAIN OFFICE';
    return (activeBranch.name || activeBranch.shopName || activeBranch.branchCode).toUpperCase();
  }, [activeBranch, selectedBranchId]);

  // Filter & Dynamic Account Controls
  const defaultMonth = useMemo(() => getCurrentMonthBounds(), []);
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [activeDatePreset, setActiveDatePreset] = useState<'all' | 'month' | 'today' | 'custom'>('all');

  const [docTypeFilter, setDocTypeFilter] = useState<DocTypeCode>('ALL');
  const [noOpForBalance, setNoOpForBalance] = useState<boolean>(false);
  const [selectedAccountName, setSelectedAccountName] = useState<string>(''); // '' = Complete List

  // Consume deep-link from NotificationBell / ToastContainer (scopeKey = branchId::accountName::fromDate::toDate)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('party_statement');
    if (!link?.recordId) return;
    const parts = String(link.recordId).split('::');
    const [linkBranchId, linkAccount, linkFrom, linkTo] = parts;
    if (
      isAdmin &&
      linkBranchId &&
      availableBranches.some((b) => erpStore.isSameBranch(b.id, linkBranchId))
    ) {
      setSelectedBranchId(erpStore.resolveCanonicalBranchId(linkBranchId));
    }
    if (linkAccount && linkAccount !== 'ALL') {
      setSelectedAccountName(linkAccount);
    }
    if (linkFrom) setFromDate(linkFrom);
    if (linkTo) setToDate(linkTo);
    if (linkFrom || linkTo) setActiveDatePreset('custom');
  }, [isAdmin, availableBranches, erpStore.pendingDeepLink]);
  const [accountNoFilter, setAccountNoFilter] = useState<string>('');
  const [accountCharSearch, setAccountCharSearch] = useState<string>('');
  const [particularsSearch, setParticularsSearch] = useState<string>('');
  const [amountSearch, setAmountSearch] = useState<string>('');
  const [staffFilter, setStaffFilter] = useState<string>('');

  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [summaryDrawerOpen, setSummaryDrawerOpen] = useState<boolean>(false);
  const [summaryTab, setSummaryTab] = useState<'staff' | 'party' | 'notifications'>('party');

  // Verification State, Password Modal & Live Banner
  const [localVerifications, setLocalVerifications] = useState<StatementVerificationRecord[]>(() =>
    loadLocalVerifications()
  );
  const [liveBanner, setLiveBanner] = useState<{
    message: string;
    timestamp: string;
  } | null>(null);

  const [verifyModal, setVerifyModal] = useState<{
    accountName: string;
    accountNo: string;
    openingBalance: number;
    debit: number;
    credit: number;
    closingBalance: number;
    isCompleteList: boolean;
  } | null>(null);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [verifyRemark, setVerifyRemark] = useState<string>('');
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyingBusy, setVerifyingBusy] = useState<boolean>(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const [printPreviewOpen, setPrintPreviewOpen] = useState<boolean>(false);
  const [soaPrintFormat, setSoaPrintFormat] = useState<'A4' | 'A4_LANDSCAPE'>('A4');

  // Auto-focus password field when Password Verification Modal opens + support Escape to cancel
  useEffect(() => {
    if (!verifyModal) return;
    const timer = window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !verifyingBusy) {
        setVerifyModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [verifyModal, verifyingBusy]);

  const handleApplyMonthPreset = () => {
    const bounds = getCurrentMonthBounds();
    setFromDate(bounds.from);
    setToDate(bounds.to);
    setActiveDatePreset('month');
  };

  const handleApplyTodayPreset = () => {
    const today = getQatarTodayYmd();
    setFromDate(today);
    setToDate(today);
    setActiveDatePreset('today');
  };

  const handleClearDates = () => {
    setFromDate('');
    setToDate('');
    setActiveDatePreset('all');
  };

  const handleSwitchBranch = (nextBranchId: string) => {
    if (!isAdmin) return;
    setSelectedBranchId(nextBranchId);
    setSelectedAccountName('');
    setAccountNoFilter('');
    setAccountCharSearch('');
    setParticularsSearch('');
    setAmountSearch('');
    setStaffFilter('');
    setSelectedRowId(null);
  };

  const handleResetFilters = () => {
    setFromDate('');
    setToDate('');
    setActiveDatePreset('all');
    setDocTypeFilter('ALL');
    setNoOpForBalance(false);
    setSelectedAccountName('');
    setAccountNoFilter('');
    setAccountCharSearch('');
    setParticularsSearch('');
    setAmountSearch('');
    setStaffFilter('');
    setSelectedRowId(null);
  };

  // Merge Firestore real-time Statement OK notifications with local cache, strictly keyed per (Branch + Account + Date Range)
  const allVerifications = useMemo<StatementVerificationRecord[]>(() => {
    const fromNotifs: StatementVerificationRecord[] = erpStore.staffNotifications
      .filter((n: StaffNotification) => n.type === 'statement_hisab_ok')
      .map((n: StaffNotification) => {
        const rawTarget = n.targetRecordId || '';
        const parts = rawTarget.split('::');
        const hasCompositeKey = parts.length === 4;
        const bId = hasCompositeKey ? parts[0] : n.branchId || '';
        const acc = hasCompositeKey ? parts[1] : rawTarget.trim().toUpperCase() || '__ALL__';
        const fDate = hasCompositeKey ? (parts[2] === 'START' ? '' : parts[2]) : '';
        const tDate = hasCompositeKey ? (parts[3] === 'END' ? '' : parts[3]) : '';
        const scopeKey = makeScopeKey(bId, acc, fDate, tDate);
        return {
          id: n.id,
          scopeKey,
          branchId: bId,
          branchName: n.branchName || erpStore.getBranchName(bId),
          accountName: acc,
          accountNo: n.transactionNumber || 'ACC',
          fromDate: fDate,
          toDate: tDate,
          periodLabel:
            fDate || tDate ? `${fDate || 'Beginning'} to ${tDate || 'Today'}` : 'All Dates',
          verifiedBy: n.actionBy || n.userName || n.employeeName || 'User',
          verifiedByRole: n.employeeName || 'Verified User',
          verifiedAt: n.actionAt || n.createdAt,
          closingBalance: typeof n.amount === 'number' ? n.amount : 0,
          remark: n.actionReason,
          notificationMessage: n.message,
        };
      });

    const seen = new Set<string>();
    const merged: StatementVerificationRecord[] = [];
    for (const rec of [...fromNotifs, ...localVerifications]) {
      const dedupeKey = rec.id || `${rec.scopeKey}|${rec.verifiedAt}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        merged.push(rec);
      }
    }
    return merged.sort((a, b) => (b.verifiedAt || '').localeCompare(a.verifiedAt || ''));
  }, [erpStore.staffNotifications, localVerifications, tick]);

  // Exact per-(Branch + Account + DateRange) verification lookup map
  const verificationByScopeKey = useMemo(() => {
    const map = new Map<string, StatementVerificationRecord>();
    for (const v of allVerifications) {
      if (!erpStore.isSameBranch(v.branchId, selectedBranchId)) continue;
      if (!map.has(v.scopeKey)) {
        map.set(v.scopeKey, v);
      }
    }
    return map;
  }, [allVerifications, selectedBranchId]);

  const branchVerificationLogs = useMemo(() => {
    return allVerifications.filter((v) => erpStore.isSameBranch(v.branchId, selectedBranchId));
  }, [allVerifications, selectedBranchId]);

  // Dynamically discover ALL branch parties (strictly isolated to selectedBranchId)
  const branchParties = useMemo(() => {
    return erpStore.parties.filter((p) => {
      if (p.isDeleted) return false;
      if (p.branchId && erpStore.isSameBranch(p.branchId, selectedBranchId)) return true;
      if (p.isSharedSupplier) {
        if (!p.sharedBranchIds?.length) return true;
        return p.sharedBranchIds.some((bid) => erpStore.isSameBranch(bid, selectedBranchId));
      }
      return false;
    });
  }, [erpStore.parties, selectedBranchId, tick]);

  // Dynamically discover ALL active staff accounts in selectedBranchId
  const branchEmployees = useMemo(() => {
    return erpStore.employees.filter(
      (e) => !e.isDeleted && e.status === 'active' && erpStore.isSameBranch(e.branchId, selectedBranchId)
    );
  }, [erpStore.employees, selectedBranchId, tick]);

  // Build Complete Double-Entry Ledger strictly for selectedBranchId (unmixed, dynamic accounts)
  const { allBranchRows, accountOptions, staffSummary, partySummary } = useMemo(() => {
    const rows: LedgerRow[] = [];
    const partyById = new Map(erpStore.parties.map((p) => [p.id, p]));
    const partyByName = new Map(branchParties.map((p) => [p.name.trim().toUpperCase(), p]));
    const staffNameSet = new Set(branchEmployees.map((e) => e.name.trim().toUpperCase()));

    const accountNoMap = new Map<string, string>();
    const ledgerSystemCodes: Record<string, string> = {
      'PURCHASES CREDIT': 'GL-2010',
      'PURCHASES CASH': 'GL-2011',
      'SALES REVENUE': 'GL-4010',
      'MAIN CASH': 'GL-1010',
      'CARD / POS BANK': 'GL-1020',
      'BANK ACCOUNT': 'GL-1025',
      'SALES RETURNS': 'GL-4020',
      'PURCHASE RETURNS': 'GL-2020',
      'ACCOUNT ADJUSTMENT': 'GL-5090',
    };

    let autoCodeSeq = 1001;
    const resolveAccountNo = (accName: string, partyId?: string): string => {
      const upper = accName.trim().toUpperCase();
      if (accountNoMap.has(upper)) return accountNoMap.get(upper)!;
      if (ledgerSystemCodes[upper]) {
        accountNoMap.set(upper, ledgerSystemCodes[upper]);
        return ledgerSystemCodes[upper];
      }
      const p = (partyId ? partyById.get(partyId) : undefined) || partyByName.get(upper);
      if (p?.code) {
        accountNoMap.set(upper, p.code);
        return p.code;
      }
      if (upper.startsWith('STAFF :: ')) {
        const empName = upper.replace('STAFF :: ', '').trim();
        const emp = branchEmployees.find((e) => e.name.trim().toUpperCase() === empName);
        const code = emp?.employeeCode || `STF-${String(autoCodeSeq++).slice(-3)}`;
        accountNoMap.set(upper, code);
        return code;
      }
      if (upper.startsWith('EXPENSE - ')) {
        const code = `GL-5${String(autoCodeSeq++).slice(-3)}`;
        accountNoMap.set(upper, code);
        return code;
      }
      const code = `ACC-${autoCodeSeq++}`;
      accountNoMap.set(upper, code);
      return code;
    };

    // Pre-seed known branch parties & staff so account codes stay deterministic
    branchParties.forEach((p, idx) => {
      const upper = p.name.trim().toUpperCase();
      accountNoMap.set(upper, p.code || `ACC-${String(1001 + idx)}`);
    });
    branchEmployees.forEach((emp, idx) => {
      const upper = `STAFF :: ${emp.name.trim().toUpperCase()}`;
      accountNoMap.set(upper, emp.employeeCode || `STF-${String(101 + idx)}`);
    });

    // Track purchase amounts cleared via Payment Vouchers in THIS branch
    const branchPVs = erpStore.paymentVouchers.filter(
      (pv) => !pv.isDeleted && erpStore.isSameBranch(pv.branchId, selectedBranchId)
    );
    const pvClearedByPurchaseId = new Map<string, number>();
    branchPVs.forEach((pv) => {
      (pv.clearedInvoices || []).forEach((ci) => {
        if (ci.purchaseId) {
          pvClearedByPurchaseId.set(
            ci.purchaseId,
            (pvClearedByPurchaseId.get(ci.purchaseId) || 0) + (ci.clearingAmt || 0)
          );
        }
      });
    });

    // 1. PURCHASES (PR)
    const branchPurchases = erpStore.purchases.filter(
      (p) =>
        !p.isDeleted &&
        p.status !== 'cancelled' &&
        !p.goodsReceiptOnly &&
        erpStore.isSameBranch(p.branchId, selectedBranchId)
    );

    branchPurchases.forEach((p) => {
      const dateYmd = getRecordQatarDateKey(p.purchaseDate, p.createdAt) || getQatarTodayYmd();
      const sortTs = Date.parse(p.createdAt || `${dateYmd}T09:00:00Z`) || 0;
      const supplierAcc = (p.partyName || 'SUPPLIER ACCOUNT').trim().toUpperCase();
      const isCredit = p.paymentMethod === 'credit' || p.paymentType === 'credit' || p.balance > 0;
      const purchaseAcc = isCredit ? 'PURCHASES CREDIT' : 'PURCHASES CASH';
      const invRef = p.supplierBillNumber || p.invoiceNumber;
      const particulars = `${isCredit ? 'Credit Purchase' : 'Cash Purchase'} :: Inv: ${invRef}`;
      const jobNo = p.poNumber || '';
      const staff = p.employeeName || p.salesman || p.createdBy || 'Staff';
      const amt = Number(p.totalAmount || 0);

      if (amt > 0) {
        rows.push({
          id: `pr-dr-${p.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs,
          type: 'PR',
          refNo: p.invoiceNumber,
          accountNo: resolveAccountNo(purchaseAcc),
          accountName: purchaseAcc,
          accountCategory: 'ledger',
          particulars,
          jobNo,
          staffName: staff,
          debit: amt,
          credit: 0,
        });
        rows.push({
          id: `pr-cr-${p.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 1,
          type: 'PR',
          refNo: p.invoiceNumber,
          accountNo: resolveAccountNo(supplierAcc, p.partyId),
          accountName: supplierAcc,
          accountCategory: 'party',
          partyId: p.partyId,
          particulars,
          jobNo,
          staffName: staff,
          debit: 0,
          credit: amt,
        });
      }

      const pvCleared = pvClearedByPurchaseId.get(p.id) || 0;
      const directPaid = Math.max(0, Number(p.paidAmount || 0) - pvCleared);
      if (directPaid > 0.01) {
        const payAcc =
          p.paymentMethod === 'bank_transfer'
            ? 'BANK ACCOUNT'
            : p.paymentMethod === 'card'
            ? 'CARD / POS BANK'
            : 'MAIN CASH';
        const payPart = `Purchase Payment :: Inv: ${invRef} (${p.paymentMethod.toUpperCase()})`;
        rows.push({
          id: `pr-pay-dr-${p.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 2,
          type: 'PY',
          refNo: p.invoiceNumber,
          accountNo: resolveAccountNo(supplierAcc, p.partyId),
          accountName: supplierAcc,
          accountCategory: 'party',
          partyId: p.partyId,
          particulars: payPart,
          jobNo,
          staffName: staff,
          debit: directPaid,
          credit: 0,
        });
        rows.push({
          id: `pr-pay-cr-${p.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 3,
          type: 'PY',
          refNo: p.invoiceNumber,
          accountNo: resolveAccountNo(payAcc),
          accountName: payAcc,
          accountCategory: 'ledger',
          particulars: payPart,
          jobNo,
          staffName: staff,
          debit: 0,
          credit: directPaid,
        });
      }
    });

    // 2. SALES (SL)
    const branchSales = erpStore.sales.filter(
      (s) =>
        !s.isDeleted &&
        s.status !== 'cancelled' &&
        s.status !== 'draft' &&
        s.status !== 'held' &&
        erpStore.isSameBranch(s.branchId, selectedBranchId)
    );

    branchSales.forEach((s) => {
      const dateYmd = getRecordQatarDateKey(s.saleDate, s.createdAt) || getQatarTodayYmd();
      const sortTs = Date.parse(s.createdAt || `${dateYmd}T10:00:00Z`) || 0;
      const customerAcc = (s.customerName || 'WALK-IN CUSTOMER').trim().toUpperCase();
      const isCredit = s.paymentMethod === 'credit' || s.balance > 0;
      const particulars = `${isCredit ? 'Credit Sale' : 'Sales Invoice'} :: Inv: ${s.invoiceNumber}`;
      const jobNo = s.category ? s.category.toUpperCase() : '';
      const staff = s.employeeName || s.createdBy || 'Salesman';
      const amt = Number(s.grandTotal || 0);

      if (amt > 0) {
        rows.push({
          id: `sl-dr-${s.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs,
          type: 'SL',
          refNo: s.invoiceNumber,
          accountNo: resolveAccountNo(customerAcc, s.customerId),
          accountName: customerAcc,
          accountCategory: 'party',
          partyId: s.customerId,
          particulars,
          jobNo,
          staffName: staff,
          debit: amt,
          credit: 0,
        });
        rows.push({
          id: `sl-cr-${s.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 1,
          type: 'SL',
          refNo: s.invoiceNumber,
          accountNo: resolveAccountNo('SALES REVENUE'),
          accountName: 'SALES REVENUE',
          accountCategory: 'ledger',
          particulars,
          jobNo,
          staffName: staff,
          debit: 0,
          credit: amt,
        });
      }

      const paid = Number(s.paidAmount || 0);
      if (paid > 0.01) {
        const recAcc =
          s.paymentMethod === 'card'
            ? 'CARD / POS BANK'
            : s.paymentMethod === 'bank_transfer'
            ? 'BANK ACCOUNT'
            : 'MAIN CASH';
        const recPart = `Sales Receipt :: Inv: ${s.invoiceNumber} (${s.paymentMethod.toUpperCase()})`;
        rows.push({
          id: `sl-rc-dr-${s.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 2,
          type: 'CR',
          refNo: s.invoiceNumber,
          accountNo: resolveAccountNo(recAcc),
          accountName: recAcc,
          accountCategory: 'ledger',
          particulars: recPart,
          jobNo,
          staffName: staff,
          debit: paid,
          credit: 0,
        });
        rows.push({
          id: `sl-rc-cr-${s.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 3,
          type: 'CR',
          refNo: s.invoiceNumber,
          accountNo: resolveAccountNo(customerAcc, s.customerId),
          accountName: customerAcc,
          accountCategory: 'party',
          partyId: s.customerId,
          particulars: recPart,
          jobNo,
          staffName: staff,
          debit: 0,
          credit: paid,
        });
      }
    });

    // 3. PAYMENT VOUCHERS (PY)
    branchPVs.forEach((pv) => {
      const dateYmd = getRecordQatarDateKey(pv.date, pv.createdAt) || getQatarTodayYmd();
      const sortTs = Date.parse(pv.createdAt || `${dateYmd}T11:00:00Z`) || 0;
      const supplierAcc = (pv.supplierName || 'SUPPLIER ACCOUNT').trim().toUpperCase();
      const paySourceAcc = (
        pv.cashOrBankAccount ||
        (pv.paymentMode === 'bank_transfer' ? 'BANK ACCOUNT' : 'MAIN CASH')
      )
        .trim()
        .toUpperCase();
      const refDetail = pv.purchaseReference
        ? ` :: Ref: ${pv.purchaseReference}`
        : pv.beingFor
        ? ` :: ${pv.beingFor}`
        : '';
      const particulars = `Payment Voucher :: ${pv.pvNumber}${refDetail}`;
      const jobNo = pv.jobNo || pv.costCenter || '';
      const staff = pv.employeeName || pv.preparedBy || pv.createdBy || 'Staff';
      const amt = Number(pv.amount || 0);

      if (amt > 0) {
        rows.push({
          id: `py-dr-${pv.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs,
          type: 'PY',
          refNo: pv.pvNumber,
          accountNo: resolveAccountNo(supplierAcc, pv.supplierId),
          accountName: supplierAcc,
          accountCategory: 'party',
          partyId: pv.supplierId,
          particulars,
          jobNo,
          staffName: staff,
          debit: amt,
          credit: 0,
        });
        rows.push({
          id: `py-cr-${pv.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 1,
          type: 'PY',
          refNo: pv.pvNumber,
          accountNo: resolveAccountNo(paySourceAcc),
          accountName: paySourceAcc,
          accountCategory: 'ledger',
          particulars,
          jobNo,
          staffName: staff,
          debit: 0,
          credit: amt,
        });
      }
    });

    // 4. STANDALONE PARTY TRANSACTIONS (CR / Adjustments)
    erpStore.partyTransactions
      .filter((pt) => erpStore.isSameBranch(pt.branchId, selectedBranchId))
      .forEach((pt) => {
        if (pt.type !== 'payment_received' && pt.type !== 'adjustment') return;
        const party = partyById.get(pt.partyId);
        const partyAcc = (party?.name || 'PARTY ACCOUNT').trim().toUpperCase();
        const dateYmd = getRecordQatarDateKey(pt.date, pt.createdAt) || getQatarTodayYmd();
        const sortTs = Date.parse(pt.createdAt || `${dateYmd}T12:00:00Z`) || 0;
        const amt = Math.abs(Number(pt.amount || 0));
        if (amt <= 0) return;
        const refNo = pt.referenceInvoice || pt.id.slice(-6).toUpperCase();
        const staff = pt.createdBy || 'Staff';

        if (pt.type === 'payment_received') {
          const particulars = `Customer Receipt :: ${pt.referenceInvoice || pt.notes || 'Due Collection'}`;
          rows.push({
            id: `cr-dr-${pt.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs,
            type: 'CR',
            refNo,
            accountNo: resolveAccountNo('MAIN CASH'),
            accountName: 'MAIN CASH',
            accountCategory: 'ledger',
            particulars,
            jobNo: '',
            staffName: staff,
            debit: amt,
            credit: 0,
          });
          rows.push({
            id: `cr-cr-${pt.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs: sortTs + 1,
            type: 'CR',
            refNo,
            accountNo: resolveAccountNo(partyAcc, pt.partyId),
            accountName: partyAcc,
            accountCategory: 'party',
            partyId: pt.partyId,
            particulars,
            jobNo: '',
            staffName: staff,
            debit: 0,
            credit: amt,
          });
        } else {
          const particulars = `Account Adjustment :: ${pt.notes || refNo}`;
          const isDr = pt.amount >= 0;
          rows.push({
            id: `adj-1-${pt.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs,
            type: isDr ? 'SL' : 'CR',
            refNo,
            accountNo: resolveAccountNo(partyAcc, pt.partyId),
            accountName: partyAcc,
            accountCategory: 'party',
            partyId: pt.partyId,
            particulars,
            jobNo: '',
            staffName: staff,
            debit: isDr ? amt : 0,
            credit: isDr ? 0 : amt,
          });
          rows.push({
            id: `adj-2-${pt.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs: sortTs + 1,
            type: isDr ? 'SL' : 'CR',
            refNo,
            accountNo: resolveAccountNo('ACCOUNT ADJUSTMENT'),
            accountName: 'ACCOUNT ADJUSTMENT',
            accountCategory: 'ledger',
            particulars,
            jobNo: '',
            staffName: staff,
            debit: isDr ? 0 : amt,
            credit: isDr ? amt : 0,
          });
        }
      });

    // 5. SALES RETURNS (SR)
    erpStore.salesReturns
      .filter((sr) => erpStore.isSameBranch(sr.branchId, selectedBranchId))
      .forEach((sr) => {
        const dateYmd = getRecordQatarDateKey(sr.returnDate, sr.createdAt) || getQatarTodayYmd();
        const sortTs = Date.parse(sr.createdAt || `${dateYmd}T13:00:00Z`) || 0;
        const customerAcc = (sr.customerName || 'WALK-IN CUSTOMER').trim().toUpperCase();
        const amt = Number(sr.totalRefund || 0);
        if (amt <= 0) return;
        const particulars = `Sales Return :: ${sr.returnNumber} (Inv: ${sr.originalInvoiceNumber})`;
        const staff = sr.processedBy || 'Staff';
        rows.push({
          id: `sr-dr-${sr.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs,
          type: 'SR',
          refNo: sr.returnNumber,
          accountNo: resolveAccountNo('SALES RETURNS'),
          accountName: 'SALES RETURNS',
          accountCategory: 'ledger',
          particulars,
          jobNo: sr.originalInvoiceNumber || '',
          staffName: staff,
          debit: amt,
          credit: 0,
        });
        rows.push({
          id: `sr-cr-${sr.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 1,
          type: 'SR',
          refNo: sr.returnNumber,
          accountNo: resolveAccountNo(customerAcc, sr.customerId),
          accountName: customerAcc,
          accountCategory: 'party',
          partyId: sr.customerId,
          particulars,
          jobNo: sr.originalInvoiceNumber || '',
          staffName: staff,
          debit: 0,
          credit: amt,
        });
      });

    // 6. PURCHASE RETURNS (PRN)
    erpStore.purchaseReturns
      .filter((pr) => erpStore.isSameBranch(pr.branchId, selectedBranchId))
      .forEach((pr) => {
        const dateYmd = getRecordQatarDateKey(pr.returnDate, pr.createdAt) || getQatarTodayYmd();
        const sortTs = Date.parse(pr.createdAt || `${dateYmd}T14:00:00Z`) || 0;
        const supplierAcc = (pr.supplierName || 'SUPPLIER ACCOUNT').trim().toUpperCase();
        const amt = Number(pr.returnAmount || 0);
        if (amt <= 0) return;
        const particulars = `Purchase Return :: ${pr.returnNumber} (Ref: ${pr.originalPurchaseNumber})`;
        const staff = pr.processedBy || 'Staff';
        rows.push({
          id: `prn-dr-${pr.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs,
          type: 'PRN',
          refNo: pr.returnNumber,
          accountNo: resolveAccountNo(supplierAcc, pr.supplierId),
          accountName: supplierAcc,
          accountCategory: 'party',
          partyId: pr.supplierId,
          particulars,
          jobNo: pr.originalPurchaseNumber || '',
          staffName: staff,
          debit: amt,
          credit: 0,
        });
        rows.push({
          id: `prn-cr-${pr.id}`,
          branchId: selectedBranchId,
          branchName: activeBranchLabel,
          date: dateYmd,
          sortTs: sortTs + 1,
          type: 'PRN',
          refNo: pr.returnNumber,
          accountNo: resolveAccountNo('PURCHASE RETURNS'),
          accountName: 'PURCHASE RETURNS',
          accountCategory: 'ledger',
          particulars,
          jobNo: pr.originalPurchaseNumber || '',
          staffName: staff,
          debit: 0,
          credit: amt,
        });
      });

    // 7. DIRECT CASHBOOK EXPENSES, STAFF SALARY/ADVANCES & OTHER RECEIPTS (EX / CR)
    const mirroredCategories = new Set([
      'sale',
      'purchase',
      'supplier_payment',
      'customer_payment',
      'refund',
    ]);
    erpStore.cashbook
      .filter(
        (c) =>
          !c.isDeleted &&
          erpStore.isSameBranch(c.branchId, selectedBranchId) &&
          (c.referenceType === 'direct' ||
            c.referenceType === 'salary' ||
            c.referenceType === 'advance' ||
            (!c.referenceType && !mirroredCategories.has(c.category)))
      )
      .forEach((c) => {
        const dateYmd = getRecordQatarDateKey(c.date, c.createdAt) || getQatarTodayYmd();
        const sortTs = Date.parse(c.createdAt || `${dateYmd}T15:00:00Z`) || 0;
        const amt = Number(c.amount || 0);
        if (amt <= 0) return;
        const refNo = c.voucherNumber || c.id.slice(-6).toUpperCase();
        const staff = c.employeeName || c.createdBy || 'Staff';
        const cashAcc =
          c.paymentMethod === 'bank_transfer'
            ? 'BANK ACCOUNT'
            : c.paymentMethod === 'card'
            ? 'CARD / POS BANK'
            : 'MAIN CASH';
        const catLabel = (c.category || 'GENERAL').replace(/_/g, ' ').toUpperCase();

        if (c.type === 'cash_out') {
          const isStaffAccount =
            (c.referenceType === 'salary' ||
              c.referenceType === 'advance' ||
              c.category === 'salary' ||
              c.category === 'staff_advance') &&
            Boolean(c.partyName || c.employeeName);
          const debitAcc = isStaffAccount
            ? `STAFF :: ${(c.partyName || c.employeeName || 'STAFF').trim().toUpperCase()}`
            : `EXPENSE - ${catLabel}`;
          const particulars = `${catLabel} :: ${c.description || refNo}`;
          rows.push({
            id: `ex-dr-${c.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs,
            type: 'EX',
            refNo,
            accountNo: resolveAccountNo(debitAcc),
            accountName: debitAcc,
            accountCategory: isStaffAccount ? 'staff' : 'ledger',
            particulars,
            jobNo: c.partyName || '',
            staffName: staff,
            debit: amt,
            credit: 0,
          });
          rows.push({
            id: `ex-cr-${c.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs: sortTs + 1,
            type: 'EX',
            refNo,
            accountNo: resolveAccountNo(cashAcc),
            accountName: cashAcc,
            accountCategory: 'ledger',
            particulars,
            jobNo: c.partyName || '',
            staffName: staff,
            debit: 0,
            credit: amt,
          });
        } else {
          const incAcc = c.partyName
            ? c.partyName.trim().toUpperCase()
            : `INCOME - ${catLabel}`;
          const particulars = `Receipt (${catLabel}) :: ${c.description || refNo}`;
          rows.push({
            id: `inc-dr-${c.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs,
            type: 'CR',
            refNo,
            accountNo: resolveAccountNo(cashAcc),
            accountName: cashAcc,
            accountCategory: 'ledger',
            particulars,
            jobNo: '',
            staffName: staff,
            debit: amt,
            credit: 0,
          });
          rows.push({
            id: `inc-cr-${c.id}`,
            branchId: selectedBranchId,
            branchName: activeBranchLabel,
            date: dateYmd,
            sortTs: sortTs + 1,
            type: 'CR',
            refNo,
            accountNo: resolveAccountNo(incAcc),
            accountName: incAcc,
            accountCategory: c.partyName ? 'party' : 'ledger',
            particulars,
            jobNo: '',
            staffName: staff,
            debit: 0,
            credit: amt,
          });
        }
      });

    rows.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.sortTs - b.sortTs;
    });

    // Dynamically assemble ALL available accounts in selectedBranchId (Parties + Staff + Ledger accounts — zero hardcoded lists)
    const accMap = new Map<string, DynamicAccountOption>();
    branchParties.forEach((p) => {
      const upper = p.name.trim().toUpperCase();
      accMap.set(upper, {
        accountName: upper,
        accountNo: resolveAccountNo(upper, p.id),
        accountCategory: 'party',
        partyId: p.id,
        partyType: p.type,
        openingBalance: Number(p.openingBalance || 0),
      });
    });
    branchEmployees.forEach((emp) => {
      const staffAcc = `STAFF :: ${emp.name.trim().toUpperCase()}`;
      if (!accMap.has(staffAcc)) {
        accMap.set(staffAcc, {
          accountName: staffAcc,
          accountNo: resolveAccountNo(staffAcc),
          accountCategory: 'staff',
          partyType: 'staff',
          openingBalance: 0,
        });
      }
    });
    rows.forEach((r) => {
      if (!accMap.has(r.accountName)) {
        const p = r.partyId ? partyById.get(r.partyId) : partyByName.get(r.accountName);
        const isStaff =
          r.accountCategory === 'staff' ||
          r.accountName.startsWith('STAFF :: ') ||
          staffNameSet.has(r.accountName);
        accMap.set(r.accountName, {
          accountName: r.accountName,
          accountNo: r.accountNo,
          accountCategory: isStaff ? 'staff' : p ? 'party' : r.accountCategory,
          partyId: p?.id,
          partyType: isStaff ? 'staff' : p?.type || 'ledger',
          openingBalance: Number(p?.openingBalance || 0),
        });
      }
    });
    const options = Array.from(accMap.values()).sort((a, b) =>
      a.accountName.localeCompare(b.accountName)
    );

    const inDateBounds = (ymd: string) => {
      if (fromDate && ymd < fromDate) return false;
      if (toDate && ymd > toDate) return false;
      return true;
    };

    // Staff-wise Summary strictly for selectedBranchId
    const staffMap = new Map<
      string,
      {
        staffName: string;
        role: string;
        sales: number;
        purchases: number;
        credit: number;
        payments: number;
        txCount: number;
      }
    >();

    branchEmployees.forEach((emp) => {
      staffMap.set(emp.name.trim().toUpperCase(), {
        staffName: emp.name,
        role: formatRoleLabel(emp.role),
        sales: 0,
        purchases: 0,
        credit: 0,
        payments: 0,
        txCount: 0,
      });
    });

    const ensureStaff = (name: string) => {
      const key = (name || 'SYSTEM').trim().toUpperCase();
      if (!staffMap.has(key)) {
        staffMap.set(key, {
          staffName: name || 'System',
          role: 'Staff',
          sales: 0,
          purchases: 0,
          credit: 0,
          payments: 0,
          txCount: 0,
        });
      }
      return staffMap.get(key)!;
    };

    branchSales.forEach((s) => {
      const d = getRecordQatarDateKey(s.saleDate, s.createdAt);
      if (!inDateBounds(d)) return;
      const entry = ensureStaff(s.employeeName || s.createdBy || 'Salesman');
      entry.sales += Number(s.grandTotal || 0);
      entry.credit += Number(s.balance || 0);
      entry.payments += Number(s.paidAmount || 0);
      entry.txCount += 1;
    });

    branchPurchases.forEach((p) => {
      const d = getRecordQatarDateKey(p.purchaseDate, p.createdAt);
      if (!inDateBounds(d)) return;
      const entry = ensureStaff(p.employeeName || p.salesman || p.createdBy || 'Staff');
      entry.purchases += Number(p.totalAmount || 0);
      entry.credit += Number(p.balance || 0);
      entry.txCount += 1;
    });

    branchPVs.forEach((pv) => {
      const d = getRecordQatarDateKey(pv.date, pv.createdAt);
      if (!inDateBounds(d)) return;
      const entry = ensureStaff(pv.employeeName || pv.preparedBy || pv.createdBy || 'Staff');
      entry.payments += Number(pv.amount || 0);
      entry.txCount += 1;
    });

    const staffList = Array.from(staffMap.values()).sort(
      (a, b) => b.sales + b.purchases + b.payments - (a.sales + a.purchases + a.payments)
    );

    // Party-wise Summary strictly for selectedBranchId
    const partyTotalsMap = new Map<
      string,
      {
        accountName: string;
        accountNo: string;
        partyType: 'customer' | 'supplier' | 'both' | 'staff' | 'ledger';
        opening: number;
        debit: number;
        credit: number;
        txCount: number;
      }
    >();

    options
      .filter((o) => o.accountCategory === 'party')
      .forEach((o) => {
        partyTotalsMap.set(o.accountName, {
          accountName: o.accountName,
          accountNo: o.accountNo,
          partyType: o.partyType || 'customer',
          opening: o.openingBalance,
          debit: 0,
          credit: 0,
          txCount: 0,
        });
      });

    rows.forEach((r) => {
      if (r.accountCategory !== 'party') return;
      if (!inDateBounds(r.date)) return;
      if (!partyTotalsMap.has(r.accountName)) {
        const opt = accMap.get(r.accountName);
        partyTotalsMap.set(r.accountName, {
          accountName: r.accountName,
          accountNo: r.accountNo,
          partyType: opt?.partyType || 'customer',
          opening: opt?.openingBalance || 0,
          debit: 0,
          credit: 0,
          txCount: 0,
        });
      }
      const item = partyTotalsMap.get(r.accountName)!;
      item.debit += r.debit;
      item.credit += r.credit;
      item.txCount += 1;
    });

    const partyList = Array.from(partyTotalsMap.values()).sort(
      (a, b) =>
        Math.abs(b.debit - b.credit) +
        b.debit +
        b.credit -
        (Math.abs(a.debit - a.credit) + a.debit + a.credit)
    );

    return {
      allBranchRows: rows,
      accountOptions: options,
      staffSummary: staffList,
      partySummary: partyList,
    };
  }, [
    selectedBranchId,
    activeBranchLabel,
    branchParties,
    branchEmployees,
    fromDate,
    toDate,
    erpStore.purchases,
    erpStore.sales,
    erpStore.paymentVouchers,
    erpStore.partyTransactions,
    erpStore.salesReturns,
    erpStore.purchaseReturns,
    erpStore.cashbook,
    erpStore.parties,
    tick,
  ]);

  // Filter rows and dynamically recalculate Opening, Debit, Credit, Closing Balance for active Branch + Account + Date Range
  const { filteredRows, bfDebit, bfCredit, totals } = useMemo(() => {
    const qChar = accountCharSearch.trim().toLowerCase();
    const qAccNo = accountNoFilter.trim().toLowerCase();
    const qPart = particularsSearch.trim().toLowerCase();
    const qAmt = amountSearch.trim().replace(/,/g, '');
    const qStaff = staffFilter.trim().toUpperCase();

    const selectedStaffName = selectedAccountName.startsWith('STAFF :: ')
      ? selectedAccountName.replace('STAFF :: ', '').trim().toUpperCase()
      : '';

    const matchesNonDateFilters = (r: LedgerRow): boolean => {
      if (docTypeFilter !== 'ALL' && r.type !== docTypeFilter) return false;
      if (selectedAccountName) {
        if (selectedStaffName) {
          const matchesStaffRow =
            r.accountName === selectedAccountName ||
            r.staffName.trim().toUpperCase() === selectedStaffName;
          if (!matchesStaffRow) return false;
        } else if (r.accountName !== selectedAccountName) {
          return false;
        }
      }
      if (qAccNo && !r.accountNo.toLowerCase().includes(qAccNo)) return false;
      if (
        qChar &&
        !r.accountName.toLowerCase().includes(qChar) &&
        !r.accountNo.toLowerCase().includes(qChar)
      ) {
        return false;
      }
      if (
        qPart &&
        !r.particulars.toLowerCase().includes(qPart) &&
        !r.refNo.toLowerCase().includes(qPart) &&
        !r.jobNo.toLowerCase().includes(qPart)
      ) {
        return false;
      }
      if (qAmt) {
        const drStr = r.debit.toFixed(2);
        const crStr = r.credit.toFixed(2);
        if (!drStr.includes(qAmt) && !crStr.includes(qAmt)) return false;
      }
      if (qStaff && r.staffName.trim().toUpperCase() !== qStaff) return false;
      return true;
    };

    let priorDr = 0;
    let priorCr = 0;

    if (!noOpForBalance && selectedAccountName) {
      const opt = accountOptions.find((o) => o.accountName === selectedAccountName);
      if (opt && opt.openingBalance !== 0) {
        if (opt.openingBalance > 0) priorDr += opt.openingBalance;
        else priorCr += Math.abs(opt.openingBalance);
      }
    }

    const result: LedgerRow[] = [];
    for (const r of allBranchRows) {
      if (!matchesNonDateFilters(r)) continue;
      if (fromDate && r.date < fromDate) {
        if (!noOpForBalance) {
          priorDr += r.debit;
          priorCr += r.credit;
        }
        continue;
      }
      if (toDate && r.date > toDate) continue;
      result.push(r);
    }

    let totalDebit = 0;
    let totalCredit = 0;
    for (const r of result) {
      totalDebit += r.debit;
      totalCredit += r.credit;
    }

    const bfDr = noOpForBalance ? 0 : Number(priorDr.toFixed(2));
    const bfCr = noOpForBalance ? 0 : Number(priorCr.toFixed(2));
    const openingNet = Number((bfDr - bfCr).toFixed(2));
    const totalDebitPlusOp = Number((totalDebit + bfDr).toFixed(2));
    const totalCreditPlusOp = Number((totalCredit + bfCr).toFixed(2));
    const balance = Number((totalDebitPlusOp - totalCreditPlusOp).toFixed(2));

    return {
      filteredRows: result,
      bfDebit: bfDr,
      bfCredit: bfCr,
      totals: {
        openingNet,
        totalDebit: Number(totalDebit.toFixed(2)),
        totalCredit: Number(totalCredit.toFixed(2)),
        totalDebitPlusOp,
        totalCreditPlusOp,
        balance,
      },
    };
  }, [
    allBranchRows,
    accountOptions,
    docTypeFilter,
    selectedAccountName,
    accountNoFilter,
    accountCharSearch,
    particularsSearch,
    amountSearch,
    staffFilter,
    fromDate,
    toDate,
    noOpForBalance,
  ]);

  // Strictly evaluate Statement OK status per (Branch + Account + Date Range) — ZERO cross-account bleeding
  const getExactVerification = (accountName: string): StatementVerificationRecord | undefined => {
    const key = makeScopeKey(selectedBranchId, accountName, fromDate, toDate);
    return verificationByScopeKey.get(key);
  };

  const activeScopeKey = makeScopeKey(selectedBranchId, selectedAccountName || '__ALL__', fromDate, toDate);
  const currentScopeVerification = verificationByScopeKey.get(activeScopeKey);

  // Open compact Password Verification Modal for the selected dynamic account (or a specific row's account)
  const openPasswordVerifyModal = (overrideAccountName?: string) => {
    if (!canVerifyStatement) return;
    const chosenAccount =
      overrideAccountName !== undefined ? overrideAccountName : selectedAccountName;
    const isCompleteList = !chosenAccount;

    if (isCompleteList) {
      setVerifyModal({
        accountName: 'ALL ACCOUNTS (COMPLETE LIST)',
        accountNo: activeBranch?.branchCode || 'BRANCH',
        openingBalance: totals.openingNet,
        debit: totals.totalDebit,
        credit: totals.totalCredit,
        closingBalance: totals.balance,
        isCompleteList: true,
      });
    } else {
      const opt = accountOptions.find((o) => o.accountName === chosenAccount);
      const selectedStaffName = chosenAccount.startsWith('STAFF :: ')
        ? chosenAccount.replace('STAFF :: ', '').trim().toUpperCase()
        : '';

      let priorDr = !noOpForBalance && (opt?.openingBalance || 0) > 0 ? opt!.openingBalance : 0;
      let priorCr =
        !noOpForBalance && (opt?.openingBalance || 0) < 0 ? Math.abs(opt!.openingBalance) : 0;
      let dr = 0;
      let cr = 0;

      for (const r of allBranchRows) {
        const matches = selectedStaffName
          ? r.accountName === chosenAccount || r.staffName.trim().toUpperCase() === selectedStaffName
          : r.accountName === chosenAccount;
        if (!matches) continue;
        if (fromDate && r.date < fromDate) {
          if (!noOpForBalance) {
            priorDr += r.debit;
            priorCr += r.credit;
          }
          continue;
        }
        if (toDate && r.date > toDate) continue;
        dr += r.debit;
        cr += r.credit;
      }

      const opNet = Number((priorDr - priorCr).toFixed(2));
      const closing = Number((priorDr + dr - (priorCr + cr)).toFixed(2));

      setVerifyModal({
        accountName: chosenAccount,
        accountNo: opt?.accountNo || 'ACC',
        openingBalance: opNet,
        debit: Number(dr.toFixed(2)),
        credit: Number(cr.toFixed(2)),
        closingBalance: closing,
        isCompleteList: false,
      });
    }

    setPasswordInput('');
    setShowPassword(false);
    setVerifyRemark('');
    setVerifyError(null);
  };

  // Authenticate logged-in user (Admin or Salesman) with their valid account password before confirming Statement OK
  const handleAuthenticateAndConfirm = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!verifyModal || !canVerifyStatement || verifyingBusy) return;

    const entered = passwordInput.trim();
    if (!entered) {
      setVerifyError('Invalid Password');
      passwordInputRef.current?.focus();
      return;
    }

    setVerifyingBusy(true);
    setVerifyError(null);

    try {
      const latestRecord =
        erpStore.employees.find((emp) => emp.id === currentUser.id && !emp.isDeleted) ||
        currentUser;

      let passwordValid = false;
      if (isAdmin) {
        const res = await verifyAdminPasswordSecurely({
          currentUser: latestRecord,
          password: entered,
          resolveLatestAdminRecord: (uid) =>
            erpStore.employees.find((emp) => emp.id === uid && !emp.isDeleted),
        });
        passwordValid = res.verified;
        if (!passwordValid && res.locked) {
          setVerifyError(res.error || 'Invalid Password');
          setVerifyingBusy(false);
          return;
        }
      } else {
        // Verify logged-in Salesman / Staff account password strictly against their latest active profile
        if (latestRecord.status === 'active' && !latestRecord.isDeleted) {
          passwordValid =
            verifySecret(entered, latestRecord.passwordHash, latestRecord.pin) ||
            Boolean(
              latestRecord.pinHash &&
                verifySecret(entered, latestRecord.pinHash, latestRecord.pin)
            );
        }
      }

      if (!passwordValid) {
        setVerifyError('Invalid Password');
        passwordInputRef.current?.focus();
        passwordInputRef.current?.select();
        setVerifyingBusy(false);
        return;
      }

      // Password verified — persist Statement OK & dispatch instant real-time notification to ALL Admins & Supervisors
      const nowIso = new Date().toISOString();
      const formattedTs = formatQatarDateTime(nowIso);
      const roleLabel = formatRoleLabel(currentUser.role);
      const accountKeyName = verifyModal.isCompleteList ? '__ALL__' : verifyModal.accountName;
      const scopeKey = makeScopeKey(selectedBranchId, accountKeyName, fromDate, toDate);
      const periodLabel =
        fromDate || toDate
          ? `${fromDate || 'Beginning'} to ${toDate || getQatarTodayYmd()}`
          : 'All Dates';
      const balSuffix =
        Math.abs(verifyModal.closingBalance) < 0.005
          ? ''
          : verifyModal.closingBalance > 0
          ? ' Dr'
          : ' Cr';
      const formattedClosing = `QAR ${formatNum(Math.abs(verifyModal.closingBalance))}${balSuffix}`;

      const notificationMessage = `Statement OK by ${currentUser.name} (${roleLabel}) · Account: ${verifyModal.accountName} (${verifyModal.accountNo}) · Branch: ${activeBranchLabel} · Period: ${periodLabel} · Closing Balance: ${formattedClosing} · Verified: ${formattedTs}`;

      // Target ALL active Admins and Supervisors across the organization so their NotificationBell unread badge updates immediately
      const adminAndSupervisors = erpStore.employees.filter(
        (emp) =>
          !emp.isDeleted &&
          emp.status === 'active' &&
          (isAdminRole(emp.role) || emp.role === 'supervisor')
      );
      const targetUserIds = adminAndSupervisors.map((emp) => emp.id);
      const targetBranchIds = Array.from(
        new Set([
          selectedBranchId,
          ...adminAndSupervisors
            .map((emp) => emp.branchId)
            .filter((bid): bid is string => Boolean(bid && bid !== 'ALL')),
        ])
      );

      const emitted = erpStore.emitRichNotification({
        type: 'statement_hisab_ok',
        title: `Statement OK — ${activeBranchLabel}`,
        activityName: `Statement OK · ${verifyModal.accountName}`,
        message: notificationMessage,
        transactionNumber: verifyModal.accountNo,
        amount: Math.abs(verifyModal.closingBalance),
        fromBranchName: activeBranchLabel,
        toBranchName: 'Admin & Supervisor',
        branchId: selectedBranchId,
        branchName: activeBranchLabel,
        employeeName: `${currentUser.name} (${roleLabel})`,
        userName: currentUser.name,
        userId: currentUser.id,
        currentStatus: 'OK / VERIFIED',
        targetRoles: ['super_admin', 'owner', 'branch_admin', 'supervisor'],
        targetUserIds,
        targetBranchIds,
        targetModule: 'party_statement',
        targetRecordId: scopeKey,
        actionStatus: 'confirmed',
        actionBy: currentUser.name,
        actionAt: nowIso,
        actionReason: verifyRemark.trim()
          ? `${periodLabel} · ${verifyRemark.trim()}`
          : periodLabel,
      });

      erpStore.addAuditLog(
        'STATEMENT_OK_VERIFIED',
        'party_statement',
        scopeKey,
        `${notificationMessage}${verifyRemark.trim() ? ` | Note: ${verifyRemark.trim()}` : ''}`,
        currentUser.name,
        currentUser.role,
        selectedBranchId,
        'pending',
        'verified_ok',
        verifyRemark.trim() || undefined
      );

      const newRecord: StatementVerificationRecord = {
        id: emitted.id,
        scopeKey,
        branchId: selectedBranchId,
        branchName: activeBranchLabel,
        accountName: accountKeyName,
        accountNo: verifyModal.accountNo,
        fromDate,
        toDate,
        periodLabel,
        verifiedBy: currentUser.name,
        verifiedByRole: roleLabel,
        verifiedAt: nowIso,
        closingBalance: verifyModal.closingBalance,
        remark: verifyRemark.trim() || undefined,
        notificationMessage,
      };

      const nextLocal = [newRecord, ...localVerifications];
      setLocalVerifications(nextLocal);
      saveLocalVerifications(nextLocal);

      setLiveBanner({
        message: `Notification sent to Admin & Supervisor: ${notificationMessage}`,
        timestamp: nowIso,
      });

      setVerifyModal(null);
      setPasswordInput('');
      setVerifyRemark('');
      setVerifyError(null);
    } finally {
      setVerifyingBusy(false);
    }
  };

  // CSV Export strictly for the active branch's filtered rows
  const handleExportCsv = () => {
    const headers = [
      'Branch',
      'Date',
      'Type',
      'Ref. No.',
      'Account No.',
      'Account Name',
      'Particulars',
      'Job No.',
      'Staff',
      'Debit',
      'Credit',
      'Status',
    ];
    const escapeCsv = (val: string | number) => {
      const str = String(val ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const csvRows = [
      headers.join(','),
      ...filteredRows.map((r) => {
        const ver = getExactVerification(r.accountName);
        return [
          r.branchName,
          r.date,
          r.type,
          r.refNo,
          r.accountNo,
          r.accountName,
          r.particulars,
          r.jobNo,
          r.staffName,
          r.debit.toFixed(2),
          r.credit.toFixed(2),
          ver ? 'OK / Verified' : 'Pending',
        ]
          .map(escapeCsv)
          .join(',');
      }),
      '',
      [
        'TOTALS',
        activeBranchLabel,
        `Opening: ${totals.openingNet.toFixed(2)}`,
        `Total Debit: ${totals.totalDebit.toFixed(2)}`,
        `Total Credit: ${totals.totalCredit.toFixed(2)}`,
        `Total Debit + Op: ${totals.totalDebitPlusOp.toFixed(2)}`,
        `Total Credit + Op: ${totals.totalCreditPlusOp.toFixed(2)}`,
        `Closing Balance: ${totals.balance.toFixed(2)}`,
      ]
        .map(escapeCsv)
        .join(','),
    ];

    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const code = activeBranch?.branchCode || selectedBranchId;
    const rangeTag = fromDate || toDate ? `${fromDate || 'start'}_to_${toDate || 'end'}` : 'complete';
    link.download = `Statement_of_Account_${code}_${rangeTag}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const currencyCode = erpStore.settings.currency || 'QAR';
  const balanceSuffix =
    Math.abs(totals.balance) < 0.005 ? '' : totals.balance > 0 ? ' Dr' : ' Cr';
  const openingSuffix =
    Math.abs(totals.openingNet) < 0.005 ? '' : totals.openingNet > 0 ? ' Dr' : ' Cr';

  const activeAccountOption = useMemo(
    () => accountOptions.find((o) => o.accountName === selectedAccountName),
    [accountOptions, selectedAccountName]
  );

  // Group dynamic accounts cleanly for the <select> dropdown (Parties, Staff, Ledger)
  const groupedAccountOptions = useMemo(() => {
    const parties = accountOptions.filter((a) => a.accountCategory === 'party');
    const staff = accountOptions.filter((a) => a.accountCategory === 'staff');
    const ledger = accountOptions.filter((a) => a.accountCategory === 'ledger');
    return { parties, staff, ledger };
  }, [accountOptions]);

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#eef3f9] dark:bg-[#0d1526] text-slate-900 dark:text-slate-100">
      {/* =====================================================================
          1. FIXED TOP HEADER (Permanently locked at top — zero overlap/scroll)
         ===================================================================== */}
      <header className="shrink-0 z-20 flex flex-col">
        {/* Compact Title, Active Branch Context, Quick Utilities & Live Notification Bell */}
        <div className="bg-[#2b5797] dark:bg-[#162d52] text-white px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 border-b border-[#20457a] dark:border-slate-700">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-white/12 hover:bg-white/22 text-white whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('Back')}</span>
              </button>
            )}
            <FileSpreadsheet className="w-4 h-4 text-sky-200 shrink-0" />
            <h1 className="text-[12.5px] sm:text-[13.5px] font-semibold tracking-tight truncate">
              {t('Statement of Account')}
            </h1>
            <span className="hidden md:inline text-sky-200/70 text-xs">·</span>
            <span className="hidden md:inline text-[11.5px] text-sky-100 font-medium truncate">
              {activeBranchLabel}
              {activeBranch?.branchCode ? ` (${activeBranch.branchCode})` : ''}
            </span>
            {selectedAccountName && (
              <>
                <span className="hidden lg:inline text-sky-200/70 text-xs">·</span>
                <span className="hidden lg:inline text-[11.5px] text-amber-200 font-semibold truncate max-w-[260px]">
                  {selectedAccountName}
                  {activeAccountOption?.accountNo ? ` (${activeAccountOption.accountNo})` : ''}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden xl:inline text-[11px] text-sky-100/90 whitespace-nowrap">
              {filteredRows.length.toLocaleString()} {t('rows')} · {currencyCode}
            </span>

            <button
              type="button"
              onClick={() => setSummaryDrawerOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                summaryDrawerOpen
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white/12 hover:bg-white/22 text-white'
              }`}
              title="Toggle Staff, Party & Verification Summary Drawer"
            >
              <Users className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Summaries</span>
              {summaryDrawerOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronUp className="w-3 h-3" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setPrintPreviewOpen(true)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/12 hover:bg-white/22 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
              title="Print Statement"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Print</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/12 hover:bg-white/22 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
              title="Export CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Export</span>
            </button>

            {/* Live Top Notification Bell — instant unread badge for Admin & Supervisor */}
            <div className="shrink-0">
              <NotificationBell currentUser={currentUser} onNavigate={onNavigate} />
            </div>
          </div>
        </div>

        {/* Instant Real-Time Notification Confirmation Banner */}
        {liveBanner && (
          <div
            role="status"
            className="bg-emerald-700 text-white px-3 py-1.5 flex items-center justify-between gap-2 border-b border-emerald-800"
          >
            <div className="flex items-center gap-2 min-w-0 text-[11.5px]">
              <BellRing className="w-3.5 h-3.5 shrink-0 text-emerald-200" />
              <span className="font-medium truncate">{liveBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setLiveBanner(null)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded hover:bg-emerald-600 text-emerald-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Responsive Filter Toolbar (Wraps cleanly on small laptops, single crisp rows on wide screens) */}
        <div className="bg-[#e6effa] dark:bg-slate-900 border-b border-[#bdd1ea] dark:border-slate-700/80 px-2 sm:px-2.5 py-1.5 space-y-1.5">
          {/* Filter Row 1: Branch Switcher, Date Range + Presets, Doc Type, No OP, Reset */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Dynamic Branch Switcher (Strict Branch Isolation) */}
            <div className="flex items-center gap-1 bg-white dark:bg-slate-800 border border-[#9db9de] dark:border-slate-600 rounded px-2 h-[28px]">
              <Building2 className="w-3.5 h-3.5 text-[#8b1e24] dark:text-sky-400 shrink-0" />
              <label
                htmlFor="soa-branch-select"
                className="text-[11px] font-semibold text-[#8b1e24] dark:text-sky-300 whitespace-nowrap"
              >
                Branch:
              </label>
              {isAdmin ? (
                <select
                  id="soa-branch-select"
                  value={selectedBranchId}
                  onChange={(e) => handleSwitchBranch(e.target.value)}
                  className="bg-transparent text-[11.5px] font-bold text-[#8b1e24] dark:text-white focus:outline-none min-w-[130px] max-w-[210px] truncate"
                >
                  {availableBranches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {(br.name || br.shopName || br.branchCode).toUpperCase()} ({br.branchCode})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-[11.5px] font-bold text-[#8b1e24] dark:text-white whitespace-nowrap truncate max-w-[180px]">
                  {activeBranchLabel}
                </span>
              )}
            </div>

            {/* Date Range + 1 Month Quick Preset */}
            <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-slate-800 border border-[#b4cae6] dark:border-slate-600 rounded px-2 min-h-[28px] py-0.5">
              <Calendar className="w-3.5 h-3.5 text-[#2b5797] dark:text-sky-400 shrink-0" />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setActiveDatePreset('custom');
                }}
                aria-label="From Date"
                className="text-[11px] font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none w-[108px]"
              />
              <span className="text-[10.5px] text-slate-400">–</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setActiveDatePreset('custom');
                }}
                aria-label="To Date"
                className="text-[11px] font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none w-[108px]"
              />
              <div className="h-3.5 w-px bg-slate-300 dark:bg-slate-600 mx-0.5" />
              <button
                type="button"
                onClick={handleApplyMonthPreset}
                title={`Current Month (${defaultMonth.from} to ${defaultMonth.to})`}
                className={`px-1.5 py-0.5 rounded text-[10.5px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeDatePreset === 'month'
                    ? 'bg-[#2b5797] text-white'
                    : 'bg-[#eef4fc] dark:bg-slate-700 text-[#2b5797] dark:text-sky-300 hover:bg-[#dce8f8]'
                }`}
              >
                1 Month
              </button>
              <button
                type="button"
                onClick={handleApplyTodayPreset}
                className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  activeDatePreset === 'today'
                    ? 'bg-[#2b5797] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={handleClearDates}
                className={`px-1.5 py-0.5 rounded text-[10.5px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  activeDatePreset === 'all'
                    ? 'bg-[#2b5797] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                All
              </button>
            </div>

            {/* Doc. Type Filter */}
            <div className="flex items-center gap-1 bg-white dark:bg-slate-800 border border-[#b4cae6] dark:border-slate-600 rounded px-2 h-[28px]">
              <Filter className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />
              <select
                id="soa-doc-type"
                value={docTypeFilter}
                onChange={(e) => setDocTypeFilter(e.target.value as DocTypeCode)}
                aria-label="Document Type"
                className="bg-transparent text-[11px] font-semibold text-slate-900 dark:text-white focus:outline-none"
              >
                <option value="ALL">Type: ALL</option>
                <option value="PR">PR · Purchase</option>
                <option value="SL">SL · Sales</option>
                <option value="CR">CR · Receipt</option>
                <option value="PY">PY · Payment</option>
                <option value="SR">SR · Sales Return</option>
                <option value="PRN">PRN · Purchase Return</option>
                <option value="EX">EX · Expense</option>
              </select>
            </div>

            {/* No OP for Balance */}
            <label className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-[#b4cae6] dark:border-slate-600 rounded px-2 h-[28px] text-[11px] text-slate-800 dark:text-slate-200 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={noOpForBalance}
                onChange={(e) => setNoOpForBalance(e.target.checked)}
                className="rounded border-slate-400 text-[#2b5797] focus:ring-[#2b5797]"
              />
              <span>No OP</span>
            </label>

            {/* B/f Brought Forward Dr | Cr */}
            <div className="flex items-center gap-1.5 bg-[#f4f8fd] dark:bg-slate-800/90 border border-[#b4cae6] dark:border-slate-600 rounded px-2 h-[28px] ml-auto">
              <span className="text-[10.5px] font-bold text-[#2b5797] dark:text-sky-300">B/f</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200">
                {formatNum(bfDebit)}
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200">
                {formatNum(bfCredit)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleResetFilters}
              title="Reset all filters"
              className="inline-flex items-center gap-1 px-2 h-[28px] rounded bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-[#b4cae6] dark:border-slate-600 text-[11px] font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          {/* Filter Row 2: Dynamic Account Selector + Account No + Character Search + Particulars + Amount */}
          <div className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-12 gap-1.5 items-center">
            {/* Dynamic Account Selector (Loads ALL Party, Staff & Ledger accounts dynamically per active branch) */}
            <div className="col-span-2 sm:col-span-3 lg:col-span-4 flex items-center gap-1.5">
              <label
                htmlFor="soa-find-account"
                className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
              >
                Account:
              </label>
              <select
                id="soa-find-account"
                value={selectedAccountName}
                onChange={(e) => setSelectedAccountName(e.target.value)}
                className="w-full h-[27px] px-2 rounded border border-[#c7933b] dark:border-amber-600/70 bg-[#fff7e6] dark:bg-amber-950/30 text-[11.5px] font-semibold text-slate-900 dark:text-amber-100 focus:outline-none focus:ring-1 focus:ring-[#2b5797]"
              >
                <option value="">
                  All Dynamic Accounts ({accountOptions.length}) — Complete List
                </option>
                {groupedAccountOptions.parties.length > 0 && (
                  <optgroup label={`Parties / Customers & Suppliers (${groupedAccountOptions.parties.length})`}>
                    {groupedAccountOptions.parties.map((opt) => (
                      <option key={opt.accountName} value={opt.accountName}>
                        {opt.accountName} ({opt.accountNo})
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedAccountOptions.staff.length > 0 && (
                  <optgroup label={`Staff / Sales Accounts (${groupedAccountOptions.staff.length})`}>
                    {groupedAccountOptions.staff.map((opt) => (
                      <option key={opt.accountName} value={opt.accountName}>
                        {opt.accountName} ({opt.accountNo})
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedAccountOptions.ledger.length > 0 && (
                  <optgroup label={`Ledger / Cash & Revenue Accounts (${groupedAccountOptions.ledger.length})`}>
                    {groupedAccountOptions.ledger.map((opt) => (
                      <option key={opt.accountName} value={opt.accountName}>
                        {opt.accountName} ({opt.accountNo})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="col-span-1 sm:col-span-1 lg:col-span-1">
              <input
                type="text"
                value={accountNoFilter}
                onChange={(e) => setAccountNoFilter(e.target.value)}
                placeholder="Acc No."
                aria-label="Account Number"
                className="w-full h-[27px] px-2 rounded border border-[#b4cae6] dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#2b5797]"
              />
            </div>

            <div className="col-span-1 sm:col-span-2 lg:col-span-3 relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
              <input
                type="text"
                value={accountCharSearch}
                onChange={(e) => setAccountCharSearch(e.target.value)}
                placeholder="Search Account Name..."
                aria-label="Account Character Search"
                className="w-full h-[27px] pl-7 pr-2 rounded border border-[#b4cae6] dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-[#2b5797]"
              />
            </div>

            <div className="col-span-1 sm:col-span-4 lg:col-span-3">
              <input
                type="text"
                value={particularsSearch}
                onChange={(e) => setParticularsSearch(e.target.value)}
                placeholder="Particulars / Ref / Inv No..."
                aria-label="Particulars Search"
                className="w-full h-[27px] px-2 rounded border border-[#b4cae6] dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] text-slate-900 dark:text-white focus:outline-none focus:border-[#2b5797]"
              />
            </div>

            <div className="col-span-1 sm:col-span-2 lg:col-span-1">
              <input
                type="text"
                inputMode="decimal"
                value={amountSearch}
                onChange={(e) => setAmountSearch(e.target.value)}
                placeholder="Amount"
                aria-label="Amount Filter"
                className="w-full h-[27px] px-2 rounded border border-[#b4cae6] dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] font-mono tabular-nums text-right text-slate-900 dark:text-white focus:outline-none focus:border-[#2b5797]"
              />
            </div>
          </div>

          {staffFilter && (
            <div className="flex items-center justify-between bg-[#dce8f8] dark:bg-slate-800 px-2 py-0.5 rounded text-[11px] text-[#1e3f73] dark:text-sky-300">
              <span>
                Filtered by staff: <strong>{staffFilter}</strong> ({activeBranchLabel})
              </span>
              <button
                type="button"
                onClick={() => setStaffFilter('')}
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <X className="w-3 h-3" /> Clear
              </button>
            </div>
          )}
        </div>
      </header>

      {/* =====================================================================
          2. SCROLLABLE MIDDLE TABLE (ONLY this region scrolls vertically)
         ===================================================================== */}
      {/* Mobile Card View */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto p-2 space-y-2 bg-pink-50/30 dark:bg-[#0f172a]" data-erp-mobile-statement="true">
        {filteredRows.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-slate-500">
            No statement entries found for {selectedAccountName || activeBranchLabel}.
          </div>
        ) : (
          filteredRows.map((row) => {
            const isSelected = selectedRowId === row.id;
            const rowAccountVer = getExactVerification(row.accountName);
            return (
              <div
                key={row.id}
                onClick={() => setSelectedRowId(row.id)}
                className={`p-3 rounded-xl border space-y-1.5 text-xs ${
                  isSelected
                    ? 'bg-pink-50 dark:bg-pink-950/30 border-pink-400 dark:border-pink-600'
                    : 'bg-white dark:bg-slate-900 border-pink-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white break-words">{row.accountName}</div>
                    <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300">
                      {row.type} · {row.refNo} · {formatShortDate(row.date)}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] font-semibold text-slate-500">{row.branchName}</span>
                </div>
                {row.particulars && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words">{row.particulars}</div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-pink-100 dark:border-slate-800 font-mono text-[11px]">
                  <div className="flex gap-3">
                    {row.debit > 0 && <span className="font-bold text-slate-900 dark:text-white">Dr: {formatNum(row.debit)}</span>}
                    {row.credit > 0 && <span className="font-bold text-emerald-700 dark:text-emerald-400">Cr: {formatNum(row.credit)}</span>}
                  </div>
                  {rowAccountVer ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-sans font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> OK
                    </span>
                  ) : canVerifyStatement ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openPasswordVerifyModal(row.accountName);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-pink-600 hover:bg-pink-500 text-white text-[10px] font-sans font-bold"
                    >
                      <Lock className="w-2.5 h-2.5" /> Verify
                    </button>
                  ) : (
                    <span className="text-[10px] font-sans text-amber-700 dark:text-amber-400 font-medium">Pending</span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* PC Table View */}
      <div className="hidden md:block flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white dark:bg-[#0f172a]">
        <table className="w-full border-collapse text-left min-w-[980px]">
          <thead className="sticky top-0 z-10 shadow-xs">
            <tr className="bg-[#3366ad] dark:bg-[#1e3a6d] text-white select-none">
              <th className="py-1.5 px-2.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[136px]">
                Branch
              </th>
              <th className="py-1.5 px-2 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[80px]">
                Date
              </th>
              <th className="py-1.5 px-1.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[52px] text-center">
                Type
              </th>
              <th className="py-1.5 px-2 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[104px]">
                Ref. No.
              </th>
              <th className="py-1.5 px-2.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[205px]">
                Account Name
              </th>
              <th className="py-1.5 px-2.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px]">
                Particulars
              </th>
              <th className="py-1.5 px-2 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[96px]">
                Job No.
              </th>
              <th className="py-1.5 px-2.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[108px] text-right">
                Debit
              </th>
              <th className="py-1.5 px-2.5 border-r border-[#4e7ec2] dark:border-slate-700 font-semibold text-[11px] w-[108px] text-right">
                Credit
              </th>
              <th className="py-1.5 px-2 font-semibold text-[11px] w-[118px] text-center">
                Status
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#d9e4f2] dark:divide-slate-800 text-[12px]">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-14 text-center">
                  <div className="max-w-md mx-auto space-y-2 px-4">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      No statement entries found for {selectedAccountName || activeBranchLabel}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Every branch and dynamic account is strictly separated. Adjust the Account,
                      Date Range, or Branch selector to inspect records.
                    </p>
                    {(fromDate ||
                      toDate ||
                      docTypeFilter !== 'ALL' ||
                      selectedAccountName ||
                      accountCharSearch ||
                      particularsSearch ||
                      amountSearch ||
                      staffFilter) && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2b5797] hover:bg-[#23487d] text-white text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset Filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredRows.map((row, idx) => {
                const isSelected = selectedRowId === row.id;
                const rowAccountVer = getExactVerification(row.accountName);
                const isEven = idx % 2 === 1;

                return (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedRowId(row.id)}
                    className={`h-[33px] cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#e3effd] dark:bg-sky-950/60'
                        : isEven
                        ? 'bg-[#f6f9fd] dark:bg-slate-900/60'
                        : 'bg-white dark:bg-[#0f172a]'
                    }`}
                  >
                    <td
                      className={`px-2.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 text-[11px] font-semibold truncate max-w-[136px] ${
                        isSelected
                          ? 'bg-[#e29f3b] text-slate-950 font-bold'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                      title={row.branchName}
                    >
                      {row.branchName}
                    </td>

                    <td className="px-2 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono tabular-nums text-[11.5px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {formatShortDate(row.date)}
                    </td>

                    <td className="px-1.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono text-[11px] font-bold text-center text-[#1e4c8f] dark:text-sky-300 whitespace-nowrap">
                      {row.type}
                    </td>

                    <td
                      className="px-2 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono tabular-nums text-[11.5px] text-slate-800 dark:text-slate-200 truncate max-w-[104px]"
                      title={row.refNo}
                    >
                      {row.refNo}
                    </td>

                    <td className="px-2.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 max-w-[205px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedAccountName(
                            selectedAccountName === row.accountName ? '' : row.accountName
                          );
                        }}
                        title={`Switch to account ${row.accountName} (${row.accountNo})`}
                        className="text-left text-[11.5px] font-medium text-slate-900 dark:text-slate-100 hover:text-[#2b5797] dark:hover:text-sky-300 hover:underline truncate block w-full"
                      >
                        {row.accountName}
                      </button>
                    </td>

                    <td
                      className="px-2.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 text-[11.5px] text-slate-700 dark:text-slate-300 truncate max-w-[340px]"
                      title={row.particulars}
                    >
                      {row.particulars}
                    </td>

                    <td
                      className="px-2 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[96px]"
                      title={row.jobNo || row.staffName}
                    >
                      {row.jobNo || '—'}
                    </td>

                    <td
                      className={`px-2.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono tabular-nums text-[12px] text-right whitespace-nowrap ${
                        row.debit > 0
                          ? 'text-slate-900 dark:text-slate-100 font-medium'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {formatNum(row.debit)}
                    </td>

                    <td
                      className={`px-2.5 py-1 border-r border-[#dce6f4] dark:border-slate-800 font-mono tabular-nums text-[12px] text-right whitespace-nowrap ${
                        row.credit > 0
                          ? 'text-slate-900 dark:text-slate-100 font-medium'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {formatNum(row.credit)}
                    </td>

                    <td className="px-2 py-1 text-center whitespace-nowrap">
                      {rowAccountVer ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
                          title={`OK / Verified by ${rowAccountVer.verifiedBy} (${rowAccountVer.verifiedByRole}) at ${formatQatarDateTime(rowAccountVer.verifiedAt)}`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          OK / Verified
                        </span>
                      ) : canVerifyStatement ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPasswordVerifyModal(row.accountName);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-semibold text-[#2b5797] dark:text-sky-300 bg-[#eef4fc] dark:bg-slate-800 hover:bg-emerald-600 hover:text-white border border-[#c3d6ee] dark:border-slate-700 transition-colors"
                          title={`Verify Statement OK for ${row.accountName}`}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          Verify
                        </button>
                      ) : (
                        <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                          Pending
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Optional Expandable Summary Drawer (bounded cleanly above fixed footer — zero outer scroll) */}
      {summaryDrawerOpen && (
        <section className="shrink-0 border-t border-[#9db9de] dark:border-slate-700 bg-[#f4f7fb] dark:bg-slate-900 flex flex-col max-h-[34vh]">
          <div className="shrink-0 px-2.5 py-1 flex flex-wrap items-center justify-between gap-1.5 border-b border-[#d5e2f2] dark:border-slate-800 bg-[#ebf2fa] dark:bg-slate-900">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSummaryTab('party')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                  summaryTab === 'party'
                    ? 'bg-[#2b5797] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-3 h-3" />
                Party Accounts ({partySummary.length})
              </button>
              <button
                type="button"
                onClick={() => setSummaryTab('staff')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                  summaryTab === 'staff'
                    ? 'bg-[#2b5797] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <UserCheck className="w-3 h-3" />
                Staff Summary ({staffSummary.length})
              </button>
              <button
                type="button"
                onClick={() => setSummaryTab('notifications')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                  summaryTab === 'notifications'
                    ? 'bg-[#2b5797] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <BellRing className="w-3 h-3" />
                Verification Alerts ({branchVerificationLogs.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSummaryDrawerOpen(false)}
              className="p-1 rounded hover:bg-white dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              aria-label="Close summary drawer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-[#0f172a]">
            {summaryTab === 'party' && (
              <>
                <div className="md:hidden p-2 space-y-2">
                  {partySummary.map((pt) => {
                    const net = (noOpForBalance ? 0 : pt.opening) + pt.debit - pt.credit;
                    const isActiveAcc = selectedAccountName === pt.accountName;
                    return (
                      <div key={pt.accountName} className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white break-words">{pt.accountName}</span>
                          <span className="font-mono font-bold text-pink-700 dark:text-pink-300 shrink-0">
                            {formatNum(Math.abs(net))}{Math.abs(net) < 0.005 ? '' : net > 0 ? ' Dr' : ' Cr'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                          <span>{pt.accountNo} · {pt.partyType}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAccountName(isActiveAcc ? '' : pt.accountName);
                              setSummaryDrawerOpen(false);
                            }}
                            className="font-bold text-pink-700 dark:text-pink-300"
                          >
                            {isActiveAcc ? 'Show All' : 'Select'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <table className="hidden md:table w-full border-collapse text-left min-w-[820px]">
                  <thead className="sticky top-0 bg-[#eef4fc] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-[#d5e2f2] dark:border-slate-700">
                    <tr>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold">Acc No.</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold">Party / Account</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold">Type</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Opening</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Debit</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Credit</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Closing</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-[11.5px]">
                    {partySummary.map((pt) => {
                      const net = (noOpForBalance ? 0 : pt.opening) + pt.debit - pt.credit;
                      const ver = getExactVerification(pt.accountName);
                      const isActiveAcc = selectedAccountName === pt.accountName;
                      return (
                        <tr
                          key={pt.accountName}
                          className={isActiveAcc ? 'bg-[#e3effd] dark:bg-sky-950/50' : ''}
                        >
                          <td className="py-1 px-2.5 font-mono text-slate-500">{pt.accountNo}</td>
                          <td className="py-1 px-2.5 font-semibold text-slate-900 dark:text-white">
                            {pt.accountName}
                          </td>
                          <td className="py-1 px-2.5 capitalize text-slate-600 dark:text-slate-400">
                            {pt.partyType}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right">
                            {formatNum(noOpForBalance ? 0 : pt.opening)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right">
                            {formatNum(pt.debit)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right">
                            {formatNum(pt.credit)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right font-semibold">
                            {formatNum(Math.abs(net))}
                            {Math.abs(net) < 0.005 ? '' : net > 0 ? ' Dr' : ' Cr'}
                          </td>
                          <td className="py-1 px-2.5 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedAccountName(isActiveAcc ? '' : pt.accountName);
                                  setSummaryDrawerOpen(false);
                                }}
                                className="text-[11px] font-semibold text-[#2b5797] dark:text-sky-300 hover:underline"
                              >
                                {isActiveAcc ? 'Show All' : 'Select'}
                              </button>
                              <span className="text-slate-300 dark:text-slate-600">|</span>
                              {ver ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3 h-3" />
                                  OK
                                </span>
                              ) : canVerifyStatement ? (
                                <button
                                  type="button"
                                  onClick={() => openPasswordVerifyModal(pt.accountName)}
                                  className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-semibold"
                                >
                                  Statement OK
                                </button>
                              ) : (
                                <span className="text-[10.5px] text-amber-700">Pending</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}

            {summaryTab === 'staff' && (
              <>
                <div className="md:hidden p-2 space-y-2">
                  {staffSummary.map((st) => {
                    const isFiltered = staffFilter.toUpperCase() === st.staffName.trim().toUpperCase();
                    return (
                      <div key={st.staffName} className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-800 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{st.staffName} ({st.role})</span>
                          <button
                            type="button"
                            onClick={() => {
                              setStaffFilter(isFiltered ? '' : st.staffName);
                              setSummaryDrawerOpen(false);
                            }}
                            className="font-bold text-pink-700 dark:text-pink-300 shrink-0"
                          >
                            {isFiltered ? 'Clear' : 'Filter'}
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1 text-[10.5px] font-mono text-slate-600 dark:text-slate-300">
                          <span>Sales: {formatNum(st.sales)}</span>
                          <span>Pay: {formatNum(st.payments)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <table className="hidden md:table w-full border-collapse text-left min-w-[740px]">
                  <thead className="sticky top-0 bg-[#eef4fc] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-[#d5e2f2] dark:border-slate-700">
                    <tr>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold">Staff Name</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold">Role</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Sales</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Purchases</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Credit / Due</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-right">Payments</th>
                      <th className="py-1 px-2.5 text-[10.5px] font-semibold text-center">Ledger</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-[11.5px]">
                    {staffSummary.map((st) => {
                      const isFiltered =
                        staffFilter.toUpperCase() === st.staffName.trim().toUpperCase();
                      return (
                        <tr key={st.staffName}>
                          <td className="py-1 px-2.5 font-semibold text-slate-900 dark:text-white">
                            {st.staffName}
                          </td>
                          <td className="py-1 px-2.5 text-slate-600 dark:text-slate-400">
                            {st.role}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right">
                            {formatNum(st.sales)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right">
                            {formatNum(st.purchases)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right text-amber-700 dark:text-amber-400">
                            {formatNum(st.credit)}
                          </td>
                          <td className="py-1 px-2.5 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400">
                            {formatNum(st.payments)}
                          </td>
                          <td className="py-1 px-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setStaffFilter(isFiltered ? '' : st.staffName);
                                setSummaryDrawerOpen(false);
                              }}
                              className="text-[11px] font-semibold text-[#2b5797] dark:text-sky-300 hover:underline"
                            >
                              {isFiltered ? 'Clear Filter' : 'Filter Rows'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}

            {summaryTab === 'notifications' && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {branchVerificationLogs.length === 0 ? (
                  <div className="py-5 text-center text-xs text-slate-500">
                    No Statement OK verifications logged yet for {activeBranchLabel}.
                  </div>
                ) : (
                  branchVerificationLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {log.notificationMessage}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatQatarDateTime(log.verifiedAt)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* =====================================================================
          3. FIXED BOTTOM TOTALS BAR + "Statement OK" BUTTON (Always visible)
         ===================================================================== */}
      <footer className="shrink-0 z-20 bg-[#dce8f8] dark:bg-[#13233e] border-t-2 border-[#7ba0d3] dark:border-slate-700 px-2.5 sm:px-3 py-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Dynamic Branch + Account Totals Grid */}
          <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-1.5 items-center">
            <div className="flex items-baseline justify-between gap-1.5 bg-white/85 dark:bg-slate-900/75 border border-[#b4cae6] dark:border-slate-700 rounded px-2 py-1">
              <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Opening:
              </span>
              <span className="font-mono tabular-nums text-[12px] font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                {formatNum(Math.abs(totals.openingNet))}
                {openingSuffix}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-1.5 bg-white/85 dark:bg-slate-900/75 border border-[#b4cae6] dark:border-slate-700 rounded px-2 py-1">
              <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Total Debit:
              </span>
              <span className="font-mono tabular-nums text-[12px] font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {formatNum(totals.totalDebit)}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-1.5 bg-white/85 dark:bg-slate-900/75 border border-[#b4cae6] dark:border-slate-700 rounded px-2 py-1">
              <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Total Credit:
              </span>
              <span className="font-mono tabular-nums text-[12px] font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {formatNum(totals.totalCredit)}
              </span>
            </div>

            <div className="hidden xl:flex items-baseline justify-between gap-1.5 bg-white/85 dark:bg-slate-900/75 border border-[#b4cae6] dark:border-slate-700 rounded px-2 py-1">
              <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Dr + Op:
              </span>
              <span className="font-mono tabular-nums text-[12px] font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {formatNum(totals.totalDebitPlusOp)}
              </span>
            </div>

            <div className="hidden xl:flex items-baseline justify-between gap-1.5 bg-white/85 dark:bg-slate-900/75 border border-[#b4cae6] dark:border-slate-700 rounded px-2 py-1">
              <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                Cr + Op:
              </span>
              <span className="font-mono tabular-nums text-[12px] font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {formatNum(totals.totalCreditPlusOp)}
              </span>
            </div>

            <div className="col-span-2 sm:col-span-1 flex items-baseline justify-between gap-1.5 bg-[#2b5797] dark:bg-sky-900/85 border border-[#20457a] dark:border-sky-700 rounded px-2.5 py-1 text-white">
              <span className="text-[10.5px] font-semibold text-sky-100 whitespace-nowrap">
                Closing ({currencyCode}):
              </span>
              <span className="font-mono tabular-nums text-[12.5px] font-bold whitespace-nowrap">
                {formatNum(Math.abs(totals.balance))}
                {balanceSuffix}
              </span>
            </div>
          </div>

          {/* Right-Pinned "Statement OK" Confirmation Action / Verified Status */}
          <div className="flex items-center gap-2 shrink-0">
            {currentScopeVerification ? (
              <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 rounded px-2.5 py-1">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div className="leading-tight">
                  <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                    OK / Verified · {currentScopeVerification.verifiedBy}
                  </div>
                  <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 font-mono tabular-nums whitespace-nowrap">
                    {formatQatarDateTime(currentScopeVerification.verifiedAt)}
                  </div>
                </div>
                {canVerifyStatement && (
                  <button
                    type="button"
                    onClick={() => openPasswordVerifyModal()}
                    className="ml-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-semibold whitespace-nowrap"
                    title="Re-verify this dynamic account statement"
                  >
                    Re-verify
                  </button>
                )}
              </div>
            ) : canVerifyStatement ? (
              <button
                type="button"
                onClick={() => openPasswordVerifyModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-[12px] font-bold shadow-sm whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-4 h-4" />
                Statement OK
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                Pending Verification
              </span>
            )}
          </div>
        </div>
      </footer>

      {/* =====================================================================
          PASSWORD VERIFICATION MODAL (Admin & Salesman Authentication)
         ===================================================================== */}
      {verifyModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3"
          role="dialog"
          aria-modal="true"
          aria-labelledby="statement-ok-modal-title"
        >
          <form
            onSubmit={handleAuthenticateAndConfirm}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#2b5797] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-emerald-300" />
                <h2 id="statement-ok-modal-title" className="text-[13px] font-semibold">
                  Password Verification — Statement OK
                </h2>
              </div>
              <button
                type="button"
                disabled={verifyingBusy}
                onClick={() => setVerifyModal(null)}
                className="p-1 rounded hover:bg-white/15 text-white"
                aria-label="Close password verification modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              {/* Dynamic Account & Branch Context Summary */}
              <div className="bg-[#f4f7fb] dark:bg-slate-800/90 border border-[#d5e2f2] dark:border-slate-700 rounded-lg p-2.5 space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Verifying User:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {currentUser.name} ({formatRoleLabel(currentUser.role)})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Branch:</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {activeBranchLabel}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Dynamic Account:</span>
                  <span className="font-bold text-[#2b5797] dark:text-sky-300 text-right truncate max-w-[230px]">
                    {verifyModal.accountName} ({verifyModal.accountNo})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Period:</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {fromDate || 'Beginning'} to {toDate || getQatarTodayYmd()}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-700">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Closing Balance:
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    QAR {formatNum(Math.abs(verifyModal.closingBalance))}
                    {Math.abs(verifyModal.closingBalance) < 0.005
                      ? ''
                      : verifyModal.closingBalance > 0
                      ? ' Dr'
                      : ' Cr'}
                  </span>
                </div>
              </div>

              {/* Account Password Input */}
              <div>
                <label
                  htmlFor="statement-ok-password"
                  className="block text-[11.5px] font-semibold text-slate-800 dark:text-slate-200 mb-1"
                >
                  Enter Your Account Password ({formatRoleLabel(currentUser.role)}) *
                </label>
                <div className="relative flex items-center">
                  <input
                    ref={passwordInputRef}
                    id="statement-ok-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (verifyError) setVerifyError(null);
                    }}
                    placeholder="Enter valid login password..."
                    className={`w-full pr-9 pl-3 py-2 rounded-lg border bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none ${
                      verifyError
                        ? 'border-rose-500 ring-1 ring-rose-500'
                        : 'border-slate-300 dark:border-slate-600 focus:border-[#2b5797]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 text-slate-500 hover:text-slate-700 dark:text-slate-400"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {verifyError && (
                  <div
                    role="alert"
                    className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-bold text-rose-600 dark:text-rose-400"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{verifyError}</span>
                  </div>
                )}
              </div>

              {/* Optional Verification Note */}
              <div>
                <label
                  htmlFor="statement-ok-remark"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Optional Note
                </label>
                <input
                  id="statement-ok-remark"
                  type="text"
                  value={verifyRemark}
                  onChange={(e) => setVerifyRemark(e.target.value)}
                  placeholder="Optional verification remark..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#2b5797]"
                />
              </div>

              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5">
                Upon password verification, an instant real-time alert will be sent to all{' '}
                <strong>Admin</strong> and <strong>Supervisor</strong> accounts.
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={verifyingBusy}
                  onClick={() => setVerifyModal(null)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifyingBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {verifyingBusy ? 'Verifying...' : 'Confirm Statement OK'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          CLEAN A4 PRINT PREVIEW MODAL
         ===================================================================== */}
      {printPreviewOpen && (
        <div className="print-overlay-wrapper fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/65 p-4 overflow-y-auto">
          <div className="print-overlay-card bg-white text-slate-900 rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
            <UnifiedPrintModalChrome
              documentTitle="STATEMENT OF ACCOUNT"
              branchTitle={activeBranchLabel}
              branchId={activeBranch?.id}
              currentUser={currentUser}
              activePaperLabel={soaPrintFormat === 'A4_LANDSCAPE' ? 'A4 Landscape' : 'A4'}
              formatOptions={[
                { id: 'A4', label: 'A4 Sheet' },
                { id: 'A4_LANDSCAPE', label: 'A4 Landscape' },
              ]}
              activeFormatId={soaPrintFormat}
              onSelectFormat={(id) => setSoaPrintFormat(id as 'A4' | 'A4_LANDSCAPE')}
              onTestPrint={() => {
                const el = document.getElementById('soa-print-preview-body');
                if (el) {
                  printElementInHiddenIframe(el, {
                    title: `Statement-of-Account-${activeBranchLabel}`,
                    pageCss:
                      soaPrintFormat === 'A4_LANDSCAPE'
                        ? 'size: A4 landscape; margin: 8mm;'
                        : 'size: A4 portrait; margin: 10mm;',
                    dir: 'ltr',
                  });
                } else {
                  window.print();
                }
              }}
              onPrint={() => {
                const el = document.getElementById('soa-print-preview-body');
                if (el) {
                  printElementInHiddenIframe(el, {
                    title: `Statement-of-Account-${activeBranchLabel}`,
                    pageCss:
                      soaPrintFormat === 'A4_LANDSCAPE'
                        ? 'size: A4 landscape; margin: 8mm;'
                        : 'size: A4 portrait; margin: 10mm;',
                    dir: 'ltr',
                  });
                } else {
                  window.print();
                }
              }}
              onClose={() => setPrintPreviewOpen(false)}
            />

            <div
              id="soa-print-preview-body"
              data-erp-print-surface="true"
              className="print-overlay-body print-invoice-a4 erp-common-print-doc p-6 overflow-y-auto bg-white text-slate-900"
            >
              <UnifiedPrintHeader
                documentTitle="Statement of Account - Complete List"
                branchId={activeBranch?.id || 'ALL'}
                subtitle={`Account: ${selectedAccountName || 'All Dynamic Accounts (Complete List)'}`}
                rightMeta={
                  <>
                    <div>
                      Period: {fromDate || 'Beginning'} to {toDate || getQatarTodayYmd()}
                    </div>
                    <div>Printed: {formatQatarDateTime(new Date().toISOString())}</div>
                    {currentScopeVerification && (
                      <div className="text-emerald-700 font-bold">
                        OK / VERIFIED BY {currentScopeVerification.verifiedBy.toUpperCase()} (
                        {currentScopeVerification.verifiedByRole})
                      </div>
                    )}
                  </>
                }
              />

              <table className="w-full border-collapse text-[11px] border border-slate-300">
                <thead>
                  <tr className="bg-[#dce8f8] text-slate-900">
                    <th className="border border-slate-300 px-2 py-1 text-left">Branch</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                    <th className="border border-slate-300 px-2 py-1 text-center">Type</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Ref. No.</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Account Name</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Particulars</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Job No.</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Debit</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Credit</th>
                    <th className="border border-slate-300 px-2 py-1 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const ver = getExactVerification(row.accountName);
                    return (
                      <tr key={`pr-${row.id}`}>
                        <td className="border border-slate-300 px-2 py-1">{row.branchName}</td>
                        <td className="border border-slate-300 px-2 py-1 font-mono">
                          {formatShortDate(row.date)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-center font-mono">
                          {row.type}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 font-mono">{row.refNo}</td>
                        <td className="border border-slate-300 px-2 py-1">{row.accountName}</td>
                        <td className="border border-slate-300 px-2 py-1">{row.particulars}</td>
                        <td className="border border-slate-300 px-2 py-1 font-mono">
                          {row.jobNo || '—'}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                          {formatNum(row.debit)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono tabular-nums">
                          {formatNum(row.credit)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-center">
                          {ver ? 'OK / Verified' : 'Pending'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="mt-4 grid grid-cols-5 gap-2 border-t-2 border-[#2b5797] pt-3 text-xs font-mono tabular-nums">
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">Opening</span>
                  <strong>
                    {formatNum(Math.abs(totals.openingNet))}
                    {openingSuffix}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">Total Debit</span>
                  <strong>{formatNum(totals.totalDebit)}</strong>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">Total Credit</span>
                  <strong>{formatNum(totals.totalCredit)}</strong>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-500">
                    Debit + Op / Credit + Op
                  </span>
                  <strong>
                    {formatNum(totals.totalDebitPlusOp)} / {formatNum(totals.totalCreditPlusOp)}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] font-sans text-slate-500">
                    Closing Balance ({currencyCode})
                  </span>
                  <strong>
                    {formatNum(Math.abs(totals.balance))}
                    {balanceSuffix}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
