import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, setDoc } from './offlineFirestoreShim';
import {
  auth,
  classifyFirestoreFailure,
  db,
  ensureCloudSession,
  handleFirestoreError,
  isAutomatedTestRuntime,
  isFirestoreQuotaCircuitOpen,
  OperationType,
} from '../firebase';
import {
  APP_BUILD_NUMBER,
  APP_RELEASE_DATE,
  APP_RELEASE_NOTES,
  APP_VERSION,
  DEFAULT_UPDATE_FEED_URL,
  OfflineBackupStatus,
  OfflineExeValidationResult,
  OfflineInstallProgress,
  OfflineUpdateHistoryEntry,
  OfflineUpdaterStateSnapshot,
  OfflineZipValidationResult,
  UpdateInstallMethod,
  compareSemver,
  formatReleaseDocId,
  isValidSemver,
  normalizeSemver,
  validateSecureUpdateUrl,
} from '../config/appVersion';
import { AppReleaseRecord, AppReleaseStatus, EmployeeUser } from '../types/erp';
import type { DesktopUpdaterLogsResult, DesktopUpdaterStatus } from '../../electron/types';

export { formatReleaseDocId };

export type UnifiedUpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export type UpdateVerificationStatus =
  | 'idle'
  | 'verified-sha512'
  | 'verified-sha256'
  | 'failed';

export interface AvailableOnlineZipPackage {
  fileName: string;
  version: string;
  buildNumber: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
}

export interface AvailableAndroidApkPackage {
  fileName: string;
  version: string;
  buildNumber: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
}

export interface HostedUpdateManifestResult {
  ok: boolean;
  diagnosticCode:
    | 'OK'
    | 'HTTP_404'
    | 'MISSING_LATEST_YML'
    | 'HTTP_403'
    | 'NETWORK_OFFLINE'
    | 'INVALID_MANIFEST'
    | 'INVALID_URL';
  httpStatus: number;
  error: string;
  release: AppReleaseRecord | null;
  onlineZip: AvailableOnlineZipPackage | null;
  androidApk: AvailableAndroidApkPackage | null;
}

export interface UnifiedUpdaterSnapshot {
  phase: UnifiedUpdatePhase;
  isDesktopApp: boolean;
  isPackagedDesktop: boolean;
  currentVersion: string;
  buildNumber: string;
  installedReleaseDate: string;
  installedReleaseNotes: string;
  availableVersion: string;
  latestRelease: AppReleaseRecord | null;
  hostedOnlineZip: AvailableOnlineZipPackage | null;
  hostedAndroidApk: AvailableAndroidApkPackage | null;
  desktopStatus: DesktopUpdaterStatus | null;
  hasNewerVersion: boolean;
  progressPercent: number;
  bytesPerSecond: number;
  transferredBytes: number;
  totalBytes: number;
  verificationStatus: UpdateVerificationStatus;
  diagnosticCode: string;
  lastCheckedAt: string;
  lastUpdateDate: string;
  lastUpdateMethod: UpdateInstallMethod | '';
  backupStatus: OfflineBackupStatus;
  lastBackupAt: string;
  lastBackupPath: string;
  backupCount: number;
  activeBundleMode: 'live-update' | 'packaged';
  existingInstallPath: string;
  userDataPath: string;
  restartRequired: boolean;
  updateHistory: OfflineUpdateHistoryEntry[];
  offlineProgress: OfflineInstallProgress;
  offlineZipValidation: OfflineZipValidationResult | null;
  offlineExeValidation: OfflineExeValidationResult | null;
  errorMessage: string;
  cloudCheckError: string;
  infoMessage: string;
  bannerDismissedVersion: string;
}

export interface PublishReleaseInput {
  version: string;
  title: string;
  releaseNotes: string;
  feedUrl?: string;
  downloadUrl: string;
  sha512: string;
  fileSizeBytes?: number;
  mandatory?: boolean;
  signatureRequired?: boolean;
  publisherName?: string;
  minSupportedVersion?: string;
  channel?: 'stable' | 'beta';
}

const APP_RELEASES_COLLECTION = 'app_releases';
const CURRENT_RELEASE_DOC_ID = 'current';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min cache to protect Firestore daily read quota
const ONLINE_ZIP_VERSIONS_KEY = 'myerp_online_zip_versions_v1';

export function recordOnlineZipInstalledVersion(version?: string | null): void {
  const clean = String(version || '').trim().replace(/^v/i, '');
  if (!clean || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(ONLINE_ZIP_VERSIONS_KEY);
    const arr = raw ? (JSON.parse(raw) as unknown[]) : [];
    const list = Array.isArray(arr) ? arr.map((x) => String(x || '').trim()).filter(Boolean) : [];
    if (!list.includes(clean)) {
      localStorage.setItem(ONLINE_ZIP_VERSIONS_KEY, JSON.stringify([clean, ...list].slice(0, 40)));
    }
  } catch {
    // ignore storage errors
  }
}

