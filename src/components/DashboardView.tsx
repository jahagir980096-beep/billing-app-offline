import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Smartphone,
  Watch,
  Wrench,
  TrendingUp,
  TrendingDown,
  Wallet,
  Shield,
  ShieldCheck,
  Lock,
  Power,
  FileText,
  Truck,
  AlertTriangle,
  Eye,
  EyeOff,
  Layers,
  PlusCircle,
  Calendar,
  Building2,
  ArrowRight,
  Users,
  Filter,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  Coins,
  BarChart3,
  CreditCard,
  Barcode,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { isNoStockServiceCategory } from '../utils/categoryIsolation';
import { EmployeeUser, ModuleId } from '../types/erp';
import { isAdminRole, isSuperAdmin, isReadOnlySupervisor, canViewProfitAndCost } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import { isDateInQatarRange, shiftYmdDate } from '../utils/qatarDate';
import { useShopTodayYmd } from '../hooks/useShopToday';
import { UnifiedAddProductModal } from './UnifiedAddProductModal';
import { MASKED_COST_TEXT, useCostVisibility } from '../contexts/CostVisibilityContext';
import { LiveClockBadge } from './LiveClockBadge';
import { BranchSelectorBoxes, type BranchSelectorBoxItem } from './BranchSelectorBoxes';
import {
  addMoney,
  computeSalesReturnPnlImpact,
  isOperatingExpenseCashOut,
  roundMoney,
  subMoney,
} from '../utils/moneyMath';
import { buildBranchViewKey, getViewState, saveViewState } from '../utils/viewStateRegistry';

