import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Truck,
  Printer,
  CheckCircle2,
  X,
  Search,
  ArrowLeft,
  ShieldCheck,
  AlertTriangle,
  ClipboardCheck,
  Languages,
  GitBranch,
  UserCheck,
  Tag,
  Wallet,
  FileText,
} from 'lucide-react';
import {
  EmployeeUser,
  PaymentMethod,
  DriverCollection,
  DriverCollectionTask,
  DailyCashVoucher,
  Language,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isAdminRole, isReadOnlySupervisor, isSuperAdmin } from '../services/security';
import { resolveUserBranchScope, roundMoney } from '../services/supervisorDriverStoreService';
import { UI_LANGUAGES_ORDERED } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import { getQatarTimeString, getQatarTodayYmd, shiftYmdDate } from '../utils/qatarDate';
import { DocumentActionBar } from './DocumentActionBar';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintFooter, UnifiedPrintHeader } from './UnifiedPrintHeader';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { BranchSelectorBoxes, type BranchSelectorBoxItem } from './BranchSelectorBoxes';
import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';

interface DriverCollectionViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

export const DriverCollectionView: React.FC<DriverCollectionViewProps> = ({ currentUser, onBack }) => {
  const isSuper = isSuperAdmin(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const isSupervisor = currentUser.role === 'supervisor';
  const supPerms = currentUser.supervisorPermissions;

  const openedBranchId = erpStore.openedBranchId;
  const userBranchScope = resolveUserBranchScope(currentUser, erpStore.branches);
  const canViewAllBranches = !openedBranchId && (isAdminRole(currentUser.role) || userBranchScope.canSelectAll);
  const canViewCollections =
    isAdminRole(currentUser.role) || !isSupervisor || !supPerms || supPerms.viewBranchCollections !== false;
  const canConfirmTask =
    isAdminRole(currentUser.role) ||
    !isSupervisor ||
    (isSupervisor &&
      erpStore.settings.supervisorCanConfirmDriverCollection !== false &&
      (!supPerms ||
        supPerms.receiveDriverCash ||
        supPerms.approveCashSubmissions ||
        supPerms.verifyCashCollections));
  const canConfirmHandover =
    isAdminRole(currentUser.role) ||
    !isSupervisor ||
    (isSupervisor &&
      erpStore.settings.supervisorCanConfirmDriverCollection !== false &&
      (!supPerms || supPerms.receiveDriverCash));
  const canViewHistory =
    isAdminRole(currentUser.role) || !isSupervisor || !supPerms || supPerms.viewCollectionHistory !== false;

  const { t, tr: tUi, dir, isRtl, language: activeLang, setLanguage } = useLanguage();

  const [branchFilter, setBranchFilter] = useState<string>(
    openedBranchId
      ? openedBranchId
      : canViewAllBranches
      ? erpStore.activeBranchId || 'ALL'
      : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId)
  );

  useEffect(() => {
    const nextFilter = openedBranchId
      ? openedBranchId
      : canViewAllBranches
      ? erpStore.activeBranchId || 'ALL'
      : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);
    setBranchFilter(nextFilter);
  }, [openedBranchId, erpStore.activeBranchId, canViewAllBranches, currentUser.branchId]);

  const activeBranchId =
    branchFilter === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : branchFilter;

  const drivers = erpStore.employees.filter(
    (e) => !e.isDeleted && e.status === 'active' && (e.role === 'driver' || e.role === 'salesman')
  );
  const suppliers = erpStore.getBranchSuppliers(activeBranchId);

  const [driverId, setDriverId] = useState(drivers[0]?.id || '');
  const [billNumber, setBillNumber] = useState('');
  const [collectionDate, setCollectionDate] = useState(getQatarTodayYmd());
  const [collectionTime, setCollectionTime] = useState(getQatarTimeString().slice(0, 5));
  const [shopName, setShopName] = useState('Showroom / Route COD Collection');
  const [totalBillAmount, setTotalBillAmount] = useState('');
  const [cashSales, setCashSales] = useState('');
  const [cardSales, setCardSales] = useState('');
  const [salesReturn, setSalesReturn] = useState('');
  const [totalCashCollected, setTotalCashCollected] = useState('');
  const [amountGivenToSupervisor, setAmountGivenToSupervisor] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [status, setStatus] = useState<'collected' | 'pending' | 'verified'>('collected');
  const [remarks, setRemarks] = useState('');

  const [filterPeriod, setFilterPeriod] = useState<'all' | 'daily' | 'weekly' | 'monthly' | 'pending' | 'diff'>('all');
  const [searchDriver, setSearchDriver] = useState('');
  const [printReceipt, setPrintReceipt] = useState<DriverCollection | null>(null);
  const [printTask, setPrintTask] = useState<DriverCollectionTask | null>(null);
  const [receiptPaperSize, setReceiptPaperSize] = useState<'A5' | 'A4' | '76mm'>('A5');
  const driverReceiptRef = useRef<HTMLDivElement>(null);
  const driverTaskReceiptRef = useRef<HTMLDivElement>(null);
  const driverReceiptPageCss =
    receiptPaperSize === '76mm'
      ? 'size: 76mm auto; margin: 2mm;'
      : receiptPaperSize === 'A4'
      ? 'size: A4 portrait; margin: 10mm;'
      : 'size: A5 portrait; margin: 8mm;';
  const driverReceiptWidthClass =
    receiptPaperSize === '76mm'
      ? 'max-w-[300px]'
      : receiptPaperSize === 'A4'
      ? 'max-w-xl'
      : 'max-w-md';
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Supervisor "Received Money" Confirmation Modal (9-Field Register)
  const [confirmTarget, setConfirmTarget] = useState<DriverCollection | null>(null);
  const [confirmGivenAmount, setConfirmGivenAmount] = useState('');
  const [allocateToSupplier, setAllocateToSupplier] = useState(false);
  const [allocSupplierId, setAllocSupplierId] = useState(suppliers[0]?.id || '');
  const [allocSupplierAmount, setAllocSupplierAmount] = useState('');
  const [allocRemarks, setAllocRemarks] = useState('');

  // Tab Switcher + Assigned Tasks Workflow State
  const [, setLiveTick] = useState(0);
  const [previewVoucher, setPreviewVoucher] = useState<DailyCashVoucher | null>(null);
  const [activeTab, setActiveTab] = useState<'branch_cash' | 'tasks' | 'handover'>('branch_cash');
  const [taskActionModal, setTaskActionModal] = useState<{
    task: DriverCollectionTask;
    mode: 'confirm' | 'dispute';
  } | null>(null);
  const [taskCashInput, setTaskCashInput] = useState('');
  const [taskDisputeReason, setTaskDisputeReason] = useState('');
  const [taskBusy, setTaskBusy] = useState(false);

  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('driver_collection');
    erpStore.ensureModuleCollectionsBound('supervisor_portal');
    const unsub = erpStore.subscribe(() => setLiveTick((v) => v + 1));
    return () => unsub();
  }, []);

  const closedDailyCashSig = useMemo(
    () =>
      erpStore.dailyCashRecords
        .filter((r) => r.status !== 'pending')
        .map((r) => `${r.id}:${r.closedAt || ''}:${r.actualCountedCash || 0}:${r.status}`)
        .sort()
        .join('|'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.dailyCashRecords, erpStore.storeVersion],
  );

  useEffect(() => {
    erpStore.reconcileClosedDailyCashCollections(userBranchScope.allowedBranchIds, userBranchScope.mode === 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closedDailyCashSig, userBranchScope.mode, userBranchScope.allowedBranchIds.join(',')]);

  // Consume deep-link from NotificationBell / ToastContainer (open exact Driver Task or Handover record)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('driver_collection');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const task = erpStore.driverCollectionTasks.find((t) => t.id === rawId);
    if (task) {
      if (canViewAllBranches && task.branchId) {
        setBranchFilter(task.branchId);
      }
      setActiveTab('tasks');
      setSearchDriver(task.taskNumber || task.driverName || '');
      return;
    }
    const handover = erpStore.driverCollections.find((c) => c.id === rawId);
    if (handover) {
      if (canViewAllBranches && handover.branchId) {
        setBranchFilter(handover.branchId);
      }
      setActiveTab('handover');
      setFilterPeriod('all');
      setSearchDriver(handover.billNumber || handover.driverName || '');
    }
  }, [canViewAllBranches, erpStore.pendingDeepLink]);

  const computedTotalBill = Number(totalBillAmount) || 0;
  const computedCashSales = Number(cashSales) || 0;
  const computedCardSales = Number(cardSales) || 0;
  const computedSalesReturn = Number(salesReturn) || 0;
  const derivedTotalCashCollected =
    totalCashCollected !== ''
      ? Number(totalCashCollected) || 0
      : Math.max(0, computedCashSales - computedSalesReturn);
  const computedGiven = Number(amountGivenToSupervisor) || 0;
  const derivedPendingBalance = Math.max(0, Number((derivedTotalCashCollected - computedGiven).toFixed(2)));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg(t('Supervisor is Read-Only for direct record creation (use Confirm Cash / Received Money verification).'));
      return;
    }
    const drv = drivers.find((d) => d.id === driverId);
    if (!drv) {
      setErrorMsg(t('Select a driver.'));
      return;
    }
    if (!derivedTotalCashCollected && !computedGiven) {
      setErrorMsg(t('Enter Cash Sales / Total Cash Collected or Amount Given.'));
      return;
    }

    try {
      const rec = erpStore.recordDriverCollection(
        {
          branchId: activeBranchId,
          driverId: drv.id,
          driverName: drv.name,
          billNumber: billNumber.trim() || undefined,
          collectionDate,
          collectionTime,
          dailyClosingRef: billNumber.trim() || undefined,
          shopName,
          totalBillAmount: computedTotalBill,
          cashSales: computedCashSales,
          cardSales: computedCardSales,
          salesReturn: computedSalesReturn,
          totalCashCollected: derivedTotalCashCollected,
          amountGivenToSupervisor: computedGiven,
          pendingDriverBalance: derivedPendingBalance,
          expectedCollection: derivedTotalCashCollected || computedTotalBill,
          actualAmountReceived: computedGiven || derivedTotalCashCollected,
          paymentMethod,
          receivedBy: currentUser.name,
          status,
          remarks,
        },
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(`Driver Cash Receipt ${rec.receiptNumber} recorded and posted to Cashbook.`);
      setPrintReceipt(rec);
      setBillNumber('');
      setTotalBillAmount('');
      setCashSales('');
      setCardSales('');
      setSalesReturn('');
      setTotalCashCollected('');
      setAmountGivenToSupervisor('');
      setRemarks('');
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleConfirmReceivedMoney = (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const receivedAmt = Math.max(0, Number(confirmGivenAmount) || 0);
    try {
      const allocation =
        allocateToSupplier && erpStore.settings.autoWeeklySupplierVoucherEnabled !== false && allocSupplierId && Number(allocSupplierAmount) > 0
          ? {
              supplierId: allocSupplierId,
              supplierAmount: Number(allocSupplierAmount),
              remarks: allocRemarks.trim() || `Weekly Supplier PV from Driver ${confirmTarget.driverName}`,
            }
          : undefined;
      const res = erpStore.confirmDriverCollectionReceived(
        confirmTarget.id,
        receivedAmt,
        currentUser.name,
        currentUser.role,
        allocation
      );
      setConfirmTarget(null);
      setSuccessMsg(
        res.voucher
          ? `Confirmed QAR ${receivedAmt.toFixed(2)} received & generated Weekly Supplier PV ${res.voucher.pvNumber}!`
          : `Confirmed QAR ${receivedAmt.toFixed(2)} received from ${res.collection.driverName}.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to confirm driver collection receipt.');
    }
  };

  const today = getQatarTodayYmd();
  const monthPrefix = today.slice(0, 7);
  const weekAgo = shiftYmdDate(today, -7);

  const rows = (branchFilter === 'ALL' && canViewAllBranches
    ? erpStore.driverCollections
    : erpStore.driverCollections.filter((r) => erpStore.isSameBranch(r.branchId, branchFilter))
  ).filter((r) => {
    const q = searchDriver.toLowerCase();
    if (
      q &&
      !r.driverName.toLowerCase().includes(q) &&
      !r.receiptNumber.toLowerCase().includes(q) &&
      !(r.billNumber || '').toLowerCase().includes(q)
    )
      return false;
    if (filterPeriod === 'daily') return r.collectionDate === today;
    if (filterPeriod === 'weekly') return r.collectionDate >= weekAgo;
    if (filterPeriod === 'monthly') return r.collectionDate.startsWith(monthPrefix);
    if (filterPeriod === 'pending') return r.status === 'pending' || (r.pendingDriverBalance ?? 0) > 0;
    if (filterPeriod === 'diff') return Math.abs(r.difference) > 0.01;
    return true;
  });

  const branchCashRows = (branchFilter === 'ALL' && canViewAllBranches
    ? erpStore.branchCashCollections
    : erpStore.branchCashCollections.filter((c) => erpStore.isSameBranch(c.branchId, branchFilter))
  )
    .filter((c) => c.status !== 'cancelled')
    .filter((c) => {
      const q = searchDriver.trim().toLowerCase();
      if (!q) return true;
      return (
        (c.closingRefNumber || '').toLowerCase().includes(q) ||
        (c.collectionRefNumber || '').toLowerCase().includes(q) ||
        (c.branchShopName || c.branchName || '').toLowerCase().includes(q) ||
        (c.driverName || '').toLowerCase().includes(q) ||
        (c.salesmanName || '').toLowerCase().includes(q) ||
        (c.supervisorName || '').toLowerCase().includes(q) ||
        (c.voucherNumber || '').toLowerCase().includes(q) ||
        (c.closingDate || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => String(b.createdAt || b.closingDate || '').localeCompare(String(a.createdAt || a.closingDate || '')));

  const driverCashSummary = useMemo(() => {
    const map = new Map<
      string,
      {
        driverName: string;
        count: number;
        collected: number;
        withDriver: number;
        confirmed: number;
        pendingPickup: number;
      }
    >();
    branchCashRows.forEach((c) => {
      const name = String(c.driverName || '').trim() || t('Unassigned / Pending Pickup');
      const cur = map.get(name) || {
        driverName: name,
        count: 0,
        collected: 0,
        withDriver: 0,
        confirmed: 0,
        pendingPickup: 0,
      };
      cur.count += 1;
      cur.collected = roundMoney(cur.collected + (c.driverReceivedAmount || 0));
      cur.confirmed = roundMoney(cur.confirmed + (c.supervisorReceivedAmount || 0));
      cur.withDriver = roundMoney(cur.withDriver + Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)));
      cur.pendingPickup = roundMoney(cur.pendingPickup + Math.max(0, c.remainingPendingAmount || 0));
      map.set(name, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.collected - a.collected || b.pendingPickup - a.pendingPickup);
  }, [branchCashRows, t]);

  const branchCashDriverPickedUp = roundMoney(branchCashRows.reduce((s, c) => s + (c.driverReceivedAmount || 0), 0));
  const branchCashSupConfirmed = roundMoney(branchCashRows.reduce((s, c) => s + (c.supervisorReceivedAmount || 0), 0));
  const branchCashWithDriver = roundMoney(
    branchCashRows.reduce((s, c) => s + Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)), 0),
  );
  const branchCashPendingPickup = roundMoney(
    branchCashRows.reduce((s, c) => s + Math.max(0, c.remainingPendingAmount || 0), 0),
  );

  const legacyRowsCollected = rows.reduce((s, r) => s + (r.amountGivenToSupervisor ?? r.actualAmountReceived), 0);
  const legacyRowsDriverPicked = rows.reduce((s, r) => s + (r.totalCashCollected ?? r.expectedCollection ?? 0), 0);
  const legacyRowsPendingDriver = rows.reduce((s, r) => s + (r.pendingDriverBalance ?? Math.max(0, -r.difference)), 0);

  const driverTasks = (branchFilter === 'ALL' && canViewAllBranches
    ? erpStore.driverCollectionTasks
    : erpStore.driverCollectionTasks.filter((t) => erpStore.isSameBranch(t.branchId, branchFilter))
  ).filter((t) => {
    if (!canViewHistory && (t.status === 'challan_approved' || t.status === 'received_confirmed')) {
      return false;
    }
    const q = searchDriver.trim().toLowerCase();
    if (!q) return true;
    return (
      t.taskNumber.toLowerCase().includes(q) ||
      t.invoiceNumber.toLowerCase().includes(q) ||
      t.driverName.toLowerCase().includes(q) ||
      t.customerName.toLowerCase().includes(q) ||
      (t.branchName || '').toLowerCase().includes(q) ||
      (t.salesmanName || '').toLowerCase().includes(q) ||
      (t.brandName || '').toLowerCase().includes(q) ||
      (t.productName || '').toLowerCase().includes(q)
    );
  });

  const tasksDriverPicked = roundMoney(
    driverTasks.reduce((s, tk) => s + Number(tk.collectedCash ?? 0), 0),
  );
  const tasksSupConfirmed = roundMoney(
    driverTasks
      .filter((tk) => tk.status === 'challan_approved' || tk.status === 'received_confirmed')
      .reduce((s, tk) => s + Number(tk.physicalCashReceived ?? tk.collectedCash ?? 0), 0),
  );
  const tasksPendingDriver = roundMoney(
    driverTasks
      .filter((tk) => tk.status !== 'challan_approved' && tk.status !== 'received_confirmed')
      .reduce((s, tk) => s + Number(tk.collectedCash ?? tk.collectionAmount ?? 0), 0),
  );

  const totalDriverCollectedAll = roundMoney(branchCashDriverPickedUp + legacyRowsDriverPicked + tasksDriverPicked);
  const totalCollected = roundMoney(branchCashSupConfirmed + legacyRowsCollected + tasksSupConfirmed);
  const totalPendingDriver = roundMoney(
    branchCashWithDriver + branchCashPendingPickup + legacyRowsPendingDriver + tasksPendingDriver,
  );

  const awaitingConfirmCount =
    driverTasks.filter((t) => t.status === 'submitted_to_supervisor').length +
    branchCashRows.filter((c) => c.status === 'handover_pending').length;

  const brandSummary = useMemo(() => {
    const map: Record<string, number> = {};
    driverTasks.forEach((t) => {
      const amt = t.collectedCash ?? t.collectionAmount;
      if (t.brandBreakdown?.length) {
        t.brandBreakdown.forEach((b) => {
          map[b.brand] = (map[b.brand] || 0) + b.amount;
        });
      } else if (t.brandName) {
        map[t.brandName] = (map[t.brandName] || 0) + amt;
      } else {
        map['General'] = (map['General'] || 0) + amt;
      }
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [driverTasks]);

  const expectedModalCash = taskActionModal
    ? taskActionModal.task.collectedCash ?? taskActionModal.task.collectionAmount
    : 0;
  const isTaskCashMismatch =
    taskActionModal?.mode === 'confirm' &&
    Math.abs((Number(taskCashInput) || 0) - expectedModalCash) > 0.01;

  const handleSupervisorTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskActionModal) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const { task, mode } = taskActionModal;
    const effectiveMode = mode === 'confirm' && isTaskCashMismatch ? 'dispute' : mode;
    if (effectiveMode === 'dispute' && !taskDisputeReason.trim()) {
      setErrorMsg('A mandatory mismatch / discrepancy reason is required when physical cash does not match expected cash.');
      return;
    }

    setTaskBusy(true);
    try {
      const updated = await erpStore.supervisorConfirmDriverTask(
        task.id,
        effectiveMode,
        effectiveMode === 'confirm'
          ? { physicalCashReceived: Number(taskCashInput) || 0 }
          : {
              mismatchReason: isTaskCashMismatch
                ? `Physical QAR ${(Number(taskCashInput) || 0).toFixed(2)} vs Driver QAR ${expectedModalCash.toFixed(2)} — ${taskDisputeReason.trim()}`
                : taskDisputeReason.trim(),
            },
        currentUser
      );
      setTaskActionModal(null);
      setTaskCashInput('');
      setTaskDisputeReason('');
      if (effectiveMode === 'confirm') {
        setSuccessMsg(
          `Confirmed physical cash (${erpStore.formatMoney(updated.physicalCashReceived || 0)}) for ${updated.invoiceNumber}. Ref: ${updated.supervisorConfirmRef}. Customer ledger & Cashbook updated.`
        );
        setPrintTask(updated);
      } else {
        setSuccessMsg(`Task ${updated.taskNumber} marked Disputed with reason recorded and Admin/Driver notified.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to process driver collection confirmation.');
    } finally {
      setTaskBusy(false);
    }
  };

  if (!canViewCollections) {
    return (
      <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-2 text-xs" dir={dir}>
        <ShieldCheck className="w-8 h-8 text-amber-500 mx-auto" />
        <h3 className="font-black text-slate-900 dark:text-white text-sm">{t('Branch Collection Access Restricted')}</h3>
        <p className="text-slate-500 dark:text-slate-400">
          {t('Your supervisor permissions do not include View Branch Collections. Ask Super Admin to enable this permission.')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 transition"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {tUi.back}
              </button>
            )}
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Truck className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              {tUi.supervisorPortal.title}
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {tUi.supervisorPortal.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
            <GitBranch className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <select
              value={branchFilter}
              disabled={!canViewAllBranches}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="bg-transparent text-base md:text-xs font-bold text-slate-900 dark:text-white focus:outline-none disabled:opacity-75"
            >
              {canViewAllBranches && <option value="ALL">{tUi.allBranches}</option>}
              {erpStore.getAuthorizedBranches(currentUser).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
            <Languages className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <select
              value={activeLang}
              onChange={(e) => setLanguage(e.target.value as Language, currentUser.id)}
              className="bg-transparent text-base md:text-xs font-bold text-slate-900 dark:text-white focus:outline-none"
            >
              {UI_LANGUAGES_ORDERED.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono">
            <span className="text-slate-600 dark:text-slate-400 block text-[10px] font-sans">{t('Driver Collected')}</span>
            <span className="font-bold tabular-nums text-cyan-700 dark:text-cyan-400 ltr-keep">QAR {totalDriverCollectedAll.toFixed(2)}</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono">
            <span className="text-slate-600 dark:text-slate-400 block text-[10px] font-sans">{t('Given to Supervisor')}</span>
            <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400 ltr-keep">QAR {totalCollected.toFixed(2)}</span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono">
            <span className="text-slate-600 dark:text-slate-400 block text-[10px] font-sans">{t('Pending Driver Balance')}</span>
            <span className={`font-bold tabular-nums ltr-keep ${totalPendingDriver > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-cyan-700 dark:text-cyan-400'}`}>
              QAR {totalPendingDriver.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {canViewAllBranches && erpStore.getAuthorizedBranches(currentUser).length > 1 && (() => {
        const authBranches = erpStore.getAuthorizedBranches(currentUser);
        const allBranchCols = erpStore.branchCashCollections.filter((c) => c.status !== 'cancelled');
        const allTasks = erpStore.driverCollectionTasks;
        const allCols = erpStore.driverCollections;
        let totTasks = 0;
        let totPending = 0;
        let totAmt = 0;
        const items: BranchSelectorBoxItem[] = authBranches.map((b) => {
          const bBranchCols = allBranchCols.filter((c) => erpStore.isSameBranch(c.branchId, b.id));
          const bTasks = allTasks.filter((tk) => erpStore.isSameBranch(tk.branchId, b.id));
          const bCols = allCols.filter((c) => erpStore.isSameBranch(c.branchId, b.id));
          const pendingBranchCols = bBranchCols.filter(
            (c) =>
              roundMoney(Math.max(0, c.remainingPendingAmount || 0)) > 0.009 ||
              roundMoney(Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0))) > 0.009,
          );
          const pendingTasks = bTasks.filter((tk) => tk.status !== 'challan_approved' && tk.status !== 'received_confirmed');
          const pendingAmt = roundMoney(
            pendingBranchCols.reduce(
              (s, c) =>
                s +
                Math.max(0, c.remainingPendingAmount || 0) +
                Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)),
              0,
            ) + pendingTasks.reduce((s, tk) => s + Number(tk.collectedCash ?? tk.collectionAmount ?? 0), 0),
          );
          const recCount = bBranchCols.length + bCols.length + bTasks.length;
          const pendCount = pendingBranchCols.length + pendingTasks.length;
          totTasks += recCount;
          totPending += pendCount;
          totAmt = roundMoney(totAmt + pendingAmt);
          return {
            id: b.id,
            name: b.shopName || b.name,
            code: b.branchCode,
            metric1Label: t('Records'),
            metric1Value: recCount,
            metric2Label: t('Pending'),
            metric2Value: pendCount,
            metric2Alert: pendCount > 0,
            amountLabel: t('Amount'),
            amountValue: `QAR ${pendingAmt.toFixed(2)}`,
          };
        });
        return (
          <BranchSelectorBoxes
            compact
            items={items}
            showAllBox
            allLabel={tUi.allBranches}
            allItem={{
              metric1Label: t('Records'),
              metric1Value: totTasks,
              metric2Label: t('Pending'),
              metric2Value: totPending,
              metric2Alert: totPending > 0,
              amountLabel: t('Amount'),
              amountValue: `QAR ${totAmt.toFixed(2)}`,
            }}
            mode={branchFilter === 'ALL' ? 'ALL' : 'SINGLE'}
            selectedBranchId={branchFilter}
            onSelectAll={() => setBranchFilter('ALL')}
            onSelectSingle={(id) => setBranchFilter(id)}
          />
        );
      })()}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs flex justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs flex justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Workflow Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('branch_cash')}
            className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition ${
              activeTab === 'branch_cash'
                ? 'bg-[#8E335C] text-white shadow'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Wallet className="w-4 h-4" />
            <span>{t('Branch Cash Collections (Driver Portal)')} ({branchCashRows.length})</span>
            {(branchCashWithDriver > 0.009 || branchCashPendingPickup > 0.009) && (
              <span className="px-1.5 py-0.5 rounded bg-amber-300 text-slate-950 text-[10px] font-black tabular-nums">
                QAR {(branchCashWithDriver + branchCashPendingPickup).toFixed(0)}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tasks')}
            className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition ${
              activeTab === 'tasks'
                ? 'bg-cyan-600 text-white shadow'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>{t('Assigned Tasks & Confirm Cash')} ({driverTasks.length})</span>
            {awaitingConfirmCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black">
                {awaitingConfirmCount} {t('Submitted')}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('handover')}
            className={`px-4 py-2 rounded-xl font-bold flex items-center gap-2 transition ${
              activeTab === 'handover'
                ? 'bg-cyan-600 text-white shadow'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>{t('9-Field Handover Register')} ({rows.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-3 md:top-2.5`} />
          <input
            value={searchDriver}
            onChange={(e) => setSearchDriver(e.target.value)}
            placeholder={t('Driver / Branch / Salesman / Brand / Bill#')}
            className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1.5 text-base md:text-xs text-slate-900 dark:text-white`}
          />
        </div>
      </div>

      {activeTab === 'branch_cash' ? (
        <div className="space-y-4">
          {driverCashSummary.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-2.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-[#7D1747] dark:text-rose-300 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5" />
                {t('Driver-Wise Cash Summary (Branch Closings)')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {driverCashSummary.map((ds) => (
                  <div
                    key={ds.driverName}
                    className="rounded-xl border border-[#E6B8C8] dark:border-slate-700 bg-[#FFF9FB] dark:bg-slate-950 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 dark:text-white truncate">{ds.driverName}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FCE7EF] text-[#7D1747] dark:bg-rose-950 dark:text-rose-200 tabular-nums">
                        {ds.count} {t('Entries')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
                      <div>
                        <span className="font-sans text-[10px] text-slate-500 block">{t('Driver Collected')}</span>
                        <span className="font-bold text-cyan-700 dark:text-cyan-400">QAR {ds.collected.toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-500 block">{t('Supervisor Confirmed')}</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">QAR {ds.confirmed.toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-500 block">{t('Cash in Hand (Driver)')}</span>
                        <span className={`font-bold ${ds.withDriver > 0.009 ? 'text-amber-600' : 'text-slate-500'}`}>
                          QAR {ds.withDriver.toFixed(2)}
                        </span>
                      </div>
                      <div>
                        <span className="font-sans text-[10px] text-slate-500 block">{t('Remaining Pickup')}</span>
                        <span className={`font-bold ${ds.pendingPickup > 0.009 ? 'text-rose-600' : 'text-slate-500'}`}>
                          QAR {ds.pendingPickup.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {t('All Branch Cash Collections (Driver Portal & Daily Closing)')}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('Shows every branch Daily Cash Closing picked up by drivers, cash in driver hand, supervisor confirmations, and official cash vouchers.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold tabular-nums">
                <span className="text-cyan-700 dark:text-cyan-400">
                  {t('Picked Up')}: QAR {branchCashDriverPickedUp.toFixed(2)}
                </span>
                <span className="text-amber-600">
                  {t('With Driver')}: QAR {branchCashWithDriver.toFixed(2)}
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  {t('Confirmed')}: QAR {branchCashSupConfirmed.toFixed(2)}
                </span>
              </div>
            </div>

            {branchCashRows.length === 0 ? (
              <div className="p-8 text-center text-slate-500 bg-slate-50 dark:bg-slate-950 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                {t('No Branch Cash Collection records found for the selected branch/filter.')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-2.5">{t('Closing / Date')}</th>
                      <th className="p-2.5">{t('Branch')}</th>
                      <th className="p-2.5">{t('Driver / Salesman')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Closing Amt')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Driver Collected')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('With Driver')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Sup. Confirmed')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Remaining')}</th>
                      <th className="p-2.5">{t('Status / Voucher')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {branchCashRows.map((c) => {
                      const withDrv = roundMoney(Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)));
                      const voucher = c.voucherId ? erpStore.dailyCashVouchers.find((v) => v.id === c.voucherId) : undefined;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-mono">
                            <div className="font-bold text-[#7D1747] dark:text-rose-300">{c.closingRefNumber}</div>
                            {c.collectionRefNumber && <div className="text-[10px] text-slate-500">{c.collectionRefNumber}</div>}
                            <div className="text-[10px] text-slate-400">{c.closingDate} {c.closingTime || ''}</div>
                          </td>
                          <td className="p-2.5 font-bold text-slate-900 dark:text-white">
                            {c.branchShopName || c.branchName || erpStore.getBranchName(c.branchId)}
                          </td>
                          <td className="p-2.5">
                            <div className="font-bold text-slate-900 dark:text-white">{c.driverName || '—'}</div>
                            <div className="text-[10px] text-slate-500">{t('Salesman')}: {c.salesmanName || '—'}</div>
                          </td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep`}>
                            QAR {roundMoney(c.closingAmount || 0).toFixed(2)}
                          </td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold text-cyan-700 dark:text-cyan-400 ltr-keep`}>
                            QAR {roundMoney(c.driverReceivedAmount || 0).toFixed(2)}
                          </td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep ${withDrv > 0.009 ? 'text-amber-600' : 'text-slate-400'}`}>
                            QAR {withDrv.toFixed(2)}
                          </td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 ltr-keep`}>
                            QAR {roundMoney(c.supervisorReceivedAmount || 0).toFixed(2)}
                          </td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep ${(c.remainingPendingAmount || 0) > 0.009 ? 'text-rose-600' : 'text-slate-400'}`}>
                            QAR {roundMoney(Math.max(0, c.remainingPendingAmount || 0)).toFixed(2)}
                          </td>
                          <td className="p-2.5 space-y-1">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                Boolean(c.voucherId) || c.status === 'completed' || c.status === 'supervisor_received'
                                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                  : c.status === 'handover_pending'
                                  ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {t(c.status.replace(/_/g, ' '))}
                            </span>
                            {voucher && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => setPreviewVoucher(voucher)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#8E335C] hover:bg-[#78284C] text-white text-[10px] font-bold"
                                >
                                  <FileText className="w-3 h-3" /> {voucher.voucherNumber}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : activeTab === 'tasks' ? (
        <div className="space-y-4">
          {/* Brand-Wise Cash Summary Strip */}
          {brandSummary.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                {tUi.supervisorPortal.brandBreakdown} {t('Summary')}
              </div>
              <div className="flex flex-wrap gap-2">
                {brandSummary.map(([brand, total]) => (
                  <div
                    key={brand}
                    className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs"
                  >
                    <span className="font-bold text-slate-800 dark:text-slate-200">{brand}</span>
                    <span className="font-mono font-black text-cyan-700 dark:text-cyan-400 tabular-nums ltr-keep">
                      {erpStore.formatMoney(total)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {t('Driver Assigned Tasks & Physical Cash Confirmation')}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('Confirm physical cash handed over by drivers to post Cashbook, update Invoice Paid/Balance, generate Digital Confirmation Receipt, and notify Salesman.')}
                </p>
              </div>
            </div>
            {/* Mobile Card View */}
            <div className="md:hidden space-y-2.5" data-erp-mobile-driver-tasks="true">
              {driverTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-2 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-black text-xs text-pink-700 dark:text-pink-300 break-words">
                        {task.taskNumber}
                      </div>
                      <div className="text-[11px] font-bold text-slate-900 dark:text-white break-words">
                        {task.customerName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {task.invoiceNumber} · {task.createdAt.split('T')[0]}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase ${
                        task.status === 'received_confirmed' || task.status === 'challan_approved'
                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : task.status === 'submitted_to_supervisor'
                          ? 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300'
                          : task.status === 'disputed'
                          ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                          : 'bg-pink-50 dark:bg-pink-950 text-pink-700 dark:text-pink-300'
                      }`}
                    >
                      {t(task.status.replace(/_/g, ' '))}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px] bg-pink-50/50 dark:bg-slate-900/60 rounded-lg p-2 border border-pink-100 dark:border-slate-800">
                    <div className="min-w-0">
                      <span className="text-slate-500 block">{tUi.supervisorPortal.branch}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                        {task.branchName || erpStore.getBranchName(task.branchId)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500 block">{t('Driver')}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 break-words">
                        {task.driverName}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{tUi.supervisorPortal.expectedCash}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                        {erpStore.formatMoney(task.collectionAmount)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t('Driver Collected')}</span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">
                        {task.collectedCash !== undefined ? erpStore.formatMoney(task.collectedCash) : '—'}
                      </span>
                    </div>
                  </div>
                  {task.brandBreakdown && task.brandBreakdown.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {task.brandBreakdown.map((b, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.5 rounded bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-pink-800 dark:text-pink-300 text-[9.5px] font-mono font-bold ltr-keep"
                        >
                          {b.brand}: {erpStore.formatMoney(b.amount)}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {canConfirmTask &&
                      (task.status === 'submitted_to_supervisor' || task.status === 'cash_collected' || task.status === 'disputed') && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setTaskCashInput(String(task.collectedCash ?? task.collectionAmount));
                              setTaskDisputeReason('');
                              setTaskActionModal({ task, mode: 'confirm' });
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10.5px] inline-flex items-center justify-center gap-1"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" /> {tUi.supervisorPortal.confirmCash}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setTaskDisputeReason('');
                              setTaskActionModal({ task, mode: 'dispute' });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10.5px] inline-flex items-center justify-center gap-1"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" /> {tUi.supervisorPortal.dispute}
                          </button>
                        </>
                      )}
                    <button
                      type="button"
                      onClick={() => setPrintTask(task)}
                      className="px-2.5 py-1.5 rounded-lg bg-pink-50 dark:bg-pink-950/60 hover:bg-pink-100 text-pink-800 dark:text-pink-200 border border-pink-200 dark:border-pink-800 font-bold text-[10.5px] inline-flex items-center justify-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" /> {tUi.driverPortal.printReceipt}
                    </button>
                  </div>
                </div>
              ))}
              {driverTasks.length === 0 && (
                <div className="p-6 text-center text-slate-500 bg-pink-50/40 dark:bg-slate-950 rounded-xl border border-dashed border-pink-200 dark:border-slate-800">
                  {t('No driver collection tasks found for the selected filter. Use "Assign Driver" in Sales & Billing History.')}
                </div>
              )}
            </div>

            {/* PC Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2.5">{t('Task / Bill #')}</th>
                    <th className="p-2.5">{tUi.supervisorPortal.branch}</th>
                    <th className="p-2.5">{t('Driver')} / {tUi.supervisorPortal.salesman}</th>
                    <th className="p-2.5">{t('Customer & Brand Breakdown')}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{tUi.supervisorPortal.expectedCash}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Driver Collected')}</th>
                    <th className="p-2.5">{t('Status / Ref')}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {driverTasks.map((task) => (
                    <tr key={task.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-2.5 font-mono">
                        <div className="font-bold text-cyan-700 dark:text-cyan-400">{task.taskNumber}</div>
                        <div className="text-[10px] text-slate-500">{task.invoiceNumber}</div>
                        <div className="text-[9.5px] text-slate-400">{task.createdAt.split('T')[0]}</div>
                      </td>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900 dark:text-white">{task.branchName || erpStore.getBranchName(task.branchId)}</div>
                        <div className="text-[10px] font-mono text-slate-400">{task.branchId}</div>
                      </td>
                      <td className="p-2.5">
                        <div className="font-bold text-slate-900 dark:text-white">{task.driverName}</div>
                        {task.salesmanName && (
                          <div className="text-[10px] text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                            <UserCheck className="w-3 h-3" /> {task.salesmanName}
                          </div>
                        )}
                        {task.driverReceiptRef && <div className="text-[10px] font-mono text-slate-500">{task.driverReceiptRef}</div>}
                      </td>
                      <td className="p-2.5">
                        <div className="font-semibold text-slate-900 dark:text-white">{task.customerName}</div>
                        {task.productName && (
                          <div className="text-[10px] text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                            {task.brandName ? `${task.brandName} · ` : ''}{task.productName}
                          </div>
                        )}
                        {task.brandBreakdown && task.brandBreakdown.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {task.brandBreakdown.map((b, idx) => (
                              <span
                                key={idx}
                                className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-300 text-[9.5px] font-mono font-bold ltr-keep"
                              >
                                {b.brand}: {erpStore.formatMoney(b.amount)}
                              </span>
                            ))}
                          </div>
                        )}
                        {task.instructions && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[200px] mt-0.5">{task.instructions}</div>
                        )}
                      </td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep`}>
                        {erpStore.formatMoney(task.collectionAmount)}
                      </td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400`}>
                        <span className="ltr-keep">{task.collectedCash !== undefined ? erpStore.formatMoney(task.collectedCash) : '—'}</span>
                        {task.physicalCashReceived !== undefined && (
                          <div className="text-[10px] text-slate-500">
                            {t('Verified')}: <span className="ltr-keep">{erpStore.formatMoney(task.physicalCashReceived)}</span>
                          </div>
                        )}
                      </td>
                      <td className="p-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            task.status === 'received_confirmed' || task.status === 'challan_approved'
                              ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : task.status === 'submitted_to_supervisor'
                              ? 'bg-purple-50 dark:bg-purple-950 text-purple-700 dark:text-purple-300'
                              : task.status === 'disputed'
                              ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                              : 'bg-cyan-50 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300'
                          }`}
                        >
                          {t(task.status.replace(/_/g, ' '))}
                        </span>
                        {task.supervisorConfirmRef && (
                          <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {task.supervisorConfirmRef}
                          </div>
                        )}
                        {task.mismatchReason && (
                          <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[180px]">
                            {task.mismatchReason}
                          </div>
                        )}
                      </td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} whitespace-nowrap space-x-1`}>
                        {canConfirmTask &&
                          (task.status === 'submitted_to_supervisor' || task.status === 'cash_collected' || task.status === 'disputed') && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setErrorMsg(null);
                                  setTaskCashInput(String(task.collectedCash ?? task.collectionAmount));
                                  setTaskDisputeReason('');
                                  setTaskActionModal({ task, mode: 'confirm' });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] inline-flex items-center gap-1"
                              >
                                <ShieldCheck className="w-3 h-3" /> {tUi.supervisorPortal.confirmCash}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setErrorMsg(null);
                                  setTaskDisputeReason('');
                                  setTaskActionModal({ task, mode: 'dispute' });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] inline-flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3" /> {tUi.supervisorPortal.dispute}
                              </button>
                            </>
                          )}
                        <button
                          type="button"
                          onClick={() => setPrintTask(task)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 font-bold text-[10px] inline-flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" /> {tUi.driverPortal.printReceipt}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {driverTasks.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500">
                        {t('No driver collection tasks found for the selected filter. Use "Assign Driver" in Sales & Billing History.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleSubmit} className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5 text-xs shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Record Driver Collection (9-Field Handover)')}</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('1. Bill Number')}</label>
                <input value={billNumber} onChange={(e) => setBillNumber(e.target.value)} placeholder="BILL-001" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('2. Driver Name *')}</label>
                <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  {drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('Date')}</label>
                <input type="date" value={collectionDate} onChange={(e) => setCollectionDate(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('Time')}</label>
                <input type="time" value={collectionTime} onChange={(e) => setCollectionTime(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
              </div>
            </div>

            <input value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder={t('Branch / Route / Shop Name')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('3. Total Bill Amount')}</label>
                <input type="number" step="0.01" min="0" value={totalBillAmount} onChange={(e) => setTotalBillAmount(e.target.value)} placeholder="0.00" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono tabular-nums ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('4. Cash Sales')}</label>
                <input type="number" step="0.01" min="0" value={cashSales} onChange={(e) => setCashSales(e.target.value)} placeholder="0.00" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono tabular-nums ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('5. ATM / Card Sales')}</label>
                <input type="number" step="0.01" min="0" value={cardSales} onChange={(e) => setCardSales(e.target.value)} placeholder="0.00" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono tabular-nums ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('6. Sales Return')}</label>
                <input type="number" step="0.01" min="0" value={salesReturn} onChange={(e) => setSalesReturn(e.target.value)} placeholder="0.00" className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-rose-600 dark:text-rose-400 font-mono tabular-nums ltr-keep" />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('7. Total Cash Collected')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={totalCashCollected}
                  onChange={(e) => setTotalCashCollected(e.target.value)}
                  placeholder={derivedTotalCashCollected.toFixed(2)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-700 dark:text-cyan-300 font-mono tabular-nums font-bold ltr-keep"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1">{t('8. Given to Supervisor')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={amountGivenToSupervisor}
                  onChange={(e) => setAmountGivenToSupervisor(e.target.value)}
                  placeholder="0.00"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-emerald-400 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-400 font-mono tabular-nums font-bold ltr-keep"
                />
              </div>
            </div>

            <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between font-mono">
              <span className="text-[11px] font-sans font-bold text-slate-600 dark:text-slate-400">{t('9. Pending Driver Balance:')}</span>
              <span className={`font-black tabular-nums ltr-keep ${derivedPendingBalance > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                QAR {derivedPendingBalance.toFixed(2)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                <option value="cash">{t('Cash')}</option>
                <option value="bank_transfer">{t('Bank Transfer')}</option>
              </select>
              <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                <option value="collected">{t('Collected')}</option>
                <option value="verified">{t('Verified')}</option>
                <option value="pending">{t('Pending')}</option>
              </select>
            </div>
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={t('Remarks / route note...')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
            <button type="submit" disabled={isReadOnly} className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition">
              <CheckCircle2 className="w-4 h-4" /> {t('Save & Print Receipt')}
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(['all', 'daily', 'weekly', 'monthly', 'pending', 'diff'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilterPeriod(f)}
                    className={`px-2.5 py-1 rounded-lg font-bold uppercase transition ${filterPeriod === f ? 'bg-cyan-600 text-white' : 'bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
                  >
                    {f === 'diff' ? t('Differences') : t(f.charAt(0).toUpperCase() + f.slice(1))}
                  </button>
                ))}
              </div>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden space-y-2.5" data-erp-mobile-driver-handover="true">
              {rows.map((r) => {
                const billAmt = r.totalBillAmount ?? r.expectedCollection;
                const totCash = r.totalCashCollected ?? r.expectedCollection;
                const givenAmt = r.amountGivenToSupervisor ?? r.actualAmountReceived;
                const pendBal = r.pendingDriverBalance ?? Math.max(0, totCash - givenAmt);
                return (
                  <div
                    key={r.id}
                    className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-2 text-[11px] shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-black text-pink-700 dark:text-pink-300">{r.receiptNumber}</div>
                        <div className="font-bold text-slate-900 dark:text-white break-words">{r.driverName}</div>
                        <div className="text-[10px] text-slate-500">
                          {erpStore.getBranchName(r.branchId)} · {r.collectionDate}
                        </div>
                      </div>
                      <span className={`shrink-0 font-mono font-black ltr-keep ${pendBal > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {pendBal > 0 ? `Due ${pendBal.toFixed(2)}` : 'Settled'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[10px] bg-pink-50/50 dark:bg-slate-900/60 rounded-lg p-2 border border-pink-100 dark:border-slate-800 font-mono">
                      <div>
                        <span className="font-sans text-slate-500 block">{t('Bill Amt')}</span>
                        <span className="font-bold text-slate-900 dark:text-white ltr-keep">{billAmt.toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="font-sans text-slate-500 block">{t('Cash Coll.')}</span>
                        <span className="font-bold text-slate-900 dark:text-white ltr-keep">{totCash.toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="font-sans text-slate-500 block">{t('Given')}</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">{givenAmt.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {canConfirmHandover && r.status !== 'verified' && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmTarget(r);
                            setConfirmGivenAmount(String(givenAmt || totCash));
                            setAllocateToSupplier(false);
                            setAllocSupplierId(suppliers[0]?.id || '');
                            setAllocSupplierAmount(String(givenAmt || totCash));
                            setAllocRemarks('');
                          }}
                          className="flex-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[10.5px] font-bold inline-flex items-center justify-center gap-1"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" /> {t('Received Money')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPrintReceipt(r)}
                        className="px-2.5 py-1.5 bg-pink-50 dark:bg-pink-950/60 text-pink-800 dark:text-pink-200 border border-pink-200 dark:border-pink-800 rounded-lg text-[10.5px] font-bold inline-flex items-center justify-center gap-1"
                      >
                        <Printer className="w-3.5 h-3.5" /> {t('Print')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* PC Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2">{t('Receipt / Bill #')}</th>
                    <th className="p-2">{t('Driver / Branch / Date')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Bill Amt')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Cash / Card')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Return')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Cash Coll.')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Given')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Pending')}</th>
                    <th className={`p-2 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {rows.map((r) => {
                    const billAmt = r.totalBillAmount ?? r.expectedCollection;
                    const cSales = r.cashSales ?? r.expectedCollection;
                    const crdSales = r.cardSales ?? 0;
                    const sRet = r.salesReturn ?? 0;
                    const totCash = r.totalCashCollected ?? r.expectedCollection;
                    const givenAmt = r.amountGivenToSupervisor ?? r.actualAmountReceived;
                    const pendBal = r.pendingDriverBalance ?? Math.max(0, totCash - givenAmt);
                    return (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                        <td className="p-2 font-mono">
                          <div className="font-bold text-cyan-700 dark:text-cyan-400">{r.receiptNumber}</div>
                          {r.billNumber && <div className="text-[10px] text-slate-500">{t('Bill')}: {r.billNumber}</div>}
                          {r.linkedPvNumber && (
                            <div className="text-[9.5px] font-bold text-purple-600 dark:text-purple-400">PV: {r.linkedPvNumber}</div>
                          )}
                        </td>
                        <td className="p-2">
                          <div className="font-semibold text-slate-900 dark:text-white">{r.driverName}</div>
                          <div className="text-[10px] text-cyan-700 dark:text-cyan-400">{erpStore.getBranchName(r.branchId)}</div>
                          <div className="text-[10px] font-mono text-slate-500">{r.collectionDate}</div>
                          {r.confirmedBySupervisor && (
                            <div className="text-[9.5px] text-emerald-600 dark:text-emerald-400 font-bold">
                              {t('Verified')}: {r.confirmedBySupervisor}
                            </div>
                          )}
                        </td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums ltr-keep`}>{billAmt.toFixed(2)}</td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums`}>
                          <div className="ltr-keep">{cSales.toFixed(2)}</div>
                          {crdSales > 0 && <div className="text-[10px] text-indigo-600 dark:text-indigo-400 ltr-keep">{t('Card')}: {crdSales.toFixed(2)}</div>}
                        </td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums text-rose-600 dark:text-rose-400 ltr-keep`}>{sRet.toFixed(2)}</td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep`}>{totCash.toFixed(2)}</td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 ltr-keep`}>{givenAmt.toFixed(2)}</td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ltr-keep ${pendBal > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`}>
                          {pendBal.toFixed(2)}
                        </td>
                        <td className={`p-2 ${isRtl ? 'text-left' : 'text-right'} whitespace-nowrap space-x-1`}>
                          {canConfirmHandover && r.status !== 'verified' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmTarget(r);
                                setConfirmGivenAmount(String(givenAmt || totCash));
                                setAllocateToSupplier(false);
                                setAllocSupplierId(suppliers[0]?.id || '');
                                setAllocSupplierAmount(String(givenAmt || totCash));
                                setAllocRemarks('');
                              }}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1"
                            >
                              <ShieldCheck className="w-3 h-3" /> {t('Received Money')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPrintReceipt(r)}
                            className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg text-[10px] font-bold transition inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" /> {t('Print')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Supervisor / Admin "Received Money" Confirmation Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmReceivedMoney} className="bg-white dark:bg-slate-900 border border-emerald-400 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-black text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> {t('Confirm Received Money')} ({confirmTarget.receiptNumber})
              </h3>
              <button type="button" onClick={() => setConfirmTarget(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="text-slate-600 dark:text-slate-300 space-y-1">
              <div>{t('Driver')}: <strong className="text-slate-900 dark:text-white">{confirmTarget.driverName}</strong></div>
              <div>{t('Branch')}: <strong className="text-slate-900 dark:text-white">{erpStore.getBranchName(confirmTarget.branchId)}</strong></div>
              <div>{t('Expected Total Cash Collected')}: <strong className="font-mono ltr-keep">QAR {(confirmTarget.totalCashCollected ?? confirmTarget.expectedCollection).toFixed(2)}</strong></div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">{t('Actual Amount Received by Supervisor (QAR) *')}</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={confirmGivenAmount}
                onChange={(e) => setConfirmGivenAmount(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-emerald-400 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-black text-emerald-700 dark:text-emerald-300 ltr-keep"
              />
            </div>

            {erpStore.settings.autoWeeklySupplierVoucherEnabled !== false && suppliers.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allocateToSupplier}
                    onChange={(e) => setAllocateToSupplier(e.target.checked)}
                    className="accent-cyan-600"
                  />
                  <span>{t('Also Allocate Cash to Weekly Supplier Payment Voucher (PV)')}</span>
                </label>
                {allocateToSupplier && (
                  <div className="space-y-2 pt-1">
                    <select
                      value={allocSupplierId}
                      onChange={(e) => setAllocSupplierId(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                    >
                      {suppliers.map((s) => {
                        const brBal = erpStore.getBranchPartyBalance(s.id, activeBranchId);
                        return (
                          <option key={s.id} value={s.id}>
                            {s.name} ({t('Branch Payable')}: QAR {Math.abs(Math.min(0, brBal)).toFixed(2)})
                          </option>
                        );
                      })}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={allocSupplierAmount}
                      onChange={(e) => setAllocSupplierAmount(e.target.value)}
                      placeholder={t('PV Amount (QAR)')}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-mono font-bold text-slate-900 dark:text-white ltr-keep"
                    />
                    <input
                      type="text"
                      value={allocRemarks}
                      onChange={(e) => setAllocRemarks(e.target.value)}
                      placeholder={t('Voucher remark (optional)')}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConfirmTarget(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black">
                {t('Confirm Received')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Formal Printable Driver Cash Receipt Modal (9-Field Handover) */}
      {printReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden text-xs shadow-2xl" dir="ltr">
            <UnifiedPrintModalChrome
              documentTitle={`DRIVER CASH RECEIPT · ${printReceipt.receiptNumber}`}
              branchTitle={erpStore.getBranchName(printReceipt.branchId)}
              branchId={printReceipt.branchId}
              currentUser={currentUser}
              activePaperLabel={receiptPaperSize}
              formatOptions={[
                { id: 'A5', label: 'A5 / Half-A4' },
                { id: 'A4', label: 'A4 Sheet' },
                { id: '76mm', label: '76mm TM-U220' },
              ]}
              activeFormatId={receiptPaperSize}
              onSelectFormat={(id) => setReceiptPaperSize(id as 'A5' | 'A4' | '76mm')}
              onTestPrint={() =>
                printElementInHiddenIframe(driverReceiptRef.current, {
                  title: printReceipt.receiptNumber,
                  pageCss: driverReceiptPageCss,
                  dir: 'ltr',
                })
              }
              onPrint={() =>
                printElementInHiddenIframe(driverReceiptRef.current, {
                  title: printReceipt.receiptNumber,
                  pageCss: driverReceiptPageCss,
                  dir: 'ltr',
                })
              }
              onClose={() => setPrintReceipt(null)}
            />
            <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-100">
              <div ref={driverReceiptRef} data-erp-print-surface="true" className={`erp-common-print-doc space-y-3 bg-white p-5 rounded-xl border border-slate-200 shadow-sm ${driverReceiptWidthClass} mx-auto`}>
                <UnifiedPrintHeader
                  branchId={printReceipt.branchId}
                  documentTitle="Driver Cash Collection Receipt"
                  documentNumber={printReceipt.receiptNumber}
                />
                <div className="space-y-1.5 tabular-nums">
                  <div className="flex justify-between"><span className="text-slate-600">Date &amp; Time:</span><span>{printReceipt.collectionDate} {printReceipt.collectionTime}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Driver:</span><span className="font-bold">{printReceipt.driverName}</span></div>
                  {printReceipt.billNumber && <div className="flex justify-between"><span className="text-slate-600">Bill Number:</span><span className="font-bold">{printReceipt.billNumber}</span></div>}
                  <div className="flex justify-between"><span className="text-slate-600">Branch:</span><span>{erpStore.getBranchName(printReceipt.branchId)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Route / Ref:</span><span>{printReceipt.shopName}</span></div>
                  <div className="border-t border-slate-300 pt-2 flex justify-between"><span>Total Bill Amount:</span><span>QAR {(printReceipt.totalBillAmount ?? printReceipt.expectedCollection).toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>Cash Sales / Card Sales:</span><span>{(printReceipt.cashSales ?? printReceipt.expectedCollection).toFixed(2)} / {(printReceipt.cardSales ?? 0).toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>Sales Return:</span><span className="text-rose-600">-{(printReceipt.salesReturn ?? 0).toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold"><span>Total Cash Collected:</span><span>QAR {(printReceipt.totalCashCollected ?? printReceipt.expectedCollection).toFixed(2)}</span></div>
                  <div className="erp-common-summary-box flex justify-between text-sm font-black text-emerald-700"><span>Given to Supervisor:</span><span>QAR {(printReceipt.amountGivenToSupervisor ?? printReceipt.actualAmountReceived).toFixed(2)}</span></div>
                  <div className="flex justify-between font-bold"><span>Pending Driver Balance:</span><span className="text-rose-600">QAR {(printReceipt.pendingDriverBalance ?? Math.max(0, -printReceipt.difference)).toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Received By:</span><span>{printReceipt.confirmedBySupervisor || printReceipt.receivedBy}</span></div>
                  {printReceipt.linkedPvNumber && <div className="flex justify-between"><span className="text-slate-600">Linked Weekly PV:</span><span className="font-bold">{printReceipt.linkedPvNumber}</span></div>}
                </div>
                <UnifiedPrintFooter
                  branchId={printReceipt.branchId}
                  signatures={['Driver Signature', 'Supervisor / Admin Signature']}
                />
              </div>
            </div>
            <div dir={dir} className="no-print px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center gap-2 shrink-0">
              <DocumentActionBar
                compact
                getTargetElement={() => driverReceiptRef.current}
                documentNumber={printReceipt.receiptNumber}
                branchName={erpStore.getBranchName(printReceipt.branchId)}
                documentTitle="Driver Cash Collection Receipt"
                pdfFormat="a5"
                whatsappMessage={`${erpStore.getBranchName(printReceipt.branchId)} — Driver Collection Receipt ${printReceipt.receiptNumber} (${printReceipt.driverName})`}
                onPrint={() =>
                  printElementInHiddenIframe(driverReceiptRef.current, {
                    title: printReceipt.receiptNumber,
                    pageCss: 'size: A5 portrait; margin: 8mm;',
                    dir: 'ltr',
                  })
                }
              />
              <button type="button" onClick={() => setPrintReceipt(null)} className="px-4 py-1.5 bg-slate-200 text-slate-800 rounded-xl font-bold">{t('Close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Digital Confirmation Receipt Modal (Assigned Driver Task) */}
      {printTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden text-xs shadow-2xl" dir="ltr">
            <UnifiedPrintModalChrome
              documentTitle={`DIGITAL COLLECTION CONFIRMATION · ${printTask.taskNumber}`}
              branchTitle={printTask.branchName || erpStore.getBranchName(printTask.branchId)}
              branchId={printTask.branchId}
              currentUser={currentUser}
              activePaperLabel={receiptPaperSize}
              formatOptions={[
                { id: 'A5', label: 'A5 / Half-A4' },
                { id: 'A4', label: 'A4 Sheet' },
                { id: '76mm', label: '76mm TM-U220' },
              ]}
              activeFormatId={receiptPaperSize}
              onSelectFormat={(id) => setReceiptPaperSize(id as 'A5' | 'A4' | '76mm')}
              onTestPrint={() =>
                printElementInHiddenIframe(driverTaskReceiptRef.current, {
                  title: printTask.taskNumber,
                  pageCss: driverReceiptPageCss,
                  dir: 'ltr',
                })
              }
              onPrint={() =>
                printElementInHiddenIframe(driverTaskReceiptRef.current, {
                  title: printTask.taskNumber,
                  pageCss: driverReceiptPageCss,
                  dir: 'ltr',
                })
              }
              onClose={() => setPrintTask(null)}
            />
            <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-100">
              <div ref={driverTaskReceiptRef} data-erp-print-surface="true" className={`erp-common-print-doc space-y-3 bg-white p-5 rounded-xl border border-slate-200 shadow-sm ${driverReceiptWidthClass} mx-auto`}>
                <UnifiedPrintHeader
                  branchId={printTask.branchId}
                  documentTitle="Digital Collection Confirmation"
                  documentNumber={printTask.taskNumber}
                  subtitle={printTask.supervisorConfirmRef || undefined}
                />
                <div className="space-y-1.5 tabular-nums">
                  <div className="flex justify-between"><span className="text-slate-600">Date &amp; Time:</span><span>{new Date(printTask.confirmedAt || printTask.submittedAt || printTask.createdAt).toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Branch:</span><span className="font-bold">{printTask.branchName || erpStore.getBranchName(printTask.branchId)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Invoice #:</span><span className="font-bold">{printTask.invoiceNumber}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Customer:</span><span className="font-bold">{printTask.customerName}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Driver:</span><span className="font-bold">{printTask.driverName}</span></div>
                  {printTask.salesmanName && (
                    <div className="flex justify-between"><span className="text-slate-600">Salesman:</span><span className="font-bold">{printTask.salesmanName}</span></div>
                  )}
                  {printTask.productName && (
                    <div className="flex justify-between"><span className="text-slate-600">Product / Brand:</span><span>{printTask.brandName ? `${printTask.brandName} · ` : ''}{printTask.productName}</span></div>
                  )}
                  {printTask.brandBreakdown && printTask.brandBreakdown.length > 0 && (
                    <div className="border-t border-slate-300 pt-2 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-slate-600">Brand Cash Breakdown</div>
                      {printTask.brandBreakdown.map((b, i) => (
                        <div key={i} className="flex justify-between text-[11px]">
                          <span>{b.brand}</span>
                          <span>{erpStore.formatMoney(b.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="border-t border-slate-300 pt-2 flex justify-between font-bold">
                    <span>Assigned Expected Cash:</span>
                    <span>{erpStore.formatMoney(printTask.collectionAmount)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Driver Collected:</span>
                    <span>{erpStore.formatMoney(printTask.collectedCash ?? printTask.collectionAmount)}</span>
                  </div>
                  {printTask.physicalCashReceived !== undefined && (
                    <div className="erp-common-summary-box flex justify-between text-sm font-black text-emerald-700">
                      <span>Supervisor Verified Cash:</span>
                      <span>{erpStore.formatMoney(printTask.physicalCashReceived)}</span>
                    </div>
                  )}
                  <div className="flex justify-between"><span className="text-slate-600">Supervisor / Verifier:</span><span className="font-bold">{printTask.supervisorName || currentUser.name}</span></div>
                  {printTask.driverReceiptRef && (
                    <div className="flex justify-between"><span className="text-slate-600">Driver Ref:</span><span>{printTask.driverReceiptRef}</span></div>
                  )}
                </div>
                <UnifiedPrintFooter
                  branchId={printTask.branchId}
                  signatures={['Driver Signature', 'Supervisor Signature']}
                />
              </div>
            </div>
            <div dir={dir} className="no-print px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center gap-2 shrink-0">
              <DocumentActionBar
                compact
                getTargetElement={() => driverTaskReceiptRef.current}
                documentNumber={printTask.taskNumber}
                branchName={printTask.branchName || erpStore.getBranchName(printTask.branchId)}
                documentTitle="Driver Task Collection Receipt"
                pdfFormat="a5"
                whatsappMessage={`${erpStore.settings.shopNameEn} — Collection Receipt ${printTask.taskNumber} (${printTask.invoiceNumber})`}
                onPrint={() =>
                  printElementInHiddenIframe(driverTaskReceiptRef.current, {
                    title: printTask.taskNumber,
                    pageCss: 'size: A5 portrait; margin: 8mm;',
                    dir: 'ltr',
                  })
                }
              />
              <button type="button" onClick={() => setPrintTask(null)} className="px-4 py-1.5 bg-slate-200 text-slate-800 rounded-xl font-bold">{t('Close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Supervisor / Admin Assigned Task Cash Confirmation or Dispute Modal */}
      {taskActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSupervisorTaskSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                {taskActionModal.mode === 'confirm' && !isTaskCashMismatch ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                )}
                {taskActionModal.mode === 'confirm'
                  ? `${t('Confirm Physical Cash')} (${taskActionModal.task.taskNumber})`
                  : `${t('Mark Disputed')} (${taskActionModal.task.taskNumber})`}
              </h3>
              <button type="button" onClick={() => setTaskActionModal(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <div>{t('Branch')}: <strong className="text-slate-900 dark:text-white">{taskActionModal.task.branchName || erpStore.getBranchName(taskActionModal.task.branchId)}</strong></div>
              <div>{t('Driver')}: <strong className="text-slate-900 dark:text-white">{taskActionModal.task.driverName}</strong>{taskActionModal.task.salesmanName ? ` • ${t('Salesman')}: ${taskActionModal.task.salesmanName}` : ''}</div>
              <div>{t('Invoice')}: <strong className="font-mono">{taskActionModal.task.invoiceNumber}</strong> • {t('Customer')}: <strong>{taskActionModal.task.customerName}</strong></div>
              <div>{t('Driver Reported Cash')}: <strong className="font-mono ltr-keep">{erpStore.formatMoney(expectedModalCash)}</strong></div>
            </div>

            {taskActionModal.mode === 'confirm' && (
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                  {tUi.supervisorPortal.physicalCash} (QAR) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={taskCashInput}
                  onChange={(e) => setTaskCashInput(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-emerald-400 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-black text-emerald-700 dark:text-emerald-300 ltr-keep"
                />
              </div>
            )}

            {(taskActionModal.mode === 'dispute' || isTaskCashMismatch) && (
              <div className="space-y-1.5">
                {isTaskCashMismatch && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                    {t('Cash Mismatch Detected')} (<span className="ltr-keep">{erpStore.formatMoney(Number(taskCashInput) || 0)}</span> vs <span className="ltr-keep">{erpStore.formatMoney(expectedModalCash)}</span>). {t('A mandatory mismatch reason is required to record this dispute cleanly.')}
                  </div>
                )}
                <label className="block font-bold text-slate-700 dark:text-slate-200">
                  {tUi.supervisorPortal.mismatchReason} *
                </label>
                <input
                  type="text"
                  required
                  value={taskDisputeReason}
                  onChange={(e) => setTaskDisputeReason(e.target.value)}
                  placeholder={t('Describe cash shortage, difference, or customer mismatch...')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-rose-400 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskActionModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={taskBusy}
                className={`px-4 py-2 rounded-xl text-white font-black disabled:opacity-50 ${
                  taskActionModal.mode === 'confirm' && !isTaskCashMismatch
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {taskBusy
                  ? t('Processing...')
                  : taskActionModal.mode === 'confirm' && !isTaskCashMismatch
                  ? t('Confirm & Post Cashbook')
                  : t('Submit Mismatch Dispute')}
              </button>
            </div>
          </form>
        </div>
      )}

      {previewVoucher && (
        <OfficialCashVoucherModal
          voucher={previewVoucher}
          settings={erpStore.settings}
          branch={erpStore.branches.find((b) => b.id === previewVoucher.branchId) || null}
          currentUser={currentUser}
          onClose={() => setPreviewVoucher(null)}
        />
      )}
    </div>
  );
};
