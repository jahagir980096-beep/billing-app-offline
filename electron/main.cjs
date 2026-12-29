'use strict';

/**
 * MY ERP SHOP — Electron Desktop Main Process (Month 1, Phase 1 Development Shell)
 *
 * Security & Compatibility Guarantees:
 * - contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true
 * - Preserves existing Firebase production config & Firestore database ID unchanged
 * - Preserves existing Web PWA Service Worker while clearing/bypassing SW in Desktop mode
 * - Preserves ERP global keyboard shortcuts (including F11 Cost Passcode toggle)
 * - No automatic updates or production publishing in Phase 1
 */

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, screen, session, shell } = require('electron');
const { startDesktopLocalServer } = require('./localServer.cjs');
const { createDesktopUpdater } = require('./updater.cjs');
const {
  validateOfflineZipPackage,
  installOfflineZipPackage,
  validateOfflineExePackage,
  installOfflineExePackage,
  recordOnlineInstallAttempt,
  recordOnlineInstallFailureAndRollback,
  resolveActiveDistDir,
  getInstalledUpdateState,
  markRestartCompleted,
  rollbackFromBackup,
} = require('./offlineUpdater.cjs');
const {
  testTcpPrinterConnection,
  sendRawTcpPrintJob,
} = require('./networkPrinter.cjs');
const {
  resolveInstalledZebraPrinterName,
  sendRawBytesToWindowsPrinter,
} = require('./windowsRawPrinter.cjs');
const {
  saveDailyExcelAtomic,
  verifyDailyExcelFileOnDisk,
  scanAndListDailyExcelHistory,
} = require('./dailyExcelBackupDisk.cjs');
const {
  createLanSyncEngine,
  DEFAULT_LAN_PORT,
} = require('./lanSyncServer.cjs');

const APP_ID = 'com.billingapp.offline';
const APP_DISPLAY_NAME = 'Billing App';

/**
 * Reads centralized release metadata directly from root version-meta.json & package.json
 * (Single Source of Truth — zero hardcoded version or build strings in Electron main).
 */
function readCentralizedVersionMeta() {
  let pkgVersion = '';
  try {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      pkgVersion = String(pkg?.version || '').trim();
    }
  } catch {
    // fallback handled by app.getVersion()
  }

  let meta = {};
  try {
    const metaPath = path.join(__dirname, '..', 'version-meta.json');
    if (fs.existsSync(metaPath)) {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
    }
  } catch {
    meta = {};
  }

  const resolvedVersion = (typeof app?.getVersion === 'function' && app.getVersion()) || pkgVersion || '1.0.0';
  return {
    version: resolvedVersion,
    buildNumber: String(meta.buildNumber || resolvedVersion.replace(/\./g, '')).trim(),
    releaseDate: String(meta.releaseDate || '').trim(),
    releaseNotes: String(meta.releaseNotes || '').trim(),
  };
}

// Lock Windows AppUserModelId permanently so %APPDATA% & taskbar identity stay stable
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

/** @type {import('electron').BrowserWindow | null} */
let mainWindow = null;

/** @type {{ server: import('node:http').Server, url: string, port: number, close: () => Promise<void> } | null} */
let localServerHandle = null;

/** @type {string} */
let allowedAppOrigin = '';

/** @type {ReturnType<typeof createDesktopUpdater> | null} */
let desktopUpdater = null;

/** @type {ReturnType<typeof createLanSyncEngine> | null} */
let lanSyncEngine = null;

/** Tracks whether user manually zoomed via View menu so auto display-fit respects explicit zoom */
let manualZoomOverride = false;

/**
 * Computes optimal desktop UI zoom factor for small laptops (including 1366x768 at 125%/150% DPI)
 * as well as standard 1080p/1440p and large 4K displays so the full ERP fits cleanly without clipping.
 * @param {number} workWidth
 * @param {number} workHeight
 * @returns {number}
 */
function computeAutoZoomFactor(workWidth, workHeight) {
  const w = Number(workWidth) || 1366;
  const h = Number(workHeight) || 768;
  if (w < 1120 || h < 620) return 0.84;
  if (w < 1260 || h < 690) return 0.90;
  if (w < 1380 || h < 740) return 0.95;
  if (w >= 2200 && h >= 1200) return 1.05;
  return 1.0;
}

/**
 * Applies auto-fit zoom factor based on the display currently hosting mainWindow.
 * @param {import('electron').BrowserWindow | null} win
 * @param {boolean} [force]
 */
function applyAutoDisplayFit(win, force = false) {
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return;
  if (manualZoomOverride && !force) return;
  try {
    const display = screen.getDisplayMatching(win.getBounds()) || screen.getPrimaryDisplay();
    const wa = display?.workArea || { width: 1366, height: 768 };
    const zoom = computeAutoZoomFactor(wa.width, wa.height);
    win.webContents.setZoomFactor(zoom);
  } catch {
    // ignore display query errors
  }
}

// Prevent multiple instances from racing on IndexedDB / local offline queue
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

/**
 * Closes the local loopback dist server safely without touching any user data.
 */
async function closeLocalServerSafely() {
  if (localServerHandle) {
    const handle = localServerHandle;
    localServerHandle = null;
    await handle.close().catch(() => {});
  }
}

async function closeLanSyncServerSafely() {
  if (lanSyncEngine) {
    const engine = lanSyncEngine;
    lanSyncEngine = null;
    await engine.close().catch(() => {});
  }
}

/**
 * Determines whether a popup window should be allowed (e.g. Firebase Google Sign-In popup
 * or internal print preview iframe) vs opened externally in the OS browser.
 * @param {string} rawUrl
 * @returns {'allow' | 'external' | 'deny'}
 */
function classifyWindowOpenUrl(rawUrl) {
  if (!rawUrl || rawUrl === 'about:blank') {
    return 'allow';
  }
  try {
    const parsed = new URL(rawUrl);
    if (allowedAppOrigin && parsed.origin === allowedAppOrigin) {
      return 'allow';
    }
    const host = parsed.hostname.toLowerCase();
    // Allow Firebase Auth / Google Sign-In OAuth popups to complete cleanly
    if (
      parsed.protocol === 'https:' &&
      (host === 'accounts.google.com' ||
        host.endsWith('.firebaseapp.com') ||
        host.endsWith('.google.com') ||
        host === 'apis.google.com')
    ) {
      return 'allow';
    }
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return 'external';
    }
  } catch {
    return 'deny';
  }
  return 'deny';
}

/**
 * Builds a minimal desktop menu that does NOT steal F11 (used by MY SHOP ERP for
 * global Purchase Cost Passcode toggle) or other POS function keys (F2, F3, F5, F9, F10).
 */
