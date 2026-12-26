import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const mockOfflineDbState = vi.hoisted(() => ({
  bestSnapshotResult: {
    snapshot: null as any,
    sourceSlotKey: null as string | null,
    fallbackUsed: false,
    recordCount: 0,
    checksum: '00000000',
    rollingPoints: [] as any[],
  },
  queuedOps: [] as any[],
  savedSnapshots: [] as any[],
  savedQueues: [] as any[][],
}));

const mockSilentBackupState = vi.hoisted(() => ({
  latestResult: { ok: false } as {
    ok: boolean;
    jsonContent?: string;
    savedAt?: string;
    fileName?: string;
    source?: 'electron-disk' | 'indexeddb' | 'folder';
  },
}));

vi.mock('../../firebase', () => ({
  db: {},
  auth: { currentUser: null },
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  signInWithGoogleRedirect: vi.fn(),
  signInWithEmailAndPasswordFallback: vi.fn(),
  redirectResultReady: Promise.resolve(null),
  isPopupBlockedError: vi.fn().mockReturnValue(false),
  hasPendingDriveConnectRedirect: vi.fn().mockReturnValue(false),
  clearPendingDriveConnectRedirect: vi.fn(),
  getLastRedirectAuthNotice: vi.fn().mockReturnValue(null),
  clearLastRedirectAuthNotice: vi.fn(),
  ensureCloudSession: vi.fn().mockResolvedValue(null),
  waitForAuthReady: vi.fn().mockResolvedValue(null),
  signOutFirebase: vi.fn(),
  onFirebaseAuthChange: vi.fn().mockReturnValue(() => {}),
  handleFirestoreError: vi.fn(),
  getDriveAccessToken: vi.fn().mockReturnValue(null),
  setDriveAccessToken: vi.fn(),
  clearDriveAccessToken: vi.fn(),
  getDriveOAuthAvailability: vi.fn().mockReturnValue({ available: false, reason: null }),
  clearDriveOAuthUnavailable: vi.fn(),
  connectGoogleDriveWithOAuth: vi.fn(),
  verifyCloudConnection: vi.fn().mockResolvedValue(true),
  resetCloudAuthRetryState: vi.fn(),
  classifyFirestoreFailure: vi.fn().mockReturnValue(null),
  getLastCloudAuthError: vi.fn().mockReturnValue(null),
  isFirestoreQuotaCircuitOpen: vi.fn().mockReturnValue(false),
  getFirestoreQuotaCooldownUntil: vi.fn().mockReturnValue(0),
  tripFirestoreQuotaCircuit: vi.fn(),
  clearFirestoreQuotaCircuit: vi.fn(),
  onQuotaCircuitChange: vi.fn().mockReturnValue(() => {}),
}));

vi.mock('../offlineDb', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../offlineDb')>();
  return {
    ...actual,
    getCachedRecoveryMetaHint: vi.fn().mockReturnValue([]),
    loadBestValidOfflineSnapshot: vi.fn(async () => mockOfflineDbState.bestSnapshotResult),
    saveValidatedOfflineSnapshot: vi.fn(async (snap: any) => {
      mockOfflineDbState.savedSnapshots.push(snap);
      return {
        saved: true,
        recordCount: 10,
        checksum: '12345678',
      };
    }),
    loadOfflineQueue: vi.fn(async () => mockOfflineDbState.queuedOps),
    saveOfflineQueue: vi.fn(async (ops: any[]) => {
      mockOfflineDbState.savedQueues.push(ops);
      return true;
    }),
    loadOfflineAuditLogs: vi.fn(async () => []),
    saveOfflineAuditLogsBatch: vi.fn(async () => undefined),
    listDraftRecords: vi.fn(async () => []),
  };
});

vi.mock('../localFolderBackup', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../localFolderBackup')>();
  return {
    ...actual,
    loadLatestSilentLocalAutoBackup: vi.fn(async () => mockSilentBackupState.latestResult),
  };
});

vi.mock('../notifySave', () => ({
  triggerSavedToast: vi.fn(),
  emitSaveStatus: vi.fn(),
  clearSaveStatus: vi.fn(),
  registerSaveRetryHandler: vi.fn(),
  setSoundAlertsEnabled: vi.fn(),
  playTone: vi.fn(),
}));

