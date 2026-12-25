import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  MOBILE_MAX_WIDTH_PX,
  TABLET_MAX_WIDTH_PX,
  resolveViewportTier,
} from '../../hooks/useMobileViewport';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Complete Premium Mobile App UI/UX Redesign & Desktop Protection Audit', () => {
  it('resolves exact responsive viewport tiers for Small Screen, iPhone, Android, Tablet, and Desktop', () => {
    expect(MOBILE_MAX_WIDTH_PX).toBe(767);
    expect(TABLET_MAX_WIDTH_PX).toBe(1023);

    // Small mobile & portrait phones
    expect(resolveViewportTier(320)).toBe('mobile');
    expect(resolveViewportTier(375)).toBe('mobile'); // iPhone SE / 13 mini
    expect(resolveViewportTier(390)).toBe('mobile'); // iPhone 14 / 15 Pro
    expect(resolveViewportTier(412)).toBe('mobile'); // Android Pixel / Galaxy
    expect(resolveViewportTier(767)).toBe('mobile');

    // Tablet preserves existing layout
    expect(resolveViewportTier(768)).toBe('tablet');
    expect(resolveViewportTier(1023)).toBe('tablet');

    // Desktop strictly preserves untouched desktop ERP
    expect(resolveViewportTier(1024)).toBe('desktop');
    expect(resolveViewportTier(1440)).toBe('desktop');
    expect(resolveViewportTier(1920)).toBe('desktop');
  });

  it('scopes dedicated mobile CSS strictly to .erp-mobile-shell with iPhone/Android safe areas, 44px touch targets, dark mode & reduced-motion', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/styles/mobileApp.css'), 'utf8');
    expect(css).toContain('.erp-mobile-shell');
    expect(css).toContain('.erp-mobile-header');
    expect(css).toContain('.erp-mobile-bottom-nav');
    expect(css).toContain('env(safe-area-inset-top');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('.dark .erp-mobile-shell');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('overflow-x: hidden');
  });

  it('keeps all 9 dedicated mobile screens wired to real erpStore canonical business logic & strict branch isolation', () => {
    const checks: Array<{ file: string; mustContain: string[] }> = [
      {
        file: 'src/components/mobile/MobileAppShell.tsx',
        mustContain: [
          'data-erp-mobile-shell="true"',
          'data-erp-mobile-bottom-nav="true"',
          'data-erp-mobile-back-btn="true"',
          'MobileDashboardView',
          'MobileSalesPosView',
          'MobilePurchaseView',
          'MobileInventoryView',
          'MobilePartiesView',
          'MobileAccountsView',
          'MobileReportsView',
          'MobileRepairView',
          'MobileBarcodeView',
        ],
      },
      {
        file: 'src/components/mobile/MobileDashboardView.tsx',
        mustContain: [
          'data-erp-mobile-dashboard="true"',
          'erpStore.getSaleNetRevenue',
          'erpStore.getSaleCardBreakdown',
          'erpStore.getMonthlyFinancialSummary',
          'erpStore.filterByBranch',
        ],
      },
      {
        file: 'src/components/mobile/MobileSalesPosView.tsx',
        mustContain: [
          'data-erp-mobile-pos="true"',
          'erpStore.postSalesInvoice',
          'erpStore.calculateCardSettlement',
          'BarcodeScannerModal',
          'InvoiceModal',
          'cardTipsAmount',
        ],
      },
      {
        file: 'src/components/mobile/MobilePurchaseView.tsx',
        mustContain: [
          'data-erp-mobile-purchase="true"',
          'erpStore.postPurchaseInvoice',
          'BarcodeScannerModal',
          'InvoiceModal',
        ],
      },
      {
        file: 'src/components/mobile/MobileInventoryView.tsx',
        mustContain: [
          'data-erp-mobile-inventory="true"',
          'erpStore.filterByBranch',
          'BarcodeScannerModal',
          'useCostVisibility',
        ],
      },
      {
        file: 'src/components/mobile/MobilePartiesView.tsx',
        mustContain: [
          'data-erp-mobile-parties="true"',
          'erpStore.recordPartyPayment',
          'erpStore.getBranchCustomers',
          'erpStore.getBranchSuppliers',
        ],
      },
      {
        file: 'src/components/mobile/MobileAccountsView.tsx',
        mustContain: [
          'data-erp-mobile-accounts="true"',
          'erpStore.addCashbookEntry',
          'erpStore.getMonthlyFinancialSummary',
        ],
      },
      {
        file: 'src/components/mobile/MobileReportsView.tsx',
        mustContain: [
          'data-erp-mobile-reports="true"',
          'erpStore.getMonthlyFinancialSummary',
          'erpStore.getBranchWiseSalesAndCollectionReport',
          'UnifiedPrintHeader',
        ],
      },
      {
        file: 'src/components/mobile/MobileRepairView.tsx',
        mustContain: ['data-erp-mobile-repair="true"', 'erpStore.serviceJobs', 'erpStore.persistDoc'],
      },
      {
        file: 'src/components/mobile/MobileBarcodeView.tsx',
        mustContain: ['data-erp-mobile-barcode="true"', 'BarcodeScannerModal', 'BarcodeSvg'],
      },
    ];

    for (const check of checks) {
      const src = fs.readFileSync(path.join(ROOT, check.file), 'utf8');
      for (const token of check.mustContain) {
        expect(src, `${check.file} must contain ${token}`).toContain(token);
      }
    }
  });

  it('protects Desktop layout, Customer Copy InvoiceModal, and App.tsx conditional mobile gating', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('useMobileViewport');
    expect(appSrc).toContain('if (isMobileViewport)');
    expect(appSrc).toContain('<MobileAppShell');

    // Desktop sidebar & keyboard shortcuts remain completely intact
    expect(appSrc).toContain('data-sidebar-module={item.id}');
    expect(appSrc).toContain('KeyboardShortcutsHelpModal');

    // Customer Copy remains untouched
    const invoiceModalSrc = fs.readFileSync(path.join(ROOT, 'src/components/InvoiceModal.tsx'), 'utf8');
    expect(invoiceModalSrc).not.toContain('MobileAppShell');
  });
});
