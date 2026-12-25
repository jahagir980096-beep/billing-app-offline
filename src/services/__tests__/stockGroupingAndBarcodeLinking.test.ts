import { beforeEach, describe, expect, it, vi } from 'vitest';

// Isolate tests from live Firebase/Firestore and IndexedDB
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
import { buildConsolidatedStockMaster } from '../../utils/stockMasterLedger';
import { getQatarTodayYmd } from '../../utils/qatarDate';
import type { AccessoryItem, MobileDevice, WatchItem } from '../../types/erp';

function resetStoreForGroupingTests() {
  vi.spyOn(erpStore as any, 'persistDoc').mockResolvedValue(undefined);
  const today = getQatarTodayYmd();
  erpStore.branches = [
    {
      id: 'br-a',
      branchCode: 'BRA',
      name: 'Branch Alpha',
      shopName: 'MY ERP SHOP ALPHA',
      address: 'Doha Alpha St',
      phone: '+97450000001',
      email: 'alpha@myerpshop.qa',
      managerName: 'Alpha Manager',
      isActive: true,
      status: 'active',
      createdAt: `${today}T08:00:00.000Z`,
    } as any,
    {
      id: 'br-b',
      branchCode: 'BRB',
      name: 'Branch Beta',
      shopName: 'MY ERP SHOP BETA',
      address: 'Doha Beta St',
      phone: '+97450000002',
      email: 'beta@myerpshop.qa',
      managerName: 'Beta Manager',
      isActive: true,
      status: 'active',
      createdAt: `${today}T08:00:00.000Z`,
    } as any,
  ];
  erpStore.activeBranchId = 'br-a';
  erpStore.openedBranchId = 'br-a';
  erpStore.mobilePhones = [];
  erpStore.watches = [];
  erpStore.accessories = [];
  erpStore.purchases = [];
  erpStore.sales = [];
  erpStore.salesReturns = [];
  erpStore.purchaseReturns = [];
  erpStore.stockAdjustments = [];
  erpStore.stockBatches = [];
  erpStore.buildFastSearchIndex();
}

function buildMaster(branchId: string) {
  return buildConsolidatedStockMaster({
    allowedBranchIds: [branchId],
    selectedBranchId: branchId,
    branches: erpStore.branches,
    mobiles: erpStore.mobilePhones,
    watches: erpStore.watches,
    accessories: erpStore.accessories,
    purchases: erpStore.purchases,
    sales: erpStore.sales,
    salesReturns: erpStore.salesReturns,
    purchaseReturns: erpStore.purchaseReturns,
    stockAdjustments: erpStore.stockAdjustments,
    stockBatches: erpStore.stockBatches,
  });
}

