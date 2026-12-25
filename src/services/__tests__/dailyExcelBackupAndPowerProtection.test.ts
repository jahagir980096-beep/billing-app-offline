import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as XLSX from 'xlsx';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildProtectedDailyExcelBackup,
  formatDailyExcelFileName,
  getLocalExcelBackupHistory,
  runAutomaticDailyExcelBackup,
  verifyExcelBackupBytes,
  DAILY_EXCEL_HISTORY_STORAGE_KEY,
  DAILY_EXCEL_LAST_HASH_STORAGE_KEY,
} from '../dailyExcelBackupService';
import {
  buildRestorePreviewFromJson,
  executeSafeVerifiedRestore,
  getRestoreHistory,
  parseAndPreviewExcelBackup,
  parseAndPreviewZipBackup,
  RESTORE_HISTORY_STORAGE_KEY,
} from '../backupRestoreCenterService';
import { erpStore } from '../erpStore';

const require = createRequire(import.meta.url);
const diskMgr = require('../../../electron/dailyExcelBackupDisk.cjs') as {
  BACKUP_FOLDER_NAME: string;
  VAULT_FOLDER_NAME: string;
  saveDailyExcelAtomic: (baseDir: string, payload: Record<string, unknown>) => {
    ok: boolean;
    diskPath?: string;
    vaultCopyPath?: string;
    archivedPreviousPath?: string;
    fileSizeBytes?: number;
    sha256?: string;
    readOnlyLocked?: boolean;
    error?: string;
  };
  verifyDailyExcelFileOnDisk: (
    baseDir: string,
    fileName: string,
    opts?: { autoRecoverFromVault?: boolean }
  ) => {
    ok: boolean;
    valid: boolean;
    corrupt: boolean;
    sha256?: string;
    expectedSha256?: string;
    recoveredFromVault?: boolean;
    error?: string;
  };
  scanAndListDailyExcelHistory: (baseDir: string) => {
    ok: boolean;
    folderPath?: string;
    entries?: Array<Record<string, unknown>>;
    orphanedTempFilesCleaned?: string[];
    corruptFilesDetected?: string[];
    error?: string;
  };
};

