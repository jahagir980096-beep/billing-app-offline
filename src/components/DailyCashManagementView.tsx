import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AtmCardClosingReceivePanel } from './AtmCardClosingReceivePanel';
import { BranchSelectorBoxes, type BranchSelectorBoxItem } from './BranchSelectorBoxes';
import {
  Wallet,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  PlusCircle,
  FileText,
  DollarSign,
  TrendingDown,
  TrendingUp,
  HelpCircle,
  Check,
  Calendar,
  Unlock,
  Lock,
  ArrowLeft,
  Printer,
  Search,
  CreditCard,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  UserCheck,
  Smartphone,
  Watch,
  Wrench,
  Layers,
  Calculator,
  RotateCcw,
  Coffee,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import {
  CashClosingCategory,
  CashCollectorRole,
  DailyCashRecord,
  DailyCashVoucher,
  EmployeeUser,
  PaymentMethod,
  ShiftSlot,
} from '../types/erp';
import { isSuperAdmin, isAdminRole, isReadOnlySupervisor } from '../services/security';
import { resolveUserBranchScope } from '../services/supervisorDriverStoreService';
import { shiftYmdDate, formatQatarDateTime, isSameQatarDate, normalizeToQatarYmd } from '../utils/qatarDate';
import { useShopTodayYmd } from '../hooks/useShopToday';
import { useLanguage } from '../i18n/LanguageContext';
import { DocumentActionBar } from './DocumentActionBar';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import {
  buildCashClosingPayloadFromContext,
  CashClosingPrintModal,
  CashClosingPrintPayload,
  SoldItemsA4PrintModal,
  SoldItemsA4PrintPayload,
} from './CashClosingPrintModal';
import { BillProfilePaperSize } from '../services/printerProfileService';
import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';
import {
  isBranchAuthorizedForUser,
  resolveBranchCashCollectionById,
} from '../utils/notificationRouting';
import { DailyCashCalculatorPanel } from './DailyCashCalculatorPanel';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import { addMoney, roundMoney, subMoney } from '../utils/moneyMath';
import { useErpShortcutListener } from '../utils/keyboardShortcuts';
import { useCancelGuard, useDirtyCloseGuard } from '../hooks/useCancelGuard';

interface DailyCashManagementViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const CATEGORY_TABS: { key: CashClosingCategory; label: string; shortLabel: string }[] = [
  { key: 'all', label: 'All', shortLabel: 'All' },
  { key: 'mobile', label: 'Mobile', shortLabel: 'Mobile' },
  { key: 'watch', label: 'Watch', shortLabel: 'Watch' },
  { key: 'repairing', label: 'Mobile Repairing', shortLabel: 'Mobile Repairing' },
];

const SHIFT_OPTIONS: { key: ShiftSlot; label: string; timeRange: string }[] = [
  { key: 'shift_1', label: 'Shift 1', timeRange: '00:00–14:59' },
  { key: 'shift_2', label: 'Shift 2', timeRange: '15:00–23:59' },
  { key: 'full_day', label: 'Full Day', timeRange: '00:00–23:59' },
];

const ROLE_OPTIONS: { key: CashCollectorRole; label: string }[] = [
  { key: 'admin', label: 'Admin' },
  { key: 'shift_in_charge', label: 'Shift In-Charge' },
];

export const DailyCashManagementView: React.FC<DailyCashManagementViewProps> = ({ currentUser, onBack, onDirtyChange }) => {
  const currency = erpStore.settings.currency || 'QAR';
  const { t, dir, isRtl } = useLanguage();
  const [storeTick, setStoreTick] = useState(0);
  const isOwner = isSuperAdmin(currentUser.role);
  const canReopen = isAdminRole(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);

  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('daily_cash');
    const unsub = erpStore.subscribe(() => setStoreTick((v) => v + 1));
    return () => unsub();
  }, []);
  const todayStr = useShopTodayYmd();
  const prevTodayRef = useRef(todayStr);

  const canSelectBranch = canReopen;
  const authorizedBranches = erpStore.getAuthorizedBranches(currentUser);
  const resolvedDefaultBranch = canSelectBranch
    ? erpStore.activeBranchId || 'ALL'
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);

  const [activeTab, setActiveTab] = useState<'closing' | 'statement'>('closing');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [rangeMode, setRangeMode] = useState<'single' | 'custom'>('single');
  const [rangeEndDate, setRangeEndDate] = useState<string>(todayStr);
  const [drawerBranchId, setDrawerBranchId] = useState<string>(resolvedDefaultBranch);
  const [selectedCategory, setSelectedCategory] = useState<CashClosingCategory>('all');
  const [selectedShift, setSelectedShift] = useState<ShiftSlot>('full_day');
  const [empFilter, setEmpFilter] = useState<string>('');
  const [payFilter, setPayFilter] = useState<PaymentMethod | 'all'>('all');
  const [closingPrintState, setClosingPrintState] = useState<{
    payload: CashClosingPrintPayload;
    initialPaperSize?: BillProfilePaperSize;
  } | null>(null);
  const [soldItemsPrintPayload, setSoldItemsPrintPayload] = useState<SoldItemsA4PrintPayload | null>(null);
  const [previewVoucher, setPreviewVoucher] = useState<DailyCashVoucher | null>(null);
  const [showCalculator, setShowCalculator] = useState<boolean>(false);
  const cashStatementRef = useRef<HTMLDivElement>(null);

  // Compact Cash Closing Role + Password Lock State
  const [collectorRole, setCollectorRole] = useState<CashCollectorRole>('admin');
  const [collectorUserId, setCollectorUserId] = useState<string>('');
  const [collectorPassword, setCollectorPassword] = useState<string>('');
  const [openingCashInput, setOpeningCashInput] = useState<string>('0');
  const [openNotes, setOpenNotes] = useState('');
  const [actualCountedInput, setActualCountedInput] = useState<string>('');
  const [discrepancyReasonInput, setDiscrepancyReasonInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showTeaQuickForm, setShowTeaQuickForm] = useState<boolean>(false);
  const [teaAmountInput, setTeaAmountInput] = useState<string>('');
  const [teaNoteInput, setTeaNoteInput] = useState<string>('');

  // Admin Reopen Modal State (Password Only)
  const [reopeningRecord, setReopeningRecord] = useState<DailyCashRecord | null>(null);
  const [reopenPassword, setReopenPassword] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [rejectingClosingId, setRejectingClosingId] = useState<string | null>(null);
  const [rejectClosingReason, setRejectClosingReason] = useState('');

  const { confirmCancel } = useCancelGuard();
  const isTeaQuickDirty = showTeaQuickForm && Boolean(teaAmountInput.trim() || teaNoteInput.trim());
  const isReopenDirty = Boolean(reopeningRecord && (reopenPassword.trim() || reopenReason.trim()));
  const isRejectDirty = Boolean(rejectingClosingId && rejectClosingReason.trim());
  const isCashFormDirty = Boolean(
    actualCountedInput.trim() ||
      discrepancyReasonInput.trim() ||
      collectorPassword.trim() ||
      openNotes.trim() ||
      (openingCashInput.trim() !== '' && openingCashInput.trim() !== '0')
  );
  const isDailyCashDirty = isCashFormDirty || isTeaQuickDirty || isReopenDirty || isRejectDirty;

  const { requestClose: requestCloseTeaQuickForm } = useDirtyCloseGuard({
    isOpen: showTeaQuickForm,
    isDirty: isTeaQuickDirty,
    onClose: () => {
      setShowTeaQuickForm(false);
      setTeaAmountInput('');
      setTeaNoteInput('');
    },
  });

  const { requestClose: requestCloseReopenModal } = useDirtyCloseGuard({
    isOpen: Boolean(reopeningRecord),
    isDirty: isReopenDirty,
    onClose: () => {
      setReopeningRecord(null);
      setReopenPassword('');
      setReopenReason('');
    },
  });

  const { requestClose: requestCloseRejectModal } = useDirtyCloseGuard({
    isOpen: Boolean(rejectingClosingId),
    isDirty: isRejectDirty,
    onClose: () => {
      setRejectingClosingId(null);
      setRejectClosingReason('');
    },
  });

  useEffect(() => {
    onDirtyChange?.(isDailyCashDirty);
    return () => onDirtyChange?.(false);
  }, [isDailyCashDirty, onDirtyChange]);

  // Statement Filters
  const [stmtBranchId, setStmtBranchId] = useState<string>(resolvedDefaultBranch);
  const [stmtDateFrom, setStmtDateFrom] = useState<string>(todayStr);
  const [stmtDateTo, setStmtDateTo] = useState<string>(todayStr);
  const [stmtQuery, setStmtQuery] = useState<string>('');

  const shiftSelectedDate = (deltaDays: number) => {
    const next = shiftYmdDate(selectedDate, deltaDays);
    setSelectedDate(next);
    if (rangeMode === 'single') setRangeEndDate(next);
  };

  // Auto-roll over live Today view when a new shop calendar day starts
  useEffect(() => {
    const prev = prevTodayRef.current;
    if (prev !== todayStr) {
      prevTodayRef.current = todayStr;
      if (selectedDate === prev) setSelectedDate(todayStr);
      if (rangeEndDate === prev) setRangeEndDate(todayStr);
      if (stmtDateFrom === prev) setStmtDateFrom(todayStr);
      if (stmtDateTo === prev) setStmtDateTo(todayStr);
    }
  }, [todayStr, selectedDate, rangeEndDate, stmtDateFrom, stmtDateTo]);

  // Keep drawer & statement branch selectors in sync with live activeBranchId & user permissions
  useEffect(() => {
    const nextBranch = canSelectBranch
      ? erpStore.activeBranchId || 'ALL'
      : erpStore.getDefaultBranchId(currentUser.branchId || erpStore.activeBranchId);
    setDrawerBranchId(nextBranch);
    setStmtBranchId(nextBranch);
  }, [erpStore.activeBranchId, canSelectBranch, currentUser.branchId]);

  // Consume deep-link from NotificationBell / ToastContainer to open a linked Closing record, Collection (DCR/SRV), or Branch Cash Voucher
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('daily_cash');
    if (link?.recordId) {
      const rawId = String(link.recordId).trim();
      const rawIdLower = rawId.toLowerCase();

      const targetRec =
        erpStore.dailyCashRecords.find((r) => r.id === rawId) ||
        erpStore.dailyCashRecords.find((r) => r.driverCollectionId === rawId) ||
        erpStore.dailyCashRecords.find(
          (r) => String(r.closingRefNumber || '').toLowerCase() === rawIdLower
        );
      if (targetRec && isBranchAuthorizedForUser(targetRec.branchId, currentUser)) {
        if (canSelectBranch && targetRec.branchId) {
          setDrawerBranchId(targetRec.branchId);
        }
        if (targetRec.date) {
          const ymd = normalizeToQatarYmd(targetRec.date);
          setSelectedDate(ymd);
          setRangeEndDate(ymd);
          setRangeMode('single');
        }
        setActiveTab('closing');
        return;
      }

      const targetVoucher =
        erpStore.dailyCashVouchers.find((v) => v.id === rawId) ||
        erpStore.dailyCashVouchers.find((v) => String(v.voucherNumber || '').toLowerCase() === rawIdLower);

      if (
        targetVoucher &&
        isBranchAuthorizedForUser(targetVoucher.branchId, currentUser, [
          targetVoucher.driverId,
          targetVoucher.supervisorId,
        ])
      ) {
        if (canSelectBranch && targetVoucher.branchId) {
          setDrawerBranchId(targetVoucher.branchId);
        }
        if (targetVoucher.voucherDate) {
          const ymd = normalizeToQatarYmd(targetVoucher.voucherDate);
          setSelectedDate(ymd);
          setRangeEndDate(ymd);
          setRangeMode('single');
        }
        setActiveTab('closing');
        setPreviewVoucher(targetVoucher);
        return;
      }

      // Resolve BranchCashCollection deep-links (Driver Collected DCR-... / Cash Received SRV-...)
      const targetCol = resolveBranchCashCollectionById(rawId);
      if (
        targetCol &&
        isBranchAuthorizedForUser(targetCol.branchId, currentUser, [
          targetCol.driverId,
          targetCol.supervisorId,
        ])
      ) {
        const linkedRec = targetCol.closingRecordId
          ? erpStore.dailyCashRecords.find((r) => r.id === targetCol.closingRecordId)
          : undefined;
        if (canSelectBranch && (linkedRec?.branchId || targetCol.branchId)) {
          setDrawerBranchId(linkedRec?.branchId || targetCol.branchId);
        }
        const rawDate = linkedRec?.date || targetCol.closingDate;
        if (rawDate) {
          const ymd = normalizeToQatarYmd(rawDate);
          setSelectedDate(ymd);
          setRangeEndDate(ymd);
          setRangeMode('single');
        }
        setActiveTab('closing');
      }
    }
  }, [canSelectBranch, erpStore.pendingDeepLink, storeTick, currentUser.role, currentUser.branchId, currentUser.id, authorizedBranches]);

  // Reset specific staff filter when collectorRole or branch changes
  useEffect(() => {
    setCollectorUserId('');
  }, [collectorRole, drawerBranchId]);

  // Single dedicated toggle shortcut (F9) for the Daily Cash right-side Calculator (never Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F9' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (reopeningRecord || rejectingClosingId || closingPrintState || previewVoucher) return;
        e.preventDefault();
        setShowCalculator((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reopeningRecord, rejectingClosingId, closingPrintState, previewVoucher]);

  const { isTotalSaleProfitVisible } = useCostVisibility();
  const canViewProfit = erpStore.canViewProfit(currentUser.role, currentUser);
  const canShowTotalSaleProfit = canViewProfit && isTotalSaleProfitVisible;
  const scopedRecords = erpStore
    .filterByBranch(erpStore.dailyCashRecords, drawerBranchId)
    .slice()
    .sort((a, b) => String(b.closedAt || b.date || '').localeCompare(String(a.closedAt || a.date || '')));

  const findCategoryShiftRecord = (
    cat: CashClosingCategory,
    slot: ShiftSlot,
    statusMode: 'pending' | 'closed' | 'any' = 'any'
  ): DailyCashRecord | undefined => {
    return scopedRecords.find((r) => {
      if (!isSameQatarDate(r.date, selectedDate, r.openedAt)) return false;
      const rCat: CashClosingCategory = r.closingCategory || 'all';
      const rSlot: ShiftSlot = r.shiftSlot || 'full_day';
      if (rCat !== cat || rSlot !== slot) return false;
      if (statusMode === 'pending') return r.status === 'pending' && !r.isLocked;
      if (statusMode === 'closed') return r.status !== 'pending' || Boolean(r.isLocked);
      return true;
    });
  };

  const findAnyClosedForCategory = (cat: CashClosingCategory): DailyCashRecord | undefined => {
    return scopedRecords.find(
      (r) =>
        isSameQatarDate(r.date, selectedDate, r.openedAt) &&
        (r.closingCategory || 'all') === cat &&
        (r.status !== 'pending' || Boolean(r.isLocked))
    );
  };

  const activePendingRecord = findCategoryShiftRecord(selectedCategory, selectedShift, 'pending');
  const activeClosedRecord = findCategoryShiftRecord(selectedCategory, selectedShift, 'closed');
  const dateRecord = activePendingRecord || activeClosedRecord;

  const priorPendingRecord = scopedRecords.find(
    (r) => r.status === 'pending' && !r.isLocked && normalizeToQatarYmd(r.date) !== selectedDate
  );

  const effectiveEndDate = rangeMode === 'custom' ? rangeEndDate : selectedDate;
  const resolvedOpeningForSummary =
    drawerBranchId === 'ALL'
      ? undefined
      : dateRecord?.openingCash ?? (selectedDate === todayStr ? parseFloat(openingCashInput) || 0 : 0);

  const liveSummary = erpStore.computeLiveCashSummary(
    selectedDate,
    resolvedOpeningForSummary,
    drawerBranchId,
    effectiveEndDate,
    selectedCategory
  );

  // Per-category live summaries for top selector badges & separate All breakdown
  const mobileSummary = erpStore.computeLiveCashSummary(selectedDate, undefined, drawerBranchId, effectiveEndDate, 'mobile');
  const watchSummary = erpStore.computeLiveCashSummary(selectedDate, undefined, drawerBranchId, effectiveEndDate, 'watch');
  const repairingSummary = erpStore.computeLiveCashSummary(selectedDate, undefined, drawerBranchId, effectiveEndDate, 'repairing');
  const allCategorySummary =
    selectedCategory === 'all'
      ? liveSummary
      : erpStore.computeLiveCashSummary(selectedDate, undefined, drawerBranchId, effectiveEndDate, 'all');

  const categorySummaryMap: Record<CashClosingCategory, typeof liveSummary> = {
    all: allCategorySummary,
    mobile: mobileSummary,
    watch: watchSummary,
    repairing: repairingSummary,
  };

  // Compute shift-adjusted expected cash for the currently selected shift slot using exact per-shift moneyMath metrics
  const shiftAdjustedMetrics = useMemo(() => {
    const opening = roundMoney(
      dateRecord?.openingCash ?? (drawerBranchId === 'ALL' ? liveSummary.openingCash : parseFloat(openingCashInput) || 0)
    );

    if (selectedShift === 'shift_1' || selectedShift === 'shift_2') {
      const m = liveSummary.shiftMetrics[selectedShift];
      const expectedCash = addMoney(opening, m.netCashInHand);
      return {
        opening,
        totalSales: m.salesTotal,
        cashIn: m.totalCashReceived,
        cardTotal: m.cardTotal,
        cardFeeTotal: m.cardFeeTotal,
        cardServiceChargeTotal: m.cardServiceChargeTotal,
        cardTipsTotal: m.cardTipsTotal,
        cardManualAdjustmentTotal: m.cardManualAdjustmentTotal,
        cardNetTotal: m.cardNetTotal,
        cardTipsDetails: m.cardTipsDetails,
        cardTipsByRecipient: m.cardTipsByRecipient,
        cardByProductCategory: m.cardByProductCategory,
        bankTotal: m.bankTotal,
        salesReturnCash: m.totalCashReturns,
        salesReturnsTotal: m.salesReturnsTotal,
        teaExpenses: m.teaExpenses,
        cashPurchasesOnly: m.cashPurchasesOnly,
        purchaseReturnCashReceived: m.purchaseReturnCashReceived,
        totalPurchaseReturns: m.totalPurchaseReturns,
        outflows: m.totalOutflows,
        netCashInHand: m.netCashInHand,
        expectedCash,
      };
    }

    const fullDayOutflows = addMoney(
      liveSummary.cashPurchasesOnly,
      liveSummary.cashExpenses,
      liveSummary.supplierPayments,
      liveSummary.salaryAndAdvancesOut,
      liveSummary.refundsOut
    );

    return {
      opening,
      totalSales: roundMoney(liveSummary.totalDailySales),
      cashIn: roundMoney(liveSummary.totalCashReceived),
      cardTotal: roundMoney(liveSummary.cardSalesTotal),
      cardFeeTotal: roundMoney(liveSummary.cardFeeTotal),
      cardServiceChargeTotal: roundMoney(liveSummary.cardServiceChargeTotal),
      cardTipsTotal: roundMoney(liveSummary.cardTipsTotal),
      cardManualAdjustmentTotal: roundMoney(liveSummary.cardManualAdjustmentTotal),
      cardNetTotal: roundMoney(liveSummary.cardSalesNet),
      cardTipsDetails: liveSummary.cardTipsDetails,
      cardTipsByRecipient: liveSummary.cardTipsByRecipient,
      cardByProductCategory: liveSummary.cardByProductCategory,
      bankTotal: roundMoney(liveSummary.bankSalesTotal),
      salesReturnCash: roundMoney(liveSummary.totalCashReturns),
      salesReturnsTotal: roundMoney(liveSummary.salesReturnsTotal),
      teaExpenses: roundMoney(liveSummary.teaExpenses),
      cashPurchasesOnly: roundMoney(liveSummary.cashPurchasesOnly),
      purchaseReturnCashReceived: roundMoney(liveSummary.purchaseReturnCashReceived),
      totalPurchaseReturns: roundMoney(liveSummary.totalPurchaseReturns),
      outflows: fullDayOutflows,
      netCashInHand: roundMoney(liveSummary.totalCashNet),
      expectedCash: roundMoney(liveSummary.expectedClosingCash),
    };
  }, [dateRecord, drawerBranchId, liveSummary, openingCashInput, selectedShift]);

  // Dynamic staff candidates matching the chosen collectorRole & active branch
  const roleStaffCandidates = useMemo(() => {
    const activeStaff = erpStore.employees.filter((e) => !e.isDeleted && e.status === 'active');
    const branchMatch = (e: EmployeeUser) => {
      if (drawerBranchId === 'ALL' || !drawerBranchId) return true;
      if (!e.branchId) return true;
      return erpStore.isSameBranch(e.branchId, drawerBranchId);
    };
    if (collectorRole === 'admin') {
      return activeStaff.filter((e) => isAdminRole(e.role));
    }
    if (collectorRole === 'supervisor') {
      return activeStaff.filter((e) => {
        if (e.role !== 'supervisor') return false;
        if (!drawerBranchId || drawerBranchId === 'ALL') return true;
        const supScope = resolveUserBranchScope(e, erpStore.branches);
        return (
          supScope.mode === 'all' ||
          supScope.allowedBranchIds.some((id) => erpStore.isSameBranch(id, drawerBranchId))
        );
      });
    }
    if (collectorRole === 'driver') {
      const inBranch = activeStaff.filter((e) => e.role === 'driver' && branchMatch(e));
      return inBranch.length > 0 ? inBranch : activeStaff.filter((e) => e.role === 'driver');
    }
    const inBranchStaff = activeStaff.filter(
      (e) => !isReadOnlySupervisor(e.role) && e.role !== 'driver' && branchMatch(e)
    );
    return inBranchStaff.length > 0
      ? inBranchStaff
      : activeStaff.filter((e) => !isReadOnlySupervisor(e.role) && e.role !== 'driver');
  }, [collectorRole, drawerBranchId, erpStore.employees, erpStore.branches]);

  const resolveClosingLifecycleDisplay = (rec: DailyCashRecord) => {
    const linkedCol = erpStore.branchCashCollections.find(
      (c) =>
        c.status !== 'cancelled' &&
        (c.id === rec.driverCollectionId || c.closingRecordId === rec.id)
    );
    const colStatus = linkedCol?.status || rec.driverCollectionStatus;
    const isRejected = rec.ownerApprovalStatus === 'rejected';
    const isAutoApproved =
      rec.ownerApprovalStatus === 'approved' ||
      colStatus === 'supervisor_received' ||
      colStatus === 'completed';

    if (isRejected) {
      return {
        isApproved: false,
        isRejected: true,
        label: t('Rejected'),
        badgeCls: 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
        approverName: rec.rejectedBy,
      };
    }
    if (isAutoApproved) {
      return {
        isApproved: true,
        isRejected: false,
        label: t('Approved'),
        badgeCls: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
        approverName: rec.approvedBy || linkedCol?.supervisorName || 'Supervisor',
      };
    }
    if (colStatus === 'handover_pending') {
      return {
        isApproved: false,
        isRejected: false,
        label: t('Handover Pending'),
        badgeCls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
      };
    }
    if (colStatus === 'driver_received') {
      return {
        isApproved: false,
        isRejected: false,
        label: t('Collected'),
        badgeCls: 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300',
      };
    }
    if (colStatus === 'partial_collected') {
      return {
        isApproved: false,
        isRejected: false,
        label: t('Partial Collected'),
        badgeCls: 'bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300',
      };
    }
    if (rec.status === 'pending' && !rec.isLocked) {
      return {
        isApproved: false,
        isRejected: false,
        label: t('Open'),
        badgeCls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
      };
    }
    return {
      isApproved: false,
      isRejected: false,
      label: t('Pending Collection'),
      badgeCls: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
    };
  };

  const historicalData = erpStore.getDailyCashTransactionsForRange({
    branchId: drawerBranchId,
    dateFrom: selectedDate,
    dateTo: effectiveEndDate,
    employeeQuery: empFilter,
    paymentMethod: payFilter,
  });

  const statementData = erpStore.getCashTransactionStatement({
    branchId: stmtBranchId,
    dateFrom: stmtDateFrom || undefined,
    dateTo: stmtDateTo || undefined,
    accountQuery: stmtQuery,
  });

  const activeBranchDisplayName =
    drawerBranchId === 'ALL' ? t('All Branches') : erpStore.getBranchName(drawerBranchId);

  // Open the dedicated Cash Closing Print Modal for any dynamic branch / category / shift / record
  const handlePrintDynamicClosingSlip = (opts: {
    record?: DailyCashRecord;
    category?: CashClosingCategory;
    shiftSlot?: ShiftSlot;
    branchId?: string;
    date?: string;
    initialPaperSize?: BillProfilePaperSize;
  }) => {
    const payload = buildCashClosingPayloadFromContext({
      record: opts.record,
      category: opts.category || selectedCategory || 'all',
      shiftSlot: opts.shiftSlot || selectedShift || 'full_day',
      branchId: opts.branchId || drawerBranchId,
      date: opts.date || selectedDate,
      fallbackOpeningCash: parseFloat(openingCashInput) || 0,
    });
    setClosingPrintState({
      payload,
      initialPaperSize: opts.initialPaperSize,
    });
  };

  useErpShortcutListener({
    printCurrent: () => {
      if (closingPrintState || reopeningRecord || rejectingClosingId) return false;
      handlePrintDynamicClosingSlip({
        category: selectedCategory,
        shiftSlot: selectedShift,
        branchId: drawerBranchId,
        date: selectedDate,
      });
      return true;
    },
  });

  const handleOpenDrawer = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setActionError(null);
    if (drawerBranchId === 'ALL') {
      setActionError('Please select a specific branch before opening a cash drawer.');
      return;
    }
    const amount = parseFloat(openingCashInput);
    if (isNaN(amount) || amount < 0) {
      setActionError('Please enter a valid opening cash balance.');
      return;
    }
    try {
      erpStore.openDailyCash(
        amount,
        currentUser.name,
        currentUser.role,
        openNotes,
        drawerBranchId,
        selectedCategory,
        selectedShift,
        selectedDate
      );
      setActionSuccess(
        `${erpStore.getClosingCategoryLabel(selectedCategory)} (${erpStore.getShiftSlotLabel(selectedShift)}) drawer opened with ${currency} ${amount.toFixed(2)}`
      );
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleAddTeaExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setActionError(null);
    if (drawerBranchId === 'ALL') {
      setActionError('Please select a specific branch before adding Tea Expense.');
      return;
    }
    const amt = roundMoney(parseFloat(teaAmountInput));
    if (isNaN(amt) || amt <= 0) {
      setActionError('Please enter a valid Tea / Tip Expense amount.');
      return;
    }
    try {
      erpStore.addCashbookEntry(
        {
          branchId: drawerBranchId,
          type: 'cash_out',
          category: 'tea_expense',
          amount: amt,
          paymentMethod: 'cash',
          description: teaNoteInput.trim() ? `Tea / Tip Expense — ${teaNoteInput.trim()}` : 'Tea / Tip Expense',
          date: selectedDate,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setTeaAmountInput('');
      setTeaNoteInput('');
      setShowTeaQuickForm(false);
      setActionSuccess(`Tea / Tip Expense ${currency} ${amt.toFixed(2)} recorded and deducted from Cash.`);
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleCloseShiftCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setActionError(null);
    if (drawerBranchId === 'ALL') {
      setActionError('Please select a specific branch before closing the shift.');
      return;
    }
    const parsedCounted = parseFloat(actualCountedInput);
    if (isNaN(parsedCounted)) {
      setActionError('Please enter the actual counted cash amount.');
      return;
    }
    const counted = roundMoney(parsedCounted);
    if (!collectorPassword.trim()) {
      setActionError(`Please enter the password/PIN for ${erpStore.getCollectorRoleLabel(collectorRole)} to confirm and lock closing.`);
      return;
    }
    const diff = subMoney(counted, shiftAdjustedMetrics.expectedCash);
    if (Math.abs(diff) > 0.009 && !discrepancyReasonInput.trim()) {
      setActionError('A discrepancy reason is mandatory when actual counted cash differs from expected cash.');
      return;
    }
    try {
      const closed = erpStore.closeShiftCategoryCash({
        branchId: drawerBranchId,
        date: selectedDate,
        closingCategory: selectedCategory,
        shiftSlot: selectedShift,
        openingCash: shiftAdjustedMetrics.opening,
        actualCountedCash: counted,
        discrepancyReason: Math.abs(diff) > 0.009 ? discrepancyReasonInput.trim() : undefined,
        collectorRole,
        collectorUserId: collectorUserId || undefined,
        passwordOrPin: collectorPassword,
        operatorName: currentUser.name,
        operatorRole: currentUser.role,
        notes: openNotes || undefined,
      });
      setActualCountedInput('');
      setDiscrepancyReasonInput('');
      setCollectorPassword('');
      const successText = `${erpStore.getClosingCategoryLabel(selectedCategory)} (${erpStore.getShiftSlotLabel(selectedShift)}) marked CLOSED & LOCKED — Cash ${currency} ${counted.toFixed(2)} handed over to ${closed.collectedByRoleLabel}: ${closed.collectedByName}.`;
      setActionSuccess(successText);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('erp:action-toast', {
            detail: {
              kind: 'saved',
              title: `Daily Cash Closed (${closed.closingRefNumber || selectedDate})`,
              message: successText,
            },
          })
        );
      }
      setTimeout(() => setActionSuccess(null), 6000);
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const canApproveClosing = isOwner || isReadOnlySupervisor(currentUser.role);
  const handleApprove = (recordId: string) => {
    if (!canApproveClosing) return;
    try {
      erpStore.approveDailyCash(recordId, currentUser.name, currentUser.role);
      setActionSuccess('Daily cash closing officially approved.');
      setTimeout(() => setActionSuccess(null), 4000);
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleRejectClosingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApproveClosing || !rejectingClosingId) return;
    setActionError(null);
    try {
      erpStore.rejectDailyCash(rejectingClosingId, rejectClosingReason, currentUser.name, currentUser.role);
      setRejectingClosingId(null);
      setRejectClosingReason('');
      setActionSuccess('Daily cash closing marked as rejected and branch notified.');
      setTimeout(() => setActionSuccess(null), 5000);
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const handleReopenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopeningRecord || isReadOnly) return;
    setActionError(null);
    try {
      erpStore.reopenDailyCash(reopeningRecord.id, reopenPassword, reopenReason, currentUser.role);
      setActionSuccess(`Admin reopened closed cash sheet for ${reopeningRecord.date} with audit log.`);
      setReopeningRecord(null);
      setReopenPassword('');
      setReopenReason('');
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const renderCategoryIcon = (cat: CashClosingCategory) => {
    if (cat === 'mobile') return <Smartphone className="w-3.5 h-3.5" />;
    if (cat === 'watch') return <Watch className="w-3.5 h-3.5" />;
    if (cat === 'repairing') return <Wrench className="w-3.5 h-3.5" />;
    return <Layers className="w-3.5 h-3.5" />;
  };

  const unifiedTotalQty = liveSummary.unifiedSoldItems.reduce((s, it) => s + it.quantity, 0);
  const unifiedTotalAmt = liveSummary.unifiedSoldItems.reduce((s, it) => s + it.totalAmount, 0);

  return (
    <div dir="ltr" className="w-full flex flex-col md:flex-row items-stretch gap-4">
      <div dir={dir} className="flex-1 min-w-0 w-full space-y-4">
        {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm no-print">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={() => confirmCancel(isDailyCashDirty, onBack)}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
              {t('Back')}
            </button>
          )}
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                {t('Shift Cash Closing & Daily Cash Statement')}
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 border border-emerald-300 dark:border-emerald-500/50 text-[10px] font-black text-emerald-700 dark:text-emerald-300 uppercase">
                <ShieldCheck className="w-3 h-3" />
                {activeBranchDisplayName}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t('Category-isolated closings (Mobile, Watch, Mobile Repairing, All), Shift-wise sales & role password handover lock')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab('closing')}
              className={`px-3 py-1.5 rounded-lg transition ${
                activeTab === 'closing'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('Shift Cash Closing')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('statement')}
              className={`px-3 py-1.5 rounded-lg transition ${
                activeTab === 'statement'
                  ? 'bg-cyan-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('Daily Cash Statement')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-2 py-1.5 text-xs font-mono">
            <button
              type="button"
              onClick={() => shiftSelectedDate(-1)}
              title={t('Previous Day')}
              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              <ChevronLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
            <Calendar className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                const v = e.target.value || todayStr;
                setSelectedDate(v);
                if (rangeMode === 'single') setRangeEndDate(v);
              }}
              className="bg-transparent text-slate-900 dark:text-slate-200 font-bold focus:outline-none text-base md:text-xs ltr-keep"
            />
            <button
              type="button"
              onClick={() => shiftSelectedDate(1)}
              title={t('Next Day')}
              className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              <ChevronRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowCalculator((prev) => !prev)}
            aria-pressed={showCalculator}
            title={showCalculator ? t('Hide Calculator (F9)') : t('Open Cash Calculator (F9)')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition shadow-xs ${
              showCalculator
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600'
                : 'bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span>{t('Calculator')}</span>
            <span
              className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-black uppercase ${
                showCalculator
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {showCalculator ? t('ON') : 'F9'}
            </span>
          </button>
        </div>
      </div>

      {/* Date, Branch, Employee & Payment Filters */}
      <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5 text-xs no-print">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setRangeMode('single');
              setSelectedDate(todayStr);
              setRangeEndDate(todayStr);
            }}
            className={`px-2.5 py-1.5 rounded-lg font-bold border ${
              selectedDate === todayStr && rangeMode === 'single'
                ? 'bg-cyan-600 text-white border-cyan-600'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700'
            }`}
          >
            {t('Today')}
          </button>
          <button
            type="button"
            onClick={() => {
              const y = shiftYmdDate(todayStr, -1);
              setRangeMode('single');
              setSelectedDate(y);
              setRangeEndDate(y);
            }}
            className={`px-2.5 py-1.5 rounded-lg font-bold border ${
              selectedDate === shiftYmdDate(todayStr, -1) && rangeMode === 'single'
                ? 'bg-cyan-600 text-white border-cyan-600'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700'
            }`}
          >
            {t('Yesterday')}
          </button>
          <button
            type="button"
            onClick={() => setRangeMode(rangeMode === 'custom' ? 'single' : 'custom')}
            className={`px-2.5 py-1.5 rounded-lg font-bold border ${
              rangeMode === 'custom'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700'
            }`}
          >
            {t('Custom Date Range')}
          </button>
          {rangeMode === 'custom' && (
            <div className="flex items-center gap-1.5">
              <span>{t('To:')}</span>
              <input
                type="date"
                value={rangeEndDate}
                onChange={(e) => setRangeEndDate(e.target.value || selectedDate)}
                className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono text-base md:text-xs ltr-keep"
              />
            </div>
          )}
          {canSelectBranch && (
            <select
              value={drawerBranchId}
              onChange={(e) => setDrawerBranchId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-bold text-base md:text-xs"
            >
              <option value="ALL">{t('All Branches')}</option>
              {authorizedBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          )}
          {priorPendingRecord && (
            <button
              type="button"
              onClick={() => {
                const d = normalizeToQatarYmd(priorPendingRecord.date) || priorPendingRecord.date;
                setRangeMode('single');
                setSelectedDate(d);
                setRangeEndDate(d);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-600/50 text-amber-800 dark:text-amber-200 font-bold text-[11px]"
            >
              {t('Unclosed Drawer')}: <span className="font-mono ltr-keep">{priorPendingRecord.date}</span>
            </button>
          )}
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value as any)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-semibold text-base md:text-xs"
          >
            <option value="all">{t('All Payment Types')}</option>
            <option value="cash">{t('Cash')}</option>
            <option value="card">{t('Card')}</option>
            <option value="bank_transfer">{t('Bank Transfer')}</option>
          </select>
          <input
            type="text"
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            placeholder={t('Filter by Employee / Salesman...')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 flex-1 min-w-[180px] text-base md:text-xs"
          />
        </div>
      </div>

      {actionSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-400 text-emerald-700 dark:text-emerald-200 text-xs font-bold rounded-xl flex items-center gap-2 no-print">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}
      {actionError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/70 border border-rose-400 text-rose-700 dark:text-rose-200 text-xs font-bold rounded-xl flex items-center gap-2 no-print">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {canSelectBranch && authorizedBranches.length > 1 && (() => {
        const allDc = erpStore.dailyCashRecords.filter((r) =>
          rangeMode === 'single' ? (normalizeToQatarYmd(r.date) || r.date) === selectedDate : true,
        );
        let totClosings = 0;
        let totOpen = 0;
        let totCash = 0;
        const items: BranchSelectorBoxItem[] = authorizedBranches.map((b) => {
          const recs = allDc.filter((r) => erpStore.isSameBranch(r.branchId, b.id));
          const openCnt = recs.filter((r) => r.status === 'pending').length;
          const cashSum = recs.reduce((s, r) => s + Number(r.actualCountedCash || 0), 0);
          totClosings += recs.length;
          totOpen += openCnt;
          totCash += cashSum;
          return {
            id: b.id,
            name: b.shopName || b.name,
            code: b.branchCode,
            metric1Label: t('Closings'),
            metric1Value: recs.length,
            metric2Label: t('Pending'),
            metric2Value: openCnt,
            metric2Alert: openCnt > 0,
            amountLabel: t('Amount'),
            amountValue: `${currency} ${cashSum.toFixed(2)}`,
          };
        });
        return (
          <div className="no-print">
            <BranchSelectorBoxes
              compact
              items={items}
              showAllBox
              allLabel={t('All Branches')}
              allItem={{
                metric1Label: t('Closings'),
                metric1Value: totClosings,
                metric2Label: t('Pending'),
                metric2Value: totOpen,
                metric2Alert: totOpen > 0,
                amountLabel: t('Amount'),
                amountValue: `${currency} ${totCash.toFixed(2)}`,
              }}
              mode={drawerBranchId === 'ALL' ? 'ALL' : 'SINGLE'}
              selectedBranchId={drawerBranchId}
              onSelectAll={() => setDrawerBranchId('ALL')}
              onSelectSingle={(id) => setDrawerBranchId(id)}
            />
          </div>
        );
      })()}

      {activeTab === 'closing' ? (
        <>
          {/* 1. TOP CATEGORY SELECTOR & SEPARATE CLOSINGS/PRINTS BAR */}
          <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_TABS.map((cat) => {
                  const isActive = selectedCategory === cat.key;
                  const catSum = categorySummaryMap[cat.key];
                  const closedRec = findAnyClosedForCategory(cat.key);
                  const isRepair = cat.key === 'repairing';
                  return (
                    <div
                      key={cat.key}
                      className={`inline-flex items-center rounded-xl border transition ${
                        isActive
                          ? isRepair
                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                            : 'bg-slate-900 dark:bg-cyan-600 text-white border-slate-900 dark:border-cyan-500 shadow-sm'
                          : isRepair
                          ? 'bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCategory(cat.key)}
                        className="px-3 py-1.5 flex items-center gap-1.5 text-xs font-bold"
                      >
                        {renderCategoryIcon(cat.key)}
                        <span>{t(cat.label)}</span>
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded ltr-keep ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {catSum.totalDailySales.toFixed(2)}
                        </span>
                        {closedRec && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500 text-white text-[9px] font-black uppercase">
                            <Lock className="w-2.5 h-2.5" />
                            {t('CLOSED')}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handlePrintDynamicClosingSlip({
                            record: closedRec,
                            category: cat.key,
                            shiftSlot: closedRec?.shiftSlot || selectedShift,
                            branchId: drawerBranchId,
                            date: selectedDate,
                          })
                        }
                        title={`${t('Print')} ${cat.label} ${t('Slip')}`}
                        className={`px-2 py-1.5 border-s transition rounded-e-xl ${
                          isActive
                            ? 'border-white/20 hover:bg-white/15 text-white'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  handlePrintDynamicClosingSlip({
                    record: activeClosedRecord || activePendingRecord,
                    category: selectedCategory,
                    shiftSlot: selectedShift,
                    branchId: drawerBranchId,
                    date: selectedDate,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('Print')} {erpStore.getClosingCategoryLabel(selectedCategory)} {t('Slip')}
              </button>
            </div>

            {/* Mobile Repairing Strict Isolation Banner */}
            {selectedCategory === 'repairing' && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-[11px] text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 shrink-0" />
                  {t('Mobile Repairing Isolated Closing — separated from Mobile & Watch with its own independent closing lock and dedicated print receipt.')}
                </span>
                <span className="font-mono font-black ltr-keep shrink-0">
                  {currency} {repairingSummary.totalDailySales.toFixed(2)}
                </span>
              </div>
            )}

            {/* When "All" is selected: compact Category-Wise Breakdown & Separate Close/Print Strip */}
            {selectedCategory === 'all' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 text-xs">
                {(['mobile', 'watch', 'repairing'] as CashClosingCategory[]).map((catKey) => {
                  const sum = categorySummaryMap[catKey];
                  const closedRec = findAnyClosedForCategory(catKey);
                  const tone =
                    catKey === 'mobile'
                      ? 'border-blue-200 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20'
                      : catKey === 'watch'
                      ? 'border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20'
                      : 'border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20';
                  return (
                    <div
                      key={catKey}
                      className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${tone}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white text-[11px]">
                          {renderCategoryIcon(catKey)}
                          <span className="truncate">{erpStore.getClosingCategoryLabel(catKey)}</span>
                          {closedRec ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase">
                              {t('CLOSED')}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-bold uppercase">
                              {t('OPEN')}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 ltr-keep">
                          <span>
                            {t('Sales')}:{' '}
                            <strong>{sum.totalDailySales.toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Cash')}:{' '}
                            <strong className={sum.totalCashNet < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                              {sum.totalCashNet.toFixed(2)}
                            </strong>
                          </span>
                          <span className={sum.cashPurchasesOnly > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}>
                            {t('Cash Purchase')}:{' '}
                            <strong>{sum.cashPurchasesOnly > 0 ? `-${sum.cashPurchasesOnly.toFixed(2)}` : '0.00'}</strong>
                          </span>
                          <span className={sum.salesReturnsTotal > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                            {t('Sales Return')}:{' '}
                            <strong>{sum.salesReturnsTotal > 0 ? `-${sum.salesReturnsTotal.toFixed(2)}` : '0.00'}</strong>
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedCategory(catKey)}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {closedRec ? t('View') : t('Close')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handlePrintDynamicClosingSlip({
                              record: closedRec,
                              category: catKey,
                              shiftSlot: closedRec?.shiftSlot || selectedShift,
                              branchId: drawerBranchId,
                              date: selectedDate,
                            })
                          }
                          title={`${t('Print')} ${erpStore.getClosingCategoryLabel(catKey)}`}
                          className="p-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white"
                        >
                          <Printer className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. TOP PAYMENT METHOD TOTALS & SEPARATE TOTAL CASH BAR */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-stretch gap-2">
              {/* Prominent Separate Total Cash Card (reflects Cash Return, Cash Purchase & Tea/Tip Expense; allows negative) */}
              <div className="flex-1 min-w-[165px] px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-400 dark:border-emerald-700/60">
                <span className="text-[10px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-300 block">
                  {t('Total Cash')} ({erpStore.getClosingCategoryLabel(selectedCategory)})
                </span>
                <div
                  className={`text-base sm:text-lg font-mono font-black tabular-nums ltr-keep mt-0.5 ${
                    liveSummary.totalCashNet < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {currency} {liveSummary.totalCashNet.toFixed(2)}
                </div>
                <span className="text-[9.5px] font-mono text-emerald-700/80 dark:text-emerald-400/80 ltr-keep block">
                  {t('Expected Drawer')}: {currency} {liveSummary.expectedClosingCash.toFixed(2)}
                </span>
                {(liveSummary.totalCashReturns > 0 ||
                  liveSummary.cashPurchasesOnly > 0 ||
                  liveSummary.teaExpenses > 0 ||
                  liveSummary.otherCashExpenses > 0) && (
                  <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400 ltr-keep block">
                    {t('In')} {liveSummary.totalCashReceived.toFixed(2)}
                    {liveSummary.totalCashReturns > 0 ? ` − ${t('Ret')} ${liveSummary.totalCashReturns.toFixed(2)}` : ''}
                    {liveSummary.cashPurchasesOnly > 0 ? ` − ${t('Pur')} ${liveSummary.cashPurchasesOnly.toFixed(2)}` : ''}
                    {liveSummary.teaExpenses > 0 ? ` − ${t('Tea/Tip')} ${liveSummary.teaExpenses.toFixed(2)}` : ''}
                    {liveSummary.otherCashExpenses > 0 ? ` − ${t('Exp')} ${liveSummary.otherCashExpenses.toFixed(2)}` : ''}
                  </span>
                )}
              </div>

              {/* Prominent Cash Return Card (Big QAR main figure for actual Return amount + clear cash deduction impact) */}
              {(() => {
                const headlineReturn = Math.max(liveSummary.totalCashReturns, liveSummary.salesReturnsTotal);
                return (
                  <div
                    className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-rose-50/80 dark:bg-rose-950/25 border-2 border-rose-300 dark:border-rose-800/70"
                    title={`${t('Cash Return')}: -${currency} ${liveSummary.totalCashReturns.toFixed(2)} | ${t('Total Return')}: ${currency} ${headlineReturn.toFixed(2)}`}
                  >
                    <span className="text-[10px] font-black uppercase tracking-wide text-rose-700 dark:text-rose-300 flex items-center gap-1">
                      <RotateCcw className="w-3 h-3" /> {t('Cash Return')}
                    </span>
                    <div className="text-lg sm:text-xl font-mono font-black text-rose-700 dark:text-rose-300 tabular-nums ltr-keep mt-0.5">
                      {headlineReturn > 0 ? '-' : ''}{currency} {headlineReturn.toFixed(2)}
                    </div>
                    {liveSummary.salesReturnsTotal > liveSummary.totalCashReturns && (
                      <span className="text-[9.5px] font-mono text-rose-600/90 dark:text-rose-400 ltr-keep block">
                        {t('Cash Deducted')}: {liveSummary.totalCashReturns > 0 ? '-' : ''}{currency} {liveSummary.totalCashReturns.toFixed(2)}
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* ATM / Card (Net balance after commission as main headline; Gross shown as reference) */}
              <div className="flex-1 min-w-[135px] px-3 py-2 rounded-xl bg-cyan-50/70 dark:bg-cyan-950/20 border border-cyan-200 dark:border-cyan-800/60">
                <span className="text-[10px] font-bold uppercase text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                  <CreditCard className="w-3 h-3" /> {t('ATM / Card')}
                </span>
                <div className="text-base sm:text-lg font-mono font-black text-cyan-800 dark:text-cyan-200 tabular-nums ltr-keep mt-0.5">
                  {currency} {liveSummary.cardSalesNet.toFixed(2)}
                </div>
                {liveSummary.cardSalesTotal > 0 && Math.abs(liveSummary.cardSalesTotal - liveSummary.cardSalesNet) > 0.009 && (
                  <span className="text-[9.5px] font-mono text-indigo-700 dark:text-indigo-300 ltr-keep">
                    {t('Gross')}: {currency} {liveSummary.cardSalesTotal.toFixed(2)}
                  </span>
                )}
              </div>

              {/* Bank Transfer */}
              <div className="flex-1 min-w-[130px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">
                  {t('Bank Transfer')}
                </span>
                <div className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-white tabular-nums ltr-keep mt-0.5">
                  {currency} {liveSummary.bankSalesTotal.toFixed(2)}
                </div>
              </div>

              {/* Total Sales (Gross Sale as primary headline; Net Sale shown clearly when returns exist) */}
              <div className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 dark:border-slate-700">
                <span className="text-[10px] font-bold uppercase text-slate-300 block">
                  {t('Total Sales')}
                </span>
                <div className="text-base sm:text-lg font-mono font-black tabular-nums ltr-keep mt-0.5 text-white">
                  {currency} {liveSummary.totalDailySales.toFixed(2)}
                </div>
                {liveSummary.salesReturnsTotal > 0 && (
                  <span
                    className={`text-[9px] font-mono ltr-keep block ${
                      liveSummary.netDailySales < 0 ? 'text-rose-300' : 'text-slate-300'
                    }`}
                  >
                    {t('Net')}: {currency} {liveSummary.netDailySales.toFixed(2)} (−{liveSummary.salesReturnsTotal.toFixed(2)})
                  </span>
                )}
              </div>
            </div>

            <AtmCardClosingReceivePanel
              currentUser={currentUser}
              branchId={erpStore.activeBranchId || currentUser.branchId}
              liveCardBalance={liveSummary.cardSalesNet || 0}
            />

            {/* Secondary Compact Operational Strip (Cash Purchase, Tea Expense, Credit / Udhar BELOW Return) */}
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono">
              <div className="px-2.5 py-1.5 rounded-lg bg-rose-50/60 dark:bg-rose-950/20 flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-sans uppercase text-rose-700 dark:text-rose-300 flex items-center gap-1">
                  <ShoppingBag className="w-3 h-3" /> {t('Cash Purchase')}
                </span>
                <strong className="text-rose-600 dark:text-rose-400 ltr-keep">-{liveSummary.cashPurchasesOnly.toFixed(2)}</strong>
              </div>
              <div className="px-2.5 py-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-sans uppercase text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <Coffee className="w-3 h-3" /> {t('Tea / Tip Expense')}
                </span>
                <div className="flex items-center gap-1">
                  <strong className="text-amber-700 dark:text-amber-300 ltr-keep">-{liveSummary.teaExpenses.toFixed(2)}</strong>
                  {!isReadOnly && drawerBranchId !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setShowTeaQuickForm((prev) => !prev)}
                      title={t('Add Tea / Tip Expense')}
                      className="px-1 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/60 hover:bg-amber-300 dark:hover:bg-amber-800 text-amber-900 dark:text-amber-100 text-[9px] font-sans font-black leading-none"
                    >
                      +
                    </button>
                  )}
                </div>
              </div>
              <div
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-1"
                title={`${t('Credit Sales (Udhar)')}: ${currency} ${liveSummary.creditSalesTotal.toFixed(2)}`}
              >
                <span className="text-[9.5px] font-sans uppercase text-amber-700 dark:text-amber-300 font-semibold">{t('Credit / Udhar')}</span>
                <strong className="text-amber-700 dark:text-amber-300 ltr-keep">
                  {liveSummary.creditSalesTotal.toFixed(2)}
                </strong>
              </div>
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-sans uppercase text-slate-500">{t('Credit Pur.')}</span>
                <strong className="text-slate-700 dark:text-slate-300 ltr-keep">{liveSummary.creditPurchasesTotal.toFixed(2)}</strong>
              </div>
              <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-sans uppercase text-slate-500">{t('Tendered/Chg')}</span>
                <strong className="text-emerald-600 dark:text-emerald-400 ltr-keep">
                  {liveSummary.cashReceivedGross.toFixed(0)}/-{liveSummary.cashChangeReturned.toFixed(0)}
                </strong>
              </div>
            </div>

            {/* TOTAL ATM PAYMENT — Complete Daily ATM / Card Summary, Tips Recipient Details & Product Category Breakdown */}
            {(() => {
              const atmFeePct =
                typeof erpStore.settings.cardProcessingFeePercent === 'number'
                  ? erpStore.settings.cardProcessingFeePercent
                  : 2.5;
              const atmGross = roundMoney(liveSummary.cardSalesTotal);
              const atmFee = roundMoney(liveSummary.cardFeeTotal);
              const atmService = roundMoney(liveSummary.cardServiceChargeTotal);
              const atmTips = roundMoney(liveSummary.cardTipsTotal);
              const atmManualAdj = roundMoney(liveSummary.cardManualAdjustmentTotal);
              const atmFinalNet = roundMoney(liveSummary.cardSalesNet);
              const activeAtmCategories = (liveSummary.cardByProductCategory || []).filter(
                (c) => c.grossAmount > 0 || c.tipsAmount > 0
              );

              return (
                <div className="mt-3 p-3.5 rounded-2xl bg-cyan-50/50 dark:bg-cyan-950/20 border-2 border-cyan-300/80 dark:border-cyan-800/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-200 dark:border-cyan-800/70 pb-2">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-5 h-5 text-cyan-700 dark:text-cyan-300 shrink-0" />
                      <h3 className="text-base sm:text-lg font-black uppercase tracking-wide text-cyan-900 dark:text-cyan-100">
                        {t('TOTAL ATM PAYMENT')}
                      </h3>
                    </div>
                    <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-cyan-700 text-white tabular-nums ltr-keep">
                      {t('FINAL NET AMOUNT')}: {atmFinalNet.toFixed(2)} {currency}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    {/* Complete Daily ATM Totals Table */}
                    <div className="lg:col-span-6 overflow-x-auto rounded-xl border border-cyan-200 dark:border-cyan-800/70 bg-white dark:bg-slate-900">
                      <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                        <thead className="bg-cyan-100/70 dark:bg-cyan-950/50 text-[10px] uppercase font-bold text-cyan-900 dark:text-cyan-200 border-b border-cyan-200 dark:border-cyan-800">
                          <tr>
                            <th className="py-2 px-3">{t('Description')}</th>
                            <th className={`py-2 px-3 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Amount')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                          <tr>
                            <td className="py-1.5 px-3 font-sans font-semibold text-slate-800 dark:text-slate-200">
                              {t('Gross Card Amount')}
                            </td>
                            <td className={`py-1.5 px-3 ${isRtl ? 'text-left' : 'text-right'} font-bold text-slate-900 dark:text-white ltr-keep`}>
                              {atmGross.toFixed(2)} {currency}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              {t('ATM Deduction')} ({atmFeePct}%)
                            </td>
                            <td className={`py-1.5 px-3 ${isRtl ? 'text-left' : 'text-right'} text-rose-700 dark:text-rose-400 ltr-keep`}>
                              {atmFee.toFixed(2)} {currency}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              {t('Service Charge')}
                            </td>
                            <td className={`py-1.5 px-3 ${isRtl ? 'text-left' : 'text-right'} text-rose-700 dark:text-rose-400 ltr-keep`}>
                              {atmService.toFixed(2)} {currency}
                            </td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              {t('Total Tips')}
                            </td>
                            <td className={`py-1.5 px-3 ${isRtl ? 'text-left' : 'text-right'} text-amber-700 dark:text-amber-300 font-semibold ltr-keep`}>
                              {atmTips.toFixed(2)} {currency}
                            </td>
                          </tr>
                          {Math.abs(atmManualAdj) > 0.001 && (
                            <tr>
                              <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                                {t('Manual Adjustment')}
                              </td>
                              <td className={`py-1.5 px-3 ${isRtl ? 'text-left' : 'text-right'} text-slate-700 dark:text-slate-300 ltr-keep`}>
                                {atmManualAdj.toFixed(2)} {currency}
                              </td>
                            </tr>
                          )}
                          <tr className="bg-emerald-50/90 dark:bg-emerald-950/35 border-t-2 border-emerald-400 dark:border-emerald-700">
                            <td className="py-2 px-3 font-sans font-black uppercase text-emerald-900 dark:text-emerald-200">
                              {t('FINAL NET AMOUNT')}
                            </td>
                            <td className={`py-2 px-3 ${isRtl ? 'text-left' : 'text-right'} font-black text-sm text-emerald-800 dark:text-emerald-200 ltr-keep`}>
                              {atmFinalNet.toFixed(2)} {currency}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {/* Tips Recipient Details & Product Category Wise ATM Breakdown */}
                    <div className="lg:col-span-6 space-y-2.5">
                      <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between border-b border-amber-100 dark:border-amber-900/50 pb-1">
                          <span className="text-[11px] font-black uppercase text-amber-800 dark:text-amber-200">
                            {t('Tips Recipient Details')}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-300 ltr-keep">
                            {atmTips.toFixed(2)} {currency}
                          </span>
                        </div>
                        {liveSummary.cardTipsByRecipient.length === 0 ? (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 py-1">
                            {t('No ATM/Card tips recorded for this date.')}
                          </p>
                        ) : (
                          <div className="space-y-1">
                            {liveSummary.cardTipsByRecipient.map((recItem, idx) => (
                              <div
                                key={`${recItem.recipientType}-${recItem.recipientName}-${idx}`}
                                className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg bg-amber-50/70 dark:bg-amber-950/25"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/70 text-[9.5px] font-bold uppercase text-amber-900 dark:text-amber-100 shrink-0">
                                    {t(recItem.recipientTypeLabel)}
                                  </span>
                                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                                    {recItem.recipientName}
                                  </span>
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                                    ({recItem.count})
                                  </span>
                                </div>
                                <span className="font-mono font-black text-amber-800 dark:text-amber-200 ltr-keep shrink-0">
                                  {recItem.totalAmount.toFixed(2)} {currency}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {activeAtmCategories.length > 0 && (
                        <div className="rounded-xl border border-cyan-200 dark:border-cyan-800/70 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                          <div className="text-[11px] font-black uppercase text-cyan-800 dark:text-cyan-200 border-b border-cyan-100 dark:border-cyan-900/50 pb-1">
                            {t('Product Category Wise ATM Summary')}
                          </div>
                          <div className="space-y-1">
                            {activeAtmCategories.map((cat) => (
                              <div
                                key={cat.categoryKey}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950"
                              >
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {t(cat.categoryLabel)}
                                </span>
                                <span className="font-mono text-[10.5px] text-slate-600 dark:text-slate-300 ltr-keep">
                                  {t('Gross')}: {cat.grossAmount.toFixed(2)} · {t('Tips')}: {cat.tipsAmount.toFixed(2)} ·{' '}
                                  <strong className="text-emerald-700 dark:text-emerald-300">
                                    {t('Net')}: {cat.netAmount.toFixed(2)} {currency}
                                  </strong>
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {(liveSummary.purchaseReturnCashReceived > 0 || liveSummary.totalPurchaseReturns > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/50 flex items-center justify-between gap-2">
                  <span className="text-[9.5px] font-sans uppercase font-semibold text-emerald-700 dark:text-emerald-300">
                    {t('Purchase Return Cash In')}
                  </span>
                  <strong className="text-emerald-700 dark:text-emerald-300 ltr-keep">
                    +{currency} {liveSummary.purchaseReturnCashReceived.toFixed(2)}
                  </strong>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[9.5px] font-sans uppercase text-slate-600 dark:text-slate-400">
                    {t('Total Purchase Returns')}
                  </span>
                  <strong className="text-slate-800 dark:text-slate-200 ltr-keep">
                    {currency} {liveSummary.totalPurchaseReturns.toFixed(2)}
                    {liveSummary.totalPurchaseReturns > liveSummary.purchaseReturnCashReceived && (
                      <span className="text-[9.5px] font-normal text-slate-500 ml-1">
                        ({t('Supplier Adj')}: {subMoney(liveSummary.totalPurchaseReturns, liveSummary.purchaseReturnCashReceived).toFixed(2)})
                      </span>
                    )}
                  </strong>
                </div>
              </div>
            )}

            {showTeaQuickForm && !isReadOnly && drawerBranchId !== 'ALL' && (
              <form
                onSubmit={handleAddTeaExpense}
                className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200 dark:border-amber-800/50 text-xs"
              >
                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <Coffee className="w-3.5 h-3.5" /> {t('Add Tea / Tip Expense')}:
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={teaAmountInput}
                  onChange={(e) => setTeaAmountInput(e.target.value)}
                  placeholder={`${t('Amount')} (${currency})`}
                  className="w-28 bg-slate-50 dark:bg-slate-950 border border-amber-300 dark:border-amber-700 rounded-lg px-2.5 py-1 font-mono font-bold text-slate-900 dark:text-white ltr-keep"
                  required
                />
                <input
                  type="text"
                  value={teaNoteInput}
                  onChange={(e) => setTeaNoteInput(e.target.value)}
                  placeholder={t('Note (optional)...')}
                  className="flex-1 min-w-[140px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px]"
                >
                  {t('Save')}
                </button>
                <button
                  type="button"
                  onClick={requestCloseTeaQuickForm}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[11px]"
                >
                  {t('Cancel')}
                </button>
              </form>
            )}
          </div>

          {/* 3. SHIFT-WISE SALES BREAKDOWN STRIP (SHIFT 1 / SHIFT 2 SEPARATELY) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wide text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                {t('Full Day Daily Summary')} — {erpStore.getClosingCategoryLabel(selectedCategory)} ({selectedDate})
              </h3>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                {t('Full day closing per selected date — change the date above to view or close any day')}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              {/* Full Day Daily Summary (Shift 1 / Shift 2 removed — Full Day Closing Only) */}
              {(() => {
                const isSelected = true;
                const closedFullDay = findCategoryShiftRecord(selectedCategory, 'full_day', 'closed');
                return (
                  <div
                    onClick={() => setSelectedShift('full_day')}
                    className={`cursor-pointer p-3 rounded-xl border transition ${
                      isSelected
                        ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-500 ring-1 ring-emerald-500/40'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-emerald-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-black text-slate-900 dark:text-white">{t('Full Day')}</span>
                        <span className="ms-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">(00:00–23:59)</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {closedFullDay ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase">
                            <Lock className="w-2.5 h-2.5" />
                            {t('CLOSED')}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[9px] font-bold uppercase">
                            {t('OPEN')}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            handlePrintDynamicClosingSlip({
                              record: closedFullDay,
                              category: selectedCategory,
                              shiftSlot: 'full_day',
                              branchId: drawerBranchId,
                              date: selectedDate,
                            });
                          }}
                          title={t('Print Full Day Slip')}
                          className="p-1 rounded bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <Printer className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="text-base font-mono font-black text-slate-900 dark:text-white ltr-keep">
                        {currency} {liveSummary.totalDailySales.toFixed(2)}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-bold ltr-keep ${
                          liveSummary.totalCashNet < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {t('Cash')}: {liveSummary.totalCashNet.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-400 ltr-keep">
                      <span>{t('Card')}: {liveSummary.cardSalesNet.toFixed(2)}</span>
                      <span>{t('Bank')}: {liveSummary.bankSalesTotal.toFixed(2)}</span>
                      {liveSummary.teaExpenses > 0 && (
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          {t('Tea/Tip')}: -{liveSummary.teaExpenses.toFixed(2)}
                        </span>
                      )}
                    </div>
                    {(liveSummary.salesReturnsTotal > 0 || liveSummary.totalCashReturns > 0) && (
                      <div className="mt-1 text-[10px] font-mono text-rose-600 dark:text-rose-400 font-bold ltr-keep">
                        {t('Cash Return')}: -{Math.max(liveSummary.totalCashReturns, liveSummary.salesReturnsTotal).toFixed(2)}
                        {liveSummary.salesReturnsTotal > liveSummary.totalCashReturns &&
                          ` (${t('Cash')}: -${liveSummary.totalCashReturns.toFixed(2)})`}
                      </div>
                    )}
                    {closedFullDay?.collectedByName && (
                      <div className="mt-1 text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold truncate">
                        {closedFullDay.collectedByRoleLabel}: {closedFullDay.collectedByName}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 4. OPEN DAILY CASH DRAWER + COMPACT CASH CLOSING DIRECTLY BELOW IT */}
          <div className="space-y-3">
            {/* Open Daily Cash Drawer (Compact) */}
            {!isReadOnly && (
              <form
                onSubmit={handleOpenDrawer}
                className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm flex items-center gap-2">
                    <PlusCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    {t('Open Daily Cash Drawer')}
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      {activeBranchDisplayName} • {erpStore.getClosingCategoryLabel(selectedCategory)} • {erpStore.getShiftSlotLabel(selectedShift)}
                    </span>
                  </h3>
                  {activePendingRecord && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-cyan-50 dark:bg-cyan-950 border border-cyan-300 dark:border-cyan-700/50 text-cyan-700 dark:text-cyan-300 text-[10px] font-bold">
                      <Clock className="w-3 h-3" />
                      {t('Opened')}: {currency} {activePendingRecord.openingCash.toFixed(2)} ({activePendingRecord.openedBy})
                    </span>
                  )}
                </div>

                {!activeClosedRecord ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs items-end">
                    <div className="sm:col-span-3">
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold text-[11px]">
                        {`${t('Opening Cash Float')} (${currency})`}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={openingCashInput}
                        onChange={(e) => setOpeningCashInput(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold ltr-keep"
                        required
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold text-[11px]">
                        {t('Shift Notes')}
                      </label>
                      <input
                        type="text"
                        value={openNotes}
                        onChange={(e) => setOpenNotes(e.target.value)}
                        placeholder={t('Morning / evening drawer opening float...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <button
                        type="submit"
                        disabled={drawerBranchId === 'ALL'}
                        className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-sm transition"
                      >
                        {activePendingRecord ? t('Update Opening Float') : t('Open Shift Cash Drawer')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Opening float locked at')} <strong className="font-mono ltr-keep">{currency} {activeClosedRecord.openingCash.toFixed(2)}</strong> ({t('shift is closed below')}).
                  </p>
                )}
              </form>
            )}

            {/* DIRECTLY BELOW "Open Daily Cash Drawer": COMPACT CASH CLOSING WITH ROLE SELECTION & PASSWORD LOCK */}
            <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border-2 border-cyan-300/80 dark:border-cyan-700/60 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                    {activeClosedRecord ? <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <DollarSign className="w-4 h-4" />}
                  </div>
                  <div>
                    <h3 className="font-black text-slate-900 dark:text-white text-xs sm:text-sm flex flex-wrap items-center gap-1.5">
                      <span>{t('Cash Closing')}</span>
                      <span className="px-2 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 text-[10px] font-bold">
                        {erpStore.getClosingCategoryLabel(selectedCategory)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                        {activeBranchDisplayName}
                      </span>
                    </h3>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Full Day Closing Only (Shift option removed) */}
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold">
                    {t('Full Day')} · {selectedDate}
                  </span>

                  <button
                    type="button"
                    onClick={() =>
                      handlePrintDynamicClosingSlip({
                        record: activeClosedRecord || activePendingRecord,
                        category: selectedCategory,
                        shiftSlot: 'full_day',
                        branchId: drawerBranchId,
                        date: selectedDate,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white text-xs font-bold shadow-sm"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {t('Print Slip')}
                  </button>
                </div>
              </div>

              {/* Clear Shift Close Breakdown Strip: Total Sales (Net after ATM comm), Cash Return, Actual/Expected Cash, ATM/Card (Net), Bank Transfer, Tea/Tip Expense */}
              {(() => {
                const isLegacyClosedMissingReturn = Boolean(
                  activeClosedRecord &&
                    activeClosedRecord.salesReturnCashRefunds === undefined &&
                    (activeClosedRecord.refundsOut || 0) === 0 &&
                    shiftAdjustedMetrics.salesReturnCash > 0
                );
                const displayCardTotal = activeClosedRecord?.cardSalesTotal ?? shiftAdjustedMetrics.cardTotal;
                const recCardNetIsLegacyFractional = Boolean(
                  activeClosedRecord &&
                    typeof activeClosedRecord.cardSalesNet === 'number' &&
                    Math.abs(activeClosedRecord.cardSalesNet - Math.round(activeClosedRecord.cardSalesNet)) > 0.0001 &&
                    Math.abs((activeClosedRecord.cardSalesTotal ?? 0) - shiftAdjustedMetrics.cardTotal) < 0.02
                );
                const displayCardNet = roundMoney(
                  recCardNetIsLegacyFractional
                    ? shiftAdjustedMetrics.cardNetTotal
                    : activeClosedRecord?.cardSalesNet ?? shiftAdjustedMetrics.cardNetTotal
                );
                const cardDedDiff = Math.max(0, subMoney(displayCardTotal, displayCardNet));
                const rawClosedGross = activeClosedRecord?.grossSalesTotal;
                const isLegacyPreCommissionTotal = Boolean(
                  activeClosedRecord &&
                    typeof rawClosedGross === 'number' &&
                    cardDedDiff > 0 &&
                    Math.abs(rawClosedGross - addMoney(shiftAdjustedMetrics.totalSales, cardDedDiff)) < 0.02
                );
                const displayTotalSales =
                  activeClosedRecord && typeof rawClosedGross === 'number'
                    ? isLegacyPreCommissionTotal
                      ? subMoney(rawClosedGross, cardDedDiff)
                      : rawClosedGross
                    : shiftAdjustedMetrics.totalSales;
                const rawDisplayCashReturn = activeClosedRecord
                  ? isLegacyClosedMissingReturn
                    ? shiftAdjustedMetrics.salesReturnCash
                    : roundMoney(
                        Math.max(
                          activeClosedRecord.salesReturnCashRefunds ?? 0,
                          activeClosedRecord.refundsOut ?? 0
                        )
                      )
                  : shiftAdjustedMetrics.salesReturnCash;
                const displayTotalReturns = Math.max(
                  rawDisplayCashReturn,
                  activeClosedRecord
                    ? roundMoney(activeClosedRecord.salesReturnsTotal ?? shiftAdjustedMetrics.salesReturnsTotal)
                    : shiftAdjustedMetrics.salesReturnsTotal
                );
                const displayCashReturn =
                  rawDisplayCashReturn > 0 ? rawDisplayCashReturn : displayTotalReturns;
                const displayExpectedCash = activeClosedRecord
                  ? isLegacyClosedMissingReturn
                    ? subMoney(activeClosedRecord.expectedClosingCash, shiftAdjustedMetrics.salesReturnCash)
                    : roundMoney(activeClosedRecord.expectedClosingCash)
                  : shiftAdjustedMetrics.expectedCash;
                const displayActualCash =
                  activeClosedRecord?.actualCountedCash !== undefined
                    ? roundMoney(activeClosedRecord.actualCountedCash)
                    : actualCountedInput !== '' && !isNaN(parseFloat(actualCountedInput))
                    ? roundMoney(parseFloat(actualCountedInput))
                    : displayExpectedCash;
                const displayBankTotal = activeClosedRecord?.bankSalesTotal ?? shiftAdjustedMetrics.bankTotal;
                const displayTeaExpense = activeClosedRecord?.teaExpenses ?? shiftAdjustedMetrics.teaExpenses;

                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] font-mono">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 dark:border-slate-700">
                      <span className="text-[9px] font-sans uppercase text-slate-300 block">{t('Total Sales')}</span>
                      <strong className="text-sm sm:text-base font-black text-white ltr-keep block">
                        {currency} {displayTotalSales.toFixed(2)}
                      </strong>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-rose-50/80 dark:bg-rose-950/25 border-2 border-rose-300 dark:border-rose-800/70">
                      <span className="text-[9px] font-sans font-bold uppercase text-rose-700 dark:text-rose-300 block">{t('Cash Return')}</span>
                      <strong className="text-sm sm:text-base font-black text-rose-700 dark:text-rose-300 ltr-keep block">
                        {displayTotalReturns > 0 ? '-' : ''}{currency} {displayTotalReturns.toFixed(2)}
                      </strong>
                      {displayTotalReturns > 0 && (
                        <span className="text-[9px] text-rose-600/90 dark:text-rose-400 ltr-keep block">
                          {t('Cash Impact')}: {displayCashReturn > 0 ? '-' : ''}{currency} {displayCashReturn.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700/60">
                      <span className="text-[9px] font-sans uppercase text-emerald-700 dark:text-emerald-300 font-bold block">
                        {activeClosedRecord ? t('Actual Cash') : t('Actual / Expected Cash')}
                      </span>
                      <strong
                        className={`text-sm sm:text-base font-black ltr-keep block ${
                          displayActualCash < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-800 dark:text-emerald-200'
                        }`}
                      >
                        {currency} {displayActualCash.toFixed(2)}
                      </strong>
                      <span className="text-[9px] text-emerald-700/80 dark:text-emerald-400/80 ltr-keep block">
                        {t('Expected')}: {displayExpectedCash.toFixed(2)}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/60">
                      <span className="text-[9px] font-sans uppercase text-cyan-700 dark:text-cyan-300 block">{t('ATM / Card')}</span>
                      <strong className="text-sm sm:text-base font-black text-cyan-800 dark:text-cyan-200 ltr-keep block">
                        {currency} {displayCardNet.toFixed(2)}
                      </strong>
                      {displayCardTotal > 0 && Math.abs(displayCardTotal - displayCardNet) > 0.009 && (
                        <span className="text-[9px] text-indigo-700 dark:text-indigo-300 ltr-keep block">
                          {t('Gross')}: {currency} {displayCardTotal.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <span className="text-[9px] font-sans uppercase text-slate-500 dark:text-slate-400 block">{t('Bank Transfer')}</span>
                      <strong className="text-sm sm:text-base font-black text-slate-900 dark:text-white ltr-keep block">
                        {currency} {displayBankTotal.toFixed(2)}
                      </strong>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60">
                      <span className="text-[9px] font-sans uppercase text-amber-800 dark:text-amber-300 block">{t('Tea / Tip Expense')}</span>
                      <strong className="text-sm sm:text-base font-black text-amber-700 dark:text-amber-300 ltr-keep block">
                        {displayTeaExpense > 0 ? '-' : ''}{currency} {displayTeaExpense.toFixed(2)}
                      </strong>
                    </div>
                  </div>
                );
              })()}

              {/* Compact Drawer Flow Reference (Opening, Cash In, Outflows) */}
              <div className="grid grid-cols-3 gap-2 text-[10.5px] font-mono">
                <div className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                  <span className="text-[9px] font-sans uppercase text-slate-500">{t('Opening')}</span>
                  <strong className="text-slate-900 dark:text-white ltr-keep">{currency} {shiftAdjustedMetrics.opening.toFixed(2)}</strong>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/15 border border-emerald-200/70 dark:border-emerald-900/40 flex items-center justify-between gap-1">
                  <span className="text-[9px] font-sans uppercase text-emerald-700 dark:text-emerald-300">{t('Cash In')}</span>
                  <strong className="text-emerald-700 dark:text-emerald-400 ltr-keep flex items-center gap-0.5">
                    <TrendingUp className="w-3 h-3" />+{shiftAdjustedMetrics.cashIn.toFixed(2)}
                  </strong>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-rose-50/60 dark:bg-rose-950/15 border border-rose-200/70 dark:border-rose-900/40 flex items-center justify-between gap-1">
                  <span className="text-[9px] font-sans uppercase text-rose-700 dark:text-rose-300">{t('Outflows')}</span>
                  <strong className="text-rose-600 dark:text-rose-400 ltr-keep flex items-center gap-0.5">
                    <TrendingDown className="w-3 h-3" />-{shiftAdjustedMetrics.outflows.toFixed(2)}
                  </strong>
                </div>
              </div>

              {(() => {
                const shiftPrCash = activeClosedRecord
                  ? roundMoney(activeClosedRecord.purchaseReturnCashReceived ?? 0)
                  : shiftAdjustedMetrics.purchaseReturnCashReceived;
                const shiftPrTotal = activeClosedRecord
                  ? roundMoney(activeClosedRecord.totalPurchaseReturns ?? 0)
                  : shiftAdjustedMetrics.totalPurchaseReturns;
                if (shiftPrCash <= 0 && shiftPrTotal <= 0) return null;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px] font-mono">
                    <div className="px-2.5 py-1 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 flex items-center justify-between gap-1">
                      <span className="text-[9px] font-sans uppercase text-emerald-700 dark:text-emerald-300">
                        {t('Purchase Return Cash In')}
                      </span>
                      <strong className="text-emerald-700 dark:text-emerald-400 ltr-keep">+{currency} {shiftPrCash.toFixed(2)}</strong>
                    </div>
                    <div className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                      <span className="text-[9px] font-sans uppercase text-slate-500">
                        {t('Total Purchase Returns')}
                      </span>
                      <strong className="text-slate-700 dark:text-slate-300 ltr-keep">{currency} {shiftPrTotal.toFixed(2)}</strong>
                    </div>
                  </div>
                );
              })()}

              {activeClosedRecord ? (
                /* LOCKED CLOSED STATE */
                <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-400 dark:border-emerald-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black uppercase">
                        <Lock className="w-3 h-3" />
                        {t('CLOSED & LOCKED')}
                      </span>
                      {(() => {
                        const lifecycle = resolveClosingLifecycleDisplay(activeClosedRecord);
                        return (
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black uppercase ${lifecycle.badgeCls}`}>
                            {lifecycle.label}
                            {lifecycle.isApproved && lifecycle.approverName ? ` (${lifecycle.approverName})` : ''}
                          </span>
                        );
                      })()}
                      <span className="text-xs font-black text-emerald-900 dark:text-emerald-200">
                        {t('Cash Handed Over To')}: {activeClosedRecord.collectedByRoleLabel || t('Authorized Staff')} —{' '}
                        {activeClosedRecord.collectedByName || activeClosedRecord.closedBy}
                      </span>
                    </div>
                    {(() => {
                      const closedCardGross = activeClosedRecord.cardSalesTotal ?? 0;
                      const closedCardIsLegacyFrac = Boolean(
                        typeof activeClosedRecord.cardSalesNet === 'number' &&
                          Math.abs(activeClosedRecord.cardSalesNet - Math.round(activeClosedRecord.cardSalesNet)) > 0.0001 &&
                          Math.abs(closedCardGross - shiftAdjustedMetrics.cardTotal) < 0.02
                      );
                      const closedCardNet = roundMoney(
                        closedCardIsLegacyFrac
                          ? shiftAdjustedMetrics.cardNetTotal
                          : activeClosedRecord.cardSalesNet ?? closedCardGross
                      );
                      const closedCardDed = Math.max(0, subMoney(closedCardGross, closedCardNet));
                      const closedTotalSales =
                        typeof activeClosedRecord.grossSalesTotal === 'number' &&
                        closedCardDed > 0 &&
                        Math.abs(activeClosedRecord.grossSalesTotal - addMoney(shiftAdjustedMetrics.totalSales, closedCardDed)) < 0.02
                          ? subMoney(activeClosedRecord.grossSalesTotal, closedCardDed)
                          : activeClosedRecord.grossSalesTotal ?? shiftAdjustedMetrics.totalSales;
                      const closedCashRet =
                        activeClosedRecord.salesReturnCashRefunds === undefined &&
                        (activeClosedRecord.refundsOut || 0) === 0
                          ? shiftAdjustedMetrics.salesReturnCash
                          : Math.max(activeClosedRecord.salesReturnCashRefunds ?? 0, activeClosedRecord.refundsOut ?? 0);
                      const closedHeadlineRet = Math.max(
                        closedCashRet,
                        activeClosedRecord.salesReturnsTotal ?? shiftAdjustedMetrics.salesReturnsTotal
                      );
                      const closedExpected =
                        activeClosedRecord.salesReturnCashRefunds === undefined &&
                        (activeClosedRecord.refundsOut || 0) === 0 &&
                        shiftAdjustedMetrics.salesReturnCash > 0
                          ? subMoney(activeClosedRecord.expectedClosingCash, shiftAdjustedMetrics.salesReturnCash)
                          : activeClosedRecord.expectedClosingCash;
                      return (
                        <div className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 flex flex-wrap gap-x-3 gap-y-0.5 ltr-keep">
                          <span>
                            {t('Total Sales')}: <strong>{currency} {closedTotalSales.toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Cash Return')}:{' '}
                            <strong>
                              {closedHeadlineRet > 0 ? '-' : ''}{currency} {closedHeadlineRet.toFixed(2)}
                            </strong>
                            {closedHeadlineRet > closedCashRet ? ` (${t('Cash')}: -${closedCashRet.toFixed(2)})` : ''}
                          </span>
                          <span>
                            {t('Expected')}: <strong>{currency} {closedExpected.toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Actual Cash')}: <strong>{currency} {(activeClosedRecord.actualCountedCash ?? 0).toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Diff')}:{' '}
                            <strong>
                              {(activeClosedRecord.cashDifference ?? 0) > 0 ? '+' : ''}
                              {currency} {(activeClosedRecord.cashDifference ?? 0).toFixed(2)}
                            </strong>
                          </span>
                          <span>
                            {t('ATM / Card')}: <strong>{currency} {closedCardNet.toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Bank Transfer')}: <strong>{currency} {(activeClosedRecord.bankSalesTotal ?? 0).toFixed(2)}</strong>
                          </span>
                          <span>
                            {t('Tea / Tip')}: <strong>-{currency} {(activeClosedRecord.teaExpenses ?? 0).toFixed(2)}</strong>
                          </span>
                          {(activeClosedRecord.purchaseReturnCashReceived ?? 0) > 0 && (
                            <span>
                              {t('Pur. Return Cash')}: <strong>+{currency} {(activeClosedRecord.purchaseReturnCashReceived ?? 0).toFixed(2)}</strong>
                            </span>
                          )}
                          {(activeClosedRecord.totalPurchaseReturns ?? 0) > 0 &&
                            (activeClosedRecord.totalPurchaseReturns ?? 0) !== (activeClosedRecord.purchaseReturnCashReceived ?? 0) && (
                              <span>
                                {t('Pur. Return Total')}: <strong>{currency} {(activeClosedRecord.totalPurchaseReturns ?? 0).toFixed(2)}</strong>
                              </span>
                            )}
                          {activeClosedRecord.handoverConfirmedAt && (
                            <span>
                              {t('Confirmed')}: {formatQatarDateTime(activeClosedRecord.handoverConfirmedAt)}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    {activeClosedRecord.discrepancyReason && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                        {t('Note')}: {activeClosedRecord.discrepancyReason}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handlePrintDynamicClosingSlip({
                          record: activeClosedRecord,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {t('Print Closing Slip')}
                    </button>
                    {canReopen && !isReadOnly && (
                      <button
                        type="button"
                        onClick={() => setReopeningRecord(activeClosedRecord)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-400 text-amber-800 dark:text-amber-300 text-xs font-bold"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        {t('Admin Reopen')}
                      </button>
                    )}
                  </div>
                </div>
              ) : !isReadOnly ? (
                /* COMPACT CLOSING FORM WITH ROLE & PASSWORD LOCK */
                drawerBranchId === 'ALL' ? (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-200">
                      {t('Select a specific branch to close & lock this shift:')}
                    </span>
                    <select
                      value={drawerBranchId}
                      onChange={(e) => setDrawerBranchId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-400 font-bold text-slate-900 dark:text-white text-xs"
                    >
                      <option value="ALL">{t('-- Choose Branch --')}</option>
                      {authorizedBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.branchCode})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <form onSubmit={handleCloseShiftCategory} className="space-y-2.5 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
                      {/* Actual Counted Cash */}
                      <div className="lg:col-span-3">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-slate-700 dark:text-slate-300 font-bold text-[11px]">
                            {t('Actual Cash')} ({currency}) *
                          </label>
                          <button
                            type="button"
                            onClick={() => setActualCountedInput(shiftAdjustedMetrics.expectedCash.toFixed(2))}
                            className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 hover:underline"
                          >
                            {t('Match Expected')}
                          </button>
                        </div>
                        <input
                          type="number"
                          step="0.01"
                          value={actualCountedInput}
                          onChange={(e) => setActualCountedInput(e.target.value)}
                          placeholder={shiftAdjustedMetrics.expectedCash.toFixed(2)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-mono font-black ltr-keep"
                          required
                        />
                      </div>

                      {/* Role Selector: Admin / Driver / Shift In-Charge */}
                      <div className="lg:col-span-3">
                        <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold text-[11px] flex items-center gap-1">
                          <UserCheck className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                          {t('Cash Taken By (Role) *')}
                        </label>
                        <select
                          value={collectorRole}
                          onChange={(e) => setCollectorRole(e.target.value as CashCollectorRole)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r.key} value={r.key}>
                              {t(r.label)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Optional Staff Picker for Selected Role */}
                      <div className="lg:col-span-2">
                        <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold text-[11px]">
                          {t('Person (Optional)')}
                        </label>
                        <select
                          value={collectorUserId}
                          onChange={(e) => setCollectorUserId(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                        >
                          <option value="">{t('Any Authorized')}</option>
                          {roleStaffCandidates.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Password / PIN Lock */}
                      <div className="lg:col-span-2">
                        <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold text-[11px] flex items-center gap-1">
                          <KeyRound className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                          {t('Password / PIN *')}
                        </label>
                        <input
                          type="password"
                          value={collectorPassword}
                          onChange={(e) => setCollectorPassword(e.target.value)}
                          placeholder={t('Enter password/PIN')}
                          autoComplete="off"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                          required
                        />
                      </div>

                      {/* Close & Lock Submit */}
                      <div className="lg:col-span-2">
                        <button
                          type="submit"
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow-sm transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {t('Close & Lock')}
                        </button>
                      </div>
                    </div>

                    {/* Discrepancy reason field shown cleanly when counted differs */}
                    {actualCountedInput !== '' &&
                      !isNaN(parseFloat(actualCountedInput)) &&
                      Math.abs(parseFloat(actualCountedInput) - shiftAdjustedMetrics.expectedCash) > 0.009 && (
                        <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/50">
                          <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200 whitespace-nowrap ltr-keep">
                            {t('Difference')}:{' '}
                            {parseFloat(actualCountedInput) - shiftAdjustedMetrics.expectedCash > 0 ? '+' : ''}
                            {currency} {(parseFloat(actualCountedInput) - shiftAdjustedMetrics.expectedCash).toFixed(2)}
                          </span>
                          <input
                            type="text"
                            value={discrepancyReasonInput}
                            onChange={(e) => setDiscrepancyReasonInput(e.target.value)}
                            placeholder={t('Mandatory discrepancy reason (shortage / excess)...')}
                            className="flex-1 min-w-[200px] bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                            required
                          />
                        </div>
                      )}
                  </form>
                )
              ) : null}
            </div>
          </div>

          {/* 5. ITEM-WISE DAILY SALES — UNIFIED SINGLE-LINE LIST (NO PAYMENT METHOD LABELS) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <span>
                    {t('Item-Wise Daily Sales')} ({selectedDate})
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                    {erpStore.getClosingCategoryLabel(selectedCategory)}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('Unified item list — item name, quantity sold, and total sale amount')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold ltr-keep">
                  {liveSummary.unifiedSoldItems.length} {t('items')}
                </span>
                <span className="px-2 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 font-bold ltr-keep">
                  {t('Qty')}: {unifiedTotalQty}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black ltr-keep">
                  {currency} {unifiedTotalAmt.toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const brObj =
                      drawerBranchId !== 'ALL'
                        ? erpStore.branches.find((b) => erpStore.isSameBranch(b.id, drawerBranchId))
                        : undefined;
                    setSoldItemsPrintPayload({
                      branchTitle:
                        brObj?.name ||
                        (drawerBranchId === 'ALL'
                          ? 'ALL BRANCHES (CONSOLIDATED)'
                          : erpStore.getBranchName(drawerBranchId)) ||
                        erpStore.settings.shopNameEn,
                      branchCode: brObj?.branchCode ? ` (${brObj.branchCode})` : '',
                      branchAddress: brObj?.address || erpStore.settings.addressEn || '',
                      branchPhone: brObj?.phone || erpStore.settings.phone || '',
                      targetDate: rangeMode === 'custom' && effectiveEndDate !== selectedDate ? `${selectedDate} → ${effectiveEndDate}` : selectedDate,
                      categoryLabel: erpStore.getClosingCategoryLabel(selectedCategory),
                      printedAt: formatQatarDateTime(new Date().toISOString()),
                      itemRows: liveSummary.unifiedSoldItems.map((it) => ({
                        itemName: it.itemName,
                        quantity: Number(it.quantity || 0),
                        totalAmount: Number(it.totalAmount || 0),
                      })),
                      totalItemQty: unifiedTotalQty,
                      totalItemAmt: unifiedTotalAmt,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white font-sans font-bold text-[11px] shadow-xs transition"
                  title={t('Print Sold Items A4 Report')}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t('A4 Sold Items Print')}</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-80">
              <table className={`w-full table-fixed ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <colgroup>
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '52%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '16%' }} />
                </colgroup>
                <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                  <tr>
                    <th className="py-1.5 px-2">#</th>
                    <th className="py-1.5 px-2">{t('Item Name')}</th>
                    <th className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Qty')}</th>
                    <th className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Rate')}</th>
                    <th className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Total Sale')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {liveSummary.unifiedSoldItems.map((it, idx) => {
                    const avgRate = it.quantity > 0 ? it.totalAmount / it.quantity : 0;
                    return (
                      <tr key={`${it.itemName}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-2 font-mono text-[10px] text-slate-400">{idx + 1}</td>
                        <td className="py-1.5 px-2 font-semibold text-slate-900 dark:text-white whitespace-normal break-words">
                          {it.itemName}
                        </td>
                        <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums ltr-keep whitespace-nowrap`}>
                          {it.quantity}
                        </td>
                        <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} font-mono text-slate-700 dark:text-slate-300 tabular-nums ltr-keep whitespace-nowrap`}>
                          {avgRate.toFixed(2)}
                        </td>
                        <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} font-mono font-black text-emerald-700 dark:text-emerald-400 tabular-nums ltr-keep whitespace-nowrap`}>
                          {currency} {it.totalAmount.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                  {liveSummary.unifiedSoldItems.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-5 text-center text-slate-500 dark:text-slate-400">
                        {t('No items sold for')} {selectedDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
                {liveSummary.unifiedSoldItems.length > 0 && (
                  <tfoot className="bg-slate-50 dark:bg-slate-950 font-mono font-black border-t border-slate-300 dark:border-slate-700">
                    <tr>
                      <td colSpan={2} className="py-1.5 px-2 text-[10px] uppercase text-slate-600 dark:text-slate-300">
                        {t('Total')}
                      </td>
                      <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} text-slate-900 dark:text-white tabular-nums ltr-keep whitespace-nowrap`}>
                        {unifiedTotalQty}
                      </td>
                      <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} text-slate-400`}>—</td>
                      <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} text-emerald-700 dark:text-emerald-400 tabular-nums ltr-keep whitespace-nowrap`}>
                        {currency} {unifiedTotalAmt.toFixed(2)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* 5B. DEDICATED SALES RETURN SECTION (ALWAYS VISIBLE IN DAILY CASH CLOSING) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900/60 shadow-sm p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  {t('Sales Return')} ({selectedDate}{rangeMode === 'custom' ? ` → ${rangeEndDate}` : ''})
                </h3>
                <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[10px] font-bold">
                  {erpStore.getClosingCategoryLabel(selectedCategory)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold ltr-keep">
                  {liveSummary.salesReturnRows.length} {t('Returns')}
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-black ltr-keep">
                  {t('Total')}: -{currency} {liveSummary.salesReturnsTotal.toFixed(2)}
                </span>
                {liveSummary.salesReturnCashRefunds > 0 && (
                  <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-bold ltr-keep">
                    {t('Cash Deducted')}: -{currency} {liveSummary.salesReturnCashRefunds.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
            <div className="overflow-x-auto max-h-60">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 px-2">{t('Return #')}</th>
                    <th className="py-1.5 px-2">{t('Orig Inv #')}</th>
                    <th className="py-1.5 px-2">{t('Customer')}</th>
                    <th className="py-1.5 px-2">{t('Items & Barcode')}</th>
                    <th className="py-1.5 px-2">{t('Refund Method')}</th>
                    <th className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'}`}>{`${t('Amount')} (${currency})`}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {liveSummary.salesReturnRows.map((sr) => (
                    <tr key={sr.id} className="hover:bg-rose-50/40 dark:hover:bg-rose-950/20">
                      <td className="py-1.5 px-2 font-mono font-bold text-rose-700 dark:text-rose-300 whitespace-nowrap">
                        {sr.returnNumber}
                      </td>
                      <td className="py-1.5 px-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {sr.originalInvoiceNumber}
                      </td>
                      <td className="py-1.5 px-2 text-slate-800 dark:text-slate-200">
                        {sr.customerName}
                      </td>
                      <td className="py-1.5 px-2">
                        <div className="space-y-0.5">
                          {sr.items.map((it, idx) => (
                            <div key={`${sr.id}-it-${idx}`} className="text-[11px] leading-snug">
                              <span className="font-semibold text-slate-900 dark:text-white">{it.nameEn}</span>
                              <span className="ms-1 font-mono text-slate-500 dark:text-slate-400">×{it.quantity}</span>
                              {it.barcode && (
                                <span className="ms-1.5 px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] text-slate-700 dark:text-slate-300 ltr-keep">
                                  BC: {it.barcode}
                                </span>
                              )}
                              {it.imei1 && (
                                <span className="ms-1 font-mono text-[10px] text-cyan-700 dark:text-cyan-400 ltr-keep">
                                  IMEI: {it.imei1}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 whitespace-nowrap">
                        {sr.creditNoteIssued ? (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold uppercase text-[10px]">
                            CREDIT NOTE
                          </span>
                        ) : sr.isCashRefund ? (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold uppercase text-[10px]">
                            CASH (DEDUCTED)
                          </span>
                        ) : (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold uppercase text-[10px]">
                            {sr.refundMethod}
                          </span>
                        )}
                      </td>
                      <td className={`py-1.5 px-2 ${isRtl ? 'text-left' : 'text-right'} font-mono font-black text-rose-600 dark:text-rose-400 tabular-nums ltr-keep whitespace-nowrap`}>
                        -{currency} {sr.totalRefund.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {liveSummary.salesReturnRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500 dark:text-slate-400">
                        {t('No Sales Return recorded for')} {selectedDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Formula Reference Line */}
          <div className="p-2.5 bg-cyan-50/70 dark:bg-slate-900 rounded-xl border border-cyan-200 dark:border-slate-800 text-[10.5px] text-cyan-800 dark:text-cyan-300 flex items-center gap-2 font-mono">
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t('Expected Cash')} = {t('Opening')} ({liveSummary.openingCash.toFixed(2)}) + {t('Sales')} ({liveSummary.cashSales.toFixed(2)}) + {t('Dues')} ({liveSummary.customerPayments.toFixed(2)}) - {t('Cash Pur.')} ({liveSummary.cashPurchasesOnly.toFixed(2)}) - {t('Expense')} ({Math.max(0, liveSummary.cashExpenses - liveSummary.teaExpenses).toFixed(2)}) - {t('Tea Expense')} ({liveSummary.teaExpenses.toFixed(2)}) - {t('Suppliers')} ({liveSummary.supplierPayments.toFixed(2)}) - {t('HR')} ({liveSummary.salaryAndAdvancesOut.toFixed(2)}) - {t('Sales Return')} ({liveSummary.salesReturnCashRefunds.toFixed(2)})
              {liveSummary.otherCashRefunds > 0 ? ` - ${t('Other Refunds')} (${liveSummary.otherCashRefunds.toFixed(2)})` : ''}
            </span>
          </div>

          {/* Historical Cashbook Entries for Selected Date / Range */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                {t('Cash Transactions')} ({selectedDate}{rangeMode === 'custom' ? ` → ${rangeEndDate}` : ''})
              </h3>
              <span className="text-xs text-slate-500">{historicalData.entries.length} {t('transaction(s)')}</span>
            </div>
            <div className="overflow-x-auto max-h-56">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 px-2.5">{t('Date')}</th>
                    <th className="py-1.5 px-2.5">{t('Branch')}</th>
                    <th className="py-1.5 px-2.5">{t('Staff / Party')}</th>
                    <th className="py-1.5 px-2.5">{t('Category & Details')}</th>
                    <th className="py-1.5 px-2.5">{t('Method')}</th>
                    <th className={`py-1.5 px-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {historicalData.entries.map((c) => {
                    const isSalesReturnEntry =
                      c.category === 'refund' &&
                      (Boolean(c.referenceId && c.referenceId.startsWith('sret-')) ||
                        (c.description || '').toLowerCase().includes('sales return') ||
                        erpStore.salesReturns.some(
                          (sr) =>
                            sr.id === c.referenceId ||
                            (c.voucherNumber && sr.returnNumber === c.voucherNumber)
                        ));
                    return (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-2.5 font-mono">{c.date}</td>
                        <td className="py-1.5 px-2.5">{erpStore.getBranchName(c.branchId)}</td>
                        <td className="py-1.5 px-2.5">{c.partyName || c.createdBy}</td>
                        <td className="py-1.5 px-2.5">
                          {c.category === 'recharge_daily_profit' || c.category === 'recharge_monthly_closing' ? (
                            <span className="inline-block rounded bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200 font-bold uppercase text-[10px] px-1.5 py-0.5 me-1.5">
                              RECHARGE PROFIT
                            </span>
                          ) : isSalesReturnEntry ? (
                            <span className="inline-block rounded bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200 font-bold uppercase text-[10px] px-1.5 py-0.5 me-1.5">
                              SALES RETURN
                            </span>
                          ) : (
                            <span className="font-bold uppercase text-[10px] me-1.5">{c.category}</span>
                          )}
                          <span className="text-slate-600 dark:text-slate-400">{c.description}</span>
                        </td>
                        <td className="py-1.5 px-2.5 uppercase font-mono text-[10px]">{c.paymentMethod}</td>
                        <td className={`py-1.5 px-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-black ltr-keep ${c.type === 'cash_in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {c.type === 'cash_in' ? '+' : '-'}{c.amount.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                  {historicalData.entries.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-5 text-center text-slate-500">
                        {t('No cashbook transactions found for')} {selectedDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historical Cash Closings Audit History Table */}
          <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('Shift & Daily Cash Closing Audit History')}</h3>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">{scopedRecords.length} {t('Records')}</span>
            </div>

            <div className="overflow-x-auto">
              <table className={`w-full text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-2.5">{t('Date / Branch')}</th>
                    <th className="py-2 px-2.5">{t('Category / Shift')}</th>
                    <th className="py-2 px-2.5">{t('Collected By')}</th>
                    <th className="py-2 px-2.5">{t('Expected')}</th>
                    <th className="py-2 px-2.5">{t('Actual')}</th>
                    <th className="py-2 px-2.5">{t('Diff')}</th>
                    <th className="py-2 px-2.5">{t('Status')}</th>
                    <th className="py-2 px-2.5">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                  {scopedRecords.map((rec) => {
                    const isClosed = rec.status !== 'pending' || Boolean(rec.isLocked);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-2.5">
                          <div className="font-bold text-slate-900 dark:text-white">{rec.date}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-sans">
                            {rec.branchName || erpStore.getBranchName(rec.branchId)}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 font-sans">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              rec.closingCategory === 'repairing'
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {erpStore.getClosingCategoryLabel(rec.closingCategory || 'all')}
                          </span>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {rec.shiftLabel || erpStore.getShiftSlotLabel(rec.shiftSlot || 'full_day')}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 font-sans">
                          {rec.collectedByName ? (
                            <div>
                              <div className="font-bold text-emerald-700 dark:text-emerald-400 text-[11px]">
                                {rec.collectedByRoleLabel || erpStore.getCollectorRoleLabel(rec.collectedByRole || 'admin')}
                              </div>
                              <div className="text-[10px] text-slate-600 dark:text-slate-300">{rec.collectedByName}</div>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400">{rec.closedBy || rec.openedBy}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 font-bold text-slate-900 dark:text-white ltr-keep">
                          {rec.expectedClosingCash.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-2.5 font-bold text-cyan-700 dark:text-cyan-300 ltr-keep">
                          {rec.actualCountedCash !== undefined ? rec.actualCountedCash.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2.5 font-bold ltr-keep">
                          {rec.cashDifference !== undefined ? (
                            <span
                              className={
                                rec.cashDifference === 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : rec.cashDifference < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {rec.cashDifference > 0 ? '+' : ''}
                              {rec.cashDifference.toFixed(2)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 font-sans">
                          {(() => {
                            const lifecycle = resolveClosingLifecycleDisplay(rec);
                            return (
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                                    isClosed
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {isClosed && <Lock className="w-2.5 h-2.5" />}
                                  {isClosed ? t('CLOSED') : t(rec.status)}
                                </span>
                                {isClosed && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold uppercase text-[10px] ${lifecycle.badgeCls}`}
                                  >
                                    {lifecycle.label}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                          {rec.discrepancyReason && (
                            <div className="text-[10px] text-amber-600 dark:text-amber-300 mt-0.5">{rec.discrepancyReason}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 font-sans space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handlePrintDynamicClosingSlip({ record: rec })}
                            className="px-2 py-1 bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                            title={t('Print Closing Slip')}
                          >
                            <Printer className="w-3 h-3" />
                            {t('Slip')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintDynamicClosingSlip({ record: rec, initialPaperSize: 'A4' })}
                            className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                            title={t('A4 Cash Closing Sheet')}
                          >
                            <FileText className="w-3 h-3" />
                            <span>A4</span>
                          </button>
                          {(() => {
                            const lifecycle = resolveClosingLifecycleDisplay(rec);
                            if (lifecycle.isApproved) {
                              return (
                                <span className="text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                  {t('Approved')}
                                  {lifecycle.approverName ? ` (${lifecycle.approverName})` : ''}
                                </span>
                              );
                            }
                            if (lifecycle.isRejected) {
                              return (
                                <span
                                  title={rec.rejectionReason || ''}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                                >
                                  {t('Rejected')}
                                </span>
                              );
                            }
                            if (canApproveClosing && isClosed) {
                              return (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleApprove(rec.id)}
                                    className="px-2 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-[10px] font-bold"
                                  >
                                    {t('Approve')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectingClosingId(rec.id);
                                      setRejectClosingReason('');
                                    }}
                                    className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[10px] font-bold"
                                  >
                                    {t('Reject')}
                                  </button>
                                </>
                              );
                            }
                            return null;
                          })()}
                          {canReopen && !isReadOnly && isClosed && (
                            <button
                              type="button"
                              onClick={() => setReopeningRecord(rec)}
                              className="px-2 py-1 bg-amber-50 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-300 dark:border-slate-700 text-amber-700 dark:text-amber-300 rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                            >
                              <Unlock className="w-3 h-3" />
                              {t('Reopen')}
                            </button>
                          )}
                          {rec.ownerApprovalStatus === 'rejected' && rec.rejectionReason && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 whitespace-normal max-w-[200px]">
                              {rec.rejectionReason}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {scopedRecords.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-500 dark:text-slate-400 font-sans">
                        {t('No shift or daily cash closing records yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* DAILY CASH STATEMENT (10-COLUMN CASH TRANSACTION STATEMENT) */
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3 no-print">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 flex-1 text-xs">
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1 font-bold uppercase text-[10px]">{t('Branch')}</label>
                <select
                  value={stmtBranchId}
                  disabled={!canSelectBranch}
                  onChange={(e) => setStmtBranchId(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold disabled:opacity-70"
                >
                  {canSelectBranch && <option value="ALL">{t('All Branches')}</option>}
                  {authorizedBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.branchCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1 font-bold uppercase text-[10px]">{t('Date From')}</label>
                <input
                  type="date"
                  value={stmtDateFrom}
                  onChange={(e) => setStmtDateFrom(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1 font-bold uppercase text-[10px]">{t('Date To')}</label>
                <input
                  type="date"
                  value={stmtDateTo}
                  onChange={(e) => setStmtDateTo(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep"
                />
              </div>
              <div>
                <label className="text-slate-500 dark:text-slate-400 block mb-1 font-bold uppercase text-[10px]">{t('Search Account / Ref / Job')}</label>
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 text-slate-400 absolute ${isRtl ? 'right-3' : 'left-3'} top-2.5`} />
                  <input
                    type="text"
                    value={stmtQuery}
                    onChange={(e) => setStmtQuery(e.target.value)}
                    placeholder={t('Account, ref, staff...')}
                    className={`w-full ${isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'} py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-base md:text-xs text-slate-900 dark:text-white`}
                  />
                </div>
              </div>
            </div>

            <DocumentActionBar
              compact
              getTargetElement={() => cashStatementRef.current}
              documentNumber={`Cash-Statement-${stmtDateFrom || 'Start'}-to-${stmtDateTo || todayStr}`}
              branchName={stmtBranchId === 'ALL' ? 'All-Branches' : erpStore.getBranchName(stmtBranchId)}
              documentTitle="Cash Transaction Statement"
              pdfFormat="a4-landscape"
              whatsappMessage={`${stmtBranchId === 'ALL' ? erpStore.settings.shopNameEn : erpStore.getBranchName(stmtBranchId)} — Daily Cash Statement (${stmtDateFrom || 'Start'} to ${stmtDateTo || todayStr})`}
              printLabel={t('Print Statement')}
              onPrint={() =>
                printElementInHiddenIframe(cashStatementRef.current, {
                  title: 'Cash-Transaction-Statement',
                  pageCss: 'size: A4 landscape; margin: 8mm;',
                  dir,
                })
              }
            />
          </div>

          <div ref={cashStatementRef} className="space-y-3">
            <UnifiedPrintHeader
              printOnly
              documentTitle={t('Cash Transaction Statement')}
              branchId={stmtBranchId}
            />
            {/* Top Payment Method Totals Bar Above Statement Table */}
            <div className="flex flex-wrap items-stretch gap-2">
              <div className="flex-1 min-w-[135px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 dark:border-slate-700">
                <span className="text-[10px] font-bold uppercase text-slate-300 block">{t('Total Sales')}</span>
                <span className="text-base sm:text-lg font-mono font-black text-white ltr-keep block mt-0.5">
                  {currency} {statementData.paymentMethodTotals.totalSales.toFixed(2)}
                </span>
                {statementData.paymentMethodTotals.salesReturnsTotal > 0 && (
                  <span className="text-[9px] font-mono text-slate-300 ltr-keep block">
                    {t('Net')}: {currency} {statementData.paymentMethodTotals.netSales.toFixed(2)}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border-2 border-emerald-400 dark:border-emerald-700/60">
                <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300 block">{t('Total Cash')}</span>
                <span
                  className={`text-base sm:text-lg font-mono font-black ltr-keep block mt-0.5 ${
                    statementData.paymentMethodTotals.cash < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {currency} {statementData.paymentMethodTotals.cash.toFixed(2)}
                </span>
                <span className="text-[9.5px] font-mono text-emerald-700/80 dark:text-emerald-400/80 ltr-keep block">
                  {t('Expected Drawer')}: {currency} {statementData.paymentMethodTotals.expectedDrawer.toFixed(2)}
                </span>
                {(statementData.paymentMethodTotals.totalCashReturns > 0 ||
                  statementData.paymentMethodTotals.cashPurchasesOut > 0 ||
                  statementData.paymentMethodTotals.teaExpensesOut > 0) && (
                  <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400 ltr-keep block">
                    {t('In')} {statementData.paymentMethodTotals.grossCash.toFixed(2)}
                    {statementData.paymentMethodTotals.totalCashReturns > 0 ? ` − ${t('Ret')} ${statementData.paymentMethodTotals.totalCashReturns.toFixed(2)}` : ''}
                    {statementData.paymentMethodTotals.cashPurchasesOut > 0 ? ` − ${t('Pur')} ${statementData.paymentMethodTotals.cashPurchasesOut.toFixed(2)}` : ''}
                    {statementData.paymentMethodTotals.teaExpensesOut > 0 ? ` − ${t('Tea/Tip')} ${statementData.paymentMethodTotals.teaExpensesOut.toFixed(2)}` : ''}
                  </span>
                )}
              </div>
              {(() => {
                const stmtHeadlineReturn = Math.max(
                  statementData.paymentMethodTotals.totalCashReturns,
                  statementData.paymentMethodTotals.salesReturnsTotal
                );
                return (
                  <div className="flex-1 min-w-[140px] px-3 py-2 rounded-xl bg-rose-50/80 dark:bg-rose-950/25 border-2 border-rose-300 dark:border-rose-800/70">
                    <span className="text-[10px] font-black uppercase text-rose-700 dark:text-rose-300 block">{t('Cash Return')}</span>
                    <span className="text-lg sm:text-xl font-mono font-black text-rose-700 dark:text-rose-300 ltr-keep block mt-0.5">
                      {stmtHeadlineReturn > 0 ? '-' : ''}{currency} {stmtHeadlineReturn.toFixed(2)}
                    </span>
                    {statementData.paymentMethodTotals.salesReturnsTotal > statementData.paymentMethodTotals.totalCashReturns && (
                      <span className="text-[9.5px] font-mono text-rose-600 dark:text-rose-400 ltr-keep block">
                        {t('Cash Deducted')}: {statementData.paymentMethodTotals.totalCashReturns > 0 ? '-' : ''}{currency} {statementData.paymentMethodTotals.totalCashReturns.toFixed(2)}
                      </span>
                    )}
                  </div>
                );
              })()}
              <div className="flex-1 min-w-[115px] px-3 py-2 rounded-xl bg-rose-50/50 dark:bg-rose-950/15 border border-rose-200/80 dark:border-rose-800/40">
                <span className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300 block">{t('Cash Purchase')}</span>
                <span className="text-sm font-mono font-black text-rose-700 dark:text-rose-300 ltr-keep block mt-0.5">
                  -{statementData.paymentMethodTotals.cashPurchasesOut.toFixed(2)}
                </span>
              </div>
              <div className="flex-1 min-w-[115px] px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50">
                <span className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300 block">{t('Tea / Tip Expense')}</span>
                <span className="text-sm font-mono font-black text-amber-700 dark:text-amber-300 ltr-keep block mt-0.5">
                  -{statementData.paymentMethodTotals.teaExpensesOut.toFixed(2)}
                </span>
              </div>
              <div className="flex-1 min-w-[135px] px-3 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/60">
                <span className="text-[10px] font-bold uppercase text-cyan-700 dark:text-cyan-300 block">{t('ATM / Card')}</span>
                <span className="text-base sm:text-lg font-mono font-black text-cyan-800 dark:text-cyan-200 ltr-keep block mt-0.5">
                  {currency} {statementData.paymentMethodTotals.cardNet.toFixed(2)}
                </span>
                {statementData.paymentMethodTotals.card > 0 &&
                  Math.abs(statementData.paymentMethodTotals.card - statementData.paymentMethodTotals.cardNet) > 0.009 && (
                    <span className="text-[9.5px] font-mono text-indigo-600 dark:text-indigo-300 ltr-keep block">
                      {t('Gross')}: {currency} {statementData.paymentMethodTotals.card.toFixed(2)}
                    </span>
                  )}
              </div>
              <div className="flex-1 min-w-[130px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 block">{t('Bank Transfer')}</span>
                <span className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-white ltr-keep block mt-0.5">
                  {currency} {statementData.paymentMethodTotals.bank.toFixed(2)}
                </span>
              </div>
              <div className="flex-1 min-w-[110px] px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50">
                <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300 block">{t('Credit / Udhar')}</span>
                <span className="text-sm font-mono font-black text-amber-700 dark:text-amber-300 ltr-keep block mt-0.5">
                  {currency} {statementData.paymentMethodTotals.credit.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Printable Statement Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-sm">
                  {stmtBranchId === 'ALL' ? erpStore.settings.shopNameEn : erpStore.getBranchName(stmtBranchId)} — {t('Daily Cash Statement')}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {t('Period')}: {stmtDateFrom || t('Start')} {t('to')} {stmtDateTo || t('Today')} • {statementData.rows.length} {t('Entries')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 font-mono">
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">{t('Opening Balance')}</span>
                  <span className="font-black text-slate-900 dark:text-white ltr-keep">{currency} {statementData.openingBalance.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-emerald-600 block">{t('Total Debit (+)')}</span>
                  <span className="font-black text-emerald-600 dark:text-emerald-400 ltr-keep">{statementData.totalDebit.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-rose-600 block">{t('Total Credit (-)')}</span>
                  <span className="font-black text-rose-600 dark:text-rose-400 ltr-keep">{statementData.totalCredit.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-cyan-600 block">{t('Closing Balance')}</span>
                  <span className="font-black text-cyan-700 dark:text-cyan-300 ltr-keep">{currency} {statementData.closingBalance.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px] border-collapse`}>
                <thead className="bg-slate-100 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-2.5">{t('Branch')}</th>
                    <th className="py-2 px-2.5">{t('Date')}</th>
                    <th className="py-2 px-2.5">{t('Ref')}</th>
                    <th className="py-2 px-2.5">{t('Type')}</th>
                    <th className="py-2 px-2.5">{t('Account Name')}</th>
                    <th className="py-2 px-2.5">{t('Job No')}</th>
                    <th className="py-2 px-2.5">{t('Employee')}</th>
                    <th className="py-2 px-2.5">{t('Particulars')}</th>
                    <th className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Debit')}</th>
                    <th className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Credit')}</th>
                    <th className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Balance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  <tr className="bg-slate-50/80 dark:bg-slate-900/60 font-mono font-bold text-slate-700 dark:text-slate-300">
                    <td colSpan={10} className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} uppercase text-[10px]`}>
                      {t('Opening Balance Brought Forward')}
                    </td>
                    <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} font-black text-slate-900 dark:text-white tabular-nums ltr-keep`}>
                      {statementData.openingBalance.toFixed(2)}
                    </td>
                  </tr>
                  {statementData.rows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{row.branch}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">{row.date}</td>
                      <td className="py-2 px-2.5 font-mono font-bold text-cyan-700 dark:text-cyan-300 whitespace-nowrap">{row.ref}</td>
                      <td className="py-2 px-2.5 font-bold uppercase text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap">{row.type}</td>
                      <td className="py-2 px-2.5 font-semibold text-slate-900 dark:text-white">{row.accountName}</td>
                      <td className="py-2 px-2.5 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{row.jobNo}</td>
                      <td className="py-2 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{row.employee}</td>
                      <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300 max-w-xs truncate">{row.particulars}</td>
                      <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums ltr-keep`}>
                        {row.debit > 0 ? row.debit.toFixed(2) : '-'}
                      </td>
                      <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-bold text-rose-600 dark:text-rose-400 tabular-nums ltr-keep`}>
                        {row.credit > 0 ? row.credit.toFixed(2) : '-'}
                      </td>
                      <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-black text-slate-900 dark:text-white tabular-nums ltr-keep`}>
                        {row.runningBalance.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {statementData.rows.length === 0 && (
                    <tr>
                      <td colSpan={11} className="py-6 text-center text-slate-500 dark:text-slate-400">
                        {t('No cash transactions found for the selected filters.')}
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="bg-slate-100 dark:bg-slate-950 font-mono font-black border-t-2 border-slate-300 dark:border-slate-700">
                  <tr>
                    <td colSpan={8} className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} uppercase text-[10px] text-slate-600 dark:text-slate-300`}>
                      {t('Statement Totals & Closing Cash Balance')}
                    </td>
                    <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} text-emerald-600 dark:text-emerald-400 tabular-nums ltr-keep`}>
                      {statementData.totalDebit.toFixed(2)}
                    </td>
                    <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} text-rose-600 dark:text-rose-400 tabular-nums ltr-keep`}>
                      {statementData.totalCredit.toFixed(2)}
                    </td>
                    <td className={`py-2 px-2.5 ${isRtl ? 'text-left' : 'text-right'} text-cyan-700 dark:text-cyan-300 tabular-nums ltr-keep`}>
                      {statementData.closingBalance.toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Admin Reopen Closed Cash Sheet Modal */}
      {reopeningRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form onSubmit={handleReopenSubmit} className="bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-500/50 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-slate-900 dark:text-white text-sm">
              {t('Admin Authorization: Reopen Closed Cash Sheet')} ({reopeningRecord.date})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('Closed daily cash sheets are locked. Enter an authorized Admin Password and mandatory reason to reopen and log in the audit trail.')}
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">{t('Admin Password *')}</label>
                <input
                  type="password"
                  value={reopenPassword}
                  onChange={(e) => setReopenPassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  required
                />
              </div>
              <div>
                <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">{t('Reason for Reopening *')}</label>
                <input
                  type="text"
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder={t('Recount error on evening shift...')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={requestCloseReopenModal}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold"
              >
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-black shadow">
                {t('Verify Password & Reopen')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Admin Reject Closing Sheet Modal */}
      {rejectingClosingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form onSubmit={handleRejectClosingSubmit} className="bg-white dark:bg-slate-900 border border-rose-400 dark:border-rose-500/50 rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl">
            <h3 className="font-black text-rose-700 dark:text-rose-300 text-sm">
              {t('Reject Daily Cash Closing Approval')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('Enter a clear reason for rejecting this closing report. The branch staff will be notified immediately in real time.')}
            </p>
            <div className="space-y-2 text-xs">
              <label className="text-slate-700 dark:text-slate-300 block font-semibold">{t('Rejection Reason *')}</label>
              <textarea
                rows={3}
                value={rejectClosingReason}
                onChange={(e) => setRejectClosingReason(e.target.value)}
                placeholder={t('e.g. Cash variance mismatch or missing expense voucher...')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                required
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={requestCloseRejectModal}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold"
              >
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black shadow">
                {t('Confirm Reject')}
              </button>
            </div>
          </form>
        </div>
      )}

      {closingPrintState && (
        <CashClosingPrintModal
          data={closingPrintState.payload}
          initialPaperSize={closingPrintState.initialPaperSize}
          currentUser={currentUser}
          onClose={() => setClosingPrintState(null)}
        />
      )}
      {soldItemsPrintPayload && (
        <SoldItemsA4PrintModal
          data={soldItemsPrintPayload}
          onClose={() => setSoldItemsPrintPayload(null)}
        />
      )}
      {previewVoucher && (
        <OfficialCashVoucherModal
          voucher={previewVoucher}
          settings={erpStore.settings}
          branch={
            erpStore.branches.find(
              (b) =>
                erpStore.resolveCanonicalBranchId(b.id) ===
                erpStore.resolveCanonicalBranchId(previewVoucher.branchId)
            ) || null
          }
          currentUser={currentUser}
          initialTemplate="official_bilingual"
          onClose={() => setPreviewVoucher(null)}
        />
      )}
      </div>

      {showCalculator && (
        <DailyCashCalculatorPanel
          branchLabel={activeBranchDisplayName}
          onClose={() => setShowCalculator(false)}
          disabledHotkeys={Boolean(reopeningRecord || rejectingClosingId || closingPrintState || soldItemsPrintPayload || previewVoucher)}
        />
      )}
    </div>
  );
};
