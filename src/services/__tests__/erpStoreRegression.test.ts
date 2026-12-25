import { beforeEach, describe, expect, it, vi } from 'vitest';

// Strictly isolate regression tests from live Firebase/Firestore and browser IndexedDB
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

function setupCleanBranchFixture() {
  // Stub cloud persistence so unit tests never touch Firestore
  vi.spyOn(erpStore as any, 'persistDoc').mockResolvedValue(undefined);

  erpStore.branches = [
    {
      id: 'br-a',
      branchCode: 'BRA',
      name: 'Branch A',
      shopName: 'My Shop A',
      address: 'Doha',
      phone: '55550001',
      isActive: true,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    } as any,
    {
      id: 'br-b',
      branchCode: 'BRB',
      name: 'Branch B',
      shopName: 'My Shop B',
      address: 'Doha',
      phone: '55550002',
      isActive: true,
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
    } as any,
  ];
  erpStore.activeBranchId = 'br-a';
  erpStore.openedBranchId = 'br-a';
  erpStore.mobilePhones = [];
  erpStore.watches = [];
  erpStore.accessories = [];
  erpStore.stockBatches = [];
  erpStore.sales = [];
  erpStore.purchases = [];
  erpStore.salesReturns = [];
  erpStore.purchaseReturns = [];
  erpStore.cashbook = [];
  erpStore.parties = [];
  erpStore.partyTransactions = [];
  erpStore.settings = {
    ...erpStore.settings,
    mobileSalesEnabled: true,
    watchSalesEnabled: true,
    serviceSalesEnabled: true,
    discountEnabled: true,
    vatEnabled: true,
    minProfitQar: 0,
  };
}