export function isOnlineZipInstalledVersion(version?: string | null): boolean {
  const clean = String(version || '').trim().replace(/^v/i, '');
  if (!clean || typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(ONLINE_ZIP_VERSIONS_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.includes(clean);
  } catch {
    return false;
  }
}

export function isOnlineZipHistoryEntry(
  entry?: {
    method?: string;
    fileName?: string;
    toVersion?: string;
  } | null,
): boolean {
  if (!entry) return false;
  if (entry.method === 'online' || entry.method === 'online-zip') return true;
  const baseName = String(entry.fileName || '').trim().split(/[\\/]/).pop() || '';
  if (/^online-update-.*\.zip$/i.test(baseName)) return true;
  return entry.method === 'offline-zip' && isOnlineZipInstalledVersion(entry.toVersion);
}

function getDesktopBridge() {
  if (typeof window === 'undefined') return undefined;
  return window.myErpDesktop;
}

const IDLE_OFFLINE_PROGRESS: OfflineInstallProgress = {
  method: 'offline-zip',
  stage: 'idle',
  percent: 0,
  message: '',
};

function getInitialSnapshot(): UnifiedUpdaterSnapshot {
  const bridge = getDesktopBridge();
  return {
    phase: 'idle',
    isDesktopApp: Boolean(bridge?.isDesktop),
    isPackagedDesktop: false,
    currentVersion: APP_VERSION,
    buildNumber: APP_BUILD_NUMBER,
    installedReleaseDate: APP_RELEASE_DATE,
    installedReleaseNotes: APP_RELEASE_NOTES,
    availableVersion: '',
    latestRelease: null,
    hostedOnlineZip: null,
    hostedAndroidApk: null,
    desktopStatus: null,
    hasNewerVersion: false,
    progressPercent: 0,
    bytesPerSecond: 0,
    transferredBytes: 0,
    totalBytes: 0,
    verificationStatus: 'idle',
    diagnosticCode: '',
    lastCheckedAt: '',
    lastUpdateDate: '',
    lastUpdateMethod: '',
    backupStatus: 'none',
    lastBackupAt: '',
    lastBackupPath: '',
    backupCount: 0,
    activeBundleMode: 'packaged',
    existingInstallPath: '',
    userDataPath: '',
    restartRequired: false,
    updateHistory: [],
    offlineProgress: { ...IDLE_OFFLINE_PROGRESS },
    offlineZipValidation: null,
    offlineExeValidation: null,
    errorMessage: '',
    cloudCheckError: '',
    infoMessage: '',
    bannerDismissedVersion: '',
  };
}

let state: UnifiedUpdaterSnapshot = getInitialSnapshot();
let lastCloudFetchMs = 0;
let lastCloudFetchError = '';
let ipcWired = false;
let onlineListenerCleanup: (() => void) | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let downloadInFlight = false;
let installInFlight = false;
let offlineInstallInFlight = false;
let activeBillingGuard: (() => boolean) | null = null;
const listeners = new Set<() => void>();

/**
 * Registers a live check for active POS billing / unsaved invoices so automatic
 * update installs or restarts NEVER interrupt an in-progress customer sale.
 */
export function registerActiveBillingGuard(guardFn: () => boolean): () => void {
  activeBillingGuard = guardFn;
  return () => {
    if (activeBillingGuard === guardFn) {
      activeBillingGuard = null;
    }
  };
}

export function isActiveBillingInProgress(): boolean {
  try {
    return typeof activeBillingGuard === 'function' ? Boolean(activeBillingGuard()) : false;
  } catch {
    return false;
  }
}

function emit() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function setState(patch: Partial<UnifiedUpdaterSnapshot>) {
  state = { ...state, ...patch };
  emit();
}

function resolveEffectiveInstalledVersion(
  desktopCurrentRaw: string | undefined,
  stateCurrentRaw: string | undefined,
  activeBundleMode: 'packaged' | 'live-update',
  backupStatus: UnifiedUpdaterSnapshot['backupStatus']
): string {
  const stateVer = stateCurrentRaw ? normalizeSemver(stateCurrentRaw) : '';
  const desktopVer = desktopCurrentRaw ? normalizeSemver(desktopCurrentRaw) : '';
  const appVer = normalizeSemver(APP_VERSION);

  // Respect explicit rollback to an older restored backup
  if (backupStatus === 'restored' && isValidSemver(stateVer)) {
    return stateVer;
  }

  // If a verified Offline ZIP live bundle is active, never allow an older packaged EXE version to overwrite it
  const candidates = [
    isValidSemver(stateVer) ? stateVer : '',
    isValidSemver(desktopVer) ? desktopVer : '',
    activeBundleMode === 'packaged' && isValidSemver(appVer) ? appVer : '',
  ].filter(Boolean);

  if (candidates.length === 0) {
    return appVer || '1.0.0';
  }

  return candidates.reduce((best, candidate) =>
    compareSemver(candidate, best) > 0 ? candidate : best
  );
}

function recomputeCombinedState(
  cloudRelease: AppReleaseRecord | null,
  desktopStatus: DesktopUpdaterStatus | null,
  options?: { cloudError?: string; silent?: boolean }
) {
  const currentVersion = resolveEffectiveInstalledVersion(
    desktopStatus?.currentVersion,
    state.currentVersion,
    state.activeBundleMode,
    state.backupStatus
  );
  const isPackagedDesktop = Boolean(desktopStatus?.isPackaged);
  const activeCloud = cloudRelease && cloudRelease.status === 'active' ? cloudRelease : null;
  const cloudError = options?.cloudError !== undefined ? options.cloudError : state.cloudCheckError;
  const silent = Boolean(options?.silent);

  const cloudHasNewer = Boolean(
    activeCloud &&
      isValidSemver(activeCloud.version) &&
      compareSemver(activeCloud.version, currentVersion) > 0
  );
  const desktopAvailableClean = desktopStatus?.availableVersion
    ? normalizeSemver(desktopStatus.availableVersion)
    : '';
  const desktopHasNewer = Boolean(
    desktopAvailableClean &&
      isValidSemver(desktopAvailableClean) &&
      compareSemver(desktopAvailableClean, currentVersion) > 0
  );
  const hasNewerVersion = cloudHasNewer || desktopHasNewer;

  let availableVersion = '';
  if (cloudHasNewer && desktopHasNewer) {
    availableVersion =
      compareSemver(desktopAvailableClean, activeCloud!.version) >= 0
        ? desktopAvailableClean
        : activeCloud!.version;
  } else if (desktopHasNewer) {
    availableVersion = desktopAvailableClean;
  } else if (cloudHasNewer) {
    availableVersion = activeCloud!.version;
  }

  let phase: UnifiedUpdatePhase = state.phase;
  let errorMessage = '';
  let infoMessage = state.infoMessage;

  if (desktopStatus) {
    if (desktopStatus.state === 'installing') {
      phase = 'installing';
    } else if (desktopStatus.state === 'downloaded') {
      phase = 'downloaded';
    } else if (desktopStatus.state === 'downloading') {
      phase = 'downloading';
    } else if (desktopStatus.state === 'error') {
      errorMessage =
        desktopStatus.errorMessage ||
        'Update check or installation encountered an error. Your current version continues safely.';
      phase = cloudHasNewer ? 'available' : 'error';
    } else if (desktopStatus.state === 'checking') {
      phase = 'checking';
    } else if (hasNewerVersion || desktopStatus.state === 'available') {
      phase = 'available';
    } else if (!silent && cloudError && !isPackagedDesktop) {
      phase = 'error';
      errorMessage = cloudError;
    } else if (desktopStatus.state === 'not-available' || state.lastCheckedAt) {
      phase = 'up-to-date';
    }
  } else if (hasNewerVersion) {
    phase = 'available';
  } else if (!silent && cloudError) {
    phase = 'error';
    errorMessage = cloudError;
  } else if (state.lastCheckedAt) {
    phase = 'up-to-date';
  }

  const cloudIsStrictlyNewer = Boolean(
    cloudRelease &&
      isValidSemver(cloudRelease.version) &&
      compareSemver(cloudRelease.version, currentVersion) > 0
  );

  if (cloudRelease && cloudRelease.status === 'paused' && cloudIsStrictlyNewer && !desktopHasNewer) {
    infoMessage = `Version v${cloudRelease.version} rollout is currently paused by Admin.`;
  } else if (hasNewerVersion || !cloudIsStrictlyNewer) {
    infoMessage = '';
  }

  let verificationStatus: UpdateVerificationStatus = state.verificationStatus;
  if (desktopStatus?.sha512Verified) {
    verificationStatus = 'verified-sha512';
  } else if (desktopStatus?.sha256Verified) {
    verificationStatus = 'verified-sha256';
  } else if (
    desktopStatus?.lastDiagnosticCode === 'SHA512_MISMATCH' ||
    desktopStatus?.lastDiagnosticCode === 'SHA256_MISMATCH' ||
    desktopStatus?.lastDiagnosticCode === 'SIGNATURE_ERROR'
  ) {
    verificationStatus = 'failed';
  } else if (phase === 'up-to-date' || phase === 'available' || phase === 'checking') {
    verificationStatus = 'idle';
  }

  const diagnosticCode = desktopStatus?.lastDiagnosticCode || state.diagnosticCode || '';

  setState({
    currentVersion,
    availableVersion,
    isPackagedDesktop,
    latestRelease: cloudRelease,
    desktopStatus,
    hasNewerVersion,
    phase,
    verificationStatus,
    diagnosticCode,
    progressPercent: desktopStatus?.progressPercent ?? state.progressPercent,
    bytesPerSecond: desktopStatus?.bytesPerSecond ?? state.bytesPerSecond,
    transferredBytes: desktopStatus?.transferredBytes ?? state.transferredBytes,
    totalBytes: desktopStatus?.totalBytes ?? state.totalBytes,
    lastCheckedAt: desktopStatus?.lastCheckedAt || state.lastCheckedAt,
    errorMessage,
    cloudCheckError: cloudError,
    infoMessage,
  });
}

function applyOfflineStateSnapshot(offline: OfflineUpdaterStateSnapshot | null | undefined) {
  if (!offline || typeof offline !== 'object') return;
  const effectiveVersion = normalizeSemver(offline.installedVersion || state.currentVersion || APP_VERSION) || APP_VERSION;
  const nextBundleMode: 'packaged' | 'live-update' =
    offline.activeBundleMode === 'live-update' ? 'live-update' : 'packaged';
  const nextBackupStatus = offline.backupStatus || 'none';

  // Clear stale availableVersion if newly installed version has caught up to or surpassed it
  const keepAvailable =
    state.availableVersion &&
    isValidSemver(state.availableVersion) &&
    compareSemver(state.availableVersion, effectiveVersion) > 0;

  setState({
    currentVersion: effectiveVersion,
    availableVersion: keepAvailable ? state.availableVersion : '',
    hasNewerVersion: Boolean(keepAvailable),
    buildNumber: offline.buildNumber || state.buildNumber || APP_BUILD_NUMBER,
    installedReleaseDate: offline.releaseDate || state.installedReleaseDate || APP_RELEASE_DATE,
    installedReleaseNotes: offline.releaseNotes || state.installedReleaseNotes || APP_RELEASE_NOTES,
    lastUpdateDate: offline.lastUpdateDate || '',
    lastUpdateMethod: (() => {
      const raw = String(offline.lastUpdateMethod || '');
      if (raw === 'online-zip') return 'online';
      if (raw === 'offline-zip') {
        const latestInstalled = Array.isArray(offline.history)
          ? offline.history.find((h) => h && h.status === 'installed')
          : null;
        if (isOnlineZipHistoryEntry(latestInstalled)) return 'online';
      }
      return offline.lastUpdateMethod || '';
    })(),
    backupStatus: nextBackupStatus,
    lastBackupAt: offline.lastBackupAt || '',
    lastBackupPath: offline.lastBackupPath || '',
    backupCount: Number(offline.backupCount || 0),
    activeBundleMode: nextBundleMode,
    existingInstallPath: offline.existingInstallPath || state.existingInstallPath,
    userDataPath: offline.userDataPath || state.userDataPath,
    restartRequired: Boolean(offline.restartRequired),
    updateHistory: Array.isArray(offline.history) ? offline.history : state.updateHistory,
  });
}

function wireOnlineReconnectListener() {
  if (onlineListenerCleanup || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  const handleOnline = () => {
    // Offline branch just reconnected: schedule a non-intrusive silent check so pending updates are detected
    // without interrupting active POS billing.
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      void checkForAppUpdates({ silent: true, force: true });
    }, 1500);
  };
  window.addEventListener('online', handleOnline);
  onlineListenerCleanup = () => {
    window.removeEventListener('online', handleOnline);
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };
}

function wireElectronUpdaterEvents() {
  wireOnlineReconnectListener();
  if (ipcWired) return;
  const bridge = getDesktopBridge();
  if (!bridge?.isDesktop) {
    ipcWired = true;
    // Best-effort hydration from local server if running under server.ts (completely non-fatal if static/offline)
    void refreshOfflineUpdateState().catch(() => {});
    return;
  }
  ipcWired = true;

  void bridge
    .getAppInfo()
    .then((info) => {
      if (info?.version) {
        setState({
          isDesktopApp: true,
          isPackagedDesktop: Boolean(info.isPackaged),
          currentVersion: normalizeSemver(info.version),
          buildNumber: info.buildNumber || state.buildNumber,
          installedReleaseDate: info.releaseDate || state.installedReleaseDate,
          installedReleaseNotes: info.releaseNotes || state.installedReleaseNotes,
          activeBundleMode: info.activeBundleMode || state.activeBundleMode,
          existingInstallPath: info.installPath || state.existingInstallPath,
          userDataPath: info.userDataPath || state.userDataPath,
        });
      }
    })
    .catch(() => {});

  if (bridge.updater) {
    void bridge.updater
      .getStatus()
      .then((initialStatus) => {
        if (initialStatus) {
          recomputeCombinedState(state.latestRelease, initialStatus);
        }
      })
      .catch(() => {});

    if (typeof bridge.updater.getOfflineState === 'function') {
      void bridge.updater
        .getOfflineState()
        .then((offlineState) => applyOfflineStateSnapshot(offlineState))
        .catch(() => {});
    }

    if (typeof bridge.updater.onOfflineProgress === 'function') {
      bridge.updater.onOfflineProgress((progress) => {
        setState({ offlineProgress: progress });
      });
    }

    bridge.updater.onStatusChange((nextStatus) => {
      recomputeCombinedState(state.latestRelease, nextStatus);
    });
  }
}

export function parseLatestYmlClient(content: string): {
  version: string;
  fileName: string;
  sha512: string;
  sizeBytes: number;
  releaseDate: string;
} {
  const text = String(content || '');
  const pick = (re: RegExp) => {
    const m = text.match(re);
    return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
  };
  const topSha = pick(/^sha512:\s*([^\r\n]+)/m);
  const nestedSha = pick(/^\s+sha512:\s*([^\r\n]+)/m);
  const sizeStr = pick(/^\s*size:\s*(\d+)/m);
  return {
    version: normalizeSemver(pick(/^version:\s*([^\r\n]+)/m)),
    fileName: pick(/^path:\s*([^\r\n]+)/m),
    sha512: topSha || nestedSha,
    sizeBytes: sizeStr ? Number.parseInt(sizeStr, 10) || 0 : 0,
    releaseDate: pick(/^releaseDate:\s*([^\r\n]+)/m),
  };
}

/**
 * Fetches release metadata directly from Firebase Hosting (`release-manifest.json` + `latest.yml`)
 * over validated HTTPS. Works even when Firestore Spark free-tier daily read quota is exceeded!
 */
