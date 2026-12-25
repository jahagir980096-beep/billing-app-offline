import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import { erpStore } from '../erpStore';
import {
  buildUnifiedStickerItem,
  toZebraRenderableItem,
} from '../../components/UnifiedBarcodeSticker';
import { DEFAULT_ZEBRA_GC420T_CONFIG } from '../zebraConfigService';

const BR_SAHANIYA = 'br-test-sahaniya-1';
const BR_OTHER = 'br-test-other-2';

describe('Barcode Label Master Price Resolution & Branch Isolation', () => {
  beforeEach(() => {
    erpStore.branches = [
      {
        id: BR_SAHANIYA,
        name: 'MAGIC PHONE - SAHANIYA 1',
        code: 'SAH1',
        address: 'Sahaniya',
        phone: '1234',
        currency: 'QAR',
        isActive: true,
      } as any,
      {
        id: BR_OTHER,
        name: 'MAGIC PHONE - OTHER',
        code: 'OTH2',
        address: 'Doha',
        phone: '5678',
        currency: 'QAR',
        isActive: true,
      } as any,
    ];
    erpStore.activeBranchId = BR_SAHANIYA;
    erpStore.openedBranchId = BR_SAHANIYA;
    erpStore.mobilePhones = [
      {
        id: 'mob-sold-1',
        branchId: BR_SAHANIYA,
        brand: 'Samsung',
        model: 'A17',
        nameEn: 'Samsung A17',
        productCode: 'SAM-A17',
        barcode: '14000099',
        imei1: '356789012345671',
        color: 'Black',
        purchasePrice: 500,
        sellingPrice: 600,
        barcodePrintPrice: 620,
        status: 'sold',
        createdAt: '2026-12-01T00:00:00Z',
      } as any,
      {
        id: 'mob-instock-2',
        branchId: BR_SAHANIYA,
        brand: 'Samsung',
        model: 'A17',
        nameEn: 'Samsung A17',
        productCode: 'SAM-A17',
        barcode: '14000099',
        imei1: '356789012345672',
        color: 'Black',
        purchasePrice: 520,
        sellingPrice: 650,
        barcodePrintPrice: 699,
        status: 'in_stock',
        createdAt: '2026-12-10T00:00:00Z',
      } as any,
      {
        id: 'mob-other-branch',
        branchId: BR_OTHER,
        brand: 'Samsung',
        model: 'A17',
        nameEn: 'Samsung A17',
        productCode: 'SAM-A17',
        barcode: '14000099',
        imei1: '356789012345673',
        color: 'Black',
        purchasePrice: 700,
        sellingPrice: 999,
        barcodePrintPrice: 1099,
        status: 'in_stock',
        createdAt: '2026-12-11T00:00:00Z',
      } as any,
    ];
    erpStore.watches = [
      {
        id: 'wat-1',
        branchId: BR_SAHANIYA,
        brand: 'Casio',
        model: 'G-Shock',
        nameEn: 'Casio G-Shock',
        itemCode: 'CAS-GS',
        barcode: '14000055',
        color: 'Black',
        serialNumber: 'SN-1',
        purchasePrice: 200,
        sellingPrice: 350,
        barcodePrintPrice: 390,
        stock: 5,
        minStockAlert: 1,
        createdAt: '2026-12-01T00:00:00Z',
      } as any,
    ];
    erpStore.accessories = [
      {
        id: 'acc-prog-1',
        branchId: BR_SAHANIYA,
        nameEn: 'PROGRAM',
        localName: 'برنامج',
        category: 'service',
        itemCode: 'PRG-1',
        barcode: '14000013',
        purchasePrice: 0,
        sellingPrice: 25,
        priceCode: 'R',
        stock: 10,
        minStockAlert: 0,
        createdAt: '2026-12-01T00:00:00Z',
      } as any,
      {
        id: 'acc-prog-other',
        branchId: BR_OTHER,
        nameEn: 'PROGRAM',
        localName: 'برنامج',
        category: 'service',
        itemCode: 'PRG-1',
        barcode: '14000013',
        purchasePrice: 0,
        sellingPrice: 99,
        barcodePrintPrice: 120,
        priceCode: 'Z',
        stock: 10,
        minStockAlert: 0,
        createdAt: '2026-12-01T00:00:00Z',
      } as any,
      {
        id: 'acc-batch-only',
        branchId: BR_SAHANIYA,
        nameEn: 'USB-C Cable',
        category: 'cable',
        itemCode: 'CBL-1',
        barcode: '14000077',
        purchasePrice: 5,
        sellingPrice: 0,
        stock: 20,
        minStockAlert: 2,
        createdAt: '2026-12-01T00:00:00Z',
      } as any,
    ];
    erpStore.stockBatches = [
      {
        id: 'bat-1',
        batchNumber: 'B-1',
        branchId: BR_SAHANIYA,
        itemId: 'acc-batch-only',
        itemType: 'accessory',
        productCode: 'CBL-1',
        barcode: '14000077',
        batchBarcode: '14000077',
        nameEn: 'USB-C Cable',
        purchasePrice: 5,
        sellingPrice: 30,
        barcodePrintPrice: 35,
        initialQty: 20,
        remainingQty: 15,
        purchaseDate: '2026-12-05',
        createdAt: '2026-12-05T00:00:00Z',
      } as any,
      {
        id: 'bat-other',
        batchNumber: 'B-2',
        branchId: BR_OTHER,
        itemId: 'acc-batch-only',
        itemType: 'accessory',
        productCode: 'CBL-1',
        barcode: '14000077',
        batchBarcode: '14000077',
        nameEn: 'USB-C Cable',
        purchasePrice: 5,
        sellingPrice: 88,
        barcodePrintPrice: 99,
        initialQty: 20,
        remainingQty: 15,
        purchaseDate: '2026-12-05',
        createdAt: '2026-12-05T00:00:00Z',
      } as any,
    ];
  });

  it('prints master sellingPrice (QAR 25.00) instead of discounted invoice sold price (QAR 10.00), even when id is omitted or mrp was polluted', () => {
    const stickerWithId = buildUnifiedStickerItem({
      id: 'acc-prog-1',
      branchId: BR_SAHANIYA,
      nameEn: 'PROGRAM',
      barcode: '14000013',
      sellingPrice: 10,
      unitPrice: 10,
      mrp: 10,
      priceCode: 'R',
      currency: 'QAR',
    });
    expect(stickerWithId.sellingPrice).toBe(25);
    expect(stickerWithId.mrp).toBeUndefined();
    expect(toZebraRenderableItem(stickerWithId, true).sellingPriceText).toBe('QAR 25.00');

    // Also works when caller omits id (matches by same-branch barcode)
    const stickerByBarcode = buildUnifiedStickerItem({
      branchId: BR_SAHANIYA,
      nameEn: 'PROGRAM',
      barcode: '14000013',
      sellingPrice: 10,
      unitPrice: 10,
      currency: 'QAR',
    });
    expect(stickerByBarcode.sellingPrice).toBe(25);
    expect(toZebraRenderableItem(stickerByBarcode, true).sellingPriceText).toBe('QAR 25.00');
  });

  it('prioritizes master barcodePrintPrice over sellingPrice and invoice sold price for Watch & active Mobile sibling', () => {
    const watchSticker = buildUnifiedStickerItem({
      id: 'wat-1',
      branchId: BR_SAHANIYA,
      nameEn: 'Casio G-Shock',
      barcode: '14000055',
      sellingPrice: 150,
      unitPrice: 150,
      currency: 'QAR',
    });
    expect(watchSticker.sellingPrice).toBe(390);
    expect(toZebraRenderableItem(watchSticker, true).sellingPriceText).toBe('QAR 390.00');

    // Sold mobile resolves active in_stock sibling's master barcodePrintPrice (699), NOT sold invoice price (400) or other branch (1099)
    const mobileSticker = buildUnifiedStickerItem({
      id: 'mob-sold-1',
      branchId: BR_SAHANIYA,
      nameEn: 'Samsung A17',
      barcode: '14000099',
      sellingPrice: 400,
      unitPrice: 400,
      currency: 'QAR',
    });
    expect(mobileSticker.sellingPrice).toBe(699);
    expect(toZebraRenderableItem(mobileSticker, true).sellingPriceText).toBe('QAR 699.00');
  });

  it('falls back to same-branch purchase stockBatch barcodePrintPrice/sellingPrice when catalog price is 0', () => {
    const batchSticker = buildUnifiedStickerItem({
      id: 'acc-batch-only',
      branchId: BR_SAHANIYA,
      nameEn: 'USB-C Cable',
      barcode: '14000077',
      sellingPrice: 12,
      unitPrice: 12,
      currency: 'QAR',
    });
    expect(batchSticker.sellingPrice).toBe(35);
    expect(toZebraRenderableItem(batchSticker, true).sellingPriceText).toBe('QAR 35.00');
  });

  it('enforces strict branch isolation for identical barcodes across branches', () => {
    const sahaniyaSticker = buildUnifiedStickerItem({
      branchId: BR_SAHANIYA,
      nameEn: 'PROGRAM',
      barcode: '14000013',
      sellingPrice: 10,
      currency: 'QAR',
    });
    const otherSticker = buildUnifiedStickerItem({
      branchId: BR_OTHER,
      nameEn: 'PROGRAM',
      barcode: '14000013',
      sellingPrice: 10,
      currency: 'QAR',
    });
    expect(toZebraRenderableItem(sahaniyaSticker, true).sellingPriceText).toBe('QAR 25.00');
    expect(toZebraRenderableItem(otherSticker, true).sellingPriceText).toBe('QAR 120.00');
  });

  it('honors preferProvidedPrice for Purchase Entry / Add Product live label previews', () => {
    const purchasePreview = buildUnifiedStickerItem({
      id: 'acc-prog-1',
      branchId: BR_SAHANIYA,
      nameEn: 'PROGRAM',
      barcode: '14000013',
      barcodePrintPrice: 40,
      sellingPrice: 35,
      preferProvidedPrice: true,
      currency: 'QAR',
    });
    expect(purchasePreview.sellingPrice).toBe(40);
    expect(toZebraRenderableItem(purchasePreview, true).sellingPriceText).toBe('QAR 40.00');
  });

  it('keeps toZebraRenderableItem preferring mrp (barcodePrintPrice) over sellingPrice when passed directly', () => {
    const renderable = toZebraRenderableItem(
      {
        branchId: BR_SAHANIYA,
        branchName: 'MAGIC PHONE - SAHANIYA 1',
        nameEn: 'PROGRAM',
        arabicName: 'برنامج',
        barcode: '14000013',
        sellingPrice: 10,
        mrp: 25,
        priceCode: 'R',
        currency: 'QAR',
      },
      true
    );
    expect(renderable.sellingPriceText).toBe('QAR 25.00');
  });

  it('ensures SalesBillingView no longer overrides sticker price with invoice unitPrice and Zebra 52x25 defaults stay intact', () => {
    const rootDir = path.resolve(__dirname, '../../..');
    const salesSrc = fs.readFileSync(path.join(rootDir, 'src/components/SalesBillingView.tsx'), 'utf8');
    expect(salesSrc).not.toContain('sellingPrice: item.unitPrice || (prod as any)?.sellingPrice');
    expect(salesSrc).toContain('masterBarcodePrintPrice');
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.widthMm).toBe(52);
    expect(DEFAULT_ZEBRA_GC420T_CONFIG.heightMm).toBe(25);
  });
});
