import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { UnifiedPrintHeader } from '../../components/UnifiedPrintHeader';
import type { AccessoryItem, Branch, Party, PurchaseInvoice, SalesInvoice } from '../../types/erp';
import { getQatarMonthKey, getQatarTodayYmd } from '../../utils/qatarDate';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — End-to-End Integration, Sync, Branch Isolation, Duplicate Icons & Print Header Audit', () => {
  const today = getQatarTodayYmd();
  const monthKey = getQatarMonthKey();

  const BRANCH_A_ID = 'br-e2e-alpha';
  const BRANCH_B_ID = 'br-e2e-beta';
  const SUPPLIER_ID = 'sup-e2e-qatar';
  const ACCESSORY_ID = 'acc-e2e-charger';

  let snapshot: {
    branches: Branch[];
    parties: Party[];
    accessories: AccessoryItem[];
    purchases: PurchaseInvoice[];
    sales: SalesInvoice[];
    salesReturns: typeof erpStore.salesReturns;
    purchaseReturns: typeof erpStore.purchaseReturns;
    cashbook: typeof erpStore.cashbook;
    activeBranchId: string;
    settings: typeof erpStore.settings;
  };

  beforeEach(() => {
    snapshot = {
      branches: [...erpStore.branches],
      parties: [...erpStore.parties],
      accessories: [...erpStore.accessories],
      purchases: [...erpStore.purchases],
      sales: [...erpStore.sales],
      salesReturns: [...erpStore.salesReturns],
      purchaseReturns: [...erpStore.purchaseReturns],
      cashbook: [...erpStore.cashbook],
      activeBranchId: erpStore.activeBranchId,
      settings: { ...erpStore.settings },
    };

    const branchA: Branch = {
      id: BRANCH_A_ID,
      branchCode: 'BR-A',
      name: 'Doha Main Branch',
      shopName: 'MY ERP SHOP DOHA',
      shopNameAr: 'متجر إي آر بي الدوحة',
      address: 'Al Sadd Street, Doha, Qatar',
      phone: '+974 5511 2233',
      taxGstNumber: 'CR-998877',
      email: 'doha@myerpshop.qa',
      managerName: 'Manager A',
      username: 'branch_a',
      passwordHash: 'hash-a',
      permissions: [],
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    const branchB: Branch = {
      id: BRANCH_B_ID,
      branchCode: 'BR-B',
      name: 'Al Wakrah Branch',
      shopName: 'MY ERP SHOP WAKRAH',
      shopNameAr: 'متجر إي آر بي الوكرة',
      address: 'Wakrah Souq, Qatar',
      phone: '+974 5599 8877',
      email: 'wakrah@myerpshop.qa',
      managerName: 'Manager B',
      username: 'branch_b',
      passwordHash: 'hash-b',
      permissions: [],
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    erpStore.branches = [branchA, branchB];
    erpStore.activeBranchId = BRANCH_A_ID;
    erpStore.settings = {
      ...erpStore.settings,
      shopNameEn: 'MY ERP SHOP',
      shopNameAr: 'متجر إي آر بي',
      crNumber: 'CR-998877',
      globalSalesEnabled: true,
      mobileSalesEnabled: true,
      watchSalesEnabled: true,
      serviceSalesEnabled: true,
      vatEnabled: false,
      discountEnabled: true,
      requireSupplierBillNumber: false,
      cardProcessingFeePercent: 2.5,
      cardServiceChargeEnabled: true,
      cardServiceChargeQar: 1,
    };

    erpStore.parties = [
      {
        id: SUPPLIER_ID,
        name: 'Qatar Tech Distributors',
        phone: '+974 4400 1100',
        type: 'supplier',
        category: 'accessory',
        openingBalance: 0,
        currentBalance: 0,
        branchId: BRANCH_A_ID,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.accessories = [
      {
        id: ACCESSORY_ID,
        branchId: BRANCH_A_ID,
        nameEn: 'GaN 65W Fast Charger',
        brand: 'Anker',
        sku: 'SKU-E2E-65W',
        category: 'Chargers',
        barcode: 'E2E-65W-001',
        purchasePrice: 100,
        sellingPrice: 150,
        stock: 0,
        minStockAlert: 2,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.purchases = [];
    erpStore.sales = [];
    erpStore.salesReturns = [];
    erpStore.purchaseReturns = [];
    erpStore.cashbook = [];
  });

  afterEach(() => {
    erpStore.branches = snapshot.branches;
    erpStore.parties = snapshot.parties;
    erpStore.accessories = snapshot.accessories;
    erpStore.purchases = snapshot.purchases;
    erpStore.sales = snapshot.sales;
    erpStore.salesReturns = snapshot.salesReturns;
    erpStore.purchaseReturns = snapshot.purchaseReturns;
    erpStore.cashbook = snapshot.cashbook;
    erpStore.activeBranchId = snapshot.activeBranchId;
    erpStore.settings = snapshot.settings;
  });

  it('automatically syncs Purchase -> Stock -> Sales (Cash + ATM Card Tips) -> Returns -> Reports & Monthly Profit with strict Branch Isolation', async () => {
    let notifyCount = 0;
    const unsubscribe = erpStore.subscribe(() => {
      notifyCount += 1;
    });

    try {
      // 1. Post Purchase Invoice: 10 units @ 100 QAR = 1000 QAR (Credit) in Branch A
      const purchase = await erpStore.postPurchaseInvoice(
        {
          invoiceNumber: 'PUR-E2E-001',
          branchId: BRANCH_A_ID,
          purchaseDate: today,
          type: 'accessory',
          partyId: SUPPLIER_ID,
          partyName: 'Qatar Tech Distributors',
          items: [
            {
              itemId: ACCESSORY_ID,
              nameEn: 'GaN 65W Fast Charger',
              barcode: 'E2E-65W-001',
              quantity: 10,
              unitPrice: 100,
              supplierCost: 100,
              sellingPrice: 150,
              discount: 0,
              total: 1000,
            },
          ],
          subtotal: 1000,
          discount: 0,
          tax: 0,
          totalAmount: 1000,
          paymentMethod: 'credit',
          paidAmount: 0,
          balance: 1000,
          status: 'posted',
          employeeName: 'Admin Tester',
          createdBy: 'Admin Tester',
        },
        'Admin Tester',
        'super_admin'
      );

      expect(purchase.status).toBe('posted');
      expect(notifyCount).toBeGreaterThan(0);

      // Verify automatic stock increment in Branch A
      const accAfterPurchase = erpStore.accessories.find((a) => a.id === ACCESSORY_ID);
      expect(accAfterPurchase?.stock).toBe(10);

      // Verify strict branch isolation: Branch B sees 0 accessories & 0 purchases
      expect(erpStore.filterByBranch(erpStore.accessories, BRANCH_B_ID)).toHaveLength(0);
      expect(erpStore.filterByBranch(erpStore.purchases, BRANCH_B_ID)).toHaveLength(0);

      // Verify supplier pending purchase reflects 1000 QAR in Branch A and 0 in Branch B
      const pendingA = erpStore.getSupplierPendingPurchases(SUPPLIER_ID, BRANCH_A_ID);
      const pendingB = erpStore.getSupplierPendingPurchases(SUPPLIER_ID, BRANCH_B_ID);
      expect(pendingA).toHaveLength(1);
      expect(pendingB).toHaveLength(0);

      // 2. Post Cash Sale: 2 units @ 125 QAR = 250 QAR in Branch A
      const cashSale = await erpStore.postSalesInvoice(
        {
          invoiceNumber: 'INV-E2E-CASH-1',
          branchId: BRANCH_A_ID,
          saleDate: today,
          type: 'accessory',
          customerId: 'walk-in',
          customerName: 'Walk-in Cash Customer',
          items: [
            {
              itemId: ACCESSORY_ID,
              nameEn: 'GaN 65W Fast Charger',
              barcode: 'E2E-65W-001',
              quantity: 2,
              unitPrice: 125,
              purchaseCost: 100,
              discount: 0,
              total: 250,
            },
          ],
          subtotal: 250,
          discount: 0,
          tax: 0,
          grandTotal: 250,
          paymentMethod: 'cash',
          paidAmount: 250,
          balance: 0,
          status: 'posted',
          employeeName: 'Cashier A',
          createdBy: 'Cashier A',
        },
        'Cashier A',
        'super_admin'
      );

      expect(cashSale.grandTotal).toBe(250);
      expect(erpStore.accessories.find((a) => a.id === ACCESSORY_ID)?.stock).toBe(8);

      // 3. Post ATM/Card Sale: 500 QAR Gross, 2.5% (12.50) + 1 QAR Service + 10 QAR Driver Tips = 476.50 Net
      const cardSale = await erpStore.postSalesInvoice(
        {
          invoiceNumber: 'INV-E2E-CARD-1',
          branchId: BRANCH_A_ID,
          saleDate: today,
          type: 'accessory',
          customerId: 'walk-in',
          customerName: 'Card Customer',
          items: [
            {
              itemId: ACCESSORY_ID,
              nameEn: 'GaN 65W Fast Charger',
              barcode: 'E2E-65W-001',
              quantity: 3,
              unitPrice: 166.67,
              purchaseCost: 100,
              discount: 0.01,
              total: 500,
            },
          ],
          subtotal: 500,
          discount: 0,
          tax: 0,
          grandTotal: 500,
          paymentMethod: 'card',
          paidAmount: 500,
          balance: 0,
          cardTipsAmount: 10,
          cardTipsRecipientType: 'driver',
          cardTipsRecipientName: 'Ahmed Driver',
          status: 'posted',
          employeeName: 'Cashier A',
          createdBy: 'Cashier A',
        },
        'Cashier A',
        'super_admin'
      );

      // Customer Copy fields remain 100% untouched (Gross 500)
      expect(cardSale.grandTotal).toBe(500);
      expect(cardSale.paidAmount).toBe(500);

      // Automatic stock decrement: 8 - 3 = 5
      expect(erpStore.accessories.find((a) => a.id === ACCESSORY_ID)?.stock).toBe(5);

      // Exact ATM/Card formula verification with whole-QAR rounding: 500 - 12.00 (adj fee) - 1.00 - 10.00 = 477
      expect(erpStore.getSaleCardDeduction(cardSale)).toBe(23);
      expect(erpStore.getSaleCardNetAmount(cardSale)).toBe(477);
      expect(erpStore.getSaleNetRevenue(cardSale)).toBe(477);

      // 4. Cross-Module Consistency Check: Branch-Wise Report vs Monthly Financial Summary
      const branchReportRows = erpStore.getBranchWiseSalesAndCollectionReport(today, today);
      const rowA = branchReportRows.find((r) => r.branchId === BRANCH_A_ID);
      const rowB = branchReportRows.find((r) => r.branchId === BRANCH_B_ID);
      expect(rowA).toBeDefined();
      expect(rowA?.totalSales).toBe(727); // 250 cash + 477 net card
      expect(rowA?.cashCollected).toBe(250);
      expect(rowA?.cardBankOther).toBe(477);
      expect(rowB?.totalSales).toBe(0);

      const monthlyA = erpStore.getMonthlyFinancialSummary(monthKey, BRANCH_A_ID);
      expect(monthlyA.salesNetRevenue).toBe(727); // Exact match with Branch-Wise Report!
      expect(monthlyA.atmSummary.grossCardAmount).toBe(500);
      expect(monthlyA.atmSummary.atmDeduction).toBe(12);
      expect(monthlyA.atmSummary.serviceCharge).toBe(1);
      expect(monthlyA.atmSummary.totalTips).toBe(10);
      expect(monthlyA.atmSummary.finalNetReceived).toBe(477);

      // Strict Branch Isolation on Reports: Branch B must have 0 sales, 0 net revenue, 0 ATM totals
      const monthlyB = erpStore.getMonthlyFinancialSummary(monthKey, BRANCH_B_ID);
      expect(monthlyB.salesNetRevenue).toBe(0);
      expect(monthlyB.netSalesAfterReturns).toBe(0);
      expect(monthlyB.atmSummary.grossCardAmount).toBe(0);
      expect(monthlyB.atmSummary.totalTips).toBe(0);

      // 5. Sales Return: return 1 unit from Cash Sale -> stock auto-increments 5 -> 6
      const prevNotify = notifyCount;
      erpStore.recordSalesReturn(
        {
          returnNumber: 'SR-E2E-001',
          branchId: BRANCH_A_ID,
          returnDate: today,
          originalInvoiceId: cashSale.id,
          originalInvoiceNumber: cashSale.invoiceNumber,
          customerName: cashSale.customerName,
          type: 'accessory',
          items: [
            {
              itemId: ACCESSORY_ID,
              nameEn: 'GaN 65W Fast Charger',
              barcode: 'E2E-65W-001',
              quantity: 1,
              unitPrice: 125,
              purchaseCost: 100,
              discount: 0,
              total: 125,
            },
          ],
          totalRefund: 125,
          refundMethod: 'cash',
          reason: 'Customer exchange',
          condition: 'good_restock',
          processedBy: 'Cashier A',
        },
        'Cashier A',
        'super_admin'
      );
      expect(erpStore.accessories.find((a) => a.id === ACCESSORY_ID)?.stock).toBe(6);
      expect(notifyCount).toBeGreaterThan(prevNotify);

      // 6. Purchase Return: return 2 units to Supplier -> stock auto-decrements 6 -> 4
      erpStore.recordPurchaseReturn(
        {
          returnNumber: 'PR-E2E-001',
          branchId: BRANCH_A_ID,
          returnDate: today,
          originalPurchaseId: purchase.id,
          originalPurchaseNumber: purchase.invoiceNumber,
          supplierId: SUPPLIER_ID,
          supplierName: 'Qatar Tech Distributors',
          type: 'accessory',
          items: [
            {
              itemId: ACCESSORY_ID,
              nameEn: 'GaN 65W Fast Charger',
              barcode: 'E2E-65W-001',
              quantity: 2,
              unitPrice: 100,
              supplierCost: 100,
              discount: 0,
              total: 200,
            },
          ],
          returnAmount: 200,
          reason: 'Damaged box',
          status: 'Received',
          supplierBalanceAdjusted: true,
          processedBy: 'Admin Tester',
        },
        'Admin Tester',
        'super_admin'
      );
      expect(erpStore.accessories.find((a) => a.id === ACCESSORY_ID)?.stock).toBe(4);
    } finally {
      unsubscribe();
    }
  });

  it('renders UnifiedPrintHeader with exact shop branding, branch details, CR, phone, document title and custom rightMeta', () => {
    const html = renderToStaticMarkup(
      React.createElement(UnifiedPrintHeader, {
        documentTitle: 'Audit Verification Statement',
        subtitle: 'Period: 2026-12-01 to 2026-12-06',
        branchId: BRANCH_A_ID,
        rightMeta: React.createElement('div', null, 'Total Qty: 42'),
      })
    );

    expect(html).toContain('data-erp-unified-print-header="true"');
    expect(html).toContain('MY ERP SHOP DOHA');
    expect(html).toContain('متجر إي آر بي الدوحة');
    expect(html).toContain('Audit Verification Statement');
    expect(html).not.toContain('Doha Main Branch (BR-A)');
    expect(html).toContain('Al Sadd Street, Doha, Qatar');
    expect(html).toContain('+974 5511 2233');
    expect(html).toContain('CR-998877');
    expect(html).toContain('Period: 2026-12-01 to 2026-12-06');
    expect(html).toContain('Total Qty: 42');
    expect(html).toContain(`Date: <strong>${today}</strong>`);
  });

  it('wires UnifiedPrintHeader across all 8 printable modules while leaving Customer Copy (InvoiceModal) untouched', () => {
    const unifiedModules = [
      'src/components/ReportsView.tsx',
      'src/components/InventoryView.tsx',
      'src/components/FinancialsView.tsx',
      'src/components/PartiesView.tsx',
      'src/components/DailyCashManagementView.tsx',
      'src/components/StockCheckingView.tsx',
      'src/components/StaffHrView.tsx',
      'src/components/StatementOfAccountView.tsx',
    ];

    for (const relPath of unifiedModules) {
      const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
      expect(src, `${relPath} must use UnifiedPrintHeader`).toContain('<UnifiedPrintHeader');
    }

    // Customer Copy must remain completely untouched
    const invoiceModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/InvoiceModal.tsx'), 'utf8');
    expect(invoiceModalSrc).not.toContain('UnifiedPrintHeader');
  });

  it('eliminates duplicate page-header visibility toggle icons across all ERP module views', () => {
    const zeroHeaderToggleFiles = [
      'src/components/DashboardView.tsx',
      'src/components/BranchManagementView.tsx',
      'src/components/StockCheckingView.tsx',
      'src/components/StockHistoryView.tsx',
      'src/components/BarcodeManagerView.tsx',
      'src/components/MobileRepairingView.tsx',
    ];

    for (const relPath of zeroHeaderToggleFiles) {
      const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
      expect(src, `${relPath} must not duplicate global CostVisibilityToggleButton`).not.toContain(
        '<CostVisibilityToggleButton'
      );
      expect(src, `${relPath} must not duplicate global TotalSaleProfitToggleButton`).not.toContain(
        '<TotalSaleProfitToggleButton'
      );
    }

    // Fullscreen-gated views must only render visibility toggles inside fullscreen overlays
    const reportsSrc = fs.readFileSync(path.join(ROOT, 'src/components/ReportsView.tsx'), 'utf8');
    expect(reportsSrc).toContain('{isFullScreen && (');
    const inventorySrc = fs.readFileSync(path.join(ROOT, 'src/components/InventoryView.tsx'), 'utf8');
    expect(inventorySrc).toContain('{isFullscreen && <CostVisibilityToggleButton compact />}');

    // Views with z-50 modals may keep at most 1 modal-scoped CostVisibilityToggleButton (zero in page header)
    const modalOnlyFiles = [
      'src/components/SalesBillingView.tsx',
      'src/components/PurchaseManagementView.tsx',
      'src/components/StockAdjustmentsView.tsx',
    ];
    for (const relPath of modalOnlyFiles) {
      const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
      const matches = src.match(/<CostVisibilityToggleButton/g) || [];
      expect(matches.length, `${relPath} should only have 1 modal-scoped toggle`).toBeLessThanOrEqual(1);
    }
  });
});
