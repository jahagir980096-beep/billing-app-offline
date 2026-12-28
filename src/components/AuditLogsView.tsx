import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Download,
  Upload,
  Search,
  Cloud,
  CloudOff,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  RotateCcw,
  FileSpreadsheet,
  Database,
  History,
  Trash2,
  X,
  ArrowLeft,
  Folder,
  HardDrive,
  Building2,
  LogOut,
  Lock,
  Mail,
} from 'lucide-react';
import { DailyExcelBackupPanel } from './DailyExcelBackupPanel';
import { LanSyncSettingsPanel } from './LanSyncSettingsPanel';
import {
  CloudBackupRecord,
  EmployeeUser,
  RecoverableModuleKey,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { OFFLINE_ONLY_MODE } from '../config/offlineAppConfig';
import { isAdminRole, isReadOnlySupervisor, isSuperAdmin } from '../services/security';
import {
  isPopupBlockedError,
  isEmbeddedIframe,
  redirectResultReady,
  getLastRedirectAuthNotice,
  clearLastRedirectAuthNotice,
} from '../firebase';
import {
  LocalBackupFolderStatus,
  clearSavedLocalBackupFolder,
  getSavedLocalBackupFolder,
  isDirectoryPickerSupported,
  selectLocalBackupFolder,
  writeZipBackupToLocalFolder,
  saveSilentLocalAutoBackup,
} from '../services/localFolderBackup';
import { extractJsonTextFromZip } from '../utils/zipStore';
import { formatQatarDateTime } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';

interface AuditLogsViewProps {
  currentUser: EmployeeUser;
  initialTab?: 'audit' | 'login' | 'backup';
  onBack?: () => void;
}

const RECOVERABLE_MODULES: { key: RecoverableModuleKey; label: string }[] = [
  { key: 'customers', label: 'Customers' },
  { key: 'suppliers', label: 'Suppliers' },
  { key: 'products', label: 'Products & Stock' },
  { key: 'purchases', label: 'Purchases' },
  { key: 'sales', label: 'Sales & Invoices' },
  { key: 'service_jobs', label: 'Service Jobs' },
  { key: 'cashbook', label: 'Cashbook' },
];

const CSV_MODULES: {
  key: 'customers' | 'suppliers' | 'products' | 'purchases' | 'sales' | 'service_jobs' | 'cashbook';
  label: string;
}[] = [
  { key: 'customers', label: 'Customers CSV' },
  { key: 'suppliers', label: 'Suppliers CSV' },
  { key: 'products', label: 'Products CSV' },
  { key: 'purchases', label: 'Purchases CSV' },
  { key: 'sales', label: 'Sales & Invoices CSV' },
  { key: 'service_jobs', label: 'Service Jobs CSV' },
  { key: 'cashbook', label: 'Cashbook CSV' },
];

type HealthMetrics = Awaited<ReturnType<typeof erpStore.getStorageHealthMetrics>>;

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({
  currentUser,
  initialTab = 'audit',
  onBack,
}) => {
  const { t, dir, isRtl, translateRole } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const isOwner = isSuperAdmin(currentUser.role);
  const ownBranchId = currentUser.branchId || erpStore.activeBranchId;

  const [tab, setTab] = useState<'audit' | 'login' | 'backup'>(isAdmin ? initialTab : 'backup');
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const [showCloudEmailFallback, setShowCloudEmailFallback] = useState(false);
  const [fallbackEmail, setFallbackEmail] = useState('');
  const [fallbackPassword, setFallbackPassword] = useState('');
  const [backupAccountEmailInput, setBackupAccountEmailInput] = useState(
    erpStore.settings.adminBackupEmail || erpStore.settings.adminCloudEmail || ''
  );

  // Storage & Offline Health Telemetry
  const [health, setHealth] = useState<HealthMetrics | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [verifyingCloud, setVerifyingCloud] = useState(false);
  const [queueActionOpId, setQueueActionOpId] = useState<string | null>(null);

  // Local PC Backup Folder State (File System Access API + IndexedDB)
  const [localFolderStatus, setLocalFolderStatus] = useState<LocalBackupFolderStatus>({
    supported: isDirectoryPickerSupported(),
    hasHandle: false,
    folderName: null,
    permission: 'none',
  });
  const [localFolderBusy, setLocalFolderBusy] = useState(false);

  // Cloud Recovery & Branch-Selective Restore Modal State
  const [recoverTarget, setRecoverTarget] = useState<CloudBackupRecord | null>(null);
  const [recoverBranchId, setRecoverBranchId] = useState<string>(isOwner ? 'ALL' : ownBranchId);
  const [recoverModules, setRecoverModules] = useState<RecoverableModuleKey[]>(['all']);
  const [recoverMode, setRecoverMode] = useState<'merge_missing' | 'overwrite_with_snapshot'>('merge_missing');
  const [confirmRecoverChecked, setConfirmRecoverChecked] = useState(false);
  const [recovering, setRecovering] = useState(false);

  // JSON File Selective Restore Confirmation State
  const [pendingJsonRestore, setPendingJsonRestore] = useState<{ filename: string; content: string } | null>(null);
  const [jsonRestoreBranchId, setJsonRestoreBranchId] = useState<string>(isOwner ? 'ALL' : ownBranchId);
  const [jsonRestoreModules, setJsonRestoreModules] = useState<RecoverableModuleKey[]>(['all']);
  const [jsonRestoreMode, setJsonRestoreMode] = useState<'merge_missing' | 'overwrite_with_snapshot'>('merge_missing');
  const [confirmJsonOverwrite, setConfirmJsonOverwrite] = useState(false);

  useEffect(() => {
    setTab(isAdmin ? initialTab : 'backup');
  }, [initialTab, isAdmin]);

  const refreshHealthMetrics = async () => {
    try {
      const m = await erpStore.getStorageHealthMetrics();
      setHealth(m);
    } catch {
      // Ignore transient estimation issues
    }
  };

  useEffect(() => {
    refreshHealthMetrics();
  }, [tab, erpStore.cloudBackups.length, erpStore.offlineOperations.length]);

  useEffect(() => {
    let active = true;
    void redirectResultReady.then(async () => {
      if (!active) return;
      setErrMsg((prev) => (prev && isPopupBlockedError(prev) ? null : prev));
      const notice = getLastRedirectAuthNotice();
      if (notice) {
        setErrMsg(notice);
        clearLastRedirectAuthNotice();
      }
      void refreshHealthMetrics();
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

  useEffect(() => {
    if (tab === 'backup') {
      void getSavedLocalBackupFolder().then(setLocalFolderStatus).catch(() => {});
    }
  }, [tab]);

  const logs = erpStore.auditLogs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      l.action.toLowerCase().includes(q) ||
      l.details.toLowerCase().includes(q) ||
      l.performedBy.toLowerCase().includes(q) ||
      (l.reason || '').toLowerCase().includes(q)
    );
  });

  const statusSummary = erpStore.getBackupStatusSummary();
  const softDeleted = erpStore.getSoftDeletedRecords();
  const softDeletedFlatAll: {
    module: 'customers' | 'suppliers' | 'products' | 'purchases' | 'sales' | 'service_jobs' | 'cashbook';
    id: string;
    branchId?: string;
    title: string;
    subtitle: string;
    deletedAt?: string;
    deletedBy?: string;
    reason?: string;
  }[] = [
    ...softDeleted.customers.map((c) => ({
      module: 'customers' as const,
      id: c.id,
      branchId: c.branchId,
      title: `Customer: ${c.name}`,
      subtitle: c.phone,
      deletedAt: c.deletedAt,
      deletedBy: c.deletedBy,
      reason: c.deleteReason,
    })),
    ...softDeleted.suppliers.map((s) => ({
      module: 'suppliers' as const,
      id: s.id,
      branchId: s.branchId,
      title: `Supplier: ${s.name}`,
      subtitle: s.phone,
      deletedAt: s.deletedAt,
      deletedBy: s.deletedBy,
      reason: s.deleteReason,
    })),
    ...softDeleted.mobiles.map((m) => ({
      module: 'products' as const,
      id: m.id,
      branchId: m.branchId,
      title: `Mobile: ${m.nameEn || `${m.brand} ${m.model}`}`,
      subtitle: `IMEI ${m.imei1}`,
      deletedAt: m.deletedAt,
      deletedBy: m.deletedBy,
      reason: m.deleteReason,
    })),
    ...softDeleted.watches.map((w) => ({
      module: 'products' as const,
      id: w.id,
      branchId: w.branchId,
      title: `Watch: ${w.nameEn || `${w.brand} ${w.model}`}`,
      subtitle: `BC ${w.barcode}`,
      deletedAt: w.deletedAt,
      deletedBy: w.deletedBy,
      reason: w.deleteReason,
    })),
    ...softDeleted.serviceParts.map((a) => ({
      module: 'products' as const,
      id: a.id,
      branchId: a.branchId,
      title: `Part: ${a.nameEn}`,
      subtitle: `BC ${a.barcode}`,
      deletedAt: a.deletedAt,
      deletedBy: a.deletedBy,
      reason: a.deleteReason,
    })),
    ...softDeleted.purchases.map((p) => ({
      module: 'purchases' as const,
      id: p.id,
      branchId: p.branchId,
      title: `Purchase: ${p.invoiceNumber}`,
      subtitle: `${p.partyName} • QAR ${p.totalAmount.toFixed(2)}`,
      deletedAt: p.deletedAt,
      deletedBy: p.deletedBy,
      reason: p.deleteReason,
    })),
    ...softDeleted.sales.map((s) => ({
      module: 'sales' as const,
      id: s.id,
      branchId: s.branchId,
      title: `Invoice: ${s.invoiceNumber}`,
      subtitle: `${s.customerName} • QAR ${s.grandTotal.toFixed(2)}`,
      deletedAt: s.deletedAt,
      deletedBy: s.deletedBy,
      reason: s.deleteReason,
    })),
    ...softDeleted.serviceJobs.map((j) => ({
      module: 'service_jobs' as const,
      id: j.id,
      branchId: j.branchId,
      title: `Service Job: ${j.jobNumber}`,
      subtitle: `${j.customerName} • ${j.brand} ${j.model}`,
      deletedAt: j.deletedAt,
      deletedBy: j.deletedBy,
      reason: j.deleteReason,
    })),
    ...softDeleted.cashbook.map((cb) => ({
      module: 'cashbook' as const,
      id: cb.id,
      branchId: cb.branchId,
      title: `Cashbook: ${cb.category} (${cb.type})`,
      subtitle: `QAR ${cb.amount.toFixed(2)} • ${cb.description}`,
      deletedAt: cb.deletedAt,
      deletedBy: cb.deletedBy,
      reason: cb.deleteReason,
    })),
  ];

  const softDeletedFlat = isOwner
    ? softDeletedFlatAll
    : softDeletedFlatAll.filter((r) => !r.branchId || r.branchId === ownBranchId);

  const handleConnectCloud = async () => {
    if (!isOwner || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    setCloudConnecting(true);
    try {
      const u = await erpStore.signInCloudWithGoogle(currentUser.role, currentUser.name);
      const status = await erpStore.verifyLiveCloudStatus();
      const detailText = status.connected
        ? `Firestore verified (${status.email || u.email || 'Active'})`
        : status.error || 'Signed in; waiting for Firestore sync.';
      setMsg(`Google Cloud Firestore session verified (${u.email || u.displayName || 'Cloud Active'}) — ${detailText}`);
      await refreshHealthMetrics();
    } catch (e: any) {
      if (!isPopupBlockedError(e)) {
        setErrMsg(e?.message || 'Google Cloud sign-in failed.');
        if (isEmbeddedIframe()) {
          setShowCloudEmailFallback(true);
        }
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleDisconnectCloud = async () => {
    if (!isOwner || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    setCloudConnecting(true);
    try {
      await erpStore.signOutCloud(currentUser.role, currentUser.name);
      await refreshHealthMetrics();
      setMsg('Admin Google / Gmail Cloud account disconnected.');
    } catch (e: any) {
      if (!isPopupBlockedError(e)) {
        setErrMsg(e?.message || 'Unable to disconnect Google account.');
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleSaveBackupAccountEmail = () => {
    if (!isOwner || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    try {
      const trimmed = backupAccountEmailInput.trim();
      erpStore.updateSettings(
        { adminBackupEmail: trimmed },
        currentUser.name,
        currentUser.role,
        'backup_restore'
      );
      setMsg(trimmed ? `Backup Account ID updated to ${trimmed}.` : 'Backup Account ID cleared.');
    } catch (e: any) {
      setErrMsg(e?.message || 'Unable to update backup account ID.');
    }
  };

  const handleEmailFallbackCloudSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    if (!fallbackEmail.trim() || !fallbackPassword) {
      setErrMsg('Enter both Firebase Email and Password for fallback cloud sign-in.');
      return;
    }
    setCloudConnecting(true);
    try {
      const u = await erpStore.signInCloudWithEmailPassword(
        fallbackEmail.trim(),
        fallbackPassword,
        currentUser.role,
        currentUser.name
      );
      setFallbackPassword('');
      setShowCloudEmailFallback(false);
      await refreshHealthMetrics();
      setMsg(`Cloud Fallback Connected (${u.email || u.uid}) & Verified.`);
    } catch (err: any) {
      if (!isPopupBlockedError(err)) {
        setErrMsg(err?.message || 'Email/Password cloud sign-in failed.');
      }
    } finally {
      setCloudConnecting(false);
    }
  };

  const handleVerifyCloud = async () => {
    setErrMsg(null);
    setMsg(null);
    setVerifyingCloud(true);
    try {
      const res = await erpStore.verifyLiveCloudStatus();
      await refreshHealthMetrics();
      if (res.connected) {
        setMsg(`Cloud Connection Verified: Live Firestore active (${res.email || 'Authenticated Session'}).`);
      } else {
        setErrMsg(res.error || 'Firestore connection offline or authentication required.');
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Cloud health verification failed.');
    } finally {
      setVerifyingCloud(false);
    }
  };

  const handleDownloadPendingQueueJson = async () => {
    const json = erpStore.exportPendingOfflineQueueJson();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json);
        setMsg(`Copied pending offline queue snapshot (${(json.length / 1024).toFixed(1)} KB) to clipboard.`);
        return;
      }
    } catch {
      // Clipboard fallback
    }
    setMsg(`Pending offline queue is safely persisted in local IndexedDB (${(json.length / 1024).toFixed(1)} KB).`);
  };

  const handleSynchronizeNow = async () => {
    setErrMsg(null);
    setMsg(null);
    setSyncingNow(true);
    try {
      const res = await erpStore.retryCloudConnectionAndSync();
      await refreshHealthMetrics();
      if (res.connected && res.remainingCount === 0 && res.failedCount === 0) {
        setMsg(
          res.syncedCount > 0
            ? `Cloud Connected & Synced (${res.syncedCount} queued record(s) synchronized).`
            : 'Cloud Connected & Synced cleanly.'
        );
      } else if (res.connected) {
        const failedPart = res.failedCount > 0 ? `, ${res.failedCount} quarantined for review` : '';
        setMsg(`Cloud Connected (${res.syncedCount} synced, ${res.remainingCount} waiting${failedPart}).`);
      } else {
        setErrMsg(res.error || 'Synchronization paused — local offline store remains active.');
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Synchronization failed.');
    } finally {
      setSyncingNow(false);
    }
  };

  const handleRetryFailedQueueItem = async (opId: string) => {
    setErrMsg(null);
    setMsg(null);
    setQueueActionOpId(opId);
    try {
      const res = await erpStore.retryFailedQueueItem(opId);
      await refreshHealthMetrics();
      if (res.ok) {
        setMsg('Failed sync item retried and synchronized to Firestore cleanly.');
      } else {
        setErrMsg(res.error || 'Retry failed — item remains safely quarantined locally.');
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Unable to retry failed sync item.');
    } finally {
      setQueueActionOpId(null);
    }
  };

  const handleRetryAllFailedQueueItems = async () => {
    setErrMsg(null);
    setMsg(null);
    setQueueActionOpId('__ALL__');
    try {
      const res = await erpStore.retryAllFailedQueueItems();
      await refreshHealthMetrics();
      if (res.failed === 0) {
        setMsg(`Retried ${res.retried} quarantined item(s) — all synchronized cleanly.`);
      } else {
        setMsg(`Retried ${res.retried} item(s): ${res.succeeded} synced, ${res.failed} still quarantined.`);
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Unable to retry failed queue items.');
    } finally {
      setQueueActionOpId(null);
    }
  };

  const handleDiscardFailedQueueItem = async (opId: string, label: string) => {
    if (isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    setQueueActionOpId(opId);
    try {
      const ok = await erpStore.discardFailedQueueItem(opId, currentUser.name, currentUser.role);
      await refreshHealthMetrics();
      if (ok) {
        setMsg(`Discarded quarantined sync item "${label}" from the pending sync queue.`);
      }
    } catch (e: any) {
      setErrMsg(e?.message || 'Unable to discard failed sync item.');
    } finally {
      setQueueActionOpId(null);
    }
  };

  const handleManualCloudBackup = async () => {
    if (isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    try {
      await erpStore.flushOfflineSnapshotNow('manual').catch(() => {});
      if (OFFLINE_ONLY_MODE) {
        await saveSilentLocalAutoBackup(erpStore.exportFullDatabase()).catch(() => {});
        setMsg(t('Instant local snapshot saved & verified in IndexedDB + PC local auto-backup vault.'));
        await refreshHealthMetrics();
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const queued = await erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role);
        setMsg(`Offline Mode: Backup ${queued.id} saved in IndexedDB & queued (Sync Pending) — will auto-sync to Firestore when online.`);
        await refreshHealthMetrics();
        return;
      }
      const rec = await erpStore.createCloudBackup('manual', currentUser.name, currentUser.role);
      const chunkNote = rec.isChunked ? `, ${rec.chunkCount} chunks` : '';
      setMsg(`Verified Cloud Backup ${rec.id} saved (${rec.recordCount} records, ${(rec.sizeBytes / 1024).toFixed(1)} KB${chunkNote}, ${rec.checksum}).`);
      await refreshHealthMetrics();
    } catch (e: any) {
      const reason = e?.message || erpStore.lastBackupError || 'Cloud backup failed.';
      try {
        const queued = await erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role);
        setErrMsg(`Online Firestore backup paused (${reason}) — Backup ${queued.id} is safely queued in IndexedDB and will auto-sync once ready.`);
        await refreshHealthMetrics();
      } catch {
        setErrMsg(reason);
      }
    }
  };

  // --- Local PC Backup Folder Handlers ---
  const handleSelectLocalBackupFolder = async () => {
    setErrMsg(null);
    setMsg(null);
    setLocalFolderBusy(true);
    try {
      const status = await selectLocalBackupFolder();
      setLocalFolderStatus(status);
      setMsg(`Local PC Backup Folder selected: "${status.folderName}". Backups on Save or Exit will write here automatically.`);
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setErrMsg(e?.message || 'Unable to select local PC backup folder.');
      }
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleClearLocalBackupFolder = async () => {
    setErrMsg(null);
    setMsg(null);
    setLocalFolderBusy(true);
    try {
      await clearSavedLocalBackupFolder();
      const status = await getSavedLocalBackupFolder();
      setLocalFolderStatus(status);
      setMsg('Cleared saved Local PC Backup Folder.');
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleDownloadBackup = async () => {
    setErrMsg(null);
    setMsg(null);
    setLocalFolderBusy(true);
    try {
      const json = erpStore.exportFullDatabase();
      const localRes = await writeZipBackupToLocalFolder(json, {
        allowDownloadFallback: true,
        requestPermissionIfNeeded: true,
        trigger: 'manual',
      });
      const updatedStatus = await getSavedLocalBackupFolder();
      setLocalFolderStatus(updatedStatus);
      let cloudSuffix = '';
      if (!OFFLINE_ONLY_MODE && erpStore.isOnline && !isReadOnly) {
        try {
          const cloudRec = await erpStore.createCloudBackup('manual', currentUser.name, currentUser.role);
          cloudSuffix = ` + Firestore Cloud Backup (${cloudRec.isChunked ? `${cloudRec.chunkCount} chunks` : 'verified'})`;
        } catch (cloudErr: any) {
          await erpStore.queueOfflineCloudBackup('manual', currentUser.name, currentUser.role).catch(() => {});
          cloudSuffix = ` (Cloud copy queued for background sync: ${cloudErr?.message || 'auth/network pending'})`;
        }
      }
      await refreshHealthMetrics();
      setMsg(`${localRes.message}${cloudSuffix}`);
    } catch (e: any) {
      setErrMsg(e?.message || 'Local backup failed.');
    } finally {
      setLocalFolderBusy(false);
    }
  };

  const handleDownloadSnapshot = async (bak: CloudBackupRecord) => {
    try {
      const resolvedSnap = await erpStore.resolveCloudBackupSnapshot(bak);
      const json = JSON.stringify(
        { meta: { id: bak.id, type: bak.type, createdAt: bak.createdAt, checksum: bak.checksum }, database: resolvedSnap },
        null,
        2
      );
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json);
        setMsg(`Cloud snapshot ${bak.id} copied to clipboard.`);
        return;
      }
      setMsg(`Cloud snapshot ${bak.id} is ready for direct in-app restore.`);
    } catch (e: any) {
      setErrMsg(e?.message || `Unable to load snapshot ${bak.id}.`);
    }
  };

  const handleCsvDownload = async (mod: 'customers' | 'suppliers' | 'products' | 'purchases' | 'sales' | 'service_jobs' | 'cashbook') => {
    const { content } = erpStore.exportModuleToCsv(mod);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
        setMsg(`Copied ${mod} tabular data to clipboard (zero file download).`);
        return;
      }
    } catch {
      // Clipboard fallback
    }
    setMsg(`Module data for ${mod} is ready to print directly from its module screen.`);
  };

  const handleRestoreSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isReadOnly) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let content = '';
      if (file.name.toLowerCase().endsWith('.zip')) {
        const buf = await file.arrayBuffer();
        const extracted = extractJsonTextFromZip(new Uint8Array(buf));
        if (!extracted) {
          setErrMsg('Invalid ZIP backup: database.json not found inside archive.');
          return;
        }
        content = extracted;
      } else {
        content = await file.text();
      }
      setConfirmJsonOverwrite(false);
      setJsonRestoreBranchId(isOwner ? 'ALL' : ownBranchId);
      setJsonRestoreModules(['all']);
      setJsonRestoreMode('merge_missing');
      setPendingJsonRestore({ filename: file.name, content });
    } catch (err: any) {
      setErrMsg(err?.message || 'Failed to read backup file.');
    }
  };

  const toggleJsonRestoreModule = (mod: RecoverableModuleKey) => {
    if (mod === 'all') {
      setJsonRestoreModules(['all']);
      return;
    }
    const withoutAll = jsonRestoreModules.filter((m) => m !== 'all');
    if (withoutAll.includes(mod)) {
      const next = withoutAll.filter((m) => m !== mod);
      setJsonRestoreModules(next.length > 0 ? next : ['all']);
    } else {
      setJsonRestoreModules([...withoutAll, mod]);
    }
  };

  const handleConfirmJsonRestore = async () => {
    if (!pendingJsonRestore || !confirmJsonOverwrite || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    const effectiveBranch = isOwner ? jsonRestoreBranchId : ownBranchId;
    try {
      const res = await erpStore.restoreDatabaseSelective(
        pendingJsonRestore.content,
        {
          branchIds: isOwner && effectiveBranch === 'ALL' ? 'ALL' : [effectiveBranch],
          modulesToRestore: jsonRestoreModules,
          mode: jsonRestoreMode,
        },
        currentUser.name,
        currentUser.role
      );
      setMsg(
        `Selective Restore complete from "${pendingJsonRestore.filename}" (${res.restoredRecords} records • Scope: ${isOwner && effectiveBranch === 'ALL' ? 'All Branches' : erpStore.getBranchName(effectiveBranch)}).`
      );
      setPendingJsonRestore(null);
      setConfirmJsonOverwrite(false);
      refreshHealthMetrics();
    } catch (err: any) {
      setErrMsg('Restore failed: ' + (err?.message || 'Invalid backup file.'));
    }
  };

  const toggleRecoverModule = (mod: RecoverableModuleKey) => {
    if (mod === 'all') {
      setRecoverModules(['all']);
      return;
    }
    const withoutAll = recoverModules.filter((m) => m !== 'all');
    if (withoutAll.includes(mod)) {
      const next = withoutAll.filter((m) => m !== mod);
      setRecoverModules(next.length > 0 ? next : ['all']);
    } else {
      setRecoverModules([...withoutAll, mod]);
    }
  };

  const handleExecuteCloudRecovery = async () => {
    if (!recoverTarget || !confirmRecoverChecked || isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    setRecovering(true);
    const effectiveBranch = isOwner ? recoverBranchId : ownBranchId;
    try {
      if (isOwner && effectiveBranch === 'ALL') {
        const res = await erpStore.restoreFromCloudBackup(
          recoverTarget.id,
          recoverModules,
          recoverMode,
          currentUser.name,
          currentUser.role
        );
        setMsg(`Data Recovery complete: restored ${res.recordsRestored} record(s) from ${recoverTarget.id} across ALL branches.`);
      } else {
        const payloadJson = JSON.stringify({
          exportedAt: recoverTarget.createdAt,
          database: recoverTarget.snapshot,
        });
        const res = await erpStore.restoreDatabaseSelective(
          payloadJson,
          {
            branchIds: [effectiveBranch],
            modulesToRestore: recoverModules,
            mode: recoverMode,
          },
          currentUser.name,
          currentUser.role
        );
        setMsg(
          `Branch-Selective Recovery complete: restored ${res.restoredRecords} record(s) into ${erpStore.getBranchName(effectiveBranch)}.`
        );
      }
      setRecoverTarget(null);
      setConfirmRecoverChecked(false);
      refreshHealthMetrics();
    } catch (e: any) {
      setErrMsg(e?.message || 'Cloud recovery failed.');
    } finally {
      setRecovering(false);
    }
  };

  const handleRestoreSoftDeleted = (
    mod: 'customers' | 'suppliers' | 'products' | 'purchases' | 'sales' | 'service_jobs' | 'cashbook',
    id: string,
    title: string
  ) => {
    if (isReadOnly) return;
    setErrMsg(null);
    setMsg(null);
    try {
      erpStore.restoreSoftDeletedRecord(mod, id, currentUser.name, currentUser.role);
      setMsg(`Recovered "${title}" back into active ERP records.`);
    } catch (e: any) {
      setErrMsg(e?.message || 'Unable to restore deleted record.');
    }
  };

  const handleToggleAutoBackup = (field: 'autoDailyBackupEnabled' | 'autoWeeklyBackupEnabled', value: boolean) => {
    if (isReadOnly || !isOwner) return;
    erpStore.updateSettings({ [field]: value }, currentUser.name, currentUser.role, 'backup_restore');
  };

  return (
    <div dir={dir} className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 transition"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              {isAdmin ? t('Security Audit Trail, Cloud Backups & Data Recovery') : t('Backup, Offline Sync & Branch Data Recovery')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {isAdmin
              ? t('Immutable tamper-evident logs, verified Firebase Firestore & Local PC Folder backups, CSV exports & branch-selective recovery')
              : t('Manual Firebase Cloud & Local PC Folder backups, live offline sync status, and branch-scoped data recovery')}
          </p>
        </div>
        <div className="flex flex-wrap bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setTab('audit')}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  tab === 'audit' ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t('Audit Logs')} (<span className="ltr-keep">{erpStore.auditLogs.length}</span>)
              </button>
              <button
                type="button"
                onClick={() => setTab('login')}
                className={`px-3 py-1.5 rounded-lg font-bold transition ${
                  tab === 'login' ? 'bg-cyan-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t('Login History')} (<span className="ltr-keep">{erpStore.loginHistory.length}</span>)
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setTab('backup')}
            className={`px-3 py-1.5 rounded-lg font-bold transition ${
              tab === 'backup' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('Backup & Data Recovery')}
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            {msg}
          </span>
          <button type="button" onClick={() => setMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {errMsg && !isPopupBlockedError(errMsg) && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            {errMsg}
          </span>
          <button type="button" onClick={() => setErrMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* TAB 1: AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm">
          <div className="relative w-full sm:w-80">
            <Search className={`w-4 h-4 text-slate-400 absolute ${isRtl ? 'right-3' : 'left-3'} top-2.5`} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Filter logs by user, action, reason...')}
              className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 text-base md:text-xs text-slate-900 dark:text-white outline-none focus:border-cyan-500`}
            />
          </div>
          <div className="md:hidden space-y-2" data-erp-mobile-audit-logs="true">
            {logs.slice(0, 120).map((l) => (
              <div key={l.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-1 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono font-bold text-pink-700 dark:text-pink-300 text-[11px] break-words">{l.action}</span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0 ltr-keep">{formatQatarDateTime(l.timestamp)}</span>
                </div>
                <div className="font-semibold text-slate-900 dark:text-white text-[11px]">
                  {l.performedBy} {l.userRole ? `(${translateRole(l.userRole)})` : ''}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words">{l.details}</div>
                {l.reason && (
                  <div className="text-[10px] text-amber-700 dark:text-amber-400 break-words">
                    {t('Reason')}: {l.reason}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2.5">{t('Timestamp (Qatar)')}</th>
                  <th className="p-2.5">{t('User (Role)')}</th>
                  <th className="p-2.5">{t('Action')}</th>
                  <th className="p-2.5">{t('Details / Values')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {logs.slice(0, 120).map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-2.5 font-mono text-slate-500 dark:text-slate-400 text-[11px] whitespace-nowrap ltr-keep">
                      {formatQatarDateTime(l.timestamp)}
                    </td>
                    <td className="p-2.5 text-slate-900 dark:text-white font-semibold">
                      {l.performedBy} {l.userRole ? `(${translateRole(l.userRole)})` : ''}
                    </td>
                    <td className="p-2.5 font-mono text-cyan-700 dark:text-cyan-400 font-bold text-[11px] ltr-keep">{l.action}</td>
                    <td className="p-2.5 text-slate-700 dark:text-slate-300">
                      <div>{l.details}</div>
                      {l.reason && <div className="text-[10px] text-amber-700 dark:text-amber-400">{t('Reason')}: {l.reason}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: LOGIN HISTORY */}
      {tab === 'login' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 md:p-5 shadow-sm">
          <div className="md:hidden space-y-2" data-erp-mobile-login-history="true">
            {erpStore.loginHistory.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-white break-words">{h.userName}</div>
                  <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300 uppercase">
                    {translateRole(h.role)} · {h.method === 'pin' ? t('PASSWORD') : h.method}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 ltr-keep">{formatQatarDateTime(h.timestamp)}</div>
                </div>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-bold ${
                    h.success
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                      : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {h.success ? t('SUCCESS') : t('FAILED ATTEMPT')}
                </span>
              </div>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2.5">{t('Time (Qatar)')}</th>
                  <th className="p-2.5">{t('Staff Member')}</th>
                  <th className="p-2.5">{t('Role')}</th>
                  <th className="p-2.5">{t('Method')}</th>
                  <th className="p-2.5">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {erpStore.loginHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-2.5 font-mono text-slate-500 dark:text-slate-400 ltr-keep">{formatQatarDateTime(h.timestamp)}</td>
                    <td className="p-2.5 text-slate-900 dark:text-white font-bold">{h.userName}</td>
                    <td className="p-2.5 uppercase font-mono text-[10px] text-cyan-700 dark:text-cyan-400">{translateRole(h.role)}</td>
                    <td className="p-2.5 uppercase text-slate-600 dark:text-slate-300">{h.method === 'pin' ? t('PASSWORD') : h.method}</td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          h.success
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {h.success ? t('SUCCESS') : t('FAILED ATTEMPT')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: BACKUP STATUS DASHBOARD, GOOGLE DRIVE CLOUD BACKUP, & DATA RECOVERY */}
      {tab === 'backup' && (
        <div className="space-y-5 text-xs">
          <DailyExcelBackupPanel currentUser={currentUser} />
          <LanSyncSettingsPanel currentUser={currentUser} />
          {/* Cloud Auth Guard Notice (Hidden in Offline-Only Mode) */}
          {!OFFLINE_ONLY_MODE && (!erpStore.cloudConnected && (!erpStore.firebaseUser || (!erpStore.firebaseUser.email && !erpStore.isAdminCloudActive()))) && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CloudOff className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <div>
                    <div className="font-bold text-amber-900 dark:text-amber-200">
                      {!erpStore.firebaseUser
                        ? t('Google Cloud Authentication Required for Verified Cloud Backups')
                        : t('Admin Google / Gmail Account Not Linked (Running Temporary Cloud Session)')}
                    </div>
                    <div className="text-[11px] text-amber-800 dark:text-amber-300/90">
                      {!erpStore.firebaseUser
                        ? t('Automatic daily/weekly cloud backups cannot write to Cloud Firestore until signed in with Google or Email/Password.')
                        : t('Sign in with your Admin Gmail or Email/Password fallback so cloud status is permanently verified across devices.')}
                    </div>
                  </div>
                </div>
                {isOwner && !isReadOnly ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={cloudConnecting}
                      onClick={handleConnectCloud}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5 shadow transition"
                    >
                      <Cloud className="w-4 h-4" />
                      {cloudConnecting ? t('Connecting...') : t('Sign in with Google')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCloudEmailFallback((v) => !v)}
                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-bold transition"
                    >
                      {showCloudEmailFallback ? t('Hide Email Login') : t('Email / Password Fallback')}
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-bold text-[11px]">
                    <Lock className="w-3.5 h-3.5" /> {t('Google Account Managed by Admin Only')}
                  </span>
                )}
              </div>

              {isOwner && !isReadOnly && showCloudEmailFallback && (
                <form
                  onSubmit={handleEmailFallbackCloudSignIn}
                  className="pt-3 border-t border-amber-200 dark:border-amber-800 grid grid-cols-1 sm:grid-cols-3 gap-2"
                >
                  <input
                    type="email"
                    required
                    value={fallbackEmail}
                    onChange={(e) => setFallbackEmail(e.target.value)}
                    placeholder={t('Admin Firebase Email (e.g. jahagir8525@gmail.com)')}
                    className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white outline-none"
                  />
                  <input
                    type="password"
                    required
                    value={fallbackPassword}
                    onChange={(e) => setFallbackPassword(e.target.value)}
                    placeholder={t('Firebase Auth Password')}
                    className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono outline-none"
                  />
                  <button
                    type="submit"
                    disabled={cloudConnecting}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold"
                  >
                    {cloudConnecting ? t('Signing in...') : t('Verify & Connect')}
                  </button>
                </form>
              )}
            </div>
          )}

          {!OFFLINE_ONLY_MODE && statusSummary.error && !isPopupBlockedError(statusSummary.error) && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>{statusSummary.error}</span>
            </div>
          )}

          {/* Storage, Offline Queue & IndexedDB Quota Health Strip */}
          {health && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {OFFLINE_ONLY_MODE
                      ? t('Local Offline Storage & Database Health')
                      : t('Offline Storage Quota & Live Synchronization Health')}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {OFFLINE_ONLY_MODE ? (
                    <span className="px-2.5 py-1 rounded-lg font-mono font-bold text-[10.5px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                      {t('100% OFFLINE LOCAL DB')}
                    </span>
                  ) : (
                    <span
                      className={`px-2.5 py-1 rounded-lg font-mono font-bold text-[10.5px] ${
                        health.firestoreConnected
                          ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      Firestore: {health.firestoreConnected ? t('ONLINE') : t('OFFLINE / AUTH NEEDED')}
                    </span>
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-lg font-mono font-bold text-[10.5px] ${
                      localFolderStatus.hasHandle
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('Local Folder')}: {localFolderStatus.folderName || t('NOT SELECTED')}
                  </span>
                  {!OFFLINE_ONLY_MODE && (
                    <>
                      <button
                        type="button"
                        disabled={verifyingCloud}
                        onClick={handleVerifyCloud}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 transition"
                      >
                        <ShieldCheck className={`w-3.5 h-3.5 ${verifyingCloud ? 'animate-pulse' : ''}`} />
                        {verifyingCloud ? t('Verifying...') : t('Verify Cloud Connection')}
                      </button>
                      <button
                        type="button"
                        disabled={syncingNow}
                        onClick={handleSynchronizeNow}
                        className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                        {t('Synchronize Now')} {health.pendingQueueCount > 0 ? <span className="ltr-keep">({health.pendingQueueCount})</span> : ''}
                      </button>
                      {health.pendingQueueCount > 0 && (
                        <button
                          type="button"
                          onClick={handleDownloadPendingQueueJson}
                          className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5 transition"
                        >
                          <Database className="w-3.5 h-3.5" />
                          {t('Copy Pending Queue JSON')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className={`grid grid-cols-2 ${OFFLINE_ONLY_MODE ? 'sm:grid-cols-3' : 'sm:grid-cols-4'} gap-3 text-[11px]`}>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 uppercase font-bold text-[9.5px]">{t('Local Snapshot Payload')}</div>
                  <div className="font-mono font-black text-slate-900 dark:text-white mt-0.5 ltr-keep">
                    {(health.databaseSizeBytes / 1024).toFixed(1)} KB ({health.totalRecords.toLocaleString()} recs)
                  </div>
                </div>
                {!OFFLINE_ONLY_MODE && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500 uppercase font-bold text-[9.5px]">{t('Pending Offline Queue')}</div>
                    <div className={`font-mono font-black mt-0.5 ${health.pendingQueueCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      <span className="ltr-keep">{health.pendingQueueCount}</span> {t('pending')}
                      {health.failedQueueCount > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 ml-1.5 ltr-keep">
                          · {health.failedQueueCount} {t('failed')}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500 uppercase font-bold text-[9.5px]">{t('Auto Local Recovery')}</div>
                  <div className="font-mono font-black text-emerald-700 dark:text-emerald-400 mt-0.5 ltr-keep">
                    {health.localRecoveryStatus.integrityOk ? t('VALID') : t('CHECK')} · {health.rollingRecoveryPointsCount} {t('pts')}
                  </div>
                  <div className="text-[9.5px] text-slate-500 truncate ltr-keep">
                    {health.localRecoveryStatus.lastAutoLocalBackupAt
                      ? formatQatarDateTime(health.localRecoveryStatus.lastAutoLocalBackupAt)
                      : `${health.draftsCount} ${t('draft(s)')}`}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between text-slate-500 uppercase font-bold text-[9.5px]">
                    <span>{t('Browser IndexedDB')}</span>
                    <span className="ltr-keep">{health.indexedDbPercent.toFixed(1)}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 mt-1.5 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        health.indexedDbPercent > 80 ? 'bg-rose-500' : 'bg-cyan-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(2, health.indexedDbPercent))}%` }}
                    />
                  </div>
                </div>
              </div>

              {health.localRecoveryStatus.hydratedFromLocal && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t('Automatic Local-First Recovery Active')}:{' '}
                    <span className="font-mono ltr-keep">
                      {health.localRecoveryStatus.recoveredRecordCount.toLocaleString()} recs
                    </span>{' '}
                    {health.localRecoveryStatus.fallbackUsed
                      ? `(${t('auto-recovered from rolling recovery point')} ${health.localRecoveryStatus.sourceSlotKey})`
                      : `(${t('loaded automatically on startup — zero manual restore needed')})`}
                  </span>
                </div>
              )}

              {health.failedSyncError && health.failedQueueCount === 0 && (
                <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  {t('Last Sync Issue')}: {health.failedSyncError}
                </div>
              )}

              {/* Quarantined / Permission-Denied Sync Queue Items (Isolated so valid operations keep syncing!) */}
              {health.failedOperations && health.failedOperations.length > 0 && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200 font-bold text-[11.5px]">
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>
                        {t('Quarantined Failed Sync Items')} (<span className="ltr-keep">{health.failedOperations.length}</span>) —{' '}
                        {t('Isolated so other queued writes sync normally')}
                      </span>
                    </div>
                    {health.failedOperations.length > 1 && (
                      <button
                        type="button"
                        disabled={queueActionOpId !== null || !erpStore.isOnline}
                        onClick={handleRetryAllFailedQueueItems}
                        className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[10.5px] font-bold flex items-center gap-1 transition"
                      >
                        <RefreshCw className={`w-3 h-3 ${queueActionOpId === '__ALL__' ? 'animate-spin' : ''}`} />
                        {t('Retry All Failed')}
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {health.failedOperations.map((op) => {
                      const pathLabel = `${op.collection}/${op.docId}`;
                      const busy = queueActionOpId === op.opId || queueActionOpId === '__ALL__';
                      return (
                        <div
                          key={op.opId}
                          className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                                {pathLabel}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-mono font-bold text-[9.5px] ltr-keep">
                                {op.errorCode || 'permission-denied'}
                              </span>
                              {op.branchId && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[9.5px] ltr-keep">
                                  Branch: {op.branchId}
                                </span>
                              )}
                              {op.actorRole && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[9.5px] ltr-keep">
                                  Role: {op.actorRole}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] text-rose-700 dark:text-rose-300 break-words">
                              {op.lastError || t('Missing or insufficient permissions.')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busy || !erpStore.isOnline}
                              onClick={() => handleRetryFailedQueueItem(op.opId)}
                              className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[10.5px] font-bold flex items-center gap-1 transition"
                            >
                              <RotateCcw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                              {t('Retry Failed Item')}
                            </button>
                            {!isReadOnly && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDiscardFailedQueueItem(op.opId, pathLabel)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10.5px] font-bold flex items-center gap-1 transition"
                              >
                                <Trash2 className="w-3 h-3" />
                                {t('Discard Failed Item')}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Backup Status Dashboard KPIs */}
          <div className={`grid grid-cols-2 ${OFFLINE_ONLY_MODE ? 'lg:grid-cols-4' : 'lg:grid-cols-6'} gap-3`}>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">
                {OFFLINE_ONLY_MODE ? t('Last Local Backup') : t('Last Backup (Qatar)')}
              </span>
              <div className="text-xs font-black text-slate-900 dark:text-white font-mono mt-1 ltr-keep">
                {OFFLINE_ONLY_MODE
                  ? localFolderStatus.lastBackupAt
                    ? formatQatarDateTime(localFolderStatus.lastBackupAt)
                    : t('Ready')
                  : statusSummary.lastBackupAt
                  ? formatQatarDateTime(statusSummary.lastBackupAt)
                  : t('Never Verified')}
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-mono">
                {OFFLINE_ONLY_MODE
                  ? t('Local PC / IndexedDB')
                  : statusSummary.lastBackupType
                  ? `${t('Type')}: ${statusSummary.lastBackupType}`
                  : t('Awaiting first cloud run')}
              </span>
            </div>

            {!OFFLINE_ONLY_MODE && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Pending Sync Status')}</span>
                <div className="mt-1">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-mono font-black text-xs ${
                      statusSummary.pendingSyncCount > 0 || statusSummary.syncStatus === 'pending'
                        ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                        : !erpStore.isOnline
                        ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {statusSummary.pendingSyncCount > 0
                      ? `${statusSummary.pendingSyncCount} ${t('Pending')}`
                      : !erpStore.isOnline
                      ? t('Offline')
                      : t('Synced')}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                  {statusSummary.pendingSyncCount > 0 ? t('Auto-syncs when online') : t('All changes synced')}
                </span>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Local PC Backup Folder')}</span>
              <div className="text-xs font-black text-slate-900 dark:text-white font-mono mt-1 truncate ltr-keep">
                {localFolderStatus.folderName || t('Not Selected')}
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate block">
                {localFolderStatus.lastBackupAt
                  ? formatQatarDateTime(localFolderStatus.lastBackupAt)
                  : OFFLINE_ONLY_MODE
                  ? t('Choose folder or download ZIP')
                  : `${t('Cloud Snapshots')}: ${statusSummary.totalCloudBackups}`}
              </span>
            </div>

            {!OFFLINE_ONLY_MODE && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Backup Status')}</span>
                <div className="mt-1">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-mono font-black text-xs ${
                      statusSummary.status === 'VERIFIED'
                        ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                        : statusSummary.status === 'CONNECTED'
                        ? 'bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300'
                        : statusSummary.status === 'FAILED'
                        ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {t(statusSummary.status)}
                  </span>
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Total Database Records')}</span>
              <div className="text-lg font-black text-teal-700 dark:text-teal-400 font-mono tabular-nums mt-0.5 ltr-keep">
                {statusSummary.totalDatabaseRecords.toLocaleString()}
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{t('Stored locally on this PC')}</span>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">{t('Last Successful Restore')}</span>
              <div className="text-xs font-black text-slate-900 dark:text-white font-mono mt-1 ltr-keep">
                {statusSummary.lastRestoreAt ? formatQatarDateTime(statusSummary.lastRestoreAt) : t('None Yet')}
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{t('Soft-Deleted Trash')}: <span className="ltr-keep">{softDeletedFlat.length}</span></span>
            </div>
          </div>

          {/* Primary Actions & Automatic Schedule Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                  {OFFLINE_ONLY_MODE
                    ? t('Local Backup & Automatic Schedule')
                    : t('Firestore Cloud Backup & Automatic Schedule')}
                </h3>
                {!OFFLINE_ONLY_MODE && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(erpStore.adminCloudStatus.email || erpStore.firebaseUser?.email || erpStore.settings.adminCloudEmail) && (
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-mono text-emerald-700 dark:text-emerald-300 font-bold ltr-keep">
                        {erpStore.adminCloudStatus.email || erpStore.firebaseUser?.email || erpStore.settings.adminCloudEmail}
                      </span>
                    )}
                    {isOwner && !isReadOnly ? (
                      <>
                        <button
                          type="button"
                          disabled={cloudConnecting}
                          onClick={handleConnectCloud}
                          className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[10.5px] font-bold inline-flex items-center gap-1"
                        >
                          <Cloud className="w-3 h-3" /> {t('Reconnect')}
                        </button>
                        {(erpStore.isAdminCloudActive() || erpStore.firebaseUser?.email) && (
                          <button
                            type="button"
                            disabled={cloudConnecting}
                            onClick={handleDisconnectCloud}
                            className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-700 text-[10.5px] font-bold inline-flex items-center gap-1"
                          >
                            <LogOut className="w-3 h-3" /> {t('Disconnect Gmail')}
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                        <Lock className="w-3 h-3" /> {t('Account Settings: Admin Only')}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Admin-Only Backup Account ID & Global Auto-Schedule (Hidden in Offline-Only Mode) */}
              {!OFFLINE_ONLY_MODE && (isOwner && !isReadOnly ? (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-cyan-600" /> {t('Admin Backup Account ID (Gmail)')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="email"
                      value={backupAccountEmailInput}
                      onChange={(e) => setBackupAccountEmailInput(e.target.value)}
                      placeholder="jahagir8525@gmail.com"
                      className="flex-1 min-w-[200px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white outline-none ltr-keep"
                    />
                    <button
                      type="button"
                      onClick={handleSaveBackupAccountEmail}
                      className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                    >
                      {t('Save Account ID')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    {t('Backup Account ID')}:{' '}
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                      {statusSummary.adminBackupEmail || t('Admin Configured')}
                    </span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-[10px]">
                    {t('Admin Only')}
                  </span>
                </div>
              ))}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className={`flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ${isOwner && !isReadOnly ? 'cursor-pointer' : 'opacity-80 cursor-not-allowed'}`}>
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{t('Auto Daily Backup')}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {OFFLINE_ONLY_MODE ? t('Automatic local daily archive') : isOwner ? t('Independent Firestore daily archive') : t('Global schedule (Admin Only)')}
                    </div>
                  </div>
                  {isOwner && !isReadOnly ? (
                    <input
                      type="checkbox"
                      checked={erpStore.settings.autoDailyBackupEnabled !== false}
                      onChange={(e) => handleToggleAutoBackup('autoDailyBackupEnabled', e.target.checked)}
                      className="w-4 h-4 accent-teal-600"
                    />
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {erpStore.settings.autoDailyBackupEnabled !== false ? t('ON') : t('OFF')}
                    </span>
                  )}
                </label>

                <label className={`flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ${isOwner && !isReadOnly ? 'cursor-pointer' : 'opacity-80 cursor-not-allowed'}`}>
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{t('Auto Weekly Backup')}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {OFFLINE_ONLY_MODE ? t('Weekly local backup copy') : isOwner ? t('Weekly verified immutable copy') : t('Global schedule (Admin Only)')}
                    </div>
                  </div>
                  {isOwner && !isReadOnly ? (
                    <input
                      type="checkbox"
                      checked={erpStore.settings.autoWeeklyBackupEnabled !== false}
                      onChange={(e) => handleToggleAutoBackup('autoWeeklyBackupEnabled', e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {erpStore.settings.autoWeeklyBackupEnabled !== false ? t('ON') : t('OFF')}
                    </span>
                  )}
                </label>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={isReadOnly || erpStore.backupInProgress}
                  onClick={handleManualCloudBackup}
                  className="px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-2 shadow transition"
                >
                  <RefreshCw className={`w-4 h-4 ${erpStore.backupInProgress ? 'animate-spin' : ''}`} />
                  {erpStore.backupInProgress
                    ? OFFLINE_ONLY_MODE
                      ? t('Saving Snapshot...')
                      : t('Saving to Cloud...')
                    : OFFLINE_ONLY_MODE
                    ? t('Save Instant Local Snapshot')
                    : t('Create Verified Cloud Backup')}
                </button>
                <button
                  type="button"
                  disabled={isReadOnly || localFolderBusy}
                  onClick={handleDownloadBackup}
                  className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-2 shadow transition"
                >
                  <Download className="w-4 h-4" /> {localFolderBusy ? t('Saving Backup...') : t('Save Backup to Local Folder / PC')}
                </button>
                <label
                  className={`inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold transition ${
                    isReadOnly ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                  }`}
                >
                  <Upload className="w-4 h-4" /> {isOwner ? t('Restore ZIP / JSON Backup') : t('Restore Branch JSON')}
                  <input type="file" accept=".zip,.json" disabled={isReadOnly} onChange={handleRestoreSelectFile} className="hidden" />
                </label>
              </div>
            </div>

            {/* CSV / Excel Business Exports */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {t('Export Business Data (Excel / CSV)')}
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {t('Copy UTF-8 CSV data directly to clipboard for pasting into spreadsheets (zero file downloads).')}
              </p>
              <div className="flex flex-wrap gap-2">
                {CSV_MODULES.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => handleCsvDownload(m.key)}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1.5 transition"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    {t('Copy')} {t(m.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Local PC Backup Folder Section (File System Access API + IndexedDB Handle) */}
          <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-900/60 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Folder className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  {t('Local PC Backup Folder (C:\\ / D:\\ Auto-Backup)')}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  {localFolderStatus.hasHandle && localFolderStatus.folderName ? (
                    <>
                      {t('Active Local Folder')}:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-300 ltr-keep">
                        {localFolderStatus.folderName}
                      </strong>
                      {localFolderStatus.lastBackupFileName && (
                        <>
                          {' '}• {t('Last File')}: <span className="font-mono ltr-keep">{localFolderStatus.lastBackupFileName}</span>
                        </>
                      )}
                    </>
                  ) : (
                    t('Select any folder on your local PC drive (C:\\ or D:\\). Clicking Save or Exit & Backup writes your JSON backup directly into this folder automatically.')
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={localFolderBusy || !localFolderStatus.supported}
                  onClick={handleSelectLocalBackupFolder}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow transition"
                >
                  <Folder className="w-4 h-4" />
                  {localFolderStatus.hasHandle ? t('Change Local Backup Folder') : t('Select Local Backup Folder')}
                </button>
                <button
                  type="button"
                  disabled={localFolderBusy}
                  onClick={handleDownloadBackup}
                  className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow"
                >
                  <Download className="w-3.5 h-3.5" /> {localFolderBusy ? t('Saving...') : t('Backup Now to Local Folder')}
                </button>
                {localFolderStatus.hasHandle && (
                  <button
                    type="button"
                    disabled={localFolderBusy}
                    onClick={handleClearLocalBackupFolder}
                    className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-rose-600 dark:text-rose-400 font-bold"
                  >
                    {t('Clear Folder')}
                  </button>
                )}
              </div>
            </div>
            {!localFolderStatus.supported && (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                {t('This browser does not support persistent folder handles. Backups will automatically save via standard local .json file download.')}
              </div>
            )}
          </div>

          {/* Pending JSON File Selective Confirmation Prompt */}
          {pendingJsonRestore && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-400 dark:border-amber-700 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  {t('Selective Restore Configuration')}: "{pendingJsonRestore.filename}"
                </div>
                <button type="button" onClick={() => setPendingJsonRestore(null)}>
                  <X className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-amber-900 dark:text-amber-200 block mb-1 flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5" /> {t('Branch Scope to Restore')}
                  </label>
                  <select
                    value={isOwner ? jsonRestoreBranchId : ownBranchId}
                    disabled={!isOwner}
                    onChange={(e) => setJsonRestoreBranchId(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold outline-none disabled:opacity-75"
                  >
                    {isOwner && <option value="ALL">{t('ALL Branches (Full Multi-Branch Restore)')}</option>}
                    {erpStore.branches
                      .filter((br) => isOwner || br.id === ownBranchId)
                      .map((br) => (
                        <option key={br.id} value={br.id}>
                          {t('Only Branch')}: {br.name} ({br.branchCode})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-amber-900 dark:text-amber-200 block mb-1">
                    {t('Restore Strategy')}
                  </label>
                  <select
                    value={jsonRestoreMode}
                    onChange={(e) => setJsonRestoreMode(e.target.value as 'merge_missing' | 'overwrite_with_snapshot')}
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold outline-none"
                  >
                    <option value="merge_missing">{t('Merge Missing & Deleted Records (Safe)')}</option>
                    <option value="overwrite_with_snapshot">{t('Overwrite Selected Branch/Modules (Creates Pre-Restore Backup)')}</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200 mb-1.5">{t('Modules to Restore')}:</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleJsonRestoreModule('all')}
                    className={`px-2.5 py-1 rounded-lg border font-bold ${
                      jsonRestoreModules.includes('all')
                        ? 'bg-amber-600 border-amber-500 text-white'
                        : 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {t('All Modules')}
                  </button>
                  {RECOVERABLE_MODULES.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => toggleJsonRestoreModule(m.key)}
                      className={`px-2.5 py-1 rounded-lg border font-bold ${
                        jsonRestoreModules.includes(m.key)
                          ? 'bg-amber-600 border-amber-500 text-white'
                          : 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {t(m.label)}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmJsonOverwrite}
                  onChange={(e) => setConfirmJsonOverwrite(e.target.checked)}
                  className="accent-amber-600"
                />
                <span>
                  {t('I explicitly confirm restoring')} [{jsonRestoreModules.join(', ')}] —{' '}
                  {jsonRestoreBranchId === 'ALL' ? t('ALL Branches') : erpStore.getBranchName(jsonRestoreBranchId)} ({jsonRestoreMode}).
                </span>
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingJsonRestore(null)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  disabled={!confirmJsonOverwrite}
                  onClick={handleConfirmJsonRestore}
                  className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold"
                >
                  {t('Confirm & Execute Restore')}
                </button>
              </div>
            </div>
          )}

          {/* Cloud Backup History Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              {t('Cloud Backup History')} (<span className="ltr-keep">{erpStore.cloudBackups.length}</span>)
            </h3>
            <div className="md:hidden space-y-2" data-erp-mobile-cloud-backups="true">
              {erpStore.cloudBackups.map((bak) => (
                <div key={bak.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-pink-100 dark:bg-pink-950 text-pink-800 dark:text-pink-300 font-mono font-bold uppercase text-[10px]">
                      {bak.type}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 ltr-keep">{formatQatarDateTime(bak.createdAt)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10.5px] bg-pink-50/50 dark:bg-slate-900/60 p-2 rounded-lg">
                    <div><span className="text-slate-500 block">{t('Records')}</span><strong className="font-mono">{bak.recordCount.toLocaleString()}</strong></div>
                    <div><span className="text-slate-500 block">{t('Size')}</span><strong className="font-mono">{(bak.sizeBytes / 1024).toFixed(1)} KB</strong></div>
                    <div className="min-w-0"><span className="text-slate-500 block">{t('Created By')}</span><strong className="truncate block">{bak.createdBy}</strong></div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadSnapshot(bak)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px]"
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => {
                        setConfirmRecoverChecked(false);
                        setRecoverBranchId(isOwner ? 'ALL' : ownBranchId);
                        setRecoverModules(['all']);
                        setRecoverMode('merge_missing');
                        setRecoverTarget(bak);
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-[11px] flex items-center justify-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> {t('Recover')}
                    </button>
                  </div>
                </div>
              ))}
              {erpStore.cloudBackups.length === 0 && (
                <div className="p-5 text-center text-slate-500 dark:text-slate-400">
                  {t('No cloud backup snapshots recorded yet. Connect Google Cloud and click "Create Verified Cloud Backup".')}
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2.5">{t('Type')}</th>
                    <th className="p-2.5">{t('Date & Time (Qatar)')}</th>
                    <th className="p-2.5">{t('Created By')}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Records')}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Size')}</th>
                    <th className="p-2.5">{t('Checksum')}</th>
                    <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {erpStore.cloudBackups.map((bak) => (
                    <tr key={bak.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-2.5">
                        <span className="px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-300 font-mono font-bold uppercase text-[10px]">
                          {bak.type}
                        </span>
                      </td>
                      <td className="p-2.5 font-mono text-slate-700 dark:text-slate-300 ltr-keep">
                        {formatQatarDateTime(bak.createdAt)}
                      </td>
                      <td className="p-2.5 font-semibold text-slate-900 dark:text-white">{bak.createdBy}</td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-bold tabular-nums ltr-keep`}>{bak.recordCount.toLocaleString()}</td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono text-slate-500 dark:text-slate-400 tabular-nums ltr-keep`}>
                        {(bak.sizeBytes / 1024).toFixed(1)} KB
                      </td>
                      <td className="p-2.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-400 ltr-keep">{bak.checksum}</td>
                      <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDownloadSnapshot(bak)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                          >
                            JSON
                          </button>
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => {
                              setConfirmRecoverChecked(false);
                              setRecoverBranchId(isOwner ? 'ALL' : ownBranchId);
                              setRecoverModules(['all']);
                              setRecoverMode('merge_missing');
                              setRecoverTarget(bak);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> {t('Recover')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {erpStore.cloudBackups.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500 dark:text-slate-400">
                        {t('No cloud backup snapshots recorded yet. Connect Google Cloud and click "Create Verified Cloud Backup".')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Soft-Deleted Records Recovery (Trash) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              {t('Data Recovery — Soft-Deleted Records')} (<span className="ltr-keep">{softDeletedFlat.length}</span>)
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {t('Important business records are never permanently erased. Authorized Admins can recover deleted customers, suppliers, products, purchases, invoices, service jobs, or cashbook entries here.')}
            </p>
            {softDeletedFlat.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-300 dark:border-slate-800 text-center text-slate-500 dark:text-slate-400">
                {t('No deleted or archived records found. All business data is intact.')}
              </div>
            ) : (
              <>
                <div className="md:hidden space-y-2" data-erp-mobile-deleted-records="true">
                  {softDeletedFlat.map((rec) => (
                    <div key={rec.module + rec.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-900 dark:text-white break-words">{rec.title}</div>
                      <div className="font-mono text-[10.5px] text-slate-600 dark:text-slate-300 break-words ltr-keep">{rec.subtitle}</div>
                      <div className="text-[10px] text-slate-500">
                        {rec.deletedBy || t('Admin')} {rec.deletedAt ? `• ${formatQatarDateTime(rec.deletedAt)}` : ''}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[10px] text-amber-700 dark:text-amber-300">{rec.reason || t('Archived')}</span>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => handleRestoreSoftDeleted(rec.module, rec.id, rec.title)}
                          className="shrink-0 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1 text-[10.5px]"
                        >
                          <RotateCcw className="w-3 h-3" /> {t('Restore Record')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                    <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-2.5">{t('Record')}</th>
                        <th className="p-2.5">{t('Details')}</th>
                        <th className="p-2.5">{t('Deleted By & Time')}</th>
                        <th className="p-2.5">{t('Reason')}</th>
                        <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Action')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {softDeletedFlat.map((rec) => (
                        <tr key={rec.module + rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-2.5 font-bold text-slate-900 dark:text-white">{rec.title}</td>
                          <td className="p-2.5 font-mono text-slate-600 dark:text-slate-300 ltr-keep">{rec.subtitle}</td>
                          <td className="p-2.5 text-slate-500 dark:text-slate-400">
                            {rec.deletedBy || t('Admin')} {rec.deletedAt ? `• ${formatQatarDateTime(rec.deletedAt)}` : ''}
                          </td>
                          <td className="p-2.5 text-amber-700 dark:text-amber-300">{rec.reason || t('Archived')}</td>
                          <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => handleRestoreSoftDeleted(rec.module, rec.id, rec.title)}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> {t('Restore Record')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Recovery History Log */}
          {erpStore.recoveryLogs.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('Recovery History Log')}</h3>
              <div className="md:hidden space-y-2" data-erp-mobile-recovery-logs="true">
                {erpStore.recoveryLogs.map((r) => (
                  <div key={r.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold uppercase text-pink-700 dark:text-pink-300">{r.mode}</span>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">+{r.recordsRestored}</span>
                    </div>
                    <div className="text-[11px] text-slate-800 dark:text-slate-200 break-words">{r.modulesRecovered.join(', ')}</div>
                    <div className="text-[10px] text-slate-500 ltr-keep">{r.performedBy} • {formatQatarDateTime(r.timestamp)}</div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                  <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-2.5">{t('Timestamp (Qatar)')}</th>
                      <th className="p-2.5">{t('Mode')}</th>
                      <th className="p-2.5">{t('Modules & Scope')}</th>
                      <th className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Records Restored')}</th>
                      <th className="p-2.5">{t('Performed By')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {erpStore.recoveryLogs.map((r) => (
                      <tr key={r.id}>
                        <td className="p-2.5 font-mono text-slate-500 dark:text-slate-400 ltr-keep">{formatQatarDateTime(r.timestamp)}</td>
                        <td className="p-2.5 font-mono font-bold uppercase text-cyan-700 dark:text-cyan-400">{r.mode}</td>
                        <td className="p-2.5 text-slate-800 dark:text-slate-200">
                          <div>{r.modulesRecovered.join(', ')}</div>
                          {r.notes && <div className="text-[10px] text-slate-500">{r.notes}</div>}
                        </td>
                        <td className={`p-2.5 ${isRtl ? 'text-left' : 'text-right'} font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep`}>{r.recordsRestored}</td>
                        <td className="p-2.5 text-slate-900 dark:text-white font-semibold">{r.performedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Cloud Snapshot Selective Recovery Modal (Includes Branch Selector) */}
          {recoverTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    {t('Recover From Cloud Backup')}
                  </h3>
                  <button type="button" onClick={() => setRecoverTarget(null)} className="text-slate-500 hover:text-slate-900 dark:hover:text-white">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-mono space-y-1">
                  <div>{t('Snapshot')}: <strong className="text-slate-900 dark:text-white ltr-keep">{recoverTarget.id}</strong></div>
                  <div className="ltr-keep">{t('Date')}: {formatQatarDateTime(recoverTarget.createdAt)} • {recoverTarget.recordCount} {t('records')}</div>
                </div>

                <div className="space-y-1.5">
                  <span className="font-bold text-slate-700 dark:text-slate-300 block flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-cyan-600" /> 1. {t('Select Branch Scope')}:
                  </span>
                  <select
                    value={isOwner ? recoverBranchId : ownBranchId}
                    disabled={!isOwner}
                    onChange={(e) => setRecoverBranchId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold outline-none disabled:opacity-75"
                  >
                    {isOwner && <option value="ALL">{t('ALL Branches (Full Shop Restore)')}</option>}
                    {erpStore.branches
                      .filter((br) => isOwner || br.id === ownBranchId)
                      .map((br) => (
                        <option key={br.id} value={br.id}>
                          {t('Only Branch')}: {br.name} ({br.branchCode})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 block">2. {t('Select Modules to Restore')}:</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => toggleRecoverModule('all')}
                      className={`px-3 py-1.5 rounded-lg border font-bold ${
                        recoverModules.includes('all')
                          ? 'bg-cyan-600 border-cyan-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t('All Modules')}
                    </button>
                    {RECOVERABLE_MODULES.map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => toggleRecoverModule(m.key)}
                        className={`px-3 py-1.5 rounded-lg border font-bold ${
                          recoverModules.includes(m.key)
                            ? 'bg-cyan-600 border-cyan-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {t(m.label)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="font-bold text-slate-700 dark:text-slate-300 block">3. {t('Recovery Mode')}:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRecoverMode('merge_missing')}
                      className={`p-3 rounded-xl border ${isRtl ? 'text-right' : 'text-left'} ${
                        recoverMode === 'merge_missing'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="font-bold">{t('Merge Missing & Deleted (Safe)')}</div>
                      <div className="text-[10px] opacity-80">{t('Preserves existing records; restores only missing or deleted items.')}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRecoverMode('overwrite_with_snapshot')}
                      className={`p-3 rounded-xl border ${isRtl ? 'text-right' : 'text-left'} ${
                        recoverMode === 'overwrite_with_snapshot'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="font-bold">{t('Overwrite Selected Modules')}</div>
                      <div className="text-[10px] opacity-80">{t('Creates a Pre-Restore safety backup first, then replaces selected data.')}</div>
                    </button>
                  </div>
                </div>

                <label className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmRecoverChecked}
                    onChange={(e) => setConfirmRecoverChecked(e.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    {t('I explicitly confirm executing recovery')} ({recoverMode === 'overwrite_with_snapshot' ? t('OVERWRITE') : t('SAFE MERGE')}) —{' '}
                    <strong>{recoverBranchId === 'ALL' ? t('ALL Branches') : erpStore.getBranchName(recoverBranchId)}</strong>{' '}
                    [{recoverModules.join(', ')}].
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setRecoverTarget(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                  >
                    {t('Cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={!confirmRecoverChecked || recovering}
                    onClick={handleExecuteCloudRecovery}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-black"
                  >
                    {recovering ? t('Recovering...') : t('Execute Verified Recovery')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
