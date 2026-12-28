/**
 * Billing App — Direct Local Disk & Private LAN Database Sync Client
 *
 * Security, Persistence & Offline-First Design:
 * - Zero Firebase, zero Supabase, zero cloud database, zero external internet needed.
 * - Saves the opaque random Bearer session token + cached user metadata inside a dedicated
 *   IndexedDB store (`billing_app_lan_outbox_v1` / `session`) so once saved on mobile or PC,
 *   the connection stays alive across page reloads, phone lock/unlock, app restarts, and Wi-Fi
 *   drops — until the user explicitly clicks Logout/Disconnect, Reset, or Admin revokes it.
 * - Plaintext passwords and PINs are NEVER stored on the device.
 * - Non-secret connection config lives in localStorage (`billing_app_lan_config_v1`).
 * - Offline mutations are durably queued in IndexedDB (`pending_ops`) with unique idempotent
 *   `opId`s so bills/transactions never duplicate on Wi-Fi reconnect.
 * - Single-use short-lived SSE tickets keep Bearer tokens out of EventSource URLs.
 * - When running inside Electron PC Desktop Host (`window.myErpDesktop.lanSync`), local edits
 *   push directly into `shop-data/shop.sqlite` (broadcasting live SSE to every phone) and
 *   mobile changes pull straight back into the PC screen automatically.
 */

import { erpStore } from './erpStore';

export interface LanSyncConfig {
  serverUrl: string;
  serverId: string;
  deviceId: string;
  deviceName: string;
  lastSeq: number;
  autoSync: boolean;
  lastUsername?: string;
}

export interface LanSyncUser {
  id: string;
  username: string;
  name: string;
  role: string;
  branchId: string;
  assignedBranchIds?: string[];
}

interface SavedSessionRecord {
  id: 'active';
  token: string;
  user: LanSyncUser;
  serverUrl: string;
  serverId: string;
  savedAt: string;
}

export interface LanSyncOutboxOp {
  opId: string;
  collection: string;
  docId: string;
  op: 'upsert' | 'delete';
  data?: any;
  baseVersion?: number;
  updatedAt: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface LanSyncConflict {
  opId?: string;
  collection: string;
  docId: string;
  reason: string;
  serverVersion?: number;
  serverUpdatedAt?: string;
  at: string;
}

export interface LanSyncDiscoverInfo {
  ok: boolean;
  serverId: string;
  serverName: string;
  version: string;
  port: number;
  lanAddresses: Array<{ name: string; address: string; url: string }>;
  requiresSetup: boolean;
  storageEngine: string;
  latestSeq: number;
  connectedClients: number;
}

export type LanConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'syncing'
  | 'auth_expired'
  | 'error';

export interface LanSyncClientState {
  status: LanConnectionStatus;
  serverUrl: string;
  serverId: string;
  deviceId: string;
  deviceName: string;
  autoSync: boolean;
  authenticated: boolean;
  sessionSaved: boolean;
  user: LanSyncUser | null;
  lastSeq: number;
  lastSyncAt: string;
  pendingCount: number;
  duplicateSkippedTotal: number;
  conflicts: LanSyncConflict[];
  lastError: string;
  discoverInfo: LanSyncDiscoverInfo | null;
}

const CONFIG_STORAGE_KEY = 'billing_app_lan_config_v1';
const OUTBOX_DB_NAME = 'billing_app_lan_outbox_v1';
const OUTBOX_STORE_NAME = 'pending_ops';
const SESSION_STORE_NAME = 'session';
const OUTBOX_DB_VERSION = 2;
const DEFAULT_LAN_PORT = 32147;
const MAX_PUSH_BATCH = 50;
const CLIENT_CATCHUP_INTERVAL_MS = 20000;
const PC_HOST_POLL_INTERVAL_MS = 5000;

const SYNCABLE_COLLECTIONS = new Set([
  'settings',
  'branches',
  'users',
  'custom_roles',
  'mobile_inventory',
  'watch_inventory',
  'accessory_inventory',
  'stock_batches',
  'no_stock_services',
  'purchases',
  'sales',
  'held_invoices',
  'service_jobs',
  'parties',
  'party_transactions',
  'payment_vouchers',
  'driver_collections',
  'driver_collection_tasks',
  'sales_returns',
  'purchase_returns',
  'warranty_tickets',
  'warranty_collection_tasks',
  'cashbook',
  'daily_cash',
  'stock_adjustments',
  'stock_check_sessions',
  'stock_shortage_bills',
  'attendance',
  'advances',
  'salaries',
  'staff_notifications',
  'password_requests',
  'shop_money_access',
  'warranty_diary_entries',
  'warranty_diary_contacts',
  'branch_cash_collections',
  'daily_cash_vouchers',
  'store_accounts',
  'store_payments',
  'store_purchase_bills',
  'store_settlements',
  'portal_activity_logs',
  'expense_products',
  'expense_out_records',
  'atm_transactions',
  'branch_atm_ledger',
  'documents',
]);

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

function defaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'LAN Device';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (typeof window !== 'undefined' && (window as any).myErpDesktop?.isDesktop) {
    return 'PC Billing Counter';
  }
  return 'Shop Browser';
}

