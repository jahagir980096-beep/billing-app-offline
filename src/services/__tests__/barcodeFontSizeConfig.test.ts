import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ZEBRA_GC420T_CONFIG,
  sanitizeZebraGC420tConfig,
  zebraConfigStore,
} from '../zebraConfigService';
import { renderLabelToZplGfa } from '../zebraPrinterEngine';
import {
  formatZeroStickerPrice,
  sanitizeStickerFallbackItemCode,
} from '../../components/UnifiedBarcodeSticker';

describe('Barcode Font Size & Darkness Configuration & Persistence (Default Font 9, Darkness 13, Adjustable 5-14)', () => {
  it('defaults barcode font sizes to 9 and darkness to 13, upgrades un-locked legacy defaults cleanly, and preserves locked user choices', () => {
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.fontSizePx).toBe(9);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.englishFontSizePx).toBe(9);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.arabicFontSizePx).toBe(9);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.priceFontSizePx).toBe(9.5);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.distributorFontSizePx).toBe(8.5);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.darkness).toBe(13);

    const upgraded = sanitizeZebraGC420tConfig({
      fontSizePx: 6,
      englishFontSizePx: 6,
      arabicFontSizePx: 6,
      priceFontSizePx: 6.5,
      distributorFontSizePx: 5.5,
      fontPresetVersion: 3,
      fontSizeLockedByUser: false,
      darkness: 15,
      darknessPresetVersion: 1,
      darknessLockedByUser: false,
    });
    expect(upgraded.fontSizePx).toBe(9);
    expect(upgraded.englishFontSizePx).toBe(9);
    expect(upgraded.arabicFontSizePx).toBe(9);
    expect(upgraded.priceFontSizePx).toBe(9.5);
    expect(upgraded.distributorFontSizePx).toBe(8.5);
    expect(upgraded.darkness).toBe(13);

    const lockedUserChoice = sanitizeZebraGC420tConfig({
      fontSizePx: 6,
      englishFontSizePx: 6,
      arabicFontSizePx: 6,
      priceFontSizePx: 6.5,
      fontPresetVersion: 3,
      fontSizeLockedByUser: true,
      darkness: 10,
      darknessPresetVersion: 2,
      darknessLockedByUser: true,
    });
    expect(lockedUserChoice.fontSizePx).toBe(6);
    expect(lockedUserChoice.englishFontSizePx).toBe(6);
    expect(lockedUserChoice.priceFontSizePx).toBe(6.5);
    expect(lockedUserChoice.darkness).toBe(10);
  });

  it('persists saved font size (6, 7, 8) permanently in zebraConfigStore and alters real ZPL output', async () => {
    const res6 = await zebraConfigStore.saveFontSettings({
      fontSizePx: 6,
      englishFontSizePx: 6,
      arabicFontSizePx: 6,
      priceFontSizePx: 6.5,
      distributorFontSizePx: 5.5,
    });
    expect(res6.fontSizePx).toBe(6);
    expect(zebraConfigStore.getSnapshot().fontSizeLockedByUser).toBe(true);

    const zpl6 = await renderLabelToZplGfa(
      {
        branchName: 'BLUE MAX',
        nameEn: 'NET CABLE CAT 6 25MTR/MG',
        barcode: '1177',
        sellingPriceText: 'QAR 79.00',
      },
      res6.config,
      1,
      true
    );

    const res8 = await zebraConfigStore.saveFontSettings({
      fontSizePx: 8,
      englishFontSizePx: 8,
      arabicFontSizePx: 8,
      priceFontSizePx: 8.5,
      distributorFontSizePx: 7.5,
    });
    expect(res8.fontSizePx).toBe(8);
    expect(zebraConfigStore.getSnapshot().fontSizePx).toBe(8);

    const zpl8 = await renderLabelToZplGfa(
      {
        branchName: 'BLUE MAX',
        nameEn: 'NET CABLE CAT 6 25MTR/MG',
        barcode: '1177',
        sellingPriceText: 'QAR 79.00',
      },
      res8.config,
      1,
      true
    );

    expect(zpl6).not.toEqual(zpl8);
    expect(zpl6).toContain('^A0N,13,11^FDNET CABLE CAT 6 25MTR/MG^FS');
    expect(zpl8).toContain('^A0N,17,15^FDNET CABLE CAT 6 25MTR/MG^FS');
  });

  it('shows QAR 00.00 across labels when selling price is absent and never leaks SG-GLASS into the price slot', async () => {
    expect(
      sanitizeStickerFallbackItemCode('SG-GLASS', 'SG GLASS', 'SG GLASS', '14000019')
    ).toBe('');
    expect(formatZeroStickerPrice('QAR')).toBe('QAR 00.00');
    expect(formatZeroStickerPrice('NPR')).toBe('NPR 00.00');

    const zpl = await renderLabelToZplGfa(
      {
        branchName: 'MAGIC PHONE',
        nameEn: 'SG GLASS',
        barcode: '14000019',
        itemCode: 'SG-GLASS',
        sellingPriceText: '',
        priceCode: 'I',
        currency: 'QAR',
      },
      DEFAULT_ZEBRA_GC420T_CONFIG,
      1,
      true
    );

    expect(zpl).toContain('^FDQAR 00.00^FS');
    expect(zpl).not.toContain('^FDSG-GLASS^FS');
    expect(zpl).toContain('^FDI^FS');
  });
});

