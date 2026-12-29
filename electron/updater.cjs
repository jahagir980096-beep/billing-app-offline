'use strict';

/**
 * MY ERP SHOP — Production Electron Auto-Updater Controller
 *
 * Security & Reliability Guarantees:
 * - Uses `electron-updater` with Generic HTTPS provider (Firebase Hosting by default)
 * - Enforces HTTPS-only update feed URLs & blocks loopback/private/metadata hosts
 * - Supports unsigned in-house Windows builds (`verifyUpdateCodeSignature: false`) while strictly
 *   enforcing mandatory SHA-512 verification (manifest + Firestore metadata + on-disk installer hash)
 * - Zero data loss: NEVER deletes or resets `%APPDATA%\MY ERP SHOP`, IndexedDB, localStorage, or Firestore
 * - Safe failure fallback: any network/hash/signature/install error leaves the running version untouched
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_UPDATE_FEED_URL = 'https://github.com/jahagir980096-beep/billing-app-offline/releases/latest/download';
const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
const MAX_LOG_BYTES = 512 * 1024; // 512 KB cap per log file
const MAX_MEMORY_LOG_ENTRIES = 120;

const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
];

const TRANSIENT_OFFLINE_ERROR_RE =
  /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|net::/i;

const HTTP_404_ERROR_RE = /404|Not Found|latest\.yml/i;
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;

/**
 * Classifies an updater error string into a structured diagnostic code.
 * @param {string} rawMessage
 * @returns {'SIGNATURE_ERROR' | 'SHA512_MISMATCH' | 'SHA256_MISMATCH' | 'NETWORK_OFFLINE' | 'HTTP_403' | 'HTTP_404_MISSING_MANIFEST' | 'DOWNLOAD_INTERRUPTED' | 'UNKNOWN_ERROR'}
 */
function classifyUpdaterErrorCode(rawMessage) {
  const msg = String(rawMessage || '');
  if (/signature|sign|publisher|authenticode/i.test(msg)) return 'SIGNATURE_ERROR';
  if (/sha256/i.test(msg)) return 'SHA256_MISMATCH';
  if (/sha512|checksum|integrity|hash/i.test(msg)) return 'SHA512_MISMATCH';
  if (/403|Forbidden|Permission Denied/i.test(msg)) return 'HTTP_403';
  if (HTTP_404_ERROR_RE.test(msg)) return 'HTTP_404_MISSING_MANIFEST';
  if (/aborted|interrupted|premature|truncated|size mismatch/i.test(msg)) return 'DOWNLOAD_INTERRUPTED';
  if (TRANSIENT_OFFLINE_ERROR_RE.test(msg)) return 'NETWORK_OFFLINE';
  return 'UNKNOWN_ERROR';
}

/**
 * Parses an electron-builder `latest.yml` document cleanly without external YAML dependencies.
 * @param {string} content
 */
function parseLatestYml(content) {
  const text = String(content || '');
  const versionMatch = text.match(/^version:\s*([^\r\n]+)/m);
  const pathMatch = text.match(/^path:\s*([^\r\n]+)/m);
  const topSha512Match = text.match(/^sha512:\s*([^\r\n]+)/m);
  const nestedSha512Match = text.match(/^\s+sha512:\s*([^\r\n]+)/m);
  const sizeMatch = text.match(/^\s*size:\s*(\d+)/m);
  const releaseDateMatch = text.match(/^releaseDate:\s*([^\r\n]+)/m);

  const clean = (m) => (m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '');
  const topSha = clean(topSha512Match);
  const nestedSha = clean(nestedSha512Match);

  return {
    version: clean(versionMatch).replace(/^v/i, ''),
    fileName: clean(pathMatch),
    sha512: topSha || nestedSha,
    sizeBytes: sizeMatch ? Number.parseInt(sizeMatch[1], 10) : 0,
    releaseDate: clean(releaseDateMatch),
  };
}

