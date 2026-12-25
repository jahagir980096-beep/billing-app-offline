import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Lock,
  Monitor,
  PauseCircle,
  PlayCircle,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  UploadCloud,
  Usb,
  X,
  XCircle,
} from 'lucide-react';
import { AppReleaseRecord, EmployeeUser } from '../types/erp';
import type { DesktopUpdaterLogsResult } from '../../electron/types';
import {
  APP_ID,
  DEFAULT_UPDATE_FEED_URL,
  compareSemver,
  isValidSemver,
} from '../config/appVersion';
import {
  AvailableOfflineZipPackage,
  ROLLBACK_CONFIRMATION_PROMPT,
  authorizeRollbackPassword,
  checkForAppUpdates,
  clearOfflineValidation,
  downloadAndInstallOnlineZipUpdate,
  downloadAppUpdate,
  fetchAvailableOfflineZipPackage,
  fetchReleaseHistory,
  getDesktopUpdaterLogs,
  installAppUpdateAndRestart,
  installOfflineExeUpdate,
  installOfflineZipUpdate,
  isOnlineZipHistoryEntry,
  isOnlineZipInstalledVersion,
  performOneClickDirectUpdate,
  publishAppRelease,
  refreshOfflineUpdateState,
  resolveUpdateVersionSummary,
  restartApplication,
  rollbackLastOfflineUpdate,
  selectOfflineUpdateFile,
  setCurrentReleaseRolloutStatus,
  useDesktopUpdater,
  validateOfflineExeUpdate,
  validateOfflineZipUpdate,
} from '../services/appUpdateService';
import {
  canUseLocalUpdateCenter,
  isAdminRole,
  isReadOnlySupervisor,
} from '../services/security';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';

interface DesktopUpdatesPanelProps {
  currentUser: EmployeeUser;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export const DesktopUpdatesPanel: React.FC<DesktopUpdatesPanelProps> = ({ currentUser }) => {
  const { t } = useLanguage();
  const updater = useDesktopUpdater();
  const isAdmin = isAdminRole(currentUser.role) && !isReadOnlySupervisor(currentUser.role);
  const canUseLocalUpdates = canUseLocalUpdateCenter(currentUser);
  const assignedBranchName = currentUser.branchId
    ? erpStore.getBranchName(currentUser.branchId)
    : 'All Branches';

  const [history, setHistory] = useState<AppReleaseRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showReleaseGuide, setShowReleaseGuide] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [updaterLogs, setUpdaterLogs] = useState<DesktopUpdaterLogsResult | null>(null);

  // Update Method Tab ('online' | 'offline-zip' | 'offline-exe')
  // Branch staff land directly on Offline ZIP Update; Admins default to Online Update
  const [activeTab, setActiveTab] = useState<'online' | 'offline-zip' | 'offline-exe'>(
    isAdmin ? 'online' : 'offline-zip'
  );

  // Offline ZIP & EXE Selection State (100% offline — zero internet required)
  const [selectedZipPath, setSelectedZipPath] = useState('');
  const [selectedZipFile, setSelectedZipFile] = useState<File | null>(null);
  const [selectedExePath, setSelectedExePath] = useState('');
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [availableZip, setAvailableZip] = useState<AvailableOfflineZipPackage | null>(null);
  const zipFileInputRef = useRef<HTMLInputElement | null>(null);

  // Secure 2-Step Rollback Verification Modal State (Password -> "Do you want to rollback?")
  const [rollbackModalStep, setRollbackModalStep] = useState<'closed' | 'password' | 'confirm'>('closed');
  const [rollbackPassword, setRollbackPassword] = useState('');
  const [rollbackAuthError, setRollbackAuthError] = useState<string | null>(null);
  const rollbackPwdInputRef = useRef<HTMLInputElement | null>(null);

