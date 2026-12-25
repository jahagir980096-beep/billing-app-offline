/**
 * Billing App — 100% Offline Runtime Shim (replaces Firebase/Firestore cloud client)
 *
 * Zero network calls, zero Firebase SDK initialization, zero cloud auth redirects.
 * Preserves all exported TypeScript symbols so every module compiles and operates
 * seamlessly against the local IndexedDB & local backup/restore engine.
 */
import type { User, Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

export const resolvedFirebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: 'billing-app-offline',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

export const db = {} as Firestore;
export const auth = {
  currentUser: null as User | null,
} as unknown as Auth;

export const authPersistenceReady: Promise<void> = Promise.resolve();

export function onFirestoreBackendOffline(_listener: (detail: string) => void): () => void {
  return () => {};
}

export async function setFirestoreNetworkEnabled(_enabled: boolean): Promise<void> {
  // No-op in 100% offline mode
}

export const googleProvider = {
  setCustomParameters: (_params: Record<string, string>) => {},
};

export function getDriveAccessToken(): string | null {
  return null;
}

export function setDriveAccessToken(_token: string | null, _expiresInSeconds = 3300): void {}

export function clearDriveAccessToken(): void {}

export function isPopupBlockedError(err: unknown): boolean {
  const text = String((err as any)?.code || (err as any)?.message || err || '').toLowerCase();
  return (
    text.includes('auth/popup-blocked') ||
    text.includes('popup-blocked') ||
    text.includes('popup_blocked') ||
    text.includes('auth/cancelled-popup-request')
  );
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function hasPendingDriveConnectRedirect(): boolean {
  return false;
}

export function clearPendingDriveConnectRedirect(): void {}

export type DriveOAuthUnavailableCode =
  | 'oauth_403_access_denied'
  | 'iframe_blocked'
  | 'drive_api_403'
  | 'redirect_cancelled'
  | 'auth_error'
  | null;

export interface DriveOAuthAvailability {
  unavailable: boolean;
  code: DriveOAuthUnavailableCode;
  message: string | null;
}

export function getDriveOAuthAvailability(): DriveOAuthAvailability {
  return {
    unavailable: true,
    code: 'auth_error',
    message: 'Offline Mode: Use Local JSON / ZIP / Excel / Folder Backup & Restore.',
  };
}

export function setDriveOAuthUnavailable(
  _code: Exclude<DriveOAuthUnavailableCode, null>,
  _message: string
): void {}

export function clearDriveOAuthUnavailable(): void {}

export function getLastRedirectAuthNotice(): string | null {
  return null;
}

export function clearLastRedirectAuthNotice(): void {}

export function isOAuthVerificationBlockedError(_err: unknown): boolean {
  return false;
}

export function resolveFirebaseRedirectResult(): Promise<User | null> {
  return Promise.resolve(null);
}

export const redirectResultReady: Promise<User | null> = Promise.resolve(null);

export function getLastCloudAuthError(): string | null {
  return null;
}

export function resetCloudAuthRetryState(): void {}

export async function waitForAuthReady(_timeoutMs = 3500): Promise<User | null> {
  return null;
}

export async function ensureCloudSession(_forceRetry = false): Promise<User | null> {
  return null;
}

export async function signInWithEmailAndPasswordFallback(_email: string, _password: string): Promise<User> {
  throw new Error('Billing App runs 100% offline. Cloud sign-in is disabled.');
}

export async function signInWithGooglePopup(_forceAccountPicker = false): Promise<User> {
  throw new Error('Billing App runs 100% offline. Google Cloud sign-in is disabled.');
}

export async function signInWithGoogleRedirect(_forceAccountPicker = false): Promise<User> {
  throw new Error('Billing App runs 100% offline. Google Cloud sign-in is disabled.');
}

export async function connectGoogleDriveWithOAuth(): Promise<{
  user: User;
  accessToken: string | null;
  redirectStarted?: boolean;
}> {
  throw new Error('Billing App runs 100% offline. Use Local Backup & Restore instead.');
}

export async function signOutFirebase(): Promise<void> {}

export function onFirebaseAuthChange(_callback: (user: User | null) => void): () => void {
  return () => {};
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export type CloudLoadErrorCategory =
  | 'quota_exceeded'
  | 'permission_denied'
  | 'auth_required'
  | 'missing_branch'
  | 'offline_network'
  | 'unknown';

export interface CloudLoadDiagnostic {
  category: CloudLoadErrorCategory;
  title: string;
  message: string;
  detail: string;
  collection?: string;
  timestamp: string;
  upgradeUrl?: string;
  canRetry: boolean;
  canManualRestore: boolean;
  requiresAuth?: boolean;
}

export function getFirestoreQuotaUpgradeUrl(): string {
  return '';
}

export function isAutomatedTestRuntime(): boolean {
  try {
    const g = globalThis as Record<string, any>;
    if (g.__vitest_worker__ || g.__vitest_environment__) return true;
    const proc = g.process;
    if (proc?.env && (proc.env.VITEST || proc.env.VITEST_WORKER_ID || proc.env.NODE_ENV === 'test')) {
      return true;
    }
    const metaEnv = (import.meta as any)?.env;
    if (metaEnv && (metaEnv.VITEST || metaEnv.MODE === 'test')) return true;
  } catch {
    // Ignore runtime inspection errors
  }
  return false;
}

export function getFirestoreQuotaPacificDayKey(timestampMs: number = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toISOString().slice(0, 10);
  }
}

export function getFirestoreQuotaCooldownUntil(): number {
  return 0;
}

export function isFirestoreQuotaCircuitOpen(): boolean {
  return false;
}

export function tripFirestoreQuotaCircuit(_reason?: string, _cooldownMs?: number): void {}

export function clearFirestoreQuotaCircuit(): void {}

export function onQuotaCircuitChange(_listener: (open: boolean) => void): () => void {
  return () => {};
}

export function classifyFirestoreFailure(
  err: unknown,
  context?: { collection?: string; isOnline?: boolean; hasAuthUser?: boolean }
): CloudLoadDiagnostic {
  const detail = String((err as any)?.message || err || 'Offline mode active');
  return {
    category: 'offline_network',
    title: 'Offline Mode Active',
    message: 'Billing App operates 100% offline using local IndexedDB storage.',
    detail,
    collection: context?.collection,
    timestamp: new Date().toISOString(),
    canRetry: false,
    canManualRestore: true,
    requiresAuth: false,
  };
}

export function handleFirestoreError(
  _error: unknown,
  _operationType: OperationType,
  _path: string | null
): never {
  throw new Error('Offline mode: cloud Firestore operations are disabled.');
}

export async function verifyCloudConnection(): Promise<{
  connected: boolean;
  authenticated: boolean;
  email: string | null;
  error?: string;
  diagnostic?: CloudLoadDiagnostic;
}> {
  return {
    connected: false,
    authenticated: false,
    email: null,
    error: 'Offline Mode: All data is saved locally on this device.',
  };
}

export async function testConnection(): Promise<void> {}
