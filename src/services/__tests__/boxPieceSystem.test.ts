import { beforeEach, describe, expect, it, vi } from 'vitest';

// Strictly isolate unit tests from live Firebase/Firestore and browser IndexedDB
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
import {
  calculateTotalPiecesFromBoxes,
  normalizePiecesPerBox,
  resolveCanonicalPieceQty,
  splitPiecesToBoxesAndLoose,
} from '../../utils/boxPieceMath';
import { getQatarTodayYmd } from '../../utils/qatarDate';
import type { AccessoryItem, EmployeeUser, StockBatch } from '../../types/erp';

const TODAY_QATAR = getQatarTodayYmd();

const SALESMAN_A: EmployeeUser = {
  id: 'usr-sal-a',
  username: 'sal_a',
  name: 'Tariq (Branch A)',
  role: 'salesman',
  branchId: 'br-a',
  authorizedBranchIds: ['br-a'],
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
} as EmployeeUser;

function setupIsolatedFixture() {
  vi.spyOn(erpStore as any, 'persistDoc').mockResolvedValue(undefined);

  erpStore.branches = [
    {
      id: 'br-a',
      branchCode: 'BRA',
      name: 'Magic Phone Main',
      shopName: 'Magic Phone Main',
      address: 'Doha',
      phone: '55550001',
      isActive: true,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    } as any,
  ];
  erpStore.employees = [SALESMAN_A];
  erpStore.activeBranchId = 'br-a';
  erpStore.openedBranchId = 'br-a';
  erpStore.mobilePhones = [];
  erpStore.watches = [];
  erpStore.accessories = [];
  erpStore.noStockServices = [];
  erpStore.stockBatches = [];
  erpStore.barcodeRegistry = [];
  erpStore.sales = [];
  erpStore.purchases = [];
  erpStore.salesReturns = [];
  erpStore.purchaseReturns = [];
  erpStore.cashbook = [];
  erpStore.dailyCashRecords = [];
  erpStore.parties = [];
  erpStore.partyTransactions = [];
  erpStore.staffNotifications = [];
  erpStore.stockCheckSessions = [];
  erpStore.stockAdjustments = [];
  erpStore.settings = {
    ...erpStore.settings,
    globalSalesEnabled: true,
    mobileSalesEnabled: true,
    watchSalesEnabled: true,
    serviceSalesEnabled: true,
    discountEnabled: true,
    vatEnabled: false,
    minProfitQar: 0,
    requireSupplierBillNumber: false,
    accessorySubCategories: ['Cables', 'Chargers'],
  };
  erpStore.buildFastSearchIndex();
}

function seedAccessory(overrides: Partial<AccessoryItem> & { id: string; branchId: string }): AccessoryItem {
  const initialStock = overrides.stock ?? 10;
  const acc: AccessoryItem = {
    itemCode: overrides.itemCode || `ACC-${overrides.id}`,
    sku: overrides.sku || `SKU-${overrides.id}`,
    barcode: overrides.barcode || `BC-${overrides.id}`,
    barcodeLocked: true,
    nameEn: overrides.nameEn || 'USB-C Fast Cable',
    nameAr: '',
    category: overrides.category || 'Cables',
    recordCategory: 'general_accessories',
    brand: overrides.brand || 'Anker',
    purchasePrice: overrides.purchasePrice ?? 10,
    sellingPrice: overrides.sellingPrice ?? 25,
    stock: initialStock,
    unit: 'PCS',
    piecesPerBox: overrides.piecesPerBox,
    createdAt: '2026-01-10T10:00:00Z',
    ...overrides,
  } as AccessoryItem;
  erpStore.accessories.push(acc);
  if (initialStock > 0) {
    erpStore.stockBatches.push({
      id: `bat-${acc.id}`,
      batchNumber: 'B-001',
      itemId: acc.id,
      itemType: 'accessory',
      barcode: acc.barcode,
      batchBarcode: acc.barcode,
      productCode: acc.itemCode,
      nameEn: acc.nameEn,
      category: acc.category,
      branchId: acc.branchId,
      purchasePrice: acc.purchasePrice,
      sellingPrice: acc.sellingPrice,
      initialQty: initialStock,
      remainingQty: initialStock,
      purchaseDate: TODAY_QATAR,
      createdAt: '2026-01-10T10:00:00Z',
    } as StockBatch);
  }
  erpStore.buildFastSearchIndex();
  return acc;
}