interface DashboardViewProps {
  currentUser: EmployeeUser;
  canAccess?: (moduleId: ModuleId) => boolean;
  onNavigate: (module: ModuleId) => void;
  onOpenBranch?: (branchId: string) => void;
  onOpenShopMoneyExcess?: (branchId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  canAccess,
  onNavigate,
  onOpenBranch,
  onOpenShopMoneyExcess,
}) => {
  const { t, tr, isRtl } = useLanguage();
  const isSuper = isSuperAdmin(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const isAdminOverview = isAdmin && !erpStore.openedBranchId;
  const canToggleSales = isAdmin;
  const isSupervisor = isReadOnlySupervisor(currentUser.role);
  const { isCostRevealed, isTotalSaleProfitVisible } = useCostVisibility();
  const canSeeProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canSeeTotalSaleProfit = canSeeProfit && isTotalSaleProfitVisible;
  const canOpenModule = (modId: ModuleId): boolean => {
    if (canAccess) return canAccess(modId);
    if (isSuper) return true;
    if (currentUser.customRoleId) {
      return erpStore.getEffectiveModuleAccess(currentUser, modId, 'view');
    }
    return Array.isArray(currentUser.allowedModules) && currentUser.allowedModules.includes(modId);
  };
  const canAccessWarranty =
    !(currentUser.role === 'salesman' && erpStore.settings.salesmanWarrantyCollectionEnabled === false) &&
    canOpenModule('warranty_collection');
  const todayStr = useShopTodayYmd();
  const yesterdayStr = shiftYmdDate(todayStr, -1);
  const prevTodayRef = useRef(todayStr);

  const [datePreset, setDatePreset] = useState<'today' | 'yesterday' | 'day' | 'week' | 'month' | 'custom'>('today');
  const [selectedDay, setSelectedDay] = useState<string>(todayStr);
  const [customFrom, setCustomFrom] = useState<string>(todayStr);
  const [customTo, setCustomTo] = useState<string>(todayStr);
  const [branchFilter, setBranchFilter] = useState<string>(erpStore.activeBranchId || 'ALL');
  const [showAddProductModal, setShowAddProductModal] = useState<boolean>(false);
  const dashboardRootRef = useRef<HTMLDivElement>(null);
  const dashboardViewKey = buildBranchViewKey(
    erpStore.activeBranchId || 'ALL',
    isAdminOverview ? 'dashboard_overview' : 'dashboard_branch'
  );

  // Restore exact clicked card focus & scroll position when returning Back to Dashboard
  useLayoutEffect(() => {
    const saved = getViewState(dashboardViewKey);
    if (!saved) return;
    const applyRestore = () => {
      const root = dashboardRootRef.current;
      if (!root) return;
      const scroller = root.closest('main');
      if (scroller && saved.scrollTop > 0) {
        scroller.scrollTop = saved.scrollTop;
      }
      if (saved.selectedKey && !showAddProductModal) {
        const idx = Number(saved.selectedKey);
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
        const targetBtn = Number.isInteger(idx) && idx >= 0 && idx < buttons.length ? buttons[idx] : null;
        if (targetBtn) {
          try {
            targetBtn.focus({ preventScroll: true });
          } catch {
            // ignore
          }
        }
      }
    };
    applyRestore();
    const rafId = window.requestAnimationFrame(applyRestore);
    return () => window.cancelAnimationFrame(rafId);
  }, [dashboardViewKey, showAddProductModal]);

  const handleDashboardClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const root = dashboardRootRef.current;
    if (!root) return;
    const btn = (e.target as HTMLElement | null)?.closest('button');
    if (!btn || !root.contains(btn)) return;
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    const idx = buttons.indexOf(btn);
    if (idx < 0) return;
    const scroller = root.closest('main');
    saveViewState(dashboardViewKey, {
      selectedKey: String(idx),
      scrollTop: scroller ? scroller.scrollTop : 0,
    });
  };

  const handleDashboardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (showAddProductModal) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName !== 'BUTTON') return;
    const root = dashboardRootRef.current;
    if (!root) return;
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    const idx = buttons.indexOf(target as HTMLButtonElement);
    if (idx < 0) return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowDown'
        ? Math.min(buttons.length - 1, idx + 1)
        : Math.max(0, idx - 1);
    const nextBtn = buttons[nextIdx];
    if (nextBtn) {
      nextBtn.focus({ preventScroll: true });
      nextBtn.scrollIntoView({ block: 'nearest' });
      const scroller = root.closest('main');
      saveViewState(dashboardViewKey, {
        selectedKey: String(nextIdx),
        scrollTop: scroller ? scroller.scrollTop : 0,
      });
    }
  };

  // Auto-roll over to the new calendar day when midnight passes while viewing live Today
  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (prevToday !== todayStr) {
      prevTodayRef.current = todayStr;
      if (datePreset === 'today' || selectedDay === prevToday) {
        setSelectedDay(todayStr);
      }
      if (customFrom === prevToday) setCustomFrom(todayStr);
      if (customTo === prevToday) setCustomTo(todayStr);
    }
  }, [todayStr, datePreset, selectedDay, customFrom, customTo]);

  // Keep Admin Overview branch dropdown synchronized with top-header active branch selection
  useEffect(() => {
    if (!isAdmin) return;
    setBranchFilter(erpStore.activeBranchId || 'ALL');
  }, [isAdmin, erpStore.activeBranchId]);

  const { dateFrom, dateTo } = useMemo(() => {
    if (datePreset === 'today') return { dateFrom: todayStr, dateTo: todayStr };
    if (datePreset === 'yesterday') {
      return { dateFrom: yesterdayStr, dateTo: yesterdayStr };
    }
    if (datePreset === 'day') {
      const target = selectedDay || todayStr;
      return { dateFrom: target, dateTo: target };
    }
    if (datePreset === 'week') {
      return { dateFrom: shiftYmdDate(todayStr, -6), dateTo: todayStr };
    }
    if (datePreset === 'month') {
      return { dateFrom: `${todayStr.slice(0, 7)}-01`, dateTo: todayStr };
    }
    return { dateFrom: customFrom || todayStr, dateTo: customTo || todayStr };
  }, [datePreset, selectedDay, customFrom, customTo, todayStr, yesterdayStr]);

  const periodDisplayLabel = dateFrom === dateTo ? dateFrom : `${dateFrom} → ${dateTo}`;

  const pickSpecificDay = (ymd: string) => {
    const clean = ymd || todayStr;
    setSelectedDay(clean);
    setCustomFrom(clean);
    setCustomTo(clean);
    if (clean === todayStr) setDatePreset('today');
    else if (clean === yesterdayStr) setDatePreset('yesterday');
    else setDatePreset('day');
  };

  const stepDay = (delta: number) => {
    const base = dateFrom === dateTo ? dateFrom : selectedDay || todayStr;
    pickSpecificDay(shiftYmdDate(base, delta));
  };

  const {
    scopedSales,
    scopedPurchases,
    scopedMobiles,
    scopedWatches,
    scopedServiceParts,
    scopedServiceJobs,
    periodSalesCount,
    periodPurchasesCount,
    periodServiceJobsCount,
    liveDrawer,
    todaySales,
    todayPurchases,
    periodCashReceived,
    cashBalance,
    totalExpenses,
    customerDues,
    supplierDues,
    mobileInStock,
    mobileValue,
    watchStockCount,
    watchValue,
    servicePartsCount,
    servicePartsValue,
    totalInventoryValue,
    lowStockCount,
    mobileSalesTotal,
    watchSalesTotal,
    serviceRevenueTotal,
    netProfit,
    twoMonth,
    pendingDriverCount,
    pendingDriverCash,
    supervisorCashReceived,
    warrantyPendingCount,
    pendingDailyClosingCount,
    sevenDayTrend,
  } = useMemo(() => {
    const inRange = (d?: unknown, fallbackTs?: unknown) =>
      isDateInQatarRange(d, dateFrom, dateTo, fallbackTs);
    const _scopedSales = erpStore.filterByBranch(erpStore.sales).filter((s) => s.status === 'posted' && !s.isDeleted);
    const _scopedPurchases = erpStore.filterByBranch(erpStore.purchases).filter((p) => p.status === 'posted' && !p.isDeleted);
    const _scopedCashbook = erpStore.filterByBranch(erpStore.cashbook).filter((c) => !c.isDeleted);
    const _scopedMobiles = erpStore.filterByBranch(erpStore.mobilePhones);
    const _scopedWatches = erpStore.filterByBranch(erpStore.watches);
    const _scopedServiceParts = erpStore.filterByBranch(erpStore.accessories);
    const _scopedServiceJobs = erpStore.filterByBranch(erpStore.serviceJobs);
    const _scopedDailyCash = erpStore.filterByBranch(erpStore.dailyCashRecords);
    const _scopedDriverCollections = erpStore.filterByBranch(erpStore.driverCollections);
    const _scopedDriverTasks = erpStore.filterByBranch(erpStore.driverCollectionTasks);
    const _scopedWarranties = erpStore.filterByBranch(erpStore.warrantyCollectionTasks);

    // Strictly scope drawer records to the active selected date/range (never carry over a prior day's drawer)
    const _periodDailyCash = _scopedDailyCash.filter((r) => inRange(r.date, r.openedAt));
    const _activeDailyCash =
      _periodDailyCash.find((r) => r.status === 'pending') ||
      _periodDailyCash[0];

    const _liveDrawer = erpStore.computeLiveCashSummary(
      dateFrom,
      erpStore.activeBranchId === 'ALL'
        ? undefined
        : dateFrom === dateTo
        ? (_activeDailyCash?.openingCash ?? 0)
        : undefined,
      erpStore.activeBranchId,
      dateTo
    );

    const _periodSales = _scopedSales.filter((s) => inRange(s.saleDate, s.createdAt));
    const _periodPurchases = _scopedPurchases.filter((p) => inRange(p.purchaseDate, p.createdAt));
    const _periodServiceJobs = _scopedServiceJobs.filter((j) => inRange(j.serviceDate, j.createdAt) && j.status !== 'Cancelled');
    const _todaySales = roundMoney(_periodSales.reduce((sum, s) => sum + erpStore.getSaleNetRevenue(s), 0));
    const _todayPurchases = roundMoney(_periodPurchases.reduce((sum, p) => sum + p.totalAmount, 0));
    const _periodCashbook = _scopedCashbook.filter((c) => inRange(c.date, c.createdAt));
    const _periodCashReceived = _periodCashbook
      .filter((c) => c.type === 'cash_in')
      .reduce((sum, c) => sum + c.amount, 0);

    const _scopedSalesReturns = erpStore.filterByBranch(erpStore.salesReturns);
    const _periodSalesReturns = _scopedSalesReturns.filter((r) => inRange(r.returnDate, r.createdAt));

    // Strictly date-scoped net cashbook & operating expenses (zero prior-day carryover)
    let _cashBalance = 0;
    let _totalExpenses = 0;
    _periodCashbook.forEach((entry) => {
      if (entry.type === 'cash_in') _cashBalance = addMoney(_cashBalance, entry.amount);
      else {
        _cashBalance = subMoney(_cashBalance, entry.amount);
        if (isOperatingExpenseCashOut(entry)) {
          _totalExpenses = addMoney(_totalExpenses, entry.amount);
        }
      }
    });

    let _customerDues = 0;
    let _supplierDues = 0;
    erpStore
      .getBranchCustomers(erpStore.activeBranchId)
      .forEach((p) => {
        if (p.currentBalance > 0) _customerDues += p.currentBalance;
      });
    erpStore
      .getBranchSuppliers(erpStore.activeBranchId)
      .forEach((p) => {
        const bal = erpStore.getBranchPartyBalance(p.id, erpStore.activeBranchId);
        if (bal < 0) _supplierDues += Math.abs(bal);
      });

    const _mobileInStock = _scopedMobiles.filter((m) => m.status === 'in_stock');
    const _mobileValue = _mobileInStock.reduce((s, m) => s + m.sellingPrice, 0);

    const _watchStockCount = _scopedWatches.reduce((s, w) => s + w.stock, 0);
    const _watchValue = _scopedWatches.reduce((s, w) => s + w.stock * w.sellingPrice, 0);

    const _physicalServiceParts = _scopedServiceParts.filter((a) => !isNoStockServiceCategory(a.category, a.noStockServiceWork));
    const _servicePartsCount = _physicalServiceParts.reduce((s, a) => s + a.stock, 0);
    const _servicePartsValue = _physicalServiceParts.reduce((s, a) => s + a.stock * a.sellingPrice, 0);

    const _totalInventoryValue = _mobileValue + _watchValue + _servicePartsValue;

    const _lowStockCount =
      _scopedWatches.filter((w) => w.stock <= w.minStockAlert).length +
      _physicalServiceParts.filter((a) => a.stock <= a.minStockAlert).length;

    const _mobileSalesTotal = roundMoney(
      _periodSales
        .filter((s) => s.type === 'mobile')
        .reduce((sum, s) => sum + erpStore.getSaleNetRevenue(s), 0)
    );
    const _watchSalesTotal = roundMoney(
      _periodSales
        .filter((s) => s.type === 'watch')
        .reduce((sum, s) => sum + erpStore.getSaleNetRevenue(s), 0)
    );
    const _serviceRevenueTotal = roundMoney(
      _periodServiceJobs.reduce((sum, j) => sum + j.totalAmount, 0) +
        _periodSales
          .filter((s) => s.type === 'service' || s.type === 'accessory' || s.type === 'no_stock_service')
          .reduce((sum, s) => sum + erpStore.getSaleNetRevenue(s), 0)
    );

    const _grossSalesProfit = roundMoney(
      _periodSales.reduce((sum, sale) => sum + erpStore.getSaleNetProfit(sale), 0)
    );
    const _returnPnlImpact = computeSalesReturnPnlImpact(_periodSalesReturns);
    const _totalSalesProfit = subMoney(_grossSalesProfit, _returnPnlImpact.profitReduction);
    const _serviceProfit = roundMoney(
      _periodServiceJobs.reduce((s, j) => s + (j.totalAmount - j.partsCost), 0)
    );
    const _rawRechargeCashEntries = _periodCashbook.filter(
      (c) => c.type === 'cash_in' && (c.category === 'recharge_daily_profit' || c.category === 'recharge_monthly_closing')
    );
    const _monthlyClosingRechargeKeys = new Set(
      _rawRechargeCashEntries
        .filter((c) => c.category === 'recharge_monthly_closing' && c.rechargeMonthKey)
        .map((c) => `${erpStore.resolveCanonicalBranchId(c.branchId)}::${c.rechargeMonthKey}`)
    );
    const _rechargeCashEntries = _rawRechargeCashEntries.filter((c) => {
      if (c.category === 'recharge_monthly_closing' || !c.rechargeMonthKey) return true;
      return !_monthlyClosingRechargeKeys.has(
        `${erpStore.resolveCanonicalBranchId(c.branchId)}::${c.rechargeMonthKey}`
      );
    });
    const _rechargeProfit = roundMoney(
      _rechargeCashEntries.reduce(
        (s, c) => s + Number(c.rechargeProfitTotal ?? c.amount ?? 0),
        0
      )
    );
    const _netProfit = subMoney(addMoney(_totalSalesProfit, _serviceProfit, _rechargeProfit), _totalExpenses);

    const _scopedBranchCash = erpStore
      .filterByBranch(erpStore.branchCashCollections)
      .filter((c) => c.status !== 'cancelled');
    const _pendingBranchCashCols = _scopedBranchCash.filter(
      (c) =>
        Math.max(0, c.remainingPendingAmount || 0) > 0.009 ||
        Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)) > 0.009,
    );
    const _periodConfirmedBranchCash = _scopedBranchCash.filter(
      (c) => (c.supervisorReceivedAmount || 0) > 0 && inRange(c.closingDate, c.supervisorConfirmedAt || c.updatedAt || c.createdAt),
    );

    const _twoMonth = erpStore.getTwoMonthComparison();
    const _pendingDriverCount =
      _pendingBranchCashCols.length +
      _scopedDriverCollections.filter((d) => d.status === 'pending' && inRange(d.collectionDate, d.createdAt)).length +
      _scopedDriverTasks.filter((t) => ['assigned_to_driver', 'collected_by_driver', 'submitted_to_supervisor', 'challan_created'].includes(t.status) && inRange(t.createdAt)).length;
    const _pendingDriverCash = roundMoney(
      _pendingBranchCashCols.reduce(
        (s, c) =>
          s +
          Math.max(0, c.remainingPendingAmount || 0) +
          Math.max(0, (c.driverReceivedAmount || 0) - (c.supervisorReceivedAmount || 0)),
        0,
      ) +
        _scopedDriverCollections
          .filter((d) => d.status === 'pending' && inRange(d.collectionDate, d.createdAt))
          .reduce((s, d) => s + (d.totalCashCollected || d.expectedCollection || 0), 0) +
        _scopedDriverTasks
          .filter((t) => ['assigned_to_driver', 'collected_by_driver', 'submitted_to_supervisor', 'challan_created'].includes(t.status) && inRange(t.createdAt))
          .reduce((s, t) => s + (t.collectedCash || t.collectionAmount || 0), 0),
    );
    const _supervisorCashReceived = roundMoney(
      _periodConfirmedBranchCash.reduce((s, c) => s + (c.supervisorReceivedAmount || 0), 0) +
        _scopedDriverCollections
          .filter((d) => d.status === 'verified' && inRange(d.collectionDate, d.createdAt))
          .reduce((s, d) => s + (d.actualAmountReceived || 0), 0) +
        _scopedDriverTasks
          .filter((t) => (t.status === 'challan_approved' || t.status === 'received_confirmed') && inRange(t.confirmedAt || t.createdAt))
          .reduce((s, t) => s + (t.physicalCashReceived || 0), 0),
    );
    const _warrantyPendingCount = _scopedWarranties.filter((w) => w.status !== 'completed').length;
    const _pendingDailyClosingCount = _periodDailyCash.filter((r) => r.status === 'pending').length;

    // 7-day live branch-isolated Net Revenue trend (strictly uses Final Net Revenue for ATM/Card sales)
    const _sevenDayTrend = Array.from({ length: 7 }, (_, i) => {
      const ymd = shiftYmdDate(todayStr, i - 6);
      const daySales = _scopedSales.filter((s) => isDateInQatarRange(s.saleDate, ymd, ymd, s.createdAt));
      const total = roundMoney(daySales.reduce((sum, s) => sum + erpStore.getSaleNetRevenue(s), 0));
      return {
        ymd,
        shortLabel: ymd.slice(5),
        total,
        count: daySales.length,
      };
    });

    return {
      scopedSales: _scopedSales,
      scopedPurchases: _scopedPurchases,
      scopedMobiles: _scopedMobiles,
      scopedWatches: _scopedWatches,
      scopedServiceParts: _scopedServiceParts,
      scopedServiceJobs: _scopedServiceJobs,
      periodSalesCount: _periodSales.length,
      periodPurchasesCount: _periodPurchases.length,
      periodServiceJobsCount: _periodServiceJobs.length,
      liveDrawer: _liveDrawer,
      todaySales: _todaySales,
      todayPurchases: _todayPurchases,
      periodCashReceived: _periodCashReceived,
      cashBalance: _cashBalance,
      totalExpenses: _totalExpenses,
      customerDues: _customerDues,
      supplierDues: _supplierDues,
      mobileInStock: _mobileInStock,
      mobileValue: _mobileValue,
      watchStockCount: _watchStockCount,
      watchValue: _watchValue,
      servicePartsCount: _servicePartsCount,
      servicePartsValue: _servicePartsValue,
      totalInventoryValue: _totalInventoryValue,
      lowStockCount: _lowStockCount,
      mobileSalesTotal: _mobileSalesTotal,
      watchSalesTotal: _watchSalesTotal,
      serviceRevenueTotal: _serviceRevenueTotal,
      netProfit: _netProfit,
      twoMonth: _twoMonth,
      pendingDriverCount: _pendingDriverCount,
      pendingDriverCash: _pendingDriverCash,
      supervisorCashReceived: _supervisorCashReceived,
      warrantyPendingCount: _warrantyPendingCount,
      pendingDailyClosingCount: _pendingDailyClosingCount,
      sevenDayTrend: _sevenDayTrend,
    };
  }, [
    erpStore.storeVersion,
    erpStore.activeBranchId,
    erpStore.sales,
    erpStore.purchases,
    erpStore.cashbook,
    erpStore.mobilePhones,
    erpStore.watches,
    erpStore.accessories,
    erpStore.serviceJobs,
    erpStore.dailyCashRecords,
    erpStore.driverCollections,
    erpStore.driverCollectionTasks,
    erpStore.warrantyCollectionTasks,
    erpStore.parties,
    dateFrom,
    dateTo,
    todayStr,
  ]);

  const handleToggleDepartment = (dept: 'mobile' | 'watch' | 'service' | 'global') => {
    if (!canToggleSales || isSupervisor) return;
    const current =
      dept === 'global'
        ? erpStore.settings.globalSalesEnabled
        : dept === 'mobile'
        ? erpStore.settings.mobileSalesEnabled
        : dept === 'watch'
        ? erpStore.settings.watchSalesEnabled
        : erpStore.settings.serviceSalesEnabled;
    erpStore.toggleDepartmentSales(dept, !current, currentUser.role, currentUser.name);
  };

  const handleToggleProfitPrivacy = () => {
    if (!isSuper || isSupervisor) return;
    erpStore.updateSettings(
      { hideProfitFromStaff: !erpStore.settings.hideProfitFromStaff },
      currentUser.name,
      currentUser.role
    );
  };

  const accessibleBranches = useMemo(() => {
    return erpStore.getAuthorizedBranches(currentUser);
  }, [erpStore.storeVersion, erpStore.branches, currentUser]);

  const branchSalesReport = useMemo(() => {
    const allowedIds = new Set(accessibleBranches.map((b) => b.id));
    return erpStore
      .getBranchWiseSalesAndCollectionReport(dateFrom, dateTo, branchFilter)
      .filter((row) => allowedIds.has(row.branchId));
  }, [erpStore.storeVersion, accessibleBranches, dateFrom, dateTo, branchFilter, erpStore.sales, erpStore.parties, erpStore.employees]);

  const allBranchesBoxData = useMemo(() => {
    const allowedIds = new Set(accessibleBranches.map((b) => b.id));
    const allRows = erpStore
      .getBranchWiseSalesAndCollectionReport(dateFrom, dateTo, 'ALL')
      .filter((row) => allowedIds.has(row.branchId));
    const rowById = new Map(allRows.map((r) => [r.branchId, r]));
    const items: BranchSelectorBoxItem[] = accessibleBranches.map((b) => {
      const r = rowById.get(b.id);
      const pending = roundMoney(r?.pendingCustomerCollections || 0);
      return {
        id: b.id,
        name: b.shopName || b.name,
        code: b.branchCode,
        metric1Label: t('Bills'),
        metric1Value: r?.invoiceCount || 0,
        metric2Label: t('Pending'),
        metric2Value: `QAR ${pending.toFixed(0)}`,
        metric2Alert: pending > 0.01,
        amountLabel: t('Sales'),
        amountValue: erpStore.formatMoney(r?.totalSales || 0),
      };
    });
    const totalBills = allRows.reduce((s, r) => s + r.invoiceCount, 0);
    const totalPending = roundMoney(allRows.reduce((s, r) => s + r.pendingCustomerCollections, 0));
    const totalSales = roundMoney(allRows.reduce((s, r) => s + r.totalSales, 0));
    return {
      items,
      allItem: {
        metric1Label: t('Bills'),
        metric1Value: totalBills,
        metric2Label: t('Pending'),
        metric2Value: `QAR ${totalPending.toFixed(0)}`,
        metric2Alert: totalPending > 0.01,
        amountLabel: t('Sales'),
        amountValue: erpStore.formatMoney(totalSales),
      },
    };
  }, [erpStore.storeVersion, accessibleBranches, dateFrom, dateTo, erpStore.sales, erpStore.parties, erpStore.employees, t]);

  const consolidatedOverview = useMemo(() => {
    return branchSalesReport.reduce(
      (acc, row) => ({
        invoiceCount: acc.invoiceCount + row.invoiceCount,
        totalSales: acc.totalSales + row.totalSales,
        cashCollected: acc.cashCollected + row.cashCollected,
        cardBankOther: acc.cardBankOther + row.cardBankOther,
        pendingCustomerCollections: acc.pendingCustomerCollections + row.pendingCustomerCollections,
      }),
      {
        invoiceCount: 0,
        totalSales: 0,
        cashCollected: 0,
        cardBankOther: 0,
        pendingCustomerCollections: 0,
      }
    );
  }, [branchSalesReport]);

  if (isAdminOverview) {
    const maxBranchSales = Math.max(1, ...branchSalesReport.map((r) => r.totalSales));
    return (
      <div
        ref={dashboardRootRef}
        onClickCapture={handleDashboardClickCapture}
        onKeyDown={handleDashboardKeyDown}
        className="w-full space-y-4 min-w-0"
      >
        {/* 1. ADMIN BRANCH MANAGEMENT HERO & FILTERS */}
        <div className="p-4 sm:p-5 liquid-glass-surface liquid-card-reveal rounded-2xl border space-y-3.5 min-w-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF4FC] dark:bg-[#1D4ED8]/35 border border-[#C6DBF5] dark:border-[#C6DBF5]/35 text-[#1D4ED8] dark:text-[#EEF4FC] text-[10px] font-mono font-bold uppercase tracking-wider">
                  {t('Admin Branch Management Mode')}
                </span>
                <LiveClockBadge variant="dashboard" />
              </div>
              <h1 className="text-xl sm:text-2xl font-black text-[#1A2638] dark:text-white tracking-tight break-words">
                {erpStore.settings.shopNameEn} — {t('Branch Management & Consolidated Summary')}
              </h1>
              <p className="text-xs text-[#56657A] dark:text-slate-400">
                {t('Active Branches')}: <span className="font-mono font-bold text-[#1D4ED8] dark:text-[#C6DBF5]">{accessibleBranches.length}</span> · {t('Currency')}:{' '}
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">{erpStore.settings.currency}</span> · {t('Period')}:{' '}
                <span className="font-mono font-bold text-[#1A2638] dark:text-slate-200 ltr-keep">{periodDisplayLabel}</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('branch_management')}
                className="flex items-center gap-1.5 px-4 py-2.5 erp-btn-primary font-black text-xs rounded-xl"
              >
                <Building2 className="w-4 h-4" />
                <span>{t('Manage Branches')}</span>
              </button>
              {!isSupervisor && (
                <button
                  type="button"
                  onClick={() => setShowAddProductModal(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 erp-btn-soft font-bold text-xs rounded-xl liquid-glass-btn-press"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>{tr.addProduct}</span>
                </button>
              )}
              {erpStore.getShopMoneyAccessPermissionsForUser(currentUser).view && (
                <button
                  type="button"
                  onClick={() => onNavigate('shop_money_access')}
                  className="flex items-center gap-1.5 px-3.5 py-2.5 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
                >
                  <Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{tr.nav.shop_money_access || t('Shop Money Access')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="flex items-center gap-1.5 px-3.5 py-2.5 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <TrendingUp className="w-4 h-4 text-[#1D4ED8] dark:text-[#C6DBF5]" />
                <span>{t('Consolidated Reports')}</span>
              </button>
            </div>
          </div>

          {/* Date-Wise & Branch-Wise Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#C6DBF5]/55 dark:border-slate-700/70 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1 font-bold text-[#56657A] dark:text-slate-400 mr-1">
                <Calendar className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" /> {t('Date Filter')}:
              </span>
              <div className="flex items-center gap-1 liquid-glass-control border rounded-xl px-1.5 py-0.5">
                <button
                  type="button"
                  onClick={() => stepDay(-1)}
                  title={t('Previous Day')}
                  className="p-1 rounded-lg hover:bg-[#EEF4FC] dark:hover:bg-slate-800 text-[#1E3A5F] dark:text-slate-300"
                >
                  <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
                <input
                  type="date"
                  value={dateFrom === dateTo ? dateFrom : selectedDay}
                  onChange={(e) => pickSpecificDay(e.target.value)}
                  className="bg-transparent text-[#1A2638] dark:text-slate-200 font-mono font-bold text-xs focus:outline-none ltr-keep"
                />
                <button
                  type="button"
                  onClick={() => stepDay(1)}
                  title={t('Next Day')}
                  className="p-1 rounded-lg hover:bg-[#EEF4FC] dark:hover:bg-slate-800 text-[#1E3A5F] dark:text-slate-300"
                >
                  <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {[
                { id: 'today', label: tr.today },
                { id: 'yesterday', label: tr.yesterday },
                { id: 'week', label: t('This Week') },
                { id: 'month', label: t('This Month') },
                { id: 'custom', label: t('Custom Range') },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    if (p.id === 'today') pickSpecificDay(todayStr);
                    else if (p.id === 'yesterday') pickSpecificDay(yesterdayStr);
                    else setDatePreset(p.id as any);
                  }}
                  className={`px-3 py-1 rounded-xl font-bold border transition ${
                    datePreset === p.id
                      ? 'erp-btn-primary text-white'
                      : 'liquid-glass-control text-[#1A2638] dark:text-slate-300'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              {datePreset === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="px-2 py-1 rounded-xl liquid-glass-control border text-xs"
                  />
                  <span>→</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="px-2 py-1 rounded-xl liquid-glass-control border text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1 font-bold text-[#56657A] dark:text-slate-400">
                <Filter className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" /> {t('Branch')}:
              </span>
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl liquid-glass-control border text-[#1A2638] dark:text-white font-bold text-xs"
              >
                <option value="ALL">{tr.allBranches} ({accessibleBranches.length})</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.branchCode})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {accessibleBranches.length > 0 && (
            <BranchSelectorBoxes
              compact
              items={allBranchesBoxData.items}
              showAllBox={accessibleBranches.length > 1}
              allLabel={tr.allBranches}
              allItem={allBranchesBoxData.allItem}
              mode={branchFilter === 'ALL' ? 'ALL' : 'SINGLE'}
              selectedBranchId={branchFilter}
              onSelectAll={() => setBranchFilter('ALL')}
              onSelectSingle={(id) => setBranchFilter(id)}
            />
          )}
        </div>

        {/* 2. CONSOLIDATED BRANCH KPI STRIP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-1 border min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider">
                {t('Total Sales (All Filtered Branches)')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl xl:text-2xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(consolidatedOverview.totalSales)}
            </div>
            <span className="text-[11px] text-[#56657A] dark:text-slate-400 mt-1 block">
              {consolidatedOverview.invoiceCount} {t('posted invoice(s)')}
            </span>
          </div>

          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-2 border min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider">
                {t('Total Cash Collected')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-[#1D4ED8]/12 text-[#1D4ED8] dark:text-[#C6DBF5] flex items-center justify-center shrink-0">
                <Wallet className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl xl:text-2xl font-black text-[#1E3A5F] dark:text-[#EEF4FC] font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(consolidatedOverview.cashCollected)}
            </div>
            <span className="text-[11px] text-[#56657A] dark:text-slate-400 mt-1 block">{t('Cash receipts across branches')}</span>
          </div>

          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-3 border min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider">
                {t('Card / Bank / Other Payments')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-[#1D4ED8]/12 text-[#1D4ED8] dark:text-[#C6DBF5] flex items-center justify-center shrink-0">
                <CreditCard className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl xl:text-2xl font-black text-[#1D4ED8] dark:text-[#C6DBF5] font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(consolidatedOverview.cardBankOther)}
            </div>
            <span className="text-[11px] text-[#56657A] dark:text-slate-400 mt-1 block">{t('Non-cash settled receipts')}</span>
          </div>

          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-4 border border-amber-300/75 dark:border-amber-600/45 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-amber-800 dark:text-amber-300 uppercase font-bold tracking-wider">
                {t('Pending Customer Collections')}
              </span>
              <span className="w-7 h-7 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="text-xl xl:text-2xl font-black text-amber-700 dark:text-amber-300 font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(consolidatedOverview.pendingCustomerCollections)}
            </div>
            <span className="text-[11px] text-[#56657A] dark:text-slate-400 mt-1 block">{t('Outstanding customer credit dues')}</span>
          </div>
        </div>

        {/* 3. BRANCH PERFORMANCE COMPARISON CHART */}
        {branchSalesReport.length > 0 && (
          <div className="p-4 sm:p-5 rounded-2xl liquid-glass-surface border space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1D4ED8] dark:text-[#C6DBF5]" />
                <h2 className="text-sm font-black text-[#1A2638] dark:text-white tracking-tight">
                  {t('Branch Sales Performance')}
                </h2>
              </div>
              <span className="text-[11px] text-[#56657A] dark:text-slate-400 ltr-keep">{periodDisplayLabel}</span>
            </div>
            <div className="space-y-2.5">
              {branchSalesReport.map((row) => {
                const pct = Math.max(4, Math.min(100, Math.round((row.totalSales / maxBranchSales) * 100)));
                return (
                  <div key={`chart-${row.branchId}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold text-[#1A2638] dark:text-slate-200 truncate">
                        {row.branchName} <span className="text-[#56657A] font-mono ltr-keep">({row.branchCode})</span>
                      </span>
                      <span className="font-mono font-black text-[#1E3A5F] dark:text-[#EEF4FC] tabular-nums ltr-keep">
                        {erpStore.formatMoney(row.totalSales)} · {row.invoiceCount} {t('inv')}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#EEF4FC]/90 dark:bg-slate-800/80 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1D4ED8] to-[#1E3A5F] transition-all duration-150"
                        style={{ width: `${row.totalSales > 0 ? pct : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 4. AVAILABLE BRANCHES DIRECTORY (SELECT A BRANCH TO OPEN) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs sm:text-sm font-black text-[#1A2638] dark:text-white uppercase tracking-wider flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#1D4ED8] dark:text-[#C6DBF5]" />
              {t('Available Branches ({count}) — Select Branch to Open', { count: accessibleBranches.length })}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5">
            {accessibleBranches.map((br) => {
              const rowStat = branchSalesReport.find((r) => r.branchId === br.id);
              const staffCount = erpStore.employees.filter(
                (e) => e.status === 'active' && (e.branchId === br.id || e.authorizedBranchIds?.includes(br.id))
              ).length;
              return (
                <div
                  key={br.id}
                  className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal border flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-[#EEF4FC] dark:bg-[#1D4ED8]/35 border border-[#C6DBF5] dark:border-[#C6DBF5]/35 text-[#1D4ED8] dark:text-[#EEF4FC] font-mono font-bold text-[10px] ltr-keep">
                            {br.branchCode}
                          </span>
                          <span className="text-[10px] font-mono text-[#56657A] ltr-keep">ID: {br.id}</span>
                        </div>
                        <h3 className="text-base font-black text-[#1A2638] dark:text-white mt-1.5 truncate">{br.name}</h3>
                        <p className="text-[11px] text-[#56657A] dark:text-slate-400 truncate">
                          {br.address || t('Main Location')} {br.phone ? `· ${br.phone}` : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase shrink-0 ${
                          br.isActive
                            ? 'bg-emerald-100/90 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100/90 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {br.isActive ? t('Active') : t('Inactive')}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#56657A] dark:text-slate-400 pt-1">
                      <span>{t('Manager')}: <strong className="text-[#1A2638] dark:text-slate-200">{br.managerName || '—'}</strong></span>
                      <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {staffCount} {t('Staff')}</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-[#C6DBF5]/45 dark:border-slate-700/70 text-[11px]">
                      <div>
                        <span className="text-[10px] text-[#56657A] block">{t('Sales')}</span>
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums ltr-keep">
                          {erpStore.formatMoney(rowStat?.totalSales ?? 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#56657A] block">{t('Cash Col.')}</span>
                        <span className="font-mono font-bold text-[#1D4ED8] dark:text-[#C6DBF5] tabular-nums ltr-keep">
                          {erpStore.formatMoney(rowStat?.cashCollected ?? 0)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-[#56657A] block">{t('Pending Dues')}</span>
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums ltr-keep">
                          {erpStore.formatMoney(rowStat?.pendingCustomerCollections ?? 0)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!br.isActive || !onOpenBranch}
                    onClick={() => onOpenBranch?.(br.id)}
                    className="w-full py-2.5 px-4 rounded-xl erp-btn-primary disabled:opacity-45 font-black text-xs flex items-center justify-center gap-2"
                  >
                    <span>{t('Open Branch Workspace')}</span>
                    <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. BRANCH-WISE SALES & COLLECTION REPORT TABLE */}
        <div className="liquid-glass-surface rounded-2xl border overflow-hidden">
          <div className="p-4 border-b border-[#C6DBF5]/50 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-[#1A2638] dark:text-white uppercase tracking-wider">
                {t('Branch-Wise Sales & Collection Report')}
              </h2>
              <p className="text-[11px] text-[#56657A] dark:text-slate-400">
                {t('Period')}: <span className="ltr-keep">{periodDisplayLabel}</span> · {t('Consolidated summary across selected branches')}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-[#EEF4FC]/70 dark:bg-slate-950/75 text-[10px] uppercase font-bold text-[#1E3A5F] dark:text-slate-300 border-b border-[#C6DBF5]/60 dark:border-slate-800">
                <tr>
                  <th className="px-3.5 py-2.5">{t('Branch Name & ID')}</th>
                  <th className="px-3.5 py-2.5 text-center whitespace-nowrap">{t('Invoices')}</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">{t('Total Sales')}</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">{t('Cash Collected')}</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">{t('Card / Bank / Other')}</th>
                  <th className="px-3.5 py-2.5 text-right whitespace-nowrap">{t('Pending Customer Collections')}</th>
                  <th className="px-3.5 py-2.5 text-center whitespace-nowrap">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C6DBF5]/40 dark:divide-slate-800">
                {branchSalesReport.map((row) => (
                  <tr key={row.branchId}>
                    <td className="px-3.5 py-2.5">
                      <div className="font-bold text-[#1A2638] dark:text-white leading-snug">{row.branchName}</div>
                      <div className="text-[10px] font-mono text-[#56657A] leading-tight ltr-keep">
                        {t('Code')}: {row.branchCode} · ID: {row.branchId}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-center font-mono font-bold text-[#1A2638] dark:text-slate-300 whitespace-nowrap">
                      {row.invoiceCount}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                      {erpStore.formatMoney(row.totalSales)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#1E3A5F] dark:text-[#EEF4FC] tabular-nums whitespace-nowrap">
                      {erpStore.formatMoney(row.cashCollected)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#1D4ED8] dark:text-[#C6DBF5] tabular-nums whitespace-nowrap">
                      {erpStore.formatMoney(row.cardBankOther)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums whitespace-nowrap">
                      {erpStore.formatMoney(row.pendingCustomerCollections)}
                    </td>
                    <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        disabled={!row.isActive || !onOpenBranch}
                        onClick={() => onOpenBranch?.(row.branchId)}
                        className="px-3 py-1 rounded-lg erp-btn-primary disabled:opacity-45 font-bold text-[11px] inline-flex items-center gap-1"
                      >
                        {t('Open')} <ArrowRight className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} />
                      </button>
                    </td>
                  </tr>
                ))}
                {branchSalesReport.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3.5 py-6 text-center text-[#56657A]">
                      {t('No branches match the selected filter.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        <UnifiedAddProductModal
          isOpen={showAddProductModal}
          onClose={() => setShowAddProductModal(false)}
          currentUser={currentUser}
          branchId={branchFilter !== 'ALL' ? branchFilter : erpStore.activeBranchId}
          mode="dashboard"
        />
      </div>
    );
  }

  const maxTrendVal = Math.max(1, ...sevenDayTrend.map((d) => d.total));
  const deptMixTotal = Math.max(
    1,
    liveDrawer.mobileDailySales +
      liveDrawer.watchDailySales +
      liveDrawer.serviceDailySales
  );
  const payMixTotal = Math.max(
    1,
    liveDrawer.cashSales + liveDrawer.cardSalesNet + liveDrawer.otherPaymentTransactions
  );

  return (
    <div
      ref={dashboardRootRef}
      onClickCapture={handleDashboardClickCapture}
      onKeyDown={handleDashboardKeyDown}
      className="w-full space-y-4 min-w-0"
    >
      {/* 1. EXECUTIVE HERO, QUICK LAUNCH & DATE FILTERS */}
      <div className="p-4 sm:p-5 liquid-glass-surface liquid-card-reveal rounded-2xl border space-y-3.5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {(() => {
            const activeBranchProfile = erpStore.activeBranchId === 'ALL' && !erpStore.openedBranchId
              ? null
              : erpStore.getActiveBranchProfile();
            const dashShopTitle = activeBranchProfile
              ? activeBranchProfile.shopName
              : erpStore.settings.shopNameEn && erpStore.settings.shopNameEn !== 'MY ERP'
              ? erpStore.settings.shopNameEn
              : 'MY ERP SHOP';
            return (
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF4FC] dark:bg-[#1D4ED8]/35 border border-[#C6DBF5] dark:border-[#C6DBF5]/35 text-[#1D4ED8] dark:text-[#EEF4FC] text-[10px] font-mono font-bold uppercase tracking-wider">
                    {!activeBranchProfile
                      ? `${tr.allBranches} (${t('Consolidated')})`
                      : `${activeBranchProfile.branchName}${activeBranchProfile.branchCode ? ` (${activeBranchProfile.branchCode})` : ''}`}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider shadow-xs">
                    {t('100% Offline · Single Branch')}
                  </span>
                  {activeBranchProfile?.phone && (
                    <span className="px-2 py-0.5 rounded-lg bg-white/75 dark:bg-slate-800/80 border border-emerald-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-mono font-semibold ltr-keep">
                      {activeBranchProfile.phone}
                    </span>
                  )}
                  <LiveClockBadge variant="dashboard" />
                </div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight break-words">
                  {dashShopTitle} — {t('Offline POS & Billing Dashboard')}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {activeBranchProfile?.address ? <>{activeBranchProfile.address} · </> : null}
                  {t('Active Currency')}: <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">{erpStore.settings.currency}</span> · {t('Period')}: <span className="font-mono font-bold text-slate-900 dark:text-slate-200 ltr-keep">{periodDisplayLabel}</span>
                </p>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center gap-2">
            {canOpenModule('sales_billing') && (
              <button
                type="button"
                onClick={() => onNavigate('sales_billing')}
                className="flex items-center gap-1.5 px-3.5 py-2 erp-btn-primary font-black text-xs rounded-xl"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{t('Invoice / POS')}</span>
              </button>
            )}
            {!isSupervisor && (canOpenModule('inventory') || canOpenModule('purchase_management')) && (
              <button
                type="button"
                onClick={() => setShowAddProductModal(true)}
                className="flex items-center gap-1.5 px-3 py-2 erp-btn-soft font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>{tr.addProduct}</span>
              </button>
            )}
            {canOpenModule('stock_checking') && (
              <button
                type="button"
                onClick={() => onNavigate('stock_checking')}
                className="flex items-center gap-1.5 px-3 py-2 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" />
                <span>{t('Stock Checking')}</span>
              </button>
            )}
            {canOpenModule('barcode_mgmt') && (
              <button
                type="button"
                data-erp-branch-barcode-btn="true"
                onClick={() => onNavigate('barcode_mgmt')}
                className="flex items-center gap-1.5 px-3 py-2 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <Barcode className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" />
                <span>{t('Barcode')}</span>
              </button>
            )}
            {canAccessWarranty && (
              <button
                type="button"
                onClick={() => onNavigate('warranty_collection')}
                className="flex items-center gap-1.5 px-3 py-2 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" />
                <span>{tr.nav.warranty_collection}</span>
              </button>
            )}
            {canOpenModule('shop_money_access') && (
              <button
                type="button"
                onClick={() => onNavigate('shop_money_access')}
                className="flex items-center gap-1.5 px-3 py-2 liquid-glass-control border text-[#1A2638] dark:text-slate-200 font-bold text-xs rounded-xl liquid-glass-btn-press"
              >
                <Coins className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{tr.nav.shop_money_access || t('Shop Money Access')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#C6DBF5]/55 dark:border-slate-700/70 text-xs">
          <span className="flex items-center gap-1 font-bold text-[#56657A] dark:text-slate-400 mr-1">
            <Calendar className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" /> {tr.filter}:
          </span>
          <div className="flex items-center gap-1 liquid-glass-control border rounded-xl px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => stepDay(-1)}
              title={t('Previous Day')}
              className="p-1 rounded-lg hover:bg-[#EEF4FC] dark:hover:bg-slate-800 text-[#1E3A5F] dark:text-slate-300"
            >
              <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
            <input
              type="date"
              value={dateFrom === dateTo ? dateFrom : selectedDay}
              onChange={(e) => pickSpecificDay(e.target.value)}
              className="bg-transparent text-[#1A2638] dark:text-slate-200 font-mono font-bold text-xs focus:outline-none ltr-keep"
            />
            <button
              type="button"
              onClick={() => stepDay(1)}
              title={t('Next Day')}
              className="p-1 rounded-lg hover:bg-[#EEF4FC] dark:hover:bg-slate-800 text-[#1E3A5F] dark:text-slate-300"
            >
              <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {[
            { id: 'today', label: tr.today },
            { id: 'yesterday', label: tr.yesterday },
            { id: 'week', label: t('This Week') },
            { id: 'month', label: t('This Month') },
            { id: 'custom', label: t('Custom Range') },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                if (p.id === 'today') pickSpecificDay(todayStr);
                else if (p.id === 'yesterday') pickSpecificDay(yesterdayStr);
                else setDatePreset(p.id as any);
              }}
              className={`px-3 py-1 rounded-xl font-bold border transition ${
                datePreset === p.id
                  ? 'erp-btn-primary text-white'
                  : 'liquid-glass-control text-[#1A2638] dark:text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-2 py-1 rounded-xl liquid-glass-control border text-xs"
              />
              <span>→</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-2 py-1 rounded-xl liquid-glass-control border text-xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* 2. MASTER SALES ON/OFF CONTROLS & OWNER PROFIT BLOCK (Cost/Profit toggles live cleanly in global Top Header — zero duplicates) */}
      <div className="p-3.5 liquid-glass-surface liquid-card-reveal liquid-stagger-1 rounded-2xl border flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-[#EEF4FC] dark:bg-[#1D4ED8]/35 border border-[#C6DBF5]/80 dark:border-[#C6DBF5]/30 flex items-center justify-center shrink-0">
            <Power className="w-4 h-4 text-[#1D4ED8] dark:text-[#C6DBF5]" />
          </span>
          <div>
            <span className="font-black text-[#1A2638] dark:text-white text-xs block">{t('Department Sales ON/OFF Controls')}</span>
            <span className="text-[11px] text-[#56657A] dark:text-slate-400">
              {canToggleSales && !isSupervisor
                ? t('Admin master controls — toggle POS billing per department')
                : t('Live billing operational state (Admin controlled)')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => handleToggleDepartment('global')}
            disabled={!canToggleSales || isSupervisor}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition ${
              erpStore.settings.globalSalesEnabled
                ? 'bg-emerald-50/90 dark:bg-emerald-950/60 border-emerald-300/80 dark:border-emerald-600/50 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-300/80 dark:border-rose-600/50 text-rose-700 dark:text-rose-300'
            } disabled:opacity-75`}
          >
            <span>{t('Global POS')}:</span>
            <span className="font-mono font-black">{erpStore.settings.globalSalesEnabled ? t('ON') : t('OFF')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleDepartment('mobile')}
            disabled={!canToggleSales || isSupervisor}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition ${
              erpStore.settings.mobileSalesEnabled
                ? 'liquid-glass-control text-[#1E3A5F] dark:text-[#EEF4FC]'
                : 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-300/80 dark:border-rose-600/50 text-rose-700 dark:text-rose-300'
            } disabled:opacity-75`}
          >
            <Smartphone className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" />
            <span>{t('Mobile')}: {erpStore.settings.mobileSalesEnabled ? t('ON') : t('OFF')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleDepartment('watch')}
            disabled={!canToggleSales || isSupervisor}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition ${
              erpStore.settings.watchSalesEnabled
                ? 'liquid-glass-control text-[#1E3A5F] dark:text-[#EEF4FC]'
                : 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-300/80 dark:border-rose-600/50 text-rose-700 dark:text-rose-300'
            } disabled:opacity-75`}
          >
            <Watch className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>{t('Watch')}: {erpStore.settings.watchSalesEnabled ? t('ON') : t('OFF')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleDepartment('service')}
            disabled={!canToggleSales || isSupervisor}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition ${
              erpStore.settings.serviceSalesEnabled
                ? 'liquid-glass-control text-[#1E3A5F] dark:text-[#EEF4FC]'
                : 'bg-rose-50/90 dark:bg-rose-950/70 border-rose-300/80 dark:border-rose-600/50 text-rose-700 dark:text-rose-300'
            } disabled:opacity-75`}
          >
            <Wrench className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-[#C6DBF5]" />
            <span>{t('Service')}: {erpStore.settings.serviceSalesEnabled ? t('ON') : t('OFF')}</span>
          </button>

          {isSuper && !isSupervisor && (
            <button
              type="button"
              onClick={handleToggleProfitPrivacy}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-bold transition ${
                erpStore.settings.hideProfitFromStaff
                  ? 'erp-btn-soft'
                  : 'liquid-glass-control text-[#1A2638] dark:text-slate-300'
              }`}
            >
              {erpStore.settings.hideProfitFromStaff ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{t('Staff Profit Block')}: {erpStore.settings.hideProfitFromStaff ? t('LOCKED') : t('OPEN')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 2B. AUTHORIZED BRANCH & STAFF QUICK FUNCTIONS GRID (Strictly shows ONLY modules granted by Super Admin; dynamic for all existing & future branches) */}
      {(() => {
        const allQuickTiles: {
          id: ModuleId;
          label: string;
          icon: React.ComponentType<{ className?: string }>;
          iconBg: string;
          iconColor: string;
        }[] = [
          { id: 'sales_billing', label: t('Sales & POS'), icon: CreditCard, iconBg: 'bg-rose-100/90 dark:bg-rose-950/60', iconColor: 'text-rose-700 dark:text-rose-300' },
          { id: 'mobile_accessories', label: t('Mobile & Spare Parts'), icon: Smartphone, iconBg: 'bg-sky-100/90 dark:bg-sky-950/60', iconColor: 'text-sky-700 dark:text-sky-300' },
          { id: 'watch_module', label: t('Watches'), icon: Watch, iconBg: 'bg-indigo-100/90 dark:bg-indigo-950/60', iconColor: 'text-indigo-700 dark:text-indigo-300' },
          { id: 'mobile_repairing', label: t('Mobile Repairing'), icon: Wrench, iconBg: 'bg-purple-100/90 dark:bg-purple-950/60', iconColor: 'text-purple-700 dark:text-purple-300' },
          { id: 'mobile_service', label: t('Warranty Paper'), icon: FileText, iconBg: 'bg-fuchsia-100/90 dark:bg-fuchsia-950/60', iconColor: 'text-fuchsia-700 dark:text-fuchsia-300' },
          { id: 'purchase_management', label: t('Purchase'), icon: Truck, iconBg: 'bg-cyan-100/90 dark:bg-cyan-950/60', iconColor: 'text-cyan-700 dark:text-cyan-300' },
          { id: 'inventory', label: t('Stock & Inventory'), icon: Layers, iconBg: 'bg-violet-100/90 dark:bg-violet-950/60', iconColor: 'text-violet-700 dark:text-violet-300' },
          { id: 'barcode_mgmt', label: t('Barcode'), icon: Barcode, iconBg: 'bg-pink-100/90 dark:bg-pink-950/60', iconColor: 'text-[#1D4ED8] dark:text-[#F4B6D0]' },
          { id: 'customers', label: t('Customers'), icon: Users, iconBg: 'bg-emerald-100/90 dark:bg-emerald-950/60', iconColor: 'text-emerald-700 dark:text-emerald-300' },
          { id: 'suppliers', label: t('Suppliers'), icon: Building2, iconBg: 'bg-blue-100/90 dark:bg-blue-950/60', iconColor: 'text-blue-700 dark:text-blue-300' },
          { id: 'customer_dues', label: t('Customer Dues'), icon: Coins, iconBg: 'bg-amber-100/90 dark:bg-amber-950/60', iconColor: 'text-amber-700 dark:text-amber-300' },
          { id: 'supplier_payments', label: t('Payment Vouchers'), icon: FileText, iconBg: 'bg-amber-100/90 dark:bg-amber-950/60', iconColor: 'text-amber-700 dark:text-amber-300' },
          { id: 'party_statement', label: t('Statement of Account'), icon: FileText, iconBg: 'bg-sky-100/90 dark:bg-sky-950/60', iconColor: 'text-sky-700 dark:text-sky-300' },
          { id: 'cashbook', label: t('Accounts & Cash'), icon: Wallet, iconBg: 'bg-teal-100/90 dark:bg-teal-950/60', iconColor: 'text-teal-700 dark:text-teal-300' },
          { id: 'daily_cash', label: t('Daily Cash Closing'), icon: Coins, iconBg: 'bg-emerald-100/90 dark:bg-emerald-950/60', iconColor: 'text-emerald-700 dark:text-emerald-300' },
          { id: 'expenses', label: t('Expenses'), icon: CreditCard, iconBg: 'bg-rose-100/90 dark:bg-rose-950/60', iconColor: 'text-rose-700 dark:text-rose-300' },
          { id: 'recharge_management', label: t('Recharge Management'), icon: Smartphone, iconBg: 'bg-cyan-100/90 dark:bg-cyan-950/60', iconColor: 'text-cyan-700 dark:text-cyan-300' },
          { id: 'reports', label: t('Reports'), icon: TrendingUp, iconBg: 'bg-orange-100/90 dark:bg-orange-950/60', iconColor: 'text-orange-700 dark:text-orange-300' },
          { id: 'stock_checking', label: t('Stock Checking'), icon: ClipboardCheck, iconBg: 'bg-indigo-100/90 dark:bg-indigo-950/60', iconColor: 'text-indigo-700 dark:text-indigo-300' },
          { id: 'driver_collection', label: t('Driver Cash Collection'), icon: Truck, iconBg: 'bg-amber-100/90 dark:bg-amber-950/60', iconColor: 'text-amber-700 dark:text-amber-300' },
          { id: 'warranty_collection', label: t('Warranty Collection'), icon: ShieldCheck, iconBg: 'bg-purple-100/90 dark:bg-purple-950/60', iconColor: 'text-purple-700 dark:text-purple-300' },
          { id: 'warranty_diary', label: t('Warranty Diary'), icon: ShieldCheck, iconBg: 'bg-cyan-100/90 dark:bg-cyan-950/60', iconColor: 'text-cyan-700 dark:text-cyan-300' },
          { id: 'shop_money_access', label: t('Shop Money Access'), icon: Shield, iconBg: 'bg-emerald-100/90 dark:bg-emerald-950/60', iconColor: 'text-emerald-700 dark:text-emerald-300' },
        ];
        const quickTiles = allQuickTiles.filter((tile) => canOpenModule(tile.id));

        if (quickTiles.length === 0) return null;
        return (
          <div className="p-4 sm:p-5 rounded-2xl liquid-glass-surface liquid-card-reveal liquid-stagger-1 border space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-black text-[#1A2638] dark:text-white tracking-tight">
                {t('Branch Quick Functions')} ({quickTiles.length})
              </h2>
              <span className="text-[10.5px] font-semibold text-[#56657A] dark:text-slate-400">
                {erpStore.getBranchName(erpStore.activeBranchId)}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2.5">
              {quickTiles.map((tile) => {
                const TileIcon = tile.icon;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => onNavigate(tile.id)}
                    className="p-3 rounded-xl liquid-glass-control border hover:border-[#1D4ED8]/50 hover:shadow-md text-start flex flex-col gap-1.5 transition liquid-glass-btn-press min-w-0"
                  >
                    <span className={`w-7 h-7 rounded-lg ${tile.iconBg} flex items-center justify-center shrink-0`}>
                      <TileIcon className={`w-3.5 h-3.5 ${tile.iconColor}`} />
                    </span>
                    <span className="text-[11.5px] font-bold text-[#1A2638] dark:text-slate-100 leading-snug break-words">
                      {tile.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 3. BRANCH CASH SUMMARY (Strict 1-8 Priority Hierarchy + Exact 2-Decimal ATM Net) */}
      <div className="p-4 sm:p-5 rounded-2xl liquid-glass-surface liquid-card-reveal liquid-stagger-2 border space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
            <h2 className="text-sm font-black text-[#1A2638] dark:text-white tracking-tight">
              {t('Daily Branch Cash Summary')}
            </h2>
          </div>
          {canOpenModule('daily_cash') && (
            <button
              type="button"
              onClick={() => onNavigate('daily_cash')}
              className="px-3 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/60 hover:bg-emerald-100 border border-emerald-300/80 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 font-bold text-[11px] liquid-glass-btn-press"
            >
              {t('Open Daily Cash Drawer')}
            </button>
          )}
        </div>

        {/* Row 1: Core Physical Cash & Drawer Summary (1-4) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            onClick={() => { if (canOpenModule('daily_cash')) onNavigate('daily_cash'); }}
            className={`p-3.5 rounded-2xl bg-gradient-to-br from-emerald-50/90 via-white/80 to-[#FBF6F1]/80 dark:from-emerald-950/70 dark:via-slate-900/75 dark:to-slate-900/80 border border-emerald-400/75 dark:border-emerald-500/55 shadow-sm liquid-glass-subcard min-w-0 ${canOpenModule('daily_cash') ? 'cursor-pointer' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-emerald-800 dark:text-emerald-300 uppercase font-black tracking-wider">
                1. {t('Total Daily Cash in Hand')}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[9px] font-black uppercase">
                {t('Drawer')}
              </span>
            </div>
            <div
              className={`text-xl xl:text-2xl font-black font-mono tabular-nums mt-1.5 break-words ltr-keep ${
                liveDrawer.expectedClosingCash < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {erpStore.formatMoney(liveDrawer.expectedClosingCash)}
            </div>
            <span className="text-[10.5px] text-emerald-800/80 dark:text-emerald-400/85 mt-1 block font-medium ltr-keep">
              {liveDrawer.openingCash > 0
                ? `${t('Counter Cash')}: ${erpStore.formatMoney(liveDrawer.totalCashNet)} + ${t('Opening')}: ${erpStore.formatMoney(liveDrawer.openingCash)}`
                : t('Counter Cash (Gross Cash - Return - Purchase - Expense)')}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl liquid-glass-subcard border min-w-0">
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-black tracking-wider block">
              2. {t('Total Cash Sales')}
            </span>
            <div className="text-xl font-black text-[#1E3A5F] dark:text-[#EEF4FC] font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(liveDrawer.cashSales)}
            </div>
            <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Net today cash sales')}</span>
          </div>

          <div className="p-3.5 rounded-2xl liquid-glass-subcard border min-w-0">
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-black tracking-wider block">
              3. {t('Total Cash Received')}
            </span>
            <div className="text-xl font-black text-[#1A2638] dark:text-white font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(liveDrawer.totalCashReceived)}
            </div>
            <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Sales + Customer Dues + Cashbook In')}</span>
          </div>

          <div
            onClick={() => { if (canOpenModule('expenses')) onNavigate('expenses'); }}
            className={`p-3.5 rounded-2xl liquid-glass-subcard border border-rose-300/75 dark:border-rose-900/55 min-w-0 ${canOpenModule('expenses') ? 'cursor-pointer' : ''}`}
          >
            <span className="text-[10.5px] text-rose-700 dark:text-rose-300 uppercase font-black tracking-wider block">
              4. {t('Total Daily Expenses')}
            </span>
            <div className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-1.5 break-words ltr-keep">
              {erpStore.formatMoney(liveDrawer.cashExpenses)}
            </div>
            <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Daily drawer & shop cash out')}</span>
          </div>
        </div>

        {/* Row 2: Secondary Payment & Payout Breakdown (5-8) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div
            onClick={() => { if (canOpenModule('daily_cash')) onNavigate('daily_cash'); }}
            className={`p-3 rounded-xl liquid-glass-subcard border min-w-0 ${canOpenModule('daily_cash') ? 'cursor-pointer' : ''}`}
          >
            <span className="text-[10px] text-[#1D4ED8] dark:text-[#C6DBF5] uppercase font-bold tracking-wider block">
              5. {t('ATM Payments (Net)')}
            </span>
            <div className="text-base font-black text-[#1D4ED8] dark:text-[#EEF4FC] font-mono tabular-nums mt-1 ltr-keep">
              {erpStore.formatMoney(liveDrawer.cardSalesNet)}
            </div>
            <span className="text-[10px] text-[#56657A] dark:text-slate-400 block mt-0.5 ltr-keep">
              {liveDrawer.cardTipsTotal > 0
                ? `${t('Tips')}: ${erpStore.formatMoney(liveDrawer.cardTipsTotal)} · ${t('After ATM charges')}`
                : t('After ATM charges')}
            </span>
          </div>

          <div className="p-3 rounded-xl liquid-glass-subcard border min-w-0">
            <span className="text-[10px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">
              6. {t('Card Sales')}
            </span>
            <div className="text-base font-black text-[#1A2638] dark:text-white font-mono tabular-nums mt-1 ltr-keep">
              {erpStore.formatMoney(liveDrawer.cardSalesTotal)}
            </div>
            <span className="text-[10px] text-[#56657A] dark:text-slate-400 block mt-0.5">
              {t('Gross Card Amount')}
            </span>
          </div>

          <div className="p-3 rounded-xl liquid-glass-subcard border min-w-0">
            <span className="text-[10px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">
              7. {t('Customer Change Payouts')}
            </span>
            <div className="text-base font-black text-amber-700 dark:text-amber-300 font-mono tabular-nums mt-1 ltr-keep">
              {erpStore.formatMoney(liveDrawer.cashChangeReturned)}
            </div>
          </div>

          <div className="p-3 rounded-xl liquid-glass-subcard border min-w-0">
            <span className="text-[10px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">
              8. {t('Other Payment Transactions')}
            </span>
            <div className="text-base font-black text-[#1A2638] dark:text-slate-200 font-mono tabular-nums mt-1 ltr-keep">
              {erpStore.formatMoney(liveDrawer.otherPaymentTransactions)}
            </div>
          </div>
        </div>
      </div>

      {/* 4. VISUAL ANALYTICS ROW: 7-DAY NET SALES TREND + PAYMENT & DEPARTMENT MIX */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 text-xs">
        {/* 7-Day Net Revenue Trend Bar Chart (Pure Lightweight SVG — 60fps GPU-friendly) */}
        <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl liquid-glass-surface border space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-[#EEF4FC] dark:bg-[#1D4ED8]/35 text-[#1D4ED8] dark:text-[#C6DBF5] flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-black text-[#1A2638] dark:text-white tracking-tight">
                  {t('7-Day Net Revenue Trend')}
                </h2>
                <p className="text-[10.5px] text-[#56657A] dark:text-slate-400">
                  {t('Daily branch-isolated net received sales (ATM Final Net)')}
                </p>
              </div>
            </div>
            {canOpenModule('reports') && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="px-2.5 py-1 rounded-lg erp-btn-soft text-[11px] font-bold liquid-glass-btn-press"
              >
                {t('Full Analytics')}
              </button>
            )}
          </div>

          <div className="grid grid-cols-7 gap-2 items-end h-36 pt-2" dir="ltr">
            {sevenDayTrend.map((pt) => {
              const barPct = pt.total > 0 ? Math.max(10, Math.round((pt.total / maxTrendVal) * 100)) : 4;
              const isSelectedDay = pt.ymd === dateTo;
              return (
                <button
                  key={pt.ymd}
                  type="button"
                  onClick={() => pickSpecificDay(pt.ymd)}
                  title={`${pt.ymd}: ${erpStore.formatMoney(pt.total)} (${pt.count})`}
                  className="flex flex-col items-center justify-end gap-1.5 h-full group focus:outline-none"
                >
                  <span className="text-[9.5px] font-mono font-bold text-[#56657A] dark:text-slate-400 group-hover:text-[#1D4ED8] dark:group-hover:text-[#C6DBF5] truncate max-w-full">
                    {pt.total > 0 ? Math.round(erpStore.convertFromBaseQar(pt.total)).toLocaleString('en-US') : '0'}
                  </span>
                  <div className="w-full flex-1 flex items-end justify-center px-0.5">
                    <div
                      className={`w-full max-w-[34px] rounded-t-xl transition-all duration-150 ${
                        isSelectedDay
                          ? 'bg-gradient-to-t from-[#1E3A5F] to-[#1D4ED8] shadow-sm'
                          : pt.total > 0
                          ? 'bg-gradient-to-t from-[#C6DBF5] to-[#1D4ED8]/75 dark:from-[#1D4ED8]/60 dark:to-[#C6DBF5]/85 group-hover:from-[#1D4ED8] group-hover:to-[#1E3A5F]'
                          : 'bg-[#C6DBF5]/35 dark:bg-slate-700/50'
                      }`}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                  <span className={`text-[10px] font-mono ${isSelectedDay ? 'font-black text-[#1D4ED8] dark:text-[#C6DBF5]' : 'text-[#56657A] dark:text-slate-400'}`}>
                    {pt.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Payment & Department Mix Breakdown */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl liquid-glass-surface border space-y-3.5 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-[#1A2638] dark:text-white tracking-tight">
              {t('Sales & Payment Mix')}
            </h2>
            <span className="text-[10.5px] font-mono text-[#56657A] dark:text-slate-400 ltr-keep">{periodDisplayLabel}</span>
          </div>

          <div className="space-y-2">
            {[
              { label: t('Mobile Daily Sales'), val: liveDrawer.mobileDailySales, color: 'from-blue-500 to-sky-500' },
              { label: t('Watch Daily Sales'), val: liveDrawer.watchDailySales, color: 'from-pink-400 to-pink-500' },
              { label: t('Service Daily Sales'), val: liveDrawer.serviceDailySales, color: 'from-cyan-500 to-emerald-500' },
            ].map((row) => {
              const pct = row.val > 0 ? Math.max(4, Math.round((row.val / deptMixTotal) * 100)) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#1A2638] dark:text-slate-200">{row.label}</span>
                    <span className="font-mono font-bold text-[#1E3A5F] dark:text-[#EEF4FC] tabular-nums ltr-keep">
                      {erpStore.formatMoney(row.val)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EEF4FC] dark:bg-slate-800/80 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${row.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2.5 border-t border-[#C6DBF5]/50 dark:border-slate-700/70 grid grid-cols-3 gap-2 text-[10.5px]">
            <div>
              <span className="text-[#56657A] dark:text-slate-400 block">{t('Cash Share')}</span>
              <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 ltr-keep">
                {Math.round((liveDrawer.cashSales / payMixTotal) * 100)}%
              </span>
            </div>
            <div>
              <span className="text-[#56657A] dark:text-slate-400 block">{t('ATM Net Share')}</span>
              <span className="font-mono font-black text-[#1D4ED8] dark:text-[#C6DBF5] ltr-keep">
                {Math.round((liveDrawer.cardSalesNet / payMixTotal) * 100)}%
              </span>
            </div>
            <div>
              <span className="text-[#56657A] dark:text-slate-400 block">{t('Recharge Profit')}</span>
              <span className="font-mono font-black text-[#1E3A5F] dark:text-[#EEF4FC] ltr-keep">
                {erpStore.formatMoney(liveDrawer.rechargeDailyProfit)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 5. CORE CONSOLIDATED FINANCIAL KPI GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-1 border min-w-0">
          <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Sales (Period)')}</span>
          <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1 break-words ltr-keep">
            {erpStore.formatMoney(todaySales)}
          </div>
          <span className="text-[10.5px] text-[#56657A] mt-1 block">
            {periodSalesCount} {t('posted invoices')}
          </span>
        </div>

        <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-2 border min-w-0">
          <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Purchases (Period)')}</span>
          <div className="text-xl font-black text-[#1E3A5F] dark:text-[#EEF4FC] font-mono tabular-nums mt-1 break-words ltr-keep">
            {isCostRevealed ? erpStore.formatMoney(todayPurchases) : MASKED_COST_TEXT}
          </div>
          <span className="text-[10.5px] text-[#56657A] mt-1 block">
            {periodPurchasesCount} {t('purchase bills')}
          </span>
        </div>

        {canSeeTotalSaleProfit ? (
          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-3 border border-emerald-300/80 dark:border-emerald-500/45 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] text-emerald-800 dark:text-emerald-300 uppercase font-bold tracking-wider block">{t('Total Sales Profit')}</span>
              <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
            <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1 break-words ltr-keep">
              {erpStore.formatMoney(netProfit)}
            </div>
            <span className="text-[10.5px] text-emerald-700/80 dark:text-emerald-500/80 block mt-1">{t('Owner Confidential')}</span>
          </div>
        ) : (
          <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-3 border min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Sales Profit')}</span>
              <Lock className="w-3.5 h-3.5 text-[#56657A] dark:text-slate-500 shrink-0" />
            </div>
            <div className="text-sm font-bold text-[#56657A] mt-2">
              {!isTotalSaleProfitVisible ? t('Hidden (Total Sale Profit OFF)') : t('Hidden (Profit Block Active)')}
            </div>
          </div>
        )}

        <div className="p-4 rounded-2xl liquid-glass-card liquid-card-reveal liquid-stagger-4 border min-w-0">
          <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Period Expenses & Cashbook')}</span>
          <div className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-1 break-words ltr-keep">
            {erpStore.formatMoney(totalExpenses)}
          </div>
          <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Net Cashbook')}: <span className="ltr-keep">{erpStore.formatMoney(cashBalance)}</span></span>
        </div>

        {(canOpenModule('customer_dues') || canOpenModule('customers')) && (
          <div
            onClick={() => onNavigate(canOpenModule('customer_dues') ? 'customer_dues' : 'customers')}
            className="p-4 rounded-2xl liquid-glass-card border cursor-pointer min-w-0"
          >
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Customer Dues')}</span>
            <div className="text-xl font-black text-amber-700 dark:text-amber-300 font-mono tabular-nums mt-1 break-words ltr-keep">
              {erpStore.formatMoney(customerDues)}
            </div>
          </div>
        )}

        {(canOpenModule('supplier_payments') || canOpenModule('suppliers')) && (
          <div
            onClick={() => onNavigate(canOpenModule('supplier_payments') ? 'supplier_payments' : 'suppliers')}
            className="p-4 rounded-2xl liquid-glass-card border cursor-pointer min-w-0"
          >
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Supplier Dues')}</span>
            <div className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums mt-1 break-words ltr-keep">
              {erpStore.formatMoney(supplierDues)}
            </div>
          </div>
        )}

        {canOpenModule('inventory') && (
          <div
            onClick={() => onNavigate('inventory')}
            className="p-4 rounded-2xl liquid-glass-card border cursor-pointer min-w-0"
          >
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 uppercase font-bold tracking-wider block">{t('Total Stock Value')}</span>
            <div className="text-xl font-black text-[#1D4ED8] dark:text-[#C6DBF5] font-mono tabular-nums mt-1 break-words ltr-keep">
              {erpStore.formatMoney(totalInventoryValue)}
            </div>
            <span className="text-[10.5px] text-[#56657A] dark:text-slate-400 block mt-1">
              {mobileInStock.length} {t('Mobiles')} · {watchStockCount} {t('Watches')} · {servicePartsCount} {t('Parts')} · {lowStockCount} {t('Low')}
            </span>
          </div>
        )}

        {canAccessWarranty && (
          <div
            onClick={() => onNavigate('warranty_collection')}
            className="p-4 rounded-2xl liquid-glass-card border cursor-pointer min-w-0"
          >
            <span className="text-[10.5px] text-[#1D4ED8] dark:text-[#C6DBF5] uppercase font-bold tracking-wider block">{t('Total Warranty Pending')}</span>
            <div className="text-xl font-black text-[#1E3A5F] dark:text-[#EEF4FC] font-mono tabular-nums mt-1">
              {warrantyPendingCount} {t('Items')}
            </div>
            <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Open Driver & Company transfers')}</span>
          </div>
        )}

        {canOpenModule('driver_collection') && (
          <>
            <div
              onClick={() => onNavigate('driver_collection')}
              className="p-4 rounded-2xl liquid-glass-card border border-amber-300/70 dark:border-amber-700/50 cursor-pointer min-w-0"
            >
              <span className="text-[10.5px] text-amber-800 dark:text-amber-300 uppercase font-bold tracking-wider block">{t('Total Driver Cash Pending')}</span>
              <div className="text-xl font-black text-amber-700 dark:text-amber-300 font-mono tabular-nums mt-1 ltr-keep">
                {erpStore.formatMoney(pendingDriverCash)}
              </div>
              <span className="text-[10.5px] text-[#56657A] mt-1 block">{pendingDriverCount} {t('pending submission(s)')}</span>
            </div>

            <div
              onClick={() => onNavigate('driver_collection')}
              className="p-4 rounded-2xl liquid-glass-card border border-emerald-300/70 dark:border-emerald-700/50 cursor-pointer min-w-0 sm:col-span-2 lg:col-span-3"
            >
              <span className="text-[10.5px] text-emerald-800 dark:text-emerald-300 uppercase font-bold tracking-wider block">{t('Total Supervisor Cash Received (Period)')}</span>
              <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1 ltr-keep">
                {erpStore.formatMoney(supervisorCashReceived)}
              </div>
              <span className="text-[10.5px] text-[#56657A] mt-1 block">{t('Physically verified & confirmed across authorized branches')}</span>
            </div>
          </>
        )}
      </div>

      {/* 6. TWO-MONTH COMPARISON & OPERATIONAL ALERTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 text-xs">
        <div className="lg:col-span-2 p-5 rounded-2xl liquid-glass-card border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {twoMonth.trend === 'up' ? (
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              )}
              <span className="font-black text-[#1A2638] dark:text-white text-sm">{t('Two-Month Sales Comparison')}</span>
            </div>
            <p className="text-[#56657A] dark:text-slate-400">
              {twoMonth.previousMonth}: <span className="font-mono font-bold text-[#1A2638] dark:text-slate-200 ltr-keep">{erpStore.formatMoney(twoMonth.previousTotal)}</span> {t('vs')} {twoMonth.currentMonth}: <span className="font-mono font-bold text-[#1D4ED8] dark:text-[#C6DBF5] ltr-keep">{erpStore.formatMoney(twoMonth.currentTotal)}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`px-3 py-1.5 rounded-xl font-mono font-black border ltr-keep ${
                twoMonth.difference >= 0
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/60 border-emerald-300/80 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50/90 dark:bg-rose-950/60 border-rose-300/80 dark:border-rose-500/40 text-rose-700 dark:text-rose-300'
              }`}
            >
              {twoMonth.difference >= 0 ? '+' : ''}
              {twoMonth.percentChange.toFixed(1)}% ({twoMonth.trend.toUpperCase()})
            </div>
            {canOpenModule('reports') && (
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="px-3 py-1.5 erp-btn-soft rounded-xl font-bold liquid-glass-btn-press"
              >
                {t('Full Analytics')}
              </button>
            )}
          </div>
        </div>

        <div className="p-5 rounded-2xl liquid-glass-card border flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between">
            <span className="font-black text-[#1A2638] dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              {t('Pending Shift & Driver Alerts')}
            </span>
          </div>
          <div className="flex items-center justify-between text-[#1A2638] dark:text-slate-300">
            <span className="flex items-center gap-1.5">
              <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              {t('Expected Drawer Cash')}:
            </span>
            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">{erpStore.formatMoney(liveDrawer.expectedClosingCash)}</span>
          </div>
          {(canOpenModule('daily_cash') || canOpenModule('driver_collection')) && (
            <div className="flex items-center justify-between pt-2 border-t border-[#C6DBF5]/50 dark:border-slate-700/60">
              {canOpenModule('daily_cash') && (
                <button
                  type="button"
                  onClick={() => onNavigate('daily_cash')}
                  className="text-[#1D4ED8] dark:text-[#C6DBF5] hover:underline font-bold"
                >
                  {pendingDailyClosingCount} {t('Open Drawer(s)')}
                </button>
              )}
              {canOpenModule('driver_collection') && (
                <button
                  type="button"
                  onClick={() => onNavigate('driver_collection')}
                  className="text-amber-700 dark:text-amber-300 hover:underline font-bold flex items-center gap-1"
                >
                  <Truck className="w-3.5 h-3.5" />
                  {pendingDriverCount} {t('Pending Driver(s)')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <UnifiedAddProductModal
        isOpen={showAddProductModal}
        onClose={() => setShowAddProductModal(false)}
        currentUser={currentUser}
        branchId={erpStore.openedBranchId || erpStore.activeBranchId}
        mode="dashboard"
      />
    </div>
  );
};