export async function fetchHostedUpdateManifest(
  feedUrl: string = DEFAULT_UPDATE_FEED_URL,
  fetchImpl?: typeof fetch
): Promise<HostedUpdateManifestResult> {
  const urlCheck = validateSecureUpdateUrl(feedUrl);
  if (!urlCheck.ok) {
    return {
      ok: false,
      diagnosticCode: 'INVALID_URL',
      httpStatus: 0,
      error: urlCheck.error,
      release: null,
      onlineZip: null,
      androidApk: null,
    };
  }
  const fn = typeof fetchImpl === 'function' ? fetchImpl : typeof fetch === 'function' ? fetch : null;
  if (!fn) {
    return {
      ok: false,
      diagnosticCode: 'NETWORK_OFFLINE',
      httpStatus: 0,
      error: 'Network fetch unavailable.',
      release: null,
      onlineZip: null,
      androidApk: null,
    };
  }

  const base = urlCheck.url;
  let manifestJson: Record<string, unknown> | null = null;
  let lastStatus = 0;

  try {
    const mResp = await fn(`${base}/release-manifest.json`, { method: 'GET', cache: 'no-store' });
    lastStatus = mResp.status;
    if (mResp.ok) {
      const parsed = (await mResp.json()) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && isValidSemver(String(parsed.version || ''))) {
        manifestJson = parsed;
      }
    }
  } catch {
    // Fall through to latest.yml check, CORS-safe GitHub Releases API fallback, or offline error
  }

  let parsedYml: ReturnType<typeof parseLatestYmlClient> | null = null;
  let ymlStatus = 0;
  let ymlNetworkErr: unknown = null;
  try {
    const yResp = await fn(`${base}/latest.yml`, { method: 'GET', cache: 'no-store' });
    ymlStatus = yResp.status;
    lastStatus = yResp.status;
    if (yResp.ok) {
      const yText = await yResp.text();
      const parsed = parseLatestYmlClient(yText);
      if (isValidSemver(parsed.version) && parsed.fileName && parsed.sha512) {
        parsedYml = parsed;
      } else {
        return {
          ok: false,
          diagnosticCode: 'INVALID_MANIFEST',
          httpStatus: yResp.status,
          error: `Remote latest.yml at ${base}/latest.yml is missing required version, path, or sha512 fields.`,
          release: null,
          onlineZip: null,
          androidApk: null,
        };
      }
    }
  } catch (err) {
    ymlNetworkErr = err;
  }

  // Browser / Capacitor WebView CORS-safe fallback: GitHub redirects `/releases/latest/download/*`
  // across domains without Access-Control-Allow-Origin, whereas `api.github.com/repos/.../releases/latest`
  // supports browser CORS and exposes the exact tag, notes, and `.exe` / `.zip` / `.apk` assets.
  if (!manifestJson && !parsedYml) {
    const ghMatch = base.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/latest\/download\/?$/i);
    if (ghMatch) {
      try {
        const [, ghOwner, ghRepo] = ghMatch;
        const ghApiUrl = `https://api.github.com/repos/${ghOwner}/${ghRepo}/releases/latest`;
        const ghResp = await fn(ghApiUrl, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (ghResp.ok) {
          const ghData = (await ghResp.json()) as {
            tag_name?: string;
            name?: string;
            body?: string;
            published_at?: string;
            html_url?: string;
            assets?: Array<{
              name?: string;
              browser_download_url?: string;
              size?: number;
              digest?: string;
            }>;
          };
          const assets = Array.isArray(ghData.assets) ? ghData.assets : [];
          const exeAsset = assets.find((a) => /\.exe$/i.test(String(a?.name || '')) && !/\.blockmap$/i.test(String(a?.name || '')));
          const zipAsset = assets.find((a) => /\.zip$/i.test(String(a?.name || '')));
          const apkAsset = assets.find((a) => /\.apk$/i.test(String(a?.name || '')));
          const assetVerMatch = String(exeAsset?.name || zipAsset?.name || apkAsset?.name || '').match(/(\d+\.\d+\.\d+)/);
          const ghVersion =
            (isValidSemver(normalizeSemver(String(ghData?.tag_name || ''))) && normalizeSemver(String(ghData?.tag_name || ''))) ||
            (isValidSemver(normalizeSemver(String(ghData?.name || ''))) && normalizeSemver(String(ghData?.name || ''))) ||
            (assetVerMatch ? normalizeSemver(assetVerMatch[1]) : '');
          if (isValidSemver(ghVersion)) {
            const extractSha256 = (digest?: string) => {
              const raw = String(digest || '').replace(/^sha256:/i, '').trim().toLowerCase();
              return /^[a-f0-9]{64}$/.test(raw) ? raw : '';
            };
            const publishedAt = String(ghData.published_at || new Date().toISOString());
            const exeUrl =
              String(exeAsset?.browser_download_url || '').trim() ||
              String(ghData.html_url || '').trim() ||
              base;

            const ghRelease: AppReleaseRecord = {
              id: formatReleaseDocId(ghVersion),
              version: ghVersion,
              channel: 'stable',
              status: 'active',
              title: String(ghData.name || `Billing App v${ghVersion}`),
              releaseNotes:
                String(ghData.body || '').trim() ||
                `Billing App v${ghVersion} verified release on GitHub.`,
              feedUrl: base,
              downloadUrl: exeUrl,
              sha512: '',
              fileSizeBytes: Number(exeAsset?.size || 0),
              mandatory: false,
              signatureRequired: false,
              publisherName: 'Billing App',
              minSupportedVersion: '1.0.0',
              publishedBy: 'GitHub Releases API',
              publishedByRole: 'super_admin',
              publishedAt,
              updatedAt: publishedAt,
            };

            const zipSha = extractSha256(zipAsset?.digest);
            const zipUrl = String(zipAsset?.browser_download_url || '').trim();
            const ghOnlineZip: AvailableOnlineZipPackage | null =
              zipAsset?.name && zipUrl && zipSha && validateSecureUpdateUrl(zipUrl).ok
                ? {
                    fileName: String(zipAsset.name),
                    version: ghVersion,
                    buildNumber: '',
                    sizeBytes: Number(zipAsset.size || 0),
                    sha256: zipSha,
                    downloadUrl: zipUrl,
                  }
                : null;

            const apkUrl = String(apkAsset?.browser_download_url || '').trim();
            const ghAndroidApk: AvailableAndroidApkPackage | null =
              apkAsset?.name && apkUrl && validateSecureUpdateUrl(apkUrl).ok
                ? {
                    fileName: String(apkAsset.name),
                    version: ghVersion,
                    buildNumber: '',
                    sizeBytes: Number(apkAsset.size || 0),
                    sha256: extractSha256(apkAsset.digest),
                    downloadUrl: apkUrl,
                  }
                : null;

            return {
              ok: true,
              diagnosticCode: 'MISSING_LATEST_YML',
              httpStatus: 200,
              error: '',
              release: ghRelease,
              onlineZip: ghOnlineZip,
              androidApk: ghAndroidApk,
            };
          }
        }
      } catch {
        // Fall through to standard error reporting
      }
    }

    if (ymlNetworkErr) {
      return {
        ok: false,
        diagnosticCode: 'NETWORK_OFFLINE',
        httpStatus: 0,
        error:
          ymlNetworkErr instanceof Error
            ? ymlNetworkErr.message
            : 'Unable to reach Firebase Hosting update server.',
        release: null,
        onlineZip: null,
        androidApk: null,
      };
    }
  }

  const resolvedVersion = parsedYml?.version || normalizeSemver(String(manifestJson?.version || ''));
  if (!isValidSemver(resolvedVersion)) {
    if (ymlStatus === 404 || lastStatus === 404) {
      return {
        ok: false,
        diagnosticCode: 'HTTP_404',
        httpStatus: 404,
        error: `No update manifest found at ${base}/latest.yml (HTTP 404 — Firebase Hosting not yet deployed or release not uploaded).`,
        release: null,
        onlineZip: null,
        androidApk: null,
      };
    }
    if (ymlStatus === 403 || lastStatus === 403) {
      return {
        ok: false,
        diagnosticCode: 'HTTP_403',
        httpStatus: 403,
        error: `Update server returned HTTP 403 Forbidden at ${base}.`,
        release: null,
        onlineZip: null,
        androidApk: null,
      };
    }
    return {
      ok: false,
      diagnosticCode: 'NETWORK_OFFLINE',
      httpStatus: lastStatus,
      error: `Unable to read release metadata from ${base}.`,
      release: null,
      onlineZip: null,
      androidApk: null,
    };
  }

  const fileName = parsedYml?.fileName || String(manifestJson?.fileName || manifestJson?.exeFileName || '');
  const sha512 = parsedYml?.sha512 || String(manifestJson?.sha512 || '');
  const downloadUrl =
    String(manifestJson?.downloadUrl || '').trim() || (fileName ? `${base}/${fileName}` : '');
  const sizeBytes = parsedYml?.sizeBytes || Number(manifestJson?.sizeBytes || manifestJson?.exeSizeBytes || 0);
  const publishedAt =
    parsedYml?.releaseDate || String(manifestJson?.verifiedAt || manifestJson?.publishedAt || new Date().toISOString());

  const release: AppReleaseRecord = {
    id: formatReleaseDocId(resolvedVersion),
    version: resolvedVersion,
    channel: 'stable',
    status: 'active',
    title: `Billing App v${resolvedVersion}`,
    releaseNotes:
      String(manifestJson?.releaseNotes || '').trim() ||
      `Billing App v${resolvedVersion} verified update from Firebase Hosting.`,
    feedUrl: base,
    downloadUrl,
    sha512,
    fileSizeBytes: sizeBytes,
    mandatory: false,
    signatureRequired: String(manifestJson?.signingMode || '') === 'signed',
    publisherName: 'Billing App',
    minSupportedVersion: '1.0.0',
    publishedBy: 'Firebase Hosting Release Feed',
    publishedByRole: 'super_admin',
    publishedAt,
    updatedAt: publishedAt,
  };

  let onlineZip: AvailableOnlineZipPackage | null = null;
  const zipFileName = String(manifestJson?.zipFileName || '').trim();
  const zipSha256 = String(manifestJson?.zipSha256 || '').trim().toLowerCase();
  const zipDownloadUrl =
    String(manifestJson?.zipDownloadUrl || '').trim() || (zipFileName ? `${base}/${zipFileName}` : '');
  if (zipFileName && /^[a-f0-9]{64}$/.test(zipSha256) && validateSecureUpdateUrl(zipDownloadUrl).ok) {
    onlineZip = {
      fileName: zipFileName,
      version: resolvedVersion,
      buildNumber: String(manifestJson?.buildNumber || ''),
      sizeBytes: Number(manifestJson?.zipSizeBytes || 0),
      sha256: zipSha256,
      downloadUrl: zipDownloadUrl,
    };
  }

  let androidApk: AvailableAndroidApkPackage | null = null;
  const apkFileName = String(manifestJson?.apkFileName || '').trim();
  const apkSha256 = String(manifestJson?.apkSha256 || '').trim().toLowerCase();
  const apkDownloadUrl =
    String(manifestJson?.apkDownloadUrl || '').trim() || (apkFileName ? `${base}/${apkFileName}` : '');
  if (apkFileName && validateSecureUpdateUrl(apkDownloadUrl).ok) {
    androidApk = {
      fileName: apkFileName,
      version: resolvedVersion,
      buildNumber: String(manifestJson?.buildNumber || ''),
      sizeBytes: Number(manifestJson?.apkSizeBytes || 0),
      sha256: /^[a-f0-9]{64}$/.test(apkSha256) ? apkSha256 : '',
      downloadUrl: apkDownloadUrl,
    };
  }

  return {
    ok: true,
    diagnosticCode: parsedYml ? 'OK' : 'MISSING_LATEST_YML',
    httpStatus: parsedYml ? 200 : ymlStatus || 200,
    error: parsedYml
      ? ''
      : `latest.yml returned HTTP ${ymlStatus || 404}; using verified release-manifest.json metadata.`,
    release,
    onlineZip,
    androidApk,
  };
}

