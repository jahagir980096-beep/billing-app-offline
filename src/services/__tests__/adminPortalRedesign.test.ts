import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import {
  getAdminBranchPerformance,
  getAdminDailyChartSeries,
  getAdminEmployeeSalesReport,
  getAdminMonthlyChartSeries,
  getAdminPortalKpis,
  getAdminPurchaseHistory,
  getAdminSalesHistory,
  resolveDatePresetRange,
} from '../adminPortalAnalytics';
import type { AccessoryItem, Branch, Party, PurchaseInvoice, SalesInvoice } from '../../types/erp';
import { getQatarMonthKey, getQatarTodayYmd, shiftYmdDate } from '../../utils/qatarDate';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Premium Admin Portal Redesign (Desktop + Mobile) & Strict Branch Isolation', () => {
  const today = getQatarTodayYmd();
  const yesterday = shiftYmdDate(today, -1);
  const monthKey = getQatarMonthKey();

  const BR_A = 'br-adm-alpha';
  const BR_B = 'br-adm-beta';
  const SUP_A = 'sup-adm-a';
  const CUST_A = 'cust-adm-a';
  const ACC_A = 'acc-adm-a';

  let snap: {
    branches: Branch[];
    parties: Party[];
    accessories: AccessoryItem[];
    purchases: PurchaseInvoice[];
    sales: SalesInvoice[];
    cashbook: typeof erpStore.cashbook;
    activeBranchId: string;
    settings: typeof erpStore.settings;
  };

  beforeEach(() => {
    snap = {
      branches: [...erpStore.branches],
      parties: [...erpStore.parties],
      accessories: [...erpStore.accessories],
      purchases: [...erpStore.purchases],
      sales: [...erpStore.sales],
      cashbook: [...erpStore.cashbook],
      activeBranchId: erpStore.activeBranchId,
      settings: { ...erpStore.settings },
    };

    const mkBranch = (id: string, code: string, name: string): Branch => ({
      id,
      branchCode: code,
      name,
      shopName: `MY ERP ${name}`,
      address: 'Doha, Qatar',
      phone: '+974 5500 0000',
      email: `${code.toLowerCase()}@myerpshop.qa`,
      managerName: `Manager ${code}`,
      username: code.toLowerCase(),
      passwordHash: 'hash',
      permissions: [],
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    erpStore.branches = [mkBranch(BR_A, 'BR-A', 'Doha'), mkBranch(BR_B, 'BR-B', 'Wakrah')];
    erpStore.activeBranchId = BR_A;
    erpStore.settings = {
      ...erpStore.settings,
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
        id: SUP_A,
        branchId: BR_A,
        name: 'Al Noor Wholesale',
        phone: '+974 4411 2233',
        type: 'supplier',
        category: 'accessory',
        openingBalance: 0,
        currentBalance: -1000,
        createdAt: new Date().toISOString(),
      },
      {
        id: CUST_A,
        branchId: BR_A,
        name: 'Rashid Customer',
        phone: '+974 5511 9988',
        type: 'customer',
        category: 'general',
        openingBalance: 0,
        currentBalance: 350,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.accessories = [
      {
        id: ACC_A,
        branchId: BR_A,
        nameEn: 'MagSafe Power Bank',
        brand: 'Anker',
        sku: 'SKU-ADM-01',
        category: 'Power',
        barcode: 'ADM-1001',
        purchasePrice: 100,
        sellingPrice: 200,
        stock: 0,
        minStockAlert: 2,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.purchases = [];
    erpStore.sales = [];
    erpStore.cashbook = [];
  });

  afterEach(() => {
    erpStore.branches = snap.branches;
    erpStore.parties = snap.parties;
    erpStore.accessories = snap.accessories;
    erpStore.purchases = snap.purchases;
    erpStore.sales = snap.sales;
    erpStore.cashbook = snap.cashbook;
    erpStore.activeBranchId = snap.activeBranchId;
    erpStore.settings = snap.settings;
  });

  it('computes identical canonical Admin KPIs, Sales History, Purchase History, Employee Sales & Charts with strict Branch Isolation', async () => {
    // 1. Post Purchase in Branch A (10 units @ 100 = 1000, Paid 400, Due 600)
    await erpStore.postPurchaseInvoice(
      {
        invoiceNumber: 'PUR-ADM-01',
        branchId: BR_A,
        purchaseDate: today,
        type: 'accessory',
        partyId: SUP_A,
        partyName: 'Al Noor Wholesale',
        items: [
          {
            itemId: ACC_A,
            nameEn: 'MagSafe Power Bank',
            barcode: 'ADM-1001',
            quantity: 10,
            unitPrice: 100,
            supplierCost: 100,
            sellingPrice: 200,
            discount: 0,
            total: 1000,
          },
        ],
        subtotal: 1000,
        discount: 0,
        tax: 0,
        totalAmount: 1000,
        paymentMethod: 'credit',
        paidAmount: 400,
        balance: 600,
        status: 'posted',
        employeeName: 'Admin One',
        createdBy: 'Admin One',
      },
      'Admin One',
      'super_admin'
    );

    // 2. Post Cash Sale (200 QAR) + ATM/Card Sale (500 QAR - 2.5% [12.50] - 1 QAR - 10 QAR Tips = 476.50 Net)
    await erpStore.postSalesInvoice(
      {
        invoiceNumber: 'INV-ADM-CASH',
        branchId: BR_A,
        saleDate: today,
        type: 'accessory',
        customerId: CUST_A,
        customerName: 'Rashid Customer',
        items: [
          {
            itemId: ACC_A,
            nameEn: 'MagSafe Power Bank',
            barcode: 'ADM-1001',
            quantity: 1,
            unitPrice: 200,
            purchaseCost: 100,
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
        employeeName: 'Cashier Ali',
        createdBy: 'Cashier Ali',
      },
      'Cashier Ali',
      'super_admin'
    );

    await erpStore.postSalesInvoice(
      {
        invoiceNumber: 'INV-ADM-CARD',
        branchId: BR_A,
        saleDate: today,
        type: 'accessory',
        customerId: 'walk-in',
        customerName: 'Walk-in VIP',
        items: [
          {
            itemId: ACC_A,
            nameEn: 'MagSafe Power Bank',
            barcode: 'ADM-1001',
            imei1: '356789012345678',
            quantity: 2,
            unitPrice: 250,
            purchaseCost: 100,
            discount: 0,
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
        cardTipsRecipientName: 'Driver Bilal',
        status: 'posted',
        employeeName: 'Cashier Ali',
        createdBy: 'Cashier Ali',
      },
      'Cashier Ali',
      'super_admin'
    );

    // KPIs for Branch A
    const kpiA = getAdminPortalKpis(BR_A, today, monthKey);
    expect(kpiA.todaySalesNet).toBe(677); // 200 cash + 477 card net (476.50 rounded up to whole QAR)
    expect(kpiA.todayPurchaseTotal).toBe(1000);
    expect(kpiA.cardGrossToday).toBe(500);
    expect(kpiA.cardTipsToday).toBe(10);
    expect(kpiA.cardNetToday).toBe(477);
    expect(kpiA.totalStockUnits).toBe(7); // 10 - 1 - 2
    expect(kpiA.totalStockValue).toBe(700); // 7 * 100
    expect(kpiA.todaySalesCount).toBe(2);
    expect(kpiA.todayPurchaseCount).toBe(1);

    // Strict Branch Isolation: Branch B sees ZERO from Branch A
    const kpiB = getAdminPortalKpis(BR_B, today, monthKey);
    expect(kpiB.todaySalesNet).toBe(0);
    expect(kpiB.todayPurchaseTotal).toBe(0);
    expect(kpiB.totalStockUnits).toBe(0);
    expect(kpiB.cardNetToday).toBe(0);

    // Cash Sales History & IMEI search
    const histToday = getAdminSalesHistory({ branchId: BR_A, preset: 'today', todayStr: today });
    expect(histToday.rows).toHaveLength(2);
    expect(histToday.totalCash).toBe(200);
    expect(histToday.totalCardGross).toBe(500);
    expect(histToday.totalTips).toBe(10);
    expect(histToday.totalNet).toBe(677);

    const histByImei = getAdminSalesHistory({
      branchId: BR_A,
      preset: 'today',
      search: '356789012345678',
      todayStr: today,
    });
    expect(histByImei.rows).toHaveLength(1);
    expect(histByImei.rows[0].invoiceNumber).toBe('INV-ADM-CARD');

    // Preset range helper
    expect(resolveDatePresetRange('yesterday', today)).toEqual({
      dateFrom: yesterday,
      dateTo: yesterday,
    });

    // Purchase History with supplier filter & Branch B isolation
    const purchA = getAdminPurchaseHistory({ branchId: BR_A, supplierId: SUP_A, dateFrom: today, dateTo: today });
    expect(purchA.rows).toHaveLength(1);
    expect(purchA.totalPurchase).toBe(1000);
    expect(purchA.totalPaid).toBe(400);
    expect(purchA.totalDue).toBe(600);
    expect(getAdminPurchaseHistory({ branchId: BR_B, dateFrom: today, dateTo: today }).rows).toHaveLength(0);

    // Branch Comparison & Employee Sales & Charts
    const perf = getAdminBranchPerformance(today, today);
    expect(perf.find((r) => r.branchId === BR_A)?.salesNet).toBe(677);
    expect(perf.find((r) => r.branchId === BR_B)?.salesNet).toBe(0);

    const empRows = getAdminEmployeeSalesReport(BR_A, today, today);
    expect(empRows).toHaveLength(1);
    expect(empRows[0].employeeName).toBe('Cashier Ali');
    expect(empRows[0].salesNet).toBe(677);

    const dailyChart = getAdminDailyChartSeries(BR_A, 7, today);
    expect(dailyChart).toHaveLength(7);
    expect(dailyChart[dailyChart.length - 1].salesNet).toBe(677);

    const monthlyChart = getAdminMonthlyChartSeries(BR_A, 6, monthKey);
    expect(monthlyChart).toHaveLength(6);
  });

  it('wires DesktopAdminPortalView & MobileAdminPortalView cleanly while preserving Salesman Mobile Portal and Customer Copy', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('DesktopAdminPortalView');
    expect(appSrc).toContain('isAdmin ? (');

    const shellSrc = fs.readFileSync(path.join(ROOT, 'src/components/mobile/MobileAppShell.tsx'), 'utf8');
    expect(shellSrc).toContain('MobileAdminPortalView');
    expect(shellSrc).toContain('MobileDashboardView'); // Salesman mobile portal intact!
    expect(shellSrc).toContain('MobileSalesPosView'); // Fast single-screen mobile POS intact!

    const desktopPortalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/admin/DesktopAdminPortalView.tsx'),
      'utf8'
    );
    expect(desktopPortalSrc).toContain('data-erp-desktop-admin-portal="true"');
    expect(desktopPortalSrc).toContain('data-erp-admin-branch-selector="true"');
    expect(desktopPortalSrc).toContain('data-erp-sales-history-btn="true"');
    expect(desktopPortalSrc).toContain('data-erp-purchase-history-btn="true"');
    expect(desktopPortalSrc).toContain('InvoiceModal');
    expect(desktopPortalSrc).toContain('UnifiedPrintHeader');

    const mobilePortalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/admin/MobileAdminPortalView.tsx'),
      'utf8'
    );
    expect(mobilePortalSrc).toContain('data-erp-mobile-admin-portal="true"');
    expect(mobilePortalSrc).toContain('data-erp-mobile-admin-branch-selector="true"');
    expect(mobilePortalSrc).toContain('data-erp-mobile-sales-history="true"');
    expect(mobilePortalSrc).toContain('data-erp-mobile-purchase-history="true"');
    expect(mobilePortalSrc).toContain('InvoiceModal');
  });

  it('enforces All Branches Overview View-Only Mode, dynamic branch listing, and Full Branch Working Mode write isolation', async () => {
    const { getAllBranchesOverviewSummary } = await import('../adminPortalAnalytics');
    const prevOpened = erpStore.openedBranchId;

    try {
      // 1. Dynamically add a 3rd branch — must appear automatically in All Branches Overview
      const BR_C = 'br-adm-gamma';
      erpStore.branches = [
        ...erpStore.branches,
        {
          id: BR_C,
          branchCode: 'BR-C',
          name: 'Bloom New Magic',
          shopName: 'Bloom New Magic',
          address: 'Doha',
          phone: '+974 5500 3333',
          email: 'bloom@myerpshop.qa',
          managerName: 'Manager C',
          username: 'bloom',
          passwordHash: 'hash',
          permissions: [],
          isActive: true,
          createdAt: new Date().toISOString(),
        },
      ];

      // 2. Admin enters Overview View-Only Mode (openedBranchId = null)
      (erpStore as unknown as { sessionScope: { role?: string } }).sessionScope = { role: 'super_admin' };
      erpStore.selectBranchForOverview(BR_A, 'Super Admin', 'super_admin');
      expect(erpStore.activeBranchId).toBe(BR_A);
      expect(erpStore.openedBranchId).toBeNull();

      // 3. Attempting to post a Sale or Purchase in View-Only Mode MUST BE BLOCKED!
      await expect(
        erpStore.postSalesInvoice(
          {
            invoiceNumber: 'INV-VIEW-BLOCKED',
            branchId: BR_A,
            saleDate: today,
            type: 'accessory',
            customerId: CUST_A,
            customerName: 'Rashid Customer',
            items: [
              {
                itemId: ACC_A,
                nameEn: 'MagSafe Power Bank',
                barcode: 'ADM-1001',
                quantity: 1,
                unitPrice: 200,
                purchaseCost: 100,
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
            employeeName: 'Super Admin',
            createdBy: 'Super Admin',
          },
          'Super Admin',
          'super_admin'
        )
      ).rejects.toThrow(/View-Only Overview Mode/i);

      // 4. OPEN BRANCH (Full Working Mode) unlocks writes strictly for BR_A
      erpStore.openBranchWorkspace(BR_A, 'Super Admin', 'super_admin');
      expect(erpStore.openedBranchId).toBe(BR_A);

      // Cross-branch write to BR_B while working inside BR_A MUST BE BLOCKED!
      await expect(
        erpStore.postPurchaseInvoice(
          {
            invoiceNumber: 'PUR-CROSS-BLOCKED',
            branchId: BR_B,
            purchaseDate: today,
            type: 'accessory',
            partyId: SUP_A,
            partyName: 'Al Noor Wholesale',
            items: [
              {
                itemId: ACC_A,
                nameEn: 'MagSafe Power Bank',
                barcode: 'ADM-1001',
                quantity: 2,
                unitPrice: 100,
                supplierCost: 100,
                sellingPrice: 200,
                discount: 0,
                total: 200,
              },
            ],
            subtotal: 200,
            discount: 0,
            tax: 0,
            totalAmount: 200,
            paymentMethod: 'cash',
            paidAmount: 200,
            balance: 0,
            status: 'posted',
            employeeName: 'Super Admin',
            createdBy: 'Super Admin',
          },
          'Super Admin',
          'super_admin'
        )
      ).rejects.toThrow(/Branch Working Mode Lock/i);

      // Valid write inside opened BR_A succeeds!
      await erpStore.postPurchaseInvoice(
        {
          invoiceNumber: 'PUR-BR-A-OK',
          branchId: BR_A,
          purchaseDate: today,
          type: 'accessory',
          partyId: SUP_A,
          partyName: 'Al Noor Wholesale',
          items: [
            {
              itemId: ACC_A,
              nameEn: 'MagSafe Power Bank',
              barcode: 'ADM-1001',
              quantity: 5,
              unitPrice: 100,
              supplierCost: 100,
              sellingPrice: 200,
              discount: 0,
              total: 500,
            },
          ],
          subtotal: 500,
          discount: 0,
          tax: 0,
          totalAmount: 500,
          paymentMethod: 'cash',
          paidAmount: 500,
          balance: 0,
          status: 'posted',
          employeeName: 'Super Admin',
          createdBy: 'Super Admin',
        },
        'Super Admin',
        'super_admin'
      );

      // 5. All Branches Overview aggregates accurately & lists all 3 dynamic branches
      const overview = getAllBranchesOverviewSummary(today, monthKey);
      expect(overview.branches).toHaveLength(3);
      expect(overview.branches.some((b) => b.branchName === 'Bloom New Magic')).toBe(true);
      expect(overview.totalPurchase).toBe(500);
      expect(overview.branches.find((b) => b.branchId === BR_A)?.todayPurchase).toBe(500);
      expect(overview.branches.find((b) => b.branchId === BR_B)?.todayPurchase).toBe(0);

      // 6. Exiting branch returns to View-Only Overview Mode
      erpStore.closeBranchWorkspace('super_admin');
      expect(erpStore.openedBranchId).toBeNull();
      expect(erpStore.activeBranchId).toBe('ALL');
    } finally {
      (erpStore as unknown as { sessionScope: Record<string, unknown> }).sessionScope = {};
      erpStore.openedBranchId = prevOpened;
    }
  });
});