function installDesktopApplicationMenu() {
  const isDevToolsAllowed = !app.isPackaged || process.env.MY_ERP_DEVTOOLS === '1';
  const viewSubmenu = [
    { role: 'reload', label: 'Reload Window' },
    { role: 'forceReload', label: 'Force Reload' },
    { type: 'separator' },
    {
      label: 'Auto-Fit Display Size',
      click: () => {
        manualZoomOverride = false;
        applyAutoDisplayFit(mainWindow, true);
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized()) {
          mainWindow.maximize();
        }
      },
    },
    {
      role: 'resetZoom',
      click: () => {
        manualZoomOverride = true;
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setZoomFactor(1.0);
      },
    },
    {
      role: 'zoomIn',
      click: () => {
        manualZoomOverride = true;
        if (mainWindow && !mainWindow.isDestroyed()) {
          const next = Math.min(1.5, Number((mainWindow.webContents.getZoomFactor() + 0.05).toFixed(2)));
          mainWindow.webContents.setZoomFactor(next);
        }
      },
    },
    {
      role: 'zoomOut',
      click: () => {
        manualZoomOverride = true;
        if (mainWindow && !mainWindow.isDestroyed()) {
          const next = Math.max(0.7, Number((mainWindow.webContents.getZoomFactor() - 0.05).toFixed(2)));
          mainWindow.webContents.setZoomFactor(next);
        }
      },
    },
  ];
  if (isDevToolsAllowed) {
    viewSubmenu.push({ type: 'separator' }, { role: 'toggleDevTools', label: 'Developer Tools' });
  }

  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Exit Billing App',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.close();
            } else {
              app.quit();
            }
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: viewSubmenu,
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'close' }],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Check for Updates...',
          click: () => {
            if (desktopUpdater) {
              void desktopUpdater.checkForUpdates();
            }
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('erp:open-updates-panel');
            }
          },
        },
        { type: 'separator' },
        {
          label: `Version ${app.getVersion()}`,
          enabled: false,
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getOfflineFallbackInfo() {
  const meta = readCentralizedVersionMeta();
  return {
    version: app.getVersion() || meta.version,
    buildNumber: meta.buildNumber,
    releaseDate: meta.releaseDate,
    releaseNotes: meta.releaseNotes,
    existingInstallPath: app.getPath('exe'),
  };
}

function broadcastOfflineProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send('erp:updater-offline-progress', payload);
  }
}

function isAuthorizedMainWindowSender(event) {
  return Boolean(
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.webContents &&
    event &&
    event.sender === mainWindow.webContents
  );
}