export function normalizeLanServerUrl(rawInput: string): string {
  let clean = String(rawInput || '').trim();
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    const isBareHost = !parsed.port && !rawInput.includes(':');
    const isIpHost = /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname);
    if (isBareHost && isIpHost) {
      parsed.port = String(DEFAULT_LAN_PORT);
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

function readConfig(): LanSyncConfig {
  const fallback: LanSyncConfig = {
    serverUrl: '',
    serverId: '',
    deviceId: generateId('dev'),
    deviceName: defaultDeviceName(),
    lastSeq: 0,
    autoSync: true,
    lastUsername: '',
  };
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw);
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? normalizeLanServerUrl(parsed.serverUrl) : '',
      serverId: typeof parsed.serverId === 'string' ? parsed.serverId.trim() : '',
      deviceId: typeof parsed.deviceId === 'string' && parsed.deviceId.trim() ? parsed.deviceId.trim() : fallback.deviceId,
      deviceName: typeof parsed.deviceName === 'string' && parsed.deviceName.trim() ? parsed.deviceName.trim() : fallback.deviceName,
      lastSeq: Number.isFinite(Number(parsed.lastSeq)) ? Math.max(0, Number(parsed.lastSeq)) : 0,
      autoSync: parsed.autoSync !== false,
      lastUsername: typeof parsed.lastUsername === 'string' ? parsed.lastUsername : '',
    };
  } catch {
    return fallback;
  }
}

