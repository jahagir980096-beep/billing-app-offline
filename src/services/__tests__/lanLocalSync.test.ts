import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createLanSyncEngine, isPrivateLanIp } = require('../../../electron/lanSyncServer.cjs');

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'billing-lan-sync-test-'));
}

async function httpJson(
  baseUrl: string,
  urlPath: string,
  options: { method?: string; token?: string; body?: any } = {}
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function openSseListener(baseUrl: string, ticket: string): Promise<{
  events: Array<{ event: string; data: any }>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const events: Array<{ event: string; data: any }> = [];
    const req = http.get(`${baseUrl}/api/lan/events?ticket=${encodeURIComponent(ticket)}`, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`SSE failed with status ${res.statusCode}`));
        return;
      }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        const parts = buf.split('\n\n');
        buf = parts.pop() || '';
        for (const block of parts) {
          const lines = block.split('\n');
          let eventName = 'message';
          let dataRaw = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
          }
          if (dataRaw) {
            try {
              events.push({ event: eventName, data: JSON.parse(dataRaw) });
            } catch {
              events.push({ event: eventName, data: dataRaw });
            }
          }
        }
      });
      resolve({
        events,
        close: () => {
          try { req.destroy(); } catch {}
          try { res.destroy(); } catch {}
        },
      });
    });
    req.on('error', reject);
  });
}

