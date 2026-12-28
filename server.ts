import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectServerMdbCapabilities,
  extractMdbBufferOnServer,
  MAX_MDB_UPLOAD_BYTES,
} from './server/mdbExtractor';
import {
  isLegacyDummyBranch,
  isLegacyDummyEmployee,
} from './src/utils/dummySeedGuard';
import {
  APP_BUILD_NUMBER,
  APP_RELEASE_DATE,
  APP_RELEASE_NOTES,
  APP_VERSION,
} from './src/config/appVersion';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const offlineUpdater = require('./electron/offlineUpdater.cjs');
const networkPrinter = require('./electron/networkPrinter.cjs');
const { createLanSyncEngine } = require('./electron/lanSyncServer.cjs');

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const DATA_DIR = path.resolve(__dirname, '.erp-data');
const CLOUD_STATUS_FILE = path.join(DATA_DIR, 'admin-cloud.json');
const SYNC_STATE_FILE = path.join(DATA_DIR, 'sync-state.json');
const MIGRATION_REPORTS_DIR = path.join(DATA_DIR, 'migration-reports');
const SERVER_UPDATES_DIR = path.join(DATA_DIR, 'software-updates');
const MAX_OFFLINE_ZIP_UPLOAD_BYTES = 180 * 1024 * 1024;

const ALLOWED_SYNC_COLLECTIONS = new Set([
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
  'documents',
  'cloud_backups',
  'recovery_logs',
  'audit_logs',
  'erp_audit_logs',
  'login_history',
  'branch_presence',
  'staff_notifications',
  'password_requests',
  'import_logs',
  'system_settings',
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
]);

const BRANCH_SCOPED_RELAY_KEYS = new Set([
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
  'driver_collections',
  'driver_collection_tasks',
  'warranty_collection_tasks',
  'sales_returns',
  'purchase_returns',
  'warranty_tickets',
  'cashbook',
  'daily_cash',
  'stock_adjustments',
  'stock_check_sessions',
  'stock_shortage_bills',
  'attendance',
  'advances',
  'salaries',
  'documents',
  'password_requests',
  'branch_presence',
  'audit_logs',
  'login_history',
  'shop_money_access',
  'warranty_diary_entries',
  'warranty_diary_contacts',
  'branch_cash_collections',
  'daily_cash_vouchers',
]);

const PORTAL_ALL_OR_BRANCH_RELAY_KEYS = new Set([
  'store_accounts',
  'store_payments',
  'store_purchase_bills',
  'store_settlements',
  'portal_activity_logs',
]);

const ADMIN_ONLY_WRITE_RELAY_KEYS = new Set([
  'users',
  'custom_roles',
  'system_settings',
  'erp_audit_logs',
  'import_logs',
  'recovery_logs',
]);

const PROTECTED_GMAIL_SETTINGS_KEYS = [
  'adminCloudConnected',
  'adminCloudEmail',
  'adminCloudConnectedAt',
  'adminCloudConnectedBy',
  'adminCloudRevokedNotice',
  'adminBackupEmail',
  'recoveryEmail',
  'autoDailyBackupEnabled',
  'autoWeeklyBackupEnabled',
  'googleDriveConnected',
  'googleDriveFolderId',
  'googleDriveFolderName',
];

function isAdminSyncRole(roleRaw: string | undefined): boolean {
  const r = String(roleRaw || '').trim().toLowerCase();
  return r === 'super_admin' || r === 'owner' || r === 'branch_admin' || r === 'admin';
}

const ALLOWED_LOCAL_UPDATE_ROLES = new Set([
  'super_admin',
  'owner',
  'branch_admin',
  'admin',
  'branch_manager',
  'supervisor',
  'salesman',
  'cashier',
  'technician',
  'accountant',
  'storekeeper',
  'staff',
  'driver',
]);

function isAuthorizedLocalUpdateRole(roleRaw: string | undefined): boolean {
  const r = String(roleRaw || '').trim().toLowerCase();
  return ALLOWED_LOCAL_UPDATE_ROLES.has(r);
}

function resolveRequestBranchScope(
  req: express.Request,
  verified: VerifiedFirebaseToken | null
): { isRestricted: boolean; branchId: string } {
  const roleHeader = typeof req.headers['x-erp-role'] === 'string' ? req.headers['x-erp-role'].trim() : '';
  const branchHeader = typeof req.headers['x-erp-branch-id'] === 'string' ? req.headers['x-erp-branch-id'].trim() : '';
  const cleanBranch = branchHeader && branchHeader !== 'ALL' ? branchHeader : '';
  // Fail-closed: omitting x-erp-role never grants global admin scope
  if (!roleHeader) {
    return { isRestricted: true, branchId: '' };
  }
  // Global unrestricted scope requires BOTH an admin role header AND a verified non-anonymous Admin Firebase token
  if (isAdminSyncRole(roleHeader) && isVerifiedAdminFirebaseToken(verified)) {
    return { isRestricted: false, branchId: branchHeader };
  }
  return { isRestricted: true, branchId: cleanBranch };
}

function itemBelongsToBranch(key: string, item: any, branchId: string): boolean {
  if (!item || typeof item !== 'object') return false;
  if (BRANCH_SCOPED_RELAY_KEYS.has(key)) {
    return String(item.branchId || '').trim() === branchId;
  }
  if (key === 'parties') {
    return item.id === 'party-cash' || item.isSharedSupplier === true || String(item.branchId || '').trim() === branchId;
  }
  if (key === 'no_stock_services' || PORTAL_ALL_OR_BRANCH_RELAY_KEYS.has(key)) {
    const br = String(item.branchId || '').trim();
    return !br || br === 'ALL' || br === branchId;
  }
  return true;
}

function filterCollectionsForBranch(collections: Record<string, any>, branchId: string): Record<string, any> {
  const filtered: Record<string, any> = {};
  for (const [key, val] of Object.entries(collections || {})) {
    if (key === 'erp_audit_logs' || key === 'import_logs' || key === 'recovery_logs') {
      continue;
    }
    if (
      Array.isArray(val) &&
      (BRANCH_SCOPED_RELAY_KEYS.has(key) ||
        PORTAL_ALL_OR_BRANCH_RELAY_KEYS.has(key) ||
        key === 'parties' ||
        key === 'no_stock_services')
    ) {
      filtered[key] = branchId ? val.filter((item) => itemBelongsToBranch(key, item, branchId)) : [];
    } else if (key === 'staff_notifications' && Array.isArray(val)) {
      filtered[key] = branchId
        ? val.filter((n) => {
            const nBr = String(n?.branchId || '').trim();
            return !nBr || nBr === 'ALL' || nBr === branchId;
          })
        : [];
    } else {
      filtered[key] = val;
    }
  }
  return filtered;
}

function mergeBranchScopedArray(key: string, existingArr: any[], incomingArr: any[], branchId: string): any[] {
  const safeExisting = Array.isArray(existingArr) ? existingArr : [];
  const safeIncoming = Array.isArray(incomingArr) ? incomingArr : [];
  // Keep all records belonging to OTHER branches (and shared 'ALL' records for restricted writers) completely untouched
  const preservedForeign = safeExisting.filter((item) => {
    if (PORTAL_ALL_OR_BRANCH_RELAY_KEYS.has(key) && String(item?.branchId || '').trim() === 'ALL') {
      return true;
    }
    return !itemBelongsToBranch(key, item, branchId);
  });
  // Only accept incoming records belonging to the caller's locked branch (auto-binding missing branchId on branch-scoped keys)
  const acceptedLocal: any[] = [];
  for (const rawItem of safeIncoming) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = { ...rawItem };
    if (BRANCH_SCOPED_RELAY_KEYS.has(key) || PORTAL_ALL_OR_BRANCH_RELAY_KEYS.has(key)) {
      const br = String(item.branchId || '').trim();
      if (!br || br === 'ALL') {
        item.branchId = branchId;
      } else if (br !== branchId) {
        continue;
      }
    } else if (!itemBelongsToBranch(key, item, branchId)) {
      continue;
    }
    acceptedLocal.push(item);
  }
  const byId = new Map<string, any>();
  for (const item of preservedForeign) {
    const id = String(item?.id || '');
    if (id) byId.set(id, item);
  }
  for (const item of acceptedLocal) {
    const id = String(item?.id || '');
    if (id) byId.set(id, item);
  }
  return Array.from(byId.values());
}

function resolveFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // Fallback to empty if config file unavailable
  }
  return '';
}

