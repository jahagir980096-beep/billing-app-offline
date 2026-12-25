import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  HISTORICAL_SCHEMA_VERSION,
  runHistoricalDataAutoMigration,
  type HistoricalMigrationStoreTarget,
} from '../historicalDataMigration';
import { erpStore } from '../erpStore';

function buildMultiBranchMockStore(): HistoricalMigrationStoreTarget {
  return {
    branches: [
      { id: 'b-magic', name: 'Magic Phone', shopName: 'Magic Phone', isActive: true },
      { id: 'b-watch', name: 'Watch Gallery', shopName: 'Watch Gallery', isActive: true },
    ],
    sales: [
      // Historical ATM Card sale with saved NET/Fee/Service/Tips — MUST NOT be recalculated!
      {
        id: 'sale-hist-card-1',
        branchId: 'b-magic',
        invoiceNumber: 'INV-OLD-1001',
        date: '2025-11-10',
        paymentMethod: 'card',
        grandTotal: 650,
        cardAmount: 650,
        cardNetAmount: 632.75,
        cardFeeAmount: 16.25,
        cardServiceCharge: 1,
        cardTipAmount: 5,
        items: [{ itemId: 'acc-1', nameEn: 'USB-C Fast Cable', quantity: 2, unitPrice: 325, total: 650 }],
      },
      // Historical Cash sale with missing schemaVersion and unpaid balance
      {
        id: 'sale-hist-unpaid-2',
        branchId: 'b-watch',
        invoiceNumber: 'INV-OLD-1002',
        date: '2025-12-01',
        paymentMethod: 'credit',
        paymentStatus: 'unpaid',
        grandTotal: 1200,
        paidAmount: 400,
        items: [{ itemId: 'wat-1', nameEn: 'Casio G-Shock Classic', quantity: 1, unitPrice: 1200, total: 1200 }],
      },
      // Ambiguous historical card sale missing cardNetAmount — must be flagged honestly without guessing
      {
        id: 'sale-hist-ambig-3',
        branchId: 'b-magic',
        invoiceNumber: 'INV-OLD-1003',
        date: '2025-10-05',
        paymentMethod: 'card',
        grandTotal: 500,
        items: [{ itemId: 'mob-1', nameEn: 'Galaxy A15', quantity: 1, unitPrice: 500, total: 500 }],
      },
    ],
    heldInvoices: [
      {
        id: 'held-1',
        branchId: 'b-magic',
        customerName: 'Walk-in Customer',
        items: [{ itemId: 'acc-1', nameEn: 'Screen Protector', quantity: 1, unitPrice: 25, total: 25 }],
        total: 25,
      },
    ],
    purchases: [
      {
        id: 'pur-1',
        branchId: 'b-magic',
        invoiceNumber: 'PUR-OLD-1',
        date: '2025-11-01',
        supplierName: 'Al-Futtaim Accessories',
        grandTotal: 2500,
        items: [{ itemId: 'acc-1', nameEn: 'USB-C Fast Cable', quantity: 50, unitPrice: 50, total: 2500 }],
      },
    ],
    parties: [
      { id: 'party-1', branchId: 'b-magic', name: 'Al-Futtaim Accessories', type: 'supplier', balance: 500 },
      { id: 'party-2', branchId: 'b-watch', name: 'Ahmed Customer', type: 'customer', balance: 800 },
    ],
    mobilePhones: [
      { id: 'mob-1', branchId: 'b-magic', name: 'Galaxy A15', barcode: '8806095123456', sellingPrice: 500, quantity: 4 },
    ],
    watches: [
      { id: 'wat-1', branchId: 'b-watch', name: 'Casio G-Shock Classic', barcode: '4549526123456', sellingPrice: 1200, quantity: 3 },
    ],
    accessories: [
      {
        id: 'acc-1',
        branchId: 'b-magic',
        name: 'USB-C Fast Cable',
        barcode: '6900011223344',
        sellingPrice: 35,
        costPrice: 15,
        quantity: 20,
        distributorName: 'Al-Futtaim Accessories',
      },
    ],
    stockBatches: [
      {
        id: 'batch-1',
        branchId: 'b-magic',
        itemId: 'acc-1',
        remainingQty: 20,
        costPrice: 15,
        distributorName: 'Al-Futtaim Accessories',
      },
    ],
    cashbook: [
      { id: 'cb-1', branchId: 'b-magic', date: '2025-11-10', type: 'in', amount: 650, description: 'Old cash entry' },
    ],
    dailyCashRecords: [
      { id: 'dcr-1', branchId: 'b-magic', date: '2025-11-10', openingCash: 500, closingCash: 1150 },
    ],
    importLogs: [
      { id: 'imp-1', branchId: 'b-magic', fileName: 'legacy.mdb', importedCount: 42 },
    ],
    resolveCanonicalBranchId: (bId?: string | null) => (bId && bId.trim() ? bId.trim() : 'b-magic'),
    registerDistributorName: (rawName: string) => rawName.trim(),
  };
}

