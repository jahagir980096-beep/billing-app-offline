import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  FileSpreadsheet,
  FolderOpen,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { createZip } from '../utils/zipStore';
import { erpStore } from '../services/erpStore';
import { EmployeeUser } from '../types/erp';
import {
  DAILY_EXCEL_BACKUP_FOLDER,
  DailyExcelBackupHistoryEntry,
  downloadProtectedExcelArtifact,
  buildProtectedDailyExcelBackup,
  getDesktopExcelBackupBridge,
  getLocalExcelBackupHistory,
  runAutomaticDailyExcelBackup,
} from '../services/dailyExcelBackupService';
import {
  RestoreHistoryEntry,
  RestorePreviewSummary,
  buildRestorePreviewFromJson,
  executeSafeVerifiedRestore,
  getRestoreHistory,
  parseAndPreviewExcelBackup,
  parseAndPreviewZipBackup,
  previewOfflineDatabaseBackup,
} from '../services/backupRestoreCenterService';
import {
  getSavedLocalBackupFolder,
  saveSilentLocalAutoBackup,
  selectLocalBackupFolder,
} from '../services/localFolderBackup';
import { OFFLINE_ONLY_MODE } from '../config/offlineAppConfig';

export interface DailyExcelBackupPanelProps {
  currentUser: EmployeeUser;
  defaultTab?: 'backup' | 'restore' | 'restore_history';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const BACKUP_FOLDER_LOCK_KEY = 'my_erp_backup_folder_locked_v1';

export const DailyExcelBackupPanel: React.FC<DailyExcelBackupPanelProps> = ({
  currentUser,
  defaultTab = 'backup',
}) => {
  const [subTab, setSubTab] = useState<'backup' | 'restore' | 'restore_history'>(defaultTab);
  const [history, setHistory] = useState<DailyExcelBackupHistoryEntry[]>(() =>
    getLocalExcelBackupHistory()
  );
  const [restoreHistory, setRestoreHistory] = useState<RestoreHistoryEntry[]>(() =>
    getRestoreHistory()
  );
  const [folderPath, setFolderPath] = useState<string>(`${DAILY_EXCEL_BACKUP_FOLDER}/`);
  const [folderLocked, setFolderLocked] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(BACKUP_FOLDER_LOCK_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [folderPwdModalOpen, setFolderPwdModalOpen] = useState(false);
  const [folderPwdInput, setFolderPwdInput] = useState('');
  const [folderPwdError, setFolderPwdError] = useState<string | null>(null);
  const [missingFolderWarning, setMissingFolderWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orphansCleaned, setOrphansCleaned] = useState<number>(0);
  const [corruptDetected, setCorruptDetected] = useState<string[]>([]);
  const [restorePreview, setRestorePreview] = useState<RestorePreviewSummary | null>(null);

  const excelFileRef = useRef<HTMLInputElement>(null);
  const zipFileRef = useRef<HTMLInputElement>(null);
  const jsonFileRef = useRef<HTMLInputElement>(null);

  const markBackupFolderLocked = () => {
    setFolderLocked(true);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(BACKUP_FOLDER_LOCK_KEY, '1');
      }
    } catch {
      // ignore
    }
  };