function normalizeReleaseDoc(id: string, raw: Record<string, unknown>): AppReleaseRecord | null {
  const version = normalizeSemver(String(raw.version || ''));
  if (!isValidSemver(version)) return null;
  const feedUrl = String(raw.feedUrl || DEFAULT_UPDATE_FEED_URL).trim();
  const downloadUrl = String(raw.downloadUrl || '').trim();
  const statusRaw = String(raw.status || 'active').trim();
  const status: AppReleaseStatus =
    statusRaw === 'paused' || statusRaw === 'archived' ? statusRaw : 'active';

  return {
    id,
    version,
    channel: raw.channel === 'beta' ? 'beta' : 'stable',
    status,
    title: String(raw.title || `Billing App v${version}`),
    releaseNotes: String(raw.releaseNotes || ''),
    feedUrl,
    downloadUrl,
    sha512: String(raw.sha512 || ''),
    fileSizeBytes: Number(raw.fileSizeBytes || 0),
    mandatory: Boolean(raw.mandatory),
    signatureRequired: raw.signatureRequired !== false,
    publisherName: String(raw.publisherName || 'Billing App'),
    minSupportedVersion: normalizeSemver(String(raw.minSupportedVersion || '1.0.0')),
    publishedBy: String(raw.publishedBy || 'Admin'),
    publishedByRole: (raw.publishedByRole as EmployeeUser['role']) || 'super_admin',
    publishedAt: String(raw.publishedAt || ''),
    updatedAt: String(raw.updatedAt || raw.publishedAt || ''),
  };
}

/**
 * Fetches ONLY the single `app_releases/current` pointer document (1 read total!).
 */
export async function fetchCurrentCloudRelease(force = false): Promise<AppReleaseRecord | null> {
  if (isAutomatedTestRuntime()) {
    return state.latestRelease;
  }
  if (isFirestoreQuotaCircuitOpen()) {
    lastCloudFetchError =
      'Cloud update metadata check paused temporarily due to Firestore quota limit. Direct Firebase Hosting feed check still works.';
    return state.latestRelease;
  }
  const now = Date.now();
  if (!force && lastCloudFetchMs > 0 && now - lastCloudFetchMs < CACHE_TTL_MS) {
    return state.latestRelease;
  }

  try {
    await ensureCloudSession();
    const snap = await getDoc(doc(db, APP_RELEASES_COLLECTION, CURRENT_RELEASE_DOC_ID));
    lastCloudFetchMs = Date.now();
    lastCloudFetchError = '';
    if (!snap.exists()) {
      return null;
    }
    return normalizeReleaseDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    classifyFirestoreFailure(err, { collection: APP_RELEASES_COLLECTION });
    const rawMsg = err instanceof Error ? err.message : String(err || 'Cloud update check failed');
    lastCloudFetchError = `Cloud release metadata check failed: ${rawMsg}`;
    // Non-fatal: offline or Firestore quota limits must NEVER break ERP or existing version
    console.warn('[AutoUpdate] Unable to read cloud release metadata:', err);
    return state.latestRelease;
  }
}

/**
 * Fetches full release history on demand (only when Software Updates panel is open).
 */
export async function fetchReleaseHistory(): Promise<AppReleaseRecord[]> {
  if (isAutomatedTestRuntime()) {
    return [];
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return [];
  }
  if (isFirestoreQuotaCircuitOpen()) {
    return [];
  }
  try {
    await ensureCloudSession();
    const snap = await getDocs(collection(db, APP_RELEASES_COLLECTION));
    const list: AppReleaseRecord[] = [];
    snap.forEach((docSnap) => {
      if (docSnap.id === CURRENT_RELEASE_DOC_ID) return;
      const parsed = normalizeReleaseDoc(docSnap.id, docSnap.data() as Record<string, unknown>);
      if (parsed) list.push(parsed);
    });
    return list.sort((a, b) => compareSemver(b.version, a.version));
  } catch (err) {
    classifyFirestoreFailure(err, { collection: APP_RELEASES_COLLECTION });
    console.warn('[AutoUpdate] Unable to load release history:', err);
    return [];
  }
}

/**
 * Runs a full update check across Firestore version metadata, direct Firebase Hosting
 * (`release-manifest.json` / `latest.yml`), AND Electron autoUpdater.
 */
export async function checkForAppUpdates(options?: {
  force?: boolean;
  silent?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<UnifiedUpdaterSnapshot> {
  wireElectronUpdaterEvents();
  const force = Boolean(options?.force);
  const silent = Boolean(options?.silent);

  // Silent background checks must NEVER interrupt offline POS terminals
  if (silent && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return state;
  }

  if (!silent) {
    lastCloudFetchError = '';
    setState({ phase: 'checking', errorMessage: '', cloudCheckError: '', infoMessage: '', diagnosticCode: '' });
  }

  const isLegacyDeprecatedFeed = (url?: string | null): boolean => {
    const raw = String(url || '').trim().toLowerCase();
    return (
      raw.includes('intricate-hull-0kpm1.web.app') ||
      raw.includes('my-erp-shop-updates.web.app') ||
      raw.includes('/jahagir980096-beep/my-erp') ||
      raw.includes('/jahagir980096-beep/billing-app/releases')
    );
  };

  const firestoreRelease = await fetchCurrentCloudRelease(force);
  let cloudError = lastCloudFetchError;
  const targetFeedCandidate =
    firestoreRelease?.status === 'active' &&
    firestoreRelease.feedUrl &&
    !isLegacyDeprecatedFeed(firestoreRelease.feedUrl)
      ? firestoreRelease.feedUrl
      : DEFAULT_UPDATE_FEED_URL;

  // Also check direct hosted manifest (GitHub Releases latest/download — zero Firestore quota usage)
  let hostedResult: HostedUpdateManifestResult | null = null;
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    hostedResult = await fetchHostedUpdateManifest(targetFeedCandidate, options?.fetchImpl);
    if (
      !hostedResult.ok &&
      (hostedResult.diagnosticCode === 'HTTP_404' ||
        hostedResult.diagnosticCode === 'MISSING_LATEST_YML' ||
        hostedResult.httpStatus === 404) &&
      targetFeedCandidate !== DEFAULT_UPDATE_FEED_URL
    ) {
      hostedResult = await fetchHostedUpdateManifest(DEFAULT_UPDATE_FEED_URL, options?.fetchImpl);
    }
  }

  // Merge Firestore metadata with direct hosted release metadata:
  // - Honor Admin `paused` status from Firestore for the same version.
  // - Otherwise pick the newer valid semver release, enriching releaseNotes/sha512 when available.
  let effectiveRelease: AppReleaseRecord | null = firestoreRelease;
  if (hostedResult?.ok && hostedResult.release) {
    const hostedRel = hostedResult.release;
    if (!effectiveRelease) {
      effectiveRelease = hostedRel;
      cloudError = ''; // Direct hosted feed succeeded even if Firestore quota was exhausted
    } else if (compareSemver(hostedRel.version, effectiveRelease.version) > 0) {
      effectiveRelease = hostedRel;
      cloudError = '';
    } else if (compareSemver(hostedRel.version, effectiveRelease.version) === 0) {
      effectiveRelease = {
        ...effectiveRelease,
        feedUrl: isLegacyDeprecatedFeed(effectiveRelease.feedUrl)
          ? DEFAULT_UPDATE_FEED_URL
          : effectiveRelease.feedUrl || hostedRel.feedUrl,
        sha512: effectiveRelease.sha512 || hostedRel.sha512,
        downloadUrl: effectiveRelease.downloadUrl || hostedRel.downloadUrl,
        fileSizeBytes: effectiveRelease.fileSizeBytes || hostedRel.fileSizeBytes,
      };
      cloudError = '';
    }
  }

  const checkedAt = new Date().toISOString();
  setState({
    lastCheckedAt: checkedAt,
    cloudCheckError: cloudError,
    hostedOnlineZip: hostedResult?.onlineZip || null,
    hostedAndroidApk: hostedResult?.androidApk || null,
    diagnosticCode: hostedResult?.diagnosticCode || state.diagnosticCode,
  });

  const bridge = getDesktopBridge();
  if (bridge?.isDesktop && bridge.updater) {
    const targetFeed =
      effectiveRelease?.status === 'active' &&
      effectiveRelease.feedUrl &&
      !isLegacyDeprecatedFeed(effectiveRelease.feedUrl)
        ? effectiveRelease.feedUrl
        : DEFAULT_UPDATE_FEED_URL;
    const feedCheck = validateSecureUpdateUrl(targetFeed);

    if (!feedCheck.ok) {
      if (!silent) {
        setState({
          phase: 'error',
          latestRelease: effectiveRelease,
          diagnosticCode: 'INVALID_URL',
          errorMessage: `Blocked insecure update URL: ${feedCheck.error}`,
        });
      }
      return state;
    }

    const expectedSha512ForCheck =
      effectiveRelease?.status === 'active' &&
      compareSemver(effectiveRelease.version, state.currentVersion) > 0 &&
      !isLegacyDeprecatedFeed(effectiveRelease.feedUrl)
        ? effectiveRelease.sha512
        : undefined;

    const res = await bridge.updater.checkForUpdates({
      feedUrl: feedCheck.url,
      expectedSha512: expectedSha512ForCheck,
      silent,
    });

    if (res?.offline && silent) {
      recomputeCombinedState(effectiveRelease, state.desktopStatus, { cloudError, silent });
      return state;
    }

    if (res?.status) {
      recomputeCombinedState(effectiveRelease, res.status, { cloudError, silent });
    } else if (!res?.ok && res?.error && !silent) {
      const cloudNewer = Boolean(
        effectiveRelease &&
          effectiveRelease.status === 'active' &&
          compareSemver(effectiveRelease.version, state.currentVersion) > 0
      );
      setState({
        phase: cloudNewer ? 'available' : 'error',
        latestRelease: effectiveRelease,
        hasNewerVersion: cloudNewer,
        availableVersion: cloudNewer ? effectiveRelease!.version : '',
        diagnosticCode: res.diagnosticCode || state.diagnosticCode,
        errorMessage: res.error,
      });
    } else {
      recomputeCombinedState(effectiveRelease, state.desktopStatus, { cloudError, silent });
    }
    return state;
  }

  // Web browser mode: combine Firestore + direct Firebase Hosting manifest diagnostics honestly
  const combinedWebError =
    !effectiveRelease && hostedResult && !hostedResult.ok && hostedResult.diagnosticCode === 'HTTP_404'
      ? hostedResult.error
      : cloudError;
  recomputeCombinedState(effectiveRelease, null, { cloudError: combinedWebError, silent });
  return state;
}

/**
 * Starts secure download of the verified Windows desktop update (with duplicate-download guard).
 */
export async function downloadAppUpdate(): Promise<{ ok: boolean; error?: string }> {
  wireElectronUpdaterEvents();
  if (downloadInFlight || state.phase === 'downloading') {
    return { ok: true };
  }
  const bridge = getDesktopBridge();

  // Prefer verified Firebase Hosting Online ZIP (~2.6 MB, Spark Free Plan) whenever published for a newer version,
  // avoiding 404 errors when electron-updater tries to fetch a 146 MB .exe from Hosting-only Spark Free Plan.
  if (
    bridge?.isDesktop &&
    typeof bridge.updater?.downloadOnlineZip === 'function' &&
    state.hostedOnlineZip &&
    state.hostedOnlineZip.downloadUrl &&
    /^[a-f0-9]{64}$/i.test(String(state.hostedOnlineZip.sha256 || '').trim()) &&
    compareSemver(state.hostedOnlineZip.version, state.currentVersion) > 0
  ) {
    return downloadAndInstallOnlineZipUpdate();
  }

  if (bridge?.isDesktop && bridge.updater && state.isPackagedDesktop) {
    downloadInFlight = true;
    try {
      // Ensure feed URL & expected SHA-512 are locked before downloading
      if (state.latestRelease && state.latestRelease.status === 'active') {
        const checkFeed = validateSecureUpdateUrl(state.latestRelease.feedUrl || DEFAULT_UPDATE_FEED_URL);
        if (!checkFeed.ok) {
          setState({ phase: 'error', errorMessage: checkFeed.error, diagnosticCode: 'INVALID_URL' });
          return { ok: false, error: checkFeed.error };
        }
        if (!state.desktopStatus || state.desktopStatus.state !== 'available') {
          await bridge.updater.checkForUpdates({
            feedUrl: checkFeed.url,
            expectedSha512: state.latestRelease.sha512,
          });
        }
      }

      const res = await bridge.updater.downloadUpdate();
      if (res?.status) {
        recomputeCombinedState(state.latestRelease, res.status);
      }
      if (!res?.ok) {
        setState({
          phase: 'error',
          diagnosticCode: res?.diagnosticCode || state.diagnosticCode,
          errorMessage:
            res?.error ||
            'Download failed. Your current ERP version continues working safely.',
        });
        return { ok: false, error: res?.error };
      }
      return { ok: true };
    } finally {
      downloadInFlight = false;
    }
  }

  // Fallback for unpackaged dev or Web Browser: open the verified HTTPS installer download URL
  const dlUrl = state.latestRelease?.downloadUrl;
  if (dlUrl) {
    const urlCheck = validateSecureUpdateUrl(dlUrl);
    if (!urlCheck.ok) {
      setState({ phase: 'error', errorMessage: urlCheck.error, diagnosticCode: 'INVALID_URL' });
      return { ok: false, error: urlCheck.error };
    }
    if (bridge?.isDesktop) {
      const openRes = await bridge.openExternalUrl(urlCheck.url);
      if (!openRes.ok) {
        return { ok: false, error: openRes.error };
      }
      setState({
        infoMessage:
          'Opened verified HTTPS installer in browser. Run the setup — all your local and Firestore data will be preserved.',
      });
      return { ok: true };
    }
    const anchor = document.createElement('a');
    anchor.href = urlCheck.url;
    anchor.rel = 'noopener noreferrer';
    anchor.download = '';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setState({
      infoMessage:
        'Started verified HTTPS installer download. Existing ERP data in Firestore and local storage remains untouched.',
    });
    return { ok: true };
  }

  return {
    ok: false,
    error: 'No verified Windows installer download URL is published yet.',
  };
}

/**
 * Downloads and installs a Firebase Hosting Online ZIP update (~1-2 MB, Spark Free-Plan friendly)
 * with mandatory SHA-256 verification, pre-update backup, atomic install, and automatic rollback.
 */
export async function downloadAndInstallOnlineZipUpdate(): Promise<{
  ok: boolean;
  rolledBack?: boolean;
  version?: string;
  buildNumber?: string;
  restartRequired?: boolean;
  error?: string;
}> {
  wireElectronUpdaterEvents();
  const zipPkg = state.hostedOnlineZip;
  if (!zipPkg || !zipPkg.downloadUrl || !zipPkg.sha256) {
    return {
      ok: false,
      error: 'No verified Online ZIP update package is listed in the hosting release manifest.',
    };
  }
  if (downloadInFlight || offlineInstallInFlight) {
    return { ok: false, error: 'An update download or installation is already in progress.' };
  }
  const bridge = getDesktopBridge();
  if (bridge?.isDesktop && typeof bridge.updater?.downloadOnlineZip === 'function') {
    downloadInFlight = true;
    offlineInstallInFlight = true;
    try {
      const res = await bridge.updater.downloadOnlineZip({
        zipUrl: zipPkg.downloadUrl,
        expectedSha256: zipPkg.sha256,
        version: zipPkg.version,
        buildNumber: zipPkg.buildNumber,
      });
      if (res.state) {
        applyOfflineStateSnapshot(res.state);
      }
      if (res.status) {
        recomputeCombinedState(state.latestRelease, res.status);
      }
      if (!res.ok) {
        setState({
          phase: 'error',
          verificationStatus: res.diagnosticCode === 'SHA256_MISMATCH' ? 'failed' : state.verificationStatus,
          diagnosticCode: res.diagnosticCode || 'INSTALL_FAILED',
          errorMessage: res.error || 'Online ZIP update failed. Current version continues safely.',
        });
        return { ok: false, rolledBack: res.rolledBack, error: res.error };
      }
      recordOnlineZipInstalledVersion(res.version || zipPkg.version);
      setState({
        verificationStatus: 'verified-sha256',
        restartRequired: true,
        infoMessage: `Verified Online ZIP v${res.version || zipPkg.version} installed with automatic pre-update backup. Restart Billing App when billing is idle.`,
      });
      return {
        ok: true,
        version: res.version,
        buildNumber: res.buildNumber,
        restartRequired: true,
      };
    } finally {
      downloadInFlight = false;
      offlineInstallInFlight = false;
    }
  }

  // Web browser fallback: trigger direct HTTPS download of the verified ZIP
  const urlCheck = validateSecureUpdateUrl(zipPkg.downloadUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error };
  }
  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = urlCheck.url;
    anchor.rel = 'noopener noreferrer';
    anchor.download = zipPkg.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }
  return { ok: true, version: zipPkg.version, buildNumber: zipPkg.buildNumber };
}