describe('MY ERP SHOP — Stock Grouping, Barcode Linking & Branch Isolation', () => {
  beforeEach(() => {
    resetStoreForGroupingTests();
  });

  it('shows exact barcode-wise stock (4 pcs for same barcode) and group-wise stock (10 pcs across 2 distinct barcodes) without falsely merging distinct barcodes or mixing IMEIs', () => {
    const today = getQatarTodayYmd();

    // 4 mobile pieces sharing Barcode BC-100002 in Branch A
    const mobBatchA: MobileDevice[] = [1, 2, 3, 4].map((idx) => ({
      id: `mob-a-${idx}`,
      branchId: 'br-a',
      category: 'mobile',
      brand: 'Apple',
      model: 'iPhone 15 Pro',
      nameEn: 'Apple iPhone 15 Pro',
      ram: '8GB',
      storage: '256GB',
      storageRam: '8GB/256GB',
      color: 'Titanium',
      imei1: `35000010000000${idx}`,
      barcode: 'BC-100002',
      productCode: 'IP15P-256',
      purchasePrice: 3200,
      sellingPrice: 3650,
      status: 'in_stock',
      createdAt: `${today}T09:00:0${idx}.000Z`,
    }));

    // 6 mobile pieces of the SAME product name, DIFFERENT barcode BC-100009 in Branch A
    const mobBatchB: MobileDevice[] = [1, 2, 3, 4, 5, 6].map((idx) => ({
      id: `mob-b-${idx}`,
      branchId: 'br-a',
      category: 'mobile',
      brand: 'Apple',
      model: 'iPhone 15 Pro',
      nameEn: 'Apple iPhone 15 Pro',
      ram: '8GB',
      storage: '512GB',
      storageRam: '8GB/512GB',
      color: 'Black',
      imei1: `35000090000000${idx}`,
      barcode: 'BC-100009',
      productCode: 'IP15P-512',
      purchasePrice: 3700,
      sellingPrice: 4200,
      status: 'in_stock',
      createdAt: `${today}T09:10:0${idx}.000Z`,
    }));

    // 5 mobile pieces with the SAME barcode BC-100002 in Branch B (must remain strictly isolated!)
    const mobBranchB: MobileDevice[] = [1, 2, 3, 4, 5].map((idx) => ({
      id: `mob-brb-${idx}`,
      branchId: 'br-b',
      category: 'mobile',
      brand: 'Apple',
      model: 'iPhone 15 Pro',
      nameEn: 'Apple iPhone 15 Pro',
      ram: '8GB',
      storage: '256GB',
      storageRam: '8GB/256GB',
      color: 'Titanium',
      imei1: `35000070000000${idx}`,
      barcode: 'BC-100002',
      productCode: 'IP15P-256',
      purchasePrice: 3200,
      sellingPrice: 3650,
      status: 'in_stock',
      createdAt: `${today}T09:20:0${idx}.000Z`,
    }));

    erpStore.mobilePhones = [...mobBatchA, ...mobBatchB, ...mobBranchB];
    erpStore.buildFastSearchIndex();

    // 1. Stock Master Ledger (Branch A)
    const masterA = buildMaster('br-a');
    expect(masterA.length).toBe(2); // 2 distinct barcodes NEVER merged into 1 row!

    const rowBcA = masterA.find((p) => p.barcode === 'BC-100002')!;
    const rowBcB = masterA.find((p) => p.barcode === 'BC-100009')!;
    expect(rowBcA).toBeTruthy();
    expect(rowBcB).toBeTruthy();

    // Exact barcode-wise stock
    expect(rowBcA.availableStockQty).toBe(4);
    expect(rowBcB.availableStockQty).toBe(6);

    // Exact group-wise total (4 + 6 = 10) across 2 barcodes — strictly Branch A only!
    expect(rowBcA.productGroupTotalQty).toBe(10);
    expect(rowBcA.productGroupBarcodeCount).toBe(2);
    expect(rowBcB.productGroupTotalQty).toBe(10);
    expect(rowBcB.productGroupBarcodeCount).toBe(2);

    // Strict IMEI isolation per barcode
    expect(rowBcA.imeiUnits.map((u) => u.imei1).sort()).toEqual([
      '350000100000001',
      '350000100000002',
      '350000100000003',
      '350000100000004',
    ]);
    expect(rowBcB.imeiUnits.length).toBe(6);
    expect(rowBcB.imeiUnits.every((u) => u.imei1.startsWith('3500009'))).toBe(true);

    // 2. Branch B isolation check
    const masterB = buildMaster('br-b');
    expect(masterB.length).toBe(1);
    expect(masterB[0].barcode).toBe('BC-100002');
    expect(masterB[0].availableStockQty).toBe(5);
    expect(masterB[0].productGroupTotalQty).toBe(5);
    expect(masterB[0].productGroupBarcodeCount).toBe(1);

    // 3. Fast Search (Sales / POS / Barcode Lookup) keeps distinct barcodes separate with exact barcode qty
    const fastA = erpStore.searchProductsFast('iPhone 15 Pro', 'br-a', 'mobile');
    expect(fastA.length).toBe(2);
    expect(fastA.find((f) => f.barcode === 'BC-100002')?.availableStock).toBe(4);
    expect(fastA.find((f) => f.barcode === 'BC-100009')?.availableStock).toBe(6);

    // 4. Complete Stock Details Modal helper isolates IMEIs & stock strictly per barcode + reports Group Total
    const histA = erpStore.getProductCompleteHistory('mob-a-1', 'mobile', 'br-a');
    expect(histA.availableStock).toBe(4);
    expect(histA.imeiList.length).toBe(4);
    expect(histA.productGroupTotalQty).toBe(10);
    expect(histA.productGroupBarcodeCount).toBe(2);

    // 5. Centralized summary helper matches 100%
    const summaryA = erpStore.getBarcodeAndGroupStockSummary('br-a', 'mobile', 'mob-a-1');
    expect(summaryA.barcodeQty).toBe(4);
    expect(summaryA.groupQty).toBe(10);
    expect(summaryA.distinctBarcodeCount).toBe(2);
    expect(summaryA.imeiCount).toBe(4);
  });

  it('consolidates duplicate same-barcode watch/accessory rows into exact barcode stock while keeping different barcodes separate with accurate group total', () => {
    const today = getQatarTodayYmd();

    // Two accessory rows in Branch A sharing exact Barcode ACC-2001 (2 + 2 = 4 pcs)
    // Plus a DIFFERENT barcode ACC-2009 of the SAME product (6 pcs) -> Group Total = 10 pcs
    const accRows: AccessoryItem[] = [
      {
        id: 'acc-1',
        branchId: 'br-a',
        category: 'Normal Stock',
        nameEn: 'Fast Charger 25W',
        brand: 'Samsung',
        sku: 'FC25-A',
        itemCode: 'FC25-A',
        barcode: 'ACC-2001',
        stock: 2,
        minStockAlert: 1,
        purchasePrice: 30,
        sellingPrice: 55,
        createdAt: `${today}T08:00:00.000Z`,
      },
      {
        id: 'acc-2',
        branchId: 'br-a',
        category: 'Normal Stock',
        nameEn: 'Fast Charger 25W',
        brand: 'Samsung',
        sku: 'FC25-A2',
        itemCode: 'FC25-A2',
        barcode: 'ACC-2001',
        stock: 2,
        minStockAlert: 1,
        purchasePrice: 30,
        sellingPrice: 55,
        createdAt: `${today}T08:05:00.000Z`,
      },
      {
        id: 'acc-3',
        branchId: 'br-a',
        category: 'Normal Stock',
        nameEn: 'Fast Charger 25W',
        brand: 'Samsung',
        sku: 'FC25-B',
        itemCode: 'FC25-B',
        barcode: 'ACC-2009',
        stock: 6,
        minStockAlert: 1,
        purchasePrice: 32,
        sellingPrice: 60,
        createdAt: `${today}T08:10:00.000Z`,
      },
    ];

    const watchRows: WatchItem[] = [
      {
        id: 'wat-1',
        branchId: 'br-a',
        category: 'watch',
        brand: 'Casio',
        model: 'G-Shock GA2100',
        nameEn: 'Casio G-Shock GA2100',
        color: 'Black',
        serialNumber: 'SN-GS-01',
        itemCode: 'GS-01',
        barcode: 'WAT-5001',
        stock: 3,
        minStockAlert: 1,
        purchasePrice: 220,
        sellingPrice: 350,
        createdAt: `${today}T08:00:00.000Z`,
      },
      {
        id: 'wat-2',
        branchId: 'br-a',
        category: 'watch',
        brand: 'Casio',
        model: 'G-Shock GA2100',
        nameEn: 'Casio G-Shock GA2100',
        color: 'Black',
        serialNumber: 'SN-GS-02',
        itemCode: 'GS-01-DUP',
        barcode: 'WAT-5001',
        stock: 1,
        minStockAlert: 1,
        purchasePrice: 220,
        sellingPrice: 350,
        createdAt: `${today}T08:02:00.000Z`,
      },
    ];

    erpStore.accessories = accRows;
    erpStore.watches = watchRows;
    erpStore.buildFastSearchIndex();

    const masterA = buildMaster('br-a');
    const accBc1 = masterA.find((p) => p.barcode === 'ACC-2001')!;
    const accBc2 = masterA.find((p) => p.barcode === 'ACC-2009')!;
    const watBc = masterA.find((p) => p.barcode === 'WAT-5001')!;

    expect(accBc1.availableStockQty).toBe(4);
    expect(accBc2.availableStockQty).toBe(6);
    expect(accBc1.productGroupTotalQty).toBe(10);
    expect(accBc1.productGroupBarcodeCount).toBe(2);
    expect(accBc2.productGroupTotalQty).toBe(10);
    expect(accBc2.productGroupBarcodeCount).toBe(2);
    expect(watBc.availableStockQty).toBe(4);
    expect(watBc.productGroupTotalQty).toBe(4);
    expect(watBc.productGroupBarcodeCount).toBe(1);

    // searchProductsFast also aggregates same-barcode watch/accessory records without merging different barcodes
    const fastAcc = erpStore.searchProductsFast('Fast Charger 25W', 'br-a', 'all');
    expect(fastAcc.length).toBe(2);
    expect(fastAcc.find((x) => x.barcode === 'ACC-2001')?.availableStock).toBe(4);
    expect(fastAcc.find((x) => x.barcode === 'ACC-2009')?.availableStock).toBe(6);

    const fastWat = erpStore.searchProductsFast('G-Shock', 'br-a', 'watch');
    expect(fastWat.length).toBe(1);
    expect(fastWat[0].availableStock).toBe(4);
  });

  it('keeps Purchase, Sales, and Stock Adjustment linked in real time for barcode and group totals', async () => {
    const today = getQatarTodayYmd();

    // Seed an initial product in Branch A with 4 pcs under BC-LINK-1 and 6 pcs under BC-LINK-2
    erpStore.accessories = [
      {
        id: 'acc-link-1',
        branchId: 'br-a',
        category: 'Normal Stock',
        nameEn: 'USB-C Braided Cable',
        brand: 'Anker',
        sku: 'USB-L1',
        itemCode: 'USB-L1',
        barcode: 'BC-LINK-1',
        stock: 4,
        minStockAlert: 1,
        purchasePrice: 15,
        sellingPrice: 35,
        createdAt: `${today}T08:00:00.000Z`,
      },
      {
        id: 'acc-link-2',
        branchId: 'br-a',
        category: 'Normal Stock',
        nameEn: 'USB-C Braided Cable',
        brand: 'Anker',
        sku: 'USB-L2',
        itemCode: 'USB-L2',
        barcode: 'BC-LINK-2',
        stock: 6,
        minStockAlert: 1,
        purchasePrice: 18,
        sellingPrice: 40,
        createdAt: `${today}T08:05:00.000Z`,
      },
    ];
    erpStore.buildFastSearchIndex();

    // 1. Sell 1 pc of BC-LINK-1 -> BC-LINK-1 = 3, Group = 9
    await erpStore.postSalesInvoice(
      {
        invoiceNumber: 'SAL-GRP-001',
        branchId: 'br-a',
        type: 'service',
        customerName: 'Walk-in Customer',
        saleDate: today,
        status: 'posted',
        items: [
          {
            id: 'line-link-1',
            itemId: 'acc-link-1',
            itemType: 'accessory',
            nameEn: 'USB-C Braided Cable',
            barcode: 'BC-LINK-1',
            quantity: 1,
            unitPrice: 35,
            costPrice: 15,
            total: 35,
            discount: 0,
          } as any,
        ],
        subtotal: 35,
        discount: 0,
        vatAmount: 0,
        totalAmount: 35,
        paymentMethod: 'cash',
        paidAmount: 35,
      } as any,
      'Admin Tester',
      'super_admin'
    );

    let sum1 = erpStore.getBarcodeAndGroupStockSummary('br-a', 'accessory', 'acc-link-1');
    expect(sum1.barcodeQty).toBe(3);
    expect(sum1.groupQty).toBe(9);
    expect(buildMaster('br-a').find((p) => p.barcode === 'BC-LINK-1')?.availableStockQty).toBe(3);
    expect(buildMaster('br-a').find((p) => p.barcode === 'BC-LINK-1')?.productGroupTotalQty).toBe(9);

    // 2. Record Stock Adjustment (+2 on BC-LINK-1) -> BC-LINK-1 = 5, Group = 11
    erpStore.recordStockAdjustment(
      {
        branchId: 'br-a',
        module: 'accessory',
        itemId: 'acc-link-1',
        itemLabel: 'USB-C Braided Cable',
        type: 'correction',
        quantityChange: 2,
        reason: 'Physical count verification',
        authorizedBy: 'Admin Tester',
      },
      'Admin Tester',
      'super_admin'
    );

    sum1 = erpStore.getBarcodeAndGroupStockSummary('br-a', 'accessory', 'acc-link-1');
    expect(sum1.barcodeQty).toBe(5);
    expect(sum1.groupQty).toBe(11);
    expect(erpStore.searchProductsFast('BC-LINK-1', 'br-a', 'all')[0]?.availableStock).toBe(5);
    expect(buildMaster('br-a').find((p) => p.barcode === 'BC-LINK-1')?.availableStockQty).toBe(5);
    expect(buildMaster('br-a').find((p) => p.barcode === 'BC-LINK-1')?.productGroupTotalQty).toBe(11);
  });

  it('groups 4 identical-barcode mobiles (e.g. Vivo Y05 barcode 14000005) as 4 pcs while preserving individual IMEIs and branch isolation', () => {
    const today = getQatarTodayYmd();

    const vivoUnits: MobileDevice[] = [1, 2, 3, 4].map((idx) => ({
      id: `vivo-y05-${idx}`,
      branchId: 'br-a',
      category: 'mobile',
      brand: 'Vivo',
      model: 'Y05',
      nameEn: 'Vivo Y05',
      ram: '4GB',
      storage: '128GB',
      storageRam: '4GB / 128GB',
      color: 'Black',
      imei1: `86420005000000${idx}`,
      barcode: '14000005',
      productCode: 'VIVO-Y05',
      purchasePrice: 310,
      sellingPrice: 399,
      status: 'in_stock',
      createdAt: `${today}T09:00:0${idx}.000Z`,
    }));

    erpStore.mobilePhones = [...vivoUnits];
    erpStore.buildFastSearchIndex();

    const fastA = erpStore.searchProductsFast('Vivo Y05', 'br-a', 'mobile');
    expect(fastA.length).toBe(1);
    expect(fastA[0].barcode).toBe('14000005');
    expect(fastA[0].availableStock).toBe(4);
    expect(buildMaster('br-a').find((p) => p.barcode === '14000005')?.availableStockQty).toBe(4);
    expect(buildMaster('br-a').find((p) => p.barcode === '14000005')?.imeiUnits.length).toBe(4);
    expect(buildMaster('br-b').length).toBe(0);
  });
});


