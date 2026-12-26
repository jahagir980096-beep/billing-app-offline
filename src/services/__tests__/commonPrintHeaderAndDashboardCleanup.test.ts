import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import {
  renderCommonPrintHeaderHtml,
  resolveCommonPrintHeaderData,
} from '../../utils/commonPrintHeader';
import { POS_ONLY_MODULES } from '../../utils/keyboardShortcuts';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Centralized Common Invoice Header, Shop Access Print, Dashboard Cleanup & Alt+S Fix', () => {
  it('dynamically resolves each branch header (existing & newly created future branches) with zero cross-branch leakage', () => {
    const origBranches = [...erpStore.branches];
    try {
      erpStore.branches = [
        {
          id: 'br-magic',
          name: 'Magic Phone',
          shopName: 'Magic Phone',
          shopNameAr: 'ماجيك فون',
          branchCode: 'MP-01',
          address: 'Al Shahaniya Street 1',
          phone: '+97433001111',
          taxGstNumber: 'CR-1001',
          isActive: true,
        } as any,
        {
          id: 'br-bluemax',
          name: 'Blue Max',
          shopName: 'Blue Max',
          shopNameAr: 'بلو ماكس',
          branchCode: 'BM-02',
          address: 'Doha Plaza Mall',
          phone: '+97433002222',
          taxGstNumber: 'CR-2002',
          isActive: true,
        } as any,
        {
          id: 'br-future-new',
          name: 'Al Wakrah Smart Hub',
          shopName: 'Al Wakrah Smart Hub',
          branchCode: 'AW-09',
          address: 'Al Wakrah Souq',
          phone: '+97433009999',
          taxGstNumber: 'CR-9009',
          isActive: true,
        } as any,
      ];

      const magic = resolveCommonPrintHeaderData('br-magic');
      const blueMax = resolveCommonPrintHeaderData('br-bluemax');
      const future = resolveCommonPrintHeaderData('br-future-new');

      expect(magic.shopNameEn).toBe('Magic Phone');
      expect(magic.shopNameAr).toBe('ماجيك فون');
      expect(magic.address).toBe('Al Shahaniya Street 1');
      expect(magic.phone).toBe('+97433001111');
      expect(magic.crNumber).toBe('CR-1001');

      expect(blueMax.shopNameEn).toBe('Blue Max');
      expect(blueMax.shopNameAr).toBe('بلو ماكس');
      expect(blueMax.address).toBe('Doha Plaza Mall');
      expect(blueMax.phone).toBe('+97433002222');
      expect(blueMax.crNumber).toBe('CR-2002');
      // Strict branch isolation: zero Magic Phone leakage in Blue Max
      expect(blueMax.shopNameEn).not.toContain('Magic Phone');
      expect(blueMax.address).not.toContain('Shahaniya');

      // Newly created future branch automatically resolves dynamically
      expect(future.shopNameEn).toBe('Al Wakrah Smart Hub');
      expect(future.branchTitle).toBe('Al Wakrah Smart Hub');
      expect(future.address).toBe('Al Wakrah Souq');
      expect(future.phone).toBe('+97433009999');
      expect(future.crNumber).toBe('CR-9009');
    } finally {
      erpStore.branches = origBranches;
    }
  });

  it('renders identical Sales Invoice Maroon Masthead for A4/A5 and centered bilingual header for Thermal 58/76/80mm', () => {
    const sample = {
      branchId: 'br-test',
      shopNameEn: 'Bloom New Magic',
      shopNameAr: 'بلوم نيو ماجيك',
      branchTitle: 'Bloom New Magic',
      branchCode: 'BNM-03',
      showBranchSubtitle: false,
      address: 'Al Rayyan Road, Doha',
      addressAr: '',
      phone: '+97455123456',
      crNumber: 'CR-3003',
      logoUrl: '',
    };

    const a4Html = renderCommonPrintHeaderHtml(sample, {
      layout: 'a4',
      documentTitle: 'SHOP ACCESS RECEIPT',
      documentSubtitle: 'Official Voucher',
    });
    expect(a4Html).toContain('data-erp-common-invoice-header="true"');
    expect(a4Html).toContain('#781239');
    expect(a4Html).toContain('بلوم نيو ماجيك');
    expect(a4Html).toContain('Bloom New Magic');
    expect(a4Html).toContain('Al Rayyan Road, Doha');
    expect(a4Html).toContain('Tel: +97455123456');
    expect(a4Html).toContain('CR: CR-3003');

    const thermal58Html = renderCommonPrintHeaderHtml(sample, {
      layout: 'thermal58',
      documentTitle: 'DAILY CASH CLOSING',
    });
    expect(thermal58Html).toContain('data-erp-common-invoice-header="true"');
    expect(thermal58Html).toContain('بلوم نيو ماجيك');
    expect(thermal58Html).toContain('Bloom New Magic');
    expect(thermal58Html).toContain('Mob No: +97455123456');
    expect(thermal58Html).toContain('DAILY CASH CLOSING');
  });

  it('wires centralized Common Invoice Header across Shop Access Print, Daily Closing Print, and UnifiedPrintHeader', () => {
    const shopAccessSrc = fs.readFileSync(path.join(ROOT, 'src/components/ShopMoneyExcessPrintModal.tsx'), 'utf8');
    const cashClosingSrc = fs.readFileSync(path.join(ROOT, 'src/components/CashClosingPrintModal.tsx'), 'utf8');
    const unifiedHeaderSrc = fs.readFileSync(path.join(ROOT, 'src/components/UnifiedPrintHeader.tsx'), 'utf8');

    expect(shopAccessSrc).toContain('resolveCommonPrintHeaderData');
    expect(shopAccessSrc).toContain('renderCommonPrintHeaderHtml');
    expect(shopAccessSrc).toContain("t('Total Amount')");
    expect(shopAccessSrc).toContain("t('Authorized Sign & Shop Stamp')");

    expect(cashClosingSrc).toContain('resolveCommonPrintHeaderData(data.targetBranchId');
    expect(cashClosingSrc).toContain('renderCommonPrintHeaderHtml(commonHeader');

    expect(unifiedHeaderSrc).toContain('resolveCommonPrintHeaderData(branchId)');
    expect(unifiedHeaderSrc).toContain('UNIFIED_PRINT_THEME.accentColor');
  });

  it('removes duplicate bottom Sales/Purchase Department Operations section from DashboardView while preserving top Quick Functions & Cash Summary', () => {
    const dashSrc = fs.readFileSync(path.join(ROOT, 'src/components/DashboardView.tsx'), 'utf8');

    expect(dashSrc).not.toContain('Department Operations — Sales Always First');
    expect(dashSrc).toContain('Branch Quick Functions');
    expect(dashSrc).toContain('Daily Branch Cash Summary');
  });

  it('fixes Alt+S to open Sales Invoice outside POS (Browser + Electron, skips inputs, opens active branch) and complete sale inside POS (including mobile_repairing)', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    const posSrc = fs.readFileSync(path.join(ROOT, 'src/components/SalesBillingView.tsx'), 'utf8');
    const mainCjs = fs.readFileSync(path.join(ROOT, 'electron/main.cjs'), 'utf8');

    expect(POS_ONLY_MODULES.has('mobile_repairing')).toBe(true);
    expect(POS_ONLY_MODULES.has('sales_billing')).toBe(true);
    expect(appSrc).toContain('!isEditableElement(e.target)');
    expect(appSrc).toContain('openSalesInvoiceRef.current()');
    expect(appSrc).toContain("executeNavigate('sales_billing');");
    expect(appSrc).toContain("handleNavigate('sales_billing');");
    expect(posSrc).toContain("if (tab !== 'pos') {\n        setTab('pos');");
    expect(mainCjs).toContain("mainWindow.webContents.on('before-input-event'");
    expect(mainCjs).toContain('mainWindow.setMenuBarVisibility(false)');
  });

  it('enforces a single centralized Unified Print Layout Design System across all printable ERP modules', () => {
    const styleSrc = fs.readFileSync(path.join(ROOT, 'src/services/unifiedPrintStyleService.ts'), 'utf8');
    const atmSrc = fs.readFileSync(path.join(ROOT, 'src/components/AtmCardClosingReceivePanel.tsx'), 'utf8');
    const driverSrc = fs.readFileSync(path.join(ROOT, 'src/components/DriverCollectionView.tsx'), 'utf8');
    const partiesSrc = fs.readFileSync(path.join(ROOT, 'src/components/PartiesView.tsx'), 'utf8');
    const repairSrc = fs.readFileSync(path.join(ROOT, 'src/components/RepairServiceView.tsx'), 'utf8');
    const rechargeSrc = fs.readFileSync(path.join(ROOT, 'src/components/RechargePrintModal.tsx'), 'utf8');
    const warrantySrc = fs.readFileSync(path.join(ROOT, 'src/utils/warrantyDiaryPrint.ts'), 'utf8');
    const invoiceSrc = fs.readFileSync(path.join(ROOT, 'src/components/InvoiceModal.tsx'), 'utf8');

    expect(styleSrc).toContain('export const UNIFIED_PRINT_THEME');
    expect(styleSrc).toContain('export function buildCommonPrintLayoutCss');
    expect(styleSrc).toContain('.erp-common-print-doc');
    expect(styleSrc).toContain('.erp-common-print-thermal');

    expect(atmSrc).toContain('renderCommonPrintHeaderHtml');
    expect(atmSrc).toContain('renderCommonPrintFooterHtml');
    expect(atmSrc).toContain('printHtmlInHiddenIframe');
    expect(atmSrc).not.toContain("window.open('', '_blank'");

    expect(driverSrc).toContain('<UnifiedPrintHeader');
    expect(driverSrc).toContain('<UnifiedPrintFooter');
    expect(driverSrc).toContain('erp-common-print-doc');

    expect(partiesSrc).toContain('<UnifiedPrintHeader');
    expect(partiesSrc).toContain('<UnifiedPrintFooter');
    expect(partiesSrc).toContain('erp-common-print-doc');

    expect(repairSrc).toContain('<UnifiedPrintHeader');
    expect(repairSrc).toContain('erp-common-print-thermal');
    expect(repairSrc).toContain('erp-common-print-doc');

    expect(rechargeSrc).toContain('layout="thermal"');
    expect(rechargeSrc).not.toContain('Courier New');

    expect(warrantySrc).toContain('buildCommonPrintLayoutCss');
    expect(warrantySrc).not.toContain('Consolas');

    expect(invoiceSrc).toContain('erp-common-print-doc');
    expect(invoiceSrc).toContain('erp-common-print-thermal');
  });

  it('removes Manager Name & Branch Email, adds auto-Arabic Address & per-branch custom starting barcode serials, and unifies print headers with active font', () => {
    const branchMgmtSrc = fs.readFileSync(path.join(ROOT, 'src/components/BranchManagementView.tsx'), 'utf8');
    const commonHeaderSrc = fs.readFileSync(path.join(ROOT, 'src/utils/commonPrintHeader.ts'), 'utf8');
    const unifiedHeaderSrc = fs.readFileSync(path.join(ROOT, 'src/components/UnifiedPrintHeader.tsx'), 'utf8');
    const invoiceSrc = fs.readFileSync(path.join(ROOT, 'src/components/InvoiceModal.tsx'), 'utf8');
    const epsonSrc = fs.readFileSync(path.join(ROOT, 'src/services/epsonTmU220Engine.ts'), 'utf8');

    // Manager Name & Branch Email removed from Create & Edit forms
    expect(branchMgmtSrc).not.toContain("t('Manager Name')");
    expect(branchMgmtSrc).not.toContain("t('Branch Email')");

    // Auto-Arabic Address + Custom Branch Barcode Starting Number present in Create & Edit forms
    expect(branchMgmtSrc).toContain('data-testid="create-branch-barcode-start"');
    expect(branchMgmtSrc).toContain('data-testid="edit-branch-barcode-start"');
    expect(branchMgmtSrc).toContain('data-testid="create-branch-address-ar"');
    expect(branchMgmtSrc).toContain('data-testid="edit-branch-address-ar"');

    // Unified Print Header carries addressAr and active global print font everywhere
    expect(commonHeaderSrc).toContain('addressAr: string;');
    expect(commonHeaderSrc).toContain('const unifiedFont = getPrintFontStack();');
    expect(unifiedHeaderSrc).toContain('header.addressAr');
    expect(unifiedHeaderSrc).toContain('const unifiedFont = getPrintFontStack();');
    expect(invoiceSrc).toContain('branchAddressAr');
    expect(epsonSrc).toContain('branchAddressAr?: string;');

    // Dynamic per-branch custom barcode serial generation & bilingual header resolution (Single-Branch Mode safe)
    const origBranches = [...erpStore.branches];
    const origRegistry = [...erpStore.barcodeRegistry];
    try {
      const brA: any = {
        id: 'br-test-a',
        branchCode: 'BR-TEST-A',
        barcodeStartNumber: '31000500',
        barcodePrefix: '31',
        shopName: 'Al Noor Phones',
        shopNameAr: 'النور للهواتف',
        name: 'Al Noor Branch',
        address: 'Doha Main Street',
        addressAr: 'شارع الدوحة الرئيسي',
        phone: '+97455001122',
        username: 'alnoor_test',
        permissions: [],
        isActive: true,
      };
      erpStore.branches = [brA];
      expect(brA.barcodeStartNumber).toBe('31000500');
      expect(brA.barcodePrefix).toBe('31');
      expect(brA.addressAr).toBe('شارع الدوحة الرئيسي');
      expect(erpStore.generateUniqueBranchBarcode(brA.id)).toBe('31000500');
      expect(erpStore.generateUniqueBranchBarcode(brA.id)).toBe('31000501');

      // Single Branch Mode blocks creating a second branch
      expect(() =>
        erpStore.createBranch(
          {
            branchCode: 'BR-TEST-B',
            barcodeStartNumber: '31000500',
            shopName: 'Clash Branch',
            name: 'Clash Branch',
            address: 'Wakrah',
            phone: '+97455009999',
            username: 'clash_test',
            passwordPlain: 'Pass1234',
            permissions: [],
          },
          'Super Admin',
          'super_admin'
        )
      ).toThrow(/Single Branch Mode/i);

      // Unified header resolves both English and Arabic address for the branch
      const hdrA = resolveCommonPrintHeaderData(brA.id);
      expect(hdrA.shopNameEn).toBe('Al Noor Phones');
      expect(hdrA.shopNameAr).toBe('النور للهواتف');
      expect(hdrA.address).toBe('Doha Main Street');
      expect(hdrA.addressAr).toBe('شارع الدوحة الرئيسي');
      const htmlA4 = renderCommonPrintHeaderHtml(hdrA, { layout: 'a4', documentTitle: 'SALES INVOICE' });
      const htmlThermal = renderCommonPrintHeaderHtml(hdrA, { layout: 'thermal80', documentTitle: 'SALES INVOICE' });
      expect(htmlA4).toContain('شارع الدوحة الرئيسي');
      expect(htmlThermal).toContain('شارع الدوحة الرئيسي');
    } finally {
      erpStore.branches = origBranches;
      erpStore.barcodeRegistry = origRegistry;
    }

    // Supervisor & Store Portal + Driver Cash Portal moved from left sidebar into Branch Management
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain("{ id: 'supervisor_portal', label: t('Supervisor & Store Portal')");
    expect(appSrc).not.toContain("{ id: 'driver_portal', label: t('Driver Cash Portal')");
    expect(appSrc).toContain('onOpenSupervisorPortal={handleOpenSupervisorPortal}');
    expect(appSrc).toContain('onOpenDriverPortal={handleOpenDriverPortal}');
    expect(branchMgmtSrc).toContain('data-erp-staff-branch-assignment="true"');

    // Offline Updates placed directly above About Me in the left sidebar
    const updIdx = appSrc.indexOf("{ id: 'software_updates', label: t('Offline Updates (ZIP)')");
    const aboutIdx = appSrc.indexOf("{ id: 'about_me', label: tr.nav.about_me");
    expect(updIdx).toBeGreaterThan(-1);
    expect(aboutIdx).toBeGreaterThan(updIdx);

    // Barcode & Statement of Account excluded from Super Admin All-Branches overview sidebar (branch-only)
    const overviewBlockMatch = appSrc.match(/const ADMIN_OVERVIEW_ALLOWED:[\s\S]*?\];/);
    expect(overviewBlockMatch).toBeTruthy();
    expect(overviewBlockMatch![0]).not.toContain("'barcode_mgmt'");
    expect(overviewBlockMatch![0]).not.toContain("'party_statement'");
  });
});