/**
 * Installs the downloaded, verified update and restarts the Desktop app safely.
 * Refuses to interrupt an active POS billing/purchase transaction unless explicitly forced.
 */
export async function installAppUpdateAndRestart(options?: {
  force?: boolean;
}): Promise<{ ok: boolean; blockedByActiveBilling?: boolean; error?: string }> {
  if (installInFlight) {
    return { ok: true };
  }
  if (!options?.force && isActiveBillingInProgress()) {
    const msg =
      'Active POS billing or unsaved transaction detected. Complete or save your current entry before installing & restarting Billing App.';
    setState({ infoMessage: msg });
    return { ok: false, blockedByActiveBilling: true, error: msg };
  }

  const bridge = getDesktopBridge();
  if (!bridge?.isDesktop || !bridge.updater) {
    return {
      ok: false,
      error: 'Automatic Install & Restart runs inside the installed Billing App Windows Desktop App.',
    };
  }
  installInFlight = true;
  try {
    const res = await bridge.updater.installAndRestart();
    if (res?.status) {
      recomputeCombinedState(state.latestRelease, res.status);
    }
    if (!res?.ok) {
      // If a verified Online/Offline ZIP bundle is already installed and awaiting restart,
      // relaunch cleanly via bridge.updater.restartApp instead of failing on EXE SHA-512 check.
      if (state.restartRequired && typeof bridge.updater.restartApp === 'function') {
        const restartRes = await bridge.updater.restartApp();
        if (restartRes?.ok) {
          return { ok: true };
        }
      }
      setState({
        phase: 'error',
        errorMessage:
          res?.error ||
          'Installation could not start. Your existing version continues running safely.',
      });
      return { ok: false, error: res?.error };
    }
    return { ok: true };
  } finally {
    installInFlight = false;
  }
}

export function dismissUpdateBanner(version: string) {
  setState({ bannerDismissedVersion: version });
}

/**
 * Admin-only: Publishes a new verified release record to Firestore (`app_releases/vX_Y_Z` + `app_releases/current`).
 * Uses underscore-separated doc IDs (`v1_0_2`) so they strictly pass firestore.rules `isValidId` (`^[a-zA-Z0-9_-]+$`).
 */
