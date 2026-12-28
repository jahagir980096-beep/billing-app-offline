import React, { useEffect, useState, useCallback } from 'react';
import {
  Wifi,
  WifiOff,
  Server,
  Smartphone,
  ShieldCheck,
  RefreshCw,
  Database,
  HardDrive,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  LogOut,
  FolderOpen,
  Trash2,
  UserPlus,
  Lock,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { isAdminRole } from '../services/security';
import { lanSyncClient, LanSyncClientState } from '../services/lanSyncClient';
import type { DesktopLanSyncBackupItem, DesktopLanSyncDevice, DesktopLanSyncStatus } from '../../electron/types';

interface LanSyncSettingsPanelProps {
  currentUser: EmployeeUser;
  compact?: boolean;
}

function formatBytes(bytes?: number): string {
  const n = Number(bytes || 0);
  if (!n || n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export const LanSyncSettingsPanel: React.FC<LanSyncSettingsPanelProps> = ({
  currentUser,
  compact = false,
}) => {
  const isAdmin = isAdminRole(currentUser?.role);
  const isDesktopHost = typeof window !== 'undefined' && Boolean(window.myErpDesktop?.lanSync);

  const [clientState, setClientState] = useState<LanSyncClientState>(() => lanSyncClient.getState());
  const [serverStatus, setServerStatus] = useState<DesktopLanSyncStatus | null>(null);
  const [backups, setBackups] = useState<DesktopLanSyncBackupItem[]>([]);
  const [devices, setDevices] = useState<DesktopLanSyncDevice[]>([]);

  const [serverUrlInput, setServerUrlInput] = useState(
    () => lanSyncClient.getState().serverUrl || (typeof window !== 'undefined' ? window.location.origin : '')
  );
  const [username, setUsername] = useState(() => lanSyncClient.getLastUsername() || currentUser?.username || '');
  const [secret, setSecret] = useState('');
  const [deviceName, setDeviceName] = useState(() => lanSyncClient.getState().deviceName);

  // First-run Admin Setup state
  const [setupName, setSetupName] = useState(currentUser?.name || 'Admin');
  const [setupPin, setSetupPin] = useState('');

  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [confirmRestoreFile, setConfirmRestoreFile] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const refreshHostDetails = useCallback(async () => {
    try {
      const status = await lanSyncClient.getAdminStatus();
      if (status && status.ok) {
        setServerStatus(status);
        if (Array.isArray(status.devices)) {
          setDevices(status.devices);
        }
      }
      const bkpRes = await lanSyncClient.listBackups();
      if (bkpRes?.ok && Array.isArray(bkpRes.backups)) {
        setBackups(bkpRes.backups);
      }
      const devRes = await lanSyncClient.listDevices();
      if (devRes?.ok && Array.isArray(devRes.devices)) {
        setDevices(devRes.devices);
      }
    } catch {
      // Ignore transient refresh failure when offline
    }
  }, []);

  useEffect(() => {
    lanSyncClient.init();
    const unsub = lanSyncClient.subscribe((next) => {
      setClientState(next);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (isDesktopHost || (clientState.authenticated && isAdmin)) {
      void refreshHostDetails();
    }
  }, [isDesktopHost, clientState.authenticated, isAdmin, refreshHostDetails]);

  const showOk = (text: string) => setNotice({ kind: 'ok', text });
  const showErr = (text: string) => setNotice({ kind: 'err', text });

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setTimeout(() => setCopiedUrl(''), 1800);
    } catch {
      showErr('Could not copy IP address.');
    }
  };

  const handleDiscover = async () => {
    setBusy('discover');
    setNotice(null);
    const res = await lanSyncClient.discoverServer(serverUrlInput);
    setBusy('');
    if (res.ok && res.info) {
      showOk(`PC Server found: ${res.info.serverName} (v${res.info.version})`);
      if (res.info.port && serverUrlInput) {
        setServerUrlInput(lanSyncClient.getState().serverUrl);
      }
    } else {
      showErr(res.error || 'PC Server not found on this Wi-Fi / LAN address.');
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !secret.trim()) {
      showErr('Enter Admin username and password (min 6 characters).');
      return;
    }
    setBusy('setup');
    setNotice(null);
    const res = await lanSyncClient.setupFirstAdmin({
      serverUrl: serverUrlInput,
      username,
      name: setupName || 'Admin',
      password: secret,
      pin: setupPin || undefined,
      deviceName,
    });
    setBusy('');
    if (res.ok) {
      setSecret('');
      setSetupPin('');
      showOk('Admin created & connected! Your PC SQLite server is now secured.');
      await refreshHostDetails();
    } else {
      showErr(res.error || 'Failed to set up first Admin account.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !secret.trim()) {
      showErr('Enter username and password or PIN.');
      return;
    }
    setBusy('login');
    setNotice(null);
    const res = await lanSyncClient.login({
      serverUrl: serverUrlInput,
      username,
      secret,
      deviceName,
    });
    setBusy('');
    if (res.ok) {
      setSecret('');
      showOk('Connected to Shop PC Server over Wi-Fi / LAN.');
      if (isAdmin) await refreshHostDetails();
    } else {
      showErr(res.error || 'Login failed.');
    }
  };

  const handleSyncNow = async () => {
    setBusy('sync');
    setNotice(null);
    const res = await lanSyncClient.syncNow();
    setBusy('');
    if (res.ok) {
      showOk('All pending changes & latest shop records synchronized.');
      if (isDesktopHost || isAdmin) await refreshHostDetails();
    } else {
      showErr(res.error || 'Sync failed — pending changes remain safely queued locally.');
    }
  };

  const handleSeedFromPc = async () => {
    setBusy('seed');
    setNotice(null);
    const res = await lanSyncClient.seedPcDataToServer();
    setBusy('');
    if (res.ok) {
      showOk(`Synced PC database into local shop-data/shop.sqlite (${res.appliedCount ?? 0} records updated).`);
      await refreshHostDetails();
    } else {
      showErr(res.error || 'Could not seed PC data to SQLite.');
    }
  };

  const handleCreateBackup = async () => {
    setBusy('backup');
    setNotice(null);
    const res = await lanSyncClient.createBackup();
    setBusy('');
    if (res.ok) {
      showOk(`Verified SQLite backup saved: ${res.backup?.fileName || 'OK'}`);
      await refreshHostDetails();
    } else {
      showErr(res.error || 'SQLite backup failed.');
    }
  };

  const handleRestoreBackup = async (fileName: string) => {
    setBusy('restore');
    setNotice(null);
    const res = await lanSyncClient.restoreBackup(fileName);
    setBusy('');
    setConfirmRestoreFile('');
    if (res.ok) {
      showOk(
        `Restored ${res.restoredFrom} (${res.recordCount ?? 0} records). Pre-restore safety backup: ${res.safetyBackup}.`
      );
      await refreshHostDetails();
    } else {
      showErr(res.error || 'SQLite restore failed.');
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    setBusy(`revoke:${deviceId}`);
    setNotice(null);
    const res = await lanSyncClient.revokeDevice(deviceId);
    setBusy('');
    if (res.ok) {
      showOk('Device revoked immediately.');
      await refreshHostDetails();
    } else {
      showErr(res.error || 'Could not revoke device.');
    }
  };

  const handleOpenFolder = async () => {
    if (window.myErpDesktop?.lanSync) {
      await window.myErpDesktop.lanSync.openDataFolder();
    }
  };

  const handleResetConnection = async () => {
    setBusy('reset');
    setNotice(null);
    await lanSyncClient.resetConnection();
    setConfirmReset(false);
    setSecret('');
    setServerUrlInput('');
    setBusy('');
    showOk('Connection reset. You can now enter a new PC IP address and login.');
  };

  const statusTone =
    clientState.status === 'connected'
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700'
      : clientState.status === 'syncing' || clientState.status === 'connecting'
      ? 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700'
      : clientState.status === 'offline' || clientState.status === 'auth_expired' || clientState.status === 'error'
      ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700'
      : 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700';

  const statusLabel =
    clientState.status === 'connected'
      ? 'Connected (Live LAN)'
      : clientState.status === 'syncing'
      ? 'Syncing...'
      : clientState.status === 'connecting'
      ? 'Connecting...'
      : clientState.status === 'offline'
      ? 'Offline (Queued Locally)'
      : clientState.status === 'auth_expired'
      ? 'Login Required'
      : clientState.status === 'error'
      ? 'Connection Error'
      : 'Not Connected';

  const requiresFirstSetup =
    clientState.discoverInfo?.requiresSetup === true || serverStatus?.requiresSetup === true;

  return (
    <div
      className={`rounded-2xl border border-cyan-300/70 dark:border-cyan-700/60 bg-white dark:bg-slate-900/80 shadow-sm ${
        compact ? 'p-3.5 space-y-3' : 'p-4 space-y-4'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-cyan-600/15 text-cyan-700 dark:text-cyan-300 flex items-center justify-center shrink-0">
            {isDesktopHost ? <Server className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
          </div>
          <div>
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
              <span>{compact ? 'Shop Wi-Fi / LAN Sync' : 'Direct Local Disk & LAN Sync (SQLite)'}</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                <Lock className="w-2.5 h-2.5" /> No Cloud / No Firebase
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Syncs Sales, Inventory, Customers, Udhar, Purchases, Payments, Returns & Expenses over Shop Wi-Fi.
            </div>
          </div>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-extrabold border inline-flex items-center gap-1.5 ${statusTone}`}>
          {clientState.status === 'connected' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          {statusLabel}
        </span>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`p-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-2 ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* PC Host Status Card (Desktop Electron Host or Authenticated Admin) */}
      {(isDesktopHost || (clientState.authenticated && isAdmin && serverStatus)) && serverStatus && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-black text-slate-800 dark:text-slate-100">
              <HardDrive className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>PC SQLite Server — shop-data/shop.sqlite</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {isDesktopHost && (
                <button
                  type="button"
                  onClick={handleOpenFolder}
                  className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700 inline-flex items-center gap-1"
                >
                  <FolderOpen className="w-3 h-3" /> Open Folder
                </button>
              )}
              <button
                type="button"
                disabled={busy !== ''}
                onClick={handleSeedFromPc}
                className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white inline-flex items-center gap-1"
              >
                <Database className="w-3 h-3" />
                {busy === 'seed' ? 'Syncing...' : 'Sync PC Data to SQLite'}
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={handleCreateBackup}
                className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white inline-flex items-center gap-1"
              >
                <ShieldCheck className="w-3 h-3" />
                {busy === 'backup' ? 'Backing up...' : 'Backup SQLite Now'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">SQLite Records</div>
              <div className="text-sm font-black font-mono text-slate-900 dark:text-white">
                {serverStatus.totalRecords ?? 0}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">DB Size</div>
              <div className="text-sm font-black font-mono text-slate-900 dark:text-white">
                {formatBytes(serverStatus.dbSizeBytes)}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">Live Devices</div>
              <div className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300">
                {serverStatus.connectedClients ?? 0}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">SQLite Backups</div>
              <div className="text-sm font-black font-mono text-slate-900 dark:text-white">
                {serverStatus.backupCount ?? backups.length}
              </div>
            </div>
          </div>

          {Array.isArray(serverStatus.lanAddresses) && serverStatus.lanAddresses.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold text-slate-600 dark:text-slate-400">
                Connect Mobile Phones (same Shop Wi-Fi / LAN):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {serverStatus.lanAddresses.map((addr) => (
                  <button
                    key={addr.url}
                    type="button"
                    onClick={() => handleCopy(addr.url)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-700 font-mono text-[11px] font-bold text-cyan-700 dark:text-cyan-300 inline-flex items-center gap-1.5 hover:bg-cyan-50 dark:hover:bg-cyan-950/40"
                  >
                    <span>{addr.url}</span>
                    {copiedUrl === addr.url ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* SQLite Backups List */}
          {backups.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                Recent Verified SQLite Backups (shop-data/backups/):
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {backups.slice(0, 6).map((bkp) => (
                  <div
                    key={bkp.backupId}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10.5px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-800 dark:text-slate-100 truncate">
                        {bkp.fileName}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {bkp.recordCount} records • {formatBytes(bkp.sizeBytes)} • {bkp.trigger} •{' '}
                        {formatTime(bkp.createdAt)}
                      </div>
                    </div>
                    {isAdmin &&
                      (confirmRestoreFile === bkp.fileName ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busy !== ''}
                            onClick={() => handleRestoreBackup(bkp.fileName)}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreFile('')}
                            className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreFile(bkp.fileName)}
                          className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold inline-flex items-center gap-1 shrink-0 hover:bg-amber-200"
                        >
                          <RotateCcw className="w-3 h-3" /> Restore
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Connected & Authorized Devices */}
          {devices.length > 0 && isAdmin && (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                Authorized Shop Devices:
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                {devices.map((dev) => (
                  <div
                    key={dev.deviceId}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10.5px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Smartphone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {dev.deviceName} • {dev.username} ({dev.role})
                          {dev.revoked && (
                            <span className="ml-1.5 text-rose-600 dark:text-rose-400">[Revoked]</span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          {dev.ipAddress || 'LAN'} • Branch: {dev.branchId || 'ALL'} • Last:{' '}
                          {formatTime(dev.lastSeenAt)}
                        </div>
                      </div>
                    </div>
                    {!dev.revoked && (
                      <button
                        type="button"
                        disabled={busy !== ''}
                        onClick={() => handleRevokeDevice(dev.deviceId)}
                        className="px-2 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center gap-1 shrink-0 hover:bg-rose-200"
                      >
                        <Trash2 className="w-3 h-3" /> Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Client Connection / Sync Section */}
      {clientState.authenticated && clientState.user ? (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div>
              <div className="font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                <span>
                  {clientState.user.name} ({clientState.user.username}) • {clientState.user.role}
                </span>
                {clientState.sessionSaved && (
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200">
                    Saved (Auto-Reconnect)
                  </span>
                )}
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-400 font-mono">
                {clientState.serverUrl} • Branch: {clientState.user.branchId || 'ALL'} • Seq #{clientState.lastSeq}
              </div>
              <div className="text-[10px] text-emerald-700 dark:text-emerald-300/90 mt-0.5">
                Connection stays saved across restarts &amp; Wi-Fi drops until you click Logout or Reset.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy !== ''}
                onClick={handleSyncNow}
                className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'sync' || clientState.status === 'syncing' ? 'animate-spin' : ''}`} />
                Sync Now
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => lanSyncClient.logout()}
                className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Logout
              </button>
              {confirmReset ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={busy !== ''}
                    onClick={handleResetConnection}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-[11px] font-bold"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy !== ''}
                  onClick={() => setConfirmReset(true)}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[10.5px]">
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400 font-semibold">Pending Offline</div>
              <div className="font-black font-mono text-amber-700 dark:text-amber-300">
                {clientState.pendingCount}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400 font-semibold">Duplicates Blocked</div>
              <div className="font-black font-mono text-emerald-700 dark:text-emerald-300">
                {clientState.duplicateSkippedTotal}
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500 dark:text-slate-400 font-semibold">Conflicts</div>
              <div className="font-black font-mono text-rose-700 dark:text-rose-300">
                {clientState.conflicts.length}
              </div>
            </div>
          </div>

          {clientState.conflicts.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-amber-900 dark:text-amber-200">
                <span>Protected Conflicts / Skipped Writes ({clientState.conflicts.length})</span>
                <button
                  type="button"
                  onClick={() => lanSyncClient.clearConflicts()}
                  className="underline font-semibold"
                >
                  Clear
                </button>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-0.5 text-[10px] font-mono text-amber-800 dark:text-amber-300">
                {clientState.conflicts.slice(0, 8).map((c, idx) => (
                  <div key={`${c.opId || c.docId}-${idx}`}>
                    {c.collection}/{c.docId}: {c.reason}
                  </div>
                ))}
              </div>
            </div>
          )}

          {clientState.lastSyncAt && (
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              Last Sync: {formatTime(clientState.lastSyncAt)}
            </div>
          )}
        </div>
      ) : (
        <form
          onSubmit={requiresFirstSetup ? handleSetupAdmin : handleLogin}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-3 space-y-2.5"
        >
          <div className="text-[11px] font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            {requiresFirstSetup ? (
              <>
                <UserPlus className="w-3.5 h-3.5 text-cyan-600" />
                <span>First-Time PC Server Admin Setup</span>
              </>
            ) : (
              <>
                <Smartphone className="w-3.5 h-3.5 text-cyan-600" />
                <span>Connect to Shop PC Server (Username + Password / PIN)</span>
              </>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="PC IP e.g. 192.168.1.50 or http://192.168.1.50:32147"
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={busy !== ''}
              onClick={handleDiscover}
              className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-100 shrink-0"
            >
              {busy === 'discover' ? 'Checking...' : 'Find Server'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              autoComplete="username"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={requiresFirstSetup ? 'Admin Password (min 6 chars)' : 'Password or PIN'}
              autoComplete="current-password"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
          </div>

          {requiresFirstSetup && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="Admin Display Name"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="password"
                value={setupPin}
                onChange={(e) => setSetupPin(e.target.value)}
                placeholder="Optional Quick PIN (4-8 digits)"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <input
              type="text"
              value={deviceName}
              onChange={(e) => {
                setDeviceName(e.target.value);
                lanSyncClient.setDeviceName(e.target.value);
              }}
              placeholder="Device Name (e.g. Counter Phone 1)"
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={busy !== ''}
              className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <Wifi className="w-3.5 h-3.5" />
              {requiresFirstSetup
                ? busy === 'setup'
                  ? 'Setting up...'
                  : 'Create Admin & Connect'
                : busy === 'login'
                ? 'Connecting...'
                : 'Connect & Sync'}
            </button>
          </div>

          {clientState.lastError && !notice && (
            <div className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
              {clientState.lastError}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
