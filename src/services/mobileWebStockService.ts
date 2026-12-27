import { erpStore } from './erpStore';
import {
  MobileDevice,
  PurchaseInvoice,
  SalesInvoice,
  SalesReturn,
  StockAdjustment,
} from '../types/erp';
import { cleanDisplayColor, formatProductDisplayName, parseRamStorage } from '../utils/productSpecFormat';

export type MobileUnitStockStatus = 'available' | 'sold' | 'returned' | 'damaged';
export type MobileBarcodeStatus = 'valid' | 'missing' | 'duplicate' | 'dummy';

export interface MobileUnitRecord {
  id: string;
  branchId: string;
  branchName: string;
  productName: string;
  rawNameEn: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  color: string;
  sku: string;
  barcode: string;
  barcodeStatus: MobileBarcodeStatus;
  imei1: string;
  imei2: string;
  serialNumber: string;
  purchasePrice: number;
  sellingPrice: number;
  availableStock: number;
  variantAvailableStock: number;
  variantTotalUnits: number;
  variantSoldUnits: number;
  variantReturnedUnits: number;
  variantDamagedUnits: number;
  stockStatus: MobileUnitStockStatus;
  supplierName: string;
  purchaseDate: string;
  createdAt: string;
  variantKey: string;
  raw: MobileDevice;
}

export interface MobileVariantSummary {
  variantKey: string;
  branchId: string;
  branchName: string;
  productName: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  color: string;
  sku: string;
  primaryBarcode: string;
  barcodes: string[];
  purchasePrice: number;
  sellingPrice: number;
  totalUnits: number;
  availableStock: number;
  soldCount: number;
  returnedCount: number;
  damagedCount: number;
  stockValue: number;
  retailValue: number;
  units: MobileUnitRecord[];
  latestPurchaseDate: string;
  supplierName: string;
}

export interface MobileStockLedgerCalculation {
  openingStock: number;
  totalPurchase: number;
  purchaseReturn: number;
  totalSales: number;
  salesReturn: number;
  stockAdjustment: number;
  damagedStock: number;
  availableStock: number;
  soldStock: number;
  unsoldStock: number;
  lowStockModels: number;
  outOfStockModels: number;
  totalCostValuation: number;
  totalRetailValuation: number;
}

export interface MobileUnitHistory {
  purchases: Array<{
    id: string;
    invoiceNumber: string;
    date: string;
    supplier: string;
    qty: number;
    unitCost: number;
    total: number;
  }>;
  sales: Array<{
    id: string;
    invoiceNumber: string;
    date: string;
    customer: string;
    qty: number;
    unitPrice: number;
    total: number;
    paymentMethod: string;
  }>;
}

export interface MobileStockFilterOptions {
  query?: string;
  status?: 'all' | 'available' | 'sold' | 'unsold' | 'low_stock' | 'out_of_stock' | 'damaged' | 'returned';
  brand?: string;
  model?: string;
  storage?: string;
  color?: string;
  branchId?: string;
  barcodeStatus?: 'all' | MobileBarcodeStatus;
  purchaseDateFrom?: string;
  purchaseDateTo?: string;
  minAvailableQty?: number | null;
  maxAvailableQty?: number | null;
}

const DUMMY_BARCODE_RE = /^(erp-100001|dummy|demo|test|sample|none|n\/a|0+|123456|—|-)$/i;

export function isDummyOrInvalidMobileBarcode(barcode: string, unitId: string): boolean {
  const clean = (barcode || '').trim();
  if (!clean) return false;
  if (DUMMY_BARCODE_RE.test(clean)) return true;
  if (clean.toLowerCase() === (unitId || '').trim().toLowerCase()) return true;
  return false;
}