export async function publishAppRelease(
  input: PublishReleaseInput,
  adminUser: EmployeeUser
): Promise<AppReleaseRecord> {
  const cleanVersion = normalizeSemver(input.version);
  if (!isValidSemver(cleanVersion)) {
    throw new Error(`Version must follow semantic format X.Y.Z (for example: ${APP_VERSION}).`);
  }

  const title = String(input.title || `Billing App v${cleanVersion}`).trim().slice(0, 120);
  const releaseNotes = String(input.releaseNotes || '').trim().slice(0, 4000);
  if (!releaseNotes) {
    throw new Error('Release notes are required so branch computers see what changed.');
  }

  const feedCheck = validateSecureUpdateUrl(input.feedUrl || DEFAULT_UPDATE_FEED_URL);
  if (!feedCheck.ok) {
    throw new Error(`Feed URL error: ${feedCheck.error}`);
  }

  const downloadCheck = validateSecureUpdateUrl(input.downloadUrl);
  if (!downloadCheck.ok) {
    throw new Error(`Installer Download URL error: ${downloadCheck.error}`);
  }

  const sha512 = String(input.sha512 || '').trim();
  if (sha512 && (sha512.length < 32 || sha512.length > 200)) {
    throw new Error('SHA-512 hash must be a valid base64/hex checksum from latest.yml.');
  }

  const nowIso = new Date().toISOString();
  const versionDocId = formatReleaseDocId(cleanVersion);
  const record: AppReleaseRecord = {
    id: versionDocId,
    version: cleanVersion,
    channel: input.channel === 'beta' ? 'beta' : 'stable',
    status: 'active',
    title,
    releaseNotes,
    feedUrl: feedCheck.url,
    downloadUrl: downloadCheck.url,
    sha512,
    fileSizeBytes: Math.max(0, Math.round(Number(input.fileSizeBytes || 0))),
    mandatory: Boolean(input.mandatory),
    signatureRequired: input.signatureRequired !== false,
    publisherName: String(input.publisherName || 'Billing App').trim().slice(0, 120),
    minSupportedVersion: isValidSemver(input.minSupportedVersion || '1.0.0')
      ? normalizeSemver(input.minSupportedVersion || '1.0.0')
      : '1.0.0',
    publishedBy: adminUser.name,
    publishedByRole: adminUser.role,
    publishedAt: nowIso,
    updatedAt: nowIso,
  };

  await ensureCloudSession();

  try {
    await setDoc(doc(db, APP_RELEASES_COLLECTION, versionDocId), record);
    await setDoc(doc(db, APP_RELEASES_COLLECTION, CURRENT_RELEASE_DOC_ID), {
      ...record,
      id: CURRENT_RELEASE_DOC_ID,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${APP_RELEASES_COLLECTION}/${versionDocId}`);
    throw err;
  }

  lastCloudFetchMs = Date.now();
  recomputeCombinedState({ ...record, id: CURRENT_RELEASE_DOC_ID }, state.desktopStatus);
  return record;
}

/**
 * Admin-only: Pauses or resumes the active rollout without deleting history.
 */
export async function setCurrentReleaseRolloutStatus(
  targetRelease: AppReleaseRecord,
  nextStatus: AppReleaseStatus,
  adminUser: EmployeeUser
): Promise<AppReleaseRecord> {
  await ensureCloudSession();
  const nowIso = new Date().toISOString();
  const updated: AppReleaseRecord = {
    ...targetRelease,
    status: nextStatus,
    updatedAt: nowIso,
    publishedBy: adminUser.name,
    publishedByRole: adminUser.role,
  };

  const versionDocId = formatReleaseDocId(updated.version);
  try {
    await setDoc(doc(db, APP_RELEASES_COLLECTION, versionDocId), {
      ...updated,
      id: versionDocId,
    });
    await setDoc(doc(db, APP_RELEASES_COLLECTION, CURRENT_RELEASE_DOC_ID), {
      ...updated,
      id: CURRENT_RELEASE_DOC_ID,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${APP_RELEASES_COLLECTION}/${CURRENT_RELEASE_DOC_ID}`);
    throw err;
  }

  lastCloudFetchMs = Date.now();
  lastCloudFetchError = '';
  recomputeCombinedState({ ...updated, id: CURRENT_RELEASE_DOC_ID }, state.desktopStatus, {
    cloudError: '',
  });
  return updated;
}

export async function getDesktopUpdaterLogs(): Promise<DesktopUpdaterLogsResult | null> {
  const bridge = getDesktopBridge();
  if (!bridge?.isDesktop || !bridge.updater?.getLogs) {
    return null;
  }
  try {
    return await bridge.updater.getLogs();
  } catch {
    return null;
  }
}

export interface AvailableOfflineZipPackage {
  fileName: string;
  version: string;
  buildNumber: string;
  sizeBytes: number;
  sha256: string;
  downloadUrl: string;
  sha256Url?: string | null;
}

export interface RollbackActorContext {
  actorName?: string;
  actorRole?: string;
  branchId?: string;
  reason?: string;
}

export interface RollbackAuthorizationResult {
  ok: boolean;
  error?: string;
}

export const ROLLBACK_CONFIRMATION_PROMPT = 'Do you want to rollback?';

/**
 * Step 1 of Secure Rollback: verifies that the currently logged-in employee
 * provided their non-empty, valid account password via hashed verification.
 * Plaintext password is NEVER persisted or logged.
 */
export function authorizeRollbackPassword<TUser extends { id?: string; isDeleted?: boolean; status?: string }>(
  currentUser: TUser | null | undefined,
  password: string,
  verifyPassword: (user: TUser, pwd: string) => boolean
): RollbackAuthorizationResult {
  if (!currentUser || currentUser.isDeleted || currentUser.status === 'inactive') {
    return {
      ok: false,
      error: 'Active authenticated employee session is required to authorize rollback.',
    };
  }
  const cleanPassword = typeof password === 'string' ? password.trim() : '';
  if (!cleanPassword) {
    return {
      ok: false,
      error: 'Password is required before rolling back. Please enter your account password.',
    };
  }
  if (!verifyPassword(currentUser, cleanPassword)) {
    return {
      ok: false,
      error: 'Incorrect password. Rollback is blocked until your authorized account password is verified.',
    };
  }
  return { ok: true };
}

/**
 * Full 3-step Secure Rollback orchestrator (used by tests & UI contract verification):
 * Step 1: Verify logged-in user's hashed password (blocks empty/wrong password).
 * Step 2: Require explicit confirmation ("Do you want to rollback?" -> YES_ROLLBACK vs CANCEL).
 * Step 3: Execute rollback only when BOTH Step 1 and Step 2 succeed.
 */
export async function executeSecureRollbackFlow<
  TUser extends { id?: string; name?: string; role?: string; branchId?: string; isDeleted?: boolean; status?: string },
  TResult extends { ok: boolean; recovered?: boolean; error?: string },
>(params: {
  currentUser: TUser | null | undefined;
  password: string;
  verifyPassword: (user: TUser, pwd: string) => boolean;
  confirmAction: (prompt: string) => Promise<'YES_ROLLBACK' | 'CANCEL'> | ('YES_ROLLBACK' | 'CANCEL');
  performRollback: (actor: RollbackActorContext) => Promise<TResult>;
}): Promise<{
  ok: boolean;
  stage: 'password_failed' | 'cancelled' | 'completed' | 'rollback_failed';
  error?: string;
  result?: TResult;
}> {
  const authCheck = authorizeRollbackPassword(
    params.currentUser,
    params.password,
    params.verifyPassword
  );
  if (!authCheck.ok) {
    return {
      ok: false,
      stage: 'password_failed',
      error: authCheck.error,
    };
  }

  const decision = await params.confirmAction(ROLLBACK_CONFIRMATION_PROMPT);
  if (decision !== 'YES_ROLLBACK') {
    return {
      ok: false,
      stage: 'cancelled',
      error: 'Rollback cancelled by user.',
    };
  }

  const result = await params.performRollback({
    actorName: params.currentUser?.name,
    actorRole: params.currentUser?.role,
    branchId: params.currentUser?.branchId,
    reason: `${params.currentUser?.name || 'Authorized user'} (${params.currentUser?.role || 'staff'}) confirmed password-verified rollback.`,
  });

  return {
    ok: Boolean(result.ok),
    stage: result.ok ? 'completed' : 'rollback_failed',
    error: result.ok ? undefined : result.error || 'Rollback failed.',
    result,
  };
}

/**
 * Fetches metadata + direct download link for the latest verified Offline ZIP package
 * when online. Gracefully returns null when completely offline (zero throw).
 */
export async function fetchAvailableOfflineZipPackage(): Promise<AvailableOfflineZipPackage | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const resp = await fetch('/api/releases/offline-zip-latest', {
      method: 'GET',
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      ok?: boolean;
      available?: boolean;
      fileName?: string;
      version?: string;
      buildNumber?: string;
      sizeBytes?: number;
      sha256?: string;
      downloadUrl?: string;
      sha256Url?: string | null;
    };
    if (!data?.ok || !data.available || !data.fileName || !data.downloadUrl) {
      return null;
    }
    return {
      fileName: data.fileName,
      version: data.version || '',
      buildNumber: data.buildNumber || '',
      sizeBytes: Number(data.sizeBytes) || 0,
      sha256: data.sha256 || '',
      downloadUrl: data.downloadUrl,
      sha256Url: data.sha256Url || null,
    };
  } catch {
    return null;
  }
}

async function getServerUpdateAuthHeaders(
  actorRole?: string,
  actorContext?: RollbackActorContext
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const roleVal = actorContext?.actorRole || actorRole;
  if (roleVal) {
    headers['x-erp-role'] = roleVal;
  }
  if (actorContext?.actorName) {
    headers['x-erp-actor-name'] = actorContext.actorName;
  }
  if (actorContext?.branchId) {
    headers['x-erp-branch-id'] = actorContext.branchId;
  }
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Offline or no active Firebase token
  }
  return headers;
}

/**
 * Refreshes installed version, build number, backup status, and unified online/offline
 * update history. Works 100% offline in Electron Desktop (IPC) and in Local Server mode.
 */
export async function refreshOfflineUpdateState(): Promise<OfflineUpdaterStateSnapshot | null> {
  const bridge = getDesktopBridge();
  if (bridge?.isDesktop && typeof bridge.updater?.getOfflineState === 'function') {
    const offlineState = await bridge.updater.getOfflineState();
    applyOfflineStateSnapshot(offlineState);
    return offlineState;
  }
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/updates/state', {
        method: 'GET',
        cache: 'no-store',
        headers: await getServerUpdateAuthHeaders(),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { ok?: boolean; state?: OfflineUpdaterStateSnapshot };
        if (data?.ok && data.state) {
          applyOfflineStateSnapshot(data.state);
          return data.state;
        }
      }
    } catch {
      // Static web or offline browser — keep built-in version metadata cleanly
    }
  }
  return null;
}

/**
 * Opens native file picker in Electron Desktop for `.zip` or `.exe` update packages (zero internet).
 */
export async function selectOfflineUpdateFile(
  kind: 'zip' | 'exe'
): Promise<{ ok: boolean; canceled?: boolean; filePath: string; error?: string }> {
  const bridge = getDesktopBridge();
  if (bridge?.isDesktop && typeof bridge.updater?.selectUpdateFile === 'function') {
    return bridge.updater.selectUpdateFile(kind);
  }
  return {
    ok: false,
    canceled: false,
    filePath: '',
    error: 'Use the file picker button to choose an update package from your computer.',
  };
}

export function clearOfflineValidation(kind?: 'zip' | 'exe') {
  if (kind === 'zip') {
    setState({ offlineZipValidation: null, offlineProgress: { ...IDLE_OFFLINE_PROGRESS } });
  } else if (kind === 'exe') {
    setState({ offlineExeValidation: null, offlineProgress: { ...IDLE_OFFLINE_PROGRESS } });
  } else {
    setState({
      offlineZipValidation: null,
      offlineExeValidation: null,
      offlineProgress: { ...IDLE_OFFLINE_PROGRESS },
    });
  }
}

/**
 * Validates an Offline ZIP Update Package without any internet or Firebase connection.
 */
export async function validateOfflineZipUpdate(
  fileOrPath: string | File,
  adminRole?: string
): Promise<OfflineZipValidationResult> {
  setState({
    offlineProgress: {
      method: 'offline-zip',
      stage: 'validating',
      percent: 25,
      message: 'Validating Offline ZIP package structure, manifest, and SHA-256 hashes...',
    },
  });

  const bridge = getDesktopBridge();
  if (typeof fileOrPath === 'string' && bridge?.isDesktop && typeof bridge.updater?.validateOfflineZip === 'function') {
    const result = await bridge.updater.validateOfflineZip(fileOrPath);
    setState({
      offlineZipValidation: result,
      offlineProgress: {
        method: 'offline-zip',
        stage: result.ok ? 'idle' : 'error',
        percent: result.ok ? 100 : 0,
        message: result.ok
          ? `Verified v${result.manifest?.version} (Build ${result.manifest?.buildNumber}) — ready for safe offline installation.`
          : result.error || 'Offline ZIP validation failed.',
      },
    });
    return result;
  }

  if (typeof File !== 'undefined' && fileOrPath instanceof File) {
    try {
      const buf = await fileOrPath.arrayBuffer();
      const headers = await getServerUpdateAuthHeaders(adminRole);
      headers['Content-Type'] = 'application/octet-stream';
      headers['x-file-name'] = fileOrPath.name;
      const resp = await fetch('/api/updates/validate-zip', {
        method: 'POST',
        headers,
        body: buf,
      });
      const result = (await resp.json()) as OfflineZipValidationResult;
      setState({
        offlineZipValidation: result,
        offlineProgress: {
          method: 'offline-zip',
          stage: result.ok ? 'idle' : 'error',
          percent: result.ok ? 100 : 0,
          message: result.ok
            ? `Verified v${result.manifest?.version} (Build ${result.manifest?.buildNumber}) — ready to install.`
            : result.error || 'Offline ZIP validation failed.',
        },
      });
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach local server for ZIP validation.';
      const failResult: OfflineZipValidationResult = {
        ok: false,
        error: msg,
        filePath: fileOrPath.name,
        fileName: fileOrPath.name,
        sizeBytes: fileOrPath.size,
        packageSha256: '',
        checks: [{ key: 'server', label: 'ZIP Package Validation', passed: false, detail: msg }],
        warnings: [],
      };
      setState({
        offlineZipValidation: failResult,
        offlineProgress: { method: 'offline-zip', stage: 'error', percent: 0, message: msg },
      });
      return failResult;
    }
  }

  const fallbackError: OfflineZipValidationResult = {
    ok: false,
    error: 'Please select a valid .zip update package.',
    filePath: typeof fileOrPath === 'string' ? fileOrPath : '',
    fileName: typeof fileOrPath === 'string' ? fileOrPath : '',
    sizeBytes: 0,
    packageSha256: '',
    checks: [],
    warnings: [],
  };
  setState({ offlineZipValidation: fallbackError });
  return fallbackError;
}