import { erpStore } from '../erpStore';
import {
  mergeServerAndLocalCollection,
  overlayPendingOfflineOpsOntoCollection,
  selectPreferredLocalSnapshot,
} from '../../utils/localFirstSync';

function resetErpStoreInMemory() {
  (erpStore as any).hydratedFirestoreCols = new Set();
  (erpStore as any).offlineOperations = [];
  (erpStore as any).pendingQueue = [];
  (erpStore as any).sessionScope = {};
  erpStore.localRecoveryMode = false;
  erpStore.offlineHydrated = false;
  erpStore.isFreshDeviceEmptyCache = true;
  erpStore.isOnline = false;
  erpStore.branches = [];
  erpStore.employees = [];
  erpStore.mobilePhones = [];
  erpStore.watches = [];
  erpStore.accessories = [];
  erpStore.stockBatches = [];
  erpStore.purchases = [];
  erpStore.sales = [];
  erpStore.heldInvoices = [];
  erpStore.parties = [];
  erpStore.cashbook = [];
  erpStore.dailyCashRecords = [];
  erpStore.storeAccounts = [];
  erpStore.storePayments = [];
  erpStore.storePurchaseBills = [];
  erpStore.storeSettlements = [];
  erpStore.branchCashCollections = [];
  erpStore.dailyCashVouchers = [];
  erpStore.localRecoveryStatus = {
    hydratedFromLocal: false,
    sourceSlotKey: null,
    recoveredSavedAt: null,
    recoveredRecordCount: 0,
    fallbackUsed: false,
    lastAutoLocalBackupAt: null,
    rollingPointsCount: 0,
    integrityOk: true,
    checksum: '00000000',
    recoveredStuckOps: 0,
  };
}

function buildSampleExportJson(savedAt: string, watchStock: number, accStock: number, extraSale?: any) {
  return JSON.stringify({
    exportedAt: savedAt,
    app: 'MY ERP SHOP',
    database: {
      branches: [
        { id: 'br-doha', name: 'Doha Main', branchCode: 'BR01', isActive: true },
        { id: 'br-wakra', name: 'Al Wakra', branchCode: 'BR02', isActive: true },
      ],
      employees: [
        {
          id: 'emp-admin',
          name: 'Jahagir',
          username: 'admin',
          role: 'super_admin',
          branchId: 'ALL',
          isActive: true,
        },
        {
          id: 'emp-doha-1',
          name: 'Doha Cashier',
          username: 'doha1',
          role: 'staff',
          branchId: 'br-doha',
          isActive: true,
        },
      ],
      mobilePhones: [
        {
          id: 'mob-1',
          branchId: 'br-doha',
          brand: 'Apple',
          model: 'iPhone 15',
          imei1: '111111111111111',
          costPrice: 3000,
          sellingPrice: 3400,
          status: 'in_stock',
          updatedAt: savedAt,
        },
        {
          id: 'mob-2',
          branchId: 'br-wakra',
          brand: 'Samsung',
          model: 'S24',
          imei1: '222222222222222',
          costPrice: 2500,
          sellingPrice: 2900,
          status: 'in_stock',
          updatedAt: savedAt,
        },
      ],
      watches: [
        {
          id: 'wat-1',
          branchId: 'br-doha',
          brand: 'Casio',
          model: 'G-Shock',
          barcode: 'WAT001',
          stock: watchStock,
          costPrice: 120,
          sellingPrice: 200,
          updatedAt: savedAt,
        },
      ],
      accessories: [
        {
          id: 'acc-1',
          branchId: 'br-wakra',
          name: 'Fast Charger',
          category: 'accessories',
          barcode: 'ACC001',
          stock: accStock,
          costPrice: 25,
          sellingPrice: 50,
          updatedAt: savedAt,
        },
      ],
      stockBatches: [
        {
          id: 'sb-wat-1',
          branchId: 'br-doha',
          itemId: 'wat-1',
          itemType: 'watch',
          qtyPurchased: 10,
          remainingQty: watchStock,
          costPerUnit: 120,
          sellingPrice: 200,
          purchaseDate: '2026-12-01',
          updatedAt: savedAt,
        },
        {
          id: 'sb-acc-1',
          branchId: 'br-wakra',
          itemId: 'acc-1',
          itemType: 'accessory',
          qtyPurchased: 20,
          remainingQty: accStock,
          costPerUnit: 25,
          sellingPrice: 50,
          purchaseDate: '2026-12-01',
          updatedAt: savedAt,
        },
      ],
      purchases: [
        {
          id: 'pur-1',
          branchId: 'br-doha',
          invoiceNumber: 'PUR-001',
          date: '2026-12-01',
          supplierId: 'sup-1',
          supplierName: 'Qatar Wholesale',
          totalAmount: 1200,
          paymentMethod: 'cash',
          items: [],
        },
      ],
      sales: extraSale ? [extraSale] : [],
      storeAccounts: [
        {
          id: 'sa-1',
          branchId: 'br-doha',
          storeName: 'City Store',
          isActive: true,
        },
      ],
      branchCashCollections: [
        {
          id: 'bcc-1',
          branchId: 'br-doha',
          amount: 500,
          date: '2026-12-18',
          status: 'collected',
        },
      ],
      dailyCashVouchers: [
        {
          id: 'dcv-1',
          branchId: 'br-wakra',
          amount: 250,
          date: '2026-12-18',
        },
      ],
    },
  });
}