function resolveUnitStatus(
  m: MobileDevice,
  returnedImeiSet: Set<string>,
  returnedItemIdSet: Set<string>,
  damagedItemIdSet: Set<string>
): MobileUnitStockStatus {
  const rawStatus = String(m.status || 'in_stock').toLowerCase();
  if (rawStatus === 'damaged' || rawStatus === 'faulty' || damagedItemIdSet.has(m.id)) {
    return 'damaged';
  }
  if (rawStatus === 'sold') {
    return 'sold';
  }
  const imei1Low = (m.imei1 || '').trim().toLowerCase();
  if (
    rawStatus === 'returned' ||
    returnedItemIdSet.has(m.id) ||
    (imei1Low && returnedImeiSet.has(imei1Low))
  ) {
    // Returned unit that is back in stock is still available for resale, tracked as 'returned' status
    return rawStatus === 'in_stock' ? 'returned' : 'returned';
  }
  return 'available';
}

function buildVariantKey(
  branchId: string,
  brand: string,
  model: string,
  ram: string,
  storage: string,
  color: string
): string {
  return [
    (branchId || 'br-main').trim().toLowerCase(),
    (brand || '').trim().toLowerCase(),
    (model || '').trim().toLowerCase(),
    (ram || '').trim().toLowerCase(),
    (storage || '').trim().toLowerCase(),
    (color || '').trim().toLowerCase(),
  ].join('::');
}

/**
 * Single Source of Truth for Mobile Web Module:
 * Returns ALL real, branch-isolated Mobile Units with accurate IMEI/Barcode mapping,
 * duplicate-IMEI protection (never deletes DB records), and synchronized variant stock counts.
 */