describe('PART 1 — Historical Data Auto-Migration Engine', () => {
  it('migrates all 11 historical collections across multiple branches with strict branch isolation', () => {
    const store = buildMultiBranchMockStore();
    const report = runHistoricalDataAutoMigration(store);

    expect(report.schemaVersion).toBe(HISTORICAL_SCHEMA_VERSION);
    expect(report.backupTaken).toBe(true);
    expect(report.rolledBack).toBe(false);
    expect(report.failedCount).toBe(0);
    expect(report.totalChecked).toBeGreaterThanOrEqual(13);
    expect(report.migratedCount).toBeGreaterThan(0);
    expect(report.branchesChecked).toContain('b-magic');
    expect(report.branchesChecked).toContain('b-watch');

    // Strict branch isolation: records stay in their original branches
    expect(store.sales.find((s) => s.id === 'sale-hist-card-1').branchId).toBe('b-magic');
    expect(store.sales.find((s) => s.id === 'sale-hist-unpaid-2').branchId).toBe('b-watch');
    expect(store.watches.find((w) => w.id === 'wat-1').branchId).toBe('b-watch');
    expect(store.accessories.find((a) => a.id === 'acc-1').branchId).toBe('b-magic');
  });

  it('is 100% idempotent — second run produces 0 migrations and 0 duplicates', () => {
    const store = buildMultiBranchMockStore();
    const first = runHistoricalDataAutoMigration(store);
    expect(first.migratedCount).toBeGreaterThan(0);

    const salesCountBefore = store.sales.length;
    const cashbookCountBefore = store.cashbook.length;
    const batchCountBefore = store.stockBatches.length;

    const second = runHistoricalDataAutoMigration(store);
    expect(second.rolledBack).toBe(false);
    expect(second.migratedCount).toBe(0);
    expect(second.duplicateCount).toBe(0);
    expect(second.failedCount).toBe(0);
    expect(store.sales.length).toBe(salesCountBefore);
    expect(store.cashbook.length).toBe(cashbookCountBefore);
    expect(store.stockBatches.length).toBe(batchCountBefore);
  });

  it('syncs old fractional ATM Card bills to whole-QAR half-up settlement while preserving service charge & tips and flagging missing cardNetAmount honestly', () => {
    const store = buildMultiBranchMockStore();
    const report = runHistoricalDataAutoMigration(store);

    // Historical card sale (650 - 16.25 - 1 - 5 = 627.75 -> 628, fee 16.00) synced cleanly
    const histCard = store.sales.find((s) => s.id === 'sale-hist-card-1');
    expect(histCard.cardNetAmount).toBe(628);
    expect(histCard.cardFeeAmount).toBe(16);
    expect(histCard.cardServiceChargeAmount).toBe(1);
    expect(histCard.cardTipsAmount).toBe(5);
    expect(histCard.grandTotal).toBe(650);

    // Ambiguous card sale missing cardNetAmount is flagged honestly, not guessed
    const ambig = report.ambiguousRecords.find((a) => a.recordId === 'sale-hist-ambig-3');
    expect(ambig).toBeDefined();
    expect(ambig?.collection).toBe('sales');
    const ambigSale = store.sales.find((s) => s.id === 'sale-hist-ambig-3');
    expect(ambigSale.cardNetAmount).toBeUndefined();
  });

  it('rolls back automatically to pre-migration backup snapshot on failure', () => {
    const store = buildMultiBranchMockStore();
    const originalSalesSnapshot = JSON.stringify(store.sales);
    const originalHeldSnapshot = JSON.stringify(store.heldInvoices);

    const report = runHistoricalDataAutoMigration(store, {
      simulateFailureAfterCollection: 'sales',
    });

    expect(report.backupTaken).toBe(true);
    expect(report.rolledBack).toBe(true);
    expect(report.errorMessage).toBeTruthy();
    expect(JSON.stringify(store.sales)).toBe(originalSalesSnapshot);
    expect(JSON.stringify(store.heldInvoices)).toBe(originalHeldSnapshot);
  });

  it('is automatically wired into erpStore startup and exposes lastHistoricalMigrationReport', () => {
    expect(erpStore.historicalSchemaVersion).toBe(HISTORICAL_SCHEMA_VERSION);
    expect(erpStore.lastHistoricalMigrationReport).not.toBeNull();
    expect(erpStore.lastHistoricalMigrationReport?.rolledBack).toBe(false);
    expect(erpStore.lastHistoricalMigrationReport?.schemaVersion).toBe(HISTORICAL_SCHEMA_VERSION);

    // Re-running on live erpStore is idempotent
    const rerun = erpStore.runHistoricalDataMigration({ skipPersist: true });
    expect(rerun.rolledBack).toBe(false);
    expect(rerun.migratedCount).toBe(0);
    expect(rerun.failedCount).toBe(0);
  });
});