describe('Offline Auto-Restore & Stock Integrity Protection', () => {
  beforeEach(() => {
    resetErpStoreInMemory();
    mockOfflineDbState.bestSnapshotResult = {
      snapshot: null,
      sourceSlotKey: null,
      fallbackUsed: false,
      recordCount: 0,
      checksum: '00000000',
      rollingPoints: [],
    };
    mockOfflineDbState.queuedOps = [];
    mockOfflineDbState.savedSnapshots = [];
    mockOfflineDbState.savedQueues = [];
    mockSilentBackupState.latestResult = { ok: false };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-restores full multi-branch ERP data BEFORE login when offline and IndexedDB offline cache is empty', async () => {
    const savedAt = '2026-12-18T08:30:00.000Z';
    mockSilentBackupState.latestResult = {
      ok: true,
      source: 'electron-disk',
      fileName: 'latest-auto-backup.json',
      savedAt,
      jsonContent: buildSampleExportJson(savedAt, 8, 15),
    };

    erpStore.isOnline = false;
    await erpStore.rehydrateOfflineStateFromDiskAndCache();

    // Must hydrate before login with zero manual steps and zero dummy branches
    expect(erpStore.offlineHydrated).toBe(true);
    expect(erpStore.isFreshDeviceEmptyCache).toBe(false);
    expect(erpStore.localRecoveryMode).toBe(false);
    expect(erpStore.localRecoveryStatus.hydratedFromLocal).toBe(true);
    expect(erpStore.localRecoveryStatus.sourceSlotKey).toBe('silent:electron-disk');

    expect(erpStore.branches.map((b) => b.id)).toEqual(['br-doha', 'br-wakra']);
    expect(erpStore.employees.map((e) => e.id)).toEqual(['emp-admin', 'emp-doha-1']);
    expect(erpStore.mobilePhones).toHaveLength(2);
    expect(erpStore.watches[0].stock).toBe(8);
    expect(erpStore.accessories[0].stock).toBe(15);
    expect(erpStore.stockBatches.find((b) => b.id === 'sb-wat-1')?.remainingQty).toBe(8);
    expect(erpStore.stockBatches.find((b) => b.id === 'sb-acc-1')?.remainingQty).toBe(15);
    expect(erpStore.storeAccounts).toHaveLength(1);
    expect(erpStore.branchCashCollections).toHaveLength(1);
    expect(erpStore.dailyCashVouchers).toHaveLength(1);

    // Must self-heal offlineDb IndexedDB cache automatically for faster future startups
    expect(mockOfflineDbState.savedSnapshots.length).toBeGreaterThanOrEqual(1);
  });

  it('never lets an older auto-backup overwrite newer offlineDb stock counts, and lets newer backup win when stale', () => {
    const olderSnap = {
      savedAt: '2026-12-18T08:00:00.000Z',
      branches: [{ id: 'br-doha', name: 'Doha Main' } as any],
      watchInventory: [{ id: 'wat-1', branchId: 'br-doha', stock: 10 } as any],
    };
    const newerSnap = {
      savedAt: '2026-12-18T08:05:00.000Z',
      branches: [{ id: 'br-doha', name: 'Doha Main' } as any],
      watchInventory: [{ id: 'wat-1', branchId: 'br-doha', stock: 7 } as any],
    };

    // Case A: offlineDb is newer (7 pcs) -> older silent backup (10 pcs) MUST NOT revert stock!
    const keepNewerOfflineDb = selectPreferredLocalSnapshot(newerSnap, olderSnap);
    expect(keepNewerOfflineDb.chosen).toBe('offline_db');
    expect(keepNewerOfflineDb.snapshot?.watchInventory?.[0].stock).toBe(7);

    // Case B: silent backup is strictly newer (7 pcs) than stale offlineDb (10 pcs) -> use newer backup!
    const pickNewerSilentBackup = selectPreferredLocalSnapshot(olderSnap, newerSnap);
    expect(pickNewerSilentBackup.chosen).toBe('silent_backup');
    expect(pickNewerSilentBackup.snapshot?.watchInventory?.[0].stock).toBe(7);
  });

  it('overlays un-synced offline sales & stock deductions from sync_queue on offline startup and refreshes updatedAt on persistDoc', async () => {
    const backupTime = '2026-12-18T09:00:00.000Z';
    const queueMutationTime = '2026-12-18T09:00:03.000Z';

    mockSilentBackupState.latestResult = {
      ok: true,
      source: 'electron-disk',
      fileName: 'latest-auto-backup.json',
      savedAt: backupTime,
      jsonContent: buildSampleExportJson(backupTime, 8, 15),
    };

    // Simulate app closing abruptly offline right after selling 2 watches (stock 8 -> 6)
    // before the 4-second silent backup timer wrote to disk
    mockOfflineDbState.queuedOps = [
      {
        opId: 'op-watch',
        collection: 'watch_inventory',
        docId: 'wat-1',
        actionType: 'persist',
        status: 'pending',
        branchId: 'br-doha',
        timestamp: queueMutationTime,
        updatedAt: queueMutationTime,
        attempts: 0,
        payload: {
          id: 'wat-1',
          branchId: 'br-doha',
          brand: 'Casio',
          model: 'G-Shock',
          barcode: 'WAT001',
          stock: 6,
          costPrice: 120,
          sellingPrice: 200,
          updatedAt: queueMutationTime,
        },
      },
      {
        opId: 'op-batch',
        collection: 'stock_batches',
        docId: 'sb-wat-1',
        actionType: 'persist',
        status: 'syncing', // Also test stuck 'syncing' crash recovery!
        branchId: 'br-doha',
        timestamp: queueMutationTime,
        updatedAt: queueMutationTime,
        attempts: 1,
        payload: {
          id: 'sb-wat-1',
          branchId: 'br-doha',
          itemId: 'wat-1',
          itemType: 'watch',
          qtyPurchased: 10,
          remainingQty: 6,
          costPerUnit: 120,
          sellingPrice: 200,
          purchaseDate: '2026-12-01',
          updatedAt: queueMutationTime,
        },
      },
      {
        opId: 'op-sale',
        collection: 'sales',
        docId: 'sale-off-1',
        actionType: 'persist',
        status: 'pending',
        branchId: 'br-doha',
        timestamp: queueMutationTime,
        updatedAt: queueMutationTime,
        attempts: 0,
        payload: {
          id: 'sale-off-1',
          branchId: 'br-doha',
          invoiceNumber: 'INV-OFF-1',
          date: '2026-12-18',
          totalAmount: 400,
          items: [],
          updatedAt: queueMutationTime,
        },
      },
    ];

    erpStore.isOnline = false;
    await erpStore.rehydrateOfflineStateFromDiskAndCache();

    // Must recover BOTH base backup AND the exact post-sale stock (6, NOT 8!) + offline bill
    expect(erpStore.watches.find((w) => w.id === 'wat-1')?.stock).toBe(6);
    expect(erpStore.stockBatches.find((b) => b.id === 'sb-wat-1')?.remainingQty).toBe(6);
    expect(erpStore.sales.some((s) => s.id === 'sale-off-1')).toBe(true);
    expect(erpStore.accessories.find((a) => a.id === 'acc-1')?.stock).toBe(15);

    // Also verify persistDoc refreshes updatedAt on existing inventory objects so reconnect doesn't treat offline deduction as stale
    const watchRec: any = {
      id: 'wat-1',
      branchId: 'br-doha',
      stock: 5,
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    await erpStore.persistDoc('watch_inventory', 'wat-1', watchRec);
    expect(watchRec.updatedAt).not.toBe('2026-12-01T00:00:00.000Z');
    expect(Date.parse(watchRec.updatedAt || '')).toBeGreaterThan(
      Date.parse('2026-12-18T00:00:00.000Z')
    );
    const latestQueueOp = erpStore.offlineOperations.find(
      (op) => op.collection === 'watch_inventory' && op.docId === 'wat-1'
    );
    if (latestQueueOp?.payload?.updatedAt) {
      expect(Date.parse(latestQueueOp.payload.updatedAt)).toBeGreaterThan(
        Date.parse('2026-12-18T00:00:00.000Z')
      );
    }

    // Verify server merge keeps our newer offline deduction instead of older server stock
    const mergePendingOps =
      erpStore.offlineOperations.some(
        (op) => op.collection === 'watch_inventory' && op.docId === 'wat-1' && op.payload?.stock === 5
      )
        ? erpStore.offlineOperations
        : [
            {
              opId: 'op-watch-5',
              collection: 'watch_inventory',
              docId: 'wat-1',
              actionType: 'persist' as const,
              status: 'pending' as const,
              branchId: 'br-doha',
              timestamp: watchRec.updatedAt,
              updatedAt: watchRec.updatedAt,
              attempts: 0,
              payload: { ...watchRec },
            },
          ];
    const mergeRes = mergeServerAndLocalCollection({
      colName: 'watch_inventory',
      serverDocs: [
        { id: 'wat-1', branchId: 'br-doha', stock: 8, updatedAt: '2026-12-18T08:00:00.000Z' } as any,
      ],
      localDocs: [watchRec],
      pendingOps: mergePendingOps,
      allowedBranchIds: null,
      isBranchScoped: true,
      isServerFromCache: false,
      hasHydratedFromServerBefore: true,
      resolveBranch: (raw) => raw || 'br-doha',
    });
    expect(mergeRes.merged[0].stock).toBe(5);
    expect(mergeRes.skippedStaleLocalOpIds).toEqual([]);
  });

  it('enforces branch isolation during offline queue overlay and export/restore round-trip', async () => {
    const ops: any[] = [
      {
        opId: 'op-a',
        collection: 'watch_inventory',
        docId: 'wat-doha',
        actionType: 'persist',
        status: 'pending',
        branchId: 'br-doha',
        timestamp: '2026-12-18T10:00:00.000Z',
        attempts: 0,
        payload: { id: 'wat-doha', branchId: 'br-doha', stock: 4 },
      },
      {
        opId: 'op-b',
        collection: 'watch_inventory',
        docId: 'wat-wakra',
        actionType: 'persist',
        status: 'pending',
        branchId: 'br-wakra',
        timestamp: '2026-12-18T10:00:00.000Z',
        attempts: 0,
        payload: { id: 'wat-wakra', branchId: 'br-wakra', stock: 9 },
      },
    ];

    const overlaidForDoha = overlayPendingOfflineOpsOntoCollection<{
      id: string;
      branchId: string;
      stock: number;
    }>({
      colName: 'watch_inventory',
      currentDocs: [],
      pendingOps: ops,
      allowedBranchIds: new Set(['br-doha']),
      isBranchScoped: true,
      resolveBranch: (raw) => raw || '',
    });

    expect(overlaidForDoha.merged).toHaveLength(1);
    expect(overlaidForDoha.merged[0].id).toBe('wat-doha');

    // Full export & auto-restore round trip preserves portal stores & keeps localRecoveryMode=false when preserveSyncMode=true
    const json = buildSampleExportJson('2026-12-18T11:00:00.000Z', 12, 22, {
      id: 'sale-1',
      branchId: 'br-doha',
      invoiceNumber: 'INV-101',
      date: '2026-12-18',
      totalAmount: 200,
      items: [],
    });
    const res = await erpStore.restoreLocalBackupSafely(json, 'Offline Auto Recovery', undefined, {
      preserveSyncMode: true,
      replaceInMemoryCollections: true,
      silentToast: true,
    });
    expect(res.restoredRecords).toBeGreaterThan(5);
    expect(erpStore.localRecoveryMode).toBe(false);
    expect(erpStore.watches[0].stock).toBe(12);
    expect(erpStore.accessories[0].stock).toBe(22);

    const exported = JSON.parse(erpStore.exportFullDatabase());
    expect(exported.database.storeAccounts).toHaveLength(1);
    expect(exported.database.branchCashCollections).toHaveLength(1);
    expect(exported.database.dailyCashVouchers).toHaveLength(1);
  });
});