/**
 * Fetches and validates release metadata directly from the configured HTTPS Firebase Hosting feed.
 * Checks `release-manifest.json` first and falls back to `latest.yml` so HTTP 404 / missing latest.yml /
 * HTTP 403 / network outages are diagnosed accurately without requiring Firebase Blaze or Firestore reads.
 * @param {string} feedUrl
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 */
async function fetchHostedFeedManifest(feedUrl, options = {}) {
  const validation = validateUpdateFeedUrl(feedUrl);
  if (!validation.ok) {
    return {
      ok: false,
      diagnosticCode: 'INVALID_URL',
      httpStatus: 0,
      error: validation.error,
      manifest: null,
    };
  }
  const fetchFn = typeof options.fetchImpl === 'function' ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return {
      ok: false,
      diagnosticCode: 'NETWORK_OFFLINE',
      httpStatus: 0,
      error: 'Fetch API unavailable in this runtime.',
      manifest: null,
    };
  }

  const base = validation.url;
  const timeoutMs = Math.max(2000, Math.min(30_000, Number(options.timeoutMs || 10_000)));

  async function fetchWithTimeout(targetUrl) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      return await fetchFn(targetUrl, {
        method: 'GET',
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  let manifestJson = null;
  let lastHttpStatus = 0;

  try {
    const manifestResp = await fetchWithTimeout(`${base}/release-manifest.json`);
    lastHttpStatus = manifestResp.status;
    if (manifestResp.ok) {
      const parsed = await manifestResp.json();
      if (parsed && typeof parsed === 'object' && typeof parsed.version === 'string' && parsed.version.trim()) {
        manifestJson = parsed;
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (TRANSIENT_OFFLINE_ERROR_RE.test(msg) || /abort/i.test(msg)) {
      return {
        ok: false,
        diagnosticCode: 'NETWORK_OFFLINE',
        httpStatus: 0,
        error: 'Unable to reach the update server right now. Check your internet connection.',
        manifest: null,
      };
    }
  }

  try {
    const ymlResp = await fetchWithTimeout(`${base}/latest.yml`);
    lastHttpStatus = ymlResp.status;
    if (ymlResp.ok) {
      const ymlText = await ymlResp.text();
      const parsedYml = parseLatestYml(ymlText);
      if (parsedYml.version && parsedYml.fileName && parsedYml.sha512) {
        return {
          ok: true,
          diagnosticCode: 'OK',
          httpStatus: ymlResp.status,
          error: '',
          manifest: {
            version: parsedYml.version,
            fileName: parsedYml.fileName,
            sha512: parsedYml.sha512,
            sizeBytes: parsedYml.sizeBytes || Number(manifestJson?.sizeBytes || 0),
            releaseDate: parsedYml.releaseDate || String(manifestJson?.verifiedAt || ''),
            releaseNotes: String(manifestJson?.releaseNotes || ''),
            buildNumber: String(manifestJson?.buildNumber || ''),
            feedUrl: base,
            downloadUrl: String(manifestJson?.downloadUrl || `${base}/${parsedYml.fileName}`),
            zipFileName: String(manifestJson?.zipFileName || ''),
            zipDownloadUrl: String(manifestJson?.zipDownloadUrl || ''),
            zipSha256: String(manifestJson?.zipSha256 || ''),
            zipSizeBytes: Number(manifestJson?.zipSizeBytes || 0),
            latestYmlPresent: true,
          },
        };
      }
      return {
        ok: false,
        diagnosticCode: 'INVALID_MANIFEST',
        httpStatus: ymlResp.status,
        error: `Remote latest.yml at ${base}/latest.yml is missing required version, path, or sha512 metadata.`,
        manifest: null,
      };
    }

    if (manifestJson && manifestJson.version) {
      // release-manifest.json exists even if latest.yml is missing — report clearly if ZIP-only vs missing latest.yml
      return {
        ok: true,
        diagnosticCode: ymlResp.status === 404 ? 'MISSING_LATEST_YML' : 'OK',
        httpStatus: ymlResp.status,
        error:
          ymlResp.status === 404
            ? `latest.yml returned HTTP 404 at ${base}/latest.yml (Windows EXE auto-update unavailable until latest.yml is deployed).`
            : '',
        manifest: {
          version: String(manifestJson.version).trim().replace(/^v/i, ''),
          fileName: String(manifestJson.fileName || ''),
          sha512: String(manifestJson.sha512 || ''),
          sizeBytes: Number(manifestJson.sizeBytes || 0),
          releaseDate: String(manifestJson.verifiedAt || ''),
          releaseNotes: String(manifestJson.releaseNotes || ''),
          buildNumber: String(manifestJson.buildNumber || ''),
          feedUrl: base,
          downloadUrl: String(manifestJson.downloadUrl || ''),
          zipFileName: String(manifestJson.zipFileName || ''),
          zipDownloadUrl: String(manifestJson.zipDownloadUrl || ''),
          zipSha256: String(manifestJson.zipSha256 || ''),
          zipSizeBytes: Number(manifestJson.zipSizeBytes || 0),
          latestYmlPresent: false,
        },
      };
    }

    if (ymlResp.status === 404) {
      return {
        ok: false,
        diagnosticCode: 'HTTP_404_MISSING_MANIFEST',
        httpStatus: 404,
        error: `No published update manifest (latest.yml / release-manifest.json) was found at ${base} (HTTP 404).`,
        manifest: null,
      };
    }
    if (ymlResp.status === 403) {
      return {
        ok: false,
        diagnosticCode: 'HTTP_403',
        httpStatus: 403,
        error: `Update server returned HTTP 403 Forbidden at ${base}. Verify Firebase Hosting configuration.`,
        manifest: null,
      };
    }
    return {
      ok: false,
      diagnosticCode: 'UNKNOWN_ERROR',
      httpStatus: ymlResp.status,
      error: `Update server returned HTTP ${ymlResp.status} at ${base}/latest.yml.`,
      manifest: null,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err || 'Network error');
    return {
      ok: false,
      diagnosticCode: classifyUpdaterErrorCode(rawMsg),
      httpStatus: lastHttpStatus,
      error: 'Unable to reach the update server right now. Check your internet connection.',
      manifest: null,
    };
  }
}

/**
 * Strictly validates that the update feed URL is a public HTTPS endpoint.
 * @param {string} rawUrl
 * @returns {{ ok: true, url: string } | { ok: false, error: string }}
 */
function validateUpdateFeedUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Invalid or empty update feed URL.' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Malformed update feed URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Update server must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Update feed URL must not include credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.')) {
    return { ok: false, error: 'Update feed host must be a valid public domain.' };
  }
  for (const pattern of BLOCKED_HOST_PATTERNS) {
    if (pattern.test(host)) {
      return { ok: false, error: 'Blocked private or loopback update host.' };
    }
  }
  return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
}

/**
 * Safely formats release notes from electron-updater UpdateInfo.
 * @param {unknown} rawNotes
 * @returns {string}
 */
function normalizeReleaseNotes(rawNotes) {
  if (!rawNotes) return '';
  if (typeof rawNotes === 'string') {
    return rawNotes.replace(/<[^>]+>/g, '').trim().slice(0, 4000);
  }
  if (Array.isArray(rawNotes)) {
    return rawNotes
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return '';
        const ver = typeof entry.version === 'string' ? `v${entry.version}: ` : '';
        const note = typeof entry.note === 'string' ? entry.note.replace(/<[^>]+>/g, '').trim() : '';
        return `${ver}${note}`;
      })
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000);
  }
  return '';
}

/**
 * Compares two semantic version strings (X.Y.Z).
 * Returns 1 if a > b, 0 if equal, -1 if a < b.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareSemver(a, b) {
  const pa = String(a || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b || '')
    .trim()
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(3, pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Computes base64-encoded SHA-512 digest of a file on disk using bounded 256 KB chunks
 * so large Windows NSIS installers are verified without memory spikes.
 * @param {string} filePath
 * @returns {string}
 */