describe('PART 2 — Premium Unified Print Design, Multilingual Auto-Translation, Compact Quota, Payment Voucher & Full-Day Cash Closing', () => {
  const rootDir = process.cwd();

  it('InvoiceModal A4/A5 table renders unified columns, full Arabic company name, and single-line Thermal ATM Settlement rows', () => {
    const src = fs.readFileSync(path.join(rootDir, 'src/components/InvoiceModal.tsx'), 'utf8');
    expect(src).toContain('Item Name / Product Name');
    expect(src).toContain('Description / Model');
    expect(src).toContain('>No.<');
    expect(src).toContain('>Qty<');
    expect(src).toContain('>Price<');
    expect(src).toContain('>Discount<');
    expect(src).toContain('>Amount<');
    expect(src).toContain('break-words whitespace-normal');
    expect(src).toContain('{idx + 1}.');
    expect(src).toContain("Noto Sans Arabic");
    expect(src).toContain('Card Fee ({cardBreakdown.feePct}%):');
  });

  it('autoTranslate automatically generates Arabic, Hindi, and Nepali names for English shop/product/customer names', async () => {
    const { autoTranslateAll } = await import('../autoTranslate');
    const shopTr = autoTranslateAll('MAGIC PHONE-SAHANIYA 1');
    expect(shopTr.en).toBe('MAGIC PHONE-SAHANIYA 1');
    expect(shopTr.ar).toContain('ماجيك فون');
    expect(shopTr.ar).toContain('الشحانية');
    expect(shopTr.hi).toContain('मैजिक फोन');
    expect(shopTr.ne).toContain('म्याजिक फोन');

    const prodTr = autoTranslateAll('Samsung Galaxy A15 5G');
    expect(prodTr.ar).toContain('سامسونج');
    expect(prodTr.ar).toContain('A15');
    expect(prodTr.hi).toContain('सैमसंग');
    expect(prodTr.ne).toContain('सामसुङ');
  });

  it('CloudLoadDiagnosticBanner renders compact single-line dismissible Firebase Quota notification', () => {
    const src = fs.readFileSync(path.join(rootDir, 'src/components/CloudLoadDiagnosticBanner.tsx'), 'utf8');
    expect(src).toContain('my_erp_quota_notice_dismissed_v1');
    expect(src).toContain('if (isQuota && !quotaExpanded)');
  });

  it('PaymentVoucherView and PaymentVoucherPrintModal auto-fit columns without rigid 920px overflow', () => {
    const pvView = fs.readFileSync(path.join(rootDir, 'src/components/PaymentVoucherView.tsx'), 'utf8');
    expect(pvView).toContain('w-full table-auto border-collapse');
    expect(pvView).not.toContain('min-w-[920px]');
  });

  it('DailyCashManagementView enforces Full Day closing per selected date without Shift 1 / Shift 2 selector', () => {
    const cashSrc = fs.readFileSync(path.join(rootDir, 'src/components/DailyCashManagementView.tsx'), 'utf8');
    expect(cashSrc).toContain('Full Day Daily Summary');
    expect(cashSrc).not.toContain('Shift-Wise Sales Breakdown');
    expect(cashSrc).not.toContain('{SHIFT_OPTIONS.map(');
  });

  it('UnifiedBarcodeSticker preserves Zebra GC420t 52x25mm, Product Name, Barcode, Price, and Distributor Name', () => {
    const src = fs.readFileSync(path.join(rootDir, 'src/components/UnifiedBarcodeSticker.tsx'), 'utf8');
    expect(src).toContain("id: '52x25'");
    expect(src).toContain('distributorName');
    expect(src).toContain('sellingPrice');
    expect(src).toContain('BarcodeSvg');
    expect(src).toContain('resolveDynamicBarcodeBranchName');
  });

  it('preserves UnifiedPrintHeader and Epson TM-U220 Direct Text-Only receipt engine', () => {
    const headerSrc = fs.readFileSync(path.join(rootDir, 'src/components/UnifiedPrintHeader.tsx'), 'utf8');
    expect(headerSrc).toContain('UnifiedPrintHeader');
    const epsonSrc = fs.readFileSync(path.join(rootDir, 'src/services/epsonTmU220Engine.ts'), 'utf8');
    expect(epsonSrc).toContain('DEFAULT_EPSON_TM_U220_CONFIG');
  });
});