const FIREBASE_PROJECT_ID = resolveFirebaseProjectId();
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let cachedCertsExpiry = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < cachedCertsExpiry && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Unable to load Google token verification certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  cachedCerts = certs;
  cachedCertsExpiry = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T = Record<string, any>>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  firebase?: { sign_in_provider?: string };
}

async function verifyFirebaseIdToken(req: express.Request): Promise<VerifiedFirebaseToken | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || !FIREBASE_PROJECT_ID) return null;

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
    const payload = decodeBase64UrlJson<Record<string, any>>(payloadB64);

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 128) return null;

    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigNorm = sigB64.replace(/-/g, '+').replace(/_/g, '/');
    const sigBuf = Buffer.from(sigNorm + '='.repeat((4 - (sigNorm.length % 4)) % 4), 'base64');
    if (!verifier.verify(cert, sigBuf)) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      email_verified: Boolean(payload.email_verified),
      firebase: payload.firebase,
    };
  } catch {
    return null;
  }
}

const BOOTSTRAP_ADMIN_EMAILS = new Set(['jahagir8525@gmail.com', 'jahagir980096@gmail.com']);

function isVerifiedAdminFirebaseToken(verified: VerifiedFirebaseToken | null): boolean {
  if (!verified) return false;
  const provider = String(verified.firebase?.sign_in_provider || '').trim().toLowerCase();
  if (!provider || provider === 'anonymous') return false;
  const tokenEmail = String(verified.email || '').trim().toLowerCase();
  if (!tokenEmail || !verified.email_verified) return false;
  if (BOOTSTRAP_ADMIN_EMAILS.has(tokenEmail)) return true;
  const cloudRec = readCloudRecord();
  if (cloudRec.connected && !cloudRec.revoked && cloudRec.email) {
    if (cloudRec.email.trim().toLowerCase() === tokenEmail) return true;
  }
  const syncState = readSharedSyncState();
  const users = Array.isArray(syncState?.collections?.users) ? syncState.collections.users : [];
  for (const u of users) {
    if (!u || typeof u !== 'object' || u.isDeleted) continue;
    if (u.active === false) continue;
    if (!isAdminSyncRole(u.role)) continue;
    const uEmail = String(u.email || '').trim().toLowerCase();
    if (uEmail && uEmail === tokenEmail) return true;
  }
  return false;
}

async function requireAuthenticatedUser(
  req: express.Request,
  res: express.Response
): Promise<VerifiedFirebaseToken | null> {
  const verified = await verifyFirebaseIdToken(req);
  if (!verified) {
    res.status(401).json({ ok: false, error: 'Authentication required. Sign in to access this endpoint.' });
    return null;
  }
  return verified;
}

async function requireVerifiedAdminUser(
  req: express.Request,
  res: express.Response,
  forbiddenMessage = 'Access Denied: Verified Admin Google/Firebase account is required.'
): Promise<VerifiedFirebaseToken | null> {
  const verified = await requireAuthenticatedUser(req, res);
  if (!verified) return null;
  if (!isVerifiedAdminFirebaseToken(verified)) {
    res.status(403).json({ ok: false, error: forbiddenMessage });
    return null;
  }
  return verified;
}