function registerIpcHandlers() {
  const userSelectedUpdateFiles = new Set();

  ipcMain.handle('erp:ping', () => ({
    ok: true,
    timestamp: new Date().toISOString(),
  }));

  ipcMain.handle('erp:power', async (event, options) => {
    const action = options && options.action;
    if (process.platform !== 'win32') return { ok: false, error: 'Windows only.' };
    if (action !== 'shutdown' && action !== 'restart') return { ok: false, error: 'Unknown action.' };
    if (!isAuthorizedMainWindowSender(event)) return { ok: false, error: 'Not allowed.' };
    try {
      const latest = path.join(app.getPath('userData'), 'auto-backups', 'latest-auto-backup.json');
      // Require a backup written just now that reads back as valid JSON
      if (fs.statSync(latest).mtimeMs < Number(options.backupStartedAt) - 2000) {
        return { ok: false, error: 'No new backup was written, so Windows was left running.' };
      }
      JSON.parse(fs.readFileSync(latest, 'utf8'));
    } catch {
      return { ok: false, error: 'Backup could not be verified, so Windows was left running.' };
    }
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'shutdown.exe');
    return new Promise((resolve) => {
      require('child_process').execFile(exe, [action === 'restart' ? '/r' : '/s', '/t', '0'], (err) =>
        resolve(err ? { ok: false, error: err.message } : { ok: true })
      );
    });
  });

  ipcMain.handle('erp:get-app-info', (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return null;
    }
    const userDataDir = app.getPath('userData');
    const state = getInstalledUpdateState(userDataDir, getOfflineFallbackInfo());
    return {
      appName: APP_DISPLAY_NAME,
      appId: APP_ID,
      version: state.installedVersion || app.getVersion(),
      packagedVersion: app.getVersion(),
      buildNumber: state.buildNumber,
      releaseDate: state.releaseDate,
      releaseNotes: state.releaseNotes,
      activeBundleMode: state.activeBundleMode,
      installPath: state.existingInstallPath,
      userDataPath: userDataDir,
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
    };
  });

  ipcMain.handle('erp:open-external', async (event, targetUrl) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (typeof targetUrl !== 'string' || !targetUrl.trim()) {
      return { ok: false, error: 'Invalid URL' };
    }
    try {
      const parsed = new URL(targetUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'Only http/https URLs are permitted.' };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to open URL' };
    }
  });

  ipcMain.handle('erp:updater:get-status', (event) => {
    if (!isAuthorizedMainWindowSender(event)) return null;
    return desktopUpdater ? desktopUpdater.getStatus() : null;
  });

  ipcMain.handle('erp:updater:get-logs', (event) => {
    if (!isAuthorizedMainWindowSender(event)) return { logFilePath: '', entries: [] };
    return desktopUpdater ? desktopUpdater.getLogs() : { logFilePath: '', entries: [] };
  });

  ipcMain.handle('erp:updater:check', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!desktopUpdater) {
      return { ok: false, error: 'Updater not initialized.' };
    }
    const safeOpts = options && typeof options === 'object' ? {
      feedUrl: typeof options.feedUrl === 'string' ? options.feedUrl : undefined,
      expectedSha512: typeof options.expectedSha512 === 'string' ? options.expectedSha512 : undefined,
      silent: Boolean(options.silent),
    } : {};
    return desktopUpdater.checkForUpdates(safeOpts);
  });

  ipcMain.handle('erp:updater:download', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!desktopUpdater) {
      return { ok: false, error: 'Updater not initialized.' };
    }
    return desktopUpdater.downloadUpdate();
  });

  ipcMain.handle('erp:updater:install', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!desktopUpdater) {
      return { ok: false, error: 'Updater not initialized.' };
    }
    return desktopUpdater.installAndRestart();
  });

  ipcMain.handle('erp:updater:download-online-zip', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!desktopUpdater) {
      return { ok: false, error: 'Updater not initialized.' };
    }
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
    return desktopUpdater.downloadAndInstallOnlineZip(safeOpts);
  });

  // --- Offline ZIP & Offline EXE Update IPC Handlers (Zero Internet Required) ---
  ipcMain.handle('erp:updater:offline-state', (event) => {
    if (!isAuthorizedMainWindowSender(event)) return null;
    const userDataDir = app.getPath('userData');
    return getInstalledUpdateState(userDataDir, getOfflineFallbackInfo());
  });

  ipcMain.handle('erp:updater:select-file', async (event, kind) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, canceled: false, filePath: '', error: 'Unauthorized IPC caller.' };
    }
    const isExe = kind === 'exe';
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: isExe
        ? 'Select Billing App Offline Installer (.exe)'
        : 'Select Billing App Offline Update Package (.zip)',
      properties: ['openFile'],
      filters: isExe
        ? [{ name: 'Windows Installer (.exe)', extensions: ['exe'] }]
        : [{ name: 'Billing App Update Package (.zip)', extensions: ['zip'] }],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: false, canceled: true, filePath: '' };
    }
    const resolvedPickedPath = path.resolve(result.filePaths[0]);
    userSelectedUpdateFiles.add(resolvedPickedPath);
    return { ok: true, canceled: false, filePath: resolvedPickedPath };
  });

  ipcMain.handle('erp:updater:validate-zip', (event, filePath) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.', checks: [], warnings: [] };
    }
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, error: 'Please select a .zip update file first.', checks: [], warnings: [] };
    }
    const resolvedPath = path.resolve(filePath.trim());
    if (!userSelectedUpdateFiles.has(resolvedPath)) {
      return {
        ok: false,
        error: 'Only .zip files explicitly chosen through the file picker can be validated.',
        checks: [],
        warnings: [],
      };
    }
    const userDataDir = app.getPath('userData');
    const state = getInstalledUpdateState(userDataDir, getOfflineFallbackInfo());
    return validateOfflineZipPackage(resolvedPath, {
      currentVersion: state.installedVersion,
      currentBuildNumber: state.buildNumber,
    });
  });

  ipcMain.handle('erp:updater:install-zip', (event, filePath) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, rolledBack: false, error: 'Unauthorized IPC caller.' };
    }
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, rolledBack: false, error: 'Please select a valid .zip update file.' };
    }
    const resolvedPath = path.resolve(filePath.trim());
    if (!userSelectedUpdateFiles.has(resolvedPath)) {
      return {
        ok: false,
        rolledBack: false,
        error: 'Only .zip files explicitly chosen through the file picker can be installed.',
      };
    }
    const userDataDir = app.getPath('userData');
    return installOfflineZipPackage(resolvedPath, {
      appDataDir: userDataDir,
      fallbackInfo: getOfflineFallbackInfo(),
      onProgress: (progress) => broadcastOfflineProgress(progress),
    });
  });

  ipcMain.handle('erp:updater:validate-exe', (event, filePath) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.', checks: [], warnings: [] };
    }
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, error: 'Please select a Windows .exe installer file first.', checks: [], warnings: [] };
    }
    const resolvedPath = path.resolve(filePath.trim());
    if (!userSelectedUpdateFiles.has(resolvedPath)) {
      return {
        ok: false,
        error: 'Only .exe installer files explicitly chosen through the file picker can be validated.',
        checks: [],
        warnings: [],
      };
    }
    const userDataDir = app.getPath('userData');
    const state = getInstalledUpdateState(userDataDir, getOfflineFallbackInfo());
    return validateOfflineExePackage(resolvedPath, {
      currentVersion: state.installedVersion,
      existingInstallPath: app.getPath('exe'),
      userDataPath: userDataDir,
    });
  });

  ipcMain.handle('erp:updater:install-exe', async (event, filePath) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, launched: false, error: 'Unauthorized IPC caller.' };
    }
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, launched: false, error: 'Please select a valid .exe installer file.' };
    }
    const resolvedPath = path.resolve(filePath.trim());
    if (!userSelectedUpdateFiles.has(resolvedPath)) {
      return {
        ok: false,
        launched: false,
        error: 'Only .exe installer files explicitly chosen through the file picker can be launched.',
      };
    }
    const userDataDir = app.getPath('userData');
    return installOfflineExePackage(resolvedPath, {
      appDataDir: userDataDir,
      fallbackInfo: getOfflineFallbackInfo(),
      beforeLaunch: closeLocalServerSafely,
      onProgress: (progress) => broadcastOfflineProgress(progress),
      onLaunched: () => {
        setTimeout(() => {
          app.exit(0);
        }, 450);
      },
    });
  });

  ipcMain.handle('erp:updater:rollback', (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    const userDataDir = app.getPath('userData');
    const safeOpts = options && typeof options === 'object' ? options : {};
    const actorName = typeof safeOpts.actorName === 'string' ? safeOpts.actorName.trim().slice(0, 100) : undefined;
    const actorRole = typeof safeOpts.actorRole === 'string' ? safeOpts.actorRole.trim().slice(0, 40) : undefined;
    const branchId = typeof safeOpts.branchId === 'string' ? safeOpts.branchId.trim().slice(0, 80) : undefined;
    const customReason = typeof safeOpts.reason === 'string' ? safeOpts.reason.trim().slice(0, 240) : '';
    return rollbackFromBackup(userDataDir, {
      fallbackInfo: getOfflineFallbackInfo(),
      actorName,
      actorRole,
      branchId,
      reason:
        customReason ||
        (actorName
          ? `${actorName} (${actorRole || 'staff'}) initiated password-verified manual rollback.`
          : 'Authorized user initiated password-verified manual rollback to previous verified backup.'),
    });
  });

  ipcMain.handle('erp:updater:restart-app', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    await closeLocalServerSafely();
    setImmediate(() => {
      app.relaunch();
      app.exit(0);
    });
    return { ok: true };
  });

  // --- Windows / OS Installed Printers, Silent Print & Raw TCP LAN/Wi-Fi Print IPC ---
  ipcMain.handle('erp:printer:list-system', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, printers: [], error: 'Unauthorized IPC caller.' };
    }
    try {
      const rawList = await mainWindow.webContents.getPrintersAsync();
      const printers = (Array.isArray(rawList) ? rawList : []).map((p) => ({
        name: String(p.name || ''),
        displayName: String(p.displayName || p.name || ''),
        description: String(p.description || ''),
        status: typeof p.status === 'number' ? p.status : 0,
        isDefault: Boolean(p.isDefault),
      }));
      return { ok: true, printers };
    } catch (err) {
      return {
        ok: false,
        printers: [],
        error: err instanceof Error ? err.message : 'Unable to enumerate installed OS printers.',
      };
    }
  });

  ipcMain.handle('erp:printer:test-tcp', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    const safeOpts = options && typeof options === 'object' ? options : {};
    return testTcpPrinterConnection({
      ipAddress: typeof safeOpts.ipAddress === 'string' ? safeOpts.ipAddress : '',
      port: safeOpts.port,
      timeoutMs: safeOpts.timeoutMs,
    });
  });

  ipcMain.handle('erp:printer:send-tcp', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, bytesSent: 0, error: 'Unauthorized IPC caller.' };
    }
    const safeOpts = options && typeof options === 'object' ? options : {};
    return sendRawTcpPrintJob({
      ipAddress: typeof safeOpts.ipAddress === 'string' ? safeOpts.ipAddress : '',
      port: safeOpts.port,
      dataBase64: typeof safeOpts.dataBase64 === 'string' ? safeOpts.dataBase64 : undefined,
      dataText: typeof safeOpts.dataText === 'string' ? safeOpts.dataText : undefined,
      timeoutMs: safeOpts.timeoutMs,
    });
  });

  // Direct Windows USB Raw ZPL Spooler (winspool.drv RAW passthrough) — sends ^MTD/^MTT & ZPL labels natively from Windows EXE
  ipcMain.handle('erp:printer:send-raw-usb', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    const safeOpts = options && typeof options === 'object' ? options : {};
    const requestedName = typeof safeOpts.printerName === 'string' ? safeOpts.printerName.trim() : '';
    let resolvedName = '';
    try {
      const installed = await mainWindow.webContents.getPrintersAsync();
      resolvedName = resolveInstalledZebraPrinterName(installed, requestedName);
    } catch {
      resolvedName = requestedName;
    }
    if (!resolvedName) {
      return {
        ok: false,
        error: requestedName
          ? `Installed Zebra printer "${requestedName}" was not found in Windows Printers & Scanners.`
          : 'No installed Zebra GC420t / ZDesigner printer found in Windows Printers & Scanners.',
      };
    }
    return sendRawBytesToWindowsPrinter({
      printerName: resolvedName,
      dataText: typeof safeOpts.dataText === 'string' ? safeOpts.dataText : undefined,
      dataBase64: typeof safeOpts.dataBase64 === 'string' ? safeOpts.dataBase64 : undefined,
      docTitle: typeof safeOpts.docTitle === 'string' ? safeOpts.docTitle : 'Billing App Zebra ZPL',
      timeoutMs: safeOpts.timeoutMs,
    });
  });

  ipcMain.handle('erp:printer:print-silent', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, silent: true, error: 'Unauthorized IPC caller.' };
    }
    const safeOpts = options && typeof options === 'object' ? options : {};
    const html = typeof safeOpts.html === 'string' ? safeOpts.html : '';
    const requestedPrinter = typeof safeOpts.printerName === 'string' ? safeOpts.printerName.trim() : '';
    const silent = safeOpts.silent !== false;
    const copies = Math.max(1, Math.min(50, Math.round(Number(safeOpts.copies) || 1)));

    if (!html || html.length > 4 * 1024 * 1024) {
      return { ok: false, silent, error: 'Invalid or oversized print HTML document.' };
    }

    // Verify requested printer against actual OS-installed printers before silent dispatch
    let resolvedDeviceName = '';
    if (requestedPrinter && mainWindow && !mainWindow.isDestroyed()) {
      try {
        const installed = await mainWindow.webContents.getPrintersAsync();
        const exact = installed.find(
          (p) =>
            p.name.toLowerCase() === requestedPrinter.toLowerCase() ||
            (p.displayName || '').toLowerCase() === requestedPrinter.toLowerCase()
        );
        if (exact) {
          resolvedDeviceName = exact.name;
        } else if (silent) {
          return {
            ok: false,
            silent,
            code: 'PRINTER_NOT_FOUND',
            error: `Installed printer "${requestedPrinter}" was not found on this computer. Choose an installed printer or use Print Dialog.`,
          };
        }
      } catch {
        // Proceed with OS default if printer list lookup fails
      }
    }

    let printWindow = null;
    try {
      printWindow = new BrowserWindow({
        show: false,
        width: 900,
        height: 1200,
        webPreferences: {
          javascript: false,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
        },
      });

      const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
      await printWindow.loadURL(dataUrl);

      const printResult = await new Promise((resolve) => {
        printWindow.webContents.print(
          {
            silent,
            printBackground: true,
            ...(resolvedDeviceName ? { deviceName: resolvedDeviceName } : {}),
            copies,
            margins: { marginType: 'none' },
          },
          (success, failureReason) => {
            resolve({
              ok: Boolean(success),
              printerName: resolvedDeviceName || 'OS Default Printer',
              silent,
              error: success ? undefined : String(failureReason || 'Print cancelled or failed.'),
            });
          }
        );
      });

      return printResult;
    } catch (err) {
      return {
        ok: false,
        silent,
        error: err instanceof Error ? err.message : 'Silent print execution failed.',
      };
    } finally {
      if (printWindow && !printWindow.isDestroyed()) {
        try {
          printWindow.close();
        } catch {
          // ignore close errors
        }
      }
    }
  });

  const hasOperationalBackupData = (parsed) => {
    if (!parsed || typeof parsed !== 'object') return false;
    const root = parsed.database || parsed.data || parsed.snapshot || parsed;
    if (!root || typeof root !== 'object') return false;
    const keys = [
      'sales',
      'purchases',
      'accessories',
      'accessoryInventory',
      'mobilePhones',
      'mobileInventory',
      'watches',
      'watchInventory',
      'stockBatches',
      'parties',
      'cashbook',
      'dailyCashRecords',
      'serviceJobs',
      'paymentVouchers',
      'warrantyDiaryEntries',
      'shopMoneyAccessRecords',
      'storeAccounts',
      'branchCashCollections',
      'dailyCashVouchers',
    ];
    for (const k of keys) {
      if (Array.isArray(root[k]) && root[k].length > 0) return true;
    }
    const hasBranches = Array.isArray(root.branches) && root.branches.length > 0;
    const hasEmps =
      (Array.isArray(root.employees) && root.employees.length > 0) ||
      (Array.isArray(root.users) && root.users.length > 0);
    return hasBranches && hasEmps;
  };

  const resolveDiskBackupTimestamp = (parsed, fallbackMtimeIso) => {
    try {
      const root = parsed && (parsed.database || parsed.data || parsed.snapshot || parsed);
      const candidates = [
        parsed && parsed.exportedAt,
        parsed && parsed.savedAt,
        root && root.savedAt,
        fallbackMtimeIso,
      ];
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim() && !Number.isNaN(Date.parse(c.trim()))) {
          return c.trim();
        }
      }
    } catch {
      // ignore timestamp parse failure
    }
    return fallbackMtimeIso;
  };

  // Crash-Safe Silent Local Disk Auto-Backup (atomic temp-file + rename so power cuts never corrupt/delete data)
  ipcMain.handle('erp:auto-backup:save', async (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const safeOpts = options && typeof options === 'object' ? options : {};
      const jsonContent = typeof safeOpts.jsonContent === 'string' ? safeOpts.jsonContent : '';
      if (!jsonContent || jsonContent.length < 20 || jsonContent.length > 64 * 1024 * 1024) {
        return { ok: false, error: 'Invalid backup payload size.' };
      }
      // Verify JSON parses cleanly and contains real operational data before touching disk
      const parsed = JSON.parse(jsonContent);
      if (!hasOperationalBackupData(parsed)) {
        return { ok: false, error: 'Skipped empty backup payload to protect existing disk backup.' };
      }

      const backupDir = path.join(app.getPath('userData'), 'auto-backups');
      fs.mkdirSync(backupDir, { recursive: true });

      const latestPath = path.join(backupDir, 'latest-auto-backup.json');
      const tmpPath = `${latestPath}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, jsonContent, 'utf8');
      fs.renameSync(tmpPath, latestPath);

      const todayYmd = new Date().toISOString().slice(0, 10);
      const dailyFileName = `BILLING_APP_Auto_${todayYmd}.json`;
      const dailyPath = path.join(backupDir, dailyFileName);
      const dailyTmp = `${dailyPath}.${Date.now()}.tmp`;
      fs.writeFileSync(dailyTmp, jsonContent, 'utf8');
      fs.renameSync(dailyTmp, dailyPath);

      // Mirror latest-auto-backup.json into custom backup folder vault (if selected & reachable)
      // so PC restart / app reopen automatically restores the exact same latest state.
      try {
        const cfgPath = path.join(app.getPath('userData'), 'excel-backup-config.json');
        if (fs.existsSync(cfgPath)) {
          const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
          const customDir = typeof cfg?.customBaseDir === 'string' ? cfg.customBaseDir.trim() : '';
          if (customDir && fs.existsSync(customDir)) {
            const customVault = path.join(customDir, 'MY_ERP_BACKUPS', '.vault');
            fs.mkdirSync(customVault, { recursive: true });
            const mirrorTmp = path.join(customVault, `latest-auto-backup.${Date.now()}.tmp`);
            const mirrorPath = path.join(customVault, 'latest-auto-backup.json');
            fs.writeFileSync(mirrorTmp, jsonContent, 'utf8');
            fs.renameSync(mirrorTmp, mirrorPath);
          }
        }
      } catch {
        // Non-blocking mirror fallback
      }

      // Retain last 14 daily auto-backup snapshots cleanly
      try {
        const dailyFiles = fs
          .readdirSync(backupDir)
          .filter((f) => /^(BILLING_APP|MY_ERP_SHOP)_Auto_\d{4}-\d{2}-\d{2}\.json$/.test(f))
          .sort();
        while (dailyFiles.length > 14) {
          const oldest = dailyFiles.shift();
          if (oldest) {
            try {
              fs.unlinkSync(path.join(backupDir, oldest));
            } catch {
              // ignore prune failure
            }
          }
        }
      } catch {
        // ignore prune listing error
      }

      return {
        ok: true,
        fileName: dailyFileName,
        dir: backupDir,
        savedAt: resolveDiskBackupTimestamp(parsed, new Date().toISOString()),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save local disk auto-backup.',
      };
    }
  });

  // Helper to resolve custom user-selected Excel backup folder + lock/missing state
  const resolveExcelBackupConfig = () => {
    const fallbackDir = app.getPath('userData');
    try {
      const cfgPath = path.join(app.getPath('userData'), 'excel-backup-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        const customDir =
          parsed && typeof parsed.customBaseDir === 'string' ? parsed.customBaseDir.trim() : '';
        const folderLocked = Boolean(parsed?.folderLocked || customDir);
        if (customDir) {
          if (fs.existsSync(customDir)) {
            return {
              baseDir: customDir,
              folderLocked,
              folderMissing: false,
              missingFolderPath: undefined,
            };
          }
          return {
            baseDir: fallbackDir,
            folderLocked,
            folderMissing: true,
            missingFolderPath: customDir,
          };
        }
        return {
          baseDir: fallbackDir,
          folderLocked,
          folderMissing: false,
          missingFolderPath: undefined,
        };
      }
    } catch {
      // Fallback to default userData
    }
    return {
      baseDir: fallbackDir,
      folderLocked: false,
      folderMissing: false,
      missingFolderPath: undefined,
    };
  };

  const getExcelBackupBaseDir = () => resolveExcelBackupConfig().baseDir;

  ipcMain.handle('erp:auto-backup:load-latest', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const backupDir = path.join(app.getPath('userData'), 'auto-backups');
      const candidates = [];
      const tryCollectCandidate = (filePath, fileName) => {
        try {
          if (!fs.existsSync(filePath)) return;
          const raw = fs.readFileSync(filePath, 'utf8');
          if (!raw || !raw.trim().startsWith('{')) return;
          const parsed = JSON.parse(raw);
          if (!hasOperationalBackupData(parsed)) return;
          const stat = fs.statSync(filePath);
          const savedAt = resolveDiskBackupTimestamp(parsed, stat.mtime.toISOString());
          candidates.push({
            fileName,
            jsonContent: raw,
            savedAt,
            ms: Date.parse(savedAt) || stat.mtimeMs || 0,
          });
        } catch {
          // Ignore corrupt/partial file and continue checking fallback candidates
        }
      };

      if (fs.existsSync(backupDir)) {
        tryCollectCandidate(path.join(backupDir, 'latest-auto-backup.json'), 'latest-auto-backup.json');

        let dailyFiles = [];
        try {
          dailyFiles = fs
            .readdirSync(backupDir)
            .filter((f) => /^(BILLING_APP|MY_ERP_SHOP)_(Daily)?Auto_\d{4}-\d{2}-\d{2}.*\.json$/.test(f))
            .sort()
            .reverse()
            .slice(0, 7);
        } catch {
          dailyFiles = [];
        }
        for (const file of dailyFiles) {
          tryCollectCandidate(path.join(backupDir, file), file);
        }
      }

      // Also check custom backup folder mirror so PC boot / fresh profile auto-restores seamlessly
      const cfg = resolveExcelBackupConfig();
      if (!cfg.folderMissing && cfg.baseDir !== app.getPath('userData')) {
        tryCollectCandidate(
          path.join(cfg.baseDir, 'MY_ERP_BACKUPS', '.vault', 'latest-auto-backup.json'),
          'custom-vault:latest-auto-backup.json'
        );
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => b.ms - a.ms);
        const best = candidates[0];
        return {
          ok: true,
          fileName: best.fileName,
          jsonContent: best.jsonContent,
          savedAt: best.savedAt,
        };
      }
      return { ok: false, error: 'No valid local disk auto-backup found.' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load local disk auto-backup.',
      };
    }
  });

  // Automatic Daily Read-Only Excel (.xlsx) Backup IPC handlers (MY_ERP_BACKUPS/ERP_BACKUP_YYYY-MM-DD.xlsx)
  ipcMain.handle('erp:excel-backup:save', async (event, payload) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    const cfg = resolveExcelBackupConfig();
    const res = saveDailyExcelAtomic(cfg.baseDir, payload);
    return {
      ...res,
      folderMissing: cfg.folderMissing,
      missingFolderPath: cfg.missingFolderPath,
    };
  });

  ipcMain.handle('erp:excel-backup:list-history', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, files: [], error: 'Unauthorized IPC caller.' };
    }
    const cfg = resolveExcelBackupConfig();
    const res = scanAndListDailyExcelHistory(cfg.baseDir);
    return {
      ...res,
      folderLocked: cfg.folderLocked,
      folderMissing: cfg.folderMissing,
      missingFolderPath: cfg.missingFolderPath,
    };
  });

  ipcMain.handle('erp:excel-backup:verify-file', async (event, fileName) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    return verifyDailyExcelFileOnDisk(getExcelBackupBaseDir(), fileName, {
      autoRecoverFromVault: true,
    });
  });

  ipcMain.handle('erp:excel-backup:choose-folder', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const picked = await dialog.showOpenDialog(mainWindow || undefined, {
        title: 'Select Billing App Excel Backup Folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths || !picked.filePaths[0]) {
        return { ok: false, canceled: true };
      }
      const chosenBase = picked.filePaths[0];
      const targetFolder = path.join(chosenBase, 'BILLING_APP_BACKUPS');
      fs.mkdirSync(targetFolder, { recursive: true });
      const cfgPath = path.join(app.getPath('userData'), 'excel-backup-config.json');
      fs.writeFileSync(
        cfgPath,
        JSON.stringify(
          { customBaseDir: chosenBase, folderLocked: true, updatedAt: new Date().toISOString() },
          null,
          2
        ),
        'utf8'
      );
      return { ok: true, folderPath: targetFolder, folderLocked: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to select backup folder.',
      };
    }
  });

  ipcMain.handle('erp:auto-backup:save-zip', async (event, payload) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const safeRaw = payload && typeof payload === 'object' ? payload : {};
      const rawBytes = safeRaw.bytes;
      const rawName = typeof safeRaw.fileName === 'string' ? safeRaw.fileName.trim() : '';
      const safeName = (rawName || `BILLING_APP_Backup_${Date.now()}.zip`).replace(/[\\/:*?"<>|]+/g, '_');
      const finalName = safeName.toLowerCase().endsWith('.zip') ? safeName : `${safeName}.zip`;
      const buf = Buffer.isBuffer(rawBytes)
        ? rawBytes
        : rawBytes instanceof Uint8Array
          ? Buffer.from(rawBytes)
          : Array.isArray(rawBytes)
            ? Buffer.from(rawBytes)
            : null;
      if (!buf || buf.length === 0) {
        return { ok: false, error: 'Empty ZIP backup payload.' };
      }
      const baseDir = getExcelBackupBaseDir();
      const targetDir = path.join(baseDir, 'BILLING_APP_BACKUPS');
      fs.mkdirSync(targetDir, { recursive: true });
      const targetPath = path.join(targetDir, finalName);
      const tmpPath = `${targetPath}.tmp-${Date.now()}`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, targetPath);
      return {
        ok: true,
        fileName: finalName,
        filePath: targetPath,
        folderPath: targetDir,
        sizeBytes: buf.length,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to write ZIP backup to disk.',
      };
    }
  });

  ipcMain.handle('erp:excel-backup:open-folder', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const folderPath = path.join(getExcelBackupBaseDir(), 'MY_ERP_BACKUPS');
      fs.mkdirSync(folderPath, { recursive: true });
      await shell.openPath(folderPath);
      return { ok: true, folderPath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to open backup folder.',
      };
    }
  });

  ipcMain.on('erp:lifecycle:final-backup-done', (event, result) => {
    if (!isAuthorizedMainWindowSender(event)) return;
    if (typeof resolvePendingFinalBackup === 'function') {
      const done = resolvePendingFinalBackup;
      resolvePendingFinalBackup = null;
      done(result || { ok: true });
    }
  });

  ipcMain.on('erp:lifecycle:set-logout-guard', (event, active) => {
    if (!isAuthorizedMainWindowSender(event)) return;
    isUserLoggedInCloseGuardActive = Boolean(active);
  });

  // --- Direct Local Disk (SQLite) & Private LAN Sync IPC Handlers ---
  ipcMain.handle('erp:lan-sync:get-info', (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      return lanSyncEngine.getServerStatus();
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to read LAN sync status.' };
    }
  });

  ipcMain.handle('erp:lan-sync:seed-from-pc', (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      const safeOpts = options && typeof options === 'object' ? options : {};
      const snapshot = safeOpts.snapshot;
      if (!snapshot || (typeof snapshot !== 'string' && typeof snapshot !== 'object')) {
        return { ok: false, error: 'Invalid snapshot payload.' };
      }
      if (typeof snapshot === 'string' && snapshot.length > 64 * 1024 * 1024) {
        return { ok: false, error: 'Snapshot payload exceeds 64MB limit.' };
      }
      return lanSyncEngine.importFullSnapshotIntoSqlite(snapshot, {
        updatedBy: 'pc-host',
        deviceId: 'pc-host',
        allowAdminOverride: false,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to sync PC data to SQLite.' };
    }
  });

  ipcMain.handle('erp:lan-sync:create-backup', (event, trigger) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      const safeTrigger = typeof trigger === 'string' ? trigger.slice(0, 24) : 'manual';
      const backup = lanSyncEngine.createVerifiedBackup(safeTrigger);
      return { ok: true, backup };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'SQLite backup failed.' };
    }
  });

  ipcMain.handle('erp:lan-sync:list-backups', (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, backups: [], error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, backups: [], error: 'LAN Sync server is not running yet.' };
    }
    try {
      return { ok: true, backups: lanSyncEngine.listBackups() };
    } catch (err) {
      return { ok: false, backups: [], error: err instanceof Error ? err.message : 'Unable to list SQLite backups.' };
    }
  });

  ipcMain.handle('erp:lan-sync:restore-backup', (event, fileName) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      return lanSyncEngine.restoreFromBackupFile(typeof fileName === 'string' ? fileName : '');
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'SQLite restore failed.' };
    }
  });

  ipcMain.handle('erp:lan-sync:list-devices', (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, devices: [], error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, devices: [], error: 'LAN Sync server is not running yet.' };
    }
    try {
      return { ok: true, devices: lanSyncEngine.listDevices() };
    } catch (err) {
      return { ok: false, devices: [], error: err instanceof Error ? err.message : 'Unable to list connected devices.' };
    }
  });

  ipcMain.handle('erp:lan-sync:revoke-device', (event, deviceId) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      return lanSyncEngine.revokeDevice(typeof deviceId === 'string' ? deviceId : '');
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to revoke device.' };
    }
  });

  ipcMain.handle('erp:lan-sync:open-data-folder', async (event) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    try {
      const targetDir = lanSyncEngine
        ? lanSyncEngine.shopDataDir
        : path.join(app.getPath('userData'), 'shop-data');
      fs.mkdirSync(targetDir, { recursive: true });
      await shell.openPath(targetDir);
      return { ok: true, folderPath: targetDir };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Unable to open shop-data folder.' };
    }
  });

  ipcMain.handle('erp:lan-sync:push-local-ops', (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, error: 'LAN Sync server is not running yet.' };
    }
    try {
      const safeOpts = options && typeof options === 'object' ? options : {};
      const ops = Array.isArray(safeOpts.ops) ? safeOpts.ops : [];
      if (ops.length === 0) {
        return { ok: true, appliedCount: 0, duplicateCount: 0, conflictCount: 0, rejectedCount: 0, applied: [], duplicates: [], conflicts: [], rejected: [], latestSeq: lanSyncEngine.getLatestSeq() };
      }
      const hostAuth = {
        role: 'super_admin',
        user_id: 'pc-host',
        branch_id: 'ALL',
        assignedBranchIds: ['ALL'],
        device_id: 'pc-host',
      };
      return lanSyncEngine.pushOps(hostAuth, 'pc-host', ops);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to push PC changes to SQLite.' };
    }
  });

  ipcMain.handle('erp:lan-sync:pull-local-deltas', (event, options) => {
    if (!isAuthorizedMainWindowSender(event)) {
      return { ok: false, changes: [], error: 'Unauthorized IPC caller.' };
    }
    if (!lanSyncEngine) {
      return { ok: false, changes: [], error: 'LAN Sync server is not running yet.' };
    }
    try {
      const safeOpts = options && typeof options === 'object' ? options : {};
      const sinceSeq = Number(safeOpts.sinceSeq || 0);
      const limit = Number(safeOpts.limit || 300);
      const hostAuth = {
        role: 'super_admin',
        user_id: 'pc-host',
        branch_id: 'ALL',
        assignedBranchIds: ['ALL'],
        device_id: 'pc-host',
      };
      return lanSyncEngine.pullChanges(hostAuth, sinceSeq, limit);
    } catch (err) {
      return { ok: false, changes: [], error: err instanceof Error ? err.message : 'Failed to pull mobile changes from SQLite.' };
    }
  });
}

async function resolveStartUrl() {
  // Optional dev server override (e.g. MY_ERP_DEV_URL=http://127.0.0.1:3000)
  const devUrlRaw = (process.env.MY_ERP_DEV_URL || '').trim();
  if (!app.isPackaged && devUrlRaw) {
    const parsed = new URL(devUrlRaw);
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
      allowedAppOrigin = parsed.origin;
      return parsed.toString();
    }
  }

  // Serve verified offline ZIP live-update bundle if active, falling back cleanly to packaged dist/
  const userDataDir = app.getPath('userData');
  markRestartCompleted(userDataDir);
  const packagedDistDir = path.resolve(__dirname, '..', 'dist');
  const fallbackInfo = getOfflineFallbackInfo();
  const resolvedBundle = resolveActiveDistDir(
    userDataDir,
    packagedDistDir,
    app.getVersion(),
    fallbackInfo.buildNumber
  );
  const installedState = getInstalledUpdateState(userDataDir, fallbackInfo);

  localServerHandle = await startDesktopLocalServer({
    distDir: resolvedBundle.distDir,
    appVersion: installedState.installedVersion || app.getVersion(),
    buildNumber: installedState.buildNumber,
    activeBundleMode: resolvedBundle.mode,
    getDistDir: () =>
      resolveActiveDistDir(
        userDataDir,
        packagedDistDir,
        app.getVersion(),
        getOfflineFallbackInfo().buildNumber
      ).distDir,
    getRuntimeMeta: () => {
      const fb = getOfflineFallbackInfo();
      const rb = resolveActiveDistDir(userDataDir, packagedDistDir, app.getVersion(), fb.buildNumber);
      const st = getInstalledUpdateState(userDataDir, fb);
      return {
        appVersion: st.installedVersion || app.getVersion(),
        buildNumber: st.buildNumber,
        activeBundleMode: rb.mode,
      };
    },
  });
  allowedAppOrigin = new URL(localServerHandle.url).origin;
  return localServerHandle.url;
}

async function createMainWindow() {
  // Safely clear any Service Worker registrations, CacheStorage, and HTTP disk cache in Desktop mode
  // WITHOUT touching IndexedDB, localStorage, or Firebase Auth cookies/persistence.
  try {
    await session.defaultSession.clearStorageData({
      storages: ['serviceworkers', 'cachestorage'],
    });
    await session.defaultSession.clearCache();
  } catch (err) {
    console.warn('[MY ERP Desktop] Service Worker / HTTP cache cleanup warning:', err);
  }

  const startUrl = await resolveStartUrl();
  const isDevToolsAllowed = !app.isPackaged || process.env.MY_ERP_DEVTOOLS === '1';

  const iconCandidates = process.platform === 'win32'
    ? [
        path.resolve(__dirname, '..', 'build', 'icon.ico'),
        path.resolve(__dirname, '..', 'build', 'icon.png'),
        path.resolve(__dirname, '..', 'dist', 'brand', 'billing-app-logo.png'),
      ]
    : [
        path.resolve(__dirname, '..', 'build', 'icon.png'),
        path.resolve(__dirname, '..', 'dist', 'brand', 'billing-app-logo.png'),
      ];
  const resolvedWindowIcon = iconCandidates.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });

  const primaryWorkArea = screen.getPrimaryDisplay()?.workArea || {
    x: 0,
    y: 0,
    width: 1366,
    height: 768,
  };
  const initialWidth = Math.max(800, primaryWorkArea.width);
  const initialHeight = Math.max(540, primaryWorkArea.height);

  mainWindow = new BrowserWindow({
    title: `${APP_DISPLAY_NAME} — Desktop`,
    ...(resolvedWindowIcon ? { icon: resolvedWindowIcon } : {}),
    x: primaryWorkArea.x,
    y: primaryWorkArea.y,
    width: initialWidth,
    height: initialHeight,
    minWidth: Math.min(800, primaryWorkArea.width),
    minHeight: Math.min(540, primaryWorkArea.height),
    backgroundColor: '#0b1220',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true,
      devTools: isDevToolsAllowed,
    },
  });

  // Security guard: control child windows / popups strictly
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const decision = classifyWindowOpenUrl(url);
    if (decision === 'allow') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
          },
        },
      };
    }
    if (decision === 'external') {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Security guard: prevent unexpected top-level navigation away from local app origin
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (allowedAppOrigin && parsed.origin === allowedAppOrigin) {
        return;
      }
      // Allow Firebase Auth redirect flows if initiated
      const host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol === 'https:' &&
        (host === 'accounts.google.com' || host.endsWith('.firebaseapp.com'))
      ) {
        return;
      }
      event.preventDefault();
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(targetUrl);
      }
    } catch {
      event.preventDefault();
    }
  });

  const handleDisplayMetricsChange = () => {
    applyAutoDisplayFit(mainWindow);
  };
  screen.on('display-metrics-changed', handleDisplayMetricsChange);

  mainWindow.webContents.on('did-finish-load', () => {
    applyAutoDisplayFit(mainWindow);
  });

  // Prevent Windows hidden native menu bar from intercepting Alt+S (Sales Invoice shortcut)
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (
      input.type === 'keyDown' &&
      input.alt &&
      !input.control &&
      !input.meta &&
      !input.shift &&
      (input.code === 'KeyS' || String(input.key || '').toLowerCase() === 's')
    ) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setMenuBarVisibility(false);
      }
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    applyAutoDisplayFit(mainWindow);
    mainWindow.show();
  });

  let finalBackupCompletedForClose = false;
  mainWindow.on('close', (event) => {
    if (finalBackupCompletedForClose || !mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    if (isUserLoggedInCloseGuardActive && !isAppShuttingDownOrUpdating) {
      event.preventDefault();
      try {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        mainWindow.webContents.send('erp:lifecycle:close-blocked-logged-in');
      } catch {
        // ignore
      }
      return;
    }
    event.preventDefault();
    finalBackupCompletedForClose = true;
    void requestRendererFinalBackup('app_close', 4500).finally(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.destroy();
      }
    });
  });

  mainWindow.on('closed', () => {
    screen.removeListener('display-metrics-changed', handleDisplayMetricsChange);
    mainWindow = null;
  });

  await mainWindow.loadURL(startUrl);
}

let resolvePendingFinalBackup = null;
let isUserLoggedInCloseGuardActive = false;
let isAppShuttingDownOrUpdating = false;

function requestRendererFinalBackup(reason, timeoutMs = 4500) {
  return new Promise((resolve) => {
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.webContents) {
      resolve({ ok: false, error: 'Main window unavailable' });
      return;
    }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolvePendingFinalBackup = null;
      resolve(result || { ok: true });
    };
    const timer = setTimeout(() => {
      finish({ ok: false, error: `Final backup timeout (${reason})` });
    }, timeoutMs);
    resolvePendingFinalBackup = finish;
    try {
      mainWindow.webContents.send('erp:lifecycle:request-final-backup', { reason });
    } catch {
      finish({ ok: false, error: 'Failed to notify renderer for final backup' });
    }
  });
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
});

app.whenReady().then(async () => {
  // Startup power-failure scan: clean orphaned *.tmp files & auto-recover any corrupt .xlsx from .vault/
  try {
    scanAndListDailyExcelHistory(app.getPath('userData'));
  } catch {
    // Non-fatal startup scan
  }

  desktopUpdater = createDesktopUpdater({
    app,
    getMainWindow: () => mainWindow,
    beforeQuitAndInstall: async () => {
      isAppShuttingDownOrUpdating = true;
      await closeLocalServerSafely();
    },
    createPreUpdateBackup: ({ availableVersion, downloadedFile }) => {
      const userDataDir = app.getPath('userData');
      const state = getInstalledUpdateState(userDataDir, getOfflineFallbackInfo());
      return recordOnlineInstallAttempt(userDataDir, {
        fromVersion: state.installedVersion,
        fromBuildNumber: state.buildNumber,
        toVersion: availableVersion || 'latest',
        fileName: downloadedFile ? path.basename(downloadedFile) : undefined,
        requireBackup: true,
      });
    },
    onInstallFailureRollback: async ({ reason, availableVersion }) => {
      isAppShuttingDownOrUpdating = false;
      const userDataDir = app.getPath('userData');
      recordOnlineInstallFailureAndRollback(userDataDir, {
        fallbackInfo: getOfflineFallbackInfo(),
        toVersion: availableVersion || 'latest',
        reason,
      });
      // Ensure local embedded server is running again if closeLocalServerSafely already stopped it
      if (!localServerHandle) {
        try {
          await resolveStartUrl();
        } catch {
          // Non-fatal recovery attempt
        }
      }
    },
    installOnlineZipFile: (zipFilePath) => {
      const userDataDir = app.getPath('userData');
      return installOfflineZipPackage(zipFilePath, {
        appDataDir: userDataDir,
        fallbackInfo: getOfflineFallbackInfo(),
        method: 'online-zip',
        onProgress: (progress) => broadcastOfflineProgress({ ...progress, method: 'online' }),
      });
    },
    getEffectiveVersion: () => {
      try {
        const userDataDir = app.getPath('userData');
        return getInstalledUpdateState(userDataDir, getOfflineFallbackInfo()).installedVersion;
      } catch {
        return app.getVersion();
      }
    },
  });

  installDesktopApplicationMenu();
  registerIpcHandlers();

  // Windows Shutdown / Restart final backup protection
  try {
    powerMonitor.on('shutdown', (event) => {
      isAppShuttingDownOrUpdating = true;
      if (event && typeof event.preventDefault === 'function') {
        event.preventDefault();
      }
      void requestRendererFinalBackup('os_shutdown', 3500).finally(() => {
        app.quit();
      });
    });
  } catch {
    // Ignore on platforms where powerMonitor.shutdown is unsupported
  }

  // Start Direct Local Disk SQLite & Private LAN Sync Server automatically on app boot
  try {
    const userDataDir = app.getPath('userData');
    lanSyncEngine = createLanSyncEngine({
      baseDir: userDataDir,
      shopDataDir: path.join(userDataDir, 'shop-data'),
      appVersion: app.getVersion(),
      serverName: `${APP_DISPLAY_NAME} PC Server`,
      lanPort: DEFAULT_LAN_PORT,
    });
    const packagedDistDir = path.resolve(__dirname, '..', 'dist');
    const getActiveLanDistDir = () =>
      resolveActiveDistDir(
        userDataDir,
        packagedDistDir,
        app.getVersion(),
        getOfflineFallbackInfo().buildNumber
      ).distDir;
    const lanInfo = await lanSyncEngine.startStandaloneHttpServer({
      port: DEFAULT_LAN_PORT,
      allowFallbackPort: true,
      distDir: getActiveLanDistDir(),
      getDistDir: getActiveLanDistDir,
    });
    console.log(`[Billing App LAN Sync] Ready on port ${lanInfo.port} (${lanSyncEngine.dbPath})`);
  } catch (err) {
    console.warn('[Billing App LAN Sync] Startup warning (desktop billing still works offline):', err);
  }

  try {
    await createMainWindow();
    desktopUpdater.startBackgroundSchedule();
  } catch (err) {
    console.error('[MY ERP Desktop] Failed to initialize window:', err);
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (desktopUpdater) {
    desktopUpdater.stopBackgroundSchedule();
  }
  await closeLanSyncServerSafely();
  await closeLocalServerSafely();
});
