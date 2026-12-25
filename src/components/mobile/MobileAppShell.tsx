import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  BarChart3,
  Barcode,
  Boxes,
  Eye,
  EyeOff,
  GitBranch,
  Home,
  LayoutGrid,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sun,
  UserCircle2,
  Users,
  Wallet,
  Watch,
  Wrench,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, ModuleId, SettingsSectionId } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility } from '../../contexts/CostVisibilityContext';
import { NotificationBell } from '../NotificationBell';
import { SoftwareBrandLogo } from '../SoftwareBrandLogo';
import { DesktopUpdateBanner } from '../DesktopUpdateBanner';
import { APP_VERSION } from '../../config/appVersion';
import { triggerMobileTapFeedback } from '../../utils/mobileHaptics';
import { MobileDashboardView } from './MobileDashboardView';
import { MobileSalesPosView } from './MobileSalesPosView';
import { MobilePurchaseView } from './MobilePurchaseView';
import { MobileInventoryView } from './MobileInventoryView';
import { MobilePartiesView } from './MobilePartiesView';
import { MobileAccountsView } from './MobileAccountsView';
import { MobileReportsView } from './MobileReportsView';
import { MobileRepairView } from './MobileRepairView';
import { MobileBarcodeView } from './MobileBarcodeView';
import { MobileAdminPortalView } from '../admin/MobileAdminPortalView';

export interface MobileAppShellProps {
  currentUser: EmployeeUser;
  activeModule: ModuleId;
  isAdmin: boolean;
  isDarkActive: boolean;
  openedBranchId: string | null;
  canStepBack?: boolean;
  canStepForward?: boolean;
  canAccess: (moduleId: ModuleId) => boolean;
  onNavigate: (moduleId: ModuleId, recordId?: string, options?: { settingsSection?: SettingsSectionId }) => void;
  onStepBack: () => void;
  onStepForward?: () => void;
  onRegisterOverlayBack?: (handler: (() => boolean) | null) => void;
  onOpenGlobalSearch: () => void;
  onToggleTheme: () => void;
  onQuickBranchSelect: (branchId: string) => void;
  onOpenBranch: (branchId: string) => void;
  onOpenSupervisorPortal?: (supervisorId?: string | null) => void;
  onOpenDriverPortal?: (driverId?: string | null) => void;
  onExitBranch: () => void;
  onRequestLogout: () => void;
  /** Renders any remaining specialized ERP modules (Settings, Staff HR, Daily Cash, Branches, etc.) */
  renderFallbackModule: () => React.ReactNode;
}

const MOBILE_ADMIN_VIEW_ONLY_MORE = new Set<ModuleId>([
  'sales_billing',
  'mobile_accessories',
  'watch_module',
  'mobile_repairing',
  'repair_service',
  'mobile_service',
  'purchase_management',
  'purchase_returns',
  'sales_returns',
  'inventory',
  'stock_checking',
  'stock_adjustments',
  'barcode_mgmt',
  'customers',
  'suppliers',
  'customer_dues',
  'supplier_payments',
  'party_statement',
  'supervisor_portal',
  'driver_portal',
  'driver_collection',
  'warranty_collection',
  'cashbook',
  'daily_cash',
  'recharge_management',
  'shop_money_access',
  'warranty_diary',
  'expenses',
  'employees',
  'salary_advance',
  'branch_management',
  'reports',
  'stock_history',
  'role_management',
  'settings',
  'audit_logs',
  'backup_restore',
  'about_me',
]);

