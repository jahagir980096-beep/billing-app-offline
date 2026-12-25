import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  LayoutDashboard,
  ShoppingBag,
  Smartphone,
  Watch,
  Wrench,
  FileText,
  FileSpreadsheet,
  ShoppingCart,
  RotateCcw,
  Package,
  Users,
  Building2,
  HandCoins,
  ReceiptText,
  Truck,
  BookOpen,
  Wallet,
  CreditCard,
  UserCheck,
  Banknote,
  GitBranch,
  TrendingUp,
  History,
  Shield,
  Settings,
  FileSearch,
  DatabaseBackup,
  User,
  Lock,
  Menu,
  X,
  AlertTriangle,
  Sun,
  Moon,
  LogOut,
  Eye,
  EyeOff,
  Cloud,
  CloudOff,
  ArrowLeft,
  ArrowRight,
  PanelLeft,
  ShieldCheck,
  Languages,
  ClipboardCheck,
  ArrowLeftRight,
  Folder,
  Loader2,
  CheckCircle2,
  DatabaseBackup as BackupIcon,
  Radio,
  Coins,
  PackageCheck,
  RefreshCw,
  Search,
  Barcode,
} from 'lucide-react';
import { erpStore } from './services/erpStore';
import { CurrencyCode, EmployeeUser, Language, ModuleId, SettingsSectionId, ThemeMode } from './types/erp';
import { UI_LANGUAGES_ORDERED } from './i18n/translations';
import { UI_LANGUAGE_STORAGE_KEY, useLanguage } from './i18n/LanguageContext';
import { CostVisibilityProvider } from './contexts/CostVisibilityContext';
import { CancelGuardProvider } from './contexts/CancelGuardContext';
import { CancelConfirmDialog } from './components/CancelConfirmDialog';
import { applyUiFontStyle, applyUnifiedPrintStyle } from './services/unifiedPrintStyleService';
import { SoftwareBrandLogo, OFFICIAL_SOFTWARE_NAME } from './components/SoftwareBrandLogo';
import { clearAllViewStates } from './utils/viewStateRegistry';
import { CostVisibilityToggleButton, TotalSaleProfitToggleButton } from './components/CostVisibilityControls';
import {
  canUseLocalUpdateCenter,
  isAdminRole,
  isReadOnlySupervisor,
  isSuperAdmin,
  loadAuthSession,
  refreshAuthSession,
  saveAuthSession,
  updateAuthSessionBranch,
  clearAuthSession,
  DEFAULT_USER_PREFERENCES,
} from './services/security';
import { getQatarNowIso, getQatarTodayYmd } from './utils/qatarDate';
import { attachGlobalRowKeyboardNavigation } from './utils/keyboardNav';
import {
  dispatchErpShortcutAction,
  isEditableElement,
  matchErpShortcutEvent,
} from './utils/keyboardShortcuts';
import {
  ERP_BACK_LOCKED_DARK_CLASS,
  ERP_BACK_LOCKED_LIGHT_CLASS,
  ERP_ENTRY_LOCK_NOTICE,
} from './utils/erpToolbarTheme';
import { emitSaveStatus, clearSaveStatus } from './services/notifySave';
import {
  LocalBackupFolderStatus,
  buildFullBackupZipBytes,
  buildZipBackupFileName,
  getSavedLocalBackupFolder,
  hasRunDailySilentBackupToday,
  runDailySilentLocalBackup,
  saveSilentLocalAutoBackup,
  selectLocalBackupFolder,
  triggerLocalZipDownload,
  writeZipBackupToLocalFolder,
} from './services/localFolderBackup';
import {
  getDesktopExcelBackupBridge,
  runAutomaticDailyExcelBackup,
} from './services/dailyExcelBackupService';
import {
  isPopupBlockedError,
  redirectResultReady,
  getLastRedirectAuthNotice,
  clearLastRedirectAuthNotice,
} from './firebase';
import {
  MODULE_DISPLAY_LABELS,
  NavStackEntry,
  canGoBackInStack,
  createRootNavEntry,
  peekPreviousNavStep,
  popNavStep,
  pushNavStep,
} from './utils/navigationStack';

// Enterprise Components
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { SalesBillingView } from './components/SalesBillingView';
import { PurchaseManagementView } from './components/PurchaseManagementView';
import { ReturnsView } from './components/ReturnsView';
import { RepairServiceView } from './components/RepairServiceView';
import { MobileRepairingView } from './components/MobileRepairingView';
import { InventoryView } from './components/InventoryView';
import { BarcodeManagerView } from './components/BarcodeManagerView';
import { PartiesView } from './components/PartiesView';
import { PaymentVoucherView } from './components/PaymentVoucherView';
import { StatementOfAccountView } from './components/StatementOfAccountView';
import { DriverCollectionView } from './components/DriverCollectionView';
import { FinancialsView } from './components/FinancialsView';
import { DailyCashManagementView } from './components/DailyCashManagementView';
import { EmployeeManagementView } from './components/EmployeeManagementView';
import { StaffHrView } from './components/StaffHrView';
import { BranchManagementView } from './components/BranchManagementView';
import { ReportsView } from './components/ReportsView';
import { StockHistoryView } from './components/StockHistoryView';
import { SettingsView } from './components/SettingsView';
import { AuditLogsView } from './components/AuditLogsView';
import { AboutMeView } from './components/AboutMeView';
import { StockAdjustmentsView } from './components/StockAdjustmentsView';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SINGLE_BRANCH_MODE, MAX_ACTIVE_BRANCHES } from './config/offlineAppConfig';
import { ToastContainer } from './components/ToastContainer';
import { SaveStatusBar } from './components/SaveStatusBar';
import { DesktopUpdateBanner } from './components/DesktopUpdateBanner';
import { DesktopUpdatesPanel } from './components/DesktopUpdatesPanel';
import { registerActiveBillingGuard } from './services/appUpdateService';
import { DriverPortalView } from './components/DriverPortalView';
import { SupervisorStorePortalView } from './components/SupervisorStorePortalView';
import { WarrantyCollectionView } from './components/WarrantyCollectionView';
import { NoStockServiceView } from './components/NoStockServiceView';
import { StockCheckingView } from './components/StockCheckingView';
import { CloudLoadDiagnosticBanner } from './components/CloudLoadDiagnosticBanner';
import { RechargeManagementView } from './components/RechargeManagementView';
import { ShopMoneyAccessView } from './components/ShopMoneyAccessView';
import { WarrantyDiaryView } from './components/WarrantyDiaryView';
import { KeyboardShortcutsHelpModal } from './components/KeyboardShortcutsHelpModal';
import { GlobalErpSearchModal } from './components/GlobalErpSearchModal';
import { useMobileViewport } from './hooks/useMobileViewport';
import { MobileAppShell } from './components/mobile/MobileAppShell';
import { MobileSettingsView } from './components/mobile/MobileSettingsView';
import { DesktopAdminPortalView } from './components/admin/DesktopAdminPortalView';

interface MenuEntry {
  id: ModuleId;
  label: string;
  icon: React.FC<{ className?: string }>;
  highlight?: boolean;
  alwaysOn?: boolean;
  adminOnly?: boolean;
}

