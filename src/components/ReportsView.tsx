import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  TrendingUp,
  Lock,
  BarChart3,
  Search,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  GitBranch,
  Maximize2,
  Minimize2,
  Calendar,
  Printer,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser, Party } from '../types/erp';
import { canViewProfitAndCost, isAdminRole, isReadOnlySupervisor, isSuperAdmin } from '../services/security';
import {
  getQatarTodayYmd,
  getQatarYesterdayYmd,
  getQatarMonthKey,
  shiftYmdDate,
  shiftMonthKey,
  formatQatarDateTime,
  isDateInQatarRange,
  normalizeToQatarYmd,
} from '../utils/qatarDate';
import { useShopTodayYmd } from '../hooks/useShopToday';
import { isNoStockServiceCategory, normalizeCategoryScope, resolveLineItemCategory } from '../utils/categoryIsolation';
import { useLanguage } from '../i18n/LanguageContext';
import { DocumentActionBar } from './DocumentActionBar';
import { InvoiceModal } from './InvoiceModal';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { ReportPrintPreviewModal } from './ReportPrintPreviewModal';
import { formatProductDisplayName } from '../utils/productSpecFormat';
import { MASKED_COST_TEXT, useCostVisibility } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton, TotalSaleProfitToggleButton } from './CostVisibilityControls';
import {
  addMoney,
  computeSalesReturnPnlImpact,
  subMoney,
  sumOperatingExpenses,
} from '../utils/moneyMath';
import { useErpShortcutListener } from '../utils/keyboardShortcuts';

interface ReportsViewProps {
  currentUser: EmployeeUser;
  initialDepartment?: 'mobile' | 'watch' | 'service' | 'overall';
  initialReportKey?: string;
  onBack?: () => void;
}

type ReportKey =
  | 'sales_summary'
  | 'dept_sales'
  | 'branch_sales'
  | 'two_month_comparison'
  | 'no_stock_service'
  | 'item_wise_profit'
  | 'profit_summary'
  | 'party_monthly_statement'
  | 'customer_dues'
  | 'supplier_payables'
  | 'purchase_summary'
  | 'expense_summary'
  | 'cashbook_report'
  | 'daily_cash_closing'
  | 'driver_collection'
  | 'payment_vouchers'
  | 'supplier_credit_statement'
  | 'card_settlement_report'
  | 'stock_valuation'
  | 'low_stock'
  | 'damaged_stock'
  | 'inventory_aging'
  | 'fast_slow_moving'
  | 'stock_checking_shortage'
  | 'stock_excess_report'
  | 'sales_returns'
  | 'purchase_returns'
  | 'service_jobs'
  | 'pending_service'
  | 'tech_performance'
  | 'warranty_rma'
  | 'advance_loans'
  | 'salary_summary'
  | 'audit_logs'
  | 'login_history';