export const MobileAppShell: React.FC<MobileAppShellProps> = ({
  currentUser,
  activeModule,
  isAdmin,
  isDarkActive,
  openedBranchId,
  canStepBack,
  canStepForward,
  canAccess,
  onNavigate,
  onStepBack,
  onStepForward,
  onRegisterOverlayBack,
  onOpenGlobalSearch,
  onToggleTheme,
  onQuickBranchSelect,
  onOpenBranch,
  onOpenSupervisorPortal,
  onOpenDriverPortal,
  onExitBranch,
  onRequestLogout,
  renderFallbackModule,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const { isCostRevealed, showCost, toggleCost } = useCostVisibility();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  // Mobile phones have no F11 key — show Cost & Selling Price by default on Mobile Web (toggleable via header Eye button)
  useEffect(() => {
    showCost();
  }, [showCost]);

  // Close open Mobile Bottom Sheets FIRST on App Back / Android Back / Browser Back
  useEffect(() => {
    if (!onRegisterOverlayBack) return;
    onRegisterOverlayBack(() => {
      if (isProfileOpen) {
        setIsProfileOpen(false);
        return true;
      }
      if (isMoreOpen) {
        setIsMoreOpen(false);
        return true;
      }
      return false;
    });
    return () => {
      onRegisterOverlayBack(null);
    };
  }, [onRegisterOverlayBack, isMoreOpen, isProfileOpen]);

  const isAdminViewOnly = isAdmin && !openedBranchId;
  const activeBranchId = erpStore.activeBranchId;
  const branchProfile =
    activeBranchId !== 'ALL' ? erpStore.getBranchProfile(activeBranchId) : null;
  const shopName = branchProfile?.shopName || erpStore.settings.shopNameEn || 'MY ERP SHOP';
  const branchLabel =
    activeBranchId === 'ALL'
      ? t('All Branches')
      : branchProfile?.branchName || erpStore.getBranchName(activeBranchId);
  const selectableBranches = erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false);

  const isHome = activeModule === 'dashboard';
  const isSales =
    activeModule === 'sales_billing' ||
    activeModule === 'invoice' ||
    activeModule === 'mobile_sales' ||
    activeModule === 'mobile_accessories' ||
    activeModule === 'watch_module' ||
    activeModule === 'watch_sales';
  const isPurchase =
    activeModule === 'purchase_management' ||
    activeModule === 'mobile_purchase' ||
    activeModule === 'watch_purchase';
  const isStock = activeModule === 'inventory';
  const isCustomers = activeModule === 'customers';
  const isSuppliers = activeModule === 'suppliers';
  const isAccounts = activeModule === 'cashbook' || activeModule === 'expenses';
  const isReports =
    activeModule === 'reports' ||
    activeModule === 'sales_reports' ||
    activeModule === 'profit_reports';
  const isRepair =
    activeModule === 'repair_service' ||
    activeModule === 'mobile_service' ||
    activeModule === 'mobile_repairing' ||
    activeModule === 'service_management';
  const isBarcode = activeModule === 'barcode_mgmt';

  const navItems: Array<{
    id: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    active: boolean;
    disabled?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      label: t('Home'),
      icon: Home,
      active: isHome,
      onClick: () => {
        setIsMoreOpen(false);
        onNavigate('dashboard');
      },
    },
    {
      id: 'sales',
      label: t('Sales'),
      icon: ShoppingBag,
      active: isSales,
      disabled: isAdminViewOnly,
      onClick: () => {
        setIsMoreOpen(false);
        if (isAdminViewOnly) {
          onNavigate('dashboard');
          return;
        }
        if (canAccess('sales_billing')) onNavigate('sales_billing');
      },
    },
    {
      id: 'purchase',
      label: t('Purchase'),
      icon: ShoppingCart,
      active: isPurchase,
      disabled: isAdminViewOnly,
      onClick: () => {
        setIsMoreOpen(false);
        if (isAdminViewOnly) {
          onNavigate('dashboard');
          return;
        }
        if (canAccess('purchase_management')) onNavigate('purchase_management');
      },
    },
    {
      id: 'stock',
      label: t('Stock'),
      icon: Boxes,
      active: isStock,
      disabled: isAdminViewOnly,
      onClick: () => {
        setIsMoreOpen(false);
        if (isAdminViewOnly) {
          onNavigate('dashboard');
          return;
        }
        if (canAccess('inventory')) onNavigate('inventory');
      },
    },
    {
      id: 'more',
      label: t('More'),
      icon: LayoutGrid,
      active: isMoreOpen || (!isHome && !isSales && !isPurchase && !isStock),
      onClick: () => setIsMoreOpen((v) => !v),
    },
  ];

  const allMoreModules: Array<{
    id: ModuleId;
    label: string;
    icon: React.FC<{ className?: string }>;
    color: string;
  }> = [
    { id: 'mobile_accessories', label: t('Mobile & Spare Parts'), icon: Boxes, color: 'bg-cyan-600' },
    { id: 'watch_module', label: t('Watches'), icon: Watch, color: 'bg-gradient-to-br from-amber-500 to-amber-700' },
    { id: 'mobile_repairing', label: t('Mobile Repairing'), icon: Wrench, color: 'bg-rose-600' },
    { id: 'mobile_service', label: t('Warranty Paper Creator'), icon: LayoutGrid, color: 'bg-purple-600' },
    { id: 'purchase_returns', label: t('Purchase Returns'), icon: Boxes, color: 'bg-orange-600' },
    { id: 'sales_returns', label: t('Sales Returns'), icon: Banknote, color: 'bg-rose-700' },
    { id: 'stock_checking', label: t('Stock Checking'), icon: Boxes, color: 'bg-indigo-700' },
    { id: 'stock_adjustments', label: t('Stock Adjust'), icon: Boxes, color: 'bg-amber-700' },
    { id: 'stock_history', label: t('Stock History'), icon: BarChart3, color: 'bg-slate-600' },
    { id: 'barcode_mgmt', label: t('Barcode'), icon: Barcode, color: 'bg-[#7D1747]' },
    { id: 'customers', label: t('Customers'), icon: Users, color: 'bg-sky-600' },
    { id: 'suppliers', label: t('Suppliers'), icon: Wallet, color: 'bg-blue-600' },
    { id: 'customer_dues', label: t('Customer Dues'), icon: Banknote, color: 'bg-amber-600' },
    { id: 'supplier_payments', label: t('Supplier Payments'), icon: Wallet, color: 'bg-emerald-700' },
    { id: 'party_statement', label: t('Statement of Account'), icon: BarChart3, color: 'bg-cyan-700' },
    { id: 'supervisor_portal', label: t('Supervisor Portal'), icon: Users, color: 'bg-pink-600' },
    { id: 'driver_portal', label: t('Driver Portal'), icon: Users, color: 'bg-emerald-600' },
    { id: 'driver_collection', label: t('Driver Collection'), icon: Users, color: 'bg-teal-700' },
    { id: 'warranty_collection', label: t('Warranty Collection'), icon: LayoutGrid, color: 'bg-sky-700' },
    { id: 'cashbook', label: t('Accounts'), icon: Banknote, color: 'bg-emerald-600' },
    { id: 'daily_cash', label: t('Cash Closing'), icon: Wallet, color: 'bg-teal-600' },
    { id: 'recharge_management', label: t('Recharge'), icon: Banknote, color: 'bg-fuchsia-600' },
    { id: 'shop_money_access', label: t('Shop Money'), icon: Banknote, color: 'bg-emerald-700' },
    { id: 'warranty_diary', label: t('Warranty Diary'), icon: LayoutGrid, color: 'bg-sky-700' },
    { id: 'expenses', label: t('Expenses'), icon: Wallet, color: 'bg-rose-600' },
    { id: 'employees', label: t('Staff & HR'), icon: UserCircle2, color: 'bg-amber-600' },
    { id: 'salary_advance', label: t('Salary & Advance'), icon: Banknote, color: 'bg-lime-700' },
    { id: 'branch_management', label: t('Branches'), icon: GitBranch, color: 'bg-cyan-600' },
    { id: 'reports', label: t('Reports'), icon: BarChart3, color: 'bg-indigo-600' },
    { id: 'role_management', label: t('Role Management'), icon: Settings, color: 'bg-purple-700' },
    { id: 'audit_logs', label: t('Audit Logs'), icon: BarChart3, color: 'bg-slate-700' },
    { id: 'backup_restore', label: t('Backup & Restore'), icon: Settings, color: 'bg-slate-600' },
    { id: 'settings', label: t('Settings'), icon: Settings, color: 'bg-slate-700' },
    { id: 'about_me', label: t('About Me'), icon: UserCircle2, color: 'bg-pink-700' },
  ];
  const isInsideBranchWorkspace = !isAdmin || Boolean(openedBranchId);
  const superAdminOverviewOnlyModules = new Set<ModuleId>(['employees', 'salary_advance', 'branch_management']);
  const moreModules = allMoreModules.filter(
    (m) =>
      canAccess(m.id) &&
      (!isAdminViewOnly || MOBILE_ADMIN_VIEW_ONLY_MORE.has(m.id)) &&
      (!isInsideBranchWorkspace || !superAdminOverviewOnlyModules.has(m.id))
  );

  const renderMobileScreen = () => {
    if (isHome) {
      if (isAdmin) {
        return (
          <MobileAdminPortalView
            currentUser={currentUser}
            openedBranchId={openedBranchId}
            canAccess={canAccess}
            onNavigate={onNavigate}
            onQuickBranchSelect={onQuickBranchSelect}
            onOpenBranch={onOpenBranch}
            onOpenSupervisorPortal={onOpenSupervisorPortal}
            onOpenDriverPortal={onOpenDriverPortal}
            onExitBranch={onExitBranch}
          />
        );
      }
      return (
        <MobileDashboardView
          currentUser={currentUser}
          canAccess={canAccess}
          onNavigate={onNavigate}
          onOpenGlobalSearch={onOpenGlobalSearch}
        />
      );
    }
    if (isSales) return <MobileSalesPosView currentUser={currentUser} />;
    if (isPurchase) return <MobilePurchaseView currentUser={currentUser} />;
    if (isStock) return <MobileInventoryView currentUser={currentUser} onNavigate={onNavigate} />;
    if (isCustomers) return <MobilePartiesView currentUser={currentUser} initialMode="customer" />;
    if (isSuppliers) return <MobilePartiesView currentUser={currentUser} initialMode="supplier" />;
    if (isAccounts) return <MobileAccountsView currentUser={currentUser} onNavigate={onNavigate} />;
    if (isReports) return <MobileReportsView currentUser={currentUser} />;
    if (isRepair) return <MobileRepairView currentUser={currentUser} />;
    if (isBarcode) return <MobileBarcodeView currentUser={currentUser} />;

    return (
      <div className="erp-mobile-module-host px-2 pt-2 pb-6">
        {renderFallbackModule()}
      </div>
    );
  };

  return (
    <div
      className="erp-mobile-shell text-slate-900 dark:text-slate-100 antialiased"
      dir={dir}
      data-erp-mobile-shell="true"
    >
      {/* Compact Liquid Glass Mobile Header */}
      <header className="erp-mobile-header no-print shrink-0 z-40 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            data-erp-mobile-home-btn="true"
            onClick={() => onNavigate('dashboard')}
            aria-label={t('Dashboard')}
            title={t('Dashboard')}
            className="w-8 h-8 rounded-xl bg-[#7D1747]/12 dark:bg-white/12 border border-[#7D1747]/20 dark:border-white/15 text-[#7D1747] dark:text-[#E9B7C8] flex items-center justify-center shrink-0 erp-m-tap shadow-xs"
          >
            <Home className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-erp-mobile-back-btn="true"
            onClick={onStepBack}
            disabled={!(canStepBack ?? (!isHome || Boolean(isAdmin && openedBranchId)))}
            aria-label={t('Back')}
            title={t('Back')}
            className="w-8 h-8 rounded-xl bg-[#7D1747]/12 dark:bg-white/12 border border-[#7D1747]/20 dark:border-white/15 text-[#7D1747] dark:text-[#E9B7C8] disabled:opacity-35 flex items-center justify-center shrink-0 erp-m-tap shadow-xs"
          >
            <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
          </button>
          <button
            type="button"
            data-erp-mobile-forward-btn="true"
            onClick={() => onStepForward?.()}
            disabled={!canStepForward}
            aria-label={t('Forward')}
            title={t('Forward')}
            className="w-8 h-8 rounded-xl bg-[#7D1747]/12 dark:bg-white/12 border border-[#7D1747]/20 dark:border-white/15 text-[#7D1747] dark:text-[#E9B7C8] disabled:opacity-35 flex items-center justify-center shrink-0 erp-m-tap shadow-xs"
          >
            <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
          </button>
          <div className="min-w-0 pl-0.5">
            <h1 className="text-xs font-black text-slate-900 dark:text-white truncate leading-tight">
              {shopName}
            </h1>
            <div className="text-[10px] font-bold text-[#7D1747] dark:text-[#E9B7C8] truncate leading-tight">
              {isAdmin && openedBranchId
                ? `ADMIN → ${branchLabel}`
                : isAdminViewOnly
                ? `${branchLabel} (${t('View Only')})`
                : branchLabel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleCost}
            aria-label={isCostRevealed ? t('Hide Cost') : t('Show Cost')}
            title={isCostRevealed ? t('Hide Cost') : t('Show Cost')}
            className={`w-8 h-8 rounded-xl flex items-center justify-center erp-m-tap ${
              isCostRevealed
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100/90 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300'
            }`}
          >
            {isCostRevealed ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onOpenGlobalSearch}
            aria-label={t('Global Search')}
            className="w-8 h-8 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center erp-m-tap"
          >
            <Search className="w-4 h-4" />
          </button>
          <NotificationBell currentUser={currentUser} onNavigate={onNavigate} />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDarkActive ? t('Light Mode') : t('Dark Mode')}
            className="w-9 h-9 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center erp-m-tap"
          >
            {isDarkActive ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[#7D1747]" />}
          </button>
          <button
            type="button"
            onClick={() => setIsProfileOpen(true)}
            aria-label={t('User Profile')}
            className="w-9 h-9 rounded-xl bg-[#7D1747] text-white font-black text-xs flex items-center justify-center shadow-xs erp-m-tap"
          >
            {(currentUser.name || 'U').slice(0, 1).toUpperCase()}
          </button>
        </div>
      </header>

      {/* Unified Live Update Notification Banner (Mobile Web & Android APK) */}
      <DesktopUpdateBanner
        currentUser={currentUser}
        onOpenUpdates={() =>
          onNavigate('settings', undefined, { settingsSection: 'desktop_updates' })
        }
      />

      {/* Main Scrollable Screen */}
      <main className="erp-mobile-main">{renderMobileScreen()}</main>

      {/* Fixed 5-Item Mobile Bottom Navigation */}
      <nav
        aria-label={t('Mobile Navigation')}
        data-erp-mobile-bottom-nav="true"
        className="erp-mobile-bottom-nav no-print grid grid-cols-5 gap-1"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              data-erp-mobile-nav={item.id}
              disabled={item.disabled}
              title={item.disabled ? t('Open a branch first to access transactions') : item.label}
              onClick={() => {
                if (!item.disabled) triggerMobileTapFeedback('tap');
                item.onClick();
              }}
              className={`min-h-[50px] rounded-2xl flex flex-col items-center justify-center gap-0.5 relative erp-m-tap ${
                item.disabled
                  ? 'text-slate-400 dark:text-slate-600 opacity-45 cursor-not-allowed'
                  : item.active
                  ? 'text-[#7D1747] dark:text-[#F8B4CB] bg-[#7D1747]/12 dark:bg-[#7D1747]/28 font-black shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 font-semibold'
              }`}
            >
              {item.active && !item.disabled && (
                <span className="absolute top-1 w-6 h-0.5 rounded-full bg-[#7D1747] dark:bg-[#F8B4CB]" />
              )}
              <Icon className={`w-5 h-5 transition-transform duration-150 ${item.active ? 'scale-110' : ''}`} />
              <span className="text-[10px] leading-tight truncate max-w-full px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* "More" Modules Bottom Sheet */}
      {isMoreOpen && (
        <div className="erp-m-sheet-backdrop" onClick={() => setIsMoreOpen(false)}>
          <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[#7D1747]" />
                {t('All ERP Modules')}
              </h3>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isAdminViewOnly && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                {t('View-Only Mode: Tap OPEN BRANCH on any branch card to unlock Sales, Purchase, Stock, and Cash transactions.')}
              </div>
            )}
            <div className="p-4 overflow-y-auto grid grid-cols-3 gap-2.5">
              {moreModules.map((mod) => {
                const Icon = mod.icon;
                const isModActive = activeModule === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      setIsMoreOpen(false);
                      if (mod.id === 'supervisor_portal' && onOpenSupervisorPortal) {
                        onOpenSupervisorPortal(null);
                        return;
                      }
                      if (mod.id === 'driver_portal' && onOpenDriverPortal) {
                        onOpenDriverPortal(null);
                        return;
                      }
                      onNavigate(mod.id);
                    }}
                    className={`erp-m-card erp-m-tap p-3 flex flex-col items-center justify-center gap-2 text-center min-h-[88px] ${
                      isModActive ? 'ring-2 ring-[#7D1747]' : ''
                    }`}
                  >
                    <span className={`w-10 h-10 rounded-2xl ${mod.color} text-white flex items-center justify-center shadow-sm`}>
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight line-clamp-2">
                      {mod.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* User Profile & Branch Switcher Bottom Sheet */}
      {isProfileOpen && (
        <div className="erp-m-sheet-backdrop" onClick={() => setIsProfileOpen(false)}>
          <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">{currentUser.name}</h3>
                <p className="text-[11px] text-slate-500 uppercase font-bold">{currentUser.role}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto">
              {isAdmin && (
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                    <GitBranch className="w-3.5 h-3.5" /> {t('Switch Active Branch')}
                  </label>
                  <select
                    value={activeBranchId}
                    onChange={(e) => {
                      onQuickBranchSelect(e.target.value);
                      setIsProfileOpen(false);
                    }}
                    className="erp-m-input"
                  >
                    <option value="ALL">{t('All Branches')}</option>
                    {selectableBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shopName || b.name} ({b.branchCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-slate-100/90 dark:bg-slate-800/80 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">
                  MY ERP SHOP · <span className="font-mono font-black text-slate-900 dark:text-white ltr-keep">v{APP_VERSION}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsProfileOpen(false);
                    onNavigate('settings', undefined, { settingsSection: 'desktop_updates' });
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#7D1747] text-white font-extrabold text-[11px] flex items-center gap-1 erp-m-tap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t('Updates')}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false);
                  onRequestLogout();
                }}
                className="w-full min-h-[46px] rounded-2xl bg-rose-600 text-white text-xs font-black flex items-center justify-center gap-2 erp-m-tap"
              >
                <LogOut className="w-4 h-4" />
                {t('Logout')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
