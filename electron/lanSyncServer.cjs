'use strict';

/**
 * Billing App — Direct Local Disk (SQLite) & Shop Wi-Fi / LAN Sync Server
 *
 * - Zero Firebase, Zero Supabase, Zero Cloud Database, Zero External Internet Required.
 * - Uses Node's built-in `node:sqlite` (DatabaseSync) with WAL journaling and FULL durability.
 * - Stores all business data directly on the PC hard disk inside `<baseDir>/shop-data/shop.sqlite`.
 * - Automatic, verified hot backups saved in `<baseDir>/shop-data/backups/`.
 * - Secure salted scrypt password/PIN auth, SHA-256 hashed Bearer session tokens,
 *   short-lived single-use SSE tickets, private-LAN IP enforcement, strict branch isolation,
 *   idempotent duplicate-bill prevention, and safe conflict resolution.
 */

const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { URL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_LAN_PORT = Number(process.env.LAN_SYNC_PORT || 32147);
const DEFAULT_DISCOVERY_PORT = Number(process.env.LAN_DISCOVERY_PORT || 32148);
const MAX_JSON_BODY_BYTES = 50 * 1024 * 1024;
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days (sliding renewal; persists until explicit logout/reset/revoke)
const SSE_TICKET_TTL_MS = 30 * 1000; // 30 seconds single-use
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 60 * 1000;
const MAX_BACKUPS_RETAINED = 30;
const AUTO_BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DISCOVERY_MAGIC = 'BILLING_APP_LAN_DISCOVER_V1';

const SYNC_COLLECTIONS = Object.freeze([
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
  'sales_returns',
  'purchase_returns',
  'warranty_tickets',
  'warranty_collection_tasks',
  'warranty_diary_entries',
  'warranty_diary_contacts',
  'cashbook',
  'daily_cash',
  'daily_cash_vouchers',
  'branch_cash_collections',
  'stock_adjustments',
  'stock_check_sessions',
  'stock_shortage_bills',
  'shop_money_access',
  'expense_products',
  'expense_out_records',
  'atm_transactions',
  'branch_atm_ledger',
  'attendance',
  'advances',
  'salaries',
  'documents',
  'staff_notifications',
  'audit_logs',
]);

const ALLOWED_COLLECTION_SET = new Set(SYNC_COLLECTIONS);

const BRANCH_SCOPED_COLLECTIONS = new Set([
  'mobile_inventory',
  'watch_inventory',
  'accessory_inventory',
  'stock_batches',
  'purchases',
  'sales',
  'held_invoices',
  'service_jobs',
  'party_transactions',
  'payment_vouchers',
  'sales_returns',
  'purchase_returns',
  'warranty_tickets',
  'warranty_collection_tasks',
  'warranty_diary_entries',
  'warranty_diary_contacts',
  'cashbook',
  'daily_cash',
  'daily_cash_vouchers',
  'branch_cash_collections',
  'stock_adjustments',
  'stock_check_sessions',
  'stock_shortage_bills',
  'shop_money_access',
  'expense_products',
  'expense_out_records',
  'atm_transactions',
  'branch_atm_ledger',
  'attendance',
  'advances',
  'salaries',
  'documents',
  'audit_logs',
]);

const ADMIN_ONLY_WRITE_COLLECTIONS = new Set([
  'branches',
  'users',
  'custom_roles',
  'settings',
]);

const UNIQUE_DOC_NUMBER_FIELDS = Object.freeze({
  sales: 'invoiceNumber',
  purchases: 'invoiceNumber',
  sales_returns: 'returnNumber',
  purchase_returns: 'returnNumber',
  payment_vouchers: 'voucherNumber',
});

// Maps erpStore.exportFullDatabase() database.* keys -> canonical SQLite collection names
const EXPORT_KEY_TO_COLLECTION = Object.freeze({
  branches: 'branches',
  employees: 'users',
  customRoles: 'custom_roles',
  mobilePhones: 'mobile_inventory',
  watches: 'watch_inventory',
  accessories: 'accessory_inventory',
  noStockServices: 'no_stock_services',
  stockBatches: 'stock_batches',
  parties: 'parties',
  partyTransactions: 'party_transactions',
  purchases: 'purchases',
  sales: 'sales',
  heldInvoices: 'held_invoices',
  serviceJobs: 'service_jobs',
  cashbook: 'cashbook',
  dailyCashRecords: 'daily_cash',
  dailyCashVouchers: 'daily_cash_vouchers',
  branchCashCollections: 'branch_cash_collections',
  stockAdjustments: 'stock_adjustments',
  paymentVouchers: 'payment_vouchers',
  salesReturns: 'sales_returns',
  purchaseReturns: 'purchase_returns',
  warrantyTickets: 'warranty_tickets',
  warrantyCollectionTasks: 'warranty_collection_tasks',
  warrantyDiaryEntries: 'warranty_diary_entries',
  warrantyDiaryContacts: 'warranty_diary_contacts',
  stockCheckSessions: 'stock_check_sessions',
  stockShortageBills: 'stock_shortage_bills',
  shopMoneyAccessRecords: 'shop_money_access',
  attendanceRecords: 'attendance',
  advanceLoans: 'advances',
  salaryPayments: 'salaries',
  documents: 'documents',
  staffNotifications: 'staff_notifications',
  auditLogs: 'audit_logs',
  expenseProducts: 'expense_products',
  expenseOutRecords: 'expense_out_records',
  atmTransactions: 'atm_transactions',
  branchAtmLedger: 'branch_atm_ledger',
});

const ADMIN_ROLES = new Set(['super_admin', 'owner', 'admin', 'branch_admin']);

function isAdminRole(role) {
  return ADMIN_ROLES.has(String(role || '').trim().toLowerCase());
}

function normalizeRemoteIp(rawIp) {
  const ip = String(rawIp || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip;
}

function isLoopbackIp(rawIp) {
  const ip = normalizeRemoteIp(rawIp);
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function isPrivateLanIp(rawIp) {
  const ip = normalizeRemoteIp(rawIp);
  if (!ip) return false;
  if (isLoopbackIp(ip)) return true;

  // IPv4 RFC1918 + link-local
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    const c = Number(v4[3]);
    const d = Number(v4[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }

  // IPv6 Unique Local (fc00::/7) or Link-Local (fe80::/10)
  const low = ip.toLowerCase();
  if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function isAllowedCorsOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
      return true;
    }
    if (isPrivateLanIp(host)) return true;
    if (host === 'capacitor' || host === 'ionic') return true;
    return false;
  } catch {
    return origin === 'capacitor://localhost' || origin === 'ionic://localhost';
  }
}

function getLocalLanAddresses() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (!info || info.internal) continue;
      if (info.family === 'IPv4' && isPrivateLanIp(info.address)) {
        ips.push({ interface: name, address: info.address });
      }
    }
  }
  return ips;
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hashFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function hashSecret(plain) {
  const value = String(plain || '');
  if (!value) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifySecretHash(plain, storedHash) {
  const value = String(plain || '');
  const stored = String(storedHash || '');
  if (!value || !stored) return false;
  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    try {
      const derived = crypto.scryptSync(value, salt, 64);
      const expected = Buffer.from(hex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Computes legacy client hashSync strictly for verifying already-migrated client records
 * on seed import without requiring plaintext passwords.
 */
function legacyClientHashSync(plain) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const salted = `MYSHOPERP_QA_2026_${String(plain || '')}`;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const digest = (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
  return `sha256_v1_${digest.padStart(16, '0')}`;
}

function safeJsonParse(raw, fallback = null) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sanitizeBackupFileName(fileName) {
  const base = path.basename(String(fileName || '').trim());
  if (!base || !/^[a-zA-Z0-9._-]+\.(sqlite|db|json)$/i.test(base)) {
    return '';
  }
  return base;
}

function formatBackupStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join('-') + '_' + [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('-');
}

function sanitizeUserForClient(row) {
  return {
    id: row.user_id,
    username: row.username,
    name: row.name,
    role: row.role,
    branchId: row.branch_id || '',
    assignedBranchIds: safeJsonParse(row.assigned_branch_ids, []),
  };
}

function stripSecretsFromUserPayload(userObj) {
  if (!userObj || typeof userObj !== 'object') return userObj;
  const clone = { ...userObj };
  delete clone.password;
  delete clone.passwordHash;
  delete clone.pin;
  delete clone.pinHash;
  delete clone.secret;
  return clone;
}

function canUserAccessBranch(authUser, branchId) {
  if (!authUser) return false;
  if (isAdminRole(authUser.role)) return true;
  const clean = String(branchId || '').trim();
  if (!clean) return false;
  if (clean === 'ALL') return false;
  if (String(authUser.branch_id || '').trim() === clean) return true;
  const assigned = Array.isArray(authUser.assignedBranchIds) ? authUser.assignedBranchIds : [];
  if (assigned.includes('ALL') || assigned.includes(clean)) return true;
  return false;
}

function recordVisibleToUser(collection, payload, rowBranchId, authUser) {
  if (!authUser) return false;
  if (isAdminRole(authUser.role)) return true;
  if (BRANCH_SCOPED_COLLECTIONS.has(collection)) {
    return canUserAccessBranch(authUser, rowBranchId || payload?.branchId);
  }
  if (collection === 'parties') {
    if (payload?.id === 'party-cash' || payload?.isSharedSupplier === true) return true;
    const br = String(rowBranchId || payload?.branchId || '').trim();
    if (!br || br === 'ALL') return true;
    return canUserAccessBranch(authUser, br);
  }
  if (collection === 'no_stock_services' || collection === 'staff_notifications') {
    const br = String(rowBranchId || payload?.branchId || '').trim();
    if (!br || br === 'ALL') return true;
    return canUserAccessBranch(authUser, br);
  }
  if (collection === 'branches') {
    return canUserAccessBranch(authUser, payload?.id);
  }
  return true;
}

function createLanSyncEngine(options = {}) {
  const baseDir = path.resolve(options.baseDir || process.cwd());
  const shopDataDir = path.resolve(options.shopDataDir || path.join(baseDir, 'shop-data'));
  const backupsDir = path.join(shopDataDir, 'backups');
  const dbPath = path.join(shopDataDir, 'shop.sqlite');
  const legacySyncFile = options.legacySyncFile
    ? path.resolve(options.legacySyncFile)
    : path.join(baseDir, '.erp-data', 'sync-state.json');
  const appVersion = String(options.appVersion || '1.1.0');
  const serverName = String(options.serverName || os.hostname() || 'Billing App PC');
  const lanPort = Number(options.port || DEFAULT_LAN_PORT);

  fs.mkdirSync(shopDataDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  let db = null;
  let httpServer = null;
  let udpSocket = null;
  let autoBackupTimer = null;
  let boundPort = lanPort;
  let serverStartedAt = new Date().toISOString();
  let closed = false;

  const sseClients = new Map(); // clientId -> { res, authUser, deviceId, connectedAt }
  const sseTickets = new Map(); // ticket -> { sessionRow, deviceId, expiresAt }
  const loginAttempts = new Map(); // key -> { count, lockedUntil }

  function openDatabase() {
    if (db) {
      try { db.close(); } catch {}
      db = null;
    }
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = FULL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA foreign_keys = ON;');
    initSchema();
  }

  function initSchema() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS records (
        collection TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        doc_number TEXT NOT NULL DEFAULT '',
        version INTEGER NOT NULL DEFAULT 1,
        seq INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by TEXT NOT NULL DEFAULT '',
        device_id TEXT NOT NULL DEFAULT '',
        is_deleted INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL,
        PRIMARY KEY (collection, doc_id)
      );

      CREATE INDEX IF NOT EXISTS idx_records_seq ON records (seq);
      CREATE INDEX IF NOT EXISTS idx_records_col_branch ON records (collection, branch_id);
      CREATE INDEX IF NOT EXISTS idx_records_col_docnum ON records (collection, branch_id, doc_number);
      CREATE INDEX IF NOT EXISTS idx_records_updated ON records (updated_at);

      CREATE TABLE IF NOT EXISTS processed_ops (
        op_id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL DEFAULT '',
        collection TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        result_status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users_auth (
        user_id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        assigned_branch_ids TEXT NOT NULL DEFAULT '[]',
        password_hash TEXT NOT NULL DEFAULT '',
        pin_hash TEXT NOT NULL DEFAULT '',
        legacy_hash TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        username TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        assigned_branch_ids TEXT NOT NULL DEFAULT '[]',
        device_id TEXT NOT NULL DEFAULT '',
        device_name TEXT NOT NULL DEFAULT '',
        ip_address TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_device ON sessions (device_id);

      CREATE TABLE IF NOT EXISTS authorized_devices (
        device_id TEXT PRIMARY KEY,
        device_name TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT '',
        branch_id TEXT NOT NULL DEFAULT '',
        ip_address TEXT NOT NULL DEFAULT '',
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS sync_backups (
        backup_id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        record_count INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL DEFAULT '',
        trigger TEXT NOT NULL DEFAULT 'manual',
        created_at TEXT NOT NULL
      );
    `);

    const now = new Date().toISOString();
    setMetaIfMissing('schema_version', '1', now);
    setMetaIfMissing('global_seq', '0', now);
    setMetaIfMissing('server_id', `srv-${crypto.randomBytes(6).toString('hex')}`, now);
  }

  function getMeta(key, fallback = '') {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? String(row.value) : fallback;
  }

  function setMeta(key, value, now = new Date().toISOString()) {
    db.prepare(
      `INSERT INTO meta (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(key, String(value), now);
  }

  function setMetaIfMissing(key, value, now = new Date().toISOString()) {
    db.prepare(
      'INSERT OR IGNORE INTO meta (key, value, updated_at) VALUES (?, ?, ?)'
    ).run(key, String(value), now);
  }

  function getLatestSeq() {
    const val = Number.parseInt(getMeta('global_seq', '0'), 10);
    return Number.isFinite(val) ? val : 0;
  }

  function nextSeq(now = new Date().toISOString()) {
    const next = getLatestSeq() + 1;
    setMeta('global_seq', String(next), now);
    return next;
  }

  function getRecordCount() {
    const row = db.prepare('SELECT COUNT(*) AS cnt FROM records WHERE is_deleted = 0').get();
    return Number(row?.cnt || 0);
  }

  function getModuleCounts() {
    const rows = db.prepare(
      'SELECT collection, COUNT(*) AS cnt FROM records WHERE is_deleted = 0 GROUP BY collection ORDER BY collection'
    ).all();
    const map = {};
    for (const r of rows) {
      map[r.collection] = Number(r.cnt || 0);
    }
    return map;
  }

  function runInTransaction(fn) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      try { db.exec('ROLLBACK;'); } catch {}
      throw err;
    }
  }

  function extractDocNumber(collection, data) {
    const field = UNIQUE_DOC_NUMBER_FIELDS[collection];
    if (!field || !data || typeof data !== 'object') return '';
    return String(data[field] || '').trim().toUpperCase();
  }

  function extractBranchId(collection, data) {
    if (!data || typeof data !== 'object') return '';
    if (collection === 'branches') return String(data.id || '').trim();
    return String(data.branchId || '').trim();
  }

  function syncUserAuthRecord(userObj, now = new Date().toISOString()) {
    if (!userObj || typeof userObj !== 'object' || !userObj.id) return;
    const userId = String(userObj.id).trim();
    const username = String(userObj.username || userObj.email || userId).trim();
    if (!userId || !username) return;
    const name = String(userObj.name || username).trim();
    const role = String(userObj.role || 'salesman').trim().toLowerCase();
    const branchId = String(userObj.branchId || '').trim();
    const assigned = Array.isArray(userObj.assignedBranchIds)
      ? userObj.assignedBranchIds.map((b) => String(b || '').trim()).filter(Boolean)
      : branchId
      ? [branchId]
      : [];
    const active = userObj.isDeleted || userObj.status === 'inactive' || userObj.active === false ? 0 : 1;

    const existing = db.prepare('SELECT password_hash, pin_hash, legacy_hash FROM users_auth WHERE user_id = ?').get(userId);
    let passwordHash = existing?.password_hash || '';
    let pinHash = existing?.pin_hash || '';
    let legacyHash = existing?.legacy_hash || '';

    if (typeof userObj.password === 'string' && userObj.password.trim()) {
      passwordHash = hashSecret(userObj.password.trim());
    }
    if (typeof userObj.pin === 'string' && userObj.pin.trim()) {
      pinHash = hashSecret(userObj.pin.trim());
    }
    if (typeof userObj.passwordHash === 'string' && userObj.passwordHash.startsWith('sha256_v1_')) {
      legacyHash = userObj.passwordHash;
    }

    const usernameConflict = db.prepare(
      'SELECT user_id FROM users_auth WHERE lower(username) = lower(?) AND user_id != ?'
    ).get(username, userId);
    const safeUsername = usernameConflict ? `${username}_${userId.slice(-4)}` : username;

    db.prepare(
      `INSERT INTO users_auth (
        user_id, username, name, role, branch_id, assigned_branch_ids,
        password_hash, pin_hash, legacy_hash, active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        username = excluded.username,
        name = excluded.name,
        role = excluded.role,
        branch_id = excluded.branch_id,
        assigned_branch_ids = excluded.assigned_branch_ids,
        password_hash = CASE WHEN excluded.password_hash != '' THEN excluded.password_hash ELSE users_auth.password_hash END,
        pin_hash = CASE WHEN excluded.pin_hash != '' THEN excluded.pin_hash ELSE users_auth.pin_hash END,
        legacy_hash = CASE WHEN excluded.legacy_hash != '' THEN excluded.legacy_hash ELSE users_auth.legacy_hash END,
        active = excluded.active,
        updated_at = excluded.updated_at`
    ).run(
      userId,
      safeUsername,
      name,
      role,
      branchId,
      JSON.stringify(assigned),
      passwordHash,
      pinHash,
      legacyHash,
      active,
      now
    );
  }

  function hasAnyAdminAuthUser() {
    const rows = db.prepare('SELECT role FROM users_auth WHERE active = 1').all();
    return rows.some((r) => isAdminRole(r.role));
  }

  function upsertRecordInternal(params) {
    const {
      opId,
      collection,
      docId,
      op = 'upsert',
      data,
      baseVersion,
      updatedAt,
      updatedBy = '',
      deviceId = '',
      forceRestore = false,
      allowAdminOverride = false,
    } = params;

    if (!ALLOWED_COLLECTION_SET.has(collection)) {
      return { status: 'error', error: `Unsupported collection: ${collection}`, opId, collection, docId };
    }
    const cleanDocId = String(docId || '').trim();
    if (!cleanDocId || cleanDocId.length > 180) {
      return { status: 'error', error: 'Invalid document ID.', opId, collection, docId: cleanDocId };
    }
    const now = new Date().toISOString();

    // 1. Strict idempotency check (prevents duplicate bills/transactions on Wi-Fi retry)
    if (opId) {
      const prevOp = db.prepare('SELECT seq, result_status FROM processed_ops WHERE op_id = ?').get(String(opId));
      if (prevOp) {
        return {
          status: 'duplicate_skipped',
          opId,
          collection,
          docId: cleanDocId,
          seq: Number(prevOp.seq),
        };
      }
    }

    const existing = db.prepare(
      'SELECT * FROM records WHERE collection = ? AND doc_id = ?'
    ).get(collection, cleanDocId);

    const incomingIsDelete = op === 'delete' || Boolean(data && data.isDeleted === true);
    const incomingUpdatedAt =
      typeof updatedAt === 'string' && updatedAt.trim()
        ? updatedAt.trim()
        : typeof data?.updatedAt === 'string' && data.updatedAt.trim()
        ? data.updatedAt.trim()
        : now;

    // 2. Monotonic soft-delete protection
    if (existing && Number(existing.is_deleted) === 1 && !incomingIsDelete && !forceRestore) {
      const serverPayload = safeJsonParse(existing.payload_json, null);
      return {
        status: 'conflict',
        reason: 'deleted_on_server',
        opId,
        collection,
        docId: cleanDocId,
        serverVersion: Number(existing.version),
        serverSeq: Number(existing.seq),
        serverUpdatedAt: existing.updated_at,
        serverData: serverPayload,
      };
    }

    // 3. Optimistic concurrency / conflict detection (never overwrite newer edits with stale offline writes)
    if (existing && typeof baseVersion === 'number' && baseVersion < Number(existing.version) && !allowAdminOverride) {
      const serverPayload = safeJsonParse(existing.payload_json, null);
      return {
        status: 'conflict',
        reason: 'stale_version',
        opId,
        collection,
        docId: cleanDocId,
        serverVersion: Number(existing.version),
        serverSeq: Number(existing.seq),
        serverUpdatedAt: existing.updated_at,
        serverData: serverPayload,
      };
    }

    const storedPayload =
      incomingIsDelete
        ? {
            ...(safeJsonParse(existing?.payload_json, {}) || {}),
            ...(data && typeof data === 'object' ? data : {}),
            id: cleanDocId,
            isDeleted: true,
            updatedAt: incomingUpdatedAt,
          }
        : collection === 'users'
        ? stripSecretsFromUserPayload({ ...(data || {}), id: cleanDocId, updatedAt: incomingUpdatedAt })
        : { ...(data || {}), id: collection === 'settings' ? cleanDocId : cleanDocId, updatedAt: incomingUpdatedAt };

    const branchId = extractBranchId(collection, storedPayload) || String(existing?.branch_id || '');
    const docNumber = extractDocNumber(collection, storedPayload);

    // 4. Duplicate bill / voucher number guard per (collection, branch_id)
    if (!incomingIsDelete && docNumber && UNIQUE_DOC_NUMBER_FIELDS[collection]) {
      const dupRow = db.prepare(
        `SELECT doc_id, version, seq, updated_at, payload_json FROM records
         WHERE collection = ? AND branch_id = ? AND doc_number = ? AND is_deleted = 0 AND doc_id != ?
         LIMIT 1`
      ).get(collection, branchId, docNumber, cleanDocId);
      if (dupRow) {
        return {
          status: 'conflict',
          reason: 'duplicate_doc_number',
          opId,
          collection,
          docId: cleanDocId,
          docNumber,
          serverVersion: Number(dupRow.version),
          serverSeq: Number(dupRow.seq),
          serverUpdatedAt: dupRow.updated_at,
          serverData: safeJsonParse(dupRow.payload_json, null),
        };
      }
    }

    // If incoming user contains password/pin, hash into users_auth before stripping secrets
    if (collection === 'users' && data && typeof data === 'object') {
      syncUserAuthRecord({ ...data, id: cleanDocId }, now);
    }

    const nextVersion = existing ? Number(existing.version) + 1 : 1;
    const seq = nextSeq(now);
    const payloadJson = JSON.stringify(storedPayload);

    db.prepare(
      `INSERT INTO records (
        collection, doc_id, branch_id, doc_number, version, seq,
        updated_at, updated_by, device_id, is_deleted, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(collection, doc_id) DO UPDATE SET
        branch_id = excluded.branch_id,
        doc_number = excluded.doc_number,
        version = excluded.version,
        seq = excluded.seq,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by,
        device_id = excluded.device_id,
        is_deleted = excluded.is_deleted,
        payload_json = excluded.payload_json`
    ).run(
      collection,
      cleanDocId,
      branchId,
      docNumber,
      nextVersion,
      seq,
      incomingUpdatedAt,
      String(updatedBy || ''),
      String(deviceId || ''),
      incomingIsDelete ? 1 : 0,
      payloadJson
    );

    if (opId) {
      db.prepare(
        `INSERT OR IGNORE INTO processed_ops (op_id, device_id, user_id, collection, doc_id, seq, result_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(String(opId), String(deviceId || ''), String(updatedBy || ''), collection, cleanDocId, seq, 'applied', now);
    }

    return {
      status: 'applied',
      opId,
      collection,
      docId: cleanDocId,
      branchId,
      version: nextVersion,
      seq,
      updatedAt: incomingUpdatedAt,
      isDeleted: incomingIsDelete,
      data: storedPayload,
    };
  }

  function broadcastSseEvent(eventName, payload, filterFn) {
    const encoded = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [clientId, client] of sseClients.entries()) {
      try {
        if (filterFn && !filterFn(client)) continue;
        client.res.write(encoded);
      } catch {
        try { client.res.end(); } catch {}
        sseClients.delete(clientId);
      }
    }
  }

  function broadcastAppliedChanges(changes, originDeviceId) {
    if (!Array.isArray(changes) || changes.length === 0) return;
    for (const [clientId, client] of sseClients.entries()) {
      try {
        const visible = changes.filter((c) =>
          recordVisibleToUser(c.collection, c.data, c.branchId, client.authUser)
        );
        if (visible.length === 0) continue;
        const msg = {
          type: 'delta',
          originDeviceId: originDeviceId || '',
          latestSeq: getLatestSeq(),
          changes: visible.map((c) => ({
            collection: c.collection,
            docId: c.docId,
            branchId: c.branchId,
            version: c.version,
            seq: c.seq,
            updatedAt: c.updatedAt,
            isDeleted: c.isDeleted,
            data: c.data,
          })),
        };
        client.res.write(`event: sync:delta\ndata: ${JSON.stringify(msg)}\n\n`);
      } catch {
        try { client.res.end(); } catch {}
        sseClients.delete(clientId);
      }
    }
  }

  function createSessionForUser(userRow, meta = {}) {
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    const nowIso = now.toISOString();
    const expiresIso = expires.toISOString();
    const deviceId = String(meta.deviceId || `dev-${crypto.randomBytes(4).toString('hex')}`).slice(0, 80);
    const deviceName = String(meta.deviceName || 'Mobile Device').slice(0, 120);
    const ipAddress = normalizeRemoteIp(meta.ipAddress || '').slice(0, 64);

    runInTransaction(() => {
      db.prepare(
        `INSERT INTO sessions (
          token_hash, user_id, username, name, role, branch_id, assigned_branch_ids,
          device_id, device_name, ip_address, created_at, expires_at, last_seen_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        tokenHash,
        userRow.user_id,
        userRow.username,
        userRow.name,
        userRow.role,
        userRow.branch_id || '',
        userRow.assigned_branch_ids || '[]',
        deviceId,
        deviceName,
        ipAddress,
        nowIso,
        expiresIso,
        nowIso
      );

      db.prepare(
        `INSERT INTO authorized_devices (
          device_id, device_name, user_id, username, role, branch_id, ip_address, first_seen_at, last_seen_at, revoked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        ON CONFLICT(device_id) DO UPDATE SET
          device_name = excluded.device_name,
          user_id = excluded.user_id,
          username = excluded.username,
          role = excluded.role,
          branch_id = excluded.branch_id,
          ip_address = excluded.ip_address,
          last_seen_at = excluded.last_seen_at,
          revoked = 0`
      ).run(
        deviceId,
        deviceName,
        userRow.user_id,
        userRow.username,
        userRow.role,
        userRow.branch_id || '',
        ipAddress,
        nowIso,
        nowIso
      );
    });

    return {
      token,
      expiresAt: expiresIso,
      deviceId,
      user: sanitizeUserForClient(userRow),
    };
  }

  function authenticateBearerToken(rawAuthHeader) {
    const header = String(rawAuthHeader || '');
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token || token.length < 20) return null;
    const tokenHash = sha256Hex(token);
    const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash);
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      try { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash); } catch {}
      return null;
    }
    const dev = db.prepare('SELECT revoked FROM authorized_devices WHERE device_id = ?').get(row.device_id);
    if (dev && Number(dev.revoked) === 1) {
      return null;
    }
    const userRow = db.prepare('SELECT active, role, branch_id, assigned_branch_ids FROM users_auth WHERE user_id = ?').get(row.user_id);
    if (!userRow || Number(userRow.active) !== 1) return null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresMs = Date.parse(row.expires_at) || 0;
    try {
      // Sliding renewal: keep active saved mobile sessions alive without surprise expiration
      if (expiresMs - nowMs < SESSION_TTL_MS / 2) {
        const renewedExpiresIso = new Date(nowMs + SESSION_TTL_MS).toISOString();
        db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').run(
          nowIso,
          renewedExpiresIso,
          tokenHash
        );
      } else {
        db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso, tokenHash);
      }
      db.prepare('UPDATE authorized_devices SET last_seen_at = ? WHERE device_id = ?').run(nowIso, row.device_id);
    } catch {}

    return {
      tokenHash,
      user_id: row.user_id,
      username: row.username,
      name: row.name,
      role: userRow.role || row.role,
      branch_id: userRow.branch_id || row.branch_id,
      assignedBranchIds: safeJsonParse(userRow.assigned_branch_ids || row.assigned_branch_ids, []),
      device_id: row.device_id,
      device_name: row.device_name,
    };
  }

  function pruneOldBackups() {
    try {
      const files = fs.readdirSync(backupsDir)
        .filter((f) => /^shop-backup-.*\.sqlite$/i.test(f))
        .sort();
      while (files.length > MAX_BACKUPS_RETAINED) {
        const oldest = files.shift();
        if (oldest) {
          try { fs.unlinkSync(path.join(backupsDir, oldest)); } catch {}
        }
      }
    } catch {}
  }

  function createVerifiedBackup(trigger = 'manual') {
    const safeTrigger = String(trigger || 'manual').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'manual';
    const fileName = `shop-backup-${formatBackupStamp()}-${safeTrigger}.sqlite`;
    const targetPath = path.resolve(backupsDir, fileName);
    if (!targetPath.startsWith(backupsDir + path.sep)) {
      throw new Error('Invalid backup destination path.');
    }

    // Flush WAL checkpoint before hot snapshot
    try { db.exec('PRAGMA wal_checkpoint(PASSIVE);'); } catch {}

    // VACUUM INTO creates a clean, consistent, standalone SQLite backup safely while WAL is active
    const escapedPath = targetPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}';`);

    // Verify integrity of the freshly written backup file
    const verifyDb = new DatabaseSync(targetPath, { readOnly: true });
    let integrityOk = false;
    let backupRecordCount = 0;
    try {
      const chk = verifyDb.prepare('PRAGMA integrity_check;').get();
      integrityOk = String(chk?.integrity_check || '').toLowerCase() === 'ok';
      const cnt = verifyDb.prepare('SELECT COUNT(*) AS cnt FROM records WHERE is_deleted = 0').get();
      backupRecordCount = Number(cnt?.cnt || 0);
    } finally {
      verifyDb.close();
    }

    if (!integrityOk) {
      try { fs.unlinkSync(targetPath); } catch {}
      throw new Error('Backup integrity check failed — backup aborted safely.');
    }

    const stats = fs.statSync(targetPath);
    const sha256 = hashFileSha256(targetPath);
    const now = new Date().toISOString();
    const backupId = `bkp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    db.prepare(
      `INSERT INTO sync_backups (backup_id, file_name, size_bytes, record_count, sha256, trigger, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(backupId, fileName, stats.size, backupRecordCount, sha256, safeTrigger, now);

    pruneOldBackups();

    return {
      backupId,
      fileName,
      sizeBytes: stats.size,
      recordCount: backupRecordCount,
      sha256,
      trigger: safeTrigger,
      createdAt: now,
    };
  }

  function listBackups() {
    const rows = db.prepare('SELECT * FROM sync_backups ORDER BY created_at DESC LIMIT 50').all();
    return rows.map((r) => {
      const fullPath = path.resolve(backupsDir, sanitizeBackupFileName(r.file_name));
      const exists = fullPath.startsWith(backupsDir + path.sep) && fs.existsSync(fullPath);
      return {
        backupId: r.backup_id,
        fileName: r.file_name,
        sizeBytes: Number(r.size_bytes || 0),
        recordCount: Number(r.record_count || 0),
        sha256: r.sha256,
        trigger: r.trigger,
        createdAt: r.created_at,
        exists,
      };
    });
  }

  function restoreFromBackupFile(fileName) {
    const safeName = sanitizeBackupFileName(fileName);
    if (!safeName || !safeName.toLowerCase().endsWith('.sqlite')) {
      throw new Error('Invalid SQLite backup file name.');
    }
    const sourcePath = path.resolve(backupsDir, safeName);
    if (!sourcePath.startsWith(backupsDir + path.sep) || !fs.existsSync(sourcePath)) {
      throw new Error('Backup file not found inside shop-data/backups/.');
    }

    // 1. Validate source backup integrity BEFORE touching live database
    const checkDb = new DatabaseSync(sourcePath, { readOnly: true });
    let recordCount = 0;
    try {
      const chk = checkDb.prepare('PRAGMA integrity_check;').get();
      if (String(chk?.integrity_check || '').toLowerCase() !== 'ok') {
        throw new Error('Selected backup file failed SQLite integrity check.');
      }
      const cnt = checkDb.prepare('SELECT COUNT(*) AS cnt FROM records WHERE is_deleted = 0').get();
      recordCount = Number(cnt?.cnt || 0);
    } finally {
      checkDb.close();
    }

    // 2. Mandatory pre-restore safety backup
    const safetyBackup = createVerifiedBackup('pre_restore');

    // 3. Atomically replace live SQLite file after closing active handle
    const tempPath = `${dbPath}.restoring-${Date.now()}`;
    fs.copyFileSync(sourcePath, tempPath);
    try { db.close(); } catch {}
    db = null;

    // Remove stale WAL/SHM sidecar files before swapping
    for (const suffix of ['-wal', '-shm']) {
      try {
        if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
      } catch {}
    }
    fs.renameSync(tempPath, dbPath);
    openDatabase();

    const latestSeq = getLatestSeq();
    broadcastSseEvent('sync:reset', {
      reason: 'backup_restored',
      latestSeq,
      restoredFrom: safeName,
      timestamp: new Date().toISOString(),
    });

    return {
      ok: true,
      restoredFrom: safeName,
      recordCount,
      safetyBackup: safetyBackup.fileName,
      latestSeq,
    };
  }

  function importFullSnapshotIntoSqlite(snapshotOrJson, meta = {}) {
    const parsed = typeof snapshotOrJson === 'string' ? JSON.parse(snapshotOrJson) : snapshotOrJson;
    const root = parsed?.database || parsed?.data || parsed?.snapshot || parsed?.collections || parsed;
    if (!root || typeof root !== 'object') {
      throw new Error('Invalid database snapshot payload.');
    }

    // Create a safety backup if DB already contains records
    let safetyBackup = null;
    if (getRecordCount() > 0 && meta.skipBackup !== true) {
      try {
        safetyBackup = createVerifiedBackup('pre_seed');
      } catch {}
    }

    const applied = [];
    const conflicts = [];
    const now = new Date().toISOString();

    runInTransaction(() => {
      if (root.settings && typeof root.settings === 'object' && !Array.isArray(root.settings)) {
        const res = upsertRecordInternal({
          collection: 'settings',
          docId: 'general',
          data: root.settings,
          updatedAt: root.settings.updatedAt || now,
          updatedBy: meta.updatedBy || 'pc-host',
          deviceId: meta.deviceId || 'pc-host',
          allowAdminOverride: Boolean(meta.allowAdminOverride),
        });
        if (res.status === 'applied') applied.push(res);
      }

      for (const [key, val] of Object.entries(root)) {
        if (!Array.isArray(val)) continue;
        const collection = EXPORT_KEY_TO_COLLECTION[key] || (ALLOWED_COLLECTION_SET.has(key) ? key : '');
        if (!collection) continue;

        for (const item of val) {
          if (!item || typeof item !== 'object') continue;
          const docId = String(item.id || '').trim();
          if (!docId) continue;
          const res = upsertRecordInternal({
            collection,
            docId,
            data: item,
            updatedAt: item.updatedAt || now,
            updatedBy: meta.updatedBy || 'pc-host',
            deviceId: meta.deviceId || 'pc-host',
            allowAdminOverride: Boolean(meta.allowAdminOverride),
          });
          if (res.status === 'applied') applied.push(res);
          else if (res.status === 'conflict') conflicts.push(res);
        }
      }
    });

    if (applied.length > 0) {
      broadcastAppliedChanges(applied, meta.deviceId || 'pc-host');
    }

    return {
      ok: true,
      appliedCount: applied.length,
      conflictCount: conflicts.length,
      totalRecords: getRecordCount(),
      latestSeq: getLatestSeq(),
      safetyBackup: safetyBackup ? safetyBackup.fileName : '',
    };
  }

  function migrateLegacySyncFileIfNeeded() {
    if (getMeta('legacy_migrated_v1', '') === '1') return;
    if (getRecordCount() > 0) {
      setMeta('legacy_migrated_v1', '1');
      return;
    }
    if (!fs.existsSync(legacySyncFile)) {
      return;
    }
    try {
      const raw = fs.readFileSync(legacySyncFile, 'utf8');
      const parsed = JSON.parse(raw);
      const collections = parsed?.collections || parsed;
      if (!collections || typeof collections !== 'object' || Object.keys(collections).length === 0) {
        return;
      }
      // Save verbatim pre-migration copy inside shop-data/backups/ — NEVER delete legacy file!
      const preMigCopy = path.join(backupsDir, `pre-migration-legacy-${formatBackupStamp()}.json`);
      fs.writeFileSync(preMigCopy, raw, 'utf8');

      importFullSnapshotIntoSqlite(
        { collections },
        { updatedBy: 'auto-migration', deviceId: 'pc-migration', skipBackup: true, allowAdminOverride: true }
      );
      setMeta('legacy_migrated_v1', '1');
    } catch {
      // Non-fatal: keep legacy file completely untouched for retry/inspection
    }
  }

  function handleCheckLoginRateLimit(key) {
    const now = Date.now();
    if (loginAttempts.size > 1000) {
      for (const [k, v] of loginAttempts.entries()) {
        if (now >= (v.lockedUntil || 0) && v.count < LOGIN_MAX_ATTEMPTS) loginAttempts.delete(k);
      }
    }
    const entry = loginAttempts.get(key);
    if (entry && entry.lockedUntil && now < entry.lockedUntil) {
      return {
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      };
    }
    return { locked: false, retryAfterSec: 0 };
  }

  function recordLoginResult(key, success) {
    if (success) {
      loginAttempts.delete(key);
      return;
    }
    const now = Date.now();
    const prev = loginAttempts.get(key);
    const baseCount = prev && prev.lockedUntil && now >= prev.lockedUntil ? 0 : (prev?.count || 0);
    const nextCount = baseCount + 1;
    if (nextCount >= LOGIN_MAX_ATTEMPTS) {
      loginAttempts.set(key, { count: nextCount, lockedUntil: now + LOGIN_LOCKOUT_MS });
    } else {
      loginAttempts.set(key, { count: nextCount, lockedUntil: 0 });
    }
  }

  function pullChanges(authUser, sinceSeqRaw, limitRaw) {
    const sinceSeq = Math.max(0, Number.parseInt(String(sinceSeqRaw || '0'), 10) || 0);
    const limit = Math.max(1, Math.min(2000, Number.parseInt(String(limitRaw || '500'), 10) || 500));

    const rows = db.prepare(
      'SELECT * FROM records WHERE seq > ? ORDER BY seq ASC LIMIT ?'
    ).all(sinceSeq, limit + 1);

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    let nextSeqCursor = sinceSeq;
    const changes = [];

    for (const row of slice) {
      nextSeqCursor = Math.max(nextSeqCursor, Number(row.seq));
      const payload = safeJsonParse(row.payload_json, null);
      if (!recordVisibleToUser(row.collection, payload, row.branch_id, authUser)) {
        continue;
      }
      changes.push({
        collection: row.collection,
        docId: row.doc_id,
        branchId: row.branch_id,
        version: Number(row.version),
        seq: Number(row.seq),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
        deviceId: row.device_id,
        isDeleted: Number(row.is_deleted) === 1,
        data: payload,
      });
    }

    return {
      ok: true,
      sinceSeq,
      nextSeq: nextSeqCursor,
      latestSeq: getLatestSeq(),
      hasMore,
      changes,
    };
  }

  function pushOps(authUser, deviceId, ops) {
    if (!Array.isArray(ops)) {
      throw new Error('ops must be an array.');
    }
    if (ops.length > 500) {
      throw new Error('Batch size exceeds 500 operations limit.');
    }

    const applied = [];
    const duplicates = [];
    const conflicts = [];
    const rejected = [];

    runInTransaction(() => {
      for (const rawOp of ops) {
        if (!rawOp || typeof rawOp !== 'object') continue;
        const collection = String(rawOp.collection || '').trim();
        const docId = String(rawOp.docId || rawOp.data?.id || '').trim();
        const opId = rawOp.opId ? String(rawOp.opId).trim().slice(0, 128) : '';
        const op = rawOp.op === 'delete' ? 'delete' : 'upsert';

        if (!ALLOWED_COLLECTION_SET.has(collection)) {
          rejected.push({ opId, collection, docId, error: 'unsupported_collection' });
          continue;
        }
        if (ADMIN_ONLY_WRITE_COLLECTIONS.has(collection) && !isAdminRole(authUser.role)) {
          rejected.push({ opId, collection, docId, error: 'admin_required' });
          continue;
        }
        if (!isAdminRole(authUser.role) && String(authUser.role).toLowerCase() === 'supervisor') {
          rejected.push({ opId, collection, docId, error: 'read_only_role' });
          continue;
        }

        // Enforce strict branch isolation for non-admin clients
        let payloadData = rawOp.data && typeof rawOp.data === 'object' ? { ...rawOp.data } : undefined;
        if (!isAdminRole(authUser.role) && BRANCH_SCOPED_COLLECTIONS.has(collection)) {
          const lockedBr = String(authUser.branch_id || '').trim();
          const targetBr = String(payloadData?.branchId || '').trim();
          if (targetBr && !canUserAccessBranch(authUser, targetBr)) {
            rejected.push({ opId, collection, docId, error: 'branch_forbidden' });
            continue;
          }
          if (!targetBr && lockedBr && payloadData) {
            payloadData.branchId = lockedBr;
          }
          const existingRow = db.prepare('SELECT branch_id FROM records WHERE collection = ? AND doc_id = ?').get(collection, docId);
          if (existingRow && existingRow.branch_id && !canUserAccessBranch(authUser, existingRow.branch_id)) {
            rejected.push({ opId, collection, docId, error: 'branch_forbidden' });
            continue;
          }
        }

        const res = upsertRecordInternal({
          opId,
          collection,
          docId,
          op,
          data: payloadData,
          baseVersion: typeof rawOp.baseVersion === 'number' ? rawOp.baseVersion : undefined,
          updatedAt: rawOp.updatedAt,
          updatedBy: authUser.user_id,
          deviceId: deviceId || authUser.device_id,
          forceRestore: Boolean(rawOp.forceRestore && isAdminRole(authUser.role)),
        });

        if (res.status === 'applied') applied.push(res);
        else if (res.status === 'duplicate_skipped') duplicates.push(res);
        else if (res.status === 'conflict') conflicts.push(res);
        else rejected.push(res);
      }
    });

    if (applied.length > 0) {
      broadcastAppliedChanges(applied, deviceId || authUser.device_id);
    }

    return {
      ok: true,
      latestSeq: getLatestSeq(),
      appliedCount: applied.length,
      duplicateCount: duplicates.length,
      conflictCount: conflicts.length,
      rejectedCount: rejected.length,
      applied: applied.map((a) => ({
        opId: a.opId,
        collection: a.collection,
        docId: a.docId,
        version: a.version,
        seq: a.seq,
        updatedAt: a.updatedAt,
      })),
      duplicates,
      conflicts,
      rejected,
    };
  }

  function getServerStatus(authUser) {
    let dbSizeBytes = 0;
    try {
      if (fs.existsSync(dbPath)) dbSizeBytes = fs.statSync(dbPath).size;
    } catch {}
    const backups = listBackups();
    const devices = isAdminRole(authUser?.role)
      ? db.prepare('SELECT * FROM authorized_devices ORDER BY last_seen_at DESC LIMIT 100').all().map((d) => ({
          deviceId: d.device_id,
          deviceName: d.device_name,
          userId: d.user_id,
          username: d.username,
          role: d.role,
          branchId: d.branch_id,
          ipAddress: d.ip_address,
          firstSeenAt: d.first_seen_at,
          lastSeenAt: d.last_seen_at,
          revoked: Number(d.revoked) === 1,
        }))
      : [];

    return {
      ok: true,
      serverId: getMeta('server_id', ''),
      serverName,
      version: appVersion,
      storageEngine: 'sqlite-wal',
      shopDataDir,
      dbPath,
      dbSizeBytes,
      port: boundPort,
      lanAddresses: getLocalLanAddresses().map((i) => ({
        ...i,
        url: `http://${i.address}:${boundPort}`,
      })),
      latestSeq: getLatestSeq(),
      totalRecords: getRecordCount(),
      moduleCounts: getModuleCounts(),
      connectedClients: sseClients.size,
      backupCount: backups.length,
      lastBackup: backups[0] || null,
      requiresSetup: !hasAnyAdminAuthUser(),
      startedAt: serverStartedAt,
      devices,
    };
  }

  function listDevices() {
    return db.prepare('SELECT * FROM authorized_devices ORDER BY last_seen_at DESC LIMIT 100').all().map((d) => ({
      deviceId: d.device_id,
      deviceName: d.device_name,
      userId: d.user_id,
      username: d.username,
      role: d.role,
      branchId: d.branch_id,
      ipAddress: d.ip_address,
      firstSeenAt: d.first_seen_at,
      lastSeenAt: d.last_seen_at,
      revoked: Number(d.revoked) === 1,
    }));
  }

  function revokeDevice(deviceId) {
    const cleanId = String(deviceId || '').trim();
    if (!cleanId) return { ok: false, error: 'Missing deviceId.' };
    runInTransaction(() => {
      db.prepare('UPDATE authorized_devices SET revoked = 1 WHERE device_id = ?').run(cleanId);
      db.prepare('DELETE FROM sessions WHERE device_id = ?').run(cleanId);
    });
    for (const [clientId, client] of sseClients.entries()) {
      if (client.deviceId === cleanId) {
        try {
          client.res.write(`event: sync:revoked\ndata: ${JSON.stringify({ reason: 'device_revoked' })}\n\n`);
          client.res.end();
        } catch {}
        sseClients.delete(clientId);
      }
    }
    return { ok: true, deviceId: cleanId };
  }

  function getPublicDiscoverInfo() {
    return {
      ok: true,
      service: 'billing-app-lan-server',
      serverId: getMeta('server_id', ''),
      serverName,
      version: appVersion,
      port: boundPort,
      lanAddresses: getLocalLanAddresses().map((i) => ({
        ...i,
        url: `http://${i.address}:${boundPort}`,
      })),
      requiresSetup: !hasAnyAdminAuthUser(),
      latestSeq: getLatestSeq(),
      timestamp: new Date().toISOString(),
    };
  }

  function applyCorsHeaders(req, res) {
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id, X-Device-Name');
    }
  }

  function sendJson(res, status, body) {
    if (res.headersSent) return;
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(body));
  }

  function readJsonBody(req) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return Promise.resolve(req.body);
    }
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_JSON_BODY_BYTES) {
          reject(new Error('Payload exceeds 50 MB limit.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Invalid JSON request body.'));
        }
      });
      req.on('error', reject);
    });
  }

  /**
   * Unified request handler for `/api/lan/*`.
   * Returns `true` if the request was handled, `false` otherwise.
   */
  async function handleHttpRequest(req, res) {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
    } catch {
      return false;
    }

    const pathname = parsedUrl.pathname;
    if (!pathname.startsWith('/api/lan/')) return false;

    const remoteIp = normalizeRemoteIp(req.socket?.remoteAddress || '');
    if (!isPrivateLanIp(remoteIp)) {
      sendJson(res, 403, { ok: false, error: 'Access denied: Local Shop Wi-Fi / LAN only.' });
      return true;
    }

    applyCorsHeaders(req, res);
    const method = String(req.method || 'GET').toUpperCase();

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    try {
      // 1. Public LAN Discovery (NO business data exposed)
      if (pathname === '/api/lan/discover' && method === 'GET') {
        sendJson(res, 200, getPublicDiscoverInfo());
        return true;
      }

      // 2. First-Run Admin Claim (only succeeds when zero active admins exist)
      if (pathname === '/api/lan/auth/setup-admin' && method === 'POST') {
        if (hasAnyAdminAuthUser()) {
          sendJson(res, 409, { ok: false, error: 'Admin account is already configured on this PC server.' });
          return true;
        }
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '').trim();
        const pin = String(body.pin || '').trim();
        const name = String(body.name || username || 'Admin').trim().slice(0, 100);
        const branchId = String(body.branchId || 'br-offline-001').trim().slice(0, 80);

        if (username.length < 3 || username.length > 60) {
          sendJson(res, 400, { ok: false, error: 'Username must be between 3 and 60 characters.' });
          return true;
        }
        if (password.length < 4 && pin.length < 4) {
          sendJson(res, 400, { ok: false, error: 'Provide a password or PIN with at least 4 characters.' });
          return true;
        }

        const now = new Date().toISOString();
        const userId = `usr-admin-${crypto.randomBytes(4).toString('hex')}`;
        runInTransaction(() => {
          db.prepare(
            `INSERT INTO users_auth (
              user_id, username, name, role, branch_id, assigned_branch_ids,
              password_hash, pin_hash, legacy_hash, active, updated_at
            ) VALUES (?, ?, ?, 'super_admin', ?, ?, ?, ?, '', 1, ?)`
          ).run(
            userId,
            username,
            name,
            branchId,
            JSON.stringify(['ALL']),
            password ? hashSecret(password) : '',
            pin ? hashSecret(pin) : '',
            now
          );
        });
        const userRow = db.prepare('SELECT * FROM users_auth WHERE user_id = ?').get(userId);
        const session = createSessionForUser(userRow, {
          deviceId: body.deviceId || req.headers['x-device-id'],
          deviceName: body.deviceName || req.headers['x-device-name'] || 'PC Admin',
          ipAddress: remoteIp,
        });
        sendJson(res, 201, {
          ok: true,
          ...session,
          serverId: getMeta('server_id', ''),
          latestSeq: getLatestSeq(),
        });
        return true;
      }

      // 3. Username + Password / PIN Login
      if (pathname === '/api/lan/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const pin = String(body.pin || '');
        const secret = password || pin;

        if (!username || !secret) {
          sendJson(res, 400, { ok: false, error: 'Username and password or PIN are required.' });
          return true;
        }

        const rateKey = `${remoteIp}::${username.toLowerCase()}`;
        const rateCheck = handleCheckLoginRateLimit(rateKey);
        if (rateCheck.locked) {
          sendJson(res, 429, {
            ok: false,
            error: `Too many failed login attempts. Try again in ${rateCheck.retryAfterSec}s.`,
            retryAfterSec: rateCheck.retryAfterSec,
          });
          return true;
        }

        const userRow = db.prepare(
          'SELECT * FROM users_auth WHERE lower(username) = lower(?) AND active = 1'
        ).get(username);

        let valid = false;
        if (userRow) {
          if (password && userRow.password_hash && verifySecretHash(password, userRow.password_hash)) {
            valid = true;
          } else if (pin && userRow.pin_hash && verifySecretHash(pin, userRow.pin_hash)) {
            valid = true;
          } else if (secret && userRow.password_hash && verifySecretHash(secret, userRow.password_hash)) {
            valid = true;
          } else if (secret && userRow.pin_hash && verifySecretHash(secret, userRow.pin_hash)) {
            valid = true;
          } else if (secret && userRow.legacy_hash && userRow.legacy_hash === legacyClientHashSync(secret)) {
            // Upgrade legacy hash transparently to salted scrypt on successful login
            valid = true;
            try {
              const upgraded = hashSecret(secret);
              db.prepare('UPDATE users_auth SET password_hash = ?, legacy_hash = ?, updated_at = ? WHERE user_id = ?').run(
                upgraded,
                '',
                new Date().toISOString(),
                userRow.user_id
              );
            } catch {}
          }
        }

        recordLoginResult(rateKey, valid);
        if (!valid) {
          sendJson(res, 401, { ok: false, error: 'Invalid username or password / PIN.' });
          return true;
        }

        const session = createSessionForUser(userRow, {
          deviceId: body.deviceId || req.headers['x-device-id'],
          deviceName: body.deviceName || req.headers['x-device-name'] || 'Mobile Device',
          ipAddress: remoteIp,
        });
        sendJson(res, 200, {
          ok: true,
          ...session,
          serverId: getMeta('server_id', ''),
          latestSeq: getLatestSeq(),
        });
        return true;
      }

      // 4. Short-lived SSE Event Stream via single-use ticket (no Bearer token in URL!)
      if (pathname === '/api/lan/events' && method === 'GET') {
        const ticket = String(parsedUrl.searchParams.get('ticket') || '').trim();
        const ticketEntry = sseTickets.get(ticket);
        sseTickets.delete(ticket);
        if (!ticketEntry || Date.now() > ticketEntry.expiresAt) {
          sendJson(res, 401, { ok: false, error: 'Invalid or expired live sync ticket.' });
          return true;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        const clientId = `sse-${crypto.randomBytes(6).toString('hex')}`;
        sseClients.set(clientId, {
          res,
          authUser: ticketEntry.sessionRow,
          deviceId: ticketEntry.deviceId,
          connectedAt: new Date().toISOString(),
        });

        res.write(`event: sync:ready\ndata: ${JSON.stringify({ latestSeq: getLatestSeq(), serverId: getMeta('server_id', '') })}\n\n`);

        const pingTimer = setInterval(() => {
          try {
            res.write(`: ping ${Date.now()}\n\n`);
          } catch {
            clearInterval(pingTimer);
            sseClients.delete(clientId);
          }
        }, 20000);

        req.on('close', () => {
          clearInterval(pingTimer);
          sseClients.delete(clientId);
        });
        return true;
      }

      // All remaining endpoints require valid Bearer session auth
      const authUser = authenticateBearerToken(req.headers.authorization);
      if (!authUser) {
        sendJson(res, 401, { ok: false, error: 'Authentication required. Sign in to the PC server first.' });
        return true;
      }

      if (pathname === '/api/lan/events/ticket' && method === 'POST') {
        // Prune expired tickets
        const nowMs = Date.now();
        for (const [k, v] of sseTickets.entries()) {
          if (nowMs > v.expiresAt) sseTickets.delete(k);
        }
        const ticket = crypto.randomBytes(24).toString('base64url');
        sseTickets.set(ticket, {
          sessionRow: authUser,
          deviceId: authUser.device_id,
          expiresAt: nowMs + SSE_TICKET_TTL_MS,
        });
        sendJson(res, 200, { ok: true, ticket, expiresInSec: 30 });
        return true;
      }

      if (pathname === '/api/lan/auth/me' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          user: {
            id: authUser.user_id,
            username: authUser.username,
            name: authUser.name,
            role: authUser.role,
            branchId: authUser.branch_id,
            assignedBranchIds: authUser.assignedBranchIds,
          },
          deviceId: authUser.device_id,
          serverId: getMeta('server_id', ''),
          latestSeq: getLatestSeq(),
        });
        return true;
      }

      if (pathname === '/api/lan/auth/logout' && method === 'POST') {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(authUser.tokenHash);
        sendJson(res, 200, { ok: true });
        return true;
      }

      if (pathname === '/api/lan/status' && method === 'GET') {
        sendJson(res, 200, getServerStatus(authUser));
        return true;
      }

      if (pathname === '/api/lan/pull' && method === 'GET') {
        const sinceSeq = parsedUrl.searchParams.get('sinceSeq') || '0';
        const limit = parsedUrl.searchParams.get('limit') || '500';
        sendJson(res, 200, pullChanges(authUser, sinceSeq, limit));
        return true;
      }

      if (pathname === '/api/lan/push' && method === 'POST') {
        const body = await readJsonBody(req);
        const deviceId = String(body.deviceId || req.headers['x-device-id'] || authUser.device_id || '').slice(0, 80);
        const result = pushOps(authUser, deviceId, body.ops);
        sendJson(res, 200, result);
        return true;
      }

      // Admin-only routes
      if (!isAdminRole(authUser.role)) {
        sendJson(res, 403, { ok: false, error: 'Admin role is required for this server action.' });
        return true;
      }

      if (pathname === '/api/lan/seed-from-pc' && method === 'POST') {
        const body = await readJsonBody(req);
        const snapshot = body.snapshot || body.json || body;
        const result = importFullSnapshotIntoSqlite(snapshot, {
          updatedBy: authUser.user_id,
          deviceId: authUser.device_id || 'pc-host',
          allowAdminOverride: Boolean(body.force),
        });
        sendJson(res, 200, result);
        return true;
      }

      if (pathname === '/api/lan/backups' && method === 'GET') {
        sendJson(res, 200, { ok: true, backups: listBackups() });
        return true;
      }

      if (pathname === '/api/lan/backups/create' && method === 'POST') {
        const backup = createVerifiedBackup('manual');
        sendJson(res, 200, { ok: true, backup });
        return true;
      }

      if (pathname === '/api/lan/backups/restore' && method === 'POST') {
        const body = await readJsonBody(req);
        const resRestore = restoreFromBackupFile(body.fileName);
        sendJson(res, 200, resRestore);
        return true;
      }

      if (pathname === '/api/lan/devices' && method === 'GET') {
        sendJson(res, 200, { ok: true, devices: listDevices() });
        return true;
      }

      if (pathname === '/api/lan/devices/revoke' && method === 'POST') {
        const body = await readJsonBody(req);
        sendJson(res, 200, revokeDevice(body.deviceId));
        return true;
      }

      sendJson(res, 404, { ok: false, error: 'LAN API endpoint not found.' });
      return true;
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || 'Internal LAN sync error.' });
      return true;
    }
  }

  function startUdpDiscoveryBeacon() {
    if (options.enableUdpDiscovery === false) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('message', (msg, rinfo) => {
        try {
          if (!isPrivateLanIp(rinfo.address)) return;
          const text = msg.toString('utf8').trim();
          if (text !== DISCOVERY_MAGIC) return;
          const reply = Buffer.from(
            JSON.stringify({
              service: 'billing-app-lan-server',
              serverName,
              version: appVersion,
              port: boundPort,
              lanAddresses: getLocalLanAddresses().map((i) => i.address),
            })
          );
          sock.send(reply, rinfo.port, rinfo.address);
        } catch {}
      });
      sock.on('error', () => {
        try { sock.close(); } catch {}
        udpSocket = null;
      });
      sock.bind(DEFAULT_DISCOVERY_PORT, '0.0.0.0');
      udpSocket = sock;
    } catch {
      udpSocket = null;
    }
  }

  function startAutoBackupSchedule() {
    if (options.enableAutoBackup === false) return;
    if (autoBackupTimer) clearInterval(autoBackupTimer);
    autoBackupTimer = setInterval(() => {
      if (closed || !db) return;
      try {
        if (getRecordCount() > 0) {
          createVerifiedBackup('auto_6h');
        }
      } catch {}
    }, AUTO_BACKUP_INTERVAL_MS);
    if (typeof autoBackupTimer.unref === 'function') {
      autoBackupTimer.unref();
    }
  }

  const STATIC_MIME_TYPES = Object.freeze({
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.cjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
  });

  function resolveSafeStaticFilePath(rootDir, requestPathname) {
    let decoded;
    try {
      decoded = decodeURIComponent(requestPathname);
    } catch {
      return null;
    }
    const normalized = path.posix.normalize('/' + decoded).replace(/^\/+/, '');
    const resolved = path.resolve(rootDir, normalized);
    const rootWithSep = rootDir.endsWith(path.sep) ? rootDir : rootDir + path.sep;
    if (resolved !== rootDir && !resolved.startsWith(rootWithSep)) {
      return null;
    }
    return resolved;
  }

  function tryServeStaticWebApp(req, res, resolveDistDir) {
    const method = String(req.method || 'GET').toUpperCase();
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
    } catch {
      return false;
    }

    const pathname = parsedUrl.pathname;

    // Lightweight LAN health check
    if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, {
        ok: true,
        service: 'billing-app-lan-server',
        version: appVersion,
        port: boundPort,
        timestamp: new Date().toISOString(),
      });
      return true;
    }

    // Never fall back to HTML for unknown /api/* endpoints
    if (pathname.startsWith('/api/')) {
      return false;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return false;
    }

    const distDir = resolveDistDir();
    if (!distDir) return false;
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) return false;

    const candidate = resolveSafeStaticFilePath(distDir, pathname === '/' ? '/index.html' : pathname);
    let targetFile = null;
    if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      targetFile = candidate;
    } else if (!path.extname(pathname)) {
      // Single-page application fallback so mobile routes load Billing App cleanly
      targetFile = indexHtmlPath;
    }

    if (!targetFile) {
      return false;
    }

    const ext = path.extname(targetFile).toLowerCase();
    const contentType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
    const isHashedAsset = pathname.startsWith('/assets/') && ext !== '.html';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    });

    if (method === 'HEAD') {
      res.end();
      return true;
    }

    const stream = fs.createReadStream(targetFile);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
    return true;
  }

  function startStandaloneHttpServer(listenOptions = {}) {
    const port = listenOptions.port !== undefined ? Number(listenOptions.port) : lanPort;
    const host = listenOptions.host || '0.0.0.0';
    const defaultDistDir = listenOptions.distDir
      ? path.resolve(listenOptions.distDir)
      : path.resolve(__dirname, '..', 'dist');
    const resolveDistDir =
      typeof listenOptions.getDistDir === 'function'
        ? () => {
            try {
              const dir = listenOptions.getDistDir();
              return dir ? path.resolve(dir) : defaultDistDir;
            } catch {
              return defaultDistDir;
            }
          }
        : () => defaultDistDir;

    httpServer = http.createServer((req, res) => {
      const remoteIp = normalizeRemoteIp(req.socket?.remoteAddress || '');
      if (!isPrivateLanIp(remoteIp)) {
        sendJson(res, 403, { ok: false, error: 'Access denied: Private Shop Wi-Fi / LAN only.' });
        return;
      }
      void handleHttpRequest(req, res).then((handled) => {
        if (handled) return;
        if (tryServeStaticWebApp(req, res, resolveDistDir)) return;
        sendJson(res, 404, { ok: false, error: 'Not Found' });
      });
    });

    return new Promise((resolve, reject) => {
      const onError = (err) => {
        httpServer.off('listening', onListening);
        if (err && err.code === 'EADDRINUSE' && port !== 0 && listenOptions.allowFallbackPort !== false) {
          httpServer.listen(0, host);
          return;
        }
        reject(err);
      };
      const onListening = () => {
        httpServer.off('error', onError);
        const addr = httpServer.address();
        boundPort = typeof addr === 'object' && addr ? addr.port : port;
        startUdpDiscoveryBeacon();
        resolve({
          port: boundPort,
          lanAddresses: getLocalLanAddresses().map((i) => ({
            ...i,
            url: `http://${i.address}:${boundPort}`,
          })),
        });
      };
      httpServer.once('error', onError);
      httpServer.once('listening', onListening);
      httpServer.listen(port, host);
    });
  }

  async function close() {
    closed = true;
    if (autoBackupTimer) {
      clearInterval(autoBackupTimer);
      autoBackupTimer = null;
    }
    for (const [clientId, client] of sseClients.entries()) {
      try { client.res.end(); } catch {}
      sseClients.delete(clientId);
    }
    if (udpSocket) {
      try { udpSocket.close(); } catch {}
      udpSocket = null;
    }
    if (httpServer) {
      await new Promise((resolve) => {
        try {
          httpServer.close(() => resolve());
        } catch {
          resolve();
        }
      });
      httpServer = null;
    }
    if (db) {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {}
      try { db.close(); } catch {}
      db = null;
    }
  }

  // Initialize SQLite immediately + migrate legacy JSON if present + schedule automatic backups
  openDatabase();
  migrateLegacySyncFileIfNeeded();
  startAutoBackupSchedule();

  return {
    shopDataDir,
    backupsDir,
    dbPath,
    get port() { return boundPort; },
    handleHttpRequest,
    startStandaloneHttpServer,
    attachToExpressApp: (app) => {
      app.use('/api/lan', (req, res, next) => {
        const origUrl = req.originalUrl || req.url;
        const prevUrl = req.url;
        req.url = origUrl;
        void handleHttpRequest(req, res).then((handled) => {
          req.url = prevUrl;
          if (!handled) next();
        }).catch((err) => {
          req.url = prevUrl;
          next(err);
        });
      });
    },
    getPublicDiscoverInfo,
    getServerStatus: () => getServerStatus({ role: 'super_admin' }),
    createVerifiedBackup,
    listBackups,
    restoreFromBackupFile,
    importFullSnapshotIntoSqlite,
    listDevices,
    revokeDevice,
    pushOps,
    pullChanges,
    getLatestSeq,
    getRecordCount,
    getModuleCounts,
    syncUserAuthRecord,
    hasAnyAdminAuthUser,
    close,
  };
}

module.exports = {
  createLanSyncEngine,
  isPrivateLanIp,
  isLoopbackIp,
  getLocalLanAddresses,
  DEFAULT_LAN_PORT,
  DEFAULT_DISCOVERY_PORT,
  SYNC_COLLECTIONS,
  DISCOVERY_MAGIC,
};