function createMultiBranchErpSnapshot(extraSalesCount = 0): string {
  const branches = [
    { id: 'br_magic', name: 'Magic Phone', code: 'MP' },
    { id: 'br_bluemax', name: 'Blue Max', code: 'BM' },
    { id: 'br_bloom', name: 'Bloom New Magic', code: 'BNM' },
    { id: 'br_newmagic', name: 'New Magic Point Trading', code: 'NMPT' },
  ];

  const mobilePhones = [
    {
      id: 'mob_1',
      branchId: 'br_magic',
      brand: 'Samsung',
      model: 'A16 5G',
      ram: '8GB',
      storage: '128GB',
      color: 'Black',
      barcode: '14000001',
      imei1: '351234567890101',
      status: 'in_stock',
      purchasePrice: 600,
      sellingPrice: 899,
      purchaseDate: '2026-12-13',
    },
    {
      id: 'mob_2',
      branchId: 'br_bluemax',
      brand: 'Apple',
      model: 'iPhone 16',
      ram: '8GB',
      storage: '256GB',
      color: 'Blue',
      barcode: '24000001',
      imei1: '351234567890202',
      status: 'in_stock',
      purchasePrice: 2700,
      sellingPrice: 3199,
      purchaseDate: '2026-12-13',
    },
    {
      id: 'mob_3',
      branchId: 'br_bloom',
      brand: 'Vivo',
      model: 'Y05',
      ram: '4GB',
      storage: '128GB',
      color: 'Green',
      barcode: '34000001',
      imei1: '351234567890303',
      status: 'in_stock',
      purchasePrice: 450,
      sellingPrice: 699,
      purchaseDate: '2026-12-13',
    },
    {
      id: 'mob_4',
      branchId: 'br_newmagic',
      brand: 'Redmi',
      model: '13C 5G',
      ram: '4GB',
      storage: '128GB',
      color: 'Silver',
      barcode: '44000001',
      imei1: '351234567890404',
      status: 'in_stock',
      purchasePrice: 400,
      sellingPrice: 599,
      purchaseDate: '2026-12-13',
    },
  ];

  const watches = [
    {
      id: 'wat_1',
      branchId: 'br_magic',
      brand: 'CASIO',
      model: '159',
      barcode: '14000008',
      stock: 5,
      purchasePrice: 80,
      sellingPrice: 149,
    },
  ];

  const accessories = [
    {
      id: 'acc_1',
      branchId: 'br_bluemax',
      nameEn: 'LCD SAMSUNG A16',
      sku: 'LCD-A16',
      barcode: '14000012',
      stock: 10,
      purchasePrice: 109,
      sellingPrice: 180,
    },
  ];

  const sales: Array<Record<string, unknown>> = [
    {
      id: 'sale_1',
      branchId: 'br_magic',
      invoiceNumber: 'INV-1001',
      customerId: 'cust_1',
      customerName: 'Walk-in Customer',
      saleDate: '2026-12-13',
      grandTotal: 149,
      paidAmount: 149,
      balance: 0,
      paymentMethod: 'card',
      status: 'posted',
      items: [
        {
          itemId: 'wat_1',
          nameEn: 'CASIO 159',
          barcode: '14000008',
          quantity: 1,
          unitPrice: 149,
          purchaseCost: 80,
          total: 149,
        },
      ],
    },
  ];

  for (let i = 0; i < extraSalesCount; i++) {
    const b = branches[i % branches.length];
    sales.push({
      id: `sale_bulk_${i + 1}`,
      branchId: b.id,
      invoiceNumber: `INV-B-${i + 1}`,
      customerId: 'cust_1',
      customerName: `Customer ${i + 1}`,
      saleDate: '2026-12-13',
      grandTotal: 120,
      paidAmount: 120,
      balance: 0,
      paymentMethod: i % 2 === 0 ? 'cash' : 'card',
      status: 'posted',
      items: [
        {
          itemId: 'acc_1',
          nameEn: 'USB-C Cable',
          barcode: `BC-${i + 1}`,
          quantity: 1,
          unitPrice: 120,
          purchaseCost: 50,
          total: 120,
        },
      ],
    });
  }

  return JSON.stringify({
    version: '1.0.15',
    database: {
      branches,
      employees: [
        { id: 'emp_1', branchId: 'br_magic', name: 'Admin', username: 'admin', role: 'admin', password: 'SECRET_DO_NOT_EXPORT' },
      ],
      mobilePhones,
      watches,
      accessories,
      noStockServices: [{ id: 'srv_1', branchId: 'br_magic', serviceName: 'Screen Guard Install', sellingPrice: 20 }],
      stockBatches: [{ id: 'bat_1', branchId: 'br_bluemax', productId: 'acc_1', batchBarcode: 'B-101', qtyRemaining: 10, purchasePrice: 109 }],
      purchases: [
        {
          id: 'pur_1',
          branchId: 'br_magic',
          invoiceNumber: 'PUR-1001',
          partyId: 'sup_1',
          partyName: 'Gulf Distributors',
          purchaseDate: '2026-12-13',
          totalAmount: 600,
          paidAmount: 600,
          balance: 0,
          status: 'posted',
          items: [
            { itemId: 'mob_1', nameEn: 'Samsung A16 5G', barcode: '14000001', quantity: 1, unitPrice: 600, total: 600 },
          ],
        },
      ],
      sales,
      salesReturns: [],
      purchaseReturns: [],
      parties: [
        { id: 'cust_1', branchId: 'br_magic', type: 'customer', name: 'Walk-in Customer', phone: '55001122', balance: 0 },
        { id: 'sup_1', branchId: 'br_magic', type: 'supplier', name: 'Gulf Distributors', phone: '44001122', balance: 0 },
      ],
      paymentVouchers: [{ id: 'pv_1', branchId: 'br_magic', partyId: 'sup_1', amount: 600, paymentMethod: 'cash', date: '2026-12-13' }],
      dailyCashRecords: [{ id: 'dc_1', branchId: 'br_magic', date: '2026-12-13', closingCash: 1500, status: 'closed' }],
      cashbook: [{ id: 'cb_1', branchId: 'br_magic', date: '2026-12-13', type: 'in', amount: 149, description: 'POS Sale' }],
      expenses: [{ id: 'exp_1', branchId: 'br_magic', date: '2026-12-13', category: 'Rent', amount: 200, description: 'Shop Utility' }],
      serviceJobs: [{ id: 'job_1', branchId: 'br_magic', customerName: 'Ali', brand: 'Apple', model: 'iPhone 14', serviceCharge: 150, status: 'completed' }],
      warrantyDiaryEntries: [{ id: 'war_1', branchId: 'br_magic', customerName: 'Ali', itemName: 'Samsung A16', warrantyEndDate: '2027-12-13' }],
      rechargeEntries: [{ id: 'rec_1', branchId: 'br_magic', date: '2026-12-13', amount: 50, profit: 3 }],
      stockAdjustments: [{ id: 'adj_1', branchId: 'br_magic', itemId: 'wat_1', quantityDelta: 1, reason: 'Audit', date: '2026-12-13' }],
      settings: { shopNameEn: 'MY ERP SHOP', currency: 'QAR', apiSecretToken: 'HIDDEN_SECRET' },
    },
  });
}