export function getMobileUnitsForBranch(branchOverride?: string): MobileUnitRecord[] {
  const targetBranch = branchOverride || erpStore.activeBranchId;
  const rawMobiles = erpStore
    .filterByBranch(erpStore.mobilePhones, targetBranch)
    .filter((m) => !m.isDeleted);

  // Build returned & damaged lookup sets from real transactions in this branch
  const returnedImeiSet = new Set<string>();
  const returnedItemIdSet = new Set<string>();
  const branchReturns: SalesReturn[] = erpStore.filterByBranch(erpStore.salesReturns || [], targetBranch);
  for (const ret of branchReturns) {
    if ((ret as any).isDeleted) continue;
    for (const it of ret.items || []) {
      if (it.itemId) returnedItemIdSet.add(it.itemId);
      if (it.imei1) returnedImeiSet.add(it.imei1.trim().toLowerCase());
    }
  }

  const damagedItemIdSet = new Set<string>();
  const branchAdjustments: StockAdjustment[] = erpStore.filterByBranch(
    erpStore.stockAdjustments || [],
    targetBranch
  );
  for (const adj of branchAdjustments) {
    if ((adj as any).isDeleted) continue;
    const reason = `${adj.reason || ''} ${(adj as any).notes || ''}`.toLowerCase();
    if (reason.includes('damage') || reason.includes('broken') || reason.includes('faulty')) {
      if ((adj as any).itemId) damagedItemIdSet.add(String((adj as any).itemId));
    }
  }

  // Deduplicate ONLY identical unit IDs or identical non-empty IMEI1 within the same branch
  // (preferring in_stock over sold if corrupted duplicate exists; NEVER merging distinct IMEIs)
  const seenIds = new Set<string>();
  const imeiBestMap = new Map<string, MobileDevice>();
  const uniqueDevices: MobileDevice[] = [];

  for (const m of rawMobiles) {
    if (seenIds.has(m.id)) continue;
    seenIds.add(m.id);
    const br = erpStore.resolveCanonicalBranchId(m.branchId || 'br-main');
    const imeiKey = (m.imei1 || '').trim().toLowerCase();
    if (imeiKey) {
      const compositeKey = `${br}::${imeiKey}`;
      const existing = imeiBestMap.get(compositeKey);
      if (!existing) {
        imeiBestMap.set(compositeKey, m);
      } else {
        const existingInStock = String(existing.status || 'in_stock').toLowerCase() === 'in_stock';
        const currInStock = String(m.status || 'in_stock').toLowerCase() === 'in_stock';
        if (!existingInStock && currInStock) {
          imeiBestMap.set(compositeKey, m);
        }
      }
    } else {
      uniqueDevices.push(m);
    }
  }
  imeiBestMap.forEach((m) => uniqueDevices.push(m));

  // Count barcode occurrences per branch across distinct variants to flag real duplicates
  // (Same variant/model units intentionally share a model barcode; distinct models sharing a barcode is a duplicate)
  const barcodeVariantsMap = new Map<string, Set<string>>();
  for (const m of uniqueDevices) {
    const br = erpStore.resolveCanonicalBranchId(m.branchId || 'br-main');
    const rawBc = (m.barcode || '').trim();
    if (!rawBc || isDummyOrInvalidMobileBarcode(rawBc, m.id)) continue;
    const spec = parseRamStorage(m.ram, m.storage, m.storageRam);
    const vKey = buildVariantKey(br, m.brand || '', m.model || m.nameEn || '', spec.ram, spec.storage, cleanDisplayColor(m.color));
    const bcKey = `${br}::${rawBc.toLowerCase()}`;
    let set = barcodeVariantsMap.get(bcKey);
    if (!set) {
      set = new Set<string>();
      barcodeVariantsMap.set(bcKey, set);
    }
    set.add(vKey);
  }

  // Pre-compute per-variant stock counts
  const variantStats = new Map<
    string,
    { total: number; available: number; sold: number; returned: number; damaged: number }
  >();
  for (const m of uniqueDevices) {
    const br = erpStore.resolveCanonicalBranchId(m.branchId || 'br-main');
    const spec = parseRamStorage(m.ram, m.storage, m.storageRam);
    const vKey = buildVariantKey(br, m.brand || '', m.model || m.nameEn || '', spec.ram, spec.storage, cleanDisplayColor(m.color));
    const st = resolveUnitStatus(m, returnedImeiSet, returnedItemIdSet, damagedItemIdSet);
    const acc = variantStats.get(vKey) || { total: 0, available: 0, sold: 0, returned: 0, damaged: 0 };
    acc.total += 1;
    if (st === 'available') acc.available += 1;
    else if (st === 'returned') {
      acc.returned += 1;
      if (String(m.status || 'in_stock').toLowerCase() === 'in_stock') {
        acc.available += 1;
      }
    } else if (st === 'sold') acc.sold += 1;
    else if (st === 'damaged') acc.damaged += 1;
    variantStats.set(vKey, acc);
  }

  const units: MobileUnitRecord[] = uniqueDevices.map((m) => {
    const br = erpStore.resolveCanonicalBranchId(m.branchId || 'br-main');
    const spec = parseRamStorage(m.ram, m.storage, m.storageRam);
    const brand = (m.brand || '').trim() || 'Generic';
    const model = (m.model || '').trim() || (m.nameEn || '').trim() || 'Mobile';
    const rawNameEn = (m.nameEn || `${brand} ${model}`).trim();
    const productName = formatProductDisplayName(rawNameEn, spec.ram, spec.storage, m.storageRam, ' / ', m.model);
    const color = erpStore.settings.mobileColorEnabled !== false ? cleanDisplayColor(m.color) : '';
    const vKey = buildVariantKey(br, brand, model, spec.ram, spec.storage, color);
    const vStat = variantStats.get(vKey) || { total: 1, available: 0, sold: 0, returned: 0, damaged: 0 };
    const stockStatus = resolveUnitStatus(m, returnedImeiSet, returnedItemIdSet, damagedItemIdSet);
    const isUnitAvailable =
      stockStatus === 'available' ||
      (stockStatus === 'returned' && String(m.status || 'in_stock').toLowerCase() === 'in_stock');

    const rawBc = (m.barcode || '').trim();
    const imei1 = (m.imei1 || '').trim();
    const imei2 = (m.imei2 || '').trim();
    let barcodeStatus: MobileBarcodeStatus = 'valid';
    if (!rawBc) {
      barcodeStatus = 'missing';
    } else if (isDummyOrInvalidMobileBarcode(rawBc, m.id)) {
      barcodeStatus = 'dummy';
    } else {
      const bcVariants = barcodeVariantsMap.get(`${br}::${rawBc.toLowerCase()}`);
      if (bcVariants && bcVariants.size > 1) {
        barcodeStatus = 'duplicate';
      }
    }

    return {
      id: m.id,
      branchId: br,
      branchName: erpStore.getBranchName(br),
      productName,
      rawNameEn,
      brand,
      model,
      ram: spec.ram || '',
      storage: spec.storage || '',
      color,
      sku: (m.productCode || '').trim() || rawBc || m.id,
      barcode: rawBc,
      barcodeStatus,
      imei1,
      imei2,
      serialNumber: (m.serialNumber || '').trim(),
      purchasePrice: Math.max(0, Number(m.purchasePrice || 0)),
      sellingPrice: Math.max(0, Number(m.sellingPrice || m.barcodePrintPrice || m.mrp || 0)),
      availableStock: isUnitAvailable ? 1 : 0,
      variantAvailableStock: vStat.available,
      variantTotalUnits: vStat.total,
      variantSoldUnits: vStat.sold,
      variantReturnedUnits: vStat.returned,
      variantDamagedUnits: vStat.damaged,
      stockStatus,
      supplierName: (m.supplierName || '').trim() || '—',
      purchaseDate: (m.purchaseDate || m.createdAt || '').slice(0, 10),
      createdAt: m.createdAt || '',
      variantKey: vKey,
      raw: m,
    };
  });

  // Sort newest first, available units first
  return units.sort((a, b) => {
    if (a.availableStock !== b.availableStock) return b.availableStock - a.availableStock;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

/**
 * Groups distinct IMEI units by exact variant (Branch + Brand + Model + RAM + Storage + Color)
 * so Search / Stock List / POS NEVER show duplicate product rows while keeping every real variant & IMEI intact.
 */
export function groupMobileUnitsByVariant(units: MobileUnitRecord[]): MobileVariantSummary[] {
  const map = new Map<string, MobileVariantSummary>();
  for (const u of units) {
    let grp = map.get(u.variantKey);
    if (!grp) {
      grp = {
        variantKey: u.variantKey,
        branchId: u.branchId,
        branchName: u.branchName,
        productName: u.productName,
        brand: u.brand,
        model: u.model,
        ram: u.ram,
        storage: u.storage,
        color: u.color,
        sku: u.sku,
        primaryBarcode: u.barcodeStatus === 'valid' ? u.barcode : u.barcode || '',
        barcodes: u.barcode ? [u.barcode] : [],
        purchasePrice: u.purchasePrice,
        sellingPrice: u.sellingPrice,
        totalUnits: 0,
        availableStock: 0,
        soldCount: 0,
        returnedCount: 0,
        damagedCount: 0,
        stockValue: 0,
        retailValue: 0,
        units: [],
        latestPurchaseDate: u.purchaseDate,
        supplierName: u.supplierName,
      };
      map.set(u.variantKey, grp);
    }
    grp.units.push(u);
    grp.totalUnits += 1;
    if (u.availableStock > 0) {
      grp.availableStock += 1;
      grp.stockValue += u.purchasePrice;
      grp.retailValue += u.sellingPrice;
    }
    if (u.stockStatus === 'sold') grp.soldCount += 1;
    if (u.stockStatus === 'returned') grp.returnedCount += 1;
    if (u.stockStatus === 'damaged') grp.damagedCount += 1;
    if (u.barcode && !grp.barcodes.includes(u.barcode)) grp.barcodes.push(u.barcode);
    if (!grp.primaryBarcode && u.barcode && u.barcodeStatus === 'valid') {
      grp.primaryBarcode = u.barcode;
    }
    if (u.purchasePrice > 0 && grp.purchasePrice <= 0) grp.purchasePrice = u.purchasePrice;
    if (u.sellingPrice > 0 && grp.sellingPrice <= 0) grp.sellingPrice = u.sellingPrice;
    if (u.purchaseDate && u.purchaseDate > grp.latestPurchaseDate) {
      grp.latestPurchaseDate = u.purchaseDate;
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.availableStock !== a.availableStock) return b.availableStock - a.availableStock;
    return a.productName.localeCompare(b.productName);
  });
}

/**
 * Unified Search & Filter for Mobile Units (Name, Brand, Model, IMEI1, IMEI2, Barcode, SKU, RAM, Storage, Color).
 */
export function filterMobileUnits(
  units: MobileUnitRecord[],
  filters: MobileStockFilterOptions
): MobileUnitRecord[] {
  const q = (filters.query || '').trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  const lowThreshold = Math.max(1, Number(erpStore.settings.lowStockThresholdDefault || 2));

  return units.filter((u) => {
    if (filters.branchId && filters.branchId !== 'ALL' && !erpStore.isSameBranch(u.branchId, filters.branchId)) {
      return false;
    }
    if (filters.brand && filters.brand !== 'ALL' && u.brand.toLowerCase() !== filters.brand.toLowerCase()) {
      return false;
    }
    if (filters.model && filters.model !== 'ALL' && u.model.toLowerCase() !== filters.model.toLowerCase()) {
      return false;
    }
    if (filters.storage && filters.storage !== 'ALL' && u.storage.toLowerCase() !== filters.storage.toLowerCase()) {
      return false;
    }
    if (filters.color && filters.color !== 'ALL' && u.color.toLowerCase() !== filters.color.toLowerCase()) {
      return false;
    }
    if (filters.barcodeStatus && filters.barcodeStatus !== 'all' && u.barcodeStatus !== filters.barcodeStatus) {
      return false;
    }
    if (filters.purchaseDateFrom && u.purchaseDate && u.purchaseDate < filters.purchaseDateFrom) {
      return false;
    }
    if (filters.purchaseDateTo && u.purchaseDate && u.purchaseDate > filters.purchaseDateTo) {
      return false;
    }
    if (filters.minAvailableQty !== undefined && filters.minAvailableQty !== null) {
      if (u.variantAvailableStock < filters.minAvailableQty) return false;
    }
    if (filters.maxAvailableQty !== undefined && filters.maxAvailableQty !== null) {
      if (u.variantAvailableStock > filters.maxAvailableQty) return false;
    }

    switch (filters.status) {
      case 'available':
      case 'unsold':
        if (u.availableStock <= 0) return false;
        break;
      case 'sold':
        if (u.stockStatus !== 'sold') return false;
        break;
      case 'damaged':
        if (u.stockStatus !== 'damaged') return false;
        break;
      case 'returned':
        if (u.stockStatus !== 'returned') return false;
        break;
      case 'low_stock':
        if (u.variantAvailableStock <= 0 || u.variantAvailableStock > lowThreshold) return false;
        break;
      case 'out_of_stock':
        if (u.variantAvailableStock > 0) return false;
        break;
      default:
        break;
    }

    if (terms.length > 0) {
      const haystack = [
        u.productName,
        u.rawNameEn,
        u.brand,
        u.model,
        u.ram,
        u.storage,
        u.color,
        u.sku,
        u.barcode,
        u.imei1,
        u.imei2,
        u.serialNumber,
        u.branchName,
        u.supplierName,
      ]
        .join(' ')
        .toLowerCase();
      if (!terms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });
}

/**
 * Exact Mobile Stock Calculation combining real Purchase, Purchase Return, Sales, Sales Return,
 * Adjustments, Damaged, and Available Stock for the active branch.
 */
export function computeMobileStockCalculation(branchOverride?: string): MobileStockLedgerCalculation {
  const targetBranch = branchOverride || erpStore.activeBranchId;
  const units = getMobileUnitsForBranch(targetBranch);
  const variants = groupMobileUnitsByVariant(units);
  const lowThreshold = Math.max(1, Number(erpStore.settings.lowStockThresholdDefault || 2));

  const isMobileLine = (it: any, docType?: string): boolean => {
    if (it.itemType === 'mobile' || it.recordCategory === 'mobile') return true;
    if (docType === 'mobile' && !it.itemType) return true;
    return false;
  };

  let totalPurchase = 0;
  const purchases: PurchaseInvoice[] = erpStore.filterByBranch(erpStore.purchases || [], targetBranch);
  for (const p of purchases) {
    if (p.isDeleted || p.status !== 'posted') continue;
    for (const it of p.items || []) {
      if (isMobileLine(it, p.type)) totalPurchase += Math.max(0, Number(it.quantity || 0));
    }
  }

  let purchaseReturn = 0;
  for (const pr of erpStore.filterByBranch(erpStore.purchaseReturns || [], targetBranch)) {
    if ((pr as any).isDeleted) continue;
    for (const it of pr.items || []) {
      if (isMobileLine(it)) purchaseReturn += Math.max(0, Number(it.quantity || 0));
    }
  }

  let totalSales = 0;
  const sales: SalesInvoice[] = erpStore.filterByBranch(erpStore.sales || [], targetBranch);
  for (const s of sales) {
    if (s.isDeleted || s.status !== 'posted') continue;
    for (const it of s.items || []) {
      if (isMobileLine(it, s.type)) totalSales += Math.max(0, Number(it.quantity || 0));
    }
  }

  let salesReturn = 0;
  for (const sr of erpStore.filterByBranch(erpStore.salesReturns || [], targetBranch)) {
    if ((sr as any).isDeleted) continue;
    for (const it of sr.items || []) {
      if (isMobileLine(it)) salesReturn += Math.max(0, Number(it.quantity || 0));
    }
  }

  let stockAdjustment = 0;
  for (const adj of erpStore.filterByBranch(erpStore.stockAdjustments || [], targetBranch)) {
    if ((adj as any).isDeleted) continue;
    if ((adj as any).itemType === 'mobile' || (adj as any).category === 'mobile') {
      stockAdjustment += Number((adj as any).quantityChange ?? (adj as any).difference ?? 0);
    }
  }

  const availableStock = units.filter((u) => u.availableStock > 0).length;
  const soldStock = units.filter((u) => u.stockStatus === 'sold').length;
  const damagedStock = units.filter((u) => u.stockStatus === 'damaged').length;
  const netLedgerFromTx = totalPurchase - purchaseReturn - totalSales + salesReturn + stockAdjustment - damagedStock;
  const openingStock = Math.max(0, availableStock - Math.max(0, netLedgerFromTx));

  const lowStockModels = variants.filter((v) => v.availableStock > 0 && v.availableStock <= lowThreshold).length;
  const outOfStockModels = variants.filter((v) => v.availableStock <= 0).length;
  const totalCostValuation = Number(
    units.reduce((sum, u) => sum + (u.availableStock > 0 ? u.purchasePrice : 0), 0).toFixed(2)
  );
  const totalRetailValuation = Number(
    units.reduce((sum, u) => sum + (u.availableStock > 0 ? u.sellingPrice : 0), 0).toFixed(2)
  );

  return {
    openingStock,
    totalPurchase,
    purchaseReturn,
    totalSales,
    salesReturn,
    stockAdjustment,
    damagedStock,
    availableStock,
    soldStock,
    unsoldStock: availableStock,
    lowStockModels,
    outOfStockModels,
    totalCostValuation,
    totalRetailValuation,
  };
}

/**
 * Fetches real Purchase History & Sales History for a specific Mobile Unit or Variant (zero dummy data).
 */
export function getMobileUnitHistory(unit: MobileUnitRecord): MobileUnitHistory {
  const targetBranch = unit.branchId;
  const matchesLine = (it: any): boolean => {
    if (!it) return false;
    if (it.itemId && it.itemId === unit.id) return true;
    if (unit.imei1 && it.imei1 && String(it.imei1).trim().toLowerCase() === unit.imei1.toLowerCase()) return true;
    if (unit.barcode && it.barcode && String(it.barcode).trim().toLowerCase() === unit.barcode.toLowerCase()) return true;
    const itName = String(it.nameEn || `${it.brand || ''} ${it.model || ''}`).trim().toLowerCase();
    if (itName && itName === unit.rawNameEn.toLowerCase()) return true;
    return false;
  };

  const purchases: MobileUnitHistory['purchases'] = [];
  for (const p of erpStore.filterByBranch(erpStore.purchases || [], targetBranch)) {
    if (p.isDeleted || p.status !== 'posted') continue;
    for (const it of p.items || []) {
      if (matchesLine(it)) {
        purchases.push({
          id: p.id,
          invoiceNumber: p.invoiceNumber,
          date: p.purchaseDate,
          supplier: p.partyName || 'Supplier',
          qty: Number(it.quantity || 1),
          unitCost: Number(it.unitCost ?? it.unitPrice ?? 0),
          total: Number(it.total || 0),
        });
      }
    }
  }

  const sales: MobileUnitHistory['sales'] = [];
  for (const s of erpStore.filterByBranch(erpStore.sales || [], targetBranch)) {
    if (s.isDeleted || s.status !== 'posted') continue;
    for (const it of s.items || []) {
      if (matchesLine(it)) {
        sales.push({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          date: s.saleDate,
          customer: s.customerName || 'Walk-in Customer',
          qty: Number(it.quantity || 1),
          unitPrice: Number(it.unitPrice || 0),
          total: Number(it.total || 0),
          paymentMethod: s.paymentMethod || 'cash',
        });
      }
    }
  }

  purchases.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  sales.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return { purchases, sales };
}

/**
 * Generates and persists a unique real barcode for a Mobile unit ONLY if its barcode is
 * missing, dummy, or duplicate. NEVER overwrites an existing valid barcode.
 */
export async function generateMobileBarcodeForUnit(
  unitId: string
): Promise<{ updated: boolean; barcode: string; reason: string }> {
  const mob = erpStore.mobilePhones.find((m) => m.id === unitId && !m.isDeleted);
  if (!mob) {
    throw new Error('Mobile product not found in database.');
  }
  const existingBc = (mob.barcode || '').trim();
  const branchId = erpStore.resolveCanonicalBranchId(mob.branchId || erpStore.activeBranchId || 'br-main');
  const units = getMobileUnitsForBranch(branchId);
  const unitInfo = units.find((u) => u.id === unitId);

  if (existingBc && unitInfo?.barcodeStatus === 'valid') {
    return {
      updated: false,
      barcode: existingBc,
      reason: 'Existing valid barcode preserved (not overwritten).',
    };
  }

  // Generate unique branch barcode guaranteed not to collide with any product
  let candidate = erpStore.generateUniqueBranchBarcode(branchId);
  const usedSet = new Set<string>();
  for (const m of erpStore.mobilePhones) {
    if (!m.isDeleted && m.barcode) usedSet.add(m.barcode.trim().toLowerCase());
  }
  for (const w of erpStore.watches) {
    if (!w.isDeleted && w.barcode) usedSet.add(w.barcode.trim().toLowerCase());
  }
  for (const a of erpStore.accessories) {
    if (!a.isDeleted && a.barcode) usedSet.add(a.barcode.trim().toLowerCase());
  }
  let guard = 0;
  while (usedSet.has(candidate.toLowerCase()) && guard < 50) {
    candidate = erpStore.generateUniqueBranchBarcode(branchId);
    guard += 1;
  }

  mob.barcode = candidate;
  if (!mob.productCode || isDummyOrInvalidMobileBarcode(mob.productCode, mob.id)) {
    mob.productCode = candidate;
  }
  await (erpStore as any).persistDoc?.('mobile_inventory', mob.id, mob);
  erpStore.buildFastSearchIndex();
  (erpStore as any).notify?.();
  return {
    updated: true,
    barcode: candidate,
    reason: 'Unique barcode generated and saved.',
  };
}

/**
 * Generates unique barcodes for ALL eligible Mobile units in the active branch
 * (missing, dummy, or duplicate barcode only). Existing valid barcodes are untouched.
 */
export async function generateBarcodesForAllEligibleMobiles(
  branchOverride?: string
): Promise<{ generatedCount: number; skippedValidCount: number }> {
  const units = getMobileUnitsForBranch(branchOverride);
  let generatedCount = 0;
  let skippedValidCount = 0;
  for (const u of units) {
    if (u.barcodeStatus === 'valid') {
      skippedValidCount += 1;
      continue;
    }
    const res = await generateMobileBarcodeForUnit(u.id);
    if (res.updated) generatedCount += 1;
  }
  return { generatedCount, skippedValidCount };
}