describe('Direct Local Disk (SQLite) & Private LAN Database Sync', () => {
  let tempDir = '';
  let engine: any = null;
  let baseUrl = '';

  beforeEach(async () => {
    tempDir = makeTempDir();
    engine = createLanSyncEngine({
      baseDir: tempDir,
      shopDataDir: path.join(tempDir, 'shop-data'),
      appVersion: '2.0.0-test',
      serverName: 'Test PC Server',
      enableUdpDiscovery: false,
      enableAutoBackup: false,
    });
    const started = await engine.startStandaloneHttpServer({ port: 0, host: '127.0.0.1' });
    baseUrl = `http://127.0.0.1:${started.port}`;
  });

  afterEach(async () => {
    if (engine) {
      await engine.close();
      engine = null;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('allows private LAN/loopback IPs and blocks public internet IPs', () => {
    expect(isPrivateLanIp('127.0.0.1')).toBe(true);
    expect(isPrivateLanIp('::1')).toBe(true);
    expect(isPrivateLanIp('192.168.1.42')).toBe(true);
    expect(isPrivateLanIp('10.0.0.5')).toBe(true);
    expect(isPrivateLanIp('172.16.4.10')).toBe(true);
    expect(isPrivateLanIp('::ffff:192.168.0.101')).toBe(true);

    expect(isPrivateLanIp('8.8.8.8')).toBe(false);
    expect(isPrivateLanIp('172.32.1.1')).toBe(false);
    expect(isPrivateLanIp('203.0.113.55')).toBe(false);
  });

  it('creates shop-data/shop.sqlite and enforces first-run admin setup, auth, and lockout', async () => {
    expect(fs.existsSync(path.join(tempDir, 'shop-data', 'shop.sqlite'))).toBe(true);

    // Unauthenticated pull must be rejected
    const unauth = await httpJson(baseUrl, '/api/lan/pull?sinceSeq=0');
    expect(unauth.status).toBe(401);

    // Discover reports requiresSetup = true before first admin is created
    const disc1 = await httpJson(baseUrl, '/api/lan/discover');
    expect(disc1.status).toBe(200);
    expect(disc1.data.requiresSetup).toBe(true);

    // Setup first admin
    const setup = await httpJson(baseUrl, '/api/lan/auth/setup-admin', {
      method: 'POST',
      body: {
        username: 'admin',
        name: 'Shop Owner',
        password: 'StrongPassword123',
        pin: '4321',
        deviceId: 'pc-admin-1',
        deviceName: 'Owner PC',
      },
    });
    expect(setup.status).toBe(201);
    expect(setup.data.ok).toBe(true);
    expect(setup.data.token).toBeTruthy();

    // Second setup attempt must be locked (409)
    const setup2 = await httpJson(baseUrl, '/api/lan/auth/setup-admin', {
      method: 'POST',
      body: {
        username: 'attacker',
        name: 'Bad Actor',
        password: 'OtherPassword99',
      },
    });
    expect(setup2.status).toBe(409);

    // 5 consecutive failed logins return 401 and lock out the account; 6th attempt returns 429
    for (let i = 0; i < 5; i++) {
      const bad = await httpJson(baseUrl, '/api/lan/auth/login', {
        method: 'POST',
        body: { username: 'admin', password: 'wrong' },
      });
      expect(bad.status).toBe(401);
    }
    const locked = await httpJson(baseUrl, '/api/lan/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'wrong' },
    });
    expect(locked.status).toBe(429);
    expect(locked.data.retryAfterSec).toBeGreaterThan(0);
  });

  it('migrates legacy .erp-data/sync-state.json non-destructively with backup copy', async () => {
    await engine.close();
    const migDir = makeTempDir();
    const legacyDir = path.join(migDir, '.erp-data');
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyFile = path.join(legacyDir, 'sync-state.json');
    const legacyPayload = {
      collections: {
        branches: [{ id: 'BR-001', name: 'Main Branch', active: true }],
        sales: [{ id: 'sale-legacy-1', branchId: 'BR-001', invoiceNumber: 'INV-0001', total: 150 }],
      },
    };
    fs.writeFileSync(legacyFile, JSON.stringify(legacyPayload), 'utf8');

    const migEngine = createLanSyncEngine({
      baseDir: migDir,
      shopDataDir: path.join(migDir, 'shop-data'),
      legacySyncFile: legacyFile,
      enableUdpDiscovery: false,
      enableAutoBackup: false,
    });
    try {
      expect(migEngine.getRecordCount()).toBeGreaterThanOrEqual(2);
      // Original legacy file must remain untouched on disk
      expect(fs.existsSync(legacyFile)).toBe(true);
      const backupFiles = fs.readdirSync(path.join(migDir, 'shop-data', 'backups'));
      expect(backupFiles.some((f) => f.startsWith('pre-migration-legacy-'))).toBe(true);
    } finally {
      await migEngine.close();
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });

  it('syncs all 8 modules PC<->Mobile with live multi-device SSE and duplicate prevention', async () => {
    const adminSetup = await httpJson(baseUrl, '/api/lan/auth/setup-admin', {
      method: 'POST',
      body: {
        username: 'owner',
        name: 'Owner',
        password: 'OwnerPass2026!',
        deviceId: 'pc-host',
        deviceName: 'PC Host',
      },
    });
    const adminToken = adminSetup.data.token;

    // Seed all 8 required business modules from PC
    const seedRes = await httpJson(baseUrl, '/api/lan/seed-from-pc', {
      method: 'POST',
      token: adminToken,
      body: {
        snapshot: {
          branches: [
            { id: 'BR-001', name: 'Main Branch' },
            { id: 'BR-002', name: 'Second Branch' },
          ],
          users: [
            { id: 'emp-1', username: 'sales1', name: 'Sales One', role: 'salesman', branchId: 'BR-001', pin: '1111', active: true },
            { id: 'emp-2', username: 'sales2', name: 'Sales Two', role: 'salesman', branchId: 'BR-002', pin: '2222', active: true },
          ],
          sales: [{ id: 'sale-1', branchId: 'BR-001', invoiceNumber: 'INV-1001', total: 250, updatedAt: '2026-12-28T09:00:00.000Z' }],
          accessories: [{ id: 'acc-1', branchId: 'BR-001', name: 'USB-C Cable', stock: 20 }],
          parties: [{ id: 'cust-1', branchId: 'BR-001', name: 'Ali Hassan', balance: 500 }],
          partyTransactions: [{ id: 'udhar-1', branchId: 'BR-001', partyId: 'cust-1', amount: 500, type: 'credit' }],
          purchases: [{ id: 'pur-1', branchId: 'BR-001', billNo: 'PUR-001', total: 1000 }],
          paymentVouchers: [{ id: 'pay-1', branchId: 'BR-001', voucherNo: 'PV-001', amount: 200 }],
          salesReturns: [{ id: 'ret-1', branchId: 'BR-001', returnNo: 'SR-001', total: 50 }],
          cashbook: [{ id: 'exp-1', branchId: 'BR-001', category: 'Tea', amount: 15, type: 'expense' }],
        },
      },
    });
    expect(seedRes.status).toBe(200);
    expect(seedRes.data.ok).toBe(true);

    // Log in two simultaneous mobile devices in BR-001 and BR-002
    const m1 = await httpJson(baseUrl, '/api/lan/auth/login', {
      method: 'POST',
      body: { username: 'sales1', password: '1111', deviceId: 'mob-1', deviceName: 'Phone 1' },
    });
    const m2 = await httpJson(baseUrl, '/api/lan/auth/login', {
      method: 'POST',
      body: { username: 'sales1', password: '1111', deviceId: 'mob-2', deviceName: 'Phone 2' },
    });
    const mOtherBranch = await httpJson(baseUrl, '/api/lan/auth/login', {
      method: 'POST',
      body: { username: 'sales2', password: '2222', deviceId: 'mob-br2', deviceName: 'Branch 2 Phone' },
    });
    expect(m1.status).toBe(200);
    expect(m2.status).toBe(200);
    expect(mOtherBranch.status).toBe(200);

    // Connect two simultaneous SSE listeners via single-use tickets
    const t1 = await httpJson(baseUrl, '/api/lan/events/ticket', { method: 'POST', token: m1.data.token });
    const t2 = await httpJson(baseUrl, '/api/lan/events/ticket', { method: 'POST', token: m2.data.token });
    expect(t1.data.ticket).toBeTruthy();
    expect(t2.data.ticket).toBeTruthy();

    const sse1 = await openSseListener(baseUrl, t1.data.ticket);
    const sse2 = await openSseListener(baseUrl, t2.data.ticket);

    try {
      // Mobile 1 pulls BR-001 records — must see all 8 modules & NOT BR-002 data
      const pull1 = await httpJson(baseUrl, '/api/lan/pull?sinceSeq=0', { token: m1.data.token });
      const cols = new Set(pull1.data.changes.map((c: any) => c.collection));
      expect(cols.has('sales')).toBe(true);
      expect(cols.has('accessory_inventory')).toBe(true);
      expect(cols.has('parties')).toBe(true);
      expect(cols.has('party_transactions')).toBe(true);
      expect(cols.has('purchases')).toBe(true);
      expect(cols.has('payment_vouchers')).toBe(true);
      expect(cols.has('sales_returns')).toBe(true);
      expect(cols.has('cashbook')).toBe(true);

      // Branch 2 phone must NOT see BR-001 sales
      const pullBr2 = await httpJson(baseUrl, '/api/lan/pull?sinceSeq=0', { token: mOtherBranch.data.token });
      const br2Sales = pullBr2.data.changes.filter((c: any) => c.collection === 'sales');
      expect(br2Sales.length).toBe(0);

      // Branch 2 phone attempting to push into BR-001 must be rejected (branch_forbidden)
      const crossPush = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: mOtherBranch.data.token,
        body: {
          deviceId: 'mob-br2',
          ops: [
            {
              opId: 'op-cross-branch',
              collection: 'sales',
              docId: 'sale-bad-br',
              op: 'upsert',
              data: { id: 'sale-bad-br', branchId: 'BR-001', invoiceNumber: 'INV-9999', total: 99 },
            },
          ],
        },
      });
      expect(crossPush.data.rejectedCount).toBe(1);
      expect(crossPush.data.rejected[0].error).toBe('branch_forbidden');

      // Mobile 1 pushes a new bill after simulated Wi-Fi reconnect
      const newBillOp = {
        opId: 'op-mob1-sale-2',
        collection: 'sales',
        docId: 'sale-2',
        op: 'upsert',
        data: { id: 'sale-2', branchId: 'BR-001', invoiceNumber: 'INV-1002', total: 420, updatedAt: '2026-12-28T09:10:00.000Z' },
      };
      const push1 = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: m1.data.token,
        body: { deviceId: 'mob-1', ops: [newBillOp] },
      });
      expect(push1.data.appliedCount).toBe(1);

      // Retry exact same opId -> MUST skip as duplicate (zero duplicate bills!)
      const retry = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: m1.data.token,
        body: { deviceId: 'mob-1', ops: [newBillOp] },
      });
      expect(retry.data.duplicateCount).toBe(1);
      expect(retry.data.appliedCount).toBe(0);

      // Different opId / docId with SAME invoiceNumber in SAME branch -> MUST conflict
      const dupInv = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: m2.data.token,
        body: {
          deviceId: 'mob-2',
          ops: [
            {
              opId: 'op-mob2-dup-inv',
              collection: 'sales',
              docId: 'sale-2-dup',
              op: 'upsert',
              data: { id: 'sale-2-dup', branchId: 'BR-001', invoiceNumber: 'INV-1002', total: 420 },
            },
          ],
        },
      });
      expect(dupInv.data.conflictCount).toBe(1);
      expect(dupInv.data.conflicts[0].reason).toBe('duplicate_doc_number');

      // Wait briefly for SSE delivery to both connected mobile devices
      await new Promise((r) => setTimeout(r, 120));
      const sse2Deltas = sse2.events.filter((e) => e.event === 'sync:delta');
      expect(sse2Deltas.length).toBeGreaterThanOrEqual(1);
      expect(sse2Deltas.some((e) => e.data.changes.some((c: any) => c.docId === 'sale-2'))).toBe(true);

      // Conflict check: stale baseVersion must be rejected safely
      const stalePush = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: m2.data.token,
        body: {
          deviceId: 'mob-2',
          ops: [
            {
              opId: 'op-stale-ver',
              collection: 'sales',
              docId: 'sale-2',
              op: 'upsert',
              baseVersion: 0,
              data: { id: 'sale-2', branchId: 'BR-001', invoiceNumber: 'INV-1002', total: 1 },
            },
          ],
        },
      });
      expect(stalePush.data.conflictCount).toBe(1);
      expect(stalePush.data.conflicts[0].reason).toBe('stale_version');

      // Soft-deleted record cannot be resurrected by a stale client
      const delRes = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: adminToken,
        body: {
          deviceId: 'pc-host',
          ops: [
            {
              opId: 'op-del-exp',
              collection: 'cashbook',
              docId: 'exp-1',
              op: 'delete',
              data: { id: 'exp-1', branchId: 'BR-001' },
            },
          ],
        },
      });
      expect(delRes.data.appliedCount).toBe(1);

      const resurrect = await httpJson(baseUrl, '/api/lan/push', {
        method: 'POST',
        token: m1.data.token,
        body: {
          deviceId: 'mob-1',
          ops: [
            {
              opId: 'op-resurrect',
              collection: 'cashbook',
              docId: 'exp-1',
              op: 'upsert',
              data: { id: 'exp-1', branchId: 'BR-001', amount: 999, updatedAt: '2026-12-28T08:00:00.000Z' },
            },
          ],
        },
      });
      expect(resurrect.data.conflictCount).toBe(1);
      expect(resurrect.data.conflicts[0].reason).toBe('deleted_on_server');

      // Revoking Mobile 2 immediately invalidates its Bearer token
      const rev = await httpJson(baseUrl, '/api/lan/devices/revoke', {
        method: 'POST',
        token: adminToken,
        body: { deviceId: 'mob-2' },
      });
      expect(rev.data.ok).toBe(true);
      const afterRevoke = await httpJson(baseUrl, '/api/lan/pull?sinceSeq=0', { token: m2.data.token });
      expect(afterRevoke.status).toBe(401);
    } finally {
      sse1.close();
      sse2.close();
    }
  });

  it('creates verified SQLite backups, survives restart, and restores cleanly with safety backup', async () => {
    const setup = await httpJson(baseUrl, '/api/lan/auth/setup-admin', {
      method: 'POST',
      body: { username: 'admin', name: 'Admin', password: 'BackupPassword1!' },
    });
    const token = setup.data.token;

    await httpJson(baseUrl, '/api/lan/push', {
      method: 'POST',
      token,
      body: {
        deviceId: 'pc-host',
        ops: [
          { opId: 'bkp-op-1', collection: 'sales', docId: 'sale-b1', op: 'upsert', data: { id: 'sale-b1', branchId: 'BR-001', invoiceNumber: 'INV-B1', total: 100 } },
          { opId: 'bkp-op-2', collection: 'parties', docId: 'cust-b1', op: 'upsert', data: { id: 'cust-b1', branchId: 'BR-001', name: 'Salman' } },
        ],
      },
    });

    const bkpRes = await httpJson(baseUrl, '/api/lan/backups/create', { method: 'POST', token });
    expect(bkpRes.status).toBe(200);
    expect(bkpRes.data.ok).toBe(true);
    const savedBackupFile = bkpRes.data.backup.fileName;
    const savedCount = engine.getRecordCount();
    expect(savedCount).toBe(2);

    // Setup returns serverId + latestSeq
    expect(setup.data.serverId).toBeTruthy();

    // Add extra record after backup
    await httpJson(baseUrl, '/api/lan/push', {
      method: 'POST',
      token,
      body: {
        deviceId: 'pc-host',
        ops: [
          { opId: 'bkp-op-3', collection: 'sales', docId: 'sale-after', op: 'upsert', data: { id: 'sale-after', branchId: 'BR-001', invoiceNumber: 'INV-B2', total: 300 } },
        ],
      },
    });
    expect(engine.getRecordCount()).toBe(3);

    // Simulate full PC server restart & DB recovery
    await engine.close();
    engine = createLanSyncEngine({
      baseDir: tempDir,
      shopDataDir: path.join(tempDir, 'shop-data'),
      appVersion: '2.0.0-test',
      enableUdpDiscovery: false,
      enableAutoBackup: false,
    });
    const restarted = await engine.startStandaloneHttpServer({ port: 0, host: '127.0.0.1' });
    baseUrl = `http://127.0.0.1:${restarted.port}`;
    expect(engine.getRecordCount()).toBe(3);

    // Existing saved session token MUST keep working across PC restart without re-login!
    const meAfterRestart = await httpJson(baseUrl, '/api/lan/auth/me', { token });
    expect(meAfterRestart.status).toBe(200);
    expect(meAfterRestart.data.ok).toBe(true);
    expect(meAfterRestart.data.serverId).toBe(setup.data.serverId);

    // Verify SSE sends sync:ready event immediately on connect
    const ticketRes = await httpJson(baseUrl, '/api/lan/events/ticket', { method: 'POST', token });
    const sseCheck = await openSseListener(baseUrl, ticketRes.data.ticket);
    await new Promise((r) => setTimeout(r, 80));
    expect(sseCheck.events.some((e) => e.event === 'sync:ready' && e.data?.serverId === setup.data.serverId)).toBe(true);
    sseCheck.close();

    // Restore from verified backup using the same saved token
    const restoreRes = await httpJson(baseUrl, '/api/lan/backups/restore', {
      method: 'POST',
      token,
      body: { fileName: savedBackupFile },
    });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.data.ok).toBe(true);
    expect(restoreRes.data.recordCount).toBe(2);
    expect(restoreRes.data.safetyBackup).toContain('pre_restore');
    expect(engine.getRecordCount()).toBe(2);
  });
});