  // Admin Release Publisher Form State
  const [newVersion, setNewVersion] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newReleaseNotes, setNewReleaseNotes] = useState('');
  const [newFeedUrl, setNewFeedUrl] = useState(DEFAULT_UPDATE_FEED_URL);
  const [newDownloadUrl, setNewDownloadUrl] = useState('');
  const [newSha512, setNewSha512] = useState('');
  const [newFileSizeMb, setNewFileSizeMb] = useState('');
  const [newPublisherName, setNewPublisherName] = useState('MY ERP SHOP');
  const [newMandatory, setNewMandatory] = useState(false);
  const [newSignatureRequired, setNewSignatureRequired] = useState(true);
  const lastAutoSuggestedUrlRef = useRef('');

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const items = await fetchReleaseHistory();
      setHistory(items);
    } finally {
      setLoadingHistory(false);
    }
  };

  const loadUpdaterLogs = async () => {
    setLoadingLogs(true);
    try {
      const result = await getDesktopUpdaterLogs();
      setUpdaterLogs(result);
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    void refreshOfflineUpdateState();
    void checkForAppUpdates({ silent: true });
    void loadHistory();
    void fetchAvailableOfflineZipPackage().then((pkg) => setAvailableZip(pkg));
  }, []);

  useEffect(() => {
    if (rollbackModalStep === 'password') {
      const id = window.setTimeout(() => rollbackPwdInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [rollbackModalStep]);

  useEffect(() => {
    if (showLogs) {
      void loadUpdaterLogs();
    }
  }, [showLogs]);

  // Auto-suggest installer URL when Admin types/changes version (unless customized manually)
  useEffect(() => {
    const clean = newVersion.trim().replace(/^v/i, '');
    if (!isValidSemver(clean)) return;
    const base = (newFeedUrl || DEFAULT_UPDATE_FEED_URL).replace(/\/+$/, '');
    const suggested = `${base}/MY-ERP-SHOP-Setup-${clean}-x64.exe`;
    if (!newDownloadUrl.trim() || newDownloadUrl === lastAutoSuggestedUrlRef.current) {
      lastAutoSuggestedUrlRef.current = suggested;
      setNewDownloadUrl(suggested);
    }
  }, [newVersion, newFeedUrl, newDownloadUrl]);

  const handleManualCheck = async () => {
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const snap = await checkForAppUpdates({ force: true });
      await loadHistory();
      const summary = resolveUpdateVersionSummary(snap);

      if (snap.phase === 'error' && snap.errorMessage) {
        setFormError(snap.errorMessage);
      } else if (summary.hasNewerVersion && summary.newerAvailableVersion) {
        setStatusMessage(
          `Update v${summary.newerAvailableVersion} is available! Review release notes and click Download Update.`
        );
        if (snap.errorMessage) {
          setFormError(snap.errorMessage);
        }
      } else if (summary.isCloudRolloutPaused && snap.latestRelease) {
        setStatusMessage(`Version v${snap.latestRelease.version} rollout is currently paused by Admin.`);
      } else {
        setStatusMessage(`You are on the latest version (v${summary.installedVersion}).`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownload = async () => {
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const res = await downloadAppUpdate();
      if (!res.ok && res.error) {
        setFormError(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleOneClickUpdate = async () => {
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const res = await performOneClickDirectUpdate({ forceCheck: false });
      if (res.ok) {
        if (res.action === 'downloaded-and-restarting' || res.action === 'restarted') {
          erpStore.addAuditLog(
            'ONE_CLICK_DIRECT_UPDATE',
            'settings',
            `v${res.version || ''}`,
            `Downloaded, verified, installed, and restarted MY ERP SHOP into v${res.version || ''}`,
            currentUser.name,
            currentUser.role,
            currentUser.branchId
          );
        }
        if (res.message) setStatusMessage(res.message);
      } else if (res.error) {
        setFormError(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownloadOnlineZip = async () => {
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const res = await downloadAndInstallOnlineZipUpdate();
      if (res.ok) {
        erpStore.addAuditLog(
          'INSTALL_ONLINE_ZIP_UPDATE',
          'settings',
          `v${res.version || ''}`,
          `Downloaded, SHA-256 verified, and installed Online ZIP update v${res.version} with automatic pre-update backup`,
          currentUser.name,
          currentUser.role,
          currentUser.branchId
        );
        setStatusMessage(
          `Online ZIP v${res.version} verified (SHA-256) and installed with automatic pre-update backup! Click Restart Application when billing is idle.`
        );
      } else if (res.error) {
        setFormError(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleInstall = async () => {
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const res = await installAppUpdateAndRestart();
      if (!res.ok && res.error) {
        setFormError(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handlePublishRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const parsedMb = Number.parseFloat(newFileSizeMb || '0');
      const created = await publishAppRelease(
        {
          version: newVersion,
          title: newTitle || `MY ERP SHOP v${newVersion.trim().replace(/^v/i, '')}`,
          releaseNotes: newReleaseNotes,
          feedUrl: newFeedUrl || DEFAULT_UPDATE_FEED_URL,
          downloadUrl: newDownloadUrl,
          sha512: newSha512,
          fileSizeBytes: Number.isFinite(parsedMb) && parsedMb > 0 ? Math.round(parsedMb * 1024 * 1024) : 0,
          mandatory: newMandatory,
          signatureRequired: newSignatureRequired,
          publisherName: newPublisherName || 'MY ERP SHOP',
          channel: 'stable',
        },
        currentUser
      );

      erpStore.addAuditLog(
        'PUBLISH_APP_RELEASE',
        'settings',
        created.id,
        `Published Desktop Auto-Update release v${created.version} (${created.mandatory ? 'Mandatory' : 'Standard'}) to Firebase Hosting channel`,
        currentUser.name,
        currentUser.role
      );

      setStatusMessage(
        `Release v${created.version} published successfully! All branch computers will now receive the update notification.`
      );
      setNewVersion('');
      setNewTitle('');
      setNewReleaseNotes('');
      setNewDownloadUrl('');
      setNewSha512('');
      setNewFileSizeMb('');
      setNewMandatory(false);
      await loadHistory();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to publish update release.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleTogglePause = async (release: AppReleaseRecord) => {
    if (!isAdmin) return;
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      const nextStatus = release.status === 'paused' ? 'active' : 'paused';
      await setCurrentReleaseRolloutStatus(release, nextStatus, currentUser);
      erpStore.addAuditLog(
        nextStatus === 'paused' ? 'PAUSE_APP_RELEASE' : 'RESUME_APP_RELEASE',
        'settings',
        release.id,
        `${nextStatus === 'paused' ? 'Paused' : 'Resumed'} update rollout for v${release.version}`,
        currentUser.name,
        currentUser.role
      );
      setStatusMessage(
        `Release v${release.version} rollout ${nextStatus === 'paused' ? 'paused' : 'resumed'}.`
      );
      await loadHistory();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to update rollout status.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleActivateVersion = async (release: AppReleaseRecord) => {
    if (!isAdmin) return;
    setFormError(null);
    setStatusMessage(null);
    setBusyAction(true);
    try {
      await setCurrentReleaseRolloutStatus(release, 'active', currentUser);
      erpStore.addAuditLog(
        'ACTIVATE_APP_RELEASE',
        'settings',
        release.id,
        `Set active Desktop Auto-Update release pointer to v${release.version}`,
        currentUser.name,
        currentUser.role
      );
      setStatusMessage(`Active update pointer switched to v${release.version}.`);
      await loadHistory();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to switch active version.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSelectOfflineZip = async () => {
    if (!canUseLocalUpdates) return;
    setFormError(null);
    setStatusMessage(null);
    clearOfflineValidation('zip');
    if (updater.isDesktopApp) {
      const picked = await selectOfflineUpdateFile('zip');
      if (picked.ok && picked.filePath) {
        setSelectedZipPath(picked.filePath);
        setSelectedZipFile(null);
      }
      return;
    }
    zipFileInputRef.current?.click();
  };

  const handleValidateOfflineZip = async () => {
    if (!canUseLocalUpdates) return;
    const target: string | File | null = updater.isDesktopApp ? selectedZipPath : selectedZipFile;
    if (!target) {
      setFormError('Please select a MY ERP SHOP .zip update package first.');
      return;
    }
    setFormError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const res = await validateOfflineZipUpdate(target, currentUser.role);
      if (res.ok && res.manifest) {
        setStatusMessage(
          `Offline ZIP Verified: MY ERP SHOP v${res.manifest.version} (Build ${res.manifest.buildNumber}) — ${res.manifest.fileCount} files passed SHA-256 integrity checks.`
        );
      } else {
        setFormError(res.error || 'Offline ZIP validation failed.');
      }
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleInstallOfflineZip = async () => {
    if (!canUseLocalUpdates) return;
    const target: string | File | null = updater.isDesktopApp ? selectedZipPath : selectedZipFile;
    if (!target) {
      setFormError('Please select and validate a .zip update package first.');
      return;
    }
    setFormError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const res = await installOfflineZipUpdate(target, currentUser.role);
      if (res.ok) {
        erpStore.addAuditLog(
          'INSTALL_OFFLINE_ZIP_UPDATE',
          'settings',
          `v${res.version || ''}`,
          `Installed Offline ZIP update v${res.version} (Build ${res.buildNumber}) on local computer with pre-update backup`,
          currentUser.name,
          currentUser.role,
          currentUser.branchId
        );
        setStatusMessage(
          `Offline ZIP v${res.version} (Build ${res.buildNumber}) installed safely! Pre-update backup created. Click Restart Application to load the new version.`
        );
      } else {
        setFormError(
          res.rolledBack
            ? `Update failed and automatically rolled back to v${updater.currentVersion}. All business data is intact.`
            : res.error || 'Offline ZIP installation failed.'
        );
      }
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleSelectOfflineExe = async () => {
    if (!isAdmin) return;
    setFormError(null);
    setStatusMessage(null);
    clearOfflineValidation('exe');
    if (updater.isDesktopApp) {
      const picked = await selectOfflineUpdateFile('exe');
      if (picked.ok && picked.filePath) {
        setSelectedExePath(picked.filePath);
      }
      return;
    }
    setFormError(
      'Offline .EXE installation runs directly inside the MY ERP SHOP Windows Desktop App. Open the Desktop App on your Windows PC -> Admin Settings -> Software Updates -> Offline EXE Update.'
    );
  };

  const handleValidateOfflineExe = async () => {
    if (!isAdmin) return;
    if (!selectedExePath.trim()) {
      setFormError('Please select a Windows .exe installer file first.');
      return;
    }
    setFormError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const res = await validateOfflineExeUpdate(selectedExePath.trim());
      if (res.ok) {
        setStatusMessage(
          `Offline EXE Verified: ${res.fileName} (${formatBytes(res.sizeBytes)}). Existing installation & %APPDATA% database will be preserved.`
        );
      } else {
        setFormError(res.error || 'Offline EXE validation failed.');
      }
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleInstallOfflineExe = async () => {
    if (!isAdmin) return;
    if (!selectedExePath.trim()) {
      setFormError('Please select and validate a Windows .exe installer first.');
      return;
    }
    setFormError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const res = await installOfflineExeUpdate(selectedExePath.trim());
      if (res.ok) {
        erpStore.addAuditLog(
          'LAUNCH_OFFLINE_EXE_UPDATE',
          'settings',
          selectedExePath.split(/[\\/]/).pop() || 'installer.exe',
          `Created pre-update backup and launched verified Offline EXE installer (${selectedExePath.split(/[\\/]/).pop() || 'installer.exe'})`,
          currentUser.name,
          currentUser.role
        );
        setStatusMessage(
          'Pre-update backup created and Windows installer launched safely. Complete the setup wizard — your version updates automatically upon restart.'
        );
      } else {
        setFormError(res.error || 'Failed to launch Offline EXE installer.');
      }
    } finally {
      setOfflineBusy(false);
    }
  };

  const openRollbackModal = () => {
    if (!canUseLocalUpdates || offlineBusy) return;
    setRollbackPassword('');
    setRollbackAuthError(null);
    setRollbackModalStep('password');
  };

  const closeRollbackModal = () => {
    setRollbackPassword('');
    setRollbackAuthError(null);
    setRollbackModalStep('closed');
  };

  const handleVerifyRollbackPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUseLocalUpdates) return;
    const authResult = authorizeRollbackPassword(
      currentUser,
      rollbackPassword,
      (user, pwd) => erpStore.verifyLoggedInEmployeePassword(user, pwd)
    );
    if (!authResult.ok) {
      setRollbackAuthError(
        authResult.error || 'Incorrect password. Please enter your authorized account password.'
      );
      return;
    }
    // Clear plaintext password from React state immediately after hash verification
    setRollbackPassword('');
    setRollbackAuthError(null);
    setRollbackModalStep('confirm');
  };

  const handleConfirmRollbackExecute = async () => {
    if (!canUseLocalUpdates || rollbackModalStep !== 'confirm') return;
    closeRollbackModal();
    setFormError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const res = await rollbackLastOfflineUpdate(currentUser.role, {
        actorName: currentUser.name,
        actorRole: currentUser.role,
        branchId: currentUser.branchId,
        reason: `${currentUser.name} (${currentUser.role}) confirmed password-verified rollback.`,
      });
      if (res.ok) {
        erpStore.addAuditLog(
          'ROLLBACK_SOFTWARE_UPDATE',
          'settings',
          `v${res.restoredVersion || ''}`,
          `Password-verified rollback to verified backup v${res.restoredVersion} (Build ${res.restoredBuildNumber}) with pre-rollback safety backup`,
          currentUser.name,
          currentUser.role,
          currentUser.branchId
        );
        setStatusMessage(
          `Rolled back safely to v${res.restoredVersion} (Build ${res.restoredBuildNumber}). Pre-rollback safety backup was created and all business data is intact. Click Restart Application to load the restored version.`
        );
      } else {
        setFormError(res.error || 'Rollback failed.');
      }
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleRestartApp = async () => {
    setFormError(null);
    setBusyAction(true);
    try {
      const res = await restartApplication();
      if (!res.ok && res.error) {
        setFormError(res.error);
      }
    } finally {
      setBusyAction(false);
    }
  };

  const latest = updater.latestRelease;
  const versionSummary = resolveUpdateVersionSummary(updater);
  const installedVersion = versionSummary.installedVersion;
  const displayLatestVersion = versionSummary.latestAvailableVersion;
  const availableVer = versionSummary.newerAvailableVersion;
  const isNewerAvailable = versionSummary.hasNewerVersion;
  const desktopAvailableVer =
    updater.desktopStatus?.availableVersion &&
    isValidSemver(updater.desktopStatus.availableVersion) &&
    compareSemver(updater.desktopStatus.availableVersion, installedVersion) > 0
      ? updater.desktopStatus.availableVersion
      : '';
  const showCloudReleaseInfo = Boolean(
    latest && (versionSummary.isCloudReleaseNewer || versionSummary.isCloudReleaseSame)
  );
  const nextSuggestedVersion = (() => {
    const parts = installedVersion.split('.').map((n) => Number.parseInt(n, 10) || 0);
    return `${parts[0] || 1}.${parts[1] || 0}.${(parts[2] || 0) + 1}`;
  })();

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Top Action Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <RefreshCw className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
            {t('Software Update Center (Online · Offline ZIP · Offline EXE)')}
          </h3>
          <p className="text-slate-500 dark:text-slate-400 mt-1">
            {t('Professional multi-mode update manager with integrity checks, pre-update safety backups, and automatic rollback protection. Zero ERP data is ever overwritten.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busyAction || updater.phase === 'checking' || updater.phase === 'downloading'}
            onClick={() => void handleManualCheck()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black text-xs shadow-sm transition"
          >
            {updater.phase === 'checking' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            {updater.phase === 'checking' ? t('Checking...') : t('Check Online Update')}
          </button>

          <button
            type="button"
            disabled={busyAction || offlineBusy}
            onClick={() => void handleRestartApp()}
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl font-black text-xs shadow-sm transition ${
              updater.restartRequired
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse'
                : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Power className="w-4 h-4" />
            {updater.restartRequired ? t('Restart to Apply Update') : t('Restart Application')}
          </button>
        </div>
      </div>

      {/* Status / Error Alerts */}
      {statusMessage && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{statusMessage}</span>
        </div>
      )}

      {(formError || updater.errorMessage) && (
        <div
          data-testid="update-center-failure-details"
          className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700/60 text-rose-800 dark:text-rose-200 font-bold flex flex-wrap items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div className="min-w-0">
              <div>{formError || updater.errorMessage}</div>
              <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300 mt-0.5">
                {updater.diagnosticCode ? `[${updater.diagnosticCode}] ` : ''}
                {t('Safety Fallback Active: Your existing ERP version continues running normally with zero data loss.')}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleManualCheck()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-black text-[11px] shrink-0 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('Retry')}
          </button>
        </div>
      )}

      {/* 4-Card Update Center Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            <Monitor className="w-3.5 h-3.5 text-[#7D1747] dark:text-[#E9B7C8]" />
            {t('Current Installed Version')}
          </div>
          <div
            data-testid="update-center-installed-version"
            className="text-xl font-mono font-black text-slate-900 dark:text-white mt-1 ltr-keep"
          >
            v{installedVersion}
          </div>
          <div
            data-testid="update-center-build-number"
            className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 ltr-keep"
          >
            Build: <strong>{updater.buildNumber}</strong>
          </div>
          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 ltr-keep">
            {updater.activeBundleMode === 'live-update'
              ? updater.lastUpdateMethod === 'online' ||
                isOnlineZipHistoryEntry(updater.updateHistory.find((h) => h.status === 'installed'))
                ? 'Online Update Live Bundle'
                : 'Offline ZIP Live Bundle'
              : APP_ID}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-200 dark:border-slate-700">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-cyan-700 dark:text-slate-300">
            <Cloud className="w-3.5 h-3.5" />
            {t('Latest Available Version')}
          </div>
          <div
            data-testid="update-center-latest-version"
            className="text-xl font-mono font-black text-slate-900 dark:text-white mt-1 ltr-keep"
          >
            v{displayLatestVersion}
          </div>
          <div
            data-testid="update-center-latest-status"
            className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5"
          >
            {isNewerAvailable
              ? t('Update Available — ready to download')
              : updater.phase === 'error' || Boolean(updater.cloudCheckError)
                ? t('Release metadata unavailable — check error notice above')
                : versionSummary.isCloudRolloutPaused && latest
                  ? `v${latest.version} ${t('rollout paused')}`
                  : t('Up to date')}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
            <History className="w-3.5 h-3.5" />
            {t('Last Update Date')}
          </div>
          <div className="text-sm font-mono font-black text-slate-900 dark:text-white mt-1.5 ltr-keep">
            {updater.lastUpdateDate
              ? new Date(updater.lastUpdateDate).toLocaleString()
              : updater.installedReleaseDate || 'Initial Build'}
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 uppercase font-bold">
            {updater.lastUpdateMethod
              ? `Method: ${updater.lastUpdateMethod}`
              : t('Base Installation')}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            {t('Backup & Data Protection')}
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white mt-1.5 flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                updater.backupStatus === 'ready' || updater.backupStatus === 'restored'
                  ? 'bg-emerald-500'
                  : 'bg-slate-400'
              }`}
            />
            {updater.backupStatus === 'ready'
              ? `${updater.backupCount} Safe Backup${updater.backupCount === 1 ? '' : 's'} Ready`
              : updater.backupStatus === 'restored'
                ? t('Restored from Backup')
                : t('Auto-Backup On Next Update')}
          </div>
          <div className="text-[10px] text-slate-600 dark:text-slate-300 mt-0.5">
            {updater.lastBackupAt
              ? `Last: ${new Date(updater.lastBackupAt).toLocaleString()}`
              : t('IndexedDB, SQLite & Firestore never touched')}
          </div>
        </div>
      </div>

      {/* Live Verification, Installation & Rollback Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          data-testid="update-center-verification-status"
          className="px-4 py-3 rounded-xl bg-white/80 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
        >
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              {t('Verification Status')}
            </div>
            <div className="font-black text-xs text-slate-900 dark:text-white mt-0.5">
              {updater.verificationStatus === 'verified-sha512'
                ? t('SHA-512 Verified (EXE)')
                : updater.verificationStatus === 'verified-sha256'
                  ? t('SHA-256 Verified (ZIP)')
                  : updater.verificationStatus === 'failed'
                    ? t('Integrity Check Failed')
                    : t('HTTPS + SHA-512 / SHA-256 Ready')}
            </div>
          </div>
          <ShieldCheck
            className={`w-4 h-4 shrink-0 ${
              updater.verificationStatus === 'failed'
                ? 'text-rose-600'
                : updater.verificationStatus === 'verified-sha512' ||
                    updater.verificationStatus === 'verified-sha256'
                  ? 'text-emerald-600'
                  : 'text-slate-400'
            }`}
          />
        </div>

        <div
          data-testid="update-center-installation-status"
          className="px-4 py-3 rounded-xl bg-white/80 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
        >
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              {t('Installation Status')}
            </div>
            <div className="font-black text-xs text-slate-900 dark:text-white mt-0.5 capitalize">
              {updater.restartRequired
                ? t('Installed — Restart Required')
                : updater.phase === 'downloading'
                  ? `${t('Downloading')} (${updater.progressPercent.toFixed(0)}%)`
                  : updater.phase === 'downloaded'
                    ? t('Downloaded & Verified — Ready to Install')
                    : updater.phase === 'installing'
                      ? t('Installing Update...')
                      : updater.phase === 'checking'
                        ? t('Checking Update Server...')
                        : updater.phase === 'error'
                          ? t('Blocked / Failed — Existing Version Active')
                          : t('Ready & Idle')}
            </div>
          </div>
          <RefreshCw
            className={`w-4 h-4 shrink-0 ${
              updater.phase === 'checking' || updater.phase === 'downloading' || updater.phase === 'installing'
                ? 'animate-spin text-[#7D1747] dark:text-[#E9B7C8]'
                : updater.phase === 'error'
                  ? 'text-rose-500'
                  : 'text-emerald-600'
            }`}
          />
        </div>

        <div
          data-testid="update-center-rollback-status"
          className="px-4 py-3 rounded-xl bg-white/80 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
        >
          <div>
            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
              {t('Rollback Status')}
            </div>
            <div className="font-black text-xs text-slate-900 dark:text-white mt-0.5">
              {updater.backupStatus === 'restored'
                ? t('Restored to Previous Version')
                : updater.backupCount > 0
                  ? `${t('Protected')} (${updater.backupCount} ${t('Backup')}${updater.backupCount === 1 ? '' : 's'})`
                  : t('Auto-Rollback Armed')}
            </div>
          </div>
          <RotateCcw className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
        </div>
      </div>

      {/* Three Independent Update Method Selector Tabs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('online')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition ${
            activeTab === 'online'
              ? 'bg-white dark:bg-slate-950 text-cyan-700 dark:text-cyan-300 shadow-sm border border-cyan-300 dark:border-cyan-700/70'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Cloud className="w-4 h-4" />
          <span>1. {t('Online Update')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('offline-zip')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition ${
            activeTab === 'offline-zip'
              ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-300 shadow-sm border border-emerald-300 dark:border-emerald-700/70'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Archive className="w-4 h-4" />
          <span>2. {t('Offline ZIP Update (USB)')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('offline-exe')}
          className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition ${
            activeTab === 'offline-exe'
              ? 'bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 shadow-sm border border-indigo-300 dark:border-indigo-700/70'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Cpu className="w-4 h-4" />
          <span>3. {t('Offline EXE Update (USB)')}</span>
        </button>
      </div>

      {/* Offline Progress Indicator (shared across ZIP & EXE methods) */}
      {activeTab !== 'online' && updater.offlineProgress.stage !== 'idle' && (
        <div
          className={`p-4 rounded-2xl border space-y-2 ${
            updater.offlineProgress.stage === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
              : updater.offlineProgress.stage === 'completed'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                : 'bg-cyan-50 dark:bg-cyan-950/30 border-cyan-200 dark:border-cyan-800'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-black text-xs">
            <span className="flex items-center gap-2 text-slate-900 dark:text-white">
              {updater.offlineProgress.stage === 'completed' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : updater.offlineProgress.stage === 'error' ? (
                <XCircle className="w-4 h-4 text-rose-600" />
              ) : (
                <Loader2 className="w-4 h-4 animate-spin text-cyan-600" />
              )}
              {updater.offlineProgress.message}
            </span>
            <span className="font-mono">{updater.offlineProgress.percent}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                updater.offlineProgress.stage === 'error'
                  ? 'bg-rose-500'
                  : updater.offlineProgress.stage === 'completed'
                    ? 'bg-emerald-500'
                    : 'bg-cyan-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, updater.offlineProgress.percent))}%` }}
            />
          </div>
        </div>
      )}

      {/* TAB 2: OFFLINE ZIP UPDATE PANEL (ZERO INTERNET / ZERO FIREBASE REQUIRED) */}
      {activeTab === 'offline-zip' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-emerald-200 dark:border-emerald-800/70 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Archive className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {t('Offline ZIP Update (USB / Pen Drive / Local Share)')}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {t('Works 100% offline with NO internet or Firebase connection. Validates every file SHA-256 hash, creates an automatic backup, installs safely, and automatically rolls back if anything fails.')}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 font-bold text-[10px]">
              <Usb className="w-3.5 h-3.5" />
              {t('No Internet Required')}
            </span>
          </div>

          {!canUseLocalUpdates ? (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-bold flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              {t('An active authenticated employee account is required to install Offline ZIP software updates.')}
            </div>
          ) : (
            <>
              {!isAdmin && (
                <div className="p-3 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/70 text-[11px] text-cyan-900 dark:text-cyan-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                    <span>
                      <strong>{t('Authorized Branch Staff Update Access')}:</strong>{' '}
                      {currentUser.name} ({currentUser.role}) · {assignedBranchName} —{' '}
                      {t('You can download, verify (SHA-256), and install Offline ZIP updates on this computer without Admin password. Admin ERP controls & other branches remain protected.')}
                    </span>
                  </div>
                </div>
              )}

              {availableZip && (
                <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="text-[10px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5" />
                      {t('Latest Verified Offline ZIP Ready to Download (Online)')}
                    </div>
                    <div className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate ltr-keep">
                      {availableZip.fileName}{' '}
                      <span className="font-sans font-semibold text-slate-500 dark:text-slate-400">
                        (v{availableZip.version} · Build {availableZip.buildNumber} · {formatBytes(availableZip.sizeBytes)})
                      </span>
                    </div>
                    {availableZip.sha256 && (
                      <div className="font-mono text-[10px] text-slate-600 dark:text-slate-400 break-all ltr-keep">
                        SHA-256: {availableZip.sha256}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={availableZip.downloadUrl}
                      download={availableZip.fileName}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs transition shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('Download Offline ZIP')}
                    </a>
                    {availableZip.sha256Url && (
                      <a
                        href={availableZip.sha256Url}
                        download={`${availableZip.fileName}.sha256`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold text-[11px] transition"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                        .sha256
                      </a>
                    )}
                  </div>
                </div>
              )}
              <input
                ref={zipFileInputRef}
                type="file"
                accept=".zip,application/zip"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  e.target.value = '';
                  if (!file) return;
                  setSelectedZipFile(file);
                  setSelectedZipPath(file.name);
                  clearOfflineValidation('zip');
                }}
              />

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      {t('Selected Offline ZIP Package')}
                    </div>
                    <div className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate ltr-keep mt-0.5">
                      {selectedZipPath || t('No .zip update package selected yet')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={offlineBusy}
                      onClick={() => void handleSelectOfflineZip()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs transition"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {t('Select Update File (.zip)')}
                    </button>

                    <button
                      type="button"
                      disabled={offlineBusy || (!selectedZipPath && !selectedZipFile)}
                      onClick={() => void handleValidateOfflineZip()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs transition"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {t('Validate Update Package')}
                    </button>

                    <button
                      type="button"
                      disabled={offlineBusy || !updater.offlineZipValidation?.ok}
                      onClick={() => void handleInstallOfflineZip()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs transition shadow-sm"
                    >
                      {offlineBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      {t('Install Update Safely')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Validation Checklist */}
              {updater.offlineZipValidation && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-black text-xs text-slate-900 dark:text-white flex items-center gap-2">
                      {updater.offlineZipValidation.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600" />
                      )}
                      {updater.offlineZipValidation.ok
                        ? `Package Verified: v${updater.offlineZipValidation.manifest?.version} (Build ${updater.offlineZipValidation.manifest?.buildNumber})`
                        : 'Package Validation Failed'}
                    </div>
                    {updater.offlineZipValidation.packageSha256 && (
                      <span className="font-mono text-[10px] text-slate-500 ltr-keep">
                        SHA-256: {updater.offlineZipValidation.packageSha256.slice(0, 20)}...
                      </span>
                    )}
                  </div>

                  {updater.offlineZipValidation.manifest?.releaseNotes && (
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                      <strong>{t('Release Notes')}:</strong> {updater.offlineZipValidation.manifest.releaseNotes}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {updater.offlineZipValidation.checks.map((chk) => (
                      <div
                        key={chk.key}
                        className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                          chk.passed
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                            : 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/60'
                        }`}
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{chk.label}</div>
                          <div className="text-slate-600 dark:text-slate-300">{chk.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {updater.offlineZipValidation.warnings.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                      {updater.offlineZipValidation.warnings.join(' ')}
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">{t('How to generate a USB ZIP package')}:</strong>{' '}
                <code className="font-mono px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 ltr-keep">
                  npm run desktop:package-zip
                </code>{' '}
                — {t('copies both .zip and .zip.sha256 into release/ for USB transfer.')}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: OFFLINE EXE UPDATE PANEL (ZERO INTERNET / PRESERVES %APPDATA% & DATABASE) */}
      {activeTab === 'offline-exe' && (
        <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-indigo-200 dark:border-indigo-800/70 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                {t('Offline EXE Update (Windows Installer from USB / Local Drive)')}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {t('Select a local MY ERP SHOP .exe installer without internet. Automatically detects your existing installation, creates a safety backup, preserves %APPDATA% / IndexedDB / SQLite / Firestore data, and launches the upgrade cleanly.')}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 font-bold text-[10px]">
              <HardDrive className="w-3.5 h-3.5" />
              {t('In-Place Upgrade · Data Safe')}
            </span>
          </div>

          {!isAdmin ? (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-bold flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              {t('Only Administrators can launch Offline EXE software installers.')}
            </div>
          ) : (
            <>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">
                      {t('Detected Existing Installation')}
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 break-all ltr-keep">
                      {updater.existingInstallPath || (updater.isDesktopApp ? 'Windows Desktop Install' : 'Open Windows Desktop App to detect path')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">
                      {t('Protected User Data Directory (%APPDATA%)')}
                    </span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-300 break-all ltr-keep">
                      {updater.userDataPath || 'Preserved automatically (deleteAppDataOnUninstall: false)'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      {t('Selected Windows Installer (.exe)')}
                    </div>
                    <div className="font-mono font-bold text-xs text-slate-900 dark:text-white truncate ltr-keep mt-0.5">
                      {selectedExePath || t('No .exe installer selected yet')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={offlineBusy}
                      onClick={() => void handleSelectOfflineExe()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs transition"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      {t('Select Installer (.exe)')}
                    </button>

                    <button
                      type="button"
                      disabled={offlineBusy || !selectedExePath}
                      onClick={() => void handleValidateOfflineExe()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs transition"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {t('Validate Installer')}
                    </button>

                    <button
                      type="button"
                      disabled={offlineBusy || !updater.offlineExeValidation?.ok}
                      onClick={() => void handleInstallOfflineExe()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-black text-xs transition shadow-sm"
                    >
                      {offlineBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Cpu className="w-3.5 h-3.5" />
                      )}
                      {t('Backup & Run EXE Installer')}
                    </button>
                  </div>
                </div>
              </div>

              {updater.offlineExeValidation && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-black text-xs text-slate-900 dark:text-white flex items-center gap-2">
                      {updater.offlineExeValidation.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <XCircle className="w-4 h-4 text-rose-600" />
                      )}
                      {updater.offlineExeValidation.ok
                        ? `Installer Verified: ${updater.offlineExeValidation.fileName}${
                            updater.offlineExeValidation.detectedVersion !== 'unknown'
                              ? ` (v${updater.offlineExeValidation.detectedVersion})`
                              : ''
                          }`
                        : 'Installer Validation Failed'}
                    </div>
                    {updater.offlineExeValidation.sha256 && (
                      <span className="font-mono text-[10px] text-slate-500 ltr-keep">
                        SHA-256: {updater.offlineExeValidation.sha256.slice(0, 20)}...
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {updater.offlineExeValidation.checks.map((chk) => (
                      <div
                        key={chk.key}
                        className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                          chk.passed
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                            : 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/60'
                        }`}
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{chk.label}</div>
                          <div className="text-slate-600 dark:text-slate-300">{chk.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {updater.offlineExeValidation.warnings.length > 0 && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200">
                      {updater.offlineExeValidation.warnings.join(' ')}
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">{t('Tip for USB EXE distribution')}:</strong>{' '}
                {t('Copy both MY-ERP-SHOP-Setup-X.Y.Z-x64.exe and latest.yml onto your pen drive so the validator can verify the exact SHA-512 hash completely offline.')}
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 1: ONLINE UPDATE CHANNEL (EXISTING CLOUD + ELECTRON AUTO-UPDATER) */}
      {activeTab === 'online' && (
      <div className="space-y-6">
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Cloud className="w-4 h-4 text-cyan-600 dark:text-slate-300" />
              <h4 className="font-black text-sm text-slate-900 dark:text-white">
                {showCloudReleaseInfo && latest
                  ? `${latest.title || `MY ERP SHOP v${latest.version}`} (v${latest.version})`
                  : desktopAvailableVer
                    ? `MY ERP SHOP v${desktopAvailableVer} (latest.yml)`
                    : `MY ERP SHOP v${installedVersion}`}
              </h4>
              {showCloudReleaseInfo && latest ? (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                    latest.status === 'active'
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {versionSummary.isCloudReleaseSame ? t('Up to Date') : latest.status}
                </span>
              ) : !desktopAvailableVer ? (
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase">
                  {t('Up to Date')}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 text-[10px] font-black uppercase">
                  latest.yml
                </span>
              )}
              {showCloudReleaseInfo && latest?.mandatory && versionSummary.isCloudReleaseNewer && (
                <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase">
                  {t('Recommended / Mandatory')}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap gap-3">
              <span>
                {t('Update Server')}:{' '}
                <strong className="font-mono ltr-keep">
                  {updater.desktopStatus?.feedUrl || latest?.feedUrl || DEFAULT_UPDATE_FEED_URL}
                </strong>
              </span>
              {updater.lastCheckedAt && (
                <span>
                  {t('Last Checked')}:{' '}
                  <strong className="font-mono ltr-keep">
                    {new Date(updater.lastCheckedAt).toLocaleString()}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {updater.phase === 'downloaded' ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleInstall()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-sm transition"
              >
                <RefreshCw className="w-4 h-4" />
                {t('Install & Restart')} (v{availableVer})
              </button>
            ) : isNewerAvailable ? (
              <>
                <button
                  type="button"
                  disabled={busyAction || updater.phase === 'downloading' || updater.phase === 'installing'}
                  onClick={() => void handleOneClickUpdate()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs shadow-sm transition"
                >
                  {updater.phase === 'downloading' || updater.phase === 'installing' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  {updater.phase === 'downloading'
                    ? `${t('Updating')} ${updater.progressPercent.toFixed(0)}%`
                    : `${t('Update & Restart')} v${availableVer}`}
                </button>
                {updater.hostedOnlineZip &&
                  compareSemver(updater.hostedOnlineZip.version, installedVersion) > 0 && (
                    <button
                      type="button"
                      disabled={busyAction || updater.phase === 'downloading'}
                      onClick={() => void handleDownloadOnlineZip()}
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition"
                    >
                      <Archive className="w-4 h-4" />
                      {t('Fast Online ZIP Update')} v{updater.hostedOnlineZip.version}
                    </button>
                  )}
                <button
                  type="button"
                  disabled={busyAction || updater.phase === 'downloading'}
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition"
                >
                  {updater.phase === 'downloading' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  {updater.phase === 'downloading'
                    ? `${t('Downloading')} ${updater.progressPercent.toFixed(0)}%`
                    : `${t('Download Update')} v${availableVer}`}
                </button>
              </>
            ) : updater.phase === 'error' ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold text-xs">
                <AlertTriangle className="w-4 h-4" />
                {t('Update Feed Error')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4" />
                {t('Up to Date')}
              </span>
            )}
          </div>
        </div>

        {/* Live Download Progress Bar */}
        {updater.phase === 'downloading' && (
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-blue-800 dark:text-blue-200">
              <span>{t('Downloading verified Windows update package...')}</span>
              <span className="font-mono ltr-keep">
                {updater.progressPercent.toFixed(1)}% ({formatBytes(updater.transferredBytes)} /{' '}
                {formatBytes(updater.totalBytes)})
                {updater.bytesPerSecond > 0 ? ` · ${formatBytes(updater.bytesPerSecond)}/s` : ''}
              </span>
            </div>
            <div className="w-full h-2.5 bg-blue-200 dark:bg-blue-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 dark:bg-cyan-400 transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, updater.progressPercent))}%` }}
              />
            </div>
          </div>
        )}

        {/* Clear Unsigned In-House Windows Security Notice (No Paid Code Signing Cert Required) */}
        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong>{t('In-House Verified Installer (SHA-512 / SHA-256)')}:</strong>{' '}
            {t('MY ERP SHOP uses HTTPS + cryptographic SHA-512 (EXE) and SHA-256 (ZIP) verification without requiring a paid Windows Code Signing certificate. If Windows SmartScreen displays "Windows protected your PC" when running the EXE installer, click "More info" -> "Run anyway".')}
          </div>
        </div>

        {/* Release Notes & Verification Metadata */}
        {showCloudReleaseInfo && latest ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-700">
            <div className="lg:col-span-2 space-y-1.5">
              <div className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
                {t('Release Notes')} — v{latest.version}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-pre-wrap text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
                {latest.releaseNotes}
              </div>
            </div>
            <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
              <div className="font-black uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {t('Security Verification')}
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Publisher')}:</span>
                <span className="font-bold text-slate-900 dark:text-white">{latest.publisherName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Integrity Check')}:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                  {latest.signatureRequired ? t('Signed + SHA-512') : t('HTTPS + SHA-512')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Package Size')}:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                  {latest.fileSizeBytes > 0 ? formatBytes(latest.fileSizeBytes) : t('Auto-detected')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Published By')}:</span>
                <span className="font-bold text-slate-900 dark:text-white">{latest.publishedBy}</span>
              </div>
              {latest.sha512 && (
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">SHA-512 Checksum:</span>
                  <code className="text-[10px] font-mono text-slate-700 dark:text-slate-300 break-all ltr-keep">
                    {latest.sha512.slice(0, 48)}...
                  </code>
                </div>
              )}
            </div>
          </div>
        ) : desktopAvailableVer ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-700">
            <div className="lg:col-span-2 space-y-1.5">
              <div className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
                {t('Detected from Update Server (latest.yml)')} — v{desktopAvailableVer}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-pre-wrap text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
                {updater.desktopStatus?.releaseNotes ||
                  t('Verified Windows installer detected on the update server. Click Download Update to install safely.')}
              </div>
            </div>
            <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
              <div className="font-black uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {t('Security Verification')}
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Package Size')}:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                  {updater.desktopStatus?.totalBytes
                    ? formatBytes(updater.desktopStatus.totalBytes)
                    : t('Auto-detected')}
                </span>
              </div>
              {updater.desktopStatus?.verifiedSha512 && (
                <div className="pt-1 border-t border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 block">SHA-512 Checksum:</span>
                  <code className="text-[10px] font-mono text-slate-700 dark:text-slate-300 break-all ltr-keep">
                    {updater.desktopStatus.verifiedSha512.slice(0, 48)}...
                  </code>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-700">
            <div className="lg:col-span-2 space-y-1.5">
              <div className="text-[11px] font-black uppercase text-slate-600 dark:text-slate-300">
                {t('Installed Release Information')} — v{installedVersion}
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 whitespace-pre-wrap text-slate-700 dark:text-slate-200 leading-relaxed font-medium">
                {updater.installedReleaseNotes ||
                  `MY ERP SHOP v${installedVersion} is up to date and running safely.`}
              </div>
            </div>
            <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
              <div className="font-black uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {t('Version & Integrity Status')}
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Active Version')}:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">v{installedVersion}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Build Number')}:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">{updater.buildNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Release Date')}:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                  {updater.installedReleaseDate || '-'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t('Verification')}:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">HTTPS + SHA-512</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ADMIN-ONLY VERSION CONTROL & RELEASE PUBLISHER */}
      {isAdmin && (
        <div className="space-y-5 pt-2">
          <form
            onSubmit={handlePublishRelease}
            className="p-5 rounded-2xl bg-white dark:bg-slate-950 border-2 border-cyan-200 dark:border-cyan-900/60 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <UploadCloud className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  {t('Admin Release & Version Control — Publish New Update')}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('After deploying your signed Windows build to Firebase Hosting, register the version & release notes here to notify all branch PCs.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReleaseGuide((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
              >
                <Terminal className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                {showReleaseGuide ? t('Hide Build & Release Guide') : t('Build & Release Guide')}
              </button>
            </div>

            {showReleaseGuide && (
              <div className="p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] space-y-2 ltr-keep">
                <div className="font-bold text-cyan-400 flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4" />
                  Windows Build → SHA-512 Verification → Firebase Hosting Release Workflow
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-200">
                  <li>Windows Build PC पर Node 20.19+ / 22 LTS और <code>npm install</code> सुनिश्चित करें।</li>
                  <li>वैकल्पिक Code Signing Certificate हो तो सेट करें: <code>$env:CSC_LINK="C:\certs\cert.pfx"</code> (अन्यथा Unsigned In-House + SHA-512 मोड चलेगा)</li>
                  <li>बिल्ड, SHA-512 व blockmap वेरिफ़ाई चलाएं: <code>npm run desktop:release -- --version {installedVersion}</code></li>
                  <li>Deploy से पहले Hosting Permission जाँचें: <code>npm run desktop:release -- --check-hosting</code></li>
                  <li>Permission पास होने पर Deploy करें: <code>npm run desktop:release -- --version {installedVersion} --skip-build --deploy</code></li>
                  <li>टर्मिनल में प्रिंट हुआ <code>SHA-512</code> और <code>Download URL</code> नीचे पेस्ट करें और <strong>Publish Release</strong> दबाएं।</li>
                </ol>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Version Number (X.Y.Z)')} *
                </label>
                <input
                  type="text"
                  required
                  placeholder={nextSuggestedVersion}
                  value={newVersion}
                  onChange={(e) => setNewVersion(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-white ltr-keep"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Release Title')}
                </label>
                <input
                  type="text"
                  placeholder={`MY ERP SHOP v${nextSuggestedVersion} — Auto-Update & POS Stability`}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Installer Size (MB)')}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  placeholder="85.4"
                  value={newFileSizeMb}
                  onChange={(e) => setNewFileSizeMb(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-white ltr-keep"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('HTTPS Update Feed URL (Firebase Hosting)')} *
                </label>
                <input
                  type="url"
                  required
                  value={newFeedUrl}
                  onChange={(e) => setNewFeedUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-white ltr-keep"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Installer Download URL (HTTPS)')} *
                </label>
                <input
                  type="url"
                  required
                  placeholder={`${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Setup-${nextSuggestedVersion}-x64.exe`}
                  value={newDownloadUrl}
                  onChange={(e) => setNewDownloadUrl(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-white ltr-keep"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('SHA-512 Checksum (from latest.yml)')}
                </label>
                <input
                  type="text"
                  placeholder="Paste sha512 string from release script output"
                  value={newSha512}
                  onChange={(e) => setNewSha512(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-slate-900 dark:text-white ltr-keep"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Authorized Publisher Name')}
                </label>
                <input
                  type="text"
                  value={newPublisherName}
                  onChange={(e) => setNewPublisherName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('Release Notes (What is New / Fixed)')} *
              </label>
              <textarea
                rows={3}
                required
                placeholder="- Improved Daily Cash Closing accuracy&#10;- Faster barcode scanning & receipt printing"
                value={newReleaseNotes}
                onChange={(e) => setNewReleaseNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newSignatureRequired}
                    onChange={(e) => setNewSignatureRequired(e.target.checked)}
                    className="rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                  />
                  {t('Require Digitally Signed Update')}
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={newMandatory}
                    onChange={(e) => setNewMandatory(e.target.checked)}
                    className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                  />
                  {t('Mark as Priority / Mandatory Update')}
                </label>
              </div>

              <button
                type="submit"
                disabled={busyAction}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black text-xs shadow transition"
              >
                {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
                {t('Publish Release to All Branches')}
              </button>
            </div>
          </form>

          {/* Release History & Rollback Control */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-slate-500" />
                {t('Release History & Rollback Control')}
              </h4>
              <button
                type="button"
                disabled={loadingHistory}
                onClick={() => void loadHistory()}
                className="text-[11px] font-bold text-cyan-700 dark:text-cyan-400 hover:underline flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${loadingHistory ? 'animate-spin' : ''}`} />
                {t('Refresh')}
              </button>
            </div>

            {history.length === 0 ? (
              <div className="text-slate-500 dark:text-slate-400 py-4 text-center">
                {loadingHistory ? t('Loading release history...') : t('No releases recorded yet.')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                      <th className="py-2 pr-3">{t('Version')}</th>
                      <th className="py-2 pr-3">{t('Status')}</th>
                      <th className="py-2 pr-3">{t('Release Notes')}</th>
                      <th className="py-2 pr-3">{t('Published')}</th>
                      <th className="py-2 text-right">{t('Version Control')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {history.map((rel) => {
                      const relCmp = compareSemver(rel.version, installedVersion);
                      const isOlderThanInstalled = relCmp < 0;
                      const isCurrentPointer = latest?.version === rel.version && !isOlderThanInstalled;
                      return (
                        <tr key={rel.id} className="align-top">
                          <td className="py-2.5 pr-3 font-mono font-black text-slate-900 dark:text-white ltr-keep whitespace-nowrap">
                            v{rel.version}
                            {isCurrentPointer && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 text-[9px] font-black uppercase">
                                {t('LIVE')}
                              </span>
                            )}
                            {relCmp === 0 && !isCurrentPointer && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[9px] font-black uppercase">
                                {t('INSTALLED')}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                isOlderThanInstalled
                                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  : rel.status === 'active'
                                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {isOlderThanInstalled ? t('Archived') : rel.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300 max-w-md whitespace-pre-wrap">
                            <div className="font-bold text-slate-800 dark:text-slate-100">{rel.title}</div>
                            <div className="text-[11px]">{rel.releaseNotes}</div>
                          </td>
                          <td className="py-2.5 pr-3 text-[11px] text-slate-500 whitespace-nowrap">
                            <div>{rel.publishedBy}</div>
                            <div className="font-mono text-[10px] ltr-keep">
                              {rel.publishedAt ? new Date(rel.publishedAt).toLocaleDateString() : '-'}
                            </div>
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {isCurrentPointer ? (
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleTogglePause(rel)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 text-amber-800 dark:text-amber-300 font-bold text-[11px]"
                                >
                                  {rel.status === 'paused' ? (
                                    <>
                                      <PlayCircle className="w-3.5 h-3.5" /> {t('Resume')}
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="w-3.5 h-3.5" /> {t('Pause')}
                                    </>
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleActivateVersion(rel)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" /> {t('Rollback / Set Live')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
      )}

      {/* Unified Local Installation History & Pre-Update Backup Rollback */}
      <div className="p-5 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              {t('Installation History & Rollback Protection')} ({updater.updateHistory.length})
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t('Tracks all Online, Offline ZIP, and Offline EXE installations on this computer along with automatic rollback events.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={offlineBusy}
              onClick={() => void refreshOfflineUpdateState()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('Refresh')}
            </button>
            {canUseLocalUpdates && updater.backupCount > 0 && (
              <button
                type="button"
                disabled={offlineBusy}
                onClick={openRollbackModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700/60 font-bold text-[11px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('Rollback to Previous Backup')}
              </button>
            )}
          </div>
        </div>

        {updater.updateHistory.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[11px]">
            {t('No local installations or rollbacks recorded yet. Installed Online, Offline ZIP, and Offline EXE updates will appear here automatically.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                  <th className="py-2 pr-3">{t('Date / Time')}</th>
                  <th className="py-2 pr-3">{t('Method')}</th>
                  <th className="py-2 pr-3">{t('Version Transition')}</th>
                  <th className="py-2 pr-3">{t('Status')}</th>
                  <th className="py-2">{t('Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {updater.updateHistory.slice(0, 15).map((item) => {
                  const isOnlineEntry =
                    item.method !== 'offline-exe' &&
                    (isOnlineZipHistoryEntry(item) ||
                      (item.method === 'offline-zip' && isOnlineZipInstalledVersion(item.toVersion)));
                  const effectiveMethod = isOnlineEntry ? 'online' : item.method;
                  const effectiveMessage =
                    effectiveMethod === 'online' && item.method === 'offline-zip'
                      ? /^Offline ZIP\b/i.test(String(item.message || ''))
                        ? String(item.message).replace(/^Offline ZIP\b/i, 'Online Update ZIP')
                        : `Online Update ZIP v${item.toVersion}${item.toBuildNumber ? ` (Build ${item.toBuildNumber})` : ''} installed and verified.`
                      : item.message;
                  return (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap ltr-keep">
                      {new Date(item.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 font-bold uppercase whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] ${
                          effectiveMethod === 'offline-zip'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : effectiveMethod === 'offline-exe'
                              ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                              : 'bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300'
                        }`}
                      >
                        {effectiveMethod}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap ltr-keep">
                      v{item.fromVersion} -&gt; v{item.toVersion}
                      {item.toBuildNumber ? (
                        <span className="text-[10px] font-normal text-slate-500 ml-1">
                          ({item.toBuildNumber})
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                          item.status === 'installed'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            : item.status === 'rolled-back'
                              ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                              : item.status === 'pending-installer'
                                ? 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                                : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">{effectiveMessage}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Desktop Update Logs & Diagnostics */}
      <div className="rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-900/60 transition"
        >
          <span className="font-black text-xs text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-500" />
            {t('Desktop Update Logs & Diagnostics')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            {showLogs ? t('Hide') : t('View Logs')}
            {showLogs ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        {showLogs && (
          <div className="px-5 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="text-slate-500 dark:text-slate-400 space-y-0.5">
                <div>
                  {t('Runtime')}:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {updater.isDesktopApp
                      ? updater.isPackagedDesktop
                        ? 'Packaged Windows Desktop (Auto-Update Active)'
                        : 'Electron Desktop Shell (Dev Mode)'
                      : 'Web Browser Mode'}
                  </strong>
                </div>
                {updaterLogs?.logFilePath && (
                  <div className="font-mono text-[10px] ltr-keep break-all">
                    Log File: {updaterLogs.logFilePath}
                  </div>
                )}
              </div>
              {updater.isDesktopApp && (
                <button
                  type="button"
                  disabled={loadingLogs}
                  onClick={() => void loadUpdaterLogs()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
                  {t('Refresh Logs')}
                </button>
              )}
            </div>

            {!updater.isDesktopApp ? (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[11px]">
                {t('Persistent updater logs (%APPDATA%\\MY ERP SHOP\\logs\\updater.log) are recorded automatically inside the installed Windows Desktop App.')}
              </div>
            ) : loadingLogs ? (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-500 text-[11px] flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t('Loading updater logs...')}
              </div>
            ) : updaterLogs && updaterLogs.entries.length > 0 ? (
              <div className="max-h-56 overflow-y-auto rounded-xl bg-slate-950 text-slate-200 p-3 font-mono text-[10px] space-y-1 ltr-keep">
                {updaterLogs.entries.slice(-60).map((entry, idx) => (
                  <div key={`${entry.timestamp}-${idx}`} className="leading-snug break-all">
                    <span className="text-slate-500">[{entry.timestamp}]</span>{' '}
                    <span
                      className={
                        entry.level === 'error'
                          ? 'text-rose-400 font-bold'
                          : entry.level === 'warn'
                          ? 'text-amber-300 font-bold'
                          : 'text-cyan-400 font-bold'
                      }
                    >
                      [{entry.level.toUpperCase()}]
                    </span>{' '}
                    <span>{entry.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-[11px]">
                {t('No updater log entries recorded in this session yet.')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mandatory 2-Step Secure Rollback Verification & Confirmation Modal */}
      {rollbackModalStep !== 'closed' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="secure-rollback-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-amber-50/70 dark:bg-amber-950/30">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  {rollbackModalStep === 'password' ? (
                    <KeyRound className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </span>
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wide text-amber-700 dark:text-amber-300">
                    {rollbackModalStep === 'password'
                      ? t('Step 1 of 2 · Password Verification')
                      : t('Step 2 of 2 · Final Confirmation')}
                  </div>
                  <h4
                    id="secure-rollback-modal-title"
                    className="font-black text-sm text-slate-900 dark:text-white"
                  >
                    {rollbackModalStep === 'password'
                      ? t('Verify Account Password for Rollback')
                      : ROLLBACK_CONFIRMATION_PROMPT}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={closeRollbackModal}
                aria-label={t('Close')}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {rollbackModalStep === 'password' ? (
              <form onSubmit={handleVerifyRollbackPassword} className="p-5 space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
                  <div>
                    <span className="text-slate-500">{t('Logged-In Employee')}:</span>{' '}
                    <strong className="text-slate-900 dark:text-white">{currentUser.name}</strong>{' '}
                    <span className="uppercase text-[10px] font-bold text-cyan-700 dark:text-cyan-400">
                      ({currentUser.role})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">{t('Branch')}:</span>{' '}
                    <strong className="text-slate-900 dark:text-white">{assignedBranchName}</strong>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="rollback-account-password"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {t('Enter Your Authorized Account Password')}
                  </label>
                  <input
                    ref={rollbackPwdInputRef}
                    id="rollback-account-password"
                    type="password"
                    autoComplete="current-password"
                    value={rollbackPassword}
                    onChange={(e) => {
                      setRollbackPassword(e.target.value);
                      if (rollbackAuthError) setRollbackAuthError(null);
                    }}
                    placeholder={t('Enter your account password...')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Your password is verified securely against your hashed account credential and is never saved or logged.')}
                  </p>
                </div>

                {rollbackAuthError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-200 flex items-center gap-2">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>{rollbackAuthError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeRollbackModal}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition"
                  >
                    {t('CANCEL')}
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs transition shadow-sm"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {t('Verify Password')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-5 space-y-4">
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-2">
                  <div className="text-base font-black text-amber-900 dark:text-amber-100">
                    {ROLLBACK_CONFIRMATION_PROMPT}
                  </div>
                  <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    {t('Password verified. Clicking YES, ROLLBACK will restore the previous verified software version on this computer.')}
                  </p>
                </div>

                <ul className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{t('A pre-rollback safety backup of your current software version is created automatically first.')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{t('All business data (IndexedDB, localStorage, SQLite, Firebase, branches, stock, invoices, cash) stays 100% untouched.')}</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{t('If rollback fails mid-way, automatic recovery restores your current working version immediately.')}</span>
                  </li>
                </ul>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={closeRollbackModal}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-black text-xs transition"
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmRollbackExecute()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs transition shadow-sm"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    YES, ROLLBACK
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