function writeConfig(cfg: LanSyncConfig): void {
  try {
    localStorage.setItem(
      CONFIG_STORAGE_KEY,
      JSON.stringify({
        serverUrl: cfg.serverUrl,
        serverId: cfg.serverId || '',
        deviceId: cfg.deviceId,
        deviceName: cfg.deviceName,
        lastSeq: cfg.lastSeq,
        autoSync: cfg.autoSync,
        lastUsername: cfg.lastUsername || '',
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function openSyncDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(OUTBOX_DB_NAME, OUTBOX_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
          db.createObjectStore(OUTBOX_STORE_NAME, { keyPath: 'opId' });
        }
        if (!db.objectStoreNames.contains(SESSION_STORE_NAME)) {
          db.createObjectStore(SESSION_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveSessionRecord(rec: SavedSessionRecord): Promise<void> {
  const db = await openSyncDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      tx.objectStore(SESSION_STORE_NAME).put(rec);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function loadSessionRecord(): Promise<SavedSessionRecord | null> {
  const db = await openSyncDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SESSION_STORE_NAME, 'readonly');
      const req = tx.objectStore(SESSION_STORE_NAME).get('active');
      req.onsuccess = () => {
        db.close();
        const val = req.result;
        if (val && typeof val.token === 'string' && val.token.length >= 20 && val.user && val.serverUrl) {
          resolve(val as SavedSessionRecord);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function clearSessionRecord(): Promise<void> {
  const db = await openSyncDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      tx.objectStore(SESSION_STORE_NAME).delete('active');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function outboxPut(op: LanSyncOutboxOp): Promise<void> {
  const db = await openSyncDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
      tx.objectStore(OUTBOX_STORE_NAME).put(op);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function outboxDeleteMany(opIds: string[]): Promise<void> {
  if (opIds.length === 0) return;
  const db = await openSyncDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OUTBOX_STORE_NAME);
      for (const id of opIds) {
        store.delete(id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function outboxClearAll(): Promise<void> {
  const db = await openSyncDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
      tx.objectStore(OUTBOX_STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function outboxGetAll(): Promise<LanSyncOutboxOp[]> {
  const db = await openSyncDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = Array.isArray(req.result) ? req.result : [];
        rows.sort((a, b) => Date.parse(a.createdAt || '') - Date.parse(b.createdAt || ''));
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

class LanSyncClient {
  private config: LanSyncConfig;
  private sessionToken = '';
  private sessionSaved = false;
  private user: LanSyncUser | null = null;
  private status: LanConnectionStatus = 'disconnected';
  private lastSyncAt = '';
  private pendingCount = 0;
  private duplicateSkippedTotal = 0;
  private conflicts: LanSyncConflict[] = [];
  private lastError = '';
  private discoverInfo: LanSyncDiscoverInfo | null = null;
  private versionMap = new Map<string, number>();
  private listeners = new Set<(state: LanSyncClientState) => void>();
  private eventSource: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private catchupTimer: ReturnType<typeof setInterval> | null = null;
  private pcHostPollTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private syncInFlight = false;
  private hostPullInFlight = false;
  private initialized = false;
  private restoringSession = false;

  constructor() {
    this.config = readConfig();
  }

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    // Hook erpStore so every local mutation (PC host or mobile, online or offline) is captured
    erpStore.registerLanSyncHook((collection, docId, data, op) => {
      if (!this.config.autoSync) return;
      if (!SYNCABLE_COLLECTIONS.has(collection)) return;
      if (!this.config.serverUrl && !this.isDesktopHost()) return;
      void this.enqueueLocalChange(collection, docId, data, op);
    });

    const handleResumeOrOnline = () => {
      if (this.isDesktopHost()) {
        void this.flushOutbox();
        void this.pullPcHostDeltas();
      }
      if (this.sessionToken && this.config.serverUrl) {
        if (!this.eventSource || this.eventSource.readyState === EventSource.CLOSED) {
          void this.connectEvents();
        }
        void this.syncNow();
      }
    };

    window.addEventListener('online', handleResumeOrOnline);
    window.addEventListener('focus', handleResumeOrOnline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          handleResumeOrOnline();
        }
      });
    }

    window.addEventListener('offline', () => {
      this.closeEventSource();
      if (this.sessionToken) {
        this.status = 'offline';
        this.emit();
      }
    });

    void this.refreshPendingCount();

    // PC Desktop Host: auto-seed SQLite once if empty and keep live 2-way sync running
    if (this.isDesktopHost()) {
      this.startPcHostBridge();
    }

    // Automatically restore saved mobile/browser LAN session (stays connected until Logout/Reset!)
    void this.restoreSavedSession();

    // Periodic lightweight catch-up sync so throttled mobile browsers never miss an update
    this.startCatchupLoop();
  }

  isDesktopHost(): boolean {
    return typeof window !== 'undefined' && Boolean(window.myErpDesktop?.lanSync);
  }

  private startPcHostBridge(): void {
    void (async () => {
      try {
        const info = await window.myErpDesktop?.lanSync?.getInfo();
        if (info?.ok) {
          if (info.serverId && this.config.serverId && this.config.serverId !== info.serverId) {
            this.config.lastSeq = 0;
          }
          if (info.serverId) {
            this.config.serverId = info.serverId;
            writeConfig(this.config);
          }
          if ((info.totalRecords ?? 0) === 0) {
            await this.seedPcDataToServer();
          }
          if (!this.sessionToken) {
            this.status = 'connected';
            this.emit();
          }
        }
        await this.flushOutbox();
        await this.pullPcHostDeltas();
      } catch {
        // Non-fatal: desktop offline billing always continues working
      }
    })();

    if (this.pcHostPollTimer) clearInterval(this.pcHostPollTimer);
    this.pcHostPollTimer = setInterval(() => {
      if (!this.isDesktopHost()) return;
      void this.pullPcHostDeltas();
      if (this.pendingCount > 0) {
        void this.flushOutbox();
      }
    }, PC_HOST_POLL_INTERVAL_MS);
  }

  private startCatchupLoop(): void {
    if (this.catchupTimer) clearInterval(this.catchupTimer);
    this.catchupTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!this.sessionToken || !this.config.serverUrl) return;
      if (!this.eventSource || this.eventSource.readyState === EventSource.CLOSED) {
        void this.connectEvents();
      }
      void this.syncNow();
    }, CLIENT_CATCHUP_INTERVAL_MS);
  }

  private async restoreSavedSession(): Promise<void> {
    if (this.restoringSession || this.sessionToken) return;
    this.restoringSession = true;
    try {
      const saved = await loadSessionRecord();
      if (!saved) return;

      this.sessionToken = saved.token;
      this.user = saved.user;
      this.sessionSaved = true;
      this.config.serverUrl = normalizeLanServerUrl(saved.serverUrl) || this.config.serverUrl;
      if (saved.serverId) {
        if (this.config.serverId && this.config.serverId !== saved.serverId) {
          this.config.lastSeq = 0;
        }
        this.config.serverId = saved.serverId;
      }
      writeConfig(this.config);

      this.status = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting';
      this.emit();

      // Verify & sync immediately without dropping saved session on temporary Wi-Fi glitches
      const me = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/auth/me', { method: 'GET' });
      if (me.ok && me.data?.ok) {
        if (me.data.user) {
          this.user = me.data.user;
        }
        const remoteServerId = String(me.data.serverId || '').trim();
        const serverChanged = Boolean(remoteServerId && this.config.serverId && this.config.serverId !== remoteServerId);
        if (remoteServerId) {
          this.config.serverId = remoteServerId;
          writeConfig(this.config);
        }
        await saveSessionRecord({
          id: 'active',
          token: this.sessionToken,
          user: this.user!,
          serverUrl: this.config.serverUrl,
          serverId: this.config.serverId,
          savedAt: new Date().toISOString(),
        });
        this.status = 'connected';
        this.lastError = '';
        this.emit();
        void this.connectEvents();
        await this.syncNow({ fullResync: serverChanged || this.config.lastSeq === 0 });
      } else if (me.status === 0) {
        // Wi-Fi temporarily down — keep saved session intact & wait for reconnect
        this.status = 'offline';
        this.lastError = 'Waiting for Shop Wi-Fi / PC Server (saved login kept).';
        this.emit();
      }
    } finally {
      this.restoringSession = false;
    }
  }

  getState(): LanSyncClientState {
    return {
      status: this.status,
      serverUrl: this.config.serverUrl,
      serverId: this.config.serverId,
      deviceId: this.config.deviceId,
      deviceName: this.config.deviceName,
      autoSync: this.config.autoSync,
      authenticated: Boolean(this.sessionToken && this.user),
      sessionSaved: this.sessionSaved,
      user: this.user ? { ...this.user } : null,
      lastSeq: this.config.lastSeq,
      lastSyncAt: this.lastSyncAt,
      pendingCount: this.pendingCount,
      duplicateSkippedTotal: this.duplicateSkippedTotal,
      conflicts: [...this.conflicts],
      lastError: this.lastError,
      discoverInfo: this.discoverInfo,
    };
  }

  getLastUsername(): string {
    return this.config.lastUsername || '';
  }

  subscribe(listener: (state: LanSyncClientState) => void): () => void {
    this.init();
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore listener errors
      }
    }
  }

  setDeviceName(name: string): void {
    const clean = String(name || '').trim().slice(0, 80);
    if (!clean) return;
    this.config.deviceName = clean;
    writeConfig(this.config);
    this.emit();
  }

  setAutoSync(enabled: boolean): void {
    this.config.autoSync = Boolean(enabled);
    writeConfig(this.config);
    this.emit();
  }

  clearConflicts(): void {
    this.conflicts = [];
    this.emit();
  }

  private async refreshPendingCount(): Promise<void> {
    const ops = await outboxGetAll();
    this.pendingCount = ops.length;
    this.emit();
  }

  private async apiFetch<T = any>(
    baseUrl: string,
    apiPath: string,
    options: RequestInit & { requireAuth?: boolean } = {}
  ): Promise<{ ok: boolean; status: number; data: T }> {
    const url = `${baseUrl}${apiPath}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };
    if (options.requireAuth !== false && this.sessionToken) {
      headers.Authorization = `Bearer ${this.sessionToken}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && options.requireAuth !== false) {
        // Only clear saved session when the server explicitly rejects/revokes the token
        this.sessionToken = '';
        this.user = null;
        this.sessionSaved = false;
        this.status = 'auth_expired';
        this.closeEventSource();
        void clearSessionRecord();
        this.lastError = data?.error || 'Session revoked or expired. Please login again.';
        this.emit();
      }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: { error: err instanceof Error ? err.message : 'Unable to reach PC server on LAN.' } as T,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async discoverServer(rawInput?: string): Promise<{ ok: boolean; info?: LanSyncDiscoverInfo; error?: string }> {
    this.init();
    const candidate = normalizeLanServerUrl(
      rawInput || this.config.serverUrl || (typeof window !== 'undefined' ? window.location.origin : '')
    );
    if (!candidate) {
      return { ok: false, error: 'Enter a valid PC IP address (e.g. 192.168.1.50 or http://192.168.1.50:32147).' };
    }

    const res = await this.apiFetch<LanSyncDiscoverInfo & { error?: string }>(candidate, '/api/lan/discover', {
      method: 'GET',
      requireAuth: false,
    });

    if (!res.ok || !res.data?.ok) {
      this.lastError = res.data?.error || `Could not find Billing App PC Server at ${candidate}.`;
      this.emit();
      return { ok: false, error: this.lastError };
    }

    this.discoverInfo = res.data;
    this.config.serverUrl = candidate;
    if (res.data.serverId && this.config.serverId && this.config.serverId !== res.data.serverId) {
      this.config.lastSeq = 0;
    }
    if (res.data.serverId) {
      this.config.serverId = res.data.serverId;
    }
    writeConfig(this.config);
    this.lastError = '';
    this.emit();
    return { ok: true, info: res.data };
  }

  private async activateAuthenticatedSession(params: {
    url: string;
    token: string;
    user: LanSyncUser;
    serverId?: string;
    username: string;
    deviceName: string;
    forceFullPull?: boolean;
  }): Promise<void> {
    const incomingServerId = String(params.serverId || '').trim();
    const serverChanged = Boolean(incomingServerId && this.config.serverId && this.config.serverId !== incomingServerId);

    this.config.serverUrl = params.url;
    this.config.deviceName = params.deviceName;
    this.config.lastUsername = params.username;
    if (incomingServerId) {
      this.config.serverId = incomingServerId;
    }
    if (serverChanged || params.forceFullPull) {
      this.config.lastSeq = 0;
    }
    writeConfig(this.config);

    this.sessionToken = params.token;
    this.user = params.user;
    this.sessionSaved = true;
    this.status = 'connected';
    this.lastError = '';

    await saveSessionRecord({
      id: 'active',
      token: params.token,
      user: params.user,
      serverUrl: params.url,
      serverId: this.config.serverId,
      savedAt: new Date().toISOString(),
    });

    this.emit();
    void this.connectEvents();
    await this.syncNow({ fullResync: Boolean(params.forceFullPull || serverChanged || this.config.lastSeq === 0) });
  }

  async setupFirstAdmin(params: {
    serverUrl: string;
    username: string;
    name: string;
    password: string;
    pin?: string;
    deviceName?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    this.init();
    const url = normalizeLanServerUrl(params.serverUrl || this.config.serverUrl);
    if (!url) return { ok: false, error: 'Invalid PC Server IP/URL.' };

    this.status = 'connecting';
    this.lastError = '';
    this.emit();

    const devName = (params.deviceName || this.config.deviceName).trim().slice(0, 80);
    const res = await this.apiFetch<any>(url, '/api/lan/auth/setup-admin', {
      method: 'POST',
      requireAuth: false,
      body: JSON.stringify({
        username: params.username.trim(),
        name: params.name.trim(),
        password: params.password,
        pin: params.pin || undefined,
        deviceId: this.config.deviceId,
        deviceName: devName,
      }),
    });

    if (!res.ok || !res.data?.ok || !res.data?.token) {
      this.status = 'error';
      this.lastError = res.data?.error || 'Admin setup failed.';
      this.emit();
      return { ok: false, error: this.lastError };
    }

    await this.activateAuthenticatedSession({
      url,
      token: String(res.data.token),
      user: res.data.user,
      serverId: res.data.serverId,
      username: params.username.trim(),
      deviceName: devName,
      forceFullPull: true,
    });
    return { ok: true };
  }

  async login(params: {
    serverUrl: string;
    username: string;
    secret: string;
    deviceName?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    this.init();
    const url = normalizeLanServerUrl(params.serverUrl || this.config.serverUrl);
    if (!url) return { ok: false, error: 'Enter a valid PC Server IP/URL.' };

    this.status = 'connecting';
    this.lastError = '';
    this.emit();

    const devName = (params.deviceName || this.config.deviceName).trim().slice(0, 80);
    const res = await this.apiFetch<any>(url, '/api/lan/auth/login', {
      method: 'POST',
      requireAuth: false,
      body: JSON.stringify({
        username: params.username.trim(),
        password: params.secret,
        deviceId: this.config.deviceId,
        deviceName: devName,
      }),
    });

    if (!res.ok || !res.data?.ok || !res.data?.token) {
      this.status = res.status === 0 ? 'offline' : 'error';
      this.lastError = res.data?.error || 'Login failed. Check username, password/PIN, and Wi-Fi.';
      this.emit();
      return { ok: false, error: this.lastError };
    }

    // Always perform full data pull on fresh login so mobile receives 100% of PC records
    await this.activateAuthenticatedSession({
      url,
      token: String(res.data.token),
      user: res.data.user,
      serverId: res.data.serverId,
      username: params.username.trim(),
      deviceName: devName,
      forceFullPull: true,
    });
    return { ok: true };
  }

  async logout(): Promise<void> {
    if (this.sessionToken && this.config.serverUrl) {
      await this.apiFetch(this.config.serverUrl, '/api/lan/auth/logout', { method: 'POST' }).catch(() => {});
    }
    await clearSessionRecord();
    this.sessionSaved = false;
    this.disconnect();
  }

  /**
   * Explicit full reset — only called when user deliberately clicks Reset Connection.
   * Clears saved IP, saved session, lastSeq, and pending outbox (never deletes ERP business data).
   */
  async resetConnection(): Promise<void> {
    if (this.sessionToken && this.config.serverUrl) {
      await this.apiFetch(this.config.serverUrl, '/api/lan/auth/logout', { method: 'POST' }).catch(() => {});
    }
    this.closeEventSource();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await clearSessionRecord();
    await outboxClearAll();
    this.sessionToken = '';
    this.sessionSaved = false;
    this.user = null;
    this.versionMap.clear();
    this.conflicts = [];
    this.duplicateSkippedTotal = 0;
    this.pendingCount = 0;
    this.discoverInfo = null;
    this.config = {
      serverUrl: '',
      serverId: '',
      deviceId: generateId('dev'),
      deviceName: defaultDeviceName(),
      lastSeq: 0,
      autoSync: true,
      lastUsername: '',
    };
    writeConfig(this.config);
    this.status = 'disconnected';
    this.lastError = '';
    this.emit();
  }

  disconnect(): void {
    this.closeEventSource();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.sessionToken = '';
    this.user = null;
    this.status = 'disconnected';
    this.lastError = '';
    this.emit();
  }

  async enqueueLocalChange(
    collection: string,
    docId: string,
    data: any,
    op: 'upsert' | 'delete' = 'upsert'
  ): Promise<void> {
    if (!collection || !docId || !SYNCABLE_COLLECTIONS.has(collection)) return;
    const now = new Date().toISOString();
    const versionKey = `${collection}::${docId}`;
    const outboxOp: LanSyncOutboxOp = {
      opId: generateId('op'),
      collection,
      docId,
      op,
      data: op === 'upsert' ? data : undefined,
      baseVersion: this.versionMap.get(versionKey),
      updatedAt: (data && typeof data === 'object' && data.updatedAt) || now,
      createdAt: now,
      attempts: 0,
    };

    await outboxPut(outboxOp);
    await this.refreshPendingCount();

    const canPushNow =
      this.isDesktopHost() ||
      (this.sessionToken && this.config.serverUrl && (typeof navigator === 'undefined' || navigator.onLine !== false));

    if (canPushNow) {
      if (this.flushTimer) clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => {
        void this.flushOutbox();
      }, 350);
    }
  }

  private async pullPcHostDeltas(): Promise<void> {
    if (!this.isDesktopHost() || !window.myErpDesktop?.lanSync?.pullLocalDeltas) return;
    if (this.hostPullInFlight) return;
    this.hostPullInFlight = true;
    try {
      let cursor = this.config.lastSeq;
      let hasMore = true;
      let guard = 0;
      while (hasMore && guard < 50) {
        guard += 1;
        const res = await window.myErpDesktop.lanSync.pullLocalDeltas(cursor, 300);
        if (!res?.ok) break;
        const changes = Array.isArray(res.changes) ? res.changes : [];
        if (changes.length > 0) {
          for (const ch of changes) {
            if (ch.collection && ch.docId && typeof ch.version === 'number') {
              this.versionMap.set(`${ch.collection}::${ch.docId}`, ch.version);
            }
          }
          erpStore.setLanSyncRemoteApplying(true);
          try {
            erpStore.applyLanSyncDeltas(changes);
          } finally {
            erpStore.setLanSyncRemoteApplying(false);
          }
        }
        const nextSeq = Number(res.nextSeq ?? cursor);
        cursor = Math.max(cursor, nextSeq);
        if (cursor > this.config.lastSeq) {
          this.config.lastSeq = cursor;
          writeConfig(this.config);
          this.lastSyncAt = new Date().toISOString();
          this.emit();
        }
        hasMore = Boolean(res.hasMore);
      }
    } catch {
      // ignore transient host poll error
    } finally {
      this.hostPullInFlight = false;
    }
  }

  async flushOutbox(): Promise<{ ok: boolean; applied: number; duplicates: number; conflicts: number; rejected: number }> {
    const empty = { ok: true, applied: 0, duplicates: 0, conflicts: 0, rejected: 0 };
    const useDesktopIpc = this.isDesktopHost() && Boolean(window.myErpDesktop?.lanSync?.pushLocalOps);
    if (!useDesktopIpc && (!this.sessionToken || !this.config.serverUrl)) return empty;

    const pending = await outboxGetAll();
    if (pending.length === 0) {
      this.pendingCount = 0;
      return empty;
    }

    let applied = 0;
    let duplicates = 0;
    let conflicts = 0;
    let rejected = 0;

    for (let i = 0; i < pending.length; i += MAX_PUSH_BATCH) {
      const batch = pending.slice(i, i + MAX_PUSH_BATCH);
      const opsPayload = batch.map((op) => ({
        opId: op.opId,
        collection: op.collection,
        docId: op.docId,
        op: op.op,
        data: op.data,
        baseVersion: op.baseVersion,
        updatedAt: op.updatedAt,
      }));

      let resData: any = null;
      let ok = false;
      let statusCode = 200;

      if (useDesktopIpc && window.myErpDesktop?.lanSync?.pushLocalOps) {
        const ipcRes = await window.myErpDesktop.lanSync.pushLocalOps(opsPayload);
        resData = ipcRes;
        ok = Boolean(ipcRes?.ok);
      } else {
        const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/push', {
          method: 'POST',
          body: JSON.stringify({
            deviceId: this.config.deviceId,
            ops: opsPayload,
          }),
        });
        resData = res.data;
        ok = res.ok && Boolean(res.data?.ok);
        statusCode = res.status;
      }

      if (!ok) {
        if (statusCode === 0) {
          this.status = 'offline';
        }
        this.lastError = resData?.error || 'Sync paused (offline). Changes are safely queued locally.';
        this.emit();
        return { ok: false, applied, duplicates, conflicts, rejected };
      }

      const doneIds: string[] = [];

      if (Array.isArray(resData.applied)) {
        for (const a of resData.applied) {
          applied += 1;
          if (a.opId) doneIds.push(a.opId);
          if (a.collection && a.docId && typeof a.version === 'number') {
            this.versionMap.set(`${a.collection}::${a.docId}`, a.version);
          }
        }
      }

      if (Array.isArray(resData.duplicates)) {
        for (const d of resData.duplicates) {
          duplicates += 1;
          this.duplicateSkippedTotal += 1;
          if (d.opId) doneIds.push(d.opId);
        }
      }

      if (Array.isArray(resData.conflicts)) {
        for (const c of resData.conflicts) {
          conflicts += 1;
          if (c.opId) doneIds.push(c.opId);
          this.conflicts.unshift({
            opId: c.opId,
            collection: c.collection,
            docId: c.docId,
            reason: c.reason || 'conflict',
            serverVersion: c.serverVersion,
            serverUpdatedAt: c.serverUpdatedAt,
            at: new Date().toISOString(),
          });
        }
      }

      if (Array.isArray(resData.rejected)) {
        for (const r of resData.rejected) {
          rejected += 1;
          if (r.opId) doneIds.push(r.opId);
          this.conflicts.unshift({
            opId: r.opId,
            collection: r.collection,
            docId: r.docId,
            reason: r.error || 'rejected',
            at: new Date().toISOString(),
          });
        }
      }

      if (this.conflicts.length > 50) {
        this.conflicts = this.conflicts.slice(0, 50);
      }

      await outboxDeleteMany(doneIds);
      if (typeof resData.latestSeq === 'number' && resData.latestSeq > this.config.lastSeq) {
        this.config.lastSeq = resData.latestSeq;
        writeConfig(this.config);
      }
    }

    await this.refreshPendingCount();
    this.lastSyncAt = new Date().toISOString();
    this.emit();
    return { ok: true, applied, duplicates, conflicts, rejected };
  }

  async pullSince(overrideSinceSeq?: number): Promise<{ ok: boolean; count: number; error?: string }> {
    if (!this.sessionToken || !this.config.serverUrl) {
      return { ok: false, count: 0, error: 'Not logged in to PC LAN server.' };
    }

    let cursor = overrideSinceSeq !== undefined ? Math.max(0, overrideSinceSeq) : this.config.lastSeq;
    let totalReceived = 0;
    let hasMore = true;
    let guard = 0;

    while (hasMore && guard < 100) {
      guard += 1;
      const res = await this.apiFetch<any>(
        this.config.serverUrl,
        `/api/lan/pull?sinceSeq=${encodeURIComponent(String(cursor))}&limit=300`,
        { method: 'GET' }
      );

      if (!res.ok || !res.data?.ok) {
        if (res.status === 0) this.status = 'offline';
        this.lastError = res.data?.error || 'Unable to pull updates from PC Server.';
        this.emit();
        return { ok: false, count: totalReceived, error: this.lastError };
      }

      const changes = Array.isArray(res.data.changes) ? res.data.changes : [];
      if (changes.length > 0) {
        totalReceived += changes.length;
        for (const ch of changes) {
          if (ch.collection && ch.docId && typeof ch.version === 'number') {
            this.versionMap.set(`${ch.collection}::${ch.docId}`, ch.version);
          }
        }
        erpStore.setLanSyncRemoteApplying(true);
        try {
          erpStore.applyLanSyncDeltas(changes);
        } finally {
          erpStore.setLanSyncRemoteApplying(false);
        }
      }

      const nextSeq = Number(res.data.nextSeq || cursor);
      cursor = Math.max(cursor, nextSeq);
      this.config.lastSeq = Math.max(this.config.lastSeq, cursor);
      writeConfig(this.config);
      hasMore = Boolean(res.data.hasMore);
    }

    this.lastSyncAt = new Date().toISOString();
    this.lastError = '';
    this.emit();
    return { ok: true, count: totalReceived };
  }

  async syncNow(options?: { fullResync?: boolean }): Promise<{ ok: boolean; error?: string }> {
    if (this.isDesktopHost() && !this.sessionToken) {
      await this.flushOutbox();
      await this.pullPcHostDeltas();
      return { ok: true };
    }
    if (!this.sessionToken || !this.config.serverUrl) {
      return { ok: false, error: 'Please connect and login to the PC Server first.' };
    }
    if (this.syncInFlight) return { ok: true };
    this.syncInFlight = true;
    if (this.status !== 'connected') {
      this.status = 'syncing';
      this.emit();
    }

    try {
      const pushRes = await this.flushOutbox();
      if (!pushRes.ok) {
        return { ok: false, error: this.lastError };
      }
      const pullRes = await this.pullSince(options?.fullResync ? 0 : undefined);
      if (!pullRes.ok) {
        return { ok: false, error: pullRes.error };
      }
      this.status = 'connected';
      this.lastSyncAt = new Date().toISOString();
      this.lastError = '';
      this.emit();
      return { ok: true };
    } finally {
      this.syncInFlight = false;
    }
  }

  async seedPcDataToServer(): Promise<{ ok: boolean; appliedCount?: number; error?: string }> {
    const jsonSnapshot = erpStore.exportFullDatabase();
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.seedFromPc(jsonSnapshot);
    }
    if (!this.sessionToken || !this.config.serverUrl) {
      return { ok: false, error: 'Login as Admin first to push PC database into SQLite.' };
    }
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/seed-from-pc', {
      method: 'POST',
      body: JSON.stringify({ snapshot: jsonSnapshot }),
    });
    if (!res.ok || !res.data?.ok) {
      return { ok: false, error: res.data?.error || 'Failed to sync PC database to SQLite.' };
    }
    await this.pullSince(this.config.lastSeq);
    return { ok: true, appliedCount: res.data.appliedCount };
  }

  private closeEventSource(): void {
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // ignore
      }
      this.eventSource = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.sessionToken || !this.config.serverUrl) return;
    this.reconnectAttempt += 1;
    const delay = Math.min(15000, 1000 * Math.pow(1.6, Math.min(this.reconnectAttempt, 6)));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.sessionToken && this.config.serverUrl) {
        void this.connectEvents();
      }
    }, delay);
  }

  async connectEvents(): Promise<void> {
    this.closeEventSource();
    if (!this.sessionToken || !this.config.serverUrl || typeof EventSource === 'undefined') return;

    const ticketRes = await this.apiFetch<{ ok: boolean; ticket?: string; error?: string }>(
      this.config.serverUrl,
      '/api/lan/events/ticket',
      { method: 'POST' }
    );

    if (!ticketRes.ok || !ticketRes.data?.ticket) {
      if (ticketRes.status === 0) {
        this.status = 'offline';
        this.emit();
        this.scheduleReconnect();
      }
      return;
    }

    const sseUrl = `${this.config.serverUrl}/api/lan/events?ticket=${encodeURIComponent(ticketRes.data.ticket)}`;
    const es = new EventSource(sseUrl);
    this.eventSource = es;

    const handleReady = (ev: MessageEvent) => {
      this.reconnectAttempt = 0;
      this.status = 'connected';
      this.lastError = '';
      try {
        const msg = JSON.parse(ev.data || '{}');
        const remoteServerId = String(msg.serverId || '').trim();
        if (remoteServerId && this.config.serverId && this.config.serverId !== remoteServerId) {
          this.config.serverId = remoteServerId;
          this.config.lastSeq = 0;
          writeConfig(this.config);
          void this.syncNow({ fullResync: true });
        } else if (typeof msg.latestSeq === 'number' && msg.latestSeq > this.config.lastSeq) {
          void this.syncNow();
        }
      } catch {
        // ignore malformed ready payload
      }
      this.emit();
    };

    // Match server event name `sync:ready` (and keep `sync:hello` compatibility just in case)
    es.addEventListener('sync:ready', handleReady);
    es.addEventListener('sync:hello', handleReady);

    es.addEventListener('sync:delta', (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(ev.data || '{}');
        const changes = Array.isArray(msg.changes) ? msg.changes : [];
        if (changes.length > 0 && msg.originDeviceId !== this.config.deviceId) {
          for (const ch of changes) {
            if (ch.collection && ch.docId && typeof ch.version === 'number') {
              this.versionMap.set(`${ch.collection}::${ch.docId}`, ch.version);
            }
          }
          erpStore.setLanSyncRemoteApplying(true);
          try {
            erpStore.applyLanSyncDeltas(changes);
          } finally {
            erpStore.setLanSyncRemoteApplying(false);
          }
        }
        if (typeof msg.latestSeq === 'number' && msg.latestSeq > this.config.lastSeq) {
          this.config.lastSeq = msg.latestSeq;
          writeConfig(this.config);
        }
        this.status = 'connected';
        this.lastSyncAt = new Date().toISOString();
        this.emit();
      } catch {
        // ignore malformed SSE packet
      }
    });

    es.addEventListener('sync:reset', () => {
      void this.syncNow({ fullResync: true });
    });

    es.addEventListener('sync:revoked', () => {
      void this.logout().then(() => {
        this.status = 'auth_expired';
        this.lastError = 'This device was revoked by Admin.';
        this.emit();
      });
    });

    es.onerror = () => {
      this.closeEventSource();
      if (this.sessionToken) {
        this.status = 'offline';
        this.emit();
        this.scheduleReconnect();
      }
    };
  }

  async getAdminStatus(): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.getInfo();
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, error: 'Not connected.' };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/status', { method: 'GET' });
    return res.data;
  }

  async listBackups(): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.listBackups();
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, backups: [] };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/backups', { method: 'GET' });
    return res.data;
  }

  async createBackup(): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.createBackup('manual');
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, error: 'Not authenticated.' };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/backups/create', { method: 'POST' });
    return res.data;
  }

  async restoreBackup(fileName: string): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      const res = await window.myErpDesktop.lanSync.restoreBackup(fileName);
      if (res.ok && this.sessionToken) {
        await this.syncNow({ fullResync: true });
      }
      return res;
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, error: 'Not authenticated.' };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ fileName }),
    });
    if (res.ok) {
      await this.syncNow({ fullResync: true });
    }
    return res.data;
  }

  async listDevices(): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.listDevices();
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, devices: [] };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/devices', { method: 'GET' });
    return res.data;
  }

  async revokeDevice(deviceId: string): Promise<any> {
    if (this.isDesktopHost() && window.myErpDesktop?.lanSync) {
      return window.myErpDesktop.lanSync.revokeDevice(deviceId);
    }
    if (!this.sessionToken || !this.config.serverUrl) return { ok: false, error: 'Not authenticated.' };
    const res = await this.apiFetch<any>(this.config.serverUrl, '/api/lan/devices/revoke', {
      method: 'POST',
      body: JSON.stringify({ deviceId }),
    });
    return res.data;
  }
}

export const lanSyncClient = new LanSyncClient();