describe('MY ERP SHOP — Box/Piece Purchase & Sales Inventory Math', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setupIsolatedFixture();
  });

  it('converts Boxes to canonical Pieces accurately in math, Purchase inward, and Sales deduction', async () => {
    expect(normalizePiecesPerBox(12)).toBe(12);
    expect(normalizePiecesPerBox(0)).toBe(0);
    expect(normalizePiecesPerBox(1)).toBe(0);
    expect(calculateTotalPiecesFromBoxes(2, 12)).toBe(24);
    expect(resolveCanonicalPieceQty({ unitMode: 'box', boxQty: 3, piecesPerBox: 12 })).toBe(36);
    expect(resolveCanonicalPieceQty({ unitMode: 'piece', quantity: 5, piecesPerBox: 12 })).toBe(5);
    expect(splitPiecesToBoxesAndLoose(27, 12)).toEqual({
      fullBoxes: 2,
      loosePieces: 3,
      totalPieces: 27,
      piecesPerBox: 12,
      hasBoxConfig: true,
      formattedLabel: '2 Box + 3 PCS (27 PCS)',
      shortLabel: '2B+3P',
    });

    const acc = seedAccessory({
      id: 'acc-box-1',
      branchId: 'br-a',
      nameEn: 'Tempered Glass 9H',
      barcode: 'MP-BRA-TG001',
      stock: 0,
      purchasePrice: 5,
      sellingPrice: 15,
      piecesPerBox: 12,
    });

    // Purchase 2 Boxes x 12 PCS = 24 PCS (must add 24 ONCE, never double-add)
    await erpStore.postPurchaseInvoice(
      {
        invoiceNumber: 'PUR-BOX-001',
        type: 'accessory',
        branchId: 'br-a',
        partyName: 'Doha Wholesale',
        purchaseDate: TODAY_QATAR,
        status: 'posted',
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        paidAmount: 120,
        subtotal: 120,
        discount: 0,
        vatAmount: 0,
        totalAmount: 120,
        balance: 0,
        items: [
          {
            id: 'line-1',
            itemId: acc.id,
            itemType: 'accessory',
            nameEn: acc.nameEn,
            category: 'Cables',
            barcode: acc.barcode,
            quantity: 2,
            unit: 'BOX',
            unitMode: 'box',
            boxQty: 2,
            piecesPerBox: 12,
            convertedQty: 24,
            supplierCost: 5,
            unitPrice: 5,
            sellingPrice: 15,
            total: 120,
          } as any,
        ],
      } as any,
      SALESMAN_A.name,
      'salesman'
    );

    const afterPurchase = erpStore.accessories.find((a) => a.id === acc.id)!;
    expect(afterPurchase.stock).toBe(24);
    expect(afterPurchase.piecesPerBox).toBe(12);

    // Sell 3 loose pieces -> 24 - 3 = 21 PCS (1 Box + 9 PCS)
    await erpStore.postSalesInvoice(
      {
        invoiceNumber: 'SAL-BOX-001',
        type: 'accessory',
        branchId: 'br-a',
        customerName: 'Walk-in',
        saleDate: TODAY_QATAR,
        status: 'posted',
        paymentMethod: 'cash',
        paidAmount: 45,
        subtotal: 45,
        discount: 0,
        vatAmount: 0,
        totalAmount: 45,
        items: [
          {
            id: 'sline-1',
            itemId: acc.id,
            itemType: 'accessory',
            nameEn: acc.nameEn,
            category: 'Cables',
            barcode: acc.barcode,
            quantity: 3,
            unit: 'PCS',
            unitMode: 'piece',
            piecesPerBox: 12,
            unitPrice: 15,
            costPrice: 5,
            total: 45,
          } as any,
        ],
      } as any,
      SALESMAN_A.name,
      'salesman'
    );

    expect(erpStore.accessories.find((a) => a.id === acc.id)!.stock).toBe(21);
    expect(splitPiecesToBoxesAndLoose(21, 12).formattedLabel).toBe('1 Box + 9 PCS (21 PCS)');

    // Sell 1 full Box (12 PCS) -> 21 - 12 = 9 PCS
    await erpStore.postSalesInvoice(
      {
        invoiceNumber: 'SAL-BOX-002',
        type: 'accessory',
        branchId: 'br-a',
        customerName: 'Bulk Buyer',
        saleDate: TODAY_QATAR,
        status: 'posted',
        paymentMethod: 'cash',
        paidAmount: 180,
        subtotal: 180,
        discount: 0,
        vatAmount: 0,
        totalAmount: 180,
        items: [
          {
            id: 'sline-2',
            itemId: acc.id,
            itemType: 'accessory',
            nameEn: acc.nameEn,
            category: 'Cables',
            barcode: acc.barcode,
            quantity: 12,
            unit: 'BOX',
            unitMode: 'box',
            boxQty: 1,
            piecesPerBox: 12,
            unitPrice: 15,
            costPrice: 5,
            total: 180,
          } as any,
        ],
      } as any,
      SALESMAN_A.name,
      'salesman'
    );

    expect(erpStore.accessories.find((a) => a.id === acc.id)!.stock).toBe(9);
  });
});