describe('MY ERP SHOP — Automatic Daily Excel Backup & Power Failure Protection (All 12 Scenarios)', () => {
  let tmpBaseDir: string;
  const memStorage = new Map<string, string>();

  beforeEach(() => {
    tmpBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myerp-excel-backup-test-'));
    memStorage.clear();
    if (typeof (globalThis as Record<string, unknown>).localStorage === 'undefined') {
      (globalThis as Record<string, unknown>).localStorage = {
        getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
        setItem: (k: string, v: string) => {
          memStorage.set(k, String(v));
        },
        removeItem: (k: string) => {
          memStorage.delete(k);
        },
        clear: () => memStorage.clear(),
      };
    }
    if (typeof (globalThis as Record<string, unknown>).window === 'undefined') {
      (globalThis as Record<string, unknown>).window = globalThis;
    }
    localStorage.removeItem(DAILY_EXCEL_HISTORY_STORAGE_KEY);
    localStorage.removeItem(DAILY_EXCEL_LAST_HASH_STORAGE_KEY);
    localStorage.removeItem(RESTORE_HISTORY_STORAGE_KEY);
    // Attach simulated Electron desktop excelBackup bridge backed by real diskMgr on tmpBaseDir
    (globalThis as unknown as { myErpDesktop?: unknown }).myErpDesktop = {
      excelBackup: {
        saveDailyExcel: async (payload: Record<string, unknown>) =>
          diskMgr.saveDailyExcelAtomic(tmpBaseDir, payload),
        listDailyExcelHistory: async () => diskMgr.scanAndListDailyExcelHistory(tmpBaseDir),
        verifyDailyExcelFile: async (fileName: string) =>
          diskMgr.verifyDailyExcelFileOnDisk(tmpBaseDir, fileName, { autoRecoverFromVault: true }),
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { myErpDesktop?: unknown }).myErpDesktop;
    try {
      // Make read-only files writable before cleaning temp dir
      const walkUnlock = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir)) {
          const full = path.join(dir, entry);
          const stat = fs.lstatSync(full);
          if (stat.isDirectory()) {
            walkUnlock(full);
          } else {
            try {
              fs.chmodSync(full, 0o644);
            } catch {
              // ignore
            }
          }
        }
      };
      walkUnlock(tmpBaseDir);
      fs.rmSync(tmpBaseDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('Scenarios 1-4: Startup, App Close, Windows Shutdown & Restart produce verified Read-Only daily .xlsx backups', async () => {
    const snap = createMultiBranchErpSnapshot();

    // 1. Startup backup
    const startupRes = await runAutomaticDailyExcelBackup(snap, {
      dateYmd: '2026-12-13',
      trigger: 'startup',
      force: true,
    });
    expect(startupRes.ok).toBe(true);
    expect(startupRes.entry.fileName).toBe('ERP_BACKUP_2026-12-13.xlsx');
    expect(startupRes.entry.status).toBe('verified');
    expect(startupRes.entry.recordCountMatched).toBe(true);
    expect(startupRes.entry.readOnlyProtected).toBe(true);
    expect(startupRes.entry.vaultCopySaved).toBe(true);
    expect(startupRes.entry.sha256).toMatch(/^[a-f0-9]{64}$/);

    // Verify OS read-only mode (0444) and that raw passwords/tokens were scrubbed
    const mainFilePath = path.join(tmpBaseDir, 'MY_ERP_BACKUPS', 'ERP_BACKUP_2026-12-13.xlsx');
    expect(fs.existsSync(mainFilePath)).toBe(true);
    const stat = fs.statSync(mainFilePath);
    expect(stat.mode & 0o222).toBe(0); // Read-only locked!

    const parsedWb = XLSX.read(fs.readFileSync(mainFilePath), { type: 'buffer' });
    expect(parsedWb.SheetNames).toContain('BACKUP_METADATA');
    expect(parsedWb.SheetNames).toContain('MOBILE_STOCK');
    expect(parsedWb.SheetNames).toContain('IMEI_RECORDS');
    expect(parsedWb.SheetNames).toContain('SALES_ITEMS');
    expect(parsedWb.SheetNames).toContain('PURCHASE_ITEMS');
    expect(parsedWb.SheetNames).toContain('CASH_CLOSING');
    expect(parsedWb.SheetNames).toContain('PROFIT_RECORDS');
    const empRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['EMPLOYEES']);
    expect(empRows[0]?.password).toBeUndefined();

    // 2. App Close, 3. Windows Shutdown, 4. Windows Restart triggers
    for (const trig of ['app_close', 'os_shutdown', 'os_restart'] as const) {
      const res = await runAutomaticDailyExcelBackup(snap, {
        dateYmd: '2026-12-13',
        trigger: trig,
        force: true,
      });
      expect(res.ok).toBe(true);
      expect(res.entry.trigger).toBe(trig);
      expect(res.entry.status).toBe('verified');
    }

    expect(getLocalExcelBackupHistory().length).toBeGreaterThanOrEqual(4);
  });

  it('Scenarios 5-8: Power Failure, Crash, Mid-Backup Interruption & Corrupt Excel Detection auto-recover without harming valid backups', async () => {
    const snap = createMultiBranchErpSnapshot();
    const initial = await runAutomaticDailyExcelBackup(snap, {
      dateYmd: '2026-12-13',
      trigger: 'startup',
      force: true,
    });
    expect(initial.ok).toBe(true);

    const backupDir = path.join(tmpBaseDir, 'MY_ERP_BACKUPS');
    const mainFilePath = path.join(backupDir, 'ERP_BACKUP_2026-12-13.xlsx');
    const originalSha = initial.entry.sha256;

    // 5. Simulate sudden power cut leaving an orphaned .tmp file behind
    const orphanTmp = path.join(backupDir, 'ERP_BACKUP_2026-12-13.xlsx.999999.tmp');
    fs.writeFileSync(orphanTmp, Buffer.from('PARTIAL_POWER_CUT_GARBAGE'));

    // 7. Simulate mid-backup interruption sending truncated/corrupt bytes — MUST be rejected & never overwrite valid file
    const badSave = diskMgr.saveDailyExcelAtomic(tmpBaseDir, {
      base64Content: Buffer.from('TRUNCATED_CORRUPT_FILE').toString('base64'),
      dateYmd: '2026-12-13',
      fileName: 'ERP_BACKUP_2026-12-13.xlsx',
      sha256: 'deadbeef',
    });
    expect(badSave.ok).toBe(false);
    // Original valid file must remain untouched!
    const verifyAfterBadSave = await verifyExcelBackupBytes(new Uint8Array(fs.readFileSync(mainFilePath)), {
      expectedSha256: originalSha,
    });
    expect(verifyAfterBadSave.valid).toBe(true);

    // 8. Simulate corrupt/tampered Excel file on disk — verifyExcelBackupBytes detects corruption
    const corruptCheck = await verifyExcelBackupBytes(new Uint8Array(Buffer.from('CORRUPTED_BYTES_1234')));
    expect(corruptCheck.valid).toBe(false);
    expect(corruptCheck.corrupt).toBe(true);

    // Overwrite main file on disk with corrupt bytes (simulating disk corruption / employee tamper)
    fs.chmodSync(mainFilePath, 0o644);
    fs.writeFileSync(mainFilePath, Buffer.from('TAMPERED_OR_CORRUPT_XLSX_DATA'));

    // 6. Startup scan after power return/crash cleans orphan .tmp AND auto-recovers corrupt file from .vault/
    const scan = diskMgr.scanAndListDailyExcelHistory(tmpBaseDir);
    expect(scan.ok).toBe(true);
    expect(scan.orphanedTempFilesCleaned).toContain('ERP_BACKUP_2026-12-13.xlsx.999999.tmp');
    expect(scan.corruptFilesDetected).toContain('ERP_BACKUP_2026-12-13.xlsx');
    expect(fs.existsSync(orphanTmp)).toBe(false);

    // Verify restored file matches original SHA-256 100%
    const restoredVerify = await verifyExcelBackupBytes(new Uint8Array(fs.readFileSync(mainFilePath)), {
      expectedSha256: originalSha,
    });
    expect(restoredVerify.valid).toBe(true);
    expect(restoredVerify.sha256).toBe(originalSha);
  });

  it('Scenarios 9 & 11: Next-day rotation creates separate file per day and NEVER deletes/overwrites old backups; same-day updates archive prior version in .vault/', async () => {
    const snapDay1 = createMultiBranchErpSnapshot(0);
    const snapDay1Updated = createMultiBranchErpSnapshot(2);
    const snapDay2 = createMultiBranchErpSnapshot(4);

    // Day 1 initial
    const d1a = await runAutomaticDailyExcelBackup(snapDay1, {
      dateYmd: '2026-12-13',
      trigger: 'startup',
      force: true,
    });
    expect(d1a.ok).toBe(true);

    // Day 1 later update with new transactions -> archives earlier snapshot in .vault/
    const d1b = await runAutomaticDailyExcelBackup(snapDay1Updated, {
      dateYmd: '2026-12-13',
      trigger: 'periodic',
      force: true,
    });
    expect(d1b.ok).toBe(true);

    // Day 2 -> separate file ERP_BACKUP_2026-12-14.xlsx; Day 1 file stays untouched!
    const d2 = await runAutomaticDailyExcelBackup(snapDay2, {
      dateYmd: '2026-12-14',
      trigger: 'startup',
      force: true,
    });
    expect(d2.ok).toBe(true);
    expect(d2.entry.fileName).toBe(formatDailyExcelFileName('2026-12-14'));

    const backupDir = path.join(tmpBaseDir, 'MY_ERP_BACKUPS');
    const vaultDir = path.join(backupDir, '.vault');
    expect(fs.existsSync(path.join(backupDir, 'ERP_BACKUP_2026-12-13.xlsx'))).toBe(true);
    expect(fs.existsSync(path.join(backupDir, 'ERP_BACKUP_2026-12-14.xlsx'))).toBe(true);

    // Confirm versioned same-day snapshot was preserved in .vault/
    const vaultFiles = fs.readdirSync(vaultDir);
    expect(vaultFiles.some((f) => /^ERP_BACKUP_2026-12-13_v\d{6}\.xlsx$/.test(f))).toBe(true);
  });

  it('Scenario 10: Strict Branch Isolation across Magic Phone, Blue Max, Bloom New Magic & New Magic Point Trading', async () => {
    const snap = createMultiBranchErpSnapshot();

    // Full Super Admin backup retains all 4 branches with explicit branchId & branchName
    const allArtifact = await buildProtectedDailyExcelBackup(snap, {
      dateYmd: '2026-12-13',
      branchId: 'ALL',
      branchName: 'ALL BRANCHES',
    });
    const allWb = XLSX.read(allArtifact.bytes, { type: 'array' });
    const allMobiles = XLSX.utils.sheet_to_json<{ branchId: string; branchName: string }>(
      allWb.Sheets['MOBILE_STOCK']
    );
    expect(allMobiles.map((m) => m.branchName).sort()).toEqual([
      'Bloom New Magic',
      'Blue Max',
      'Magic Phone',
      'New Magic Point Trading',
    ]);

    // Single-branch scoped backup for Blue Max strictly excludes other branches
    const blueMaxArtifact = await buildProtectedDailyExcelBackup(snap, {
      dateYmd: '2026-12-13',
      branchId: 'br_bluemax',
      branchName: 'Blue Max',
    });
    const bmWb = XLSX.read(blueMaxArtifact.bytes, { type: 'array' });
    const bmMobiles = XLSX.utils.sheet_to_json<{ branchId: string; branchName: string }>(
      bmWb.Sheets['MOBILE_STOCK']
    );
    expect(bmMobiles.length).toBe(1);
    expect(bmMobiles[0].branchId).toBe('br_bluemax');
    expect(bmMobiles[0].branchName).toBe('Blue Max');
  });

  it('Scenario 12: Large database export (500+ sales + items) succeeds fast with exact DB === Excel record reconciliation', async () => {
    const largeSnap = createMultiBranchErpSnapshot(500);
    const startedAt = Date.now();
    const res = await runAutomaticDailyExcelBackup(largeSnap, {
      dateYmd: '2026-12-15',
      trigger: 'manual',
      force: true,
    });
    const elapsedMs = Date.now() - startedAt;

    expect(res.ok).toBe(true);
    expect(res.entry.status).toBe('verified');
    expect(res.entry.recordCountMatched).toBe(true);
    expect(res.entry.dbRecordCount).toBe(res.entry.excelRecordCount);
    expect(res.entry.excelRecordCount).toBeGreaterThan(1000);
    expect(elapsedMs).toBeLessThan(15_000);
  });

  it('Restore Center: Protected Excel (.xlsx) Backup restores all Mobiles, IMEIs, Watches, Accessories, Sales+Items, Purchases+Items & Branches cleanly', async () => {
    const snap = createMultiBranchErpSnapshot();
    const built = await buildProtectedDailyExcelBackup(snap, {
      dateYmd: '2026-12-13',
      trigger: 'manual',
    });

    // Clear live erpStore arrays to simulate offline empty device / disaster recovery
    erpStore.mobilePhones = [];
    erpStore.watches = [];
    erpStore.accessories = [];
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.dailyCashRecords = [];

    const preview = await parseAndPreviewExcelBackup(built.bytes, built.fileName);
    expect(preview.valid).toBe(true);
    expect(preview.counts.mobiles).toBe(4);
    expect(preview.counts.watches).toBe(1);
    expect(preview.counts.accessories).toBe(1);
    expect(preview.counts.sales).toBe(1);
    expect(preview.counts.purchases).toBe(1);
    expect(preview.branches.length).toBe(4);

    const restored = await executeSafeVerifiedRestore(preview, 'Admin', 'super_admin');
    expect(restored.ok).toBe(true);
    expect(restored.restoredRecords).toBeGreaterThan(10);
    expect(restored.branchesRestored).toBe(4);
    expect(erpStore.mobilePhones.length).toBe(4);
    expect(erpStore.watches.length).toBe(1);
    expect(erpStore.accessories.length).toBe(1);
    expect(erpStore.sales.length).toBe(1);
    expect(erpStore.sales[0].items.length).toBe(1);
    expect(erpStore.purchases.length).toBe(1);
    expect(erpStore.purchases[0].items.length).toBe(1);
    expect(erpStore.dailyCashRecords.length).toBe(1);
    expect(getRestoreHistory()[0]?.status).toBe('success');
  });

  it('Offline Snapshot Schema Restore & Atomic Rollback: restores mobileInventory/watchInventory/accessoryInventory keys and rolls back cleanly on corrupt/empty failure', async () => {
    // 1. Offline DB snapshot format (mobileInventory / watchInventory / accessoryInventory / attendance)
    const offlineSchemaJson = JSON.stringify({
      database: {
        branches: [{ id: 'br_magic', name: 'Magic Phone', code: 'MP' }],
        mobileInventory: [
          {
            id: 'mob_off_1',
            branchId: 'br_magic',
            brand: 'Samsung',
            model: 'S25',
            barcode: '88000001',
            imei1: '359999999999001',
            status: 'in_stock',
            purchasePrice: 2000,
            sellingPrice: 2499,
          },
        ],
        watchInventory: [
          { id: 'wat_off_1', branchId: 'br_magic', brand: 'Casio', model: 'G-Shock', barcode: '88000002', stock: 3, purchasePrice: 120, sellingPrice: 220 },
        ],
        accessoryInventory: [
          { id: 'acc_off_1', branchId: 'br_magic', nameEn: 'Fast Charger 45W', sku: 'FC45', barcode: '88000003', stock: 12, purchasePrice: 25, sellingPrice: 55 },
        ],
      },
    });

    erpStore.mobilePhones = [];
    erpStore.watches = [];
    erpStore.accessories = [];

    const offPreview = await buildRestorePreviewFromJson(offlineSchemaJson, 'offline_db', 'offline-snap.json');
    expect(offPreview.valid).toBe(true);
    expect(offPreview.counts.mobiles).toBe(1);
    expect(offPreview.counts.watches).toBe(1);
    expect(offPreview.counts.accessories).toBe(1);

    const offRes = await executeSafeVerifiedRestore(offPreview, 'Admin', 'super_admin');
    expect(offRes.ok).toBe(true);
    expect(erpStore.mobilePhones.some((m) => m.id === 'mob_off_1')).toBe(true);
    expect(erpStore.watches.some((w) => w.id === 'wat_off_1')).toBe(true);
    expect(erpStore.accessories.some((a) => a.id === 'acc_off_1')).toBe(true);

    // 2. Corrupt ZIP is rejected cleanly before touching live store
    const badZip = await parseAndPreviewZipBackup(new Uint8Array(Buffer.from('NOT_A_ZIP_FILE')), 'broken.zip');
    expect(badZip.valid).toBe(false);

    // 3. Failed restore attempt leaves existing live records 100% intact (rollback protection)
    const beforeMobileCount = erpStore.mobilePhones.length;
    const failedRes = await executeSafeVerifiedRestore(badZip, 'Admin', 'super_admin');
    expect(failedRes.ok).toBe(false);
    expect(erpStore.mobilePhones.length).toBe(beforeMobileCount);
  });
});
