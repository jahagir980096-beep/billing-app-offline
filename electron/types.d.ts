/**
 * Ambient TypeScript definitions for the MY ERP SHOP Electron Desktop preload bridge.
 */
import type {
  OfflineExeValidationResult,
  OfflineInstallProgress,
  OfflineUpdaterStateSnapshot,
  OfflineZipValidationResult,
} from '../src/config/appVersion';

export type DesktopUpdaterState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'error';

export interface DesktopUpdaterStatus {
  state: DesktopUpdaterState;
  currentVersion: string;
  availableVersion: string;
  releaseDate: string;
  releaseNotes: string;
  feedUrl: string;
  progressPercent: number;
  bytesPerSecond: number;
  transferredBytes: number;
  totalBytes: number;
  lastCheckedAt: string;
  downloadedFile: string;
  verifiedSha512: string;
  sha512Verified?: boolean;
  sha256Verified?: boolean;
  signatureVerified: boolean;
  integrityMode?: 'sha512-unsigned' | 'signed-sha512';
  updatePackageKind?: 'exe' | 'zip';
  isPackaged: boolean;
  updaterReady: boolean;
  errorMessage: string;
  lastDiagnosticCode?: string;
  lastDiagnosticMessage?: string;
  logFilePath?: string;
}

export interface DesktopUpdaterLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface DesktopUpdaterLogsResult {
  logFilePath: string;
  entries: DesktopUpdaterLogEntry[];
}

export interface DesktopUpdaterActionResult {
  ok: boolean;
  error?: string;
  devMode?: boolean;
  offline?: boolean;
  diagnosticCode?: string;
  message?: string;
  status?: DesktopUpdaterStatus;
}

export interface DesktopUpdaterApi {
  getStatus: () => Promise<DesktopUpdaterStatus | null>;
  getLogs?: () => Promise<DesktopUpdaterLogsResult>;
  checkForUpdates: (options?: {
    feedUrl?: string;
    expectedSha512?: string;
    silent?: boolean;
  }) => Promise<DesktopUpdaterActionResult>;
  downloadUpdate: () => Promise<DesktopUpdaterActionResult>;
  downloadOnlineZip?: (options: {
    zipUrl: string;
    expectedSha256: string;
    version?: string;
    buildNumber?: string;
  }) => Promise<{
    ok: boolean;
    rolledBack?: boolean;
    version?: string;
    buildNumber?: string;
    backupPath?: string;
    restartRequired?: boolean;
    sha256?: string;
    diagnosticCode?: string;
    error?: string;
    state?: OfflineUpdaterStateSnapshot;
    status?: DesktopUpdaterStatus;
  }>;
  installAndRestart: () => Promise<DesktopUpdaterActionResult>;
  getOfflineState?: () => Promise<OfflineUpdaterStateSnapshot>;
  selectUpdateFile?: (kind: 'zip' | 'exe') => Promise<{ ok: boolean; canceled?: boolean; filePath: string }>;
  validateOfflineZip?: (filePath: string) => Promise<OfflineZipValidationResult>;
  installOfflineZip?: (filePath: string) => Promise<{
    ok: boolean;
    rolledBack?: boolean;
    version?: string;
    buildNumber?: string;
    backupPath?: string;
    restartRequired?: boolean;
    error?: string;
    validation?: OfflineZipValidationResult;
    state?: OfflineUpdaterStateSnapshot;
  }>;
  validateOfflineExe?: (filePath: string) => Promise<OfflineExeValidationResult>;
  installOfflineExe?: (filePath: string) => Promise<{
    ok: boolean;
    launched?: boolean;
    backupPath?: string;
    error?: string;
    validation?: OfflineExeValidationResult;
    state?: OfflineUpdaterStateSnapshot;
  }>;
  rollbackLastUpdate?: (options?: {
    actorName?: string;
    actorRole?: string;
    branchId?: string;
    reason?: string;
  }) => Promise<{
    ok: boolean;
    recovered?: boolean;
    restoredVersion?: string;
    restoredBuildNumber?: string;
    backupPath?: string;
    preRollbackBackupPath?: string;
    error?: string;
    state?: OfflineUpdaterStateSnapshot;
  }>;
  restartApp?: () => Promise<{ ok: boolean }>;
  onOfflineProgress?: (callback: (progress: OfflineInstallProgress) => void) => () => void;
  onStatusChange: (callback: (status: DesktopUpdaterStatus) => void) => () => void;
  onOpenUpdatesPanel: (callback: () => void) => () => void;
}

export interface MyErpDesktopAppInfo {
  appName: string;
  appId: string;
  version: string;
  packagedVersion?: string;
  buildNumber?: string;
  releaseDate?: string;
  releaseNotes?: string;
  activeBundleMode?: 'live-update' | 'packaged';
  installPath?: string;
  userDataPath?: string;
  isPackaged: boolean;
  platform: string;
  arch: string;
}

export interface DesktopSystemPrinter {
  name: string;
  displayName: string;
  description: string;
  status: number;
  isDefault: boolean;
}

export interface DesktopSystemPrintersResult {
  ok: boolean;
  printers: DesktopSystemPrinter[];
  error?: string;
}