  const loadHistory = async () => {
    setRestoreHistory(getRestoreHistory());
    const localEntries = getLocalExcelBackupHistory();
    const bridge = getDesktopExcelBackupBridge();
    if (bridge?.listDailyExcelHistory) {
      try {
        const res = await bridge.listDailyExcelHistory();
        if (res.ok) {
          if (res.folderPath) setFolderPath(res.folderPath);
          if (res.folderLocked) markBackupFolderLocked();
          if (res.folderMissing && res.missingFolderPath) {
            setMissingFolderWarning(
              `Warning: Previously selected backup folder (${res.missingFolderPath}) was not found! Backups are safely saved in the fallback folder until you unlock and select a valid folder.`
            );
          } else {
            setMissingFolderWarning(null);
          }
          setOrphansCleaned(res.orphanedTempFilesCleaned?.length || 0);
          setCorruptDetected(res.corruptFilesDetected || []);
          const merged = [...(res.entries || []), ...localEntries];
          const dedup = Array.from(new Map(merged.map((e) => [e.id, e])).values()).sort((a, b) =>
            (b.timestamp || '').localeCompare(a.timestamp || '')
          );
          setHistory(dedup.slice(0, 60));
          return;
        }
      } catch {
        // Fallback to local history
      }
    }
    try {
      const savedFolder = await getSavedLocalBackupFolder();
      if (savedFolder.hasHandle && savedFolder.folderName) {
        setFolderPath(`${savedFolder.folderName}/`);
        markBackupFolderLocked();
        setMissingFolderWarning(null);
      } else if (folderLocked) {
        setMissingFolderWarning(
          'Warning: Previously selected browser backup folder is no longer accessible. Unlock with your password to select the folder again.'
        );
      }
    } catch {
      // ignore
    }
    setHistory(localEntries);
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const runChooseFolderPicker = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const bridge = getDesktopExcelBackupBridge();
      if (bridge?.chooseBackupFolder) {
        const res = await bridge.chooseBackupFolder();
        if (res.ok && res.folderPath) {
          setFolderPath(res.folderPath);
          markBackupFolderLocked();
          setMissingFolderWarning(null);
          setStatusMsg(`Excel Backup Folder Locked & Set: ${res.folderPath}`);
        } else if (!res.canceled && res.error) {
          setErrorMsg(res.error);
        }
        return;
      }
      // Web Browser (Chrome / Edge): File System Access API folder picker
      const picked = await selectLocalBackupFolder();
      if (picked.folderName) {
        setFolderPath(`${picked.folderName}/`);
        markBackupFolderLocked();
        setMissingFolderWarning(null);
        setStatusMsg(`Local PC Backup Folder Locked & Selected: ${picked.folderName}/ — Daily Excel (.xlsx) backups will now save directly into this folder!`);
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to select backup folder.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChooseFolder = () => {
    if (folderLocked) {
      setFolderPwdInput('');
      setFolderPwdError(null);
      setFolderPwdModalOpen(true);
      return;
    }
    void runChooseFolderPicker();
  };

  const handleConfirmFolderPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPwdInput.trim()) {
      setFolderPwdError('Please enter your login password.');
      return;
    }
    const ok = erpStore.verifyLoggedInEmployeePassword(currentUser, folderPwdInput);
    if (!ok) {
      setFolderPwdError('Incorrect password for your logged-in account.');
      return;
    }
    setFolderPwdModalOpen(false);
    setFolderPwdInput('');
    setFolderPwdError(null);
    void runChooseFolderPicker();
  };

