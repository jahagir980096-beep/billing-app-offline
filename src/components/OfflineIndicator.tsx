import React, { useState, useEffect } from 'react';
import { Wifi, WifiOff, Cloud, CloudOff, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';

import { OFFLINE_ONLY_MODE } from '../config/offlineAppConfig';

const formatSafeSyncTime = (val: string | undefined, fallback: string): string => {
  if (!val) return fallback;
  const parsed = new Date(val);
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleTimeString();
  return val;
};

const formatSafeSyncDateTime = (val: string | undefined, fallback: string): string => {
  if (!val) return fallback;
  const parsed = new Date(val);
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleString();
  return val;
};

export const OfflineIndicator: React.FC = () => {
  const { t, tr } = useLanguage();
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [lastSyncTime, setLastSyncTime] = useState(erpStore.lastSyncTime);
  const [syncStatus, setSyncStatus] = useState(erpStore.syncStatus);
  const [lastSyncError, setLastSyncError] = useState(erpStore.lastSyncError);
  const [cloudDiag, setCloudDiag] = useState(erpStore.cloudLoadDiagnostic);
  const [queueCount, setQueueCount] = useState(erpStore.getPendingSyncCount());
  const [failedCount, setFailedCount] = useState(erpStore.getFailedSyncCount());
  const [lastLocalBackupAt, setLastLocalBackupAt] = useState(
    erpStore.localRecoveryStatus.lastAutoLocalBackupAt || ''
  );
  const [adminCloudActive, setAdminCloudActive] = useState(
    erpStore.isAdminCloudActive() || erpStore.cloudConnected
  );
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      erpStore.setOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
      erpStore.setOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const unsubscribe = erpStore.subscribe(() => {
      setLastSyncTime(erpStore.lastSyncTime);
      setIsOnline(erpStore.isOnline);
      setSyncStatus(erpStore.syncStatus);
      setLastSyncError(erpStore.lastSyncError);
      setCloudDiag(erpStore.cloudLoadDiagnostic);
      setQueueCount(erpStore.getPendingSyncCount());
      setFailedCount(erpStore.getFailedSyncCount());
      setLastLocalBackupAt(erpStore.localRecoveryStatus.lastAutoLocalBackupAt || '');
      setAdminCloudActive(erpStore.isAdminCloudActive() || erpStore.cloudConnected);
    });

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubscribe();
    };
  }, []);

  if (OFFLINE_ONLY_MODE) {
    return (
      <div className="flex items-center gap-1.5 text-xs">
        <div
          title={`${t('Offline Mode')} • ${t('Local Database Active')}${
            lastLocalBackupAt ? ` • Local Auto-Backup: ${formatSafeSyncDateTime(lastLocalBackupAt, '')}` : ''
          }`}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold shadow-sm bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 select-none"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400" />
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{t('Offline Mode')} · {t('Local DB')}</span>
        </div>
      </div>
    );
  }

  const handleRetrySync = async () => {
    if (retrying || !isOnline) return;
    setRetrying(true);
    try {
      await erpStore.retryCloudConnectionAndSync();
    } finally {
      setRetrying(false);
    }
  };

  const isFailed = syncStatus === 'failed' || syncStatus === 'error' || Boolean(cloudDiag);
  const isSyncing = syncStatus === 'syncing' || retrying;
  const isPending = (syncStatus === 'pending' || queueCount > 0) && !isSyncing;

  const failedShortLabel =
    cloudDiag?.category === 'quota_exceeded'
      ? t('Quota Limit')
      : cloudDiag?.category === 'permission_denied'
      ? t('Permission Scope')
      : cloudDiag?.category === 'auth_required'
      ? t('Cloud Auth Needed')
      : cloudDiag?.category === 'missing_branch'
      ? t('Branch Missing')
      : cloudDiag?.category === 'offline_network'
      ? t('Offline')
      : tr.offlineSync.failed;

  return (
    <div className="flex items-center gap-1.5 text-xs">
      {/* Network Connectivity & Sync Status Pill */}
      <button
        type="button"
        onClick={() => {
          if (isFailed && isOnline) {
            void handleRetrySync();
          }
        }}
        title={
          cloudDiag
            ? `${cloudDiag.title}: ${cloudDiag.message}`
            : lastSyncError
            ? `${t('Sync Error')}: ${lastSyncError}`
            : `${tr.offlineSync.lastSync}: ${formatSafeSyncTime(lastSyncTime, t('Active'))}${
                lastLocalBackupAt ? ` • Local Auto-Backup: ${formatSafeSyncTime(lastLocalBackupAt, '')}` : ''
              }`
        }
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold transition shadow-sm ${
          !isOnline
            ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-600/70 text-amber-800 dark:text-amber-300 cursor-default'
            : isFailed
            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/70 cursor-pointer'
            : isSyncing
            ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-300 dark:border-cyan-700 text-cyan-700 dark:text-cyan-300 cursor-default'
            : isPending
            ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-600/70 text-amber-800 dark:text-amber-300 cursor-default'
            : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/60 text-emerald-700 dark:text-emerald-300 cursor-default'
        }`}
      >
        {!isOnline ? (
          <>
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <WifiOff className="w-3.5 h-3.5" />
            <span>{t('Offline Mode')}</span>
          </>
        ) : isFailed ? (
          <>
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{failedShortLabel}</span>
          </>
        ) : isSyncing ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{t('Syncing...')}</span>
          </>
        ) : isPending ? (
          <>
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <Wifi className="w-3.5 h-3.5" />
            <span>{t('Sync Pending')}</span>
          </>
        ) : (
          <>
            <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
            <Wifi className="w-3.5 h-3.5" />
            <span>{syncStatus === 'synced' ? tr.offlineSync.synced : tr.offlineSync.online}</span>
          </>
        )}
      </button>

      {/* Pending Offline Queue + Retry Sync Button */}
      {queueCount > 0 && (
        <button
          type="button"
          disabled={!isOnline || isSyncing}
          onClick={handleRetrySync}
          title={
            isOnline
              ? t('{count} offline records waiting. Click to sync now.', { count: queueCount })
              : t('{count} offline records queued locally in IndexedDB until internet returns.', { count: queueCount })
          }
          className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-100 dark:bg-amber-950/80 hover:bg-amber-200 dark:hover:bg-amber-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-bold disabled:opacity-60 transition"
        >
          <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>
            {queueCount} {t('Pending')}{isOnline ? ` · ${t('Sync Now')}` : ''}
          </span>
        </button>
      )}

      {/* Quarantined / Permission-Denied Sync Items Compact Indicator (Non-Intrusive) */}
      {failedCount > 0 && (
        <span
          title={t('{count} sync item(s) quarantined due to permission error. Open Backup & Recovery to Retry or Discard.', { count: failedCount })}
          className="flex items-center gap-1 px-2 py-1 rounded-xl bg-rose-100 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-[11px] font-bold"
        >
          <AlertCircle className="w-3 h-3" />
          <span className="ltr-keep">{failedCount} {t('Failed')}</span>
        </span>
      )}

      {/* Permanent Admin Cloud Connection Status */}
      {adminCloudActive ? (
        <div
          title={`${t('Admin Google Cloud Connected')} (${erpStore.adminCloudStatus.email || erpStore.firebaseUser?.email || t('Authorized Admin')}) • ${tr.offlineSync.lastSync}: ${formatSafeSyncDateTime(lastSyncTime, t('Live'))}`}
          className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-semibold bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-300"
        >
          <Cloud className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
          <span>{t('Cloud Active')}</span>
        </div>
      ) : (
        <button
          type="button"
          disabled={!isOnline || isSyncing}
          onClick={handleRetrySync}
          title={
            isOnline
              ? t('Click to verify & activate Cloud Sync connection')
              : t('Cloud Sync Standby (Local + IndexedDB Offline Storage Active)')
          }
          className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-semibold bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-60 transition"
        >
          <CloudOff className="w-3.5 h-3.5 text-amber-500" />
          <span>{isSyncing ? t('Connecting...') : isOnline ? `${t('Cloud Standby')} · ${t('Retry')}` : t('Cloud Standby')}</span>
        </button>
      )}
    </div>
  );
};

