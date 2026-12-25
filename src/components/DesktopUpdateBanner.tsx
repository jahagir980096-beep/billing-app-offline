import React, { useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import {
  checkForAppUpdates,
  dismissUpdateBanner,
  installAppUpdateAndRestart,
  performOneClickDirectUpdate,
  resolveUpdateVersionSummary,
  useDesktopUpdater,
} from '../services/appUpdateService';
import { useLanguage } from '../i18n/LanguageContext';

interface DesktopUpdateBannerProps {
  currentUser: EmployeeUser;
  onOpenUpdates: () => void;
}

/**
 * Non-intrusive, top notification banner for MY SHOP ERP Auto-Update System.
 * Renders NOTHING when no update is pending, so POS viewports remain untouched.
 */
export const DesktopUpdateBanner: React.FC<DesktopUpdateBannerProps> = ({
  currentUser,
  onOpenUpdates,
}) => {
  const { t } = useLanguage();
  const updater = useDesktopUpdater();

  // Single lightweight startup check (1 Firestore doc read, cached 30 min)
  useEffect(() => {
    if (!currentUser?.id) return;
    const timer = setTimeout(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void checkForAppUpdates({ silent: true });
      }
    }, 6000);
    return () => clearTimeout(timer);
  }, [currentUser?.id]);

  // Listen to native Electron menu -> Help -> Check for Updates...
  useEffect(() => {
    const unsubscribe = window.myErpDesktop?.updater?.onOpenUpdatesPanel?.(() => {
      onOpenUpdates();
    });
    return () => {
      unsubscribe?.();
    };
  }, [onOpenUpdates]);

  const versionSummary = resolveUpdateVersionSummary(updater);
  const targetVersion = versionSummary.newerAvailableVersion;

  const shouldShow =
    updater.phase === 'downloading' ||
    updater.phase === 'downloaded' ||
    updater.phase === 'installing' ||
    (updater.phase === 'available' &&
      versionSummary.hasNewerVersion &&
      Boolean(targetVersion) &&
      updater.bannerDismissedVersion !== targetVersion) ||
    (updater.phase === 'error' && Boolean(updater.errorMessage));

  if (!shouldShow) {
    return null;
  }

  const releaseNotesSnippet = (
    updater.latestRelease?.releaseNotes ||
    updater.desktopStatus?.releaseNotes ||
    ''
  )
    .split('\n')[0]
    ?.trim()
    .slice(0, 140);

  const isMandatory = Boolean(updater.latestRelease?.mandatory);

  if (updater.phase === 'error') {
    return (
      <div className="no-print bg-rose-50/95 dark:bg-rose-950/90 backdrop-blur-md border-b border-rose-300 dark:border-rose-700/60 px-4 py-2 text-xs text-rose-900 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span className="font-bold">{t('Update Failed — Current Version Active')}:</span>
          <span className="truncate">{updater.errorMessage}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void checkForAppUpdates({ force: true })}
            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" /> {t('Retry')}
          </button>
          <button
            type="button"
            onClick={onOpenUpdates}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-bold text-[11px]"
          >
            {t('Details')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print bg-gradient-to-r from-[#4A102D] via-[#7D1747] to-[#5E1236] text-white px-4 py-2 text-xs shadow-sm border-b border-[#E9B7C8]/25">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {updater.phase === 'downloading' || updater.phase === 'installing' ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#F8E9EF]" />
          ) : updater.phase === 'downloaded' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0 text-amber-300" />
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-bold">
              {updater.phase === 'downloading' && (
                <span>
                  {t('Downloading MY ERP SHOP')} v{targetVersion} ({updater.progressPercent.toFixed(0)}%)
                </span>
              )}
              {updater.phase === 'downloaded' && (
                <span>
                  {t('Update Ready to Install')}: v{targetVersion} — {t('All Firestore & Local Data Safe')}
                </span>
              )}
              {updater.phase === 'installing' && (
                <span>{t('Installing verified update and restarting MY ERP SHOP...')}</span>
              )}
              {updater.phase === 'available' && (
                <span>
                  {t('New Software Update Available')}: v{targetVersion} ({t('Current')}: v{updater.currentVersion})
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-semibold">
                <ShieldCheck className="w-3 h-3 text-emerald-300" />
                {updater.verificationStatus === 'verified-sha512'
                  ? t('SHA-512 Verified')
                  : updater.verificationStatus === 'verified-sha256'
                    ? t('SHA-256 Verified')
                    : t('Verified HTTPS')}
              </span>
            </div>

            {updater.phase === 'downloading' ? (
              <div className="w-56 max-w-full h-1.5 bg-white/25 rounded-full overflow-hidden mt-1">
                <div
                  className="h-full bg-emerald-300 transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, updater.progressPercent))}%` }}
                />
              </div>
            ) : updater.infoMessage ? (
              <p className="text-[11px] text-amber-200 truncate">{updater.infoMessage}</p>
            ) : releaseNotesSnippet ? (
              <p className="text-[11px] text-[#F8E9EF]/90 truncate">{releaseNotesSnippet}</p>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {updater.phase === 'available' && (
            <button
              type="button"
              onClick={() => void performOneClickDirectUpdate()}
              className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-[11px] flex items-center gap-1.5 shadow-sm transition"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Update & Restart')}
            </button>
          )}

          {updater.phase === 'downloaded' && (
            <button
              type="button"
              onClick={() => void installAppUpdateAndRestart()}
              className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-black text-[11px] flex items-center gap-1.5 shadow-sm transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('Install & Restart')}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenUpdates}
            className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-[11px] transition"
          >
            {t('Release Notes')}
          </button>

          {updater.phase === 'available' && !isMandatory && targetVersion && (
            <button
              type="button"
              onClick={() => dismissUpdateBanner(targetVersion)}
              title={t('Dismiss notification')}
              className="p-1 rounded-lg hover:bg-white/15 text-[#F8E9EF] hover:text-white transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
