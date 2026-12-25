import { describe, expect, it } from 'vitest';
import {
  formatNoStockTargetLabel,
  isStrictRepairingAccessory,
  resolveLineItemCategory,
  resolveNoStockTargetCategory,
  stampAccessoryCategory,
} from '../categoryIsolation';
import type { AccessoryItem, LineItem } from '../../types/erp';

const makeNoStockAccessory = (overrides: Partial<AccessoryItem> = {}): AccessoryItem => ({
  id: 'acc-program',
  branchId: 'branch-main',
  itemCode: '14000013',
  sku: 'PROGRAM',
  barcode: '14000013',
  nameEn: 'PROGRAM',
  localName: 'برنامج',
  brand: '',
  category: 'No Stock Service',
  noStockServiceWork: true,
  stock: 0,
  minStockAlert: 0,
  purchasePrice: 0,
  sellingPrice: 50,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('No Stock Item / Service category routing (Option 2)', () => {
  it('preserves legacy No Stock items without noStockTargetCategory in repairing until edited (Option 2)', () => {
    const legacyProgram = makeNoStockAccessory({
      recordCategory: 'repairing',
    });

    expect(resolveNoStockTargetCategory(legacyProgram)).toBe('repairing');
    expect(isStrictRepairingAccessory(legacyProgram)).toBe(true);

    const legacyLine: LineItem = {
      itemId: legacyProgram.id,
      itemType: 'no_stock_service',
      isNoStockService: true,
      category: 'No Stock Service',
      nameEn: 'PROGRAM',
      quantity: 1,
      unitPrice: 50,
      purchaseCost: 0,
      discount: 0,
      total: 50,
    };
    expect(resolveLineItemCategory(legacyLine)).toBe('repairing');
  });

  it('removes PROGRAM from Mobile Repairing as soon as Target Category is changed to Normal / None', () => {
    const editedProgram = stampAccessoryCategory(
      makeNoStockAccessory({
        noStockWorkKind: 'no_stock_item',
        noStockTargetCategory: 'normal',
        category: 'No Stock Item',
      })
    );

    expect(resolveNoStockTargetCategory(editedProgram)).toBe('normal');
    expect(editedProgram.recordCategory).toBe('general_accessories');
    expect(isStrictRepairingAccessory(editedProgram)).toBe(false);

    // Billed from Unified / General POS -> Normal Cash (general_accessories)
    const normalPosLine: LineItem = {
      itemId: editedProgram.id,
      itemType: 'no_stock_service',
      isNoStockService: true,
      noStockTargetCategory: 'normal',
      recordCategory: 'general_accessories',
      category: 'No Stock Item',
      nameEn: 'PROGRAM',
      quantity: 1,
      unitPrice: 50,
      purchaseCost: 0,
      discount: 0,
      total: 50,
    };
    expect(resolveLineItemCategory(normalPosLine)).toBe('general_accessories');

    // Billed from Watch POS -> Watch Cash
    expect(
      resolveLineItemCategory({
        ...normalPosLine,
        recordCategory: 'watch',
      })
    ).toBe('watch');

    // Billed from Mobile POS -> Mobile Cash
    expect(
      resolveLineItemCategory({
        ...normalPosLine,
        recordCategory: 'mobile',
      })
    ).toBe('mobile');
  });

  it('routes Watch, Mobile, General Accessories, and Service Work No Stock items strictly to their selected department', () => {
    const watchNoStock = stampAccessoryCategory(
      makeNoStockAccessory({
        id: 'ns-watch',
        nameEn: 'Watch Battery Change',
        noStockWorkKind: 'no_stock_item',
        noStockTargetCategory: 'watch',
        category: 'No Stock Item',
      })
    );
    const mobileNoStock = stampAccessoryCategory(
      makeNoStockAccessory({
        id: 'ns-mobile',
        nameEn: 'Mobile Setup Charge',
        noStockWorkKind: 'no_stock_item',
        noStockTargetCategory: 'mobile',
        category: 'No Stock Item',
      })
    );
    const generalNoStock = stampAccessoryCategory(
      makeNoStockAccessory({
        id: 'ns-general',
        nameEn: 'Gift Wrap',
        noStockWorkKind: 'no_stock_item',
        noStockTargetCategory: 'general_accessories',
        category: 'No Stock Item',
      })
    );
    const serviceNoStock = stampAccessoryCategory(
      makeNoStockAccessory({
        id: 'ns-service',
        nameEn: 'IC Reballing Labor',
        noStockWorkKind: 'service_work',
        noStockTargetCategory: 'repairing',
        category: 'No Stock Service',
      })
    );

    expect(isStrictRepairingAccessory(watchNoStock)).toBe(false);
    expect(isStrictRepairingAccessory(mobileNoStock)).toBe(false);
    expect(isStrictRepairingAccessory(generalNoStock)).toBe(false);
    expect(isStrictRepairingAccessory(serviceNoStock)).toBe(true);

    expect(watchNoStock.recordCategory).toBe('watch');
    expect(mobileNoStock.recordCategory).toBe('mobile');
    expect(generalNoStock.recordCategory).toBe('general_accessories');
    expect(serviceNoStock.recordCategory).toBe('repairing');

    const lookup = {
      noStockTargetById: new Map([
        [watchNoStock.id, 'watch' as const],
        [mobileNoStock.id, 'mobile' as const],
        [generalNoStock.id, 'general_accessories' as const],
        [serviceNoStock.id, 'repairing' as const],
      ]),
    };

    const baseLine = (itemId: string): LineItem => ({
      itemId,
      itemType: 'no_stock_service',
      isNoStockService: true,
      category: 'No Stock Item',
      nameEn: itemId,
      quantity: 1,
      unitPrice: 25,
      purchaseCost: 0,
      discount: 0,
      total: 25,
    });

    expect(resolveLineItemCategory(baseLine(watchNoStock.id), undefined, lookup)).toBe('watch');
    expect(resolveLineItemCategory(baseLine(mobileNoStock.id), undefined, lookup)).toBe('mobile');
    expect(resolveLineItemCategory(baseLine(generalNoStock.id), undefined, lookup)).toBe('general_accessories');
    expect(resolveLineItemCategory(baseLine(serviceNoStock.id), undefined, lookup)).toBe('repairing');

    expect(formatNoStockTargetLabel('normal')).toContain('Normal');
    expect(formatNoStockTargetLabel('watch')).toContain('Watch');
    expect(formatNoStockTargetLabel('mobile')).toContain('Mobile');
    expect(formatNoStockTargetLabel('general_accessories')).toContain('General');
    expect(formatNoStockTargetLabel('repairing')).toContain('Service');
  });

  it('wires Service (Mobile Repairing) and Normal (Mobile + Watch + General Accessories) across Add Item, Stock Master, and POS Billing', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const readFile = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

    const unifiedModalSrc = readFile('src/components/UnifiedAddProductModal.tsx');
    expect(unifiedModalSrc).toContain('data-testid="no-stock-category-selector"');
    expect(unifiedModalSrc).toContain('data-testid="no-stock-cat-normal"');
    expect(unifiedModalSrc).toContain('data-testid="no-stock-cat-service"');
    expect(unifiedModalSrc).toContain('noStockWorkKind: resolvedNoStockKind');
    expect(unifiedModalSrc).toContain('noStockTargetCategory: resolvedNoStockTarget');

    const ledgerSrc = readFile('src/utils/stockMasterLedger.ts');
    expect(ledgerSrc).toContain('noStockTargetCategory?: NoStockTargetCategory;');
    expect(ledgerSrc).toContain('noStockTargetCategory: primary.noStockTargetCategory,');

    const inventorySrc = readFile('src/components/InventoryView.tsx');
    expect(inventorySrc).toContain("const isNormalNoStock = Boolean(p.noStockServiceWork && p.noStockTargetCategory === 'normal');");
    expect(inventorySrc).toContain("if (activeTab === 'mobiles' && p.kind !== 'mobile' && !isNormalNoStock) return false;");
    expect(inventorySrc).toContain("if (activeTab === 'watches' && p.kind !== 'watch' && !isNormalNoStock) return false;");
    expect(inventorySrc).toContain("if (activeTab === 'general_accessories' && p.kind !== 'normal_stock' && !isNormalNoStock) return false;");

    const salesPosSrc = readFile('src/components/SalesBillingView.tsx');
    expect(salesPosSrc).toContain(": deptFilter === 'no_stock_service' || deptFilter === 'general_accessories'");
    expect(salesPosSrc).toContain('<option value="general_accessories">{t(\'General Accessories\')}</option>');
  });
});