/**
 * Installs a verified Offline ZIP Update Package with automatic pre-update backup
 * and automatic rollback on failure. Zero internet or Firebase required.
 */
export async function installOfflineZipUpdate(
  fileOrPath: string | File,
  adminRole?: string
): Promise<{
  ok: boolean;
  rolledBack?: boolean;
  version?: string;
  buildNumber?: string;
  backupPath?: string;
  restartRequired?: boolean;
  error?: string;
}> {
  if (offlineInstallInFlight) {
    return { ok: false, error: 'An offline update installation is already in progress.' };
  }
  offlineInstallInFlight = true;
  try {
    setState({
      offlineProgress: {
        method: 'offline-zip',
        stage: 'backing-up',
        percent: 20,
        message: 'Creating safety backup and preparing Offline ZIP installation...',
      },
    });

    const bridge = getDesktopBridge();
    if (typeof fileOrPath === 'string' && bridge?.isDesktop && typeof bridge.updater?.installOfflineZip === 'function') {
      const res = await bridge.updater.installOfflineZip(fileOrPath);
      if (res.state) {
        applyOfflineStateSnapshot(res.state);
      }
      if (res.validation) {
        setState({ offlineZipValidation: res.validation });
      }
      setState({
        verificationStatus: res.ok ? 'verified-sha256' : 'failed',
        offlineProgress: {
          method: 'offline-zip',
          stage: res.ok ? 'completed' : 'error',
          percent: res.ok ? 100 : 0,
          message: res.ok
            ? `Installed v${res.version} (Build ${res.buildNumber}) safely. Click Restart Application to load the update.`
            : res.rolledBack
              ? `Update failed and automatically rolled back to v${state.currentVersion}. All business data is safe.`
              : res.error || 'Offline ZIP installation failed.',
        },
      });
      return res;
    }

    if (typeof File !== 'undefined' && fileOrPath instanceof File) {
      try {
        const buf = await fileOrPath.arrayBuffer();
        const headers = await getServerUpdateAuthHeaders(adminRole);
        headers['Content-Type'] = 'application/octet-stream';
        headers['x-file-name'] = fileOrPath.name;
        const resp = await fetch('/api/updates/install-zip', {
          method: 'POST',
          headers,
          body: buf,
        });
        const res = (await resp.json()) as {
          ok: boolean;
          rolledBack?: boolean;
          version?: string;
          buildNumber?: string;
          backupPath?: string;
          restartRequired?: boolean;
          error?: string;
          validation?: OfflineZipValidationResult;
          state?: OfflineUpdaterStateSnapshot;
        };
        if (res.state) {
          applyOfflineStateSnapshot(res.state);
        }
        if (res.validation) {
          setState({ offlineZipValidation: res.validation });
        }
        setState({
          verificationStatus: res.ok ? 'verified-sha256' : 'failed',
          offlineProgress: {
            method: 'offline-zip',
            stage: res.ok ? 'completed' : 'error',
            percent: res.ok ? 100 : 0,
            message: res.ok
              ? `Installed v${res.version} (Build ${res.buildNumber}) safely. Restart application to load the new build.`
              : res.error || 'Offline ZIP installation failed.',
          },
        });
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Offline ZIP installation failed.';
        setState({
          verificationStatus: 'failed',
          offlineProgress: { method: 'offline-zip', stage: 'error', percent: 0, message: msg },
        });
        return { ok: false, error: msg };
      }
    }

    return { ok: false, error: 'Please select a valid .zip update package.' };
  } finally {
    offlineInstallInFlight = false;
  }
}

/**
 * Validates a local Windows `.exe` installer completely offline (zero internet).
 */
export async function validateOfflineExeUpdate(filePath: string): Promise<OfflineExeValidationResult> {
  const bridge = getDesktopBridge();
  if (!bridge?.isDesktop || typeof bridge.updater?.validateOfflineExe !== 'function') {
    const webRes: OfflineExeValidationResult = {
      ok: false,
      error:
        'Offline .EXE installation runs inside the installed Billing App Windows Desktop App. Copy the .exe installer to your Windows PC and open Admin Settings -> Software Updates.',
      filePath,
      fileName: filePath,
      sizeBytes: 0,
      sha256: '',
      sha512: '',
      detectedVersion: '',
      detectedBuildNumber: '',
      existingInstallPath: '',
      userDataPath: '',
      appDataPreserved: true,
      companionYmlFound: false,
      companionChecksumVerified: null,
      checks: [],
      warnings: [],
    };
    setState({ offlineExeValidation: webRes });
    return webRes;
  }

  setState({
    offlineProgress: {
      method: 'offline-exe',
      stage: 'validating',
      percent: 30,
      message: 'Verifying Windows .exe header, file size, checksums, and installation path...',
    },
  });

  const result = await bridge.updater.validateOfflineExe(filePath);
  setState({
    offlineExeValidation: result,
    offlineProgress: {
      method: 'offline-exe',
      stage: result.ok ? 'idle' : 'error',
      percent: result.ok ? 100 : 0,
      message: result.ok
        ? `Verified Windows installer (${result.fileName}) — existing ERP database & settings will be preserved.`
        : result.error || 'Offline EXE validation failed.',
    },
  });
  return result;
}

/**
 * Creates a pre-update backup and safely launches the verified Offline `.exe` installer.
 */
export async function installOfflineExeUpdate(filePath: string): Promise<{
  ok: boolean;
  launched?: boolean;
  backupPath?: string;
  error?: string;
}> {
  const bridge = getDesktopBridge();
  if (!bridge?.isDesktop || typeof bridge.updater?.installOfflineExe !== 'function') {
    return {
      ok: false,
      launched: false,
      error: 'Offline .EXE installer launch requires the Billing App Windows Desktop App.',
    };
  }

  setState({
    offlineProgress: {
      method: 'offline-exe',
      stage: 'backing-up',
      percent: 40,
      message: 'Creating pre-update backup and launching verified Windows installer...',
    },
  });

  const res = await bridge.updater.installOfflineExe(filePath);
  if (res.state) {
    applyOfflineStateSnapshot(res.state);
  }
  if (res.validation) {
    setState({ offlineExeValidation: res.validation });
  }
  setState({
    offlineProgress: {
      method: 'offline-exe',
      stage: res.ok ? 'completed' : 'error',
      percent: res.ok ? 100 : 0,
      message: res.ok
        ? 'Offline EXE installer started safely. Complete the setup wizard — your version updates automatically upon restart.'
        : res.error || 'Failed to launch Offline EXE installer.',
    },
  });
  return res;
}

/**
 * Rolls back to the most recent verified pre-update backup without touching any ERP business data.
 * Creates a pre-rollback safety backup first and automatically recovers if anything fails.
 */
export async function rollbackLastOfflineUpdate(
  actorRole?: string,
  actorContext?: RollbackActorContext
): Promise<{
  ok: boolean;
  recovered?: boolean;
  preRollbackBackupPath?: string;
  restoredVersion?: string;
  restoredBuildNumber?: string;
  error?: string;
}> {
  const bridge = getDesktopBridge();
  const safeActor: RollbackActorContext = {
    actorName: actorContext?.actorName,
    actorRole: actorContext?.actorRole || actorRole,
    branchId: actorContext?.branchId,
    reason: actorContext?.reason,
  };
  if (bridge?.isDesktop && typeof bridge.updater?.rollbackLastUpdate === 'function') {
    const res = await bridge.updater.rollbackLastUpdate(safeActor);
    if (res.state) {
      applyOfflineStateSnapshot(res.state);
    }
    setState({
      offlineProgress: {
        method: 'offline-zip',
        stage: res.ok ? 'completed' : 'error',
        percent: res.ok ? 100 : 0,
        message: res.ok
          ? `Rolled back safely to v${res.restoredVersion} (Build ${res.restoredBuildNumber}). Restart application to apply.`
          : res.error || 'Rollback failed.',
      },
    });
    return res;
  }

  try {
    const headers = await getServerUpdateAuthHeaders(actorRole, safeActor);
    headers['Content-Type'] = 'application/json';
    const resp = await fetch('/api/updates/rollback', {
      method: 'POST',
      headers,
      body: JSON.stringify(safeActor),
    });
    const res = (await resp.json()) as {
      ok: boolean;
      recovered?: boolean;
      preRollbackBackupPath?: string;
      restoredVersion?: string;
      restoredBuildNumber?: string;
      error?: string;
      state?: OfflineUpdaterStateSnapshot;
    };
    if (res.state) {
      applyOfflineStateSnapshot(res.state);
    }
    setState({
      offlineProgress: {
        method: 'offline-zip',
        stage: res.ok ? 'completed' : 'error',
        percent: res.ok ? 100 : 0,
        message: res.ok
          ? `Rolled back safely to v${res.restoredVersion} (Build ${res.restoredBuildNumber}). Restart application to apply.`
          : res.error || 'Rollback failed.',
      },
    });
    return res;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Rollback request failed.',
    };
  }
}

/**
 * Safely restarts Billing App after an offline or rollback update.
 * Refuses to interrupt active POS billing unless `force: true` is passed.
 */
export async function restartApplication(options?: {
  force?: boolean;
}): Promise<{ ok: boolean; blockedByActiveBilling?: boolean; error?: string }> {
  if (!options?.force && isActiveBillingInProgress()) {
    const msg =
      'Active POS billing or unsaved transaction detected. Complete or save your current entry before restarting Billing App.';
    setState({ infoMessage: msg });
    return { ok: false, blockedByActiveBilling: true, error: msg };
  }
  const bridge = getDesktopBridge();
  if (bridge?.isDesktop && typeof bridge.updater?.restartApp === 'function') {
    return bridge.updater.restartApp();
  }
  if (typeof window !== 'undefined' && window.location) {
    window.location.reload();
  }
  return { ok: true };
}

export function isAndroidNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    const plat = cap.getPlatform?.();
    if (!plat || plat === 'android') return true;
  }
  return false;
}

/**
 * Safely clears browser HTTP asset caches / service worker caches without touching
 * IndexedDB, localStorage, Firestore offline cache, or user authentication, then reloads.
 */
export async function triggerWebCacheRefreshAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // ignore SW update error
          }
          try {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          } catch {
            // ignore skipWaiting error
          }
        })
      );
    }
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // non-fatal cache cleanup error
  }
  try {
    window.location.reload();
  } catch {
    // ignore in non-browser test envs
  }
}