  const handleFullZipBackup = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const snapshotJson = erpStore.exportFullDatabase();
      const excel = await buildProtectedDailyExcelBackup(snapshotJson, { trigger: 'manual' });
      const zip = createZip([
        { name: 'database.json', data: new TextEncoder().encode(snapshotJson) },
        { name: excel.fileName, data: excel.bytes },
      ]);
      const url = URL.createObjectURL(new Blob([zip as unknown as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `BILLING-APP-FULL-BACKUP-${excel.backupDate}-${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatusMsg(`Full backup ZIP sent to Downloads: ${a.download}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Full backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunBackupNow = async (alsoDownload: boolean) => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const snapshotJson = erpStore.exportFullDatabase();
      const activeBranch = erpStore.activeBranchId || 'ALL';
      const branchName =
        activeBranch === 'ALL' ? 'ALL BRANCHES' : erpStore.getBranchName(activeBranch);
      const res = await runAutomaticDailyExcelBackup(snapshotJson, {
        trigger: 'manual',
        branchId: activeBranch,
        branchName,
        force: true,
      });
      if (res.ok) {
        if (alsoDownload && res.artifact && !res.entry.diskPath?.startsWith('Downloads/')) {
          downloadProtectedExcelArtifact(res.artifact);
        }
        setStatusMsg(
          `Verified Read-Only Backup saved: ${res.entry.fileName} (${res.entry.excelRecordCount} records · SHA-256: ${res.entry.sha256.slice(0, 12)}...)`
        );
      } else {
        setErrorMsg(res.entry.errorMessage || 'Daily Excel backup failed.');
      }
      await loadHistory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Daily Excel backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenFolder = async () => {
    const bridge = getDesktopExcelBackupBridge();
    if (bridge?.openBackupFolder) {
      await bridge.openBackupFolder();
    }
  };

  const handleFileSelected = async (
    file: File | null | undefined,
    kind: 'excel' | 'zip' | 'local_json'
  ) => {
    if (!file) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    setRestorePreview(null);
    try {
      if (kind === 'excel') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const preview = await parseAndPreviewExcelBackup(bytes, file.name);
        setRestorePreview(preview);
        if (!preview.valid) setErrorMsg(preview.error || 'Invalid Excel backup file.');
      } else if (kind === 'zip') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const preview = await parseAndPreviewZipBackup(bytes, file.name);
        setRestorePreview(preview);
        if (!preview.valid) setErrorMsg(preview.error || 'Invalid ZIP backup file.');
      } else {
        const text = await file.text();
        const preview = await buildRestorePreviewFromJson(text, 'local_json', file.name);
        setRestorePreview(preview);
        if (!preview.valid) setErrorMsg(preview.error || 'Invalid JSON backup file.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read backup file.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewOfflineDb = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    setRestorePreview(null);
    try {
      const preview = await previewOfflineDatabaseBackup();
      setRestorePreview(preview);
      if (!preview.valid) setErrorMsg(preview.error || 'No offline snapshot available.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Offline DB preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview || !restorePreview.valid) return;
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await executeSafeVerifiedRestore(
        restorePreview,
        currentUser.name,
        currentUser.role
      );
      if (res.ok) {
        setStatusMsg(
          `Restore Complete: ${res.restoredRecords} records restored across ${res.branchesRestored} branch(es). Pre-restore safety backup saved.`
        );
        setRestorePreview(null);
      } else {
        setErrorMsg(res.error || 'Restore failed and rolled back to previous database safely.');
      }
      await loadHistory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudSyncCheck = async () => {
    setBusy(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      if (OFFLINE_ONLY_MODE) {
        const flushed = await erpStore.flushOfflineSnapshotNow('manual');
        const silentRes = await saveSilentLocalAutoBackup(erpStore.exportFullDatabase()).catch(() => null);
        setStatusMsg(
          flushed || silentRes?.ok
            ? 'Local Auto-Save & Disk Snapshot verified cleanly. All data is safely saved offline.'
            : 'Local offline database is active and protected.'
        );
        return;
      }
      await erpStore.retryCloudConnectionAndSync();
      setStatusMsg('Cloud Sync checked cleanly. Local offline data preserved.');
    } catch {
      setErrorMsg('Cloud unavailable — offline local database remains active and protected.');
    } finally {
      setBusy(false);
    }
  };

  const lastVerified = history.find((h) => h.status === 'verified' || h.status === 'recovered');
  const failedCount = history.filter(
    (h) => h.status === 'failed' || h.status === 'corrupt_detected'
  ).length;
  const hasDesktopBridge = Boolean(getDesktopExcelBackupBridge());

  return (
    <div
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm"
      data-erp-daily-excel-backup-panel="true"
    >
      {/* Hidden File Pickers */}
      <input
        ref={excelFileRef}
        type="file"
        accept=".xlsx"
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0], 'excel');
          e.target.value = '';
        }}
      />
      <input
        ref={zipFileRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0], 'zip');
          e.target.value = '';
        }}
      />
      <input
        ref={jsonFileRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0], 'local_json');
          e.target.value = '';
        }}
      />

      {/* Top Header + Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
              Backup & Restore Center (Excel .xlsx · ZIP · Offline DB · Power-Cut Safe)
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                <Lock className="w-3 h-3" /> Read-Only + SHA-256
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Folder: {folderPath} · Auto on Open, Periodic Checkpoint, Close & OS Shutdown
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setSubTab('backup')}
            className={`px-3 py-1 rounded-lg ${
              subTab === 'backup' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Daily Excel Backup
          </button>
          <button
            type="button"
            onClick={() => setSubTab('restore')}
            className={`px-3 py-1 rounded-lg ${
              subTab === 'restore' ? 'bg-[#0F766E] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Restore Center
          </button>
          <button
            type="button"
            onClick={() => setSubTab('restore_history')}
            className={`px-3 py-1 rounded-lg ${
              subTab === 'restore_history' ? 'bg-sky-600 text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Restore History ({restoreHistory.length})
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {missingFolderWarning && (
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{missingFolderWarning}</span>
        </div>
      )}

      {(orphansCleaned > 0 || corruptDetected.length > 0) && (
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold">
          Power-Failure Recovery Active: Cleaned {orphansCleaned} interrupted temp file(s); verified & recovered {corruptDetected.length} file(s) from immutable vault.
        </div>
      )}

      {/* TAB 1: DAILY EXCEL BACKUP & VERIFICATION */}
      {subTab === 'backup' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleChooseFolder()}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              {folderLocked ? <Lock className="w-3.5 h-3.5" /> : <FolderOpen className="w-3.5 h-3.5" />}
              {folderLocked ? 'Change Backup Folder (Locked)' : 'Choose Backup Folder'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleFullZipBackup()}
              className="px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              Full Backup ZIP (Database + Excel)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunBackupNow(false)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Run Verified Excel Backup Now
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunBackupNow(true)}
              className="px-3 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#66123a] text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              Download Protected .xlsx
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void loadHistory()}
              className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Verify Backups
            </button>
            {hasDesktopBridge && (
              <button
                type="button"
                onClick={() => void handleOpenFolder()}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Open BILLING_APP_BACKUPS Folder
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="text-[10px] font-bold text-slate-500">Last Successful Backup</div>
              <div className="font-mono font-black text-slate-900 dark:text-white truncate mt-0.5">
                {lastVerified ? lastVerified.fileName : 'Pending'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {lastVerified ? new Date(lastVerified.timestamp).toLocaleString() : 'Runs automatically'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="text-[10px] font-bold text-slate-500">Record Verification</div>
              <div className="font-mono font-black text-emerald-700 dark:text-emerald-400 mt-0.5">
                {lastVerified
                  ? `${lastVerified.excelRecordCount} / ${lastVerified.dbRecordCount} Matched`
                  : '-'}
              </div>
              <div className="text-[10px] text-slate-500">
                {lastVerified ? `${lastVerified.sheetCount} sheets · ${formatBytes(lastVerified.fileSizeBytes)}` : 'All tables'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="text-[10px] font-bold text-slate-500">SHA-256 Digest</div>
              <div className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate mt-0.5">
                {lastVerified?.sha256 ? `${lastVerified.sha256.slice(0, 16)}…` : '-'}
              </div>
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" /> Vault Mirror Active
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
              <div className="text-[10px] font-bold text-slate-500">History / Alerts</div>
              <div className="font-mono font-black text-slate-900 dark:text-white mt-0.5">
                {history.length} Backups
              </div>
              <div className={`text-[10px] font-bold ${failedCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {failedCount > 0 ? `${failedCount} Failed / Corrupt Logged` : '0 Corrupt / 0 Failed'}
              </div>
            </div>
          </div>

          {history.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                  <tr>
                    <th className="px-2.5 py-2">Date / Time</th>
                    <th className="px-2.5 py-2">File Name</th>
                    <th className="px-2.5 py-2">Branch</th>
                    <th className="px-2.5 py-2">Trigger</th>
                    <th className="px-2.5 py-2 text-right">Records</th>
                    <th className="px-2.5 py-2 text-right">Size</th>
                    <th className="px-2.5 py-2">SHA-256</th>
                    <th className="px-2.5 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                  {history.slice(0, 15).map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        {entry.backupDate} {entry.timestamp.slice(11, 19)}
                      </td>
                      <td className="px-2.5 py-1.5 font-bold text-slate-900 dark:text-white">
                        {entry.fileName}
                      </td>
                      <td className="px-2.5 py-1.5 font-sans">{entry.branchName}</td>
                      <td className="px-2.5 py-1.5 uppercase text-[10px]">{entry.trigger}</td>
                      <td className="px-2.5 py-1.5 text-right">{entry.totalRecords}</td>
                      <td className="px-2.5 py-1.5 text-right">{formatBytes(entry.fileSizeBytes)}</td>
                      <td className="px-2.5 py-1.5 text-[10px] text-slate-500">
                        {entry.sha256 ? `${entry.sha256.slice(0, 12)}…` : '-'}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-extrabold ${
                            entry.status === 'verified' || entry.status === 'recovered'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {entry.status.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* TAB 2: COMPLETE RESTORE CENTER (EXCEL / ZIP / LOCAL JSON / OFFLINE DB / CLOUD) */}
      {subTab === 'restore' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => excelFileRef.current?.click()}
              className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 text-left space-y-1"
            >
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              <div className="text-xs font-black text-slate-900 dark:text-white">Restore from Excel (.xlsx)</div>
              <div className="text-[10px] text-slate-500">Verify & Preview protected daily backup</div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => zipFileRef.current?.click()}
              className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100/70 text-left space-y-1"
            >
              <Archive className="w-5 h-5 text-indigo-600" />
              <div className="text-xs font-black text-slate-900 dark:text-white">Restore from ZIP (.zip)</div>
              <div className="text-[10px] text-slate-500">Extracts & verifies .json / .xlsx inside ZIP</div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => jsonFileRef.current?.click()}
              className="p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 text-left space-y-1"
            >
              <Upload className="w-5 h-5 text-amber-600" />
              <div className="text-xs font-black text-slate-900 dark:text-white">Restore Local JSON</div>
              <div className="text-[10px] text-slate-500">Full DB or Offline Snapshot .json file</div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePreviewOfflineDb()}
              className="p-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100/70 text-left space-y-1"
            >
              <Database className="w-5 h-5 text-sky-600" />
              <div className="text-xs font-black text-slate-900 dark:text-white">Offline DB Recovery</div>
              <div className="text-[10px] text-slate-500">Load latest IndexedDB / Disk Auto-Backup</div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCloudSyncCheck()}
              className="p-3 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/70 dark:bg-purple-950/30 hover:bg-purple-100/70 text-left space-y-1"
            >
              {OFFLINE_ONLY_MODE ? (
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
              ) : (
                <Cloud className="w-5 h-5 text-purple-600" />
              )}
              <div className="text-xs font-black text-slate-900 dark:text-white">
                {OFFLINE_ONLY_MODE ? 'Verify Local Auto-Save' : 'Cloud Sync Check'}
              </div>
              <div className="text-[10px] text-slate-500">
                {OFFLINE_ONLY_MODE
                  ? 'Save & verify IndexedDB + PC disk snapshot'
                  : 'Safe cloud pull (never wipes local data)'}
              </div>
            </button>
          </div>

          {/* Pre-Restore Verification & Preview Card */}
          {restorePreview && restorePreview.valid && (
            <div className="p-4 rounded-xl border-2 border-[#0F766E]/40 bg-slate-50 dark:bg-slate-800/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    Restore Preview Verified: {restorePreview.fileName}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-500">
                    SHA-256: {restorePreview.sha256.slice(0, 20)}… · Total: {restorePreview.totalIncomingRecords} records ({restorePreview.newRecordsCount} new, {restorePreview.duplicateRecordsCount} existing merged)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setRestorePreview(null)}
                    className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmRestore()}
                    className="px-4 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#66123a] text-white text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Confirm Safe Restore (Auto Pre-Backup + Rollback)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-[11px] font-mono">
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Branches: <strong>{restorePreview.counts.branches}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Mobiles: <strong>{restorePreview.counts.mobiles}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Watches: <strong>{restorePreview.counts.watches}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Accessories: <strong>{restorePreview.counts.accessories}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Purchases: <strong>{restorePreview.counts.purchases}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Sales: <strong>{restorePreview.counts.sales}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Parties: <strong>{restorePreview.counts.parties}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Cash Close: <strong>{restorePreview.counts.cashClosing}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Cashbook: <strong>{restorePreview.counts.cashbook}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Repairs: <strong>{restorePreview.counts.repairs}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Staff: <strong>{restorePreview.counts.employees}</strong></div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900">Other: <strong>{restorePreview.counts.other}</strong></div>
              </div>

              {restorePreview.branches.length > 0 && (
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  <strong>Branches Detected:</strong>{' '}
                  {restorePreview.branches.map((b) => `${b.name} (${b.id})`).join(' · ')}
                </div>
              )}

              {restorePreview.warnings.map((w, i) => (
                <div key={i} className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                  • {w}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RESTORE HISTORY */}
      {subTab === 'restore_history' && (
        <div className="space-y-2">
          {restoreHistory.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
              <History className="w-4 h-4" /> No restore operations recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold">
                  <tr>
                    <th className="px-2.5 py-2">Date / Time</th>
                    <th className="px-2.5 py-2">Source</th>
                    <th className="px-2.5 py-2">File Name</th>
                    <th className="px-2.5 py-2">Operator</th>
                    <th className="px-2.5 py-2 text-right">Records</th>
                    <th className="px-2.5 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                  {restoreHistory.map((r) => (
                    <tr key={r.id}>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">{new Date(r.timestamp).toLocaleString()}</td>
                      <td className="px-2.5 py-1.5 uppercase">{r.sourceType}</td>
                      <td className="px-2.5 py-1.5 font-bold">{r.fileName}</td>
                      <td className="px-2.5 py-1.5 font-sans">{r.operator}</td>
                      <td className="px-2.5 py-1.5 text-right">{r.restoredRecords}</td>
                      <td className="px-2.5 py-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-extrabold ${
                            r.status === 'success'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {r.status.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {folderPwdModalOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmFolderPassword}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2 text-slate-900 dark:text-white">
              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-black">Backup Folder Locked</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Enter your login password ({currentUser.name}) to change the backup folder.
                </p>
              </div>
            </div>
            <input
              type="password"
              autoFocus
              value={folderPwdInput}
              onChange={(e) => {
                setFolderPwdInput(e.target.value);
                setFolderPwdError(null);
              }}
              placeholder="Enter your login password..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            {folderPwdError && (
              <div className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{folderPwdError}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setFolderPwdModalOpen(false);
                  setFolderPwdInput('');
                  setFolderPwdError(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5" />
                Unlock &amp; Change Folder
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
