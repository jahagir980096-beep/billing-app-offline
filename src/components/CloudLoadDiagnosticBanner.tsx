import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Upload,
  CloudOff,
  ExternalLink,
  ShieldCheck,
  X,
  CheckCircle2,
  Loader2,
  LogIn,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser } from '../types/erp';
import { useLanguage } from '../i18n/LanguageContext';
import { isAdminRole } from '../services/security';
import { OFFLINE_ONLY_MODE } from '../config/offlineAppConfig';

interface CloudLoadDiagnosticBannerProps {
  currentUser?: EmployeeUser | null;
  compact?: boolean;
  onOpenBackupRestore?: () => void;
  onConnectCloud?: () => Promise<void> | void;
}

export const CloudLoadDiagnosticBanner: React.FC<CloudLoadDiagnosticBannerProps> = ({
  currentUser,
  compact = false,
  onOpenBackupRestore,
  onConnectCloud,
}) => {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [quotaExpanded, setQuotaExpanded] = useState(false);
  const [quotaDismissed, setQuotaDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('my_erp_quota_notice_dismissed_v1') === '1';
    } catch {
      return false;
    }
  });

  if (OFFLINE_ONLY_MODE && !statusMessage && !restoreError) {
    return null;
  }

  const diag = erpStore.cloudLoadDiagnostic;
  const isFreshSyncing =
    !diag &&
    erpStore.isFreshDeviceEmptyCache &&
    (erpStore.cloudHydrationState === 'connecting' || erpStore.cloudHydrationState === 'syncing');
  const isLocalRecovery = erpStore.localRecoveryMode;

  if (!diag && !isFreshSyncing && !isLocalRecovery && !statusMessage) {
    return null;
  }

  if (diag?.category === 'quota_exceeded' && quotaDismissed && !statusMessage && !restoreError) {
    return null;
  }

  const handleConnectCloud = async () => {
    if (connecting || !onConnectCloud) return;
    setConnecting(true);
    setRestoreError(null);
    setStatusMessage(null);
    try {
      await onConnectCloud();
      if (!erpStore.cloudLoadDiagnostic) {
        setStatusMessage(t('Google Cloud session connected and synced automatically.'));
      }
    } catch (err: any) {
      setRestoreError(err?.message || t('Cloud Sign-In did not complete. Please retry.'));
    } finally {
      setConnecting(false);
    }
  };

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    setRestoreError(null);
    setStatusMessage(null);
    try {
      const res = await erpStore.retryCloudConnectionAndSync();
      if (res.connected) {
        setStatusMessage(t('Cloud Firestore reconnected and synced safely.'));
      } else if (res.error) {
        setRestoreError(res.error);
      }
    } catch (err: any) {
      setRestoreError(err?.message || t('Cloud retry failed.'));
    } finally {
      setRetrying(false);
    }
  };

  const handlePickJsonRestore = () => {
    setRestoreError(null);
    setStatusMessage(null);
    fileInputRef.current?.click();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    setRestoreError(null);
    setStatusMessage(null);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = String(reader.result || '');
        const res = await erpStore.restoreLocalBackupSafely(
          text,
          currentUser?.name || 'Local Recovery',
          currentUser?.role
        );
        setStatusMessage(
          t('Loaded {count} records ({branches} branches) locally from "{file}". Cloud Firestore data was NOT modified.', {
            count: res.restoredRecords,
            branches: res.branchesRestored,
            file: file.name,
          })
        );
      } catch (err: any) {
        setRestoreError(err?.message || t('Unable to load JSON backup file.'));
      } finally {
        setRestoring(false);
      }
    };
    reader.onerror = () => {
      setRestoreError(t('Failed to read selected JSON backup file.'));
      setRestoring(false);
    };
    reader.readAsText(file);
  };

  // Subtle non-intrusive syncing indicator during first-time fresh browser load
  if (isFreshSyncing && !diag && !isLocalRecovery && !statusMessage) {
    return (
      <div className="no-print px-3.5 py-2 rounded-2xl bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 text-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-cyan-600 dark:text-cyan-400" />
          <span className="font-semibold truncate">
            {t('Initializing cloud connection & loading branches and accounts for this new session...')}
          </span>
        </div>
      </div>
    );
  }

  // Banner when operating in Safe Local Recovery Mode (after JSON load without overwriting cloud)
  if (!diag && isLocalRecovery) {
    return (
      <div className="no-print px-4 py-2.5 bg-amber-50 dark:bg-amber-950/70 border-b border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="font-semibold">
            {statusMessage ||
              t('Local JSON Backup Mode Active: Viewing restored backup locally. Existing Firestore cloud data & backups are untouched.')}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={retrying}
            onClick={handleRetry}
            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] flex items-center gap-1 transition disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
            {t('Reconnect Cloud')}
          </button>
        </div>
      </div>
    );
  }

  // Success confirmation banner after retry/restore cleared error
  if (!diag && statusMessage) {
    return (
      <div className="no-print px-4 py-2 bg-emerald-50 dark:bg-emerald-950/70 border-b border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-100 text-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="font-semibold">{statusMessage}</span>
        </div>
        <button
          type="button"
          onClick={() => setStatusMessage(null)}
          className="text-emerald-700 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-white"
          aria-label={t('Dismiss notice')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (!diag) return null;

  const isQuota = diag.category === 'quota_exceeded';
  const isOffline = diag.category === 'offline_network';
  const isAdminUser = !currentUser || isAdminRole(currentUser.role);
  const canRestoreHere = !currentUser || currentUser.role !== 'driver';

  const palette = isOffline
    ? 'bg-amber-50 dark:bg-amber-950/80 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100'
    : 'bg-rose-50 dark:bg-rose-950/80 border-rose-300 dark:border-rose-700 text-rose-950 dark:text-rose-100';

  const badgePalette = isQuota
    ? 'bg-rose-600 text-white'
    : isOffline
    ? 'bg-amber-600 text-white'
    : 'bg-rose-700 text-white';

  const categoryLabel =
    diag.category === 'quota_exceeded'
      ? t('QUOTA LIMIT')
      : diag.category === 'permission_denied'
      ? t('PERMISSION / SCOPE')
      : diag.category === 'auth_required'
      ? t('CLOUD SIGN-IN NEEDED')
      : diag.category === 'missing_branch'
      ? t('MISSING BRANCH')
      : diag.category === 'offline_network'
      ? t('OFFLINE / NETWORK')
      : t('CLOUD LOAD ERROR');

  const dismissQuotaNotice = () => {
    setQuotaDismissed(true);
    try {
      sessionStorage.setItem('my_erp_quota_notice_dismissed_v1', '1');
    } catch {}
    erpStore.clearCloudLoadDiagnostic();
  };

  if (isQuota && !quotaExpanded) {
    return (
      <div
        role="status"
        className="no-print border-b border-amber-300/80 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/60 text-amber-950 dark:text-amber-100 px-3 py-1 text-[11px] flex flex-nowrap items-center justify-between gap-2 overflow-hidden"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileSelected}
          className="hidden"
        />
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9.5px] font-bold tracking-wider shrink-0">
            {t('QUOTA LIMIT')}
          </span>
          <span className="truncate font-medium">
            {t('Local offline cache active · Cloud data safe · Sync resumes automatically after daily reset.')}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={retrying}
            onClick={handleRetry}
            className="px-2 py-0.5 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-bold flex items-center gap-1 hover:opacity-90 disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
            <span>{retrying ? t('Retrying...') : t('Retry')}</span>
          </button>
          <button
            type="button"
            onClick={() => setQuotaExpanded(true)}
            className="px-2 py-0.5 rounded border border-amber-400/80 dark:border-amber-700 text-[10px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/60"
          >
            {t('Options')}
          </button>
          <button
            type="button"
            onClick={dismissQuotaNotice}
            aria-label={t('Dismiss quota notice')}
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`no-print border ${palette} ${
        compact ? 'rounded-2xl p-3.5' : 'border-x-0 border-t-0 px-4 py-3'
      } text-xs space-y-2.5`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleFileSelected}
        className="hidden"
      />

      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {isOffline ? (
            <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          )}
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-black tracking-wider ${badgePalette}`}>
                {categoryLabel}
              </span>
              <span className="font-black text-xs">{t(diag.title)}</span>
              {diag.collection && (
                <span className="font-mono text-[10px] opacity-75">[{diag.collection}]</span>
              )}
            </div>
            <p className="text-[11.5px] leading-relaxed opacity-95">{diag.message}</p>
            <p className="text-[10.5px] font-semibold opacity-80 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                {t('Data Safety Protected: No existing Firestore records or backups were deleted or overwritten.')}
              </span>
            </p>
            {restoreError && (
              <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300">{restoreError}</p>
            )}
            {statusMessage && (
              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{statusMessage}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => erpStore.clearCloudLoadDiagnostic()}
          aria-label={t('Dismiss diagnostic notice')}
          className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 ps-6">
        <button
          type="button"
          disabled={retrying}
          onClick={handleRetry}
          className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 font-black text-[11px] flex items-center gap-1.5 transition disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? t('Retrying...') : t('Safe Retry Cloud Sync')}</span>
        </button>

        {canRestoreHere && (
          <button
            type="button"
            disabled={restoring}
            onClick={handlePickJsonRestore}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-slate-900 dark:text-white font-bold text-[11px] flex items-center gap-1.5 transition disabled:opacity-60"
          >
            {restoring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{restoring ? t('Loading JSON...') : t('Load Local JSON Backup (Safe)')}</span>
          </button>
        )}

        {onOpenBackupRestore && canRestoreHere && (
          <button
            type="button"
            onClick={onOpenBackupRestore}
            className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-slate-800 dark:text-slate-200 font-bold text-[11px] transition"
          >
            {t('Open Backup & Restore')}
          </button>
        )}

        {diag.requiresAuth && onConnectCloud && (
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnectCloud()}
            className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] flex items-center gap-1.5 transition disabled:opacity-60"
          >
            {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
            <span>{connecting ? t('Signing In...') : t('Sign In to Cloud')}</span>
          </button>
        )}

        {diag.upgradeUrl && (
          <a
            href={diag.upgradeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] inline-flex items-center gap-1.5 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{t('Upgrade Firebase Quota')}</span>
          </a>
        )}
      </div>
    </div>
  );
};