describe('erpStore Batch 1 regression tests (BUG-001, BUG-003..BUG-008)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setupCleanBranchFixture();
  });

  it('BUG-001: postSalesInvoice deducts mobile stock_batches using module="mobile" (not "watch")', async () => {
    erpStore.mobilePhones.push({
      id: 'mob-1',
      branchId: 'br-a',
      brand: 'Apple',
      model: 'iPhone 15',
      nameEn: 'Apple iPhone 15',
      color: 'Black',
      storageRam: '128GB',
      imei1: '356938035643809',
      barcode: 'BRA0001',
      batchId: 'batch-mob-1',
      batchNumber: 'B-001',
      purchasePrice: 2000,
      sellingPrice: 2500,
      status: 'in_stock',
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.stockBatches.push({
      id: 'batch-mob-1',
      batchNumber: 'B-001',
      branchId: 'br-a',
      itemId: 'mob-1',
      itemType: 'mobile',
      barcode: 'BRA0001',
      batchBarcode: 'BRA0001',
      purchasePrice: 2000,
      initialQty: 1,
      remainingQty: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    const commitSpy = vi.spyOn(erpStore as any, 'commitBatchAllocations');

    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-M-001',
        saleDate: '2026-11-30',
        type: 'mobile',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356938035643809',
            barcode: 'BRA0001',
            quantity: 1,
            unitPrice: 2500,
            discount: 0,
            total: 2500,
          },
        ],
        subtotal: 2500,
        discount: 0,
        tax: 0,
        grandTotal: 2500,
        paymentMethod: 'cash',
        paidAmount: 2500,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin',
      } as any,
      'Admin',
      'super_admin'
    );

    expect(commitSpy).toHaveBeenCalledWith(expect.any(Array), 'br-a', 'mobile', 'mob-1');
    expect(erpStore.stockBatches[0].remainingQty).toBe(0);
    expect(erpStore.mobilePhones[0].status).toBe('sold');
  });

  it('BUG-003: Purchase Return enforces branch isolation, cash refund entry, qty cap, and idempotent status toggle', () => {
    erpStore.watches.push(
      {
        id: 'wat-a',
        branchId: 'br-a',
        brand: 'Casio',
        model: 'G-Shock',
        nameEn: 'Casio G-Shock',
        barcode: 'SAME-BC',
        purchasePrice: 100,
        sellingPrice: 150,
        stock: 10,
        minStockAlert: 1,
        createdAt: '2026-01-01T00:00:00Z',
      } as any,
      {
        id: 'wat-b',
        branchId: 'br-b',
        brand: 'Casio',
        model: 'G-Shock',
        nameEn: 'Casio G-Shock',
        barcode: 'SAME-BC',
        purchasePrice: 100,
        sellingPrice: 150,
        stock: 10,
        minStockAlert: 1,
        createdAt: '2026-01-01T00:00:00Z',
      } as any
    );

    erpStore.purchases.push({
      id: 'pur-1',
      branchId: 'br-a',
      invoiceNumber: 'PUR-001',
      purchaseDate: '2026-11-30',
      supplierId: 'sup-1',
      supplierName: 'Gulf Supplier',
      items: [
        {
          itemId: 'wat-a',
          itemType: 'watch',
          barcode: 'SAME-BC',
          nameEn: 'Casio G-Shock',
          quantity: 3,
          unitPrice: 100,
          discount: 0,
          total: 300,
        },
      ],
      totalAmount: 300,
      paidAmount: 300,
      balance: 0,
      status: 'posted',
    } as any);

    // Qty exceeding original purchase must be blocked
    expect(() =>
      erpStore.recordPurchaseReturn(
        {
          branchId: 'br-a',
          returnNumber: 'PRET-OVER',
          originalPurchaseId: 'pur-1',
          originalPurchaseNumber: 'PUR-001',
          returnDate: '2026-11-30',
          type: 'watch',
          supplierId: 'sup-1',
          supplierName: 'Gulf Supplier',
          items: [
            {
              itemId: 'wat-a',
              itemType: 'watch',
              barcode: 'SAME-BC',
              nameEn: 'Casio G-Shock',
              quantity: 5,
              unitPrice: 100,
              discount: 0,
              total: 500,
            },
          ],
          returnAmount: 500,
          status: 'Pending Supplier Confirmation',
          reason: 'Defective',
          supplierBalanceAdjusted: false,
          processedBy: 'Admin',
        },
        'Admin',
        'super_admin'
      )
    ).toThrow(/remaining returnable/i);

    // A pending return is not a cash receipt until the supplier actually pays cash.
    const ret = erpStore.recordPurchaseReturn(
      {
        branchId: 'br-a',
        returnNumber: 'PRET-001',
        originalPurchaseId: 'pur-1',
        originalPurchaseNumber: 'PUR-001',
        returnDate: '2026-11-30',
        type: 'watch',
        supplierId: 'sup-1',
        supplierName: 'Gulf Supplier',
        items: [
          {
            itemId: 'wat-a',
            itemType: 'watch',
            barcode: 'SAME-BC',
            nameEn: 'Casio G-Shock',
            quantity: 2,
            unitPrice: 100,
            discount: 0,
            total: 200,
          },
        ],
        returnAmount: 200,
        status: 'Pending Supplier Confirmation',
        reason: 'Defective',
        supplierBalanceAdjusted: false,
        processedBy: 'Admin',
      },
      'Admin',
      'super_admin'
    );

    // Pending returns must not add their full return value to cash in hand.
    expect(erpStore.cashbook.some((c) => c.type === 'cash_in' && c.referenceId === ret.id)).toBe(false);
    // Stock not deducted yet while pending
    expect(erpStore.watches.find((w) => w.id === 'wat-a')?.stock).toBe(10);
    expect(erpStore.watches.find((w) => w.id === 'wat-b')?.stock).toBe(10);

    // Move to Received -> deducts ONLY Branch A stock ONCE
    erpStore.updatePurchaseReturnStatus(ret.id, 'Received', 'Admin', 'super_admin');
    expect(erpStore.watches.find((w) => w.id === 'wat-a')?.stock).toBe(8);
    expect(erpStore.watches.find((w) => w.id === 'wat-b')?.stock).toBe(10);

    // Toggling Pending -> Received again must NOT double-deduct stock
    erpStore.updatePurchaseReturnStatus(ret.id, 'Pending Supplier Confirmation', 'Admin', 'super_admin');
    erpStore.updatePurchaseReturnStatus(ret.id, 'Received', 'Admin', 'super_admin');
    expect(erpStore.watches.find((w) => w.id === 'wat-a')?.stock).toBe(8);
  });

  it('BUG-005: getBranchPartyBalance subtracts customer return instead of adding', () => {
    erpStore.parties.push({
      id: 'cust-1',
      branchId: 'br-a',
      isSharedSupplier: true, // forces transaction replay path
      type: 'customer',
      name: 'Ahmed',
      phone: '55551111',
      openingBalance: 0,
      currentBalance: 300,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.partyTransactions.push(
      {
        id: 'ptx-1',
        branchId: 'br-a',
        partyId: 'cust-1',
        type: 'sale',
        referenceInvoice: 'INV-1',
        previousBalance: 0,
        amount: 500,
        balanceAfter: 500,
        date: '2026-11-30',
        createdBy: 'Admin',
        createdAt: '2026-11-30T10:00:00Z',
      } as any,
      {
        id: 'ptx-2',
        branchId: 'br-a',
        partyId: 'cust-1',
        type: 'return',
        referenceInvoice: 'SRET-1',
        previousBalance: 500,
        amount: 200,
        balanceAfter: 300,
        date: '2026-11-30',
        createdBy: 'Admin',
        createdAt: '2026-11-30T11:00:00Z',
      } as any
    );

    expect(erpStore.getBranchPartyBalance('cust-1', 'br-a')).toBe(300);
  });

  it('BUG-006: Credit/unpaid sales return reduces customer due instead of paying out fake cash', () => {
    erpStore.parties.push({
      id: 'cust-credit',
      branchId: 'br-a',
      type: 'customer',
      name: 'Credit Buyer',
      phone: '55552222',
      openingBalance: 0,
      currentBalance: 500,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.watches.push({
      id: 'wat-c',
      branchId: 'br-a',
      brand: 'Tissot',
      model: 'PRX',
      nameEn: 'Tissot PRX',
      barcode: 'TIS-001',
      purchasePrice: 350,
      sellingPrice: 500,
      stock: 4,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.sales.push({
      id: 'sale-credit-1',
      branchId: 'br-a',
      invoiceNumber: 'INV-CR-01',
      saleDate: '2026-11-30',
      type: 'watch',
      customerId: 'cust-credit',
      customerName: 'Credit Buyer',
      items: [
        {
          itemId: 'wat-c',
          itemType: 'watch',
          barcode: 'TIS-001',
          nameEn: 'Tissot PRX',
          quantity: 1,
          unitPrice: 500,
          purchaseCost: 350,
          discount: 0,
          total: 500,
        },
      ],
      subtotal: 500,
      discount: 0,
      tax: 0,
      grandTotal: 500,
      paymentMethod: 'credit',
      paidAmount: 0,
      balance: 500,
      status: 'posted',
      createdAt: '2026-11-30T09:00:00Z',
    } as any);

    erpStore.recordSalesReturn(
      {
        branchId: 'br-a',
        returnNumber: 'SRET-CR-01',
        originalInvoiceId: 'sale-credit-1',
        originalInvoiceNumber: 'INV-CR-01',
        returnDate: '2026-11-30',
        type: 'watch',
        customerId: 'cust-credit',
        customerName: 'Credit Buyer',
        items: [
          {
            itemId: 'wat-c',
            itemType: 'watch',
            barcode: 'TIS-001',
            nameEn: 'Tissot PRX',
            quantity: 1,
            unitPrice: 500,
            discount: 0,
            total: 500,
          },
        ],
        totalRefund: 500,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Customer changed mind',
        condition: 'good_restock',
        processedBy: 'Admin',
      },
      'Admin',
      'super_admin'
    );

    // Customer balance reduced to 0, invoice balance reduced to 0, stock restored to 5, NO cash_out written
    expect(erpStore.parties.find((p) => p.id === 'cust-credit')?.currentBalance).toBe(0);
    expect(erpStore.sales.find((s) => s.id === 'sale-credit-1')?.balance).toBe(0);
    expect(erpStore.watches.find((w) => w.id === 'wat-c')?.stock).toBe(5);
    expect(erpStore.cashbook.filter((c) => c.type === 'cash_out' && c.category === 'refund')).toHaveLength(0);
  });

  it('BUG-007 & BUG-008: Enforces canonical invoice totals and blocks non-positive cashbook/party payments', async () => {
    erpStore.watches.push({
      id: 'wat-f',
      branchId: 'br-a',
      brand: 'Casio',
      model: 'F91W',
      nameEn: 'Casio F91W',
      barcode: 'CAS-F91',
      purchasePrice: 10,
      sellingPrice: 100.1,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    // Even if caller sends tampered/drifted item.total & grandTotal, store recomputes exact fils total
    const posted = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-CANON-1',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-f',
            itemType: 'watch',
            barcode: 'CAS-F91',
            nameEn: 'Casio F91W',
            quantity: 2,
            unitPrice: 50.05,
            discount: 0.1,
            total: 99999, // tampered
          },
        ],
        subtotal: 99999,
        discount: 0,
        tax: 0,
        grandTotal: 99999,
        paymentMethod: 'cash',
        paidAmount: 100,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin',
      } as any,
      'Admin',
      'super_admin'
    );

    expect(posted.items[0].total).toBe(100);
    expect(posted.grandTotal).toBe(100);

    // BUG-008: reject zero/negative/NaN cashbook & party payment amounts
    expect(() =>
      erpStore.addCashbookEntry(
        {
          branchId: 'br-a',
          type: 'cash_out',
          category: 'tea_expense',
          amount: -50,
          paymentMethod: 'cash',
          description: 'Invalid negative',
          date: '2026-11-30',
          createdBy: 'Admin',
        },
        'Admin',
        'super_admin'
      )
    ).toThrow(/greater than QAR 0\.00/i);

    erpStore.parties.push({
      id: 'p-1',
      branchId: 'br-a',
      type: 'customer',
      name: 'Test Customer',
      phone: '55553333',
      openingBalance: 100,
      currentBalance: 100,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    expect(() =>
      erpStore.recordPartyPayment('p-1', 0, 'received_from_customer', 'cash', 'REF-0', 'Zero test', 'Admin', 'super_admin')
    ).toThrow(/greater than QAR 0\.00/i);
  });
});

describe('erpStore Batch 3 regression tests (PENDING-001..PENDING-004)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setupCleanBranchFixture();
  });

  it('PENDING-001: updateSalesInvoice commits watch & mobile allocations via lineIdx keys cleanly', async () => {
    erpStore.watches.push({
      id: 'wat-edit-1',
      branchId: 'br-a',
      brand: 'Casio',
      model: 'Edifice',
      nameEn: 'Casio Edifice',
      barcode: 'ED-001',
      purchasePrice: 120,
      sellingPrice: 200,
      stock: 5,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.mobilePhones.push({
      id: 'mob-edit-1',
      branchId: 'br-a',
      brand: 'Samsung',
      model: 'A55',
      nameEn: 'Samsung A55',
      color: 'Blue',
      storageRam: '256GB',
      imei1: '356938035643999',
      barcode: 'SAM-A55',
      purchasePrice: 900,
      sellingPrice: 1150,
      status: 'in_stock',
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    const posted = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-EDIT-001',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-edit-1',
            itemType: 'watch',
            barcode: 'ED-001',
            nameEn: 'Casio Edifice',
            quantity: 1,
            unitPrice: 200,
            discount: 0,
            total: 200,
          },
        ],
        subtotal: 200,
        discount: 0,
        tax: 0,
        grandTotal: 200,
        paymentMethod: 'cash',
        paidAmount: 200,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin',
      } as any,
      'Admin',
      'super_admin'
    );

    expect(erpStore.watches.find((w) => w.id === 'wat-edit-1')?.stock).toBe(4);

    vi.spyOn(erpStore as any, 'verifyAdminPassword').mockReturnValue({
      id: 'adm-1',
      name: 'Admin',
      role: 'super_admin',
    });

    const updated = await erpStore.updateEditedSalesInvoice(
      posted.id,
      {
        branchId: 'br-a',
        invoiceNumber: posted.invoiceNumber,
        type: 'watch',
        saleDate: '2026-11-30',
        customerId: posted.customerId,
        customerName: posted.customerName,
        items: [
          {
            itemId: 'wat-edit-1',
            itemType: 'watch',
            barcode: 'ED-001',
            nameEn: 'Casio Edifice',
            quantity: 2,
            unitPrice: 200,
            discount: 0,
            total: 400,
          },
          {
            itemId: 'mob-edit-1',
            itemType: 'mobile',
            barcode: 'SAM-A55',
            imei1: '356938035643999',
            nameEn: 'Samsung A55',
            quantity: 1,
            unitPrice: 1150,
            discount: 0,
            total: 1150,
          },
        ],
        subtotal: 1550,
        discount: 0,
        tax: 0,
        grandTotal: 1550,
        paymentMethod: 'cash',
        paidAmount: 1550,
        receivedAmount: 1550,
        returnChange: 0,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin',
      } as any,
      'Admin',
      'super_admin',
      'admin-pass'
    );

    expect(updated.grandTotal).toBe(1550);
    // Original 1 watch restored (4->5) then 2 deducted -> 3 left
    expect(erpStore.watches.find((w) => w.id === 'wat-edit-1')?.stock).toBe(3);
    // Mobile marked sold cleanly via lineIdx lookup
    expect(erpStore.mobilePhones.find((m) => m.id === 'mob-edit-1')?.status).toBe('sold');
  });

  it('PENDING-002: recordPartyPayment settles unpaid customer sales & supplier purchases FIFO within branch without double-counting', () => {
    erpStore.parties.push(
      {
        id: 'cust-fifo',
        branchId: 'br-a',
        type: 'customer',
        name: 'FIFO Customer',
        phone: '55550101',
        openingBalance: 0,
        currentBalance: 500,
        createdAt: '2026-01-01T00:00:00Z',
      } as any,
      {
        id: 'sup-fifo',
        branchId: 'br-a',
        type: 'supplier',
        name: 'FIFO Supplier',
        phone: '55550202',
        openingBalance: 0,
        currentBalance: -350,
        createdAt: '2026-01-01T00:00:00Z',
      } as any
    );

    erpStore.sales.push(
      {
        id: 'sale-new',
        branchId: 'br-a',
        invoiceNumber: 'INV-NEW',
        saleDate: '2026-11-25',
        customerId: 'cust-fifo',
        customerName: 'FIFO Customer',
        items: [],
        subtotal: 300,
        discount: 0,
        tax: 0,
        grandTotal: 300,
        paidAmount: 0,
        balance: 300,
        paymentMethod: 'credit',
        status: 'posted',
        createdAt: '2026-11-25T10:00:00Z',
      } as any,
      {
        id: 'sale-old',
        branchId: 'br-a',
        invoiceNumber: 'INV-OLD',
        saleDate: '2026-11-10',
        customerId: 'cust-fifo',
        customerName: 'FIFO Customer',
        items: [],
        subtotal: 200,
        discount: 0,
        tax: 0,
        grandTotal: 200,
        paidAmount: 0,
        balance: 200,
        paymentMethod: 'credit',
        status: 'posted',
        createdAt: '2026-11-10T10:00:00Z',
      } as any,
      {
        id: 'sale-other-branch',
        branchId: 'br-b',
        invoiceNumber: 'INV-BRB',
        saleDate: '2026-11-01',
        customerId: 'cust-fifo',
        customerName: 'FIFO Customer',
        items: [],
        subtotal: 400,
        discount: 0,
        tax: 0,
        grandTotal: 400,
        paidAmount: 0,
        balance: 400,
        paymentMethod: 'credit',
        status: 'posted',
        createdAt: '2026-11-01T10:00:00Z',
      } as any
    );

    erpStore.recordPartyPayment('cust-fifo', 350, 'received_from_customer', 'cash', 'REC-1', 'Part payment', 'Admin', 'super_admin');

    expect(erpStore.sales.find((s) => s.id === 'sale-old')?.balance).toBe(0);
    expect(erpStore.sales.find((s) => s.id === 'sale-old')?.paidAmount).toBe(200);
    expect(erpStore.sales.find((s) => s.id === 'sale-new')?.balance).toBe(150);
    expect(erpStore.sales.find((s) => s.id === 'sale-new')?.paidAmount).toBe(150);
    // Branch B invoice MUST remain untouched
    expect(erpStore.sales.find((s) => s.id === 'sale-other-branch')?.balance).toBe(400);
    // Party balance & cashbook updated ONCE (no double-counting)
    expect(erpStore.parties.find((p) => p.id === 'cust-fifo')?.currentBalance).toBe(150);
    expect(erpStore.cashbook.filter((c) => c.referenceId === 'cust-fifo')).toHaveLength(1);

    erpStore.purchases.push(
      {
        id: 'pur-2',
        branchId: 'br-a',
        invoiceNumber: 'PUR-2',
        purchaseDate: '2026-11-20',
        partyId: 'sup-fifo',
        partyName: 'FIFO Supplier',
        items: [],
        subtotal: 250,
        discount: 0,
        tax: 0,
        totalAmount: 250,
        paidAmount: 0,
        balance: 250,
        paymentMethod: 'credit',
        status: 'posted',
        settlementStatus: 'unpaid',
        createdAt: '2026-11-20T10:00:00Z',
      } as any,
      {
        id: 'pur-1',
        branchId: 'br-a',
        invoiceNumber: 'PUR-1',
        purchaseDate: '2026-11-05',
        partyId: 'sup-fifo',
        partyName: 'FIFO Supplier',
        items: [],
        subtotal: 100,
        discount: 0,
        tax: 0,
        totalAmount: 100,
        paidAmount: 0,
        balance: 100,
        paymentMethod: 'credit',
        status: 'posted',
        settlementStatus: 'unpaid',
        createdAt: '2026-11-05T10:00:00Z',
      } as any,
      {
        id: 'pur-grn',
        branchId: 'br-a',
        invoiceNumber: 'PUR-GRN',
        purchaseDate: '2026-11-01',
        partyId: 'sup-fifo',
        partyName: 'FIFO Supplier',
        goodsReceiptOnly: true,
        items: [],
        subtotal: 500,
        discount: 0,
        tax: 0,
        totalAmount: 500,
        paidAmount: 0,
        balance: 500,
        paymentMethod: 'credit',
        status: 'posted',
        createdAt: '2026-11-01T10:00:00Z',
      } as any
    );

    erpStore.recordPartyPayment('sup-fifo', 180, 'paid_to_supplier', 'cash', 'PAY-1', 'Supplier settlement', 'Admin', 'super_admin');

    expect(erpStore.purchases.find((p) => p.id === 'pur-1')?.balance).toBe(0);
    expect(erpStore.purchases.find((p) => p.id === 'pur-1')?.paidAmount).toBe(100);
    expect(erpStore.purchases.find((p) => p.id === 'pur-1')?.settlementStatus).toBe('paid');
    expect(erpStore.purchases.find((p) => p.id === 'pur-2')?.balance).toBe(170);
    expect(erpStore.purchases.find((p) => p.id === 'pur-2')?.paidAmount).toBe(80);
    expect(erpStore.purchases.find((p) => p.id === 'pur-2')?.settlementStatus).toBe('partially_paid');
    // Goods-receipt-only stock doc MUST remain untouched
    expect(erpStore.purchases.find((p) => p.id === 'pur-grn')?.balance).toBe(500);
    // Party balance & cashbook updated ONCE
    expect(erpStore.parties.find((p) => p.id === 'sup-fifo')?.currentBalance).toBe(-170);
    expect(erpStore.cashbook.filter((c) => c.referenceId === 'sup-fifo')).toHaveLength(1);
  });

  it('PENDING-003: secondary collections stay lazy on dashboard and bind on-demand per module', () => {
    const storeAny = erpStore as any;
    const prevInit = storeAny.initialized;
    const prevCircuit = storeAny.quotaCircuitOpen;
    const prevScope = storeAny.activeSyncScopeObj;
    const prevGen = storeAny.activeSyncGen;
    const prevSyncGen = storeAny.syncGeneration;
    const boundCols: string[] = [];

    try {
      storeAny.initialized = true;
      storeAny.quotaCircuitOpen = false;
      storeAny.activeSyncScopeObj = { mode: 'branch', branchId: 'br-a' };
      storeAny.activeSyncGen = 1;
      storeAny.syncGeneration = 1;
      storeAny.lazyBoundGroups.clear();

      vi.spyOn(storeAny, 'bindCollection').mockImplementation((...args: unknown[]) => {
        boundCols.push(String(args[0]));
      });

      // Dashboard must NOT eagerly bind any of the 4 secondary collections
      erpStore.ensureModuleCollectionsBound('dashboard');
      expect(boundCols).not.toContain('warranty_tickets');
      expect(boundCols).not.toContain('stock_adjustments');
      expect(boundCols).not.toContain('shop_money_access');
      expect(boundCols).not.toContain('payment_vouchers');

      // Opening each module binds its exact secondary collection once
      erpStore.ensureModuleCollectionsBound('mobile_service');
      expect(boundCols).toContain('warranty_tickets');

      erpStore.ensureModuleCollectionsBound('stock_adjustments');
      expect(boundCols).toContain('stock_adjustments');

      erpStore.ensureModuleCollectionsBound('shop_money_access');
      expect(boundCols).toContain('shop_money_access');

      erpStore.ensureModuleCollectionsBound('supplier_payments');
      expect(boundCols).toContain('payment_vouchers');

      // Repeat call does not duplicate bindings
      const countBeforeRepeat = boundCols.length;
      erpStore.ensureModuleCollectionsBound('supplier_payments');
      erpStore.ensureModuleCollectionsBound('shop_money_access');
      expect(boundCols.length).toBe(countBeforeRepeat);
    } finally {
      storeAny.initialized = prevInit;
      storeAny.quotaCircuitOpen = prevCircuit;
      storeAny.activeSyncScopeObj = prevScope;
      storeAny.activeSyncGen = prevGen;
      storeAny.syncGeneration = prevSyncGen;
      storeAny.lazyBoundGroups.clear();
    }
  });

  it('PENDING-004: moneyMath preview totals match postSalesInvoice saved totals with 0.00 QAR drift', async () => {
    const { calcInvoiceTotals, calcLineTotal } = await import('../../utils/moneyMath');
    erpStore.watches.push({
      id: 'wat-drift',
      branchId: 'br-a',
      brand: 'Timex',
      model: 'Weekender',
      nameEn: 'Timex Weekender',
      barcode: 'TMX-01',
      purchasePrice: 10,
      sellingPrice: 19.99,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    const previewItems = [
      { quantity: 3, unitPrice: 19.99, discount: 0.1 },
      { quantity: 1, unitPrice: 0.2, discount: 0 },
    ];
    const preview = calcInvoiceTotals({
      items: previewItems,
      discountEnabled: true,
      vatEnabled: true,
      vatRate: 5,
    });

    const saved = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-PARITY-1',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-drift',
            itemType: 'watch',
            barcode: 'TMX-01',
            nameEn: 'Timex Weekender',
            quantity: 3,
            unitPrice: 19.99,
            discount: 0.1,
            total: calcLineTotal(3, 19.99, 0.1),
          },
          {
            itemId: 'wat-drift',
            itemType: 'watch',
            barcode: 'TMX-01',
            nameEn: 'Timex Weekender',
            quantity: 1,
            unitPrice: 0.2,
            discount: 0,
            total: calcLineTotal(1, 0.2, 0),
          },
        ],
        subtotal: preview.subtotal,
        discount: preview.discount,
        tax: preview.tax,
        grandTotal: preview.grandTotal,
        paymentMethod: 'cash',
        paidAmount: preview.grandTotal,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin',
      } as any,
      'Admin',
      'super_admin'
    );

    expect(saved.subtotal).toBe(preview.subtotal);
    expect(saved.tax).toBe(preview.tax);
    expect(saved.grandTotal).toBe(preview.grandTotal);
  });
});

