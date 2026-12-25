import { describe, it, expect } from 'vitest';
import {
  sanitizeStickerFallbackItemCode,
  buildUnifiedStickerItem,
  toZebraRenderableItem,
} from '../../components/UnifiedBarcodeSticker';
import { renderLabelToZplGfa } from '../zebraPrinterEngine';
import type { ZebraGC420tConfig } from '../zebraConfigService';

const ZEBRA_52X25_CONFIG: ZebraGC420tConfig = {
  printerModel: 'ZEBRA_GC420t',
  dpi: 203,
  preset: '52x25',
  widthMm: 52,
  heightMm: 25,
  gapMm: 2,
  labelTopDots: 0,
  labelShiftDots: 0,
  printMethod: 'DIRECT_THERMAL',
  mediaType: 'GAP_NOTCH',
  tearDivisionMode: 'TEAR_OFF',
  gapMarkHeight: 2,
  cutterMode: 'NEVER',
  darkness: 18,
  printSpeed: 2,
  fontSizePx: 9,
  barcodeHeightPx: 30,
  showSellingPrice: true,
  showPriceCode: true,
  showItemCode: true,
  showSecondaryName: true,
  connectionType: 'browser_direct',
  bridgeUrl: 'http://127.0.0.1:9100',
};

describe('Barcode Label Layout & Footer Data Binding (52x25mm Zebra GC420t)', () => {
  it('never allows product name or barcode digits to leak into the bottom-left fallback slot', () => {
    expect(
      sanitizeStickerFallbackItemCode('Samsung A17 5g', 'Samsung A17 5g', 'Samsung A17 5g', '629104294069')
    ).toBe('');
    expect(
      sanitizeStickerFallbackItemCode('samsung a17', 'Samsung A17 5g', 'Samsung A17 5g', '629104294069')
    ).toBe('');
    expect(
      sanitizeStickerFallbackItemCode('629104294069', 'Samsung A17 5g', 'Samsung A17 5g', '629104294069')
    ).toBe('');
    expect(
      sanitizeStickerFallbackItemCode('Galaxy Note Ultra', 'Samsung A17 5g', 'Samsung A17 5g', '629104294069')
    ).toBe('');
    // Genuine compact SKU/item codes remain allowed
    expect(
      sanitizeStickerFallbackItemCode('SKU-104', 'Samsung A17 5g', 'Samsung A17 5g', '629104294069')
    ).toBe('SKU-104');
  });

  it('resolves positive fallback price (mrp / barcodePrintPrice) even when sellingPrice is 0', () => {
    const sticker = buildUnifiedStickerItem({
      branchName: 'BLUE MAX',
      nameEn: 'Samsung A17 5g',
      localName: 'سامسونج A17 5G',
      barcode: '629104294069',
      itemCode: 'Samsung A17 5g',
      priceCode: 'POR',
      sellingPrice: 0,
      mrp: 699,
      currency: 'QAR',
    });

    expect(sticker.sellingPrice).toBe(699);
    expect(sticker.priceCode).toBe('POR');
    expect(sticker.barcode).toBe('629104294069');

    const zebraItem = toZebraRenderableItem(sticker, true);
    expect(zebraItem.sellingPriceText).toBe('QAR 699.00');
    expect(zebraItem.priceCode).toBe('POR');
    expect(zebraItem.itemCode).toBeUndefined();
  });

  it('keeps bottom-left clean (no repeated product name) when price is absent and itemCode equals product name', () => {
    const sticker = buildUnifiedStickerItem({
      branchName: 'BLUE MAX',
      nameEn: 'Samsung A17 5g',
      localName: 'سامسونج A17 5G',
      barcode: '629104294069',
      itemCode: 'Samsung A17 5g',
      priceCode: 'POR',
      sellingPrice: 0,
      currency: 'QAR',
    });

    const zebraItem = toZebraRenderableItem(sticker, true);
    expect(zebraItem.sellingPriceText).toBe('');
    expect(zebraItem.itemCode).toBeUndefined();
    expect(zebraItem.priceCode).toBe('POR');
  });

  it('renders ZPL with a dominant bold/taller shop header, sharp barcode, POR on right, and no duplicate product name on bottom-left', async () => {
    const zplNoPrice = await renderLabelToZplGfa(
      {
        branchName: 'Blue Max',
        nameEn: 'Samsung A17 5g',
        arabicName: 'سامسونج A17 5G',
        barcode: '629104294069',
        itemCode: 'Samsung A17 5g',
        sellingPriceText: '',
        priceCode: 'POR',
      },
      ZEBRA_52X25_CONFIG,
      1,
      true
    );

    // Top shop header is uppercased and uses larger ^A0N,22,24 font than product title ^A0N,17,15
    expect(zplNoPrice).toContain('^A0N,22,24^FDBLUE MAX^FS');
    expect(zplNoPrice).toContain('^A0N,17,15^FDSamsung A17 5g^FS');
    // Code 128 barcode & digits preserved cleanly
    expect(zplNoPrice).toContain('^BCN,56,N,N,N,A^FD629104294069^FS');
    expect(zplNoPrice).toContain('^FD629104294069^FS');
    // POR preserved on bottom-right
    expect(zplNoPrice).toContain('^FDPOR^FS');
    // Product name appears ONLY ONCE (in the title, NEVER repeated in bottom-left footer)
    const occurrences = zplNoPrice.match(/Samsung A17 5g/g) || [];
    expect(occurrences.length).toBe(1);

    // When actual price exists, it is printed on bottom-left alongside POR on bottom-right
    const zplWithPrice = await renderLabelToZplGfa(
      {
        branchName: 'BLUE MAX',
        nameEn: 'Samsung A17 5g',
        barcode: '629104294069',
        itemCode: 'Samsung A17 5g',
        sellingPriceText: 'QAR 699',
        priceCode: 'POR',
      },
      ZEBRA_52X25_CONFIG,
      1,
      true
    );

    expect(zplWithPrice).toContain('^FDQAR 699^FS');
    expect(zplWithPrice).toContain('^FDPOR^FS');
    expect((zplWithPrice.match(/Samsung A17 5g/g) || []).length).toBe(1);
  });
});