interface ServerAdminCloudRecord {
  connected: boolean;
  email: string;
  displayName?: string;
  uid?: string;
  connectedAt?: string;
  connectedBy?: string;
  lastSyncAt?: string;
  lastBackupAt?: string;
  backupStatus?: 'completed' | 'failed' | 'idle';
  revoked?: boolean;
  revokedReason?: string;
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readCloudRecord(): ServerAdminCloudRecord {
  try {
    ensureDataDir();
    if (!fs.existsSync(CLOUD_STATUS_FILE)) {
      return { connected: false, email: '', backupStatus: 'idle', revoked: false };
    }
    const raw = fs.readFileSync(CLOUD_STATUS_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return { connected: false, email: '', backupStatus: 'idle', revoked: false };
  }
}

function writeCloudRecord(record: ServerAdminCloudRecord) {
  ensureDataDir();
  fs.writeFileSync(CLOUD_STATUS_FILE, JSON.stringify(record, null, 2), 'utf8');
}

function sanitizeCloudStatusForClient(rec: ServerAdminCloudRecord) {
  return {
    connected: Boolean(rec.connected && !rec.revoked),
    email: rec.email || '',
    displayName: rec.displayName || '',
    connectedAt: rec.connectedAt || '',
    connectedBy: rec.connectedBy || '',
    lastSyncAt: rec.lastSyncAt || '',
    lastBackupAt: rec.lastBackupAt || '',
    backupStatus: rec.backupStatus || 'idle',
    revoked: Boolean(rec.revoked),
    revokedReason: rec.revokedReason || '',
  };
}

function readSharedSyncState(): { updatedAt: string; collections: Record<string, any> } {
  try {
    ensureDataDir();
    if (!fs.existsSync(SYNC_STATE_FILE)) {
      return { updatedAt: '', collections: {} };
    }
    return JSON.parse(fs.readFileSync(SYNC_STATE_FILE, 'utf8'));
  } catch {
    return { updatedAt: '', collections: {} };
  }
}

function writeSharedSyncState(state: { updatedAt: string; collections: Record<string, any> }) {
  ensureDataDir();
  fs.writeFileSync(SYNC_STATE_FILE, JSON.stringify(state), 'utf8');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), usb=(), payment=()');
    // Block any stray uploaded/reference HTML files under /assets/aistudio/ from executing on same origin
    if (/^\/assets\/aistudio\/.+\.html?$/i.test(req.path)) {
      return res.status(404).type('text/plain').send('Not Found');
    }
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  // Direct Local Disk (SQLite WAL) & Private LAN Database Sync API (no Firebase/cloud)
  const lanSyncEngine = createLanSyncEngine({
    baseDir: __dirname,
    shopDataDir: path.resolve(__dirname, 'shop-data'),
    legacySyncFile: SYNC_STATE_FILE,
    appVersion: APP_VERSION,
    serverName: 'Billing App PC Server',
    lanPort: PORT,
    enableUdpDiscovery: false,
  });
  lanSyncEngine.attachToExpressApp(app);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'my-erp-shop', timestamp: new Date().toISOString() });
  });

  // Permanent Admin-Managed Google Cloud Status (full email/details returned only to authenticated sessions)
  app.get('/api/cloud/admin-status', async (req, res) => {
    const rec = readCloudRecord();
    const verified = await verifyFirebaseIdToken(req);
    const fullStatus = sanitizeCloudStatusForClient(rec);
    if (!verified) {
      return res.json({
        ok: true,
        status: {
          ...fullStatus,
          email: '',
          displayName: '',
          connectedAt: '',
          connectedBy: '',
          lastSyncAt: '',
          lastBackupAt: '',
          revokedReason: '',
        },
      });
    }
    res.json({ ok: true, status: fullStatus });
  });

  app.post('/api/cloud/admin-connect', async (req, res) => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Only a verified Admin or Super Admin Google account can connect or manage the global backup Gmail Account.'
    );
    if (!verified) return;

    const { role, email, displayName, connectedBy } = req.body || {};
    const isAdminRole = role === 'super_admin' || role === 'owner' || role === 'admin';
    if (!isAdminRole) {
      return res.status(403).json({
        ok: false,
        error: 'Only Admin or Super Admin is authorized to connect or manage the global backup Google/Gmail Account.',
      });
    }
    const resolvedEmail = (verified.email || (typeof email === 'string' ? email : '')).trim().slice(0, 160);
    if (!resolvedEmail || !resolvedEmail.includes('@')) {
      return res.status(400).json({ ok: false, error: 'Valid Google email is required.' });
    }
    const now = new Date().toISOString();
    const prev = readCloudRecord();
    const next: ServerAdminCloudRecord = {
      connected: true,
      email: resolvedEmail,
      displayName: typeof displayName === 'string' ? displayName.trim().slice(0, 120) : prev.displayName,
      uid: verified.uid,
      connectedAt: prev.connectedAt || now,
      connectedBy: typeof connectedBy === 'string' ? connectedBy.trim().slice(0, 120) : resolvedEmail,
      lastSyncAt: now,
      lastBackupAt: prev.lastBackupAt || now,
      backupStatus: 'completed',
      revoked: false,
      revokedReason: '',
    };
    writeCloudRecord(next);
    return res.json({ ok: true, status: sanitizeCloudStatusForClient(next) });
  });

  app.post('/api/cloud/admin-disconnect', async (req, res) => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Access Denied: Only verified Admin users can disconnect or remove the linked Gmail ID.'
    );
    if (!verified) return;

    const { role, revokedReason } = req.body || {};
    if (!role || !isAdminSyncRole(String(role))) {
      return res.status(403).json({
        ok: false,
        error: 'Access Denied: Only Admin users can disconnect or remove the linked Gmail ID.',
      });
    }
    const next: ServerAdminCloudRecord = {
      connected: false,
      email: '',
      revoked: Boolean(revokedReason),
      revokedReason: typeof revokedReason === 'string' ? revokedReason.slice(0, 200) : '',
      backupStatus: 'idle',
    };
    writeCloudRecord(next);
    return res.json({ ok: true, status: sanitizeCloudStatusForClient(next) });
  });

  const sanitizeRelayMasterCollections = (cols: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = { ...cols };
    if (Array.isArray(out.branches)) {
      out.branches = out.branches.filter((b: any) => b && typeof b === 'object' && b.id && !isLegacyDummyBranch(b));
    }
    if (Array.isArray(out.users)) {
      out.users = out.users.filter((u: any) => u && typeof u === 'object' && u.id && !isLegacyDummyEmployee(u));
    }
    return out;
  };

  // Shared Multi-Device Synchronization Relay (requires verified Firebase session)
  app.get('/api/sync/state', async (req, res) => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return;
    const state = readSharedSyncState();
    const scope = resolveRequestBranchScope(req, verified);
    const cleanedCols = sanitizeRelayMasterCollections(state.collections || {});
    const collections = scope.isRestricted
      ? filterCollectionsForBranch(cleanedCols, scope.branchId)
      : cleanedCols;
    const cloud = sanitizeCloudStatusForClient(readCloudRecord());
    res.json({ ok: true, cloud, updatedAt: state.updatedAt, collections });
  });

  app.post('/api/sync/state', async (req, res) => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return;
    try {
      const { collections, markBackupStatus } = req.body || {};
      if (!collections || typeof collections !== 'object' || Array.isArray(collections)) {
        return res.status(400).json({ ok: false, error: 'Missing collections payload.' });
      }
      const scope = resolveRequestBranchScope(req, verified);
      const existing = readSharedSyncState();
      const mergedCollections: Record<string, any> = Object.assign(
        Object.create(null),
        sanitizeRelayMasterCollections(existing.collections || {})
      );
      for (const [key, val] of Object.entries(collections)) {
        if (val === undefined || !ALLOWED_SYNC_COLLECTIONS.has(key)) continue;
        // Merge branches by ID while blocking legacy dummy seeds and enforcing monotonic soft-delete
        if (key === 'branches' && Array.isArray(val)) {
          const byId = new Map<string, any>();
          const prevBranches = Array.isArray(mergedCollections.branches) ? mergedCollections.branches : [];
          for (const b of prevBranches) {
            if (b && typeof b === 'object' && b.id && !isLegacyDummyBranch(b)) {
              byId.set(String(b.id), b);
            }
          }
          for (const b of val) {
            if (!b || typeof b !== 'object' || !b.id || isLegacyDummyBranch(b)) continue;
            const prev = byId.get(String(b.id));
            if (prev?.isDeleted && !b.isDeleted) {
              // Never allow a stale client to resurrect a soft-deleted branch
              continue;
            }
            byId.set(String(b.id), b);
          }
          mergedCollections.branches = Array.from(byId.values());
          continue;
        }
        // Merge users by ID while blocking legacy dummy workers and enforcing monotonic soft-delete
        if (key === 'users' && Array.isArray(val)) {
          if (scope.isRestricted) continue;
          const byId = new Map<string, any>();
          const prevUsers = Array.isArray(mergedCollections.users) ? mergedCollections.users : [];
          for (const u of prevUsers) {
            if (u && typeof u === 'object' && u.id && !isLegacyDummyEmployee(u)) {
              byId.set(String(u.id), u);
            }
          }
          for (const u of val) {
            if (!u || typeof u !== 'object' || !u.id || isLegacyDummyEmployee(u)) continue;
            const prev = byId.get(String(u.id));
            if (prev?.isDeleted && !u.isDeleted) {
              continue;
            }
            byId.set(String(u.id), u);
          }
          mergedCollections.users = Array.from(byId.values());
          continue;
        }
        // Protect Admin Gmail / Cloud account keys on settings from any non-admin mutation or disconnect
        if (key === 'settings' && val && typeof val === 'object' && !Array.isArray(val)) {
          if (scope.isRestricted) {
            const prevSettings =
              mergedCollections.settings && typeof mergedCollections.settings === 'object'
                ? mergedCollections.settings
                : {};
            const safeNext: Record<string, any> = { ...prevSettings, ...val };
            for (const gKey of PROTECTED_GMAIL_SETTINGS_KEYS) {
              if (gKey in prevSettings) {
                safeNext[gKey] = prevSettings[gKey];
              } else {
                delete safeNext[gKey];
              }
            }
            mergedCollections.settings = safeNext;
            continue;
          }
          mergedCollections.settings = val;
          continue;
        }
        // Strict server-side protection for Shop Money Access:
        // - Enforce single-branch isolation for non-admin sessions
        // - Preserve permanent records (never delete existing records)
        // - Enforce monotonic PENDING -> ADJUSTED transition (never revert or duplicate-adjust)
        if (key === 'shop_money_access' && Array.isArray(val)) {
          if (scope.isRestricted && !scope.branchId) {
            continue;
          }
          const prevList = Array.isArray(mergedCollections.shop_money_access)
            ? mergedCollections.shop_money_access
            : [];
          const byId = new Map<string, any>();
          for (const rec of prevList) {
            if (rec && typeof rec === 'object' && rec.id) {
              byId.set(String(rec.id), rec);
            }
          }
          for (const rawRec of val) {
            if (!rawRec || typeof rawRec !== 'object' || !rawRec.id) continue;
            const recId = String(rawRec.id).trim();
            const recBranch = String(rawRec.branchId || '').trim();
            if (!recId || !recBranch || recBranch === 'ALL') continue;
            if (scope.isRestricted && recBranch !== scope.branchId) {
              // Strictly block cross-branch writes from non-admin clients
              continue;
            }
            const amount = Number(rawRec.amount);
            const status = rawRec.settlementStatus === 'ADJUSTED' ? 'ADJUSTED' : 'PENDING';
            if (!Number.isFinite(amount) || amount <= 0) continue;
            if (!String(rawRec.invoiceNumber || '').trim()) continue;
            if (status === 'ADJUSTED' && !String(rawRec.adjustedBy || '').trim()) {
              continue;
            }
            const existingRec = byId.get(recId);
            if (existingRec) {
              // Never allow branch reassignment or modifying/reverting an already ADJUSTED record
              if (String(existingRec.branchId || '').trim() !== recBranch) continue;
              if (existingRec.settlementStatus === 'ADJUSTED') continue;
              if (
                String(existingRec.invoiceNumber || '').trim() !== String(rawRec.invoiceNumber || '').trim()
              ) {
                continue;
              }
            }
            byId.set(recId, { ...rawRec, branchId: recBranch, settlementStatus: status });
          }
          mergedCollections.shop_money_access = Array.from(byId.values());
          continue;
        }
        if (scope.isRestricted) {
          if (ADMIN_ONLY_WRITE_RELAY_KEYS.has(key)) {
            continue;
          }
          if (!scope.branchId) {
            continue;
          }
          if (
            Array.isArray(val) &&
            (BRANCH_SCOPED_RELAY_KEYS.has(key) ||
              PORTAL_ALL_OR_BRANCH_RELAY_KEYS.has(key) ||
              key === 'parties' ||
              key === 'no_stock_services')
          ) {
            mergedCollections[key] = mergeBranchScopedArray(
              key,
              Array.isArray(mergedCollections[key]) ? mergedCollections[key] : [],
              val,
              scope.branchId
            );
            continue;
          }
        }
        mergedCollections[key] = val;
      }
      const now = new Date().toISOString();
      const updated = { updatedAt: now, collections: { ...mergedCollections } };
      writeSharedSyncState(updated);

      const cloud = readCloudRecord();
      if (cloud.connected) {
        cloud.lastSyncAt = now;
        if (markBackupStatus === 'completed' || markBackupStatus === 'failed') {
          cloud.backupStatus = markBackupStatus;
          cloud.lastBackupAt = now;
        }
        writeCloudRecord(cloud);
      }

      return res.json({
        ok: true,
        updatedAt: now,
        cloud: sanitizeCloudStatusForClient(cloud),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Sync relay error' });
    }
  });

  // Helper: enforce verified Admin / Super Admin role on sensitive database migration endpoints (fail-closed)
  const requireAdminMigrationAccess = async (
    req: express.Request,
    res: express.Response
  ): Promise<VerifiedFirebaseToken | null> => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Only a verified Admin or Super Admin account can execute database migration endpoints. (केवल सत्यापित Admin / Super Admin ही .mdb माइग्रेशन चला सकते हैं।)'
    );
    if (!verified) return null;
    const roleHeader = typeof req.headers['x-erp-role'] === 'string' ? req.headers['x-erp-role'].trim() : '';
    if (!roleHeader || !isAdminSyncRole(roleHeader)) {
      res.status(403).json({
        ok: false,
        error:
          'Only Admin or Super Admin can execute database migration endpoints. (केवल Admin / Super Admin ही .mdb माइग्रेशन चला सकते हैं।)',
      });
      return null;
    }
    return verified;
  };

  // Report available server-side Access extraction engines (Node mdb-reader, Python pyodbc, ODBC driver, mdbtools)
  app.get('/api/migration/capabilities', async (req, res) => {
    const verified = await requireAdminMigrationAccess(req, res);
    if (!verified) return;
    try {
      const capabilities = detectServerMdbCapabilities();
      return res.json({
        ok: true,
        capabilities,
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Failed to detect MDB extraction capabilities.',
      });
    }
  });

  // Parse legacy Microsoft Access (.mdb / .accdb) database buffers on the server (full schema, relationships, unlimited rows)
  app.post(
    '/api/migration/parse-access',
    express.raw({ type: '*/*', limit: '160mb' }),
    async (req, res) => {
      const verified = await requireAdminMigrationAccess(req, res);
      if (!verified) return;
      try {
        const rawFilename = String(req.headers['x-file-name'] || 'database.mdb').trim().slice(0, 200);
        // Optional password via header — NEVER logged
        const rawPasswordHeader = typeof req.headers['x-mdb-password'] === 'string' ? req.headers['x-mdb-password'] : '';
        let decodedPassword = '';
        if (rawPasswordHeader) {
          try {
            decodedPassword = Buffer.from(rawPasswordHeader, 'base64').toString('utf8');
          } catch {
            decodedPassword = rawPasswordHeader;
          }
        }

        let buf: Buffer | null = null;
        if (Buffer.isBuffer(req.body)) {
          buf = req.body;
        } else if (req.body && typeof req.body === 'object' && typeof (req.body as any).base64 === 'string') {
          buf = Buffer.from((req.body as any).base64, 'base64');
        }

        if (!buf || buf.length === 0) {
          return res.status(400).json({
            ok: false,
            error:
              'Empty file buffer received. Please select a valid .mdb or .accdb Access database file. (खाली फाइल मिली — कृपया सही .mdb डेटाबेस चुनें।)',
          });
        }

        if (buf.length > MAX_MDB_UPLOAD_BYTES) {
          return res.status(413).json({
            ok: false,
            error: `File exceeds ${(MAX_MDB_UPLOAD_BYTES / (1024 * 1024)).toFixed(0)} MB safety limit.`,
          });
        }

        const result = await extractMdbBufferOnServer(buf, {
          fileName: rawFilename,
          password: decodedPassword || undefined,
        });

        return res.json(result);
      } catch (err: any) {
        return res.status(400).json({
          ok: false,
          error:
            err?.message ||
            'Failed to parse Access database. Ensure the file is a valid, uncorrupted .mdb file or export tables to .xlsx/.csv.',
        });
      }
    }
  );

  // Persist sanitized post-import financial reconciliation & audit report on local server
  app.post('/api/migration/save-report', async (req, res) => {
    const verified = await requireAdminMigrationAccess(req, res);
    if (!verified) return;
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : null;
      if (!body || typeof body.reportId !== 'string') {
        return res.status(400).json({ ok: false, error: 'Missing migration report payload.' });
      }
      const safeId = body.reportId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
      if (safeId.length < 4) {
        return res.status(400).json({ ok: false, error: 'Invalid migration report identifier.' });
      }
      ensureDataDir();
      if (!fs.existsSync(MIGRATION_REPORTS_DIR)) {
        fs.mkdirSync(MIGRATION_REPORTS_DIR, { recursive: true });
      }
      const baseDirResolved = path.resolve(MIGRATION_REPORTS_DIR);
      const targetFile = path.resolve(baseDirResolved, `${safeId}.json`);
      if (!targetFile.startsWith(baseDirResolved + path.sep)) {
        return res.status(400).json({ ok: false, error: 'Invalid report file path.' });
      }
      const serialized = JSON.stringify(
        {
          ...body,
          reportId: safeId,
          savedByUid: verified.uid,
          savedAt: new Date().toISOString(),
        },
        null,
        2
      );
      if (Buffer.byteLength(serialized, 'utf8') > 5 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'Migration report exceeds 5 MB limit.' });
      }
      fs.writeFileSync(targetFile, serialized, 'utf8');
      return res.json({ ok: true, reportId: safeId });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to save migration report.' });
    }
  });

  // Rate-limited audit context endpoint for sensitive Admin confirmations (returns sanitized IP for erp_audit_logs)
  const adminActionRateMap = new Map<string, { count: number; resetAt: number }>();
  app.post('/api/admin/audit-context', async (req, res) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const rawIp = forwarded || req.socket?.remoteAddress || 'unknown';
    const ipAddress = rawIp.slice(0, 64);

    const now = Date.now();
    if (adminActionRateMap.size > 1000) {
      for (const [k, v] of adminActionRateMap.entries()) {
        if (now >= v.resetAt) adminActionRateMap.delete(k);
      }
      if (adminActionRateMap.size > 2000) {
        const firstKey = adminActionRateMap.keys().next().value;
        if (firstKey !== undefined) adminActionRateMap.delete(firstKey);
      }
    }
    const entry = adminActionRateMap.get(ipAddress);
    if (entry && now < entry.resetAt) {
      entry.count += 1;
      if (entry.count > 20) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        return res.status(429).json({ ok: false, ipAddress, retryAfterSec, error: 'Too many verification attempts.' });
      }
    } else {
      adminActionRateMap.set(ipAddress, { count: 1, resetAt: now + 60_000 });
    }

    const verified = await verifyFirebaseIdToken(req);
    return res.json({
      ok: true,
      ipAddress,
      authenticated: Boolean(verified),
      timestamp: new Date().toISOString(),
    });
  });

  // --- Offline & Online Software Update State & ZIP Package Management (Local Server Mode) ---
  const getServerUpdateFallbackInfo = () => ({
    version: APP_VERSION,
    buildNumber: APP_BUILD_NUMBER,
    releaseDate: APP_RELEASE_DATE,
    releaseNotes: APP_RELEASE_NOTES,
    existingInstallPath: __dirname,
  });

  const sanitizeServerUpdateStateForHttp = (state: any, includeHistory: boolean) => {
    if (!state || typeof state !== 'object') return state;
    const safeHistory =
      includeHistory && Array.isArray(state.history)
        ? state.history.map((item: any) =>
            item && typeof item === 'object'
              ? { ...item, backupPath: '', preRollbackBackupPath: '' }
              : item
          )
        : [];
    return {
      ...state,
      existingInstallPath: '',
      userDataPath: '',
      lastBackupPath: '',
      history: safeHistory,
    };
  };

  app.get('/api/updates/state', async (req, res) => {
    try {
      ensureDataDir();
      const verified = await verifyFirebaseIdToken(req);
      const state = offlineUpdater.getInstalledUpdateState(
        SERVER_UPDATES_DIR,
        getServerUpdateFallbackInfo()
      );
      return res.json({ ok: true, state: sanitizeServerUpdateStateForHttp(state, Boolean(verified)) });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to read update state.' });
    }
  });

  // --- Centralized Automatic Version Change Option (Single Source of Truth: package.json + version-meta.json) ---
  const ALLOWED_VERSION_BUMPS = new Set(['patch', 'minor', 'major']);
  const VERSION_MANAGED_FILES = ['package.json', 'package-lock.json', 'version-meta.json', 'public/manifest.json'];

  app.get('/api/version/state', async (_req, res) => {
    try {
      const vm = await import('./scripts/version-manager.mjs');
      const current = vm.readCurrentVersionState(__dirname);
      return res.json({
        ok: true,
        version: current.version,
        buildNumber: current.buildNumber,
        releaseDate: current.releaseDate,
        releaseNotes: current.releaseNotes,
        channel: current.channel,
        nextVersions: {
          patch: vm.incrementSemver(current.version, 'patch'),
          minor: vm.incrementSemver(current.version, 'minor'),
          major: vm.incrementSemver(current.version, 'major'),
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Failed to read version state.' });
    }
  });

  app.post('/api/version/bump', async (req, res) => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Only a verified Admin Google account can change the software version.'
    );
    if (!verified) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawBump = typeof body.bump === 'string' ? body.bump.trim().toLowerCase() : 'patch';
    if (!ALLOWED_VERSION_BUMPS.has(rawBump)) {
      return res.status(400).json({
        ok: false,
        error: 'Invalid bump type. Allowed values: patch, minor, major.',
      });
    }
    const rawNotes = typeof body.releaseNotes === 'string' ? body.releaseNotes.trim().slice(0, 400) : '';
    const rawChannel = body.channel === 'beta' ? 'beta' : 'stable';

    const backups = new Map<string, string | null>();
    const restoreVersionFiles = () => {
      for (const rel of VERSION_MANAGED_FILES) {
        const abs = path.resolve(__dirname, rel);
        if (!abs.startsWith(__dirname + path.sep)) continue;
        const prev = backups.get(rel);
        if (prev === null || prev === undefined) {
          if (fs.existsSync(abs)) {
            try { fs.unlinkSync(abs); } catch { /* ignore rollback cleanup error */ }
          }
        } else {
          fs.writeFileSync(abs, prev, 'utf8');
        }
      }
    };

    try {
      const vm = await import('./scripts/version-manager.mjs');
      const current = vm.readCurrentVersionState(__dirname);
      const nextVersion = vm.incrementSemver(current.version, rawBump);
      const releaseDate = new Date().toISOString().slice(0, 10);
      const buildNumber = vm.computeBuildNumber(nextVersion, releaseDate);
      const releaseNotes = rawNotes || `MY ERP SHOP v${nextVersion} (${rawBump} update)`;

      for (const rel of VERSION_MANAGED_FILES) {
        const abs = path.resolve(__dirname, rel);
        if (!abs.startsWith(__dirname + path.sep)) {
          return res.status(400).json({ ok: false, error: 'Invalid version file path.' });
        }
        backups.set(rel, fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null);
      }

      const syncRes = vm.syncAllVersionFiles(__dirname, {
        version: nextVersion,
        buildNumber,
        releaseDate,
        releaseNotes,
        channel: rawChannel,
        appendHistory: true,
      });

      const audit = vm.auditVersionSync(__dirname);
      if (!audit.ok) {
        restoreVersionFiles();
        return res.status(500).json({
          ok: false,
          error: `Version sync check failed and changes were rolled back: ${audit.errors.join('; ')}`,
        });
      }

      return res.json({
        ok: true,
        previousVersion: current.version,
        version: nextVersion,
        buildNumber,
        releaseDate,
        releaseNotes,
        channel: rawChannel,
        updatedFiles: syncRes.updatedFiles,
        nextVersions: {
          patch: vm.incrementSemver(nextVersion, 'patch'),
          minor: vm.incrementSemver(nextVersion, 'minor'),
          major: vm.incrementSemver(nextVersion, 'major'),
        },
      });
    } catch (err: any) {
      if (backups.size > 0) {
        try { restoreVersionFiles(); } catch { /* ignore */ }
      }
      const code = String(err?.code || '');
      const readOnly = code === 'EROFS' || code === 'EACCES' || code === 'EPERM';
      return res.status(readOnly ? 409 : 500).json({
        ok: false,
        readOnly,
        error: err?.message || 'Failed to update version files.',
      });
    }
  });

  // Helper: allow authenticated ERP employees with an explicit valid role to validate local ZIP packages (fail-closed).
  const requireAuthorizedLocalUpdateAccess = async (
    req: express.Request,
    res: express.Response
  ): Promise<VerifiedFirebaseToken | null> => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return null;
    const roleHeader = typeof req.headers['x-erp-role'] === 'string' ? req.headers['x-erp-role'].trim() : '';
    if (!roleHeader || !isAuthorizedLocalUpdateRole(roleHeader)) {
      res.status(403).json({
        ok: false,
        error: 'Unauthorized ERP role for local Software Update Center.',
      });
      return null;
    }
    return verified;
  };

  app.post(
    '/api/updates/validate-zip',
    express.raw({ type: '*/*', limit: '180mb' }),
    async (req, res) => {
      const verified = await requireAuthorizedLocalUpdateAccess(req, res);
      if (!verified) return;
      try {
        const rawFilename = String(req.headers['x-file-name'] || 'update-package.zip').trim().slice(0, 200);
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || buf.length === 0) {
          return res.status(400).json({ ok: false, error: 'Empty ZIP package received.' });
        }
        if (buf.length > MAX_OFFLINE_ZIP_UPLOAD_BYTES) {
          return res.status(413).json({ ok: false, error: 'ZIP package exceeds 180 MB safety limit.' });
        }
        const state = offlineUpdater.getInstalledUpdateState(
          SERVER_UPDATES_DIR,
          getServerUpdateFallbackInfo()
        );
        const validation = offlineUpdater.validateOfflineZipPackage(
          { buffer: buf, fileName: rawFilename },
          {
            currentVersion: state.installedVersion,
            currentBuildNumber: state.buildNumber,
          }
        );
        return res.json(validation);
      } catch (err: any) {
        return res.status(400).json({ ok: false, error: err?.message || 'ZIP validation failed.' });
      }
    }
  );

  // Server-wide live web bundle replacement requires a verified Admin Google/Firebase account
  // (Desktop PCs install branch-local updates via Electron IPC instead of modifying the shared web server).
  app.post(
    '/api/updates/install-zip',
    express.raw({ type: '*/*', limit: '180mb' }),
    async (req, res) => {
      const verified = await requireVerifiedAdminUser(
        req,
        res,
        'Only a verified Admin Google account can install a server-wide web update ZIP.'
      );
      if (!verified) return;
      try {
        const rawFilename = String(req.headers['x-file-name'] || 'update-package.zip').trim().slice(0, 200);
        const buf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!buf || buf.length === 0) {
          return res.status(400).json({ ok: false, error: 'Empty ZIP package received.' });
        }
        if (buf.length > MAX_OFFLINE_ZIP_UPLOAD_BYTES) {
          return res.status(413).json({ ok: false, error: 'ZIP package exceeds 180 MB safety limit.' });
        }
        ensureDataDir();
        const result = offlineUpdater.installOfflineZipPackage(
          { buffer: buf, fileName: rawFilename },
          {
            appDataDir: SERVER_UPDATES_DIR,
            erpDataDir: DATA_DIR,
            fallbackInfo: getServerUpdateFallbackInfo(),
          }
        );
        return res.status(result.ok ? 200 : 400).json(result);
      } catch (err: any) {
        return res.status(500).json({ ok: false, error: err?.message || 'Offline ZIP installation failed.' });
      }
    }
  );

  app.post('/api/updates/rollback', async (req, res) => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Only a verified Admin Google account can roll back the live web server bundle.'
    );
    if (!verified) return;
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const actorName = String(
        body.actorName || req.headers['x-erp-actor-name'] || ''
      )
        .trim()
        .slice(0, 100);
      const actorRole = String(
        body.actorRole || req.headers['x-erp-role'] || ''
      )
        .trim()
        .slice(0, 40);
      const branchId = String(
        body.branchId || req.headers['x-erp-branch-id'] || ''
      )
        .trim()
        .slice(0, 80);
      const customReason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';
      const result = offlineUpdater.rollbackFromBackup(SERVER_UPDATES_DIR, {
        fallbackInfo: getServerUpdateFallbackInfo(),
        erpDataDir: DATA_DIR,
        actorName: actorName || undefined,
        actorRole: actorRole || undefined,
        branchId: branchId || undefined,
        reason:
          customReason ||
          (actorName
            ? `${actorName} (${actorRole || 'staff'}) initiated password-verified manual rollback.`
            : 'Authorized user initiated password-verified manual rollback from Software Update Center.'),
      });
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || 'Rollback failed.' });
    }
  });

  // --- Secure Web App LAN Print Relay (Zebra ZPL II + Epson ESC/POS over Raw TCP Port 9100) ---
  const printRelayRateMap = new Map<string, { count: number; resetAt: number }>();
  const checkPrintRelayRateLimit = (req: express.Request, uid: string): { allowed: boolean; retryAfterSec: number } => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const clientIp = (forwarded || req.socket?.remoteAddress || 'local').slice(0, 64);
    const key = `${uid}:${clientIp}`;
    const now = Date.now();
    if (printRelayRateMap.size > 1000) {
      for (const [k, v] of printRelayRateMap.entries()) {
        if (now >= v.resetAt) printRelayRateMap.delete(k);
      }
    }
    const entry = printRelayRateMap.get(key);
    if (entry && now < entry.resetAt) {
      entry.count += 1;
      if (entry.count > 60) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
      }
      return { allowed: true, retryAfterSec: 0 };
    }
    printRelayRateMap.set(key, { count: 1, resetAt: now + 60_000 });
    return { allowed: true, retryAfterSec: 0 };
  };

  app.get('/api/print/capabilities', async (req, res) => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return;
    return res.json({
      ok: true,
      relayAvailable: true,
      defaultPort: networkPrinter.DEFAULT_RAW_TCP_PORT,
      maxPayloadBytes: networkPrinter.MAX_RAW_PRINT_BYTES,
      protocols: ['zpl', 'escpos'],
      allowedNetworks: ['192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12'],
    });
  });

  app.post('/api/print/test-tcp', async (req, res) => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return;
    const rate = checkPrintRelayRateLimit(req, verified.uid);
    if (!rate.allowed) {
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        message: `Too many printer test requests. Please wait ${rate.retryAfterSec}s.`,
      });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await networkPrinter.testTcpPrinterConnection({
      ipAddress: typeof body.ipAddress === 'string' ? body.ipAddress : '',
      port: body.port,
      timeoutMs: body.timeoutMs,
    });
    const status = result.ok
      ? 200
      : result.code === 'INVALID_IP' || result.code === 'BLOCKED_IP' || result.code === 'INVALID_PORT'
      ? 400
      : 502;
    return res.status(status).json(result);
  });

  app.post('/api/print/send-tcp', async (req, res) => {
    const verified = await requireAuthenticatedUser(req, res);
    if (!verified) return;
    const rate = checkPrintRelayRateLimit(req, verified.uid);
    if (!rate.allowed) {
      return res.status(429).json({
        ok: false,
        bytesSent: 0,
        code: 'RATE_LIMITED',
        message: `Too many print relay requests. Please wait ${rate.retryAfterSec}s.`,
      });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await networkPrinter.sendRawTcpPrintJob({
      ipAddress: typeof body.ipAddress === 'string' ? body.ipAddress : '',
      port: body.port,
      dataBase64: typeof body.dataBase64 === 'string' ? body.dataBase64 : undefined,
      dataText: typeof body.dataText === 'string' ? body.dataText : undefined,
      timeoutMs: body.timeoutMs,
    });
    const status = result.ok
      ? 200
      : result.code === 'INVALID_IP' ||
        result.code === 'BLOCKED_IP' ||
        result.code === 'INVALID_PORT' ||
        result.code === 'EMPTY_PAYLOAD' ||
        result.code === 'PAYLOAD_TOO_LARGE'
      ? 400
      : 502;
    return res.status(status).json(result);
  });

  // --- Admin-Only Verified Project Export ZIP Download Route (Strictly Allowlisted & Path-Confined) ---
  const PROJECT_EXPORT_DIR = path.resolve(__dirname, 'release-exports');
  const ALLOWED_PROJECT_ZIP_NAME_RE = /^MY-ERP-SHOP-(?:Project-)?v\d+\.\d+\.\d+\.zip(\.sha256)?$/;
  app.get('/api/exports/project-zip/:fileName', async (req, res) => {
    const verified = await requireVerifiedAdminUser(
      req,
      res,
      'Access Denied: Only a verified Admin account can download source export ZIP archives.'
    );
    if (!verified) return;
    const fileName = String(req.params.fileName || '').trim();
    if (!ALLOWED_PROJECT_ZIP_NAME_RE.test(fileName)) {
      return res.status(400).json({ ok: false, error: 'Invalid export archive filename.' });
    }
    const targetFile = path.resolve(PROJECT_EXPORT_DIR, fileName);
    if (!targetFile.startsWith(PROJECT_EXPORT_DIR + path.sep)) {
      return res.status(400).json({ ok: false, error: 'Path confinement check failed.' });
    }
    if (!fs.existsSync(targetFile)) {
      return res.status(404).json({ ok: false, error: 'Export archive not found.' });
    }
    try {
      const lstat = fs.lstatSync(targetFile);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        return res.status(400).json({ ok: false, error: 'Invalid export archive target.' });
      }
      const isSha = fileName.endsWith('.sha256');
      res.setHeader('Content-Type', isSha ? 'text/plain; charset=utf-8' : 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(targetFile);
    } catch {
      return res.status(500).json({ ok: false, error: 'Unable to read export archive.' });
    }
  });

  // --- Read-Only Verified Offline Update ZIP Download Route (Strictly Allowlisted & Path-Confined) ---
  const RELEASE_ARTIFACTS_DIR = path.resolve(__dirname, 'release');
  const ALLOWED_OFFLINE_UPDATE_ZIP_RE =
    /^MY-ERP-SHOP-Update-v(\d+\.\d+\.\d+)-build-(\d{8}\.\d+)\.zip(\.sha256)?$/;

  // Read-only discovery endpoint so any branch computer online can download the latest verified Offline ZIP
  app.get('/api/releases/offline-zip-latest', (_req, res) => {
    try {
      if (!fs.existsSync(RELEASE_ARTIFACTS_DIR)) {
        return res.json({ ok: true, available: false });
      }
      const entries = fs.readdirSync(RELEASE_ARTIFACTS_DIR);
      const zipCandidates: {
        fileName: string;
        version: string;
        buildNumber: string;
        mtimeMs: number;
        sizeBytes: number;
        targetFile: string;
      }[] = [];

      for (const name of entries) {
        if (!name.endsWith('.zip')) continue;
        const m = ALLOWED_OFFLINE_UPDATE_ZIP_RE.exec(name);
        if (!m) continue;
        const targetFile = path.resolve(RELEASE_ARTIFACTS_DIR, name);
        if (!targetFile.startsWith(RELEASE_ARTIFACTS_DIR + path.sep)) continue;
        const lstat = fs.lstatSync(targetFile);
        if (lstat.isSymbolicLink() || !lstat.isFile() || lstat.size <= 0) continue;
        zipCandidates.push({
          fileName: name,
          version: m[1],
          buildNumber: m[2],
          mtimeMs: lstat.mtimeMs,
          sizeBytes: lstat.size,
          targetFile,
        });
      }

      if (zipCandidates.length === 0) {
        return res.json({ ok: true, available: false });
      }

      zipCandidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
      const latest = zipCandidates[0];

      let sha256 = '';
      const shaFileName = `${latest.fileName}.sha256`;
      const shaFilePath = path.resolve(RELEASE_ARTIFACTS_DIR, shaFileName);
      let hasShaFile = false;
      if (
        shaFilePath.startsWith(RELEASE_ARTIFACTS_DIR + path.sep) &&
        fs.existsSync(shaFilePath)
      ) {
        const shaStat = fs.lstatSync(shaFilePath);
        if (!shaStat.isSymbolicLink() && shaStat.isFile()) {
          const rawSha = fs.readFileSync(shaFilePath, 'utf8').trim();
          const token = rawSha.split(/\s+/)[0] || '';
          if (/^[a-fA-F0-9]{64}$/.test(token)) {
            sha256 = token.toLowerCase();
            hasShaFile = true;
          }
        }
      }
      if (!sha256) {
        sha256 = crypto
          .createHash('sha256')
          .update(fs.readFileSync(latest.targetFile))
          .digest('hex');
      }

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        available: true,
        fileName: latest.fileName,
        version: latest.version,
        buildNumber: latest.buildNumber,
        sizeBytes: latest.sizeBytes,
        sha256,
        downloadUrl: `/api/releases/offline-zip/${encodeURIComponent(latest.fileName)}`,
        sha256Url: hasShaFile
          ? `/api/releases/offline-zip/${encodeURIComponent(shaFileName)}`
          : null,
      });
    } catch {
      return res.status(500).json({ ok: false, available: false, error: 'Unable to inspect release artifacts.' });
    }
  });

  app.get('/api/releases/offline-zip/:fileName', (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    if (!ALLOWED_OFFLINE_UPDATE_ZIP_RE.test(fileName)) {
      return res.status(400).json({ ok: false, error: 'Invalid offline update filename.' });
    }
    const targetFile = path.resolve(RELEASE_ARTIFACTS_DIR, fileName);
    if (!targetFile.startsWith(RELEASE_ARTIFACTS_DIR + path.sep)) {
      return res.status(400).json({ ok: false, error: 'Path confinement check failed.' });
    }
    if (!fs.existsSync(targetFile)) {
      return res.status(404).json({ ok: false, error: 'Offline update artifact not found.' });
    }
    try {
      const lstat = fs.lstatSync(targetFile);
      if (lstat.isSymbolicLink() || !lstat.isFile()) {
        return res.status(400).json({ ok: false, error: 'Invalid offline update target.' });
      }
      const isSha = fileName.endsWith('.sha256');
      res.setHeader('Content-Type', isSha ? 'text/plain; charset=utf-8' : 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(targetFile);
    } catch {
      return res.status(500).json({ ok: false, error: 'Unable to read offline update artifact.' });
    }
  });

  // --- Read-Only Verified Windows x64 NSIS Installer, Blockmap & latest.yml Download Route ---
  // Cloud Run HTTP/1.1 rejects single non-chunked responses > 32 MiB with HTTP 500.
  // Files > 24 MiB therefore serve an automatic 8 MiB chunked SHA-512-verified browser downloader
  // when opened directly without a Range header, while small files (<24 MiB) and Range requests stream directly.
  const STAGED_UPDATES_DIR = path.resolve(__dirname, 'firebase-updates', 'updates');
  const MIN_VALID_WIN_EXE_BYTES = 5 * 1024 * 1024;
  const CLOUD_RUN_SAFE_DIRECT_BYTES = 24 * 1024 * 1024;
  const WIN_INSTALLER_CHUNK_BYTES = 8 * 1024 * 1024;
  const ALLOWED_WIN_INSTALLER_FILE_RE =
    /^(latest\.yml|MY-ERP-SHOP-Setup-\d+\.\d+\.\d+-x64\.exe(\.blockmap|\.sha512|\.sha256)?)$/;
  const winArtifactHashCache = new Map<
    string,
    { size: number; mtimeMs: number; sha512Base64: string; sha512Hex: string }
  >();

  const resolveVerifiedWinArtifact = (
    fileName: string
  ): { targetFile: string; size: number; mtimeMs: number } | null => {
    if (!ALLOWED_WIN_INSTALLER_FILE_RE.test(fileName)) return null;
    const candidateDirs = [STAGED_UPDATES_DIR, RELEASE_ARTIFACTS_DIR];
    for (const dir of candidateDirs) {
      const candidate = path.resolve(dir, fileName);
      if (!candidate.startsWith(dir + path.sep)) continue;
      if (!fs.existsSync(candidate)) continue;
      try {
        const lstat = fs.lstatSync(candidate);
        if (lstat.isSymbolicLink() || !lstat.isFile()) continue;
        if (fileName.endsWith('.exe') && lstat.size < MIN_VALID_WIN_EXE_BYTES) continue;
        return { targetFile: candidate, size: lstat.size, mtimeMs: lstat.mtimeMs };
      } catch {
        continue;
      }
    }
    return null;
  };

  const getVerifiedWinArtifactHashes = (resolved: {
    targetFile: string;
    size: number;
    mtimeMs: number;
  }): { sha512Base64: string; sha512Hex: string } => {
    const cached = winArtifactHashCache.get(resolved.targetFile);
    if (cached && cached.size === resolved.size && cached.mtimeMs === resolved.mtimeMs) {
      return { sha512Base64: cached.sha512Base64, sha512Hex: cached.sha512Hex };
    }
    const sha512 = crypto.createHash('sha512');
    const buf = Buffer.allocUnsafe(1024 * 1024);
    const fd = fs.openSync(resolved.targetFile, 'r');
    try {
      while (true) {
        const n = fs.readSync(fd, buf, 0, buf.length, null);
        if (n <= 0) break;
        sha512.update(buf.subarray(0, n));
      }
    } finally {
      fs.closeSync(fd);
    }
    const digestBuf = sha512.digest();
    const sha512Base64 = digestBuf.toString('base64');
    const sha512Hex = digestBuf.toString('hex');
    winArtifactHashCache.set(resolved.targetFile, {
      size: resolved.size,
      mtimeMs: resolved.mtimeMs,
      sha512Base64,
      sha512Hex,
    });
    return { sha512Base64, sha512Hex };
  };

  app.get('/api/releases/win-installer-meta/:fileName', (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    const resolved = resolveVerifiedWinArtifact(fileName);
    if (!resolved) {
      return res.status(404).json({ ok: false, error: 'Verified Windows installer artifact not found.' });
    }
    try {
      const hashes = getVerifiedWinArtifactHashes(resolved);
      const totalChunks = Math.max(1, Math.ceil(resolved.size / WIN_INSTALLER_CHUNK_BYTES));
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        fileName,
        version: APP_VERSION,
        buildNumber: APP_BUILD_NUMBER,
        sizeBytes: resolved.size,
        chunkSizeBytes: WIN_INSTALLER_CHUNK_BYTES,
        totalChunks,
        sha512Base64: hashes.sha512Base64,
        sha512Hex: hashes.sha512Hex,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Unable to compute installer metadata.' });
    }
  });

  app.get('/api/releases/win-installer-chunk/:fileName/:chunkIndex', (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    const resolved = resolveVerifiedWinArtifact(fileName);
    if (!resolved) {
      return res.status(404).json({ ok: false, error: 'Verified Windows installer artifact not found.' });
    }
    const chunkIndexRaw = String(req.params.chunkIndex || '').trim();
    if (!/^\d+$/.test(chunkIndexRaw)) {
      return res.status(400).json({ ok: false, error: 'Invalid chunk index.' });
    }
    const chunkIndex = Number.parseInt(chunkIndexRaw, 10);
    const totalChunks = Math.max(1, Math.ceil(resolved.size / WIN_INSTALLER_CHUNK_BYTES));
    if (chunkIndex < 0 || chunkIndex >= totalChunks) {
      return res.status(416).json({ ok: false, error: 'Chunk index out of range.' });
    }
    const start = chunkIndex * WIN_INSTALLER_CHUNK_BYTES;
    const end = Math.min(resolved.size - 1, start + WIN_INSTALLER_CHUNK_BYTES - 1);
    const chunkLen = end - start + 1;
    res.status(200);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', String(chunkLen));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Chunk-Index', String(chunkIndex));
    res.setHeader('X-Total-Chunks', String(totalChunks));
    const stream = fs.createReadStream(resolved.targetFile, {
      start,
      end,
      highWaterMark: 256 * 1024,
    });
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: 'Failed to stream installer chunk.' });
      } else {
        res.destroy();
      }
    });
    return stream.pipe(res);
  });

  app.get('/api/releases/win-installer/:fileName', (req, res) => {
    const fileName = String(req.params.fileName || '').trim();
    if (!ALLOWED_WIN_INSTALLER_FILE_RE.test(fileName)) {
      return res.status(400).json({ ok: false, error: 'Invalid Windows installer filename.' });
    }
    const resolved = resolveVerifiedWinArtifact(fileName);
    if (!resolved) {
      return res.status(404).json({ ok: false, error: 'Verified Windows installer artifact not found.' });
    }

    // For large EXE files (> 24 MiB), avoid Cloud Run's 32 MiB HTTP/1.1 response limit by
    // serving a self-contained chunked SHA-512-verified downloader page when opened in a browser.
    const hasRangeHeader = typeof req.headers.range === 'string' && req.headers.range.trim().length > 0;
    const wantsRaw = String(req.query.raw || '') === '1';
    if (resolved.size > CLOUD_RUN_SAFE_DIRECT_BYTES && !hasRangeHeader && !wantsRaw) {
      const sizeMb = (resolved.size / (1024 * 1024)).toFixed(2);
      const totalChunks = Math.max(1, Math.ceil(resolved.size / WIN_INSTALLER_CHUNK_BYTES));
      const safeFileJson = JSON.stringify(fileName);
      const safeOfflineZip = `MY-ERP-SHOP-Update-v${APP_VERSION}-build-${APP_BUILD_NUMBER}.zip`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Download ${fileName} — MY ERP SHOP</title>
<style>
  body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px}
  .card{width:100%;max-width:560px;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.4)}
  h1{margin:0 0 6px;font-size:20px;color:#fff}
  .sub{margin:0 0 18px;font-size:13px;color:#94a3b8}
  .bar-wrap{height:12px;background:#0f172a;border-radius:999px;overflow:hidden;border:1px solid #334155}
  .bar{height:100%;width:0%;background:linear-gradient(90deg,#2563eb,#10b981);transition:width .2s ease}
  .status{margin:12px 0 16px;font-size:13px;color:#cbd5e1;min-height:20px}
  .hash{font-family:ui-monospace,Consolas,monospace;font-size:11px;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:10px;word-break:break-all;color:#93c5fd;margin-bottom:16px}
  .row{display:flex;flex-wrap:wrap;gap:8px}
  button,a.btn{appearance:none;border:0;border-radius:10px;padding:10px 14px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
  .primary{background:#2563eb;color:#fff}
  .primary:disabled{opacity:.5;cursor:not-allowed}
  .secondary{background:#334155;color:#e2e8f0}
  .ok{color:#34d399;font-weight:600}
  .err{color:#f87171;font-weight:600}
</style>
</head>
<body>
<div class="card">
  <h1>MY ERP SHOP v${APP_VERSION} (Build ${APP_BUILD_NUMBER})</h1>
  <p class="sub">${fileName} — ${sizeMb} MB (${resolved.size.toLocaleString()} bytes) · ${totalChunks} verified 8 MB parts</p>
  <div class="bar-wrap"><div id="bar" class="bar"></div></div>
  <div id="status" class="status">Starting verified chunked download...</div>
  <div id="hashBox" class="hash">SHA-512: fetching metadata...</div>
  <div class="row">
    <button id="saveBtn" class="primary" disabled>Save ${fileName}</button>
    <button id="retryBtn" class="secondary" style="display:none">Retry Download</button>
    <a class="btn secondary" href="/api/releases/win-installer/latest.yml">latest.yml</a>
    <a class="btn secondary" href="/api/releases/win-installer/${fileName}.blockmap">.blockmap</a>
    <a class="btn secondary" href="/api/releases/offline-zip/${safeOfflineZip}">Offline ZIP</a>
  </div>
</div>
<script>
(function(){
  var FILE_NAME = ${safeFileJson};
  var bar = document.getElementById('bar');
  var statusEl = document.getElementById('status');
  var hashBox = document.getElementById('hashBox');
  var saveBtn = document.getElementById('saveBtn');
  var retryBtn = document.getElementById('retryBtn');
  var readyUrl = null;

  function triggerSave(){
    if(!readyUrl) return;
    var a = document.createElement('a');
    a.href = readyUrl;
    a.download = FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  saveBtn.addEventListener('click', triggerSave);

  async function fetchChunkWithRetry(idx){
    var lastErr;
    for(var attempt=1; attempt<=3; attempt++){
      try{
        var resp = await fetch('/api/releases/win-installer-chunk/' + encodeURIComponent(FILE_NAME) + '/' + idx, { cache:'no-store' });
        if(!resp.ok) throw new Error('HTTP ' + resp.status);
        return await resp.arrayBuffer();
      }catch(e){
        lastErr = e;
        await new Promise(function(r){ setTimeout(r, 400 * attempt); });
      }
    }
    throw lastErr;
  }

  function toHex(buf){
    return Array.from(new Uint8Array(buf)).map(function(b){ return b.toString(16).padStart(2,'0'); }).join('');
  }

  async function run(){
    retryBtn.style.display = 'none';
    saveBtn.disabled = true;
    bar.style.width = '0%';
    try{
      statusEl.textContent = 'Reading verified release metadata...';
      var metaResp = await fetch('/api/releases/win-installer-meta/' + encodeURIComponent(FILE_NAME), { cache:'no-store' });
      if(!metaResp.ok) throw new Error('Metadata HTTP ' + metaResp.status);
      var meta = await metaResp.json();
      hashBox.textContent = 'Expected SHA-512 (Hex): ' + meta.sha512Hex;

      var parts = new Array(meta.totalChunks);
      var loaded = 0;
      for(var i=0; i<meta.totalChunks; i++){
        statusEl.textContent = 'Downloading part ' + (i+1) + ' / ' + meta.totalChunks + ' (' + (loaded/(1024*1024)).toFixed(1) + ' / ' + (meta.sizeBytes/(1024*1024)).toFixed(1) + ' MB)...';
        var ab = await fetchChunkWithRetry(i);
        parts[i] = ab;
        loaded += ab.byteLength;
        bar.style.width = Math.min(95, Math.round((loaded / meta.sizeBytes) * 95)) + '%';
      }

      if(loaded !== meta.sizeBytes){
        throw new Error('Size mismatch: got ' + loaded + ' bytes, expected ' + meta.sizeBytes);
      }

      var blob = new Blob(parts, { type:'application/vnd.microsoft.portable-executable' });
      statusEl.textContent = 'Verifying SHA-512 integrity...';
      if(window.crypto && window.crypto.subtle){
        var fullBuf = await blob.arrayBuffer();
        var digest = await window.crypto.subtle.digest('SHA-512', fullBuf);
        var actualHex = toHex(digest);
        if(actualHex !== meta.sha512Hex){
          throw new Error('SHA-512 verification failed!');
        }
        hashBox.textContent = 'SHA-512 Verified ✓ : ' + actualHex;
      }

      if(readyUrl) URL.revokeObjectURL(readyUrl);
      readyUrl = URL.createObjectURL(blob);
      bar.style.width = '100%';
      statusEl.className = 'status ok';
      statusEl.textContent = 'Download complete & SHA-512 verified! Saving ' + FILE_NAME + '...';
      saveBtn.disabled = false;
      triggerSave();
    }catch(err){
      statusEl.className = 'status err';
      statusEl.textContent = 'Download failed: ' + String(err && err.message ? err.message : err);
      retryBtn.style.display = 'inline-flex';
    }
  }
  retryBtn.addEventListener('click', run);
  run();
})();
</script>
</body>
</html>`);
    }

    try {
      const contentType = fileName.endsWith('.yml')
        ? 'text/yaml; charset=utf-8'
        : fileName.endsWith('.sha512') || fileName.endsWith('.sha256')
          ? 'text/plain; charset=utf-8'
          : fileName.endsWith('.blockmap')
            ? 'application/octet-stream'
            : 'application/vnd.microsoft.portable-executable';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(resolved.targetFile);
    } catch {
      return res.status(500).json({ ok: false, error: 'Unable to read Windows installer artifact.' });
    }
  });

  app.get('/templates/MY-ERP-SHOP-Stock-Import-Template.xlsx', (_req, res) => {
    const publicFile = path.resolve(__dirname, 'public', 'templates', 'MY-ERP-SHOP-Stock-Import-Template.xlsx');
    const distFile = path.resolve(__dirname, 'dist', 'templates', 'MY-ERP-SHOP-Stock-Import-Template.xlsx');
    const targetFile = fs.existsSync(publicFile) ? publicFile : distFile;
    if (!fs.existsSync(targetFile)) {
      return res.status(404).json({ ok: false, error: 'Excel template not found.' });
    }
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="MY-ERP-SHOP-Stock-Import-Template.xlsx"'
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(targetFile);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    let appUrlHost = '';
    try {
      if (process.env.APP_URL) {
        appUrlHost = new URL(process.env.APP_URL).hostname;
      }
    } catch {
      // ignore invalid APP_URL
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: [
          '.run.app',
          '.aistudio.google.com',
          '.googleusercontent.com',
          '.workers.dev',
          'localhost',
          '127.0.0.1',
          ...(appUrlHost ? [appUrlHost] : []),
        ],
      },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-vite-client-ws-when-hmr-off',
          enforce: 'post',
          transform(code, id) {
            const cleanId = id.split('?')[0].replace(/\\/g, '/');
            if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
              return {
                code: code.replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR/WS disabled in middleware mode */'
                ),
                map: null,
              };
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    offlineUpdater.markRestartCompleted(SERVER_UPDATES_DIR);
    const packagedDistDir = path.resolve(__dirname, 'dist');
    const getActiveDistDir = () =>
      offlineUpdater.resolveActiveDistDir(
        SERVER_UPDATES_DIR,
        packagedDistDir,
        APP_VERSION
      ).distDir;

    app.use((req, res, next) => {
      express.static(getActiveDistDir(), {
        setHeaders: (response, filePath) => {
          const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`) && !filePath.endsWith('.html');
          response.setHeader(
            'Cache-Control',
            isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store, no-cache, must-revalidate'
          );
        },
      })(req, res, next);
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(getActiveDistDir(), 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MY ERP SHOP Server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
  });
}

startServer();