const REPORT_CATALOG: { group: string; items: { key: ReportKey; label: string; profitRestricted?: boolean; driverBlocked?: boolean }[] }[] = [
  {
    group: '1. Sales & Profit Reports',
    items: [
      { key: 'sales_summary', label: 'Sales Summary (All Invoices)' },
      { key: 'dept_sales', label: 'Department-Wise Sales' },
      { key: 'branch_sales', label: 'Branch-Wise Sales & Margin' },
      { key: 'two_month_comparison', label: 'Two-Month Sales Comparison' },
      { key: 'no_stock_service', label: 'No Stock Service Sales Report' },
      { key: 'item_wise_profit', label: 'Item-Wise Sale & Profit / Loss', profitRestricted: true },
      { key: 'profit_summary', label: 'Overall Business Profit & P&L', profitRestricted: true },
    ],
  },
  {
    group: '2. Financial, Cash & Ledger',
    items: [
      { key: 'party_monthly_statement', label: 'Party-Wise Monthly Statement' },
      { key: 'supplier_credit_statement', label: 'Supplier Party Credit Statement (MaxTrade)', driverBlocked: true },
      { key: 'customer_dues', label: 'Customer Dues & Receivables' },
      { key: 'supplier_payables', label: 'Supplier Payables', driverBlocked: true },
      { key: 'card_settlement_report', label: 'Card Payment Deductions & Net Settlement' },
      { key: 'purchase_summary', label: 'Purchase Summary' },
      { key: 'expense_summary', label: 'Expense Category Summary' },
      { key: 'cashbook_report', label: 'Cash Book Report' },
      { key: 'daily_cash_closing', label: 'Daily Cash Closing Report' },
      { key: 'driver_collection', label: 'Driver Collection Report' },
      { key: 'payment_vouchers', label: 'Supplier Payment Vouchers (PV)' },
    ],
  },
  {
    group: '3. Inventory & Returns',
    items: [
      { key: 'stock_valuation', label: 'Stock Valuation Report' },
      { key: 'low_stock', label: 'Low Stock Alert Report' },
      { key: 'damaged_stock', label: 'Damaged Stock & Write-Offs' },
      { key: 'inventory_aging', label: 'Inventory Aging (Days in Stock)' },
      { key: 'fast_slow_moving', label: 'Fast / Slow Moving Products' },
      { key: 'stock_checking_shortage', label: 'Stock Checking & Shortage Bills' },
      { key: 'stock_excess_report', label: 'Stock Excess Report' },
      { key: 'sales_returns', label: 'Sales Returns Report' },
      { key: 'purchase_returns', label: 'Purchase Returns Report' },
    ],
  },
  {
    group: '4. Service & Warranty',
    items: [
      { key: 'service_jobs', label: 'Service Job Summary' },
      { key: 'pending_service', label: 'Pending Repair Jobs' },
      { key: 'tech_performance', label: 'Technician Performance' },
      { key: 'warranty_rma', label: 'Warranty / RMA Tracking Report' },
    ],
  },
  {
    group: '5. HR, Payroll & Audit',
    items: [
      { key: 'advance_loans', label: 'Staff Advance & Loans' },
      { key: 'salary_summary', label: 'Monthly Salary Payroll Summary' },
      { key: 'audit_logs', label: 'Security & Correction Audit Logs', profitRestricted: true },
      { key: 'login_history', label: 'Login Verification History', profitRestricted: true },
    ],
  },
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  currentUser,
  initialDepartment = 'mobile',
  initialReportKey,
  onBack,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const [, setLiveTick] = useState(0);
  useEffect(() => {
    const unsub = erpStore.subscribe(() => setLiveTick((v) => v + 1));
    return () => unsub();
  }, []);

  const storeVer = erpStore.storeVersion;
  const { isCostRevealed, isTotalSaleProfitVisible } = useCostVisibility();
  const isDriver = currentUser.role === 'driver';
  const isSuper = isSuperAdmin(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const canViewProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canViewTotalSaleProfit = canViewProfit && isTotalSaleProfitVisible;
  const canViewCost = isCostRevealed;
  const isSupervisor = isReadOnlySupervisor(currentUser.role);
  const supPerms = currentUser.supervisorPermissions;

  const authorizedBranches = useMemo(
    () => erpStore.getAuthorizedBranches(currentUser),
    [storeVer, erpStore.branches, currentUser]
  );

  const canViewAllBranches = isAdmin;
  const canSelectBranch = isAdmin;

  const defaultBranchId = canSelectBranch
    ? erpStore.activeBranchId || 'ALL'
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);

  const defaultReport: ReportKey = (initialReportKey as ReportKey) || 'sales_summary';

  const liveTodayYmd = useShopTodayYmd();
  const prevReportTodayRef = useRef(liveTodayYmd);
  const [activeReport, setActiveReport] = useState<ReportKey>(defaultReport);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(defaultBranchId);
  const [dateMode, setDateMode] = useState<'single' | 'range'>('single');
  const [dateFrom, setDateFrom] = useState<string>(liveTodayYmd);
  const [dateTo, setDateTo] = useState<string>(liveTodayYmd);
  const [deptFilter, setDeptFilter] = useState<'all' | 'mobile' | 'watch' | 'general_accessories' | 'repairing'>('all');
  const [search, setSearch] = useState('');
  const [isFullScreen, setIsFullScreen] = useState<boolean>(true);
  const [printInvoiceId, setPrintInvoiceId] = useState<string | null>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState<boolean>(false);

  // Auto-roll over live Today report view when a new shop calendar day starts
  useEffect(() => {
    const prev = prevReportTodayRef.current;
    if (prev !== liveTodayYmd) {
      prevReportTodayRef.current = liveTodayYmd;
      if (dateMode === 'single' && dateFrom === prev) {
        setDateFrom(liveTodayYmd);
        setDateTo(liveTodayYmd);
      }
    }
  }, [liveTodayYmd, dateMode, dateFrom]);

  // Sync activeReport when parent route switches between Reports & Item-Wise Sale
  useEffect(() => {
    if (initialReportKey) {
      setActiveReport(initialReportKey as ReportKey);
    }
  }, [initialReportKey]);

  // Sync branch selector immediately whenever global activeBranchId or user authorization changes
  useEffect(() => {
    if (!canSelectBranch) {
      const ownBr = erpStore.getDefaultBranchId(currentUser.branchId || erpStore.activeBranchId);
      if (selectedBranchId !== ownBr) setSelectedBranchId(ownBr);
      return;
    }
    const nextBr = erpStore.activeBranchId || 'ALL';
    setSelectedBranchId(nextBr);
  }, [erpStore.activeBranchId, canSelectBranch, currentUser.branchId]);

  // Ensure selectedBranchId always remains within authorized branches
  useEffect(() => {
    if (selectedBranchId === 'ALL') {
      if (!canViewAllBranches && authorizedBranches.length > 0) {
        setSelectedBranchId(authorizedBranches[0].id);
      }
      return;
    }
    if (
      authorizedBranches.length > 0 &&
      !authorizedBranches.some((b) => erpStore.isSameBranch(b.id, selectedBranchId))
    ) {
      setSelectedBranchId(canViewAllBranches ? 'ALL' : authorizedBranches[0].id);
    }
  }, [authorizedBranches, canViewAllBranches, selectedBranchId]);

  // Exit bill print modal first, exit full screen on Escape, or print current report on F8
  const reportPrintActionRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (printInvoiceId) {
          setPrintInvoiceId(null);
        } else if (isFullScreen) {
          setIsFullScreen(false);
        }
      } else if (e.key === 'F8') {
        if (printInvoiceId) {
          // Let InvoiceModal handle F8 print when bill preview modal is open
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        reportPrintActionRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullScreen, printInvoiceId]);

  // Live lookup of full original SalesInvoice strictly scoped to the authorized branch filter
  const printInvoiceRecord = useMemo(() => {
    if (!printInvoiceId) return null;
    const found = erpStore.sales.find((s) => s.id === printInvoiceId) || null;
    if (!found) return null;
    return erpStore.isSameBranch(found.branchId, selectedBranchId) ? found : null;
  }, [storeVer, erpStore.sales, printInvoiceId, selectedBranchId]);

  const activeParties = useMemo(() => {
    const map = new Map<string, Party>();
    erpStore.getBranchCustomers(selectedBranchId).forEach((p) => map.set(p.id, p));
    erpStore.getBranchSuppliers(selectedBranchId).forEach((p) => map.set(p.id, p));
    erpStore.filterByBranch(erpStore.parties, selectedBranchId).forEach((p) => map.set(p.id, p));
    return Array.from(map.values());
  }, [storeVer, erpStore.parties, selectedBranchId]);

  const branchSuppliers = useMemo(
    () => erpStore.getBranchSuppliers(selectedBranchId),
    [storeVer, erpStore.parties, selectedBranchId]
  );

  const [selectedPartyId, setSelectedPartyId] = useState<string>(activeParties[0]?.id || '');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(branchSuppliers[0]?.id || '');
  const [selectedMonth, setSelectedMonth] = useState<string>(getQatarMonthKey());

  useEffect(() => {
    if (activeParties.length > 0 && !activeParties.some((p) => p.id === selectedPartyId)) {
      setSelectedPartyId(activeParties[0].id);
    }
  }, [activeParties, selectedPartyId]);

  useEffect(() => {
    if (branchSuppliers.length > 0 && !branchSuppliers.some((s) => s.id === selectedSupplierId)) {
      setSelectedSupplierId(branchSuppliers[0].id);
    }
  }, [branchSuppliers, selectedSupplierId]);

  // Fast O(1) product lookup for Item Code, RAM/GB, and fallback Cost
  const productMetaById = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; ram: string; storage: string; storageRam: string; purchasePrice: number }
    >();
    erpStore.mobilePhones.forEach((m) => {
      map.set(m.id, {
        code: m.productCode || m.barcode || m.imei1 || '',
        name: m.nameEn || `${m.brand} ${m.model}`.trim(),
        ram: m.ram || '',
        storage: m.storage || '',
        storageRam: m.storageRam || '',
        purchasePrice: Number(m.purchasePrice || 0),
      });
    });
    erpStore.watches.forEach((w) => {
      map.set(w.id, {
        code: w.itemCode || w.barcode || '',
        name: w.nameEn || `${w.brand} ${w.model}`.trim(),
        ram: '',
        storage: '',
        storageRam: '',
        purchasePrice: Number(w.purchasePrice || 0),
      });
    });
    erpStore.accessories.forEach((a) => {
      map.set(a.id, {
        code: a.itemCode || a.sku || a.barcode || '',
        name: a.nameEn || '',
        ram: a.ram || '',
        storage: a.storage || '',
        storageRam: '',
        purchasePrice: Number(a.purchasePrice || 0),
      });
    });
    erpStore.noStockServices.forEach((ns) => {
      map.set(ns.id, {
        code: ns.serviceCode || '',
        name: ns.serviceName || '',
        ram: '',
        storage: '',
        storageRam: '',
        purchasePrice: 0,
      });
    });
    return map;
  }, [storeVer, erpStore.mobilePhones, erpStore.watches, erpStore.accessories, erpStore.noStockServices]);

  // Normalized active date bounds (handles Single Date vs Range cleanly with zero stuck dates)
  const effectiveDateFrom = dateMode === 'single' ? dateFrom : dateFrom;
  const effectiveDateTo = dateMode === 'single' ? dateFrom : dateTo;

  const dateInRange = (d?: unknown, fallbackTs?: unknown) =>
    isDateInQatarRange(d, effectiveDateFrom || undefined, effectiveDateTo || undefined, fallbackTs);

  const todayYmd = liveTodayYmd;
  const yesterdayYmd = shiftYmdDate(liveTodayYmd, -1);

  const getMonthBounds = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      from: `${ym}-01`,
      to: `${ym}-${String(lastDay).padStart(2, '0')}`,
    };
  };
  const currentMonthKey = getQatarMonthKey();
  const previousMonthKey = shiftMonthKey(currentMonthKey, -1);
  const currentMonthBounds = getMonthBounds(currentMonthKey);
  const previousMonthBounds = getMonthBounds(previousMonthKey);

  const handleQuickCurrentMonth = () => {
    setDateMode('range');
    setDateFrom(currentMonthBounds.from);
    setDateTo(currentMonthBounds.to);
  };

  const handleQuickPreviousMonth = () => {
    setDateMode('range');
    setDateFrom(previousMonthBounds.from);
    setDateTo(previousMonthBounds.to);
  };

  const handleSelectSingleDate = (val: string) => {
    setDateMode('single');
    setDateFrom(val);
    setDateTo(val);
  };

  const handleSelectRangeFrom = (val: string) => {
    setDateMode('range');
    setDateFrom(val);
    if (val && dateTo && val > dateTo) {
      setDateTo(val);
    }
  };

  const handleSelectRangeTo = (val: string) => {
    setDateMode('range');
    setDateTo(val);
    if (val && dateFrom && val < dateFrom) {
      setDateFrom(val);
    }
  };

  const handleQuickToday = () => {
    const today = getQatarTodayYmd();
    setDateMode('single');
    setDateFrom(today);
    setDateTo(today);
  };

  const handleQuickYesterday = () => {
    const yest = getQatarYesterdayYmd();
    setDateMode('single');
    setDateFrom(yest);
    setDateTo(yest);
  };

  const handleClearDates = () => {
    setDateFrom('');
    setDateTo('');
  };

  const handleShiftDay = (delta: number) => {
    if (dateMode === 'single') {
      const base = dateFrom || getQatarTodayYmd();
      const next = shiftYmdDate(base, delta);
      setDateFrom(next);
      setDateTo(next);
    } else {
      const baseFrom = dateFrom || dateTo || getQatarTodayYmd();
      const baseTo = dateTo || dateFrom || getQatarTodayYmd();
      setDateFrom(shiftYmdDate(baseFrom, delta));
      setDateTo(shiftYmdDate(baseTo, delta));
    }
  };

  const normalizedCatScope = normalizeCategoryScope(deptFilter);

  // All posted sales in selected branch & date range (used for accurate line-item Item-Wise Sale + summary metrics)
  const branchDateSales = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.sales, selectedBranchId)
        .filter((s) => s.status === 'posted' && dateInRange(s.saleDate, s.createdAt))
        .slice()
        .sort((a, b) => String(b.createdAt || b.saleDate || '').localeCompare(String(a.createdAt || a.saleDate || ''))),
    [storeVer, erpStore.sales, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const catalogLookup = useMemo(
    () => erpStore.buildCategoryCatalogLookup(),
    [storeVer, erpStore.mobilePhones, erpStore.watches, erpStore.accessories, erpStore.noStockServices, erpStore.settings.accessorySubCategories]
  );

  // Category-isolated invoices (includes unified invoices containing matching line items for reports)
  const sales = useMemo(() => {
    if (normalizedCatScope === 'all') return branchDateSales;
    return branchDateSales.filter((s) => {
      const items = Array.isArray(s.items) ? s.items : [];
      if (items.length > 0) {
        return items.some((it) => resolveLineItemCategory(it, s.type, catalogLookup) === normalizedCatScope);
      }
      return erpStore.getSalesByCategory(normalizedCatScope, selectedBranchId).some((m) => m.id === s.id);
    });
  }, [branchDateSales, normalizedCatScope, selectedBranchId, catalogLookup]);

  const purchases = useMemo(
    () =>
      erpStore
        .getPurchasesByCategory(deptFilter, selectedBranchId)
        .filter((p) => p.status === 'posted' && dateInRange(p.purchaseDate, p.createdAt)),
    [storeVer, erpStore.purchases, deptFilter, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const cashbook = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.cashbook, selectedBranchId)
        .filter((c) => dateInRange(c.date, c.createdAt)),
    [storeVer, erpStore.cashbook, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const serviceJobs = useMemo(
    () =>
      erpStore
        .getServiceJobsByCategory(deptFilter, selectedBranchId)
        .filter((j) => dateInRange(j.serviceDate, j.createdAt)),
    [storeVer, erpStore.serviceJobs, deptFilter, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const warranties = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.warrantyTickets, selectedBranchId)
        .filter((w) => dateInRange(w.sentDate, w.createdAt)),
    [storeVer, erpStore.warrantyTickets, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const salesReturns = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.salesReturns, selectedBranchId)
        .filter((r) => dateInRange(r.returnDate, r.createdAt)),
    [storeVer, erpStore.salesReturns, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const purchaseReturns = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.purchaseReturns, selectedBranchId)
        .filter((r) => dateInRange(r.returnDate, r.createdAt)),
    [storeVer, erpStore.purchaseReturns, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const dailyCash = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.dailyCashRecords, selectedBranchId)
        .filter((r) => dateInRange(r.date, r.openedAt)),
    [storeVer, erpStore.dailyCashRecords, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const driverCols = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.driverCollections, selectedBranchId)
        .filter((d) => dateInRange(d.collectionDate, d.createdAt)),
    [storeVer, erpStore.driverCollections, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const pvs = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.paymentVouchers, selectedBranchId)
        .filter((v) => !v.isDeleted && dateInRange(v.date, v.createdAt)),
    [storeVer, erpStore.paymentVouchers, selectedBranchId, effectiveDateFrom, effectiveDateTo]
  );

  const twoMonth = useMemo(
    () => erpStore.getTwoMonthComparison(selectedBranchId),
    [storeVer, erpStore.sales, selectedBranchId]
  );

  const twoMonthProfits = useMemo(() => {
    const scopedSales = erpStore.sales.filter(
      (s) =>
        !s.isDeleted &&
        s.status === 'posted' &&
        (selectedBranchId === 'ALL' || erpStore.isSameBranch(s.branchId, selectedBranchId))
    );
    const currProfit = scopedSales
      .filter((s) => (s.saleDate || '').startsWith(twoMonth.currentMonth))
      .reduce((sum, s) => sum + erpStore.getSaleNetProfit(s), 0);
    const prevProfit = scopedSales
      .filter((s) => (s.saleDate || '').startsWith(twoMonth.previousMonth))
      .reduce((sum, s) => sum + erpStore.getSaleNetProfit(s), 0);
    return {
      currentProfit: Number(currProfit.toFixed(2)),
      previousProfit: Number(prevProfit.toFixed(2)),
    };
  }, [storeVer, erpStore.sales, selectedBranchId, twoMonth.currentMonth, twoMonth.previousMonth]);

  // Line-level sold items for Item-Wise Sale (strictly category-isolated per line item, accurate Cost/Sale/Profit-Loss)
  interface SoldLineRecord {
    invoiceId: string;
    invoiceNumber: string;
    branchName: string;
    itemCode: string;
    itemNameSpec: string;
    qty: number;
    cost: number;
    sale: number;
    cardDeduction: number;
    paymentLabel: string;
    atmGross: number;
    profitLoss: number;
    searchBlob: string;
  }

  const itemWiseLines = useMemo<SoldLineRecord[]>(() => {
    const list: SoldLineRecord[] = [];
    branchDateSales.forEach((s) => {
      const items = Array.isArray(s.items) ? s.items : [];
      if (items.length === 0) return;

      const rawItemsSum = items.reduce((sum, it) => {
        const q = Math.max(0, Number(it.quantity ?? 1));
        const rawAmt = typeof it.total === 'number' ? it.total : (Number(it.unitPrice || 0) * q - Number(it.discount || 0));
        return sum + Math.max(0, rawAmt);
      }, 0);
      const invDiscount = Math.max(0, Number(s.discount || 0));
      const saleCardDeduction = erpStore.getSaleCardDeduction(s);
      const branchName = s.branchName?.trim() || erpStore.getBranchName(s.branchId);
      const pmRaw = String(s.paymentMethod || 'cash').toLowerCase();
      const isCardLike = pmRaw === 'card' || pmRaw === 'atm' || pmRaw === 'split' || saleCardDeduction > 0;
      const paymentLabel =
        pmRaw === 'card' || pmRaw === 'atm'
          ? 'CARD (ATM)'
          : pmRaw === 'split'
          ? 'SPLIT (CASH+ATM)'
          : pmRaw === 'credit'
          ? 'CREDIT'
          : 'CASH';

      items.forEach((item) => {
        const lineCat = resolveLineItemCategory(item, s.type, catalogLookup);
        if (normalizedCatScope !== 'all' && lineCat !== normalizedCatScope) return;

        const qty = Math.max(0, Number(item.quantity ?? 1));
        const meta = productMetaById.get(item.itemId);
        const itemCode = (item.productCode || meta?.code || item.barcode || item.imei1 || '-').trim();

        const baseName = (item.nameEn || meta?.name || '-').trim();
        const ram = (item.ram || meta?.ram || '').trim();
        const storage = (item.storage || meta?.storage || '').trim();
        let itemNameSpec = formatProductDisplayName(baseName, ram, storage, meta?.storageRam);
        if (qty > 1) {
          itemNameSpec = `${itemNameSpec} ×${qty}`;
        }

        const unitCost =
          typeof item.purchaseCost === 'number' && item.purchaseCost > 0
            ? item.purchaseCost
            : typeof item.newCost === 'number' && item.newCost > 0
            ? item.newCost
            : typeof item.unitCost === 'number' && item.unitCost > 0
            ? item.unitCost
            : item.isNoStockService
            ? 0
            : meta?.purchasePrice || 0;

        const cost = Number((unitCost * qty).toFixed(2));
        const rawLineSale =
          typeof item.total === 'number'
            ? item.total
            : Number(item.unitPrice || 0) * qty - Number(item.discount || 0);
        const netLineSale =
          invDiscount > 0 && rawItemsSum > 0
            ? Math.max(0, rawLineSale - (rawLineSale / rawItemsSum) * invDiscount)
            : Math.max(0, rawLineSale);
        const sale = Number(netLineSale.toFixed(2));
        const itemCardDeduction =
          saleCardDeduction > 0 && rawItemsSum > 0
            ? Number(((Math.max(0, rawLineSale) / rawItemsSum) * saleCardDeduction).toFixed(2))
            : 0;
        const profitLoss = Number((sale - itemCardDeduction - cost).toFixed(2));

        const searchBlob = [
          itemCode,
          itemNameSpec,
          item.imei1 || '',
          item.barcode || '',
          s.invoiceNumber || '',
          s.saleDate || '',
          s.customerName || '',
          branchName,
          lineCat,
        ]
          .join(' ')
          .toLowerCase();

        list.push({
          invoiceId: s.id,
          invoiceNumber: (s.invoiceNumber || s.id || '-').trim(),
          branchName,
          itemCode,
          itemNameSpec,
          qty,
          cost,
          sale,
          cardDeduction: itemCardDeduction,
          paymentLabel,
          atmGross: isCardLike ? sale : 0,
          profitLoss,
          searchBlob: `${searchBlob} ${paymentLabel.toLowerCase()}`,
        });
      });
    });
    return list;
  }, [branchDateSales, normalizedCatScope, productMetaById, catalogLookup]);

  // Build tabular dataset per report so Print & CSV Export work universally for every report!
  const buildReportData = (): {
    title: string;
    columns: string[];
    rows: (string | number)[][];
    rowSearchBlobs?: string[];
    rowMetrics?: { qty: number; cost: number; sale: number; cardDeduction?: number }[];
    rowInvoiceIds?: (string | null)[];
    restricted?: boolean;
    isItemWise?: boolean;
    showItemWiseBranchCol?: boolean;
  } => {
    const selectedMeta = REPORT_CATALOG.flatMap((g) => g.items).find((i) => i.key === activeReport);
    if ((selectedMeta?.profitRestricted && !canViewProfit) || (selectedMeta?.driverBlocked && isDriver)) {
      return { title: t(selectedMeta.label), columns: [], rows: [], restricted: true };
    }

    switch (activeReport) {
      case 'sales_summary':
        return {
          title: t('Sales Summary Report'),
          columns: ['Invoice #', 'Date', 'Branch', 'Dept', 'Customer', 'Method', 'Total (QAR)', 'Paid (QAR)', 'Due (QAR)'].map((c) => t(c)),
          rows: sales.map((s) => {
            const effectiveTotal = erpStore.getSaleNetRevenue(s);
            const effectivePaid =
              s.paymentMethod === 'card'
                ? erpStore.getSaleCardNetAmount(s)
                : s.paymentMethod === 'split'
                ? Math.max(0, Number((Number(s.paidAmount || 0) - erpStore.getSaleCardDeduction(s)).toFixed(2)))
                : s.paidAmount;
            return [s.invoiceNumber, normalizeToQatarYmd(s.saleDate) || s.saleDate, s.branchName?.trim() || erpStore.getBranchName(s.branchId), s.type === 'accessory' ? 'SERVICE PART' : s.type.toUpperCase(), s.customerName, s.paymentMethod, effectiveTotal.toFixed(2), effectivePaid.toFixed(2), s.balance.toFixed(2)];
          }),
          rowMetrics: sales.map((s) => {
            const allItems = Array.isArray(s.items) ? s.items : [];
            const rawAllSum = allItems.reduce((sum, it) => {
              const q = Math.max(0, Number(it.quantity ?? 1));
              const rawAmt = typeof it.total === 'number' ? it.total : (Number(it.unitPrice || 0) * q - Number(it.discount || 0));
              return sum + Math.max(0, rawAmt);
            }, 0);
            const invDiscount = Math.max(0, Number(s.discount || 0));
            const matchingItems = allItems.filter(
              (it) => normalizedCatScope === 'all' || resolveLineItemCategory(it, s.type, catalogLookup) === normalizedCatScope
            );
            const qty = matchingItems.reduce((sum, it) => sum + Math.max(0, Number(it.quantity ?? 1)), 0);
            const cost = matchingItems.reduce((sum, it) => {
              const q = Math.max(0, Number(it.quantity ?? 1));
              const meta = productMetaById.get(it.itemId);
              const uc =
                typeof it.purchaseCost === 'number' && it.purchaseCost > 0
                  ? it.purchaseCost
                  : typeof it.newCost === 'number' && it.newCost > 0
                  ? it.newCost
                  : typeof it.unitCost === 'number' && it.unitCost > 0
                  ? it.unitCost
                  : it.isNoStockService
                  ? 0
                  : meta?.purchasePrice || 0;
              return sum + uc * q;
            }, 0);
            const sale = matchingItems.reduce((sum, it) => {
              const q = Math.max(0, Number(it.quantity ?? 1));
              const rawLine = typeof it.total === 'number' ? it.total : (Number(it.unitPrice || 0) * q - Number(it.discount || 0));
              const netLine = invDiscount > 0 && rawAllSum > 0 ? Math.max(0, rawLine - (rawLine / rawAllSum) * invDiscount) : Math.max(0, rawLine);
              return sum + netLine;
            }, 0);
            const rawMatchSum = matchingItems.reduce((sum, it) => {
              const q = Math.max(0, Number(it.quantity ?? 1));
              const rawLine = typeof it.total === 'number' ? it.total : (Number(it.unitPrice || 0) * q - Number(it.discount || 0));
              return sum + Math.max(0, rawLine);
            }, 0);
            const saleCardDed = erpStore.getSaleCardDeduction(s);
            const cardDeduction =
              saleCardDed > 0 && rawAllSum > 0
                ? Number(((rawMatchSum / rawAllSum) * saleCardDed).toFixed(2))
                : 0;
            return { qty, cost: Number(cost.toFixed(2)), sale: Number(sale.toFixed(2)), cardDeduction };
          }),
        };

      case 'dept_sales': {
        const depts = [
          { id: 'mobile', label: 'MOBILE' },
          { id: 'watch', label: 'WATCH' },
          { id: 'general_accessories', label: 'GENERAL ACCESSORIES' },
          { id: 'repairing', label: 'MOBILE REPAIRING' },
        ] as const;
        const activeDepts = depts.filter(
          (d) => normalizedCatScope === 'all' || normalizedCatScope === d.id
        );
        const deptRows = activeDepts.map((d) => {
            let invCount = 0;
            let deptSales = 0;
            let deptDiscount = 0;
            let deptPaid = 0;
            let deptDue = 0;
            branchDateSales.forEach((s) => {
              const items = Array.isArray(s.items) ? s.items : [];
              if (items.length > 0) {
                const deptItems = items.filter((it) => resolveLineItemCategory(it, s.type, catalogLookup) === d.id);
                if (deptItems.length === 0) return;
                invCount += 1;
                const rawAllSum = items.reduce((sum, it) => {
                  const q = Math.max(0, Number(it.quantity ?? 1));
                  const rawLine =
                    typeof it.total === 'number'
                      ? it.total
                      : Number(it.unitPrice || 0) * q - Number(it.discount || 0);
                  return sum + Math.max(0, rawLine);
                }, 0);
                const rawDeptSum = deptItems.reduce((sum, it) => {
                  const q = Math.max(0, Number(it.quantity ?? 1));
                  const rawLine =
                    typeof it.total === 'number'
                      ? it.total
                      : Number(it.unitPrice || 0) * q - Number(it.discount || 0);
                  return sum + Math.max(0, rawLine);
                }, 0);
                const share = rawAllSum > 0 ? rawDeptSum / rawAllSum : 0;
                const invDiscount = Math.max(0, Number(s.discount || 0));
                const lineDiscs = deptItems.reduce((sum, it) => sum + Math.max(0, Number(it.discount || 0)), 0);
                const saleNetRev = erpStore.getSaleNetRevenue(s);
                deptSales += saleNetRev * share;
                deptDiscount += lineDiscs + invDiscount * share;
                deptPaid += saleNetRev * share;
                deptDue += Number(s.balance || 0) * share;
              } else if (erpStore.getSalesByCategory(d.id, selectedBranchId).some((m) => m.id === s.id)) {
                invCount += 1;
                const saleNetRev = erpStore.getSaleNetRevenue(s);
                deptSales += saleNetRev;
                deptDiscount += Number(s.discount || 0);
                deptPaid += saleNetRev;
                deptDue += Number(s.balance || 0);
              }
            });
            return [
              d.label,
              invCount,
              deptSales.toFixed(2),
              deptDiscount.toFixed(2),
              deptPaid.toFixed(2),
              deptDue.toFixed(2),
            ];
          });
        const closedRecharges = cashbook.filter(
          (c) => !c.isDeleted && (c.category === 'recharge_daily_profit' || c.category === 'recharge_monthly_closing')
        );
        if (normalizedCatScope === 'all' && closedRecharges.length > 0) {
          const rechSalesTotal = closedRecharges.reduce((s, c) => s + Number(c.rechargeSalesTotal ?? 0), 0);
          const rechProfitTotal = closedRecharges.reduce((s, c) => s + Number(c.rechargeProfitTotal ?? c.amount ?? 0), 0);
          deptRows.push([
            'RECHARGE SALES / PROFIT',
            closedRecharges.length,
            rechSalesTotal.toFixed(2),
            '0.00',
            rechProfitTotal.toFixed(2),
            '0.00',
          ]);
        }
        return {
          title: 'Department-Wise Sales Breakdown',
          columns: ['Department', 'Invoices Count', 'Total Sales (QAR)', 'Discounts (QAR)', 'Collected / Profit (QAR)', 'Credit Due (QAR)'],
          rows: deptRows,
        };
      }

      case 'branch_sales': {
        const scopedBranches = authorizedBranches.filter(
          (b) => selectedBranchId === 'ALL' || erpStore.isSameBranch(b.id, selectedBranchId)
        );
        return {
          title:
            selectedBranchId === 'ALL'
              ? 'Branch-Wise Consolidated Sales Report'
              : `Branch Sales Report — ${erpStore.getBranchName(selectedBranchId)}`,
          columns: ['Branch Code', 'Branch Name', 'Invoices', 'Total Sales (QAR)', 'Expenses (QAR)', canViewProfit ? 'Est. Gross Profit (QAR)' : 'Status'],
          rows: scopedBranches.map((b) => {
            const bSales = erpStore.sales.filter(
              (s) => !s.isDeleted && erpStore.isSameBranch(s.branchId, b.id) && s.status === 'posted' && dateInRange(s.saleDate, s.createdAt)
            );
            const rev = bSales.reduce((s, x) => s + erpStore.getSaleNetRevenue(x), 0);
            const branchNetProfit = bSales.reduce((acc, x) => acc + erpStore.getSaleNetProfit(x), 0);
            const exp = erpStore.cashbook
              .filter(
                (c) =>
                  !c.isDeleted &&
                  erpStore.isSameBranch(c.branchId, b.id) &&
                  c.type === 'cash_out' &&
                  c.category !== 'supplier_payment' &&
                  dateInRange(c.date, c.createdAt)
              )
              .reduce((s, x) => s + x.amount, 0);
            return [
              b.branchCode,
              b.name,
              bSales.length,
              rev.toFixed(2),
              exp.toFixed(2),
              canViewProfit
                ? canViewTotalSaleProfit
                  ? branchNetProfit.toFixed(2)
                  : t('Hidden (OFF)')
                : b.isActive
                ? 'Active'
                : 'Inactive',
            ];
          }),
        };
      }

      case 'two_month_comparison':
        return {
          title: 'Two-Month Sales Comparison Report',
          columns: ['Metric', 'Period / Details', 'Value (QAR)'],
          rows: [
            ['Previous Month Sales', twoMonth.previousMonth, twoMonth.previousTotal.toFixed(2)],
            ['Current Month Sales', twoMonth.currentMonth, twoMonth.currentTotal.toFixed(2)],
            ['Net Difference', twoMonth.trend.toUpperCase(), `${twoMonth.difference >= 0 ? '+' : ''}${twoMonth.difference.toFixed(2)}`],
            ['Growth / Change %', 'Month-over-Month', `${twoMonth.percentChange >= 0 ? '+' : ''}${twoMonth.percentChange.toFixed(1)}%`],
          ],
        };

      case 'no_stock_service': {
        const { rows: svcRows } = erpStore.getNoStockServiceSalesReport(
          selectedBranchId,
          effectiveDateFrom || undefined,
          effectiveDateTo || undefined
        );
        return {
          title: 'No Stock Service Sales Report (Billed Without Physical Stock)',
          columns: ['Date', 'Invoice #', 'Branch', 'Service Code', 'Service Name', 'Local Name', 'Customer', 'Qty', 'Rate (QAR)', 'Total (QAR)', 'Salesman'],
          rows: svcRows.map((r) => [
            r.date,
            r.invoiceNumber,
            r.branchName,
            r.serviceCode,
            r.serviceName,
            r.localName || '-',
            r.customerName,
            r.quantity,
            r.unitPrice.toFixed(2),
            r.total.toFixed(2),
            r.salesman,
          ]),
        };
      }

      case 'item_wise_profit': {
        const showBranchCol = selectedBranchId === 'ALL';
        return {
          title: 'Item-Wise Sale & Profit / Loss Report',
          columns: showBranchCol
            ? ['Invoice #', 'Branch', 'Item Code', 'Item Name + GB/RAM', 'Payment', 'Qty', 'Cost', 'ATM Gross', 'Net Sale', 'Profit / Loss']
            : ['Invoice #', 'Item Code', 'Item Name + GB/RAM', 'Payment', 'Qty', 'Cost', 'ATM Gross', 'Net Sale', 'Profit / Loss'],
          rows: itemWiseLines.map((ln) => {
            const netLineSale = Number(Math.max(0, ln.sale - ln.cardDeduction).toFixed(2));
            const atmGrossStr = ln.atmGross > 0 ? ln.atmGross.toFixed(2) : '-';
            return showBranchCol
              ? [
                  ln.invoiceNumber,
                  ln.branchName,
                  ln.itemCode,
                  ln.itemNameSpec,
                  ln.paymentLabel,
                  ln.qty,
                  isCostRevealed ? ln.cost.toFixed(2) : MASKED_COST_TEXT,
                  atmGrossStr,
                  netLineSale.toFixed(2),
                  ln.profitLoss > 0 ? `+${ln.profitLoss.toFixed(2)}` : ln.profitLoss.toFixed(2),
                ]
              : [
                  ln.invoiceNumber,
                  ln.itemCode,
                  ln.itemNameSpec,
                  ln.paymentLabel,
                  ln.qty,
                  isCostRevealed ? ln.cost.toFixed(2) : MASKED_COST_TEXT,
                  atmGrossStr,
                  netLineSale.toFixed(2),
                  ln.profitLoss > 0 ? `+${ln.profitLoss.toFixed(2)}` : ln.profitLoss.toFixed(2),
                ];
          }),
          rowSearchBlobs: itemWiseLines.map((ln) => ln.searchBlob),
          rowMetrics: itemWiseLines.map((ln) => ({
            qty: ln.qty,
            cost: ln.cost,
            sale: ln.sale,
            cardDeduction: ln.cardDeduction,
          })),
          rowInvoiceIds: itemWiseLines.map((ln) => ln.invoiceId),
          isItemWise: true,
          showItemWiseBranchCol: showBranchCol,
        };
      }

      case 'profit_summary': {
        const legacyNoItemSales =
          normalizedCatScope === 'all'
            ? []
            : sales.filter((x) => !Array.isArray(x.items) || x.items.length === 0);
        const salesRev =
          normalizedCatScope === 'all'
            ? sales.reduce((s, x) => s + erpStore.getSaleNetRevenue(x), 0)
            : Number(
                (
                  itemWiseLines.reduce((sum, ln) => sum + Math.max(0, ln.sale - ln.cardDeduction), 0) +
                  legacyNoItemSales.reduce((sum, x) => sum + erpStore.getSaleNetRevenue(x), 0)
                ).toFixed(2)
              );
        const srvRev = serviceJobs.reduce((s, j) => s + j.totalAmount, 0);
        const rechargeClosings =
          normalizedCatScope === 'all'
            ? cashbook.filter(
                (c) => !c.isDeleted && (c.category === 'recharge_daily_profit' || c.category === 'recharge_monthly_closing')
              )
            : [];
        const rechargeNetProfit = rechargeClosings.reduce((s, c) => s + Number(c.rechargeProfitTotal ?? c.amount ?? 0), 0);
        const rechargeSalesVol = rechargeClosings.reduce((s, c) => s + Number(c.rechargeSalesTotal ?? 0), 0);
        const salesNetRev =
          normalizedCatScope === 'all'
            ? sales.reduce((s, x) => s + erpStore.getSaleNetRevenue(x), 0)
            : Number(
                (
                  itemWiseLines.reduce((sum, ln) => sum + Math.max(0, ln.sale - ln.cardDeduction), 0) +
                  legacyNoItemSales.reduce((sum, x) => sum + erpStore.getSaleNetRevenue(x), 0)
                ).toFixed(2)
              );
        const returnPnlImpact = computeSalesReturnPnlImpact(
          salesReturns,
          normalizedCatScope === 'all'
            ? undefined
            : (it) => resolveLineItemCategory(it, it.itemType || 'mobile', catalogLookup) === normalizedCatScope
        );
        const netSalesRevAfterReturns = subMoney(salesNetRev, returnPnlImpact.totalReturnRevenue);
        const totalRev = addMoney(netSalesRevAfterReturns, srvRev, rechargeNetProfit);
        const salesCogs = Number(itemWiseLines.reduce((sum, ln) => sum + ln.cost, 0).toFixed(2));
        const grossCogs = addMoney(salesCogs, serviceJobs.reduce((s, j) => s + j.partsCost, 0));
        const totalCogs = Math.max(0, subMoney(grossCogs, returnPnlImpact.restockedCogs));
        const expenses =
          normalizedCatScope === 'all'
            ? sumOperatingExpenses(cashbook)
            : 0;
        const targetSalaryMonth = (effectiveDateFrom || selectedMonth || getQatarMonthKey()).slice(0, 7);
        const assignedSalaries =
          normalizedCatScope === 'all'
            ? erpStore.getBranchAssignedStaffSalaries(targetSalaryMonth, selectedBranchId)
            : null;
        const gross = subMoney(totalRev, totalCogs);
        const net = subMoney(gross, expenses);
        const totalExpWithAssignedSalaries = assignedSalaries
          ? addMoney(expenses, assignedSalaries.pendingSalaryTotal)
          : expenses;
        const netAfterAllSalaries = subMoney(gross, totalExpWithAssignedSalaries);
        return {
          title: 'Consolidated Business Profit & Loss Summary',
          columns: ['Financial Line Item', 'Amount (QAR)', 'Notes'],
          rows: [
            ['Total POS Sales Revenue (Net Received)', salesNetRev.toFixed(2), `${sales.length} invoices (ATM/Card sales counted strictly at Final Net Received after deductions & tips)`],
            ['Less: Sales Returns / Refunds', returnPnlImpact.totalReturnRevenue > 0 ? `-${returnPnlImpact.totalReturnRevenue.toFixed(2)}` : '0.00', `${salesReturns.length} return(s) · Restocked COGS credit: QAR ${isCostRevealed ? returnPnlImpact.restockedCogs.toFixed(2) : MASKED_COST_TEXT}`],
            ['Total Service Lab Income', srvRev.toFixed(2), `${serviceJobs.length} job sheets`],
            ['Recharge Profit (Finalized — Original Dates)', rechargeNetProfit.toFixed(2), `${rechargeClosings.length} date posting(s) · Recharge Sales: QAR ${rechargeSalesVol.toFixed(2)} (kept separate from Mobile/Watch/Service)`],
            ['Cost of Goods Sold & Parts (COGS)', isCostRevealed ? totalCogs.toFixed(2) : MASKED_COST_TEXT, 'Direct item & spare parts cost (net of good restocked returns)'],
            ['Gross Profit', canViewTotalSaleProfit ? gross.toFixed(2) : t('Hidden (OFF)'), canViewTotalSaleProfit ? `${totalRev > 0 ? ((gross / totalRev) * 100).toFixed(1) : 0}% margin` : t('Total Sale Profit is OFF')],
            ['Operating Expenses & Salaries', expenses.toFixed(2), 'Rent, utilities, tea, salaries, general outflows (excludes supplier payments, purchases, advances & refunds)'],
            ['Net Profit', canViewTotalSaleProfit ? net.toFixed(2) : t('Hidden (OFF)'), canViewTotalSaleProfit ? `${totalRev > 0 ? ((net / totalRev) * 100).toFixed(1) : 0}% net margin` : t('Total Sale Profit is OFF')],
            ...(assignedSalaries
              ? [
                  [
                    `Assigned Staff Salaries — Pending (${targetSalaryMonth})`,
                    assignedSalaries.pendingSalaryTotal.toFixed(2),
                    `${assignedSalaries.staffCount} assigned staff · Total monthly salary: QAR ${assignedSalaries.totalMonthlySalary.toFixed(2)} · Paid: QAR ${assignedSalaries.paidSalaryTotal.toFixed(2)} (auto-moves on branch transfer)`,
                  ],
                  [
                    `Total Monthly Expenses (Incl. Assigned Salaries)`,
                    totalExpWithAssignedSalaries.toFixed(2),
                    'Recorded shop bills + paid salaries + unpaid assigned branch staff salaries',
                  ],
                  [
                    netAfterAllSalaries < 0
                      ? 'Net LOSS (After All Staff Salaries)'
                      : 'Net PROFIT (After All Staff Salaries)',
                    canViewTotalSaleProfit
                      ? `${netAfterAllSalaries > 0 ? '+' : ''}${netAfterAllSalaries.toFixed(2)}`
                      : t('Hidden (OFF)'),
                    canViewTotalSaleProfit
                      ? netAfterAllSalaries < 0
                        ? 'SHOP IN LOSS after deducting rent, bills & all assigned staff salaries'
                        : 'SHOP IN PROFIT after deducting rent, bills & all assigned staff salaries'
                      : t('Total Sale Profit is OFF'),
                  ],
                ]
              : []),
          ],
        };
      }

      case 'party_monthly_statement': {
        const p = activeParties.find((x) => x.id === selectedPartyId) || activeParties[0];
        if (!p) return { title: 'Party Monthly Statement', columns: ['Info'], rows: [['No parties found']] };
        const txs = erpStore.filterByBranch(erpStore.partyTransactions, selectedBranchId).filter((tx) => tx.partyId === p.id && (!selectedMonth || tx.date.startsWith(selectedMonth)));
        return {
          title: `Party-Wise Monthly Statement — ${p.name} (${selectedMonth || 'All'})`,
          columns: ['Date', 'Type', 'Reference', 'Prev Balance', 'Amount (QAR)', 'Balance After', 'Notes'],
          rows: txs.map((tx) => [tx.date, tx.type.toUpperCase(), tx.referenceInvoice || '-', tx.previousBalance.toFixed(2), tx.amount.toFixed(2), tx.balanceAfter.toFixed(2), tx.notes || '-']),
        };
      }

      case 'customer_dues':
        return {
          title: 'Customer Dues & Outstanding Receivables',
          columns: ['Customer', 'Phone', 'Branch', 'Credit Limit', 'Current Balance Due (QAR)'],
          rows: erpStore.getBranchCustomers(selectedBranchId)
            .filter((p) => p.currentBalance > 0.01)
            .map((p) => [p.name, p.phone, erpStore.getBranchName(p.branchId), (p.creditLimit || 0).toFixed(2), p.currentBalance.toFixed(2)]),
        };

      case 'supplier_payables': {
        const activeSuppliers = erpStore.getBranchSuppliers(selectedBranchId);
        return {
          title: 'Supplier Payables Report (Branch Isolated)',
          columns: ['Supplier', 'Phone', 'Category', 'Amount Owed by Shop (QAR)'],
          rows: activeSuppliers
            .map((p) => {
              const bal = erpStore.getBranchPartyBalance(p.id, selectedBranchId);
              return { p, bal };
            })
            .filter(({ bal }) => bal < -0.01)
            .map(({ p, bal }) => [p.name, p.phone, p.category.toUpperCase(), Math.abs(bal).toFixed(2)]),
        };
      }

      case 'supplier_credit_statement': {
        const targetSupplier =
          branchSuppliers.find((s) => s.id === selectedSupplierId) || branchSuppliers[0];
        if (!targetSupplier) {
          return {
            title: 'Supplier Party Credit Statement (MaxTrade)',
            columns: ['Info'],
            rows: [['No branch suppliers found']],
          };
        }
        const stmt = erpStore.getSupplierMaxTradeStatement(targetSupplier.id, {
          branchId: selectedBranchId,
          dateFrom: effectiveDateFrom || undefined,
          dateTo: effectiveDateTo || undefined,
          month: !effectiveDateFrom && !effectiveDateTo ? selectedMonth : undefined,
        });
        const periodTitle = !effectiveDateFrom && !effectiveDateTo ? selectedMonth : `${effectiveDateFrom || 'Start'} to ${effectiveDateTo || 'End'}`;
        return {
          title: `Supplier Credit Statement (MaxTrade) — ${targetSupplier.name} (${periodTitle})`,
          columns: [
            'Date',
            'Voucher Type',
            'Reference No.',
            'Branch',
            'Account',
            'Particulars',
            'Job / PO',
            'Debit (Paid/Ret)',
            'Credit (Purchase)',
            'Running Balance (QAR)',
          ],
          rows: stmt.rows.map((r) => [
            r.date,
            r.voucherType,
            r.referenceNumber,
            r.branch,
            r.accountName,
            r.particulars,
            r.jobNumber,
            r.debit.toFixed(2),
            r.credit.toFixed(2),
            r.runningBalance.toFixed(2),
          ]),
        };
      }

      case 'card_settlement_report': {
        const cardSales = sales.filter(
          (s) =>
            s.paymentMethod === 'card' ||
            (s.paymentMethod === 'split' && (s.splitPayment?.card || 0) > 0) ||
            (s.cardGrossAmount || 0) > 0
        );
        return {
          title: 'Card Payment Deductions, Tips & Net Settlement Report',
          columns: [
            'Invoice #',
            'Date',
            'Branch',
            'Product Category',
            'Method',
            'Card Gross (QAR)',
            'ATM Deduction (2.5%)',
            'Service Charge (QAR)',
            'Tips (QAR)',
            'Tips Recipient',
            'Manual Adj.',
            'Total Deduction',
            'Final Net Received (QAR)',
          ],
          rows: cardSales.map((s) => {
            const bd = erpStore.getSaleCardBreakdown(s);
            const prodCat = erpStore.getCardProductCategoryLabel(
              erpStore.resolveSalePrimaryCardProductCategory(s, catalogLookup)
            );
            const tipRecDisplay =
              bd.cardTipsAmount > 0
                ? `${erpStore.getCardTipRecipientTypeLabel(bd.cardTipsRecipientType)}: ${bd.cardTipsRecipientName}`
                : '-';
            return [
              s.invoiceNumber,
              s.saleDate,
              s.branchName?.trim() || erpStore.getBranchName(s.branchId),
              prodCat,
              s.paymentMethod.toUpperCase(),
              bd.cardGrossAmount.toFixed(2),
              bd.cardFeeAmount.toFixed(2),
              bd.cardServiceChargeAmount.toFixed(2),
              bd.cardTipsAmount.toFixed(2),
              tipRecDisplay,
              bd.cardManualAdjustment.toFixed(2),
              bd.cardTotalDeduction.toFixed(2),
              bd.cardNetAmount.toFixed(2),
            ];
          }),
        };
      }

      case 'purchase_summary':
        return {
          title: 'Purchase Invoices Report',
          columns: ['Invoice #', 'Date', 'Branch', 'Dept', 'Supplier', 'Method', 'Total (QAR)', 'Paid (QAR)', 'Balance (QAR)'],
          rows: purchases.map((p) => [
            p.invoiceNumber,
            p.purchaseDate,
            p.branchName?.trim() || erpStore.getBranchName(p.branchId),
            p.type === 'accessory' ? 'SERVICE PART' : p.type.toUpperCase(),
            p.partyName,
            p.paymentMethod,
            isCostRevealed ? p.totalAmount.toFixed(2) : MASKED_COST_TEXT,
            isCostRevealed ? p.paidAmount.toFixed(2) : MASKED_COST_TEXT,
            isCostRevealed ? p.balance.toFixed(2) : MASKED_COST_TEXT,
          ]),
        };

      case 'expense_summary':
        return {
          title: 'Operating Expenses Report',
          columns: ['Date', 'Branch', 'Category', 'Party / Payee', 'Method', 'Amount (QAR)', 'Description'],
          rows: cashbook
            .filter((c) => c.type === 'cash_out' && c.category !== 'supplier_payment' && c.category !== 'purchase')
            .map((c) => [c.date, erpStore.getBranchName(c.branchId), c.category.toUpperCase(), c.partyName || '-', c.paymentMethod, c.amount.toFixed(2), c.description]),
        };

      case 'cashbook_report':
        return {
          title: 'Full Cash Book Register',
          columns: ['Date', 'Flow', 'Category', 'Method', 'Amount (QAR)', 'Party', 'Description'],
          rows: cashbook.map((c) => [c.date, c.type === 'cash_in' ? 'CASH IN' : 'CASH OUT', c.category, c.paymentMethod, c.amount.toFixed(2), c.partyName || '-', c.description]),
        };

      case 'daily_cash_closing':
        return {
          title: 'Daily Cash Closing Sheets Report',
          columns: ['Date', 'Branch', 'Opening', 'Cash Sales', 'Driver Col.', 'Expected', 'Counted', 'Variance', 'Status'],
          rows: dailyCash.map((r) => [r.date, erpStore.getBranchName(r.branchId), r.openingCash.toFixed(2), r.cashSales.toFixed(2), (r.driverCollections || 0).toFixed(2), r.expectedClosingCash.toFixed(2), (r.actualCountedCash ?? 0).toFixed(2), (r.cashDifference ?? 0).toFixed(2), r.status.toUpperCase()]),
        };

      case 'driver_collection':
        return {
          title: 'Driver Cash Collection Report',
          columns: ['Receipt #', 'Date', 'Driver', 'Branch', 'Expected (QAR)', 'Actual (QAR)', 'Diff (QAR)', 'Status'],
          rows: driverCols.map((d) => [d.receiptNumber, d.collectionDate, d.driverName, d.shopName, d.expectedCollection.toFixed(2), d.actualAmountReceived.toFixed(2), d.difference.toFixed(2), d.status.toUpperCase()]),
        };

      case 'payment_vouchers':
        return {
          title: 'Supplier Payment Vouchers (PV)',
          columns: ['PV #', 'Date', 'Supplier', 'Mode', 'Account', 'Ref', 'Amount (QAR)'],
          rows: pvs.map((v) => [v.pvNumber, v.date, v.supplierName, v.paymentMode, v.cashOrBankAccount, v.transactionReference || '-', v.amount.toFixed(2)]),
        };

      case 'stock_valuation': {
        const showMob = normalizedCatScope === 'all' || normalizedCatScope === 'mobile';
        const showWat = normalizedCatScope === 'all' || normalizedCatScope === 'watch';
        const showGen = normalizedCatScope === 'all' || normalizedCatScope === 'general_accessories';
        const showRep = normalizedCatScope === 'all' || normalizedCatScope === 'repairing';
        const mobVal = showMob ? erpStore.getMobilesStrict(selectedBranchId).filter((m) => m.status === 'in_stock') : [];
        const watVal = showWat ? erpStore.getWatchesStrict(selectedBranchId) : [];
        const genVal = showGen ? erpStore.getGeneralAccessoriesStrict(selectedBranchId) : [];
        const accVal = showRep ? erpStore.getRepairingPartsStrict(selectedBranchId).filter((a) => !isNoStockServiceCategory(a.category, a.noStockServiceWork)) : [];
        const resolveCode = (priceCode?: string, costCode?: string, purchasePrice?: number) =>
          priceCode || costCode || (Number(purchasePrice || 0) > 0 ? erpStore.generatePriceCodeForCost(Number(purchasePrice)).priceCode : '-');
        return {
          title: 'Stock Valuation Report',
          columns: ['Dept', 'Item', 'Barcode / IMEI', 'Qty', 'Purchase Cost (QAR)', 'Price Code', 'Selling Price (QAR)', 'Total Cost Value (QAR)'],
          rows: [
            ...mobVal.map((m) => [
              'MOBILE',
              formatProductDisplayName(m.nameEn || `${m.brand} ${m.model}`, m.ram, m.storage, m.storageRam),
              m.imei1,
              1,
              isCostRevealed ? Number(m.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
              resolveCode(m.priceCode, m.costCode, m.purchasePrice),
              Number(m.sellingPrice || 0).toFixed(2),
              isCostRevealed ? Number(m.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
            ]),
            ...watVal.map((w) => [
              'WATCH',
              formatProductDisplayName(w.nameEn || `${w.brand} ${w.model}`, w.ram, w.storage),
              w.barcode,
              w.stock,
              isCostRevealed ? Number(w.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
              resolveCode(w.priceCode, w.costCode, w.purchasePrice),
              Number(w.sellingPrice || 0).toFixed(2),
              isCostRevealed ? (Number(w.purchasePrice || 0) * w.stock).toFixed(2) : MASKED_COST_TEXT,
            ]),
            ...genVal.map((a) => [
              'GENERAL ACCESSORIES',
              formatProductDisplayName(a.nameEn, a.ram, a.storage),
              a.barcode,
              a.stock,
              isCostRevealed ? Number(a.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
              resolveCode(a.priceCode, a.costCode, a.purchasePrice),
              Number(a.sellingPrice || 0).toFixed(2),
              isCostRevealed ? (Number(a.purchasePrice || 0) * a.stock).toFixed(2) : MASKED_COST_TEXT,
            ]),
            ...accVal.map((a) => [
              'MOBILE REPAIRING',
              formatProductDisplayName(a.nameEn, a.ram, a.storage),
              a.barcode,
              a.stock,
              isCostRevealed ? Number(a.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
              resolveCode(a.priceCode, a.costCode, a.purchasePrice),
              Number(a.sellingPrice || 0).toFixed(2),
              isCostRevealed ? (Number(a.purchasePrice || 0) * a.stock).toFixed(2) : MASKED_COST_TEXT,
            ]),
          ],
        };
      }

      case 'low_stock': {
        const showWat = normalizedCatScope === 'all' || normalizedCatScope === 'watch';
        const showGen = normalizedCatScope === 'all' || normalizedCatScope === 'general_accessories';
        const showRep = normalizedCatScope === 'all' || normalizedCatScope === 'repairing';
        const resolveCode = (priceCode?: string, costCode?: string, purchasePrice?: number) =>
          priceCode || costCode || (Number(purchasePrice || 0) > 0 ? erpStore.generatePriceCodeForCost(Number(purchasePrice)).priceCode : '-');
        return {
          title: 'Low Stock Alert Report',
          columns: ['Dept', 'Item', 'Barcode', 'Current Stock', 'Min Alert Threshold', 'Purchase Cost (QAR)', 'Price Code', 'Selling Price (QAR)'],
          rows: [
            ...(showWat
              ? erpStore
                  .getWatchesStrict(selectedBranchId)
                  .filter((w) => w.stock <= w.minStockAlert)
                  .map((w) => [
                    'WATCH',
                    formatProductDisplayName(w.nameEn || `${w.brand} ${w.model}`, w.ram, w.storage),
                    w.barcode,
                    w.stock,
                    w.minStockAlert,
                    isCostRevealed ? Number(w.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
                    resolveCode(w.priceCode, w.costCode, w.purchasePrice),
                    Number(w.sellingPrice || 0).toFixed(2),
                  ])
              : []),
            ...(showGen
              ? erpStore
                  .getGeneralAccessoriesStrict(selectedBranchId)
                  .filter((a) => a.stock <= a.minStockAlert)
                  .map((a) => [
                    'GENERAL ACCESSORIES',
                    formatProductDisplayName(a.nameEn, a.ram, a.storage),
                    a.barcode,
                    a.stock,
                    a.minStockAlert,
                    isCostRevealed ? Number(a.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
                    resolveCode(a.priceCode, a.costCode, a.purchasePrice),
                    Number(a.sellingPrice || 0).toFixed(2),
                  ])
              : []),
            ...(showRep
              ? erpStore
                  .getRepairingPartsStrict(selectedBranchId)
                  .filter((a) => !isNoStockServiceCategory(a.category, a.noStockServiceWork) && a.stock <= a.minStockAlert)
                  .map((a) => [
                    'MOBILE REPAIRING',
                    formatProductDisplayName(a.nameEn, a.ram, a.storage),
                    a.barcode,
                    a.stock,
                    a.minStockAlert,
                    isCostRevealed ? Number(a.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT,
                    resolveCode(a.priceCode, a.costCode, a.purchasePrice),
                    Number(a.sellingPrice || 0).toFixed(2),
                  ])
              : []),
          ],
        };
      }

      case 'damaged_stock':
        return {
          title: 'Damaged Stock & Write-Offs',
          columns: ['Date', 'Module', 'Item', 'IMEI', 'Qty Change', 'Reason', 'Authorized By'],
          rows: erpStore
            .filterByBranch(erpStore.stockAdjustments, selectedBranchId)
            .filter((a) =>
              normalizedCatScope === 'all'
                ? true
                : normalizedCatScope === 'mobile'
                ? a.module === 'mobile'
                : normalizedCatScope === 'watch'
                ? a.module === 'watch'
                : a.module === 'accessory'
            )
            .map((a) => [normalizeToQatarYmd(a.createdAt) || a.createdAt.split('T')[0], a.module.toUpperCase(), a.itemLabel, a.imei || '-', a.quantityChange, a.reason, a.authorizedBy]),
        };

      case 'inventory_aging': {
        const now = Date.now();
        const showMob = normalizedCatScope === 'all' || normalizedCatScope === 'mobile';
        return {
          title: 'Inventory Aging Report (Days in Stock)',
          columns: ['Dept', 'Item', 'Identifier', 'Stock / Status', 'Added Date', 'Days in Stock'],
          rows: showMob
            ? erpStore
                .getMobilesStrict(selectedBranchId)
                .filter((m) => m.status === 'in_stock')
                .map((m) => {
                  const days = Math.max(0, Math.floor((now - new Date(m.purchaseDate || m.createdAt).getTime()) / (1000 * 3600 * 24)));
                  return ['MOBILE', `${m.brand} ${m.model}`, m.imei1, 'In Stock', normalizeToQatarYmd(m.purchaseDate || m.createdAt) || (m.purchaseDate || m.createdAt).split('T')[0], days];
                })
            : [],
        };
      }

      case 'fast_slow_moving': {
        const freq: Record<string, { name: string; qty: number; rev: number }> = {};
        itemWiseLines.forEach((ln) => {
          const key = ln.itemNameSpec;
          if (!freq[key]) freq[key] = { name: key, qty: 0, rev: 0 };
          freq[key].qty += ln.qty;
          freq[key].rev += ln.sale;
        });
        return {
          title: 'Fast / Slow Moving Products Ranking',
          columns: ['Product Name', 'Units Sold', 'Total Revenue (QAR)', 'Velocity Tier'],
          rows: Object.values(freq)
            .sort((a, b) => b.qty - a.qty)
            .map((x) => [x.name, x.qty, x.rev.toFixed(2), x.qty >= 3 ? 'FAST MOVING' : 'STANDARD']),
        };
      }

      case 'stock_checking_shortage': {
        const sessions = erpStore
          .filterByBranch(erpStore.stockCheckSessions, selectedBranchId)
          .filter((sc) => dateInRange(sc.createdAt));
        return {
          title: 'Stock Checking Sessions & Shortage Bills Report',
          columns: [
            'Session #',
            'Date',
            'Branch',
            'Counted By',
            'Total Short Qty',
            'Shortage Bill #',
            canViewCost ? 'Shortage Total (QAR)' : 'Excess Qty',
            'Adjustment Status',
          ],
          rows: sessions.map((sc) => [
            sc.sessionNumber,
            normalizeToQatarYmd(sc.createdAt) || sc.createdAt.split('T')[0],
            sc.branchName,
            sc.checkedByName,
            sc.totalShortQty,
            sc.shortageBillNumber || '-',
            canViewCost ? sc.totalShortValue.toFixed(2) : sc.totalExcessQty,
            sc.adjustmentApproved ? 'APPROVED' : sc.shortageBillId ? 'BILL GENERATED' : sc.status.toUpperCase(),
          ]),
        };
      }

      case 'stock_excess_report': {
        const sessions = erpStore
          .filterByBranch(erpStore.stockCheckSessions, selectedBranchId)
          .filter((sc) => dateInRange(sc.createdAt));
        const rows: (string | number)[][] = [];
        sessions.forEach((sc) => {
          sc.items
            .filter((it) => it.excessQty > 0)
            .forEach((it) => {
              rows.push([
                sc.sessionNumber,
                normalizeToQatarYmd(sc.createdAt) || sc.createdAt.split('T')[0],
                sc.branchName,
                it.barcode,
                it.productName,
                it.systemStock,
                it.physicalCount ?? 0,
                it.excessQty,
                sc.adjustmentApproved ? 'APPROVED' : sc.status.toUpperCase(),
              ]);
            });
        });
        return {
          title: 'Physical Stock Excess Report (Separate from Shortage Bills)',
          columns: [
            'Session #',
            'Date',
            'Branch',
            'Barcode',
            'Product Name',
            'System Stock',
            'Physical Count',
            'Excess Qty',
            'Adjustment Status',
          ],
          rows,
        };
      }

      case 'sales_returns':
        return {
          title: 'Sales Returns Report',
          columns: ['Return #', 'Date', 'Original Inv #', 'Customer', 'Items & Qty', 'Barcode', 'Condition', 'Refund Method', 'Amount (QAR)'],
          rows: salesReturns.map((r) => [
            r.returnNumber,
            r.returnDate,
            r.originalInvoiceNumber,
            r.customerName,
            (r.items || []).map((it) => `${it.nameEn} ×${it.quantity}`).join(', ') || '-',
            (r.items || [])
              .map((it) => erpStore.resolveBarcodeForLineItem(it, r.branchId))
              .filter(Boolean)
              .join(', ') || '-',
            r.condition,
            r.refundMethod,
            r.totalRefund.toFixed(2),
          ]),
        };

      case 'purchase_returns':
        return {
          title: 'Purchase Returns Report (Incl. Not Received Stock Lock)',
          columns: ['Return #', 'Date', 'Orig Purchase #', 'Supplier', 'Status', 'Stock Altered?', 'Amount (QAR)'],
          rows: purchaseReturns.map((r) => [r.returnNumber, r.returnDate, r.originalPurchaseNumber, r.supplierName, r.status, r.status === 'Not Received' || r.status === 'Pending Supplier Confirmation' ? 'NO (Protected)' : 'YES', r.returnAmount.toFixed(2)]),
        };

      case 'service_jobs':
        return {
          title: 'Mobile Service Jobs Report',
          columns: ['Job #', 'Date', 'Customer', 'Phone', 'Device', 'Technician', 'Status', 'Total (QAR)', 'Due (QAR)'],
          rows: serviceJobs.map((j) => [j.jobNumber, j.serviceDate, j.customerName, j.customerPhone, `${j.brand} ${j.model}`, j.technicianName, j.status, j.totalAmount.toFixed(2), j.balanceDue.toFixed(2)]),
        };

      case 'pending_service':
        return {
          title: 'Pending & Active Service Jobs',
          columns: ['Job #', 'Date', 'Customer', 'Phone', 'Device', 'Status', 'Balance Due (QAR)'],
          rows: serviceJobs.filter((j) => j.status !== 'Delivered' && j.status !== 'Cancelled').map((j) => [j.jobNumber, j.serviceDate, j.customerName, j.customerPhone, `${j.brand} ${j.model}`, j.status, j.balanceDue.toFixed(2)]),
        };

      case 'tech_performance': {
        const byTech: Record<string, { jobs: number; completed: number; rev: number }> = {};
        serviceJobs.forEach((j) => {
          const techName = j.technicianName || t('Unassigned');
          if (!byTech[techName]) byTech[techName] = { jobs: 0, completed: 0, rev: 0 };
          byTech[techName].jobs += 1;
          if (j.status === 'Completed' || j.status === 'Delivered' || j.status === 'Ready') byTech[techName].completed += 1;
          byTech[techName].rev += j.totalAmount;
        });
        return {
          title: t('Technician Performance Report'),
          columns: [t('Technician'), t('Assigned Jobs'), t('Completed / Delivered'), t('Service Revenue (QAR)')],
          rows: Object.entries(byTech).map(([name, stat]) => [name, stat.jobs, stat.completed, stat.rev.toFixed(2)]),
        };
      }

      case 'warranty_rma':
        return {
          title: 'Warranty / RMA Tracking Report',
          columns: ['RMA #', 'Sent Date', 'Customer', 'Mandatory Phone', 'Device', 'IMEI / Serial', 'Service Center', 'Status'],
          rows: warranties.map((w) => [w.rmaNumber, w.sentDate, w.customerName, w.customerPhone, `${w.brand} ${w.model}`, w.imeiOrSerial, w.serviceCenterName, w.status.replace(/_/g, ' ').toUpperCase()]),
        };

      case 'advance_loans':
        return {
          title: 'Staff Advance & Loans Report',
          columns: ['Date', 'Employee', 'Amount (QAR)', 'Monthly Deduct', 'Remaining (QAR)', 'Reason', 'Approved By'],
          rows: erpStore.filterByBranch(erpStore.advanceLoans, selectedBranchId).filter((a) => dateInRange(a.advanceDate)).map((a) => [a.advanceDate, a.employeeName, a.amount.toFixed(2), a.monthlyDeduction.toFixed(2), a.remainingBalance.toFixed(2), a.reason, a.approvedBy]),
        };

      case 'salary_summary':
        return {
          title: 'Monthly Salary Payroll Report',
          columns: ['Voucher #', 'Month', 'Employee', 'Base Salary', 'Adv Deduct', 'Other Deduct', 'Net Paid (QAR)', 'Paid Date'],
          rows: erpStore.filterByBranch(erpStore.salaryPayments, selectedBranchId).filter((s) => dateInRange(s.paidDate)).map((s) => [s.voucherNumber, s.month, s.employeeName, s.baseSalary.toFixed(2), s.advanceDeduction.toFixed(2), s.otherDeductions.toFixed(2), s.netPayable.toFixed(2), s.paidDate]),
        };

      case 'audit_logs':
        return {
          title: 'Security & Correction Audit Logs',
          columns: ['Timestamp', 'Action', 'Module', 'Operator', 'Role', 'Details'],
          rows: erpStore.auditLogs.map((l) => [formatQatarDateTime(l.timestamp), l.action, l.module, l.performedBy, l.userRole || '-', l.details]),
        };

      case 'login_history':
        return {
          title: 'Login Verification History',
          columns: ['Timestamp', 'User', 'Role', 'Method', 'Result'],
          rows: erpStore.loginHistory.map((h) => [formatQatarDateTime(h.timestamp), h.userName, h.role, h.method, h.success ? 'SUCCESS' : 'FAILED']),
        };

      default:
        return { title: 'Report', columns: [], rows: [] };
    }
  };

  const reportPrintRef = useRef<HTMLDivElement>(null);
  const reportRaw = buildReportData();
  const report = {
    ...reportRaw,
    title: t(reportRaw.title),
    columns: reportRaw.columns.map((c) => t(c)),
  };

  const q = search.trim().toLowerCase();
  const matchedIndices: number[] = [];
  const filteredRows = report.rows.filter((row, idx) => {
    if (!q) {
      matchedIndices.push(idx);
      return true;
    }
    const blob = report.rowSearchBlobs?.[idx];
    const ok = blob ? blob.includes(q) : row.some((cell) => String(cell).toLowerCase().includes(q));
    if (ok) matchedIndices.push(idx);
    return ok;
  });

  // Exact Summary Strip metrics above table (Total Qty = sold item qty, NOT invoice count; Net Profit / Loss = Total Sale - Total Cost)
  const SHOW_SALES_SUMMARY_STRIP: ReportKey[] = [
    'item_wise_profit',
    'sales_summary',
    'dept_sales',
    'branch_sales',
    'profit_summary',
    'fast_slow_moving',
    'no_stock_service',
    'card_settlement_report',
  ];
  const showSummaryStrip = !report.restricted && SHOW_SALES_SUMMARY_STRIP.includes(activeReport);

  const summaryStrip = useMemo(() => {
    // Payment method totals across visible scoped sales in branch & date range
    let cashTotal = 0;
    let cardTotal = 0;
    let bankTotal = 0;
    let creditTotal = 0;
    sales.forEach((s) => {
      let share = 1;
      if (normalizedCatScope !== 'all') {
        const items = Array.isArray(s.items) ? s.items : [];
        if (items.length > 0) {
          const rawAllSum = items.reduce((sum, it) => {
            const qty = Math.max(0, Number(it.quantity ?? 1));
            const rawLine =
              typeof it.total === 'number'
                ? it.total
                : Number(it.unitPrice || 0) * qty - Number(it.discount || 0);
            return sum + Math.max(0, rawLine);
          }, 0);
          const rawDeptSum = items
            .filter((it) => resolveLineItemCategory(it, s.type, catalogLookup) === normalizedCatScope)
            .reduce((sum, it) => {
              const qty = Math.max(0, Number(it.quantity ?? 1));
              const rawLine =
                typeof it.total === 'number'
                  ? it.total
                  : Number(it.unitPrice || 0) * qty - Number(it.discount || 0);
              return sum + Math.max(0, rawLine);
            }, 0);
          share = rawAllSum > 0 ? rawDeptSum / rawAllSum : 0;
        }
      }
      if (share <= 0) return;
      if (s.paymentMethod === 'cash') cashTotal += Number(s.paidAmount || 0) * share;
      else if (s.paymentMethod === 'card') cardTotal += erpStore.getSaleCardNetAmount(s) * share;
      else if (s.paymentMethod === 'bank_transfer') bankTotal += Number(s.paidAmount || 0) * share;
      else if (s.paymentMethod === 'split' && s.splitPayment) {
        cashTotal += Number(s.splitPayment.cash || 0) * share;
        cardTotal += Math.max(0, Number(s.splitPayment.card || 0) - erpStore.getSaleCardDeduction(s)) * share;
        bankTotal += Number(s.splitPayment.bankTransfer || 0) * share;
      }
      if ((s.balance || 0) > 0) creditTotal += Number(s.balance || 0) * share;
    });
    const paymentTotals = {
      cash: Number(cashTotal.toFixed(2)),
      card: Number(cardTotal.toFixed(2)),
      bank: Number(bankTotal.toFixed(2)),
      credit: Number(creditTotal.toFixed(2)),
    };

    // When report provides exact per-row metrics (Item-Wise Sale & Sales Summary), aggregate strictly over visible filtered rows
    if (reportRaw.rowMetrics && reportRaw.rowMetrics.length > 0) {
      let totalQty = 0;
      let totalCost = 0;
      let totalGrossSale = 0;
      let totalCardDed = 0;
      matchedIndices.forEach((idx) => {
        const m = reportRaw.rowMetrics![idx];
        if (!m) return;
        totalQty += m.qty;
        totalCost += m.cost;
        totalGrossSale += m.sale;
        totalCardDed += m.cardDeduction || 0;
      });
      totalCost = Number(totalCost.toFixed(2));
      const totalSale = Number(Math.max(0, totalGrossSale - totalCardDed).toFixed(2));
      return {
        totalQty,
        totalCost,
        totalSale,
        netProfitLoss: Number((totalSale - totalCost).toFixed(2)),
        paymentTotals,
      };
    }

    // For other sales/profit reports, aggregate exact sold item quantities, cost, and net sale from matching line items
    let totalQty = 0;
    let totalCost = 0;
    let totalGrossSale = 0;
    let totalCardDed = 0;
    itemWiseLines.forEach((ln) => {
      if (q && !ln.searchBlob.includes(q)) return;
      totalQty += ln.qty;
      totalCost += ln.cost;
      totalGrossSale += ln.sale;
      totalCardDed += ln.cardDeduction || 0;
    });
    totalCost = Number(totalCost.toFixed(2));
    const totalSale = Number(Math.max(0, totalGrossSale - totalCardDed).toFixed(2));
    return {
      totalQty,
      totalCost,
      totalSale,
      netProfitLoss: Number((totalSale - totalCost).toFixed(2)),
      paymentTotals,
    };
  }, [reportRaw.rowMetrics, matchedIndices, itemWiseLines, q, sales, normalizedCatScope, catalogLookup]);

  const reportBranchName =
    selectedBranchId === 'ALL'
      ? t('All Branches')
      : erpStore.getBranchName(selectedBranchId);

  const isTodayActive = dateMode === 'single' && dateFrom === todayYmd && dateTo === todayYmd;
  const isYesterdayActive = dateMode === 'single' && dateFrom === yesterdayYmd && dateTo === yesterdayYmd;
  const isCurrentMonthActive =
    dateMode === 'range' && dateFrom === currentMonthBounds.from && dateTo === currentMonthBounds.to;
  const isPreviousMonthActive =
    dateMode === 'range' && dateFrom === previousMonthBounds.from && dateTo === previousMonthBounds.to;
  const isAllDatesActive = !effectiveDateFrom && !effectiveDateTo;

  const catalogFlat = useMemo(() => REPORT_CATALOG.flatMap((g) => g.items), []);

  const isPortraitA4Report = report.isItemWise || report.columns.length <= 7;
  const reportPageCss = isPortraitA4Report
    ? 'size: A4 portrait; margin: 10mm;'
    : 'size: A4 landscape; margin: 8mm;';
  const reportPrintExtraCss = `
    html, body {
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
    }
    .print-a4-report {
      width: 100% !important;
      max-width: ${isPortraitA4Report ? '190mm' : '281mm'} !important;
      margin: 0 auto !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #0f172a !important;
      border: none !important;
      box-shadow: none !important;
      border-radius: 0 !important;
      overflow: visible !important;
      display: block !important;
    }
    .print-a4-report * {
      color: #0f172a !important;
      border-color: #cbd5e1 !important;
    }
    .print-a4-report .print-a4-table-wrap {
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
    .print-a4-report table {
      width: 100% !important;
      max-width: 100% !important;
      table-layout: auto !important;
      border-collapse: collapse !important;
      font-size: ${isPortraitA4Report ? '9.5pt' : '8.8pt'} !important;
      line-height: 1.35 !important;
    }
    .print-a4-report thead {
      display: table-header-group !important;
      position: static !important;
    }
    .print-a4-report tfoot {
      display: table-row-group !important;
    }
    .print-a4-report tr {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    .print-a4-report th {
      background: #f1f5f9 !important;
      font-weight: 700 !important;
      padding: 4px 5px !important;
      white-space: nowrap !important;
    }
    .print-a4-report td {
      padding: 3.5px 5px !important;
      vertical-align: top !important;
      overflow-wrap: break-word !important;
      word-break: break-word !important;
    }
    .print-a4-report .print-desc-col {
      white-space: normal !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      min-width: 120px !important;
    }
    .print-a4-report .print-num-col {
      white-space: nowrap !important;
      text-align: right !important;
      font-variant-numeric: tabular-nums !important;
    }
    .print-a4-report tfoot td {
      background: #f1f5f9 !important;
      border-top: 1.4px solid #0f172a !important;
      font-weight: 700 !important;
      padding: 5px 5px !important;
    }
  `;

  // Open unified print preview & printer toolbar modal before printing (never print directly without layout preview)
  reportPrintActionRef.current = () => {
    if (report.restricted || !reportPrintRef.current) return;
    setPrintPreviewOpen(true);
  };

  useErpShortcutListener({
    printCurrent: () => {
      if (printInvoiceId || report.restricted) return false;
      reportPrintActionRef.current();
      return true;
    },
    exportReport: () => {
      if (report.restricted || !report.columns || report.columns.length === 0) return false;
      const escapeCsv = (val: unknown) => {
        const str = String(val ?? '').replace(/\r?\n/g, ' ');
        return /[",]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      };
      const lines = [
        report.columns.map(escapeCsv).join(','),
        ...(report.rows || []).map((row) => row.map(escapeCsv).join(',')),
      ];
      const csv = '\uFEFF' + lines.join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (report.title || activeReport || 'report').replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.download = `MY_ERP_${safeName}_${dateFrom}_to_${dateTo}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
  });

  return (
    <div
      dir={dir}
      className={
        isFullScreen
          ? 'fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950 p-2 sm:p-3 flex flex-col gap-2 overflow-hidden print:static print:inset-auto print:h-auto print:overflow-visible'
          : 'space-y-4'
      }
    >
      {/* Banner */}
      <div
        className={`no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 shadow-sm backdrop-blur ${
          isFullScreen ? 'px-3 py-2 rounded-xl shrink-0' : 'p-4 sm:p-5 rounded-2xl'
        }`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 transition"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <span className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center font-bold shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <h2 className={`${isFullScreen ? 'text-sm sm:text-base' : 'text-base sm:text-lg'} font-black text-slate-900 dark:text-white truncate`}>
              {activeReport === 'item_wise_profit'
                ? t('Item-Wise Sale & Profit / Loss')
                : t('Enterprise Reports & Analytics Center')}
            </h2>
            {isFullScreen && (
              <select
                value={activeReport}
                onChange={(e) => setActiveReport(e.target.value as ReportKey)}
                className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-slate-900 dark:text-white max-w-[240px]"
              >
                {catalogFlat.map((item) => (
                  <option key={item.key} value={item.key}>
                    {t(item.label)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!isFullScreen && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t('35 financial, sales, profit, stock checking, transfer, card settlement & audit reports with Direct Print')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          {isFullScreen && (
            <>
              <CostVisibilityToggleButton compact />
              <TotalSaleProfitToggleButton compact />
            </>
          )}
          {canViewProfit && (
            <button
              type="button"
              onClick={() => setActiveReport(activeReport === 'item_wise_profit' ? 'sales_summary' : 'item_wise_profit')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                activeReport === 'item_wise_profit'
                  ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {activeReport === 'item_wise_profit' ? t('Sales Summary') : t('Item-Wise Sale')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsFullScreen((prev) => !prev)}
            title={isFullScreen ? t('Exit Full Screen (Esc)') : t('Full Screen')}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
              isFullScreen
                ? 'bg-amber-500 text-white border-amber-600 hover:bg-amber-600 shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'
            }`}
          >
            {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isFullScreen ? t('Exit Full Screen') : t('Full Screen')}</span>
          </button>
          <DocumentActionBar
            compact
            disabled={report.restricted}
            getTargetElement={() => reportPrintRef.current}
            documentNumber={`Report-${activeReport}-${getQatarTodayYmd()}`}
            branchName={reportBranchName}
            documentTitle={report.title}
            pdfFormat={isPortraitA4Report ? 'a4' : 'a4-landscape'}
            onPrint={() => setPrintPreviewOpen(true)}
          />
        </div>
      </div>

      {/* Report Selector + Filters + Table */}
      <div className={isFullScreen ? 'flex-1 min-h-0 flex flex-col gap-2' : 'grid grid-cols-1 lg:grid-cols-4 gap-4'}>
        {/* Left Catalog (hidden in Full Screen for maximum table space) */}
        {!isFullScreen && (
          <div className="no-print lg:col-span-1 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-3 max-h-[680px] overflow-y-auto shadow-sm">
            {REPORT_CATALOG.map((group) => (
              <div key={group.group} className="space-y-0.5">
                <div className="text-[10px] font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-400 px-2 py-1">{t(group.group)}</div>
                {group.items.map((item) => {
                  const locked = (item.profitRestricted && !canViewProfit) || (item.driverBlocked && isDriver);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveReport(item.key)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold ${isRtl ? 'text-right' : 'text-left'} transition ${
                        activeReport === item.key
                          ? 'bg-cyan-600 text-white shadow-sm'
                          : locked
                          ? 'text-slate-400 dark:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="truncate">{t(item.label)}</span>
                      {locked && <Lock className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0 ms-1" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Right Report Canvas */}
        <div className={isFullScreen ? 'flex-1 min-h-0 flex flex-col gap-2' : 'lg:col-span-3 space-y-3'}>
          {/* Compact Filter Bar: Branch Selector + Category Filter + Date Controls + Search */}
          <div className="no-print p-2.5 sm:p-3 bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl shadow-sm space-y-2 text-xs shrink-0">
            {/* Row 1: Branch Selector + Category Filter + Search */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Branch Selector */}
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1">
                <GitBranch className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <select
                  aria-label={t('Branch')}
                  disabled={!canSelectBranch}
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="bg-transparent text-base md:text-xs font-bold text-slate-900 dark:text-white focus:outline-none disabled:opacity-75 max-w-[180px]"
                >
                  {canViewAllBranches && <option value="ALL">{t('All Branches')}</option>}
                  {authorizedBranches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name} ({br.branchCode})
                    </option>
                  ))}
                </select>
              </div>

              {/* Category Filter (All, Mobile, Watch, General Accessories, Mobile Repairing) */}
              <div className="flex flex-wrap items-center bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5 gap-0.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'mobile', label: 'Mobile' },
                    { id: 'watch', label: 'Watch' },
                    { id: 'general_accessories', label: 'General Accessories' },
                    { id: 'repairing', label: 'Mobile Repairing' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setDeptFilter(cat.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                      deptFilter === cat.id
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t(cat.label)}
                  </button>
                ))}
              </div>

              {/* Live Search */}
              <div className="flex items-center gap-1.5 flex-1 min-w-[160px] bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('Filter item code, name, GB/RAM, invoice...')}
                  className="bg-transparent text-base md:text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none w-full"
                />
              </div>
            </div>

            {/* Row 2: Date Mode (Single / From-To) + Quick Presets (Today / Yesterday / All) + Inputs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/70">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
              {/* Mode Switch */}
              <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5 gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    const anchor = dateFrom || dateTo || '';
                    setDateMode('single');
                    setDateFrom(anchor);
                    setDateTo(anchor);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition ${
                    dateMode === 'single'
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('Single Date')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDateMode('range');
                    if (dateFrom && !dateTo) setDateTo(dateFrom);
                  }}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition ${
                    dateMode === 'range'
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('From / To')}
                </button>
              </div>

              {/* Quick Presets: Today, Yesterday, All Dates */}
              <button
                type="button"
                onClick={handleQuickToday}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                  isTodayActive
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Today')}
              </button>
              <button
                type="button"
                onClick={handleQuickYesterday}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                  isYesterdayActive
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Yesterday')}
              </button>
              <button
                type="button"
                onClick={handleQuickCurrentMonth}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                  isCurrentMonthActive
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Current Month')}
              </button>
              <button
                type="button"
                onClick={handleQuickPreviousMonth}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                  isPreviousMonthActive
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Previous Month')}
              </button>
              <button
                type="button"
                onClick={handleClearDates}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                  isAllDatesActive
                    ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
                    : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('All Dates')}
              </button>

              {/* Date Navigation & Pickers */}
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  title={t('Previous Day')}
                  onClick={() => handleShiftDay(-1)}
                  className="p-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
                {dateMode === 'single' ? (
                  <input
                    type="date"
                    aria-label={t('Single Date')}
                    value={dateFrom}
                    onChange={(e) => handleSelectSingleDate(e.target.value)}
                    className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono text-slate-900 dark:text-white ltr-keep"
                  />
                ) : (
                  <>
                    <input
                      type="date"
                      aria-label={t('Date From')}
                      value={dateFrom}
                      onChange={(e) => handleSelectRangeFrom(e.target.value)}
                      className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono text-slate-900 dark:text-white ltr-keep"
                    />
                    <span className="text-slate-500 text-[11px] font-semibold">{t('to')}</span>
                    <input
                      type="date"
                      aria-label={t('Date To')}
                      value={dateTo}
                      onChange={(e) => handleSelectRangeTo(e.target.value)}
                      className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono text-slate-900 dark:text-white ltr-keep"
                    />
                  </>
                )}
                <button
                  type="button"
                  title={t('Next Day')}
                  onClick={() => handleShiftDay(1)}
                  className="p-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {activeReport === 'party_monthly_statement' && (
              <div className="w-full flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <select value={selectedPartyId} onChange={(e) => setSelectedPartyId(e.target.value)} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white">
                  {activeParties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.type})</option>
                  ))}
                </select>
                <button type="button" onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"><ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /></button>
                <input type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white" />
                <button type="button" onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"><ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /></button>
              </div>
            )}

            {activeReport === 'supplier_credit_statement' && (
              <div className="w-full flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <select
                  value={selectedSupplierId}
                  onChange={(e) => setSelectedSupplierId(e.target.value)}
                  className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                >
                  {branchSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.phone})</option>
                  ))}
                </select>
                <button type="button" onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"><ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /></button>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                />
                <button type="button" onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))} className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"><ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /></button>
              </div>
            )}
          </div>

          {/* Report Table Area */}
          {report.restricted ? (
            <div className="p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-2 shadow-sm">
              <Lock className="w-10 h-10 text-amber-500 dark:text-amber-400 mx-auto" />
              <h3 className="text-base font-black text-slate-900 dark:text-white">{t('Confidential Owner / Admin Report')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('Owner Profit Block is active. Cost prices, margins, and audit reports are restricted to authorized admins.')}
              </p>
            </div>
          ) : (
            <div
              ref={reportPrintRef}
              className={`print-a4-report bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm print:bg-white print:text-slate-900 ${
                isFullScreen ? 'flex-1 min-h-0 flex flex-col' : ''
              }`}
            >
              <div className="px-3 pt-2 hidden print:block">
                <UnifiedPrintHeader
                  documentTitle={report.title}
                  branchId={selectedBranchId}
                  subtitle={
                    effectiveDateFrom || effectiveDateTo
                      ? effectiveDateFrom === effectiveDateTo
                        ? `Date: ${effectiveDateFrom}`
                        : `Period: ${effectiveDateFrom || '...'} → ${effectiveDateTo || '...'}`
                      : undefined
                  }
                  rightMeta={<div>Rows: <strong>{filteredRows.length}</strong></div>}
                />
              </div>
              {/* Report / Item-Wise Sale Header with Full Screen Toggle */}
              <div className="no-print px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <BarChart3 className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <h3 className="font-bold text-slate-900 dark:text-white text-xs print:text-slate-900 truncate">{report.title}</h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span className="ltr-keep">{filteredRows.length}</span> {t('rows')} • {t('Branch')}: {reportBranchName}
                    {effectiveDateFrom || effectiveDateTo
                      ? ` • ${effectiveDateFrom === effectiveDateTo ? effectiveDateFrom : `${effectiveDateFrom || '...'} → ${effectiveDateTo || '...'}`}`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFullScreen((prev) => !prev)}
                    title={isFullScreen ? t('Exit Full Screen (Esc)') : t('Full Screen')}
                    className="no-print inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 transition"
                  >
                    {isFullScreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                    <span className="hidden sm:inline">{isFullScreen ? t('Exit Full Screen') : t('Full Screen')}</span>
                  </button>
                </div>
              </div>

              {/* Top Summary Bar Above Table: Payment Method Totals + Qty / Cost / Sale + Compact Total Profit */}
              {showSummaryStrip && (
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 space-y-1.5 shrink-0">
                  {/* Payment Method Totals Row */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                    <div className="px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1.5">
                      <span className="font-sans text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-300">{t('Cash')}</span>
                      <strong className="text-emerald-700 dark:text-emerald-300 ltr-keep">QAR {summaryStrip.paymentTotals.cash.toFixed(2)}</strong>
                    </div>
                    <div className="px-2 py-1 rounded-md bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 flex items-center gap-1.5">
                      <span className="font-sans text-[9.5px] font-bold uppercase text-cyan-700 dark:text-cyan-300">{t('ATM / Card')}</span>
                      <strong className="text-cyan-800 dark:text-cyan-200 ltr-keep">QAR {summaryStrip.paymentTotals.card.toFixed(2)}</strong>
                    </div>
                    <div className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-1.5">
                      <span className="font-sans text-[9.5px] font-bold uppercase text-slate-500 dark:text-slate-400">{t('Bank Transfer')}</span>
                      <strong className="text-slate-800 dark:text-slate-200 ltr-keep">QAR {summaryStrip.paymentTotals.bank.toFixed(2)}</strong>
                    </div>
                    {summaryStrip.paymentTotals.credit > 0 && (
                      <div className="px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center gap-1.5">
                        <span className="font-sans text-[9.5px] font-bold uppercase text-amber-700 dark:text-amber-300">{t('Credit')}</span>
                        <strong className="text-amber-700 dark:text-amber-300 ltr-keep">QAR {summaryStrip.paymentTotals.credit.toFixed(2)}</strong>
                      </div>
                    )}
                  </div>

                  {/* Sales Metrics Row with Smaller, Compact Total Profit Chip */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[110px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {t('Total Qty')}
                      </span>
                      <span className="text-xs sm:text-sm font-black font-mono text-slate-900 dark:text-white tabular-nums ltr-keep">
                        {summaryStrip.totalQty}
                      </span>
                    </div>

                    <div className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {t('Total Cost')}
                      </span>
                      <span className="text-xs sm:text-sm font-black font-mono text-slate-800 dark:text-slate-200 tabular-nums ltr-keep">
                        {canViewCost ? `QAR ${summaryStrip.totalCost.toFixed(2)}` : MASKED_COST_TEXT}
                      </span>
                    </div>

                    <div className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        {t('Total Sale')}
                      </span>
                      <span className="text-xs sm:text-sm font-black font-mono text-cyan-700 dark:text-cyan-300 tabular-nums ltr-keep">
                        QAR {summaryStrip.totalSale.toFixed(2)}
                      </span>
                    </div>

                    {canViewTotalSaleProfit && (
                      <div
                        className={`flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                          summaryStrip.netProfitLoss < 0
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                        }`}
                      >
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wide ${
                            summaryStrip.netProfitLoss < 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {summaryStrip.netProfitLoss < 0 ? t('Total Loss') : t('Total Profit')}
                        </span>
                        <span
                          className={`text-xs sm:text-sm font-black font-mono tabular-nums ltr-keep ${
                            summaryStrip.netProfitLoss < 0
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {summaryStrip.netProfitLoss > 0
                            ? `QAR +${summaryStrip.netProfitLoss.toFixed(2)}`
                            : summaryStrip.netProfitLoss < 0
                            ? `QAR -${Math.abs(summaryStrip.netProfitLoss).toFixed(2)}`
                            : 'QAR 0.00'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Two-Month Side-by-Side Quick Comparison (Current Month vs Previous Month) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleQuickCurrentMonth}
                      className={`px-2.5 py-1.5 rounded-lg border text-left flex flex-wrap items-center justify-between gap-2 transition ${
                        isCurrentMonthActive
                          ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-500 ring-1 ring-cyan-400'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-cyan-400'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        {t('Current Month')} ({twoMonth.currentMonth})
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums ltr-keep">
                        <span className="font-bold text-cyan-700 dark:text-cyan-300">
                          {t('Sale')}: QAR {twoMonth.currentTotal.toFixed(2)}
                        </span>
                        {canViewTotalSaleProfit && (
                          <span
                            className={`font-black ${
                              twoMonthProfits.currentProfit < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {t('Profit')}: {twoMonthProfits.currentProfit >= 0 ? '+' : '-'}
                            {Math.abs(twoMonthProfits.currentProfit).toFixed(2)}
                          </span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleQuickPreviousMonth}
                      className={`px-2.5 py-1.5 rounded-lg border text-left flex flex-wrap items-center justify-between gap-2 transition ${
                        isPreviousMonthActive
                          ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-500 ring-1 ring-cyan-400'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-cyan-400'
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        {t('Previous Month')} ({twoMonth.previousMonth})
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums ltr-keep">
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {t('Sale')}: QAR {twoMonth.previousTotal.toFixed(2)}
                        </span>
                        {canViewTotalSaleProfit && (
                          <span
                            className={`font-black ${
                              twoMonthProfits.previousProfit < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {t('Profit')}: {twoMonthProfits.previousProfit >= 0 ? '+' : '-'}
                            {Math.abs(twoMonthProfits.previousProfit).toFixed(2)}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`print-a4-table-wrap overflow-auto print:max-h-none print:overflow-visible ${
                  isFullScreen ? 'flex-1 min-h-0' : 'max-h-[58vh]'
                }`}
              >
                <table className={`w-full border-collapse ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-semibold text-slate-600 dark:text-slate-300">
                    <tr>
                      {report.columns.map((col, i) => {
                        const colOffset = report.showItemWiseBranchCol ? 1 : 0;
                        const isNumCol = report.isItemWise && i >= 3 + colOffset;
                        const isProfitCol =
                          (report.isItemWise && i === 6 + colOffset) ||
                          String(col).toLowerCase().includes('profit');
                        return (
                          <th
                            key={i}
                            className={`border border-slate-200 dark:border-slate-700/80 whitespace-nowrap ${
                              isProfitCol ? 'px-1.5 py-1 text-[9px] w-[74px]' : 'px-2 py-1.5'
                            } ${isNumCol ? `${isRtl ? 'text-left' : 'text-right'} print-num-col` : ''}`}
                          >
                            {col}
                          </th>
                        );
                      })}
                      {report.isItemWise && (
                        <th className="no-print px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 whitespace-nowrap text-center">
                          {t('Bill')}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {filteredRows.map((row, idx) => {
                      const origIdx = matchedIndices[idx];
                      const rowInvoiceId = report.isItemWise && origIdx !== undefined ? report.rowInvoiceIds?.[origIdx] || null : null;
                      const colOffset = report.showItemWiseBranchCol ? 1 : 0;
                      return (
                        <tr
                          key={idx}
                          tabIndex={0}
                          data-erp-nav-row="true"
                          className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none transition"
                        >
                          {row.map((cell, cIdx) => {
                            const isInvoiceCol = report.isItemWise && cIdx === 0;
                            const isBranchCol = Boolean(report.isItemWise && report.showItemWiseBranchCol && cIdx === 1);
                            const isItemCodeCol = report.isItemWise && cIdx === 1 + colOffset;
                            const isItemNameCol = report.isItemWise && cIdx === 2 + colOffset;
                            const isItemWiseNum = report.isItemWise && cIdx >= 3 + colOffset;
                            const isItemWiseProfit = report.isItemWise && cIdx === 6 + colOffset;
                            const parsedNum = isItemWiseProfit ? parseFloat(String(cell)) : NaN;
                            const profitTone = isItemWiseProfit
                              ? parsedNum < 0
                                ? 'text-rose-600 dark:text-rose-400 font-bold text-[10px]'
                                : 'text-emerald-700 dark:text-emerald-400 font-bold text-[10px]'
                              : isBranchCol
                              ? 'text-slate-500 dark:text-slate-400 font-sans text-[9.5px] font-medium'
                              : isItemNameCol
                              ? 'text-slate-900 dark:text-slate-100 font-sans font-medium'
                              : 'text-slate-700 dark:text-slate-200';
                            return (
                              <td
                                key={cIdx}
                                className={`${isItemWiseProfit ? 'px-1.5 py-0.5 w-[74px]' : 'px-2 py-1'} border border-slate-200 dark:border-slate-800 print:text-slate-800 ${profitTone} ${
                                  isItemWiseNum
                                    ? `${isRtl ? 'text-left' : 'text-right'} tabular-nums whitespace-nowrap print-num-col`
                                    : isItemNameCol
                                    ? 'whitespace-normal break-words print-desc-col'
                                    : isInvoiceCol || isBranchCol || isItemCodeCol
                                    ? 'whitespace-nowrap'
                                    : ''
                                }`}
                              >
                                {isInvoiceCol && rowInvoiceId ? (
                                  <button
                                    type="button"
                                    onClick={() => setPrintInvoiceId(rowInvoiceId)}
                                    title={`${t('Print Bill')} — ${String(cell)}`}
                                    className="font-mono font-bold text-cyan-700 dark:text-cyan-400 hover:text-cyan-600 dark:hover:text-cyan-300 hover:underline focus:outline-none ltr-keep"
                                  >
                                    {cell}
                                  </button>
                                ) : (
                                  <span className="ltr-keep">{cell}</span>
                                )}
                              </td>
                            );
                          })}
                          {report.isItemWise && (
                            <td className="no-print px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 text-center whitespace-nowrap">
                              {rowInvoiceId ? (
                                <button
                                  type="button"
                                  onClick={() => setPrintInvoiceId(rowInvoiceId)}
                                  title={`${t('Print Bill')} (${String(row[0] || '')})`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-sans font-bold text-[10px] leading-tight shadow-xs transition"
                                >
                                  <Printer className="w-3 h-3 shrink-0" />
                                  <span>{t('Print Bill')}</span>
                                </button>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {filteredRows.length === 0 && (
                      <tr>
                        <td colSpan={Math.max(1, report.columns.length + (report.isItemWise ? 1 : 0))} className="text-center p-6 text-slate-500 font-sans">
                          {t('No records match the selected date range or filters.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {report.isItemWise && filteredRows.length > 0 && (
                    <tfoot className="bg-slate-100 dark:bg-slate-800/90 font-mono font-bold border-t-2 border-slate-300 dark:border-slate-700">
                      <tr>
                        <td
                          colSpan={3 + (report.showItemWiseBranchCol ? 1 : 0)}
                          className="px-2 py-1.5 border border-slate-200 dark:border-slate-700 text-[10.5px] uppercase font-sans text-slate-800 dark:text-slate-100"
                        >
                          {t('Total')} ({filteredRows.length} {t('items')})
                        </td>
                        <td className={`px-2 py-1.5 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap print-num-col ${isRtl ? 'text-left' : 'text-right'} text-slate-900 dark:text-white ltr-keep`}>
                          {summaryStrip.totalQty}
                        </td>
                        <td className={`px-2 py-1.5 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap print-num-col ${isRtl ? 'text-left' : 'text-right'} text-slate-800 dark:text-slate-200 ltr-keep`}>
                          {canViewCost ? summaryStrip.totalCost.toFixed(2) : MASKED_COST_TEXT}
                        </td>
                        <td className={`px-2 py-1.5 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap print-num-col ${isRtl ? 'text-left' : 'text-right'} text-cyan-700 dark:text-cyan-300 ltr-keep`}>
                          {summaryStrip.totalSale.toFixed(2)}
                        </td>
                        <td className={`px-1.5 py-1.5 border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap print-num-col ${isRtl ? 'text-left' : 'text-right'} ${summaryStrip.netProfitLoss < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'} ltr-keep`}>
                          {canViewTotalSaleProfit
                            ? summaryStrip.netProfitLoss > 0
                              ? `+${summaryStrip.netProfitLoss.toFixed(2)}`
                              : summaryStrip.netProfitLoss.toFixed(2)
                            : '—'}
                        </td>
                        <td className="no-print border border-slate-200 dark:border-slate-700" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Original Bill Print Modal (Epson TM-U220 Receipt + Standard Invoice/PDF Print) */}
      {printInvoiceRecord && (
        <InvoiceModal
          invoice={printInvoiceRecord}
          type="sale"
          currentUser={currentUser}
          onClose={() => setPrintInvoiceId(null)}
        />
      )}

      <ReportPrintPreviewModal
        isOpen={printPreviewOpen}
        documentTitle={report.title}
        branchTitle={reportBranchName}
        branchId={erpStore.activeBranchId === 'ALL' ? undefined : erpStore.activeBranchId}
        currentUser={currentUser}
        sourceRef={reportPrintRef}
        defaultOrientation={isPortraitA4Report ? 'portrait' : 'landscape'}
        dir={dir}
        onClose={() => setPrintPreviewOpen(false)}
      />
    </div>
  );
};
