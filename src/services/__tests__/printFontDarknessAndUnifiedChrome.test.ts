import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  PRINT_FONT_LABELS,
  PRINT_FONT_OPTIONS,
  PRINT_FONT_STACKS,
  PRINT_GOOGLE_FONTS_LINK_HTML,
  UI_FONT_OPTIONS,
  UI_FONT_STACKS,
  buildUnifiedPrintCss,
  getPrintDarknessLevel,
  getPrintFontName,
  getPrintFontStack,
  getUiFontName,
  setPrintDarknessLevel,
  setPrintFontName,
  setUiFontName,
} from '../unifiedPrintStyleService';
import {
  DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT,
  receiptPrintAdjustmentStore,
} from '../receiptPrintAdjustmentService';
import { computeBarcodeDarknessVisuals } from '../../components/UnifiedBarcodeSticker';

const readSrc = (relPath: string): string =>
  readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('MY ERP SHOP — Bill Font, Print Darkness, Barcode Darkness & Unified Print Chrome', () => {
  beforeEach(() => {
    setPrintFontName('Verdana');
    setPrintDarknessLevel(3);
    setUiFontName('Plus Jakarta Sans');
    receiptPrintAdjustmentStore.saveLocalAdjustment(
      { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT },
      { id: 'admin-1', name: 'Admin', role: 'super_admin', username: 'admin' } as any
    );
  });

  it('supports real dynamic bill font switching across all 8 distinct web-font-backed options and live UI font switching', () => {
    expect(PRINT_FONT_OPTIONS.length).toBeGreaterThanOrEqual(8);
    expect(PRINT_GOOGLE_FONTS_LINK_HTML).toContain('fonts.googleapis.com');

    const seenStacks = new Set<string>();
    for (const fontName of PRINT_FONT_OPTIONS) {
      setPrintFontName(fontName);
      expect(getPrintFontName()).toBe(fontName);
      const stack = getPrintFontStack();
      expect(stack).toBe(PRINT_FONT_STACKS[fontName]);
      expect(PRINT_FONT_LABELS[fontName]).toBeTruthy();
      seenStacks.add(stack);

      const css = buildUnifiedPrintCss(3, fontName);
      expect(css).toContain(PRINT_FONT_STACKS[fontName]);
      expect(css).toContain('[data-erp-print-surface="true"]');
      expect(css).toContain('@media print');
    }
    expect(seenStacks.size).toBe(PRINT_FONT_OPTIONS.length);

    // Changing global receipt adjustment font syncs unified print font immediately
    receiptPrintAdjustmentStore.saveLocalAdjustment(
      { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT, fontFamily: 'Georgia' },
      { id: 'admin-1', name: 'Admin', role: 'super_admin', username: 'admin' } as any
    );
    expect(getPrintFontName()).toBe('Georgia');

    // UI interface font switcher updates & persists distinct stacks
    for (const uiFont of UI_FONT_OPTIONS) {
      setUiFontName(uiFont);
      expect(getUiFontName()).toBe(uiFont);
      expect(UI_FONT_STACKS[uiFont]).toBeTruthy();
    }
  });

  it('exposes direct Row 1 Font controls, injects web fonts into all print iframes, and preserves Settings font controls', () => {
    // 1. Direct Row 1 Font dropdown on InvoiceModal and UnifiedPrintModalChrome
    expect(readSrc('src/components/InvoiceModal.tsx')).toContain('data-erp-direct-font-select="true"');
    expect(readSrc('src/components/UnifiedPrintModalChrome.tsx')).toContain('data-erp-direct-font-select="true"');

    // 2. Web fonts loaded in index.html & injected into every iframe print/preview builder
    const indexHtml = readSrc('index.html');
    expect(indexHtml).toContain('Open+Sans');
    expect(indexHtml).toContain('Merriweather');
    expect(indexHtml).toContain('Montserrat');
    expect(indexHtml).toContain('Poppins');
    expect(indexHtml).toContain('Oswald');

    for (const iframeFile of [
      'src/utils/directPrint.ts',
      'src/components/CashClosingPrintModal.tsx',
      'src/components/PaymentVoucherPrintModal.tsx',
      'src/components/WarrantyDiaryPrintModal.tsx',
      'src/components/OfficialCashVoucherModal.tsx',
    ]) {
      expect(readSrc(iframeFile), `${iframeFile} must inject PRINT_GOOGLE_FONTS_LINK_HTML`).toContain(
        'PRINT_GOOGLE_FONTS_LINK_HTML'
      );
    }

    // 3. OfficialCashVoucherModal subscribes to live font/darkness changes
    expect(readSrc('src/components/OfficialCashVoucherModal.tsx')).toContain('subscribeUnifiedPrintStyle');

    // 4. SettingsView provides live Bill Font and Interface Font controls, and index.css never overrides explicit sm/md font-size
    const settingsSrc = readSrc('src/components/SettingsView.tsx');
    expect(settingsSrc).toContain('data-erp-settings-bill-font="true"');
    expect(settingsSrc).toContain('data-erp-settings-ui-font="true"');

    const indexCss = readSrc('src/index.css');
    expect(indexCss).toContain('var(--erp-ui-font');
    expect(indexCss).not.toContain('html:not([data-font-size="lg"])');
  });

  it('generates distinct visual & print CSS for all 5 Bill Print Darkness levels while keeping Epson/thermal prints crisp vector text and powering Bold toggle', () => {
    const cssByLevel = ([1, 2, 3, 4, 5] as const).map((lvl) => {
      setPrintDarknessLevel(lvl);
      expect(getPrintDarknessLevel()).toBe(lvl);
      return buildUnifiedPrintCss(lvl, 'Verdana');
    });

    // Every darkness level produces genuinely different CSS rules
    expect(new Set(cssByLevel).size).toBe(5);
    // Light level softens ink; default Level 3 has ZERO text-stroke bloating; Level 5 applies optional stroke
    expect(cssByLevel[0]).toContain('opacity: 0.72');
    expect(cssByLevel[2]).toContain('-webkit-text-stroke: 0px transparent !important');
    const withoutExplicitBold = cssByLevel[2].replace(/\[data-erp-bill-bold="true"\][\s\S]*?font-weight:\s*700\s*!important;\s*\}/g, '');
    expect(withoutExplicitBold).not.toContain('font-weight: 700 !important');
    // @media print must NEVER rasterize Epson TM-U220 / thermal text with CSS filter: contrast(...)
    const printBlock = cssByLevel[2].split('@media print')[1] || '';
    expect(printBlock).toContain('filter: none !important;');
    expect(printBlock).not.toContain('filter: contrast(');
    // Bold (B) toggle CSS rule works live & in print
    expect(cssByLevel[2]).toContain('[data-erp-bill-bold="true"]');
    expect(cssByLevel[4]).toContain('-webkit-text-stroke: 0.28px');
    // Barcode stickers remain protected
    expect(cssByLevel[4]).toContain(':not(.barcode-sticker)');
  });

  it('fits receipts cleanly within printable head width with symmetric margins and keeps barcode default darkness crisp with thin middle text', () => {
    const receiptAdjSrc = readSrc('src/services/receiptPrintAdjustmentService.ts');
    expect(receiptAdjSrc).toContain('margin-left: 0 !important;');
    expect(receiptAdjSrc).toContain('margin-right: auto !important;');
    expect(receiptAdjSrc).toContain('transform-origin: top left !important;');
    expect(receiptAdjSrc).toContain('basePrintable - adj.marginLeftMm - adj.marginRightMm');
    expect(DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT.marginLeftMm).toBe(
      DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT.marginRightMm
    );

    const invoiceSrc = readSrc('src/components/InvoiceModal.tsx');
    expect(invoiceSrc).toContain('data-erp-bill-bold={billBold');
    expect(invoiceSrc).toContain("transformOrigin: 'top center'");

    const veryLight = computeBarcodeDarknessVisuals(2, 1);
    const medium = computeBarcodeDarknessVisuals(15, 3);
    const maxDark = computeBarcodeDarknessVisuals(30, 5);

    expect(veryLight.opacity).toBeLessThan(medium.opacity);
    expect(medium.opacity).toBeLessThanOrEqual(maxDark.opacity);
    expect(veryLight.contrast).toBeLessThan(maxDark.contrast);
    // Default Normal Dark (15 / 3) must NOT bloat thin barcode text with fake stroke or filter contrast
    expect(medium.strokePx).toBe(0);
    expect(medium.contrast).toBe(1);
    expect(maxDark.strokePx).toBeGreaterThan(medium.strokePx);
    expect(veryLight.label).toBe('Very Light');
    expect(maxDark.label).toBe('Max Thermal Black');

    const zebraCfgSrc = readSrc('src/services/zebraConfigService.ts');
    expect(zebraCfgSrc).toContain('productNameFontWeight: 400');
  });

  it('forwards darkness and printDensity in barcode modals and applies UnifiedPrintModalChrome across all print modals', () => {
    const barcodeStickerSrc = readSrc('src/components/UnifiedBarcodeSticker.tsx');
    expect(barcodeStickerSrc).toContain('computeBarcodeDarknessVisuals');
    expect(barcodeStickerSrc).toContain('darkness');
    expect(barcodeStickerSrc).toContain('printDensity');

    const batchBarcodeSrc = readSrc('src/components/StockMasterBatchBarcodeModal.tsx');
    expect(batchBarcodeSrc).toContain('computeBarcodeDarknessVisuals');
    expect(batchBarcodeSrc).toContain('darkness');
    expect(batchBarcodeSrc).toContain('UnifiedPrintModalChrome');

    const modalFiles = [
      'src/components/CashClosingPrintModal.tsx',
      'src/components/PaymentVoucherPrintModal.tsx',
      'src/components/RechargePrintModal.tsx',
      'src/components/ShopMoneyExcessPrintModal.tsx',
      'src/components/OfficialCashVoucherModal.tsx',
      'src/components/WarrantyDiaryPrintModal.tsx',
      'src/components/RepairServiceView.tsx',
      'src/components/UnifiedBarcodeSticker.tsx',
      'src/components/StockMasterBatchBarcodeModal.tsx',
      'src/components/PurchaseManagementView.tsx',
      'src/components/DriverCollectionView.tsx',
      'src/components/StatementOfAccountView.tsx',
      'src/components/PartiesView.tsx',
      'src/components/StaffHrView.tsx',
      'src/components/StockCheckingView.tsx',
    ];

    for (const file of modalFiles) {
      const src = readSrc(file);
      expect(src, `${file} should use UnifiedPrintModalChrome`).toContain(
        'UnifiedPrintModalChrome'
      );
    }

    const reportAndAdminFiles = [
      'src/components/admin/DesktopAdminPortalView.tsx',
      'src/components/admin/MobileAdminPortalView.tsx',
      'src/components/ReportsView.tsx',
      'src/components/FinancialsView.tsx',
    ];

    for (const file of reportAndAdminFiles) {
      const src = readSrc(file);
      const hasPrinterBar =
        src.includes('PrinterProfileIndicatorBar') || src.includes('ReportPrintPreviewModal');
      expect(
        hasPrinterBar,
        `${file} should render PrinterProfileIndicatorBar or ReportPrintPreviewModal`
      ).toBe(true);
    }

    const reportPreviewSrc = readSrc('src/components/ReportPrintPreviewModal.tsx');
    expect(reportPreviewSrc).toContain('UnifiedPrintModalChrome');

    // UnifiedPrintModalChrome itself must render InvoiceModal's PrinterProfileIndicatorBar & GlobalReceiptPrintAdjustmentControl
    const chromeSrc = readSrc('src/components/UnifiedPrintModalChrome.tsx');
    expect(chromeSrc).toContain('PrinterProfileIndicatorBar');
    expect(chromeSrc).toContain('GlobalReceiptPrintAdjustmentControl');
  });
});

