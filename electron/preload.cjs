'use strict';

/**
 * MY ERP SHOP — Secure Electron Preload Bridge
 *
 * Runs with contextIsolation: true, nodeIntegration: false, sandbox: true.
 * Exposes ONLY a frozen, minimal, allowlisted IPC bridge on window.myErpDesktop —
 * never exposes Node.js, fs, child_process, or raw ipcRenderer.
 */

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:']);

const updaterBridge = Object.freeze({
  getStatus: () => ipcRenderer.invoke('erp:updater:get-status'),
  getLogs: () => ipcRenderer.invoke('erp:updater:get-logs'),
  checkForUpdates: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            feedUrl: typeof options.feedUrl === 'string' ? options.feedUrl : undefined,
            expectedSha512:
              typeof options.expectedSha512 === 'string' ? options.expectedSha512 : undefined,
            silent: Boolean(options.silent),
          }
        : undefined;
    return ipcRenderer.invoke('erp:updater:check', safeOpts);
  },
  downloadUpdate: () => ipcRenderer.invoke('erp:updater:download'),
  downloadOnlineZip: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            zipUrl: typeof options.zipUrl === 'string' ? options.zipUrl.trim() : '',
            expectedSha256:
              typeof options.expectedSha256 === 'string' ? options.expectedSha256.trim() : '',
            version: typeof options.version === 'string' ? options.version.trim() : '',
            buildNumber: typeof options.buildNumber === 'string' ? options.buildNumber.trim() : '',
          }
        : {};
    return ipcRenderer.invoke('erp:updater:download-online-zip', safeOpts);
  },
  installAndRestart: () => ipcRenderer.invoke('erp:updater:install'),
  getOfflineState: () => ipcRenderer.invoke('erp:updater:offline-state'),
  selectUpdateFile: (kind) =>
    ipcRenderer.invoke('erp:updater:select-file', kind === 'exe' ? 'exe' : 'zip'),
  validateOfflineZip: (filePath) =>
    ipcRenderer.invoke('erp:updater:validate-zip', typeof filePath === 'string' ? filePath : ''),
  installOfflineZip: (filePath) =>
    ipcRenderer.invoke('erp:updater:install-zip', typeof filePath === 'string' ? filePath : ''),
  validateOfflineExe: (filePath) =>
    ipcRenderer.invoke('erp:updater:validate-exe', typeof filePath === 'string' ? filePath : ''),
  installOfflineExe: (filePath) =>
    ipcRenderer.invoke('erp:updater:install-exe', typeof filePath === 'string' ? filePath : ''),
  rollbackLastUpdate: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            actorName: typeof options.actorName === 'string' ? options.actorName.trim().slice(0, 100) : undefined,
            actorRole: typeof options.actorRole === 'string' ? options.actorRole.trim().slice(0, 40) : undefined,
            branchId: typeof options.branchId === 'string' ? options.branchId.trim().slice(0, 80) : undefined,
            reason: typeof options.reason === 'string' ? options.reason.trim().slice(0, 240) : undefined,
          }
        : undefined;
    return ipcRenderer.invoke('erp:updater:rollback', safeOpts);
  },
  restartApp: () => ipcRenderer.invoke('erp:updater:restart-app'),
  onOfflineProgress: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => {
      try {
        callback(payload);
      } catch {
        // Ignore renderer callback errors
      }
    };
    ipcRenderer.on('erp:updater-offline-progress', listener);
    return () => {
      ipcRenderer.removeListener('erp:updater-offline-progress', listener);
    };
  },
  onStatusChange: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => {
      try {
        callback(payload);
      } catch {
        // Ignore renderer callback errors so preload stays healthy
      }
    };
    ipcRenderer.on('erp:updater-event', listener);
    return () => {
      ipcRenderer.removeListener('erp:updater-event', listener);
    };
  },
  onOpenUpdatesPanel: (callback) => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = () => {
      try {
        callback();
      } catch {
        // Ignore renderer callback errors
      }
    };
    ipcRenderer.on('erp:open-updates-panel', listener);
    return () => {
      ipcRenderer.removeListener('erp:open-updates-panel', listener);
    };
  },
});

