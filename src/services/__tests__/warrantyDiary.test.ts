import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import { hashSecretSync } from '../security';
import { DEFAULT_BRANCH_MODULES } from '../seedData';
import { translations } from '../../i18n/translations';
import { attachSyncMetadata } from '../../utils/localFirstSync';
import {
  applyWarrantyDiaryPrinterPreset,
  buildWarrantyDiaryPrintDocument,
  DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS,
  WarrantyDiaryPrintLabels,
} from '../../utils/warrantyDiaryPrint';
import type {
  AccessoryItem,
  Branch,
  EmployeeUser,
  Language,
  MobileDevice,
  WatchItem,
} from '../../types/erp';

function makeBranch(id: string, name: string, code: string): Branch {
  return {
    id,
    name,
    shopName: name,
    branchCode: code,
    address: 'Doha, Qatar',
    phone: '+97450000000',
    email: `${code.toLowerCase()}@myerpshop.local`,
    managerName: `${name} Manager`,
    username: `mgr_${code.toLowerCase()}`,
    passwordHash: 'hash',
    isActive: true,
    isDeleted: false,
    permissions: [...DEFAULT_BRANCH_MODULES],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeEmployee(
  id: string,
  name: string,
  role: EmployeeUser['role'],
  branchId: string
): EmployeeUser {
  return {
    id,
    name,
    username: id,
    role,
    branchId,
    status: 'active',
    isDeleted: false,
    allowedModules: ['dashboard', 'sales_billing'],
    createdAt: '2026-01-01T00:00:00.000Z',
  } as EmployeeUser;
}

function makePrintLabels(): WarrantyDiaryPrintLabels {
  const wd = translations.en.warrantyDiary;
  return {
    appName: 'MY ERP SHOP',
    diaryTitle: wd.moduleTitle,
    branch: wd.branchLabel,
    entryNumber: wd.colEntryNumber,
    date: wd.colDate,
    entryType: wd.colEntryType,
    supplier: wd.colSupplier,
    contact: wd.colContact,
    mobile: wd.labelContactMobile,
    carriedBy: wd.colCarriedBy,
    products: wd.colProductName,
    originalProduct: wd.labelOriginalProductName,
    replacementProduct: wd.labelReplacementProductName,
    quantity: wd.colQuantity,
    barcode: wd.colBarcode,
    billNumber: wd.colBillNumber,
    status: wd.colStatus,
    notes: wd.colNotes,
    totalRecords: wd.summaryTotalRecords,
    totalQty: wd.printTotalQty,
    printedAt: wd.printPrintedAt,
    reportScope: wd.printScopeLabel,
    nonInventoryFootnote: wd.zeroStockNoticeBody,
    entryTypeLabels: {
      receipt_product: wd.badgeReceipt,
      change_receipt_product: wd.badgeChange,
      bill_return_received: wd.badgeReturn,
    },
    statusLabels: {
      SENDING_PRODUCT: wd.statusSendingProduct,
      PENDING_PRODUCT: wd.statusPendingProduct,
      PRODUCT_RECEIVED: wd.statusProductReceived,
      CHANGE_PRODUCT_RECEIVED: wd.statusChangeProductReceived,
      RETURN_BILL_RECEIVED: wd.statusReturnBillReceived,
      RECORDED: wd.statusRecorded,
    },
  };
}

describe('Receipt / Change / Return Diary (Warranty) — Advanced Branch-Isolated Zero-Stock Module', () => {
  const branches: Branch[] = [
    makeBranch('br-magic-phone', 'Magic Phone', 'MP'),
    makeBranch('br-blue-max', 'Blue Max', 'BM'),
    makeBranch('br-bloom-new-magic', 'Bloom New Magic', 'BNM'),
    makeBranch('br-new-magic-point', 'New Magic Point Trading', 'NMPT'),
  ];

  const salesmen = {
    magic: makeEmployee('u-sales-mp', 'Ahmed MP', 'salesman', 'br-magic-phone'),
    blue: makeEmployee('u-sales-bm', 'Saniya BM', 'salesman', 'br-blue-max'),
    bloom: makeEmployee('u-sales-bnm', 'Imran BNM', 'salesman', 'br-bloom-new-magic'),
    point: makeEmployee('u-sales-nmpt', 'Bilal NMPT', 'salesman', 'br-new-magic-point'),
  };
  const supervisor = makeEmployee('u-sup-mp', 'Supervisor MP', 'supervisor', 'br-magic-phone');
  const driver = makeEmployee('u-drv-mp', 'Driver MP', 'driver', 'br-magic-phone');
  const superAdmin = makeEmployee('u-admin', 'Super Admin', 'super_admin', 'ALL');

  const seedMobile: MobileDevice = {
    id: 'mob-1',
    branchId: 'br-magic-phone',
    brand: 'Apple',
    model: 'iPhone 15 Pro',
    storage: '256GB',
    imei1: '356789012345678',
    barcode: '8901234567890',
    purchasePrice: 3800,
    sellingPrice: 4300,
    status: 'in_stock',
    createdAt: '2026-01-05T00:00:00.000Z',
  } as MobileDevice;

  const seedWatch: WatchItem = {
    id: 'wat-1',
    branchId: 'br-magic-phone',
    brand: 'Casio',
    model: 'G-Shock GA-2100',
    color: 'Black',
    serialNumber: 'CAS-GA2100-001',
    barcode: '8901234567955',
    stock: 7,
    minStockAlert: 2,
    purchasePrice: 260,
    sellingPrice: 390,
    createdAt: '2026-01-05T00:00:00.000Z',
  };

  const seedAccessory: AccessoryItem = {
    id: 'acc-1',
    branchId: 'br-magic-phone',
    nameEn: 'USB Cable Type-C',
    brand: 'Anker',
    sku: 'SKU-USBC-01',
    category: 'Cables',
    barcode: '8901234567812',
    stock: 25,
    minStockAlert: 5,
    purchasePrice: 10,
    sellingPrice: 25,
    createdAt: '2026-01-05T00:00:00.000Z',
  };

  beforeEach(() => {
    erpStore.branches = branches.map((b) => ({ ...b }));
    erpStore.employees = [
      salesmen.magic,
      salesmen.blue,
      salesmen.bloom,
      salesmen.point,
      supervisor,
      driver,
      superAdmin,
    ];
    erpStore.warrantyDiaryEntries = [];
    erpStore.warrantyDiaryContacts = [];
    erpStore.mobilePhones = [{ ...seedMobile }];
    erpStore.watches = [{ ...seedWatch }];
    erpStore.accessories = [{ ...seedAccessory }];
    erpStore.stockBatches = [];
    erpStore.stockAdjustments = [];
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.cashbook = [];
    erpStore.dailyCashRecords = [];
    erpStore.offlineOperations = [];
    erpStore.isOnline = false;
    erpStore.openedBranchId = null;
    erpStore.activeBranchId = 'ALL';
    (erpStore as any).sessionScope = {
      role: 'super_admin',
      userId: superAdmin.id,
      branchId: 'ALL',
    };
  });

  it('includes warranty_diary in DEFAULT_BRANCH_MODULES for all existing and future branches', () => {
    expect(DEFAULT_BRANCH_MODULES).toContain('warranty_diary');
  });

  it('allows salesmen in all 4 branches to create, view, edit, and delete without Admin approval', async () => {
    for (const [key, salesman] of Object.entries(salesmen)) {
      const perms = erpStore.getWarrantyDiaryPermissionsForUser(salesman);
      expect(perms).toEqual({ view: true, create: true, edit: true, delete: true });

      const created = await erpStore.createWarrantyDiaryEntry(
        {
          entryType: 'receipt_product',
          supplierName: `Supplier ${key}`,
          productName: `Manual Product Not In Stock ${key}`,
          barcode: `BC-${key}`,
          quantity: 1,
          entryDate: '2026-12-05',
          billNumber: `WR-${key}`,
          carriedBy: 'Walk-in Customer',
          notes: 'Received for warranty check',
        },
        salesman
      );

      expect(created.branchId).toBe(salesman.branchId);
      expect(created.status).toBe('PRODUCT_RECEIVED');
      expect(created.entryNumber).toMatch(/^WR-\d{5}$/);
      expect(created.supplierName).toBe(`Supplier ${key}`);

      const visible = erpStore.getWarrantyDiaryEntriesForBranch(salesman);
      expect(visible).toHaveLength(1);
      expect(visible[0].id).toBe(created.id);

      const updated = await erpStore.updateWarrantyDiaryEntry(
        created.id,
        { quantity: 2, notes: 'Updated warranty note' },
        salesman
      );
      expect(updated.quantity).toBe(2);
      expect(updated.notes).toBe('Updated warranty note');

      const deleted = await erpStore.deleteWarrantyDiaryEntry(created.id, salesman);
      expect(deleted).toBe(true);
      expect(erpStore.getWarrantyDiaryEntriesForBranch(salesman)).toHaveLength(0);
    }
  });

  it('supports multi-row manual products (zero Stock Master dependency) across all 3 entry types', async () => {
    // 1. Receipt Product with 3 manual rows (no barcode scan needed)
    const multiReceipt = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        supplierName: 'Al-Noor Mobile Distribution',
        items: [
          { id: 'r1', productName: 'Unlisted Bluetooth Neckband', quantity: 2, description: 'Left side no sound' },
          { id: 'r2', productName: 'Custom Car Charger 65W', quantity: 3, barcode: 'MAN-65W' },
          { id: 'r3', productName: 'Glass Screen Guard Pack', quantity: 5 },
        ],
        entryDate: '2026-12-05',
        contactName: 'Tariq Supplier Rep',
        contactMobile: '+97455112233',
        carriedBy: 'Rashid Courier',
        notes: 'Sent to supplier warranty center',
        requireSupplier: true,
      },
      salesmen.magic
    );

    expect(multiReceipt.items).toHaveLength(3);
    expect(multiReceipt.quantity).toBe(10);
    expect(multiReceipt.status).toBe('SENDING_PRODUCT');
    expect(multiReceipt.statusHistory).toHaveLength(1);

    // 2. Change Receipt Product with Original + Replacement product names + multi-row items
    const changeEntry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'change_receipt_product',
        status: 'CHANGE_PRODUCT_RECEIVED',
        supplierName: 'Doha Accessories Hub',
        originalProductName: 'Old PowerBank 10000mAh',
        replacementProductName: 'New PowerBank 20000mAh Pro',
        items: [
          { id: 'c1', productName: 'New PowerBank 20000mAh Pro', quantity: 1, barcode: 'PB-20K' },
          { id: 'c2', productName: 'Bonus Type-C Cable', quantity: 2 },
        ],
        entryDate: '2026-12-05',
        billNumber: 'ORIG-4401',
        carriedBy: 'Salim',
        notes: 'Replaced under 1-year warranty',
        requireSupplier: true,
      },
      salesmen.magic
    );

    expect(changeEntry.originalProductName).toBe('Old PowerBank 10000mAh');
    expect(changeEntry.replacementProductName).toBe('New PowerBank 20000mAh Pro');
    expect(changeEntry.items).toHaveLength(2);
    expect(changeEntry.quantity).toBe(3);

    // 3. Bill Return (Received) — mandatory return bill & automatic RETURN_BILL_RECEIVED
    await expect(
      erpStore.createWarrantyDiaryEntry(
        {
          entryType: 'bill_return_received',
          supplierName: 'Doha Accessories Hub',
          items: [{ id: 'b1', productName: 'Silicone Strap', quantity: 1 }],
          entryDate: '2026-12-05',
          billNumber: '',
          carriedBy: 'Imran',
          requireSupplier: true,
        },
        salesmen.magic
      )
    ).rejects.toThrow(/Return Bill Number is required/i);

    const retEntry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'bill_return_received',
        supplierName: 'Doha Accessories Hub',
        items: [
          { id: 'b1', productName: 'Silicone Strap', quantity: 2 },
          { id: 'b2', productName: 'Watch Bezel', quantity: 1 },
        ],
        entryDate: '2026-12-05',
        billNumber: 'RET-9001',
        carriedBy: 'Imran',
        notes: 'Return bill signed',
        requireSupplier: true,
      },
      salesmen.magic
    );

    expect(retEntry.status).toBe('RETURN_BILL_RECEIVED');
    expect(retEntry.quantity).toBe(3);
  });

  it('tracks all 5 product statuses and appends immutable statusHistory entries with date and person', async () => {
    const entry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        supplierName: 'Gulf Tech Warranty',
        items: [{ id: 's1', productName: 'Smartwatch Series 9', quantity: 1 }],
        entryDate: '2026-12-01',
        carriedBy: 'Hassan',
      },
      salesmen.magic
    );

    expect(entry.status).toBe('SENDING_PRODUCT');
    expect(entry.statusHistory).toHaveLength(1);

    // Transition 1: Sending -> Pending
    const pending = await erpStore.updateWarrantyDiaryStatus(
      entry.id,
      {
        status: 'PENDING_PRODUCT',
        date: '2026-12-03',
        updatedBy: 'Ahmed MP',
        note: 'Waiting for replacement stock from supplier',
      },
      salesmen.magic
    );
    expect(pending.status).toBe('PENDING_PRODUCT');
    expect(pending.statusHistory).toHaveLength(2);
    expect(pending.statusHistory?.[1].updatedBy).toBe('Ahmed MP');
    expect(pending.statusHistory?.[1].date).toBe('2026-12-03');

    // Transition 2: Pending -> Product Received
    const received = await erpStore.updateWarrantyDiaryStatus(
      entry.id,
      {
        status: 'PRODUCT_RECEIVED',
        date: '2026-12-05',
        updatedBy: 'Faisal',
        note: 'Received repaired item back at shop',
      },
      salesmen.magic
    );
    expect(received.status).toBe('PRODUCT_RECEIVED');
    expect(received.statusHistory).toHaveLength(3);
    expect(received.statusHistory?.[2].updatedBy).toBe('Faisal');

    // Cross-branch status update MUST be rejected
    await expect(
      erpStore.updateWarrantyDiaryStatus(
        entry.id,
        { status: 'PENDING_PRODUCT', date: '2026-12-05', updatedBy: 'Intruder' },
        salesmen.blue
      )
    ).rejects.toThrow(/Cross-branch/i);
  });

  it('enforces branch-isolated Contacts & Supplier directory CRUD', async () => {
    const mpContact = await erpStore.createWarrantyDiaryContact(
      {
        contactName: 'Khalid Al-Mansoor',
        mobileNumber: '+97455001122',
        companyName: 'Al-Mansoor Electronics',
        isSupplier: true,
        notes: 'Primary Samsung warranty supplier',
      },
      salesmen.magic
    );

    const bmContact = await erpStore.createWarrantyDiaryContact(
      {
        contactName: 'Nadia BlueMax',
        mobileNumber: '+97455998877',
        companyName: 'Blue Accessories Supply',
        isSupplier: true,
      },
      salesmen.blue
    );

    expect(erpStore.getWarrantyDiaryContactsForBranch(salesmen.magic).map((c) => c.id)).toEqual([
      mpContact.id,
    ]);
    expect(erpStore.getWarrantyDiaryContactsForBranch(salesmen.blue).map((c) => c.id)).toEqual([
      bmContact.id,
    ]);
    expect(erpStore.getWarrantyDiaryContactsForBranch(salesmen.bloom)).toHaveLength(0);

    // Cross-branch contact access & mutations MUST fail
    expect(() =>
      erpStore.getWarrantyDiaryContactsForBranch(salesmen.magic, 'br-blue-max')
    ).toThrow(/Cross-branch/i);
    await expect(
      erpStore.updateWarrantyDiaryContact(bmContact.id, { contactName: 'Hacked' }, salesmen.magic)
    ).rejects.toThrow(/Cross-branch/i);
    await expect(
      erpStore.deleteWarrantyDiaryContact(bmContact.id, salesmen.magic)
    ).rejects.toThrow(/Cross-branch/i);

    // Same-branch edit & delete succeed
    const edited = await erpStore.updateWarrantyDiaryContact(
      mpContact.id,
      { mobileNumber: '+97455009999' },
      salesmen.magic
    );
    expect(edited.mobileNumber).toBe('+97455009999');
    expect(await erpStore.deleteWarrantyDiaryContact(mpContact.id, salesmen.magic)).toBe(true);
    expect(erpStore.getWarrantyDiaryContactsForBranch(salesmen.magic)).toHaveLength(0);
  });

  it('enforces read-only access for supervisor and blocks driver role', () => {
    expect(erpStore.getWarrantyDiaryPermissionsForUser(supervisor)).toEqual({
      view: true,
      create: false,
      edit: false,
      delete: false,
    });
    expect(erpStore.getWarrantyDiaryPermissionsForUser(driver)).toEqual({
      view: false,
      create: false,
      edit: false,
      delete: false,
    });
  });

  it('enforces strict branch isolation across all 4 branches for view, create, edit, and delete', async () => {
    const mpEntry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        supplierName: 'MP Supplier',
        productName: 'iPhone 15 Back Cover',
        barcode: '8901234567890',
        quantity: 1,
        entryDate: '2026-12-05',
        carriedBy: 'Ahmed Khan',
        notes: 'Magic Phone only',
      },
      salesmen.magic
    );

    const bmEntry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'change_receipt_product',
        supplierName: 'BM Supplier',
        productName: 'USB Cable Type-C',
        barcode: '8901234567812',
        quantity: 2,
        entryDate: '2026-12-04',
        carriedBy: 'Saniya Ali',
        notes: 'Blue Max only',
      },
      salesmen.blue
    );

    expect(erpStore.getWarrantyDiaryEntriesForBranch(salesmen.magic).map((e) => e.id)).toEqual([
      mpEntry.id,
    ]);
    expect(erpStore.getWarrantyDiaryEntriesForBranch(salesmen.blue).map((e) => e.id)).toEqual([
      bmEntry.id,
    ]);
    expect(erpStore.getWarrantyDiaryEntriesForBranch(salesmen.bloom)).toHaveLength(0);
    expect(erpStore.getWarrantyDiaryEntriesForBranch(salesmen.point)).toHaveLength(0);

    expect(() =>
      erpStore.getWarrantyDiaryEntriesForBranch(salesmen.magic, 'br-blue-max')
    ).toThrow(/Cross-branch/i);

    await expect(
      erpStore.createWarrantyDiaryEntry(
        {
          entryType: 'receipt_product',
          productName: 'Cross Branch Attempt',
          quantity: 1,
          entryDate: '2026-12-05',
          carriedBy: 'Someone',
          branchId: 'br-blue-max',
        },
        salesmen.magic
      )
    ).rejects.toThrow(/Cross-branch/i);

    await expect(
      erpStore.updateWarrantyDiaryEntry(bmEntry.id, { quantity: 99 }, salesmen.magic)
    ).rejects.toThrow(/Cross-branch/i);

    await expect(
      erpStore.deleteWarrantyDiaryEntry(bmEntry.id, salesmen.magic)
    ).rejects.toThrow(/Cross-branch/i);
  });

  it('guarantees STRICT ZERO IMPACT on inventory stock, batches, sales, purchases, and cashbook', async () => {
    const snapshotBefore = JSON.stringify({
      mobilePhones: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      stockBatches: erpStore.stockBatches,
      stockAdjustments: erpStore.stockAdjustments,
      sales: erpStore.sales,
      purchases: erpStore.purchases,
      cashbook: erpStore.cashbook,
      dailyCashRecords: erpStore.dailyCashRecords,
    });

    const suggestions = erpStore.searchBranchProductsForWarrantyDiary(salesmen.magic, 'USB');
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].barcode).toBe('8901234567812');

    const e1 = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        supplierName: 'Apple Service QA',
        productName: 'Apple iPhone 15 Pro 256GB',
        barcode: '8901234567890',
        quantity: 3,
        entryDate: '2026-12-05',
        billNumber: 'INV-101',
        carriedBy: 'Customer A',
        notes: 'Warranty inspection',
      },
      salesmen.magic
    );

    const e2 = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'change_receipt_product',
        status: 'PENDING_PRODUCT',
        supplierName: 'Anker QA',
        productName: 'USB Cable Type-C',
        barcode: '8901234567812',
        quantity: 5,
        entryDate: '2026-12-05',
        billNumber: 'INV-102',
        carriedBy: 'Customer B',
        notes: 'Replaced cable',
      },
      salesmen.magic
    );

    const e3 = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'bill_return_received',
        supplierName: 'Casio QA',
        productName: 'Casio G-Shock GA-2100',
        barcode: '8901234567955',
        quantity: 2,
        entryDate: '2026-12-05',
        billNumber: 'RET-200',
        carriedBy: 'Supplier Rep',
        notes: 'Return bill received',
      },
      salesmen.magic
    );

    await erpStore.updateWarrantyDiaryEntry(e1.id, { quantity: 10 }, salesmen.magic);
    await erpStore.updateWarrantyDiaryStatus(
      e1.id,
      { status: 'PENDING_PRODUCT', date: '2026-12-05', updatedBy: 'Ahmed MP' },
      salesmen.magic
    );
    await erpStore.createWarrantyDiaryContact(
      { contactName: 'Supplier One', mobileNumber: '+97450111222', isSupplier: true },
      salesmen.magic
    );
    await erpStore.deleteWarrantyDiaryEntry(e2.id, salesmen.magic);

    const summary = erpStore.getWarrantyDiarySummary(
      erpStore.getWarrantyDiaryEntriesForBranch(salesmen.magic)
    );
    expect(summary).toEqual({
      totalReceipt: 1,
      totalChange: 0,
      totalReturn: 1,
      totalRecords: 2,
      totalReceiptQty: 10,
      totalChangeQty: 0,
      totalReturnQty: 2,
      sendingCount: 0,
      pendingCount: 1,
      productReceivedCount: 0,
      changeReceivedCount: 0,
      returnBillReceivedCount: 1,
    });
    expect(e3.status).toBe('RETURN_BILL_RECEIVED');

    const snapshotAfter = JSON.stringify({
      mobilePhones: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      stockBatches: erpStore.stockBatches,
      stockAdjustments: erpStore.stockAdjustments,
      sales: erpStore.sales,
      purchases: erpStore.purchases,
      cashbook: erpStore.cashbook,
      dailyCashRecords: erpStore.dailyCashRecords,
    });

    expect(snapshotAfter).toBe(snapshotBefore);
  });

  it('generates true 76mm Epson TM-U220 thermal receipts, Zebra 52x25mm labels, and multi-page A4 batch reports (15 records) with strict branch filtering', async () => {
    const labels = makePrintLabels();
    const mpEntries = [];
    for (let i = 1; i <= 15; i += 1) {
      mpEntries.push(
        await erpStore.createWarrantyDiaryEntry(
          {
            entryType: i % 3 === 0 ? 'bill_return_received' : 'receipt_product',
            status: i % 2 === 0 ? 'PENDING_PRODUCT' : 'SENDING_PRODUCT',
            supplierName: `Supplier Qatar ${i}`,
            items: [
              { id: `p${i}_a`, productName: `Manual Product ${i}A`, quantity: 1, barcode: `BC-${i}` },
              { id: `p${i}_b`, productName: `Manual Product ${i}B`, quantity: 2 },
            ],
            entryDate: '2026-12-05',
            billNumber: `BILL-${100 + i}`,
            contactName: `Contact ${i}`,
            contactMobile: `+97455000${String(i).padStart(3, '0')}`,
            carriedBy: `Runner ${i}`,
            notes: `Warranty service note ${i}`,
          },
          salesmen.magic
        )
      );
    }

    // Add a foreign branch entry to verify printer strictly ignores other branches
    const foreignEntry = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        supplierName: 'FOREIGN_BRANCH_SUPPLIER',
        productName: 'FOREIGN_BRANCH_SECRET_ITEM',
        quantity: 1,
        entryDate: '2026-12-05',
        carriedBy: 'Foreign Runner',
      },
      salesmen.blue
    );

    // 1. True 76mm Epson TM-U220 thermal layout (NOT scaled A4) for 2 items
    const epsonSettings = applyWarrantyDiaryPrinterPreset(
      'epson_tm_u220',
      DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS
    );
    const epsonDoc = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        entries: [mpEntries[0], mpEntries[1], foreignEntry],
      },
      { ...epsonSettings, fontSizePt: 10, scalePercent: 110 },
      'ltr',
      labels
    );
    expect(epsonDoc.metrics.isThermal).toBe(true);
    expect(epsonDoc.metrics.widthMm).toBe(76);
    expect(epsonDoc.pageCss).toContain('76mm auto');
    expect(epsonDoc.bodyHtml).toContain('print-receipt-76mm');
    expect(epsonDoc.bodyHtml).toContain('MAGIC PHONE');
    expect(epsonDoc.bodyHtml).toContain('Supplier Qatar 1');
    expect(epsonDoc.bodyHtml).toContain('Manual Product 1A');
    expect(epsonDoc.bodyHtml).toContain('Manual Product 1B');
    expect(epsonDoc.bodyHtml).toContain('Runner 1');
    expect(epsonDoc.bodyHtml).toContain('BILL-101');
    expect(epsonDoc.bodyHtml).not.toContain('FOREIGN_BRANCH_SECRET_ITEM');
    expect(epsonDoc.extraCss).toContain('font-size: 11pt;'); // 10pt * 110%

    // 2. Zebra GC420t 52x25mm thermal label
    const zebraSettings = applyWarrantyDiaryPrinterPreset(
      'zebra_gc420t',
      DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS
    );
    const zebraDoc = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        entries: [mpEntries[0]],
      },
      zebraSettings,
      'ltr',
      labels
    );
    expect(zebraDoc.metrics.isLabel).toBe(true);
    expect(zebraDoc.pageCss).toContain('52mm 25mm');
    expect(zebraDoc.bodyHtml).toContain('wd-label-card');

    // 3. A4 Batch Print with 15 records + repeating thead + clean row breaks
    const a4Settings = applyWarrantyDiaryPrinterPreset(
      'a4_printer',
      DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS
    );
    const a4Doc = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        entries: [...mpEntries, foreignEntry],
      },
      a4Settings,
      'ltr',
      labels
    );
    expect(a4Doc.metrics.isThermal).toBe(false);
    expect(a4Doc.pageCss).toContain('size: A4 portrait');
    expect(a4Doc.extraCss).toContain('display: table-header-group;');
    expect(a4Doc.extraCss).toContain('break-inside: avoid;');
    expect(a4Doc.bodyHtml).toContain('Supplier Qatar 15');
    expect(a4Doc.bodyHtml).toContain('Manual Product 15B');
    expect(a4Doc.bodyHtml).not.toContain('FOREIGN_BRANCH_SUPPLIER');
  });

  it('enforces View-Only default, Auto Full Screen, scoped F5 New Entry + F3 Undo, primary Product Grid (NO top search bar, NO Display Size), Read-Only catalog fields, auto-next-row barcode scan, per-row Save/Lock, and Password-Protected Edit/Undo in UI', () => {
    const viewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/WarrantyDiaryView.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');

    // Auto Full Screen registered for warranty_diary in App.tsx
    expect(appSrc).toContain("'warranty_diary'");
    expect(appSrc).toMatch(/FULLSCREEN_MODULES[\s\S]*?'warranty_diary'/);

    expect(viewSrc).toContain("useState<ActiveSection>('all')");
    expect(viewSrc).toContain("if (e.key === 'F5')");
    expect(viewSrc).toContain("if (e.key === 'F3')");
    expect(viewSrc).toContain('openFreshNewEntryForm()');
    expect(viewSrc).toContain('requestUndo()');
    expect(viewSrc).toContain('pendingTempUndoConfirm');
    expect(viewSrc).toContain('undoWarrantyDiaryLockedItemRow');
    expect(viewSrc).toContain('wd.btnUndoF3');
    expect(viewSrc).toContain('wd.undoConfirmTitle');
    expect(viewSrc).toContain('wd.undoLockedPasswordNotice');

    // Top separate search bar & Display Size completely removed
    expect(viewSrc).not.toContain('catalogQuery');
    expect(viewSrc).not.toContain('handleQuickFillFromCatalog');
    expect(viewSrc).not.toContain('wd.colDisplaySize');
    expect(viewSrc).not.toContain('wd-ram-gb-options');

    // Primary Product Grid + Read-Only catalog fields + Non-clipping fixed dropdown
    expect(viewSrc).toContain('readOnly={Boolean(row.isFromCatalog)}');
    expect(viewSrc).toContain('productNameInputRefs');
    expect(viewSrc).toContain('getBoundingClientRect()');
    expect(viewSrc).toContain('handleBarcodeKeyDown');
    expect(viewSrc).toContain('barcodeInputRefs');
    expect(viewSrc).toContain('focusRowBarcode');
    expect(viewSrc).toContain('wd.colItemCode');
    expect(viewSrc).toContain('wd.colBarcode');
    expect(viewSrc).toContain('wd.colProductName');
    expect(viewSrc).toContain('wd.colDescription');
    expect(viewSrc).toContain('wd.colCompanyName');
    expect(viewSrc).toContain('wd.colQuantity');
    expect(viewSrc).toContain('wd.colPurchaseCost');
    expect(viewSrc).toContain('wd.colTotalCost');
    expect(viewSrc).toContain('wd.colSupplier');
    expect(viewSrc).toContain('wd.colStatus');
    expect(viewSrc).toContain('wd.colSave');
    expect(viewSrc).toContain('wd.btnAddItem');
    expect(viewSrc).toContain('wd.btnEditWithPassword');
    expect(viewSrc).toContain('wd.passwordModalTitle');
    expect(viewSrc).toContain('wd.btnUnlockEdit');
    expect(viewSrc).toContain('wd.btnFullScreen');
    expect(viewSrc).toContain('wd.btnNormalScreen');
    expect(viewSrc).toContain('wd.duplicateItemBlocked');
    expect(viewSrc).toContain('max-h-[230px]');
    expect(viewSrc).toContain('verifyWarrantyDiaryEditPassword');
    expect(viewSrc).toContain('saveWarrantyDiaryItemRow');
    expect(viewSrc).toContain('updateWarrantyDiaryItemStatus');
    expect(viewSrc).not.toContain('window.confirm(');
    expect(viewSrc).not.toContain('window.alert(');
  });

  it('supports Sales-Invoice-style barcode lookup, per-row Save & Lock, independent per-item status, password verification, and edit audit trail with ZERO stock impact', async () => {
    const salesmanWithPwd: EmployeeUser = {
      ...salesmen.magic,
      passwordHash: hashSecretSync('sales-pass-123'),
    };
    erpStore.employees = erpStore.employees.map((e) =>
      e.id === salesmanWithPwd.id ? salesmanWithPwd : e
    );

    const stockBefore = JSON.stringify({
      mobilePhones: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      sales: erpStore.sales,
      purchases: erpStore.purchases,
      cashbook: erpStore.cashbook,
    });

    // 1. Read-only exact barcode lookup returns Item Code, Company Name, and ACTUAL Purchase Cost (NEVER sellingPrice!)
    const match = erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
      salesmanWithPwd,
      '8901234567812',
      'br-magic-phone'
    );
    expect(match).not.toBeNull();
    expect(match?.itemCode).toBe('SKU-USBC-01');
    expect(match?.companyName).toBe('Anker');
    expect(match?.purchaseCost).toBe(10); // Purchase Cost (10), NOT sellingPrice (25)
    expect(match?.amount).toBe(10);
    expect(
      erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
        salesmanWithPwd,
        'NON-EXISTENT-BARCODE',
        'br-magic-phone'
      )
    ).toBeNull();

    // 2. Per-row Save & automatic Lock for 3 items inside ONE Warranty Diary entry
    const row1Save = await erpStore.saveWarrantyDiaryItemRow(
      null,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Al-Noor Mobile',
        carriedBy: 'Ahmed MP',
        item: {
          id: 'it-1',
          itemCode: 'SKU-USBC-01',
          barcode: '8901234567812',
          productName: 'USB Cable Type-C',
          companyName: 'Anker',
          quantity: 2,
          amount: 50,
          supplierName: 'Al-Noor Mobile',
          status: 'SENDING_PRODUCT',
        },
      },
      salesmanWithPwd
    );
    expect(row1Save.savedItem.isLocked).toBe(true);
    expect(row1Save.savedItem.quantity).toBe(2);
    expect(row1Save.savedItem.amount).toBe(50);
    expect(row1Save.savedItem.status).toBe('SENDING_PRODUCT');

    const row2Save = await erpStore.saveWarrantyDiaryItemRow(
      row1Save.entry.id,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Al-Noor Mobile',
        carriedBy: 'Ahmed MP',
        item: {
          id: 'it-2',
          itemCode: 'MAN-02',
          barcode: '999000111',
          productName: 'Manual Screen Guard',
          companyName: 'Spigen',
          quantity: 3,
          amount: 75.5,
          supplierName: 'Doha Accessories',
          status: 'SENDING_PRODUCT',
        },
      },
      salesmanWithPwd
    );

    const row3Save = await erpStore.saveWarrantyDiaryItemRow(
      row1Save.entry.id,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Al-Noor Mobile',
        carriedBy: 'Ahmed MP',
        item: {
          id: 'it-3',
          itemCode: 'MAN-03',
          barcode: '999000222',
          productName: 'Fast Charger 65W',
          companyName: 'Baseus',
          quantity: 1,
          amount: 120,
          supplierName: 'Gulf Tech',
          status: 'PENDING_PRODUCT',
        },
      },
      salesmanWithPwd
    );

    expect(row2Save.entry.id).toBe(row1Save.entry.id);
    expect(row3Save.entry.items).toHaveLength(3);
    expect(row3Save.entry.quantity).toBe(6);
    expect(row3Save.entry.totalAmount).toBe(245.5);
    expect(row3Save.entry.items?.every((it) => it.isLocked === true)).toBe(true);

    // 3. Independent Per-Item Status Update: Item 1 -> PRODUCT_RECEIVED; Item 2 & 3 MUST remain untouched!
    const afterItem1Received = await erpStore.updateWarrantyDiaryItemStatus(
      row1Save.entry.id,
      'it-1',
      {
        status: 'PRODUCT_RECEIVED',
        date: '2026-12-06',
        updatedBy: 'Ahmed MP',
        note: 'Item 1 returned from supplier',
      },
      salesmanWithPwd
    );

    const item1 = afterItem1Received.entry.items?.find((i) => i.id === 'it-1');
    const item2 = afterItem1Received.entry.items?.find((i) => i.id === 'it-2');
    const item3 = afterItem1Received.entry.items?.find((i) => i.id === 'it-3');
    expect(item1?.status).toBe('PRODUCT_RECEIVED');
    expect(item2?.status).toBe('SENDING_PRODUCT');
    expect(item3?.status).toBe('PENDING_PRODUCT');

    const perItemSummary = erpStore.getWarrantyDiarySummary([afterItem1Received.entry]);
    expect(perItemSummary.sendingCount).toBe(1);
    expect(perItemSummary.pendingCount).toBe(1);
    expect(perItemSummary.productReceivedCount).toBe(1);

    // 4. Password Verification + Unlocked Re-Save Re-Locks + Records Who Edited & When
    expect(
      erpStore.verifyWarrantyDiaryEditPassword(salesmanWithPwd, 'wrong-password', 'br-magic-phone')
        .ok
    ).toBe(false);
    expect(
      erpStore.verifyWarrantyDiaryEditPassword(salesmanWithPwd, 'sales-pass-123', 'br-magic-phone')
        .ok
    ).toBe(true);

    const reSaved = await erpStore.saveWarrantyDiaryItemRow(
      row1Save.entry.id,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Al-Noor Mobile',
        carriedBy: 'Ahmed MP',
        wasUnlockedEdit: true,
        item: {
          id: 'it-2',
          itemCode: 'MAN-02',
          barcode: '999000111',
          productName: 'Manual Screen Guard Pro',
          companyName: 'Spigen',
          quantity: 4,
          amount: 95,
          supplierName: 'Doha Accessories',
          status: 'SENDING_PRODUCT',
        },
      },
      salesmanWithPwd
    );

    expect(reSaved.savedItem.isLocked).toBe(true);
    expect(reSaved.savedItem.lastEditedBy).toBe('Ahmed MP');
    expect(reSaved.savedItem.lastEditedAt).toBeTruthy();
    expect(reSaved.entry.lastEditedBy).toBe('Ahmed MP');
    expect(reSaved.entry.editAuditLog?.some((log) => log.action === 'UNLOCKED_EDIT')).toBe(true);
    // Item 1 status STILL untouched after editing Item 2
    expect(reSaved.entry.items?.find((i) => i.id === 'it-1')?.status).toBe('PRODUCT_RECEIVED');

    // 5. Verify STRICT ZERO IMPACT on Stock, Sales, Purchase, Cashbook
    const stockAfter = JSON.stringify({
      mobilePhones: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      sales: erpStore.sales,
      purchases: erpStore.purchases,
      cashbook: erpStore.cashbook,
    });
    expect(stockAfter).toBe(stockBefore);
  });

  it('supports automatic global translations across EN, AR (RTL), NE, HI with NO local language selector', () => {
    const langs: Language[] = ['en', 'ar', 'ne', 'hi'];
    const enKeys = Object.keys(translations.en.warrantyDiary);
    expect(enKeys.length).toBeGreaterThan(150);

    for (const lang of langs) {
      expect(translations[lang].nav.warranty_diary.trim().length).toBeGreaterThan(0);
      for (const key of enKeys) {
        const val = (translations[lang].warrantyDiary as Record<string, string>)[key];
        expect(typeof val).toBe('string');
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }
    expect(translations.ar.dir).toBe('rtl');
    expect(translations.en.warrantyDiary.confirmEditTitle).toBe(
      'Do you want to edit this record?'
    );
    expect(translations.en.warrantyDiary.confirmEditYes).toBe('Yes, Edit');
    expect(translations.en.warrantyDiary.confirmEditNo).toBe('No, Cancel');

    for (const filePath of [
      'src/components/WarrantyDiaryView.tsx',
      'src/components/WarrantyDiaryPrintModal.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), filePath), 'utf8');
      expect(src).toContain('useLanguage()');
      expect(src).not.toContain('setLanguage(');
      expect(src).not.toContain('supportedLanguages');
    }
  });

  it('aligns strict Firestore schema keys, rules, and branch-scoped local sync relay for entries and contacts', () => {
    const sample = {
      id: 'wdr-123456',
      entryNumber: 'WD-MP-2026-001',
      branchId: 'br-magic-phone',
      branchName: 'Magic Phone',
      entryType: 'bill_return_received',
      status: 'RETURN_BILL_RECEIVED',
      supplierName: 'Al-Noor Mobile',
      productName: 'USB Cable',
      barcode: '8901234567812',
      quantity: 1,
      items: [{ id: 'i1', productName: 'USB Cable', quantity: 1, barcode: '8901234567812' }],
      entryDate: '2026-12-05',
      billNumber: 'RET-101',
      contactName: 'Tariq',
      contactMobile: '+97455112233',
      carriedBy: 'Ahmed',
      notes: 'Return received',
      statusHistory: [
        {
          status: 'RETURN_BILL_RECEIVED',
          date: '2026-12-05',
          updatedBy: 'Ahmed MP',
          timestamp: '2026-12-05T10:00:00.000Z',
        },
      ],
      createdBy: 'Ahmed MP',
      createdByRole: 'salesman',
      editedBy: '',
      createdAt: '2026-12-05T10:00:00.000Z',
      updatedAt: '2026-12-05T10:00:00.000Z',
    };

    const prepared = attachSyncMetadata(
      'warranty_diary_entries',
      sample,
      {
        actorUid: 'uid-test',
        actorRole: 'salesman',
        actorUserId: 'u-sales-mp',
        activeBranchId: 'br-magic-phone',
        lockedBranchId: 'br-magic-phone',
        isAdmin: false,
      },
      { isBranchScoped: true }
    );

    expect(prepared.entryNumber).toBe('WD-MP-2026-001');
    expect(prepared.supplierName).toBe('Al-Noor Mobile');

    const contactPrepared = attachSyncMetadata(
      'warranty_diary_contacts',
      {
        id: 'wdc-1',
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        contactName: 'Khalid',
        mobileNumber: '+97455112233',
        companyName: 'Al-Noor Mobile',
        isSupplier: true,
        notes: '',
        createdBy: 'Ahmed MP',
        editedBy: '',
        createdAt: '2026-12-05T10:00:00.000Z',
        updatedAt: '2026-12-05T10:00:00.000Z',
      },
      {
        actorUid: 'uid-test',
        actorRole: 'salesman',
        actorUserId: 'u-sales-mp',
        activeBranchId: 'br-magic-phone',
        lockedBranchId: 'br-magic-phone',
        isAdmin: false,
      },
      { isBranchScoped: true }
    );
    expect(contactPrepared.branchId).toBe('br-magic-phone');
    expect((contactPrepared as any).syncMetadata).toBeUndefined();

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain('match /warranty_diary_entries/{entryId}');
    expect(rulesSrc).toContain('isValidWarrantyDiaryEntry');
    expect(rulesSrc).toContain("'totalAmount'");
    expect(rulesSrc).toContain("'totalCost'");
    expect(rulesSrc).toContain("'isLocked'");
    expect(rulesSrc).toContain("'editAuditLog'");
    expect(rulesSrc).toContain("'lastEditedBy'");
    expect(rulesSrc).toContain("'lastEditedAt'");
    expect(rulesSrc).toContain('match /warranty_diary_contacts/{contactId}');
    expect(rulesSrc).toContain('isValidWarrantyDiaryContact');

    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).toContain("'warranty_diary_entries'");
    expect(serverSrc).toContain("'warranty_diary_contacts'");
  });

  it('generates sequential unique WR-00001/WR-00002/WR-00003 bill numbers across online & offline queues, resolves Purchase History suppliers & Purchase Cost (never sellingPrice), supports multi-supplier selector, records Old vs New edit diffs, and prints with exact ERP Sales Invoice branding & logo', async () => {
    const salesmanWithPwd: EmployeeUser = {
      ...salesmen.magic,
      passwordHash: hashSecretSync('wr-secret-99'),
    };
    erpStore.employees = erpStore.employees.map((e) =>
      e.id === salesmanWithPwd.id ? salesmanWithPwd : e
    );

    // Seed branch-scoped Purchase History for Magic Phone (2 different suppliers & costs for same USB Cable)
    // AND a foreign Blue Max purchase that MUST NEVER leak into Magic Phone!
    erpStore.purchases = [
      {
        id: 'pur-mp-1',
        branchId: 'br-magic-phone',
        invoiceNumber: 'PUR-1001',
        purchaseDate: '2026-11-10',
        partyId: 'sup-1',
        partyName: 'Al-Futtaim Accessories Qatar',
        partyPhone: '+97455110011',
        items: [
          {
            id: 'li-1',
            itemId: 'acc-1',
            itemType: 'accessory',
            name: 'USB Cable Type-C',
            sku: 'SKU-USBC-01',
            barcode: '8901234567812',
            brand: 'Anker',
            quantity: 50,
            unitPrice: 9.5,
            total: 475,
          },
        ],
        subtotal: 475,
        discount: 0,
        tax: 0,
        total: 475,
        paidAmount: 475,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-11-10T10:00:00.000Z',
      } as any,
      {
        id: 'pur-mp-2',
        branchId: 'br-magic-phone',
        invoiceNumber: 'PUR-1055',
        purchaseDate: '2026-12-01',
        partyId: 'sup-2',
        partyName: 'Doha Tech Distributors',
        partyPhone: '+97455220022',
        items: [
          {
            id: 'li-2',
            itemId: 'acc-1',
            itemType: 'accessory',
            name: 'USB Cable Type-C',
            sku: 'SKU-USBC-01',
            barcode: '8901234567812',
            brand: 'Anker',
            quantity: 30,
            unitPrice: 11.25,
            total: 337.5,
          },
          {
            id: 'li-3',
            itemId: 'pur-only-99',
            itemType: 'accessory',
            name: 'MagSafe Fast Dock 3-in-1',
            sku: 'SKU-DOCK-31',
            barcode: '8909998887776',
            brand: 'Belkin',
            quantity: 10,
            unitPrice: 85,
            total: 850,
          },
        ],
        subtotal: 1187.5,
        discount: 0,
        tax: 0,
        total: 1187.5,
        paidAmount: 1187.5,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-12-01T10:00:00.000Z',
      } as any,
      {
        id: 'pur-bm-foreign',
        branchId: 'br-blue-max',
        invoiceNumber: 'PUR-BM-999',
        purchaseDate: '2026-12-04',
        partyId: 'sup-foreign',
        partyName: 'FOREIGN_BLUE_MAX_SUPPLIER',
        partyPhone: '+97455999999',
        items: [
          {
            id: 'li-bm-1',
            itemId: 'acc-1',
            itemType: 'accessory',
            name: 'USB Cable Type-C',
            sku: 'SKU-USBC-01',
            barcode: '8901234567812',
            brand: 'Anker',
            quantity: 20,
            unitPrice: 5.0,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        paidAmount: 100,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-12-04T10:00:00.000Z',
      } as any,
    ];

    const purchasesBefore = JSON.stringify(erpStore.purchases);

    // 1. Sequential unique WR-00001, WR-00002, and Offline Queue collision check -> WR-00004
    expect(erpStore.generateNextWarrantyDiaryEntryNumber('br-magic-phone')).toBe('WR-00001');
    const first = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        entryDate: '2026-12-06',
        supplierName: 'Doha Tech Distributors',
        carriedBy: 'Ahmed MP',
        items: [
          {
            id: 'w-item-1',
            itemCode: 'SKU-USBC-01',
            barcode: '8901234567812',
            productName: 'USB Cable Type-C',
            companyName: 'Anker',
            quantity: 4,
            purchaseCost: 11.25,
            supplierName: 'Doha Tech Distributors',
            status: 'SENDING_PRODUCT',
          },
        ],
      },
      salesmanWithPwd
    );
    expect(first.entryNumber).toBe('WR-00001');
    expect(first.billNumber).toBe('WR-00001');
    expect(first.totalCost).toBe(45); // 4 * 11.25
    expect(first.items?.[0].purchaseCost).toBe(11.25);
    expect(first.items?.[0].totalCost).toBe(45);

    const second = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        entryDate: '2026-12-06',
        supplierName: 'Al-Futtaim Accessories Qatar',
        carriedBy: 'Ahmed MP',
        items: [
          {
            id: 'w-item-2',
            productName: 'MagSafe Fast Dock 3-in-1',
            quantity: 2,
            purchaseCost: 85,
            supplierName: 'Doha Tech Distributors',
            status: 'SENDING_PRODUCT',
          },
        ],
      },
      salesmanWithPwd
    );
    expect(second.entryNumber).toBe('WR-00002');
    expect(second.totalCost).toBe(170);

    // Simulate an unsynced offline operation reserving WR-00003
    erpStore.offlineOperations.push({
      id: 'op-offline-wr3',
      collection: 'warranty_diary_entries',
      docId: 'wdr-offline-3',
      actionType: 'upsert',
      branchId: 'br-magic-phone',
      payload: { branchId: 'br-magic-phone', entryNumber: 'WR-00003', billNumber: 'WR-00003' },
      timestamp: '2026-12-06T12:00:00.000Z',
    } as any);
    expect(erpStore.generateNextWarrantyDiaryEntryNumber('br-magic-phone')).toBe('WR-00004');

    // 2. Barcode lookup with 2+ distinct suppliers NEVER auto-guesses a wrong supplier; returns all branch matches (zero foreign leak)
    const barcodeLookup = erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
      salesmanWithPwd,
      '8901234567812',
      'br-magic-phone'
    );
    expect(barcodeLookup).not.toBeNull();
    expect(barcodeLookup?.hasMultipleSuppliers).toBe(true);
    expect(barcodeLookup?.supplierName).toBe(''); // Never auto-selects a potentially wrong supplier!
    expect(barcodeLookup?.distinctSuppliers).toEqual([
      'Doha Tech Distributors',
      'Al-Futtaim Accessories Qatar',
    ]);
    expect(barcodeLookup?.purchaseCost).toBe(11.25); // Actual Purchase Cost (NOT sellingPrice 25!)
    expect(barcodeLookup?.purchaseMatches?.length).toBe(2);
    expect(barcodeLookup?.purchaseMatches?.map((m) => m.supplierName)).toEqual([
      'Doha Tech Distributors',
      'Al-Futtaim Accessories Qatar',
    ]);
    expect(
      barcodeLookup?.purchaseMatches?.some((m) => m.supplierName === 'FOREIGN_BLUE_MAX_SUPPLIER')
    ).toBe(false);

    // 3. Product Name Search works directly for Stock Master AND Purchase-only products (1 unambiguous supplier auto-fills!)
    const nameMatches = erpStore.searchBranchProductsForWarrantyDiary(
      salesmanWithPwd,
      'MagSafe Fast Dock',
      'br-magic-phone'
    );
    expect(nameMatches.length).toBeGreaterThan(0);
    expect(nameMatches[0].name).toBe('MagSafe Fast Dock 3-in-1');
    expect(nameMatches[0].itemCode).toBe('SKU-DOCK-31');
    expect(nameMatches[0].barcode).toBe('8909998887776');
    expect(nameMatches[0].purchaseCost).toBe(85);
    expect(nameMatches[0].hasMultipleSuppliers).toBe(false);
    expect(nameMatches[0].supplierName).toBe('Doha Tech Distributors');

    // 4. Unlocked Edit records Old vs New (previousValue / newValue) + Editor Name + Timestamp
    const editedRow = await erpStore.saveWarrantyDiaryItemRow(
      first.id,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Doha Tech Distributors',
        carriedBy: 'Ahmed MP',
        wasUnlockedEdit: true,
        item: {
          id: 'w-item-1',
          itemCode: 'SKU-USBC-01',
          barcode: '8901234567812',
          productName: 'USB Cable Type-C',
          companyName: 'Anker',
          quantity: 6,
          purchaseCost: 9.5,
          supplierName: 'Al-Futtaim Accessories Qatar',
          status: 'SENDING_PRODUCT',
        },
      },
      salesmanWithPwd
    );
    expect(editedRow.savedItem.totalCost).toBe(57); // 6 * 9.5
    const unlockAudit = editedRow.entry.editAuditLog?.find((l) => l.action === 'UNLOCKED_EDIT');
    expect(unlockAudit).toBeTruthy();
    expect(unlockAudit?.editedBy).toBe('Ahmed MP');
    expect(unlockAudit?.previousValue).toContain('Qty: 4');
    expect(unlockAudit?.previousValue).toContain('Cost: 11.25');
    expect(unlockAudit?.newValue).toContain('Qty: 6');
    expect(unlockAudit?.newValue).toContain('Cost: 9.50');

    // 5. Exact ERP Sales Invoice Print Branding, Existing Shop Logo, Classic Maroon #781239, Purchase Cost & Total Cost
    const labels = makePrintLabels();
    labels.purchaseCost = translations.en.warrantyDiary.colPurchaseCost;
    labels.totalCost = translations.en.warrantyDiary.colTotalCost;

    const singleA4Doc = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        branchTitle: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        shopNameAr: 'ماجيك فون للتجارة',
        shopLogoUrl: 'data:image/png;base64,TEST_EXISTING_SHOP_LOGO',
        branchAddress: 'Al Wakrah Main Road, Doha, Qatar',
        branchPhone: '+97450001122',
        branchCrNumber: 'CR-998877',
        branchVatNumber: 'VAT-112233',
        footerTermsEn: 'Goods warranty handled per original supplier terms.',
        entries: [editedRow.entry],
        printedAtLabel: '2026-12-06 14:30',
      },
      applyWarrantyDiaryPrinterPreset('a4_printer', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(singleA4Doc.bodyHtml).toContain('data:image/png;base64,TEST_EXISTING_SHOP_LOGO');
    expect(singleA4Doc.bodyHtml).toContain('MAGIC PHONE TRADING W.L.L');
    expect(singleA4Doc.bodyHtml).toContain('ماجيك فون للتجارة');
    expect(singleA4Doc.bodyHtml).toContain('CR: CR-998877');
    expect(singleA4Doc.bodyHtml).toContain('VAT: VAT-112233');
    expect(singleA4Doc.bodyHtml).toContain('WR-00001');
    expect(singleA4Doc.bodyHtml).toContain('Purchase Cost');
    expect(singleA4Doc.bodyHtml).toContain('Total Cost');
    expect(singleA4Doc.bodyHtml).toContain('9.50');
    expect(singleA4Doc.bodyHtml).toContain('57.00');
    expect(singleA4Doc.bodyHtml).toContain('Power by Billing App');
    expect(singleA4Doc.bodyHtml).toContain('Create by Jahangir');
    expect(singleA4Doc.extraCss).toContain('#781239');

    // Thermal 76mm Epson TM-U220 also reuses existing Shop Logo & Sales Invoice header/footer
    const thermalDoc = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        shopNameAr: 'ماجيك فون للتجارة',
        shopLogoUrl: 'data:image/png;base64,TEST_EXISTING_SHOP_LOGO',
        branchPhone: '+97450001122',
        branchCrNumber: 'CR-998877',
        entries: [editedRow.entry],
      },
      applyWarrantyDiaryPrinterPreset('epson_tm_u220', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(thermalDoc.bodyHtml).toContain('data:image/png;base64,TEST_EXISTING_SHOP_LOGO');
    expect(thermalDoc.bodyHtml).toContain('MAGIC PHONE TRADING W.L.L');
    expect(thermalDoc.bodyHtml).toContain('ماجيك فون للتجارة');
    expect(thermalDoc.bodyHtml).toContain('شكراً لزيارتكم');
    expect(thermalDoc.bodyHtml).toContain('Power by Billing App');
    expect(thermalDoc.bodyHtml).toContain('9.50');
    expect(thermalDoc.bodyHtml).toContain('57.00');

    // 6. Verify Purchase History remained 100% READ-ONLY (Zero Purchase / Accounting impact)
    expect(JSON.stringify(erpStore.purchases)).toBe(purchasesBefore);
  });

  it('combines RAM & Storage GB inside Product Description, omits Display Size from print outputs, handles Multiple Suppliers safely, and supports Password-Protected Locked Undo (F3) with ZERO Stock/Purchase mutation', async () => {
    const salesman = makeEmployee('u-spec-sales', 'Tariq MP', 'salesman', 'br-magic-phone');
    const otherBranchSalesman = makeEmployee('u-spec-bm', 'Saeed BM', 'salesman', 'br-blue-max');

    // Seed branch MobileDevice with storageRam ("12GB/512GB") and base description ("Titanium Gray 5G")
    erpStore.mobilePhones.push({
      id: 'mob-s24u-1',
      branchId: 'br-magic-phone',
      itemCode: 'MOB-S24U',
      brand: 'Samsung',
      model: 'Galaxy S24 Ultra 12GB/512GB',
      barcode: '8806095300011',
      imei: '351234567890123',
      storageRam: '12GB/512GB',
      ram: '12',
      storage: '512',
      description: 'Titanium Gray 5G',
      costPrice: 3450,
      sellingPrice: 4199,
      status: 'IN_STOCK',
    } as any);

    // Seed branch WatchItem with RAM ("2GB") and Storage ("32GB")
    erpStore.watches.push({
      id: 'watch-gw7-1',
      branchId: 'br-magic-phone',
      itemCode: 'WAT-GW7',
      brand: 'Samsung',
      model: 'Galaxy Watch 7',
      barcode: '8806095999001',
      ram: '2GB',
      storage: '32GB',
      description: 'Bluetooth Aluminum',
      costPrice: 780,
      sellingPrice: 1099,
      stock: 3,
    } as any);

    // Seed TWO branch Purchase records for Galaxy S24 Ultra from TWO different suppliers
    erpStore.purchases.push(
      {
        id: 'pur-s24-1',
        branchId: 'br-magic-phone',
        invoiceNumber: 'PUR-S24-01',
        purchaseDate: '2026-11-15',
        partyId: 'sup-gulf-mob',
        partyName: 'Gulf Mobile Wholesale',
        partyPhone: '+97455001111',
        items: [
          {
            id: 'li-s24-1',
            itemId: 'mob-s24u-1',
            itemType: 'mobile',
            sku: 'MOB-S24U',
            barcode: '8806095300011',
            name: 'Galaxy S24 Ultra 12GB/512GB',
            brand: 'Samsung',
            ram: '12GB',
            storage: '512GB',
            quantity: 2,
            unitPrice: 3450,
            total: 6900,
          },
        ],
        subtotal: 6900,
        discount: 0,
        tax: 0,
        total: 6900,
        paidAmount: 6900,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-11-15T10:00:00.000Z',
      } as any,
      {
        id: 'pur-s24-2',
        branchId: 'br-magic-phone',
        invoiceNumber: 'PUR-S24-02',
        purchaseDate: '2026-12-03',
        partyId: 'sup-qatar-smart',
        partyName: 'Qatar Smart Trading',
        partyPhone: '+97455002222',
        items: [
          {
            id: 'li-s24-2',
            itemId: 'mob-s24u-1',
            itemType: 'mobile',
            sku: 'MOB-S24U',
            barcode: '8806095300011',
            name: 'Galaxy S24 Ultra 12GB/512GB',
            brand: 'Samsung',
            ram: '12GB',
            storage: '512GB',
            quantity: 1,
            unitPrice: 3400,
            total: 3400,
          },
        ],
        subtotal: 3400,
        discount: 0,
        tax: 0,
        total: 3400,
        paidAmount: 3400,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-12-03T10:00:00.000Z',
      } as any,
      // Single-supplier purchase for Galaxy Watch 7
      {
        id: 'pur-gw7-1',
        branchId: 'br-magic-phone',
        invoiceNumber: 'PUR-GW7-01',
        purchaseDate: '2026-12-02',
        partyId: 'sup-doha-wear',
        partyName: 'Doha Wearables LLC',
        partyPhone: '+97455003333',
        items: [
          {
            id: 'li-gw7-1',
            itemId: 'watch-gw7-1',
            itemType: 'watch',
            sku: 'WAT-GW7',
            barcode: '8806095999001',
            name: 'Galaxy Watch 7',
            brand: 'Samsung',
            quantity: 3,
            unitPrice: 780,
            total: 2340,
          },
        ],
        subtotal: 2340,
        discount: 0,
        tax: 0,
        total: 2340,
        paidAmount: 2340,
        balance: 0,
        paymentMode: 'cash',
        createdAt: '2026-12-02T10:00:00.000Z',
      } as any
    );

    const purchasesSnapshot = JSON.stringify(erpStore.purchases);
    const mobilesSnapshot = JSON.stringify(erpStore.mobilePhones);
    const watchesSnapshot = JSON.stringify(erpStore.watches);

    // 1. Verify RAM & Storage GB combined inside Product Description + safe Multi-Supplier behavior for S24 Ultra
    const s24Lookup = erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
      salesman,
      '8806095300011',
      'br-magic-phone'
    );
    expect(s24Lookup).not.toBeNull();
    expect(s24Lookup?.ramGb).toBe('12GB');
    expect(s24Lookup?.storageGb).toBe('512GB');
    expect(s24Lookup?.description).toContain('12GB / 512GB');
    expect(s24Lookup?.description).toContain('Titanium Gray 5G');
    expect(s24Lookup?.hasMultipleSuppliers).toBe(true);
    expect(s24Lookup?.supplierName).toBe(''); // Never auto-selects when 2 suppliers exist
    expect(s24Lookup?.distinctSuppliers).toEqual(['Qatar Smart Trading', 'Gulf Mobile Wholesale']);

    // 2. Verify RAM & Storage GB combined inside Description + automatic Supplier fill for single-supplier Watch
    const watchLookup = erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
      salesman,
      '8806095999001',
      'br-magic-phone'
    );
    expect(watchLookup).not.toBeNull();
    expect(watchLookup?.ramGb).toBe('2GB');
    expect(watchLookup?.storageGb).toBe('32GB');
    expect(watchLookup?.description).toContain('2GB / 32GB');
    expect(watchLookup?.hasMultipleSuppliers).toBe(false);
    expect(watchLookup?.supplierName).toBe('Doha Wearables LLC');

    // 3. Inline Product Name Search matches by Name, RAM ("12GB"), and Storage ("512GB")
    const searchByRam = erpStore.searchBranchProductsForWarrantyDiary(salesman, '12GB', 'br-magic-phone');
    expect(searchByRam.some((m) => m.itemCode === 'MOB-S24U')).toBe(true);
    const searchByStorage = erpStore.searchBranchProductsForWarrantyDiary(salesman, '512GB', 'br-magic-phone');
    expect(searchByStorage.some((m) => m.itemCode === 'MOB-S24U')).toBe(true);

    // 4. Save SAME product in TWO separate records with TWO DIFFERENT Suppliers (1 from catalog Read-Only, 1 manual)
    const recA = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'SENDING_PRODUCT',
        entryDate: '2026-12-06',
        supplierName: 'Gulf Mobile Wholesale',
        carriedBy: 'Tariq MP',
        items: [
          {
            id: 'spec-item-a',
            itemCode: 'MOB-S24U',
            barcode: '8806095300011',
            productName: 'Galaxy S24 Ultra',
            description: s24Lookup?.description || '12GB / 512GB — Titanium Gray 5G',
            companyName: 'Samsung',
            ramGb: '12',
            storageGb: '512',
            isFromCatalog: true,
            quantity: 1,
            purchaseCost: 3450,
            supplierName: 'Gulf Mobile Wholesale',
            status: 'SENDING_PRODUCT',
          },
        ],
      },
      salesman
    );
    expect(recA.items?.[0].ramGb).toBe('12GB');
    expect(recA.items?.[0].storageGb).toBe('512GB');
    expect(recA.items?.[0].isFromCatalog).toBe(true);
    expect(recA.items?.[0].description).toContain('12GB / 512GB');
    expect(recA.items?.[0].supplierName).toBe('Gulf Mobile Wholesale');

    const recB = await erpStore.createWarrantyDiaryEntry(
      {
        entryType: 'receipt_product',
        status: 'PENDING_PRODUCT',
        entryDate: '2026-12-06',
        supplierName: 'Manual Walk-In Supplier Doha',
        carriedBy: 'Tariq MP',
        items: [
          {
            id: 'spec-item-b',
            itemCode: 'MOB-S24U',
            barcode: '8806095300011',
            productName: 'Galaxy S24 Ultra',
            description: 'Manual supplier warranty unit',
            companyName: 'Samsung',
            ramGb: '8 gb',
            storageGb: '256 gb',
            quantity: 1,
            purchaseCost: 3400,
            supplierName: 'Manual Walk-In Supplier Doha',
            status: 'PENDING_PRODUCT',
          },
        ],
      },
      salesman
    );
    expect(recB.items?.[0].ramGb).toBe('8GB');
    expect(recB.items?.[0].storageGb).toBe('256GB');
    expect(recB.items?.[0].description).toContain('8GB / 256GB');
    expect(recB.items?.[0].supplierName).toBe('Manual Walk-In Supplier Doha');

    // Capture previous item snapshot before unlocked edit, then edit, then test Password-Protected Undo (F3)
    const prevSnapshotB = { ...(recB.items![0]) };

    const updatedB = await erpStore.saveWarrantyDiaryItemRow(
      recB.id,
      {
        branchId: 'br-magic-phone',
        entryType: 'receipt_product',
        entryDate: '2026-12-06',
        supplierName: 'Qatar Smart Trading',
        carriedBy: 'Tariq MP',
        wasUnlockedEdit: true,
        item: {
          id: 'spec-item-b',
          itemCode: 'MOB-S24U',
          barcode: '8806095300011',
          productName: 'Galaxy S24 Ultra',
          description: '16GB / 1TB — Updated description',
          companyName: 'Samsung',
          ramGb: '16GB',
          storageGb: '1TB',
          quantity: 2,
          purchaseCost: 3400,
          supplierName: 'Qatar Smart Trading',
          status: 'PENDING_PRODUCT',
        },
      },
      salesman
    );
    expect(updatedB.savedItem.ramGb).toBe('16GB');
    expect(updatedB.savedItem.storageGb).toBe('1TB');
    expect(updatedB.savedItem.quantity).toBe(2);
    const specAudit = updatedB.entry.editAuditLog?.find((l) => l.action === 'UNLOCKED_EDIT');
    expect(specAudit?.previousValue).toContain('8GB / 256GB');
    expect(specAudit?.newValue).toContain('16GB / 1TB');

    // Cross-branch Locked Undo MUST be blocked
    await expect(
      erpStore.undoWarrantyDiaryLockedItemRow(
        recB.id,
        'spec-item-b',
        prevSnapshotB,
        otherBranchSalesman,
        'Saeed BM'
      )
    ).rejects.toThrow(/Cross-branch/i);

    // 5. Verify Print Outputs (A4 Single, A4 Multi-Entry, Epson 76mm Thermal, Zebra 52x25mm Label)
    //    show combined RAM & Storage GB inside Description, Supplier Name, and NEVER render Display Size column!
    const labels = makePrintLabels();
    labels.description = translations.en.warrantyDiary.colDescription;
    labels.purchaseCost = translations.en.warrantyDiary.colPurchaseCost;
    labels.totalCost = translations.en.warrantyDiary.colTotalCost;

    const a4Single = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        entries: [recA],
      },
      applyWarrantyDiaryPrinterPreset('a4_printer', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(a4Single.bodyHtml).not.toContain('Display Size');
    expect(a4Single.bodyHtml).not.toContain('RAM (GB)');
    expect(a4Single.bodyHtml).toContain('12GB / 512GB');
    expect(a4Single.bodyHtml).toContain('Titanium Gray 5G');
    expect(a4Single.bodyHtml).toContain('Gulf Mobile Wholesale');

    const a4Batch = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        entries: [recA, updatedB.entry],
      },
      applyWarrantyDiaryPrinterPreset('a4_printer', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(a4Batch.bodyHtml).not.toContain('Display Size');
    expect(a4Batch.bodyHtml).toContain('Gulf Mobile Wholesale');
    expect(a4Batch.bodyHtml).toContain('Qatar Smart Trading');
    expect(a4Batch.bodyHtml).toContain('12GB / 512GB');
    expect(a4Batch.bodyHtml).toContain('16GB / 1TB');

    const thermal = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        entries: [recA],
      },
      applyWarrantyDiaryPrinterPreset('epson_tm_u220', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(thermal.bodyHtml).not.toContain('Display:');
    expect(thermal.bodyHtml).toContain('12GB / 512GB');
    expect(thermal.bodyHtml).toContain('Gulf Mobile Wholesale');

    const zebra = buildWarrantyDiaryPrintDocument(
      {
        branchId: 'br-magic-phone',
        branchName: 'Magic Phone',
        shopNameEn: 'MAGIC PHONE TRADING W.L.L',
        entries: [recA],
      },
      applyWarrantyDiaryPrinterPreset('zebra_gc420t', DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS),
      'ltr',
      labels
    );
    expect(zebra.bodyHtml).toContain('12GB / 512GB');
    expect(zebra.bodyHtml).toContain('Gulf Mobile Wholesale');

    // 6. Test Password-Protected Locked Undo (F3) reverting edited item back to previous snapshot + UNDO_REVERT audit log
    const undoEdited = await erpStore.undoWarrantyDiaryLockedItemRow(
      recB.id,
      'spec-item-b',
      prevSnapshotB,
      salesman,
      'Tariq MP'
    );
    expect(undoEdited.deletedEntry).toBe(false);
    expect(undoEdited.entry?.items?.[0].quantity).toBe(1);
    expect(undoEdited.entry?.items?.[0].supplierName).toBe('Manual Walk-In Supplier Doha');
    expect(undoEdited.entry?.items?.[0].isLocked).toBe(true);
    expect(undoEdited.entry?.editAuditLog?.some((l) => l.action === 'UNDO_REVERT')).toBe(true);

    // 7. Test Locked Undo on a newly-saved single-item entry (previousItemSnapshot = null -> removes item & deletes entry)
    const undoCreated = await erpStore.undoWarrantyDiaryLockedItemRow(
      recB.id,
      'spec-item-b',
      null,
      salesman,
      'Tariq MP'
    );
    expect(undoCreated.deletedEntry).toBe(true);
    expect(undoCreated.entry).toBeNull();
    expect(erpStore.warrantyDiaryEntries.some((e) => e.id === recB.id)).toBe(false);

    // 8. Verify all 4 translation locales include all new Warranty Diary F3 Undo & Display labels
    (['en', 'ar', 'ne', 'hi'] as const).forEach((lang) => {
      const wdTr = translations[lang].warrantyDiary;
      expect(wdTr.colDescription.trim().length).toBeGreaterThan(0);
      expect(wdTr.selectSupplierRequiredHint.trim().length).toBeGreaterThan(0);
      expect(wdTr.multipleSuppliersSelectOption.trim().length).toBeGreaterThan(0);
      expect(wdTr.btnNormalScreen.trim().length).toBeGreaterThan(0);
      expect(wdTr.btnUndoF3.trim().length).toBeGreaterThan(0);
      expect(wdTr.undoConfirmTitle.trim().length).toBeGreaterThan(0);
      expect(wdTr.undoConfirmMessage.trim().length).toBeGreaterThan(0);
      expect(wdTr.btnConfirmUndo.trim().length).toBeGreaterThan(0);
      expect(wdTr.undoLockedPasswordNotice.trim().length).toBeGreaterThan(0);
      expect(wdTr.toastUndoSuccess.trim().length).toBeGreaterThan(0);
      expect(wdTr.toastNothingToUndo.trim().length).toBeGreaterThan(0);
      expect(wdTr.badgeCatalogReadOnly.trim().length).toBeGreaterThan(0);
    });

    // 9. Verify ZERO mutation to Purchases, Mobiles, or Watches (100% diary-only!)
    expect(JSON.stringify(erpStore.purchases)).toBe(purchasesSnapshot);
    expect(JSON.stringify(erpStore.mobilePhones)).toBe(mobilesSnapshot);
    expect(JSON.stringify(erpStore.watches)).toBe(watchesSnapshot);
  });
});

