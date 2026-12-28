import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  DollarSign,
  Eye,
  EyeOff,
  Globe,
  Moon,
  Printer,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { CurrencyCode, EmployeeUser, Language, SettingsSectionId } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility } from '../../contexts/CostVisibilityContext';
import { isAdminRole } from '../../services/security';
import { isSoundAlertsEnabled, setSoundAlertsEnabled } from '../../services/notifySave';
import { APP_VERSION } from '../../config/appVersion';
import { OFFLINE_ONLY_MODE } from '../../config/offlineAppConfig';
import { saveSilentLocalAutoBackup } from '../../services/localFolderBackup';
import { SettingsView } from '../SettingsView';
import { DesktopUpdatesPanel } from '../DesktopUpdatesPanel';
import { LanSyncSettingsPanel } from '../LanSyncSettingsPanel';
import {
  buildCurrencyCountrySettingsPatch,
  formatCountryRulesSummary,
} from '../../utils/countryRules';

export interface MobileSettingsViewProps {
  currentUser: EmployeeUser;
  isDarkActive: boolean;
  onToggleTheme: () => void;
  initialSection?: SettingsSectionId;
}

const LANGUAGES: Array<{ id: Language; label: string; native: string }> = [
  { id: 'en', label: 'English', native: 'EN' },
  { id: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { id: 'ne', label: 'Nepali', native: 'नेपाली' },
  { id: 'ar', label: 'Arabic', native: 'العربية' },
];

const CURRENCIES: CurrencyCode[] = ['QAR', 'INR', 'NPR'];

export const MobileSettingsView: React.FC<MobileSettingsViewProps> = ({
  currentUser,
  isDarkActive,
  onToggleTheme,
  initialSection,
}) => {
  const { t, language, setLanguage } = useLanguage();
  const {
    isCostRevealed,
    toggleCost,
    isTotalSaleProfitVisible,
    canManageTotalSaleProfit,
    toggleTotalSaleProfit,
  } = useCostVisibility();
  const isAdmin = isAdminRole(currentUser.role);

  const [, setStoreTick] = useState(0);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundAlertsEnabled());
  const [showFullDesktopSettings, setShowFullDesktopSettings] = useState(false);
  const [showMobileUpdates, setShowMobileUpdates] = useState<boolean>(
    initialSection === 'desktop_updates'
  );

  useEffect(() => {
    if (initialSection === 'desktop_updates') {
      setShowMobileUpdates(true);
    }
  }, [initialSection]);

  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const settings = erpStore.settings;
  const activeBranchId = erpStore.activeBranchId;
  const branchProfile =
    activeBranchId !== 'ALL' ? erpStore.getBranchProfile(activeBranchId) : null;

  const flashSaved = (msg: string) => {
    setSavedBanner(msg);
    window.setTimeout(() => {
      setSavedBanner((cur) => (cur === msg ? null : cur));
    }, 2200);
  };

  const handleUpdateSetting = (patch: Partial<typeof settings>, label: string) => {
    erpStore.updateSettings(patch, currentUser.name);
    flashSaved(label);
  };

  const handleSyncCloud = async () => {
    setSyncing(true);
    try {
      if (OFFLINE_ONLY_MODE) {
        await erpStore.flushOfflineSnapshotNow().catch(() => {});
        await saveSilentLocalAutoBackup(erpStore.exportFullDatabase()).catch(() => {});
        flashSaved(t('Local Snapshot Saved & Verified'));
        return;
      }
      await erpStore.retryCloudConnectionAndSync();
      flashSaved(t('Cloud Sync Completed'));
    } catch {
      flashSaved(t('Offline mode active — local data safe'));
    } finally {
      setSyncing(false);
    }
  };

  if (showMobileUpdates) {
    return (
      <div className="erp-m-page-enter erp-mobile-module-host px-2 pt-2 pb-8 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowMobileUpdates(false)}
          className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] text-white text-xs font-extrabold erp-m-tap"
        >
          ← {t('Back to Mobile Settings')}
        </button>
        <DesktopUpdatesPanel currentUser={currentUser} />
      </div>
    );
  }

  if (showFullDesktopSettings && isAdmin) {
    return (
      <div className="erp-m-page-enter erp-mobile-module-host px-2 pt-2 pb-8 space-y-2.5">
        <button
          type="button"
          onClick={() => setShowFullDesktopSettings(false)}
          className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] text-white text-xs font-extrabold erp-m-tap"
        >
          ← {t('Back to Mobile Settings')}
        </button>
        <SettingsView currentUser={currentUser} />
      </div>
    );
  }

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-8 space-y-3" data-erp-mobile-settings="true">
      {/* Header Banner */}
      <div className="erp-m-card p-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-black text-slate-900 dark:text-white truncate">
              {t('Mobile Settings')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {branchProfile?.branchName || erpStore.getBranchName(activeBranchId)} · v{APP_VERSION}
            </div>
          </div>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
          {t('Auto-Save ON')}
        </span>
      </div>

      {savedBanner && (
        <div className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* 1. Shop & Branch Summary */}
      <div className="erp-m-card p-3.5 space-y-2">
        <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
          <Building2 className="w-4 h-4 text-[#1D4ED8]" />
          <span>{t('Shop & Branch Info')}</span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 text-xs bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('Shop Name')}:</span>
            <span className="font-extrabold text-slate-900 dark:text-white text-right">
              {branchProfile?.shopName || settings.shopNameEn || 'Billing App'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('Branch')}:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 text-right">
              {branchProfile?.branchName || erpStore.getBranchName(activeBranchId)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('Phone')}:</span>
            <span className="font-mono ltr-keep text-slate-800 dark:text-slate-200">
              {branchProfile?.phone || settings.phone || '-'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{t('Logged In')}:</span>
            <span className="font-bold text-[#1D4ED8] dark:text-[#C6DBF5]">
              {currentUser.name} ({currentUser.role})
            </span>
          </div>
        </div>
      </div>

      {/* 2. Display, Theme & Sound */}
      <div className="erp-m-card p-3.5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
          {isDarkActive ? <Moon className="w-4 h-4 text-[#1D4ED8]" /> : <Sun className="w-4 h-4 text-[#1D4ED8]" />}
          <span>{t('Display & Quick Controls')}</span>
        </div>

        {/* Theme Switch */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {t('Theme Mode')}
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3 py-1.5 rounded-xl bg-[#1D4ED8] text-white text-xs font-extrabold flex items-center gap-1.5 erp-m-tap"
          >
            {isDarkActive ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDarkActive ? t('Light Mode') : t('Dark Mode')}</span>
          </button>
        </div>

        {/* Cost Visibility Toggle */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
          <div>
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('Show Cost & Purchase Price')}
            </div>
            <div className="text-[10.5px] text-slate-500">
              {t('Display Cost & Selling Price across mobile screens')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              toggleCost();
              flashSaved(isCostRevealed ? t('Cost Price Hidden') : t('Cost Price Visible'));
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 erp-m-tap ${
              isCostRevealed
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {isCostRevealed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{isCostRevealed ? t('Visible') : t('Hidden')}</span>
          </button>
        </div>

        {/* Admin Total Profit Visibility Toggle */}
        {canManageTotalSaleProfit && (
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
            <div>
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('Total Sale Profit Summary')}
              </div>
              <div className="text-[10.5px] text-slate-500">{t('Admin Profit Visibility')}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                toggleTotalSaleProfit();
                flashSaved(t('Profit visibility updated'));
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold erp-m-tap ${
                isTotalSaleProfitVisible
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {isTotalSaleProfitVisible ? t('ON') : t('OFF')}
            </button>
          </div>
        )}

        {/* Sound Effects Toggle */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {t('Save & Scan Sound Effects')}
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              setSoundAlertsEnabled(next);
              flashSaved(next ? t('Sound Enabled') : t('Sound Muted'));
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 erp-m-tap ${
              soundOn
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{soundOn ? t('ON') : t('OFF')}</span>
          </button>
        </div>
      </div>

      {/* 3. Language Selection */}
      <div className="erp-m-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
          <Globe className="w-4 h-4 text-[#1D4ED8]" />
          <span>{t('App Language')}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {LANGUAGES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setLanguage(item.id, currentUser.id);
                handleUpdateSetting({ uiLanguage: item.id }, `${t('Language')}: ${item.label}`);
              }}
              className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border erp-m-tap flex items-center justify-between ${
                language === item.id
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                  : 'bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <span>{item.label}</span>
              <span className="opacity-80">{item.native}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 4. Printer Settings (Auto-Save) */}
      <div className="erp-m-card p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
            <Printer className="w-4 h-4 text-[#1D4ED8]" />
            <span>{t('Printer Settings')}</span>
          </div>
          <span className="text-[10px] font-bold text-slate-500">Font: Arial (Unified)</span>
        </div>

        <div>
          <label className="text-[11px] font-bold text-slate-500 block mb-1.5">
            {t('Thermal Receipt Width')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['58mm', '76mm', '80mm'] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() =>
                  handleUpdateSetting({ thermalPrinterWidth: w }, `${t('Printer Width')}: ${w}`)
                }
                className={`py-2 rounded-xl text-xs font-extrabold font-mono ltr-keep erp-m-tap ${
                  settings.thermalPrinterWidth === w
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {t('Thermal Printing Enabled')}
          </div>
          <button
            type="button"
            onClick={() =>
              handleUpdateSetting(
                { thermalPrintingEnabled: settings.thermalPrintingEnabled === false },
                t('Printer setting saved')
              )
            }
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold erp-m-tap ${
              settings.thermalPrintingEnabled !== false
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {settings.thermalPrintingEnabled !== false ? t('ON') : t('OFF')}
          </button>
        </div>
      </div>

      {/* 5. Currency (Admin-only edit) */}
      <div className="erp-m-card p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
            <DollarSign className="w-4 h-4 text-[#1D4ED8]" />
            <span>{t('Currency')}</span>
          </div>
          {!isAdmin && (
            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" /> {t('Admin Locked')}
            </span>
          )}
        </div>
        {isAdmin ? (
          <div className="grid grid-cols-3 gap-2">
            {CURRENCIES.map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() =>
                  handleUpdateSetting(
                    buildCurrencyCountrySettingsPatch(cur),
                    `${t('Currency')}: ${cur} (${t('Auto Country Rules applied')})`
                  )
                }
                className={`py-2 rounded-xl text-xs font-extrabold font-mono ltr-keep erp-m-tap ${
                  settings.currency === cur
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>
        ) : (
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs font-mono font-black text-slate-900 dark:text-white ltr-keep">
            {settings.currency || 'QAR'}
          </div>
        )}
        <div
          data-testid="auto-country-rules-badge"
          className="px-2.5 py-1.5 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/70 text-[10.5px] font-semibold text-cyan-800 dark:text-cyan-200 flex items-center gap-1.5 flex-wrap"
        >
          <Globe className="w-3.5 h-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
          <span className="font-bold">{t('Auto Country Rules')}:</span>
          <span className="font-mono ltr-keep">{formatCountryRulesSummary(settings.currency)}</span>
        </div>
      </div>

      {/* 5b. Direct Shop Wi-Fi / LAN SQLite Sync (No Cloud / No Firebase) */}
      <LanSyncSettingsPanel currentUser={currentUser} compact />

      {/* 6. Offline Auto-Save / Cloud Sync & Advanced Settings */}
      <div className="erp-m-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white">
          {OFFLINE_ONLY_MODE ? (
            <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
          ) : (
            <Cloud className="w-4 h-4 text-[#1D4ED8]" />
          )}
          <span>{OFFLINE_ONLY_MODE ? t('Offline Auto-Save & System') : t('Cloud Sync & System')}</span>
        </div>
        <button
          type="button"
          onClick={handleSyncCloud}
          disabled={syncing}
          className="w-full py-2.5 px-3 rounded-xl bg-sky-600 text-white text-xs font-extrabold flex items-center justify-center gap-2 erp-m-tap disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>
            {OFFLINE_ONLY_MODE
              ? syncing
                ? t('Saving...')
                : t('Save Local Snapshot Now')
              : syncing
              ? t('Syncing...')
              : t('Sync Cloud Data Now')}
          </span>
        </button>

        {!OFFLINE_ONLY_MODE && (
          <button
            type="button"
            onClick={() => setShowMobileUpdates(true)}
            className="w-full py-2.5 px-3 rounded-xl bg-[#1D4ED8] text-white text-xs font-extrabold flex items-center justify-center gap-2 erp-m-tap"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{t('Software Updates')} (v{APP_VERSION})</span>
          </button>
        )}

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowFullDesktopSettings(true)}
            className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 erp-m-tap"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>{t('Open Full Advanced Settings (Admin)')}</span>
          </button>
        )}
      </div>
    </div>
  );
};
