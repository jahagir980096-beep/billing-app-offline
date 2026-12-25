import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BarChart3,
  Barcode,
  Boxes,
  Calendar,
  ClipboardCheck,
  CreditCard,
  DatabaseBackup,
  Download,
  Eye,
  FileSpreadsheet,
  GitBranch,
  History,
  LayoutDashboard,
  Lock,
  LogIn,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import {
  EmployeeUser,
  ModuleId,
  PurchaseInvoice,
  SalesInvoice,
  SettingsSectionId,
} from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { isSuperAdmin } from '../../services/security';
import { getQatarMonthKey } from '../../utils/qatarDate';
import {
  SalesHistoryDatePreset,
  exportAdminRowsToCsv,
  getAdminBranchPerformance,
  getAdminDailyChartSeries,
  getAdminEmployeeSalesReport,
  getAdminMonthlyChartSeries,
  getAdminPortalKpis,
  getAdminPurchaseHistory,
  getAdminRolePortalsSummary,
  getAdminSalesHistory,
  getAllBranchesOverviewSummary,
} from '../../services/adminPortalAnalytics';
import { InvoiceModal } from '../InvoiceModal';
import { UnifiedPrintHeader } from '../UnifiedPrintHeader';
import { ReportPrintPreviewModal } from '../ReportPrintPreviewModal';
import { printElementInHiddenIframe } from '../../utils/directPrint';

export interface DesktopAdminPortalViewProps {
  currentUser: EmployeeUser;
  openedBranchId: string | null;
  canAccess: (moduleId: ModuleId) => boolean;
  onNavigate: (moduleId: ModuleId, recordId?: string, options?: { settingsSection?: SettingsSectionId }) => void;
  onQuickBranchSelect: (branchId: string) => void;
  onOpenBranch: (branchId: string) => void;
  onOpenSupervisorPortal?: (supervisorId?: string | null) => void;
  onOpenDriverPortal?: (driverId?: string | null) => void;
  onExitBranch: () => void;
}

type AdminTab = 'overview' | 'sales_history' | 'purchase_history' | 'reports' | 'branches';
type AdminReportKey =
  | 'daily_sales'
  | 'monthly_sales'
  | 'purchase'
  | 'net_profit'
  | 'cash_card'
  | 'tips'
  | 'stock'
  | 'customer_due'
  | 'supplier_due'
  | 'branch_wise'
  | 'employee_sales';

const VIEW_ONLY_ALLOWED_MODULES: ModuleId[] = [
  'supervisor_portal',
  'driver_portal',
  'branch_management',
  'barcode_mgmt',
  'reports',
  'backup_restore',
  'settings',
  'audit_logs',
];

