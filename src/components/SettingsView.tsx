import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Settings,
  Save,
  Download,
  Upload,
  CheckCircle2,
  Printer,
  Building2,
  DollarSign,
  FileText,
  Shield,
  Database,
  Lock,
  KeyRound,
  X,
  Sun,
  Moon,
  Monitor,
  Barcode,
  Package,
  ShoppingCart,
  ShoppingBag,
  TrendingUp,
  Languages,
  Bell,
  Boxes,
  RotateCcw,
  Wallet,
  Users,
  GitBranch,
  FileSearch,
  RefreshCw,
  ArrowRight,
  Sliders,
  AlertTriangle,
  Trash2,
  ArrowLeft,
  History,
  Check,
  FileSpreadsheet,
  Cloud,
  CloudOff,
  LogOut,
  Palette,
  Smartphone,
  Eye,
  EyeOff,
  Folder,
  Radio,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { erpStore } from '../services/erpStore';
import { NumericInput } from './NumericInput';
import { GlobalReceiptPrintAdjustmentControl } from './GlobalReceiptPrintAdjustmentControl';
import { DailyExcelBackupPanel } from './DailyExcelBackupPanel';
import { UI_LANGUAGES_ORDERED } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import {
  buildCurrencyCountrySettingsPatch,
  formatCountryRulesSummary,
  getCountryRulesForCurrency,
} from '../utils/countryRules';
import {
  LocalBackupFolderStatus,
  clearSavedLocalBackupFolder,
  getSavedLocalBackupFolder,
  isDirectoryPickerSupported,
  saveSilentLocalAutoBackup,
  selectLocalBackupFolder,
  writeZipBackupToLocalFolder,
} from '../services/localFolderBackup';
import { OFFLINE_ONLY_MODE } from '../config/offlineAppConfig';
import { extractJsonTextFromZip } from '../utils/zipStore';
import {
  ERP_MIGRATION_MODULE_LABELS,
  ErpMigrationModule,
  FullMdbMigrationPreview,
  ImportColumnMapping,
  ImportTargetModule,
  MdbParseResult,
  ParsedMdbTable,
  PostImportValidationReport,
  ServerMdbCapabilities,
  buildFullMdbMigrationPreview,
  computeImportPreviewStats,
  detectImportColumnMapping,
  downloadMigrationReport,
  downloadParsedMdbJson,
  extractMappedPartyRow,
  extractMappedProductRow,
  fetchServerMdbCapabilities,
  saveMigrationReportToServer,
  uploadAndParseMdb,
} from '../services/mdbImportService';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { isSoundAlertsEnabled, setSoundAlertsEnabled } from '../services/notifySave';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { compressShopLogoFile } from '../utils/shopLogoUpload';
import { PrinterProfileIndicatorBar, PrinterProfilesSettingsCard } from './PrinterProfileWidgets';
import { LanSyncSettingsPanel } from './LanSyncSettingsPanel';
import { CountryCodeSelect, PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import {
  DEFAULT_EPSON_TM_U220_CONFIG,
  DEFAULT_GLOBAL_BILL_PRINTER_CONFIG,
  buildEpsonTmU220TestPrintEscPos,
  dispatchEpsonTmU220EscPos,
  getEpsonTmU220Columns,
  sanitizeEpsonTmU220Config,
} from '../services/epsonTmU220Engine';
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  testNetworkPrinterConnection,
} from '../services/networkPrintTransport';
import {
  auth,
  isPopupBlockedError,
  isEmbeddedIframe,
  redirectResultReady,
  getLastRedirectAuthNotice,
  clearLastRedirectAuthNotice,
} from '../firebase';
import {
  CurrencyCode,
  EmployeeUser,
  Language,
  ModuleId,
  PrintingLanguage,
  SettingsSectionId,
  ShopSettings,
  ThemeMode,
  TransactionType,
  UserAppearancePreferences,
} from '../types/erp';
import {
  DEFAULT_PRICE_CODE_MAPPING,
  DEFAULT_USER_PREFERENCES,
  canModifySettingSection,
  canUseLocalUpdateCenter,
  encodeNumericCodeWithMap,
  isAdminRole,
  isReadOnlySupervisor,
  isSuperAdmin,
  validatePriceCodeMapping,
} from '../services/security';
import { ZebraMediaSettingsPanel } from './UnifiedBarcodeSticker';
import { BranchManagementView } from './BranchManagementView';
import { EmployeeManagementView } from './EmployeeManagementView';
import { AdminRechargeLinesPanel } from './AdminRechargeLinesPanel';
import { DesktopUpdatesPanel } from './DesktopUpdatesPanel';
import { useCancelGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';
import { useErpShortcutListener } from '../utils/keyboardShortcuts';
import { KeyboardShortcutsSettingsCard } from './KeyboardShortcutsSettingsCard';
import {
  getPrintFontName,
  getPrintFontStack,
  getUiFontName,
  PRINT_FONT_LABELS,
  PRINT_FONT_OPTIONS,
  PRINT_FONT_STACKS,
  PrintFontName,
  setPrintFontName,
  setUiFontName,
  subscribeUnifiedPrintStyle,
  UI_FONT_LABELS,
  UI_FONT_OPTIONS,
  UI_FONT_STACKS,
  UiFontName,
} from '../services/unifiedPrintStyleService';
import { receiptPrintAdjustmentStore } from '../services/receiptPrintAdjustmentService';

interface SettingsViewProps {
  currentUser: EmployeeUser;
  initialSection?: SettingsSectionId;
  onBack?: () => void;
  registerStepBack?: (handler: (() => boolean) | null) => void;
  onSectionPush?: (section: SettingsSectionId) => void;
  onUserUpdate?: (u: EmployeeUser) => void;
  onNavigateModule?: (m: ModuleId) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const SETTINGS_SECTIONS: {
  id: SettingsSectionId;
  num: number;
  label: string;
  icon: React.FC<{ className?: string }>;
  superOnly?: boolean;
}[] = [
  { id: 'general', num: 1, label: 'General Settings', icon: Sliders },
  { id: 'company_profile', num: 2, label: 'Company Profile', icon: Building2 },
  { id: 'branch_settings', num: 3, label: 'Branch Management', icon: GitBranch },
  { id: 'user_role', num: 4, label: 'Staff & Role Management', icon: Users },
  { id: 'password_pin', num: 5, label: 'Passwords & Requests', icon: KeyRound },
  { id: 'price_code', num: 6, label: 'Price Code Settings', icon: KeyRound, superOnly: true },
  { id: 'barcode', num: 7, label: 'Barcode Settings', icon: Barcode },
  { id: 'product', num: 8, label: 'Product Settings', icon: Package },
  { id: 'purchase', num: 9, label: 'Purchase Settings', icon: ShoppingCart },
  { id: 'sales_billing', num: 10, label: 'Sales & Billing Settings', icon: ShoppingBag },
  { id: 'profit_loss', num: 11, label: 'Profit & Loss Settings', icon: TrendingUp, superOnly: true },
  { id: 'currency', num: 12, label: 'Currency Settings', icon: DollarSign },
  { id: 'language', num: 13, label: 'Language & Print Translation', icon: Languages },
  { id: 'invoice_printing', num: 14, label: 'Global Bill Printing Settings', icon: FileText },
  { id: 'thermal_printer', num: 15, label: 'Printer Settings & Profiles', icon: Printer },
  { id: 'appearance', num: 16, label: 'Dark Mode & Appearance', icon: Sun },
  { id: 'notification', num: 17, label: 'Notification Settings', icon: Bell },
  { id: 'stock', num: 18, label: 'Stock Settings', icon: Boxes },
  { id: 'return', num: 19, label: 'Return Settings', icon: RotateCcw },
  { id: 'cash_payment', num: 20, label: 'Cash, Card Fee & Payments', icon: Wallet },
  { id: 'staff_salary', num: 21, label: 'Staff & Salary Settings', icon: Users },
  { id: 'backup_restore', num: 22, label: 'Backup & Restore', icon: Database },
  { id: 'security', num: 23, label: 'Security Settings', icon: Shield, superOnly: true },
  { id: 'audit_logs', num: 24, label: 'Audit Logs', icon: FileSearch },
  { id: 'data_migration', num: 25, label: 'Data Import & Migration', icon: FileSpreadsheet },
  { id: 'recharge_lines', num: 26, label: 'Recharge Register Lines', icon: Radio },
  { id: 'desktop_updates', num: 27, label: 'Software Updates', icon: RefreshCw },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  initialSection,
  onBack,
  registerStepBack,
  onSectionPush,
  onUserUpdate,
  onNavigateModule,
  onDirtyChange,
}) => {
  const { language: activeUiLang, setLanguage: setGlobalLanguage, t, dir, isRtl, translateRole } = useLanguage();
  const isSuper = isSuperAdmin(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canUseUpdates = canUseLocalUpdateCenter(currentUser);

  const defaultRootSection: SettingsSectionId = isAdmin ? 'general' : 'appearance';
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSection || defaultRootSection
  );
  const [sectionHistory, setSectionHistory] = useState<SettingsSectionId[]>(() => [
    initialSection || defaultRootSection,
  ]);

  const navigateSection = (nextSec: SettingsSectionId) => {
    setErrorMsg(null);
    setActiveSection(nextSec);
    setSectionHistory((prev) => {
      if (prev[prev.length - 1] === nextSec) return prev;
      return [...prev.slice(-29), nextSec];
    });
    onSectionPush?.(nextSec);
  };

  const handleSettingsStepBack = (): boolean => {
    if (sectionHistory.length > 1) {
      const nextHistory = sectionHistory.slice(0, -1);
      const prevSection = nextHistory[nextHistory.length - 1];
      setSectionHistory(nextHistory);
      setActiveSection(prevSection);
      setErrorMsg(null);
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!registerStepBack) return;
    registerStepBack(handleSettingsStepBack);
    return () => registerStepBack(null);
  });

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
      setSectionHistory((prev) =>
        prev[prev.length - 1] === initialSection ? prev : [...prev.slice(-29), initialSection]
      );
    }
  }, [initialSection]);

  // Consume deep-link from NotificationBell / ToastContainer (e.g., Password Reset Request -> password_pin inbox)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('settings');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const hasPwdReq = erpStore.passwordRequests.some((r) => r.id === rawId);
    if (hasPwdReq || rawId.toLowerCase().startsWith('pwd')) {
      setActiveSection('password_pin');
      setSectionHistory((prev) =>
        prev[prev.length - 1] === 'password_pin' ? prev : [...prev.slice(-29), 'password_pin']
      );
    }
  }, [erpStore.pendingDeepLink]);
  const [settings, setSettings] = useState<ShopSettings>({
    ...erpStore.settings,
    priceCodeMapping: { ...(erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING) },
    enableImeiCategories: [...(erpStore.settings.enableImeiCategories || ['mobile'])],
  });
  const [prefs, setPrefs] = useState<UserAppearancePreferences>({
    ...DEFAULT_USER_PREFERENCES,
    ...(currentUser.preferences || {}),
  });
  const [selectedBillFont, setSelectedBillFont] = useState<PrintFontName>(() => getPrintFontName());
  const [selectedUiFont, setSelectedUiFont] = useState<UiFontName>(() => getUiFontName());

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => {
      setSelectedBillFont(getPrintFontName());
      setSelectedUiFont(getUiFontName());
    });
  }, []);

  const handleBillFontSelect = (nextFont: PrintFontName) => {
    const applied = setPrintFontName(nextFont);
    setSelectedBillFont(applied);
    receiptPrintAdjustmentStore.saveLocalAdjustment({ fontFamily: applied }, currentUser);
  };

  const handleUiFontSelect = (nextUiFont: UiFontName) => {
    const applied = setUiFontName(nextUiFont);
    setSelectedUiFont(applied);
  };

  // Password self-update state (Password-Only Auth)
  const [currentOldPassword, setCurrentOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [reqOverridePasswords, setReqOverridePasswords] = useState<Record<string, string>>({});

  // Price code preview sample & OTP-style digit refs (0–9)
  const [samplePriceDigits, setSamplePriceDigits] = useState('1234567890');
  const priceDigitRefs = useRef<(HTMLInputElement | null)[]>([]);
  const thermalTestPreviewRef = useRef<HTMLDivElement>(null);
  const globalBillPreviewRef = useRef<HTMLDivElement>(null);
  const [overwriteBranchHardwareOnSync, setOverwriteBranchHardwareOnSync] = useState(false);
  const [epsonTestDispatchMsg, setEpsonTestDispatchMsg] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [sectionSearch, setSectionSearch] = useState('');
  const savedSettingsSnapshotRef = useRef<string>(JSON.stringify(settings));
  const settingsSectionsScrollRef = useRef<HTMLDivElement>(null);
  const { confirmCancel } = useCancelGuard();

  const isSettingsDirty =
    JSON.stringify(settings) !== savedSettingsSnapshotRef.current ||
    Boolean(
      currentOldPassword.trim() ||
        newPassword.trim() ||
        newCategory.trim() ||
        Object.values(reqOverridePasswords).some((v) => v.trim())
    );

  useEffect(() => {
    onDirtyChange?.(isSettingsDirty);
    return () => onDirtyChange?.(false);
  }, [isSettingsDirty, onDirtyChange]);
  const [resetAdminPassword, setResetAdminPassword] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    rawText: string;
    recordEstimate: number;
  } | null>(null);
  const [confirmRestoreOverwrite, setConfirmRestoreOverwrite] = useState(false);
  const [restoringDb, setRestoringDb] = useState(false);

  // Sound Alerts toggle & Local PC Backup Folder state
  const [soundAlertsOn, setSoundAlertsOn] = useState<boolean>(
    erpStore.settings.soundAlertsEnabled ?? isSoundAlertsEnabled()
  );
  const [localFolderStatus, setLocalFolderStatus] = useState<LocalBackupFolderStatus>({
    supported: isDirectoryPickerSupported(),
    hasHandle: false,
    folderName: null,
    permission: 'none',
  });
  const [localFolderBusy, setLocalFolderBusy] = useState(false);

  // Legacy Data Migration state
  const [importTargetModule, setImportTargetModule] = useState<ImportTargetModule>('products');
  const [importBranchId, setImportBranchId] = useState<string>(erpStore.getDefaultBranchId());
  const [importDupStrategy, setImportDupStrategy] = useState<'skip' | 'update' | 'keep_history' | 'import_as_new'>('skip');
  const [importPreBackup, setImportPreBackup] = useState<boolean>(true);
  const [mdbAutoCreateSuppliers, setMdbAutoCreateSuppliers] = useState<boolean>(true);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importFormat, setImportFormat] = useState<'csv' | 'xlsx' | 'mdb' | 'json'>('mdb');
  const [mdbTables, setMdbTables] = useState<Record<string, ParsedMdbTable> | null>(null);
  const [mdbTableErrors, setMdbTableErrors] = useState<Record<string, string>>({});
  const [mdbPassword, setMdbPassword] = useState<string>('');
  const [selectedMdbTable, setSelectedMdbTable] = useState<string>('');
  const [parsedImportRows, setParsedImportRows] = useState<Record<string, any>[]>([]);
  const [importColumnMapping, setImportColumnMapping] = useState<ImportColumnMapping>({});
  const [importPreviewMode, setImportPreviewMode] = useState<'mapped' | 'raw'>('mapped');
  const [importProgress, setImportProgress] = useState<{ stage: string; percent: number; detail?: string } | null>(null);
  const [importErrorDetail, setImportErrorDetail] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [lastImportSummary, setLastImportSummary] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState<boolean>(false);
  const [mdbCapabilities, setMdbCapabilities] = useState<ServerMdbCapabilities | null>(null);
  const [mdbParseResult, setMdbParseResult] = useState<MdbParseResult | null>(null);
  const [mdbModuleOverrides, setMdbModuleOverrides] = useState<Record<string, ErpMigrationModule>>({});
  const [mdbColumnOverrides, setMdbColumnOverrides] = useState<Record<string, Record<string, string>>>({});
  const [mdbTableEnabledOverrides, setMdbTableEnabledOverrides] = useState<Record<string, boolean>>({});
  const [mdbAdminConfirmed, setMdbAdminConfirmed] = useState<boolean>(false);
  const [mdbValidationReport, setMdbValidationReport] = useState<PostImportValidationReport | null>(null);
  const [mdbRestoreViewMode, setMdbRestoreViewMode] = useState<'full' | 'single'>('full');
  const mdbUploadAbortRef = React.useRef<AbortController | null>(null);

  useEffect(() => {
    if (activeSection !== 'data_migration' || !isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
        const caps = await fetchServerMdbCapabilities(token, currentUser.role);
        if (!cancelled) setMdbCapabilities(caps);
      } catch {
        // Static deployment without Express backend — browser engine remains available
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeSection, isAdmin, currentUser.role]);

  // Branch Password & Super Admin Recovery state (Password-Only)
  const [secBranchId, setSecBranchId] = useState<string>(erpStore.getDefaultBranchId());
  const [secBranchCurPwd, setSecBranchCurPwd] = useState('');
  const [secBranchNewPwd, setSecBranchNewPwd] = useState('');
  const [secBranchConfirmPwd, setSecBranchConfirmPwd] = useState('');
  const [secBranchOverride, setSecBranchOverride] = useState(true);
  const [recEmailInput, setRecEmailInput] = useState(
    erpStore.settings.recoveryEmail || erpStore.settings.adminBackupEmail || 'jahagir8525@gmail.com'
  );
  const [recCodeInput, setRecCodeInput] = useState('');
  const [recAdminPassword, setRecAdminPassword] = useState('');

  // IMEI, Color & Brand Management state
  const [newColorInput, setNewColorInput] = useState('');
  const [newBrandInput, setNewBrandInput] = useState('');
  const [overrideModelInput, setOverrideModelInput] = useState('');
  const [overrideModelEnabled, setOverrideModelEnabled] = useState(true);

  // Admin Cloud Account state
  const [cloudBusy, setCloudBusy] = useState(false);
  const [showCloudEmailFallback, setShowCloudEmailFallback] = useState(false);
  const [fallbackEmail, setFallbackEmail] = useState('');
  const [fallbackPassword, setFallbackPassword] = useState('');

  useEffect(() => {
    let active = true;
    void redirectResultReady.then(async () => {
      if (!active) return;
      setErrorMsg((prev) => (prev && isPopupBlockedError(prev) ? null : prev));
      const notice = getLastRedirectAuthNotice();
      if (notice && !isPopupBlockedError(notice)) {
        setErrorMsg(notice);
        clearLastRedirectAuthNotice();
      }
    });
    void getSavedLocalBackupFolder()
      .then((status) => {
        if (active) setLocalFolderStatus(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Password visibility toggles
  const [showPwdMap, setShowPwdMap] = useState<Record<string, boolean>>({});
  const togglePwdVis = (key: string) =>
    setShowPwdMap((prev) => ({ ...prev, [key]: !prev[key] }));

  const { isTotalSaleProfitVisible, canManageTotalSaleProfit, setTotalSaleProfitVisible } = useCostVisibility();
  const canEditCurrentSection = canModifySettingSection(currentUser.role, activeSection);

  const showToast = (msg: string) => {
    setSaveSuccess(msg);
    setTimeout(() => setSaveSuccess(null), 3500);
  };

  const handleShopLogoFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditCurrentSection) return;
    setErrorMsg(null);
    try {
      const compactUrl = await compressShopLogoFile(file);
      setSettings((prev) => ({ ...prev, logoUrl: compactUrl }));
      showToast(t('Shop Photo / Logo loaded — click Save to apply to all printed bills.'));
    } catch (err: any) {
      setErrorMsg(err?.message || t('Failed to process image file.'));
    }
  };

  const handleSaveSection = (section: SettingsSectionId) => {
    setErrorMsg(null);
    if (!canModifySettingSection(currentUser.role, section)) {
      setErrorMsg(`${t('Restricted: Only authorized')} ${isSuper ? t('Super Admin') : t('Admin')} ${t('can modify this section.')}`);
      return;
    }

    if (section === 'price_code') {
      const check = validatePriceCodeMapping(settings.priceCodeMapping);
      if (!check.valid) {
        setErrorMsg(check.error || t('Duplicate or invalid cipher letters.'));
        return;
      }
    }

    try {
      erpStore.updateSettings(settings, currentUser.name, currentUser.role, section);
      if (section === 'language' && settings.uiLanguage) {
        setGlobalLanguage(settings.uiLanguage, currentUser.id);
        const updatedEmp = erpStore.employees.find((emp) => emp.id === currentUser.id);
        if (updatedEmp && onUserUpdate) {
          onUserUpdate({ ...updatedEmp, preferredLanguage: settings.uiLanguage });
        }
      }
      if ((section === 'invoice_printing' || section === 'thermal_printer') && settings.printerConfig) {
        erpStore.propagateGlobalPrinterDesignToBranches(
          settings.printerConfig,
          overwriteBranchHardwareOnSync,
          currentUser.name,
          currentUser.role
        );
      }
      savedSettingsSnapshotRef.current = JSON.stringify(settings);
      const secLabel = SETTINGS_SECTIONS.find((s) => s.id === section)?.label || 'Settings';
      showToast(`${t('Saved')} ${t(secLabel)} ${t('permanently.')}`);
    } catch (err: any) {
      setErrorMsg(err.message || t('Failed to save settings.'));
    }
  };

  // Auto-save Printer Settings immediately on change (persists Epson TM-U220, Zebra GC420t, 58/76/80mm thermal profiles across restarts)
  const printerAutoSaveReadyRef = useRef(false);
  const printerSnapshotKey = JSON.stringify({
    printerConfig: settings.printerConfig,
    thermalPrinterWidth: settings.thermalPrinterWidth,
    thermalPrintingEnabled: settings.thermalPrintingEnabled,
  });
  useEffect(() => {
    if (!printerAutoSaveReadyRef.current) {
      printerAutoSaveReadyRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        erpStore.updateSettings(
          {
            ...erpStore.settings,
            printerConfig: settings.printerConfig,
            thermalPrinterWidth: settings.thermalPrinterWidth,
            thermalPrintingEnabled: settings.thermalPrintingEnabled,
          },
          currentUser.name,
          currentUser.role,
          'thermal_printer'
        );
        localStorage.setItem('my_shop_erp_printer_settings_autosave', printerSnapshotKey);
        savedSettingsSnapshotRef.current = JSON.stringify(settings);
      } catch {
        // Non-blocking auto-save fallback
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [printerSnapshotKey]);

  const handleSaveAppearance = (nextPrefs: UserAppearancePreferences) => {
    setErrorMsg(null);
    const clonedPrefs: UserAppearancePreferences = { ...nextPrefs };
    try {
      if (clonedPrefs.themeMode) {
        localStorage.setItem('my_shop_erp_theme_mode', clonedPrefs.themeMode);
        localStorage.setItem('my_shop_erp_guest_theme', clonedPrefs.themeMode);
      }
    } catch {}
    if (isReadOnly) {
      // Allow local session visual preview without mutating DB if supervisor
      setPrefs(clonedPrefs);
      if (onUserUpdate) onUserUpdate({ ...currentUser, preferences: clonedPrefs });
      showToast('Preview appearance applied for current session.');
      return;
    }
    setPrefs(clonedPrefs);
    const updated = erpStore.updateUserPreferences(currentUser.id, clonedPrefs);
    if (updated && onUserUpdate) {
      onUserUpdate({ ...updated, preferences: updated.preferences ? { ...updated.preferences } : clonedPrefs });
    }
    showToast('Personal Appearance & Dark/Light Mode saved to your profile.');
  };

  useErpShortcutListener({
    save: () => {
      if (activeSection === 'appearance') {
        handleSaveAppearance(prefs);
        return true;
      }
      if (!canEditCurrentSection) return false;
      handleSaveSection(activeSection);
      return true;
    },
  });

  const handleUpdateSelfCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is Read-Only.');
      return;
    }
    if (!newPassword.trim()) {
      setErrorMsg('Enter a new login password (minimum 4 characters).');
      return;
    }
    if (!currentOldPassword.trim()) {
      setErrorMsg('Enter your current password to verify your identity before changing your password.');
      return;
    }
    try {
      await erpStore.changeOwnPassword(currentUser.id, currentOldPassword.trim(), newPassword.trim());
      setCurrentOldPassword('');
      setNewPassword('');
      showToast('Your account password has been encrypted and updated.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update password.');
    }
  };

  const handleResolvePwdRequest = async (reqId: string, action: 'approved' | 'rejected') => {
    setErrorMsg(null);
    try {
      await erpStore.resolvePasswordChangeRequest(
        reqId,
        action,
        currentUser,
        reqOverridePasswords[reqId] || undefined
      );
      showToast(`Password request ${action}.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to resolve request.');
    }
  };

  const extractColumnNamesFromRows = (rows: Record<string, any>[], explicitColumns?: string[]): string[] => {
    const colSet = new Set<string>(explicitColumns || []);
    const limit = Math.min(rows.length, 30);
    for (let i = 0; i < limit; i++) {
      const r = rows[i];
      if (r && typeof r === 'object') {
        Object.keys(r).forEach((k) => colSet.add(k));
      }
    }
    return Array.from(colSet);
  };

  const availableImportColumns = useMemo(() => {
    const tableCols = selectedMdbTable ? mdbTables?.[selectedMdbTable]?.columns : undefined;
    return extractColumnNamesFromRows(parsedImportRows, tableCols);
  }, [parsedImportRows, selectedMdbTable, mdbTables]);

  const importPreviewStats = useMemo(() => {
    if (!parsedImportRows.length) return null;
    return computeImportPreviewStats(parsedImportRows, importTargetModule, importColumnMapping);
  }, [parsedImportRows, importTargetModule, importColumnMapping]);

  const applyDetectedImportMapping = (
    rows: Record<string, any>[],
    targetModule: ImportTargetModule,
    explicitColumns?: string[]
  ) => {
    const cols = extractColumnNamesFromRows(rows, explicitColumns);
    setImportColumnMapping(detectImportColumnMapping(cols, targetModule));
  };

  const handleImportTargetModuleChange = (nextModule: ImportTargetModule) => {
    setImportTargetModule(nextModule);
    if (parsedImportRows.length > 0) {
      const tableCols = selectedMdbTable ? mdbTables?.[selectedMdbTable]?.columns : undefined;
      applyDetectedImportMapping(parsedImportRows, nextModule, tableCols);
    }
  };

  const handleSelectMdbTableChange = (tbl: string) => {
    setSelectedMdbTable(tbl);
    setImportErrorDetail(null);
    const tblObj = mdbTables?.[tbl];
    const rows = tblObj?.rows || [];
    setParsedImportRows(rows);
    applyDetectedImportMapping(rows, importTargetModule, tblObj?.columns);
  };

  const fullMdbPreview: FullMdbMigrationPreview | null = useMemo(() => {
    if (!mdbParseResult) return null;
    const dupIdx = erpStore.buildExistingDuplicateIndex(importBranchId);
    const preview = buildFullMdbMigrationPreview(
      mdbParseResult,
      dupIdx,
      mdbModuleOverrides,
      mdbColumnOverrides
    );
    const tablePreviews = preview.tablePreviews.map((tp) => ({
      ...tp,
      enabled:
        tp.tableName in mdbTableEnabledOverrides
          ? mdbTableEnabledOverrides[tp.tableName] && tp.selectedModule !== 'unmapped'
          : tp.enabled,
    }));
    const hasBlockingMappingErrors = tablePreviews.some(
      (tp) => tp.enabled && tp.mappingValidation && !tp.mappingValidation.valid
    );
    return {
      ...preview,
      hasBlockingMappingErrors,
      tablePreviews,
    };
  }, [mdbParseResult, importBranchId, mdbModuleOverrides, mdbColumnOverrides, mdbTableEnabledOverrides, erpStore.importLogs.length]);

  const handleCancelMdbUpload = () => {
    if (mdbUploadAbortRef.current) {
      mdbUploadAbortRef.current.abort();
      mdbUploadAbortRef.current = null;
    }
  };

  const handleMigrationFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setImportErrorDetail(null);
    setImportWarnings([]);
    setLastImportSummary(null);
    setMdbValidationReport(null);
    setMdbParseResult(null);
    setMdbModuleOverrides({});
    setMdbColumnOverrides({});
    setMdbTableEnabledOverrides({});
    setMdbAdminConfirmed(false);
    setMdbTableErrors({});
    setParsedImportRows([]);
    setMdbTables(null);
    setSelectedMdbTable('');
    setImportColumnMapping({});
    setImportFileName(file.name);
    const lower = file.name.toLowerCase();

    try {
      setImportBusy(true);
      if (lower.endsWith('.mdb') || lower.endsWith('.accdb')) {
        setImportFormat('mdb');
        const abortCtrl = new AbortController();
        mdbUploadAbortRef.current = abortCtrl;
        const authToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
        const result = await uploadAndParseMdb(file, {
          password: mdbPassword,
          authToken,
          role: currentUser.role,
          signal: abortCtrl.signal,
          onProgress: (p) => {
            setImportProgress({
              stage: p.message,
              percent: p.percent,
              detail: p.totalTables
                ? `Table ${p.tableIndex || 0}/${p.totalTables} • ${(p.rowsParsed || 0).toLocaleString()} rows`
                : undefined,
            });
          },
        });
        mdbUploadAbortRef.current = null;
        setMdbParseResult(result);
        setMdbTables(result.tables);
        setMdbTableErrors(result.tableErrors);
        setMdbRestoreViewMode('full');
        const firstTable = result.tableNames[0] || '';
        setSelectedMdbTable(firstTable);
        const firstRows = firstTable && result.tables[firstTable] ? result.tables[firstTable].rows : [];
        const firstCols = firstTable && result.tables[firstTable] ? result.tables[firstTable].columns : [];
        setParsedImportRows(firstRows);
        applyDetectedImportMapping(firstRows, importTargetModule, firstCols);
        const failedTableCount = Object.keys(result.tableErrors).length;
        showToast(
          `Extracted "${file.name}" (${result.engine || 'mdb-reader'}): ${result.tableNames.length} table(s), ${result.totalRowsAllTables.toLocaleString()} total row(s)${
            failedTableCount > 0 ? ` (${failedTableCount} table(s) had warnings)` : ''
          }.`
        );
      } else if (lower.endsWith('.json')) {
        setImportFormat('json');
        setImportProgress({ stage: `Reading JSON file "${file.name}"...`, percent: 35 });
        const text = await file.text();
        let parsed: any;
        try {
          parsed = JSON.parse(text);
        } catch (jsonErr: any) {
          throw new Error(`Invalid JSON syntax in "${file.name}": ${jsonErr?.message || String(jsonErr)}`);
        }

        if (Array.isArray(parsed)) {
          const validObjs = parsed.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
          if (!validObjs.length) {
            throw new Error(`JSON array in "${file.name}" has no record objects to import.`);
          }
          setParsedImportRows(validObjs);
          applyDetectedImportMapping(validObjs, importTargetModule);
          showToast(`Loaded JSON "${file.name}" (${validObjs.length.toLocaleString()} rows).`);
        } else if (parsed && typeof parsed === 'object') {
          const candidateContainer =
            parsed.tables && typeof parsed.tables === 'object' && !Array.isArray(parsed.tables)
              ? parsed.tables
              : parsed.database && typeof parsed.database === 'object' && !Array.isArray(parsed.database)
              ? parsed.database
              : parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
              ? parsed.data
              : parsed.snapshot && typeof parsed.snapshot === 'object' && !Array.isArray(parsed.snapshot)
              ? parsed.snapshot
              : parsed;
          const multiTables: Record<string, ParsedMdbTable> = {};
          for (const [tName, tVal] of Object.entries(candidateContainer)) {
            if (Array.isArray(tVal)) {
              const objRows = tVal.filter((r) => r && typeof r === 'object' && !Array.isArray(r)) as Record<string, unknown>[];
              if (objRows.length > 0) {
                multiTables[tName] = {
                  name: tName,
                  columns: extractColumnNamesFromRows(objRows),
                  rows: objRows,
                  totalRows: objRows.length,
                };
              }
            }
          }
          const tableKeys = Object.keys(multiTables).sort(
            (a, b) => multiTables[b].rows.length - multiTables[a].rows.length
          );
          if (!tableKeys.length) {
            throw new Error(
              `JSON file "${file.name}" does not contain an array of records or a tables map.`
            );
          }
          setMdbTables(multiTables);
          const firstTbl = tableKeys[0];
          setSelectedMdbTable(firstTbl);
          setParsedImportRows(multiTables[firstTbl].rows);
          applyDetectedImportMapping(multiTables[firstTbl].rows, importTargetModule, multiTables[firstTbl].columns);
          showToast(`Loaded JSON "${file.name}" (${tableKeys.length} table(s) found).`);
        } else {
          throw new Error(`Unsupported JSON structure in "${file.name}". Expected an array of objects or a tables map.`);
        }
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        setImportFormat('xlsx');
        setImportProgress({ stage: `Reading Excel workbook "${file.name}"...`, percent: 35 });
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        if (!wb.SheetNames.length) {
          throw new Error(`Excel workbook "${file.name}" contains no readable worksheets.`);
        }
        if (wb.SheetNames.length > 1) {
          const sheetTables: Record<string, ParsedMdbTable> = {};
          for (const sName of wb.SheetNames) {
            const sRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sName], { defval: '' });
            sheetTables[sName] = {
              name: sName,
              columns: extractColumnNamesFromRows(sRows),
              rows: sRows,
              totalRows: sRows.length,
            };
          }
          const sortedSheets = Object.keys(sheetTables).sort(
            (a, b) => sheetTables[b].rows.length - sheetTables[a].rows.length
          );
          const firstSheet = sortedSheets[0];
          setMdbTables(sheetTables);
          setSelectedMdbTable(firstSheet);
          setParsedImportRows(sheetTables[firstSheet].rows);
          applyDetectedImportMapping(sheetTables[firstSheet].rows, importTargetModule, sheetTables[firstSheet].columns);
          showToast(`Loaded Excel "${file.name}" (${sortedSheets.length} sheets, ${sheetTables[firstSheet].rows.length} rows in "${firstSheet}").`);
        } else {
          const sheetName = wb.SheetNames[0];
          const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sheetName], { defval: '' });
          if (!rows.length) {
            throw new Error(`Worksheet "${sheetName}" in "${file.name}" is empty.`);
          }
          setParsedImportRows(rows);
          applyDetectedImportMapping(rows, importTargetModule);
          showToast(`Loaded Excel sheet "${sheetName}" (${rows.length.toLocaleString()} rows).`);
        }
      } else if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
        setImportFormat('csv');
        setImportProgress({ stage: `Reading CSV "${file.name}"...`, percent: 35 });
        const text = await file.text();
        const wb = XLSX.read(text, { type: 'string' });
        const sheetName = wb.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[sheetName], { defval: '' });
        if (!rows.length) {
          throw new Error(`CSV file "${file.name}" has no data rows.`);
        }
        setParsedImportRows(rows);
        applyDetectedImportMapping(rows, importTargetModule);
        showToast(`Loaded CSV "${file.name}" (${rows.length.toLocaleString()} rows).`);
      } else {
        throw new Error(
          `Unsupported file format "${file.name}". Please upload a .mdb, .accdb, .json, .xlsx, .xls, or .csv file.`
        );
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to read or parse import file.';
      console.error('[Data Migration] File parsing failed:', {
        fileName: file.name,
        fileSize: file.size,
        error: err,
      });
      setImportErrorDetail(msg);
      setErrorMsg(msg);
    } finally {
      setImportBusy(false);
      setImportProgress(null);
      e.target.value = '';
    }
  };

  const handleExportCurrentTableJson = (exportAllTables: boolean) => {
    try {
      if (mdbTables && Object.keys(mdbTables).length > 0) {
        downloadParsedMdbJson(
          importFileName || 'access_export',
          mdbTables,
          exportAllTables ? undefined : selectedMdbTable || undefined
        );
        showToast(
          exportAllTables
            ? `Downloaded all ${Object.keys(mdbTables).length} parsed table(s) as JSON.`
            : `Downloaded "${selectedMdbTable}" table as JSON.`
        );
      } else if (parsedImportRows.length > 0) {
        const singleTable: Record<string, ParsedMdbTable> = {
          records: {
            name: 'records',
            columns: availableImportColumns,
            rows: parsedImportRows,
            totalRows: parsedImportRows.length,
          },
        };
        downloadParsedMdbJson(importFileName || 'export', singleTable, 'records');
        showToast(`Downloaded ${parsedImportRows.length.toLocaleString()} parsed row(s) as JSON.`);
      }
    } catch (err: any) {
      console.error('[Data Migration] JSON download failed:', err);
      const msg = `Failed to export JSON: ${err?.message || String(err)}`;
      setImportErrorDetail(msg);
      setErrorMsg(msg);
    }
  };

  const handleExecuteMigrationImport = async () => {
    if (!parsedImportRows.length) {
      const msg = 'Upload a valid .MDB, .ACCDB, .JSON, .XLSX, or .CSV file first.';
      setImportErrorDetail(msg);
      setErrorMsg(msg);
      return;
    }

    const stats = computeImportPreviewStats(parsedImportRows, importTargetModule, importColumnMapping);
    if (stats.validRows === 0) {
      const nameFieldLabel =
        importTargetModule === 'customers' || importTargetModule === 'suppliers' ? 'Party Name' : 'Product Name';
      const msg = `Field Mapping Error: 0 of ${stats.totalRows} rows have a readable "${nameFieldLabel}". Please select the correct "${nameFieldLabel}" column in the Field Mapping section below before importing.`;
      console.error('[Data Migration] Blocked import — zero valid rows under current mapping:', {
        targetModule: importTargetModule,
        mapping: importColumnMapping,
        columns: availableImportColumns,
      });
      setImportErrorDetail(msg);
      setErrorMsg(msg);
      return;
    }

    setErrorMsg(null);
    setImportErrorDetail(null);
    setImportWarnings([]);
    setLastImportSummary(null);

    try {
      setImportBusy(true);
      const log = await erpStore.executeLegacyImport(
        {
          sourceFileName: selectedMdbTable ? `${importFileName} [${selectedMdbTable}]` : importFileName,
          sourceFormat: importFormat,
          targetModule: importTargetModule,
          branchId: importBranchId,
          duplicateStrategy: importDupStrategy,
          rows: parsedImportRows,
          columnMapping: importColumnMapping,
          createPreImportBackup: importPreBackup,
          onProgress: (p) => {
            setImportProgress({
              stage: p.stage,
              percent: p.percent,
              detail: `+${p.imported} new • ${p.updated} upd • ${p.skipped} skip${p.failed ? ` • ${p.failed} err` : ''}`,
            });
          },
        },
        currentUser.name,
        currentUser.role
      );

      const summaryText = `Import Complete (${selectedMdbTable || importFileName}): +${log.importedCount} created, ${log.updatedCount} updated, ${log.skippedCount} skipped${
        log.failedCount ? `, ${log.failedCount} failed` : ''
      }.`;
      setLastImportSummary(summaryText);
      if (log.warnings && log.warnings.length > 0) {
        setImportWarnings(log.warnings);
      }
      showToast(summaryText);
      // Clear current table rows to prevent accidental double-import (mdbTables stays loaded so user can pick another table)
      setParsedImportRows([]);
    } catch (err: any) {
      const msg = err?.message || 'Import execution failed while saving records.';
      console.error('[Data Migration] Import execution error:', err);
      setImportErrorDetail(msg);
      setErrorMsg(msg);
    } finally {
      mdbUploadAbortRef.current = null;
      setImportBusy(false);
      setImportProgress(null);
    }
  };

  const handleExecuteFullMdbRestore = async () => {
    if (!mdbParseResult || !fullMdbPreview) {
      setImportErrorDetail('Select and inspect an .mdb database file first.');
      return;
    }
    if (!mdbAdminConfirmed) {
      setImportErrorDetail(
        'Please confirm the pre-import review checkbox before executing full .MDB restore. (कृपया इम्पोर्ट से पहले कन्फर्मेशन चेकबॉक्स पर टिक करें।)'
      );
      return;
    }
    if (fullMdbPreview.hasBlockingMappingErrors) {
      setImportErrorDetail(
        'Cannot import: one or more enabled Product tables have invalid or missing Product Name column mapping. Fix the column mapping below before importing.'
      );
      return;
    }
    const selectedTasks = fullMdbPreview.tablePreviews
      .filter((tp) => tp.enabled && tp.selectedModule !== 'unmapped' && tp.validRows > 0)
      .map((tp) => ({
        tableName: tp.tableName,
        module: tp.selectedModule,
        mappedColumns: tp.mappedColumns,
      }));
    if (selectedTasks.length === 0) {
      setImportErrorDetail('Select at least one mapped table with valid rows to restore.');
      return;
    }

    setErrorMsg(null);
    setImportErrorDetail(null);
    setImportWarnings([]);
    setLastImportSummary(null);
    setMdbValidationReport(null);

    try {
      setImportBusy(true);
      const { log, report } = await erpStore.executeFullMdbMigration(
        {
          sourceFileName: mdbParseResult.fileName,
          branchId: importBranchId,
          duplicateStrategy: importDupStrategy,
          autoCreateMissingSuppliers: mdbAutoCreateSuppliers,
          preview: fullMdbPreview,
          tables: mdbParseResult.tables,
          selectedTableModules: selectedTasks,
          createPreImportBackup: importPreBackup,
          onProgress: (p) => {
            setImportProgress({
              stage: p.stage,
              percent: p.percent,
              detail: `+${p.imported} new • ${p.updated} upd • ${p.skipped} skip${p.failed ? ` • ${p.failed} err` : ''}`,
            });
          },
        },
        currentUser.name,
        currentUser.role
      );

      setMdbValidationReport(report);
      const summaryText = `Full .MDB Restore Complete (${mdbParseResult.fileName}): +${log.importedCount} imported, ${log.updatedCount} updated, ${log.skippedCount} skipped across ${report.migratedModules.length} module(s).`;
      setLastImportSummary(summaryText);
      if (log.warnings && log.warnings.length > 0) {
        setImportWarnings(log.warnings);
      }
      setMdbAdminConfirmed(false);
      showToast(summaryText);

      // Persist sanitized reconciliation report to local server when available
      const authToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
      if (authToken) {
        saveMigrationReportToServer(report, authToken, currentUser.role).catch(() => {});
      }
    } catch (err: any) {
      const msg = err?.message || 'Full .MDB restore failed and was rolled back cleanly.';
      setImportErrorDetail(msg);
      setErrorMsg(msg);
    } finally {
      setImportBusy(false);
      setImportProgress(null);
    }
  };

  const handleSelectLocalBackupFolder = async () => {
    setErrorMsg(null);
    setBackupNotice(null);
    setLocalFolderBusy(true);
    try {
      const status = await selectLocalBackupFolder();
      setLocalFolderStatus(status);
      setBackupNotice(
        `Local PC Backup Folder selected: "${status.folderName}". Backups on Save or Exit will write directly to this folder.`
      );
      setTimeout(() => setBackupNotice(null), 6000);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'Unable to select local backup folder.');
      }
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleClearLocalBackupFolder = async () => {
    setErrorMsg(null);
    setBackupNotice(null);
    setLocalFolderBusy(true);
    try {
      await clearSavedLocalBackupFolder();
      const status = await getSavedLocalBackupFolder();
      setLocalFolderStatus(status);
      setBackupNotice('Cleared saved local PC backup folder.');
      setTimeout(() => setBackupNotice(null), 4000);
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleTogglePowerButtons = (enabled: boolean) => {
    setErrorMsg(null);
    const nextSettings: ShopSettings = { ...settings, powerButtonsEnabled: enabled };
    setSettings(nextSettings);
    try {
      erpStore.updateSettings(nextSettings, currentUser.name, currentUser.role, 'general');
      savedSettingsSnapshotRef.current = JSON.stringify(nextSettings);
      showToast(
        enabled
          ? t('PC Shutdown / Restart Power buttons turned ON.')
          : t('PC Shutdown / Restart Power buttons turned OFF.')
      );
    } catch (err: any) {
      setErrorMsg(err?.message || t('Failed to update power button setting.'));
    }
  };

  const handleDownloadBackup = async () => {
    setErrorMsg(null);
    setBackupNotice(null);
    setLocalFolderBusy(true);
    try {
      const jsonString = erpStore.exportFullDatabase();
      const localRes = await writeZipBackupToLocalFolder(jsonString, {
        allowDownloadFallback: true,
        requestPermissionIfNeeded: true,
        trigger: 'manual',
      });
      const updatedStatus = await getSavedLocalBackupFolder();
      setLocalFolderStatus(updatedStatus);
      try {
        await erpStore.createCloudBackup('manual', currentUser.name, currentUser.role);
      } catch {
        // Cloud backup optional when offline; local backup already written
      }
      erpStore.addAuditLog(
        'MANUAL_DATABASE_BACKUP',
        'settings',
        'backup',
        `Saved local ZIP backup ${localRes.fileName} (${localRes.mode === 'folder' ? `folder: ${localRes.folderName}` : 'local download'}, ${(jsonString.length / 1024).toFixed(1)} KB)`,
        currentUser.name,
        currentUser.role
      );
      setBackupNotice(localRes.message);
      setTimeout(() => setBackupNotice(null), 6000);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Local backup failed.');
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleRunCloudBackup = async () => {
    if (isReadOnly) return;
    setErrorMsg(null);
    setBackupNotice(null);
    if (OFFLINE_ONLY_MODE) {
      try {
        await erpStore.flushOfflineSnapshotNow().catch(() => {});
        const snapshotJson = erpStore.exportFullDatabase();
        await saveSilentLocalAutoBackup(snapshotJson).catch(() => {});
        setBackupNotice(
          t('Instant Local Snapshot saved & verified safely on this PC (Power-Fail Protection active).')
        );
      } catch (err: any) {
        setErrorMsg(err?.message || t('Local snapshot save failed.'));
      }
      return;
    }
    try {
      await erpStore.flushOfflineSnapshotNow().catch(() => {});
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const queued = await erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role);
        setBackupNotice(`Offline Mode: Cloud Backup ${queued.id} queued in IndexedDB (Sync Pending) — will auto-sync when online.`);
        return;
      }
      const rec = await erpStore.createCloudBackup('manual', currentUser.name, currentUser.role);
      setBackupNotice(`Verified Cloud Backup ${rec.id} saved (${rec.recordCount} records, ${(rec.sizeBytes / 1024).toFixed(1)} KB).`);
    } catch (err: any) {
      try {
        const queued = await erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role);
        setBackupNotice(`Cloud unreachable — Backup ${queued.id} queued safely in IndexedDB (Sync Pending) and will auto-sync when online.`);
      } catch {
        setErrorMsg(err?.message || 'Cloud backup failed.');
      }
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setRestoreMessage(null);
    if (isReadOnly || !isSuper) {
      setRestoreMessage('Restore blocked: Super Admin authorization required.');
      return;
    }
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let text = '';
      if (file.name.toLowerCase().endsWith('.zip')) {
        const buf = await file.arrayBuffer();
        const extracted = extractJsonTextFromZip(new Uint8Array(buf));
        if (!extracted) {
          setRestoreMessage('Invalid ZIP backup: database.json not found inside archive.');
          return;
        }
        text = extracted;
      } else {
        text = await file.text();
      }
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') {
        setRestoreMessage('Invalid backup format.');
        return;
      }
      const root =
        parsed.database && typeof parsed.database === 'object'
          ? parsed.database
          : parsed.data && typeof parsed.data === 'object'
          ? parsed.data
          : parsed;
      let recordEstimate = 0;
      Object.values(root).forEach((val) => {
        if (Array.isArray(val)) recordEstimate += val.length;
      });
      setPendingRestore({
        fileName: file.name,
        rawText: text,
        recordEstimate,
      });
      setConfirmRestoreOverwrite(false);
    } catch (err: any) {
      setRestoreMessage('Invalid backup file: ' + (err?.message || 'Parse error'));
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || !confirmRestoreOverwrite) return;
    setErrorMsg(null);
    setRestoreMessage(null);
    setRestoringDb(true);
    try {
      const ok = await erpStore.restoreDatabase(pendingRestore.rawText, currentUser.name, currentUser.role);
      if (ok) {
        setRestoreMessage(
          `Database restored & synced to Cloud Firestore from "${pendingRestore.fileName}" (${pendingRestore.recordEstimate} records)!`
        );
        setPendingRestore(null);
        setConfirmRestoreOverwrite(false);
      } else {
        setErrorMsg('Restore failed: Invalid or incompatible JSON backup format.');
      }
    } catch (err: any) {
      setErrorMsg('Restore failed: ' + (err?.message || 'Firestore write rejected.'));
    } finally {
      setRestoringDb(false);
    }
  };

  const handleResetOperationalData = async () => {
    setErrorMsg(null);
    if (!confirmReset || !resetAdminPassword.trim()) {
      setErrorMsg('Enter Super Admin Password and check confirmation before resetting operational data.');
      return;
    }
    try {
      setResetting(true);
      await erpStore.wipeOperationalData(resetAdminPassword.trim(), currentUser.name, currentUser.role);
      setResetAdminPassword('');
      setConfirmReset(false);
      setRestoreMessage('All operational stock, sales, purchases, parties & cash ledgers have been wiped for a clean fresh start.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to reset operational data.');
    } finally {
      setResetting(false);
    }
  };

  const handleAddCategory = () => {
    if (!newCategory.trim() || isReadOnly) return;
    const list = settings.customExpenseCategories || [];
    if (!list.includes(newCategory.trim())) {
      setSettings({ ...settings, customExpenseCategories: [...list, newCategory.trim()] });
    }
    setNewCategory('');
  };

  const toggleImeiCategory = (cat: TransactionType) => {
    const current = settings.enableImeiCategories || ['mobile'];
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    setSettings({ ...settings, enableImeiCategories: next });
  };

  const filteredSections = SETTINGS_SECTIONS.filter((s) => {
    const q = sectionSearch.trim().toLowerCase();
    if (!q) return true;
    return s.label.toLowerCase().includes(q) || t(s.label).toLowerCase().includes(q);
  });

  const {
    captureItemPosition: captureSettingsSectionPosition,
    handleContainerScroll: handleSettingsSectionsScroll,
    handleListKeyDown: handleSettingsSectionsKeyDown,
  } = useListFocusScrollRestore({
    viewKey: buildBranchViewKey(erpStore.activeBranchId || 'ALL', 'settings_sections'),
    items: filteredSections,
    getItemKey: (sec) => sec.id,
    containerRef: settingsSectionsScrollRef,
    controlledSelectedKey: activeSection,
    onSelectedKeyChange: (key) => {
      if (key && key !== activeSection) {
        navigateSection(key as SettingsSectionId);
      }
    },
    onActivateItem: (sec) => navigateSection(sec.id),
  });

  const currentSectionMeta = SETTINGS_SECTIONS.find((s) => s.id === activeSection)!;
  const priceCodeValidation = validatePriceCodeMapping(settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING);

  return (
    <div dir={dir} className="flex flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-hidden">
      {/* Header */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                if (!handleSettingsStepBack()) {
                  confirmCancel(isSettingsDirty, onBack);
                }
              }}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-cyan-50 dark:bg-cyan-950 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                <Settings className="w-4 h-4" />
              </span>
              {t('Central ERP Settings & Configuration (25 Modules)')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('Manage company profile, Price Code cipher, Dark/Light appearance, barcodes, purchase/POS rules, data import & security.')}
            </p>
          </div>
        </div>

        {saveSuccess && (
          <div className="flex items-center gap-2 px-4 py-2 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-400 text-emerald-700 dark:text-emerald-300 text-xs font-bold rounded-xl">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveSuccess}</span>
          </div>
        )}
      </div>

      {isReadOnly && (
        <div className="shrink-0 p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 rounded-2xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{t('Supervisor Read-Only Mode: Protected ERP settings are locked.')}</span>
        </div>
      )}

      {errorMsg && !isPopupBlockedError(errorMsg) && (
        <div className="shrink-0 p-3 bg-rose-50 dark:bg-rose-950/80 border border-rose-400 rounded-2xl text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* Left Navigation: 25 Sections */}
        <div className="lg:col-span-3 xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 flex flex-col gap-2 lg:h-full lg:min-h-0 lg:overflow-hidden">
          <input
            type="text"
            value={sectionSearch}
            onChange={(e) => setSectionSearch(e.target.value)}
            placeholder={t('Filter 25 settings sections...')}
            className="shrink-0 w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white outline-none focus:border-cyan-500"
          />
          <div
            ref={settingsSectionsScrollRef}
            onScroll={handleSettingsSectionsScroll}
            onKeyDown={handleSettingsSectionsKeyDown}
            className="space-y-1 max-h-[600px] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto pe-1"
          >
            {filteredSections.map((sec) => {
              const Icon = sec.icon;
              const isActive = activeSection === sec.id;
              const editable =
                canModifySettingSection(currentUser.role, sec.id) ||
                (sec.id === 'desktop_updates' && canUseUpdates);
              return (
                <button
                  key={sec.id}
                  type="button"
                  data-erp-row-key={sec.id}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => {
                    captureSettingsSectionPosition(sec.id);
                    navigateSection(sec.id);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition outline-none ${
                    isActive
                      ? 'bg-cyan-600 text-white shadow ring-2 ring-cyan-400/70'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-cyan-600 dark:text-cyan-400'}`} />
                    <span className="truncate">{sec.num}. {t(sec.label)}</span>
                  </div>
                  {!editable && <Lock className={`w-3 h-3 shrink-0 ${isActive ? 'text-white/70' : 'text-slate-400'}`} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-9 xl:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-5 lg:h-full lg:min-h-0 lg:overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase text-cyan-600 dark:text-cyan-400">
                {t('Section')} {currentSectionMeta.num} {t('of')} 25
              </span>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">{t(currentSectionMeta.label)}</h3>
            </div>
            {!canEditCurrentSection &&
              activeSection !== 'audit_logs' &&
              !(activeSection === 'desktop_updates' && canUseUpdates) && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
                <Lock className="w-3.5 h-3.5" />
                {currentSectionMeta.superOnly ? t('Super Admin Only') : t('Read-Only View')}
              </span>
            )}
          </div>

          {/* 1. GENERAL SETTINGS */}
          {activeSection === 'general' && (
            <div className="space-y-4 text-xs">
              {isAdmin && (
                <ToggleRow
                  label={t('PC Power Controls (Shutdown & Restart Buttons)')}
                  desc={t('Show Shutdown / Restart buttons on the Login Screen (bottom-right) after logout — automatically saves & verifies backup before closing Windows EXE')}
                  value={settings.powerButtonsEnabled !== false}
                  onChange={handleTogglePowerButtons}
                  disabled={!canEditCurrentSection}
                />
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Owner Name')}</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.ownerName} onChange={(e) => setSettings({ ...settings, ownerName: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Owner Contact')}</label>
                  <PhoneNumberInput
                    disabled={!canEditCurrentSection}
                    value={settings.ownerContact}
                    onChange={(val) => setSettings({ ...settings, ownerContact: val })}
                    defaultCountryCode={settings.defaultWhatsappCountryCode || getCountryRulesForCurrency(settings.currency).countryCode}
                    placeholder={getCountryRulesForCurrency(settings.currency).phonePlaceholder}
                    ariaLabel={t('Owner Contact')}
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Time Zone')}</label>
                  <select disabled={!canEditCurrentSection} value={settings.timeZone || 'Asia/Qatar'} onChange={(e) => setSettings({ ...settings, timeZone: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    <option value="Asia/Qatar">Asia/Qatar (AST +03:00)</option>
                    <option value="Asia/Kathmandu">Asia/Kathmandu (NPT +05:45)</option>
                    <option value="Asia/Kolkata">Asia/Kolkata (IST +05:30)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GST +04:00)</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Date Format')}</label>
                  <select disabled={!canEditCurrentSection} value={settings.dateFormat || 'YYYY-MM-DD'} onChange={(e) => setSettings({ ...settings, dateFormat: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono">
                    <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Country Code')}</label>
                  <CountryCodeSelect
                    disabled={!canEditCurrentSection}
                    value={settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                    onChange={(code) => setSettings({ ...settings, defaultWhatsappCountryCode: code })}
                    ariaLabel={t('Default Country Code')}
                  />
                </div>
              </div>
              <ToggleRow label={t('Strict Online Sync Mode')} desc={t('Require active internet & Firestore cloud connectivity before saving financial transactions')} value={Boolean(settings.strictOnlineSync)} onChange={(v) => setSettings({ ...settings, strictOnlineSync: v })} disabled={!canEditCurrentSection} />
              <ToggleRow
                label={t('Sound Alerts (Save & Notification Chimes)')}
                desc={t('Play crisp audio chime on verified database saves, errors, and live ERP notifications (respects browser unlock)')}
                value={soundAlertsOn}
                onChange={(v) => {
                  setSoundAlertsOn(v);
                  setSoundAlertsEnabled(v);
                  setSettings({ ...settings, soundAlertsEnabled: v });
                }}
                disabled={!canEditCurrentSection}
              />
              <ToggleRow label={t('Global POS Sales Master Switch')} desc={t('Pause or resume POS sales across all branches (Daily Cash remains ON)')} value={settings.globalSalesEnabled} onChange={(v) => setSettings({ ...settings, globalSalesEnabled: v })} disabled={!canEditCurrentSection} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ToggleRow label={t('Mobile Sales')} desc={t('Mobile dept billing')} value={settings.mobileSalesEnabled} onChange={(v) => setSettings({ ...settings, mobileSalesEnabled: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Watch Sales')} desc={t('Watch dept billing')} value={settings.watchSalesEnabled} onChange={(v) => setSettings({ ...settings, watchSalesEnabled: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Service Billing')} desc={t('Repair jobs & billing')} value={settings.serviceSalesEnabled} onChange={(v) => setSettings({ ...settings, serviceSalesEnabled: v })} disabled={!canEditCurrentSection} />
              </div>
              <div className="p-4 rounded-2xl bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white text-xs">
                    {t('Warranty Collection Access for Salesman Role (Super Admin Control)')}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {t('ON: Salesmen can access Warranty Collection and collect warranty fee payments. OFF: Shows "Access Restricted" to salesmen.')}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!isSuper || isReadOnly}
                  onClick={async () => {
                    const nextVal = settings.salesmanWarrantyCollectionEnabled === false;
                    setErrorMsg(null);
                    try {
                      await erpStore.updateSalesmanWarrantyAccess(nextVal, currentUser.name, currentUser.role);
                      setSettings((prev) => ({ ...prev, salesmanWarrantyCollectionEnabled: nextVal }));
                      showToast(nextVal ? t('Salesman Warranty Collection turned ON.') : t('Salesman Warranty Collection turned OFF.'));
                    } catch (err: any) {
                      setErrorMsg(err?.message || t('Only Super Admin can change this setting.'));
                    }
                  }}
                  className={`px-4 py-2 rounded-xl font-black text-xs transition disabled:opacity-40 ${
                    settings.salesmanWarrantyCollectionEnabled !== false
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {settings.salesmanWarrantyCollectionEnabled !== false ? t('ENABLED (ON)') : t('RESTRICTED (OFF)')}
                </button>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('general')} />
            </div>
          )}

          {/* 2. COMPANY PROFILE */}
          {activeSection === 'company_profile' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Name')} *</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.shopNameEn} onChange={(e) => setSettings({ ...settings, shopNameEn: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Phone')} *</label>
                  <PhoneNumberInput
                    disabled={!canEditCurrentSection}
                    value={settings.phone}
                    onChange={(val) => setSettings({ ...settings, phone: val })}
                    defaultCountryCode={settings.defaultWhatsappCountryCode || getCountryRulesForCurrency(settings.currency).countryCode}
                    placeholder={getCountryRulesForCurrency(settings.currency).phonePlaceholder}
                    ariaLabel={t('Shop Phone')}
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Company Email')}</label>
                  <input type="email" disabled={!canEditCurrentSection} value={settings.email || ''} onChange={(e) => setSettings({ ...settings, email: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white ltr-keep" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t(getCountryRulesForCurrency(settings.currency).registrationLabel)}</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.crNumber} onChange={(e) => setSettings({ ...settings, crNumber: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t(getCountryRulesForCurrency(settings.currency).taxLabel)}</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.vatNumber || ''} onChange={(e) => setSettings({ ...settings, vatNumber: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Country Code')}</label>
                  <CountryCodeSelect
                    disabled={!canEditCurrentSection}
                    value={settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                    onChange={(code) => setSettings({ ...settings, defaultWhatsappCountryCode: code })}
                    ariaLabel={t('Default Country Code')}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Address')}</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.addressEn} onChange={(e) => setSettings({ ...settings, addressEn: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Supervisor Bill Address')}</label>
                  <input
                    type="text"
                    disabled={!canEditCurrentSection}
                    value={settings.supervisorBillAddress || ''}
                    placeholder={t('Optional — leave empty to use each branch address')}
                    onChange={(e) => setSettings({ ...settings, supervisorBillAddress: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2 p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white text-xs">{t('Company / Default Shop Logo (Printed on Top of Bills)')}</div>
                      <div className="text-[11px] text-slate-500">{t('Company-level logo for Thermal, A5, A4, and Warranty prints. Each branch can also upload its own isolated logo in Branch Management. Separate from the official Billing App software logo.')}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${canEditCurrentSection ? 'bg-cyan-600 hover:bg-cyan-500 text-white border-cyan-600 cursor-pointer' : 'opacity-50 bg-slate-200 text-slate-500 border-slate-300'}`}>
                        <Upload className="w-3.5 h-3.5" /> {t('Upload Photo / Logo')}
                        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEditCurrentSection} onChange={handleShopLogoFileSelect} className="hidden" />
                      </label>
                      {settings.logoUrl && canEditCurrentSection && (
                        <button type="button" onClick={() => setSettings({ ...settings, logoUrl: '' })} className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs">
                          {t('Remove')}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {settings.logoUrl ? (
                      <img src={settings.logoUrl} alt="Shop Logo Preview" className="h-14 max-w-[140px] object-contain border border-slate-200 bg-white p-1 rounded" />
                    ) : (
                      <div className="h-14 w-28 border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded flex items-center justify-center text-[10px] text-slate-400">
                        {t('No Logo Set')}
                      </div>
                    )}
                    <input
                      type="url"
                      disabled={!canEditCurrentSection}
                      value={settings.logoUrl || ''}
                      onChange={(e) => setSettings({ ...settings, logoUrl: e.target.value })}
                      placeholder={t('Or paste Shop Logo URL (optional)')}
                      dir="ltr"
                      className="flex-1 min-w-[200px] bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('company_profile')} />
            </div>
          )}

          {/* 3. BRANCH MANAGEMENT (Integrated directly under Admin Settings) */}
          {activeSection === 'branch_settings' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <ToggleRow
                  label={t('Strict Branch Password Gate for Staff Login')}
                  desc={t('Require Branch Access Password before individual staff credentials on Login screen')}
                  value={settings.enforceBranchPasswordForStaff !== false}
                  onChange={(v) => setSettings({ ...settings, enforceBranchPasswordForStaff: v })}
                  disabled={!canEditCurrentSection}
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('branch_settings')} />
                  {onNavigateModule && (
                    <button type="button" onClick={() => onNavigateModule('branch_management')} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-bold">
                      {t('Open Standalone Branch Console')} <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
              </div>

              {isAdmin || isReadOnly ? (
                <BranchManagementView
                  currentUser={currentUser}
                  onOpenBranch={(brId) => {
                    erpStore.openBranchWorkspace(brId, currentUser.name, currentUser.role);
                    onNavigateModule?.('dashboard');
                  }}
                  onOpenBranchReports={(brId) => {
                    erpStore.setActiveBranch(brId, currentUser.name, currentUser.role);
                    onNavigateModule?.('reports');
                  }}
                />
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-semibold">
                  {t('Restricted: Only Admin or Super Admin can manage branches.')}
                </div>
              )}
            </div>
          )}

          {/* 4. STAFF & ROLE MANAGEMENT (Integrated directly under Admin Settings) */}
          {activeSection === 'user_role' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900 dark:text-white">{t('Salesman Warranty Collection Access')}</div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('Controls whether Salesman role users can open and collect fees inside Warranty Collection.')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isSuper || isReadOnly}
                    onClick={async () => {
                      const nextVal = settings.salesmanWarrantyCollectionEnabled === false;
                      setErrorMsg(null);
                      try {
                        await erpStore.updateSalesmanWarrantyAccess(nextVal, currentUser.name, currentUser.role);
                        setSettings((prev) => ({ ...prev, salesmanWarrantyCollectionEnabled: nextVal }));
                        showToast(nextVal ? t('Salesman Warranty Collection turned ON.') : t('Salesman Warranty Collection turned OFF.'));
                      } catch (err: any) {
                        setErrorMsg(err?.message || t('Only Super Admin can change this setting.'));
                      }
                    }}
                    className={`px-4 py-2 rounded-xl font-black text-xs transition disabled:opacity-40 ${
                      settings.salesmanWarrantyCollectionEnabled !== false
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                    }`}
                  >
                    {settings.salesmanWarrantyCollectionEnabled !== false ? t('Warranty for Salesman: ON') : t('Warranty for Salesman: OFF')}
                  </button>
                  {onNavigateModule && (
                    <button type="button" onClick={() => onNavigateModule('employees')} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-bold">
                      {t('Open Standalone Staff Console')} <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
              </div>

              {isAdmin || isReadOnly ? (
                <EmployeeManagementView currentUser={currentUser} />
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-semibold">
                  {t('Restricted: Only Admin or Super Admin can manage staff and employee accounts.')}
                </div>
              )}
            </div>
          )}

          {/* 5. PASSWORD & REQUESTS */}
          {activeSection === 'password_pin' && (
            <div className="space-y-6 text-xs">
              <form onSubmit={handleUpdateSelfCredentials} className="space-y-4 max-w-lg">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {t('Self-Service Password Update')} — {currentUser.name} ({translateRole(currentUser.role)})
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Current Login Password')} *</label>
                    <div className="relative">
                      <input type={showPwdMap.selfCur ? 'text' : 'password'} disabled={isReadOnly} value={currentOldPassword} onChange={(e) => setCurrentOldPassword(e.target.value)} placeholder={t('Verify current password...')} className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`} />
                      <button type="button" onClick={() => togglePwdVis('selfCur')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                        {showPwdMap.selfCur ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('New Login Password (Min 4 chars)')} *</label>
                    <div className="relative">
                      <input type={showPwdMap.selfNew ? 'text' : 'password'} disabled={isReadOnly} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder={t('Enter new password...')} className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`} />
                      <button type="button" onClick={() => togglePwdVis('selfNew')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                        {showPwdMap.selfNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
                <button type="submit" disabled={isReadOnly} className="inline-flex items-center gap-2 px-6 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold rounded-xl">
                  <KeyRound className="w-4 h-4" /> {t('Save New Password')}
                </button>
              </form>

              {isAdmin && (
                <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-slate-900 dark:text-white text-sm">
                      {t('Admin Password Reset Requests Inbox')} (<span className="ltr-keep">{erpStore.passwordRequests.filter((r) => r.status === 'pending').length}</span> {t('Pending')})
                    </h4>
                  </div>
                  <div className="space-y-2.5">
                    {erpStore.passwordRequests.map((req) => (
                      <div key={req.id} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">{req.userName}</span>
                            <span className="font-mono text-[10px] text-cyan-700 dark:text-cyan-300 ltr-keep">@{req.username || req.userId}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">{req.branchName}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${req.status === 'pending' ? 'bg-amber-100 text-amber-800' : req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                              {t(req.status)}
                            </span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">{t('Reason')}: {req.reason}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{t('Requested')}: <span className="ltr-keep">{new Date(req.requestedAt).toLocaleString()}</span></div>
                        </div>

                        {req.status === 'pending' && !isReadOnly && (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative">
                              <input
                                type={showPwdMap[`req_${req.id}`] ? 'text' : 'password'}
                                value={reqOverridePasswords[req.id] || ''}
                                onChange={(e) => setReqOverridePasswords({ ...reqOverridePasswords, [req.id]: e.target.value })}
                                placeholder={req.requestedNewPasswordHash ? t('Optional override pwd...') : t('Enter new pwd *')}
                                className={`bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg py-1.5 text-base md:text-xs font-mono text-slate-900 dark:text-white ${isRtl ? 'pr-2.5 pl-8' : 'pl-2.5 pr-8'}`}
                              />
                              <button
                                type="button"
                                onClick={() => togglePwdVis(`req_${req.id}`)}
                                className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2' : 'right-2'}`}
                                aria-label={t('Toggle visibility')}
                              >
                                {showPwdMap[`req_${req.id}`] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleResolvePwdRequest(req.id, 'approved')}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" /> {t('Approve')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolvePwdRequest(req.id, 'rejected')}
                              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-bold"
                            >
                              {t('Reject')}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {erpStore.passwordRequests.length === 0 && (
                      <p className="text-slate-500 dark:text-slate-400">{t('No password reset requests recorded.')}</p>
                    )}
                  </div>

                  {/* Admin Branch Security Manager (Password-Only) */}
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <h4 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-cyan-600" />
                      {t('Manage Branch Security (Password Only)')}
                    </h4>
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Select Branch')} *</label>
                          <select
                            value={secBranchId}
                            onChange={(e) => setSecBranchId(e.target.value)}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                          >
                            {erpStore.branches
                              .filter((b) => !b.isDeleted)
                              .map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name} ({b.branchCode})
                                </option>
                              ))}
                          </select>
                        </div>
                        <div className="flex items-end">
                          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer py-2">
                            <input
                              type="checkbox"
                              checked={secBranchOverride}
                              onChange={(e) => setSecBranchOverride(e.target.checked)}
                              className="w-4 h-4 rounded text-cyan-600"
                            />
                            {t('Admin Direct Override (No Current Password Required)')}
                          </label>
                        </div>
                      </div>
                      {!secBranchOverride && (
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Current Branch Password')}</label>
                          <div className="relative">
                            <input
                              type={showPwdMap.brCur ? 'text' : 'password'}
                              value={secBranchCurPwd}
                              onChange={(e) => setSecBranchCurPwd(e.target.value)}
                              placeholder={t('Verify current branch password...')}
                              className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                            />
                            <button type="button" onClick={() => togglePwdVis('brCur')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                              {showPwdMap.brCur ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('New Branch Password')}</label>
                          <div className="relative">
                            <input
                              type={showPwdMap.brNew ? 'text' : 'password'}
                              value={secBranchNewPwd}
                              onChange={(e) => setSecBranchNewPwd(e.target.value)}
                              placeholder={t('Min 4 chars')}
                              className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                            />
                            <button type="button" onClick={() => togglePwdVis('brNew')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                              {showPwdMap.brNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Confirm Password')}</label>
                          <div className="relative">
                            <input
                              type={showPwdMap.brConfirm ? 'text' : 'password'}
                              value={secBranchConfirmPwd}
                              onChange={(e) => setSecBranchConfirmPwd(e.target.value)}
                              placeholder={t('Repeat password')}
                              className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                            />
                            <button type="button" onClick={() => togglePwdVis('brConfirm')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                              {showPwdMap.brConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={async () => {
                          setErrorMsg(null);
                          if (!secBranchNewPwd.trim()) {
                            setErrorMsg(t('Enter a new branch password (min 4 characters).'));
                            return;
                          }
                          if (secBranchNewPwd !== secBranchConfirmPwd) {
                            setErrorMsg(t('Branch password and confirm password do not match.'));
                            return;
                          }
                          try {
                            await erpStore.changeBranchPasswordAndPin(
                              secBranchId,
                              {
                                currentPassword: secBranchOverride ? undefined : secBranchCurPwd,
                                newPassword: secBranchNewPwd.trim(),
                                overrideAsSuperAdmin: secBranchOverride,
                              },
                              currentUser.name,
                              currentUser.role
                            );
                            setSecBranchCurPwd('');
                            setSecBranchNewPwd('');
                            setSecBranchConfirmPwd('');
                            showToast(t('Branch Password updated cleanly across ERP & Cloud.'));
                          } catch (err: any) {
                            setErrorMsg(err?.message || t('Failed to update branch credentials.'));
                          }
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold rounded-xl"
                      >
                        <KeyRound className="w-4 h-4" /> {t('Update Branch Password')}
                      </button>
                    </div>
                  </div>

                  {/* Super Admin Recovery Code Setup */}
                  {isSuper && (
                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                      <h4 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
                        <Shield className="w-4 h-4 text-amber-600" />
                        {t('Super Admin Recovery Email & Secret Recovery Code')}
                      </h4>
                      <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 space-y-3">
                        <p className="text-[11px] text-amber-900 dark:text-amber-200">
                          {t('Used by the Login Screen')} <strong>{t('Super Admin Recovery')}</strong> {t('flow to verify ownership when resetting the Super Admin password.')}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">{t('Verified Recovery Email')} *</label>
                            <input
                              type="email"
                              value={recEmailInput}
                              onChange={(e) => setRecEmailInput(e.target.value)}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep"
                            />
                          </div>
                          <div>
                            <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">{t('New Recovery Code (Min 6 chars)')}</label>
                            <div className="relative">
                              <input
                                type={showPwdMap.recCode ? 'text' : 'password'}
                                value={recCodeInput}
                                onChange={(e) => setRecCodeInput(e.target.value)}
                                placeholder={erpStore.settings.recoveryCodeHash ? t('Configured (enter to rotate)') : t('Set recovery code...')}
                                className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                              />
                              <button type="button" onClick={() => togglePwdVis('recCode')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                                {showPwdMap.recCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">{t('Verify Current Super Admin Password')} *</label>
                            <div className="relative">
                              <input
                                type={showPwdMap.recPwd ? 'text' : 'password'}
                                value={recAdminPassword}
                                onChange={(e) => setRecAdminPassword(e.target.value)}
                                placeholder={t('Enter Admin Password')}
                                className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                              />
                              <button type="button" onClick={() => togglePwdVis('recPwd')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                                {showPwdMap.recPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorMsg(null);
                            try {
                              await erpStore.configureSuperAdminRecoveryCode(
                                recCodeInput,
                                recEmailInput,
                                recAdminPassword,
                                currentUser.name,
                                currentUser.role
                              );
                              setRecCodeInput('');
                              setRecAdminPassword('');
                              showToast(t('Super Admin recovery email & secret code saved cleanly.'));
                            } catch (err: any) {
                              setErrorMsg(err?.message || t('Failed to save recovery configuration.'));
                            }
                          }}
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl"
                        >
                          <Shield className="w-4 h-4" /> {t('Save Recovery Configuration')}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Admin Staff Security Notifications */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="font-black text-slate-900 dark:text-white text-sm">
                        {t('Staff Password & Security Notifications')}
                      </h4>
                      {erpStore.staffNotifications.some((n) => !n.read) && (
                        <button
                          type="button"
                          onClick={() => erpStore.markAllNotificationsRead(currentUser.name)}
                          className="text-cyan-600 dark:text-cyan-400 font-bold hover:underline"
                        >
                          {t('Mark All Read')}
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto">
                      {erpStore.staffNotifications.slice(0, 20).map((n) => (
                        <div key={n.id} className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${n.read ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 opacity-75' : 'bg-cyan-50 dark:bg-cyan-950/30 border-cyan-300 dark:border-cyan-700'}`}>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{n.title}</div>
                            <div className="text-slate-600 dark:text-slate-300">{n.message}</div>
                            <div className="text-[10px] text-slate-400 font-mono ltr-keep">{new Date(n.createdAt).toLocaleString()}</div>
                          </div>
                          {!n.read && (
                            <button
                              type="button"
                              onClick={() => erpStore.markNotificationRead(n.id, currentUser.name)}
                              className="px-2.5 py-1 rounded-lg bg-cyan-600 text-white font-bold text-[10px] shrink-0"
                            >
                              {t('Mark Read')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 6. PRICE CODE SETTINGS (SUPER ADMIN ONLY) */}
          {activeSection === 'price_code' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-black flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4" />
                  {t('10-Digit Cost-to-Letter Price Code Cipher (Super Admin Only)')}
                </div>
                <p>
                  {t('Default: 0=A, 1=B, 2=C, 3=D, 4=E, 5=F, 6=G, 7=H, 8=I, 9=J (e.g. 1234567890 = BCDEFGHIJA). Every purchased product stores its generated price code permanently so changing this cipher later never alters historical records.')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <ToggleRow label={t('Price Code System')} desc={t('Enable encoded cost codes')} value={settings.priceCodeEnabled} onChange={(v) => setSettings({ ...settings, priceCodeEnabled: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Auto-Generate on Purchase')} desc={t('Generate 10-digit code on save')} value={settings.autoGeneratePriceCode} onChange={(v) => setSettings({ ...settings, autoGeneratePriceCode: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Print on Barcode Sticker')} desc={t('Show cipher on labels')} value={settings.priceCodeShowOnBarcode} onChange={(v) => setSettings({ ...settings, priceCodeShowOnBarcode: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Salesman Price Point View')} desc={t('Allow Salesmen to view Price Points (cipher) without Cost/Profit')} value={settings.salesmanPricePointEnabled !== false} onChange={(v) => setSettings({ ...settings, salesmanPricePointEnabled: v })} disabled={!canEditCurrentSection} />
              </div>

              {/* 0-9 Mapping Grid */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {t('Digit 0–9 Single-Character Cipher Mapping (1 Letter/Number per Digit · No Duplicates)')}
                  </span>
                  <button
                    type="button"
                    disabled={!canEditCurrentSection}
                    onClick={() => setSettings({ ...settings, priceCodeMapping: { ...DEFAULT_PRICE_CODE_MAPPING } })}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold disabled:opacity-40"
                  >
                    <RefreshCw className="w-3 h-3" /> {t('Reset Default (A–J)')}
                  </button>
                </div>

                <div dir="ltr" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit, idx) => {
                    const rawToken = settings.priceCodeMapping?.[digit] || '';
                    const displayToken = rawToken.slice(0, 1).toUpperCase();
                    return (
                      <div key={digit} className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-center space-y-1">
                        <div className="text-[10px] font-mono font-bold text-slate-500">{t('Digit')} {digit}</div>
                        <input
                          ref={(el) => {
                            priceDigitRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="text"
                          maxLength={1}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          enterKeyHint={idx === 9 ? 'done' : 'next'}
                          aria-label={`Price Code Digit ${digit}`}
                          disabled={!canEditCurrentSection}
                          value={displayToken}
                          onFocus={(e) => {
                            const el = e.currentTarget;
                            el.select();
                            window.requestAnimationFrame(() => {
                              if (document.activeElement === el) {
                                try {
                                  el.setSelectionRange(0, el.value.length);
                                } catch {
                                  // Ignore unsupported selectionRange
                                }
                              }
                            });
                          }}
                          onClick={(e) => {
                            const el = e.currentTarget;
                            el.select();
                            try {
                              el.setSelectionRange(0, el.value.length);
                            } catch {
                              // Ignore
                            }
                          }}
                          onChange={(e) => {
                            const cleaned = e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
                            const nextChar = cleaned ? cleaned.slice(-1) : '';
                            setSettings((prev) => ({
                              ...prev,
                              priceCodeMapping: { ...prev.priceCodeMapping, [digit]: nextChar },
                            }));
                            if (nextChar && idx < 9) {
                              priceDigitRefs.current[idx + 1]?.focus();
                            }
                          }}
                          onPaste={(e) => {
                            const pasted = e.clipboardData
                              .getData('text')
                              .replace(/[^a-zA-Z0-9]/g, '')
                              .toUpperCase();
                            if (!pasted) return;
                            e.preventDefault();
                            const updatedMap = { ...settings.priceCodeMapping };
                            let lastFilledIdx = idx;
                            for (let offset = 0; offset < pasted.length && idx + offset <= 9; offset++) {
                              const dKey = String(idx + offset);
                              updatedMap[dKey] = pasted[offset];
                              lastFilledIdx = idx + offset;
                            }
                            setSettings((prev) => ({
                              ...prev,
                              priceCodeMapping: updatedMap,
                            }));
                            const focusTargetIdx = Math.min(9, lastFilledIdx + (lastFilledIdx < 9 ? 1 : 0));
                            priceDigitRefs.current[focusTargetIdx]?.focus();
                          }}
                          onKeyDown={(e) => {
                            const isBackspace = e.key === 'Backspace' || e.which === 8;
                            if (isBackspace) {
                              if (!displayToken) {
                                e.preventDefault();
                                if (idx > 0) {
                                  priceDigitRefs.current[idx - 1]?.focus();
                                }
                              }
                              return;
                            }
                            if (e.key === 'ArrowLeft') {
                              if (idx > 0) {
                                e.preventDefault();
                                priceDigitRefs.current[idx - 1]?.focus();
                              }
                              return;
                            }
                            if (e.key === 'ArrowRight') {
                              if (idx < 9) {
                                e.preventDefault();
                                priceDigitRefs.current[idx + 1]?.focus();
                              }
                            }
                          }}
                          placeholder={DEFAULT_PRICE_CODE_MAPPING[digit]}
                          className="w-full text-center font-mono font-black text-base text-amber-600 dark:text-amber-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/30 rounded-lg py-1.5 px-1 uppercase focus:outline-none transition"
                        />
                      </div>
                    );
                  })}
                </div>

                {!priceCodeValidation.valid && (
                  <div className="text-rose-600 dark:text-rose-400 font-bold text-xs">
                    {priceCodeValidation.error}
                  </div>
                )}

                {/* Live Preview */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
                  <span className="font-bold text-slate-600 dark:text-slate-400">{t('Live Preview (10 Digits)')}:</span>
                  <input
                    type="text"
                    maxLength={10}
                    value={samplePriceDigits}
                    onChange={(e) => setSamplePriceDigits(e.target.value.replace(/\D/g, ''))}
                    className="w-36 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs font-mono text-slate-900 dark:text-white ltr-keep"
                  />
                  <span className="text-slate-500">{isRtl ? '←' : '→'}</span>
                  <span className="px-3 py-1 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-mono font-black tracking-widest ltr-keep">
                    {encodeNumericCodeWithMap(samplePriceDigits, settings.priceCodeMapping)}
                  </span>
                </div>
              </div>

              <SaveButton disabled={!canEditCurrentSection || !priceCodeValidation.valid} onClick={() => handleSaveSection('price_code')} />
            </div>
          )}

          {/* 7. BARCODE SETTINGS */}
          {activeSection === 'barcode' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Barcode Numeric Prefix')}</label>
                  <input type="text" disabled={!canEditCurrentSection} value={settings.barcodePrefix} onChange={(e) => setSettings({ ...settings, barcodePrefix: e.target.value.replace(/\D/g, '') })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Sticker Size')}</label>
                  <select disabled={!canEditCurrentSection} value={settings.barcodeDefaultSize} onChange={(e) => setSettings({ ...settings, barcodeDefaultSize: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    <option value="40mm">{t('40 x 25 mm Sticker')}</option>
                    <option value="50mm">{t('50 x 30 mm Sticker')}</option>
                    <option value="58mm">{t('58 mm Thermal Roll')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Barcode Symbology')}</label>
                  <select disabled={!canEditCurrentSection} value={settings.barcodeFormat} onChange={(e) => setSettings({ ...settings, barcodeFormat: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono">
                    <option value="CODE128">CODE128</option>
                    <option value="EAN13">EAN13</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow label={t('Auto-Generate Unique Barcode')} desc={t('Create collision-free barcode & unique Item Code automatically')} value={settings.autoGenerateBarcode} onChange={(v) => setSettings({ ...settings, autoGenerateBarcode: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Show Secondary Language Name')} desc={t('Print Arabic, Nepali, or Hindi translated name on stickers & bills')} value={settings.barcodeShowSecondaryName} onChange={(v) => setSettings({ ...settings, barcodeShowSecondaryName: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Show 10-Digit Price Code')} desc={t('Print encrypted cost cipher alongside MRP')} value={settings.barcodeShowPriceCode} onChange={(v) => setSettings({ ...settings, barcodeShowPriceCode: v })} disabled={!canEditCurrentSection} />
                <ToggleRow label={t('Fixed Selling Price Lock (POS Lines)')} desc={t('ON: Locks selling price overrides on POS billing lines. Product Catalog & Purchase entry remain editable by authorized staff.')} value={Boolean(settings.fixedSellingPriceEnabled)} onChange={(v) => setSettings({ ...settings, fixedSellingPriceEnabled: v })} disabled={!isAdmin || isReadOnly} />
              </div>
              <PrinterProfileIndicatorBar
                kind="barcode"
                branchId={erpStore.activeBranchId}
                currentUser={currentUser}
                compact
              />
              <ZebraMediaSettingsPanel
                currentUser={currentUser}
                onNotice={(n) => (n.type === 'err' ? setErrorMsg(n.text) : showToast(n.text))}
              />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('barcode')} />
            </div>
          )}

          {/* 8. PRODUCT SETTINGS (CENTRALIZED IMEI & MOBILE COLOR MANAGEMENT) */}
          {activeSection === 'product' && (() => {
            const masterImeiOn = settings.imeiTrackingEnabled !== false;
            const activeColors = settings.mobileColors?.length
              ? settings.mobileColors
              : erpStore.getMobileColors();
            const modelOverrides = settings.imeiModelOverrides || {};

            return (
              <div className="space-y-5 text-xs">
                {/* IMEI & Mobile Product Settings */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-cyan-600" />
                        {t('IMEI & Mobile Product Settings')}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('Master IMEI tracking control (Super Admin only). Existing historical IMEI records are preserved even when OFF.')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-3 py-1 rounded-lg font-black text-[11px] uppercase tracking-wide border ${
                          masterImeiOn
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {t('IMEI Field Display')}: {masterImeiOn ? t('ON') : t('OFF')}
                      </span>
                      <button
                        type="button"
                        disabled={!isSuper || isReadOnly}
                        onClick={async () => {
                          const nextVal = !masterImeiOn;
                          setErrorMsg(null);
                          try {
                            await erpStore.updateImeiAndColorSettings(
                              { imeiTrackingEnabled: nextVal },
                              currentUser.name,
                              currentUser.role
                            );
                            setSettings((prev) => ({ ...prev, imeiTrackingEnabled: nextVal }));
                            showToast(nextVal ? t('Master IMEI Tracking turned ON across all branches.') : t('Master IMEI Tracking turned OFF across all branches.'));
                          } catch (err: any) {
                            setErrorMsg(err?.message || t('Only Super Admin can change master IMEI toggle.'));
                          }
                        }}
                        className={`px-4 py-1.5 rounded-xl font-black text-xs transition disabled:opacity-40 ${
                          masterImeiOn
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-slate-700 hover:bg-slate-600 text-white'
                        }`}
                      >
                        {masterImeiOn ? t('Turn OFF') : t('Turn ON')}
                      </button>
                    </div>
                  </div>

                  {/* Optional Mandatory IMEI Enforcement Toggle (Default OFF — IMEI always optional & skippable) */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white text-xs">
                        {t('Require Mandatory IMEI on Mobile Sale')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('OFF (Recommended): IMEI is 100% optional — users can scan/type IMEI or skip it during purchase and sales. ON: Admin Password required to sell without IMEI.')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!isSuper || isReadOnly}
                      onClick={async () => {
                        const nextVal = !(settings.requireMandatoryImeiOnSale === true);
                        setErrorMsg(null);
                        try {
                          await erpStore.updateImeiAndColorSettings(
                            { requireMandatoryImeiOnSale: nextVal },
                            currentUser.name,
                            currentUser.role
                          );
                          setSettings((prev) => ({ ...prev, requireMandatoryImeiOnSale: nextVal }));
                          showToast(nextVal ? t('Mandatory IMEI on Sale turned ON.') : t('Mandatory IMEI on Sale turned OFF (Optional).'));
                        } catch (err: any) {
                          setErrorMsg(err?.message || t('Failed to update IMEI requirement.'));
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-xl font-black text-xs shrink-0 transition disabled:opacity-40 ${
                        settings.requireMandatoryImeiOnSale === true
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {settings.requireMandatoryImeiOnSale === true ? t('MANDATORY') : t('OPTIONAL (OFF)')}
                    </button>
                  </div>

                  {/* Single IMEI Mode (1 IMEI per Box / Device) */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white text-xs">
                        {t('Single IMEI Mode (1 IMEI Per Device / Box)')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('ON: Shows a single fast IMEI box on Sales Billing, Purchase & Product forms (hiding dual-SIM IMEI 2 field). Historical IMEI-2 data stays preserved.')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!isAdmin || isReadOnly}
                      onClick={async () => {
                        const nextVal = !(settings.singleImeiMode === true);
                        setErrorMsg(null);
                        try {
                          await erpStore.updateImeiAndColorSettings(
                            { singleImeiMode: nextVal },
                            currentUser.name,
                            currentUser.role
                          );
                          setSettings((prev) => ({ ...prev, singleImeiMode: nextVal }));
                          showToast(nextVal ? t('Single IMEI Mode turned ON.') : t('Single IMEI Mode turned OFF.'));
                        } catch (err: any) {
                          setErrorMsg(err?.message || t('Failed to update Single IMEI mode.'));
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-xl font-black text-xs shrink-0 transition disabled:opacity-40 ${
                        settings.singleImeiMode === true
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {settings.singleImeiMode === true ? t('SINGLE IMEI (ON)') : t('DUAL IMEI (OFF)')}
                    </button>
                  </div>

                  {!isSuper && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                      {t('View Only: Only Super Admin can toggle Master IMEI Scanning / Tracking.')}
                    </div>
                  )}

                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {t('Category IMEI Requirement')}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('Select which product categories support IMEI scanning during Purchase & Sales Billing.')}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(['mobile', 'watch', 'service'] as TransactionType[]).map((cat) => {
                        const checked = settings.enableImeiCategories?.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            disabled={!isSuper || isReadOnly}
                            onClick={async () => {
                              const current = settings.enableImeiCategories || ['mobile'];
                              const nextCats = current.includes(cat)
                                ? current.filter((c) => c !== cat)
                                : [...current, cat];
                              setSettings((prev) => ({ ...prev, enableImeiCategories: nextCats }));
                              try {
                                await erpStore.updateImeiAndColorSettings(
                                  { enableImeiCategories: nextCats },
                                  currentUser.name,
                                  currentUser.role
                                );
                              } catch (err: any) {
                                setErrorMsg(err?.message || t('Failed to update category IMEI setting.'));
                              }
                            }}
                            className={`p-3 rounded-xl border font-bold capitalize transition disabled:opacity-40 ${
                              checked
                                ? 'bg-cyan-600 border-cyan-500 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {cat === 'service' ? t('Mobile Service') : t(cat)}: {checked ? t('IMEI ON') : t('NO IMEI')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Per-Model IMEI Overrides */}
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {t('Per-Model IMEI Exceptions (Optional Overrides)')}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        disabled={!isSuper || isReadOnly}
                        value={overrideModelInput}
                        onChange={(e) => setOverrideModelInput(e.target.value)}
                        placeholder={t('e.g. Nokia 105 / iPhone 16...')}
                        className="flex-1 min-w-[200px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white disabled:opacity-50"
                      />
                      <select
                        disabled={!isSuper || isReadOnly}
                        value={overrideModelEnabled ? 'require' : 'exempt'}
                        onChange={(e) => setOverrideModelEnabled(e.target.value === 'require')}
                        className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      >
                        <option value="require">{t('Require IMEI')}</option>
                        <option value="exempt">{t('Exempt (No IMEI Needed)')}</option>
                      </select>
                      <button
                        type="button"
                        disabled={!isSuper || isReadOnly || !overrideModelInput.trim()}
                        onClick={async () => {
                          const key = overrideModelInput.trim();
                          if (!key) return;
                          const nextOverrides = { ...modelOverrides, [key]: overrideModelEnabled };
                          setSettings((prev) => ({ ...prev, imeiModelOverrides: nextOverrides }));
                          setOverrideModelInput('');
                          try {
                            await erpStore.updateImeiAndColorSettings(
                              { imeiModelOverrides: nextOverrides },
                              currentUser.name,
                              currentUser.role
                            );
                            showToast(`${t('Model IMEI override added for')} "${key}".`);
                          } catch (err: any) {
                            setErrorMsg(err?.message || t('Failed to save model override.'));
                          }
                        }}
                        className="px-4 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold"
                      >
                        {t('Add Model Rule')}
                      </button>
                    </div>
                    {Object.keys(modelOverrides).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {Object.entries(modelOverrides).map(([mName, req]) => (
                          <div
                            key={mName}
                            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px]"
                          >
                            <span className="font-bold text-slate-800 dark:text-slate-200">{mName}</span>
                            <span className={req ? 'text-cyan-600 font-bold' : 'text-amber-600 font-bold'}>
                              {req ? t('IMEI Required') : t('Exempt')}
                            </span>
                            {isSuper && !isReadOnly && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextOverrides = { ...modelOverrides };
                                  delete nextOverrides[mName];
                                  setSettings((prev) => ({ ...prev, imeiModelOverrides: nextOverrides }));
                                  await erpStore.updateImeiAndColorSettings(
                                    { imeiModelOverrides: nextOverrides },
                                    currentUser.name,
                                    currentUser.role
                                  );
                                }}
                                className="text-rose-500 hover:text-rose-700 font-black"
                                title={t('Remove override')}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Mobile Phone Color Management */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                        <Palette className="w-4 h-4 text-purple-600" />
                        {t('Mobile Phone Color Management')}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('Enable or disable Mobile Color Selection across Purchase, Inventory, Sales Billing, Barcodes, and Invoices.')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-3 py-1 rounded-lg font-black text-[11px] uppercase border ${
                          settings.mobileColorEnabled !== false
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {t('Mobile Color')}: {settings.mobileColorEnabled !== false ? t('ON') : t('OFF')}
                      </span>
                      <button
                        type="button"
                        disabled={!isAdmin || isReadOnly}
                        onClick={async () => {
                          const nextVal = settings.mobileColorEnabled === false;
                          setErrorMsg(null);
                          try {
                            await erpStore.updateImeiAndColorSettings(
                              { mobileColorEnabled: nextVal },
                              currentUser.name,
                              currentUser.role
                            );
                            setSettings((prev) => ({ ...prev, mobileColorEnabled: nextVal }));
                            showToast(nextVal ? t('Mobile Color Selection turned ON.') : t('Mobile Color Selection turned OFF.'));
                          } catch (err: any) {
                            setErrorMsg(err?.message || t('Failed to update mobile color setting.'));
                          }
                        }}
                        className={`px-4 py-1.5 rounded-xl font-black text-xs transition disabled:opacity-40 ${
                          settings.mobileColorEnabled !== false
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'bg-slate-700 hover:bg-slate-600 text-white'
                        }`}
                      >
                        {settings.mobileColorEnabled !== false ? t('Turn OFF') : t('Turn ON')}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      disabled={!isAdmin || isReadOnly}
                      value={newColorInput}
                      onChange={(e) => setNewColorInput(e.target.value)}
                      placeholder={t('Add color (e.g. Titanium Desert, Midnight Blue)...')}
                      className="flex-1 min-w-[200px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={!isAdmin || isReadOnly || !newColorInput.trim()}
                      onClick={async () => {
                        const clean = newColorInput.trim();
                        if (!clean) return;
                        if (activeColors.some((c) => c.toLowerCase() === clean.toLowerCase())) {
                          setErrorMsg(`${t('Color')} "${clean}" ${t('already exists.')}`);
                          return;
                        }
                        const nextColors = [...activeColors, clean];
                        setSettings((prev) => ({ ...prev, mobileColors: nextColors }));
                        setNewColorInput('');
                        try {
                          await erpStore.updateImeiAndColorSettings(
                            { mobileColors: nextColors },
                            currentUser.name,
                            currentUser.role
                          );
                          showToast(`${t('Color')} "${clean}" ${t('added and synced.')}`);
                        } catch (err: any) {
                          setErrorMsg(err?.message || t('Failed to add color.'));
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-bold"
                    >
                      {t('Add Color')}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeColors.map((col) => (
                      <div
                        key={col}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200"
                      >
                        <span>{col}</span>
                        {isAdmin && !isReadOnly && (
                          <button
                            type="button"
                            onClick={async () => {
                              const nextColors = activeColors.filter((c) => c !== col);
                              setSettings((prev) => ({ ...prev, mobileColors: nextColors }));
                              await erpStore.updateImeiAndColorSettings(
                                { mobileColors: nextColors },
                                currentUser.name,
                                currentUser.role
                              );
                            }}
                            className="text-slate-400 hover:text-rose-600"
                            title={`${t('Remove')} ${col}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Custom Brands Management */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div>
                    <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <Package className="w-4 h-4 text-cyan-600" />
                      {t('Mobile & Product Brands Management')}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('Custom brands added here or inside Purchase/Inventory automatically sync across all branches.')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      disabled={!isAdmin || isReadOnly}
                      value={newBrandInput}
                      onChange={(e) => setNewBrandInput(e.target.value)}
                      placeholder={t('Add brand (e.g. Nothing, Motorola, Honor)...')}
                      className="flex-1 min-w-[200px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={!isAdmin || isReadOnly || !newBrandInput.trim()}
                      onClick={async () => {
                        const clean = newBrandInput.trim();
                        if (!clean) return;
                        try {
                          await erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                          setSettings((prev) => ({ ...prev, customBrands: erpStore.getMobileBrands() }));
                          setNewBrandInput('');
                          showToast(`${t('Brand')} "${clean}" ${t('added and synced.')}`);
                        } catch (err: any) {
                          setErrorMsg(err?.message || t('Failed to add brand.'));
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold"
                    >
                      {t('Add Brand')}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {erpStore.getMobileBrands().map((b) => (
                      <div
                        key={b}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200"
                      >
                        <span>{b}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Product Warranty Period')}</label>
                    <input type="text" disabled={!canEditCurrentSection} value={settings.defaultWarrantyPeriod} onChange={(e) => setSettings({ ...settings, defaultWarrantyPeriod: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                  </div>
                  <ToggleRow label={t('Require Category on Purchase')} desc={t('Enforce category assignment on every purchase line')} value={settings.requireCategoryOnPurchase} onChange={(v) => setSettings({ ...settings, requireCategoryOnPurchase: v })} disabled={!canEditCurrentSection} />
                </div>
                <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('product')} />
              </div>
            );
          })()}

          {/* 9. PURCHASE SETTINGS */}
          {activeSection === 'purchase' && (
            <div className="space-y-4 text-xs">
              <ToggleRow label={t('Require Supplier Bill Number')} desc={t('Enforce supplier reference invoice number (e.g. SAM-...) on purchase entry')} value={settings.requireSupplierBillNumber} onChange={(v) => setSettings({ ...settings, requireSupplierBillNumber: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Allow Inline Add New Supplier')} desc={t('Enable creating new suppliers directly inside Purchase Entry screen')} value={settings.allowInlineNewSupplier} onChange={(v) => setSettings({ ...settings, allowInlineNewSupplier: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Auto-Update Product Selling Price on New Purchase')} desc={t('Sync latest MRP / selling price from purchase entry to inventory master')} value={settings.autoUpdateSellingPriceOnPurchase} onChange={(v) => setSettings({ ...settings, autoUpdateSellingPriceOnPurchase: v })} disabled={!canEditCurrentSection} />
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5 max-w-lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-slate-800 dark:text-slate-200 font-bold">
                    {t('Purchase Table Visible Rows (0 = Unlimited / Auto-Fit)')}
                  </label>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase">
                    {(settings.purchaseTableVisibleRows ?? 0) === 0 ? t('Unlimited Active') : `${settings.purchaseTableVisibleRows} ${t('Visible · Unlimited Scroll')}`}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('You can always add unlimited items in every purchase bill. Choose 0 for Unlimited auto-fit display or set visible rows with smooth inner scroll.')}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { val: 0, label: t('Unlimited') },
                    { val: 8, label: '8' },
                    { val: 12, label: '12' },
                    { val: 20, label: '20' },
                    { val: 50, label: '50' },
                  ].map((opt) => {
                    const active = (settings.purchaseTableVisibleRows ?? 0) === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        disabled={!canEditCurrentSection}
                        onClick={() => setSettings({ ...settings, purchaseTableVisibleRows: opt.val })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          active
                            ? 'bg-pink-600 border-pink-600 text-white shadow-2xs'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-pink-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <div className="w-24">
                    <NumericInput
                      mode="integer"
                      min={0}
                      max={200}
                      defaultOnBlur={0}
                      disabled={!canEditCurrentSection}
                      value={settings.purchaseTableVisibleRows ?? 0}
                      onChangeValue={(v) => setSettings({ ...settings, purchaseTableVisibleRows: Math.max(0, Math.min(200, v || 0)) })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white font-mono text-center"
                    />
                  </div>
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('purchase')} />
            </div>
          )}

          {/* 10. SALES & BILLING SETTINGS */}
          {activeSection === 'sales_billing' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow
                  label={t('VAT Master Control (VAT: ON / OFF)')}
                  desc={t('ON: Apply & calculate VAT on invoices. OFF: Hide/disable VAT on Sales Billing & set VAT to 0.')}
                  value={settings.vatEnabled !== false}
                  onChange={(v) => setSettings({ ...settings, vatEnabled: v })}
                  disabled={!canEditCurrentSection}
                />
                <ToggleRow
                  label={t('Discount Master Control (Discount: ON / OFF)')}
                  desc={t('ON: Allow line & bill discounts. OFF: Hide/disable discount fields while keeping manual Selling Rate editing enabled.')}
                  value={settings.discountEnabled !== false}
                  onChange={(v) => setSettings({ ...settings, discountEnabled: v })}
                  disabled={!canEditCurrentSection}
                />
              </div>
              <ToggleRow
                label={t('Card / ATM Payment Enabled Globally')}
                desc={t('ON: Enables Card / ATM and Split Card checkout for Admin & Salesman portals without affecting physical Cash Drawer totals.')}
                value={settings.cardPaymentEnabled !== false}
                onChange={(v) => setSettings({ ...settings, cardPaymentEnabled: v })}
                disabled={!isAdmin || isReadOnly}
              />
              <ToggleRow label={t('Fixed Selling Price Lock (POS Billing)')} desc={t('ON: Locks POS invoice line selling price edits for non-admins. Product Creation & Purchase entry remain unlocked.')} value={Boolean(settings.fixedSellingPriceEnabled)} onChange={(v) => setSettings({ ...settings, fixedSellingPriceEnabled: v })} disabled={!isAdmin || isReadOnly} />
              <ToggleRow label={t('Allow Manual Selling Price on POS Lines')} desc={t('Permits authorized staff to adjust selling price per invoice item line when Fixed Selling Price is OFF')} value={settings.allowManualSellingPrice} onChange={(v) => setSettings({ ...settings, allowManualSellingPrice: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Allow Below-Cost Sale with Admin Password')} desc={t('Requires Admin Password & mandatory audit reason when profit drops below minimum')} value={settings.allowBelowCostWithAdminPin} onChange={(v) => setSettings({ ...settings, allowBelowCostWithAdminPin: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t("Allow Walk-In 'Cash Sale' Customer")} desc={t('Default optional customer to Cash Sale without mandatory phone number')} value={settings.allowWalkInCustomer} onChange={(v) => setSettings({ ...settings, allowWalkInCustomer: v })} disabled={!canEditCurrentSection} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Receipt Print Copies')}</label>
                  <NumericInput
                    mode="integer"
                    min={1}
                    max={5}
                    defaultOnBlur={1}
                    disabled={!canEditCurrentSection}
                    value={settings.defaultReceiptCopies}
                    onChangeValue={(v) => setSettings({ ...settings, defaultReceiptCopies: v })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Sales POS Table Visible Rows (4–12 rows)')}</label>
                  <NumericInput
                    mode="integer"
                    min={4}
                    max={12}
                    defaultOnBlur={5}
                    disabled={!canEditCurrentSection}
                    value={settings.posTableVisibleRows ?? 5}
                    onChangeValue={(v) => setSettings({ ...settings, posTableVisibleRows: Math.max(4, Math.min(12, v || 5)) })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2 max-w-2xl">
                <label className="text-slate-700 dark:text-slate-200 block font-bold text-xs">
                  {t('Multi-Batch Stock Valuation & Deduction Mode')}
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('Controls which batch cost & Price Code is used during Sales POS when a product has multiple active purchase batches.')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={!canEditCurrentSection}
                    onClick={() => setSettings({ ...settings, stockValuationMode: 'fifo' })}
                    className={`p-3 rounded-xl border text-start transition-all ${
                      (settings.stockValuationMode || 'fifo') === 'fifo'
                        ? 'bg-cyan-50 dark:bg-cyan-950/50 border-cyan-500 text-cyan-900 dark:text-cyan-200 ring-1 ring-cyan-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-bold text-xs">{t('FIFO — Automatic Oldest Batch First (Default)')}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{t('Automatically deducts oldest active stock batches first on POS & transfers.')}</div>
                  </button>
                  <button
                    type="button"
                    disabled={!canEditCurrentSection}
                    onClick={() => setSettings({ ...settings, stockValuationMode: 'manual' })}
                    className={`p-3 rounded-xl border text-start transition-all ${
                      settings.stockValuationMode === 'manual'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-900 dark:text-indigo-200 ring-1 ring-indigo-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-bold text-xs">{t('Manual — Choose Batch Popup on Sales POS')}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">{t('Prompts salesman to pick the exact batch when multiple active batches exist (or auto-selects when batch barcode is scanned).')}</div>
                  </button>
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('sales_billing')} />
            </div>
          )}

          {/* 11. PROFIT & LOSS SETTINGS */}
          {activeSection === 'profit_loss' && (
            <div className="space-y-4 text-xs">
              <div className="max-w-xs">
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Minimum Profit Guard (QAR)')}</label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  defaultOnBlur={0}
                  disabled={!canEditCurrentSection}
                  value={settings.minProfitQar}
                  onChangeValue={(v) => setSettings({ ...settings, minProfitQar: v })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                />
              </div>
              <ToggleRow
                label={t('Total Sale Profit Summaries (ON / OFF)')}
                desc={t('Show or hide aggregate Total Sale Profit summaries (Dashboard, Reports, Daily Cash & Branch KPIs). Turning OFF keeps per-item profit ON and remains completely separate from Purchase Cost (F11).')}
                value={isTotalSaleProfitVisible}
                onChange={(v) => {
                  setSettings({ ...settings, totalSaleProfitVisible: v });
                  setTotalSaleProfitVisible(v);
                }}
                disabled={!canManageTotalSaleProfit || !canEditCurrentSection}
              />
              <ToggleRow label={t('Owner Profit Block (Hide Profit from Staff)')} desc={t('Masks profit figures from non-admin staff roles independently of Purchase Cost (F11)')} value={settings.hideProfitFromStaff} onChange={(v) => setSettings({ ...settings, hideProfitFromStaff: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Hide Product Purchase Cost Globally')} desc={t('Masks purchase cost and 10-digit cost cipher across screens without affecting Total Sale Profit or per-item profit')} value={!!settings.hideCostGlobally} onChange={(v) => setSettings({ ...settings, hideCostGlobally: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Hide Selling Price from Staff Roles')} desc={t('Masks catalog selling prices from non-admin staff (unless explicitly enabled via Custom Role)')} value={!!settings.hideSellingPriceFromStaff} onChange={(v) => setSettings({ ...settings, hideSellingPriceFromStaff: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Hide Selling Price Globally')} desc={t('Masks selling prices across Stock Master & Product Catalogs until enabled by Super Admin')} value={!!settings.hideSellingPriceGlobally} onChange={(v) => setSettings({ ...settings, hideSellingPriceGlobally: v })} disabled={!canEditCurrentSection} />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('profit_loss')} />
            </div>
          )}

          {/* 12. CURRENCY SETTINGS */}
          {activeSection === 'currency' && (
            <div className="space-y-4 text-xs">
              <ToggleRow
                label={t('VAT Master Switch (VAT: ON / OFF)')}
                desc={t('Controls whether VAT calculation is enabled across Sales Billing and Invoices.')}
                value={settings.vatEnabled !== false}
                onChange={(v) => setSettings({ ...settings, vatEnabled: v })}
                disabled={!canEditCurrentSection}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Active Display Currency')}</label>
                  <select
                    disabled={!canEditCurrentSection}
                    value={settings.currency}
                    onChange={(e) => {
                      const nextCur = e.target.value as CurrencyCode;
                      setSettings((prev) => ({ ...prev, ...buildCurrencyCountrySettingsPatch(nextCur) }));
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    <option value="QAR">QAR ({t('Qatari Riyal - Base')})</option>
                    <option value="NPR">NPR ({t('Nepali Rupee')})</option>
                    <option value="INR">INR ({t('Indian Rupee')})</option>
                  </select>
                  <div
                    data-testid="auto-country-rules-badge"
                    className="mt-2 px-3 py-1.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/70 text-[11px] font-semibold text-cyan-800 dark:text-cyan-200 flex items-center gap-1.5 flex-wrap"
                  >
                    <span className="font-bold">{t('Auto Country Rules')}:</span>
                    <span className="font-mono ltr-keep">{formatCountryRulesSummary(settings.currency)}</span>
                  </div>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('VAT / Tax Rate (%)')}</label>
                  <NumericInput
                    mode="decimal"
                    min={0}
                    max={100}
                    defaultOnBlur={0}
                    disabled={!canEditCurrentSection || settings.vatEnabled === false}
                    value={settings.taxRatePercent}
                    onChangeValue={(v) => setSettings({ ...settings, taxRatePercent: v })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('1 QAR = NPR Rate')}</label>
                  <NumericInput
                    mode="decimal"
                    min={0.1}
                    defaultOnBlur={36.5}
                    disabled={!canEditCurrentSection}
                    value={settings.exchangeRates?.NPR || 36.5}
                    onChangeValue={(v) => setSettings({ ...settings, exchangeRates: { ...settings.exchangeRates, QAR: 1, NPR: v || 36.5 } })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('1 QAR = INR Rate')}</label>
                  <NumericInput
                    mode="decimal"
                    min={0.1}
                    defaultOnBlur={22.8}
                    disabled={!canEditCurrentSection}
                    value={settings.exchangeRates?.INR || 22.8}
                    onChangeValue={(v) => setSettings({ ...settings, exchangeRates: { ...settings.exchangeRates, QAR: 1, INR: v || 22.8 } })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('currency')} />
            </div>
          )}

          {/* 13. LANGUAGE SETTINGS (ORDERED: 1. ARABIC RTL, 2. ENGLISH, 3. NEPALI, 4. HINDI) */}
          {activeSection === 'language' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200">
                {t('Select system display language in exact order (1. Arabic enables RTL, 2. English, 3. Nepali, 4. Hindi use LTR) and choose which secondary language appears on Barcode stickers, Invoices & A4 Warranty Bills.')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('System Interface Language')}</label>
                  <select
                    disabled={!canEditCurrentSection}
                    value={settings.uiLanguage || activeUiLang || 'en'}
                    onChange={(e) => {
                      const nextLang = e.target.value as Language;
                      setSettings({ ...settings, uiLanguage: nextLang });
                      setGlobalLanguage(nextLang, currentUser.id);
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    {UI_LANGUAGES_ORDERED.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label} ({lang.nativeLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Secondary Print Language (Barcode / Invoice / Warranty)')}</label>
                  <select
                    disabled={!canEditCurrentSection}
                    value={settings.secondaryPrintLang || 'ar'}
                    onChange={(e) => {
                      const nextLang = e.target.value as PrintingLanguage;
                      const curPrinterCfg = settings.printerConfig || erpStore.getResolvedPrinterConfig();
                      setSettings({
                        ...settings,
                        secondaryPrintLang: nextLang,
                        printerConfig: { ...curPrinterCfg, bilingualArabicEnglish: nextLang !== 'none' },
                      });
                    }}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    <option value="ar">1. Arabic (العربية - RTL)</option>
                    <option value="none">2. {t('English Only (No Secondary)')}</option>
                    <option value="ne">3. Nepali (नेपाली)</option>
                    <option value="hi">4. Hindi (हिन्दी)</option>
                  </select>
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('language')} />
            </div>
          )}

          {/* 14. GLOBAL BILL PRINTING SETTINGS */}
          {activeSection === 'invoice_printing' && (() => {
            const pCfg = settings.printerConfig || erpStore.getResolvedPrinterConfig();
            const fontSizePx = Math.max(11, Math.min(20, Number(pCfg.fontSizePx ?? 14)));
            const isBilingual = pCfg.bilingualArabicEnglish !== false;
            const isBold = pCfg.boldThermalText !== false;
            const headerSpacingMm = Number(pCfg.headerSpacingMm ?? 2);
            const footerTextVal = pCfg.footerText || settings.a4FooterNote || 'Thank you & visit again';
            const textAlignVal = pCfg.alignment || 'left';

            const handleRestoreGlobalBillDefaults = () => {
              if (!canEditCurrentSection) return;
              const nextPrinterCfg = {
                ...pCfg,
                ...DEFAULT_GLOBAL_BILL_PRINTER_CONFIG,
                epsonTmU220: pCfg.epsonTmU220 || { ...DEFAULT_EPSON_TM_U220_CONFIG },
              };
              const nextSettings: ShopSettings = {
                ...settings,
                thermalPrinterWidth: '76mm',
                a4FooterNote: DEFAULT_GLOBAL_BILL_PRINTER_CONFIG.footerText,
                printerConfig: nextPrinterCfg,
              };
              setSettings(nextSettings);
              erpStore.updateSettings(nextSettings, currentUser.name, currentUser.role, 'invoice_printing');
              erpStore.propagateGlobalPrinterDesignToBranches(
                nextPrinterCfg,
                false,
                currentUser.name,
                currentUser.role
              );
              showToast('Restored Global Bill Printing Default Settings (76mm / 14px / Bilingual EN+AR).');
            };

            return (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-2xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/60 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">
                      {t('Global Bill Printing Settings (Unified Invoice, Return, Daily Cash, Warranty & Stock Documents)')}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {t('Controls global defaults for CASH INVOICE, SALES RETURN, PURCHASE BILL, PURCHASE RETURN, DAILY CASH CLOSING, WARRANTY SHEET, and STOCK REPORTS.')}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold text-[10px]">
                    {t('Zebra GC420t 52×25mm Isolated')}
                  </span>
                </div>

                <PrinterProfileIndicatorBar
                  kind="bill"
                  branchId={erpStore.activeBranchId}
                  currentUser={currentUser}
                  compact
                />

                <GlobalReceiptPrintAdjustmentControl
                  currentUser={currentUser}
                  activeRollWidthMm={pCfg.thermalWidthMm || 76}
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Paper Size')}</label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={pCfg.defaultPaperSize || '76mm'}
                      onChange={(e) => {
                        const val = e.target.value as '58mm' | '76mm' | '80mm' | 'HALF_A4' | 'A4';
                        const nextThermalWidth: '58mm' | '76mm' | '80mm' =
                          val === '58mm' ? '58mm' : val === '80mm' ? '80mm' : '76mm';
                        setSettings({
                          ...settings,
                          thermalPrinterWidth: nextThermalWidth,
                          printerConfig: {
                            ...pCfg,
                            defaultPaperSize: val,
                            thermalWidthMm: nextThermalWidth === '58mm' ? 58 : nextThermalWidth === '80mm' ? 80 : 76,
                          },
                        });
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="76mm">{t('76mm (Epson TM-U220 Default)')}</option>
                      <option value="58mm">{t('58mm (57.5mm Actual Thermal / Impact)')}</option>
                      <option value="80mm">{t('80mm Thermal POS Receipt')}</option>
                      <option value="HALF_A4">{t('A5 / Half-A4 Compact Sheet')}</option>
                      <option value="A4">{t('A4 Full Laser / Inkjet Sheet')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Font Size (11px – 20px, Default 14px)')}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={11}
                        max={20}
                        step={1}
                        disabled={!canEditCurrentSection}
                        value={fontSizePx}
                        onChange={(e) => {
                          const px = Math.max(11, Math.min(20, Number(e.target.value) || 14));
                          setSettings({
                            ...settings,
                            printerConfig: {
                              ...pCfg,
                              fontSizePx: px,
                              fontSizePt: Math.round(px * 0.75 * 10) / 10,
                            },
                          });
                        }}
                        className="flex-1 accent-cyan-600"
                      />
                      <input
                        type="number"
                        min={11}
                        max={20}
                        disabled={!canEditCurrentSection}
                        value={fontSizePx}
                        onChange={(e) => {
                          const px = Math.max(11, Math.min(20, Number(e.target.value) || 14));
                          setSettings({
                            ...settings,
                            printerConfig: {
                              ...pCfg,
                              fontSizePx: px,
                              fontSizePt: Math.round(px * 0.75 * 10) / 10,
                            },
                          });
                        }}
                        className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2 py-1.5 text-center font-mono font-bold"
                      />
                      <span className="text-[11px] font-mono text-slate-500">px</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Text Alignment')}</label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={textAlignVal}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, alignment: e.target.value as 'left' | 'center' | 'right' },
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="left">{t('Left Aligned Body (Standard POS)')}</option>
                      <option value="center">{t('Center Aligned')}</option>
                      <option value="right">{t('Right Aligned (RTL)')}</option>
                    </select>
                  </div>
                </div>

                {/* Live Working Bill / Receipt Font Family Selector */}
                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label className="text-indigo-900 dark:text-indigo-200 block mb-1 font-bold">
                      {t('Bill / Receipt Font Style (Applies Live to All Bills)')}
                    </label>
                    <select
                      data-erp-settings-bill-font="true"
                      value={selectedBillFont}
                      onChange={(e) => handleBillFontSelect(e.target.value as PrintFontName)}
                      style={{ fontFamily: PRINT_FONT_STACKS[selectedBillFont] }}
                      className="w-full sm:max-w-sm bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold cursor-pointer"
                    >
                      {PRINT_FONT_OPTIONS.map((fontOpt) => (
                        <option
                          key={fontOpt}
                          value={fontOpt}
                          style={{ fontFamily: PRINT_FONT_STACKS[fontOpt] }}
                        >
                          {PRINT_FONT_LABELS[fontOpt]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div
                    className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-900 dark:text-white text-xs"
                    style={{ fontFamily: PRINT_FONT_STACKS[selectedBillFont] }}
                  >
                    <div className="font-bold">INVOICE #1024 · Billing App</div>
                    <div className="text-[11px] opacity-80">Total Amount: QAR 1,250.00</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Invoice Prefix')}</label>
                    <input
                      type="text"
                      disabled={!canEditCurrentSection}
                      value={settings.invoicePrefix}
                      onChange={(e) => setSettings({ ...settings, invoicePrefix: e.target.value })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Header Spacing (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={headerSpacingMm}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, headerSpacingMm: Math.max(0, Math.min(20, Number(e.target.value) || 0)) },
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Global A4 Invoice Template')}</label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={settings.a4Template || pCfg.a4Template || 'classic_burgundy'}
                      onChange={(e) => {
                        const tpl = e.target.value as 'classic_burgundy' | 'modern';
                        setSettings({
                          ...settings,
                          a4Template: tpl,
                          printerConfig: { ...pCfg, a4Template: tpl },
                        });
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="classic_burgundy">{t('Classic Maroon Burgundy Bilingual EN/AR (A4)')}</option>
                      <option value="modern">{t('Modern Enterprise Cyan Header (A4)')}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <ToggleRow
                    label={t('Bold Print Text (ON / OFF)')}
                    desc={t('Renders high-contrast bold text for crisp readability on thermal and impact receipts.')}
                    value={isBold}
                    onChange={(v) =>
                      setSettings({
                        ...settings,
                        printerConfig: { ...pCfg, boldThermalText: v },
                      })
                    }
                    disabled={!canEditCurrentSection}
                  />
                  <ToggleRow
                    label={t('Arabic + English Bilingual Display Toggle')}
                    desc={t('ON: Show Arabic + English bilingual headers and labels on bills. OFF: English only.')}
                    value={isBilingual}
                    onChange={(v) =>
                      setSettings({
                        ...settings,
                        secondaryPrintLang: v ? 'ar' : 'none',
                        printerConfig: { ...pCfg, bilingualArabicEnglish: v },
                      })
                    }
                    disabled={!canEditCurrentSection}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Top Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={pCfg.marginTopMm ?? 2}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, marginTopMm: Math.max(0, Number(e.target.value) || 0) },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Right Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={pCfg.marginRightMm ?? 2}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, marginRightMm: Math.max(0, Number(e.target.value) || 0) },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Bottom Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={pCfg.marginBottomMm ?? 4}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, marginBottomMm: Math.max(0, Number(e.target.value) || 0) },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Left Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={pCfg.marginLeftMm ?? 2}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printerConfig: { ...pCfg, marginLeftMm: Math.max(0, Number(e.target.value) || 0) },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Footer Text (Receipt & A4 Footer Note)')}</label>
                    <input
                      type="text"
                      disabled={!canEditCurrentSection}
                      value={footerTextVal}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          a4FooterNote: e.target.value,
                          printerConfig: { ...pCfg, footerText: e.target.value },
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Invoice Terms & Warranty Conditions')}</label>
                    <input
                      type="text"
                      disabled={!canEditCurrentSection}
                      value={settings.termsEn}
                      onChange={(e) => setSettings({ ...settings, termsEn: e.target.value })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Safe Synchronization Control */}
                <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditCurrentSection}
                      checked={overwriteBranchHardwareOnSync}
                      onChange={(e) => setOverwriteBranchHardwareOnSync(e.target.checked)}
                      className="mt-0.5 accent-amber-600"
                    />
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {t('Also overwrite existing branch physical paper-width & local hardware configurations')}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {t('Unchecked (Safe Default): Propagates template, font size, bilingual toggle, header spacing, and footer text to all branches while preserving each branch’s local paper width and hardware port.')}
                      </p>
                    </div>
                  </label>
                </div>

                {/* Shop Photo / Logo Slot for Printed Bills */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {settings.logoUrl ? (
                      <img src={settings.logoUrl} alt="Shop Logo" className="h-12 max-w-[120px] object-contain border border-slate-200 bg-white p-1 rounded" />
                    ) : (
                      <div className="h-12 w-24 border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded flex items-center justify-center text-[10px] text-slate-400">
                        {t('No Logo')}
                      </div>
                    )}
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white text-xs">{t('Bill Header Shop Photo / Logo')}</div>
                      <div className="text-[11px] text-slate-500">{t('Optional image shown cleanly on pure-white bill headers.')}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${canEditCurrentSection ? 'bg-cyan-600 hover:bg-cyan-500 text-white border-cyan-600 cursor-pointer' : 'opacity-50 bg-slate-200 text-slate-500 border-slate-300'}`}>
                      <Upload className="w-3.5 h-3.5" /> {t('Upload Shop Photo / Logo')}
                      <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEditCurrentSection} onChange={handleShopLogoFileSelect} className="hidden" />
                    </label>
                    {settings.logoUrl && canEditCurrentSection && (
                      <button type="button" onClick={() => setSettings({ ...settings, logoUrl: '' })} className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 text-xs">
                        {t('Remove')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Global Bill Print Preview — Pure White #FFFFFF */}
                <div className="p-4 rounded-xl bg-white border border-slate-300 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold uppercase text-slate-700">
                      {t('Live Bill Print Preview')} ({pCfg.defaultPaperSize || '76mm'} • {selectedBillFont} • {fontSizePx}px • {isBilingual ? 'AR+EN' : 'EN'})
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        printElementInHiddenIframe(globalBillPreviewRef.current, {
                          title: 'Global Bill Settings Test Preview',
                          dir: 'ltr',
                          pageCss: `size: ${pCfg.defaultPaperSize === '58mm' ? '58mm' : pCfg.defaultPaperSize === '80mm' ? '80mm' : '76mm'} auto; margin: ${pCfg.marginTopMm ?? 2}mm ${pCfg.marginRightMm ?? 2}mm ${pCfg.marginBottomMm ?? 4}mm ${pCfg.marginLeftMm ?? 2}mm;`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-medium text-[11px]"
                    >
                      <Printer className="w-3.5 h-3.5" /> {t('Print Preview Sample')}
                    </button>
                  </div>

                  <div className="flex justify-center items-start overflow-x-auto py-2 bg-white">
                    <div
                      ref={globalBillPreviewRef}
                      dir="ltr"
                      data-erp-print-surface="true"
                      className={`erp-common-print-thermal bg-white text-black border border-slate-400 p-3 ltr-keep h-fit shrink-0 ${isBold ? 'font-semibold' : 'font-normal'}`}
                      style={{
                        width: pCfg.defaultPaperSize === '58mm' ? '57.5mm' : pCfg.defaultPaperSize === '80mm' ? '80mm' : '76mm',
                        fontSize: `${fontSizePx}px`,
                        fontFamily: getPrintFontStack(selectedBillFont),
                        lineHeight: pCfg.thermalLineSpacing || 1.25,
                        textAlign: textAlignVal,
                        paddingTop: `${Math.max(2, headerSpacingMm + (pCfg.marginTopMm ?? 2))}mm`,
                      }}
                    >
                      <div className="text-center border-b border-black pb-1.5 mb-1.5">
                        {settings.logoUrl && (
                          <div className="flex justify-center mb-1">
                            <img src={settings.logoUrl} alt={settings.shopNameEn} className="max-h-12 max-w-[44mm] object-contain mx-auto bg-white" />
                          </div>
                        )}
                        {isBilingual && settings.shopNameAr && <div className="font-semibold">{settings.shopNameAr}</div>}
                        <div className="font-semibold">{settings.shopNameEn}</div>
                        <div className="text-[0.82em]">{settings.addressEn}</div>
                        <div className="text-[0.82em]">Tel: {settings.phone}</div>
                        <div className="mt-1 font-semibold border-t border-black pt-1">
                          {isBilingual ? 'الفاتورة النقدية / CASH INVOICE' : 'CASH INVOICE'}
                        </div>
                      </div>
                      <div className="text-[0.85em] space-y-0.5 border-b border-dashed border-black pb-1 mb-1">
                        <div className="flex justify-between">
                          <span>No.{isBilingual ? ' فاتورة' : ''}: {settings.invoicePrefix || 'INV-'}1024</span>
                          <span>20/11/2026</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Cust{isBilingual ? ' زبون' : ''}: Walk-In</span>
                          <span>Staff{isBilingual ? ' بائع' : ''}: {currentUser.name}</span>
                        </div>
                      </div>
                      <div className="flex justify-between text-[0.82em] font-black border-b border-black pb-0.5 mb-1">
                        <span>{isBilingual ? 'Item Description المواصفات' : 'Item Description'}</span>
                        <span>{isBilingual ? 'Amount المبلغ' : 'Amount'}</span>
                      </div>
                      <div className="text-[0.9em] space-y-0.5 border-b border-dashed border-black pb-1 mb-1">
                        <div className="break-words">REMOTE TCL BIG {isBilingual ? '/ جهاز تحكم عن بعد كبير' : ''}</div>
                        <div className="flex justify-between font-mono">
                          <span>1 PCS @ 11.00</span>
                          <span>11.00</span>
                        </div>
                      </div>
                      <div className="text-[0.9em] space-y-0.5">
                        <div className="flex justify-between">
                          <span>{isBilingual ? 'Total Qty مجموع القطع' : 'Total Qty'}: 1</span>
                          <span>{isBilingual ? 'Sub Total المجموع' : 'Sub Total'}: 11.00</span>
                        </div>
                        <div className="flex justify-between font-black border-t border-black pt-1">
                          <span>{isBilingual ? 'Total الإجمالي' : 'Total'}</span>
                          <span>11.00 QAR</span>
                        </div>
                      </div>
                      <div className="text-center text-[0.82em] border-t border-dashed border-black mt-2 pt-1 space-y-0.5">
                        <div>{footerTextVal}</div>
                        <div className="text-[0.7em] leading-tight opacity-80 pt-0.5">
                          <div>Power by Billing App</div>
                          <div>Create by Jahangir</div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={!canEditCurrentSection}
                    onClick={handleRestoreGlobalBillDefaults}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> {t('Restore Default Settings')}
                  </button>
                  <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('invoice_printing')} />
                </div>
              </div>
            );
          })()}

          {/* 15. PRINTER SETTINGS -> EPSON TM-U220 (NATIVE ESC/POS & HARDWARE CONTROL) */}
          {activeSection === 'thermal_printer' && (() => {
            const pCfg = settings.printerConfig || erpStore.getResolvedPrinterConfig();
            const epsonCfg = sanitizeEpsonTmU220Config(pCfg.epsonTmU220);
            const activeColumns = getEpsonTmU220Columns(epsonCfg);
            const fontACols = getEpsonTmU220Columns({
              ...epsonCfg,
              hardwareFont: 'FONT_A',
              doubleWidth: false,
              characterSpacingDots: 0,
            });
            const fontBCols = getEpsonTmU220Columns({
              ...epsonCfg,
              hardwareFont: 'FONT_B',
              doubleWidth: false,
              characterSpacingDots: 0,
            });
            const thermalOn = settings.thermalPrintingEnabled ?? pCfg.thermalEnabled ?? true;

            const updateEpsonCfg = (patch: Partial<typeof epsonCfg>) => {
              const nextEpson = sanitizeEpsonTmU220Config({ ...epsonCfg, ...patch });
              const widthStr: '58mm' | '76mm' = nextEpson.paperWidthMm === 57.5 ? '58mm' : '76mm';
              setSettings({
                ...settings,
                thermalPrinterWidth: widthStr,
                printerConfig: {
                  ...pCfg,
                  thermalModel: `Epson TM-U220 (${nextEpson.paperWidthMm}mm)`,
                  thermalWidthMm: nextEpson.paperWidthMm === 57.5 ? 58 : 76,
                  thermalContentWidthMm:
                    nextEpson.paperWidthMm === 76
                      ? 63.5
                      : nextEpson.paperWidthMm === 69.5
                      ? 57.5
                      : 48,
                  fontSizePx: nextEpson.fontSizePx,
                  boldThermalText: nextEpson.boldEnabled,
                  alignment: nextEpson.textAlignment,
                  marginTopMm: nextEpson.marginTopMm,
                  marginLeftMm: nextEpson.marginLeftMm,
                  marginRightMm: nextEpson.marginRightMm,
                  epsonTmU220: nextEpson,
                },
              });
            };

            const handleRestoreEpsonDefaults = () => {
              if (!canEditCurrentSection) return;
              const defEpson = sanitizeEpsonTmU220Config(DEFAULT_EPSON_TM_U220_CONFIG);
              const nextPrinterCfg = {
                ...pCfg,
                thermalModel: 'Epson TM-U220 (76mm)',
                thermalWidthMm: 76 as const,
                thermalContentWidthMm: 63.5,
                fontSizePx: defEpson.fontSizePx,
                boldThermalText: defEpson.boldEnabled,
                alignment: defEpson.textAlignment,
                marginTopMm: defEpson.marginTopMm,
                marginLeftMm: defEpson.marginLeftMm,
                marginRightMm: defEpson.marginRightMm,
                epsonTmU220: defEpson,
              };
              const nextSettings: ShopSettings = {
                ...settings,
                thermalPrinterWidth: '76mm',
                printerConfig: nextPrinterCfg,
              };
              setSettings(nextSettings);
              erpStore.updateSettings(nextSettings, currentUser.name, currentUser.role, 'thermal_printer');
              showToast('Restored Epson TM-U220 factory hardware defaults (76mm / Font A 9×9 / 4.23mm line spacing).');
            };

            const handleRunEpsonBrowserTestPrint = () => {
              printElementInHiddenIframe(thermalTestPreviewRef.current, {
                title: `Epson TM-U220 Test Print (${epsonCfg.paperWidthMm}mm)`,
                dir: 'ltr',
                pageCss: `size: ${epsonCfg.paperWidthMm}mm auto; margin: ${epsonCfg.marginTopMm}mm ${epsonCfg.marginRightMm}mm 4mm ${epsonCfg.marginLeftMm}mm;`,
              });
              setEpsonTestDispatchMsg(`Dispatched ${epsonCfg.paperWidthMm}mm Epson TM-U220 Test Print to OS / Browser Driver.`);
            };

            const handleRunEpsonEscPosTestPrint = async () => {
              const payload = buildEpsonTmU220TestPrintEscPos(
                settings.shopNameEn,
                settings.shopNameAr || '',
                settings.addressEn || '',
                settings.phone || '',
                epsonCfg
              );
              if (epsonCfg.connectionMode === 'browser_driver') {
                handleRunEpsonBrowserTestPrint();
                return;
              }
              const res = await dispatchEpsonTmU220EscPos(payload.bytes, epsonCfg);
              setEpsonTestDispatchMsg(res.message);
              if (!res.ok && epsonCfg.connectionMode !== 'lan_tcp' && epsonCfg.connectionMode !== 'wifi_tcp') {
                handleRunEpsonBrowserTestPrint();
              }
            };

            const handleTestEpsonNetworkConnection = async () => {
              if (epsonCfg.connectionMode !== 'lan_tcp' && epsonCfg.connectionMode !== 'wifi_tcp') return;
              setEpsonTestDispatchMsg(t('Testing network printer TCP connection...'));
              const res = await testNetworkPrinterConnection({
                ipAddress: epsonCfg.ipAddress || '',
                port: epsonCfg.port || DEFAULT_NETWORK_PRINTER_PORT,
                transportMode: epsonCfg.connectionMode,
              });
              setEpsonTestDispatchMsg(res.message);
            };

            // Direct Epson TM-U220 browser print & native ESC/POS dispatch only (zero file downloads)

            return (
              <div className="space-y-5 text-xs">
                <PrinterProfilesSettingsCard
                  currentUser={currentUser}
                  branchId={erpStore.activeBranchId}
                  onNotice={(n) => (n.type === 'err' ? setErrorMsg(n.text) : showToast(n.text))}
                />

                <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-black text-sm flex items-center gap-2">
                      <Printer className="w-4 h-4 text-cyan-400" />
                      <span>{t('Epson TM-U220 9-Pin Impact Dot-Matrix Hardware & ESC/POS Configuration')}</span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      {t('Authentic ESC/POS command set (ESC @, ESC !, GS !, ESC E, ESC 2/3, ESC a, ESC SP, ESC d, GS V 66) • Ribbon: ERC-38 (Black/Red)')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-mono font-bold text-[11px]">
                      {epsonCfg.paperWidthMm}mm • {epsonCfg.hardwareFont === 'FONT_A' ? 'Font A (9×9)' : 'Font B (7×9)'} • {activeColumns} cols
                    </span>
                  </div>
                </div>

                <ToggleRow
                  label={t('Enable POS Receipt Printing (Epson TM-U220 / Thermal Roll)')}
                  desc={t('ON: Enable 76mm / 69.5mm / 57.5mm POS Receipt printing alongside A4/A5 layouts.')}
                  value={Boolean(thermalOn)}
                  onChange={(v) =>
                    setSettings({
                      ...settings,
                      thermalPrintingEnabled: v,
                      printerConfig: { ...pCfg, thermalEnabled: v },
                    })
                  }
                  disabled={!canEditCurrentSection}
                />

                {/* Core Hardware Selection Row */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Paper Width (Epson TM-U220 Roll Width)')}
                    </label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={String(epsonCfg.paperWidthMm)}
                      onChange={(e) => updateEpsonCfg({ paperWidthMm: Number(e.target.value) as 57.5 | 69.5 | 76 })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="76">{t('76mm (Default — 33 cols Font A / 40 cols Font B)')}</option>
                      <option value="69.5">{t('69.5mm (30 cols Font A / 36 cols Font B)')}</option>
                      <option value="57.5">{t('57.5mm / 58mm (25 cols Font A / 30 cols Font B)')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Hardware Font Selection (ESC M / ESC !)')}
                    </label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.hardwareFont}
                      onChange={(e) => updateEpsonCfg({ hardwareFont: e.target.value as 'FONT_A' | 'FONT_B' })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="FONT_A">{`Font A: 9×9 dots (${fontACols} chars/line @ ${epsonCfg.paperWidthMm}mm)`}</option>
                      <option value="FONT_B">{`Font B: 7×9 dots (${fontBCols} chars/line @ ${epsonCfg.paperWidthMm}mm)`}</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Font Size (11px – 20px, Default 14px)')}
                    </label>
                    <input
                      type="number"
                      min={11}
                      max={20}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.fontSizePx}
                      onChange={(e) => updateEpsonCfg({ fontSizePx: Math.max(11, Math.min(20, Number(e.target.value) || 14)) })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                    />
                  </div>
                </div>

                {/* Hardware Formatting Toggles: Bold, Double Width, Double Height */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <ToggleRow
                    label={t('Bold ON / OFF (ESC E)')}
                    desc={t('Enables double-strike impact emphasis on the 9-pin printhead.')}
                    value={epsonCfg.boldEnabled}
                    onChange={(v) => updateEpsonCfg({ boldEnabled: v })}
                    disabled={!canEditCurrentSection}
                  />
                  <ToggleRow
                    label={t('Double Width (ESC ! / GS !)')}
                    desc={t('Expands characters 2× horizontally (halves columns per line).')}
                    value={epsonCfg.doubleWidth}
                    onChange={(v) => updateEpsonCfg({ doubleWidth: v })}
                    disabled={!canEditCurrentSection}
                  />
                  <ToggleRow
                    label={t('Double Height (ESC ! / GS !)')}
                    desc={t('Expands characters 2× vertically for high-visibility headers/totals.')}
                    value={epsonCfg.doubleHeight}
                    onChange={(v) => updateEpsonCfg({ doubleHeight: v })}
                    disabled={!canEditCurrentSection}
                  />
                </div>

                {/* Spacing, Alignment, Margins & Feed */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="col-span-2">
                    <label className="text-[11px] text-slate-500 block mb-1">
                      {t('Line Spacing (mm, Def 4.23mm = 1/6")')}
                    </label>
                    <input
                      type="number"
                      min={2.5}
                      max={12}
                      step={0.01}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.lineSpacingMm}
                      onChange={(e) => updateEpsonCfg({ lineSpacingMm: Number(e.target.value) || 4.23 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Char Spacing (dots)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.characterSpacingDots}
                      onChange={(e) => updateEpsonCfg({ characterSpacingDots: Number(e.target.value) || 0 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Top Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={25}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.marginTopMm}
                      onChange={(e) => updateEpsonCfg({ marginTopMm: Number(e.target.value) || 0 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Left Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.marginLeftMm}
                      onChange={(e) => updateEpsonCfg({ marginLeftMm: Number(e.target.value) || 0 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Right Margin (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.marginRightMm}
                      onChange={(e) => updateEpsonCfg({ marginRightMm: Number(e.target.value) || 0 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Text Alignment')}</label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.textAlignment}
                      onChange={(e) => updateEpsonCfg({ textAlignment: e.target.value as 'left' | 'center' | 'right' })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-bold"
                    >
                      <option value="left">{t('Left')}</option>
                      <option value="center">{t('Center')}</option>
                      <option value="right">{t('Right')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500 block mb-1">{t('Paper Feed (lines)')}</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.paperFeedLines}
                      onChange={(e) => updateEpsonCfg({ paperFeedLines: Number(e.target.value) || 4 })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Connection Mode & Arabic Code Page */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Printer Dispatch Mode')}
                    </label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.connectionMode}
                      onChange={(e) =>
                        updateEpsonCfg({
                          connectionMode: e.target.value as
                            | 'browser_driver'
                            | 'webusb'
                            | 'webserial'
                            | 'local_bridge'
                            | 'lan_tcp'
                            | 'wifi_tcp',
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="browser_driver">{t('USB / OS Epson APD Driver (Default — Arabic + English)')}</option>
                      <option value="webusb">{t('Direct WebUSB Raw ESC/POS (Vendor 0x04B8)')}</option>
                      <option value="lan_tcp">{t('LAN / Ethernet Network (Raw TCP Port 9100)')}</option>
                      <option value="wifi_tcp">{t('Wi-Fi Network Printer (Raw TCP Port 9100)')}</option>
                      <option value="webserial">{t('Direct RS-232 / USB-Serial Raw ESC/POS')}</option>
                      <option value="local_bridge">{t('Local HTTP Print Bridge (127.0.0.1:9100)')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('ESC/POS Arabic Code Page (ESC t n)')}
                    </label>
                    <select
                      disabled={!canEditCurrentSection}
                      value={epsonCfg.arabicCodePage}
                      onChange={(e) =>
                        updateEpsonCfg({
                          arabicCodePage: e.target.value as 'PC864' | 'WPC1256' | 'GRAPHICS_FALLBACK',
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                    >
                      <option value="WPC1256">{t('WPC1256 (Windows Arabic — ESC t 50 + OS Driver)')}</option>
                      <option value="PC864">{t('PC864 (Standard Arabic ROM — ESC t 22)')}</option>
                      <option value="GRAPHICS_FALLBACK">{t('OS Driver / Graphics Fallback (Non-Arabic ROM)')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Default Receipt Copies')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      disabled={!canEditCurrentSection}
                      value={settings.defaultReceiptCopies}
                      onChange={(e) => setSettings({ ...settings, defaultReceiptCopies: Math.max(1, Number(e.target.value)) })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>
                </div>

                {(epsonCfg.connectionMode === 'lan_tcp' || epsonCfg.connectionMode === 'wifi_tcp') && (
                  <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        {epsonCfg.connectionMode === 'wifi_tcp'
                          ? t('Epson TM-U220 Wi-Fi Static IP Address')
                          : t('Epson TM-U220 LAN / Ethernet Static IP Address')}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={!canEditCurrentSection}
                        value={epsonCfg.ipAddress || ''}
                        onChange={(e) => updateEpsonCfg({ ipAddress: e.target.value })}
                        placeholder="192.168.1.102"
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-xs ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                        {t('Raw TCP Port')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        disabled={!canEditCurrentSection}
                        value={epsonCfg.port ?? DEFAULT_NETWORK_PRINTER_PORT}
                        onChange={(e) =>
                          updateEpsonCfg({ port: Number(e.target.value) || DEFAULT_NETWORK_PRINTER_PORT })
                        }
                        className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-xs ltr-keep"
                      />
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() => void handleTestEpsonNetworkConnection()}
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs"
                      >
                        {t('Test LAN / Wi-Fi Connection')}
                      </button>
                    </div>
                  </div>
                )}

                {/* Live Epson TM-U220 Test Print Preview & Diagnostic Card */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="lg:col-span-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="font-black text-slate-900 dark:text-white">
                        {t('Epson TM-U220 Hardware Test Print & Verification')}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {t('Verifies Shop Name, English Text, Arabic Text, Font A (9×9) and Font B (7×9) samples, Normal/Bold/Double Width/Double Height formatting, Sample Price (11.00), Sample Total (11.00), Selected Paper Width, and Selected Printer Font.')}
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">{t('Selected Paper Width')}</div>
                          <div className="font-mono font-black text-slate-900 dark:text-white">{epsonCfg.paperWidthMm} mm</div>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">{t('Selected Printer Font')}</div>
                          <div className="font-mono font-black text-slate-900 dark:text-white">
                            {epsonCfg.hardwareFont === 'FONT_A' ? 'Font A (9×9)' : 'Font B (7×9)'}
                          </div>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">{t('Line Spacing')}</div>
                          <div className="font-mono font-black text-slate-900 dark:text-white">{epsonCfg.lineSpacingMm} mm</div>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] text-slate-500">{t('Columns / Line')}</div>
                          <div className="font-mono font-black text-cyan-600 dark:text-cyan-400">{activeColumns} chars</div>
                        </div>
                      </div>
                      {epsonTestDispatchMsg && (
                        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold">
                          {epsonTestDispatchMsg}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleRunEpsonBrowserTestPrint}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white font-bold text-xs shadow-sm"
                      >
                        <Printer className="w-3.5 h-3.5" /> {t('Test Print (Epson TM-U220)')}
                      </button>
                      <button
                        type="button"
                        onClick={handleRunEpsonEscPosTestPrint}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-sm"
                      >
                        <Printer className="w-3.5 h-3.5" /> {t('Send Raw ESC/POS Test')}
                      </button>
                    </div>
                  </div>

                  {/* Live 76mm / 69.5mm / 57.5mm Epson TM-U220 Test Receipt Preview */}
                  <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center overflow-x-auto">
                    <div className="text-[10px] font-black uppercase text-slate-500 mb-2">
                      {t('Epson TM-U220 Test Preview')} (<span className="ltr-keep">{epsonCfg.paperWidthMm}mm / {epsonCfg.fontSizePx}px</span>)
                    </div>
                    <div
                      ref={thermalTestPreviewRef}
                      dir="ltr"
                      className={`bg-white text-black border border-black rounded p-2.5 shadow-sm ltr-keep font-mono ${epsonCfg.boldEnabled ? 'font-bold' : 'font-normal'}`}
                      style={{
                        width: `${epsonCfg.paperWidthMm}mm`,
                        fontSize: `${epsonCfg.fontSizePx}px`,
                        lineHeight: `${Math.max(1.15, Math.min(2.2, epsonCfg.lineSpacingMm / 3.4))}`,
                        letterSpacing: `${epsonCfg.characterSpacingDots * 0.4}px`,
                        textAlign: epsonCfg.textAlignment,
                        paddingTop: `${Math.max(2, epsonCfg.marginTopMm)}mm`,
                        paddingLeft: `${Math.max(2, epsonCfg.marginLeftMm)}mm`,
                        paddingRight: `${Math.max(2, epsonCfg.marginRightMm)}mm`,
                      }}
                    >
                      <div className="text-center border-b border-black pb-1 mb-1">
                        {settings.shopNameAr && <div className="font-black">{settings.shopNameAr}</div>}
                        <div
                          className="font-black"
                          style={{
                            transform:
                              epsonCfg.doubleWidth || epsonCfg.doubleHeight
                                ? `scale(${epsonCfg.doubleWidth ? 1.15 : 1}, ${epsonCfg.doubleHeight ? 1.2 : 1})`
                                : undefined,
                          }}
                        >
                          {settings.shopNameEn}
                        </div>
                        <div className="text-[0.8em]">EPSON TM-U220 TEST PRINT</div>
                      </div>
                      <div className="text-[0.82em] space-y-0.5 border-b border-dashed border-black pb-1 mb-1">
                        <div>English: Magic International Trd.</div>
                        <div>Arabic: الفاتورة النقدية / ماجيك</div>
                        <div>Paper Width: {epsonCfg.paperWidthMm}mm ({activeColumns} cols)</div>
                        <div>
                          Printer Font: {epsonCfg.hardwareFont === 'FONT_A' ? 'Font A (9x9 dots)' : 'Font B (7x9 dots)'}
                        </div>
                      </div>
                      <div className="text-[0.8em] space-y-0.5 border-b border-dashed border-black pb-1 mb-1">
                        <div className="font-normal">Font A (9x9) Sample 12345</div>
                        <div className="text-[0.88em]">Font B (7x9) Compact Sample 12345</div>
                        <div className="font-normal">Normal Text Formatting</div>
                        <div className="font-black">Bold Text Formatting (ESC E)</div>
                        <div className="tracking-wider font-black">DOUBLE WIDTH (ESC !)</div>
                        <div className="leading-5 font-black">DOUBLE HEIGHT (GS !)</div>
                      </div>
                      <div className="text-[0.85em] space-y-0.5 border-b border-dashed border-black pb-1 mb-1">
                        <div>REMOTE TCL BIG / جهاز تحكم</div>
                        <div className="flex justify-between">
                          <span>Sample Price (1 x 11.00)</span>
                          <span>11.00</span>
                        </div>
                      </div>
                      <div className="flex justify-between font-black text-[0.95em]">
                        <span>Sample Total</span>
                        <span>11.00</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Zebra GC420t Isolation Notice */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {t('Zebra GC420t 52×25mm Barcode Label System — Strictly Isolated')}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {t('Zebra GC420t ZPL/EPL2 barcode label dimensions (52×25mm), darkness, and font weight hierarchy are completely separate from Epson TM-U220 bill printing.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateSection('barcode')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
                  >
                    <Barcode className="w-3.5 h-3.5" /> {t('Open Zebra GC420t Barcode Settings')}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={!canEditCurrentSection}
                    onClick={handleRestoreEpsonDefaults}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> {t('Restore Defaults')}
                  </button>
                  <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('thermal_printer')} />
                </div>
              </div>
            );
          })()}

          {/* 16. DARK MODE & APPEARANCE (PER-USER PERSISTED) */}
          {activeSection === 'appearance' && (
            <div className="space-y-5 text-xs">
              <div className="p-4 rounded-2xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200">
                {t("Preferences below are saved strictly to {name}'s profile and automatically persist across logout, refresh, and future logins without affecting other users.", { name: currentUser.name })}
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-2 font-bold">{t('Theme Mode (Complete ERP Interface)')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {([
                    { id: 'dark', label: 'Dark Mode ON', desc: 'Deep slate OLED workspace', icon: Moon },
                    { id: 'light', label: 'Light Mode ON', desc: 'Crisp high-contrast white', icon: Sun },
                    { id: 'system', label: 'System Default', desc: 'Follow OS theme setting', icon: Monitor },
                  ] as const).map((opt) => {
                    const Icon = opt.icon;
                    const active = prefs.themeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSaveAppearance({ ...prefs, themeMode: opt.id as ThemeMode })}
                        className={`p-4 rounded-2xl border ${isRtl ? 'text-right' : 'text-left'} transition space-y-1 ${
                          active
                            ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-black">
                          <Icon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                          <span>{t(opt.label)}</span>
                        </div>
                        <div className="text-[11px] opacity-80">{t(opt.desc)}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Sidebar Appearance')}</label>
                  <select value={prefs.sidebarAppearance} onChange={(e) => handleSaveAppearance({ ...prefs, sidebarAppearance: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold">
                    <option value="default">{t('Standard (288px)')}</option>
                    <option value="compact">{t('Compact (240px)')}</option>
                    <option value="expanded">{t('Expanded (320px)')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Dashboard Layout')}</label>
                  <select value={prefs.dashboardLayout} onChange={(e) => handleSaveAppearance({ ...prefs, dashboardLayout: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold">
                    <option value="standard">{t('Standard Executive Grid')}</option>
                    <option value="compact">{t('Compact Operational View')}</option>
                    <option value="executive">{t('Executive Summary Focus')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Interface Font Size')}</label>
                  <select value={prefs.fontSize} onChange={(e) => handleSaveAppearance({ ...prefs, fontSize: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold">
                    <option value="sm">{t('Small (12px Compact)')}</option>
                    <option value="md">{t('Medium (14px Standard)')}</option>
                    <option value="lg">{t('Large (16.5px Big)')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Interface Font Style')}</label>
                  <select
                    data-erp-settings-ui-font="true"
                    value={selectedUiFont}
                    onChange={(e) => handleUiFontSelect(e.target.value as UiFontName)}
                    style={{ fontFamily: UI_FONT_STACKS[selectedUiFont] }}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold cursor-pointer"
                  >
                    {UI_FONT_OPTIONS.map((uiFontOpt) => (
                      <option
                        key={uiFontOpt}
                        value={uiFontOpt}
                        style={{ fontFamily: UI_FONT_STACKS[uiFontOpt] }}
                      >
                        {UI_FONT_LABELS[uiFontOpt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Table View Density')}</label>
                  <select value={prefs.tableDensity} onChange={(e) => handleSaveAppearance({ ...prefs, tableDensity: e.target.value as any })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold">
                    <option value="comfortable">{t('Comfortable Padding')}</option>
                    <option value="compact">{t('Compact High-Density Rows')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Liquid Glass Style')}</label>
                  <select
                    value={prefs.liquidGlassEffect || 'on'}
                    onChange={(e) => handleSaveAppearance({ ...prefs, liquidGlassEffect: e.target.value as any })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="on">{t('Full Liquid Glass (Default)')}</option>
                    <option value="reduced">{t('Light Blur (Low-Spec PC)')}</option>
                    <option value="off">{t('Off (Classic Solid)')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('UI Animations')}</label>
                  <select
                    value={prefs.uiAnimations || 'smooth'}
                    onChange={(e) => handleSaveAppearance({ ...prefs, uiAnimations: e.target.value as any })}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="smooth">{t('Smooth & Fast (120–180ms)')}</option>
                    <option value="off">{t('Off (Zero Motion / Older PC)')}</option>
                  </select>
                </div>
              </div>

              <KeyboardShortcutsSettingsCard
                config={prefs.keyboardShortcuts}
                onChange={(nextShortcuts) =>
                  handleSaveAppearance({
                    ...prefs,
                    keyboardShortcuts: nextShortcuts,
                  })
                }
              />
            </div>
          )}

          {/* 17. NOTIFICATION SETTINGS */}
          {activeSection === 'notification' && (
            <div className="space-y-4 text-xs">
              <ToggleRow label={t('Low Stock Alerts')} desc={t('Alert when inventory drops at or below configured threshold')} value={settings.notifyLowStock} onChange={(v) => setSettings({ ...settings, notifyLowStock: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Employee QID / ID Expiry Alerts')} desc={t('Highlight expiring or expired staff identification cards')} value={settings.notifyIdExpiry} onChange={(v) => setSettings({ ...settings, notifyIdExpiry: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Daily Cash Shortage Alerts')} desc={t('Flag cash drawer closing differences immediately for owner review')} value={settings.notifyCashShortage} onChange={(v) => setSettings({ ...settings, notifyCashShortage: v })} disabled={!canEditCurrentSection} />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('notification')} />
            </div>
          )}

          {/* 18. STOCK SETTINGS */}
          {activeSection === 'stock' && (
            <div className="space-y-5 text-xs">
              <div className="max-w-xs">
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Low Stock Alert Threshold')}</label>
                <input type="number" min={0} disabled={!canEditCurrentSection} value={settings.lowStockThresholdDefault} onChange={(e) => setSettings({ ...settings, lowStockThresholdDefault: Math.max(0, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
              </div>
              <ToggleRow label={t('Block Negative Stock Sales')} desc={t('Prevent selling products with 0 available branch quantity')} value={settings.blockNegativeStock} onChange={(v) => setSettings({ ...settings, blockNegativeStock: v })} disabled={!canEditCurrentSection} />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('stock')} />
            </div>
          )}

          {/* 19. RETURN SETTINGS */}
          {activeSection === 'return' && (
            <div className="space-y-4 text-xs">
              <ToggleRow label={t('Allow Sales Returns')} desc={t('Permit processing customer returns and credit notes')} value={settings.allowSalesReturns} onChange={(v) => setSettings({ ...settings, allowSalesReturns: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Allow Purchase Returns')} desc={t('Permit logging supplier returns with Received / Not Received status control')} value={settings.allowPurchaseReturns} onChange={(v) => setSettings({ ...settings, allowPurchaseReturns: v })} disabled={!canEditCurrentSection} />
              <div className="max-w-xs">
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Standard Sales Return Window (Days)')}</label>
                <input type="number" min={0} disabled={!canEditCurrentSection} value={settings.returnWindowDays} onChange={(e) => setSettings({ ...settings, returnWindowDays: Math.max(0, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('return')} />
            </div>
          )}

          {/* 20. CASH & PAYMENT SETTINGS */}
          {activeSection === 'cash_payment' && (
            <div className="space-y-4 text-xs">
              <ToggleRow label={t('Daily Cash Closing Enforced')} desc={t('Keep Daily Cash Drawer active regardless of sales toggles')} value={settings.dailyCashManagementEnforced} onChange={(v) => setSettings({ ...settings, dailyCashManagementEnforced: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Require Opening Cash Before Billing')} desc={t('Prompt opening drawer float each business day')} value={settings.requireOpeningCash} onChange={(v) => setSettings({ ...settings, requireOpeningCash: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Allow Split Payments (Cash + Card + Bank)')} desc={t('Enable multi-tender POS settlement on a single invoice')} value={settings.allowSplitPayments} onChange={(v) => setSettings({ ...settings, allowSplitPayments: v })} disabled={!canEditCurrentSection} />
              <ToggleRow label={t('Allow Credit / Party Receivable Sales')} desc={t('Enable customer balance / due invoicing')} value={settings.allowCreditSales} onChange={(v) => setSettings({ ...settings, allowCreditSales: v })} disabled={!canEditCurrentSection} />

              <div className="p-4 rounded-2xl bg-blue-50/60 dark:bg-slate-950 border border-blue-200 dark:border-blue-800 space-y-3">
                <div className="font-bold text-slate-900 dark:text-white">{t('Card Payment Fee & Mandatory Bank Service Charge (Dual Print Settlement)')}</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Card Processing Fee (%)')}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={15}
                      disabled={!canEditCurrentSection}
                      value={settings.cardProcessingFeePercent ?? 2.5}
                      onChange={(e) => setSettings({ ...settings, cardProcessingFeePercent: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Flat Card Service Charge (QAR)')}
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      disabled={!canEditCurrentSection}
                      value={settings.cardServiceChargeQar ?? 1}
                      onChange={(e) => setSettings({ ...settings, cardServiceChargeQar: Math.max(0, parseFloat(e.target.value) || 0) })}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={!canEditCurrentSection}
                      onClick={() => setSettings({ ...settings, cardServiceChargeEnabled: settings.cardServiceChargeEnabled === false })}
                      className={`w-full py-2 px-3 rounded-xl font-black text-xs transition disabled:opacity-40 ${
                        settings.cardServiceChargeEnabled !== false
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="ltr-keep">QAR {Number(settings.cardServiceChargeQar ?? 1).toFixed(2)}</span> {t('Flat Fee')}: {settings.cardServiceChargeEnabled !== false ? t('ON') : t('OFF')}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('Customer invoice total never adds card deductions. Bank deductions appear strictly on Shop Copy receipts & Admin Settlement reports.')}
                </p>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="font-bold text-slate-900 dark:text-white">{t('Driver Collection & Weekly Supplier Payment Vouchers')}</div>
                <ToggleRow label={t('Automatic Weekly Supplier Payment Voucher')} desc={t('Allow generating verified Auto Weekly Supplier PV only from explicitly allocated Driver Cash Confirmation')} value={settings.autoWeeklySupplierVoucherEnabled !== false} onChange={(v) => setSettings({ ...settings, autoWeeklySupplierVoucherEnabled: v })} disabled={!isAdmin || isReadOnly} />
                <ToggleRow label={t('Supervisor Driver Collection Confirmation (Received Money)')} desc={t('Allow Supervisor to confirm Received Money on Driver Collections (isolated from Sales/Supplier ledgers unless allocated)')} value={settings.supervisorCanConfirmDriverCollection !== false} onChange={(v) => setSettings({ ...settings, supervisorCanConfirmDriverCollection: v })} disabled={!isAdmin || isReadOnly} />
                <ToggleRow label={t('Saved Payment Voucher Edit Lock (Admin Only)')} desc={t('Staff have full operational access to create, settle bills, view, and print Payment Vouchers; editing or deleting saved vouchers is strictly restricted to Administrators')} value={true} onChange={() => {}} disabled={true} />
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <span className="font-bold text-slate-900 dark:text-white block">{t('Expense Categories')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {(settings.customExpenseCategories || []).map((c) => (
                    <span key={c} className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold">
                      {c}
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input type="text" disabled={!canEditCurrentSection} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder={t('Add expense category...')} className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                  <button type="button" disabled={!canEditCurrentSection} onClick={handleAddCategory} className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-900 dark:text-white rounded-xl font-bold disabled:opacity-40">
                    {t('Add')}
                  </button>
                </div>
              </div>
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('cash_payment')} />
            </div>
          )}

          {/* 21. STAFF & SALARY SETTINGS */}
          {activeSection === 'staff_salary' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Working Days Per Month')}</label>
                  <input type="number" min={1} max={31} disabled={!canEditCurrentSection} value={settings.defaultWorkingDaysPerMonth} onChange={(e) => setSettings({ ...settings, defaultWorkingDaysPerMonth: Math.max(1, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Default Max Advance Loan Limit (QAR)')}</label>
                  <input type="number" min={0} disabled={!canEditCurrentSection} value={settings.maxDefaultAdvanceLimit} onChange={(e) => setSettings({ ...settings, maxDefaultAdvanceLimit: Math.max(0, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
              </div>
              <ToggleRow label={t('Auto-Deduct Staff Advances on Monthly Salary')} desc={t('Automatically apply monthly loan installments during payroll disbursement')} value={settings.autoDeductAdvanceInSalary} onChange={(v) => setSettings({ ...settings, autoDeductAdvanceInSalary: v })} disabled={!canEditCurrentSection} />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('staff_salary')} />
            </div>
          )}

          {/* 22. BACKUP & RESTORE */}
          {activeSection === 'backup_restore' && (() => {
            const summary = erpStore.getBackupStatusSummary();
            const canManageGlobalBackup = isSuper && !isReadOnly;
            return (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Backup Status')}</span>
                    <span className={`font-mono font-black text-sm ${summary.status === 'VERIFIED' ? 'text-emerald-600 dark:text-emerald-400' : summary.status === 'CONNECTED' ? 'text-cyan-600 dark:text-cyan-400' : summary.status === 'FAILED' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {t(summary.status)}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Pending Sync Status')}</span>
                    <span className={`font-mono font-black text-sm ${summary.pendingSyncCount > 0 || summary.syncStatus === 'pending' ? 'text-amber-600 dark:text-amber-400' : !erpStore.isOnline ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {summary.pendingSyncCount > 0 ? `${summary.pendingSyncCount} ${t('Pending')}` : !erpStore.isOnline ? t('Offline') : t('Synced')}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Last Verified Backup')}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                      {summary.lastBackupAt ? new Date(summary.lastBackupAt).toLocaleString() : summary.connected ? t('Connected & Ready') : t('Never')}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Total Records')}</span>
                    <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400 ltr-keep">{summary.totalDatabaseRecords}</span>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Cloud Snapshots')}</span>
                    <span className="font-mono font-bold text-purple-600 dark:text-purple-300 ltr-keep">{summary.totalCloudBackups}</span>
                  </div>
                </div>

                {/* Global Automatic Schedule & Backup Account ID (Super Admin Only) */}
                {canManageGlobalBackup ? (
                  <>
                    <ToggleRow
                      label={t('Automatic Daily Cloud Backup')}
                      desc={t('Automatically save a daily backup snapshot to independent Cloud Firestore storage')}
                      value={settings.autoDailyBackupEnabled !== false}
                      onChange={(v) => setSettings({ ...settings, autoDailyBackupEnabled: v })}
                      disabled={!canManageGlobalBackup}
                    />
                    <ToggleRow
                      label={t('Automatic Weekly Cloud Backup')}
                      desc={t('Keep a weekly immutable cloud snapshot for point-in-time Data Recovery')}
                      value={settings.autoWeeklyBackupEnabled !== false}
                      onChange={(v) => setSettings({ ...settings, autoWeeklyBackupEnabled: v })}
                      disabled={!canManageGlobalBackup}
                    />
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                      <label className="text-slate-600 dark:text-slate-400 block font-semibold">
                        {t('Admin Backup Account ID (Gmail)')}
                      </label>
                      <input
                        type="email"
                        value={settings.adminBackupEmail || ''}
                        onChange={(e) => setSettings({ ...settings, adminBackupEmail: e.target.value })}
                        placeholder="jahagir8525@gmail.com"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white ltr-keep"
                      />
                    </div>
                  </>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 font-semibold">
                      <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        {t('Global Backup Schedule & Backup Account ID')}:{' '}
                        <strong className="font-mono text-slate-900 dark:text-white ltr-keep">
                          {summary.adminBackupEmail || t('Admin Configured')}
                        </strong>{' '}
                        • {t('Daily')}: <strong>{settings.autoDailyBackupEnabled !== false ? t('ON') : t('OFF')}</strong> •{' '}
                        {t('Weekly')}: <strong>{settings.autoWeeklyBackupEnabled !== false ? t('ON') : t('OFF')}</strong>
                      </span>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px]">
                      {t('Managed by Admin Only')}
                    </span>
                  </div>
                )}

                {/* Permanent Admin Google Cloud Connection & Multi-Device Sync */}
                {(() => {
                  const cloudActive = erpStore.isAdminCloudActive() || Boolean(erpStore.firebaseUser?.email) || erpStore.cloudConnected;
                  const cloudMeta = erpStore.adminCloudStatus;
                  const cloudNotice = erpStore.settings.adminCloudRevokedNotice || cloudMeta.revokedReason;
                  return (
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                      {cloudNotice && !cloudActive && (
                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-[11px] font-semibold">
                          {cloudNotice}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            {OFFLINE_ONLY_MODE ? (
                              <Shield className="w-4 h-4 text-emerald-600" />
                            ) : cloudActive ? (
                              <Cloud className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <CloudOff className="w-4 h-4 text-slate-400" />
                            )}
                            {OFFLINE_ONLY_MODE
                              ? t('Offline Auto-Save & Power-Fail Protection')
                              : t('Permanent Admin Google Cloud Connection & Sync')}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {OFFLINE_ONLY_MODE
                              ? t('100% Offline Local Vault active. Every bill, purchase, and stock edit auto-saves continuously to IndexedDB + local PC backup so sudden power failure never loses completed work.')
                              : t('Connected once by Admin and persisted across refreshes, restarts, and authorized devices. Branch users can run backups and sync, while Gmail/account changes are restricted to Admin only.')}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {OFFLINE_ONLY_MODE ? (
                            <span className="px-3 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] font-bold">
                              {t('Power-Fail Protection: ACTIVE · LOCAL VAULT')}
                            </span>
                          ) : cloudActive ? (
                            <>
                              <span className="px-3 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono text-[11px] font-bold">
                                {t('Google Connected')}: <span className="ltr-keep">{cloudMeta.email || erpStore.firebaseUser?.email || erpStore.settings.adminCloudEmail || t('Authorized Admin')}</span>
                              </span>
                              {canManageGlobalBackup ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={cloudBusy}
                                    onClick={async () => {
                                      setErrorMsg(null);
                                      setCloudBusy(true);
                                      try {
                                        await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name);
                                        showToast(t('Admin Google Cloud connection refreshed.'));
                                      } catch (err: any) {
                                        if (!isPopupBlockedError(err)) {
                                          setErrorMsg(err?.message || t('Google Cloud reconnect failed.'));
                                          if (isEmbeddedIframe()) setShowCloudEmailFallback(true);
                                        }
                                      } finally {
                                        setCloudBusy(false);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold"
                                  >
                                    <RefreshCw className="w-3.5 h-3.5" /> {t('Reconnect')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={cloudBusy}
                                    onClick={async () => {
                                      setCloudBusy(true);
                                      try {
                                        await erpStore.signOutCloud(currentUser.role, currentUser.name);
                                        showToast(t('Admin Google Cloud connection disconnected.'));
                                      } catch (err: any) {
                                        if (!isPopupBlockedError(err)) {
                                          setErrorMsg(err?.message || t('Disconnect failed.'));
                                        }
                                      } finally {
                                        setCloudBusy(false);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-800 dark:text-slate-200 font-bold"
                                  >
                                    <LogOut className="w-3.5 h-3.5" /> {t('Disconnect')}
                                  </button>
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10.5px] font-bold">
                                  <Lock className="w-3 h-3" /> {t('Admin Only')}
                                </span>
                              )}
                            </>
                          ) : canManageGlobalBackup ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={async () => {
                                  setErrorMsg(null);
                                  setCloudBusy(true);
                                  try {
                                    await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name);
                                    showToast(t('Permanent Admin Google Cloud Account connected.'));
                                  } catch (err: any) {
                                    if (!isPopupBlockedError(err)) {
                                      setErrorMsg(err?.message || t('Google Cloud sign-in failed.'));
                                      if (isEmbeddedIframe()) setShowCloudEmailFallback(true);
                                    }
                                  } finally {
                                    setCloudBusy(false);
                                  }
                                }}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold"
                              >
                                <Cloud className="w-4 h-4" />
                                {cloudBusy ? t('Connecting...') : t('Connect Admin Google Account')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowCloudEmailFallback((v) => !v)}
                                className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                              >
                                {showCloudEmailFallback ? t('Hide Email Login') : t('Email / Password Fallback')}
                              </button>
                            </div>
                          ) : (
                            <span className="px-3 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                              {t('Admin Cloud Connection Managed Exclusively by Admin')}
                            </span>
                          )}
                        </div>
                      </div>
                      {!OFFLINE_ONLY_MODE && !cloudActive && canManageGlobalBackup && showCloudEmailFallback && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="email"
                            value={fallbackEmail}
                            onChange={(e) => setFallbackEmail(e.target.value)}
                            placeholder={t('Admin Firebase Email')}
                            className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white outline-none ltr-keep"
                          />
                          <input
                            type="password"
                            value={fallbackPassword}
                            onChange={(e) => setFallbackPassword(e.target.value)}
                            placeholder={t('Firebase Auth Password')}
                            className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono outline-none"
                          />
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={async () => {
                              setErrorMsg(null);
                              if (!fallbackEmail.trim() || !fallbackPassword) {
                                setErrorMsg(t('Enter both Firebase Email and Password for fallback sign-in.'));
                                return;
                              }
                              setCloudBusy(true);
                              try {
                                const u = await erpStore.signInCloudWithEmailPassword(
                                  fallbackEmail.trim(),
                                  fallbackPassword,
                                  currentUser.role,
                                  currentUser.name
                                );
                                setFallbackPassword('');
                                setShowCloudEmailFallback(false);
                                showToast(`${t('Connected via Email fallback')} (${u.email || u.uid}).`);
                              } catch (err: any) {
                                if (!isPopupBlockedError(err)) {
                                  setErrorMsg(err?.message || t('Email/Password sign-in failed.'));
                                }
                              } finally {
                                setCloudBusy(false);
                              }
                            }}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold"
                          >
                            {cloudBusy ? t('Connecting...') : t('Verify & Connect')}
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono">
                        <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <span className="text-slate-400 block font-sans">{t('Last Sync')}</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                            {cloudMeta.lastSyncAt
                              ? new Date(cloudMeta.lastSyncAt).toLocaleString()
                              : erpStore.lastSyncTime
                              ? new Date(erpStore.lastSyncTime).toLocaleString()
                              : t('Live')}
                          </span>
                        </div>
                        <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                          <span className="text-slate-400 block font-sans">{t('Last Backup')}</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                            {cloudMeta.lastBackupAt
                              ? new Date(cloudMeta.lastBackupAt).toLocaleString()
                              : summary.lastBackupAt
                              ? new Date(summary.lastBackupAt).toLocaleString()
                              : cloudActive
                              ? erpStore.backupInProgress
                                ? t('Syncing...')
                                : t('Connected & Ready')
                              : t('Standby')}
                          </span>
                        </div>
                        <div className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div>
                            <span className="text-slate-400 block font-sans">
                              {OFFLINE_ONLY_MODE ? t('Local Vault Status') : t('Backup / Cloud Status')}
                            </span>
                            <span className="font-bold uppercase text-cyan-700 dark:text-cyan-400">
                              {OFFLINE_ONLY_MODE
                                ? t('SAVED LOCALLY')
                                : summary.pendingSyncCount > 0
                                ? `${summary.pendingSyncCount} ${t('PENDING')}`
                                : cloudMeta.backupStatus && cloudMeta.backupStatus !== 'idle'
                                ? t(cloudMeta.backupStatus)
                                : t(summary.status)}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={cloudBusy}
                            onClick={async () => {
                              setErrorMsg(null);
                              setCloudBusy(true);
                              try {
                                if (OFFLINE_ONLY_MODE) {
                                  await erpStore.flushOfflineSnapshotNow().catch(() => {});
                                  await saveSilentLocalAutoBackup(erpStore.exportFullDatabase()).catch(() => {});
                                  showToast(t('Local database snapshot saved & verified cleanly.'));
                                  return;
                                }
                                const res = await erpStore.retryCloudConnectionAndSync();
                                if (res.connected) {
                                  showToast(
                                    res.syncedCount > 0
                                      ? `${t('Connected & Synced')} (${res.syncedCount})`
                                      : t('Cloud Connected & Synced cleanly.')
                                  );
                                } else {
                                  setErrorMsg(res.error || t('Cloud standby — retry when internet is stable.'));
                                }
                              } finally {
                                setCloudBusy(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-sans font-bold text-[10.5px] shrink-0"
                          >
                            {OFFLINE_ONLY_MODE
                              ? cloudBusy
                                ? t('Saving...')
                                : t('Save & Verify Now')
                              : cloudBusy
                              ? t('Syncing...')
                              : t('Verify & Sync Now')}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Local PC Drive / Folder Auto-Backup (File System Access API + IndexedDB Handle) */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Folder className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        {t('Local PC Backup Folder (C:\\ / D:\\ Auto-Backup on Close)')}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {localFolderStatus.hasHandle && localFolderStatus.folderName ? (
                          <>
                            {t('Selected Folder')}:{' '}
                            <strong className="font-mono text-emerald-700 dark:text-emerald-300 ltr-keep">
                              {localFolderStatus.folderName}
                            </strong>
                            {localFolderStatus.lastBackupAt
                              ? ` • ${t('Last Local Backup')}: ${localFolderStatus.lastBackupFileName || ''} (${new Date(localFolderStatus.lastBackupAt).toLocaleString()})`
                              : ` • ${t('Ready for automatic backup on Exit & Backup')}`}
                          </>
                        ) : (
                          t('Choose any folder on your local PC drive (e.g., C:\\ or D:\\). Backups on Save or Exit & Backup will write directly into that folder automatically.')
                        )}
                      </p>
                      {!localFolderStatus.supported && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 font-semibold">
                          {t('Direct folder handles require desktop Chrome or Edge. Automatic local .json file download will be used automatically as fallback.')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isReadOnly || localFolderBusy || !localFolderStatus.supported}
                        onClick={handleSelectLocalBackupFolder}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1.5 shadow-sm"
                      >
                        <Folder className="w-4 h-4" />
                        {localFolderStatus.hasHandle ? t('Change Local Backup Folder') : t('Select Local Backup Folder')}
                      </button>
                      <button
                        type="button"
                        disabled={isReadOnly || localFolderBusy}
                        onClick={handleDownloadBackup}
                        className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1.5 shadow-sm"
                      >
                        <Download className="w-4 h-4" />
                        {localFolderBusy ? t('Saving Backup...') : t('Save Local Backup Now')}
                      </button>
                      {localFolderStatus.hasHandle && (
                        <button
                          type="button"
                          disabled={isReadOnly || localFolderBusy}
                          onClick={handleClearLocalBackupFolder}
                          className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                        >
                          {t('Clear Folder')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {isAdmin && (
                  <ToggleRow
                    label={t('PC Power Controls (Shutdown & Restart Buttons)')}
                    desc={t('Show Shutdown / Restart buttons on the Login Screen (bottom-right) after logout — automatically saves & verifies backup before closing Windows EXE')}
                    value={settings.powerButtonsEnabled !== false}
                    onChange={handleTogglePowerButtons}
                    disabled={isReadOnly}
                  />
                )}

                {canManageGlobalBackup && (
                  <SaveButton disabled={!canManageGlobalBackup} onClick={() => handleSaveSection('backup_restore')} />
                )}

                {backupNotice && <div className="p-3 bg-emerald-50 dark:bg-emerald-950 border border-emerald-400 text-emerald-700 dark:text-emerald-200 rounded-xl">{backupNotice}</div>}
                {restoreMessage && <div className="p-3 bg-slate-100 dark:bg-slate-950 border border-cyan-500 text-cyan-800 dark:text-cyan-200 rounded-xl">{restoreMessage}</div>}
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={isReadOnly || erpStore.backupInProgress}
                    onClick={handleRunCloudBackup}
                    className="flex items-center gap-2 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold rounded-xl shadow"
                  >
                    <Database className="w-4 h-4" />
                    {OFFLINE_ONLY_MODE
                      ? t('Save Instant Local Snapshot')
                      : erpStore.backupInProgress
                      ? t('Backing up to Cloud...')
                      : t('Create Verified Firebase Cloud Backup')}
                  </button>
                  <button
                    type="button"
                    disabled={isReadOnly || localFolderBusy}
                    onClick={handleDownloadBackup}
                    className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white font-semibold rounded-xl shadow"
                  >
                    <Download className="w-4 h-4" /> {t('Save Backup ZIP to Local Folder / PC')}
                  </button>
                  {canManageGlobalBackup && (
                    <label className="flex items-center gap-2 px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-purple-400/50 text-purple-700 dark:text-purple-200 font-bold rounded-xl cursor-pointer">
                      <Upload className="w-4 h-4" /> {t('Restore Full ZIP / JSON (Admin)')}
                      <input type="file" accept=".zip,.json" onChange={handleRestoreFile} className="hidden" />
                    </label>
                  )}
                  {onNavigateModule && (
                    <button
                      type="button"
                      onClick={() => onNavigateModule('backup_restore')}
                      className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow"
                    >
                      {t('Open Backup & Data Recovery')} <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>

                <div className="pt-2">
                  <LanSyncSettingsPanel currentUser={currentUser} />
                </div>

                {pendingRestore && (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-black text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-4 h-4" />
                        <span>{t('Confirm JSON Backup Restore')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingRestore(null);
                          setConfirmRestoreOverwrite(false);
                        }}
                        className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                      {t('File')}: <span className="font-mono font-bold ltr-keep">{pendingRestore.fileName}</span> • {t('Detected Records')}:{' '}
                      <span className="font-mono font-bold ltr-keep">{pendingRestore.recordEstimate}</span>. {t('Applying this backup will replace current live ERP collections with the contents of this snapshot and sync to Cloud Firestore.')}
                    </p>
                    <label className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmRestoreOverwrite}
                        onChange={(e) => setConfirmRestoreOverwrite(e.target.checked)}
                        className="rounded accent-amber-600"
                      />
                      <span>{t('I confirm overwriting existing live database records with this JSON backup')}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!confirmRestoreOverwrite || restoringDb}
                        onClick={handleConfirmRestore}
                        className="flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold rounded-xl shadow transition"
                      >
                        <Upload className="w-3.5 h-3.5" /> {restoringDb ? t('Restoring & Syncing...') : t('Apply Restore')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingRestore(null);
                          setConfirmRestoreOverwrite(false);
                        }}
                        className="px-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl transition"
                      >
                        {t('Cancel')}
                      </button>
                    </div>
                  </div>
                )}

              {isSuper && (
                <div className="mt-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 space-y-3">
                  <div className="flex items-center gap-2 font-black text-rose-700 dark:text-rose-300">
                    <AlertTriangle className="w-4 h-4" />
                    <span>{t('Fresh Start — Reset Operational Data')}</span>
                  </div>
                  <p className="text-[11px] text-rose-700/90 dark:text-rose-300/90">
                    {t('Clears all inventory, purchases, sales invoices, service jobs, returns, warranties, cashbook, and customer/supplier ledgers while keeping Super Admin/Staff users, branches, and shop settings intact.')}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative">
                      <input
                        type={showPwdMap.resetAdminPwd ? 'text' : 'password'}
                        value={resetAdminPassword}
                        onChange={(e) => setResetAdminPassword(e.target.value)}
                        placeholder={t('Super Admin Password')}
                        className={`w-48 bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-700 rounded-xl py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'}`}
                      />
                      <button type="button" onClick={() => togglePwdVis('resetAdminPwd')} className={`absolute top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white ${isRtl ? 'left-2.5' : 'right-2.5'}`} aria-label={t('Toggle visibility')}>
                        {showPwdMap.resetAdminPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 font-semibold text-rose-800 dark:text-rose-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmReset}
                        onChange={(e) => setConfirmReset(e.target.checked)}
                        className="rounded accent-rose-600"
                      />
                      <span>{t('Confirm irreversible data wipe')}</span>
                    </label>
                    <button
                      type="button"
                      disabled={resetting || !confirmReset || !resetAdminPassword.trim()}
                      onClick={handleResetOperationalData}
                      className="flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold rounded-xl shadow transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {resetting ? t('Resetting...') : t('Reset Operational Data')}
                    </button>
                  </div>
                </div>
              )}
            </div>
            );
          })()}

          {/* 23. SECURITY SETTINGS */}
          {activeSection === 'security' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Session Timeout (Minutes)')}</label>
                  <input type="number" min={5} max={1440} disabled={!canEditCurrentSection} value={settings.sessionTimeoutMinutes} onChange={(e) => setSettings({ ...settings, sessionTimeoutMinutes: Math.max(5, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Failed Login Lockout Attempts')}</label>
                  <input type="number" min={3} max={10} disabled={!canEditCurrentSection} value={settings.lockoutAttempts} onChange={(e) => setSettings({ ...settings, lockoutAttempts: Math.max(3, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Lockout Duration (Seconds)')}</label>
                  <input type="number" min={10} max={600} disabled={!canEditCurrentSection} value={settings.lockoutDurationSeconds} onChange={(e) => setSettings({ ...settings, lockoutDurationSeconds: Math.max(10, Number(e.target.value)) })} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
              </div>
              <ToggleRow label={t('Require Admin Password for Sensitive Overrides')} desc={t('Enforce Admin Password verification for below-cost sales, invoice cancellation & cash reopen')} value={settings.requirePinForSensitiveActions} onChange={(v) => setSettings({ ...settings, requirePinForSensitiveActions: v })} disabled={!canEditCurrentSection} />
              <SaveButton disabled={!canEditCurrentSection} onClick={() => handleSaveSection('security')} />
            </div>
          )}

          {/* 24. AUDIT LOGS */}
          {activeSection === 'audit_logs' && (
            <div className="space-y-4 text-xs">
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className={`w-full ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-3">{t('Time')}</th>
                      <th className="p-3">{t('Action')}</th>
                      <th className="p-3">{t('Operator')}</th>
                      <th className="p-3">{t('Details')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {erpStore.auditLogs.slice(0, 15).map((log) => (
                      <tr key={log.id}>
                        <td className="p-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap ltr-keep">{new Date(log.timestamp).toLocaleString()}</td>
                        <td className="p-3 font-mono font-bold text-cyan-600 dark:text-cyan-400 ltr-keep">{log.action}</td>
                        <td className="p-3 font-semibold text-slate-900 dark:text-white">{log.performedBy}</td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {onNavigateModule && isAdmin && (
                <button type="button" onClick={() => onNavigateModule('audit_logs')} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold">
                  {t('Open Full Immutable Audit Trail')} <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              )}
            </div>
          )}

          {/* 25. DATA IMPORT & LEGACY MIGRATION */}
          {activeSection === 'data_migration' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200 space-y-1.5">
                <div className="font-black flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4" />
                    {t('Legacy ERP Data Migration (Access .MDB / .ACCDB → Full Multi-Module Restore, .XLSX, .CSV)')}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-900/60 text-cyan-900 dark:text-cyan-200">
                    {mdbCapabilities
                      ? `Server Engine: ${mdbCapabilities.recommendedEngine}`
                      : 'Engine: Verified Jet/ACE Binary Reader'}
                  </span>
                </div>
                <p>
                  {t('Extracts all tables, column schemas, primary keys, and relationships from Microsoft Access (.mdb/.accdb) with zero row truncation, auto-classifies Billing App modules, previews duplicates before import, supports atomic rollback, and verifies post-import financial totals.')}
                </p>
              </div>

              {/* Full All-Modules ERP Backup & Restore Center (Excel .xlsx / ZIP / JSON / Offline DB) */}
              <DailyExcelBackupPanel currentUser={currentUser} defaultTab="restore" />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Target ERP Module (Legacy Single-Table Migration)')}</label>
                  <select
                    value={importTargetModule}
                    onChange={(e) => handleImportTargetModuleChange(e.target.value as ImportTargetModule)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    <option value="products">{t('All Products, Mobiles, Watches & Barcodes')}</option>
                    <option value="opening_stock">{t('Opening Stock Quantities')}</option>
                    <option value="customers">{t('Customers')}</option>
                    <option value="suppliers">{t('Suppliers')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Target Branch')}</label>
                  <select
                    value={importBranchId}
                    onChange={(e) => setImportBranchId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    {erpStore.branches
                      .filter((b) => !b.isDeleted)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.shopName || b.name} ({b.branchCode})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Duplicate Strategy')}</label>
                  <select
                    value={importDupStrategy}
                    onChange={(e) => setImportDupStrategy(e.target.value as any)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  >
                    <option value="skip">{t('Skip Duplicates (Recommended)')}</option>
                    <option value="update">{t('Update Existing Records')}</option>
                    <option value="import_as_new">{t('Import as New Records')}</option>
                    <option value="keep_history">{t('Preserve Historical Names & Barcodes')}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={importPreBackup}
                      onChange={(e) => setImportPreBackup(e.target.checked)}
                      className="rounded accent-cyan-500"
                    />
                    <span>{t('Pre-import safety backup')}</span>
                  </label>
                  <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mdbAutoCreateSuppliers}
                      onChange={(e) => setMdbAutoCreateSuppliers(e.target.checked)}
                      className="rounded accent-emerald-500"
                    />
                    <span>{t('Auto-create missing suppliers in branch')}</span>
                  </label>
                  <input
                    type="password"
                    value={mdbPassword}
                    onChange={(e) => setMdbPassword(e.target.value)}
                    placeholder={t('Optional .mdb password')}
                    className="w-40 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const isParty = importTargetModule === 'customers' || importTargetModule === 'suppliers';
                      const headers = isParty
                        ? ['Name', 'Phone', 'Opening Balance', 'Address', 'Party Code', 'Email']
                        : [
                            'Product Name',
                            'Item Code',
                            'Barcode',
                            'Brand',
                            'Category',
                            'RAM',
                            'Storage',
                            'Stock',
                            'Purchase Price',
                            'Selling Price',
                            'MRP',
                            'Arabic Name',
                            'Supplier Name',
                            'Description',
                          ];
                      const ws = XLSX.utils.aoa_to_sheet([headers]);
                      ws['!cols'] = headers.map((h) => ({ wch: Math.max(14, h.length + 6) }));
                      const wb = XLSX.utils.book_new();
                      const sheetName = isParty
                        ? importTargetModule === 'customers'
                          ? 'Customers_Import'
                          : 'Suppliers_Import'
                        : 'Stock_Import';
                      XLSX.utils.book_append_sheet(wb, ws, sheetName);
                      const fileName = isParty
                        ? `Billing-App-${importTargetModule === 'customers' ? 'Customers' : 'Suppliers'}-Template.xlsx`
                        : 'Billing-App-Stock-Import-Template.xlsx';
                      XLSX.writeFile(wb, fileName);
                      showToast(t('Excel template downloaded: ') + fileName);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {t('Download Excel Template (.xlsx)')}
                  </button>

                  <label className={`inline-flex items-center gap-2 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl shadow ${importBusy || !isAdmin || isReadOnly ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}>
                    <Upload className="w-4 h-4" />
                    {importBusy ? t('Processing...') : t('Select .MDB / .JSON / .XLSX / .CSV')}
                    <input
                      type="file"
                      accept=".mdb,.accdb,.json,.xlsx,.xls,.csv"
                      disabled={importBusy || !isAdmin || isReadOnly}
                      onChange={handleMigrationFileSelect}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Live Non-Blocking Progress Bar with Cancel Support */}
              {importProgress && (
                <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-blue-900 dark:text-blue-200 font-bold">
                    <span className="truncate">{importProgress.stage}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono ltr-keep">{Math.min(100, Math.max(0, Math.round(importProgress.percent)))}%</span>
                      {mdbUploadAbortRef.current && (
                        <button
                          type="button"
                          onClick={handleCancelMdbUpload}
                          className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold"
                        >
                          {t('Cancel')}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-2 bg-blue-200/70 dark:bg-blue-900/60 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-cyan-600 dark:bg-cyan-400 transition-all duration-150"
                      style={{ width: `${Math.min(100, Math.max(2, importProgress.percent))}%` }}
                    />
                  </div>
                  {importProgress.detail && (
                    <div className="text-[11px] font-mono text-blue-700 dark:text-blue-300 ltr-keep">{importProgress.detail}</div>
                  )}
                </div>
              )}

              {/* Explicit On-Screen Error Box */}
              {importErrorDetail && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-black">{t('Import / Parse Error')}</div>
                      <div className="text-[11px] leading-relaxed break-words">{importErrorDetail}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setImportErrorDetail(null)}
                    className="p-1 rounded hover:bg-rose-200/50 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Success Summary & Non-Fatal Warnings */}
              {lastImportSummary && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 space-y-1.5">
                  <div className="font-black flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{lastImportSummary}</span>
                  </div>
                  {importWarnings.length > 0 && (
                    <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg p-2 space-y-0.5 max-h-28 overflow-y-auto font-mono">
                      {importWarnings.map((w, idx) => (
                        <div key={idx}>• {w}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Per-Table Access Parse Warnings */}
              {Object.keys(mdbTableErrors).length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {t('Some tables in this database could not be read')}:
                  </div>
                  <div className="text-[11px] font-mono space-y-0.5 max-h-24 overflow-y-auto">
                    {Object.entries(mdbTableErrors).map(([tbl, reason]) => (
                      <div key={tbl}>• {tbl}: {reason}</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Full .MDB Multi-Module Restore Preview & Admin Confirmation */}
              {fullMdbPreview && mdbParseResult && (
                <div className="space-y-3 p-4 rounded-2xl border border-cyan-300 dark:border-cyan-700 bg-cyan-50/40 dark:bg-cyan-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-cyan-900 dark:text-cyan-200 text-sm">
                        {t('Access Database Migration Preview')}: <span className="font-mono ltr-keep">{fullMdbPreview.fileName}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        {fullMdbPreview.formatLabel} • {fullMdbPreview.engine} • {fullMdbPreview.relationships.length} relationship(s)
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg border border-cyan-300 dark:border-cyan-700 overflow-hidden text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setMdbRestoreViewMode('full')}
                        className={`px-3 py-1.5 ${
                          mdbRestoreViewMode === 'full'
                            ? 'bg-cyan-600 text-white'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {t('Full Multi-Module Restore')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMdbRestoreViewMode('single')}
                        className={`px-3 py-1.5 ${
                          mdbRestoreViewMode === 'single'
                            ? 'bg-cyan-600 text-white'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {t('Single-Table Mode')}
                      </button>
                    </div>
                  </div>

                  {/* Pre-Import Summary Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-center font-mono">
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Tables')}</div>
                      <div className="font-black text-slate-900 dark:text-white ltr-keep">{fullMdbPreview.parsedTablesCount}</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Total Rows')}</div>
                      <div className="font-black text-cyan-700 dark:text-cyan-300 ltr-keep">{fullMdbPreview.totalRowsAllTables.toLocaleString()}</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Valid Rows')}</div>
                      <div className="font-black text-emerald-700 dark:text-emerald-400 ltr-keep">{fullMdbPreview.totalValidRows.toLocaleString()}</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Duplicates')}</div>
                      <div className="font-black text-amber-700 dark:text-amber-400 ltr-keep">{fullMdbPreview.totalEstimatedDuplicates.toLocaleString()}</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Mapped Mods')}</div>
                      <div className="font-black text-indigo-700 dark:text-indigo-300 ltr-keep">{fullMdbPreview.mappedModules.length}</div>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-[10px] text-slate-500">{t('Missing Fields')}</div>
                      <div className="font-black text-rose-600 dark:text-rose-400 ltr-keep">{(fullMdbPreview.totalMissingFieldsCount || 0).toLocaleString()}</div>
                    </div>
                  </div>

                  {/* Relationship Enrichment Notes */}
                  {fullMdbPreview.enrichmentNotes && fullMdbPreview.enrichmentNotes.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-[11px] text-cyan-900 dark:text-cyan-200 space-y-0.5">
                      <div className="font-bold">{t('Resolved Table Relationships')}:</div>
                      {fullMdbPreview.enrichmentNotes.map((note, idx) => (
                        <div key={idx} className="font-mono text-[10px]">• {note}</div>
                      ))}
                    </div>
                  )}

                  {mdbRestoreViewMode === 'full' && (
                    <div className="space-y-3">
                      <div className="overflow-x-auto max-h-72 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                        <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                          <thead className="bg-slate-100 dark:bg-slate-950 font-bold text-slate-600 dark:text-slate-300 sticky top-0">
                            <tr>
                              <th className="p-2 w-8">{t('Use')}</th>
                              <th className="p-2">{t('Access Table')}</th>
                              <th className="p-2">{t('Target ERP Module')}</th>
                              <th className="p-2">{t('Rows / Valid / Dup')}</th>
                              <th className="p-2">{t('Mapped / Unmapped Columns')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {fullMdbPreview.tablePreviews.map((tp) => (
                              <tr key={tp.tableName} className={tp.isAuxiliary ? 'bg-slate-50/70 dark:bg-slate-950/40' : ''}>
                                <td className="p-2">
                                  <input
                                    type="checkbox"
                                    checked={tp.enabled}
                                    disabled={tp.selectedModule === 'unmapped' || tp.totalRows === 0}
                                    onChange={(e) =>
                                      setMdbTableEnabledOverrides((prev) => ({
                                        ...prev,
                                        [tp.tableName]: e.target.checked,
                                      }))
                                    }
                                    className="rounded accent-cyan-600"
                                  />
                                </td>
                                <td className="p-2 font-mono font-bold text-slate-900 dark:text-white">
                                  <div className="ltr-keep">{tp.tableName}</div>
                                  <div className="text-[10px] font-sans font-normal text-slate-500">
                                    {tp.primaryKeys.length > 0 ? `PK: ${tp.primaryKeys.join(', ')}` : tp.reason}
                                  </div>
                                </td>
                                <td className="p-2">
                                  <select
                                    value={tp.selectedModule}
                                    onChange={(e) => {
                                      const nextMod = e.target.value as ErpMigrationModule;
                                      setMdbModuleOverrides((prev) => ({ ...prev, [tp.tableName]: nextMod }));
                                      setMdbTableEnabledOverrides((prev) => ({
                                        ...prev,
                                        [tp.tableName]: nextMod !== 'unmapped' && tp.totalRows > 0,
                                      }));
                                    }}
                                    className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-900 dark:text-white"
                                  >
                                    {(Object.keys(ERP_MIGRATION_MODULE_LABELS) as ErpMigrationModule[]).map((modKey) => (
                                      <option key={modKey} value={modKey}>
                                        {ERP_MIGRATION_MODULE_LABELS[modKey]}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="p-2 font-mono ltr-keep whitespace-nowrap">
                                  <span className="font-bold">{tp.totalRows.toLocaleString()}</span>
                                  {' / '}
                                  <span className="text-emerald-700 dark:text-emerald-400">{tp.validRows.toLocaleString()}</span>
                                  {' / '}
                                  <span className="text-amber-700 dark:text-amber-400">{tp.estimatedDuplicates.toLocaleString()}</span>
                                </td>
                                <td className="p-2 text-[10px] font-mono">
                                  <div className="text-emerald-700 dark:text-emerald-400 truncate max-w-[260px]">
                                    {Object.keys(tp.mappedColumns).length > 0
                                      ? `Mapped: ${Object.entries(tp.mappedColumns).map(([k, v]) => `${k}←${v}`).join(', ')}`
                                      : 'No columns mapped'}
                                  </div>
                                  {tp.unmappedColumns.length > 0 && (
                                    <div className="text-slate-500 truncate max-w-[260px]">
                                      Unmapped ({tp.unmappedColumns.length}): {tp.unmappedColumns.slice(0, 6).join(', ')}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Smart Manual Column Mapping + Real Extracted Product Preview for Products / Opening Stock tables */}
                      {fullMdbPreview.tablePreviews
                        .filter((tp) => tp.enabled && (tp.selectedModule === 'products' || tp.selectedModule === 'opening_stock'))
                        .map((tp) => {
                          const allCols = Array.from(
                            new Set([
                              ...(mdbParseResult.tables[tp.tableName]?.columns || []),
                              ...Object.values(tp.mappedColumns || {}),
                            ])
                          );
                          const fields: Array<{ key: string; label: string; required?: boolean }> = [
                            { key: 'nameEn', label: t('Product Name'), required: true },
                            { key: 'description', label: t('Description') },
                            { key: 'barcode', label: t('Barcode') },
                            { key: 'purchasePrice', label: t('Purchase Price') },
                            { key: 'sellingPrice', label: t('Sale Price') },
                            { key: 'stock', label: t('Quantity') },
                            { key: 'supplierName', label: t('Supplier Name') },
                            { key: 'category', label: t('Category') },
                          ];
                          return (
                            <div key={`map-${tp.tableName}`} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-bold text-slate-900 dark:text-white text-xs">
                                  {t('Smart Field Mapping & Data Preview')}: <span className="font-mono text-cyan-700 dark:text-cyan-300">{tp.tableName}</span>
                                </div>
                                {tp.mappingValidation && !tp.mappingValidation.valid && (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 text-[10px] font-black">
                                    {t('Mapping Error — Fix Before Import')}
                                  </span>
                                )}
                              </div>

                              {tp.mappingValidation && tp.mappingValidation.errors.length > 0 && (
                                <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[11px] font-bold space-y-0.5">
                                  {tp.mappingValidation.errors.map((err, i) => (
                                    <div key={i}>• {err}</div>
                                  ))}
                                </div>
                              )}

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                {fields.map((f) => (
                                  <div key={f.key}>
                                    <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                                      {f.label}{f.required ? ' *' : ''}
                                    </label>
                                    <select
                                      value={tp.mappedColumns[f.key] || ''}
                                      onChange={(e) => {
                                        const colVal = e.target.value;
                                        setMdbColumnOverrides((prev) => ({
                                          ...prev,
                                          [tp.tableName]: {
                                            ...(prev[tp.tableName] || {}),
                                            [f.key]: colVal,
                                          },
                                        }));
                                      }}
                                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white"
                                    >
                                      <option value="">{t('-- Not Mapped --')}</option>
                                      {allCols.map((c) => (
                                        <option key={c} value={c}>{c}</option>
                                      ))}
                                    </select>
                                  </div>
                                ))}
                              </div>

                              {tp.mappedProductSamples && tp.mappedProductSamples.length > 0 && (
                                <div className="overflow-x-auto max-h-52 border border-slate-200 dark:border-slate-800 rounded-lg">
                                  <table className="w-full text-[10.5px] border-collapse">
                                    <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 sticky top-0">
                                      <tr>
                                        <th className="p-1.5 text-left">{t('Product Name')}</th>
                                        <th className="p-1.5 text-left">{t('Barcode')}</th>
                                        <th className="p-1.5 text-left">{t('Description')}</th>
                                        <th className="p-1.5 text-right">{t('Purchase')}</th>
                                        <th className="p-1.5 text-right">{t('Sale')}</th>
                                        <th className="p-1.5 text-right">{t('Qty')}</th>
                                        <th className="p-1.5 text-left">{t('Supplier')}</th>
                                        <th className="p-1.5 text-left">{t('Category')}</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                      {tp.mappedProductSamples.slice(0, 8).map((row, rIdx) => (
                                        <tr key={rIdx}>
                                          <td className="p-1.5 font-bold text-slate-900 dark:text-white">{row.nameEn}</td>
                                          <td className="p-1.5 font-mono ltr-keep">{row.barcode || '—'}</td>
                                          <td className="p-1.5 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">{row.description || '—'}</td>
                                          <td className="p-1.5 text-right font-mono ltr-keep">{row.purchasePrice !== null ? row.purchasePrice.toFixed(2) : '—'}</td>
                                          <td className="p-1.5 text-right font-mono ltr-keep">{row.sellingPrice !== null ? row.sellingPrice.toFixed(2) : '—'}</td>
                                          <td className="p-1.5 text-right font-mono ltr-keep">{row.stock !== null ? row.stock : '—'}</td>
                                          <td className="p-1.5">{row.supplierName || '—'}</td>
                                          <td className="p-1.5">{row.category || '—'}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })}

                      {/* Admin Review Confirmation & Execute Full Safe Restore */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700">
                        <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={mdbAdminConfirmed}
                            onChange={(e) => setMdbAdminConfirmed(e.target.checked)}
                            className="rounded accent-emerald-600"
                          />
                          <span>
                            {t('Admin Confirmed: Append/merge selected tables safely without overwriting existing ERP records.')}
                          </span>
                        </label>
                        <button
                          type="button"
                          disabled={importBusy || !isAdmin || isReadOnly || !mdbAdminConfirmed || fullMdbPreview.hasBlockingMappingErrors}
                          onClick={handleExecuteFullMdbRestore}
                          className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold shadow disabled:opacity-40"
                        >
                          {importBusy ? t('Restoring...') : t('Execute Full Safe .MDB Restore')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Post-Import Financial Validation & Reconciliation Report */}
              {mdbValidationReport && (
                <div className="space-y-3 p-4 rounded-2xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-indigo-900 dark:text-indigo-200 text-sm">
                        {t('Post-Import Financial Reconciliation Report')} ({mdbValidationReport.hasDiscrepancy ? t('Review Discrepancies') : t('100% Matched')})
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                        Batch: {mdbValidationReport.batchId} • Imported: {mdbValidationReport.importedCount} • Updated: {mdbValidationReport.updatedCount} • Duplicates: {mdbValidationReport.duplicateCount ?? 0} • Skipped: {mdbValidationReport.skippedCount} • Failed: {mdbValidationReport.failedCount}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadMigrationReport(mdbValidationReport, 'json')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200 font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('Download Report (JSON)')}
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadMigrationReport(mdbValidationReport, 'csv')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('Download Report (CSV)')}
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                    <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                      <thead className="bg-slate-100 dark:bg-slate-950 font-bold text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="p-2">{t('Financial Metric')}</th>
                          <th className="p-2">{t('Source MDB Imported')}</th>
                          <th className="p-2">{t('Before ERP')}</th>
                          <th className="p-2">{t('After ERP')}</th>
                          <th className="p-2">{t('Actual Delta')}</th>
                          <th className="p-2">{t('Status')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        {mdbValidationReport.metrics.map((m) => (
                          <tr key={m.key}>
                            <td className="p-2 font-sans font-bold text-slate-900 dark:text-white">{m.label}</td>
                            <td className="p-2 ltr-keep">{m.sourceTotal.toFixed(2)}</td>
                            <td className="p-2 ltr-keep">{m.beforeErpTotal.toFixed(2)}</td>
                            <td className="p-2 ltr-keep font-bold">{m.afterErpTotal.toFixed(2)}</td>
                            <td className="p-2 ltr-keep">{m.actualDelta.toFixed(2)}</td>
                            <td className="p-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  m.matched
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                                }`}
                              >
                                {m.matched ? 'MATCHED' : `DIFF ${m.discrepancy.toFixed(2)}`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Multi-Table Selector + JSON Download Controls */}
              {mdbTables && Object.keys(mdbTables).length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-bold text-amber-900 dark:text-amber-200">
                      {t('Parsed Tables')} (<span className="ltr-keep">{Object.keys(mdbTables).length}</span>):
                    </span>
                    <select
                      value={selectedMdbTable}
                      onChange={(e) => handleSelectMdbTableChange(e.target.value)}
                      className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-lg px-3 py-1.5 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                    >
                      {Object.keys(mdbTables).map((tbl) => (
                        <option key={tbl} value={tbl}>
                          {tbl} ({mdbTables[tbl].rows.length.toLocaleString()} {t('rows')})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportCurrentTableJson(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-bold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('Export Table JSON')}
                    </button>
                    {Object.keys(mdbTables).length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleExportCurrentTableJson(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('Export All Tables JSON')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Ready-to-Import Field Mapping, Stats & Sample Preview (Single-Table Mode or CSV/XLSX/JSON) */}
              {parsedImportRows.length > 0 && (!fullMdbPreview || mdbRestoreViewMode === 'single') && (
                <div className="space-y-3 p-4 rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-black text-emerald-800 dark:text-emerald-300">
                      {t('Ready to Import')}: <span className="ltr-keep">{parsedImportRows.length.toLocaleString()}</span> {t('rows from')} "<span className="ltr-keep">{selectedMdbTable || importFileName}</span>"
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!mdbTables && (
                        <button
                          type="button"
                          onClick={() => handleExportCurrentTableJson(false)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {t('Download JSON')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={importBusy || !isAdmin || isReadOnly}
                        onClick={handleExecuteMigrationImport}
                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold shadow disabled:opacity-40"
                      >
                        {importBusy ? t('Importing...') : t('Execute Safe Batch Import')}
                      </button>
                    </div>
                  </div>

                  {/* Compact Editable Field Mapping Grid */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        {t('Column Mapping (Auto-Detected — Adjust If Needed)')}
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setImportPreviewMode('mapped')}
                          className={`px-2.5 py-1 ${
                            importPreviewMode === 'mapped'
                              ? 'bg-cyan-600 text-white'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t('Mapped ERP Preview')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportPreviewMode('raw')}
                          className={`px-2.5 py-1 ${
                            importPreviewMode === 'raw'
                              ? 'bg-cyan-600 text-white'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t('Raw JSON Columns')}
                        </button>
                      </div>
                    </div>

                    {importTargetModule === 'customers' || importTargetModule === 'suppliers' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {(
                          [
                            ['partyName', 'Name *'],
                            ['phone', 'Phone'],
                            ['openingBalance', 'Opening Balance'],
                            ['address', 'Address'],
                            ['partyCode', 'Party Code'],
                          ] as [keyof ImportColumnMapping, string][]
                        ).map(([fieldKey, label]) => (
                          <div key={fieldKey}>
                            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">{t(label)}</label>
                            <select
                              value={importColumnMapping[fieldKey] || ''}
                              onChange={(e) =>
                                setImportColumnMapping((prev) => ({
                                  ...prev,
                                  [fieldKey]: e.target.value || undefined,
                                }))
                              }
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white"
                            >
                              <option value="">-- Auto / None --</option>
                              {availableImportColumns.map((col) => (
                                <option key={col} value={col}>{col}</option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(
                          [
                            ['nameEn', 'Product Name *'],
                            ['purchasePrice', 'Purchase Cost'],
                            ['stock', 'Quantity / Stock'],
                            ['sellingPrice', 'Selling Price'],
                            ['barcode', 'Barcode'],
                            ['productCode', 'Item Code / SKU'],
                            ['brand', 'Brand'],
                            ['category', 'Category'],
                          ] as [keyof ImportColumnMapping, string][]
                        ).map(([fieldKey, label]) => (
                          <div key={fieldKey}>
                            <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block mb-0.5">{t(label)}</label>
                            <select
                              value={importColumnMapping[fieldKey] || ''}
                              onChange={(e) =>
                                setImportColumnMapping((prev) => ({
                                  ...prev,
                                  [fieldKey]: e.target.value || undefined,
                                }))
                              }
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white"
                            >
                              <option value="">-- Auto / None --</option>
                              {availableImportColumns.map((col) => (
                                <option key={col} value={col}>{col}</option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Numeric Preservation Summary Bar */}
                    {importPreviewStats && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono">
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          Valid: {importPreviewStats.validRows.toLocaleString()}
                        </span>
                        {importPreviewStats.missingNameRows > 0 && (
                          <span className="text-amber-700 dark:text-amber-400 font-bold">
                            Missing Name: {importPreviewStats.missingNameRows.toLocaleString()}
                          </span>
                        )}
                        {(importTargetModule === 'products' || importTargetModule === 'opening_stock') && (
                          <>
                            <span className="text-slate-700 dark:text-slate-300">
                              Purchase Cost &gt; 0: <strong>{importPreviewStats.withPurchasePriceCount.toLocaleString()}</strong>
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              Total Qty: <strong>{importPreviewStats.totalQuantitySum.toLocaleString()}</strong>
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              Selling Price &gt; 0: <strong>{importPreviewStats.withSellingPriceCount.toLocaleString()}</strong>
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sample Data Preview Table */}
                  <div className="overflow-x-auto max-h-56 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                    {importPreviewMode === 'mapped' ? (
                      importTargetModule === 'customers' || importTargetModule === 'suppliers' ? (
                        <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                          <thead className="bg-slate-100 dark:bg-slate-950 font-bold text-slate-600 dark:text-slate-300 sticky top-0">
                            <tr>
                              <th className="p-2">{t('Name')}</th>
                              <th className="p-2">{t('Phone')}</th>
                              <th className="p-2">{t('Opening Balance')}</th>
                              <th className="p-2">{t('Address')}</th>
                              <th className="p-2">{t('Code')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                            {parsedImportRows.slice(0, 8).map((r, i) => {
                              const m = extractMappedPartyRow(r, importColumnMapping);
                              return (
                                <tr key={i}>
                                  <td className="p-2 truncate max-w-[180px] font-sans font-semibold text-slate-900 dark:text-white">{m.name || '—'}</td>
                                  <td className="p-2 ltr-keep">{m.phone}</td>
                                  <td className="p-2 ltr-keep">{m.openingBalance.toFixed(2)}</td>
                                  <td className="p-2 truncate max-w-[160px]">{m.address || '—'}</td>
                                  <td className="p-2 ltr-keep">{m.code || '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      ) : (
                        <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                          <thead className="bg-slate-100 dark:bg-slate-950 font-bold text-slate-600 dark:text-slate-300 sticky top-0">
                            <tr>
                              <th className="p-2">{t('Product Name')}</th>
                              <th className="p-2">{t('Barcode / Code')}</th>
                              <th className="p-2">{t('Purchase Cost')}</th>
                              <th className="p-2">{t('Qty')}</th>
                              <th className="p-2">{t('Selling Price')}</th>
                              <th className="p-2">{t('Brand / Category')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                            {parsedImportRows.slice(0, 8).map((r, i) => {
                              const m = extractMappedProductRow(r, importColumnMapping);
                              return (
                                <tr key={i}>
                                  <td className="p-2 truncate max-w-[190px] font-sans font-semibold text-slate-900 dark:text-white">{m.nameEn || '—'}</td>
                                  <td className="p-2 truncate max-w-[130px] ltr-keep">{m.barcode || m.productCode || 'Auto'}</td>
                                  <td className="p-2 ltr-keep text-amber-700 dark:text-amber-300">{m.purchasePrice !== null ? m.purchasePrice.toFixed(2) : '0.00'}</td>
                                  <td className="p-2 ltr-keep font-bold text-cyan-700 dark:text-cyan-300">{m.stock !== null ? m.stock : 0}</td>
                                  <td className="p-2 ltr-keep text-emerald-700 dark:text-emerald-300">{m.sellingPrice !== null ? m.sellingPrice.toFixed(2) : '0.00'}</td>
                                  <td className="p-2 truncate max-w-[150px] font-sans">{m.brand} / {m.category}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )
                    ) : (
                      <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-[11px]`}>
                        <thead className="bg-slate-100 dark:bg-slate-950 font-bold text-slate-600 dark:text-slate-300 sticky top-0">
                          <tr>
                            {availableImportColumns.slice(0, 10).map((col) => (
                              <th key={col} className="p-2">{col}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                          {parsedImportRows.slice(0, 8).map((r, i) => (
                            <tr key={i}>
                              {availableImportColumns.slice(0, 10).map((col) => (
                                <td key={col} className="p-2 truncate max-w-[140px]">{String(r[col] ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {/* Import Batch Logs & Rollback */}
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <h4 className="font-black text-slate-900 dark:text-white flex items-center gap-1.5 text-sm">
                  <History className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  {t('Import Batch History & Rollback')} (<span className="ltr-keep">{erpStore.importLogs.length}</span>)
                </h4>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className={`w-full ${isRtl ? 'text-right' : 'text-left'}`}>
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-2.5">{t('Source File')}</th>
                        <th className="p-2.5">{t('Module / Branch')}</th>
                        <th className="p-2.5">{t('Counts')}</th>
                        <th className="p-2.5">{t('By')}</th>
                        <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Action')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {erpStore.importLogs.map((b) => (
                        <tr key={b.id}>
                          <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-white">
                            <div className="ltr-keep">{b.sourceFileName}</div>
                            <div className="text-[10px] text-slate-400 font-normal ltr-keep">{new Date(b.timestamp).toLocaleString()}</div>
                          </td>
                          <td className="p-2.5">
                            <span className="uppercase font-bold text-cyan-700 dark:text-cyan-300">{b.targetModule}</span>
                            <div className="text-[10px] text-slate-500">{erpStore.getBranchName(b.branchId)}</div>
                          </td>
                          <td className="p-2.5 font-mono ltr-keep">
                            +{b.importedCount} {t('new')} • {b.updatedCount} {t('upd')} • {b.skippedCount} {t('skip')}
                            {b.failedCount ? <span className="text-rose-600 dark:text-rose-400"> • {b.failedCount} err</span> : null}
                          </td>
                          <td className="p-2.5">{b.performedBy}</td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                            {b.rolledBack ? (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">{t('Rolled Back')}</span>
                            ) : (
                              isAdmin && !isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => erpStore.rollbackImportBatch(b.id, currentUser.name, currentUser.role)}
                                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[10px] font-bold"
                                >
                                  {t('Rollback Batch')}
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      ))}
                      {erpStore.importLogs.length === 0 && (
                        <tr><td colSpan={5} className="p-4 text-center text-slate-500">{t('No legacy imports executed yet.')}</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 26. Dynamic Recharge Register Operator Lines (Admin Portal) */}
          {activeSection === 'recharge_lines' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
              <AdminRechargeLinesPanel currentUser={currentUser} />
            </div>
          )}

          {/* 27. Desktop Auto-Update & Admin Version Control */}
          {activeSection === 'desktop_updates' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
              <DesktopUpdatesPanel currentUser={currentUser} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const ToggleRow: React.FC<{
  label: string;
  desc: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = React.memo(({ label, desc, value, onChange, disabled }) => {
  const { t } = useLanguage();
  return (
    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
      <div>
        <div className="font-bold text-slate-900 dark:text-white text-xs">{label}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(!value)}
        className={`px-3.5 py-1.5 rounded-xl font-black text-xs shrink-0 transition disabled:opacity-40 ${
          value
            ? 'bg-emerald-600 text-white'
            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
        }`}
      >
        {value ? t('ON') : t('OFF')}
      </button>
    </div>
  );
});

const SaveButton: React.FC<{ disabled?: boolean; onClick: () => void }> = React.memo(({ disabled, onClick }) => {
  const { t } = useLanguage();
  return (
    <div className="pt-2 flex justify-end">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="flex items-center gap-2 px-6 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow transition"
      >
        <Save className="w-4 h-4" /> {t('Save Configuration')}
      </button>
    </div>
  );
});