const FULLSCREEN_MODULES: ModuleId[] = [
  'sales_billing',
  'invoice',
  'mobile_sales',
  'watch_sales',
  'mobile_accessories',
  'watch_module',
  'mobile_repairing',
  'purchase_management',
  'mobile_purchase',
  'watch_purchase',
  'supplier_payments',
  'party_statement',
  'recharge_management',
  'inventory',
  'mobile_phones',
  'watches',
  'barcode_mgmt',
  'shop_money_access',
  'warranty_diary',
  'reports',
  'settings',
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [pendingSession, setPendingSession] = useState(() => loadAuthSession());
  const [currentUser, setCurrentUser] = useState<EmployeeUser | null>(() => {
    const sess = loadAuthSession();
    if (!sess) return null;
    const found = erpStore.employees.find((e) => e.id === sess.userId && e.status === 'active' && !e.isDeleted);
    if (found) {
      if (isAdminRole(found.role)) {
        const savedBr = sess.branchId || 'ALL';
        if (SINGLE_BRANCH_MODE) {
          const singleBr = erpStore.getDefaultBranchId(savedBr !== 'ALL' ? savedBr : undefined);
          erpStore.activeBranchId = singleBr;
          erpStore.openedBranchId = singleBr;
        } else if (savedBr === 'ALL') {
          erpStore.activeBranchId = 'ALL';
          erpStore.openedBranchId = null;
        } else {
          const canon = erpStore.resolveCanonicalBranchId(savedBr);
          erpStore.activeBranchId = canon;
          erpStore.openedBranchId = canon;
        }
      } else {
        const lockedBr = erpStore.getLockedBranchIdForUser(found, sess.branchId) || erpStore.getDefaultBranchId();
        erpStore.activeBranchId = lockedBr;
        erpStore.openedBranchId = null;
      }
      return found;
    }
    return null;
  });
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [guestThemeMode, setGuestThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = (localStorage.getItem('my_shop_erp_theme_mode') ||
        localStorage.getItem('my_shop_erp_guest_theme')) as ThemeMode | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {}
    return erpStore.settings.defaultThemeMode || 'dark';
  });
  const [isGlobalScannerOpen, setIsGlobalScannerOpen] = useState(false);
  const [isShortcutsHelpOpen, setIsShortcutsHelpOpen] = useState(false);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [superAdminSwitchOpen, setSuperAdminSwitchOpen] = useState(false);
  const [switchAdminUser, setSwitchAdminUser] = useState('');
  const [switchAdminPass, setSwitchAdminPass] = useState('');
  const [switchAdminShowPass, setSwitchAdminShowPass] = useState(false);
  const [switchAdminError, setSwitchAdminError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopSidebarVisible, setDesktopSidebarVisible] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('my_shop_erp_desktop_sidebar_visible');
      if (saved === 'false') return false;
    } catch {}
    return true;
  });
  const prevDesktopSidebarBeforeSettingsRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (activeModule === 'settings') {
      if (prevDesktopSidebarBeforeSettingsRef.current === null) {
        prevDesktopSidebarBeforeSettingsRef.current = desktopSidebarVisible;
      }
      if (desktopSidebarVisible) {
        setDesktopSidebarVisible(false);
      }
      setSidebarOpen(false);
    } else if (prevDesktopSidebarBeforeSettingsRef.current !== null) {
      const prev = prevDesktopSidebarBeforeSettingsRef.current;
      prevDesktopSidebarBeforeSettingsRef.current = null;
      setDesktopSidebarVisible(prev);
    }
  }, [activeModule]);
  const [navHistoryTick, setNavHistoryTick] = useState(0);
  const [accessBanner, setAccessBanner] = useState<string | null>(null);
  const [forcedLogoutNotice, setForcedLogoutNotice] = useState<string | null>(null);
  const [sessionRestoreStalled, setSessionRestoreStalled] = useState(false);
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSectionId | undefined>(undefined);
  const [isWorkspaceDirty, setIsWorkspaceDirty] = useState(false);
  const [isEntrySessionLocked, setIsEntrySessionLocked] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutStageMessage, setLogoutStageMessage] = useState<string>('');
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const { isMobileViewport } = useMobileViewport();
  const [localBackupState, setLocalBackupState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const [cloudBackupState, setCloudBackupState] = useState<'idle' | 'saving' | 'done' | 'queued' | 'error'>('idle');
  const [logoutFallbackReady, setLogoutFallbackReady] = useState(false);
  const logoutInProgressRef = useRef(false);
  const exitingIntentionallyRef = useRef(false);
  const sessionBranchRestoredForUserRef = useRef<string | null>(null);
  const navStackRef = useRef<NavStackEntry[]>([createRootNavEntry()]);
  const forwardStackRef = useRef<NavStackEntry[]>([]);
  const subViewStepBackRef = useRef<(() => boolean) | null>(null);
  const mobileOverlayStepBackRef = useRef<(() => boolean) | null>(null);
  const stepBackHandlerRef = useRef<(options?: { fromPopState?: boolean; confirmedClose?: boolean }) => void>(() => {});
  const openSalesInvoiceRef = useRef<() => void>(() => {});
  const sidebarAsideRef = useRef<HTMLElement | null>(null);
  const sidebarNavRef = useRef<HTMLDivElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const savedSidebarScrollTopRef = useRef<number>(0);
  const savedMobileSidebarScrollTopRef = useRef<number>(0);
  const lastClickedSidebarModuleRef = useRef<ModuleId | null>(null);
  const pendingSidebarFocusRestoreRef = useRef<boolean>(false);
  const moduleScrollPositionsRef = useRef<Record<string, number>>({});
  const pendingMainScrollRestoreRef = useRef<number | null>(null);
  const [branchExitConfirm, setBranchExitConfirm] = useState<{
    targetAction: 'dashboard' | 'switch_branch';
    targetBranchId?: string;
  } | null>(null);
  const [pendingNavConfirm, setPendingNavConfirm] = useState<{
    moduleId?: ModuleId;
    recordId?: string;
    settingsSection?: SettingsSectionId;
    fromSidebar?: boolean;
    isStepBack?: boolean;
  } | null>(null);
  const [pendingInventoryAction, setPendingInventoryAction] = useState<
    { mode: 'add_repairing' } | { mode: 'edit_repairing'; itemId: string } | null
  >(null);
  const [inventoryReturnToModule, setInventoryReturnToModule] = useState<ModuleId | null>(null);
  const [adminPortalTarget, setAdminPortalTarget] = useState<{
    type: 'supervisor' | 'driver';
    staffId: string | null;
  } | null>(null);
  const [portalExitConfirm, setPortalExitConfirm] = useState<'supervisor' | 'driver' | null>(null);
  const [, setTick] = useState(0);

  const applyDocumentTheme = (mode: ThemeMode) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const prefersDark = Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.dataset.theme = isDark ? 'dark' : 'light';
    root.style.colorScheme = isDark ? 'dark' : 'light';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#18202c' : '#EDF5F5');
    }
  };

  const persistLocalThemeMode = (next: ThemeMode) => {
    try {
      localStorage.setItem('my_shop_erp_theme_mode', next);
      localStorage.setItem('my_shop_erp_guest_theme', next);
    } catch {}
  };

  const handleSetGuestTheme = (next: ThemeMode) => {
    setGuestThemeMode(next);
    persistLocalThemeMode(next);
    applyDocumentTheme(next);
  };

  // Dynamic viewport size detection for responsive LCD/Desktop POS lock
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Auto-close mobile drawer when transitioning to desktop viewport
  useEffect(() => {
    if (viewportSize.width >= 1024 && sidebarOpen) {
      setSidebarOpen(false);
    }
  }, [viewportSize.width, sidebarOpen]);

  // Lock background page scroll cleanly when mobile sidebar drawer is open
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const shouldLock =
      Boolean(currentUser) &&
      currentUser?.role !== 'driver' &&
      !FULLSCREEN_MODULES.includes(activeModule) &&
      sidebarOpen &&
      viewportSize.width < 1024;

    if (!shouldLock) return;

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const htmlEl = document.documentElement;
    const bodyEl = document.body;

    const prevHtmlOverflow = htmlEl.style.overflow;
    const prevBodyOverflow = bodyEl.style.overflow;
    const prevBodyPosition = bodyEl.style.position;
    const prevBodyTop = bodyEl.style.top;
    const prevBodyLeft = bodyEl.style.left;
    const prevBodyRight = bodyEl.style.right;
    const prevBodyWidth = bodyEl.style.width;

    htmlEl.style.overflow = 'hidden';
    bodyEl.style.overflow = 'hidden';
    bodyEl.style.position = 'fixed';
    bodyEl.style.top = `-${scrollY}px`;
    bodyEl.style.left = '0';
    bodyEl.style.right = '0';
    bodyEl.style.width = '100%';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      htmlEl.style.overflow = prevHtmlOverflow;
      bodyEl.style.overflow = prevBodyOverflow;
      bodyEl.style.position = prevBodyPosition;
      bodyEl.style.top = prevBodyTop;
      bodyEl.style.left = prevBodyLeft;
      bodyEl.style.right = prevBodyRight;
      bodyEl.style.width = prevBodyWidth;
      window.scrollTo(0, scrollY);
    };
  }, [currentUser, activeModule, sidebarOpen, viewportSize.width]);

  // Initialize Firestore listeners & real-time store subscription + hydration-safe session recovery
  useEffect(() => {
    const initialSess = loadAuthSession();
    // If no saved session exists (Login screen), bind lightweight pre_auth master listeners immediately.
    // If a saved session exists, wait for fast local IndexedDB hydration so setSessionScope() binds directly
    // into the authenticated scope in ONE pass instead of binding pre_auth then tearing down and re-binding!
    if (!initialSess) {
      erpStore.initFirestoreSync();
    }
    const resolvePendingSession = () => {
      const sess = loadAuthSession();
      if (!sess) {
        setPendingSession(null);
        return;
      }
      if (!erpStore.offlineHydrated && !erpStore.initialized) return;
      const rawRecord = erpStore.employees.find((e) => e.id === sess.userId);
      // Fresh-browser fallback: if local IndexedDB had no employee record for this saved session yet,
      // initiate pre_auth cloud master sync now so the user record can hydrate from Firestore.
      if (!rawRecord && !erpStore.initialized) {
        erpStore.initFirestoreSync();
        return;
      }
      const found = rawRecord && rawRecord.status === 'active' && !rawRecord.isDeleted ? rawRecord : undefined;
      const versionMismatch =
        found &&
        typeof sess.sessionVersion === 'number' &&
        typeof found.sessionVersion === 'number' &&
        found.sessionVersion > sess.sessionVersion;
      const assignedBranchDeactivated =
        found &&
        !isAdminRole(found.role) &&
        (() => {
          const lockedBr = erpStore.getLockedBranchIdForUser(found, sess.branchId);
          return Boolean(lockedBr && !erpStore.isBranchOperational(lockedBr));
        })();

      if (found && !versionMismatch && !assignedBranchDeactivated) {
        // Restore persisted branch selection accurately on initial page load / refresh ONLY,
        // without overwriting live branch switches on subsequent store.notify() emissions!
        if (sessionBranchRestoredForUserRef.current !== found.id) {
          if (isAdminRole(found.role)) {
            const savedBr = sess.branchId || 'ALL';
            if (SINGLE_BRANCH_MODE) {
              const singleBr = erpStore.getDefaultBranchId(savedBr !== 'ALL' ? savedBr : undefined);
              erpStore.activeBranchId = singleBr;
              erpStore.openedBranchId = singleBr;
              updateAuthSessionBranch(singleBr);
            } else if (savedBr === 'ALL') {
              erpStore.activeBranchId = 'ALL';
              erpStore.openedBranchId = null;
            } else {
              const canon = erpStore.resolveCanonicalBranchId(savedBr);
              const existsActive = erpStore.branches.some((b) => b.id === canon && !b.isDeleted);
              if (existsActive) {
                erpStore.activeBranchId = canon;
                erpStore.openedBranchId = canon;
              } else if (erpStore.initialized) {
                erpStore.activeBranchId = 'ALL';
                erpStore.openedBranchId = null;
                updateAuthSessionBranch('ALL');
              } else {
                erpStore.activeBranchId = canon;
                erpStore.openedBranchId = canon;
              }
            }
          } else {
            const lockedBr = erpStore.getLockedBranchIdForUser(found, sess.branchId) || erpStore.getDefaultBranchId();
            erpStore.activeBranchId = lockedBr;
            erpStore.openedBranchId = null;
            updateAuthSessionBranch(lockedBr);
          }
          if (erpStore.initialized || erpStore.offlineHydrated) {
            sessionBranchRestoredForUserRef.current = found.id;
          }
        } else if (!isAdminRole(found.role)) {
          // Continuously enforce non-admin lock even if live user profile branch changes
          const lockedBr = erpStore.getLockedBranchIdForUser(found) || erpStore.getDefaultBranchId();
          if (erpStore.activeBranchId !== lockedBr || erpStore.openedBranchId !== null) {
            erpStore.activeBranchId = lockedBr;
            erpStore.openedBranchId = null;
            updateAuthSessionBranch(lockedBr);
          }
        }
        refreshAuthSession();
        setCurrentUser((prev) => {
          if (!prev || prev.id !== found.id) return { ...found };
          const prevAuth = (prev.authorizedBranchIds || []).join(',');
          const nextAuth = (found.authorizedBranchIds || []).join(',');
          const prevMods = (prev.allowedModules || []).join(',');
          const nextMods = (found.allowedModules || []).join(',');
          const prevTheme = prev.preferences?.themeMode;
          const nextTheme = found.preferences?.themeMode;
          if (
            prev.role !== found.role ||
            prev.branchId !== found.branchId ||
            prevAuth !== nextAuth ||
            prev.status !== found.status ||
            prevMods !== nextMods ||
            prev.customRoleId !== found.customRoleId ||
            prev.canViewProfit !== found.canViewProfit ||
            prev.canViewCostPrice !== found.canViewCostPrice ||
            prev.canViewSellingPrice !== found.canViewSellingPrice ||
            prev.canViewPricePoints !== found.canViewPricePoints ||
            prev.canEditSellingPrice !== found.canEditSellingPrice ||
            prev.canEditCostPrice !== found.canEditCostPrice ||
            (nextTheme && prevTheme !== nextTheme)
          ) {
            return { ...found, preferences: found.preferences ? { ...found.preferences } : prev.preferences };
          }
          return prev;
        });
        setPendingSession(null);
      } else if (rawRecord || (erpStore.initialized && erpStore.employees.length > 0)) {
        sessionBranchRestoredForUserRef.current = null;
        clearAuthSession();
        void erpStore.clearActiveFirestoreSession();
        setCurrentUser(null);
        setPendingSession(null);
        if (assignedBranchDeactivated) {
          setForcedLogoutNotice('Your session was ended because your assigned branch was deactivated or archived by Admin.');
        } else if (rawRecord && (rawRecord.isDeleted || rawRecord.status !== 'active')) {
          setForcedLogoutNotice('Your session was terminated because your employee account was deactivated or archived.');
        } else if (versionMismatch) {
          setForcedLogoutNotice('Your session was invalidated because your credentials or status were updated by Admin. Please sign in again.');
        }
      }
    };

    resolvePendingSession();
    const unsubscribe = erpStore.subscribe(() => {
      resolvePendingSession();
      setTick((t) => t + 1);
    });
    return unsubscribe;
  }, []);

  // Keep erpStore sessionScope synchronized with active authenticated user & strict branch lock
  // Note: For Admin users, Firestore query scope is always 'all' (UI branch switching must NEVER detach/re-read listeners).
  const currentUserAuthKey = currentUser
    ? [currentUser.branchId || '', ...(currentUser.authorizedBranchIds || [])].join(',')
    : '';
  const nonAdminScopeBranchKey =
    currentUser && !isAdminRole(currentUser.role) ? erpStore.activeBranchId : 'ADMIN_ALL';

  useEffect(() => {
    if (!currentUser) {
      erpStore.setSessionScope(undefined, undefined, undefined, false, undefined, undefined);
      return;
    }
    if (isAdminRole(currentUser.role)) {
      erpStore.setSessionScope(currentUser.role, 'ALL', undefined, true, currentUser.id, currentUser);
    } else {
      const lockedBr = erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId();
      erpStore.setSessionScope(currentUser.role, lockedBr, [lockedBr], false, currentUser.id, currentUser);
    }
  }, [currentUser?.id, currentUser?.role, currentUserAuthKey, nonAdminScopeBranchKey]);

  // Lazy-bind heavy secondary collections (audit logs, backups, stock checks, HR, driver) only when opened
  useEffect(() => {
    if (!currentUser) return;
    erpStore.ensureModuleCollectionsBound(activeModule);
  }, [currentUser?.id, activeModule, erpStore.initialized]);

  // URL manipulation guard: strip any ?branch / ?branchId / #branch params for non-admin users
  useEffect(() => {
    if (typeof window === 'undefined' || !currentUser || isAdminRole(currentUser.role)) return;
    const sanitizeBranchParamsFromUrl = () => {
      try {
        const url = new URL(window.location.href);
        let mutated = false;
        ['branch', 'branchId', 'branch_id', 'activeBranch', 'activeBranchId'].forEach((param) => {
          if (url.searchParams.has(param)) {
            url.searchParams.delete(param);
            mutated = true;
          }
        });
        if (/branch/i.test(url.hash || '')) {
          url.hash = '';
          mutated = true;
        }
        if (mutated) {
          window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        }
      } catch {
        // Ignore non-standard URL schemes
      }
      const lockedBr = erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId();
      if (erpStore.activeBranchId !== lockedBr || erpStore.openedBranchId !== null) {
        erpStore.activeBranchId = lockedBr;
        erpStore.openedBranchId = null;
        updateAuthSessionBranch(lockedBr);
      }
    };
    sanitizeBranchParamsFromUrl();
    window.addEventListener('popstate', sanitizeBranchParamsFromUrl);
    window.addEventListener('hashchange', sanitizeBranchParamsFromUrl);
    return () => {
      window.removeEventListener('popstate', sanitizeBranchParamsFromUrl);
      window.removeEventListener('hashchange', sanitizeBranchParamsFromUrl);
    };
  }, [currentUser?.id, currentUser?.role, currentUser?.branchId]);

  // Global PC Keyboard Navigation (ArrowUp / ArrowDown across rows & lists, logical Tab flow)
  useEffect(() => {
    return attachGlobalRowKeyboardNavigation();
  }, []);

  // Surface any post-redirect OAuth diagnostics to Admin once auth redirect resolves
  useEffect(() => {
    if (!currentUser || !isAdminRole(currentUser.role) || isReadOnlySupervisor(currentUser.role)) return;
    let active = true;
    void redirectResultReady.then(() => {
      if (!active) return;
      const notice = getLastRedirectAuthNotice();
      if (notice && !isPopupBlockedError(notice)) {
        setAccessBanner(notice);
        clearLastRedirectAuthNotice();
      }
    });
    return () => {
      active = false;
    };
  }, [currentUser]);

  // Restore Chrome tab/window close confirmation & auto-preserve local folder backup + offline queue
  useEffect(() => {
    const hasPendingSync = () =>
      isWorkspaceDirty ||
      erpStore.pendingQueue.length > 0 ||
      erpStore.getPendingSyncCount() > 0 ||
      erpStore.backupInProgress;

    const triggerBestEffortSilentLocalBackup = () => {
      if (!currentUser) return;
      if (!erpStore.initialized && !erpStore.offlineHydrated) return;
      if (erpStore.isFreshDeviceEmptyCache && !erpStore.initialized) return;
      try {
        const snapshotJson = erpStore.exportFullDatabase();
        void saveSilentLocalAutoBackup(snapshotJson).catch(() => {});
      } catch {}
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (exitingIntentionallyRef.current) return;
      try {
        erpStore.flushAuditLogBatch().catch(() => {});
        erpStore.flushOfflineSnapshotNow('exit').catch(() => {});
        if (erpStore.isOnline && erpStore.getPendingSyncCount() > 0) {
          erpStore.flushOfflineQueue().catch(() => {});
        }
        triggerBestEffortSilentLocalBackup();
      } catch {}
      if (currentUser || hasPendingSync()) {
        const msg = hasPendingSync()
          ? 'Billing App is still syncing. Are you sure you want to close this window?'
          : 'Are you sure you want to close Billing App? Use Exit & Backup to save a backup before closing.';
        e.preventDefault();
        e.returnValue = msg;
        return msg;
      }
    };

    const handleVisibilityOrPageHide = (evt: Event) => {
      if (evt.type === 'pagehide' || document.visibilityState === 'hidden') {
        try {
          erpStore.flushAuditLogBatch().catch(() => {});
          erpStore.flushOfflineSnapshotNow('exit').catch(() => {});
          if (erpStore.isOnline && erpStore.getPendingSyncCount() > 0) {
            erpStore.flushOfflineQueue().catch(() => {});
          }
          triggerBestEffortSilentLocalBackup();
        } catch {}
      }
    };

    const handleOnlineResume = () => {
      erpStore.flushOfflineQueue().catch(() => {});
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityOrPageHide);
    window.addEventListener('pagehide', handleVisibilityOrPageHide);
    window.addEventListener('online', handleOnlineResume);
    const desktopBridge = getDesktopExcelBackupBridge();
    desktopBridge?.setLogoutCloseGuard?.(Boolean(currentUser));
    const unsubscribeCloseBlocked = desktopBridge?.onCloseBlockedWhileLoggedIn
      ? desktopBridge.onCloseBlockedWhileLoggedIn(() => {
          if (currentUser && !logoutInProgressRef.current) {
            setLogoutNotice(
              t('Please logout first before closing Billing App. Direct X close is locked while logged in.')
            );
            setLogoutModalOpen(true);
          }
        })
      : undefined;
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityOrPageHide);
      window.removeEventListener('pagehide', handleVisibilityOrPageHide);
      window.removeEventListener('online', handleOnlineResume);
      if (unsubscribeCloseBlocked) unsubscribeCloseBlocked();
    };
  }, [currentUser, isWorkspaceDirty]);

  // Prevent automatic update install/restart from ever interrupting an active POS sale or unsaved transaction
  useEffect(() => {
    return registerActiveBillingGuard(() => isWorkspaceDirty);
  }, [isWorkspaceDirty]);

  // Continuous crash-safe silent PC offline auto-backup (zero popups: Electron atomic disk + IndexedDB vault + granted local folder)
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    let inFlight = false;
    let changeDebounceTimer: number | null = null;
    const mountedAt = Date.now();
    let lastActivityAt = Date.now();
    let lastDailyAttemptAt = 0;
    let lastContinuousSaveAt = 0;

    const canPersistSafeSnapshot = () => {
      if (!erpStore.initialized && !erpStore.offlineHydrated) return false;
      if (erpStore.isFreshDeviceEmptyCache && !erpStore.initialized) return false;
      // Allow saving in localRecoveryMode too so offline work continues to be protected on disk!
      if (erpStore.cloudLoadDiagnostic && !erpStore.localRecoveryMode) {
        const hasLocalData =
          erpStore.sales.length > 0 ||
          erpStore.purchases.length > 0 ||
          erpStore.accessories.length > 0 ||
          erpStore.mobilePhones.length > 0 ||
          erpStore.watches.length > 0 ||
          erpStore.cashbook.length > 0;
        if (!hasLocalData) return false;
      }
      return true;
    };

    const runContinuousSilentBackup = async () => {
      if (cancelled || inFlight) return;
      if (!canPersistSafeSnapshot()) return;
      const now = Date.now();
      if (now - lastContinuousSaveAt < 3_500) return;

      inFlight = true;
      lastContinuousSaveAt = now;
      try {
        const snapshotJson = erpStore.exportFullDatabase();
        await saveSilentLocalAutoBackup(snapshotJson);
      } catch {
        // Silent background task — never interrupt operator workflow
      } finally {
        inFlight = false;
      }
    };

    const scheduleContinuousBackup = () => {
      if (cancelled) return;
      if (changeDebounceTimer !== null) {
        window.clearTimeout(changeDebounceTimer);
      }
      changeDebounceTimer = window.setTimeout(() => {
        changeDebounceTimer = null;
        void runContinuousSilentBackup();
      }, 4_000);
    };

    const maybeRunDailyBackup = async (fromActivity: boolean) => {
      if (cancelled || inFlight) return;
      if (hasRunDailySilentBackupToday()) return;
      if (document.visibilityState !== 'visible') return;
      if (!canPersistSafeSnapshot()) return;

      const now = Date.now();
      // Brief startup grace period (12s) so initial hydration completes cleanly
      if (now - mountedAt < 12_000) return;
      // Only run when the user is actively using the app (within last 10 minutes)
      if (!fromActivity && now - lastActivityAt > 10 * 60_000) return;
      // Throttle attempts to at most once every 30s
      if (now - lastDailyAttemptAt < 30_000) return;

      lastDailyAttemptAt = now;
      inFlight = true;
      try {
        const snapshotJson = erpStore.exportFullDatabase();
        const res = await runDailySilentLocalBackup(snapshotJson);
        if (!cancelled && res.ok) {
          erpStore.addAuditLog(
            'DAILY_AUTO_LOCAL_BACKUP',
            'settings',
            'backup',
            `Daily silent backup saved (${res.mode === 'folder' ? `folder: ${res.folderName}` : res.mode} — ${res.fileName})`,
            currentUser.name,
            currentUser.role
          );
        }
      } catch {
        // Silent background task — never interrupt operator workflow
      } finally {
        inFlight = false;
      }
    };

    const unsubscribeStore = erpStore.subscribe(() => {
      scheduleContinuousBackup();
    });

    const handleUserActivity = () => {
      lastActivityAt = Date.now();
      if (!hasRunDailySilentBackupToday() && Date.now() - mountedAt >= 12_000) {
        void maybeRunDailyBackup(true);
      }
    };

    const activityEvents: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'click', 'touchstart'];
    activityEvents.forEach((evt) => window.addEventListener(evt, handleUserActivity, { passive: true }));

    // Initial check after startup grace + periodic 60s check for long-running sessions / midnight rollover
    const startupTimer = window.setTimeout(() => {
      void maybeRunDailyBackup(false);
      void runContinuousSilentBackup();
    }, 15_000);
    const intervalTimer = window.setInterval(() => {
      void maybeRunDailyBackup(false);
    }, 60_000);

    return () => {
      cancelled = true;
      unsubscribeStore();
      if (changeDebounceTimer !== null) window.clearTimeout(changeDebounceTimer);
      window.clearTimeout(startupTimer);
      window.clearInterval(intervalTimer);
      activityEvents.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
    };
  }, [currentUser]);

  // Automatic Daily Read-Only Excel (.xlsx) Backup & Power-Failure / Shutdown Protection
  // - On App Open: scans for orphaned power-cut files & creates/updates verified ERP_BACKUP_YYYY-MM-DD.xlsx
  // - Periodic (15 min): background Excel checkpoint when new transactions occurred (never blocks billing)
  // - On App Close / Windows Shutdown / Restart: flushes pending transactions & writes final verified .xlsx
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    let excelBackupBusy = false;

    const executeDailyExcelBackup = async (
      trigger: 'startup' | 'periodic' | 'app_close' | 'os_shutdown' | 'os_restart' | 'recovery',
      force = false
    ) => {
      if (excelBackupBusy) return { ok: false, fileName: '' };
      if (!erpStore.initialized && !erpStore.offlineHydrated) return { ok: false, fileName: '' };
      if (erpStore.isFreshDeviceEmptyCache && !erpStore.initialized) return { ok: false, fileName: '' };

      excelBackupBusy = true;
      try {
        const snapshotJson = erpStore.exportFullDatabase();
        const activeBranch = erpStore.activeBranchId || 'ALL';
        const branchName =
          activeBranch === 'ALL' ? 'ALL BRANCHES' : erpStore.getBranchName(activeBranch);
        const res = await runAutomaticDailyExcelBackup(snapshotJson, {
          trigger,
          branchId: activeBranch,
          branchName,
          force,
        });
        return { ok: res.ok, fileName: res.entry.fileName, error: res.entry.errorMessage };
      } catch (err) {
        return {
          ok: false,
          fileName: '',
          error: err instanceof Error ? err.message : 'Excel backup error',
        };
      } finally {
        excelBackupBusy = false;
      }
    };

    // 1. Startup check & automatic daily Excel backup (non-blocking after hydration settles)
    const startupExcelTimer = window.setTimeout(async () => {
      if (cancelled) return;
      const bridge = getDesktopExcelBackupBridge();
      let trigger: 'startup' | 'recovery' = 'startup';
      try {
        if (bridge?.listDailyExcelHistory) {
          const scan = await bridge.listDailyExcelHistory();
          if (
            (scan.orphanedTempFilesCleaned && scan.orphanedTempFilesCleaned.length > 0) ||
            (scan.corruptFilesDetected && scan.corruptFilesDetected.length > 0)
          ) {
            trigger = 'recovery';
          }
        }
      } catch {
        // Non-fatal scan error
      }
      await executeDailyExcelBackup(trigger, trigger === 'recovery');
    }, 6_000);

    // 2. Periodic 15-minute background Excel checkpoint (skips automatically if no new data)
    const periodicExcelTimer = window.setInterval(() => {
      if (!cancelled && document.visibilityState === 'visible') {
        void executeDailyExcelBackup('periodic', false);
      }
    }, 15 * 60_000);

    // 3. Electron App Close & Windows Shutdown / Restart final backup hook
    const bridge = getDesktopExcelBackupBridge();
    const unsubscribeFinalBackup = bridge?.onRequestFinalBackup
      ? bridge.onRequestFinalBackup(async ({ reason }) => {
          try {
            await erpStore.flushAuditLogBatch().catch(() => {});
            await erpStore.flushOfflineSnapshotNow('exit').catch(() => {});
            const snapshotJson = erpStore.exportFullDatabase();
            await saveSilentLocalAutoBackup(snapshotJson).catch(() => {});
            const excelRes = await executeDailyExcelBackup(reason || 'app_close', true);
            bridge.notifyFinalBackupDone?.({
              ok: excelRes.ok,
              reason,
              fileName: excelRes.fileName,
              error: excelRes.error,
            });
          } catch (err) {
            bridge.notifyFinalBackupDone?.({
              ok: false,
              reason,
              error: err instanceof Error ? err.message : 'Final backup failed',
            });
          }
        })
      : undefined;

    return () => {
      cancelled = true;
      window.clearTimeout(startupExcelTimer);
      window.clearInterval(periodicExcelTimer);
      if (typeof unsubscribeFinalBackup === 'function') {
        unsubscribeFinalBackup();
      }
    };
  }, [currentUser]);

  // Automatic Offline / Firebase-Outage Recovery (runs BEFORE login and after login):
  // if Firebase is unreachable or local cache is empty/older, auto-recover from the newest
  // crash-safe PC disk / IndexedDB vault / granted local folder silent auto-backup so stock stays 100% accurate.
  useEffect(() => {
    let cancelled = false;
    let recoveryAttempted = false;

    const tryAutoRecoverFromLocalBackup = async () => {
      if (cancelled || recoveryAttempted) return;
      if (!erpStore.offlineHydrated) return;

      const needsOfflineRecovery =
        !erpStore.isOnline ||
        Boolean(erpStore.cloudLoadDiagnostic) ||
        erpStore.isFreshDeviceEmptyCache;

      if (!needsOfflineRecovery) return;

      recoveryAttempted = true;
      try {
        await erpStore.tryAutoRecoverFromLocalBackupOnStartupOrOffline(
          currentUser?.name || 'Offline Auto Recovery',
          currentUser?.role
        );
      } catch {
        // Non-blocking: leave manual recovery option available if auto-restore fails
      }
    };

    const initialTimer = window.setTimeout(() => {
      void tryAutoRecoverFromLocalBackup();
    }, 350);

    const unsubRecovery = erpStore.subscribe(() => {
      if (
        !recoveryAttempted &&
        erpStore.offlineHydrated &&
        (!erpStore.isOnline || Boolean(erpStore.cloudLoadDiagnostic) || erpStore.isFreshDeviceEmptyCache)
      ) {
        void tryAutoRecoverFromLocalBackup();
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      unsubRecovery();
    };
  }, [currentUser]);

  // Global Escape waterfall & Conflict-Safe Configurable Keyboard Shortcuts (never interferes with browser history or F2–F11)
  useEffect(() => {
    if (!currentUser || currentUser.role === 'driver') return;
    if (typeof window === 'undefined') return;

    // Seed initial ERP history marker so Browser Back & Android Back always work even back to depth 0
    if (!window.history.state?.erpNav) {
      window.history.replaceState(
        {
          erpNav: true,
          depth: Math.max(0, navStackRef.current.length - 1),
          module: activeModule,
          branchWorkspace: erpStore.openedBranchId || undefined,
        },
        ''
      );
    }

    const handlePopState = (ev: PopStateEvent) => {
      if (isAdminRole(currentUser.role) && (activeModule === 'supervisor_portal' || activeModule === 'driver_portal')) {
        if (portalExitConfirm) {
          setPortalExitConfirm(null);
        } else {
          setPortalExitConfirm(activeModule === 'supervisor_portal' ? 'supervisor' : 'driver');
        }
        if (typeof window !== 'undefined') {
          window.history.pushState(
            { erpNav: true, depth: Math.max(0, navStackRef.current.length - 1), module: activeModule },
            ''
          );
        }
        return;
      }
      const hasOpenOverlay = Boolean(
        isGlobalSearchOpen ||
          isShortcutsHelpOpen ||
          isGlobalScannerOpen ||
          sidebarOpen ||
          logoutModalOpen ||
          pendingNavConfirm ||
          branchExitConfirm ||
          portalExitConfirm
      );
      const canUnwindApp =
        hasOpenOverlay ||
        navStackRef.current.length > 1 ||
        activeModule !== 'dashboard' ||
        Boolean(erpStore.openedBranchId);
      if ((ev.state?.erpNav || canUnwindApp) && canUnwindApp) {
        stepBackHandlerRef.current({ fromPopState: true });
      }
    };

    const handleGlobalShortcutsAndEscape = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      // 1. Always let CancelConfirmDialog handle its own Escape -> No cleanly
      const hasCancelDialog = Boolean(document.querySelector('[data-erp-cancel-confirm-dialog="true"]'));
      const hasAuthDialog = Boolean(document.querySelector('[data-erp-invoice-auth-dialog="true"]'));
      if (hasCancelDialog && e.key === 'Escape') return;

      // 2. Match configurable global ERP shortcuts (Ctrl+S, Alt+S [POS only], Ctrl+N, Ctrl+Shift+F, Ctrl+Shift+E, Ctrl+Shift+S, Alt+B, Ctrl+Alt+P, Ctrl+Alt+D, Ctrl+/)
      const hasBlockingModal = Boolean(
        hasCancelDialog ||
          hasAuthDialog ||
          pendingNavConfirm ||
          branchExitConfirm ||
          portalExitConfirm ||
          logoutModalOpen ||
          isGlobalScannerOpen
      );
      const matched = matchErpShortcutEvent(e, {
        activeModule,
        target: e.target,
        hasBlockingModal,
        config: currentUser.preferences?.keyboardShortcuts,
      });

      if (matched && matched.action !== 'closeOrCancel') {
        if (matched.action === 'globalSearch') {
          e.preventDefault();
          setIsShortcutsHelpOpen(false);
          setIsGlobalSearchOpen((prev) => !prev);
          return;
        }
        if (matched.action === 'shortcutsHelp') {
          e.preventDefault();
          setIsGlobalSearchOpen(false);
          setIsShortcutsHelpOpen((prev) => !prev);
          return;
        }
        if (matched.action === 'goBack') {
          e.preventDefault();
          if (isGlobalSearchOpen) {
            setIsGlobalSearchOpen(false);
            return;
          }
          if (isShortcutsHelpOpen) {
            setIsShortcutsHelpOpen(false);
            return;
          }
          stepBackHandlerRef.current({ fromPopState: false });
          return;
        }

        // Dispatch module-scoped shortcuts (save, completeSale, newEntry, saveAndNew, exportReport, printCurrent, duplicateDraft)
        e.preventDefault();
        dispatchErpShortcutAction(matched.action, matched.combo, activeModule);
        return;
      }

      // 2B. Alt+S outside POS opens Sales / POS Invoice immediately (skips editable inputs & key repeat)
      if (
        !e.repeat &&
        !e.defaultPrevented &&
        !hasBlockingModal &&
        !isEditableElement(e.target) &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        (e.code === 'KeyS' || e.key.toLowerCase() === 's')
      ) {
        e.preventDefault();
        openSalesInvoiceRef.current();
        return;
      }

      // 3. Global Escape waterfall (close modals/panels one step at a time)
      if (e.key !== 'Escape') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (isGlobalSearchOpen) {
        e.preventDefault();
        setIsGlobalSearchOpen(false);
        return;
      }
      if (isShortcutsHelpOpen) {
        e.preventDefault();
        setIsShortcutsHelpOpen(false);
        return;
      }
      if (pendingNavConfirm) {
        e.preventDefault();
        setPendingNavConfirm(null);
        return;
      }
      if (branchExitConfirm) {
        e.preventDefault();
        setBranchExitConfirm(null);
        return;
      }
      if (logoutModalOpen) {
        if (!logoutBusy) {
          e.preventDefault();
          setLogoutModalOpen(false);
          setLogoutNotice(null);
          setLogoutFallbackReady(false);
        }
        return;
      }
      if (isGlobalScannerOpen) {
        e.preventDefault();
        setIsGlobalScannerOpen(false);
        return;
      }
      if (sidebarOpen) {
        e.preventDefault();
        setSidebarOpen(false);
        return;
      }

      // 4. Step back inside active sub-view modals / tabs (e.g., Stock Master modal or Settings sub-section)
      if (subViewStepBackRef.current && subViewStepBackRef.current()) {
        e.preventDefault();
        return;
      }

      // 5. Do not hijack Escape while user is actively typing inside an input/textarea/select
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName?.toLowerCase();
      const isEditingField =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(activeEl?.isContentEditable);
      if (isEditingField) return;

      // 6. Never navigate out of Daily Cash Management, Payment Voucher, Recharge Management, Supervisor Portal, or Driver Portal on Escape,
      //    and let dirty Sales/Purchase invoice screens handle their own single Escape cancel dialog (prevents double popup)
      if (
        activeModule === 'daily_cash' ||
        activeModule === 'supplier_payments' ||
        activeModule === 'recharge_management' ||
        activeModule === 'supervisor_portal' ||
        activeModule === 'driver_portal' ||
        hasAuthDialog
      ) {
        return;
      }
      const isDirtyBillingCancelOwner =
        isWorkspaceDirty &&
        (activeModule === 'sales_billing' ||
          activeModule === 'invoice' ||
          activeModule === 'mobile_sales' ||
          activeModule === 'watch_sales' ||
          activeModule === 'mobile_accessories' ||
          activeModule === 'watch_module' ||
          activeModule === 'purchase_management' ||
          activeModule === 'mobile_purchase' ||
          activeModule === 'watch_purchase');
      if (isDirtyBillingCancelOwner) return;

      // 7. Pop one step on the internal navigation history stack (never jump directly to Dashboard unless root)
      if (navStackRef.current.length > 1 || activeModule !== 'dashboard') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stepBackHandlerRef.current({ fromPopState: false });
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleGlobalShortcutsAndEscape);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleGlobalShortcutsAndEscape);
    };
  }, [
    currentUser,
    activeModule,
    isWorkspaceDirty,
    erpStore.openedBranchId,
    pendingNavConfirm,
    branchExitConfirm,
    portalExitConfirm,
    logoutModalOpen,
    logoutBusy,
    isGlobalScannerOpen,
    isShortcutsHelpOpen,
    isGlobalSearchOpen,
    sidebarOpen,
  ]);

  // Periodic Session Sliding Renewal & Timeout Enforcement
  useEffect(() => {
    if (!currentUser) return;
    const timer = setInterval(() => {
      const sess = loadAuthSession();
      if (!sess) {
        setCurrentUser(null);
        return;
      }
      if (sess.rememberMe) {
        refreshAuthSession();
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [currentUser]);

  // 15-minute Branch Presence Heartbeat while logged in & tab is visible (cuts broadcast read/write amplification 3x)
  useEffect(() => {
    if (!currentUser) return;
    const resolveTargetBranch = () =>
      erpStore.activeBranchId === 'ALL'
        ? erpStore.getDefaultBranchId(currentUser.branchId)
        : erpStore.activeBranchId;
    const sendHeartbeatIfVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (erpStore.isQuotaCircuitOpen()) return;
      void erpStore.recordBranchHeartbeat(currentUser, resolveTargetBranch());
    };
    sendHeartbeatIfVisible();
    const hbTimer = setInterval(sendHeartbeatIfVisible, 900_000);
    return () => clearInterval(hbTimer);
  }, [currentUser?.id, erpStore.activeBranchId]);

  // Global Instant Language & Theme Context (ar=RTL, en/ne/hi=LTR)
  const { language: activeUiLang, setLanguage: setGlobalLanguage, t, tr, dir, isRtl, translateRole } = useLanguage();
  const activePrefs = {
    ...DEFAULT_USER_PREFERENCES,
    ...(currentUser?.preferences || {}),
    themeMode: currentUser?.preferences?.themeMode || guestThemeMode || 'dark',
  };

  useEffect(() => {
    const mode = activePrefs.themeMode || 'dark';
    const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const applyTheme = () => {
      applyDocumentTheme(mode);
      document.documentElement.dataset.fontSize = activePrefs.fontSize || 'md';
      document.documentElement.dataset.density = activePrefs.tableDensity || 'comfortable';
      document.documentElement.dataset.uiAnimations = activePrefs.uiAnimations || 'smooth';
      document.documentElement.dataset.liquidGlass = activePrefs.liquidGlassEffect || 'on';
      applyUiFontStyle();
      applyUnifiedPrintStyle();
    };
    applyTheme();
    persistLocalThemeMode(mode);
    if (mode === 'system' && media) {
      media.addEventListener('change', applyTheme);
      return () => media.removeEventListener('change', applyTheme);
    }
  }, [
    activePrefs.themeMode,
    activePrefs.fontSize,
    activePrefs.tableDensity,
    activePrefs.uiAnimations,
    activePrefs.liquidGlassEffect,
  ]);

  // Strictly lock every non-Admin user (Salesman, Supervisor, Driver, etc.) to their single assigned branch
  useEffect(() => {
    if (!currentUser || isAdminRole(currentUser.role)) return;
    const lockedBr = erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId();
    if (erpStore.activeBranchId !== lockedBr || erpStore.openedBranchId !== null) {
      erpStore.activeBranchId = lockedBr;
      erpStore.openedBranchId = null;
      updateAuthSessionBranch(lockedBr);
      setTick((t) => t + 1);
    }
  }, [currentUser, erpStore.activeBranchId, erpStore.openedBranchId]);

  const handleAuthenticated = (
    user: EmployeeUser,
    loginFlow: 'admin' | 'staff' | 'supervisor' | 'driver',
    branchId: string,
    rememberMe = true
  ) => {
    const baseMs = Math.max(5, erpStore.settings.sessionTimeoutMinutes || 480) * 60_000;
    const timeoutMs = rememberMe ? 30 * 24 * 60 * 60_000 : baseMs;
    setForcedLogoutNotice(null);

    const isAdminUser = isAdminRole(user.role);
    const resolvedBranchId = isAdminUser
      ? SINGLE_BRANCH_MODE
        ? erpStore.getDefaultBranchId(branchId && branchId !== 'ALL' ? branchId : undefined)
        : loginFlow === 'admin'
        ? 'ALL'
        : branchId && branchId !== 'ALL'
        ? erpStore.resolveCanonicalBranchId(branchId)
        : 'ALL'
      : erpStore.getLockedBranchIdForUser(user, branchId) || erpStore.getDefaultBranchId();

    sessionBranchRestoredForUserRef.current = user.id;
    saveAuthSession(
      {
        userId: user.id,
        role: user.role,
        branchId: resolvedBranchId,
        loginFlow,
        loggedInAt: getQatarNowIso(),
        expiresAt: Date.now() + timeoutMs,
        rememberMe,
        sessionVersion: user.sessionVersion || 1,
      },
      rememberMe
    );

    if (isAdminUser) {
      if (resolvedBranchId === 'ALL') {
        erpStore.closeBranchWorkspace(user.role);
      } else {
        erpStore.openBranchWorkspace(resolvedBranchId, user.name, user.role);
      }
      erpStore.setSessionScope(user.role, resolvedBranchId, undefined, true, user.id, user);
    } else {
      erpStore.activeBranchId = resolvedBranchId;
      erpStore.openedBranchId = null;
      erpStore.setSessionScope(user.role, resolvedBranchId, [resolvedBranchId], false, user.id, user);
    }

    try {
      const storedLang = localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
      const userLang = user.preferences?.uiLanguage || user.preferredLanguage;
      if (!storedLang && userLang) {
        setGlobalLanguage(userLang);
      }
    } catch {}
    setIsWorkspaceDirty(false);
    setBranchExitConfirm(null);
    navStackRef.current = [createRootNavEntry()];
    subViewStepBackRef.current = null;
    setSettingsInitialSection(undefined);
    setCurrentUser({ ...user });
    setActiveModule('dashboard');
  };

  const openSuperAdminSwitchModal = () => {
    setSwitchAdminError(null);
    setSwitchAdminUser('');
    setSwitchAdminPass('');
    setSwitchAdminShowPass(false);
    setSuperAdminSwitchOpen(true);
  };

  const closeSuperAdminSwitchModal = () => {
    setSuperAdminSwitchOpen(false);
    setSwitchAdminError(null);
    setSwitchAdminPass('');
    setSwitchAdminShowPass(false);
  };

  const handleSuperAdminSwitchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSwitchAdminError(null);
    const identifier = switchAdminUser.trim();
    if (!identifier || !switchAdminPass) {
      setSwitchAdminError(t('Please enter Super Admin username and password.'));
      return;
    }
    try {
      const adminUser = erpStore.authenticateAdmin(identifier, switchAdminPass);
      if (!isSuperAdmin(adminUser.role)) {
        setSwitchAdminError(t('Only Super Admin credentials can unlock full access.'));
        return;
      }
      if (currentUser) {
        erpStore.addAuditLog(
          'SWITCH_TO_SUPER_ADMIN',
          'security',
          adminUser.id,
          `Switched directly from ${currentUser.name} (${currentUser.role}) to Super Admin ${adminUser.name}`,
          adminUser.name,
          adminUser.role,
          erpStore.activeBranchId
        );
      }
      closeSuperAdminSwitchModal();
      setSwitchAdminUser('');
      handleAuthenticated(adminUser, 'admin', erpStore.getDefaultBranchId(), true);
    } catch (err: any) {
      setSwitchAdminError(err?.message || t('Invalid Super Admin username or password.'));
    }
  };

  const executeLogoutDirect = () => {
    if (currentUser) {
      erpStore.addAuditLog(
        'USER_LOGOUT',
        'security',
        currentUser.id,
        `${currentUser.name} logged out`,
        currentUser.name,
        currentUser.role,
        erpStore.activeBranchId
      );
    }
    exitingIntentionallyRef.current = true;
    getDesktopExcelBackupBridge()?.setLogoutCloseGuard?.(false);
    sessionBranchRestoredForUserRef.current = null;
    clearAuthSession();
    clearAllViewStates();
    lastClickedSidebarModuleRef.current = null;
    void erpStore.clearActiveFirestoreSession();
    erpStore.openedBranchId = null;
    setAdminPortalTarget(null);
    setPortalExitConfirm(null);
    setPendingSession(null);
    setIsWorkspaceDirty(false);
    setBranchExitConfirm(null);
    navStackRef.current = [createRootNavEntry()];
    subViewStepBackRef.current = null;
    setSettingsInitialSection(undefined);
    setLogoutModalOpen(false);
    setLogoutNotice(null);
    setLogoutStageMessage('');
    setCurrentUser(null);
    setActiveModule('dashboard');
    setSidebarOpen(false);
    setAccessBanner(null);
    window.setTimeout(() => {
      exitingIntentionallyRef.current = false;
    }, 500);
  };

  const [exitLocalFolder, setExitLocalFolder] = useState<LocalBackupFolderStatus | null>(null);

  const handleRequestLogout = () => {
    setLogoutNotice(null);
    setLocalBackupState('idle');
    setCloudBackupState('idle');
    setLogoutFallbackReady(false);
    setLogoutStageMessage('');
    setLogoutModalOpen(true);
    void getSavedLocalBackupFolder().then(setExitLocalFolder).catch(() => {});
  };

  const handleSelectFolderInExitModal = async () => {
    setLogoutNotice(null);
    try {
      const status = await selectLocalBackupFolder();
      setExitLocalFolder(status);
      setLogoutNotice(`Local Backup Folder selected: "${status.folderName}".`);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setLogoutNotice(err?.message || 'Unable to select local backup folder.');
      }
    }
  };

  const withBoundedTimeout = async <T,>(
    promise: Promise<T>,
    timeoutMs: number,
    fallbackValue: T
  ): Promise<T> => {
    let timerId: number | null = null;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((resolve) => {
          timerId = window.setTimeout(() => resolve(fallbackValue), timeoutMs);
        }),
      ]);
    } catch {
      return fallbackValue;
    } finally {
      if (timerId !== null) window.clearTimeout(timerId);
    }
  };

  const handleBackupAndLogout = async () => {
    if (!currentUser || logoutInProgressRef.current) return;
    logoutInProgressRef.current = true;
    setLogoutBusy(true);
    setLogoutNotice(null);
    setLogoutFallbackReady(false);
    setLocalBackupState('saving');
    setCloudBackupState('idle');
    setLogoutStageMessage('1/2 Saving Local JSON & IndexedDB Backup...');
    let savingToastId: string | undefined;
    let terminalEmitted = false;
    let localDone = false;
    let localMode: 'folder' | 'download' | 'electron-disk' | 'indexeddb' | 'skipped' = 'skipped';
    let localFileName = '';
    let localFolderName = '';
    try {
      savingToastId = emitSaveStatus('saving', 'Saving Local & Firestore Backup Before Exit… Please Wait');

      // Step 1: Flush audit logs & full IndexedDB snapshot (bounded timeout)
      await withBoundedTimeout(erpStore.flushAuditLogBatch(), 3000, undefined);
      await withBoundedTimeout(erpStore.flushOfflineSnapshotNow(), 4000, false);

      // Step 1B: Guaranteed Local Full ZIP Backup (database.json + verified Excel .xlsx inside one .zip)
      const jsonSnapshot = erpStore.exportFullDatabase();
      const backupFileName = buildZipBackupFileName('MY_ERP_SHOP_ExitBackup');
      const localRes = await withBoundedTimeout(
        writeZipBackupToLocalFolder(jsonSnapshot, {
          allowDownloadFallback: true,
          requestPermissionIfNeeded: true,
          fileName: backupFileName,
          trigger: 'exit',
        }),
        14000,
        {
          ok: false,
          mode: 'skipped' as const,
          fileName: backupFileName,
          message: 'Folder write timed out — falling back to automatic ZIP download.',
        }
      );

      if (localRes.ok) {
        localDone = true;
        localMode = localRes.mode;
        localFileName = localRes.fileName || backupFileName;
        localFolderName = localRes.folderName || '';
      } else {
        // Explicit guaranteed local ZIP download fallback so local backup never skips
        try {
          const { zipBytes } = await buildFullBackupZipBytes(jsonSnapshot, { trigger: 'exit' });
          triggerLocalZipDownload(backupFileName, zipBytes);
          localDone = true;
          localMode = 'download';
          localFileName = backupFileName;
        } catch {
          localDone = false;
        }
      }
      setLocalBackupState(localDone ? 'done' : 'error');

      // Step 2: Online Firestore Cloud Backup (flush pending offline queue + save Firestore backup doc)
      setCloudBackupState('saving');
      setLogoutStageMessage('2/2 Syncing & Saving Online Firestore Cloud Backup...');
      let firestoreSynced = false;
      let queuedOffline = false;
      const canCreateBackupRecord = !isReadOnlySupervisor(currentUser.role) && currentUser.role !== 'driver';

      if (erpStore.isOnline) {
        await withBoundedTimeout(erpStore.flushOfflineQueue(), 12000, undefined);
        if (canCreateBackupRecord) {
          const cloudRec = await withBoundedTimeout(
            erpStore.createCloudBackup('manual', currentUser.name, currentUser.role),
            25000,
            null
          );
          if (cloudRec) {
            firestoreSynced = true;
            setCloudBackupState('done');
          } else {
            // Firestore failed while online — safely queue offline copy in IndexedDB, but DO NOT auto-exit silently
            await withBoundedTimeout(
              erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role),
              3000,
              null
            );
            queuedOffline = true;
            setCloudBackupState('error');
          }
        } else {
          firestoreSynced = erpStore.getPendingSyncCount() === 0;
          setCloudBackupState(firestoreSynced ? 'done' : 'error');
        }
      } else {
        // Device is genuinely offline — queue cloud backup into IndexedDB so it auto-syncs when reconnected
        if (canCreateBackupRecord) {
          await withBoundedTimeout(
            erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role),
            3000,
            null
          );
        }
        queuedOffline = true;
        setCloudBackupState('queued');
      }

      // Final IndexedDB snapshot flush so backup metadata / offline queue is safely persisted
      await withBoundedTimeout(erpStore.flushOfflineSnapshotNow(), 3000, false);

      // STRICT BLOCKING CHECK:
      // Online exit requires BOTH Local JSON AND Online Firestore Cloud Backup to succeed.
      // Offline exit requires BOTH Local JSON AND IndexedDB Offline Queue to succeed.
      if (!localDone) {
        terminalEmitted = true;
        emitSaveStatus('failed', 'Local JSON backup failed — please retry before exiting.');
        setLogoutNotice('Local JSON backup failed to write. Please click "Retry Dual Backup" or select a writable backup folder.');
        return;
      }

      if (erpStore.isOnline && !firestoreSynced) {
        const failureDetail = erpStore.lastBackupError ? ` (${erpStore.lastBackupError})` : '';
        terminalEmitted = true;
        emitSaveStatus('failed', `Online Firestore backup did not finish${failureDetail}`);
        setLogoutNotice(
          `Local JSON backup is saved and a copy was queued in IndexedDB, but Online Firestore Cloud Backup did not finish${failureDetail}. Click "Retry Dual Backup" to complete cloud sync before exiting.`
        );
        setLogoutFallbackReady(queuedOffline || !canCreateBackupRecord);
        return;
      }

      terminalEmitted = true;
      executeLogoutDirect();
    } catch {
      await withBoundedTimeout(erpStore.flushOfflineSnapshotNow(), 2500, false);
      setLocalBackupState(localDone ? 'done' : 'error');
      setCloudBackupState('error');
      terminalEmitted = true;
      emitSaveStatus('failed', 'Backup interrupted — click Retry Dual Backup before exiting');
      setLogoutNotice('Dual backup was interrupted. Click "Retry Dual Backup" to complete Local JSON & Firestore backup.');
      setLogoutFallbackReady(localDone);
    } finally {
      if (!terminalEmitted && savingToastId) {
        clearSaveStatus(savingToastId);
      }
      setLogoutBusy(false);
      setLogoutStageMessage('');
      logoutInProgressRef.current = false;
    }
  };

  // Shared Safe Exit & Dual Backup Confirmation Modal (identical across Branch, Admin, Supervisor & Driver portals)
  const renderExitBackupModal = () =>
    logoutModalOpen ? (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 liquid-glass-backdrop p-4 no-print">
        <div className="liquid-glass-modal border border-slate-300/80 dark:border-slate-700/70 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
              <BackupIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {t('Exit & Backup Confirmation')}
              </h3>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('Are you sure you want to exit Billing App? Back up your latest business data to your local PC folder and Firebase Cloud before closing.')}
              </p>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Folder className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {t('Local Backup Folder')}
              </div>
              <div className="font-mono font-bold text-slate-900 dark:text-white truncate mt-0.5 ltr-keep">
                {exitLocalFolder?.hasHandle && exitLocalFolder.folderName
                  ? exitLocalFolder.folderName
                  : t('Automatic PC Download (No folder chosen)')}
              </div>
            </div>
            {exitLocalFolder?.supported && (
              <button
                type="button"
                disabled={logoutBusy}
                onClick={handleSelectFolderInExitModal}
                className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold shrink-0"
              >
                {exitLocalFolder.hasHandle ? t('Change') : t('Select Folder')}
              </button>
            )}
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-[10px] uppercase font-black tracking-wider text-slate-500 dark:text-slate-400">
              {t('Strict Dual Auto-Backup Before Exit')}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                {localBackupState === 'saving' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600 dark:text-cyan-400" />
                ) : localBackupState === 'done' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : localBackupState === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-slate-400" />
                )}
                {t('1. Local JSON & IndexedDB Backup')}
              </span>
              <span
                className={`text-[10px] font-black uppercase ${
                  localBackupState === 'done'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : localBackupState === 'error'
                    ? 'text-rose-600 dark:text-rose-400'
                    : localBackupState === 'saving'
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-slate-400'
                }`}
              >
                {localBackupState === 'done'
                  ? t('Completed')
                  : localBackupState === 'saving'
                  ? t('Saving...')
                  : localBackupState === 'error'
                  ? t('Retry Needed')
                  : t('Required')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                {cloudBackupState === 'saving' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-600 dark:text-cyan-400" />
                ) : cloudBackupState === 'done' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : cloudBackupState === 'queued' ? (
                  <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                ) : cloudBackupState === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-slate-400" />
                )}
                {t('2. Online Firestore Cloud Backup')}
              </span>
              <span
                className={`text-[10px] font-black uppercase ${
                  cloudBackupState === 'done'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : cloudBackupState === 'queued'
                    ? 'text-amber-600 dark:text-amber-400'
                    : cloudBackupState === 'error'
                    ? 'text-rose-600 dark:text-rose-400'
                    : cloudBackupState === 'saving'
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-slate-400'
                }`}
              >
                {cloudBackupState === 'done'
                  ? t('Completed')
                  : cloudBackupState === 'queued'
                  ? t('Queued Offline')
                  : cloudBackupState === 'saving'
                  ? t('Syncing...')
                  : cloudBackupState === 'error'
                  ? t('Retry Needed')
                  : erpStore.isOnline
                  ? t('Required')
                  : t('Offline Queue')}
              </span>
            </div>
          </div>

          {logoutBusy && (
            <div className="p-3.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/70 border border-cyan-300 dark:border-cyan-700 text-cyan-900 dark:text-cyan-100 space-y-1.5">
              <div className="flex items-center gap-2 font-black text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-cyan-600 dark:text-cyan-400 shrink-0" />
                <span>{t('Saving Local & Firestore Backup Before Exit… Please Wait')}</span>
              </div>
              {logoutStageMessage && (
                <div className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 ps-6">
                  {t(logoutStageMessage)}
                </div>
              )}
            </div>
          )}

          {logoutNotice && !logoutBusy && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold">
              {logoutNotice}
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={logoutBusy}
              onClick={handleBackupAndLogout}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 text-white font-black shadow transition flex items-center justify-center gap-2"
            >
              {logoutBusy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <BackupIcon className="w-4 h-4 shrink-0" />}
              <span>
                {logoutBusy
                  ? t('Saving Local & Firestore Backup Before Exit… Please Wait')
                  : cloudBackupState === 'error' || localBackupState === 'error'
                  ? t('Retry Dual Backup & Exit')
                  : t('YES – Run Dual Backup & Exit')}
              </span>
            </button>
            {logoutFallbackReady && !logoutBusy && (
              <button
                type="button"
                onClick={executeLogoutDirect}
                className="w-full py-2 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold transition"
              >
                {t('Exit Now (Local JSON Saved & Cloud Queued Offline)')}
              </button>
            )}
            <button
              type="button"
              disabled={logoutBusy}
              onClick={() => {
                if (logoutBusy) return;
                setLogoutModalOpen(false);
                setLogoutNotice(null);
                setLogoutFallbackReady(false);
              }}
              className="w-full py-2 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-200 font-bold transition"
            >
              {t('CANCEL – Stay in Billing App')}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  // Safety escape: if session hydration stalls on a restricted browser/network, surface escape button within 5s
  useEffect(() => {
    if (!pendingSession || currentUser || erpStore.offlineHydrated || erpStore.initialized) {
      setSessionRestoreStalled(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setSessionRestoreStalled(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [pendingSession, currentUser, erpStore.offlineHydrated, erpStore.initialized]);

  // Preserve left sidebar & main viewport scroll positions seamlessly when returning from full-screen modules
  useLayoutEffect(() => {
    if (!currentUser) return;
    const inFullScreen = FULLSCREEN_MODULES.includes(activeModule);

    const restoreSidebar = (shouldFocusItem = false) => {
      if (inFullScreen) return;
      if (sidebarNavRef.current && savedSidebarScrollTopRef.current > 0) {
        sidebarNavRef.current.scrollTop = savedSidebarScrollTopRef.current;
      }
      if (sidebarAsideRef.current && savedMobileSidebarScrollTopRef.current > 0) {
        sidebarAsideRef.current.scrollTop = savedMobileSidebarScrollTopRef.current;
      }
      if (shouldFocusItem && lastClickedSidebarModuleRef.current && sidebarNavRef.current) {
        const btn = sidebarNavRef.current.querySelector<HTMLElement>(
          `[data-sidebar-module="${lastClickedSidebarModuleRef.current}"]`
        );
        if (btn) {
          try {
            btn.focus({ preventScroll: true });
          } catch {
            // Ignore focus error
          }
        }
      }
    };

    const shouldFocusSidebar = pendingSidebarFocusRestoreRef.current;
    restoreSidebar(false);

    const targetMainScroll = pendingMainScrollRestoreRef.current;
    if (targetMainScroll !== null && mainScrollRef.current) {
      mainScrollRef.current.scrollTop = targetMainScroll;
    }

    if (!inFullScreen || targetMainScroll !== null) {
      const rafId = window.requestAnimationFrame(() => {
        restoreSidebar(shouldFocusSidebar);
        if (targetMainScroll !== null && mainScrollRef.current) {
          mainScrollRef.current.scrollTop = targetMainScroll;
        }
      });
      pendingMainScrollRestoreRef.current = null;
      pendingSidebarFocusRestoreRef.current = false;
      return () => window.cancelAnimationFrame(rafId);
    }
    pendingMainScrollRestoreRef.current = null;
    pendingSidebarFocusRestoreRef.current = false;
  }, [currentUser, activeModule, sidebarOpen]);

  // Legacy/shortcut module aliases map strictly to their primary permission groups
  const resolvePermissionKey = (moduleId: ModuleId): ModuleId => {
    const map: Partial<Record<ModuleId, ModuleId>> = {
      invoice: 'sales_billing',
      mobile_sales: 'mobile_accessories',
      watch_sales: 'watch_module',
      mobile_phones: 'mobile_accessories',
      watches: 'watch_module',
      mobile_purchase: 'purchase_management',
      watch_purchase: 'purchase_management',
      repair_service: 'mobile_service',
      service_management: 'mobile_service',
      warranty_management: 'mobile_service',
      no_stock_service: 'mobile_repairing',
      sales_reports: 'reports',
      profit_reports: 'audit_logs',
      stock_adjustments: 'inventory',
      sales_return: 'sales_returns',
      item_profiles: 'reports',
    };
    return map[moduleId] || moduleId;
  };

  const canUserAccessModule = (user: EmployeeUser, moduleId: ModuleId): boolean => {
    const userIsSuper = isSuperAdmin(user.role);
    const userIsAdmin = isAdminRole(user.role);
    if (userIsSuper) return true;
    const key = resolvePermissionKey(moduleId);
    if (moduleId === 'profit_reports' && !erpStore.canViewProfit(user.role, user)) return false;

    // Helper: strictly verify Super Admin explicitly granted this module (via Custom Role or allowedModules)
    const hasExplicitGrant = (): boolean => {
      if (user.customRoleId) {
        return (
          erpStore.getEffectiveModuleAccess(user, moduleId, 'view') ||
          erpStore.getEffectiveModuleAccess(user, key, 'view')
        );
      }
      const granted = Array.isArray(user.allowedModules) ? user.allowedModules : [];
      return granted.includes(moduleId) || (key !== moduleId && granted.includes(key));
    };

    if (['branch_management', 'role_management', 'employees', 'audit_logs'].includes(key) && !userIsAdmin) {
      if (user.customRoleId) {
        return erpStore.getEffectiveModuleAccess(user, key, 'view');
      }
      const granted = Array.isArray(user.allowedModules) ? user.allowedModules : [];
      return granted.includes(key);
    }
    if (moduleId === 'shop_money_access') {
      return hasExplicitGrant() && erpStore.getShopMoneyAccessPermissionsForUser(user).view;
    }
    if (moduleId === 'warranty_diary') {
      return hasExplicitGrant() && erpStore.getWarrantyDiaryPermissionsForUser(user).view;
    }
    return hasExplicitGrant();
  };

  const currentUserAllowedModulesKey =
    currentUser && Array.isArray(currentUser.allowedModules) ? currentUser.allowedModules.join(',') : '';

  // Immediate eviction if active module is revoked by Super Admin (kept strictly above all early returns)
  useEffect(() => {
    if (!currentUser) return;
    if (activeModule === 'dashboard') return;
    if (!canUserAccessModule(currentUser, activeModule)) {
      navStackRef.current = [createRootNavEntry()];
      subViewStepBackRef.current = null;
      setSettingsInitialSection(undefined);
      setIsWorkspaceDirty(false);
      setActiveModule('dashboard');
      setSidebarOpen(false);
      if (typeof window !== 'undefined') {
        window.history.replaceState(
          {
            erpNav: true,
            depth: 0,
            module: 'dashboard',
            branchWorkspace: erpStore.openedBranchId || undefined,
          },
          ''
        );
      }
      setAccessBanner(
        t('Access Restricted: Your current role ({role}) does not have permission for "{module}".', {
          role: translateRole(currentUser.role),
          module: activeModule.replace(/_/g, ' '),
        })
      );
      const timer = setTimeout(() => setAccessBanner(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [
    currentUser?.id,
    currentUser?.role,
    currentUser?.customRoleId,
    currentUserAllowedModulesKey,
    activeModule,
  ]);

  // LOGIN-FIRST SECURITY GATE (wait briefly if hydration still restoring remembered session)
  if (!currentUser) {
    if (pendingSession && !erpStore.offlineHydrated && !erpStore.initialized) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center gap-4" dir={dir}>
          <div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 text-white flex items-center justify-center font-black text-base shadow-lg mb-3 mx-auto animate-pulse">
              ERP
            </div>
            <p className="text-sm font-black text-slate-900 dark:text-white">{t('Restoring Encrypted Session...')}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('Syncing branch workspace & cloud credentials')}</p>
          </div>
          <div className="w-full max-w-lg text-left">
            <CloudLoadDiagnosticBanner
              compact
              onConnectCloud={async () => {
                await erpStore.signInCloudWithGoogle(undefined, undefined, true);
              }}
            />
          </div>
          {sessionRestoreStalled && (
            <button
              type="button"
              onClick={() => {
                setPendingSession(null);
                setSessionRestoreStalled(false);
              }}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-black hover:opacity-90 transition"
            >
              {t('Continue to Login Screen')}
            </button>
          )}
        </div>
      );
    }
    return (
      <>
        <LoginScreen
          onAuthenticated={handleAuthenticated}
          themeMode={guestThemeMode}
          onToggleTheme={handleSetGuestTheme}
          sessionNotice={forcedLogoutNotice}
        />
      </>
    );
  }

  const isSuper = isSuperAdmin(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const isSupervisor = isReadOnlySupervisor(currentUser.role);
  const supPerms = currentUser.supervisorPermissions;
  const lockedUserBranchId = isAdmin
    ? null
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId();
  const effectiveHeaderBranchId = isAdmin
    ? erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
      ? erpStore.openedBranchId
      : erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
      ? erpStore.activeBranchId
      : 'ALL'
    : lockedUserBranchId || erpStore.getDefaultBranchId();
  const isAllBranchesSelected = isAdmin && effectiveHeaderBranchId === 'ALL';
  const headerSelectableBranchesRaw = isAdmin
    ? erpStore.branches.filter((b) => !b.isDeleted)
    : erpStore.getAuthorizedBranches(currentUser);
  const headerSelectableBranches = SINGLE_BRANCH_MODE
    ? headerSelectableBranchesRaw.slice(0, MAX_ACTIVE_BRANCHES)
    : headerSelectableBranchesRaw;
  const isDarkActive =
    activePrefs.themeMode === 'dark' ||
    (activePrefs.themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleQuickThemeToggle = () => {
    const nextTheme: ThemeMode = isDarkActive ? 'light' : 'dark';
    setGuestThemeMode(nextTheme);
    persistLocalThemeMode(nextTheme);
    applyDocumentTheme(nextTheme);
    const updated = erpStore.updateUserPreferences(currentUser.id, { themeMode: nextTheme });
    if (updated) {
      setCurrentUser({ ...updated, preferences: updated.preferences ? { ...updated.preferences } : undefined });
    } else {
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              preferences: {
                ...DEFAULT_USER_PREFERENCES,
                ...(prev.preferences || {}),
                themeMode: nextTheme,
              },
            }
          : prev
      );
    }
  };

  const handleToggleGlobalHideCost = () => {
    if (!isAdmin || isSupervisor) return;
    erpStore.toggleHideCostGlobally(!erpStore.settings.hideCostGlobally, currentUser.name, currentUser.role);
  };

  const activePortalSupervisors = isAdmin
    ? erpStore.employees.filter((e) => !e.isDeleted && e.status === 'active' && e.role === 'supervisor')
    : [];
  const activePortalDrivers = isAdmin
    ? erpStore.employees.filter((e) => !e.isDeleted && e.status === 'active' && e.role === 'driver')
    : [];
  const inspectedSupervisorUser =
    isAdmin && adminPortalTarget?.type === 'supervisor' && adminPortalTarget.staffId
      ? activePortalSupervisors.find((e) => e.id === adminPortalTarget.staffId) || null
      : null;
  const inspectedDriverUser =
    isAdmin && adminPortalTarget?.type === 'driver' && adminPortalTarget.staffId
      ? activePortalDrivers.find((e) => e.id === adminPortalTarget.staffId) || null
      : null;

  const handleConfirmAdminPortalExit = () => {
    setPortalExitConfirm(null);
    setAdminPortalTarget(null);
    navStackRef.current = [createRootNavEntry()];
    subViewStepBackRef.current = null;
    setSettingsInitialSection(undefined);
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setSidebarOpen(false);
    setActiveModule('dashboard');
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        {
          erpNav: true,
          depth: 0,
          module: 'dashboard',
          branchWorkspace: erpStore.openedBranchId || undefined,
        },
        ''
      );
    }
  };

  // Strict Role Isolation for Drivers + Full Admin Inspection Access to Driver Portal
  if (currentUser.role === 'driver' || (isAdmin && activeModule === 'driver_portal')) {
    const driverPortalScopeLabel = inspectedDriverUser
      ? `${t('Driver Portal')} — ${inspectedDriverUser.name}`
      : `${t('Driver Portal')} (${t('All Drivers')})`;
    return (
      <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950" dir={dir}>
        <CloudLoadDiagnosticBanner
          currentUser={currentUser}
          onConnectCloud={async () => {
            await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name, true);
          }}
        />
        {isAdmin && (
          <div className="no-print shrink-0 bg-[#FDF2F6] dark:bg-slate-900 text-[#6B1D42] dark:text-rose-200 px-3 sm:px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs border-b border-[#99F6E4] dark:border-slate-800">
            <div className="flex items-center gap-2 font-black min-w-0">
              <Truck className="w-4 h-4 text-[#8E335C] dark:text-rose-300 shrink-0" />
              <span className="truncate">
                {t('Currently Working In')}: {driverPortalScopeLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPortalExitConfirm('driver')}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white hover:bg-[#FCE7EF] text-[#0F766E] border border-[#E2AFC3] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-rose-200 dark:border-slate-700 font-black text-[11px] shadow-2xs liquid-glass-btn-press whitespace-nowrap"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                {t('Back to Admin Dashboard')}
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden">
          <DriverPortalView
            currentUser={currentUser}
            inspectedDriver={isAdmin ? inspectedDriverUser : null}
            onReturnToErp={
              isAdmin
                ? () => {
                    setPortalExitConfirm('driver');
                  }
                : undefined
            }
            lang={activeUiLang}
            onLangChange={(nextLang) => {
              setGlobalLanguage(nextLang, currentUser.id);
              const updated = erpStore.employees.find((emp) => emp.id === currentUser.id);
              if (updated) {
                setCurrentUser({ ...updated, preferredLanguage: nextLang, preferences: updated.preferences ? { ...updated.preferences, uiLanguage: nextLang } : undefined });
              }
            }}
            themeMode={activePrefs.themeMode || 'dark'}
            onToggleTheme={handleQuickThemeToggle}
            onLogout={handleRequestLogout}
          />
        </div>
        {isAdmin && (
          <CancelConfirmDialog
            isOpen={portalExitConfirm === 'driver'}
            title={t('Do you want to cancel?')}
            subtitle={`${t('Return to Admin Dashboard?')} (${driverPortalScopeLabel})`}
            onCancelNo={() => setPortalExitConfirm(null)}
            onConfirmYes={handleConfirmAdminPortalExit}
          />
        )}
        {renderExitBackupModal()}
        <ToastContainer
          currentUser={currentUser}
          scopeUser={isAdmin ? inspectedDriverUser : null}
          portalRole="driver"
        />
      </div>
    );
  }

  // Dedicated SUPERVISOR & STORE MANAGEMENT PORTAL for Supervisor role + Full Admin Inspection Access
  if (currentUser.role === 'supervisor' || (isAdmin && activeModule === 'supervisor_portal')) {
    const supervisorPortalScopeLabel = inspectedSupervisorUser
      ? `${t('Supervisor Portal')} — ${inspectedSupervisorUser.name}`
      : `${t('Supervisor Portal')} (${t('All Supervisors')})`;
    return (
      <div className="h-[100dvh] flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950" dir={dir}>
        <CloudLoadDiagnosticBanner
          currentUser={currentUser}
          onConnectCloud={async () => {
            await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name, true);
          }}
        />
        {isAdmin && (
          <div className="no-print shrink-0 bg-[#FDF2F6] dark:bg-slate-900 text-[#6B1D42] dark:text-rose-200 px-3 sm:px-4 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 shadow-2xs border-b border-[#99F6E4] dark:border-slate-800">
            <div className="flex items-center gap-2 font-black min-w-0">
              <ShieldCheck className="w-4 h-4 text-[#8E335C] dark:text-rose-300 shrink-0" />
              <span className="truncate">
                {t('Currently Working In')}: {supervisorPortalScopeLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPortalExitConfirm('supervisor')}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white hover:bg-[#FCE7EF] text-[#0F766E] border border-[#E2AFC3] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-rose-200 dark:border-slate-700 font-black text-[11px] shadow-2xs liquid-glass-btn-press whitespace-nowrap"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                {t('Back to Admin Dashboard')}
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden">
          <SupervisorStorePortalView
            currentUser={currentUser}
            inspectedSupervisor={isAdmin ? inspectedSupervisorUser : null}
            lang={activeUiLang}
            onLangChange={(nextLang) => {
              setGlobalLanguage(nextLang, currentUser.id);
              const updated = erpStore.employees.find((emp) => emp.id === currentUser.id);
              if (updated) {
                setCurrentUser({ ...updated, preferredLanguage: nextLang, preferences: updated.preferences ? { ...updated.preferences, uiLanguage: nextLang } : undefined });
              }
            }}
            themeMode={activePrefs.themeMode || 'light'}
            onToggleTheme={handleQuickThemeToggle}
            onReturnToErp={
              isAdmin
                ? () => {
                    setPortalExitConfirm('supervisor');
                  }
                : undefined
            }
            onLogout={handleRequestLogout}
          />
        </div>
        {isAdmin && (
          <CancelConfirmDialog
            isOpen={portalExitConfirm === 'supervisor'}
            title={t('Do you want to cancel?')}
            subtitle={`${t('Return to Admin Dashboard?')} (${supervisorPortalScopeLabel})`}
            onCancelNo={() => setPortalExitConfirm(null)}
            onConfirmYes={handleConfirmAdminPortalExit}
          />
        )}
        {renderExitBackupModal()}
        <ToastContainer
          currentUser={currentUser}
          scopeUser={isAdmin ? inspectedSupervisorUser : null}
          portalRole="supervisor"
        />
      </div>
    );
  }

  // Ordered Enterprise Sidebar Menu Items (Numbered Dynamically Per User After Permission Filtering)
  const menuItems: MenuEntry[] = [
    { id: 'dashboard', label: tr.nav.dashboard, icon: LayoutDashboard },
    { id: 'sales_billing', label: tr.nav.sales_billing, icon: ShoppingBag, highlight: true },
    { id: 'mobile_accessories', label: tr.nav.mobile_accessories, icon: Smartphone },
    { id: 'watch_module', label: tr.nav.watch_module, icon: Watch },
    { id: 'mobile_repairing', label: tr.nav.mobile_repairing || t('Mobile Repairing'), icon: Wrench },
    { id: 'mobile_service', label: tr.nav.mobile_service, icon: FileText },
    { id: 'purchase_management', label: tr.nav.purchase_management, icon: ShoppingCart },
    { id: 'purchase_returns', label: tr.nav.purchase_returns, icon: RotateCcw },
    { id: 'sales_returns', label: tr.nav.sales_returns, icon: RotateCcw },
    { id: 'inventory', label: tr.nav.inventory, icon: Package },
    { id: 'stock_checking', label: tr.nav.stock_checking || t('Stock Checking / Physical Verification'), icon: ClipboardCheck },
    { id: 'barcode_mgmt', label: tr.nav.barcode_mgmt, icon: Barcode },
    { id: 'customers', label: tr.nav.customers, icon: Users },
    { id: 'suppliers', label: tr.nav.suppliers, icon: Building2 },
    { id: 'customer_dues', label: tr.nav.customer_dues, icon: HandCoins },
    { id: 'supplier_payments', label: tr.nav.supplier_payments, icon: ReceiptText },
    { id: 'party_statement', label: tr.nav.party_statement || t('Statement of Account'), icon: FileSpreadsheet },
    { id: 'warranty_collection', label: tr.nav.warranty_collection, icon: ShieldCheck },
    { id: 'cashbook', label: tr.nav.cashbook, icon: BookOpen },
    { id: 'daily_cash', label: tr.nav.daily_cash, icon: Wallet, alwaysOn: true },
    { id: 'recharge_management', label: tr.nav.recharge_management || t('Recharge Management'), icon: Radio },
    { id: 'shop_money_access', label: tr.nav.shop_money_access || t('Shop Money Access'), icon: Coins, alwaysOn: true },
    { id: 'warranty_diary', label: tr.nav.warranty_diary || t('Receipt / Return Diary'), icon: PackageCheck, alwaysOn: true },
    { id: 'expenses', label: tr.nav.expenses, icon: CreditCard },
    { id: 'employees', label: tr.nav.employees, icon: UserCheck },
    { id: 'salary_advance', label: tr.nav.salary_advance, icon: Banknote },
    { id: 'branch_management', label: tr.nav.branch_management, icon: GitBranch, adminOnly: true },
    { id: 'reports', label: tr.nav.reports, icon: TrendingUp },
    { id: 'stock_history', label: tr.nav.stock_history, icon: History },
    { id: 'role_management', label: tr.nav.role_management, icon: Shield, adminOnly: true },
    { id: 'settings', label: tr.nav.settings, icon: Settings },
    { id: 'audit_logs', label: tr.nav.audit_logs, icon: FileSearch, adminOnly: true },
    { id: 'backup_restore', label: tr.nav.backup_restore, icon: DatabaseBackup },
    { id: 'about_me', label: tr.nav.about_me, icon: User },
  ];

  const canAccess = (moduleId: ModuleId): boolean => canUserAccessModule(currentUser, moduleId);

  const ADMIN_OVERVIEW_ALLOWED: ModuleId[] = [
    'dashboard',
    'recharge_management',
    'shop_money_access',
    'warranty_diary',
    'branch_management',
    'employees',
    'salary_advance',
    'role_management',
    'reports',
    'sales_reports',
    'profit_reports',
    'item_profiles',
    'settings',
    'audit_logs',
    'backup_restore',
    'about_me',
  ];

  // Super Admin management modules that belong strictly to Super Admin Overview (hidden inside opened Branch workspaces)
  const SUPER_ADMIN_OVERVIEW_ONLY: ModuleId[] = [
    'employees',
    'salary_advance',
    'branch_management',
  ];

  const isAdminOverviewMode = !SINGLE_BRANCH_MODE && isAdmin && !erpStore.openedBranchId;
  const displayedMenuItems = SINGLE_BRANCH_MODE
    ? menuItems
    : isAdminOverviewMode
    ? menuItems.filter((item) => ADMIN_OVERVIEW_ALLOWED.includes(item.id))
    : menuItems.filter((item) => !SUPER_ADMIN_OVERVIEW_ONLY.includes(item.id));

  const isFullScreenWorkspace = FULLSCREEN_MODULES.includes(activeModule);
  const isPosScreenModule = [
    'sales_billing',
    'invoice',
    'mobile_sales',
    'watch_sales',
    'mobile_accessories',
    'watch_module',
    'mobile_repairing',
  ].includes(activeModule);
  const isPurchaseScreenModule = [
    'purchase_management',
    'mobile_purchase',
    'watch_purchase',
  ].includes(activeModule);
  const isPaymentVoucherModule = activeModule === 'supplier_payments';
  const isStatementOfAccountModule = activeModule === 'party_statement';
  const isRechargeRegisterModule = activeModule === 'recharge_management';
  const isReturnsModule = ['purchase_returns', 'sales_returns', 'sales_return'].includes(activeModule);
  const isStockMasterModule = ['inventory', 'mobile_phones', 'watches'].includes(activeModule);
  const isBarcodeMgmtModule = activeModule === 'barcode_mgmt';
  const isShopMoneyModule = activeModule === 'shop_money_access';
  const isSettingsModule = activeModule === 'settings';
  const lockDesktopPosViewport =
    isStatementOfAccountModule ||
    isPaymentVoucherModule ||
    isRechargeRegisterModule ||
    (isReturnsModule && viewportSize.width >= 768 && viewportSize.height >= 540) ||
    (isPosScreenModule && viewportSize.width >= 768) ||
    (isPurchaseScreenModule && viewportSize.width >= 768 && viewportSize.height >= 580) ||
    (isStockMasterModule && viewportSize.width >= 768) ||
    (isBarcodeMgmtModule && viewportSize.width >= 768 && viewportSize.height >= 540) ||
    (isShopMoneyModule && viewportSize.width >= 768 && viewportSize.height >= 540) ||
    (isSettingsModule && viewportSize.width >= 1024);

  const requestBranchExit = (targetAction: 'dashboard' | 'switch_branch', targetBranchId?: string) => {
    setBranchExitConfirm({ targetAction, targetBranchId });
  };

  const resetNavStackToDashboard = () => {
    navStackRef.current = [createRootNavEntry()];
    subViewStepBackRef.current = null;
    setSettingsInitialSection(undefined);
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setActiveModule('dashboard');
    setSidebarOpen(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        {
          erpNav: true,
          depth: 0,
          module: 'dashboard',
          branchWorkspace: erpStore.openedBranchId || undefined,
        },
        ''
      );
    }
  };

  const confirmBranchExit = () => {
    if (!branchExitConfirm) return;
    setIsWorkspaceDirty(false);
    if (branchExitConfirm.targetAction === 'switch_branch' && branchExitConfirm.targetBranchId) {
      if (branchExitConfirm.targetBranchId === 'ALL') {
        erpStore.closeBranchWorkspace(currentUser.role);
      } else {
        erpStore.openBranchWorkspace(branchExitConfirm.targetBranchId, currentUser.name, currentUser.role);
      }
      resetNavStackToDashboard();
    } else {
      erpStore.closeBranchWorkspace(currentUser.role);
      resetNavStackToDashboard();
    }
    setBranchExitConfirm(null);
  };

  const getModuleScrollKey = (mod: ModuleId) =>
    `${erpStore.openedBranchId || erpStore.activeBranchId || 'ALL'}:${mod}`;

  const captureCurrentScrollPositions = () => {
    if (sidebarNavRef.current) {
      savedSidebarScrollTopRef.current = sidebarNavRef.current.scrollTop;
    }
    if (sidebarAsideRef.current) {
      savedMobileSidebarScrollTopRef.current = sidebarAsideRef.current.scrollTop;
    }
    if (mainScrollRef.current && !isFullScreenWorkspace) {
      moduleScrollPositionsRef.current[getModuleScrollKey(activeModule)] = mainScrollRef.current.scrollTop;
    }
  };

  const executeNavigate = (
    moduleId: ModuleId,
    recordId?: string,
    options?: { settingsSection?: SettingsSectionId; fromSidebar?: boolean }
  ) => {
    captureCurrentScrollPositions();
    if (recordId) {
      erpStore.setPendingDeepLink(moduleId, recordId);
    }
    if (moduleId === 'settings') {
      setSettingsInitialSection(options?.settingsSection);
    } else {
      setSettingsInitialSection(undefined);
    }
    if (moduleId !== 'inventory') {
      setInventoryReturnToModule(null);
    }

    const nextEntry: Omit<NavStackEntry, 'timestamp'> = {
      module: moduleId,
      settingsSection: moduleId === 'settings' ? options?.settingsSection : undefined,
      branchId: erpStore.activeBranchId,
      openedBranchId: erpStore.openedBranchId,
    };

    // Top-level Left Sidebar switches anchor onto the current branch Dashboard root
    // so switching between unrelated sidebar modules (e.g. Advanced Stock Master -> Purchase Entry)
    // makes Back return cleanly to Dashboard instead of bouncing back to an unrelated module.
    let baseStack = navStackRef.current;
    if (options?.fromSidebar) {
      let lastDashIdx = -1;
      for (let i = baseStack.length - 1; i >= 0; i--) {
        if (baseStack[i].module === 'dashboard') {
          lastDashIdx = i;
          break;
        }
      }
      baseStack =
        lastDashIdx >= 0
          ? baseStack.slice(0, lastDashIdx + 1)
          : [createRootNavEntry({ branchId: erpStore.activeBranchId, openedBranchId: erpStore.openedBranchId })];
    }

    const nextStack =
      options?.fromSidebar && moduleId === 'dashboard'
        ? baseStack
        : pushNavStep(baseStack, nextEntry);
    const didPush =
      nextStack.length !== navStackRef.current.length ||
      nextStack[nextStack.length - 1]?.module !== activeModule;
    navStackRef.current = nextStack;
    if (didPush) {
      forwardStackRef.current = [];
      setNavHistoryTick((v) => v + 1);
    }

    if (typeof window !== 'undefined' && didPush) {
      window.history.pushState(
        {
          erpNav: true,
          depth: Math.max(0, nextStack.length - 1),
          module: moduleId,
          settingsSection: nextEntry.settingsSection,
          branchWorkspace: erpStore.openedBranchId || undefined,
        },
        ''
      );
    }

    pendingMainScrollRestoreRef.current =
      moduleId === activeModule
        ? null
        : moduleId === 'dashboard'
        ? moduleScrollPositionsRef.current[getModuleScrollKey(moduleId)] ?? 0
        : 0;

    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setIsEntrySessionLocked(false);
    setActiveModule(moduleId);
    setSidebarOpen(false);
  };

  const handleReturnFromInventoryAction = () => {
    const returnTarget = inventoryReturnToModule;
    setInventoryReturnToModule(null);
    setPendingInventoryAction(null);
    if (!returnTarget) return;
    if (navStackRef.current.length > 1 && navStackRef.current[navStackRef.current.length - 1]?.module === 'inventory') {
      navStackRef.current = navStackRef.current.slice(0, -1);
      setNavHistoryTick((v) => v + 1);
    }
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setActiveModule(returnTarget);
    setSidebarOpen(false);
  };

  const toggleGlobalSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopSidebarVisible((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('my_shop_erp_desktop_sidebar_visible', String(next));
        } catch {}
        return next;
      });
    } else {
      setSidebarOpen((v) => !v);
    }
  };

  const performStepBackNow = () => {
    captureCurrentScrollPositions();
    const currentEntry: NavStackEntry = {
      module: activeModule,
      settingsSection: activeModule === 'settings' ? settingsInitialSection : undefined,
      branchId: erpStore.activeBranchId,
      openedBranchId: erpStore.openedBranchId,
      timestamp: Date.now(),
    };
    const { nextStack, target } = popNavStep(navStackRef.current, {
      currentModule: activeModule,
      canAccess,
    });
    if (target.module !== activeModule || target.openedBranchId !== erpStore.openedBranchId) {
      forwardStackRef.current = [...forwardStackRef.current.slice(-24), currentEntry];
    }
    navStackRef.current = nextStack;
    setNavHistoryTick((v) => v + 1);

    // Restore branch workspace context cleanly when stepping back across branch boundaries
    if (isAdmin) {
      const targetOpened = target.openedBranchId || null;
      const targetBranch = target.branchId || (targetOpened ? targetOpened : 'ALL');
      if (targetOpened && targetOpened !== erpStore.openedBranchId) {
        erpStore.openBranchWorkspace(targetOpened, currentUser.name, currentUser.role);
      } else if (!targetOpened && erpStore.openedBranchId) {
        erpStore.selectBranchForOverview(targetBranch, currentUser.name, currentUser.role);
      }
    }

    if (target.module === 'settings') {
      setSettingsInitialSection(target.settingsSection);
    } else {
      setSettingsInitialSection(undefined);
    }
    pendingMainScrollRestoreRef.current =
      moduleScrollPositionsRef.current[getModuleScrollKey(target.module)] ?? 0;
    pendingSidebarFocusRestoreRef.current = target.module === 'dashboard' && Boolean(lastClickedSidebarModuleRef.current);
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setIsEntrySessionLocked(false);
    setActiveModule(target.module);
    setSidebarOpen(false);
  };

  const notifyEntrySessionLocked = () => {
    const msg = t(ERP_ENTRY_LOCK_NOTICE);
    setAccessBanner(msg);
    setTimeout(() => setAccessBanner((prev) => (prev === msg ? null : prev)), 4000);
  };

  const handleStepForward = () => {
    if (isEntrySessionLocked) {
      notifyEntrySessionLocked();
      return;
    }
    if (forwardStackRef.current.length === 0) return;
    captureCurrentScrollPositions();
    const nextForward = [...forwardStackRef.current];
    const target = nextForward.pop()!;
    forwardStackRef.current = nextForward;
    navStackRef.current = pushNavStep(navStackRef.current, {
      module: target.module,
      settingsSection: target.settingsSection,
      branchId: target.branchId,
      openedBranchId: target.openedBranchId,
    });
    setNavHistoryTick((v) => v + 1);

    if (isAdmin) {
      const targetOpened = target.openedBranchId || null;
      const targetBranch = target.branchId || (targetOpened ? targetOpened : 'ALL');
      if (targetOpened && targetOpened !== erpStore.openedBranchId) {
        erpStore.openBranchWorkspace(targetOpened, currentUser.name, currentUser.role);
      } else if (!targetOpened && erpStore.openedBranchId) {
        erpStore.selectBranchForOverview(targetBranch, currentUser.name, currentUser.role);
      }
    }

    if (target.module === 'settings') {
      setSettingsInitialSection(target.settingsSection);
    } else {
      setSettingsInitialSection(undefined);
    }
    pendingMainScrollRestoreRef.current =
      moduleScrollPositionsRef.current[getModuleScrollKey(target.module)] ?? 0;
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setActiveModule(target.module);
    setSidebarOpen(false);
  };

  const handleStepBack = (options?: { fromPopState?: boolean; confirmedClose?: boolean }) => {
    const confirmedClose = Boolean(options?.confirmedClose);
    const fromPopState = Boolean(options?.fromPopState);

    const resyncHistoryIfOverlayClosed = () => {
      if (fromPopState && typeof window !== 'undefined') {
        window.history.pushState(
          {
            erpNav: true,
            depth: Math.max(0, navStackRef.current.length - 1),
            module: activeModule,
            branchWorkspace: erpStore.openedBranchId || undefined,
          },
          ''
        );
      }
    };

    // 0. Always close open App Modals, Drawers, and Mobile Bottom Sheets FIRST before leaving the screen
    if (pendingNavConfirm) {
      setPendingNavConfirm(null);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (branchExitConfirm) {
      setBranchExitConfirm(null);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (logoutModalOpen && !logoutBusy) {
      setLogoutModalOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (isGlobalScannerOpen) {
      setIsGlobalScannerOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (isShortcutsHelpOpen) {
      setIsShortcutsHelpOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (isGlobalSearchOpen) {
      setIsGlobalSearchOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (sidebarOpen) {
      setSidebarOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }
    if (mobileOverlayStepBackRef.current && mobileOverlayStepBackRef.current()) {
      resyncHistoryIfOverlayClosed();
      return;
    }

    // 1. Always unwind active sub-view modals / detail panes / Settings sub-sections first (strictly 1 step)
    if (subViewStepBackRef.current && subViewStepBackRef.current()) {
      resyncHistoryIfOverlayClosed();
      return;
    }

    // 1B. Global F5 / F2 Entry-Session Back Lock:
    // While F5 New or F2 Edit is active, direct Back is strictly locked until F3 Cancel / Undo or Save completes.
    if (isEntrySessionLocked && !confirmedClose) {
      notifyEntrySessionLocked();
      setSidebarOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }

    // 2. If already at root Dashboard with single-item stack — exit opened branch if any
    if (navStackRef.current.length <= 1 && activeModule === 'dashboard') {
      if (isAdmin && erpStore.openedBranchId) {
        if (isWorkspaceDirty && !confirmedClose) {
          setBranchExitConfirm({ targetAction: 'dashboard' });
        } else {
          erpStore.closeBranchWorkspace(currentUser.role);
        }
      }
      return;
    }

    // 3. Protect ANY dirty entry screen before stepping back; if clean/empty, go back directly with NO popup
    if (isWorkspaceDirty && !confirmedClose) {
      setPendingNavConfirm({ isStepBack: true });
      setSidebarOpen(false);
      resyncHistoryIfOverlayClosed();
      return;
    }

    // 4. Pop strictly ONE step back to the immediate previous screen (never force Dashboard!)
    performStepBackNow();
  };

  stepBackHandlerRef.current = handleStepBack;
  openSalesInvoiceRef.current = () => {
    setIsGlobalSearchOpen(false);
    setIsShortcutsHelpOpen(false);
    if (!canAccess('sales_billing')) return;
    if (isAdminOverviewMode) {
      const targetBranchId =
        erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
          ? erpStore.activeBranchId
          : erpStore.getDefaultBranchId();
      if (targetBranchId && targetBranchId !== 'ALL') {
        erpStore.openBranchWorkspace(targetBranchId, currentUser.name, currentUser.role);
        executeNavigate('sales_billing');
        return;
      }
    }
    handleNavigate('sales_billing');
  };

  const handleNavigate = (
    moduleId: ModuleId,
    recordId?: string,
    options?: { settingsSection?: SettingsSectionId; fromSidebar?: boolean }
  ) => {
    if (moduleId === ('security' as any) || moduleId === 'backup_restore') {
      // Allow security deep links cleanly
    }
    if (isAdminOverviewMode && !ADMIN_OVERVIEW_ALLOWED.includes(moduleId) && !ADMIN_OVERVIEW_ALLOWED.includes(resolvePermissionKey(moduleId))) {
      setAccessBanner(t('Please select and open a branch first before accessing Sales, Purchase, Stock, Daily Cash, or Party transactions.'));
      setTimeout(() => setAccessBanner(null), 5000);
      resetNavStackToDashboard();
      return;
    }
    if (!isAdminOverviewMode && SUPER_ADMIN_OVERVIEW_ONLY.includes(moduleId)) {
      setAccessBanner(t('Employee Management, Salary & Advances, and Branch Management are available only in Super Admin Dashboard.'));
      setTimeout(() => setAccessBanner(null), 5000);
      return;
    }
    if (!canAccess(moduleId)) {
      setAccessBanner(
        t('Access Restricted: Your current role ({role}) does not have permission for "{module}".', {
          role: translateRole(currentUser.role),
          module: moduleId.replace(/_/g, ' '),
        })
      );
      setTimeout(() => setAccessBanner(null), 5000);
      return;
    }
    if (moduleId !== activeModule && isEntrySessionLocked) {
      notifyEntrySessionLocked();
      setSidebarOpen(false);
      return;
    }
    if (moduleId !== activeModule && isWorkspaceDirty) {
      setPendingNavConfirm({
        moduleId,
        recordId,
        settingsSection: options?.settingsSection,
        fromSidebar: options?.fromSidebar,
      });
      setSidebarOpen(false);
      return;
    }
    executeNavigate(moduleId, recordId, options);
  };

  const handleOpenSupervisorPortal = (supervisorId?: string | null) => {
    if (!isAdmin) return;
    if (isEntrySessionLocked) {
      notifyEntrySessionLocked();
      return;
    }
    setAdminPortalTarget({ type: 'supervisor', staffId: supervisorId || null });
    setSidebarOpen(false);
    executeNavigate('supervisor_portal');
  };

  const handleOpenDriverPortal = (driverId?: string | null) => {
    if (!isAdmin) return;
    if (isEntrySessionLocked) {
      notifyEntrySessionLocked();
      return;
    }
    setAdminPortalTarget({ type: 'driver', staffId: driverId || null });
    setSidebarOpen(false);
    executeNavigate('driver_portal');
  };

  const handleQuickBranchSelect = (nextBr: string) => {
    if (!nextBr) return;
    if (isEntrySessionLocked) {
      notifyEntrySessionLocked();
      return;
    }
    // STRICT BRANCH LOCK: Only Admin / Super Admin can switch branches or select All Branches
    if (!isAdmin) {
      setAccessBanner(t('Access Restricted: Only Admin / Super Admin can switch branches.'));
      setTimeout(() => setAccessBanner(null), 4000);
      return;
    }
    if (nextBr.startsWith('portal:supervisor:')) {
      const staffId = nextBr.replace('portal:supervisor:', '');
      handleOpenSupervisorPortal(staffId === 'ALL' ? null : staffId);
      return;
    }
    if (nextBr.startsWith('portal:driver:')) {
      const staffId = nextBr.replace('portal:driver:', '');
      handleOpenDriverPortal(staffId === 'ALL' ? null : staffId);
      return;
    }
    const hasUnsavedTransactionalDraft = isWorkspaceDirty && (isPosScreenModule || isPurchaseScreenModule || isPaymentVoucherModule || isRechargeRegisterModule);
    if (nextBr === 'ALL') {
      if (hasUnsavedTransactionalDraft && erpStore.openedBranchId) {
        requestBranchExit('switch_branch', 'ALL');
        return;
      }
      erpStore.closeBranchWorkspace(currentUser.role);
      if (!ADMIN_OVERVIEW_ALLOWED.includes(activeModule) && !ADMIN_OVERVIEW_ALLOWED.includes(resolvePermissionKey(activeModule))) {
        resetNavStackToDashboard();
      }
      setSidebarOpen(false);
      return;
    }
    if (hasUnsavedTransactionalDraft && erpStore.openedBranchId && nextBr !== erpStore.openedBranchId) {
      requestBranchExit('switch_branch', nextBr);
      return;
    }
    // Dashboard Branch Selector stays strictly in View-Only Overview Mode (openedBranchId = null).
    // Full Working Mode is entered explicitly via OPEN BRANCH (`handleOpenBranchWorkspace`).
    erpStore.selectBranchForOverview(nextBr, currentUser.name, currentUser.role);
    if (!ADMIN_OVERVIEW_ALLOWED.includes(activeModule) && !ADMIN_OVERVIEW_ALLOWED.includes(resolvePermissionKey(activeModule))) {
      resetNavStackToDashboard();
    }
    setSidebarOpen(false);
  };

  const handleOpenBranchWorkspace = (brId: string) => {
    if (!isAdminRole(currentUser.role)) return;
    erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
    // Preserve navigation history so e.g. Branches -> Magic Phone -> Back returns to Branches!
    const nextEntry: Omit<NavStackEntry, 'timestamp'> = {
      module: 'dashboard',
      branchId: brId,
      openedBranchId: brId,
    };
    const nextStack = pushNavStep(navStackRef.current, nextEntry);
    const didPush = nextStack.length !== navStackRef.current.length;
    navStackRef.current = nextStack;
    if (typeof window !== 'undefined' && didPush) {
      window.history.pushState(
        {
          erpNav: true,
          depth: Math.max(0, nextStack.length - 1),
          module: 'dashboard',
          branchWorkspace: brId,
        },
        ''
      );
    }
    setAccessBanner(null);
    setIsWorkspaceDirty(false);
    setActiveModule('dashboard');
    setSidebarOpen(false);
  };

  const handleExitBranchWorkspace = () => {
    requestBranchExit('dashboard');
  };

  const handleCurrencyChange = (currency: CurrencyCode) => {
    if (!isAdmin || isSupervisor) return;
    erpStore.updateSettings({ currency }, currentUser.name, currentUser.role);
  };

  const sidebarWidthClass =
    activePrefs.sidebarAppearance === 'compact'
      ? 'w-[78vw] max-w-[260px] lg:w-[216px] xl:w-[236px]'
      : activePrefs.sidebarAppearance === 'expanded'
      ? 'w-[84vw] max-w-[300px] lg:w-[264px] xl:w-[284px] 2xl:w-[300px]'
      : 'w-[82vw] max-w-[280px] lg:w-[236px] xl:w-[260px] 2xl:w-[280px]';

  const filteredVisibleMenuItems = displayedMenuItems.filter((item) => canAccess(item.id));
  const canStepBackNow = canGoBackInStack(
    navStackRef.current,
    activeModule,
    isAdmin ? erpStore.openedBranchId : null
  );

  const superAdminSwitchModalNode = superAdminSwitchOpen ? (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/65 dark:bg-black/75 liquid-glass-backdrop p-4 no-print"
      onClick={closeSuperAdminSwitchModal}
    >
      <div
        className="liquid-glass-modal border border-teal-300/80 dark:border-teal-700/70 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#134E4A] text-white flex items-center justify-center shrink-0 shadow">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {t('Switch to Super Admin')}
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('Enter Super Admin username and password to unlock full access.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSuperAdminSwitchModal}
            aria-label={t('Close')}
            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSuperAdminSwitchSubmit} className="space-y-3">
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {t('Super Admin Username')}
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                autoComplete="username"
                value={switchAdminUser}
                onChange={(e) => {
                  setSwitchAdminUser(e.target.value);
                  if (switchAdminError) setSwitchAdminError(null);
                }}
                placeholder={t('Enter Super Admin username')}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {t('Password')}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={switchAdminShowPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={switchAdminPass}
                onChange={(e) => {
                  setSwitchAdminPass(e.target.value);
                  if (switchAdminError) setSwitchAdminError(null);
                }}
                placeholder={t('Enter Super Admin password')}
                className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="button"
                onClick={() => setSwitchAdminShowPass((v) => !v)}
                aria-label={switchAdminShowPass ? t('Hide password') : t('Show password')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {switchAdminShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {switchAdminError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{switchAdminError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={closeSuperAdminSwitchModal}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#0F766E] to-[#0D9488] hover:from-[#115E59] hover:to-[#0F766E] text-white font-black shadow flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" />
              {t('Login as Super Admin')}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  if (isMobileViewport) {
    return (
      <CostVisibilityProvider currentUser={currentUser} defaultRevealed>
        <CancelGuardProvider>
          <MobileAppShell
            currentUser={currentUser}
            activeModule={activeModule}
            isAdmin={isAdmin}
            isDarkActive={isDarkActive}
            openedBranchId={erpStore.openedBranchId}
            canStepBack={canStepBackNow && !isEntrySessionLocked}
            canStepForward={navHistoryTick >= 0 && forwardStackRef.current.length > 0 && !isEntrySessionLocked}
            canAccess={canAccess}
            onNavigate={handleNavigate}
            onStepBack={() => handleStepBack()}
            onStepForward={handleStepForward}
            onRegisterOverlayBack={(handler) => {
              mobileOverlayStepBackRef.current = handler;
            }}
            onOpenGlobalSearch={() => setIsGlobalSearchOpen(true)}
            onToggleTheme={handleQuickThemeToggle}
            onQuickBranchSelect={handleQuickBranchSelect}
            onOpenBranch={handleOpenBranchWorkspace}
            onOpenSupervisorPortal={handleOpenSupervisorPortal}
            onOpenDriverPortal={handleOpenDriverPortal}
            onExitBranch={handleExitBranchWorkspace}
            onRequestLogout={handleRequestLogout}
            onOpenSuperAdminSwitch={!isSuper ? openSuperAdminSwitchModal : undefined}
            renderFallbackModule={() => {
              if (activeModule === 'purchase_returns') {
                return <ReturnsView currentUser={currentUser} initialMode="purchase" onDirtyChange={setIsWorkspaceDirty} />;
              }
              if (activeModule === 'sales_returns' || activeModule === 'sales_return') {
                return <ReturnsView currentUser={currentUser} initialMode="sales" onDirtyChange={setIsWorkspaceDirty} />;
              }
              if (activeModule === 'daily_cash') {
                return <DailyCashManagementView currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />;
              }
              if (activeModule === 'employees' || activeModule === 'salary_advance') {
                return <StaffHrView currentUser={currentUser} />;
              }
              if (activeModule === 'branch_management') {
                return (
                  <BranchManagementView
                    currentUser={currentUser}
                    onOpenBranch={(branchId: string) => {
                      handleOpenBranchWorkspace(branchId);
                    }}
                    onOpenBranchBarcode={(brId: string) => {
                      if (!isAdminRole(currentUser.role)) return;
                      erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                      executeNavigate('barcode_mgmt');
                    }}
                    onOpenSupervisorPortal={handleOpenSupervisorPortal}
                    onOpenDriverPortal={handleOpenDriverPortal}
                  />
                );
              }
              if (activeModule === 'settings') {
                return (
                  <MobileSettingsView
                    currentUser={currentUser}
                    isDarkActive={isDarkActive}
                    onToggleTheme={handleQuickThemeToggle}
                    initialSection={settingsInitialSection}
                  />
                );
              }
              if (activeModule === 'software_updates') {
                return (
                  <div className="p-3 sm:p-4 max-w-5xl mx-auto">
                    <DesktopUpdatesPanel currentUser={currentUser} />
                  </div>
                );
              }
              if (activeModule === 'about_me') {
                return (
                  <AboutMeView
                    currentUser={currentUser}
                    activeBranchId={
                      isAdmin
                        ? erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
                          ? erpStore.openedBranchId
                          : erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
                            ? erpStore.activeBranchId
                            : 'ALL'
                        : erpStore.getLockedBranchIdForUser(currentUser) || undefined
                    }
                    portalContext={isAdmin ? 'admin' : 'branch'}
                  />
                );
              }
              if (activeModule === 'driver_collection') {
                return <DriverCollectionView currentUser={currentUser} />;
              }
              if (activeModule === 'warranty_collection') {
                return <WarrantyCollectionView currentUser={currentUser} />;
              }
              if (activeModule === 'role_management') {
                return <EmployeeManagementView currentUser={currentUser} initialTab="roles" onDirtyChange={setIsWorkspaceDirty} />;
              }
              if (activeModule === 'backup_restore') {
                return <AuditLogsView currentUser={currentUser} initialTab="backup" />;
              }
              if (activeModule === 'audit_logs') {
                return <AuditLogsView currentUser={currentUser} initialTab="audit" />;
              }
              if (activeModule === 'shop_money_access') {
                return <ShopMoneyAccessView currentUser={currentUser} onEntryLockChange={setIsEntrySessionLocked} />;
              }
              if (activeModule === 'stock_checking') {
                return <StockCheckingView currentUser={currentUser} onBack={() => handleStepBack()} />;
              }
              if (activeModule === 'stock_adjustments') {
                return <StockAdjustmentsView currentUser={currentUser} />;
              }
              if (activeModule === 'stock_history') {
                return <StockHistoryView currentUser={currentUser} />;
              }
              if (activeModule === 'warranty_diary') {
                return <WarrantyDiaryView currentUser={currentUser} onEntryLockChange={setIsEntrySessionLocked} />;
              }
              if (activeModule === 'recharge_management') {
                return (
                  <RechargeManagementView
                    currentUser={currentUser}
                    onBack={() => handleStepBack()}
                    onEntryLockChange={setIsEntrySessionLocked}
                  />
                );
              }
              if (activeModule === 'customer_dues') {
                return <PartiesView mode="customer_dues" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />;
              }
              if (activeModule === 'supplier_payments') {
                return (
                  <PaymentVoucherView
                    currentUser={currentUser}
                    onDirtyChange={setIsWorkspaceDirty}
                    onEntryLockChange={setIsEntrySessionLocked}
                  />
                );
              }
              if (activeModule === 'party_statement') {
                return (
                  <StatementOfAccountView
                    currentUser={currentUser}
                    onBack={() => handleStepBack()}
                    onNavigate={handleNavigate}
                  />
                );
              }
              return (
                <DailyCashManagementView currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
              );
            }}
          />
          <GlobalErpSearchModal
            isOpen={isGlobalSearchOpen}
            onClose={() => setIsGlobalSearchOpen(false)}
            currentUser={currentUser}
            accessibleModules={filteredVisibleMenuItems.map((m) => ({ id: m.id, label: m.label }))}
            onNavigate={(mod, recId) => handleNavigate(mod, recId)}
          />
          <ToastContainer currentUser={currentUser} onNavigate={handleNavigate} />
          {superAdminSwitchModalNode}

          {/* Mobile Safe Exit & Logout Bottom Sheet */}
          {logoutModalOpen && (
            <div
              className="erp-m-sheet-backdrop no-print"
              onClick={() => {
                if (logoutBusy) return;
                setLogoutModalOpen(false);
                setLogoutNotice(null);
                setLogoutFallbackReady(false);
              }}
            >
              <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <LogOut className="w-4 h-4 text-rose-600" />
                    {t('Exit & Backup Confirmation')}
                  </h3>
                  <button
                    type="button"
                    disabled={logoutBusy}
                    onClick={() => {
                      if (logoutBusy) return;
                      setLogoutModalOpen(false);
                      setLogoutNotice(null);
                      setLogoutFallbackReady(false);
                    }}
                    className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 space-y-3 text-xs">
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t('Save a safety backup before logging out, or log out immediately.')}
                  </p>
                  {logoutNotice && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold">
                      {logoutNotice}
                    </div>
                  )}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={logoutBusy}
                      onClick={handleBackupAndLogout}
                      className="w-full min-h-[46px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black flex items-center justify-center gap-2 shadow-sm erp-m-tap"
                    >
                      {logoutBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <BackupIcon className="w-4 h-4" />}
                      <span>{logoutBusy ? t('Saving Backup & Exiting...') : t('Backup & Logout')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={logoutBusy}
                      onClick={executeLogoutDirect}
                      className="w-full min-h-[46px] px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-black flex items-center justify-center gap-2 shadow-sm erp-m-tap"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>{t('Logout Now')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={logoutBusy}
                      onClick={() => {
                        if (logoutBusy) return;
                        setLogoutModalOpen(false);
                        setLogoutNotice(null);
                        setLogoutFallbackReady(false);
                      }}
                      className="w-full min-h-[44px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold erp-m-tap"
                    >
                      {t('Cancel')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Mobile Access / Guidance Banner */}
          {accessBanner && (
            <div className="fixed top-14 inset-x-3 z-50 no-print">
              <div className="px-3.5 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/95 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs font-bold shadow-lg flex items-center justify-between gap-2">
                <span>{accessBanner}</span>
                <button
                  type="button"
                  onClick={() => setAccessBanner(null)}
                  className="p-1 rounded-lg hover:bg-amber-200/50 dark:hover:bg-amber-900/50 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Mobile Protected Branch Exit Confirmation Sheet */}
          {branchExitConfirm && (
            <div
              className="erp-m-sheet-backdrop no-print"
              onClick={() => setBranchExitConfirm(null)}
            >
              <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    {branchExitConfirm.targetAction === 'switch_branch'
                      ? t('Leave Current Branch Workspace?')
                      : t('Return to Admin Dashboard?')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setBranchExitConfirm(null)}
                    className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 space-y-3 text-xs">
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t('Are you sure you want to leave this branch and return to Admin Dashboard?')}
                  </p>
                  {isWorkspaceDirty && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 font-semibold">
                      {t('Unsaved work detected on this screen. Returning now will discard unsaved entries unless you save first.')}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setBranchExitConfirm(null)}
                      className="min-h-[44px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold erp-m-tap"
                    >
                      {t('Cancel')}
                    </button>
                    <button
                      type="button"
                      data-erp-mobile-confirm-exit-branch="true"
                      onClick={confirmBranchExit}
                      className="min-h-[44px] px-4 rounded-2xl bg-[#0F766E] text-white font-black shadow-sm erp-m-tap"
                    >
                      {t('Yes, Go Back')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <CancelConfirmDialog
            isOpen={Boolean(pendingNavConfirm)}
            onCancelNo={() => setPendingNavConfirm(null)}
            onConfirmYes={() => {
              const target = pendingNavConfirm;
              setPendingNavConfirm(null);
              if (!target) return;
              if (target.isStepBack) {
                performStepBackNow();
              } else if (target.moduleId) {
                executeNavigate(target.moduleId, target.recordId, {
                  settingsSection: target.settingsSection,
                  fromSidebar: target.fromSidebar,
                });
              }
            }}
          />
        </CancelGuardProvider>
      </CostVisibilityProvider>
    );
  }

  return (
    <CostVisibilityProvider currentUser={currentUser}>
    <CancelGuardProvider>
    <div
      className="h-[100dvh] w-full max-w-[100vw] overflow-hidden bg-transparent text-slate-900 dark:text-slate-100 flex flex-col antialiased"
      dir={dir}
    >
      {/* FULL-SCREEN WORKSPACE COMPACT BAR (Always visible across ALL Full-Screen modules so Back Button never disappears) */}
      {isFullScreenWorkspace && (() => {
        const activeProfile = isAllBranchesSelected ? null : erpStore.getBranchProfile(effectiveHeaderBranchId);
        const currentBr = activeProfile?.branch || erpStore.branches.find((b) => b.id === effectiveHeaderBranchId);
        const activeDisplayTitle = isAllBranchesSelected
          ? tr.allBranches
          : activeProfile
          ? (activeProfile.shopName !== activeProfile.branchName
              ? `${activeProfile.shopName} · ${activeProfile.branchName} (${activeProfile.branchCode})`
              : `${activeProfile.shopName} (${activeProfile.branchCode})`)
          : currentBr
          ? `${currentBr.shopName || currentBr.name} (${currentBr.branchCode})`
          : erpStore.getBranchName(effectiveHeaderBranchId);
        const prevEntry = peekPreviousNavStep(navStackRef.current, { currentModule: activeModule, canAccess });
        const prevLabel = prevEntry
          ? prevEntry.module === 'dashboard' && prevEntry.openedBranchId
            ? erpStore.getBranchName(prevEntry.openedBranchId)
            : t(MODULE_DISPLAY_LABELS[prevEntry.module] || tr.back)
          : tr.back;
        const canGoForwardNow = navHistoryTick >= 0 && forwardStackRef.current.length > 0;
        return (
          <div className="no-print shrink-0 z-40 bg-gradient-to-r from-[#134E4A] via-[#5E1438] to-[#134E4A] text-white px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 border-b border-[#99F6E4]/25 shadow-sm text-xs">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                data-erp-sidebar-toggle="true"
                onClick={toggleGlobalSidebar}
                aria-label={t('Toggle Side Menu')}
                title={t('Show / Hide Side Menu')}
                className="shrink-0 px-2 py-1 rounded-lg bg-white/14 hover:bg-white/24 border border-[#99F6E4]/35 text-white font-bold flex items-center gap-1 liquid-glass-btn-press"
              >
                <PanelLeft className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{t('Menu')}</span>
              </button>
              <button
                type="button"
                data-erp-global-dashboard-btn="true"
                disabled={isEntrySessionLocked}
                onClick={() => handleNavigate('dashboard')}
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Go to Dashboard')}
                className={`shrink-0 px-2 py-1 rounded-lg border font-bold flex items-center gap-1 whitespace-nowrap transition ${
                  isEntrySessionLocked
                    ? ERP_BACK_LOCKED_DARK_CLASS
                    : 'bg-white/14 hover:bg-white/24 border-[#99F6E4]/35 text-white liquid-glass-btn-press'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{tr.nav.dashboard}</span>
              </button>
              <button
                type="button"
                data-erp-global-back-btn="true"
                disabled={isEntrySessionLocked}
                onClick={() => handleStepBack()}
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : `${tr.back}: ${prevLabel} (Alt+B)`}
                className={`shrink-0 px-2 py-1 rounded-lg border font-bold flex items-center gap-1 whitespace-nowrap transition ${
                  isEntrySessionLocked
                    ? ERP_BACK_LOCKED_DARK_CLASS
                    : 'bg-white/14 hover:bg-white/24 border-[#99F6E4]/35 text-white liquid-glass-btn-press'
                }`}
              >
                {isEntrySessionLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                )}
                <span className="hidden sm:inline">{tr.back}</span>
              </button>
              <button
                type="button"
                data-erp-global-forward-btn="true"
                onClick={handleStepForward}
                disabled={!canGoForwardNow || isEntrySessionLocked}
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Forward')}
                className="shrink-0 px-2 py-1 rounded-lg bg-white/14 hover:bg-white/24 disabled:opacity-40 disabled:cursor-not-allowed border border-[#99F6E4]/35 text-white font-bold flex items-center gap-1 liquid-glass-btn-press whitespace-nowrap"
              >
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                <span className="hidden xl:inline">{t('Forward')}</span>
              </button>
              <div className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-white/10 border border-[#99F6E4]/30 text-[#E6F4F1] font-bold min-w-0">
                {activeProfile?.logoUrl ? (
                  <img
                    src={activeProfile.logoUrl}
                    alt={activeProfile.shopName}
                    className="w-4 h-4 rounded object-contain bg-white p-[1px] shrink-0"
                  />
                ) : (
                  <GitBranch className="w-3.5 h-3.5 text-[#99F6E4] shrink-0" />
                )}
                <span className="truncate">
                  <span className="hidden md:inline">{t('Currently Working In')}: </span>
                  {activeDisplayTitle}
                </span>
              </div>
              {isEntrySessionLocked ? (
                <span className="hidden sm:inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/25 border border-amber-300/60 text-amber-100 text-[10px] font-bold">
                  <Lock className="w-3 h-3 shrink-0" />
                  {t('Press F3 Undo to unlock Back')}
                </span>
              ) : isWorkspaceDirty ? (
                <span className="hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/50 text-amber-100 text-[10px] font-bold">
                  {t('Unsaved Changes')}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsGlobalSearchOpen(true)}
                title={`${t('Global ERP Search')} (Ctrl+Shift+F)`}
                aria-label={t('Global ERP Search')}
                className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/12 hover:bg-white/22 border border-[#99F6E4]/25 text-[#E6F4F1] font-semibold liquid-glass-btn-press"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <CostVisibilityToggleButton compact darkBar />
              <TotalSaleProfitToggleButton compact darkBar />
              {isAdmin && erpStore.openedBranchId && (
                <button
                  type="button"
                  disabled={isEntrySessionLocked}
                  onClick={() => requestBranchExit('dashboard')}
                  title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Back to Admin Dashboard')}
                  className={`px-2.5 py-1 rounded-lg font-black flex items-center gap-1 shadow-sm whitespace-nowrap transition ${
                    isEntrySessionLocked
                      ? ERP_BACK_LOCKED_DARK_CLASS
                      : 'bg-[#E6F4F1] hover:bg-white text-[#134E4A] liquid-glass-btn-press'
                  }`}
                >
                  <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                  <span className="hidden sm:inline">{t('Back to Admin Dashboard')}</span>
                  <span className="sm:hidden">{t('Admin')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRequestLogout}
                title={t('Logout')}
                aria-label={t('Logout')}
                className="lg:hidden px-2.5 py-1 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white font-bold flex items-center gap-1 transition whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('Logout')}</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* TOP BAR (Sticky/Pinned inside 100dvh flex shell; never overflows horizontally on small monitors) */}
      {!isFullScreenWorkspace && (() => {
        const activeBranchProfile = isAllBranchesSelected ? null : erpStore.getBranchProfile(effectiveHeaderBranchId);
        const headerBrandTitle = isAllBranchesSelected
          ? erpStore.settings.shopNameEn && erpStore.settings.shopNameEn !== 'MY ERP'
            ? erpStore.settings.shopNameEn
            : 'Billing App'
          : activeBranchProfile
          ? activeBranchProfile.shopName
          : erpStore.settings.shopNameEn && erpStore.settings.shopNameEn !== 'MY ERP'
          ? erpStore.settings.shopNameEn
          : 'Billing App';
        const activeBranchLabel = isAllBranchesSelected
          ? tr.allBranches
          : activeBranchProfile
          ? `${activeBranchProfile.branchName}${activeBranchProfile.branchCode ? ` (${activeBranchProfile.branchCode})` : ''}`
          : erpStore.getBranchName(effectiveHeaderBranchId);
        const prevStep = peekPreviousNavStep(navStackRef.current, { currentModule: activeModule, canAccess });
        const prevStepLabel = prevStep
          ? prevStep.module === 'dashboard' && prevStep.openedBranchId
            ? erpStore.getBranchName(prevStep.openedBranchId)
            : t(MODULE_DISPLAY_LABELS[prevStep.module] || tr.back)
          : tr.back;
        const showGlobalHeaderBack = true;
        const canGoForwardHeader = navHistoryTick >= 0 && forwardStackRef.current.length > 0;
        return (
          <header className="no-print shrink-0 z-30 lg:z-40 w-full max-w-full overflow-x-hidden liquid-glass-topbar border-b px-2.5 lg:px-3.5 py-1.5 flex items-center lg:flex-wrap justify-between gap-x-1.5 gap-y-1">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 lg:flex-none lg:max-w-[440px] xl:max-w-[490px] overflow-hidden">
              <button
                type="button"
                data-erp-sidebar-toggle="true"
                onClick={toggleGlobalSidebar}
                aria-label={t('Toggle Side Menu')}
                title={t('Show / Hide Side Menu')}
                className="shrink-0 flex items-center justify-center w-9 h-9 rounded-xl liquid-glass-control border text-[#134E4A] dark:text-slate-200 liquid-glass-btn-press"
              >
                <PanelLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                data-erp-global-dashboard-btn="true"
                disabled={isEntrySessionLocked}
                onClick={() => handleNavigate('dashboard')}
                className={`shrink-0 h-9 px-2 rounded-xl border text-xs font-bold flex items-center gap-1 transition ${
                  isEntrySessionLocked
                    ? ERP_BACK_LOCKED_LIGHT_CLASS
                    : 'liquid-glass-control text-[#134E4A] dark:text-slate-200 liquid-glass-btn-press'
                }`}
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Go to Dashboard')}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">{tr.nav.dashboard}</span>
              </button>

              {showGlobalHeaderBack && (
                <button
                  type="button"
                  data-erp-global-back-btn="true"
                  disabled={isEntrySessionLocked}
                  onClick={() => handleStepBack()}
                  className={`shrink-0 h-9 px-2 rounded-xl text-xs font-bold flex items-center gap-1 transition ${
                    isEntrySessionLocked
                      ? `border ${ERP_BACK_LOCKED_LIGHT_CLASS}`
                      : 'erp-back-btn liquid-glass-btn-press'
                  }`}
                  title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : `${tr.back}: ${prevStepLabel} (Alt+B)`}
                >
                  {isEntrySessionLocked ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                  )}
                  <span className="hidden sm:inline">{tr.back}</span>
                </button>
              )}

              <button
                type="button"
                data-erp-global-forward-btn="true"
                onClick={handleStepForward}
                disabled={!canGoForwardHeader || isEntrySessionLocked}
                className="shrink-0 h-9 px-2 rounded-xl liquid-glass-control border text-[#134E4A] dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold flex items-center gap-1 liquid-glass-btn-press"
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Forward')}
              >
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </button>

              <div
                onClick={() => handleNavigate('dashboard')}
                className="flex items-center gap-2 lg:gap-2.5 cursor-pointer min-w-0 overflow-hidden"
              >
                <SoftwareBrandLogo
                  size="sm"
                  alt="Billing App"
                  className="shadow-md shadow-[#0F766E]/20 ring-1 ring-[#99F6E4]/70"
                />
                {activeBranchProfile?.logoUrl && (
                  <img
                    src={activeBranchProfile.logoUrl}
                    alt={activeBranchProfile.shopName}
                    title={activeBranchProfile.shopName}
                    className="w-7 h-7 lg:w-8 lg:h-8 rounded-lg object-contain bg-white border border-[#99F6E4]/70 dark:border-slate-700 p-0.5 shrink-0"
                  />
                )}
                <div className="min-w-0 overflow-hidden">
                  <span className="font-black text-[#0F1F24] dark:text-white text-sm lg:text-base tracking-tight leading-none block truncate">
                    {headerBrandTitle}
                  </span>
                  <span className="text-[10px] text-[#0F766E] dark:text-[#99F6E4] font-semibold block leading-tight truncate lg:hidden">
                    {activeBranchLabel}
                  </span>
                  <span className="hidden lg:block text-[10px] text-[#4E676E] dark:text-[#99F6E4]/90 font-medium leading-tight truncate">
                    {isAllBranchesSelected
                      ? `${tr.allBranches} · ${t('Admin Control Center')}`
                      : `${activeBranchLabel}${activeBranchProfile?.phone ? ` · ${activeBranchProfile.phone}` : ''}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Controls: Mobile stays compact single-row; Desktop (lg+) wraps cleanly inside viewport */}
            <div className="flex items-center lg:flex-wrap justify-end gap-1.5 min-w-0 shrink-0 lg:shrink lg:flex-1">
              {/* Global ERP Search Trigger (Ctrl+Shift+F) */}
              <button
                type="button"
                data-erp-global-search-btn="true"
                onClick={() => setIsGlobalSearchOpen(true)}
                title={`${t('Global ERP Search')} (Ctrl+Shift+F)`}
                aria-label={t('Global ERP Search')}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl liquid-glass-control border text-[#4E676E] dark:text-slate-300 hover:text-[#134E4A] dark:hover:text-white text-xs font-semibold liquid-glass-btn-press shrink-0"
              >
                <Search className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#99F6E4]" />
                <span className="hidden 2xl:inline">{t('Search ERP')}</span>
                <kbd className="erp-kbd hidden xl:inline-flex ltr-keep">Ctrl+Shift+F</kbd>
              </button>

              {/* Single-Branch Badge / Multi-Branch Switcher */}
              <div className="hidden lg:flex items-center gap-1.5 liquid-glass-control border rounded-xl px-2.5 py-1 text-xs shrink-0">
                <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#99F6E4] shrink-0" />
                {SINGLE_BRANCH_MODE ? (
                  <span className="text-[#0F1F24] dark:text-white font-bold max-w-[165px] 2xl:max-w-[220px] truncate">
                    {(() => {
                      const b = headerSelectableBranches[0];
                      if (!b) return erpStore.settings.shopNameEn || 'Main Branch';
                      return b.shopName?.trim() && b.shopName.trim().toLowerCase() !== b.name.trim().toLowerCase()
                        ? `${b.shopName.trim()} — ${b.name}`
                        : b.name;
                    })()}
                  </span>
                ) : (
                  <select
                    value={effectiveHeaderBranchId}
                    disabled={!isAdmin || Boolean(erpStore.openedBranchId)}
                    onChange={(e) => handleQuickBranchSelect(e.target.value)}
                    title={
                      erpStore.openedBranchId
                        ? t('Locked to opened branch. Click "Back to Admin Dashboard" to switch branch.')
                        : t('Select Branch')
                    }
                    aria-label={t('Select Branch')}
                    className="bg-transparent text-[#0F1F24] dark:text-white font-bold focus:outline-none disabled:opacity-90 disabled:cursor-default max-w-[118px] xl:max-w-[165px] 2xl:max-w-[205px] truncate"
                  >
                    {isAdmin ? (
                      <>
                        <optgroup label={t('Branches')} className="bg-white dark:bg-slate-900">
                          <option value="ALL" className="bg-white dark:bg-slate-900">{tr.allBranches}</option>
                          {headerSelectableBranches.map((b) => (
                            <option key={b.id} value={b.id} className="bg-white dark:bg-slate-900">
                              {b.shopName?.trim() && b.shopName.trim().toLowerCase() !== b.name.trim().toLowerCase()
                                ? `${b.shopName.trim()} — ${b.name}`
                                : b.name} ({b.branchCode})
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : (
                      headerSelectableBranches.map((b) => (
                        <option key={b.id} value={b.id} className="bg-white dark:bg-slate-900">
                          {b.shopName?.trim() && b.shopName.trim().toLowerCase() !== b.name.trim().toLowerCase()
                            ? `${b.shopName.trim()} — ${b.name}`
                            : b.name} ({b.branchCode})
                        </option>
                      ))
                    )}
                  </select>
                )}
              </div>

              {/* Per-User Quick Language Selector (Desktop lg+ in Header; Mobile in Sidebar Drawer) */}
              <div className="hidden lg:flex items-center gap-1 liquid-glass-control border rounded-xl px-2 py-1 text-xs shrink-0">
                <Languages className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#99F6E4] shrink-0" />
                <select
                  value={activeUiLang}
                  onChange={(e) => {
                    const nextLang = e.target.value as Language;
                    setGlobalLanguage(nextLang, currentUser.id);
                    const updated = erpStore.employees.find((emp) => emp.id === currentUser.id);
                    if (updated) setCurrentUser({ ...updated });
                  }}
                  aria-label={t('Interface Language')}
                  className="bg-transparent text-[#0F1F24] dark:text-white font-bold focus:outline-none text-[11px]"
                >
                  {UI_LANGUAGES_ORDERED.map((lang) => (
                    <option key={lang.id} value={lang.id} className="bg-white dark:bg-slate-900">
                      {lang.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Independent Purchase Cost (F11) & Aggregate Total Sale Profit Switches */}
              <div className="hidden lg:flex items-center gap-1.5 shrink-0">
                <CostVisibilityToggleButton compact />
                <TotalSaleProfitToggleButton compact />
              </div>

              {/* Per-User Light / Dark Mode Switch (All Viewports, compact fixed size on mobile) */}
              <button
                type="button"
                onClick={handleQuickThemeToggle}
                title={isDarkActive ? t('Switch to Light Mode') : t('Switch to Dark Mode')}
                aria-label={isDarkActive ? t('Switch to Light Mode') : t('Switch to Dark Mode')}
                className="flex items-center justify-center w-9 h-9 lg:w-auto lg:h-auto lg:p-2 rounded-xl liquid-glass-control border text-[#134E4A] dark:text-slate-200 liquid-glass-btn-press shrink-0"
              >
                {isDarkActive ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[#0F766E]" />}
              </button>

              <div className="hidden lg:flex items-center gap-2">
                <OfflineIndicator />
                <PWAInstallButton />
              </div>

              {/* Admin One-Time Google Cloud Connection (Super Admin Only — Hidden for Branch Accounts) */}
              {isSuper && !isSupervisor && (() => {
                const cloudActive = erpStore.isAdminCloudActive() || Boolean(erpStore.firebaseUser?.email);
                return (
                  <button
                    type="button"
                    disabled={cloudConnecting}
                    onClick={async () => {
                      if (cloudActive) {
                        handleNavigate('settings', undefined, { settingsSection: 'backup_restore' });
                        return;
                      }
                      setCloudConnecting(true);
                      try {
                        await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name);
                      } catch (err: any) {
                        if (!isPopupBlockedError(err)) {
                          setAccessBanner(err?.message || t('Google Cloud sign-in cancelled or failed.'));
                        }
                      } finally {
                        setCloudConnecting(false);
                      }
                    }}
                    title={
                      cloudActive
                        ? `${t('Permanent Cloud Connected')}: ${erpStore.adminCloudStatus.email || erpStore.firebaseUser?.email || erpStore.settings.adminCloudEmail || t('Admin Google Account')}`
                        : t('One-Time Admin Google Cloud Connection')
                    }
                    className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded-xl border text-xs font-bold transition shrink-0 ${
                      cloudActive
                        ? erpStore.lastBackupError
                          ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                          : 'bg-emerald-50/90 dark:bg-emerald-950/70 border-emerald-300/80 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50/90 dark:bg-amber-950/70 border-amber-300/80 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/70'
                    }`}
                  >
                    {cloudActive ? (
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <CloudOff className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden 2xl:inline">
                      {cloudConnecting
                        ? t('Connecting...')
                        : cloudActive
                        ? t('Cloud Connected')
                        : t('Connect Google Cloud')}
                    </span>
                  </button>
                );
              })()}

              {/* Signed-in Operator Badge (Desktop lg+) — Clicking Salesman/Staff name opens quick Super Admin login */}
              <div
                onClick={() => {
                  if (!isSuper) {
                    openSuperAdminSwitchModal();
                  } else {
                    handleNavigate('about_me');
                  }
                }}
                title={
                  !isSuper
                    ? `${currentUser.name} (${translateRole(currentUser.role)}) — ${t('Click to switch to Super Admin')}`
                    : `${currentUser.name} (${translateRole(currentUser.role)})`
                }
                className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded-xl bg-[#E6F4F1]/85 dark:bg-[#0F766E]/30 hover:bg-[#CCFBF1]/90 dark:hover:bg-[#0F766E]/50 border border-[#99F6E4]/85 dark:border-[#99F6E4]/30 text-xs text-[#0F1F24] dark:text-white cursor-pointer shrink-0 liquid-glass-btn-press"
              >
                <div className="w-5 h-5 rounded-md bg-gradient-to-br from-[#0F766E] to-[#134E4A] flex items-center justify-center text-[10px] font-black text-white">
                  {currentUser.name.charAt(0)}
                </div>
                <div className={isRtl ? 'text-right' : 'text-left'}>
                  <span className="font-bold text-[#0F1F24] dark:text-white block leading-none">{currentUser.name.split(' ')[0]}</span>
                  <span className="text-[9px] text-[#0F766E] dark:text-[#99F6E4] uppercase font-semibold block leading-tight">
                    {translateRole(currentUser.role)}
                  </span>
                </div>
                {!isSuper && (
                  <ShieldCheck className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#99F6E4] shrink-0" />
                )}
              </div>

              {/* Single Explicit Exit & Backup Button (Desktop + Mobile — no duplicate in sidebar) */}
              <button
                type="button"
                data-erp-exit-backup-btn="true"
                onClick={handleRequestLogout}
                title={t('Exit & Backup Confirmation')}
                aria-label={t('Exit & Backup')}
                className="flex items-center justify-center gap-1 w-9 h-9 lg:w-auto lg:h-auto lg:px-2.5 lg:py-1.5 rounded-xl bg-rose-50/85 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900 border border-rose-300/80 dark:border-rose-700/60 text-rose-700 dark:text-rose-300 text-xs font-bold liquid-glass-btn-press shrink-0 whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">{t('Exit & Backup')}</span>
              </button>
            </div>
          </header>
        );
      })()}

      {/* Opened Branch Workspace Top Banner (Hidden in Single-Branch Mode & Full-Screen Workspaces) */}
      {!SINGLE_BRANCH_MODE && !isFullScreenWorkspace && isAdmin && erpStore.openedBranchId && (() => {
        const wsBranch = erpStore.branches.find((b) => b.id === erpStore.openedBranchId);
        return (
          <div className="no-print bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#134E4A] text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 shadow-sm border-b border-[#99F6E4]/25">
            <div className="flex items-center gap-2 font-black">
              <GitBranch className="w-4 h-4 text-[#99F6E4] shrink-0" />
              <span>
                {t('Currently Working In')}: {wsBranch ? `${wsBranch.name} (${wsBranch.branchCode})` : erpStore.getBranchName(erpStore.openedBranchId)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isEntrySessionLocked}
                onClick={() => requestBranchExit('dashboard')}
                title={isEntrySessionLocked ? t(ERP_ENTRY_LOCK_NOTICE) : t('Back to Admin Dashboard')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg font-black text-[11px] shadow transition ${
                  isEntrySessionLocked
                    ? ERP_BACK_LOCKED_DARK_CLASS
                    : 'bg-[#E6F4F1] text-[#134E4A] hover:bg-white liquid-glass-btn-press'
                }`}
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                {t('Back to Admin Dashboard')}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Offline IndexedDB Sync Notice */}
      {!erpStore.isOnline && (
        <div className="no-print bg-amber-600 text-white px-4 py-2 text-xs flex items-center justify-center gap-2 font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {erpStore.settings.strictOnlineSync
              ? t('STRICT ONLINE CLOUD MODE ACTIVE: Internet connection lost. Reconnect to sync invoices, purchases, and stock with Cloud Firestore.')
              : t('OFFLINE WORKSPACE ACTIVE: Records are saved safely in IndexedDB offline queue and will auto-sync once internet reconnects.')}
          </span>
        </div>
      )}

      {/* Supervisor Global Read-Only Notice */}
      {isSupervisor && (
        <div className="no-print bg-amber-50 dark:bg-amber-950/90 border-b border-amber-300 dark:border-amber-500/40 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-center gap-2 font-semibold">
          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{t('SUPERVISOR READ-ONLY MODE: Monitoring active across permitted screens. Direct editing/deletion disabled; authorized verifications enabled.')}</span>
        </div>
      )}

      {/* Inline Access Warning Banner (replaces window.alert) */}
      {accessBanner && (
        <div className="no-print bg-rose-50 dark:bg-rose-950/90 border-b border-rose-300 dark:border-rose-500/50 px-4 py-2 text-xs text-rose-900 dark:text-rose-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{accessBanner}</span>
          </div>
          <button type="button" onClick={() => setAccessBanner(null)} className="text-rose-600 dark:text-rose-300 hover:text-rose-900 dark:hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cloud Data Load Diagnostics & Safe Recovery Banner */}
      <CloudLoadDiagnosticBanner
        currentUser={currentUser}
        onOpenBackupRestore={
          isAdmin
            ? () => {
                setSettingsInitialSection('backup_restore');
                handleNavigate('backup_restore');
              }
            : undefined
        }
        onConnectCloud={async () => {
          if (cloudConnecting) return;
          setCloudConnecting(true);
          try {
            await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name, true);
          } catch (err: any) {
            if (!isPopupBlockedError(err)) {
              setAccessBanner(err?.message || t('Unable to connect Cloud Firestore account.'));
              setTimeout(() => setAccessBanner(null), 6000);
            }
            throw err;
          } finally {
            setCloudConnecting(false);
          }
        }}
      />

      {/* MAIN BODY (Locked inside 100dvh flex container so Sidebar & Header/Logout NEVER overflow or get cut off) */}
      <div className="flex-1 flex w-full max-w-full min-w-0 min-h-0 overflow-hidden">
        {/* MOBILE SIDEBAR BACKDROP (Above sticky z-30 header, below z-50 drawer) */}
        {sidebarOpen && (
          <div
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
            onTouchMove={(e) => e.preventDefault()}
            className="no-print fixed inset-0 z-40 bg-slate-950/55 liquid-glass-backdrop touch-none lg:hidden"
          />
        )}

        {/* SIDEBAR (Global Hide/Show: full-height drawer on mobile; smooth collapsible column on lg+ desktop) */}
        <aside
          ref={sidebarAsideRef}
          data-erp-global-sidebar="true"
          data-sidebar-visible={desktopSidebarVisible ? 'true' : 'false'}
          onScroll={(e) => {
            savedMobileSidebarScrollTopRef.current = e.currentTarget.scrollTop;
          }}
          aria-label={t('ERP Navigation Menu')}
          className={`no-print fixed top-0 ${
            isRtl ? 'right-0 border-l' : 'left-0 border-r'
          } h-[100dvh] z-50 overflow-y-auto overscroll-contain touch-pan-y lg:static lg:h-full lg:z-auto lg:overflow-hidden shrink-0 transition-all duration-300 ease-in-out ${
            desktopSidebarVisible
              ? `${sidebarWidthClass} lg:opacity-100`
              : 'w-[82vw] max-w-[280px] lg:w-0 lg:max-w-0 lg:min-w-0 lg:border-0 lg:opacity-0 lg:pointer-events-none'
          } liquid-glass-sidebar liquid-sidebar-drawer border-slate-200/80 dark:border-slate-700/60 flex flex-col ${
            sidebarOpen
              ? 'translate-x-0 shadow-2xl'
              : isRtl
              ? 'translate-x-full lg:translate-x-0'
              : '-translate-x-full lg:translate-x-0'
          }`}
        >
          {/* Mobile Drawer Top Header with Prominent Close (X) Button */}
          <div className="sticky top-0 z-10 shrink-0 px-4 py-3 border-b border-slate-200/80 dark:border-slate-700/60 liquid-glass-topbar flex items-center justify-between lg:hidden">
            <div className="flex items-center gap-2 min-w-0">
              <SoftwareBrandLogo
                size="sm"
                alt="Billing App"
                className="w-7 h-7 lg:w-7 lg:h-7 ring-1 ring-cyan-500/30"
              />
              {!isAllBranchesSelected && erpStore.getBranchOwnLogoUrl(effectiveHeaderBranchId) && (
                <img
                  src={erpStore.getBranchOwnLogoUrl(effectiveHeaderBranchId)}
                  alt="Branch Logo"
                  className="w-6 h-6 rounded object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
                />
              )}
              <div className="min-w-0">
                <span className="font-bold text-slate-900 dark:text-white text-sm block leading-none truncate">
                  {(!isAllBranchesSelected && erpStore.getBranchProfile(effectiveHeaderBranchId)?.shopName) ||
                    (erpStore.settings.shopNameEn && erpStore.settings.shopNameEn !== 'MY ERP'
                      ? erpStore.settings.shopNameEn
                      : 'Billing App')}
                </span>
                <span className="text-[10px] text-cyan-600 dark:text-cyan-400 font-normal block truncate mt-0.5">
                  {currentUser.name} ({translateRole(currentUser.role)})
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t('Close sidebar menu')}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile Active Branch Workspace & Quick Controls (Placed right below Billing App Menu header and above 1. Dashboard) */}
          <div className="lg:hidden shrink-0 px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-cyan-50/50 dark:bg-slate-950/60 space-y-2 text-xs">
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-400 flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5" />
                {t('ACTIVE BRANCH WORKSPACE')}
              </label>
              <select
                value={effectiveHeaderBranchId}
                disabled={!isAdmin || Boolean(erpStore.openedBranchId)}
                onChange={(e) => handleQuickBranchSelect(e.target.value)}
                aria-label={t('Active Branch Workspace')}
                className="w-full bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-700 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900 dark:text-white disabled:opacity-90 disabled:cursor-default"
              >
                {isAdmin && !SINGLE_BRANCH_MODE ? (
                  <>
                    <optgroup label={t('Branches')}>
                      <option value="ALL">{tr.allBranches}</option>
                      {headerSelectableBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.shopName?.trim() && b.shopName.trim().toLowerCase() !== b.name.trim().toLowerCase()
                            ? `${b.shopName.trim()} — ${b.name}`
                            : b.name} ({b.branchCode})
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  headerSelectableBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.shopName?.trim() && b.shopName.trim().toLowerCase() !== b.name.trim().toLowerCase()
                        ? `${b.shopName.trim()} — ${b.name}`
                        : b.name} ({b.branchCode})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2 py-1.5 flex-1 min-w-0">
                <Languages className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <select
                  value={activeUiLang}
                  onChange={(e) => {
                    const nextLang = e.target.value as Language;
                    setGlobalLanguage(nextLang, currentUser.id);
                    const updated = erpStore.employees.find((emp) => emp.id === currentUser.id);
                    if (updated) setCurrentUser({ ...updated });
                  }}
                  aria-label={t('Mobile Interface Language')}
                  className="bg-transparent text-slate-900 dark:text-white font-bold focus:outline-none text-[11px] w-full"
                >
                  {UI_LANGUAGES_ORDERED.map((lang) => (
                    <option key={lang.id} value={lang.id} className="bg-white dark:bg-slate-900">
                      {lang.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <CostVisibilityToggleButton className="w-full py-2 rounded-xl" />
              <TotalSaleProfitToggleButton className="w-full py-2 rounded-xl" />
            </div>

            {isAdmin && !isSupervisor && isSuper && (
              <div className="grid grid-cols-1 gap-2">
                {(() => {
                  const cloudActive = erpStore.isAdminCloudActive() || Boolean(erpStore.firebaseUser?.email);
                  return (
                    <button
                      type="button"
                      disabled={cloudConnecting}
                      onClick={async () => {
                        if (cloudActive) {
                          setSettingsInitialSection('backup_restore');
                          handleNavigate('settings');
                          return;
                        }
                        setCloudConnecting(true);
                        try {
                          await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name);
                        } catch (err: any) {
                          if (!isPopupBlockedError(err)) {
                            setAccessBanner(err?.message || t('Google Cloud sign-in cancelled or failed.'));
                          }
                        } finally {
                          setCloudConnecting(false);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-bold transition ${
                        cloudActive
                          ? erpStore.lastBackupError
                            ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-50 dark:bg-amber-950/70 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {cloudActive ? <Cloud className="w-3.5 h-3.5 shrink-0" /> : <CloudOff className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">
                        {cloudConnecting ? t('Connecting...') : cloudActive ? t('Cloud Ready') : t('Connect Cloud')}
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <OfflineIndicator />
              <PWAInstallButton />
            </div>
          </div>

          {/* Navigation Menu List (1. Dashboard directly below workspace controls, scrolling cleanly inside drawer) */}
          <div
            ref={sidebarNavRef}
            onScroll={(e) => {
              savedSidebarScrollTopRef.current = e.currentTarget.scrollTop;
            }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
              const container = sidebarNavRef.current;
              if (!container) return;
              const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-sidebar-module]'));
              if (buttons.length === 0) return;
              const activeIdx = buttons.indexOf(document.activeElement as HTMLButtonElement);
              let nextIdx = activeIdx;
              if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : Math.min(buttons.length - 1, activeIdx + 1);
              else if (e.key === 'ArrowUp') nextIdx = activeIdx <= 0 ? 0 : activeIdx - 1;
              else if (e.key === 'Home') nextIdx = 0;
              else if (e.key === 'End') nextIdx = buttons.length - 1;
              if (nextIdx >= 0 && buttons[nextIdx]) {
                e.preventDefault();
                buttons[nextIdx].focus();
                buttons[nextIdx].scrollIntoView({ block: 'nearest' });
                savedSidebarScrollTopRef.current = container.scrollTop;
                const mod = buttons[nextIdx].getAttribute('data-sidebar-module') as ModuleId | null;
                if (mod) lastClickedSidebarModuleRef.current = mod;
              }
            }}
            className="p-2.5 space-y-1 lg:flex-1 lg:overflow-y-auto"
          >
            {filteredVisibleMenuItems.map((item, idx) => {
              const Icon = item.icon;
              const isActive = activeModule === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  data-sidebar-module={item.id}
                  onClick={() => {
                    lastClickedSidebarModuleRef.current = item.id;
                    if (sidebarNavRef.current) {
                      savedSidebarScrollTopRef.current = sidebarNavRef.current.scrollTop;
                    }
                    handleNavigate(item.id, undefined, { fromSidebar: true });
                  }}
                  className={`w-full flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl text-[11.5px] xl:text-xs font-semibold liquid-glass-nav-item focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    isActive
                      ? 'liquid-glass-nav-active text-white'
                      : item.highlight
                      ? 'bg-[#E6F4F1]/85 dark:bg-[#0F766E]/30 hover:bg-[#99F6E4]/45 dark:hover:bg-[#0F766E]/45 text-[#0F766E] dark:text-[#E6F4F1] border border-[#99F6E4]/90 dark:border-[#99F6E4]/35 font-bold'
                      : 'text-[#0F1F24] dark:text-slate-300 hover:bg-white/75 dark:hover:bg-slate-800/70 hover:text-[#0F766E] dark:hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 text-start">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : item.highlight ? 'text-[#0F766E] dark:text-[#99F6E4]' : 'text-[#4E676E] dark:text-slate-400'}`} />
                    <span className="whitespace-normal break-words leading-snug">{`${idx + 1}. ${item.label}`}</span>
                  </div>
                  {item.alwaysOn && (
                    <span className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ltr-keep ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-100/90 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400'
                    }`}>
                      ON
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="shrink-0 p-2.5 border-t border-[#99F6E4]/55 dark:border-slate-700/60 bg-white/45 dark:bg-slate-950/40 text-[10.5px] text-[#4E676E] dark:text-slate-400 space-y-1.5">
            <div className="flex items-center justify-between text-[#0F1F24] dark:text-slate-200">
              <span>{t('By Jahagir')}</span>
              <span className="text-[#0F766E] dark:text-[#99F6E4] font-mono text-[10px] font-semibold ltr-keep">+9779800961009</span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#4E676E]">
              <button
                type="button"
                onClick={() => handleNavigate('about_me')}
                title={t('About Software')}
                className="inline-flex items-center gap-1.5 font-semibold text-[#0F1F24] dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-[#99F6E4] transition ltr-keep"
              >
                <SoftwareBrandLogo size="xs" alt="Billing App" />
                <span>{OFFICIAL_SOFTWARE_NAME}</span>
              </button>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                <span className="ltr-keep">{erpStore.settings.currency}</span> {t('Active')}
              </span>
            </div>
          </div>
        </aside>

        {/* MAIN VIEWPORT */}
        <main
          ref={mainScrollRef}
          onScroll={(e) => {
            if (!isFullScreenWorkspace) {
              moduleScrollPositionsRef.current[getModuleScrollKey(activeModule)] = e.currentTarget.scrollTop;
            }
          }}
          className={`erp-module-viewport flex-1 min-w-0 min-h-0 bg-transparent ${
            isStatementOfAccountModule || isPaymentVoucherModule || isRechargeRegisterModule
              ? 'flex flex-col overflow-hidden p-1.5 sm:p-2'
              : lockDesktopPosViewport
              ? 'flex flex-col overflow-hidden p-1.5 sm:p-2'
              : isPurchaseScreenModule || activeModule === 'warranty_diary'
              ? 'flex flex-col overflow-y-auto overflow-x-hidden p-1.5 sm:p-2'
              : 'overflow-y-auto overflow-x-hidden p-1.5 sm:p-2'
          }`}
        >
          <div
            key={isFullScreenWorkspace ? 'fullscreen-workspace' : `module-${activeModule}`}
            className={`erp-liquid-page-stage ${
              lockDesktopPosViewport
                ? 'w-full max-w-none flex-1 min-h-0 flex flex-col overflow-hidden'
                : isPurchaseScreenModule || activeModule === 'warranty_diary'
                ? 'w-full max-w-none flex-1 min-h-0 flex flex-col min-w-0'
                : 'w-full max-w-none space-y-2.5 min-w-0 min-h-full'
            }`}
          >
            {/* 1. Dashboard (Dedicated Premium Admin Portal for Admin/Super Admin; DashboardView for Branch Staff) */}
            {activeModule === 'dashboard' &&
              (isAdmin ? (
                <DesktopAdminPortalView
                  currentUser={currentUser}
                  openedBranchId={erpStore.openedBranchId}
                  canAccess={canAccess}
                  onNavigate={handleNavigate}
                  onQuickBranchSelect={handleQuickBranchSelect}
                  onOpenBranch={handleOpenBranchWorkspace}
                  onOpenSupervisorPortal={handleOpenSupervisorPortal}
                  onOpenDriverPortal={handleOpenDriverPortal}
                  onExitBranch={handleExitBranchWorkspace}
                />
              ) : (
                <DashboardView
                  currentUser={currentUser}
                  canAccess={canAccess}
                  onNavigate={handleNavigate}
                  onOpenBranch={handleOpenBranchWorkspace}
                  onOpenShopMoneyExcess={(brId) => {
                    if (!isAdminRole(currentUser.role)) return;
                    erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                    executeNavigate('shop_money_access');
                  }}
                />
              ))}

            {/* 2. Sales / Billing (Unified All-in-One) & Strict Category-Isolated Shortcuts */}
            {(activeModule === 'sales_billing' || activeModule === 'invoice') && (
              <SalesBillingView key="sales-unified" currentUser={currentUser} categoryScope="all" onNavigateModule={handleNavigate} onDirtyChange={setIsWorkspaceDirty} onEntryLockChange={setIsEntrySessionLocked} hideInlineBack onBack={() => handleStepBack({ confirmedClose: true })} />
            )}
            {activeModule === 'mobile_sales' && (
              <SalesBillingView key="sales-mobile" currentUser={currentUser} initialDepartment="mobile" categoryScope="mobile" onNavigateModule={handleNavigate} onDirtyChange={setIsWorkspaceDirty} onEntryLockChange={setIsEntrySessionLocked} hideInlineBack onBack={() => handleStepBack({ confirmedClose: true })} />
            )}
            {activeModule === 'watch_sales' && (
              <SalesBillingView key="sales-watch" currentUser={currentUser} initialDepartment="watch" categoryScope="watch" onNavigateModule={handleNavigate} onDirtyChange={setIsWorkspaceDirty} onEntryLockChange={setIsEntrySessionLocked} hideInlineBack onBack={() => handleStepBack({ confirmedClose: true })} />
            )}

            {/* 3. Mobile Department (Strict Mobile Only) */}
            {activeModule === 'mobile_accessories' && (
              <SalesBillingView key="dept-mobile" currentUser={currentUser} initialDepartment="mobile" categoryScope="mobile" onNavigateModule={handleNavigate} onDirtyChange={setIsWorkspaceDirty} onEntryLockChange={setIsEntrySessionLocked} hideInlineBack onBack={() => handleStepBack({ confirmedClose: true })} />
            )}

            {/* 4. Watch Department (Strict Watch Only — Luxury Watch Boutique Liquid Glass Design) */}
            {activeModule === 'watch_module' && (
              <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-amber-400/40 dark:border-amber-500/30 bg-gradient-to-br from-amber-50/60 via-white/70 to-amber-100/40 dark:from-slate-900/90 dark:via-amber-950/20 dark:to-slate-950/90 shadow-md overflow-hidden">
                <div className="shrink-0 px-3 py-1.5 bg-gradient-to-r from-amber-700 via-amber-600 to-yellow-600 text-white flex items-center justify-between text-xs font-black tracking-wide">
                  <span className="flex items-center gap-1.5">
                    <Watch className="w-4 h-4" />
                    <span>{t('WATCH BOUTIQUE · POST SALE')}</span>
                  </span>
                  <span className="text-[10px] font-bold uppercase opacity-90">{t('Strict Watch Inventory')}</span>
                </div>
                <div className="flex-1 min-h-0 flex flex-col">
                  <SalesBillingView key="dept-watch" currentUser={currentUser} initialDepartment="watch" categoryScope="watch" onNavigateModule={handleNavigate} onDirtyChange={setIsWorkspaceDirty} onEntryLockChange={setIsEntrySessionLocked} hideInlineBack onBack={() => handleStepBack({ confirmedClose: true })} />
                </div>
              </div>
            )}

            {/* 5. Warranty Paper Creator & Warranty RMA */}
            {(activeModule === 'mobile_service' || activeModule === 'repair_service' || activeModule === 'service_management') && (
              <RepairServiceView currentUser={currentUser} initialTab="jobs" />
            )}
            {activeModule === 'warranty_management' && (
              <RepairServiceView currentUser={currentUser} initialTab="warranty" />
            )}
            {/* 6. Separate Mobile Repairing Category & Section */}
            {activeModule === 'mobile_repairing' && (
              <MobileRepairingView
                currentUser={currentUser}
                onNavigateModule={handleNavigate}
                onOpenAddRepairingStock={() => {
                  setInventoryReturnToModule('mobile_repairing');
                  setPendingInventoryAction({ mode: 'add_repairing' });
                  handleNavigate('inventory');
                }}
                onOpenEditRepairingStock={(itemId) => {
                  setInventoryReturnToModule('mobile_repairing');
                  setPendingInventoryAction({ mode: 'edit_repairing', itemId });
                  handleNavigate('inventory');
                }}
              />
            )}
            {activeModule === 'no_stock_service' && (
              <NoStockServiceView currentUser={currentUser} />
            )}

            {/* 6. Purchase Management */}
            {(activeModule === 'purchase_management' || activeModule === 'mobile_purchase' || activeModule === 'watch_purchase') && (
              <PurchaseManagementView
                key={`purchase-${activeModule}`}
                currentUser={currentUser}
                categoryScope={
                  activeModule === 'mobile_purchase'
                    ? 'mobile'
                    : activeModule === 'watch_purchase'
                    ? 'watch'
                    : 'all'
                }
                onDirtyChange={setIsWorkspaceDirty}
                onEntryLockChange={setIsEntrySessionLocked}
                hideInlineBack
                onBack={() => handleStepBack({ confirmedClose: true })}
                registerStepBack={(fn) => {
                  subViewStepBackRef.current = fn;
                }}
              />
            )}

            {/* 7. Purchase Returns */}
            {activeModule === 'purchase_returns' && (
              <ReturnsView currentUser={currentUser} initialMode="purchase" onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 8. Sales Returns */}
            {(activeModule === 'sales_returns' || activeModule === 'sales_return') && (
              <ReturnsView currentUser={currentUser} initialMode="sales" onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 9. Inventory / Stock + Stock Checking + Barcode + Adjustments */}
            {(activeModule === 'inventory' || activeModule === 'mobile_phones' || activeModule === 'watches') && (
              <InventoryView
                currentUser={currentUser}
                initialTab={activeModule === 'mobile_phones' ? 'mobiles' : activeModule === 'watches' ? 'watches' : 'all'}
                pendingRepairingAction={pendingInventoryAction}
                onConsumedPendingAction={() => setPendingInventoryAction(null)}
                onReturnAfterRepairingModal={inventoryReturnToModule ? handleReturnFromInventoryAction : undefined}
                onNavigateModule={handleNavigate}
                onDirtyChange={setIsWorkspaceDirty}
                registerStepBack={(fn) => {
                  subViewStepBackRef.current = fn;
                }}
              />
            )}
            {activeModule === 'stock_checking' && (
              <StockCheckingView currentUser={currentUser} />
            )}
            {activeModule === 'barcode_mgmt' && (
              <BarcodeManagerView currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}
            {activeModule === 'stock_adjustments' && (
              <StockAdjustmentsView currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 10. Customers */}
            {activeModule === 'customers' && (
              <PartiesView mode="customers" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* Statement of Account - Complete List (Strict Branch-Isolated Ledger, standalone full-screen header) */}
            {activeModule === 'party_statement' && (
              <StatementOfAccountView
                currentUser={currentUser}
                onBack={() => handleStepBack()}
                onNavigate={handleNavigate}
              />
            )}

            {/* 11. Suppliers */}
            {activeModule === 'suppliers' && (
              <PartiesView mode="suppliers" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 12. Customer Dues Collection */}
            {activeModule === 'customer_dues' && (
              <PartiesView mode="customer_dues" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 13. Supplier Payment Vouchers (PV) */}
            {activeModule === 'supplier_payments' && (
              <PaymentVoucherView
                currentUser={currentUser}
                onDirtyChange={setIsWorkspaceDirty}
                onEntryLockChange={setIsEntrySessionLocked}
              />
            )}

            {/* 14. Driver Cash Collection & Warranty Collection */}
            {activeModule === 'driver_collection' && (
              <DriverCollectionView currentUser={currentUser} />
            )}
            {activeModule === 'warranty_collection' && (
              <WarrantyCollectionView currentUser={currentUser} />
            )}

            {/* 15. Cash Book */}
            {activeModule === 'cashbook' && (
              <FinancialsView mode="cashbook" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 16. Daily Cash Closing (Always ON) */}
            {activeModule === 'daily_cash' && (
              <DailyCashManagementView currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 16B. Recharge Management (Independent Multi-Operator Branch-Isolated Module, standalone full-screen header) */}
            {activeModule === 'recharge_management' && (
              <RechargeManagementView
                currentUser={currentUser}
                onBack={() => handleStepBack({ confirmedClose: true })}
                onDirtyChange={setIsWorkspaceDirty}
                onEntryLockChange={setIsEntrySessionLocked}
                onNavigateModule={handleNavigate}
              />
            )}

            {/* 16C. Shop Money Access (Strictly Branch-Isolated Separate Ledger) */}
            {activeModule === 'shop_money_access' && (
              <ShopMoneyAccessView
                currentUser={currentUser}
                onDirtyChange={setIsWorkspaceDirty}
                onEntryLockChange={setIsEntrySessionLocked}
              />
            )}

            {/* 16D. Receipt / Change / Return Diary (Warranty) — Zero-Stock Shop-Level Diary */}
            {activeModule === 'warranty_diary' && (
              <WarrantyDiaryView
                currentUser={currentUser}
                onDirtyChange={setIsWorkspaceDirty}
                onEntryLockChange={setIsEntrySessionLocked}
              />
            )}

            {/* 17. Expenses */}
            {activeModule === 'expenses' && (
              <FinancialsView mode="expenses" currentUser={currentUser} onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 18. Employees */}
            {activeModule === 'employees' && (
              <EmployeeManagementView currentUser={currentUser} initialTab="employees" onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 19. Salary & Advance */}
            {activeModule === 'salary_advance' && (
              <StaffHrView currentUser={currentUser} />
            )}

            {/* 21. Branch Management */}
            {activeModule === 'branch_management' && (
              <BranchManagementView
                currentUser={currentUser}
                onOpenBranch={handleOpenBranchWorkspace}
                onOpenBranchReports={(brId) => {
                  if (!isAdminRole(currentUser.role)) return;
                  erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                  executeNavigate('reports');
                }}
                onOpenBranchBarcode={(brId) => {
                  if (!isAdminRole(currentUser.role)) return;
                  erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                  executeNavigate('barcode_mgmt');
                }}
                onOpenShopMoneyExcess={(brId) => {
                  if (!isAdminRole(currentUser.role)) return;
                  erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                  executeNavigate('shop_money_access');
                }}
                onOpenSupervisorPortal={handleOpenSupervisorPortal}
                onOpenDriverPortal={handleOpenDriverPortal}
              />
            )}

            {/* 22. Reports */}
            {activeModule === 'reports' && (
              <ReportsView currentUser={currentUser} initialDepartment="mobile" />
            )}
            {activeModule === 'sales_reports' && (
              <ReportsView currentUser={currentUser} initialReportKey="sales_summary" />
            )}
            {activeModule === 'profit_reports' && (
              <ReportsView currentUser={currentUser} initialDepartment="overall" initialReportKey="profit_summary" />
            )}
            {activeModule === 'item_profiles' && (
              <ReportsView currentUser={currentUser} initialReportKey="item_wise_profit" />
            )}

            {/* 23. Stock History */}
            {activeModule === 'stock_history' && (
              <StockHistoryView currentUser={currentUser} />
            )}

            {/* 24. Role & Permission Management */}
            {activeModule === 'role_management' && (
              <EmployeeManagementView currentUser={currentUser} initialTab="roles" onDirtyChange={setIsWorkspaceDirty} />
            )}

            {/* 26. Company & Currency Settings */}
            {activeModule === 'settings' && (
              <SettingsView
                currentUser={currentUser}
                initialSection={settingsInitialSection}
                onDirtyChange={setIsWorkspaceDirty}
                registerStepBack={(fn) => {
                  subViewStepBackRef.current = fn;
                }}
                onSectionPush={(sec) => {
                  if (typeof window !== 'undefined') {
                    window.history.pushState(
                      {
                        erpNav: true,
                        module: 'settings',
                        settingsSection: sec,
                        branchWorkspace: erpStore.openedBranchId || undefined,
                      },
                      ''
                    );
                  }
                }}
                onUserUpdate={(u) => {
                  if (u.preferences?.themeMode) {
                    setGuestThemeMode(u.preferences.themeMode);
                    persistLocalThemeMode(u.preferences.themeMode);
                    applyDocumentTheme(u.preferences.themeMode);
                  }
                  setCurrentUser({ ...u, preferences: u.preferences ? { ...u.preferences } : undefined });
                }}
                onNavigateModule={handleNavigate}
              />
            )}

            {/* 27. Audit Logs */}
            {activeModule === 'audit_logs' && (
              <AuditLogsView currentUser={currentUser} initialTab="audit" />
            )}

            {/* 28. Backup & Restore */}
            {activeModule === 'backup_restore' && (
              <AuditLogsView currentUser={currentUser} initialTab="backup" />
            )}

            {/* 28b. Software Updates */}
            {activeModule === 'software_updates' && (
              <div className="max-w-5xl mx-auto">
                <DesktopUpdatesPanel currentUser={currentUser} />
              </div>
            )}

            {/* 29. About & Owner Info */}
            {activeModule === 'about_me' && (
              <AboutMeView
                currentUser={currentUser}
                activeBranchId={
                  isAdmin
                    ? erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
                      ? erpStore.openedBranchId
                      : erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
                        ? erpStore.activeBranchId
                        : 'ALL'
                    : erpStore.getLockedBranchIdForUser(currentUser) || undefined
                }
                portalContext={isAdmin ? 'admin' : 'branch'}
              />
            )}
          </div>
        </main>
      </div>

      {/* Non-Blocking Real-Time Toast Overlay & Bottom Save Status Bar */}
      <ToastContainer currentUser={currentUser} onNavigate={handleNavigate} />
      <SaveStatusBar
        onRetrySync={async () => {
          await erpStore.retryCloudConnectionAndSync();
        }}
      />

      {/* Global Keyboard Shortcuts Help Panel (Ctrl+/) & Global ERP Search Modal (Ctrl+Shift+F) */}
      <KeyboardShortcutsHelpModal
        isOpen={isShortcutsHelpOpen}
        onClose={() => setIsShortcutsHelpOpen(false)}
        config={currentUser.preferences?.keyboardShortcuts}
        onOpenSettings={() => {
          setSettingsInitialSection('appearance');
          handleNavigate('settings', undefined, { settingsSection: 'appearance' });
        }}
      />
      <GlobalErpSearchModal
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        currentUser={currentUser}
        accessibleModules={filteredVisibleMenuItems.map((m) => ({ id: m.id, label: m.label }))}
        onNavigate={(mod, recId) => handleNavigate(mod, recId)}
      />

      {/* Safe Exit & Backup Confirmation Modal */}
      {renderExitBackupModal()}

      {/* Global Barcode / IMEI Scanner */}
      <BarcodeScannerModal
        isOpen={isGlobalScannerOpen}
        onClose={() => setIsGlobalScannerOpen(false)}
        onItemDetected={(detected) => {
          if (detected.type === 'mobile' || detected.type === 'watch') {
            executeNavigate('inventory');
          } else {
            executeNavigate('mobile_service');
          }
        }}
      />

      {/* Protected Branch Exit Confirmation Modal */}
      {branchExitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 dark:bg-black/75 liquid-glass-backdrop p-4">
          <div className="liquid-glass-modal border border-slate-300/80 dark:border-slate-700/70 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {branchExitConfirm.targetAction === 'switch_branch'
                    ? t('Leave Current Branch Workspace?')
                    : t('Return to Admin Dashboard?')}
                </h3>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t('Are you sure you want to leave this branch and return to Admin Dashboard?')}
                </p>
              </div>
            </div>

            {isWorkspaceDirty && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 font-semibold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {t('Unsaved work detected on this screen. Returning now will discard unsaved entries unless you save first.')}
                </span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setBranchExitConfirm(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={confirmBranchExit}
                className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black shadow"
              >
                {t('Yes, Go Back')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Protected Navigation Exit Confirmation Modal (Unified "Do you want to cancel?" Yes / No) */}
      <CancelConfirmDialog
        isOpen={Boolean(pendingNavConfirm)}
        onCancelNo={() => setPendingNavConfirm(null)}
        onConfirmYes={() => {
          const target = pendingNavConfirm;
          setPendingNavConfirm(null);
          if (!target) return;
          if (target.isStepBack) {
            performStepBackNow();
          } else if (target.moduleId) {
            executeNavigate(target.moduleId, target.recordId, {
              settingsSection: target.settingsSection,
              fromSidebar: target.fromSidebar,
            });
          }
        }}
      />
      {superAdminSwitchModalNode}
    </div>
    </CancelGuardProvider>
    </CostVisibilityProvider>
  );
}