export interface OneClickDirectUpdateResult {
  ok: boolean;
  action:
    | 'restarted'
    | 'downloaded-and-restarting'
    | 'web-reloading'
    | 'android-apk-download'
    | 'installer-opened'
    | 'up-to-date'
    | 'blocked-billing'
    | 'error';
  version?: string;
  blockedByActiveBilling?: boolean;
  message?: string;
  error?: string;
}

/**
 * 1-Click Direct Update & Auto-Restart controller:
 *  - Windows Desktop (Electron): auto-backup + download + SHA verification + silent ZIP install + auto-relaunch.
 *  - Web (Cloudflare/PWA): clears HTTP asset cache / SW & reloads into the new release immediately.
 *  - Android Native APK: starts verified HTTPS APK download (Android OS prompts single "Update/Install" tap).
 */
export async function performOneClickDirectUpdate(options?: {
  forceCheck?: boolean;
  forceRestart?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<OneClickDirectUpdateResult> {
  wireElectronUpdaterEvents();

  if (!options?.forceRestart && isActiveBillingInProgress()) {
    const msg =
      'Active POS billing or unsaved transaction detected. Complete or save your current entry before updating & restarting Billing App.';
    setState({ infoMessage: msg });
    return { ok: false, action: 'blocked-billing', blockedByActiveBilling: true, error: msg };
  }

  if (options?.forceCheck || !state.lastCheckedAt || state.phase === 'idle' || state.phase === 'error') {
    await checkForAppUpdates({
      force: Boolean(options?.forceCheck),
      silent: false,
      fetchImpl: options?.fetchImpl,
    });
  }

  const summary = resolveUpdateVersionSummary(state);

  // If update is already downloaded/extracted and waiting for restart, apply & restart immediately
  if (state.restartRequired || state.phase === 'downloaded') {
    const installRes = await installAppUpdateAndRestart({ force: options?.forceRestart });
    if (installRes.ok) {
      return {
        ok: true,
        action: 'restarted',
        version: summary.latestAvailableVersion,
        message: `Restarting Billing App into v${summary.latestAvailableVersion}...`,
      };
    }
    return {
      ok: false,
      action: installRes.blockedByActiveBilling ? 'blocked-billing' : 'error',
      blockedByActiveBilling: installRes.blockedByActiveBilling,
      error: installRes.error || state.errorMessage || 'Unable to restart application.',
    };
  }

  if (!summary.hasNewerVersion || !summary.newerAvailableVersion) {
    return {
      ok: true,
      action: 'up-to-date',
      version: summary.installedVersion,
      message: `You are already on the latest version (v${summary.installedVersion}).`,
    };
  }

  const targetVer = summary.newerAvailableVersion;
  const bridge = getDesktopBridge();

  // 1. Windows Desktop (Electron): download -> verify -> backup -> install -> auto-relaunch
  if (bridge?.isDesktop && bridge.updater) {
    const hasVerifiedOnlineZip = Boolean(
      typeof bridge.updater.downloadOnlineZip === 'function' &&
        state.hostedOnlineZip &&
        state.hostedOnlineZip.downloadUrl &&
        /^[a-f0-9]{64}$/i.test(String(state.hostedOnlineZip.sha256 || '').trim()) &&
        compareSemver(state.hostedOnlineZip.version, state.currentVersion) > 0
    );

    if (hasVerifiedOnlineZip) {
      const zipRes = await downloadAndInstallOnlineZipUpdate();
      if (!zipRes.ok) {
        return {
          ok: false,
          action: 'error',
          error: zipRes.error || state.errorMessage || 'Online ZIP update failed.',
        };
      }
      const restartRes = await installAppUpdateAndRestart({ force: options?.forceRestart });
      if (!restartRes.ok) {
        return {
          ok: false,
          action: restartRes.blockedByActiveBilling ? 'blocked-billing' : 'error',
          blockedByActiveBilling: restartRes.blockedByActiveBilling,
          version: zipRes.version || targetVer,
          error: restartRes.error || state.errorMessage,
        };
      }
      return {
        ok: true,
        action: 'downloaded-and-restarting',
        version: zipRes.version || targetVer,
        message: `Updated to v${zipRes.version || targetVer} and restarting now...`,
      };
    }

    const dlRes = await downloadAppUpdate();
    if (!dlRes.ok) {
      return {
        ok: false,
        action: 'error',
        error: dlRes.error || state.errorMessage || 'Update download failed.',
      };
    }

    if (state.isPackagedDesktop) {
      // Wait briefly if electron-updater finishes SHA-512 verification right after download resolves
      const waitDeadline = Date.now() + 3000;
      const readPhase = () => (state as UnifiedUpdaterSnapshot).phase;
      while (readPhase() === 'downloading' && Date.now() < waitDeadline) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (readPhase() === 'downloaded' || (state as UnifiedUpdaterSnapshot).restartRequired) {
        const restartRes = await installAppUpdateAndRestart({ force: options?.forceRestart });
        if (!restartRes.ok) {
          return {
            ok: false,
            action: restartRes.blockedByActiveBilling ? 'blocked-billing' : 'error',
            blockedByActiveBilling: restartRes.blockedByActiveBilling,
            version: targetVer,
            error: restartRes.error || state.errorMessage,
          };
        }
        return {
          ok: true,
          action: 'downloaded-and-restarting',
          version: targetVer,
          message: `Verified v${targetVer} and restarting to install...`,
        };
      }
    }

    return {
      ok: true,
      action: 'installer-opened',
      version: targetVer,
      message: state.infoMessage || `Started verified update v${targetVer}.`,
    };
  }

  // 2. Android Native APK: trigger verified HTTPS APK download for OS package update prompt
  if (isAndroidNativeRuntime()) {
    const rawApkUrl =
      state.hostedAndroidApk?.downloadUrl ||
      `${DEFAULT_UPDATE_FEED_URL}/BILLING-APP-v${targetVer}.apk`;
    const urlCheck = validateSecureUpdateUrl(rawApkUrl);
    if (!urlCheck.ok) {
      setState({ phase: 'error', errorMessage: urlCheck.error, diagnosticCode: 'INVALID_URL' });
      return { ok: false, action: 'error', error: urlCheck.error };
    }
    if (typeof document !== 'undefined') {
      const anchor = document.createElement('a');
      anchor.href = urlCheck.url;
      anchor.rel = 'noopener noreferrer';
      anchor.download = state.hostedAndroidApk?.fileName || `BILLING-APP-v${targetVer}.apk`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
    const msg = `Downloading Android APK v${targetVer} — tap Install / Update when Android prompts.`;
    setState({ infoMessage: msg });
    return {
      ok: true,
      action: 'android-apk-download',
      version: targetVer,
      message: msg,
    };
  }

  // 3. Web Browser (Cloudflare / PWA): clear HTTP asset caches & reload cleanly into new version
  const webMsg = `Applying web update v${targetVer} & reloading...`;
  setState({ infoMessage: webMsg });
  await triggerWebCacheRefreshAndReload();
  return {
    ok: true,
    action: 'web-reloading',
    version: targetVer,
    message: webMsg,
  };
}

export interface UpdateVersionSummary {
  installedVersion: string;
  latestAvailableVersion: string;
  newerAvailableVersion: string;
  hasNewerVersion: boolean;
  isCloudReleaseNewer: boolean;
  isCloudReleaseSame: boolean;
  isCloudReleaseStaleOlder: boolean;
  isCloudRolloutPaused: boolean;
}

/**
 * Single consistent version resolver for Software Update Center (Section 27) and Update Banner.
 * Guarantees an older/stale cloud release (e.g., v1.0.2 in Firestore) NEVER shows as
 * "Latest Available Version" or "Active/Paused" when a newer version (e.g., v1.0.5) is installed.
 */
export function resolveUpdateVersionSummary(
  snap: Pick<UnifiedUpdaterSnapshot, 'currentVersion' | 'availableVersion' | 'hasNewerVersion' | 'latestRelease' | 'desktopStatus'>
): UpdateVersionSummary {
  const installedVersion = normalizeSemver(snap.currentVersion || APP_VERSION) || APP_VERSION;
  const cloudRel = snap.latestRelease;
  const cloudVer = cloudRel && isValidSemver(cloudRel.version) ? normalizeSemver(cloudRel.version) : '';
  const cloudCmp = cloudVer ? compareSemver(cloudVer, installedVersion) : 0;

  const isCloudReleaseNewer = Boolean(cloudVer && cloudCmp > 0);
  const isCloudReleaseSame = Boolean(cloudVer && cloudCmp === 0);
  const isCloudReleaseStaleOlder = Boolean(cloudVer && cloudCmp < 0);
  const isCloudRolloutPaused = Boolean(isCloudReleaseNewer && cloudRel?.status === 'paused');

  const desktopVerRaw = snap.desktopStatus?.availableVersion || '';
  const desktopVer = isValidSemver(desktopVerRaw) ? normalizeSemver(desktopVerRaw) : '';
  const desktopIsNewer = Boolean(desktopVer && compareSemver(desktopVer, installedVersion) > 0);

  const snapAvailRaw = snap.availableVersion || '';
  const snapAvail = isValidSemver(snapAvailRaw) ? normalizeSemver(snapAvailRaw) : '';
  const snapAvailIsNewer = Boolean(snapAvail && compareSemver(snapAvail, installedVersion) > 0);

  const activeCloudIsNewer = Boolean(isCloudReleaseNewer && cloudRel?.status === 'active');

  let newerAvailableVersion = '';
  if (snapAvailIsNewer) {
    newerAvailableVersion = snapAvail;
  } else if (desktopIsNewer) {
    newerAvailableVersion = desktopVer;
  } else if (activeCloudIsNewer) {
    newerAvailableVersion = cloudVer;
  }

  const hasNewerVersion = Boolean(newerAvailableVersion);
  const latestAvailableVersion = hasNewerVersion ? newerAvailableVersion : installedVersion;

  return {
    installedVersion,
    latestAvailableVersion,
    newerAvailableVersion,
    hasNewerVersion,
    isCloudReleaseNewer,
    isCloudReleaseSame,
    isCloudReleaseStaleOlder,
    isCloudRolloutPaused,
  };
}

export function __resetAppUpdateServiceForTests() {
  if (onlineListenerCleanup) {
    onlineListenerCleanup();
    onlineListenerCleanup = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  state = getInitialSnapshot();
  lastCloudFetchMs = 0;
  lastCloudFetchError = '';
  ipcWired = false;
  downloadInFlight = false;
  installInFlight = false;
  offlineInstallInFlight = false;
  activeBillingGuard = null;
  listeners.clear();
}

/**
 * React hook subscribed to the unified Desktop + Cloud Auto-Update controller.
 */
export function useDesktopUpdater(): UnifiedUpdaterSnapshot {
  const [snap, setSnap] = useState<UnifiedUpdaterSnapshot>(() => {
    wireElectronUpdaterEvents();
    return state;
  });

  useEffect(() => {
    wireElectronUpdaterEvents();
    const onChange = () => setSnap(state);
    listeners.add(onChange);
    setSnap(state);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  return snap;
}
