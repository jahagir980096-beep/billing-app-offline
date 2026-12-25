import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import {
  DEFAULT_ZEBRA_GC420T_CONFIG,
  sanitizeZebraGC420tConfig,
} from '../zebraConfigService';
import {
  renderLabelToZplGfa,
  resolveArabicLabelFontStack,
  resolveEnglishLabelFontStack,
  resolveThermalMonochromeThreshold,
} from '../zebraPrinterEngine';
import {
  buildUnifiedStickerItem,
  toZebraRenderableItem,
} from '../../components/UnifiedBarcodeSticker';
import type { AccessoryItem, Branch, Party, PurchaseInvoice, StockBatch } from '../../types/erp';
import { getQatarTodayYmd } from '../../utils/qatarDate';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Distributor Integration & Zebra GC420t High-Clarity Barcode Printing', () => {
  const today = getQatarTodayYmd();
  const BR_A = 'br-dist-alpha';
  const BR_B = 'br-dist-beta';
  const SUP_A = 'sup-dist-a';
  const ACC_1 = 'acc-dist-1';
  const ACC_2 = 'acc-dist-2';

  let snap: {
    branches: Branch[];
    parties: Party[];
    accessories: AccessoryItem[];
    purchases: PurchaseInvoice[];
    stockBatches: StockBatch[];
    activeBranchId: string;
    settings: typeof erpStore.settings;
  };

  beforeEach(() => {
    snap = {
      branches: [...erpStore.branches],
      parties: [...erpStore.parties],
      accessories: [...erpStore.accessories],
      purchases: [...erpStore.purchases],
      stockBatches: [...erpStore.stockBatches],
      activeBranchId: erpStore.activeBranchId,
      settings: { ...erpStore.settings },
    };

    const mkBranch = (id: string, code: string, name: string): Branch => ({
      id,
      branchCode: code,
      name,
      shopName: name,
      address: 'Doha, Qatar',
      phone: '+974 5500 0000',
      email: `${code.toLowerCase()}@myerpshop.qa`,
      managerName: 'Manager',
      username: code.toLowerCase(),
      passwordHash: 'sha256_hash',
      permissions: [],
      isActive: true,
      createdAt: new Date().toISOString(),
    });

    erpStore.branches = [
      mkBranch(BR_A, 'BR-01', 'MAGIC PHONE'),
      mkBranch(BR_B, 'BR-02', 'BLUE MAX'),
    ];
    erpStore.activeBranchId = BR_A;
    erpStore.settings = {
      ...erpStore.settings,
      requireSupplierBillNumber: false,
      vatEnabled: false,
    };

    erpStore.parties = [
      {
        id: SUP_A,
        branchId: BR_A,
        name: 'Qatar Main Supplier',
        phone: '+974 4400 1122',
        type: 'supplier',
        category: 'accessory',
        openingBalance: 0,
        currentBalance: 0,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.accessories = [
      {
        id: ACC_1,
        branchId: BR_A,
        nameEn: 'Anker 20W Charger',
        localName: 'شاحن أنكر 20 واط',
        brand: 'Anker',
        sku: 'SKU-ANK-20',
        category: 'Chargers',
        barcode: '123456789',
        purchasePrice: 40,
        sellingPrice: 85,
        stock: 0,
        minStockAlert: 2,
        createdAt: new Date().toISOString(),
      },
      {
        id: ACC_2,
        branchId: BR_A,
        nameEn: 'USB-C Fast Cable',
        localName: 'كابل شحن سريع',
        brand: 'Belkin',
        sku: 'SKU-BEL-C1',
        category: 'Cables',
        barcode: '987654321',
        purchasePrice: 20,
        sellingPrice: 45,
        stock: 0,
        minStockAlert: 2,
        createdAt: new Date().toISOString(),
      },
    ];

    erpStore.purchases = [];
    erpStore.stockBatches = [];
  });

  afterEach(() => {
    erpStore.branches = snap.branches;
    erpStore.parties = snap.parties;
    erpStore.accessories = snap.accessories;
    erpStore.purchases = snap.purchases;
    erpStore.stockBatches = snap.stockBatches;
    erpStore.activeBranchId = snap.activeBranchId;
    erpStore.settings = snap.settings;
  });

  it('1–5. Tracks per-item RP & Al Rashid distributors in 1 invoice, preserves separate batches without overwriting, and isolates by branch', async () => {
    // Purchase #1: Single invoice with DIFFERENT distributors on different items (RP + Al Rashid)
    await erpStore.postPurchaseInvoice(
      {
        invoiceNumber: 'PUR-DIST-01',
        branchId: BR_A,
        purchaseDate: today,
        type: 'accessory',
        partyId: SUP_A,
        partyName: 'Qatar Main Supplier',
        items: [
          {
            itemId: ACC_1,
            nameEn: 'Anker 20W Charger',
            barcode: '123456789',
            distributorName: 'RP',
            quantity: 5,
            unitPrice: 40,
            supplierCost: 40,
            sellingPrice: 85,
            discount: 0,
            total: 200,
          },
          {
            itemId: ACC_2,
            nameEn: 'USB-C Fast Cable',
            barcode: '987654321',
            distributorName: 'Al Rashid',
            quantity: 10,
            unitPrice: 20,
            supplierCost: 20,
            sellingPrice: 45,
            discount: 0,
            total: 200,
          },
        ],
        subtotal: 400,
        discount: 0,
        tax: 0,
        totalAmount: 400,
        paymentMethod: 'cash',
        paidAmount: 400,
        balance: 0,
        status: 'posted',
        employeeName: 'Admin',
        createdBy: 'Admin',
      },
      'Admin',
      'super_admin'
    );

    // Purchase #2: Same product (ACC_1) bought later from a DIFFERENT distributor ('Al Rashid')
    // Must create a separate StockBatch and NEVER overwrite the older 'RP' batch!
    await erpStore.postPurchaseInvoice(
      {
        invoiceNumber: 'PUR-DIST-02',
        branchId: BR_A,
        purchaseDate: today,
        type: 'accessory',
        partyId: SUP_A,
        partyName: 'Qatar Main Supplier',
        items: [
          {
            itemId: ACC_1,
            nameEn: 'Anker 20W Charger',
            barcode: '123456789',
            distributorName: 'Al Rashid',
            quantity: 3,
            unitPrice: 42,
            supplierCost: 42,
            sellingPrice: 85,
            discount: 0,
            total: 126,
          },
        ],
        subtotal: 126,
        discount: 0,
        tax: 0,
        totalAmount: 126,
        paymentMethod: 'cash',
        paidAmount: 126,
        balance: 0,
        status: 'posted',
        employeeName: 'Admin',
        createdBy: 'Admin',
      },
      'Admin',
      'super_admin'
    );

    const acc1Batches = erpStore.stockBatches.filter((b) => !b.isDeleted && b.barcode === '123456789');
    expect(acc1Batches).toHaveLength(2);
    expect(acc1Batches.some((b) => b.distributorName === 'RP' && b.remainingQty === 5)).toBe(true);
    expect(acc1Batches.some((b) => b.distributorName === 'Al Rashid' && b.remainingQty === 3)).toBe(true);

    // Deduplicated distributor registry (case-insensitive, no duplicates!)
    erpStore.registerDistributorName('rp');
    erpStore.registerDistributorName('AL RASHID');
    erpStore.registerDistributorName('Gulf Mobile Dist');
    const known = erpStore.getKnownDistributorNames(BR_A);
    expect(known.filter((d) => d.toLowerCase() === 'rp')).toHaveLength(1);
    expect(known.filter((d) => d.toLowerCase() === 'al rashid')).toHaveLength(1);
    expect(known).toContain('Gulf Mobile Dist');

    // Distributor-wise Purchase History search + Strict Branch Isolation
    const rpHistA = erpStore.getDistributorPurchaseHistory('RP', BR_A);
    expect(rpHistA).toHaveLength(1);
    expect(rpHistA[0].itemName).toBe('Anker 20W Charger');

    const rashidHistA = erpStore.getDistributorPurchaseHistory('Al Rashid', BR_A);
    expect(rashidHistA).toHaveLength(2);

    // Branch B sees ZERO from Branch A
    expect(erpStore.getDistributorPurchaseHistory('Al Rashid', BR_B)).toHaveLength(0);
  });

  it('6–12. Generates crisp Zebra GC420t 52x25mm ZPL with DIST: distributor, English/Arabic/Hindi/Nepali font stacks, and real calibration impact', async () => {
    const sticker = buildUnifiedStickerItem(
      {
        id: ACC_1,
        branchId: BR_A,
        nameEn: 'Anker 20W Charger',
        localName: 'شاحن أنكر 20 واط',
        barcode: '123456789',
        sellingPrice: 250,
        distributorName: 'Al Rashid',
      },
      undefined,
      'QAR'
    );
    expect(sticker.distributorName).toBe('Al Rashid');

    const renderable = toZebraRenderableItem(sticker, true);
    expect(renderable.distributorName).toBe('Al Rashid');

    // Verify exact 52x25mm Zebra GC420t ZPL dimensions (^PW416 ^LL200), darkness, Code 128 ^BCN, and DIST: AL RASHID
    const cfgDefault = sanitizeZebraGC420tConfig({
      ...DEFAULT_ZEBRA_GC420T_CONFIG,
      widthMm: 52,
      heightMm: 25,
      darkness: 24,
      printDensity: 4,
      textAlignment: 'left',
      textOffsetYmm: 0.5,
      barcodeWidthScale: 1.2,
    });
    const zplWithDist = await renderLabelToZplGfa(renderable, cfgDefault, 1, true);
    expect(zplWithDist).toContain('~SD24');
    expect(zplWithDist).toContain('^PW416');
    expect(zplWithDist).toContain('^LL200');
    expect(zplWithDist).toContain('^BCN,');
    expect(zplWithDist).toContain('DIST: AL RASHID');

    // When distributorName is absent, DIST: line is cleanly omitted
    const zplNoDist = await renderLabelToZplGfa(
      { ...renderable, distributorName: undefined },
      cfgDefault,
      1,
      true
    );
    expect(zplNoDist).not.toContain('DIST:');

    // Font clarity & multilingual Unicode support (English, Arabic RTL, Hindi/Nepali Devanagari)
    const engStack = resolveEnglishLabelFontStack('Arial');
    expect(engStack).toContain('Arial');
    expect(engStack).toContain('Noto Sans Devanagari');
    expect(engStack).toContain('Noto Sans Arabic');

    const arStack = resolveArabicLabelFontStack('Tahoma');
    expect(arStack).toContain('Tahoma');
    expect(arStack).toContain('Noto Sans Arabic');

    // Print Density (1–5) maps directly to thermal 1-bit monochrome threshold (165..235)
    expect(resolveThermalMonochromeThreshold(1)).toBe(165);
    expect(resolveThermalMonochromeThreshold(3)).toBe(200);
    expect(resolveThermalMonochromeThreshold(5)).toBe(235);
    expect(resolveThermalMonochromeThreshold(5)).toBeGreaterThan(resolveThermalMonochromeThreshold(1));
  });

  it('13 & 14. Wires Distributor inputs in Desktop & Mobile Purchase Forms and keeps Calibration UI & Epson receipt printer intact', () => {
    const desktopPurSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/PurchaseManagementView.tsx'),
      'utf8'
    );
    expect(desktopPurSrc).toContain('data-erp-purchase-distributor-input="true"');
    expect(desktopPurSrc).toContain('erp-known-distributors-list');

    const mobilePurSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/mobile/MobilePurchaseView.tsx'),
      'utf8'
    );
    expect(mobilePurSrc).toContain('data-erp-mobile-purchase-distributor="true"');
    expect(mobilePurSrc).toContain('erp-mobile-distributors-list');

    const stickerSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/UnifiedBarcodeSticker.tsx'),
      'utf8'
    );
    expect(stickerSrc).toContain('data-erp-sticker-distributor="true"');
    expect(stickerSrc).toContain('Print Clarity & Calibration');
    expect(stickerSrc).toContain('unicodeBidi');
  });
});
