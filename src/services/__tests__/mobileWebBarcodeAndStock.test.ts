import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  computeMobileStockCalculation,
  filterMobileUnits,
  generateBarcodesForAllEligibleMobiles,
  generateMobileBarcodeForUnit,
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
  isDummyOrInvalidMobileBarcode,
} from '../mobileWebStockService';

describe('MY ERP SHOP Mobile Web Module — Barcode, Advanced Stock, IMEI & Duplicate Search Fix', () => {
  const origMobiles = [...erpStore.mobilePhones];
  const origSales = [...erpStore.sales];
  const origPurchases = [...erpStore.purchases];
  const origReturns = [...erpStore.salesReturns];
  const origBranches = [...erpStore.branches];

  beforeEach(() => {
    erpStore.branches = [
      { id: 'br-a', name: 'Branch Alpha', branchCode: 'BR-A', isActive: true } as any,
      { id: 'br-b', name: 'Branch Beta', branchCode: 'BR-B', isActive: true } as any,
    ];
    erpStore.mobilePhones = [
      // 3 available units of Samsung A36 5G 6GB/256GB Black (distinct IMEIs, same variant)
      {
        id: 'mob-a36-1',
        branchId: 'br-a',
        brand: 'Samsung',
        model: 'A36 5G',
        nameEn: 'Samsung A36 5G',
        ram: '6GB',
        storage: '256GB',
        color: 'Black',
        productCode: 'SAM-A36-256-BLK',
        barcode: '14000101',
        imei1: '351111111111111',
        imei2: '351111111111112',
        purchasePrice: 565,
        sellingPrice: 680,
        status: 'in_stock',
        supplierName: 'RP Tech',
        purchaseDate: '2026-12-01',
        createdAt: '2026-12-01T10:00:00.000Z',
      } as any,
      {
        id: 'mob-a36-2',
        branchId: 'br-a',
        brand: 'Samsung',
        model: 'A36 5G',
        nameEn: 'Samsung A36 5G',
        ram: '6GB',
        storage: '256GB',
        color: 'Black',
        productCode: 'SAM-A36-256-BLK',
        barcode: '14000101',
        imei1: '351111111111222',
        purchasePrice: 565,
        sellingPrice: 680,
        status: 'in_stock',
        supplierName: 'RP Tech',
        purchaseDate: '2026-12-02',
        createdAt: '2026-12-02T10:00:00.000Z',
      } as any,
      // 1 sold unit of Samsung A36 5G
      {
        id: 'mob-a36-3-sold',
        branchId: 'br-a',
        brand: 'Samsung',
        model: 'A36 5G',
        nameEn: 'Samsung A36 5G',
        ram: '6GB',
        storage: '256GB',
        color: 'Black',
        productCode: 'SAM-A36-256-BLK',
        barcode: '14000101',
        imei1: '351111111111333',
        purchasePrice: 565,
        sellingPrice: 680,
        status: 'sold',
        supplierName: 'RP Tech',
        purchaseDate: '2026-12-01',
        createdAt: '2026-12-01T11:00:00.000Z',
      } as any,
      // Different color variant (White) — MUST NOT merge with Black!
      {
        id: 'mob-a36-white',
        branchId: 'br-a',
        brand: 'Samsung',
        model: 'A36 5G',
        nameEn: 'Samsung A36 5G',
        ram: '6GB',
        storage: '256GB',
        color: 'White',
        productCode: 'SAM-A36-256-WHT',
        barcode: '', // Missing barcode
        imei1: '351111111111444',
        purchasePrice: 565,
        sellingPrice: 680,
        status: 'in_stock',
        supplierName: 'RP Tech',
        purchaseDate: '2026-12-03',
        createdAt: '2026-12-03T10:00:00.000Z',
      } as any,
      // Dummy barcode unit (ERP-100001)
      {
        id: 'mob-vivo-dummy',
        branchId: 'br-a',
        brand: 'Vivo',
        model: 'Y05',
        nameEn: 'Vivo Y05',
        ram: '4GB',
        storage: '128GB',
        color: 'Blue',
        productCode: 'VIV-Y05',
        barcode: 'ERP-100001',
        imei1: '352222222222111',
        purchasePrice: 540,
        sellingPrice: 699,
        status: 'in_stock',
        supplierName: 'Doha Dist',
        purchaseDate: '2026-12-04',
        createdAt: '2026-12-04T10:00:00.000Z',
      } as any,
      // Corrupted duplicate IMEI record (same IMEI1 as mob-a36-1) — must not show twice!
      {
        id: 'mob-a36-dup-imei',
        branchId: 'br-a',
        brand: 'Samsung',
        model: 'A36 5G',
        nameEn: 'Samsung A36 5G',
        ram: '6GB',
        storage: '256GB',
        color: 'Black',
        productCode: 'SAM-A36-256-BLK',
        barcode: '14000101',
        imei1: '351111111111111',
        purchasePrice: 565,
        sellingPrice: 680,
        status: 'sold',
        createdAt: '2026-12-01T09:00:00.000Z',
      } as any,
      // Branch B mobile — MUST NEVER leak into Branch A!
      {
        id: 'mob-branch-b-only',
        branchId: 'br-b',
        brand: 'Apple',
        model: 'iPhone 16 Pro',
        nameEn: 'Apple iPhone 16 Pro',
        ram: '8GB',
        storage: '256GB',
        color: 'Titanium',
        productCode: 'APL-16PRO',
        barcode: '24000999',
        imei1: '359999999999999',
        purchasePrice: 3800,
        sellingPrice: 4300,
        status: 'in_stock',
        createdAt: '2026-12-05T10:00:00.000Z',
      } as any,
    ];
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.salesReturns = [];
  });

  afterEach(() => {
    erpStore.mobilePhones = [...origMobiles];
    erpStore.sales = [...origSales];
    erpStore.purchases = [...origPurchases];
    erpStore.salesReturns = [...origReturns];
    erpStore.branches = [...origBranches];
  });

  it('returns ALL real mobile products in branch (not just 1), isolates branches, and deduplicates identical IMEI1', () => {
    const unitsA = getMobileUnitsForBranch('br-a');
    // 6 records in br-a minus 1 duplicate IMEI = 5 distinct real mobile units
    expect(unitsA).toHaveLength(5);
    expect(unitsA.some((u) => u.id === 'mob-branch-b-only')).toBe(false);
    // Identical IMEI 351111111111111 appears only once (preferring in_stock mob-a36-1)
    const imei1Hits = unitsA.filter((u) => u.imei1 === '351111111111111');
    expect(imei1Hits).toHaveLength(1);
    expect(imei1Hits[0].id).toBe('mob-a36-1');
    expect(imei1Hits[0].availableStock).toBe(1);
  });

  it('detects missing & dummy barcodes, generates unique barcodes safely, and NEVER overwrites existing valid barcodes', async () => {
    expect(isDummyOrInvalidMobileBarcode('ERP-100001', 'mob-vivo-dummy')).toBe(true);
    expect(isDummyOrInvalidMobileBarcode('14000101', 'mob-a36-1')).toBe(false);

    const unitsBefore = getMobileUnitsForBranch('br-a');
    expect(unitsBefore.find((u) => u.id === 'mob-a36-1')?.barcodeStatus).toBe('valid');
    expect(unitsBefore.find((u) => u.id === 'mob-a36-white')?.barcodeStatus).toBe('missing');
    expect(unitsBefore.find((u) => u.id === 'mob-vivo-dummy')?.barcodeStatus).toBe('dummy');

    // Valid barcode must NOT be overwritten
    const preserved = await generateMobileBarcodeForUnit('mob-a36-1');
    expect(preserved.updated).toBe(false);
    expect(preserved.barcode).toBe('14000101');

    // Bulk generate fills missing + dummy only
    const bulkRes = await generateBarcodesForAllEligibleMobiles('br-a');
    expect(bulkRes.generatedCount).toBe(2);
    expect(bulkRes.skippedValidCount).toBe(3);

    const unitsAfter = getMobileUnitsForBranch('br-a');
    expect(unitsAfter.every((u) => u.barcodeStatus === 'valid')).toBe(true);
    expect(unitsAfter.find((u) => u.id === 'mob-a36-1')?.barcode).toBe('14000101');
    expect(unitsAfter.find((u) => u.id === 'mob-vivo-dummy')?.barcode).not.toBe('ERP-100001');
  });

  it('groups variants without duplicates while keeping distinct colors/models separate and preserving exact availableStock', () => {
    const units = getMobileUnitsForBranch('br-a');
    const variants = groupMobileUnitsByVariant(units);
    // 3 variants: Samsung A36 Black (2 avail, 1 sold), Samsung A36 White (1 avail), Vivo Y05 Blue (1 avail)
    expect(variants).toHaveLength(3);

    const a36Black = variants.find((v) => v.model === 'A36 5G' && v.color === 'Black')!;
    const a36White = variants.find((v) => v.model === 'A36 5G' && v.color === 'White')!;
    expect(a36Black.availableStock).toBe(2);
    expect(a36Black.soldCount).toBe(1);
    expect(a36White.availableStock).toBe(1);

    // Search by exact IMEI finds exact unit; clearing restores full list
    const imeiSearch = filterMobileUnits(units, { query: '351111111111222' });
    expect(imeiSearch).toHaveLength(1);
    expect(imeiSearch[0].id).toBe('mob-a36-2');

    const cleared = filterMobileUnits(units, { query: '' });
    expect(cleared).toHaveLength(5);
  });

  it('calculates exact Mobile Stock Ledger (Available, Sold, Valuation) consistently across screens', () => {
    const ledger = computeMobileStockCalculation('br-a');
    // Available: mob-a36-1, mob-a36-2, mob-a36-white, mob-vivo-dummy = 4
    expect(ledger.availableStock).toBe(4);
    expect(ledger.soldStock).toBe(1);
    expect(ledger.totalCostValuation).toBe(565 * 3 + 540);
    expect(ledger.totalRetailValuation).toBe(680 * 3 + 699);
  });
});