const printerBridge = Object.freeze({
  listSystemPrinters: () => ipcRenderer.invoke('erp:printer:list-system'),
  testTcpPrinter: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            ipAddress: typeof options.ipAddress === 'string' ? options.ipAddress.trim() : '',
            port: options.port,
            timeoutMs: options.timeoutMs,
          }
        : { ipAddress: '' };
    return ipcRenderer.invoke('erp:printer:test-tcp', safeOpts);
  },
  sendRawTcp: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            ipAddress: typeof options.ipAddress === 'string' ? options.ipAddress.trim() : '',
            port: options.port,
            dataBase64: typeof options.dataBase64 === 'string' ? options.dataBase64 : undefined,
            dataText: typeof options.dataText === 'string' ? options.dataText : undefined,
            timeoutMs: options.timeoutMs,
          }
        : { ipAddress: '' };
    return ipcRenderer.invoke('erp:printer:send-tcp', safeOpts);
  },
  printHtmlSilent: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            html: typeof options.html === 'string' ? options.html : '',
            printerName: typeof options.printerName === 'string' ? options.printerName.trim() : '',
            silent: options.silent !== false,
            copies: options.copies,
          }
        : { html: '' };
    return ipcRenderer.invoke('erp:printer:print-silent', safeOpts);
  },
  sendRawWindowsUsb: (options) => {
    const safeOpts =
      options && typeof options === 'object'
        ? {
            printerName: typeof options.printerName === 'string' ? options.printerName.trim() : '',
            dataText: typeof options.dataText === 'string' ? options.dataText : undefined,
            dataBase64: typeof options.dataBase64 === 'string' ? options.dataBase64 : undefined,
            docTitle: typeof options.docTitle === 'string' ? options.docTitle.trim().slice(0, 120) : undefined,
            timeoutMs: options.timeoutMs,
          }
        : {};
    return ipcRenderer.invoke('erp:printer:send-raw-usb', safeOpts);
  },
});