export interface DesktopTcpTestResult {
  ok: boolean;
  ipAddress: string;
  port: number;
  latencyMs?: number;
  code: string;
  message: string;
}

export interface DesktopTcpPrintResult {
  ok: boolean;
  bytesSent: number;
  ipAddress: string;
  port: number;
  latencyMs?: number;
  code: string;
  message: string;
}

export interface DesktopSilentPrintResult {
  ok: boolean;
  printerName?: string;
  silent: boolean;
  code?: string;
  error?: string;
}

export interface DesktopPrinterApi {
  listSystemPrinters: () => Promise<DesktopSystemPrintersResult>;
  testTcpPrinter: (options: {
    ipAddress: string;
    port?: number;
    timeoutMs?: number;
  }) => Promise<DesktopTcpTestResult>;
  sendRawTcp: (options: {
    ipAddress: string;
    port?: number;
    dataBase64?: string;
    dataText?: string;
    timeoutMs?: number;
  }) => Promise<DesktopTcpPrintResult>;
  printHtmlSilent: (options: {
    html: string;
    printerName?: string;
    silent?: boolean;
    copies?: number;
  }) => Promise<DesktopSilentPrintResult>;
}

export interface DesktopLanSyncAddress {
  name: string;
  address: string;
  url: string;
}

export interface DesktopLanSyncBackupItem {
  backupId: string;
  fileName: string;
  sizeBytes: number;
  recordCount: number;
  sha256: string;
  trigger: string;
  createdAt: string;
  exists?: boolean;
}

export interface DesktopLanSyncDevice {
  deviceId: string;
  deviceName: string;
  userId: string;
  username: string;
  role: string;
  branchId: string;
  ipAddress: string;
  firstSeenAt: string;
  lastSeenAt: string;
  revoked: boolean;
}

export interface DesktopLanSyncStatus {
  ok: boolean;
  error?: string;
  serverId?: string;
  serverName?: string;
  version?: string;
  storageEngine?: string;
  shopDataDir?: string;
  dbPath?: string;
  dbSizeBytes?: number;
  port?: number;
  lanAddresses?: DesktopLanSyncAddress[];
  latestSeq?: number;
  totalRecords?: number;
  moduleCounts?: Record<string, number>;
  connectedClients?: number;
  backupCount?: number;
  lastBackup?: DesktopLanSyncBackupItem | null;
  requiresSetup?: boolean;
  startedAt?: string;
  devices?: DesktopLanSyncDevice[];
}

export interface DesktopLanSyncApi {
  getInfo: () => Promise<DesktopLanSyncStatus>;
  seedFromPc: (snapshot: string | Record<string, unknown>) => Promise<{
    ok: boolean;
    appliedCount?: number;
    conflictCount?: number;
    latestSeq?: number;
    safetyBackup?: string | null;
    error?: string;
  }>;
  createBackup: (trigger?: string) => Promise<{
    ok: boolean;
    backup?: DesktopLanSyncBackupItem;
    error?: string;
  }>;
  listBackups: () => Promise<{
    ok: boolean;
    backups: DesktopLanSyncBackupItem[];
    error?: string;
  }>;
  restoreBackup: (fileName: string) => Promise<{
    ok: boolean;
    restoredFrom?: string;
    recordCount?: number;
    safetyBackup?: string;
    latestSeq?: number;
    error?: string;
  }>;
  listDevices: () => Promise<{
    ok: boolean;
    devices: DesktopLanSyncDevice[];
    error?: string;
  }>;
  revokeDevice: (deviceId: string) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  openDataFolder: () => Promise<{
    ok: boolean;
    folderPath?: string;
    error?: string;
  }>;
  pushLocalOps?: (ops: Array<{
    opId: string;
    collection: string;
    docId: string;
    op: 'upsert' | 'delete';
    data?: any;
    baseVersion?: number;
    updatedAt?: string;
  }>) => Promise<{
    ok: boolean;
    latestSeq?: number;
    appliedCount?: number;
    duplicateCount?: number;
    conflictCount?: number;
    rejectedCount?: number;
    applied?: any[];
    duplicates?: any[];
    conflicts?: any[];
    rejected?: any[];
    error?: string;
  }>;
  pullLocalDeltas?: (sinceSeq: number, limit?: number) => Promise<{
    ok: boolean;
    nextSeq?: number;
    latestSeq?: number;
    hasMore?: boolean;
    changes?: any[];
    error?: string;
  }>;
}

export interface MyErpDesktopBridge {
  readonly isDesktop: true;
  readonly phase: 'month1-phase1' | 'production-autoupdate';
  readonly platform: string;
  readonly arch: string;
  readonly versions: {
    readonly electron: string;
    readonly chrome: string;
    readonly node: string;
  };
  ping: () => Promise<{ ok: boolean; timestamp: string }>;
  getAppInfo: () => Promise<MyErpDesktopAppInfo>;
  openExternalUrl: (targetUrl: string) => Promise<{ ok: boolean; error?: string }>;
  readonly updater?: DesktopUpdaterApi;
  readonly printer?: DesktopPrinterApi;
  readonly lanSync?: DesktopLanSyncApi;
}

declare global {
  interface Window {
    myErpDesktop?: MyErpDesktopBridge;
  }
}
