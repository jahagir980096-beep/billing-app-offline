import { beforeEach, describe, expect, it } from 'vitest';
import {
  expenseProductAndAtmService,
  findDuplicateWatchBarcodes,
} from '../expenseProductAndAtmService';
import type { WatchItem } from '../../types/erp';

describe('MY ERP SHOP Master Prompt Features (Parts 8, 9, 11, 12)', () => {
  beforeEach(() => {
    expenseProductAndAtmService.resetForTests();
  });

  describe('PART 8: Expense Product Purchase, Stock, Expense Out & Cancel', () => {
    it('records Expense Product separately, deducts on Expense Out, blocks over-issue, and restores on Cancel', () => {
      const item = expenseProductAndAtmService.recordExpenseProductPurchase({
        branchId: 'br-a',
        productName: 'Plastic Bags (Medium)',
        purchaseQuantity: 100,
        purchasePrice: 0.5,
        purchaseDate: '2026-12-12',
        supplier: 'Doha Packaging',
        invoiceReference: 'INV-BAG-01',
        createdBy: 'Admin',
      });

      expect(item.totalCost).toBe(50);
      expect(item.availableQuantity).toBe(100);
      expect(item.expenseStatus).toBe('in_stock');

      // Block issuing more than available
      expect(() =>
        expenseProductAndAtmService.issueExpenseOut({
          expenseProductId: item.id,
          quantityOut: 120,
          issuedBy: 'Admin',
        })
      ).toThrow(/Only 100 available/);

      // Issue 30 units
      const outRec = expenseProductAndAtmService.issueExpenseOut({
        expenseProductId: item.id,
        quantityOut: 30,
        remarks: 'Counter usage',
        issuedBy: 'Admin',
      });
      expect(outRec.totalCost).toBe(15);
      expect(expenseProductAndAtmService.listExpenseProducts('br-a')[0].availableQuantity).toBe(70);
      expect(expenseProductAndAtmService.listExpenseProducts('br-a')[0].expenseStatus).toBe('partially_used');

      // Cancel Expense Out -> restores 30 units and prevents double cancel
      const cancelled = expenseProductAndAtmService.cancelExpenseOut(outRec.id, 'Admin');
      expect(cancelled.status).toBe('cancelled');
      expect(expenseProductAndAtmService.listExpenseProducts('br-a')[0].availableQuantity).toBe(100);
      expect(expenseProductAndAtmService.listExpenseProducts('br-a')[0].expenseStatus).toBe('in_stock');

      expect(() => expenseProductAndAtmService.cancelExpenseOut(outRec.id, 'Admin')).toThrow(
        /already cancelled/
      );
    });
  });

  describe('PART 9: Watch Barcode Unique Validation, Misclassified Watch Repair & Watch POS/Cash Closing', () => {
    it('detects duplicate watch barcodes within the same branch without deleting valid records', () => {
      const watches = [
        { id: 'w1', branchId: 'br-a', barcode: 'WAT-1001', isDeleted: false } as WatchItem,
        { id: 'w2', branchId: 'br-a', barcode: 'WAT-1001', isDeleted: false } as WatchItem,
        { id: 'w3', branchId: 'br-b', barcode: 'WAT-1001', isDeleted: false } as WatchItem,
        { id: 'w4', branchId: 'br-a', barcode: 'WAT-1002', isDeleted: false } as WatchItem,
      ];
      const dups = findDuplicateWatchBarcodes(watches);
      expect(dups).toHaveLength(1);
      expect(dups[0].barcode).toBe('WAT-1001');
      expect(dups[0].branchId).toBe('br-a');
      expect(dups[0].watchIds).toEqual(['w1', 'w2']);
    });

    it('repairs misclassified WATCH NAVIFORCE items & sales from Mobile into Watch Stock, Watch POS History, and Watch Cash Closing', async () => {
      const { erpStore } = await import('../erpStore');
      const { resolveLineItemCategory } = await import('../../utils/categoryIsolation');
      const branchId = erpStore.getDefaultBranchId() || 'br-main';

      // Simulate 0-stock master watch created via + Add Product (barcode 14000010)
      erpStore.watches.unshift({
        id: 'wat-naviforce-0',
        branchId,
        category: 'watch',
        brand: 'NAVIFORCE',
        model: 'SILVER 5855',
        nameEn: 'WATCH NAVIFORCE SILVER 5855',
        itemCode: 'WATCH-NAVIFORCE-5855',
        color: 'Standard',
        barcode: '14000010',
        serialNumber: '',
        purchasePrice: 59,
        sellingPrice: 100,
        stock: 0,
        minStockAlert: 1,
        createdAt: '2026-12-13T08:00:00.000Z',
      });

      // Simulate 0-stock watch is discoverable in Purchase Entry autocomplete via includeZeroStock
      const zeroHits = erpStore.searchProductsFast('NAVIFORCE', branchId, 'all', { includeZeroStock: true });
      expect(zeroHits.some((h) => h.id === 'wat-naviforce-0' && h.itemType === 'watch')).toBe(true);

      // Simulate legacy misclassified mobilePhones units (1 sold, 2 in_stock with barcode 14000011) + misclassified Mobile Invoice INV-QA-2026-0033
      erpStore.mobilePhones.unshift(
        {
          id: 'mob-wrong-1',
          branchId,
          brand: 'NAVIFORCE',
          model: 'SILVER 5855',
          nameEn: 'WATCH NAVIFORCE SILVER 5855',
          productCode: 'WATCH-NAVIFORCE-5855',
          color: 'Standard',
          imei1: '',
          serialNumber: '',
          purchasePrice: 59,
          sellingPrice: 100,
          status: 'sold',
          barcode: '14000011',
          createdAt: '2026-12-13T09:00:00.000Z',
        } as any,
        {
          id: 'mob-wrong-2',
          branchId,
          brand: 'NAVIFORCE',
          model: 'SILVER 5855',
          nameEn: 'WATCH NAVIFORCE SILVER 5855',
          productCode: 'WATCH-NAVIFORCE-5855',
          color: 'Standard',
          imei1: '',
          serialNumber: '',
          purchasePrice: 59,
          sellingPrice: 100,
          status: 'in_stock',
          barcode: '14000011',
          createdAt: '2026-12-13T09:00:00.000Z',
        } as any
      );

      erpStore.sales.unshift({
        id: 'sale-watch-33',
        branchId,
        type: 'mobile',
        category: 'mobile',
        invoiceFormat: 'mobile',
        invoiceNumber: 'INV-QA-2026-0033',
        saleDate: '2026-12-13',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [
          {
            itemId: 'mob-wrong-1',
            itemType: 'mobile',
            recordCategory: 'mobile',
            productCode: 'WATCH-NAVIFORCE-5855',
            barcode: '14000011',
            nameEn: 'WATCH NAVIFORCE SILVER 5855',
            brand: 'NAVIFORCE',
            model: 'SILVER 5855',
            quantity: 1,
            unitPrice: 100,
            purchaseCost: 59,
            discount: 0,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        grandTotal: 100,
        paidAmount: 100,
        balance: 0,
        paymentMethod: 'cash',
        status: 'posted',
        createdBy: 'admin',
        createdAt: '2026-12-13T09:24:52.000Z',
      } as any);

      // Rebuild index (triggers automatic repairMisclassifiedWatchesInStore)
      erpStore.buildFastSearchIndex();

      // 1. Misclassified mobile entries are removed from Mobile POS & merged into Watch POS with single canonical barcode 14000011 and stock = 1
      const watchPosHits = erpStore.searchProductsFast('NAVIFORCE', branchId, 'watch');
      expect(watchPosHits.map((h) => ({ id: h.id, barcode: h.barcode, availableStock: h.availableStock }))).toContainEqual({
        id: 'wat-naviforce-0',
        barcode: '14000011',
        availableStock: 1,
      });

      const mobilePosHits = erpStore.searchProductsFast('NAVIFORCE', branchId, 'mobile');
      expect(mobilePosHits).toHaveLength(0);

      // 2. INV-QA-2026-0033 now appears in Watch POS Sales History and NOT in Mobile POS Sales History
      const watchSales = erpStore.getSalesByCategory('watch', branchId);
      const mobileSales = erpStore.getSalesByCategory('mobile', branchId);
      expect(watchSales.some((s) => s.invoiceNumber === 'INV-QA-2026-0033')).toBe(true);
      expect(mobileSales.some((s) => s.invoiceNumber === 'INV-QA-2026-0033')).toBe(false);

      // 3. Line category & Daily Cash Closing put 100.00 strictly in Watch (0.00 in Mobile for this bill)
      const repairedSale = erpStore.sales.find((s) => s.id === 'sale-watch-33')!;
      expect(repairedSale.type).toBe('watch');
      expect(repairedSale.category).toBe('watch');
      expect(resolveLineItemCategory(repairedSale.items[0], repairedSale.type, erpStore.buildCategoryCatalogLookup())).toBe('watch');

      const watchClosing = erpStore.computeLiveCashSummary('2026-12-13', undefined, branchId, '2026-12-13', 'watch');
      const mobileClosing = erpStore.computeLiveCashSummary('2026-12-13', undefined, branchId, '2026-12-13', 'mobile');
      expect(watchClosing.cashSales).toBeGreaterThanOrEqual(100);
      expect(mobileClosing.cashSales).toBe(0);
    });

    it('consolidates duplicate same-branch watch records with two barcodes (e.g. WATCH CASIO 159) into ONE watch and ONE barcode', async () => {
      const { erpStore } = await import('../erpStore');
      const branchId = erpStore.getDefaultBranchId() || 'br-main';

      erpStore.watches.unshift(
        {
          id: 'wat-casio-dup-1',
          branchId,
          category: 'watch',
          brand: 'Casio',
          model: '159',
          nameEn: 'WATCH CASIO 159',
          itemCode: 'WATCH-CASIO-159',
          color: 'Gold',
          barcode: '14000008',
          serialNumber: '',
          purchasePrice: 11,
          sellingPrice: 149,
          stock: 10,
          minStockAlert: 1,
          createdAt: '2026-12-09T08:00:00.000Z',
        },
        {
          id: 'wat-casio-dup-2',
          branchId,
          category: 'watch',
          brand: 'Casio',
          model: '159',
          nameEn: 'WATCH CASIO 159',
          itemCode: 'WATCH-CASIO-159',
          color: 'Gold',
          barcode: '14000010',
          serialNumber: '',
          purchasePrice: 11,
          sellingPrice: 149,
          stock: 2,
          minStockAlert: 1,
          createdAt: '2026-12-10T08:00:00.000Z',
        }
      );

      erpStore.buildFastSearchIndex();

      const activeCasios = erpStore.watches.filter(
        (w) => !w.isDeleted && (w.nameEn || '').toUpperCase() === 'WATCH CASIO 159'
      );
      expect(activeCasios).toHaveLength(1);
      expect(activeCasios[0].id).toBe('wat-casio-dup-1');
      expect(activeCasios[0].barcode).toBe('14000008');
      expect(activeCasios[0].stock).toBe(12);
      expect(activeCasios[0].historicalBarcodes).toContain('14000010');
    });

    it('updates saved Expense Product and Expense Out records safely with stock synchronization', () => {
      const item = expenseProductAndAtmService.recordExpenseProductPurchase({
        branchId: 'br-a',
        productName: 'PLASTIC BAG BIG',
        purchaseQuantity: 5,
        purchasePrice: 10,
        purchaseDate: '2026-12-13',
        supplier: 'Rp tech',
        invoiceReference: 'PUR-2026-0011',
        createdBy: 'Usman',
      });
      const outRec = expenseProductAndAtmService.issueExpenseOut({
        expenseProductId: item.id,
        quantityOut: 1,
        remarks: 'Counter',
        issuedBy: 'Usman',
      });

      const editedOut = expenseProductAndAtmService.updateExpenseOut(outRec.id, {
        quantityOut: 2,
        remarks: 'Updated counter usage',
      });
      expect(editedOut.quantityOut).toBe(2);
      expect(editedOut.totalCost).toBe(20);
      expect(expenseProductAndAtmService.listExpenseProducts('br-a')[0].availableQuantity).toBe(3);

      const editedProd = expenseProductAndAtmService.updateExpenseProduct(item.id, {
        purchaseQuantity: 8,
        purchasePrice: 12,
      });
      expect(editedProd.purchaseQuantity).toBe(8);
      expect(editedProd.availableQuantity).toBe(6);
      expect(editedProd.totalCost).toBe(96);
    });

    it('auto-detects and maps Excel/MDF columns (ProductID, ProductName, UnitMeasure, QtyInMain, TotalQty, LandedCost, StockValue, Barcode, CategoryID)', async () => {
      const { detectImportColumnMapping, extractMappedProductRow } = await import('../mdbImportService');
      const cols = [
        'ProductID',
        'ProductName',
        'UnitMeasure',
        'QtyInMain',
        'TotalQty',
        'LandedCost',
        'StockValue',
        'Barcode',
        'CategoryID',
      ];
      const mapping = detectImportColumnMapping(cols, 'products');
      expect(mapping.productCode).toBe('ProductID');
      expect(mapping.nameEn).toBe('ProductName');
      expect(mapping.unit).toBe('UnitMeasure');
      expect(mapping.stock).toBe('TotalQty');
      expect(mapping.purchasePrice).toBe('LandedCost');
      expect(mapping.barcode).toBe('Barcode');
      expect(mapping.category).toBe('CategoryID');

      const watchRow = extractMappedProductRow(
        {
          ProductID: '6027',
          ProductName: 'SMART WATCH T500 MAX',
          UnitMeasure: 'PCS',
          QtyInMain: 1,
          TotalQty: 1,
          LandedCost: 66.0,
          StockValue: 66.0,
          Barcode: '6027',
          CategoryID: 'WATCH',
        },
        mapping
      );
      expect(watchRow.nameEn).toBe('SMART WATCH T500 MAX');
      expect(watchRow.productCode).toBe('6027');
      expect(watchRow.barcode).toBe('6027');
      expect(watchRow.purchasePrice).toBe(66);
      expect(watchRow.stock).toBe(1);
      expect(watchRow.unit).toBe('PCS');
      expect(watchRow.category).toBe('WATCH');

      const accRow = extractMappedProductRow(
        {
          ProductID: 'ADAPTER APPLE 11PRO',
          ProductName: 'ADAPTER APPLE 11PRO',
          UnitMeasure: 'PCS',
          QtyInMain: 10,
          TotalQty: 10,
          LandedCost: 56.2,
          StockValue: 561.97,
          Barcode: '6987',
          CategoryID: 'ACCESSORIES',
        },
        mapping
      );
      expect(accRow.stock).toBe(10);
      expect(accRow.purchasePrice).toBe(56.2);
      expect(accRow.barcode).toBe('6987');
      expect(accRow.category).toBe('ACCESSORIES');
    });
  });

  describe('PART 11 & 12: ATM Card Cash Close & ATM Card Cash Receive Atomic Accounting', () => {
    it('ATM Card Cash Close: reduces branch ATM balance, adds to branch cash drawer, excludes from Cash Closing', () => {
      expenseProductAndAtmService.setBranchAtmBalance('br-a', 5000);
      const tx = expenseProductAndAtmService.processAtmCardCashClose({
        branchId: 'br-a',
        amount: 3000,
        atmCardReference: 'ATM-REF-01',
        authorizedBy: 'Admin',
      });

      expect(tx.type).toBe('atm_cash_close');
      expect(tx.excludedFromCashClosing).toBe(true);
      expect(tx.atmBalanceBefore).toBe(5000);
      expect(tx.atmBalanceAfter).toBe(2000);
      expect(tx.cashDrawerBefore).toBe(0);
      expect(tx.cashDrawerAfter).toBe(3000);

      const ledger = expenseProductAndAtmService.getBranchAtmLedger('br-a');
      expect(ledger.atmBalance).toBe(2000);
      expect(ledger.cashDrawerAdjustment).toBe(3000);

      // Reversal restores exact balances
      expenseProductAndAtmService.cancelAtmCardTransaction(tx.id, 'Admin');
      expect(expenseProductAndAtmService.getBranchAtmLedger('br-a').atmBalance).toBe(5000);
      expect(expenseProductAndAtmService.getBranchAtmLedger('br-a').cashDrawerAdjustment).toBe(0);
    });

    it('ATM Card Cash Receive: atomic dual-branch accounting, duplicate bill prevention, partial receive, and reversal', () => {
      expenseProductAndAtmService.setBranchAtmBalance('br-a', 1000);
      expenseProductAndAtmService.setBranchAtmBalance('br-b', 5000);

      const tx = expenseProductAndAtmService.processAtmCardCashReceive({
        sendingBranchId: 'br-a',
        receivingBranchId: 'br-b',
        billNumber: 'BILL-2026-99',
        billAmount: 2000,
        receivedAmount: 2000,
        receivedBy: 'Branch B Manager',
        authorizedBy: 'Admin',
      });

      // Branch A: Cash Drawer -2000, ATM Balance +2000 (1000 -> 3000)
      const ledgerA = expenseProductAndAtmService.getBranchAtmLedger('br-a');
      expect(ledgerA.cashDrawerAdjustment).toBe(-2000);
      expect(ledgerA.atmBalance).toBe(3000);

      // Branch B: ATM Balance -2000 (5000 -> 3000), Cash Drawer +2000
      const ledgerB = expenseProductAndAtmService.getBranchAtmLedger('br-b');
      expect(ledgerB.atmBalance).toBe(3000);
      expect(ledgerB.cashDrawerAdjustment).toBe(2000);

      // Duplicate bill blocked
      expect(() =>
        expenseProductAndAtmService.processAtmCardCashReceive({
          sendingBranchId: 'br-a',
          receivingBranchId: 'br-b',
          billNumber: 'BILL-2026-99',
          billAmount: 2000,
          receivedAmount: 500,
          receivedBy: 'Branch B Manager',
          authorizedBy: 'Admin',
        })
      ).toThrow(/already been fully received/);

      // Thermal print slip contains all required fields
      const html = expenseProductAndAtmService.buildAtmSlipHtml(tx, (id) => id || '-');
      expect(html).toContain('ATM CARD CASH RECEIVE');
      expect(html).toContain(tx.id);
      expect(html).toContain('BILL-2026-99');
      expect(html).toContain('ATM Balance Before:');
      expect(html).toContain('ATM Balance After:');
      expect(html).toContain('Cash Drawer Before:');
      expect(html).toContain('Cash Drawer After:');
      expect(html).toContain('Signature');

      // Cancel & Reverse restores BOTH branches atomically
      expenseProductAndAtmService.cancelAtmCardTransaction(tx.id, 'Admin');
      expect(expenseProductAndAtmService.getBranchAtmLedger('br-a')).toEqual({
        atmBalance: 1000,
        cashDrawerAdjustment: 0,
      });
      expect(expenseProductAndAtmService.getBranchAtmLedger('br-b')).toEqual({
        atmBalance: 5000,
        cashDrawerAdjustment: 0,
      });
    });
  });
});