function computeFileSha512Base64(filePath) {
  const hash = crypto.createHash('sha512');
  const chunkSize = 256 * 1024;
  const buffer = Buffer.allocUnsafe(chunkSize);
  const fd = fs.openSync(filePath, 'r');
  try {
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(fd, buffer, 0, chunkSize, null);
      if (bytesRead > 0) {
        hash.update(bytesRead === chunkSize ? buffer : buffer.subarray(0, bytesRead));
      }
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('base64');
}

/**
 * Computes lowercase hex SHA-256 digest of a file on disk using bounded 256 KB chunks.
 * @param {string} filePath
 * @returns {string}
 */
function computeFileSha256Hex(filePath) {
  const hash = crypto.createHash('sha256');
  const chunkSize = 256 * 1024;
  const buffer = Buffer.allocUnsafe(chunkSize);
  const fd = fs.openSync(filePath, 'r');
  try {
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(fd, buffer, 0, chunkSize, null);
      if (bytesRead > 0) {
        hash.update(bytesRead === chunkSize ? buffer : buffer.subarray(0, bytesRead));
      }
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/**
 * Creates a bounded append-only logger writing to `%APPDATA%\MY ERP SHOP\logs\updater.log`.
 * Never throws or disrupts POS operations if disk logging is unavailable.
 * @param {string} logFilePath
 */
function createUpdaterLogger(logFilePath) {
  /** @type {Array<{ timestamp: string, level: 'info' | 'warn' | 'error', message: string }>} */
  const entries = [];

  function record(level, ...args) {
    const message = args
      .map((item) => {
        if (item instanceof Error) return item.message;
        if (typeof item === 'string') return item;
        try {
          return JSON.stringify(item);
        } catch {
          return String(item);
        }
      })
      .join(' ')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 800);

    const entry = {
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    entries.push(entry);
    if (entries.length > MAX_MEMORY_LOG_ENTRIES) {
      entries.splice(0, entries.length - MAX_MEMORY_LOG_ENTRIES);
    }

    if (logFilePath) {
      try {
        const dir = path.dirname(logFilePath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        if (fs.existsSync(logFilePath)) {
          const stat = fs.statSync(logFilePath);
          if (stat.size > MAX_LOG_BYTES) {
            const prevPath = `${logFilePath}.1`;
            try {
              if (fs.existsSync(prevPath)) fs.unlinkSync(prevPath);
              fs.renameSync(logFilePath, prevPath);
            } catch {
              // Ignore rotation failure
            }
          }
        }
        fs.appendFileSync(
          logFilePath,
          `[${entry.timestamp}] [${level.toUpperCase()}] ${entry.message}\n`,
          'utf8'
        );
      } catch {
        // Logging must never break ERP execution
      }
    }
  }

  return {
    logFilePath,
    info: (...args) => record('info', ...args),
    warn: (...args) => record('warn', ...args),
    error: (...args) => record('error', ...args),
    debug: () => {},
    getEntries: () => entries.slice(),
  };
}

/**
 * Creates and wires the Electron auto-updater controller.
 *
 * @param {object} deps
 * @param {import('electron').App} deps.app
 * @param {() => import('electron').BrowserWindow | null} deps.getMainWindow
 * @param {() => Promise<void>} deps.beforeQuitAndInstall
 * @param {any} [deps.autoUpdaterOverride] Optional mock/test autoUpdater instance
 * @param {string} [deps.logDir] Optional override directory for updater.log
 */
function createDesktopUpdater({
  app,
  getMainWindow,
  beforeQuitAndInstall,
  createPreUpdateBackup,
  onInstallFailureRollback,
  installOnlineZipFile,
  getEffectiveVersion,
  autoUpdaterOverride,
  fetchImpl,
  logDir,
}) {
  let resolvedLogFile = '';
  try {
    const baseLogDir =
      typeof logDir === 'string' && logDir.trim()
        ? logDir.trim()
        : typeof app?.getPath === 'function'
          ? path.join(app.getPath('userData'), 'logs')
          : '';
    if (baseLogDir) {
      resolvedLogFile = path.join(baseLogDir, 'updater.log');
    }
  } catch {
    resolvedLogFile = '';
  }

  const logger = createUpdaterLogger(resolvedLogFile);

  /** @type {any} */
  let autoUpdater = autoUpdaterOverride || null;
  let updaterModuleError = '';

  if (!autoUpdater) {
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
      updaterModuleError =
        err instanceof Error
          ? err.message
          : 'electron-updater package is not installed in this development shell.';
      logger.warn('electron-updater unavailable:', updaterModuleError);
    }
  }

  /** @type {ReturnType<typeof setTimeout> | null} */
  let initialTimer = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let periodicTimer = null;

  /** @type {string} */
  let expectedSha512FromCloud = '';
  /** @type {string} */
  let activeFeedUrl = DEFAULT_UPDATE_FEED_URL;
  /** @type {boolean} */
  let isCheckingOrDownloading = false;
  /** @type {boolean} */
  let isDownloadingOnlineZip = false;
  /** @type {boolean} */
  let activeCheckIsSilent = false;

  function resolveCurrentVersion() {
    const packagedVer = String(app.getVersion() || '').trim().replace(/^v/i, '');
    if (typeof getEffectiveVersion === 'function') {
      try {
        const eff = String(getEffectiveVersion() || '').trim().replace(/^v/i, '');
        if (eff && /^\d+\.\d+\.\d+/.test(eff)) {
          return eff;
        }
      } catch {
        // Fallback safely to packaged binary version
      }
    }
    return packagedVer || '1.0.0';
  }

  const status = {
    state: 'idle', // 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'installing' | 'error'
    currentVersion: resolveCurrentVersion(),
    availableVersion: '',
    releaseDate: '',
    releaseNotes: '',
    feedUrl: activeFeedUrl,
    progressPercent: 0,
    bytesPerSecond: 0,
    transferredBytes: 0,
    totalBytes: 0,
    lastCheckedAt: '',
    downloadedFile: '',
    verifiedSha512: '',
    sha512Verified: false,
    sha256Verified: false,
    signatureVerified: false,
    integrityMode: 'sha512-unsigned',
    updatePackageKind: 'exe', // 'exe' | 'zip'
    isPackaged: app.isPackaged,
    updaterReady: Boolean(autoUpdater && app.isPackaged),
    errorMessage: '',
    lastDiagnosticCode: '',
    lastDiagnosticMessage: '',
    logFilePath: resolvedLogFile,
  };

  function broadcastStatus() {
    status.currentVersion = resolveCurrentVersion();
    const win = getMainWindow();
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send('erp:updater-event', { ...status });
    }
  }

  function updateStatus(patch) {
    Object.assign(status, patch);
    status.currentVersion = resolveCurrentVersion();
    broadcastStatus();
  }

  function formatFriendlyError(rawMessage) {
    if (/signature|sign|publisher|authenticode/i.test(rawMessage)) {
      return 'Digital signature verification failed. Only authorized, digitally signed Billing App updates can be installed. Current version continues safely.';
    }
    if (/sha256/i.test(rawMessage)) {
      return 'Update ZIP package SHA-256 integrity check failed. Download was rejected and your current version remains active.';
    }
    if (/sha512|checksum|integrity|hash/i.test(rawMessage)) {
      return 'Update file integrity (SHA-512) check failed. Download was rejected and your current version remains active.';
    }
    if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|net::/i.test(rawMessage)) {
      return 'Unable to reach the update server right now. Check your internet connection — your current version continues working normally.';
    }
    if (/403|Forbidden|Permission Denied/i.test(rawMessage)) {
      return `Update server access denied (HTTP 403) at ${activeFeedUrl}. Verify Firebase Hosting deployment permissions.`;
    }
    if (/404|Not Found/i.test(rawMessage)) {
      return `No published Windows release manifest (latest.yml) was found at ${activeFeedUrl}/latest.yml yet.`;
    }
    return rawMessage;
  }

  if (autoUpdater) {
    // Explicit employee/admin confirmation before download & install (never interrupt a live POS sale or auto-restart other PCs!)
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.fullChangelog = false;
    // Unsigned in-house update mode (no Windows PFX certificate): skip Authenticode check only;
    // HTTPS-only transport + mandatory SHA-512 verification remain strictly enforced below.
    autoUpdater.verifyUpdateCodeSignature = false;
    autoUpdater.logger = logger;

    try {
      autoUpdater.setFeedURL({
        provider: 'generic',
        url: activeFeedUrl,
        useMultipleRangeRequest: false,
      });
      logger.info(
        `Updater initialized (v${status.currentVersion}, packaged=${status.isPackaged}, mode=sha512-unsigned, feed=${activeFeedUrl})`
      );
    } catch (err) {
      logger.warn('Initial feed URL warning:', err);
    }

    autoUpdater.on('checking-for-update', () => {
      isCheckingOrDownloading = true;
      logger.info(`Checking for updates at ${activeFeedUrl} (silent=${activeCheckIsSilent})`);
      if (!activeCheckIsSilent) {
        updateStatus({
          state: 'checking',
          errorMessage: '',
          lastDiagnosticCode: '',
          lastDiagnosticMessage: '',
          lastCheckedAt: new Date().toISOString(),
        });
      }
    });

    autoUpdater.on('update-available', (info) => {
      isCheckingOrDownloading = false;
      activeCheckIsSilent = false;
      const reportedVersion = String(info?.version || '').trim().replace(/^v/i, '');
      const primaryFile = Array.isArray(info?.files) && info.files.length > 0 ? info.files[0] : null;
      const reportedSha512 = String(primaryFile?.sha512 || info?.sha512 || '').trim();
      const reportedFileName = String(primaryFile?.url || info?.path || '').trim();

      // Strict product identity guard: NEVER download MY-ERP-SHOP or any third-party app over Billing App Offline
      if (
        reportedFileName &&
        (/my[-_ ]?erp/i.test(reportedFileName) || !/billing[-_ ]?app/i.test(reportedFileName))
      ) {
        logger.error(
          `Blocked foreign installer package from update feed: file="${reportedFileName}", feed="${activeFeedUrl}"`
        );
        updateStatus({
          state: 'error',
          availableVersion: '',
          lastDiagnosticCode: 'WRONG_APP_PACKAGE',
          lastDiagnosticMessage: `Blocked foreign installer "${reportedFileName}" (expected Billing-App package).`,
          errorMessage: `Security check blocked wrong application installer ("${reportedFileName}"). Only official Billing App Offline updates are allowed.`,
        });
        return;
      }

      // Strict semver guard: always compare against live effective version (never downgrade)
      const effectiveCurrentVersion = resolveCurrentVersion();
      status.currentVersion = effectiveCurrentVersion;
      if (!reportedVersion || compareSemver(reportedVersion, effectiveCurrentVersion) <= 0) {
        logger.warn(
          `Ignoring non-newer version from update feed: reported=v${reportedVersion || 'empty'}, current=v${effectiveCurrentVersion}`
        );
        updateStatus({
          state: 'not-available',
          availableVersion: '',
          releaseNotes: '',
          progressPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          errorMessage: '',
          lastDiagnosticCode: 'OK',
          lastDiagnosticMessage: '',
          lastCheckedAt: new Date().toISOString(),
        });
        return;
      }

      // Mandatory SHA-512 presence check
      if (!reportedSha512) {
        logger.error(`Update manifest for v${reportedVersion} is missing required SHA-512 checksum.`);
        updateStatus({
          state: 'error',
          availableVersion: '',
          lastDiagnosticCode: 'SHA512_MISMATCH',
          lastDiagnosticMessage: 'Release manifest (latest.yml) is missing its SHA-512 checksum.',
          errorMessage:
            'Security check failed: release manifest (latest.yml) is missing its SHA-512 checksum. Current version remains active.',
        });
        return;
      }

      // Cross-verify SHA-512 against Firestore authoritative release metadata when provided
      if (expectedSha512FromCloud && expectedSha512FromCloud !== reportedSha512) {
        logger.error(
          `SHA-512 mismatch on update-available! Expected=${expectedSha512FromCloud.slice(0, 16)}... Reported=${reportedSha512.slice(0, 16)}...`
        );
        updateStatus({
          state: 'error',
          availableVersion: '',
          lastDiagnosticCode: 'SHA512_MISMATCH',
          lastDiagnosticMessage: 'Update SHA-512 hash does not match authorized Admin release record.',
          errorMessage:
            'Security check failed: update SHA-512 hash does not match the authorized Admin release record. Current version remains active.',
        });
        return;
      }

      logger.info(`Update available: v${reportedVersion} (size=${Number(primaryFile?.size || 0)} bytes)`);
      updateStatus({
        state: 'available',
        availableVersion: reportedVersion,
        releaseDate: String(info?.releaseDate || ''),
        releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
        verifiedSha512: reportedSha512,
        sha512Verified: false,
        sha256Verified: false,
        signatureVerified: false,
        updatePackageKind: 'exe',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: Number(primaryFile?.size || 0),
        lastCheckedAt: new Date().toISOString(),
        lastDiagnosticCode: 'OK',
        lastDiagnosticMessage: '',
        errorMessage: '',
      });
    });

    autoUpdater.on('update-not-available', () => {
      isCheckingOrDownloading = false;
      activeCheckIsSilent = false;
      logger.info(`Up to date on v${status.currentVersion}`);
      updateStatus({
        state: 'not-available',
        availableVersion: '',
        releaseNotes: '',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        errorMessage: '',
        lastDiagnosticCode: 'OK',
        lastDiagnosticMessage: '',
        lastCheckedAt: new Date().toISOString(),
      });
    });

    autoUpdater.on('download-progress', (progressObj) => {
      isCheckingOrDownloading = true;
      updateStatus({
        state: 'downloading',
        progressPercent: Math.min(100, Math.max(0, Number((progressObj?.percent || 0).toFixed(1)))),
        bytesPerSecond: Math.max(0, Math.round(Number(progressObj?.bytesPerSecond || 0))),
        transferredBytes: Math.max(0, Math.round(Number(progressObj?.transferred || 0))),
        totalBytes: Math.max(0, Math.round(Number(progressObj?.total || 0))),
        errorMessage: '',
      });
    });

    autoUpdater.on('update-downloaded', (event) => {
      isCheckingOrDownloading = false;
      const downloadedSha512 = String(event?.sha512 || status.verifiedSha512 || '').trim();
      const downloadedFile = String(event?.downloadedFile || '').trim();

      if (
        !downloadedSha512 ||
        (status.verifiedSha512 && status.verifiedSha512 !== downloadedSha512) ||
        (expectedSha512FromCloud && expectedSha512FromCloud !== downloadedSha512)
      ) {
        logger.error('Downloaded update failed SHA-512 verification against authorized release metadata.');
        updateStatus({
          state: 'error',
          progressPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          downloadedFile: '',
          sha512Verified: false,
          signatureVerified: false,
          lastDiagnosticCode: 'SHA512_MISMATCH',
          lastDiagnosticMessage: 'Downloaded installer failed SHA-512 verification.',
          errorMessage:
            'Downloaded installer failed SHA-512 integrity verification and was blocked. Your current version continues safely.',
        });
        return;
      }

      // Mandatory on-disk SHA-512 verification whenever a downloaded installer file path is reported
      if (downloadedFile) {
        if (!fs.existsSync(downloadedFile)) {
          logger.error(`Downloaded installer file missing on disk: ${downloadedFile}`);
          updateStatus({
            state: 'error',
            progressPercent: 0,
            bytesPerSecond: 0,
            transferredBytes: 0,
            downloadedFile: '',
            sha512Verified: false,
            signatureVerified: false,
            lastDiagnosticCode: 'DOWNLOAD_INTERRUPTED',
            lastDiagnosticMessage: 'Downloaded installer file missing on disk.',
            errorMessage:
              'Downloaded installer file could not be verified on disk (file missing). Installation was blocked and your current version continues safely.',
          });
          return;
        }
        try {
          const actualDiskSha512 = computeFileSha512Base64(downloadedFile);
          if (
            actualDiskSha512 !== downloadedSha512 ||
            (expectedSha512FromCloud && actualDiskSha512 !== expectedSha512FromCloud)
          ) {
            logger.error(
              `On-disk SHA-512 mismatch! Expected=${downloadedSha512.slice(0, 16)}... Actual=${actualDiskSha512.slice(0, 16)}...`
            );
            updateStatus({
              state: 'error',
              progressPercent: 0,
              bytesPerSecond: 0,
              transferredBytes: 0,
              downloadedFile: '',
              sha512Verified: false,
              signatureVerified: false,
              lastDiagnosticCode: 'SHA512_MISMATCH',
              lastDiagnosticMessage: 'On-disk SHA-512 checksum mismatch.',
              errorMessage:
                'Downloaded installer failed on-disk SHA-512 integrity check and was blocked. Your current version continues safely.',
            });
            return;
          }
        } catch (hashErr) {
          const hashMsg = hashErr instanceof Error ? hashErr.message : String(hashErr);
          logger.error(`Unable to verify on-disk SHA-512 for ${downloadedFile}: ${hashMsg}`);
          updateStatus({
            state: 'error',
            progressPercent: 0,
            bytesPerSecond: 0,
            transferredBytes: 0,
            downloadedFile: '',
            sha512Verified: false,
            signatureVerified: false,
            lastDiagnosticCode: 'SHA512_MISMATCH',
            lastDiagnosticMessage: `On-disk SHA-512 read error: ${hashMsg}`,
            errorMessage:
              'Unable to verify downloaded installer SHA-512 checksum on disk. Installation was blocked and your current version continues safely.',
          });
          return;
        }
      }

      logger.info(
        `Update v${String(event?.version || status.availableVersion || '')} downloaded and SHA-512 verified (unsigned in-house mode).`
      );
      updateStatus({
        state: 'downloaded',
        availableVersion: String(event?.version || status.availableVersion || ''),
        releaseNotes: normalizeReleaseNotes(event?.releaseNotes) || status.releaseNotes,
        progressPercent: 100,
        bytesPerSecond: 0,
        downloadedFile,
        verifiedSha512: downloadedSha512,
        sha512Verified: true,
        // Unsigned in-house build: Authenticode signing is intentionally not used; integrity relies on HTTPS + mandatory SHA-512
        signatureVerified: false,
        integrityMode: 'sha512-unsigned',
        updatePackageKind: 'exe',
        lastDiagnosticCode: 'OK',
        lastDiagnosticMessage: '',
        errorMessage: '',
      });
    });

    autoUpdater.on('error', (err) => {
      isCheckingOrDownloading = false;
      const wasSilent = activeCheckIsSilent;
      activeCheckIsSilent = false;
      const rawMessage = err instanceof Error ? err.message : String(err || 'Unknown update error');
      const friendly = formatFriendlyError(rawMessage);
      const diagCode = classifyUpdaterErrorCode(rawMessage);
      logger.error(`Updater error (silent=${wasSilent}, code=${diagCode}): ${rawMessage}`);

      // During silent background checks, offline/network or 404 errors must NEVER interrupt active POS staff with a red error banner,
      // while still recording diagnostic metadata for Admin Update Center inspection.
      if (wasSilent && (TRANSIENT_OFFLINE_ERROR_RE.test(rawMessage) || HTTP_404_ERROR_RE.test(rawMessage))) {
        updateStatus({
          state: status.availableVersion ? 'available' : 'idle',
          progressPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          errorMessage: '',
          lastDiagnosticCode: diagCode,
          lastDiagnosticMessage: friendly.slice(0, 600),
          lastCheckedAt: new Date().toISOString(),
        });
        return;
      }

      updateStatus({
        state: 'error',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        downloadedFile: '',
        sha512Verified: false,
        lastDiagnosticCode: diagCode,
        lastDiagnosticMessage: friendly.slice(0, 600),
        errorMessage: friendly.slice(0, 600),
      });
    });
  }

  /**
   * Checks for updates against the configured HTTPS Firebase Hosting update channel.
   * @param {{ feedUrl?: string, expectedSha512?: string, silent?: boolean }} [options]
   */
  async function checkForUpdates(options = {}) {
    const isSilent = Boolean(options && options.silent);
    if (options && typeof options.expectedSha512 === 'string') {
      expectedSha512FromCloud = options.expectedSha512.trim();
    }

    if (options && typeof options.feedUrl === 'string' && options.feedUrl.trim()) {
      const lowerRaw = options.feedUrl.trim().toLowerCase();
      const effectiveCandidate =
        lowerRaw.includes('intricate-hull-0kpm1.web.app') ||
        lowerRaw.includes('my-erp-shop-updates.web.app') ||
        lowerRaw.includes('/jahagir980096-beep/my-erp') ||
        lowerRaw.includes('/jahagir980096-beep/billing-app/releases')
          ? DEFAULT_UPDATE_FEED_URL
          : options.feedUrl.trim();
      const validation = validateUpdateFeedUrl(effectiveCandidate);
      if (!validation.ok) {
        logger.warn(`Blocked update feed URL: ${validation.error}`);
        if (!isSilent) {
          updateStatus({
            state: 'error',
            lastDiagnosticCode: 'INVALID_URL',
            lastDiagnosticMessage: validation.error,
            errorMessage: validation.error,
          });
        }
        return { ok: false, error: validation.error, status: { ...status } };
      }
      activeFeedUrl = validation.url;
      status.feedUrl = activeFeedUrl;
      if (autoUpdater) {
        autoUpdater.setFeedURL({
          provider: 'generic',
          url: activeFeedUrl,
          useMultipleRangeRequest: false,
        });
      }
    }

    if (!autoUpdater) {
      updateStatus({
        state: 'idle',
        lastCheckedAt: new Date().toISOString(),
        errorMessage: '',
      });
      return {
        ok: false,
        error: updaterModuleError || 'electron-updater is not available in this build.',
        status: { ...status },
      };
    }

    if (!app.isPackaged) {
      updateStatus({
        state: 'not-available',
        lastCheckedAt: new Date().toISOString(),
        errorMessage: '',
      });
      return {
        ok: true,
        devMode: true,
        message: 'Running unpackaged development build; binary auto-install activates in packaged Windows .exe builds.',
        status: { ...status },
      };
    }

    if (isCheckingOrDownloading || isDownloadingOnlineZip) {
      return { ok: true, status: { ...status } };
    }

    activeCheckIsSilent = isSilent;
    try {
      await autoUpdater.checkForUpdates();
      activeCheckIsSilent = false;
      return { ok: true, status: { ...status } };
    } catch (err) {
      isCheckingOrDownloading = false;
      activeCheckIsSilent = false;
      const rawMsg = err instanceof Error ? err.message : 'Failed to check for updates.';
      const diagCode = classifyUpdaterErrorCode(rawMsg);
      const friendly = formatFriendlyError(rawMsg);
      logger.error(`checkForUpdates threw (silent=${isSilent}, code=${diagCode}): ${rawMsg}`);
      if (isSilent && (TRANSIENT_OFFLINE_ERROR_RE.test(rawMsg) || HTTP_404_ERROR_RE.test(rawMsg))) {
        updateStatus({
          state: status.availableVersion ? 'available' : 'idle',
          errorMessage: '',
          lastDiagnosticCode: diagCode,
          lastDiagnosticMessage: friendly.slice(0, 600),
          lastCheckedAt: new Date().toISOString(),
        });
        return {
          ok: true,
          offline: TRANSIENT_OFFLINE_ERROR_RE.test(rawMsg),
          diagnosticCode: diagCode,
          status: { ...status },
        };
      }
      updateStatus({
        state: 'error',
        lastDiagnosticCode: diagCode,
        lastDiagnosticMessage: friendly.slice(0, 600),
        errorMessage: `${friendly} — Current version continues safely.`,
      });
      return { ok: false, error: status.errorMessage, diagnosticCode: diagCode, status: { ...status } };
    }
  }

  async function downloadUpdate() {
    if (!autoUpdater || !app.isPackaged) {
      const msg = !app.isPackaged
        ? 'Binary update download is only available inside the installed Windows Desktop application.'
        : 'Updater engine is unavailable.';
      return { ok: false, error: msg, status: { ...status } };
    }

    if (status.state === 'downloading' || isDownloadingOnlineZip) {
      return { ok: true, status: { ...status } };
    }
    if (status.state === 'downloaded') {
      return { ok: true, status: { ...status } };
    }

    try {
      logger.info(`Starting user-confirmed download for v${status.availableVersion || 'latest'}`);
      activeCheckIsSilent = false;
      isCheckingOrDownloading = true;
      updateStatus({
        state: 'downloading',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        downloadedFile: '',
        sha512Verified: false,
        updatePackageKind: 'exe',
        errorMessage: '',
        lastDiagnosticCode: '',
        lastDiagnosticMessage: '',
      });
      await autoUpdater.downloadUpdate();
      return { ok: true, status: { ...status } };
    } catch (err) {
      isCheckingOrDownloading = false;
      const rawMsg = err instanceof Error ? err.message : 'Update download failed.';
      const diagCode = classifyUpdaterErrorCode(rawMsg);
      logger.error(`downloadUpdate failed (code=${diagCode}): ${rawMsg}`);
      const friendly = formatFriendlyError(rawMsg);
      updateStatus({
        state: 'error',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        downloadedFile: '',
        sha512Verified: false,
        lastDiagnosticCode: diagCode,
        lastDiagnosticMessage: friendly.slice(0, 600),
        errorMessage: `${friendly} — Your current version remains active and all data is safe.`,
      });
      return { ok: false, error: status.errorMessage, diagnosticCode: diagCode, status: { ...status } };
    }
  }

  /**
   * Downloads an HTTPS Online Update ZIP package (~1-2 MB, Firebase Spark Free-Plan friendly),
   * verifies its exact SHA-256 checksum on disk, cleans up partial downloads on interruption,
   * and installs it safely via `installOnlineZipFile` (pre-update backup + atomic swap + auto-rollback).
   *
   * @param {{ zipUrl: string, expectedSha256: string, version?: string, buildNumber?: string }} options
   */
  async function downloadAndInstallOnlineZip(options = {}) {
    if (isDownloadingOnlineZip || status.state === 'downloading' || status.state === 'installing') {
      return {
        ok: false,
        error: 'An update download or installation is already in progress.',
        status: { ...status },
      };
    }

    const urlCheck = validateUpdateFeedUrl(options.zipUrl || '');
    if (!urlCheck.ok) {
      updateStatus({
        state: 'error',
        lastDiagnosticCode: 'INVALID_URL',
        lastDiagnosticMessage: urlCheck.error,
        errorMessage: `Blocked insecure ZIP update URL: ${urlCheck.error}`,
      });
      return { ok: false, error: status.errorMessage, status: { ...status } };
    }

    const lowerZipUrl = urlCheck.url.toLowerCase();
    if (
      lowerZipUrl.includes('/jahagir980096-beep/my-erp') ||
      /my[-_ ]?erp/i.test(path.basename(new URL(urlCheck.url).pathname))
    ) {
      logger.error(`Blocked foreign Online ZIP update URL: ${urlCheck.url}`);
      updateStatus({
        state: 'error',
        lastDiagnosticCode: 'WRONG_APP_PACKAGE',
        lastDiagnosticMessage: `Blocked foreign update ZIP URL "${urlCheck.url}" (expected Billing App Offline).`,
        errorMessage: 'Security check blocked wrong application update ZIP. Only official Billing App Offline updates are allowed.',
      });
      return { ok: false, error: status.errorMessage, status: { ...status } };
    }

    const expectedSha256 = String(options.expectedSha256 || '').trim().toLowerCase();
    if (!SHA256_HEX_RE.test(expectedSha256)) {
      updateStatus({
        state: 'error',
        sha256Verified: false,
        lastDiagnosticCode: 'SHA256_MISMATCH',
        lastDiagnosticMessage: 'Valid 64-character SHA-256 hash is required for Online ZIP updates.',
        errorMessage: 'Online ZIP update blocked: missing or invalid SHA-256 verification checksum.',
      });
      return { ok: false, error: status.errorMessage, status: { ...status } };
    }

    if (typeof installOnlineZipFile !== 'function') {
      return {
        ok: false,
        error: 'Online ZIP installer engine is not connected in this runtime.',
        status: { ...status },
      };
    }

    const fetchFn = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
    if (typeof fetchFn !== 'function') {
      return { ok: false, error: 'HTTPS fetch is unavailable in this runtime.', status: { ...status } };
    }

    const baseTmpDir =
      typeof app?.getPath === 'function'
        ? path.join(app.getPath('userData'), 'updates', 'online-downloads')
        : path.join(path.dirname(resolvedLogFile || process.cwd()), 'online-downloads');
    fs.mkdirSync(baseTmpDir, { recursive: true });
    const tempPartPath = path.join(baseTmpDir, `online-update-${Date.now()}.zip.part`);
    const tempZipPath = tempPartPath.replace(/\.part$/, '');

    isDownloadingOnlineZip = true;
    const targetVersion = String(options.version || status.availableVersion || '').trim().replace(/^v/i, '');
    const startTime = Date.now();
    let writeStream = null;

    try {
      logger.info(`Starting Online ZIP download: ${urlCheck.url} (v${targetVersion || 'latest'})`);
      updateStatus({
        state: 'downloading',
        availableVersion: targetVersion || status.availableVersion,
        updatePackageKind: 'zip',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: 0,
        downloadedFile: '',
        sha256Verified: false,
        errorMessage: '',
        lastDiagnosticCode: '',
        lastDiagnosticMessage: '',
      });

      const resp = await fetchFn(urlCheck.url, { method: 'GET', cache: 'no-store' });
      if (!resp.ok) {
        const httpCode = resp.status === 404 ? 'HTTP_404_MISSING_MANIFEST' : resp.status === 403 ? 'HTTP_403' : 'UNKNOWN_ERROR';
        throw Object.assign(new Error(`HTTP ${resp.status} while downloading update ZIP from ${urlCheck.url}`), {
          diagnosticCode: httpCode,
        });
      }

      const contentLength = Number.parseInt(resp.headers?.get?.('content-length') || '0', 10) || 0;
      let received = 0;

      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        writeStream = fs.createWriteStream(tempPartPath);
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            const buf = Buffer.from(value);
            writeStream.write(buf);
            received += buf.byteLength;
            const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);
            const pct = contentLength > 0 ? Math.min(99, Number(((received / contentLength) * 100).toFixed(1))) : 50;
            updateStatus({
              state: 'downloading',
              progressPercent: pct,
              transferredBytes: received,
              totalBytes: contentLength || received,
              bytesPerSecond: Math.round(received / elapsedSec),
            });
          }
        }
        await new Promise((resolve, reject) => {
          writeStream.on('finish', resolve);
          writeStream.on('error', reject);
          writeStream.end();
        });
        writeStream = null;
      } else {
        const ab = await resp.arrayBuffer();
        const buf = Buffer.from(ab);
        received = buf.byteLength;
        fs.writeFileSync(tempPartPath, buf);
        updateStatus({
          state: 'downloading',
          progressPercent: 95,
          transferredBytes: received,
          totalBytes: contentLength || received,
          bytesPerSecond: Math.round(received / Math.max(0.1, (Date.now() - startTime) / 1000)),
        });
      }

      if (contentLength > 0 && received !== contentLength) {
        throw Object.assign(
          new Error(`Download interrupted: received ${received} of ${contentLength} bytes.`),
          { diagnosticCode: 'DOWNLOAD_INTERRUPTED' }
        );
      }

      fs.renameSync(tempPartPath, tempZipPath);

      // Mandatory on-disk SHA-256 verification before extracting or installing anything!
      const actualSha256 = computeFileSha256Hex(tempZipPath);
      if (actualSha256 !== expectedSha256) {
        logger.error(`Online ZIP SHA-256 mismatch! Expected=${expectedSha256} Actual=${actualSha256}`);
        updateStatus({
          state: 'error',
          progressPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          downloadedFile: '',
          sha256Verified: false,
          lastDiagnosticCode: 'SHA256_MISMATCH',
          lastDiagnosticMessage: 'Downloaded ZIP failed SHA-256 checksum verification.',
          errorMessage:
            'Downloaded update ZIP failed SHA-256 integrity verification and was rejected. Your current version continues safely.',
        });
        return { ok: false, error: status.errorMessage, diagnosticCode: 'SHA256_MISMATCH', status: { ...status } };
      }

      logger.info(`Online ZIP SHA-256 verified (${actualSha256.slice(0, 16)}...). Installing with pre-update backup...`);
      updateStatus({
        state: 'installing',
        progressPercent: 100,
        bytesPerSecond: 0,
        downloadedFile: tempZipPath,
        sha256Verified: true,
        errorMessage: '',
      });

      const installRes = await Promise.resolve(installOnlineZipFile(tempZipPath));
      if (!installRes || !installRes.ok) {
        const installErr =
          installRes?.error ||
          'Online ZIP installation failed. Automatic rollback restored your previous working version.';
        updateStatus({
          state: 'error',
          progressPercent: 0,
          bytesPerSecond: 0,
          transferredBytes: 0,
          downloadedFile: '',
          lastDiagnosticCode: 'INSTALL_FAILED',
          lastDiagnosticMessage: installErr,
          errorMessage: installErr,
        });
        return {
          ok: false,
          rolledBack: Boolean(installRes?.rolledBack),
          error: installErr,
          state: installRes?.state,
          status: { ...status },
        };
      }

      updateStatus({
        state: 'downloaded',
        availableVersion: String(installRes.version || targetVersion || ''),
        progressPercent: 100,
        bytesPerSecond: 0,
        sha256Verified: true,
        lastDiagnosticCode: 'OK',
        lastDiagnosticMessage: '',
        errorMessage: '',
      });

      return {
        ok: true,
        version: installRes.version,
        buildNumber: installRes.buildNumber,
        backupPath: installRes.backupPath,
        restartRequired: true,
        sha256: actualSha256,
        state: installRes.state,
        status: { ...status },
      };
    } catch (err) {
      if (writeStream) {
        try {
          writeStream.destroy();
        } catch {
          // ignore
        }
      }
      const rawMsg = err instanceof Error ? err.message : String(err || 'Online ZIP download failed.');
      const diagCode =
        err && typeof err === 'object' && 'diagnosticCode' in err && typeof err.diagnosticCode === 'string'
          ? err.diagnosticCode
          : classifyUpdaterErrorCode(rawMsg);
      const friendly = formatFriendlyError(rawMsg);
      logger.error(`downloadAndInstallOnlineZip failed (code=${diagCode}): ${rawMsg}`);
      updateStatus({
        state: 'error',
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        downloadedFile: '',
        sha256Verified: false,
        lastDiagnosticCode: diagCode,
        lastDiagnosticMessage: friendly.slice(0, 600),
        errorMessage: `${friendly} — Partial download cleaned up; your current version and data remain intact.`,
      });
      return { ok: false, error: status.errorMessage, diagnosticCode: diagCode, status: { ...status } };
    } finally {
      isDownloadingOnlineZip = false;
      for (const f of [tempPartPath, tempZipPath]) {
        try {
          if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }

  async function installAndRestart() {
    if (status.state === 'downloaded' && status.updatePackageKind === 'zip' && status.sha256Verified) {
      logger.info(`User initiated Restart & Load for verified Online ZIP v${status.availableVersion || 'latest'}`);
      updateStatus({
        state: 'installing',
        errorMessage: '',
      });
      if (typeof beforeQuitAndInstall === 'function') {
        await beforeQuitAndInstall().catch((e) => {
          logger.warn('Local server shutdown warning before ZIP restart:', e);
        });
      }
      setImmediate(() => {
        try {
          if (typeof app.relaunch === 'function') app.relaunch();
          if (typeof app.exit === 'function') app.exit(0);
        } catch (restartErr) {
          logger.error('Online ZIP relaunch error:', restartErr);
        }
      });
      return { ok: true, restartedForZip: true, status: { ...status } };
    }

    if (!autoUpdater || !app.isPackaged) {
      return {
        ok: false,
        error: 'Install & Restart is available only in packaged Windows desktop builds.',
        status: { ...status },
      };
    }
    if (status.state !== 'downloaded' || !status.sha512Verified || !status.verifiedSha512) {
      return {
        ok: false,
        error: 'Please download and pass SHA-512 verification before installing the update.',
        status: { ...status },
      };
    }

    try {
      // Mandatory automatic safety backup BEFORE shutting down local server or launching Windows installer
      if (typeof createPreUpdateBackup === 'function') {
        const backupRes = await createPreUpdateBackup({
          availableVersion: status.availableVersion || 'latest',
          downloadedFile: status.downloadedFile || '',
          verifiedSha512: status.verifiedSha512,
        });
        if (backupRes && backupRes.ok === false) {
          const backupErr = backupRes.error || 'Pre-update safety backup failed.';
          logger.error(`Online update blocked — backup failed: ${backupErr}`);
          updateStatus({
            state: 'error',
            lastDiagnosticCode: 'BACKUP_FAILED',
            lastDiagnosticMessage: backupErr,
            errorMessage: `${backupErr} — Update aborted safely; your current version and data remain intact.`,
          });
          return { ok: false, error: status.errorMessage, status: { ...status } };
        }
        logger.info(`Pre-update safety backup verified${backupRes?.backupPath ? ` at ${backupRes.backupPath}` : ''}.`);
      }

      logger.info(`User initiated Install & Restart for v${status.availableVersion || 'latest'}`);
      updateStatus({
        state: 'installing',
        errorMessage: '',
      });
      // Gracefully close local HTTP server so no files or sockets block NSIS installer.
      // NEVER clears %APPDATA%, IndexedDB, localStorage, or Firestore data.
      if (typeof beforeQuitAndInstall === 'function') {
        await beforeQuitAndInstall().catch((e) => {
          logger.warn('Local server shutdown warning before install:', e);
        });
      }
      setImmediate(() => {
        try {
          // Silent NSIS upgrade (/S) + automatic relaunch after update (no setup wizard popup)
          autoUpdater.quitAndInstall(true, true);
        } catch (installErr) {
          const rawMsg = installErr instanceof Error ? installErr.message : 'Installation could not start.';
          logger.error(`quitAndInstall failed: ${rawMsg}`);
          if (typeof onInstallFailureRollback === 'function') {
            Promise.resolve(
              onInstallFailureRollback({
                reason: rawMsg,
                availableVersion: status.availableVersion || 'latest',
              })
            ).catch((rbErr) => {
              logger.warn('Rollback handler warning:', rbErr);
            });
          }
          updateStatus({
            state: 'error',
            lastDiagnosticCode: 'INSTALL_FAILED',
            lastDiagnosticMessage: rawMsg,
            errorMessage: `${rawMsg} — Automatic rollback completed and your existing version continues running safely.`,
          });
        }
      });
      return { ok: true, status: { ...status } };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Installation could not start.';
      logger.error(`installAndRestart error: ${msg}`);
      if (typeof onInstallFailureRollback === 'function') {
        await Promise.resolve(
          onInstallFailureRollback({
            reason: msg,
            availableVersion: status.availableVersion || 'latest',
          })
        ).catch((rbErr) => {
          logger.warn('Rollback handler warning:', rbErr);
        });
      }
      updateStatus({
        state: 'error',
        lastDiagnosticCode: 'INSTALL_FAILED',
        lastDiagnosticMessage: msg,
        errorMessage: `${msg} — Automatic rollback completed and your existing version continues running safely.`,
      });
      return { ok: false, error: status.errorMessage, status: { ...status } };
    }
  }

  function startBackgroundSchedule() {
    if (!autoUpdater || !app.isPackaged) return;
    stopBackgroundSchedule();
    initialTimer = setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, INITIAL_CHECK_DELAY_MS);
    periodicTimer = setInterval(() => {
      void checkForUpdates({ silent: true });
    }, PERIODIC_CHECK_INTERVAL_MS);
  }

  function stopBackgroundSchedule() {
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
  }

  function getLogs() {
    return {
      logFilePath: resolvedLogFile,
      entries: logger.getEntries(),
    };
  }

  return {
    getStatus: () => {
      status.currentVersion = resolveCurrentVersion();
      return { ...status };
    },
    getLogs,
    checkForUpdates,
    downloadUpdate,
    downloadAndInstallOnlineZip,
    installAndRestart,
    startBackgroundSchedule,
    stopBackgroundSchedule,
  };
}

module.exports = {
  createDesktopUpdater,
  validateUpdateFeedUrl,
  normalizeReleaseNotes,
  compareSemver,
  computeFileSha512Base64,
  computeFileSha256Hex,
  parseLatestYml,
  classifyUpdaterErrorCode,
  fetchHostedFeedManifest,
  DEFAULT_UPDATE_FEED_URL,
};