export const DesktopAdminPortalView: React.FC<DesktopAdminPortalViewProps> = ({
  currentUser,
  openedBranchId,
  canAccess,
  onNavigate,
  onQuickBranchSelect,
  onOpenBranch,
  onOpenSupervisorPortal,
  onOpenDriverPortal,
  onExitBranch,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const { isCostRevealed, isTotalSaleProfitVisible } = useCostVisibility();
  const todayStr = useShopTodayYmd();
  const monthKey = getQatarMonthKey();
  const currency = erpStore.settings.currency || 'QAR';
  const isSuper = isSuperAdmin(currentUser.role);
  const activeBranchId = erpStore.activeBranchId;
  const isWorkingMode = Boolean(openedBranchId);
  const openedBranchObj = openedBranchId
    ? erpStore.branches.find((b) => erpStore.isSameBranch(b.id, openedBranchId))
    : null;
  const openedBranchName = openedBranchObj
    ? openedBranchObj.shopName || openedBranchObj.name
    : openedBranchId
    ? erpStore.getBranchName(openedBranchId)
    : '';

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');

  // Cash Sales History state
  const [salesPreset, setSalesPreset] = useState<SalesHistoryDatePreset>('today');
  const [salesCustomFrom, setSalesCustomFrom] = useState<string>(todayStr);
  const [salesCustomTo, setSalesCustomTo] = useState<string>(todayStr);
  const [salesSearch, setSalesSearch] = useState<string>('');

  // Purchase History state
  const [purchSupplierId, setPurchSupplierId] = useState<string>('ALL');
  const [purchFrom, setPurchFrom] = useState<string>(`${monthKey}-01`);
  const [purchTo, setPurchTo] = useState<string>(todayStr);
  const [purchSearch, setPurchSearch] = useState<string>('');

  // Reports state
  const [reportKey, setReportKey] = useState<AdminReportKey>('daily_sales');
  const [repFrom, setRepFrom] = useState<string>(`${monthKey}-01`);
  const [repTo, setRepTo] = useState<string>(todayStr);

  // Invoice detail preview modal
  const [viewingSale, setViewingSale] = useState<SalesInvoice | null>(null);
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseInvoice | null>(null);

  const reportPrintRef = useRef<HTMLDivElement>(null);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('supervisor_portal');
    erpStore.ensureModuleCollectionsBound('driver_portal');
    return erpStore.subscribe(() => setStoreTick((n) => n + 1));
  }, []);

  const authorizedBranches = useMemo(() => {
    const all = erpStore.branches.filter((b) => !b.isDeleted);
    if (isSuper) return all;
    const allowed = erpStore.getAuthorizedBranches(currentUser);
    return allowed.length > 0 ? allowed : all.filter((b) => erpStore.isSameBranch(b.id, currentUser.branchId));
  }, [currentUser, isSuper, storeTick]);

  const allowedBranchIds = useMemo(
    () => (isSuper ? undefined : authorizedBranches.map((b) => b.id)),
    [authorizedBranches, isSuper]
  );

  const allBranchesOverview = useMemo(
    () => getAllBranchesOverviewSummary(todayStr, monthKey, allowedBranchIds),
    [allowedBranchIds, monthKey, todayStr, storeTick]
  );

  const rolePortalsSummary = useMemo(
    () => getAdminRolePortalsSummary(),
    [storeTick]
  );

  const kpis = useMemo(
    () => getAdminPortalKpis(activeBranchId, todayStr, monthKey),
    [activeBranchId, monthKey, todayStr, storeTick]
  );

  const dailySeries = useMemo(
    () => getAdminDailyChartSeries(activeBranchId, 10, todayStr),
    [activeBranchId, todayStr, storeTick]
  );

  const monthlySeries = useMemo(
    () => getAdminMonthlyChartSeries(activeBranchId, 6, monthKey),
    [activeBranchId, monthKey, storeTick]
  );

  const salesHistory = useMemo(
    () =>
      getAdminSalesHistory({
        branchId: activeBranchId,
        preset: salesPreset,
        dateFrom: salesCustomFrom,
        dateTo: salesCustomTo,
        search: salesSearch,
        todayStr,
      }),
    [activeBranchId, salesCustomFrom, salesCustomTo, salesPreset, salesSearch, todayStr, storeTick]
  );

  const purchaseHistory = useMemo(
    () =>
      getAdminPurchaseHistory({
        branchId: activeBranchId,
        supplierId: purchSupplierId,
        dateFrom: purchFrom,
        dateTo: purchTo,
        search: purchSearch,
      }),
    [activeBranchId, purchFrom, purchSearch, purchSupplierId, purchTo, storeTick]
  );

  // Dedicated Reports-tab datasets strictly honoring repFrom -> repTo date filter
  const reportSalesHistory = useMemo(
    () =>
      getAdminSalesHistory({
        branchId: activeBranchId,
        preset: 'custom',
        dateFrom: repFrom,
        dateTo: repTo,
        todayStr,
      }),
    [activeBranchId, repFrom, repTo, todayStr, storeTick]
  );

  const reportPurchaseHistory = useMemo(
    () =>
      getAdminPurchaseHistory({
        branchId: activeBranchId,
        dateFrom: repFrom,
        dateTo: repTo,
      }),
    [activeBranchId, repFrom, repTo, storeTick]
  );

  const branchPerformance = useMemo(
    () => getAdminBranchPerformance(repFrom, repTo, allowedBranchIds),
    [allowedBranchIds, repFrom, repTo, storeTick]
  );

  const employeeSales = useMemo(
    () => getAdminEmployeeSalesReport(activeBranchId, repFrom, repTo),
    [activeBranchId, repFrom, repTo, storeTick]
  );

  const suppliers = useMemo(
    () => erpStore.getBranchSuppliers(activeBranchId).filter((s) => !s.isDeleted),
    [activeBranchId, storeTick]
  );

  const customersWithDue = useMemo(
    () =>
      erpStore
        .getBranchCustomers(activeBranchId)
        .filter((c) => !c.isDeleted && Number(c.currentBalance || 0) > 0.01),
    [activeBranchId, storeTick]
  );

  const suppliersWithDue = useMemo(
    () =>
      suppliers.filter(
        (s) => Math.abs(Math.min(0, erpStore.getBranchPartyBalance(s.id, activeBranchId))) > 0.01
      ),
    [activeBranchId, suppliers, storeTick]
  );

  const fmt = (val: number) =>
    `${currency} ${Number(val || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const activeSeries = chartMode === 'daily' ? dailySeries : monthlySeries;
  const maxChartVal = Math.max(
    1,
    ...activeSeries.map((pt) => Math.max(pt.salesNet, pt.purchaseTotal, Math.abs(pt.profit)))
  );

  // All Authorized Admin Functions:
  // In View-Only Overview Mode (!isWorkingMode), ONLY read-only/admin overview modules are shown;
  // All transaction/entry modules unlock ONLY after clicking OPEN BRANCH (Full Branch Working Mode).
  const adminFunctionLinks: Array<{
    id: string;
    moduleId: ModuleId;
    label: string;
    icon: React.FC<{ className?: string }>;
    color: string;
    settingsSection?: SettingsSectionId;
  }> = (
    [
      { id: 'fn-sup-portal', moduleId: 'supervisor_portal', label: t('Supervisor & Store Portal'), icon: Store, color: 'text-pink-700 bg-pink-50 dark:bg-pink-950/50' },
      { id: 'fn-drv-portal', moduleId: 'driver_portal', label: t('Driver Cash Portal'), icon: Truck, color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50' },
      { id: 'fn-branch', moduleId: 'branch_management', label: t('Branch Management'), icon: GitBranch, color: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-950/50' },
      { id: 'fn-sales', moduleId: 'sales_billing', label: t('Sales & POS'), icon: ShoppingBag, color: 'text-[#7D1747] bg-[#F8E9EF] dark:bg-[#7D1747]/30' },
      { id: 'fn-purchase', moduleId: 'purchase_management', label: t('Purchase'), icon: ShoppingCart, color: 'text-sky-600 bg-sky-50 dark:bg-sky-950/50' },
      { id: 'fn-inv', moduleId: 'inventory', label: t('Stock & Inventory'), icon: Boxes, color: 'text-fuchsia-600 bg-fuchsia-50 dark:bg-fuchsia-950/50' },
      { id: 'fn-barcode', moduleId: 'barcode_mgmt', label: t('Barcode'), icon: Barcode, color: 'text-[#7D1747] bg-[#F8E9EF] dark:bg-[#7D1747]/30' },
      { id: 'fn-cust', moduleId: 'customers', label: t('Customers'), icon: Users, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50' },
      { id: 'fn-supp', moduleId: 'suppliers', label: t('Suppliers'), icon: Wallet, color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/50' },
      { id: 'fn-cashbook', moduleId: 'cashbook', label: t('Accounts & Cash'), icon: Banknote, color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/50' },
      { id: 'fn-closing', moduleId: 'daily_cash', label: t('Daily Cash Closing'), icon: CreditCard, color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50' },
      { id: 'fn-reports', moduleId: 'reports', label: t('All 35 Reports'), icon: BarChart3, color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50' },
      { id: 'fn-repair', moduleId: 'repair_service', label: t('Mobile Repairing'), icon: Wrench, color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/50' },
      { id: 'fn-hr', moduleId: 'employees', label: t('Staff & HR'), icon: UserCheck, color: 'text-orange-600 bg-orange-50 dark:bg-orange-950/50' },
      { id: 'fn-money', moduleId: 'shop_money_access', label: t('Shop Money Access'), icon: ShieldCheck, color: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50' },
      { id: 'fn-warranty', moduleId: 'warranty_diary', label: t('Warranty Diary'), icon: ShieldCheck, color: 'text-sky-700 bg-sky-50 dark:bg-sky-950/50' },
      { id: 'fn-check', moduleId: 'stock_checking', label: t('Stock Checking'), icon: ClipboardCheck, color: 'text-indigo-700 bg-indigo-50 dark:bg-indigo-950/50' },
      { id: 'fn-adj', moduleId: 'stock_adjustments', label: t('Stock Adjustments'), icon: SlidersHorizontal, color: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50' },
      { id: 'fn-backup', moduleId: 'backup_restore', label: t('Backup & Restore'), icon: DatabaseBackup, color: 'text-slate-700 bg-slate-100 dark:bg-slate-800' },
      { id: 'fn-updates', moduleId: 'settings', label: t('Software Updates'), icon: RefreshCw, color: 'text-[#7D1747] bg-[#F8E9EF] dark:bg-[#7D1747]/30', settingsSection: 'software_updates' },
      { id: 'fn-settings', moduleId: 'settings', label: t('Settings'), icon: Settings, color: 'text-slate-700 bg-slate-100 dark:bg-slate-800' },
    ] as Array<{
      id: string;
      moduleId: ModuleId;
      label: string;
      icon: React.FC<{ className?: string }>;
      color: string;
      settingsSection?: SettingsSectionId;
    }>
  ).filter((fn) => canAccess(fn.moduleId) && (isWorkingMode || VIEW_ONLY_ALLOWED_MODULES.includes(fn.moduleId)));

  const handleExportActiveReportCsv = () => {
    const fileName = `admin-report-${reportKey}-${repFrom}-to-${repTo}.csv`;
    if (reportKey === 'branch_wise') {
      exportAdminRowsToCsv(
        fileName,
        ['Branch', 'Code', 'Sales Net', 'Purchase', 'Cash', 'Card Net', 'Monthly Profit'],
        branchPerformance.map((br) => [
          br.branchName,
          br.branchCode,
          br.salesNet.toFixed(2),
          br.purchaseTotal.toFixed(2),
          br.cashCollected.toFixed(2),
          br.cardNet.toFixed(2),
          br.monthlyProfit.toFixed(2),
        ])
      );
      return;
    }
    if (reportKey === 'employee_sales') {
      exportAdminRowsToCsv(
        fileName,
        ['Employee', 'Invoices', 'Cash', 'Card Net', 'Tips', 'Net Sales'],
        employeeSales.map((e) => [
          e.employeeName,
          e.invoiceCount,
          e.cashAmount.toFixed(2),
          e.cardAmount.toFixed(2),
          e.tipsAmount.toFixed(2),
          e.salesNet.toFixed(2),
        ])
      );
      return;
    }
    if (reportKey === 'customer_due') {
      exportAdminRowsToCsv(
        fileName,
        ['Customer', 'Phone', 'Outstanding Due'],
        customersWithDue.map((c) => [c.name, c.phone, Number(c.currentBalance || 0).toFixed(2)])
      );
      return;
    }
    if (reportKey === 'supplier_due') {
      exportAdminRowsToCsv(
        fileName,
        ['Supplier', 'Phone', 'Remaining Payable'],
        suppliersWithDue.map((s) => [
          s.name,
          s.phone,
          Math.abs(erpStore.getBranchPartyBalance(s.id, activeBranchId)).toFixed(2),
        ])
      );
      return;
    }
    if (reportKey === 'purchase') {
      exportAdminRowsToCsv(
        fileName,
        ['Purchase #', 'Supplier', 'Date', 'Qty', 'Purchase Amount', 'Paid', 'Remaining Due'],
        reportPurchaseHistory.rows.map((r) => [
          r.invoiceNumber,
          r.supplierName,
          r.date,
          r.quantity,
          r.purchaseAmount.toFixed(2),
          r.paidAmount.toFixed(2),
          r.remainingDue.toFixed(2),
        ])
      );
      return;
    }
    exportAdminRowsToCsv(
      fileName,
      ['Invoice #', 'Date', 'Customer', 'Cash', 'Card Net', 'Tips', 'Net Total'],
      reportSalesHistory.rows.map((r) => [
        r.invoiceNumber,
        r.date,
        r.customerName,
        r.cashAmount.toFixed(2),
        r.cardNetAmount.toFixed(2),
        r.tipsAmount.toFixed(2),
        r.totalAmount.toFixed(2),
      ])
    );
  };

  const handlePrintReport = () => {
    if (!reportPrintRef.current) return;
    setPrintPreviewOpen(true);
  };

  const handleExportSalesCsv = () => {
    exportAdminRowsToCsv(
      `sales-history-${salesPreset}-${todayStr}.csv`,
      ['Invoice #', 'Date', 'Time', 'Branch', 'Customer', 'Products', 'IMEI', 'Qty', 'Cash', 'Card Net', 'Tips', 'Total', 'Status'],
      salesHistory.rows.map((r) => [
        r.invoiceNumber,
        r.date,
        r.time,
        r.branchName,
        r.customerName,
        r.productNames,
        r.imeis,
        r.quantity,
        r.cashAmount.toFixed(2),
        r.cardNetAmount.toFixed(2),
        r.tipsAmount.toFixed(2),
        r.totalAmount.toFixed(2),
        r.paymentStatus,
      ])
    );
  };

  const handleExportPurchaseCsv = () => {
    exportAdminRowsToCsv(
      `purchase-history-${purchFrom}-to-${purchTo}.csv`,
      ['Purchase Invoice #', 'Supplier', 'Branch', 'Date', 'Time', 'Products', 'IMEI', 'Qty', 'Purchase Amount', 'Paid', 'Remaining Due'],
      purchaseHistory.rows.map((r) => [
        r.invoiceNumber,
        r.supplierName,
        r.branchName,
        r.date,
        r.time,
        r.productNames,
        r.imeis,
        r.quantity,
        r.purchaseAmount.toFixed(2),
        r.paidAmount.toFixed(2),
        r.remainingDue.toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-4 pb-6" dir={dir} data-erp-desktop-admin-portal="true">
      {/* Top Premium Liquid Glass Admin Header: Branch Working Mode OR View-Only Overview Mode */}
      <div
        className={`rounded-2xl p-4 border flex flex-wrap items-center justify-between gap-3 ${
          isWorkingMode
            ? 'bg-gradient-to-r from-[#4A102D] via-[#6D153F] to-[#4A102D] text-white border-[#E9B7C8]/30 shadow-lg'
            : 'liquid-glass-card border-[#E9B7C8]/60 dark:border-slate-700/70'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-md shrink-0 ${
              isWorkingMode
                ? 'bg-white/15 text-white border border-white/25'
                : 'bg-gradient-to-br from-[#4A102D] via-[#7D1747] to-[#A61E5E] text-white'
            }`}
          >
            <LayoutDashboard className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                data-erp-admin-mode-title="true"
                className={`text-lg font-black tracking-tight ${
                  isWorkingMode ? 'text-white' : 'text-slate-900 dark:text-white'
                }`}
              >
                {isWorkingMode
                  ? `ADMIN PORTAL → ${openedBranchName.toUpperCase()}`
                  : t('Admin Command Portal')}
              </h2>
              {isWorkingMode ? (
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-400/25 border border-emerald-300/50 text-emerald-100">
                  {t('Full Working Mode · Active')}
                </span>
              ) : (
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <Eye className="w-3 h-3" /> {t('View-Only Overview Mode')}
                </span>
              )}
            </div>
            <p className={`text-xs ${isWorkingMode ? 'text-[#F8E9EF]/90' : 'text-slate-500 dark:text-slate-400'}`}>
              {currentUser.name} · {erpStore.settings.shopNameEn} ·{' '}
              <span className="font-mono ltr-keep">{todayStr}</span>
            </p>
          </div>
        </div>

        {/* Mode Actions: Back to All Branches + Switch Branch (View Mode) + History Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {isWorkingMode && (
            <button
              type="button"
              data-erp-back-all-branches-btn="true"
              onClick={onExitBranch}
              className="px-3 py-2 rounded-xl bg-white text-[#4A102D] hover:bg-[#F8E9EF] text-xs font-black flex items-center gap-1.5 shadow-sm transition"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              {t('Back to All Branches')}
            </button>
          )}

          <div
            className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs ${
              isWorkingMode
                ? 'bg-white/15 border-white/25 text-white'
                : 'bg-white/85 dark:bg-slate-900/85 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white'
            }`}
          >
            <GitBranch className="w-4 h-4 shrink-0" />
            <span className="font-bold hidden sm:inline">
              {isWorkingMode ? t('Switch (View Mode)') : t('View Branch')}:
            </span>
            <select
              data-erp-admin-branch-selector="true"
              value={activeBranchId}
              onChange={(e) => {
                onQuickBranchSelect(e.target.value);
              }}
              className="bg-transparent font-black focus:outline-none"
            >
              {isSuper && <option value="ALL" className="text-slate-900 bg-white dark:bg-slate-900 dark:text-white">{t('All Branches')}</option>}
              {authorizedBranches.map((b) => (
                <option key={b.id} value={b.id} className="text-slate-900 bg-white dark:bg-slate-900 dark:text-white">
                  {b.shopName || b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            data-erp-sales-history-btn="true"
            onClick={() => setActiveTab('sales_history')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
              activeTab === 'sales_history'
                ? 'bg-[#7D1747] text-white shadow-sm ring-2 ring-white/40'
                : isWorkingMode
                ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                : 'bg-white/80 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:border-[#7D1747]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {t('Sales History')}
          </button>

          <button
            type="button"
            data-erp-purchase-history-btn="true"
            onClick={() => setActiveTab('purchase_history')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
              activeTab === 'purchase_history'
                ? 'bg-sky-600 text-white shadow-sm ring-2 ring-white/40'
                : isWorkingMode
                ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                : 'bg-white/80 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 hover:border-sky-500'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            {t('Purchase History')}
          </button>

          {canAccess('barcode_mgmt') && (
            <button
              type="button"
              data-erp-admin-barcode-btn="true"
              onClick={() => onNavigate('barcode_mgmt')}
              className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${
                isWorkingMode
                  ? 'bg-white/15 hover:bg-white/25 text-white border border-white/25'
                  : 'bg-[#7D1747] hover:bg-[#5E1438] text-white shadow-sm'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              {t('Barcode')}
            </button>
          )}
        </div>
      </div>

      {/* ALL BRANCHES – TOTAL SALES Dashboard + Dynamic Branch Cards (Shown in Overview Mode) */}
      {!isWorkingMode && activeTab === 'overview' && (
        <div className="space-y-4" data-erp-all-branches-overview="true">
          <div className="rounded-2xl p-4 bg-gradient-to-br from-[#4A102D] via-[#7D1747] to-[#5E1438] text-white shadow-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#F8B4CB]">
                  {t('ALL BRANCHES – TOTAL SALES')} ({allBranchesOverview.branches.length} {t('Branches')})
                </div>
                <div className="text-2xl font-black font-mono ltr-keep mt-0.5">
                  {fmt(allBranchesOverview.totalSales)}
                </div>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-100 text-xs font-bold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                {t('View-Only Mode: Click OPEN BRANCH on any branch below to create Sales, Purchases or Entries')}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono ltr-keep">
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Purchase')}</span><strong className="text-sm">{isCostRevealed ? fmt(allBranchesOverview.totalPurchase) : MASKED_COST_TEXT}</strong></div>
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Cash')}</span><strong className="text-sm">{fmt(allBranchesOverview.totalCashCollection)}</strong></div>
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Card')}</span><strong className="text-sm">{fmt(allBranchesOverview.totalCardCollection)}</strong></div>
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Invoices')}</span><strong className="text-sm">{allBranchesOverview.totalInvoices}</strong></div>
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Customer Due')}</span><strong className="text-sm">{fmt(allBranchesOverview.totalCustomerDue)}</strong></div>
              <div className="p-2.5 rounded-xl bg-white/12 border border-white/15"><span className="text-[10px] font-sans text-[#F8E9EF]/80 block">{t('Total Supplier Due')}</span><strong className="text-sm">{fmt(allBranchesOverview.totalSupplierDue)}</strong></div>
            </div>
          </div>

          {/* GROUP 1: BRANCHES PORTAL */}
          <div className="space-y-2.5" data-erp-portal-group="branches">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[#7D1747]/15 text-[#7D1747] dark:text-[#F8B4CB] flex items-center justify-center">
                  <GitBranch className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    {t('Branches Portal')} ({allBranchesOverview.branches.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Select any branch to monitor sales or click OPEN BRANCH to work inside it')}
                  </p>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {allBranchesOverview.branches.map((br) => (
                <div
                  key={br.branchId}
                  data-erp-branch-card={br.branchId}
                  className={`liquid-glass-card rounded-2xl p-4 space-y-3 border transition ${
                    erpStore.isSameBranch(activeBranchId, br.branchId)
                      ? 'border-[#7D1747] ring-1 ring-[#7D1747]/40'
                      : 'border-slate-200/80 dark:border-slate-700/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                        {br.branchName}
                      </h3>
                      <div className="text-[10.5px] font-mono text-slate-500 ltr-keep">
                        {br.branchCode} · {br.isActive ? t('Active') : t('Inactive')}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 ltr-keep">
                      {br.totalInvoices} {t('Inv')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono ltr-keep">
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t("Today's Sales")}</span><strong className="text-[#7D1747] dark:text-[#F8B4CB]">{fmt(br.todaySales)}</strong></div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t("Today's Purchase")}</span><strong>{isCostRevealed ? fmt(br.todayPurchase) : MASKED_COST_TEXT}</strong></div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Cash Collection')}</span><strong className="text-emerald-700 dark:text-emerald-400">{fmt(br.cashCollection)}</strong></div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Card Collection')}</span><strong className="text-indigo-700 dark:text-indigo-400">{fmt(br.cardCollection)}</strong></div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Branch Stock')}</span><strong>{br.branchStock} {t('Units')}</strong></div>
                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Cust / Supp Due')}</span><strong className="text-rose-600">{br.customerDue.toFixed(0)} / {br.supplierDue.toFixed(0)}</strong></div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onQuickBranchSelect(br.branchId)}
                      className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {t('View Only')}
                    </button>
                    <button
                      type="button"
                      data-erp-open-branch-btn={br.branchId}
                      onClick={() => onOpenBranch(br.branchId)}
                      className="flex-1 px-3 py-2 rounded-xl bg-gradient-to-r from-[#4A102D] to-[#7D1747] hover:opacity-95 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {t('OPEN BRANCH')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* GROUP 2: SUPERVISOR PORTALS (Grouped Separately for Admin Inspection) */}
          <div className="space-y-2.5" data-erp-portal-group="supervisors">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-pink-600/15 text-pink-700 dark:text-pink-300 flex items-center justify-center">
                  <Store className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    {t('Supervisor Portals')} ({rolePortalsSummary.supervisors.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Inspect every Supervisor’s cash receiving, vouchers, store payments & approvals')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-erp-open-all-supervisor-portal="true"
                onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(null) : onNavigate('supervisor_portal'))}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-pink-700 to-fuchsia-600 hover:opacity-95 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm"
              >
                <Store className="w-3.5 h-3.5" />
                {t('Open All Supervisor Portal')}
              </button>
            </div>

            {rolePortalsSummary.supervisors.length === 0 ? (
              <div className="liquid-glass-card rounded-2xl p-4 border border-pink-200/80 dark:border-pink-900/50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {t('No active Supervisor accounts yet. You can still open the Supervisor & Store Portal directly.')}
                </div>
                <button
                  type="button"
                  onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(null) : onNavigate('supervisor_portal'))}
                  className="px-3 py-2 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs font-black inline-flex items-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" /> {t('OPEN SUPERVISOR PORTAL')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {rolePortalsSummary.supervisors.map((sup) => (
                  <div
                    key={sup.userId}
                    data-erp-supervisor-portal-card={sup.userId}
                    className="liquid-glass-card rounded-2xl p-4 space-y-3 border border-pink-200/80 dark:border-pink-800/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">{sup.name}</h4>
                        <div className="text-[10.5px] font-mono text-slate-500 ltr-keep truncate">
                          @{sup.username || 'supervisor'} · {sup.branchScopeLabel}
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 shrink-0">
                        {t('Supervisor')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono ltr-keep">
                      <div className="p-2 rounded-xl bg-pink-50/70 dark:bg-pink-950/30">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Cash Received')}</span>
                        <strong className="text-emerald-700 dark:text-emerald-400">{fmt(sup.cashReceivedTotal)}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-pink-50/70 dark:bg-pink-950/30">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Pending Handovers')}</span>
                        <strong className="text-amber-700 dark:text-amber-400">
                          {sup.pendingHandoversCount} · {fmt(sup.pendingHandoversAmount)}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Vouchers Created')}</span>
                        <strong className="text-pink-700 dark:text-pink-300">
                          {sup.vouchersCreatedCount} · {fmt(sup.vouchersCreatedTotal)}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Store Payments')}</span>
                        <strong>
                          {sup.storePaymentsCount} · {fmt(sup.storePaymentsTotal)}
                        </strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-erp-open-supervisor-portal-btn={sup.userId}
                      onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(sup.userId) : onNavigate('supervisor_portal'))}
                      className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-[#8B0B52] to-pink-600 hover:opacity-95 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {t('OPEN SUPERVISOR PORTAL')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* GROUP 3: DRIVER PORTALS (Grouped Separately for Admin Inspection) */}
          <div className="space-y-2.5" data-erp-portal-group="drivers">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                  <Truck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                    {t('Driver Portals')} ({rolePortalsSummary.drivers.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Check every Driver’s branch cash collections, cash in hand, handovers & pending pickups')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-erp-open-all-driver-portal="true"
                onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(null) : onNavigate('driver_portal'))}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-600 hover:opacity-95 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-sm"
              >
                <Truck className="w-3.5 h-3.5" />
                {t('Open All Driver Portal')}
              </button>
            </div>

            {rolePortalsSummary.drivers.length === 0 ? (
              <div className="liquid-glass-card rounded-2xl p-4 border border-emerald-200/80 dark:border-emerald-900/50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {t('No active Driver accounts yet. You can still open the Driver Cash Portal directly.')}
                </div>
                <button
                  type="button"
                  onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(null) : onNavigate('driver_portal'))}
                  className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black inline-flex items-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" /> {t('OPEN DRIVER PORTAL')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {rolePortalsSummary.drivers.map((drv) => (
                  <div
                    key={drv.userId}
                    data-erp-driver-portal-card={drv.userId}
                    className="liquid-glass-card rounded-2xl p-4 space-y-3 border border-emerald-200/80 dark:border-emerald-800/60"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">{drv.name}</h4>
                        <div className="text-[10.5px] font-mono text-slate-500 ltr-keep truncate">
                          @{drv.username || 'driver'} · {drv.branchScopeLabel}
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                        {t('Driver')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono ltr-keep">
                      <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Cash Collected')}</span>
                        <strong className="text-emerald-700 dark:text-emerald-400">{fmt(drv.cashCollectedTotal)}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Cash In Hand')}</span>
                        <strong className="text-amber-700 dark:text-amber-400">{fmt(drv.cashInHandAmount)}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Handover Pending')}</span>
                        <strong className="text-indigo-700 dark:text-indigo-300">
                          {drv.handoverPendingCount} · {fmt(drv.handoverPendingAmount)}
                        </strong>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                        <span className="text-[9.5px] font-sans text-slate-500 block">{t('Completed Handovers')}</span>
                        <strong>
                          {drv.completedHandoversCount} · {fmt(drv.completedHandoversAmount)}
                        </strong>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-erp-open-driver-portal-btn={drv.userId}
                      onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(drv.userId) : onNavigate('driver_portal'))}
                      className="w-full px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-600 hover:opacity-95 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {t('OPEN DRIVER PORTAL')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'overview', label: t('Dashboard & Analytics'), icon: LayoutDashboard },
            { id: 'sales_history', label: t('Cash Sales History'), icon: History },
            { id: 'purchase_history', label: t('Purchase History'), icon: Receipt },
            { id: 'reports', label: t('Advanced Reports'), icon: BarChart3 },
            { id: 'branches', label: t('Branch Performance'), icon: GitBranch },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                active
                  ? 'bg-gradient-to-r from-[#4A102D] to-[#7D1747] text-white shadow-sm'
                  : 'liquid-glass-card text-slate-700 dark:text-slate-200 hover:text-[#7D1747]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW (10 LIVE KPIs + DAILY/MONTHLY CHARTS + BRANCH COMPARISON + ALL ADMIN FUNCTIONS) */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {/* 10 Live KPI Grid */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
            {[
              { id: 'kpi-sales', label: t("Today's Total Sales"), value: fmt(kpis.todaySalesNet), sub: `${kpis.todaySalesCount} ${t('Bills Today')}`, accent: 'border-l-[#7D1747]', onClick: () => setActiveTab('sales_history') },
              { id: 'kpi-purchase', label: t("Today's Total Purchase"), value: isCostRevealed ? fmt(kpis.todayPurchaseTotal) : MASKED_COST_TEXT, sub: `${kpis.todayPurchaseCount} ${t('Bills Today')}`, accent: 'border-l-sky-600', onClick: () => setActiveTab('purchase_history') },
              { id: 'kpi-cash', label: t('Cash in Hand'), value: fmt(kpis.cashInHand), sub: t('Live Cashbook'), accent: 'border-l-emerald-600', onClick: () => (isWorkingMode && canAccess('daily_cash') ? onNavigate('daily_cash') : (setReportKey('cash_card'), setActiveTab('reports'))) },
              { id: 'kpi-card', label: t('Card Collection'), value: fmt(kpis.cardNetToday), sub: `${t('Gross')}: ${kpis.cardGrossToday.toFixed(2)} · ${t('Tips')}: ${kpis.cardTipsToday.toFixed(2)}`, accent: 'border-l-indigo-600', onClick: () => (isWorkingMode && canAccess('daily_cash') ? onNavigate('daily_cash') : (setReportKey('cash_card'), setActiveTab('reports'))) },
              { id: 'kpi-profit', label: t('Monthly Net Profit'), value: isTotalSaleProfitVisible ? fmt(kpis.monthlyNetProfit) : MASKED_COST_TEXT, sub: monthKey, accent: 'border-l-amber-600', onClick: () => { setReportKey('net_profit'); setActiveTab('reports'); } },
              { id: 'kpi-stock', label: t('Total Stock Value'), value: isCostRevealed ? fmt(kpis.totalStockValue) : MASKED_COST_TEXT, sub: `${kpis.totalStockUnits.toLocaleString('en-US')} ${t('Units')}`, accent: 'border-l-fuchsia-600', onClick: () => (isWorkingMode && canAccess('inventory') ? onNavigate('inventory') : (setReportKey('stock'), setActiveTab('reports'))) },
              { id: 'kpi-cust-due', label: t('Customer Outstanding'), value: fmt(kpis.customerOutstanding), sub: t('Receivable'), accent: 'border-l-rose-600', onClick: () => (isWorkingMode && canAccess('customers') ? onNavigate('customers') : (setReportKey('customer_due'), setActiveTab('reports'))) },
              { id: 'kpi-supp-due', label: t('Supplier Outstanding'), value: fmt(kpis.supplierOutstanding), sub: t('Payable'), accent: 'border-l-slate-700', onClick: () => (isWorkingMode && canAccess('suppliers') ? onNavigate('suppliers') : (setReportKey('supplier_due'), setActiveTab('reports'))) },
              { id: 'kpi-sales-inv', label: t('Total Sales Invoices'), value: kpis.totalSalesInvoices.toLocaleString('en-US'), sub: `${kpis.todaySalesCount} ${t('Today')}`, accent: 'border-l-teal-600', onClick: () => setActiveTab('sales_history') },
              { id: 'kpi-purch-inv', label: t('Total Purchase Invoices'), value: kpis.totalPurchaseInvoices.toLocaleString('en-US'), sub: `${kpis.todayPurchaseCount} ${t('Today')}`, accent: 'border-l-cyan-600', onClick: () => setActiveTab('purchase_history') },
            ].map((card) => (
              <button
                key={card.id}
                type="button"
                data-erp-admin-kpi={card.id}
                onClick={card.onClick}
                className={`liquid-glass-card rounded-2xl p-3.5 border-l-4 ${card.accent} text-left hover:shadow-md transition`}
              >
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                  {card.label}
                </div>
                <div className="text-base font-black text-slate-900 dark:text-white font-mono ltr-keep mt-1 truncate">
                  {card.value}
                </div>
                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {card.sub}
                </div>
              </button>
            ))}
          </div>

          {/* Interactive Daily & Monthly Chart + Recent Transactions */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 liquid-glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#7D1747]" />
                    {chartMode === 'daily' ? t('Daily Sales vs Purchase Trend') : t('Monthly Sales vs Purchase Trend')}
                  </h3>
                  <p className="text-[11px] text-slate-500">{t('100% live ERP transactions for selected branch')}</p>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => setChartMode('daily')}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      chartMode === 'daily' ? 'bg-[#7D1747] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('Daily')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('monthly')}
                    className={`px-2.5 py-1 rounded-lg font-bold ${
                      chartMode === 'monthly' ? 'bg-[#7D1747] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('Monthly')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-6 sm:grid-cols-10 gap-2 items-end h-44 pt-4">
                {activeSeries.map((pt) => {
                  const salesH = Math.max(4, Math.round((pt.salesNet / maxChartVal) * 100));
                  const purchH = Math.max(4, Math.round((pt.purchaseTotal / maxChartVal) * 100));
                  return (
                    <div key={pt.key} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="flex items-end gap-1 h-32 w-full justify-center">
                        <div
                          title={`${pt.key} Sales: ${fmt(pt.salesNet)}`}
                          style={{ height: `${salesH}%` }}
                          className="w-2.5 sm:w-3.5 rounded-t-md bg-gradient-to-t from-[#4A102D] to-[#A61E5E]"
                        />
                        <div
                          title={`${pt.key} Purchase: ${fmt(pt.purchaseTotal)}`}
                          style={{ height: `${purchH}%` }}
                          className="w-2.5 sm:w-3.5 rounded-t-md bg-gradient-to-t from-sky-600 to-cyan-400"
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 ltr-keep">{pt.label}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-[11px] font-bold text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#7D1747]" /> {t('Net Sales')}</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-sky-500" /> {t('Purchase')}</span>
              </div>
            </div>

            {/* Recent Sales Transactions */}
            <div className="liquid-glass-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('Recent Transactions')}</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('sales_history')}
                  className="text-xs font-bold text-[#7D1747] dark:text-[#E9B7C8]"
                >
                  {t('Sales History')} →
                </button>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {salesHistory.rows.slice(0, 8).length === 0 ? (
                  <div className="text-xs text-slate-500 py-8 text-center">
                    {t('No transactions for selected period.')}
                  </div>
                ) : (
                  salesHistory.rows.slice(0, 8).map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setViewingSale(row.raw)}
                      className="w-full p-2.5 rounded-xl bg-white/75 dark:bg-slate-800/75 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2 text-left hover:border-[#7D1747] transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {row.customerName}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-500 ltr-keep truncate">
                          {row.invoiceNumber} · {row.time} · {row.paymentMethod.toUpperCase()}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono ltr-keep">
                        <div className="text-xs font-black text-emerald-700 dark:text-emerald-400">
                          {fmt(row.totalAmount)}
                        </div>
                        <div className="text-[10px] text-slate-400">{row.quantity} {t('qty')}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* All Authorized Admin Functions Grid */}
          <div className="liquid-glass-card rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              {t('All Authorized Admin Functions')} ({adminFunctionLinks.length})
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {adminFunctionLinks.map((fn) => {
                const Icon = fn.icon;
                return (
                  <button
                    key={fn.id}
                    type="button"
                    onClick={() =>
                      onNavigate(
                        fn.moduleId,
                        undefined,
                        fn.settingsSection ? { settingsSection: fn.settingsSection } : undefined
                      )
                    }
                    className="p-3 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 hover:border-[#7D1747] flex flex-col items-start gap-2 text-left transition"
                  >
                    <span className={`w-8 h-8 rounded-xl flex items-center justify-center ${fn.color}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight">
                      {fn.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CASH SALES HISTORY */}
      {activeTab === 'sales_history' && (
        <div className="liquid-glass-card rounded-2xl p-4 space-y-3" data-erp-admin-sales-history="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-[#7D1747]" />
                {t('Cash & Card Sales History')} ({salesHistory.rows.length})
              </h3>
              <p className="text-xs text-slate-500">
                {t('Click any invoice to view full details & unchanged Customer Copy')}
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportSalesCsv}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Export CSV')}
            </button>
          </div>

          {/* Preset Filters + Custom Date + Search */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'today', label: t('Today') },
                { id: 'yesterday', label: t('Yesterday') },
                { id: 'week', label: t('This Week') },
                { id: 'month', label: t('This Month') },
                { id: 'custom', label: t('Custom Date') },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSalesPreset(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  salesPreset === p.id
                    ? 'bg-[#7D1747] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}

            {salesPreset === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={salesCustomFrom}
                  onChange={(e) => setSalesCustomFrom(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep"
                />
                <span>→</span>
                <input
                  type="date"
                  value={salesCustomTo}
                  onChange={(e) => setSalesCustomTo(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep"
                />
              </div>
            )}

            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={salesSearch}
                onChange={(e) => setSalesSearch(e.target.value)}
                placeholder={t('Search Invoice#, Customer, Product, IMEI...')}
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs"
              />
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono ltr-keep">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80"><span className="text-[10px] font-sans text-slate-500 block">{t('Total Qty')}</span><strong>{salesHistory.totalQty}</strong></div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 dark:text-emerald-300 block">{t('Cash')}</span><strong className="text-emerald-700 dark:text-emerald-300">{fmt(salesHistory.totalCash)}</strong></div>
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40"><span className="text-[10px] font-sans text-indigo-700 dark:text-indigo-300 block">{t('Card Net')}</span><strong className="text-indigo-700 dark:text-indigo-300">{fmt(salesHistory.totalCardNet)}</strong></div>
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40"><span className="text-[10px] font-sans text-amber-700 dark:text-amber-300 block">{t('Tips')}</span><strong className="text-amber-700 dark:text-amber-300">{fmt(salesHistory.totalTips)}</strong></div>
            <div className="p-2.5 rounded-xl bg-[#F8E9EF] dark:bg-[#7D1747]/30"><span className="text-[10px] font-sans text-[#7D1747] dark:text-[#F8B4CB] block">{t('Net Revenue')}</span><strong className="text-[#7D1747] dark:text-[#F8B4CB]">{fmt(salesHistory.totalNet)}</strong></div>
          </div>

          {/* Sales History Data Grid */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-2.5 py-2 text-left">{t('Invoice #')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Date & Time')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Customer')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Product')}</th>
                  <th className="px-2.5 py-2 text-left">IMEI</th>
                  <th className="px-2.5 py-2 text-right">{t('Qty')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Cash')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Card')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Tips')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Total')}</th>
                  <th className="px-2.5 py-2 text-center">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-900/60">
                {salesHistory.rows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                      {t('No sales found for the selected filter.')}
                    </td>
                  </tr>
                ) : (
                  salesHistory.rows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setViewingSale(r.raw)}
                      className="cursor-pointer hover:bg-[#F8E9EF]/45 dark:hover:bg-[#7D1747]/20 transition"
                    >
                      <td className="px-2.5 py-2 font-mono font-bold text-[#7D1747] dark:text-[#E9B7C8] ltr-keep">{r.invoiceNumber}</td>
                      <td className="px-2.5 py-2 font-mono ltr-keep whitespace-nowrap">{r.date} {r.time}</td>
                      <td className="px-2.5 py-2 font-semibold">{r.customerName}</td>
                      <td className="px-2.5 py-2 max-w-[220px] truncate">{r.productNames}</td>
                      <td className="px-2.5 py-2 font-mono ltr-keep max-w-[140px] truncate">{r.imeis}</td>
                      <td className="px-2.5 py-2 text-right font-mono ltr-keep">{r.quantity}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-emerald-700 dark:text-emerald-400 ltr-keep">{r.cashAmount.toFixed(2)}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-indigo-700 dark:text-indigo-400 ltr-keep">{r.cardNetAmount.toFixed(2)}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-amber-700 dark:text-amber-400 ltr-keep">{r.tipsAmount.toFixed(2)}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-black ltr-keep">{r.totalAmount.toFixed(2)}</td>
                      <td className="px-2.5 py-2 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : r.paymentStatus === 'Partial'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}>
                          {t(r.paymentStatus)}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PURCHASE HISTORY */}
      {activeTab === 'purchase_history' && (
        <div className="liquid-glass-card rounded-2xl p-4 space-y-3" data-erp-admin-purchase-history="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Receipt className="w-4 h-4 text-sky-600" />
                {t('Purchase History')} ({purchaseHistory.rows.length})
              </h3>
              <p className="text-xs text-slate-500">{t('Click any purchase bill to open full details')}</p>
            </div>
            <button
              type="button"
              onClick={handleExportPurchaseCsv}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Export CSV')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={purchSupplierId}
              onChange={(e) => setPurchSupplierId(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-bold"
            >
              <option value="ALL">{t('All Suppliers')}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <input type="date" value={purchFrom} onChange={(e) => setPurchFrom(e.target.value)} className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep" />
            <span>→</span>
            <input type="date" value={purchTo} onChange={(e) => setPurchTo(e.target.value)} className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep" />
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={purchSearch}
                onChange={(e) => setPurchSearch(e.target.value)}
                placeholder={t('Search Invoice#, Supplier, Product, IMEI...')}
                className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono ltr-keep">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80"><span className="text-[10px] font-sans text-slate-500 block">{t('Total Qty')}</span><strong>{purchaseHistory.totalQty}</strong></div>
            <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40"><span className="text-[10px] font-sans text-sky-700 dark:text-sky-300 block">{t('Total Purchase')}</span><strong>{isCostRevealed ? fmt(purchaseHistory.totalPurchase) : MASKED_COST_TEXT}</strong></div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 dark:text-emerald-300 block">{t('Total Paid')}</span><strong>{isCostRevealed ? fmt(purchaseHistory.totalPaid) : MASKED_COST_TEXT}</strong></div>
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40"><span className="text-[10px] font-sans text-rose-700 dark:text-rose-300 block">{t('Remaining Due')}</span><strong className="text-rose-600">{isCostRevealed ? fmt(purchaseHistory.totalDue) : MASKED_COST_TEXT}</strong></div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                <tr>
                  <th className="px-2.5 py-2 text-left">{t('Purchase #')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Supplier')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Date & Time')}</th>
                  <th className="px-2.5 py-2 text-left">{t('Product')}</th>
                  <th className="px-2.5 py-2 text-left">IMEI</th>
                  <th className="px-2.5 py-2 text-right">{t('Qty')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Purchase Amt')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Paid')}</th>
                  <th className="px-2.5 py-2 text-right">{t('Remaining Due')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-900/60">
                {purchaseHistory.rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      {t('No purchases found for the selected filter.')}
                    </td>
                  </tr>
                ) : (
                  purchaseHistory.rows.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => setViewingPurchase(r.raw)}
                      className="cursor-pointer hover:bg-sky-50/60 dark:hover:bg-sky-950/30 transition"
                    >
                      <td className="px-2.5 py-2 font-mono font-bold text-sky-700 dark:text-sky-400 ltr-keep">{r.invoiceNumber}</td>
                      <td className="px-2.5 py-2 font-semibold">{r.supplierName}</td>
                      <td className="px-2.5 py-2 font-mono ltr-keep whitespace-nowrap">{r.date} {r.time}</td>
                      <td className="px-2.5 py-2 max-w-[220px] truncate">{r.productNames}</td>
                      <td className="px-2.5 py-2 font-mono ltr-keep max-w-[140px] truncate">{r.imeis}</td>
                      <td className="px-2.5 py-2 text-right font-mono ltr-keep">{r.quantity}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold ltr-keep">{isCostRevealed ? r.purchaseAmount.toFixed(2) : MASKED_COST_TEXT}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-emerald-700 dark:text-emerald-400 ltr-keep">{isCostRevealed ? r.paidAmount.toFixed(2) : MASKED_COST_TEXT}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-rose-600 ltr-keep">{isCostRevealed ? r.remainingDue.toFixed(2) : MASKED_COST_TEXT}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ADVANCED ADMIN REPORTS (ALL 11 REPORTS + PRINT + EXPORT) */}
      {activeTab === 'reports' && (
        <div className="liquid-glass-card rounded-2xl p-4 space-y-3" data-erp-admin-reports="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'daily_sales', label: t('Daily Sales') },
                  { id: 'monthly_sales', label: t('Monthly Sales') },
                  { id: 'purchase', label: t('Purchase') },
                  { id: 'net_profit', label: t('Net Profit') },
                  { id: 'cash_card', label: t('Cash & Card') },
                  { id: 'tips', label: t('Tips Report') },
                  { id: 'stock', label: t('Stock') },
                  { id: 'customer_due', label: t('Customer Due') },
                  { id: 'supplier_due', label: t('Supplier Due') },
                  { id: 'branch_wise', label: t('Branch-Wise') },
                  { id: 'employee_sales', label: t('Employee Sales') },
                ] as const
              ).map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => setReportKey(rep.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${
                    reportKey === rep.id
                      ? 'bg-[#7D1747] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {rep.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep" />
              <span>→</span>
              <input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono ltr-keep" />
              <button
                type="button"
                onClick={handlePrintReport}
                className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white font-bold flex items-center gap-1"
              >
                <Printer className="w-3.5 h-3.5" /> {t('Print / PDF')}
              </button>
              <button
                type="button"
                onClick={handleExportActiveReportCsv}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> {t('Export CSV')}
              </button>
              <button
                type="button"
                onClick={() => canAccess('reports') && onNavigate('reports')}
                className="px-3 py-1.5 rounded-xl bg-[#7D1747] text-white font-bold flex items-center gap-1"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> {t('Full 35 Reports')}
              </button>
            </div>
          </div>

          <div ref={reportPrintRef} data-erp-print-surface="true" className="p-3 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-3">
            <UnifiedPrintHeader
              printOnly
              documentTitle={`ADMIN REPORT — ${reportKey.replace(/_/g, ' ').toUpperCase()}`}
              subtitle={`${repFrom} to ${repTo}`}
              branchId={activeBranchId}
            />

            {(reportKey === 'daily_sales' || reportKey === 'monthly_sales' || reportKey === 'cash_card' || reportKey === 'tips') && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono ltr-keep">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><span className="text-[10px] font-sans text-slate-500 block">{t('Net Sales')}</span><strong>{fmt(reportSalesHistory.totalNet)}</strong></div>
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 block">{t('Cash Collection')}</span><strong>{fmt(reportSalesHistory.totalCash)}</strong></div>
                  <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40"><span className="text-[10px] font-sans text-indigo-700 block">{t('Card Net')}</span><strong>{fmt(reportSalesHistory.totalCardNet)}</strong></div>
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40"><span className="text-[10px] font-sans text-amber-700 block">{t('Total Tips')}</span><strong>{fmt(reportSalesHistory.totalTips)}</strong></div>
                </div>
                {reportKey === 'tips' && (
                  <div className="space-y-1.5">
                    {reportSalesHistory.rows.filter((r) => r.tipsAmount > 0).length === 0 ? (
                      <div className="text-slate-500 py-4 text-center text-xs">{t('No card tips recorded in this period.')}</div>
                    ) : (
                      reportSalesHistory.rows.filter((r) => r.tipsAmount > 0).map((r) => (
                        <div key={r.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between text-xs">
                          <span><strong>{r.invoiceNumber}</strong> · {r.date} · {r.tipsRecipient || t('Tip')}</span>
                          <span className="font-mono font-bold text-amber-700 ltr-keep">{fmt(r.tipsAmount)}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {reportKey === 'purchase' && (
              <div className="grid grid-cols-3 gap-2 text-xs font-mono ltr-keep">
                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40"><span className="text-[10px] font-sans text-sky-700 block">{t('Total Purchase')}</span><strong>{isCostRevealed ? fmt(reportPurchaseHistory.totalPurchase) : MASKED_COST_TEXT}</strong></div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 block">{t('Paid')}</span><strong>{isCostRevealed ? fmt(reportPurchaseHistory.totalPaid) : MASKED_COST_TEXT}</strong></div>
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40"><span className="text-[10px] font-sans text-rose-700 block">{t('Remaining Due')}</span><strong>{isCostRevealed ? fmt(reportPurchaseHistory.totalDue) : MASKED_COST_TEXT}</strong></div>
              </div>
            )}

            {reportKey === 'net_profit' && (
              <div className="grid grid-cols-3 gap-2 text-xs font-mono ltr-keep">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><span className="text-[10px] font-sans text-slate-500 block">{t('Monthly Net Revenue')}</span><strong>{fmt(kpis.monthlyRevenueNet)}</strong></div>
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40"><span className="text-[10px] font-sans text-rose-700 block">{t('Operating Expenses')}</span><strong>{fmt(kpis.monthlyExpenses)}</strong></div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 block">{t('Monthly Net Profit')}</span><strong className="text-emerald-700">{isTotalSaleProfitVisible ? fmt(kpis.monthlyNetProfit) : MASKED_COST_TEXT}</strong></div>
              </div>
            )}

            {reportKey === 'stock' && (
              <div className="grid grid-cols-2 gap-2 text-xs font-mono ltr-keep">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><span className="text-[10px] font-sans text-slate-500 block">{t('Total Units in Stock')}</span><strong>{kpis.totalStockUnits}</strong></div>
                <div className="p-3 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-950/40"><span className="text-[10px] font-sans text-fuchsia-700 block">{t('Total Stock Cost Value')}</span><strong>{isCostRevealed ? fmt(kpis.totalStockValue) : MASKED_COST_TEXT}</strong></div>
              </div>
            )}

            {reportKey === 'customer_due' && (
              <div className="space-y-1.5 text-xs">
                {customersWithDue.length === 0 ? (
                  <div className="text-slate-500 py-4 text-center">{t('No pending customer dues.')}</div>
                ) : (
                  customersWithDue.map((c) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between">
                      <span><strong>{c.name}</strong> ({c.phone})</span>
                      <span className="font-mono font-bold text-rose-600 ltr-keep">{fmt(c.currentBalance)}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {reportKey === 'supplier_due' && (
              <div className="space-y-1.5 text-xs">
                {suppliersWithDue.length === 0 ? (
                  <div className="text-slate-500 py-4 text-center">{t('No pending supplier dues.')}</div>
                ) : (
                  suppliersWithDue.map((s) => (
                    <div key={s.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between">
                      <span><strong>{s.name}</strong> ({s.phone})</span>
                      <span className="font-mono font-bold text-amber-700 ltr-keep">
                        {fmt(Math.abs(erpStore.getBranchPartyBalance(s.id, activeBranchId)))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {reportKey === 'branch_wise' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="px-2.5 py-2 text-left">{t('Branch')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Sales Net')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Purchase')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Cash')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Card Net')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Monthly Profit')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {branchPerformance.map((br) => (
                      <tr key={br.branchId}>
                        <td className="px-2.5 py-2 font-bold">{br.branchName} ({br.branchCode})</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(br.salesNet)}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{isCostRevealed ? fmt(br.purchaseTotal) : MASKED_COST_TEXT}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(br.cashCollected)}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(br.cardNet)}</td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-600 ltr-keep">
                          {isTotalSaleProfitVisible ? fmt(br.monthlyProfit) : MASKED_COST_TEXT}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {reportKey === 'employee_sales' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="px-2.5 py-2 text-left">{t('Employee')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Invoices')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Cash')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Card Net')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Tips')}</th>
                      <th className="px-2.5 py-2 text-right">{t('Net Sales')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {employeeSales.map((emp) => (
                      <tr key={emp.employeeName}>
                        <td className="px-2.5 py-2 font-bold">{emp.employeeName}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{emp.invoiceCount}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(emp.cashAmount)}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(emp.cardAmount)}</td>
                        <td className="px-2.5 py-2 text-right font-mono ltr-keep">{fmt(emp.tipsAmount)}</td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold ltr-keep">{fmt(emp.salesNet)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: BRANCH PERFORMANCE COMPARISON */}
      {activeTab === 'branches' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3" data-erp-admin-branches-compare="true">
          {branchPerformance.map((br) => (
            <div key={br.branchId} className="liquid-glass-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">{br.branchName}</h4>
                  <span className="text-[11px] font-mono text-slate-500 ltr-keep">{br.branchCode}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onQuickBranchSelect(br.branchId);
                    setActiveTab('overview');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#7D1747] text-white text-xs font-bold"
                >
                  {t('Switch Branch')}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-mono ltr-keep">
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[10px] font-sans text-slate-500 block">{t('Sales Net')}</span><strong>{fmt(br.salesNet)}</strong></div>
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[10px] font-sans text-slate-500 block">{t('Purchase')}</span><strong>{isCostRevealed ? fmt(br.purchaseTotal) : MASKED_COST_TEXT}</strong></div>
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40"><span className="text-[10px] font-sans text-emerald-700 block">{t('Monthly Profit')}</span><strong>{isTotalSaleProfitVisible ? fmt(br.monthlyProfit) : MASKED_COST_TEXT}</strong></div>
                <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70"><span className="text-[10px] font-sans text-slate-500 block">{t('Stock Units')}</span><strong>{br.stockUnits}</strong></div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Existing Invoice Modal (Customer Copy 100% Unchanged) */}
      {viewingSale && (
        <InvoiceModal
          isOpen
          onClose={() => setViewingSale(null)}
          invoice={viewingSale}
          type="sale"
          currentUser={currentUser}
        />
      )}
      {viewingPurchase && (
        <InvoiceModal
          isOpen
          onClose={() => setViewingPurchase(null)}
          invoice={viewingPurchase}
          type="purchase"
          currentUser={currentUser}
        />
      )}

      <ReportPrintPreviewModal
        isOpen={printPreviewOpen}
        documentTitle={`ADMIN REPORT — ${reportKey.replace(/_/g, ' ').toUpperCase()}`}
        branchTitle={activeBranchId === 'ALL' ? t('All Branches') : erpStore.getBranchName(activeBranchId)}
        branchId={activeBranchId === 'ALL' ? undefined : activeBranchId}
        currentUser={currentUser}
        sourceRef={reportPrintRef}
        defaultOrientation="landscape"
        dir={dir}
        onClose={() => setPrintPreviewOpen(false)}
      />
    </div>
  );
};
