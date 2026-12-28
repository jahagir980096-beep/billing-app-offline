/**
 * MY SHOP ERP — Application Version & Secure Online / Offline Update Configuration
 *
 * Single source of truth for the running ERP application version, build number,
 * release metadata, and shared types used by Electron Desktop, Local Server,
 * Update Center UI, and About Software view.
 */

import packageJson from '../../package.json';
import versionMeta from '../../version-meta.json';

export const APP_VERSION: string = String(
  (versionMeta as { displayVersion?: string }).displayVersion || packageJson.version || '1.1.0.0'
).trim();
export const APP_BUILD_NUMBER: string = String(
  versionMeta.buildNumber || `${APP_VERSION.replace(/\./g, '')}`
).trim();
export const APP_RELEASE_DATE: string = String(versionMeta.releaseDate || '').trim();
export const APP_RELEASE_NOTES: string = String(versionMeta.releaseNotes || '').trim();
export const APP_ID = 'com.billingapp.offline';
export const APP_DISPLAY_NAME = 'Billing App';
export const DEFAULT_UPDATE_CHANNEL: string = String(versionMeta.channel || 'stable').trim();

/**
 * Default GitHub Releases update feed for Billing App.
 */
export const DEFAULT_UPDATE_FEED_URL = 'https://github.com/jahagir980096-beep/billing-app-offline/releases/latest/download';

export const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:\.\d+)?$/;

export type UpdateInstallMethod = 'online' | 'offline-zip' | 'offline-exe';

export type OfflineBackupStatus = 'ready' | 'none' | 'restored' | 'failed';

export interface OfflineValidationCheck {
  key: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface OfflineZipManifestSummary {
  format: string;
  appId: string;
  appName: string;
  version: string;
  buildNumber: string;
  releaseDate: string;
  releaseNotes: string;
  fileCount: number;
  totalUncompressedBytes: number;
}

export interface OfflineZipValidationResult {
  ok: boolean;
  error?: string;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  packageSha256: string;
  manifest?: OfflineZipManifestSummary;
  checks: OfflineValidationCheck[];
  warnings: string[];
  isUpgrade?: boolean;
}

export interface OfflineExeValidationResult {
  ok: boolean;
  error?: string;
  filePath: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  sha512: string;
  detectedVersion: string;
  detectedBuildNumber: string;
  existingInstallPath: string;
  userDataPath: string;
  appDataPreserved: boolean;
  companionYmlFound: boolean;
  companionChecksumVerified: boolean | null;
  checks: OfflineValidationCheck[];
  warnings: string[];
}

export interface OfflineInstallProgress {
  method: UpdateInstallMethod;
  stage:
    | 'idle'
    | 'validating'
    | 'backing-up'
    | 'extracting'
    | 'verifying'
    | 'installing'
    | 'launching'
    | 'rolling-back'
    | 'completed'
    | 'error';
  percent: number;
  message: string;
}

export interface OfflineUpdateHistoryEntry {
  id: string;
  timestamp: string;
  method: UpdateInstallMethod;
  fromVersion: string;
  fromBuildNumber: string;
  toVersion: string;
  toBuildNumber: string;
  status: 'installed' | 'rolled-back' | 'failed' | 'pending-installer';
  fileName: string;
  backupPath: string;
  message: string;
  rolledBack: boolean;
}

export interface OfflineUpdaterStateSnapshot {
  installedVersion: string;
  buildNumber: string;
  releaseDate: string;
  releaseNotes: string;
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
  history: OfflineUpdateHistoryEntry[];
}

const PRIVATE_OR_LOOPBACK_HOST_PATTERNS: RegExp[] = [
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

/**
 * Validates that an update feed or installer download URL is strictly HTTPS
 * and does not target loopback, link-local, metadata, or private network hosts.
 */
export function validateSecureUpdateUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Update URL is required.' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Update URL exceeds maximum allowed length.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Update URL is not a valid URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only secure HTTPS update URLs are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials in update URLs are blocked.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !hostname.includes('.')) {
    return { ok: false, error: 'Update URL must use a valid public domain name.' };
  }
  for (const pattern of PRIVATE_OR_LOOPBACK_HOST_PATTERNS) {
    if (pattern.test(hostname)) {
      return { ok: false, error: 'Private, loopback, or metadata hosts are blocked for security.' };
    }
  }
  return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
}

export function isValidSemver(version: string): boolean {
  return SEMVER_REGEX.test(String(version || '').trim().replace(/^v/i, ''));
}

export function normalizeSemver(version: string): string {
  return String(version || '').trim().replace(/^v/i, '');
}

/**
 * Compares two semantic version strings (major.minor.patch).
 * Returns:
 *   1 if a > b
 *   0 if a === b
 *  -1 if a < b
 */
export function compareSemver(a: string, b: string): number {
  const partsA = normalizeSemver(a).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = normalizeSemver(b).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(3, partsA.length, partsB.length);
  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Converts a semantic version string (e.g. "1.0.2") into a Firestore-safe document ID
 * (e.g. "v1_0_2") that strictly satisfies firestore.rules `isValidId` (`^[a-zA-Z0-9_-]+$`).
 */
export function formatReleaseDocId(version: string): string {
  const clean = normalizeSemver(version);
  return `v${clean.replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
}
