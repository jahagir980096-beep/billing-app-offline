import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { buildCashClosingPayloadFromContext } from '../../components/CashClosingPrintModal';

describe('MY ERP SHOP — Mobile Repairing Billing Isolation, Cash Closing 0.50 QAR Sync & Print Lock, Software Update Fix', () => {
  const ROOT = process.cwd();

  it('MobileRepairingView embeds scoped Repairing POS (categoryScope="service") and never routes to Main POS All Bills', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/MobileRepairingView.tsx'), 'utf8');
    expect(src).toContain('categoryScope="service"');
    expect(src).toContain('initialDepartment="service"');
    expect(src).toContain("setActiveTab('billing')");
    expect(src).not.toContain("onNavigateModule('sales_billing')");
  });

  it('strictly isolates Mobile Repairing bills (old & new) from Mobile & Watch bills while keeping Main POS (all) untouched', () => {
    const prevSales = erpStore.sales;
    const prevBranches = erpStore.branches;
    const branchId = 'br-iso-test';
    try {
      erpStore.branches = [
        { id: branchId, name: 'Magic Phone', shopName: 'Magic Phone', isActive: true } as any,
      ];
      erpStore.sales = [
        {
          id: 'sale-rep-old',
          branchId,
          invoiceNumber: 'INV-REP-OLD',
          saleDate: '2025-10-01',
          type: 'service',
          category: 'repairing',
          customerName: 'Repair Customer Old',
          items: [{ itemId: 'rep-1', itemType: 'accessory', category: 'repairing', nameEn: 'iPhone 13 LCD Replace', quantity: 1, unitPrice: 250, total: 250 }],
          grandTotal: 250,
          paidAmount: 250,
          balance: 0,
          paymentMethod: 'cash',
          status: 'posted',
        } as any,
        {
          id: 'sale-mob-1',
          branchId,
          invoiceNumber: 'INV-MOB-1',
          saleDate: '2026-12-07',
          type: 'mobile',
          category: 'mobile',
          customerName: 'Mobile Customer',
          items: [{ itemId: 'mob-1', itemType: 'mobile', category: 'mobile', nameEn: 'Samsung Galaxy A15', quantity: 1, unitPrice: 500, total: 500 }],
          grandTotal: 500,
          paidAmount: 500,
          balance: 0,
          paymentMethod: 'cash',
          status: 'posted',
        } as any,
        {
          id: 'sale-wat-1',
          branchId,
          invoiceNumber: 'INV-WAT-1',
          saleDate: '2026-12-07',
          type: 'watch',
          category: 'watch',
          customerName: 'Watch Customer',
          items: [{ itemId: 'wat-1', itemType: 'watch', category: 'watch', nameEn: 'Casio G-Shock', quantity: 1, unitPrice: 300, total: 300 }],
          grandTotal: 300,
          paidAmount: 300,
          balance: 0,
          paymentMethod: 'cash',
          status: 'posted',
        } as any,
      ];

      // Mobile Repairing sees ONLY Repairing bills (old & new)
      const repBills = erpStore.getSalesByCategory('service', branchId);
      expect(repBills.map((s) => s.id)).toEqual(['sale-rep-old']);

      // Mobile sees ONLY Mobile bills
      const mobBills = erpStore.getSalesByCategory('mobile', branchId);
      expect(mobBills.map((s) => s.id)).toEqual(['sale-mob-1']);

      // Watch sees ONLY Watch bills
      const watBills = erpStore.getSalesByCategory('watch', branchId);
      expect(watBills.map((s) => s.id)).toEqual(['sale-wat-1']);

      // Main POS ('all') sees ALL bills untouched
      const allBills = erpStore.getSalesByCategory('all', branchId);
      expect(allBills).toHaveLength(3);
    } finally {
      erpStore.sales = prevSales;
      erpStore.branches = prevBranches;
    }
  });

  it('reconciles closed DailyCashRecord legacy fractional cardSalesNet (671.50 -> 672) to match Invoice whole-QAR ATM Card Net', () => {
    const prevSales = erpStore.sales;
    const prevBranches = erpStore.branches;
    const branchId = 'br-cc-sync';
    const testDate = '2026-12-07';
    try {
      erpStore.branches = [
        { id: branchId, name: 'Magic Phone', shopName: 'Magic Phone', isActive: true } as any,
      ];
      erpStore.sales = [
        {
          id: 'sale-card-700',
          branchId,
          invoiceNumber: 'INV-CARD-700',
          saleDate: testDate,
          type: 'mobile',
          category: 'mobile',
          customerName: 'Card Buyer',
          items: [{ itemId: 'm1', itemType: 'mobile', nameEn: 'Phone 700', quantity: 1, unitPrice: 700, total: 700 }],
          subtotal: 700,
          discount: 0,
          grandTotal: 700,
          paidAmount: 700,
          balance: 0,
          paymentMethod: 'card',
          cardGrossAmount: 700,
          cardFeePercent: 2.5,
          cardFeeAmount: 17.5,
          cardServiceChargeAmount: 1,
          cardTipsAmount: 10,
          cardNetAmount: 671.5,
          status: 'posted',
        } as any,
      ];

      // Closed record saved earlier with pre-rounding 671.50
      const legacyClosedRec = {
        id: 'dcr-legacy-700',
        branchId,
        date: testDate,
        closingCategory: 'all',
        shiftSlot: 'full_day',
        status: 'closed',
        isLocked: true,
        openingCash: 0,
        cashSales: 0,
        customerPayments: 0,
        cashExpenses: 0,
        supplierPayments: 0,
        expectedClosingCash: 0,
        cardSalesTotal: 700,
        cardFeeTotal: 17.5,
        cardServiceChargeTotal: 1,
        cardTipsTotal: 10,
        cardSalesNet: 671.5,
      } as any;

      const payload = buildCashClosingPayloadFromContext({
        record: legacyClosedRec,
        branchId,
        date: testDate,
        category: 'all',
        shiftSlot: 'full_day',
      });

      expect(payload.cardSalesTotal).toBe(700);
      expect(payload.cardSalesNet).toBe(672);
      expect(payload.cardFeeTotal).toBe(17);
      expect(payload.cardServiceChargeTotal).toBe(1);
      expect(payload.cardTipsTotal).toBe(10);
    } finally {
      erpStore.sales = prevSales;
      erpStore.branches = prevBranches;
    }
  });

  it('CashClosingPrintModal locks A4/A5 CSS (table-layout: fixed, white-space: nowrap, print-color-adjust: exact) for identical Preview & Print', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/CashClosingPrintModal.tsx'), 'utf8');
    expect(src).toContain('table-layout: fixed;');
    expect(src).toContain('white-space: nowrap;');
    expect(src).toContain('print-color-adjust: exact !important;');
  });

  it('Software Update prefers verified Firebase Hosting Online ZIP, persists online-zip method, and includes Windows lock-safe swap fallback', () => {
    const appUpd = fs.readFileSync(path.join(ROOT, 'src/services/appUpdateService.ts'), 'utf8');
    expect(appUpd).toContain('return downloadAndInstallOnlineZipUpdate();');
    expect(appUpd).toContain('bridge.updater.restartApp');

    const mainCjs = fs.readFileSync(path.join(ROOT, 'electron/main.cjs'), 'utf8');
    expect(mainCjs).toContain("method: 'online-zip'");

    const offCjs = fs.readFileSync(path.join(ROOT, 'electron/offlineUpdater.cjs'), 'utf8');
    expect(offCjs).toContain("method: isOnlineZip ? 'online-zip' : (options?.method || 'offline-zip')");
    expect(offCjs).toContain("const historyMethod = isOnlineZip ? 'online' : (options?.method || 'offline-zip')");
    expect(offCjs).toContain('fs.cpSync(srcPath, destPath');
  });

  it('MobileRepairingView defaults to full-page Repairing Billing (POS) right at the top without bulky header/KPI cards', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/MobileRepairingView.tsx'), 'utf8');
    expect(src).toContain("useState<'billing' | 'items' | 'purchases' | 'stock' | 'sales'>('billing')");
    expect(src).toContain("{activeTab !== 'billing' && (");
  });

  it('syncs legacy fractional ATM Card cashbook entries (671.50 -> 672) in both historicalDataMigration and FinancialsView', async () => {
    const { runHistoricalDataAutoMigration } = await import('../historicalDataMigration');
    const mockStore: any = {
      branches: [{ id: 'br-1', name: 'Magic Phone', isActive: true }],
      sales: [
        {
          id: 'sale-14',
          branchId: 'br-1',
          invoiceNumber: 'INV-QA-2026-0014',
          paymentMethod: 'card',
          grandTotal: 700,
          paidAmount: 700,
          cardGrossAmount: 700,
          cardFeePercent: 2.5,
          cardFeeAmount: 17.5,
          cardServiceChargeAmount: 1,
          cardTipsAmount: 10,
          cardNetAmount: 671.5,
        },
      ],
      heldInvoices: [],
      purchases: [],
      parties: [],
      mobilePhones: [],
      watches: [],
      accessories: [],
      stockBatches: [],
      cashbook: [
        {
          id: 'cb-14',
          branchId: 'br-1',
          type: 'cash_in',
          category: 'sale',
          paymentMethod: 'card',
          referenceId: 'sale-14',
          amount: 671.5,
          description:
            'Card Sale INV-QA-2026-0014 (Customer Paid 700.00 | Fee 2.5% = 17.50 + Service 1.00 + Tips 10.00 (Driver) + Adj 0.00 -> Shop Net 671.50)',
        },
      ],
      dailyCashRecords: [],
      importLogs: [],
      resolveCanonicalBranchId: (b?: string | null) => b || 'br-1',
    };
    runHistoricalDataAutoMigration(mockStore);
    expect(mockStore.sales[0].cardNetAmount).toBe(672);
    expect(mockStore.cashbook[0].amount).toBe(672);
    expect(mockStore.cashbook[0].description).toContain('Fee 2.5% = 17.00');
    expect(mockStore.cashbook[0].description).toContain('Shop Net 672.00');

    const finSrc = fs.readFileSync(path.join(ROOT, 'src/components/FinancialsView.tsx'), 'utf8');
    expect(finSrc).toContain('erpStore.getSaleCardBreakdown(linkedSale)');
  });

  it('strictly enforces Super Admin granted module access with zero hardcoded fallbacks in Sidebar and Dashboard', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'src/components/DashboardView.tsx'), 'utf8');
    const empSrc = fs.readFileSync(path.join(ROOT, 'src/components/EmployeeManagementView.tsx'), 'utf8');

    // App.tsx passes canAccess to DashboardView and removes loose implicit module bypasses
    expect(appSrc).toContain('canAccess={canAccess}');
    expect(appSrc).toContain('Strict Super Admin enforcement: only modules explicitly granted in allowedModules are shown');
    expect(appSrc).not.toContain("if (key === 'backup_restore') {\n      return currentUser.role !== 'driver';");
    expect(appSrc).not.toContain("currentUser.role === 'salesman' ||\n        currentUser.allowedModules?.includes('recharge_management')");
    expect(appSrc).toContain("mobile_sales: 'mobile_accessories'");
    expect(appSrc).toContain("watch_sales: 'watch_module'");

    // DashboardView uses canAccess prop and has zero hardcoded defaultStaffMods fallback
    expect(dashSrc).toContain('canAccess?: (moduleId: ModuleId) => boolean;');
    expect(dashSrc).not.toContain('defaultStaffMods');
    expect(dashSrc).toContain("canOpenModule('sales_billing')");
    expect(dashSrc).toContain("canOpenModule('daily_cash')");
    expect(dashSrc).toContain("canOpenModule('driver_collection')");

    // Super Admin employee permission checkboxes include every operational module
    expect(empSrc).toContain("id: 'barcode_mgmt'");
    expect(empSrc).toContain("id: 'party_statement'");
    expect(empSrc).toContain("id: 'recharge_management'");
    expect(empSrc).toContain("id: 'warranty_diary'");
  });

  it('provides Card Print Choice Popup (Customer Copy / Shop Copy / Both Separate) and prints Both as two separate sequential jobs', () => {
    const invSrc = fs.readFileSync(path.join(ROOT, 'src/components/InvoiceModal.tsx'), 'utf8');
    const dpSrc = fs.readFileSync(path.join(ROOT, 'src/utils/directPrint.ts'), 'utf8');

    // directPrint supports onAfterPrint for sequential separate jobs
    expect(dpSrc).toContain('onAfterPrint?: () => void;');
    expect(dpSrc).toContain('options.onAfterPrint?.()');

    // InvoiceModal has Both (Separate) selector option + Card Copy Print Choice Popup
    expect(invSrc).toContain("label: t('Both (Separate)')");
    expect(invSrc).toContain("t('Select Card Receipt Print Copy')");
    expect(invSrc).toContain("t('Customer Copy (Single)')");
    expect(invSrc).toContain("t('Shop Copy (Single)')");
    expect(invSrc).toContain("t('Both Copies (Separate)')");

    // Sequential separate printing (Customer Copy job 1 -> onAfterPrint -> Shop Copy job 2)
    expect(invSrc).toContain("triggerPrintWithCopyMode('customer', false, () => {");
    expect(invSrc).toContain("triggerPrintWithCopyMode('shop', false, () => {");
  });

  it('displays ONLINE for Online Update ZIP history even with older app.asar, adds Software Updates & About to Supervisor/Driver Portals, and syncs README.md', () => {
    const offCjs = fs.readFileSync(path.join(ROOT, 'electron/offlineUpdater.cjs'), 'utf8');
    expect(offCjs).toContain("(installedMeta?.method === 'offline-zip' || installedMeta?.method === 'online-zip')");

    const appUpd = fs.readFileSync(path.join(ROOT, 'src/services/appUpdateService.ts'), 'utf8');
    expect(appUpd).toContain('recordOnlineZipInstalledVersion');
    expect(appUpd).toContain('isOnlineZipInstalledVersion');

    const updPanel = fs.readFileSync(path.join(ROOT, 'src/components/DesktopUpdatesPanel.tsx'), 'utf8');
    expect(updPanel).toContain('isOnlineZipInstalledVersion(item.toVersion)');
    expect(updPanel).toContain('Online Update ZIP v${item.toVersion}');

    const supSrc = fs.readFileSync(path.join(ROOT, 'src/components/SupervisorStorePortalView.tsx'), 'utf8');
    expect(supSrc).toContain("id: 'software_updates'");
    expect(supSrc).toContain("id: 'about_me'");
    expect(supSrc).toContain('<DesktopUpdatesPanel currentUser={currentUser} />');
    expect(supSrc).toContain('<AboutMeView');
    expect(supSrc).toContain('portalContext="supervisor"');

    const drvSrc = fs.readFileSync(path.join(ROOT, 'src/components/DriverPortalView.tsx'), 'utf8');
    expect(drvSrc).toContain("id: 'software_updates'");
    expect(drvSrc).toContain("id: 'about_me'");
    expect(drvSrc).toContain('<DesktopUpdatesPanel currentUser={currentUser} />');
    expect(drvSrc).toContain('<AboutMeView');
    expect(drvSrc).toContain('portalContext="driver"');

    const vmSrc = fs.readFileSync(path.join(ROOT, 'scripts/version-manager.mjs'), 'utf8');
    expect(vmSrc).toContain('Latest Updates & Release Changelog');
  });

  it('auto-heals legacy mislabeled online-update-*.zip history rows to online while preserving genuine USB offline-zip rows', () => {
    const os = require('node:os');
    const { createRequire } = require('node:module');
    const req = createRequire(__filename);
    const { getInstalledUpdateState } = req(path.join(ROOT, 'electron/offlineUpdater.cjs'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'myerp-online-zip-heal-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'live-app', 'dist'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'live-app', 'dist', 'index.html'), '<!doctype html><html></html>', 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'installed-version.json'),
        JSON.stringify({
          version: '1.10.5',
          buildNumber: '20261224.1105',
          releaseDate: '2026-12-24',
          method: 'offline-zip',
          sourceFile: 'online-update-1766611458000.zip',
          restartRequired: false,
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(tmpDir, 'update-history.json'),
        JSON.stringify([
          {
            id: 'h-online-1',
            timestamp: '2026-12-25T00:24:18.000Z',
            method: 'offline-zip',
            fromVersion: '1.10.4',
            fromBuildNumber: '20261224.1104',
            toVersion: '1.10.5',
            toBuildNumber: '20261224.1105',
            status: 'installed',
            fileName: 'online-update-1766611458000.zip',
            message: 'Offline ZIP v1.10.5 (Build 20261224.1105) installed and verified.',
            rolledBack: false,
          },
          {
            id: 'h-usb-1',
            timestamp: '2026-12-21T20:19:33.000Z',
            method: 'offline-zip',
            fromVersion: '1.0.20',
            fromBuildNumber: '20261220.120',
            toVersion: '1.0.23',
            toBuildNumber: '20261221.123',
            status: 'installed',
            fileName: 'MY-ERP-SHOP-v1.0.23-offline-update.zip',
            message: 'Offline ZIP v1.0.23 (Build 20261221.123) installed and verified.',
            rolledBack: false,
          },
        ]),
        'utf8',
      );

      const state = getInstalledUpdateState(tmpDir, {
        version: '1.10.3',
        buildNumber: '20261223.1103',
      });

      expect(state.lastUpdateMethod).toBe('online');
      expect(state.history[0].method).toBe('online');
      expect(state.history[0].message).toContain('Online Update ZIP v1.10.5');
      expect(state.history[1].method).toBe('offline-zip');
      expect(state.history[1].message).toContain('Offline ZIP v1.0.23');

      const persisted = JSON.parse(fs.readFileSync(path.join(tmpDir, 'update-history.json'), 'utf8'));
      expect(persisted[0].method).toBe('online');
      expect(persisted[1].method).toBe('offline-zip');

      const persistedMeta = JSON.parse(fs.readFileSync(path.join(tmpDir, 'installed-version.json'), 'utf8'));
      expect(persistedMeta.method).toBe('online-zip');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
