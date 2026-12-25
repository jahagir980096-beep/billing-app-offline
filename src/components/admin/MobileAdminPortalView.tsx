import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  BarChart3,
  Barcode,
  Boxes,
  ClipboardCheck,
  CreditCard,
  DatabaseBackup,
  Download,
  Eye,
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

export interface MobileAdminPortalViewProps {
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

type MobileAdminTab = 'overview' | 'sales_history' | 'purchase_history' | 'reports';

const MOBILE_VIEW_ONLY_ALLOWED: ModuleId[] = [
  'supervisor_portal',
  'driver_portal',
  'branch_management',
  'barcode_mgmt',
  'reports',
  'backup_restore',
  'settings',
];

export const MobileAdminPortalView: React.FC<MobileAdminPortalViewProps> = ({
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

  const [tab, setTab] = useState<MobileAdminTab>('overview');
  const [salesPreset, setSalesPreset] = useState<SalesHistoryDatePreset>('today');
  const [salesFrom, setSalesFrom] = useState(todayStr);
  const [salesTo, setSalesTo] = useState(todayStr);
  const [salesSearch, setSalesSearch] = useState('');

  const [purchSupplierId, setPurchSupplierId] = useState('ALL');
  const [purchFrom, setPurchFrom] = useState(`${monthKey}-01`);
  const [purchTo, setPurchTo] = useState(todayStr);
  const [purchSearch, setPurchSearch] = useState('');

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
    () => getAdminDailyChartSeries(activeBranchId, 7, todayStr),
    [activeBranchId, todayStr, storeTick]
  );
  const salesHistory = useMemo(
    () =>
      getAdminSalesHistory({
        branchId: activeBranchId,
        preset: salesPreset,
        dateFrom: salesFrom,
        dateTo: salesTo,
        search: salesSearch,
        todayStr,
      }),
    [activeBranchId, salesFrom, salesPreset, salesSearch, salesTo, todayStr, storeTick]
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
  const branchPerf = useMemo(
    () => getAdminBranchPerformance(`${monthKey}-01`, todayStr, allowedBranchIds),
    [allowedBranchIds, monthKey, todayStr, storeTick]
  );
  const empSales = useMemo(
    () => getAdminEmployeeSalesReport(activeBranchId, `${monthKey}-01`, todayStr),
    [activeBranchId, monthKey, todayStr, storeTick]
  );
  const suppliers = useMemo(
    () => erpStore.getBranchSuppliers(activeBranchId).filter((s) => !s.isDeleted),
    [activeBranchId, storeTick]
  );

  const fmt = (val: number) =>
    `${currency} ${Number(val || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const maxBar = Math.max(1, ...dailySeries.map((p) => Math.max(p.salesNet, p.purchaseTotal)));

  const adminTools: Array<{
    id: string;
    moduleId: ModuleId;
    label: string;
    icon: React.FC<{ className?: string }>;
    color: string;
    settingsSection?: SettingsSectionId;
  }> = (
    [
      { id: 'm-sup', moduleId: 'supervisor_portal', label: t('Supervisor'), icon: Store, color: 'bg-pink-600' },
      { id: 'm-drv', moduleId: 'driver_portal', label: t('Driver'), icon: Truck, color: 'bg-emerald-600' },
      { id: 'm-br', moduleId: 'branch_management', label: t('Branches'), icon: GitBranch, color: 'bg-cyan-600' },
      { id: 'm-pos', moduleId: 'sales_billing', label: t('Sales POS'), icon: ShoppingBag, color: 'bg-[#7D1747]' },
      { id: 'm-pur', moduleId: 'purchase_management', label: t('Purchase'), icon: ShoppingCart, color: 'bg-sky-600' },
      { id: 'm-inv', moduleId: 'inventory', label: t('Inventory'), icon: Boxes, color: 'bg-fuchsia-600' },
      { id: 'm-bc', moduleId: 'barcode_mgmt', label: t('Barcode'), icon: Barcode, color: 'bg-[#7D1747]' },
      { id: 'm-cust', moduleId: 'customers', label: t('Customers'), icon: Users, color: 'bg-emerald-600' },
      { id: 'm-supp', moduleId: 'suppliers', label: t('Suppliers'), icon: Wallet, color: 'bg-blue-600' },
      { id: 'm-acc', moduleId: 'cashbook', label: t('Accounts'), icon: Banknote, color: 'bg-teal-600' },
      { id: 'm-cls', moduleId: 'daily_cash', label: t('Cash Closing'), icon: CreditCard, color: 'bg-indigo-600' },
      { id: 'm-rep', moduleId: 'repair_service', label: t('Repairing'), icon: Wrench, color: 'bg-rose-600' },
      { id: 'm-hr', moduleId: 'employees', label: t('Staff HR'), icon: UserCheck, color: 'bg-amber-600' },
      { id: 'm-mon', moduleId: 'shop_money_access', label: t('Shop Money'), icon: ShieldCheck, color: 'bg-emerald-700' },
      { id: 'm-war', moduleId: 'warranty_diary', label: t('Warranty'), icon: ShieldCheck, color: 'bg-sky-700' },
      { id: 'm-chk', moduleId: 'stock_checking', label: t('Stock Check'), icon: ClipboardCheck, color: 'bg-indigo-700' },
      { id: 'm-adj', moduleId: 'stock_adjustments', label: t('Adjustments'), icon: SlidersHorizontal, color: 'bg-orange-600' },
      { id: 'm-bkp', moduleId: 'backup_restore', label: t('Backup'), icon: DatabaseBackup, color: 'bg-slate-700' },
      { id: 'm-upd', moduleId: 'settings', label: t('Updates'), icon: RefreshCw, color: 'bg-[#7D1747]', settingsSection: 'desktop_updates' },
      { id: 'm-set', moduleId: 'settings', label: t('Settings'), icon: Settings, color: 'bg-slate-600' },
    ] as Array<{
      id: string;
      moduleId: ModuleId;
      label: string;
      icon: React.FC<{ className?: string }>;
      color: string;
      settingsSection?: SettingsSectionId;
    }>
  ).filter((item) => canAccess(item.moduleId) && (isWorkingMode || MOBILE_VIEW_ONLY_ALLOWED.includes(item.moduleId)));

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-admin-portal="true">
      {/* Top Admin Hero: Branch Working Mode OR All Branches Overview */}
      <div className="rounded-3xl p-3.5 bg-gradient-to-br from-[#4A102D] via-[#7D1747] to-[#5E1438] text-white shadow-lg space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/15 inline-flex items-center gap-1">
              {isWorkingMode ? t('Branch Working Mode') : <><Eye className="w-3 h-3" /> {t('View-Only Overview')}</>}
            </span>
            <h2 className="text-sm font-black truncate mt-1">
              {isWorkingMode ? `ADMIN PORTAL → ${openedBranchName.toUpperCase()}` : t('ALL BRANCHES – TOTAL SALES')}
            </h2>
            {!isWorkingMode && (
              <div className="text-xl font-black font-mono ltr-keep mt-0.5">
                {fmt(allBranchesOverview.totalSales)}
              </div>
            )}
          </div>
          <span className="text-[10px] font-mono bg-white/15 px-2 py-1 rounded-xl ltr-keep shrink-0">
            {todayStr}
          </span>
        </div>

        {isWorkingMode ? (
          <button
            type="button"
            data-erp-mobile-back-all-branches="true"
            onClick={onExitBranch}
            className="w-full min-h-[40px] rounded-2xl bg-white text-[#4A102D] text-xs font-black flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
            {t('Back to All Branches')}
          </button>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono ltr-keep">
            <div className="p-2 rounded-xl bg-white/12"><span className="text-[9px] font-sans text-[#F8E9EF]/80 block">{t('Purchase')}</span><strong>{isCostRevealed ? fmt(allBranchesOverview.totalPurchase) : MASKED_COST_TEXT}</strong></div>
            <div className="p-2 rounded-xl bg-white/12"><span className="text-[9px] font-sans text-[#F8E9EF]/80 block">{t('Cash')}</span><strong>{fmt(allBranchesOverview.totalCashCollection)}</strong></div>
            <div className="p-2 rounded-xl bg-white/12"><span className="text-[9px] font-sans text-[#F8E9EF]/80 block">{t('Card')}</span><strong>{fmt(allBranchesOverview.totalCardCollection)}</strong></div>
          </div>
        )}

        {/* Instant Mobile Branch Selector (View Mode) + Quick Barcode */}
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 flex items-center gap-2 bg-white/15 border border-white/25 rounded-2xl px-3 py-2">
            <GitBranch className="w-4 h-4 text-[#F8B4CB] shrink-0" />
            <select
              data-erp-mobile-admin-branch-selector="true"
              value={activeBranchId}
              onChange={(e) => {
                onQuickBranchSelect(e.target.value);
              }}
              className="flex-1 min-w-0 bg-transparent text-xs font-extrabold text-white focus:outline-none"
            >
              {isSuper && <option value="ALL" className="text-slate-900">{t('All Branches (View Mode)')}</option>}
              {authorizedBranches.map((b) => (
                <option key={b.id} value={b.id} className="text-slate-900">
                  {b.shopName || b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          </div>
          {canAccess('barcode_mgmt') && (
            <button
              type="button"
              data-erp-mobile-admin-barcode-btn="true"
              onClick={() => onNavigate('barcode_mgmt')}
              className="shrink-0 min-h-[38px] px-3 rounded-2xl bg-white text-[#4A102D] text-xs font-black flex items-center gap-1.5 shadow-sm erp-m-tap"
            >
              <Barcode className="w-3.5 h-3.5" />
              {t('Barcode')}
            </button>
          )}
        </div>
      </div>

      {/* Dynamic Mobile Grouped Portals: Branches + Supervisor Portals + Driver Portals */}
      {!isWorkingMode && tab === 'overview' && (
        <div className="space-y-3" data-erp-mobile-all-branches="true">
          {/* GROUP 1: BRANCHES */}
          <div className="space-y-2" data-erp-mobile-portal-group="branches">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {t('Branches Portal')} ({allBranchesOverview.branches.length})
              </h3>
              <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                <Lock className="w-3 h-3" /> {t('Open branch to bill')}
              </span>
            </div>
            {allBranchesOverview.branches.map((br) => (
              <div key={br.branchId} data-erp-mobile-branch-card={br.branchId} className="erp-m-card p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white truncate">{br.branchName}</div>
                    <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                      {br.branchCode} · {br.totalInvoices} {t('Inv')} · {br.branchStock} {t('Stock')}
                    </div>
                  </div>
                  <div className="text-right font-mono ltr-keep shrink-0">
                    <div className="text-xs font-black text-[#7D1747] dark:text-[#F8B4CB]">{fmt(br.todaySales)}</div>
                    <div className="text-[9.5px] text-slate-400">{t("Today's Sales")}</div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono ltr-keep">
                  <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Cash')}</span><strong className="text-emerald-600">{br.cashCollection.toFixed(2)}</strong></div>
                  <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Card')}</span><strong className="text-indigo-600">{br.cardCollection.toFixed(2)}</strong></div>
                  <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Cust/Supp Due')}</span><strong className="text-rose-600">{br.customerDue.toFixed(0)}/{br.supplierDue.toFixed(0)}</strong></div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onQuickBranchSelect(br.branchId)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 erp-m-tap"
                  >
                    <Eye className="w-3.5 h-3.5" /> {t('View')}
                  </button>
                  <button
                    type="button"
                    data-erp-mobile-open-branch-btn={br.branchId}
                    onClick={() => onOpenBranch(br.branchId)}
                    className="flex-1 min-h-[40px] rounded-xl bg-[#7D1747] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
                  >
                    <LogIn className="w-3.5 h-3.5" /> {t('OPEN BRANCH')}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* GROUP 2: SUPERVISOR PORTALS */}
          <div className="space-y-2" data-erp-mobile-portal-group="supervisors">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-pink-700 dark:text-pink-300 flex items-center gap-1">
                <Store className="w-3.5 h-3.5" /> {t('Supervisor Portals')} ({rolePortalsSummary.supervisors.length})
              </h3>
              <button
                type="button"
                onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(null) : onNavigate('supervisor_portal'))}
                className="text-[10.5px] font-black text-pink-700 dark:text-pink-300 underline"
              >
                {t('Open All')}
              </button>
            </div>
            {rolePortalsSummary.supervisors.length === 0 ? (
              <div className="erp-m-card p-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">{t('Supervisor & Store Portal')}</span>
                <button
                  type="button"
                  onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(null) : onNavigate('supervisor_portal'))}
                  className="px-3 py-2 rounded-xl bg-pink-600 text-white text-xs font-black"
                >
                  {t('OPEN')}
                </button>
              </div>
            ) : (
              rolePortalsSummary.supervisors.map((sup) => (
                <div key={sup.userId} data-erp-mobile-supervisor-card={sup.userId} className="erp-m-card p-3 space-y-2 border-l-4 border-l-pink-600">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-white truncate">{sup.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 ltr-keep truncate">{sup.branchScopeLabel}</div>
                    </div>
                    <span className="text-[9.5px] font-black uppercase px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300">
                      {t('Supervisor')}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono ltr-keep">
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Received')}</span><strong className="text-emerald-600">{sup.cashReceivedTotal.toFixed(0)}</strong></div>
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Pending')}</span><strong className="text-amber-600">{sup.pendingHandoversCount}</strong></div>
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Vouchers')}</span><strong className="text-pink-600">{sup.vouchersCreatedCount}</strong></div>
                  </div>
                  <button
                    type="button"
                    data-erp-mobile-open-supervisor-btn={sup.userId}
                    onClick={() => (onOpenSupervisorPortal ? onOpenSupervisorPortal(sup.userId) : onNavigate('supervisor_portal'))}
                    className="w-full min-h-[40px] rounded-xl bg-gradient-to-r from-[#8B0B52] to-pink-600 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
                  >
                    <LogIn className="w-3.5 h-3.5" /> {t('OPEN SUPERVISOR PORTAL')}
                  </button>
                </div>
              ))
            )}
          </div>

          {/* GROUP 3: DRIVER PORTALS */}
          <div className="space-y-2" data-erp-mobile-portal-group="drivers">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                <Truck className="w-3.5 h-3.5" /> {t('Driver Portals')} ({rolePortalsSummary.drivers.length})
              </h3>
              <button
                type="button"
                onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(null) : onNavigate('driver_portal'))}
                className="text-[10.5px] font-black text-emerald-700 dark:text-emerald-300 underline"
              >
                {t('Open All')}
              </button>
            </div>
            {rolePortalsSummary.drivers.length === 0 ? (
              <div className="erp-m-card p-3 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">{t('Driver Cash Portal')}</span>
                <button
                  type="button"
                  onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(null) : onNavigate('driver_portal'))}
                  className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black"
                >
                  {t('OPEN')}
                </button>
              </div>
            ) : (
              rolePortalsSummary.drivers.map((drv) => (
                <div key={drv.userId} data-erp-mobile-driver-card={drv.userId} className="erp-m-card p-3 space-y-2 border-l-4 border-l-emerald-600">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-white truncate">{drv.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 ltr-keep truncate">{drv.branchScopeLabel}</div>
                    </div>
                    <span className="text-[9.5px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                      {t('Driver')}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono ltr-keep">
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Collected')}</span><strong className="text-emerald-600">{drv.cashCollectedTotal.toFixed(0)}</strong></div>
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('In Hand')}</span><strong className="text-amber-600">{drv.cashInHandAmount.toFixed(0)}</strong></div>
                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70"><span className="text-[9px] font-sans text-slate-500 block">{t('Done')}</span><strong className="text-indigo-600">{drv.completedHandoversCount}</strong></div>
                  </div>
                  <button
                    type="button"
                    data-erp-mobile-open-driver-btn={drv.userId}
                    onClick={() => (onOpenDriverPortal ? onOpenDriverPortal(drv.userId) : onNavigate('driver_portal'))}
                    className="w-full min-h-[40px] rounded-xl bg-gradient-to-r from-emerald-700 to-teal-600 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
                  >
                    <LogIn className="w-3.5 h-3.5" /> {t('OPEN DRIVER PORTAL')}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 4 Admin Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-200/75 dark:bg-slate-800/80">
        {(
          [
            { id: 'overview', label: t('Admin'), icon: LayoutDashboard },
            { id: 'sales_history', label: t('Sales Hist'), icon: History },
            { id: 'purchase_history', label: t('Purch Hist'), icon: Receipt },
            { id: 'reports', label: t('Reports'), icon: BarChart3 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] rounded-xl text-[10.5px] font-extrabold flex flex-col items-center justify-center gap-0.5 erp-m-tap ${
                tab === item.id ? 'bg-[#7D1747] text-white shadow-sm' : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MOBILE ADMIN OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-3">
          {/* All Authorized Branch / Admin Functions Grid (AT THE TOP for 1-tap access) */}
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 px-0.5">
              {isWorkingMode ? t('Quick Actions') : t('All Admin Functions')} ({adminTools.length})
            </h3>
            <div className="grid grid-cols-4 gap-2">
              {adminTools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() =>
                      onNavigate(
                        tool.moduleId,
                        undefined,
                        tool.settingsSection ? { settingsSection: tool.settingsSection } : undefined
                      )
                    }
                    className="erp-m-card erp-m-tap py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 text-center min-h-[76px]"
                  >
                    <span className={`w-9 h-9 rounded-2xl ${tool.color} text-white flex items-center justify-center shadow-sm`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-bold text-slate-800 dark:text-slate-100 leading-tight line-clamp-2">
                      {tool.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 10 Live KPI Cards (Sales, Purchase, Cash, Stock — BELOW Quick Functions) */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'm-sales', label: t("Today's Sales"), value: fmt(kpis.todaySalesNet), sub: `${kpis.todaySalesCount} ${t('Bills')}`, onClick: () => setTab('sales_history') },
              { id: 'm-purch', label: t("Today's Purchase"), value: isCostRevealed ? fmt(kpis.todayPurchaseTotal) : MASKED_COST_TEXT, sub: `${kpis.todayPurchaseCount} ${t('Bills')}`, onClick: () => setTab('purchase_history') },
              { id: 'm-cash', label: t('Cash in Hand'), value: fmt(kpis.cashInHand), sub: t('Live Cashbook'), onClick: () => (isWorkingMode && canAccess('daily_cash') ? onNavigate('daily_cash') : setTab('reports')) },
              { id: 'm-card', label: t('Card Collection'), value: fmt(kpis.cardNetToday), sub: `${t('Tips')}: ${kpis.cardTipsToday.toFixed(2)}`, onClick: () => (isWorkingMode && canAccess('daily_cash') ? onNavigate('daily_cash') : setTab('reports')) },
              { id: 'm-profit', label: t('Monthly Profit'), value: isTotalSaleProfitVisible ? fmt(kpis.monthlyNetProfit) : MASKED_COST_TEXT, sub: monthKey, onClick: () => setTab('reports') },
              { id: 'm-stock', label: t('Stock Value'), value: isCostRevealed ? fmt(kpis.totalStockValue) : MASKED_COST_TEXT, sub: `${kpis.totalStockUnits} ${t('Units')}`, onClick: () => (isWorkingMode && canAccess('inventory') ? onNavigate('inventory') : setTab('reports')) },
              { id: 'm-cust', label: t('Customer Due'), value: fmt(kpis.customerOutstanding), sub: t('Receivable'), onClick: () => (isWorkingMode && canAccess('customers') ? onNavigate('customers') : setTab('reports')) },
              { id: 'm-supp', label: t('Supplier Due'), value: fmt(kpis.supplierOutstanding), sub: t('Payable'), onClick: () => (isWorkingMode && canAccess('suppliers') ? onNavigate('suppliers') : setTab('reports')) },
              { id: 'm-sinv', label: t('Sales Invoices'), value: String(kpis.totalSalesInvoices), sub: t('All Posted'), onClick: () => setTab('sales_history') },
              { id: 'm-pinv', label: t('Purchase Invoices'), value: String(kpis.totalPurchaseInvoices), sub: t('All Posted'), onClick: () => setTab('purchase_history') },
            ].map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={c.onClick}
                className="erp-m-card erp-m-tap p-3 text-left"
              >
                <div className="text-[10.5px] font-bold text-slate-500 truncate">{c.label}</div>
                <div className="text-sm font-black text-slate-900 dark:text-white font-mono ltr-keep truncate mt-1">
                  {c.value}
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">{c.sub}</div>
              </button>
            ))}
          </div>

          {/* 7-Day Live Mini Chart */}
          <div className="erp-m-card p-3 space-y-2">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[#7D1747]" />
              {t('7-Day Sales vs Purchase')}
            </div>
            <div className="grid grid-cols-7 gap-1.5 items-end h-28 pt-2">
              {dailySeries.map((pt) => (
                <div key={pt.key} className="flex flex-col items-center gap-1 h-full justify-end">
                  <div className="flex items-end gap-0.5 h-20">
                    <div style={{ height: `${Math.max(6, Math.round((pt.salesNet / maxBar) * 100))}%` }} className="w-2.5 rounded-t bg-[#7D1747]" />
                    <div style={{ height: `${Math.max(6, Math.round((pt.purchaseTotal / maxBar) * 100))}%` }} className="w-2.5 rounded-t bg-sky-500" />
                  </div>
                  <span className="text-[9px] font-mono text-slate-500 ltr-keep">{pt.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Branch Performance Summary */}
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 px-0.5">
              {t('Branch-Wise Performance')}
            </h3>
            {branchPerf.map((br) => (
              <button
                key={br.branchId}
                type="button"
                onClick={() => onQuickBranchSelect(br.branchId)}
                className="erp-m-card erp-m-tap w-full p-3 flex items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {br.branchName} ({br.branchCode})
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                    {br.salesInvoices} {t('Sales')} · {br.stockUnits} {t('Units')}
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono ltr-keep">
                  <div className="text-xs font-black text-[#7D1747] dark:text-[#E9B7C8]">{fmt(br.salesNet)}</div>
                  <div className="text-[10px] text-emerald-600 font-bold">
                    {isTotalSaleProfitVisible ? fmt(br.monthlyProfit) : MASKED_COST_TEXT}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: MOBILE CASH SALES HISTORY */}
      {tab === 'sales_history' && (
        <div className="space-y-2.5" data-erp-mobile-sales-history="true">
          <div className="flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar pb-0.5">
            {(
              [
                { id: 'today', label: t('Today') },
                { id: 'yesterday', label: t('Yesterday') },
                { id: 'week', label: t('This Week') },
                { id: 'month', label: t('This Month') },
                { id: 'custom', label: t('Custom') },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSalesPreset(p.id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold erp-m-tap ${
                  salesPreset === p.id ? 'bg-[#7D1747] text-white' : 'erp-m-card text-slate-700 dark:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {salesPreset === 'custom' && (
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={salesFrom} onChange={(e) => setSalesFrom(e.target.value)} className="erp-m-input min-h-[38px] py-1 text-xs font-mono ltr-keep" />
              <input type="date" value={salesTo} onChange={(e) => setSalesTo(e.target.value)} className="erp-m-input min-h-[38px] py-1 text-xs font-mono ltr-keep" />
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={salesSearch}
              onChange={(e) => setSalesSearch(e.target.value)}
              placeholder={t('Search Invoice#, Customer, Product, IMEI...')}
              className="erp-m-input pl-10"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono ltr-keep">
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Cash')}</span><strong className="text-emerald-600">{fmt(salesHistory.totalCash)}</strong></div>
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Card Net')}</span><strong className="text-indigo-600">{fmt(salesHistory.totalCardNet)}</strong></div>
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Tips')}</span><strong className="text-amber-600">{fmt(salesHistory.totalTips)}</strong></div>
          </div>

          <div className="space-y-2">
            {salesHistory.rows.length === 0 ? (
              <div className="erp-m-card p-6 text-center text-xs text-slate-500">
                {t('No sales found for selected period.')}
              </div>
            ) : (
              salesHistory.rows.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setViewingSale(r.raw)}
                  className="erp-m-card erp-m-tap w-full p-3 text-left space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black font-mono text-[#7D1747] dark:text-[#E9B7C8] ltr-keep">
                      {r.invoiceNumber}
                    </span>
                    <span className="text-xs font-black font-mono ltr-keep">{fmt(r.totalAmount)}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{r.customerName}</div>
                  <div className="text-[10.5px] text-slate-500 line-clamp-1">{r.productNames}</div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 ltr-keep pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span>{r.date} {r.time} · {t('Qty')}: {r.quantity}</span>
                    <span>{r.paymentStatus}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MOBILE PURCHASE HISTORY */}
      {tab === 'purchase_history' && (
        <div className="space-y-2.5" data-erp-mobile-purchase-history="true">
          <select
            value={purchSupplierId}
            onChange={(e) => setPurchSupplierId(e.target.value)}
            className="erp-m-input"
          >
            <option value="ALL">{t('All Suppliers')}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={purchFrom} onChange={(e) => setPurchFrom(e.target.value)} className="erp-m-input min-h-[38px] py-1 text-xs font-mono ltr-keep" />
            <input type="date" value={purchTo} onChange={(e) => setPurchTo(e.target.value)} className="erp-m-input min-h-[38px] py-1 text-xs font-mono ltr-keep" />
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={purchSearch}
              onChange={(e) => setPurchSearch(e.target.value)}
              placeholder={t('Search Invoice#, Supplier, Product, IMEI...')}
              className="erp-m-input pl-10"
            />
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono ltr-keep">
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Purchase')}</span><strong>{isCostRevealed ? fmt(purchaseHistory.totalPurchase) : MASKED_COST_TEXT}</strong></div>
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Paid')}</span><strong className="text-emerald-600">{isCostRevealed ? fmt(purchaseHistory.totalPaid) : MASKED_COST_TEXT}</strong></div>
            <div className="erp-m-card p-2"><span className="text-[9.5px] font-sans text-slate-500 block">{t('Due')}</span><strong className="text-rose-600">{isCostRevealed ? fmt(purchaseHistory.totalDue) : MASKED_COST_TEXT}</strong></div>
          </div>

          <div className="space-y-2">
            {purchaseHistory.rows.length === 0 ? (
              <div className="erp-m-card p-6 text-center text-xs text-slate-500">
                {t('No purchases found for selected filter.')}
              </div>
            ) : (
              purchaseHistory.rows.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setViewingPurchase(r.raw)}
                  className="erp-m-card erp-m-tap w-full p-3 text-left space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black font-mono text-sky-700 dark:text-sky-400 ltr-keep">{r.invoiceNumber}</span>
                    <span className="text-xs font-black font-mono ltr-keep">{isCostRevealed ? fmt(r.purchaseAmount) : MASKED_COST_TEXT}</span>
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{r.supplierName}</div>
                  <div className="text-[10.5px] text-slate-500 line-clamp-1">{r.productNames}</div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 ltr-keep pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span>{r.date} · {t('Qty')}: {r.quantity}</span>
                    <span className="text-rose-600 font-bold">{t('Due')}: {isCostRevealed ? r.remainingDue.toFixed(2) : MASKED_COST_TEXT}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MOBILE ADMIN REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-3" data-erp-mobile-admin-reports="true">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                if (!reportPrintRef.current) return;
                setPrintPreviewOpen(true);
              }}
              className="min-h-[42px] rounded-2xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 erp-m-tap"
            >
              <Printer className="w-4 h-4" /> {t('Print / PDF')}
            </button>
            <button
              type="button"
              onClick={() =>
                exportAdminRowsToCsv(
                  `admin-branch-report-${todayStr}.csv`,
                  ['Branch', 'Sales Net', 'Purchase', 'Cash', 'Card Net', 'Monthly Profit'],
                  branchPerf.map((b) => [
                    b.branchName,
                    b.salesNet.toFixed(2),
                    b.purchaseTotal.toFixed(2),
                    b.cashCollected.toFixed(2),
                    b.cardNet.toFixed(2),
                    b.monthlyProfit.toFixed(2),
                  ])
                )
              }
              className="min-h-[42px] rounded-2xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 erp-m-tap"
            >
              <Download className="w-4 h-4" /> {t('Export CSV')}
            </button>
          </div>

          <div ref={reportPrintRef} data-erp-print-surface="true" className="space-y-2.5">
            <UnifiedPrintHeader
              printOnly
              documentTitle="ADMIN EXECUTIVE SUMMARY REPORT"
              subtitle={`Month: ${monthKey}`}
              branchId={activeBranchId}
            />
            <div className="erp-m-card p-3.5 space-y-1.5 text-xs font-mono ltr-keep">
              <div className="font-sans font-extrabold text-slate-900 dark:text-white">{t('Monthly Profit & Collection')}</div>
              <div className="flex justify-between"><span>{t('Net Sales Revenue')}:</span><strong>{fmt(kpis.monthlyRevenueNet)}</strong></div>
              <div className="flex justify-between"><span>{t('Operating Expenses')}:</span><strong className="text-rose-600">-{fmt(kpis.monthlyExpenses)}</strong></div>
              <div className="flex justify-between text-sm font-black text-emerald-600 pt-1 border-t border-slate-200 dark:border-slate-700">
                <span>{t('Net Profit')}:</span>
                <span>{isTotalSaleProfitVisible ? fmt(kpis.monthlyNetProfit) : MASKED_COST_TEXT}</span>
              </div>
            </div>

            <div className="erp-m-card p-3.5 space-y-2">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">{t('Employee-Wise Sales')}</div>
              {empSales.length === 0 ? (
                <div className="text-xs text-slate-500">{t('No employee sales in this month.')}</div>
              ) : (
                empSales.map((e) => (
                  <div key={e.employeeName} className="flex items-center justify-between text-xs border-t border-slate-100 dark:border-slate-800 pt-1.5">
                    <span className="font-bold">{e.employeeName} ({e.invoiceCount})</span>
                    <span className="font-mono font-black text-[#7D1747] dark:text-[#E9B7C8] ltr-keep">{fmt(e.salesNet)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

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
        documentTitle={`ADMIN EXECUTIVE SUMMARY REPORT (${monthKey})`}
        branchTitle={activeBranchId === 'ALL' ? t('All Branches') : erpStore.getBranchName(activeBranchId)}
        branchId={activeBranchId === 'ALL' ? undefined : activeBranchId}
        currentUser={currentUser}
        sourceRef={reportPrintRef}
        defaultOrientation="portrait"
        dir={dir}
        onClose={() => setPrintPreviewOpen(false)}
      />
    </div>
  );
};