describe('Shift Cash Closing, Daily Cash Statement & Print Payload Reconciliation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setupCleanBranchFixture();
    erpStore.dailyCashRecords = [];
    erpStore.serviceJobs = [];
  });

  it('900 Cash Sale + 800 Cash Return => Total Sale 900, Cash Return 800, Cash in Hand / Expected Drawer 100 across Summary, Statement & Print', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.watches.push({
      id: 'wat-900',
      branchId: 'br-a',
      brand: 'Casio',
      model: 'Edifice',
      nameEn: 'Casio Edifice 900',
      barcode: 'BC-900',
      purchasePrice: 500,
      sellingPrice: 900,
      stock: 5,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    const sale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-900',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-900',
            itemType: 'watch',
            barcode: 'BC-900',
            nameEn: 'Casio Edifice 900',
            quantity: 1,
            unitPrice: 900,
            discount: 0,
            total: 900,
          },
        ],
        subtotal: 900,
        discount: 0,
        tax: 0,
        grandTotal: 900,
        paymentMethod: 'cash',
        paidAmount: 900,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    erpStore.recordSalesReturn(
      {
        branchId: 'br-a',
        returnNumber: 'SRET-800',
        originalInvoiceId: sale.id,
        originalInvoiceNumber: sale.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-900',
            itemType: 'watch',
            barcode: 'BC-900',
            nameEn: 'Casio Edifice 900',
            quantity: 1,
            unitPrice: 800,
            discount: 0,
            total: 800,
          },
        ],
        totalRefund: 800,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Partial refund',
        condition: 'good_restock',
        processedBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    const summary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-a', '2026-11-30', 'all');
    expect(summary.totalDailySales).toBe(900);
    expect(summary.salesReturnsTotal).toBe(800);
    expect(summary.salesReturnCashRefunds).toBe(800);
    expect(summary.netDailySales).toBe(100);
    expect(summary.totalCashNet).toBe(100);
    expect(summary.expectedClosingCash).toBe(100);

    const stmt = erpStore.getCashTransactionStatement({
      branchId: 'br-a',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(stmt.paymentMethodTotals.totalSales).toBe(900);
    expect(stmt.paymentMethodTotals.salesReturnCash).toBe(800);
    expect(stmt.paymentMethodTotals.netSales).toBe(100);
    expect(stmt.paymentMethodTotals.cash).toBe(100);
    expect(stmt.paymentMethodTotals.expectedDrawer).toBe(100);
    expect(stmt.closingBalance).toBe(100);

    const payload = buildCashClosingPayloadFromContext({
      branchId: 'br-a',
      date: '2026-11-30',
      category: 'all',
      shiftSlot: 'full_day',
      fallbackOpeningCash: 0,
    });
    expect(payload.grossSales).toBe(900);
    expect(payload.totalSales).toBe(900);
    expect(payload.salesReturnCashRefunds).toBe(800);
    expect(payload.netSales).toBe(100);
    expect(payload.totalCashFigure).toBe(100);
    expect(payload.expectedCash).toBe(100);
  });

  it('500 Cash Sale + 0 Return => Total Sale 500, Cash in Hand / Expected Drawer 500', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.watches.push({
      id: 'wat-500',
      branchId: 'br-a',
      brand: 'Seiko',
      model: '5',
      nameEn: 'Seiko 5',
      barcode: 'BC-500',
      purchasePrice: 300,
      sellingPrice: 500,
      stock: 5,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-500',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in',
        items: [
          {
            itemId: 'wat-500',
            itemType: 'watch',
            barcode: 'BC-500',
            nameEn: 'Seiko 5',
            quantity: 1,
            unitPrice: 500,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'cash',
        paidAmount: 500,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    const summary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-a', '2026-11-30', 'all');
    expect(summary.totalDailySales).toBe(500);
    expect(summary.salesReturnCashRefunds).toBe(0);
    expect(summary.totalCashNet).toBe(500);
    expect(summary.expectedClosingCash).toBe(500);

    const payload = buildCashClosingPayloadFromContext({
      branchId: 'br-a',
      date: '2026-11-30',
      category: 'all',
      shiftSlot: 'full_day',
      fallbackOpeningCash: 0,
    });
    expect(payload.grossSales).toBe(500);
    expect(payload.totalSales).toBe(500);
    expect(payload.totalCashFigure).toBe(500);
    expect(payload.expectedCash).toBe(500);
  });

  it('Card, Bank Transfer & Credit / Udhar are NEVER added to Cash in Hand, Expected Drawer, or Cash Statement Running Balance', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.watches.push({
      id: 'wat-mix',
      branchId: 'br-a',
      brand: 'Tissot',
      model: 'Classic',
      nameEn: 'Tissot Classic',
      barcode: 'BC-MIX',
      purchasePrice: 100,
      sellingPrice: 900,
      stock: 20,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.parties.push({
      id: 'cust-udhar',
      branchId: 'br-a',
      type: 'customer',
      name: 'Udhar Customer',
      phone: '55559999',
      openingBalance: 0,
      currentBalance: 0,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    // 1. Cash Sale: 900
    const cashSale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-MIX-CASH',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Cash Buyer',
        items: [{ itemId: 'wat-mix', itemType: 'watch', barcode: 'BC-MIX', nameEn: 'Tissot Classic', quantity: 1, unitPrice: 900, discount: 0, total: 900 }],
        subtotal: 900,
        discount: 0,
        tax: 0,
        grandTotal: 900,
        paymentMethod: 'cash',
        paidAmount: 900,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // 2. Card Sale: 400
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-MIX-CARD',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Card Buyer',
        items: [{ itemId: 'wat-mix', itemType: 'watch', barcode: 'BC-MIX', nameEn: 'Tissot Classic', quantity: 1, unitPrice: 400, discount: 0, total: 400 }],
        subtotal: 400,
        discount: 0,
        tax: 0,
        grandTotal: 400,
        paymentMethod: 'card',
        paidAmount: 400,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // 3. Bank Transfer Sale: 300
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-MIX-BANK',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Bank Buyer',
        items: [{ itemId: 'wat-mix', itemType: 'watch', barcode: 'BC-MIX', nameEn: 'Tissot Classic', quantity: 1, unitPrice: 300, discount: 0, total: 300 }],
        subtotal: 300,
        discount: 0,
        tax: 0,
        grandTotal: 300,
        paymentMethod: 'bank_transfer',
        paidAmount: 300,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // 4. Credit / Udhar Sale: 250
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-MIX-CREDIT',
        saleDate: '2026-11-30',
        type: 'watch',
        customerId: 'cust-udhar',
        customerName: 'Udhar Customer',
        items: [{ itemId: 'wat-mix', itemType: 'watch', barcode: 'BC-MIX', nameEn: 'Tissot Classic', quantity: 1, unitPrice: 250, discount: 0, total: 250 }],
        subtotal: 250,
        discount: 0,
        tax: 0,
        grandTotal: 250,
        paymentMethod: 'credit',
        paidAmount: 0,
        balance: 250,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // 5. Cash Return: 100
    erpStore.recordSalesReturn(
      {
        branchId: 'br-a',
        returnNumber: 'SRET-MIX-100',
        originalInvoiceId: cashSale.id,
        originalInvoiceNumber: cashSale.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Cash Buyer',
        items: [{ itemId: 'wat-mix', itemType: 'watch', barcode: 'BC-MIX', nameEn: 'Tissot Classic', quantity: 1, unitPrice: 100, discount: 0, total: 100 }],
        totalRefund: 100,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Adjustment',
        condition: 'good_restock',
        processedBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    // 6. Cash Purchase: 150
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'purchase',
        amount: 150,
        paymentMethod: 'cash',
        description: 'Cash Purchase Watch Straps',
        date: '2026-11-30',
        createdBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    // 7. Tea Expense: 20
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'tea_expense',
        amount: 20,
        paymentMethod: 'cash',
        description: 'Tea Expense',
        date: '2026-11-30',
        createdBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    const expectedCardNet = erpStore.calculateCardSettlement(400).cardNetAmount;
    const expectedTotalSales = 900 + expectedCardNet + 300 + 250; // Cash + ATM Net + Bank + Credit
    const summary = erpStore.computeLiveCashSummary('2026-11-30', 50, 'br-a', '2026-11-30', 'all');
    expect(summary.totalDailySales).toBe(expectedTotalSales);
    expect(summary.netDailySales).toBe(expectedTotalSales - 100);
    expect(summary.cardSalesTotal).toBe(400);
    expect(summary.cardSalesNet).toBe(expectedCardNet);
    expect(summary.bankSalesTotal).toBe(300);
    expect(summary.creditSalesTotal).toBe(250);
    expect(summary.cashPurchasesOnly).toBe(150);
    expect(summary.teaExpenses).toBe(20);
    // Cash in Hand = 900 (cash) - 100 (return) - 150 (purchase) - 20 (tea) = 630 (ZERO card/bank/credit!)
    expect(summary.totalCashNet).toBe(630);
    // Expected Drawer = 50 (opening) + 630 = 680
    expect(summary.expectedClosingCash).toBe(680);
    // Total Money = Counter Cash (630) + Existing Net ATM (after existing charges)
    expect(summary.combinedCashAndNetAtm).toBe(630 + expectedCardNet);
    expect(summary.expectedDrawerPlusNetAtm).toBe(680 + expectedCardNet);

    // Daily Cash Statement must strictly exclude Card (400), Bank (300), Credit (250) from cash running balance!
    const stmt = erpStore.getCashTransactionStatement({
      branchId: 'br-a',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(stmt.rows.every((r) => r.paymentMethod === 'cash')).toBe(true);
    expect(stmt.totalDebit).toBe(900);
    expect(stmt.totalCredit).toBe(270); // 100 return + 150 purchase + 20 tea
    expect(stmt.closingBalance).toBe(630);
    expect(stmt.paymentMethodTotals.totalSales).toBe(expectedTotalSales);
    expect(stmt.paymentMethodTotals.cash).toBe(630);
    expect(stmt.paymentMethodTotals.card).toBe(400);
    expect(stmt.paymentMethodTotals.cardNet).toBe(expectedCardNet);
    expect(stmt.paymentMethodTotals.combinedCashAndNetAtm).toBe(630 + expectedCardNet);
    expect(stmt.paymentMethodTotals.bank).toBe(300);
    expect(stmt.paymentMethodTotals.credit).toBe(250);

    // Print payload matches screen figures identically
    const payload = buildCashClosingPayloadFromContext({
      branchId: 'br-a',
      date: '2026-11-30',
      category: 'all',
      shiftSlot: 'full_day',
      fallbackOpeningCash: 50,
    });
    expect(payload.grossSales).toBe(expectedTotalSales);
    expect(payload.netSales).toBe(expectedTotalSales - 100);
    expect(payload.salesReturnCashRefunds).toBe(100);
    expect(payload.cashPurchasesOnly).toBe(150);
    expect(payload.teaExpenses).toBe(20);
    expect(payload.totalCashFigure).toBe(630);
    expect(payload.expectedCash).toBe(680);
    expect(payload.cardSalesTotal).toBe(400);
    expect(payload.cardSalesNet).toBe(expectedCardNet);
    expect(payload.combinedCashAndNetAtm).toBe(630 + expectedCardNet);
    expect(payload.expectedDrawerPlusNetAtm).toBe(680 + expectedCardNet);
    expect(payload.bankSalesTotal).toBe(300);
    expect(payload.creditSalesTotal).toBe(250);
  });

  it('Unpaid Credit Sale Return does NOT falsely deduct Cash Return from physical Cash Drawer', () => {
    erpStore.parties.push({
      id: 'cust-cr-only',
      branchId: 'br-a',
      type: 'customer',
      name: 'Credit Only Buyer',
      phone: '55558888',
      openingBalance: 0,
      currentBalance: 500,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.watches.push({
      id: 'wat-cr-only',
      branchId: 'br-a',
      brand: 'Omega',
      model: 'Basic',
      nameEn: 'Omega Basic',
      barcode: 'BC-CRO',
      purchasePrice: 300,
      sellingPrice: 500,
      stock: 3,
      minStockAlert: 1,
      createdAt: '2026-01-01T00:00:00Z',
    } as any);

    erpStore.sales.push({
      id: 'sale-cr-only',
      branchId: 'br-a',
      invoiceNumber: 'INV-CRO-1',
      saleDate: '2026-11-30',
      type: 'watch',
      customerId: 'cust-cr-only',
      customerName: 'Credit Only Buyer',
      items: [{ itemId: 'wat-cr-only', itemType: 'watch', barcode: 'BC-CRO', nameEn: 'Omega Basic', quantity: 1, unitPrice: 500, purchaseCost: 300, discount: 0, total: 500 }],
      subtotal: 500,
      discount: 0,
      tax: 0,
      grandTotal: 500,
      paymentMethod: 'credit',
      paidAmount: 0,
      balance: 500,
      status: 'posted',
      createdAt: '2026-11-30T10:00:00Z',
    } as any);

    const ret = erpStore.recordSalesReturn(
      {
        branchId: 'br-a',
        returnNumber: 'SRET-CRO-1',
        originalInvoiceId: 'sale-cr-only',
        originalInvoiceNumber: 'INV-CRO-1',
        returnDate: '2026-11-30',
        type: 'watch',
        customerId: 'cust-cr-only',
        customerName: 'Credit Only Buyer',
        items: [{ itemId: 'wat-cr-only', itemType: 'watch', barcode: 'BC-CRO', nameEn: 'Omega Basic', quantity: 1, unitPrice: 500, discount: 0, total: 500 }],
        totalRefund: 500,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Credit return',
        condition: 'good_restock',
        processedBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    expect(ret.cashRefundAmount).toBe(0);
    const summary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-a', '2026-11-30', 'all');
    expect(summary.totalDailySales).toBe(500);
    expect(summary.salesReturnsTotal).toBe(500);
    expect(summary.salesReturnCashRefunds).toBe(0);
    expect(summary.totalCashNet).toBe(0);
    expect(summary.expectedClosingCash).toBe(0);
  });

  it('Multi-branch isolation + Tea/Tip expense + Service Job Total Sales parity + moneyMath fils rounding + Shift Close record', async () => {
    // Seed Branch A and Branch B watches & repair job to verify strict branch isolation
    erpStore.watches.push(
      {
        id: 'wat-iso-a',
        branchId: 'br-a',
        brand: 'Seiko',
        model: '5 Sports',
        nameEn: 'Seiko 5 Sports',
        barcode: 'BC-ISO-A',
        purchasePrice: 50,
        sellingPrice: 100.1,
        stock: 10,
        minStockAlert: 1,
        createdAt: '2026-01-01T00:00:00Z',
      } as any,
      {
        id: 'wat-iso-b',
        branchId: 'br-b',
        brand: 'Casio',
        model: 'Edifice',
        nameEn: 'Casio Edifice',
        barcode: 'BC-ISO-B',
        purchasePrice: 200,
        sellingPrice: 500,
        stock: 10,
        minStockAlert: 1,
        createdAt: '2026-01-01T00:00:00Z',
      } as any
    );

    // Branch A: Cash sale 100.10 + Cash sale 200.20 (tests 0.1 + 0.2 moneyMath drift)
    const saleA1 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-ISO-A1',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in A1',
        items: [{ itemId: 'wat-iso-a', itemType: 'watch', barcode: 'BC-ISO-A', nameEn: 'Seiko 5 Sports', quantity: 1, unitPrice: 100.1, purchaseCost: 50, discount: 0, total: 100.1 }],
        subtotal: 100.1,
        discount: 0,
        tax: 0,
        grandTotal: 100.1,
        paymentMethod: 'cash',
        paidAmount: 100.1,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-ISO-A2',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in A2',
        items: [{ itemId: 'wat-iso-a', itemType: 'watch', barcode: 'BC-ISO-A', nameEn: 'Seiko 5 Sports', quantity: 2, unitPrice: 100.1, purchaseCost: 50, discount: 0, total: 200.2 }],
        subtotal: 200.2,
        discount: 0,
        tax: 0,
        grandTotal: 200.2,
        paymentMethod: 'cash',
        paidAmount: 200.2,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // Branch A: ATM / Card sale 250.00 + Bank Transfer sale 175.50
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-ISO-A3',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Card Buyer A',
        items: [{ itemId: 'wat-iso-a', itemType: 'watch', barcode: 'BC-ISO-A', nameEn: 'Seiko 5 Sports', quantity: 1, unitPrice: 250, purchaseCost: 50, discount: 0, total: 250 }],
        subtotal: 250,
        discount: 0,
        tax: 0,
        grandTotal: 250,
        paymentMethod: 'card',
        paidAmount: 250,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-ISO-A4',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Bank Buyer A',
        items: [{ itemId: 'wat-iso-a', itemType: 'watch', barcode: 'BC-ISO-A', nameEn: 'Seiko 5 Sports', quantity: 1, unitPrice: 175.5, purchaseCost: 50, discount: 0, total: 175.5 }],
        subtotal: 175.5,
        discount: 0,
        tax: 0,
        grandTotal: 175.5,
        paymentMethod: 'bank_transfer',
        paidAmount: 175.5,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // Branch A: Mobile Repairing Service Job 120.00 (advancePaid 120.00 cash)
    await erpStore.saveServiceJob(
      {
        branchId: 'br-a',
        jobNumber: 'SRV-ISO-1',
        serviceDate: '2026-11-30',
        customerName: 'Repair Client A',
        customerPhone: '55112233',
        deviceType: 'Phone',
        brand: 'Apple',
        model: 'iPhone 15',
        imeiOrSerial: '123456789012345',
        problemDescription: 'Screen replace',
        accessoriesReceived: 'None',
        technicianName: 'Tech A',
        status: 'Delivered',
        partsUsed: [],
        partsCost: 40,
        labourCharge: 80,
        totalAmount: 120,
        advancePaid: 120,
        balanceDue: 0,
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );

    // Branch A: Cash Return 50.10 + Cash Purchase 40.00 + Tea Expense 12.25 + Tip Expense 7.75
    erpStore.recordSalesReturn(
      {
        branchId: 'br-a',
        returnNumber: 'SRET-ISO-A1',
        originalInvoiceId: saleA1.id,
        originalInvoiceNumber: saleA1.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in A1',
        items: [{ itemId: 'wat-iso-a', itemType: 'watch', barcode: 'BC-ISO-A', nameEn: 'Seiko 5 Sports', quantity: 1, unitPrice: 50.1, discount: 0, total: 50.1 }],
        totalRefund: 50.1,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Partial return',
        condition: 'good_restock',
        processedBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'purchase',
        amount: 40,
        paymentMethod: 'cash',
        description: 'Cash Purchase Accessories',
        date: '2026-11-30',
        createdBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'tea_expense',
        amount: 12.25,
        paymentMethod: 'cash',
        description: 'Karak Tea',
        date: '2026-11-30',
        createdBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'expense',
        amount: 7.75,
        paymentMethod: 'cash',
        description: 'Delivery Driver Tip',
        date: '2026-11-30',
        createdBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );

    // Branch B: Separate 500.00 cash sale — MUST NOT bleed into Branch A!
    await erpStore.postSalesInvoice(
      {
        branchId: 'br-b',
        invoiceNumber: 'INV-ISO-B1',
        saleDate: '2026-11-30',
        type: 'watch',
        customerName: 'Walk-in B1',
        items: [{ itemId: 'wat-iso-b', itemType: 'watch', barcode: 'BC-ISO-B', nameEn: 'Casio Edifice', quantity: 1, unitPrice: 500, purchaseCost: 200, discount: 0, total: 500 }],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'cash',
        paidAmount: 500,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier B',
      } as any,
      'Cashier B',
      'super_admin'
    );

    // Expected Branch A numbers (with ATM/Card commission deducted from Total Sales):
    // Card 250 -> cardNet = calculateCardSettlement(250).cardNetAmount
    // Total Sales = 100.10 + 200.20 + cardNet250 + 175.50 + 120.00 (Service)
    // Gross Cash In = 100.10 + 200.20 + 120.00 (Service cashbook) = 420.30
    // Cash Outflows = 50.10 (Cash Return) + 40.00 (Cash Purchase) + 20.00 (Tea 12.25 + Tip 7.75) = 110.10
    // Total Cash (In Hand) = 420.30 - 110.10 = 310.20
    const cardNet250 = erpStore.calculateCardSettlement(250).cardNetAmount;
    const expectedBranchASales = Number((100.1 + 200.2 + cardNet250 + 175.5 + 120).toFixed(2));
    const summaryA = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-a', '2026-11-30', 'all');
    expect(summaryA.totalDailySales).toBe(expectedBranchASales);
    expect(summaryA.salesReturnCashRefunds).toBe(50.1);
    expect(summaryA.cashPurchasesOnly).toBe(40);
    expect(summaryA.teaExpenses).toBe(20); // 12.25 Tea + 7.75 Tip
    expect(summaryA.cardSalesTotal).toBe(250);
    expect(summaryA.cardSalesNet).toBe(cardNet250);
    expect(summaryA.bankSalesTotal).toBe(175.5);
    expect(summaryA.totalCashNet).toBe(310.2);
    expect(summaryA.expectedClosingCash).toBe(310.2);

    // Repairing category MUST NOT double-count the 120.00 service job cash
    const summaryRepairA = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-a', '2026-11-30', 'repairing');
    expect(summaryRepairA.totalDailySales).toBe(120);
    expect(summaryRepairA.totalCashNet).toBe(120);

    // Daily Cash Statement for Branch A must match Shift Cash Closing 100% identically!
    const stmtA = erpStore.getCashTransactionStatement({
      branchId: 'br-a',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(stmtA.paymentMethodTotals.totalSales).toBe(expectedBranchASales);
    expect(stmtA.paymentMethodTotals.cash).toBe(310.2);
    expect(stmtA.paymentMethodTotals.expectedDrawer).toBe(310.2);
    expect(stmtA.closingBalance).toBe(310.2);
    expect(stmtA.paymentMethodTotals.salesReturnCash).toBe(50.1);
    expect(stmtA.paymentMethodTotals.cashPurchasesOut).toBe(40);
    expect(stmtA.paymentMethodTotals.teaExpensesOut).toBe(20);
    expect(stmtA.paymentMethodTotals.card).toBe(250);
    expect(stmtA.paymentMethodTotals.cardNet).toBe(cardNet250);
    expect(stmtA.paymentMethodTotals.bank).toBe(175.5);

    // Branch B must remain strictly isolated (500.00 only, zero bleed from Branch A)
    const summaryB = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-b', '2026-11-30', 'all');
    const stmtB = erpStore.getCashTransactionStatement({
      branchId: 'br-b',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(summaryB.totalDailySales).toBe(500);
    expect(summaryB.totalCashNet).toBe(500);
    expect(summaryB.bankSalesTotal).toBe(0);
    expect(summaryB.teaExpenses).toBe(0);
    expect(stmtB.paymentMethodTotals.totalSales).toBe(500);
    expect(stmtB.paymentMethodTotals.cash).toBe(500);
  });

  it('Shift 1, Shift 2, and Full Day Cash Closing accurately show Cash Return (800.00), Actual/Expected Cash (100.00), Tea/Tip, ATM/Card, Bank Transfer, even with 12h AM/PM saleTime & Firestore Timestamp createdAt', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.branches = [
      { id: 'br-shift', branchCode: 'SHF', name: 'Shift Test Branch', shopName: 'Shift Test Branch', isActive: true } as any,
    ];
    erpStore.activeBranchId = 'br-shift';
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.salesReturns = [];
    erpStore.cashbook = [];
    erpStore.dailyCashRecords = [];
    erpStore.serviceJobs = [];
    erpStore.watches = [
      {
        id: 'wat-sh-1',
        branchId: 'br-shift',
        itemCode: 'W-SH-1',
        barcode: 'BC-SH-1',
        brand: 'Seiko',
        model: '5 Sports',
        purchasePrice: 400,
        salePrice: 900,
        stock: 10,
      } as any,
    ];

    // SHIFT 1 (10:30 AM Qatar time): 900 Cash Sale + 20 Tea Expense + 800 Cash Return
    const s1Sale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-shift',
        invoiceNumber: 'INV-SH1-900',
        saleDate: '2026-11-30',
        saleTime: '10:30 AM',
        type: 'watch',
        customerName: 'Shift 1 Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 900, purchaseCost: 400, discount: 0, total: 900 }],
        subtotal: 900,
        discount: 0,
        tax: 0,
        grandTotal: 900,
        paymentMethod: 'cash',
        paidAmount: 900,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier 1',
      } as any,
      'Cashier 1',
      'super_admin'
    );
    s1Sale.createdAt = '2026-11-30T07:30:00.000Z'; // 10:30 Qatar (Shift 1)

    const s1Ret = erpStore.recordSalesReturn(
      {
        branchId: 'br-shift',
        returnNumber: 'SRET-SH1-800',
        originalInvoiceId: s1Sale.id,
        originalInvoiceNumber: s1Sale.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Shift 1 Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 900, total: 900 } as any],
        totalRefund: 800,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Partial cash return',
        condition: 'good_restock',
        processedBy: 'Cashier 1',
      },
      'Cashier 1',
      'super_admin'
    );
    s1Ret.createdAt = '2026-11-30T08:00:00.000Z'; // 11:00 Qatar (Shift 1)

    const s1Tea = erpStore.addCashbookEntry(
      {
        branchId: 'br-shift',
        type: 'cash_out',
        category: 'tea_expense',
        amount: 20,
        paymentMethod: 'cash',
        description: 'Morning Tea & Tip',
        date: '2026-11-30',
        createdBy: 'Cashier 1',
      },
      'Cashier 1',
      'super_admin'
    );
    s1Tea.createdAt = '2026-11-30T09:00:00.000Z'; // 12:00 Qatar (Shift 1)

    // SHIFT 2 (04:15 PM Qatar time): 900 Cash Sale + 200 Card + 150 Bank + 800 Cash Return (with Firestore Timestamp { seconds })
    const s2Sale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-shift',
        invoiceNumber: 'INV-SH2-900',
        saleDate: '2026-11-30',
        saleTime: '04:15 PM', // 12-hour PM format must map to Shift 2 (16:15)!
        type: 'watch',
        customerName: 'Shift 2 Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 900, purchaseCost: 400, discount: 0, total: 900 }],
        subtotal: 900,
        discount: 0,
        tax: 0,
        grandTotal: 900,
        paymentMethod: 'cash',
        paidAmount: 900,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier 2',
      } as any,
      'Cashier 2',
      'super_admin'
    );
    s2Sale.createdAt = '2026-11-30T13:15:00.000Z'; // 16:15 Qatar (Shift 2)

    const s2CardSale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-shift',
        invoiceNumber: 'INV-SH2-CARD',
        saleDate: '2026-11-30',
        saleTime: '05:00 PM',
        type: 'watch',
        customerName: 'Card Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 200, purchaseCost: 100, discount: 0, total: 200 }],
        subtotal: 200,
        discount: 0,
        tax: 0,
        grandTotal: 200,
        paymentMethod: 'card',
        paidAmount: 200,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier 2',
      } as any,
      'Cashier 2',
      'super_admin'
    );
    s2CardSale.createdAt = '2026-11-30T14:00:00.000Z';

    const s2BankSale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-shift',
        invoiceNumber: 'INV-SH2-BANK',
        saleDate: '2026-11-30',
        saleTime: '05:30 PM',
        type: 'watch',
        customerName: 'Bank Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 150, purchaseCost: 80, discount: 0, total: 150 }],
        subtotal: 150,
        discount: 0,
        tax: 0,
        grandTotal: 150,
        paymentMethod: 'bank_transfer',
        paidAmount: 150,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier 2',
      } as any,
      'Cashier 2',
      'super_admin'
    );
    s2BankSale.createdAt = '2026-11-30T14:30:00.000Z';

    const s2Ret = erpStore.recordSalesReturn(
      {
        branchId: 'br-shift',
        returnNumber: 'SRET-SH2-800',
        originalInvoiceId: s2Sale.id,
        originalInvoiceNumber: s2Sale.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Shift 2 Customer',
        items: [{ itemId: 'wat-sh-1', itemType: 'watch', barcode: 'BC-SH-1', nameEn: 'Seiko 5', quantity: 1, unitPrice: 900, total: 900 } as any],
        totalRefund: 800,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Evening cash return',
        condition: 'good_restock',
        processedBy: 'Cashier 2',
      },
      'Cashier 2',
      'super_admin'
    );
    // Simulate Firestore Timestamp object { seconds } for 16:30 Qatar (13:30 UTC)
    (s2Ret as any).createdAt = { seconds: Math.floor(Date.parse('2026-11-30T13:30:00.000Z') / 1000) };

    const summary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-shift', '2026-11-30', 'all');

    const cardNet200 = erpStore.calculateCardSettlement(200).cardNetAmount;
    const expectedShift2Sales = 900 + cardNet200 + 150;
    const expectedFullDaySales = 900 + expectedShift2Sales;

    // Shift 1: Total Sales 900, Cash Return 800, Tea 20 -> Net Cash In Hand = 900 - 800 - 20 = 80
    expect(summary.shiftMetrics.shift_1.salesTotal).toBe(900);
    expect(summary.shiftMetrics.shift_1.totalCashReturns).toBe(800);
    expect(summary.shiftMetrics.shift_1.teaExpenses).toBe(20);
    expect(summary.shiftMetrics.shift_1.netCashInHand).toBe(80);

    // Shift 2: Total Sales 900 + CardNet(200) + 150, Cash Return 800, Card 200 (net cardNet200), Bank 150 -> Net Cash In Hand = 900 - 800 = 100
    expect(summary.shiftMetrics.shift_2.salesTotal).toBe(expectedShift2Sales);
    expect(summary.shiftMetrics.shift_2.totalCashReturns).toBe(800);
    expect(summary.shiftMetrics.shift_2.cardTotal).toBe(200);
    expect(summary.shiftMetrics.shift_2.cardNetTotal).toBe(cardNet200);
    expect(summary.shiftMetrics.shift_2.bankTotal).toBe(150);
    expect(summary.shiftMetrics.shift_2.netCashInHand).toBe(100);

    // Full Day: Shift 1 + Shift 2 exact parity (Sales = Shift1 + Shift2, Cash Return 1600, Tea 20, Cash In Hand 180)
    expect(summary.totalDailySales).toBe(expectedFullDaySales);
    expect(summary.totalCashReturns).toBe(1600);
    expect(summary.teaExpenses).toBe(20);
    expect(summary.totalCashNet).toBe(180);
    expect(summary.expectedClosingCash).toBe(180);

    // Print payload for Shift 1 & Shift 2 must match Shift 1 & Shift 2 metrics 100%
    const s1Print = buildCashClosingPayloadFromContext({
      category: 'all',
      shiftSlot: 'shift_1',
      branchId: 'br-shift',
      date: '2026-11-30',
      fallbackOpeningCash: 0,
    });
    expect(s1Print.totalSales).toBe(900);
    expect(s1Print.salesReturnCashRefunds).toBe(800);
    expect(s1Print.teaExpenses).toBe(20);
    expect(s1Print.expectedCash).toBe(80);

    const s2Print = buildCashClosingPayloadFromContext({
      category: 'all',
      shiftSlot: 'shift_2',
      branchId: 'br-shift',
      date: '2026-11-30',
      fallbackOpeningCash: 0,
    });
    expect(s2Print.totalSales).toBe(expectedShift2Sales);
    expect(s2Print.salesReturnCashRefunds).toBe(800);
    expect(s2Print.cardSalesTotal).toBe(200);
    expect(s2Print.cardSalesNet).toBe(cardNet200);
    expect(s2Print.bankSalesTotal).toBe(150);
    expect(s2Print.expectedCash).toBe(100);
  });

  it('ATM/Card 700 QAR sale shows 682.00 net balance after commission on Total Sales across Shift Closing, Daily Cash Statement, and Print Slip, while Cash Return (800) deducts from physical Cash (900 -> 100)', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.branches = [
      { id: 'br-atm', branchCode: 'ATM', name: 'ATM Net Test Branch', shopName: 'ATM Net Test Branch', isActive: true } as any,
    ];
    erpStore.activeBranchId = 'br-atm';
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.salesReturns = [];
    erpStore.cashbook = [];
    erpStore.dailyCashRecords = [];
    erpStore.serviceJobs = [];
    erpStore.watches = [
      {
        id: 'wat-atm-1',
        branchId: 'br-atm',
        itemCode: 'W-ATM-1',
        barcode: 'BC-ATM-1',
        brand: 'Citizen',
        model: 'Eco-Drive',
        purchasePrice: 400,
        salePrice: 700,
        stock: 10,
      } as any,
    ];

    // 1. Single ATM/Card Sale of 700 QAR -> after 2.5% (17.50) + 1.00 charge = 681.50 exact
    const cardSale700 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-atm',
        invoiceNumber: 'INV-ATM-700',
        saleDate: '2026-11-30',
        saleTime: '11:00 AM',
        type: 'watch',
        customerName: 'ATM Buyer',
        items: [{ itemId: 'wat-atm-1', itemType: 'watch', barcode: 'BC-ATM-1', nameEn: 'Citizen Eco-Drive', quantity: 1, unitPrice: 700, purchaseCost: 400, discount: 0, total: 700 }],
        subtotal: 700,
        discount: 0,
        tax: 0,
        grandTotal: 700,
        paymentMethod: 'card',
        paidAmount: 700,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );
    cardSale700.createdAt = '2026-11-30T08:00:00.000Z';

    const cardOnlySummary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-atm', '2026-11-30', 'all');
    expect(cardOnlySummary.totalDailySales).toBe(682);
    expect(cardOnlySummary.cardSalesNet).toBe(682);
    expect(cardOnlySummary.cardSalesTotal).toBe(700);
    expect(cardOnlySummary.shiftMetrics.shift_1.salesTotal).toBe(682);
    expect(cardOnlySummary.shiftMetrics.shift_1.cardNetTotal).toBe(682);
    expect(cardOnlySummary.totalCashNet).toBe(0);

    const cardOnlyStmt = erpStore.getCashTransactionStatement({
      branchId: 'br-atm',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(cardOnlyStmt.paymentMethodTotals.totalSales).toBe(682);
    expect(cardOnlyStmt.paymentMethodTotals.cardNet).toBe(682);
    expect(cardOnlyStmt.paymentMethodTotals.card).toBe(700);
    expect(cardOnlyStmt.paymentMethodTotals.cash).toBe(0);

    const cardOnlyPrint = buildCashClosingPayloadFromContext({
      category: 'all',
      shiftSlot: 'full_day',
      branchId: 'br-atm',
      date: '2026-11-30',
      fallbackOpeningCash: 0,
    });
    expect(cardOnlyPrint.totalSales).toBe(682);
    expect(cardOnlyPrint.grossSales).toBe(682);
    expect(cardOnlyPrint.cardSalesNet).toBe(682);
    expect(cardOnlyPrint.cardSalesTotal).toBe(700);

    // 2. Add 900 Cash Sale + 800 Cash Return -> Total Sales = 681.50 + 900 = 1581.50, Cash Return = 800, Total Cash = 100
    const cashSale900 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-atm',
        invoiceNumber: 'INV-CASH-900',
        saleDate: '2026-11-30',
        saleTime: '11:30 AM',
        type: 'watch',
        customerName: 'Cash Buyer',
        items: [{ itemId: 'wat-atm-1', itemType: 'watch', barcode: 'BC-ATM-1', nameEn: 'Citizen Eco-Drive', quantity: 1, unitPrice: 900, purchaseCost: 400, discount: 0, total: 900 }],
        subtotal: 900,
        discount: 0,
        tax: 0,
        grandTotal: 900,
        paymentMethod: 'cash',
        paidAmount: 900,
        balance: 0,
        status: 'posted',
        createdBy: 'Cashier',
      } as any,
      'Cashier',
      'super_admin'
    );
    cashSale900.createdAt = '2026-11-30T08:30:00.000Z';

    const ret800 = erpStore.recordSalesReturn(
      {
        branchId: 'br-atm',
        returnNumber: 'SRET-ATM-800',
        originalInvoiceId: cashSale900.id,
        originalInvoiceNumber: cashSale900.invoiceNumber,
        returnDate: '2026-11-30',
        type: 'watch',
        customerName: 'Cash Buyer',
        items: [{ itemId: 'wat-atm-1', itemType: 'watch', barcode: 'BC-ATM-1', nameEn: 'Citizen Eco-Drive', quantity: 1, unitPrice: 900, total: 900 } as any],
        totalRefund: 800,
        refundMethod: 'cash',
        creditNoteIssued: false,
        reason: 'Customer return',
        condition: 'good_restock',
        processedBy: 'Cashier',
      },
      'Cashier',
      'super_admin'
    );
    ret800.createdAt = '2026-11-30T09:00:00.000Z';

    const combinedSummary = erpStore.computeLiveCashSummary('2026-11-30', 0, 'br-atm', '2026-11-30', 'all');
    expect(combinedSummary.totalDailySales).toBe(1582); // 682 (net ATM) + 900 (cash)
    expect(combinedSummary.totalCashReturns).toBe(800);
    expect(combinedSummary.totalCashNet).toBe(100); // 900 - 800
    expect(combinedSummary.expectedClosingCash).toBe(100);

    const combinedStmt = erpStore.getCashTransactionStatement({
      branchId: 'br-atm',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(combinedStmt.paymentMethodTotals.totalSales).toBe(1582);
    expect(combinedStmt.paymentMethodTotals.totalCashReturns).toBe(800);
    expect(combinedStmt.paymentMethodTotals.cash).toBe(100);
    expect(combinedStmt.paymentMethodTotals.cardNet).toBe(682);
  });

  it('Purchase Return cash persistence, shift-wise non-cash confirmed returns, closed print parity, credit purchase balance, and Pending status statement sync', async () => {
    const { buildCashClosingPayloadFromContext } = await import('../../components/CashClosingPrintModal');

    erpStore.branches = [
      { id: 'br-pr', name: 'Al-Sadd Branch', branchCode: 'ALS', isActive: true } as any,
    ];
    erpStore.activeBranchId = 'br-pr';
    erpStore.employees.push({
      id: 'emp-admin-pr',
      name: 'Admin User',
      role: 'super_admin',
      branchId: 'br-pr',
      status: 'active',
      pin: '1234',
      password: 'admin',
    } as any);
    erpStore.watches.push({
      id: 'wat-pr-1',
      branchId: 'br-pr',
      brand: 'Casio',
      model: 'PR-100',
      nameEn: 'Casio PR-100',
      barcode: 'BC-PR-1',
      purchasePrice: 50,
      sellingPrice: 100,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-11-30T06:00:00.000Z',
    } as any);

    // Partially-paid credit purchase: total 500, paid 150, unpaid balance 350 (must report 350, not 500)
    erpStore.purchases.push({
      id: 'pur-pr-1',
      branchId: 'br-pr',
      invoiceNumber: 'PUR-PR-001',
      purchaseDate: '2026-11-30',
      type: 'watch',
      partyId: 'sup-pr-1',
      partyName: 'Qatar Watch Supply',
      items: [
        {
          itemId: 'wat-pr-1',
          itemType: 'watch',
          barcode: 'BC-PR-1',
          nameEn: 'Casio PR-100',
          quantity: 10,
          unitPrice: 50,
          discount: 0,
          total: 500,
        },
      ],
      totalAmount: 500,
      paidAmount: 150,
      balance: 350,
      paymentType: 'credit',
      paymentMethod: 'credit',
      status: 'posted',
      createdAt: '2026-11-30T07:00:00.000Z',
    } as any);

    // Shift 1 cash sale = 200
    const sale1 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-pr',
        invoiceNumber: 'INV-PR-200',
        saleDate: '2026-11-30',
        saleTime: '10:00 AM',
        type: 'watch',
        customerName: 'Walk-in',
        items: [{ itemId: 'wat-pr-1', itemType: 'watch', barcode: 'BC-PR-1', nameEn: 'Casio PR-100', quantity: 2, unitPrice: 100, purchaseCost: 50, discount: 0, total: 200 }],
        subtotal: 200,
        discount: 0,
        tax: 0,
        grandTotal: 200,
        paymentMethod: 'cash',
        paidAmount: 200,
        balance: 0,
        status: 'posted',
        createdBy: 'Admin User',
      } as any,
      'Admin User',
      'super_admin'
    );
    sale1.createdAt = '2026-11-30T07:00:00.000Z'; // 10:00 Qatar (Shift 1)

    // Shift 1 confirmed purchase return: total 120, cash received 50
    const prShift1 = erpStore.recordPurchaseReturn(
      {
        branchId: 'br-pr',
        returnNumber: 'PRET-S1-001',
        originalPurchaseId: 'pur-pr-1',
        originalPurchaseNumber: 'PUR-PR-001',
        returnDate: '2026-11-30',
        type: 'watch',
        supplierId: 'sup-pr-1',
        supplierName: 'Qatar Watch Supply',
        items: [{ itemId: 'wat-pr-1', itemType: 'watch', barcode: 'BC-PR-1', nameEn: 'Casio PR-100', quantity: 2, unitPrice: 60, discount: 0, total: 120 }],
        returnAmount: 120,
        cashReceivedAmount: 50,
        status: 'Received',
        reason: 'Partial cash return',
        supplierBalanceAdjusted: true,
        processedBy: 'Admin User',
      },
      'Admin User',
      'super_admin'
    );
    prShift1.createdAt = '2026-11-30T08:00:00.000Z'; // 11:00 Qatar (Shift 1)
    const pr1Cb = erpStore.cashbook.find((c) => c.referenceId === prShift1.id);
    expect(pr1Cb).toBeDefined();
    if (pr1Cb) pr1Cb.createdAt = '2026-11-30T08:00:00.000Z';

    // Shift 2 confirmed purchase return with ZERO cash received (supplier balance adjustment only)
    const prShift2 = erpStore.recordPurchaseReturn(
      {
        branchId: 'br-pr',
        returnNumber: 'PRET-S2-001',
        originalPurchaseId: 'pur-pr-1',
        originalPurchaseNumber: 'PUR-PR-001',
        returnDate: '2026-11-30',
        type: 'watch',
        supplierId: 'sup-pr-1',
        supplierName: 'Qatar Watch Supply',
        items: [{ itemId: 'wat-pr-1', itemType: 'watch', barcode: 'BC-PR-1', nameEn: 'Casio PR-100', quantity: 1, unitPrice: 80, discount: 0, total: 80 }],
        returnAmount: 80,
        cashReceivedAmount: 0,
        status: 'Defective',
        reason: 'Supplier credit adjustment',
        supplierBalanceAdjusted: true,
        processedBy: 'Admin User',
      },
      'Admin User',
      'super_admin'
    );
    prShift2.createdAt = '2026-11-30T14:00:00.000Z'; // 17:00 Qatar (Shift 2)

    const live = erpStore.computeLiveCashSummary('2026-11-30', 100, 'br-pr', '2026-11-30', 'all');
    expect(live.creditPurchasesTotal).toBe(350);
    expect(live.totalPurchaseReturns).toBe(200);
    expect(live.purchaseReturnCashReceived).toBe(50);
    expect(live.shiftMetrics.shift_1.totalPurchaseReturns).toBe(120);
    expect(live.shiftMetrics.shift_1.purchaseReturnCashReceived).toBe(50);
    expect(live.shiftMetrics.shift_2.totalPurchaseReturns).toBe(80);
    expect(live.shiftMetrics.shift_2.purchaseReturnCashReceived).toBe(0);
    expect(live.expectedClosingCash).toBe(350); // 100 opening + 200 cash sale + 50 purchase return cash

    // 1. openDailyCash persists new fields
    const opened = erpStore.openDailyCash(100, 'Admin User', 'super_admin', 'Morning float', 'br-pr', 'all', 'shift_1', '2026-11-30');
    expect(opened.creditPurchasesTotal).toBe(350);
    expect(opened.totalPurchaseReturns).toBe(200);
    expect(opened.purchaseReturnCashReceived).toBe(50);
    expect(opened.otherCashOut).toBe(0);

    // 2. closeShiftCategoryCash persists shift-wise fields and matches closed print payload
    const closedShift1 = erpStore.closeShiftCategoryCash({
      branchId: 'br-pr',
      date: '2026-11-30',
      closingCategory: 'all',
      shiftSlot: 'shift_1',
      openingCash: 100,
      actualCountedCash: 350,
      collectorRole: 'admin',
      collectorUserId: 'emp-admin-pr',
      passwordOrPin: '1234',
      operatorName: 'Admin User',
      operatorRole: 'super_admin',
    });
    expect(closedShift1.totalPurchaseReturns).toBe(120);
    expect(closedShift1.purchaseReturnCashReceived).toBe(50);
    expect(closedShift1.creditPurchasesTotal).toBe(350);
    expect(closedShift1.otherCashOut).toBe(0);
    expect(closedShift1.expectedClosingCash).toBe(350);
    expect(closedShift1.cashDifference).toBe(0);

    const closedPrint = buildCashClosingPayloadFromContext({
      record: closedShift1,
      category: 'all',
      shiftSlot: 'shift_1',
      branchId: 'br-pr',
      date: '2026-11-30',
    });
    expect(closedPrint.purchaseReturnCashReceived).toBe(50);
    expect(closedPrint.totalPurchaseReturns).toBe(120);
    expect(closedPrint.grossCashIn).toBe(250); // 200 cash sale + 50 purchase return cash
    expect(closedPrint.expectedCash).toBe(350); // 100 opening + 250 grossCashIn

    // 3. Statement matches summary before & after reverting confirmed return -> Pending -> Received
    const stmtConfirmed = erpStore.getCashTransactionStatement({
      branchId: 'br-pr',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(stmtConfirmed.paymentMethodTotals.purchaseReturnCashReceived).toBe(50);
    expect(stmtConfirmed.paymentMethodTotals.cash).toBe(250);

    erpStore.updatePurchaseReturnStatus(prShift1.id, 'Pending Supplier Confirmation', 'Admin User', 'super_admin');
    const livePending = erpStore.computeLiveCashSummary('2026-11-30', 100, 'br-pr', '2026-11-30', 'all');
    const stmtPending = erpStore.getCashTransactionStatement({
      branchId: 'br-pr',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(livePending.purchaseReturnCashReceived).toBe(0);
    expect(livePending.totalCashNet).toBe(200);
    expect(stmtPending.paymentMethodTotals.purchaseReturnCashReceived).toBe(0);
    expect(stmtPending.paymentMethodTotals.cash).toBe(200);

    // Re-confirming restores linked cashbook entry cleanly with zero duplication
    erpStore.updatePurchaseReturnStatus(prShift1.id, 'Received', 'Admin User', 'super_admin');
    const liveRestored = erpStore.computeLiveCashSummary('2026-11-30', 100, 'br-pr', '2026-11-30', 'all');
    const stmtRestored = erpStore.getCashTransactionStatement({
      branchId: 'br-pr',
      dateFrom: '2026-11-30',
      dateTo: '2026-11-30',
    });
    expect(liveRestored.purchaseReturnCashReceived).toBe(50);
    expect(stmtRestored.paymentMethodTotals.purchaseReturnCashReceived).toBe(50);
    expect(stmtRestored.paymentMethodTotals.cash).toBe(250);
    expect(erpStore.cashbook.filter((c) => !c.isDeleted && c.referenceId === prShift1.id).length).toBe(1);
  });
});