const desktopBridge = Object.freeze({
  isDesktop: true,
  phase: 'production-autoupdate',
  platform: process.platform,
  arch: process.arch,
  versions: Object.freeze({
    electron: process.versions.electron || '',
    chrome: process.versions.chrome || '',
    node: process.versions.node || '',
  }),

  /**
   * Health check to confirm IPC communication with Electron Main Process.
   * @returns {Promise<{ ok: boolean, timestamp: string }>}
   */
  ping: () => ipcRenderer.invoke('erp:ping'),

  /**
   * Returns safe desktop runtime metadata (app version, appId, packaging status).
   * @returns {Promise<{ appName: string, appId: string, version: string, isPackaged: boolean, platform: string, arch: string }>}
   */
  getAppInfo: () => ipcRenderer.invoke('erp:get-app-info'),

  /**
   * Opens an http/https URL safely in the user's default Windows browser.
   * @param {string} targetUrl
   * @returns {Promise<{ ok: boolean, error?: string }>}
   */
  openExternalUrl: (targetUrl) => {
    if (typeof targetUrl !== 'string' || !targetUrl.trim()) {
      return Promise.resolve({ ok: false, error: 'Invalid URL' });
    }
    try {
      const parsed = new URL(targetUrl.trim());
      if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
        return Promise.resolve({ ok: false, error: 'Blocked protocol' });
      }
      return ipcRenderer.invoke('erp:open-external', parsed.toString());
    } catch {
      return Promise.resolve({ ok: false, error: 'Malformed URL' });
    }
  },

  /**
   * Allowlisted Auto-Update bridge for branch computers.
   */
  updater: updaterBridge,

  /**
   * Allowlisted Printer bridge (OS printer discovery, Silent Print, Raw LAN/Wi-Fi TCP Port 9100).
   */
  printer: printerBridge,

  /**
   * Allowlisted Silent Local Disk Auto-Backup bridge (crash-safe atomic write & recovery).
   */
  power: Object.freeze({
    run: (action, backupStartedAt) => ipcRenderer.invoke('erp:power', { action, backupStartedAt }),
  }),

  autoBackup: Object.freeze({
    save: (jsonContent, fileName) => {
      if (typeof jsonContent !== 'string' || !jsonContent.trim()) {
        return Promise.resolve({ ok: false, error: 'Empty backup content' });
      }
      return ipcRenderer.invoke('erp:auto-backup:save', {
        jsonContent,
        fileName: typeof fileName === 'string' ? fileName.trim().slice(0, 140) : undefined,
      });
    },
    loadLatest: () => ipcRenderer.invoke('erp:auto-backup:load-latest'),
    saveZip: (bytes, fileName) => {
      if (!bytes || (bytes.length === 0)) {
        return Promise.resolve({ ok: false, error: 'Empty ZIP backup content' });
      }
      return ipcRenderer.invoke('erp:auto-backup:save-zip', {
        bytes: Array.isArray(bytes) ? bytes : Array.from(bytes),
        fileName: typeof fileName === 'string' ? fileName.trim().slice(0, 140) : undefined,
      });
    },
  }),

  /**
   * Allowlisted Automatic Daily Read-Only Excel (.xlsx) Backup & Shutdown Protection bridge.
   */
  excelBackup: Object.freeze({
    saveDailyExcel: (payload) => ipcRenderer.invoke('erp:excel-backup:save', payload),
    listDailyExcelHistory: () => ipcRenderer.invoke('erp:excel-backup:list-history'),
    verifyDailyExcelFile: (fileName) =>
      ipcRenderer.invoke('erp:excel-backup:verify-file', typeof fileName === 'string' ? fileName : ''),
    chooseBackupFolder: () => ipcRenderer.invoke('erp:excel-backup:choose-folder'),
    openBackupFolder: () => ipcRenderer.invoke('erp:excel-backup:open-folder'),
    onRequestFinalBackup: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, payload) => callback(payload || { reason: 'app_close' });
      ipcRenderer.on('erp:lifecycle:request-final-backup', handler);
      return () => ipcRenderer.removeListener('erp:lifecycle:request-final-backup', handler);
    },
    notifyFinalBackupDone: (result) => {
      ipcRenderer.send('erp:lifecycle:final-backup-done', result || { ok: true });
    },
    setLogoutCloseGuard: (active) => {
      ipcRenderer.send('erp:lifecycle:set-logout-guard', Boolean(active));
    },
    onCloseBlockedWhileLoggedIn: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = () => callback();
      ipcRenderer.on('erp:lifecycle:close-blocked-logged-in', handler);
      return () => ipcRenderer.removeListener('erp:lifecycle:close-blocked-logged-in', handler);
    },
  }),

  /**
   * Allowlisted Direct Local Disk (SQLite) & Private LAN Sync bridge.
   */
  lanSync: Object.freeze({
    getInfo: () => ipcRenderer.invoke('erp:lan-sync:get-info'),
    seedFromPc: (snapshot) => ipcRenderer.invoke('erp:lan-sync:seed-from-pc', { snapshot }),
    createBackup: (trigger) =>
      ipcRenderer.invoke('erp:lan-sync:create-backup', typeof trigger === 'string' ? trigger : 'manual'),
    listBackups: () => ipcRenderer.invoke('erp:lan-sync:list-backups'),
    restoreBackup: (fileName) =>
      ipcRenderer.invoke('erp:lan-sync:restore-backup', typeof fileName === 'string' ? fileName : ''),
    listDevices: () => ipcRenderer.invoke('erp:lan-sync:list-devices'),
    revokeDevice: (deviceId) =>
      ipcRenderer.invoke('erp:lan-sync:revoke-device', typeof deviceId === 'string' ? deviceId : ''),
    openDataFolder: () => ipcRenderer.invoke('erp:lan-sync:open-data-folder'),
    pushLocalOps: (ops) =>
      ipcRenderer.invoke('erp:lan-sync:push-local-ops', { ops: Array.isArray(ops) ? ops : [] }),
    pullLocalDeltas: (sinceSeq, limit) =>
      ipcRenderer.invoke('erp:lan-sync:pull-local-deltas', {
        sinceSeq: Number(sinceSeq || 0),
        limit: Number(limit || 300),
      }),
  }),
});

contextBridge.exposeInMainWorld('myErpDesktop', desktopBridge);
