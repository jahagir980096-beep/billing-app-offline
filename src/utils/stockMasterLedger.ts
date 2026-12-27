import {
  AccessoryItem,
  Branch,
  LineItem,
  MobileDevice,
  NoStockTargetCategory,
  PurchaseInvoice,
  PurchaseReturn,
  SalesInvoice,
  SalesReturn,
  StockAdjustment,
  StockBatch,
  WatchItem,
} from '../types/erp';
import { resolveTranslatedName } from '../services/autoTranslate';
import { normalizeDisplayedPriceCode } from '../services/security';
import { erpStore } from '../services/erpStore';
import {
  formatNoStockTargetLabel,
  isGeneralAccessoryItem,
  isNoStockServiceCategory,
  normalizeGeneralAccessorySubCategoryLabel,
  resolveNoStockTargetCategory,
} from './categoryIsolation';
import {
  cleanDisplayColor,
  formatProductDisplayName,
  parseRamStorage,
  stripVariantSpecFromTitle,
} from './productSpecFormat';

export type ConsolidatedKind = 'mobile' | 'watch' | 'normal_stock' | 'service';
export type ConsolidatedModule = 'mobile' | 'watch' | 'accessory';

export interface BranchStockLedgerRow {
  branchId: string;
  branchName: string;
  openingQty: number;
  purchasedQty: number;
  soldQty: number;
  salesReturnQty: number;
  purchaseReturnQty: number;
  adjustmentNetQty: number;
  availableQty: number;
  liveStoreQty: number;
}

export interface ProductPurchaseHistoryRow {
  id: string;
  invoiceId: string;
  purchaseDate: string;
  time: string;
  supplierName: string;
  invoiceNumber: string;
  itemName: string;
  qty: number;
  purchaseRate: number;
  totalAmount: number;
  branchId: string;
  branchName: string;
}

export interface ProductSalesHistoryRow {
  id: string;
  invoiceId: string;
  saleDate: string;
  time: string;
  customerName: string;
  invoiceNumber: string;
  productName: string;
  soldQty: number;
  sellingRate: number;
  totalAmount: number;
  branchId: string;
  branchName: string;
}

export interface ProductMovementHistoryRow {
  id: string;
  date: string;
  type: 'Sales Return' | 'Purchase Return' | 'Adjustment';
  referenceNumber: string;
  partyOrRoute: string;
  qty: number;
  signedQty: number;
  status: string;
  branchName: string;
  notes?: string;
}

export interface ConsolidatedImeiUnit {
  id: string;
  imei1: string;
  imei2?: string;
  status: string;
  branchId: string;
  branchName: string;
  purchaseInvoiceNumber?: string;
  purchaseDate?: string;
  supplierName?: string;
  saleInvoiceNumber?: string;
  saleDate?: string;
  customerName?: string;
  purchasePrice: number;
  sellingPrice: number;
  barcode?: string;
}

export interface ConsolidatedStockProduct {
  uid: string;
  consolidationKey: string;
  primaryItemId: string;
  sourceItemIds: string[];
  kind: ConsolidatedKind;
  detailModule: ConsolidatedModule;

  // 18 core required details
  productName: string;
  itemCode: string;
  barcode: string;
  englishName: string;
  arabicName: string;
  brand: string;
  category: string;
  branchId: string;
  branchName: string;
  totalPurchasedQty: number;
  totalSoldQty: number;
  availableStockQty: number;
  returnedQty: number;
  salesReturnQty: number;
  purchaseReturnQty: number;
  openingStockQty: number;
  adjustmentNetQty: number;
  purchaseCost: number;
  averagePurchaseCost: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  costCode: string;
  totalStockCostValue: number;
  totalStockRetailValue: number;

  // Additional ERP metadata
  model: string;
  ram?: string;
  storage?: string;
  color?: string;
  warrantyPeriod?: string;
  unit?: string;
  piecesPerBox?: number;
  minStockAlert: number;
  noStockServiceWork: boolean;
  noStockTargetCategory?: NoStockTargetCategory;
  hasDamagedUnits: boolean;
  damagedCount: number;
  statusLabel: 'Available' | 'Low Stock' | 'Out of Stock' | 'Damaged' | 'Service Work';
  allBarcodes: string[];
  allItemCodes: string[];
  historicalBarcodes: string[];
  historicalNames: string[];
  imeiUnits: ConsolidatedImeiUnit[];
  branchBreakdown: BranchStockLedgerRow[];
  purchaseHistory: ProductPurchaseHistoryRow[];
  salesHistory: ProductSalesHistoryRow[];
  movementHistory: ProductMovementHistoryRow[];
  totalPurchaseAmount: number;
  totalSalesAmount: number;
  mergedEntryCount?: number;
  productGroupKey: string;
  productGroupName: string;
  productGroupTotalQty: number;
  productGroupBarcodeCount: number;
  latestCreatedAt?: string;
  primaryRaw: MobileDevice | WatchItem | AccessoryItem;
}

export interface BuildStockMasterInput {
  mobiles: MobileDevice[];
  watches: WatchItem[];
  accessories: AccessoryItem[];
  purchases: PurchaseInvoice[];
  sales: SalesInvoice[];
  salesReturns: SalesReturn[];
  purchaseReturns: PurchaseReturn[];
  stockAdjustments: StockAdjustment[];
  stockBatches: StockBatch[];
  branches: Branch[];
  customAccessorySubCategories?: string[];
  priceCodeMapping?: Record<string, string>;
  allowedBranchIds: string[];
  selectedBranchId: string; // 'ALL' or specific branchId
  defaultBranchId?: string;
}

const norm = (val?: string | null): string =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const normCode = (val?: string | null): string =>
  String(val || '')
    .trim()
    .toLowerCase();

const isPlaceholderCode = (val?: string | null): boolean => {
  const c = normCode(val);
  return !c || c === '-' || c === 'n/a' || c === 'na' || c === 'none';
};

const isLikelyImei = (val?: string | null): boolean => {
  const s = String(val || '').trim();
  return /^\d{14,16}$/.test(s);
};

const stripRedundantSpec = (title: string, ram?: string, storage?: string, storageRam?: string): string => {
  let out = title.trim();
  const candidates = [storageRam, [storage, ram].filter(Boolean).join('/'), [ram, storage].filter(Boolean).join('/'), storage, ram]
    .map((x) => (x || '').trim())
    .filter(Boolean);
  for (const spec of candidates) {
    const escaped = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '\\s*/\\s*');
    out = out
      .replace(new RegExp(`\\s*\\(${escaped}\\)`, 'ig'), '')
      .replace(new RegExp(`\\s+${escaped}$`, 'ig'), '')
      .trim();
  }
  return out || title.trim();
};

const normalizeBranchId = (branchId: string | undefined, defaultBranchId: string): string => {
  const clean = String(branchId || '').trim();
  return clean && clean !== 'ALL' ? clean : defaultBranchId;
};

interface SourceItemEntry {
  kind: ConsolidatedKind;
  detailModule: ConsolidatedModule;
  itemId: string;
  branchId: string;
  productName: string;
  englishName: string;
  arabicName: string;
  brand: string;
  model: string;
  category: string;
  itemCode: string;
  barcode: string;
  ram: string;
  storage: string;
  color: string;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  costCode: string;
  warrantyPeriod?: string;
  unit?: string;
  piecesPerBox?: number;
  minStockAlert: number;
  noStockServiceWork: boolean;
  noStockTargetCategory?: NoStockTargetCategory;
  liveStockQty: number;
  isDamaged: boolean;
  historicalBarcodes: string[];
  historicalNames: string[];
  imei1?: string;
  imei2?: string;
  mobileStatus?: string;
  createdAt?: string;
  raw: MobileDevice | WatchItem | AccessoryItem;
}

/**
 * Extracts a canonical shared product barcode key for strict per-branch barcode merging.
 * Returns empty string for missing/placeholder barcodes or when barcode is solely a unit-unique 14-16 digit IMEI.
 */
function getSharedBarcodeMergeKey(barcode?: string | null, imei1?: string | null): string {
  if (isPlaceholderCode(barcode)) return '';
  const bc = normCode(barcode);
  const im = normCode(imei1);
  if (im && bc === im) return '';
  if (isLikelyImei(bc) && im) return '';
  return bc;
}

function normalizeCanonicalProductName(nameEn?: string | null, brand?: string | null, model?: string | null): string {
  const raw = (nameEn || `${brand || ''} ${model || ''}`).trim();
  if (!raw) return '';
  return raw
    .replace(/\s*\(\s*\d+\s*(?:gb|tb|mb)(?:\s*\/\s*\d+\s*(?:gb|tb|mb))?\s*\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function buildProductGroupKey(
  branchId: string,
  kind: ConsolidatedKind,
  nameEn?: string | null,
  brand?: string | null,
  model?: string | null
): string {
  const canonName = normalizeCanonicalProductName(nameEn, brand, model);
  return `${branchId}::${kind}::${canonName || 'unnamed'}`;
}

function buildMobileConsolidationKey(m: MobileDevice, branchId: string): string {
  // Primary identity: strict per-branch non-IMEI barcode (same barcode -> 1 consolidated row; distinct barcodes NEVER merge)
  const sharedBc = getSharedBarcodeMergeKey(m.barcode, m.imei1);
  if (sharedBc) return `${branchId}::mob::bc::${sharedBc}`;
  const codeKey = !isPlaceholderCode(m.productCode) ? normCode(m.productCode) : '';
  if (codeKey) return `${branchId}::mob::code::${codeKey}`;
  const rawTitle = (m.nameEn || `${m.brand || ''} ${m.model || ''}`).trim();
  const baseTitle = stripRedundantSpec(rawTitle, m.ram, m.storage, m.storageRam);
  const canonName = normalizeCanonicalProductName(baseTitle, m.brand, m.model);
  const parsedSpec = parseRamStorage(m.ram, m.storage, m.storageRam);
  const specSuffix = [parsedSpec.ram, parsedSpec.storage].filter(Boolean).join('/').toLowerCase();
  if (canonName) return `${branchId}::mob::name::${canonName}${specSuffix ? `::${specSuffix}` : ''}`;
  return `${branchId}::mob::id::${m.id}`;
}

function buildWatchConsolidationKey(w: WatchItem, branchId: string): string {
  const sharedBc = getSharedBarcodeMergeKey(w.barcode);
  if (sharedBc) return `${branchId}::wat::bc::${sharedBc}`;
  const iCode = !isPlaceholderCode(w.itemCode) ? normCode(w.itemCode) : '';
  if (iCode) return `${branchId}::wat::code::${iCode}`;
  const canonName = normalizeCanonicalProductName(w.nameEn, w.brand, w.model);
  if (canonName) return `${branchId}::wat::name::${canonName}`;
  return `${branchId}::wat::id::${w.id}`;
}

function buildAccessoryConsolidationKey(
  a: AccessoryItem,
  kind: ConsolidatedKind,
  branchId: string
): string {
  const mode = a.noStockServiceWork ? 'ns' : 'st';
  const sharedBc = getSharedBarcodeMergeKey(a.barcode);
  if (sharedBc) return `${branchId}::${kind}::${mode}::bc::${sharedBc}`;
  const iCode = !isPlaceholderCode(a.itemCode || a.sku) ? normCode(a.itemCode || a.sku) : '';
  if (iCode) return `${branchId}::${kind}::${mode}::code::${iCode}`;
  const canonName = normalizeCanonicalProductName(a.nameEn, a.brand, '');
  if (canonName) return `${branchId}::${kind}::${mode}::name::${canonName}`;
  return `${branchId}::${kind}::${mode}::id::${a.id}`;
}

interface PurchaseLineIndexEntry {
  invoice: PurchaseInvoice;
  item: LineItem;
  branchId: string;
  qty: number;
  rate: number;
  total: number;
  lineUid: string;
}

interface SaleLineIndexEntry {
  invoice: SalesInvoice;
  item: LineItem;
  branchId: string;
  qty: number;
  rate: number;
  total: number;
  lineUid: string;
}

interface SalesReturnLineEntry {
  doc: SalesReturn;
  item: LineItem;
  branchId: string;
  qty: number;
  isGoodRestock: boolean;
  lineUid: string;
}

interface PurchaseReturnLineEntry {
  doc: PurchaseReturn;
  item: LineItem;
  branchId: string;
  qty: number;
  lineUid: string;
}

function addToIndex<T>(map: Map<string, T[]>, key: string, entry: T) {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(entry);
  else map.set(key, [entry]);
}

function lineMatchesModule(lineType: string | undefined, targetModule: ConsolidatedModule): boolean {
  if (!lineType) return true;
  if (targetModule === 'mobile') return lineType === 'mobile';
  if (targetModule === 'watch') return lineType === 'watch';
  return lineType === 'accessory' || lineType === 'service' || lineType === 'no_stock_service';
}

export function buildConsolidatedStockMaster(input: BuildStockMasterInput): ConsolidatedStockProduct[] {
  const {
    mobiles,
    watches,
    accessories,
    purchases,
    sales,
    salesReturns,
    purchaseReturns,
    stockAdjustments,
    stockBatches,
    branches,
    customAccessorySubCategories = [],
    priceCodeMapping = {},
    allowedBranchIds,
    selectedBranchId,
    defaultBranchId = branches.find((b) => !b.isDeleted)?.id || branches[0]?.id || '',
  } = input;

  // Strictly enforce dynamic multi-branch scope (zero hardcoded branch IDs or names)
  const authorizedSet = new Set(
    (allowedBranchIds.length > 0 ? allowedBranchIds : branches.map((b) => b.id)).filter(Boolean)
  );
  const scopedBranchSet = new Set<string>();
  if (selectedBranchId && selectedBranchId !== 'ALL') {
    if (authorizedSet.has(selectedBranchId)) {
      scopedBranchSet.add(selectedBranchId);
    } else if (authorizedSet.size === 0 && branches.some((b) => b.id === selectedBranchId)) {
      scopedBranchSet.add(selectedBranchId);
    } else if (authorizedSet.size > 0) {
      // Fallback strictly to first authorized branch (never leak unauthorized branch)
      scopedBranchSet.add(Array.from(authorizedSet)[0]);
    }
  } else {
    authorizedSet.forEach((b) => scopedBranchSet.add(b));
  }

  const branchNameMap = new Map<string, string>();
  branches.forEach((b) => {
    branchNameMap.set(b.id, b.name || b.shopName || b.branchCode || b.id);
  });
  const getBranchName = (bId: string) => branchNameMap.get(bId) || bId;

  // 1. Collect all source items within authorized scope and group by consolidation key
  const groups = new Map<string, SourceItemEntry[]>();

  const pushEntry = (key: string, entry: SourceItemEntry) => {
    const arr = groups.get(key);
    if (arr) arr.push(entry);
    else groups.set(key, [entry]);
  };

  // Mobiles (excluding deleted)
  for (const m of mobiles) {
    if (m.isDeleted) continue;
    if (m.category && m.category !== 'mobile') continue;
    const bId = normalizeBranchId(m.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) continue;

    const rawTitle = (m.nameEn || `${m.brand || ''} ${m.model || ''}`).trim() || 'Mobile Device';
    const parsedSpec = parseRamStorage(m.ram, m.storage, m.storageRam);
    const baseTitle = stripVariantSpecFromTitle(rawTitle, parsedSpec.ram, parsedSpec.storage, m.storageRam);
    const displayTitle = formatProductDisplayName(rawTitle, parsedSpec.ram, parsedSpec.storage, m.storageRam, ' / ', m.model);
    const arabicName = resolveTranslatedName(
      baseTitle,
      'ar',
      m.translations,
      m.localName || m.nameSecondary
    );

    const key = buildMobileConsolidationKey(m, bId);
    pushEntry(key, {
      kind: 'mobile',
      detailModule: 'mobile',
      itemId: m.id,
      branchId: bId,
      productName: displayTitle,
      englishName: rawTitle,
      arabicName,
      brand: (m.brand || '').trim(),
      model: (m.model || baseTitle).trim(),
      category: 'Mobile Phones',
      itemCode: (m.productCode || m.barcode || '').trim(),
      barcode: (m.barcode && !/^(\d{14,16})$/.test(m.barcode.trim()) && m.barcode.trim() !== (m.imei1 || '').trim() ? m.barcode : '').trim(),
      ram: parsedSpec.ram,
      storage: parsedSpec.storage,
      color: erpStore.settings.mobileColorEnabled !== false ? cleanDisplayColor(m.color) : '',
      purchasePrice: Number(m.purchasePrice) || 0,
      sellingPrice: Number(m.sellingPrice) || 0,
      barcodePrintPrice: m.barcodePrintPrice ?? m.mrp,
      costCode: normalizeDisplayedPriceCode(m.priceCode || m.costCode, m.purchasePrice, priceCodeMapping),
      warrantyPeriod: m.warrantyPeriod,
      minStockAlert: 1,
      noStockServiceWork: false,
      liveStockQty: m.status === 'in_stock' ? 1 : 0,
      isDamaged: m.status === 'damaged',
      historicalBarcodes: m.historicalBarcodes || [],
      historicalNames: m.historicalNames || [],
      imei1: m.imei1,
      imei2: m.imei2,
      mobileStatus: m.status,
      createdAt: m.createdAt,
      raw: m,
    });
  }

  // Watches
  for (const w of watches) {
    if (w.isDeleted) continue;
    if (w.category && w.category !== 'watch') continue;
    const bId = normalizeBranchId(w.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) continue;

    const title = (w.nameEn || `${w.brand || ''} ${w.model || ''}`).trim() || 'Watch';
    const parsedSpec = parseRamStorage(w.ram, w.storage);
    const displayTitle = formatProductDisplayName(title, parsedSpec.ram, parsedSpec.storage);
    const arabicName = resolveTranslatedName(title, 'ar', w.translations, w.localName || w.nameSecondary);
    const key = buildWatchConsolidationKey(w, bId);

    pushEntry(key, {
      kind: 'watch',
      detailModule: 'watch',
      itemId: w.id,
      branchId: bId,
      productName: displayTitle,
      englishName: title,
      arabicName,
      brand: (w.brand || '').trim(),
      model: (w.model || title).trim(),
      category: 'Watches',
      itemCode: (w.itemCode || w.barcode || '').trim(),
      barcode: (w.barcode || '').trim(),
      ram: parsedSpec.ram,
      storage: parsedSpec.storage,
      color: cleanDisplayColor(w.color),
      purchasePrice: Number(w.purchasePrice) || 0,
      sellingPrice: Number(w.sellingPrice) || 0,
      barcodePrintPrice: w.barcodePrintPrice ?? w.mrp,
      costCode: normalizeDisplayedPriceCode(w.priceCode || w.costCode, w.purchasePrice, priceCodeMapping),
      warrantyPeriod: w.warrantyPeriod,
      unit: 'PCS',
      piecesPerBox: w.piecesPerBox,
      minStockAlert: Number(w.minStockAlert) || 0,
      noStockServiceWork: false,
      liveStockQty: Math.max(0, Number(w.stock) || 0),
      isDamaged: false,
      historicalBarcodes: w.historicalBarcodes || [],
      historicalNames: w.historicalNames || [],
      createdAt: w.createdAt,
      raw: w,
    });
  }

  // General Accessories & Service Parts
  for (const a of accessories) {
    if (a.isDeleted) continue;
    const bId = normalizeBranchId(a.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) continue;

    const isGenAcc = isGeneralAccessoryItem(a, customAccessorySubCategories);
    const isNoStock = !isGenAcc && isNoStockServiceCategory(a.category, a.noStockServiceWork);
    const nsTarget = isNoStock ? resolveNoStockTargetCategory(a) : undefined;
    const kind: ConsolidatedKind = isGenAcc
      ? 'normal_stock'
      : isNoStock
      ? nsTarget === 'mobile'
        ? 'mobile'
        : nsTarget === 'watch'
        ? 'watch'
        : nsTarget === 'repairing'
        ? 'service'
        : 'normal_stock'
      : 'service';
    const subCatLabel = isGenAcc
      ? `General Accessories · ${normalizeGeneralAccessorySubCategoryLabel(a.category)}`
      : isNoStock
      ? formatNoStockTargetLabel(nsTarget, a.noStockWorkKind)
      : a.category || 'Spare Parts';
    const title = (a.nameEn || '').trim() || 'Item';
    const parsedSpec = parseRamStorage(a.ram, a.storage);
    const displayTitle = formatProductDisplayName(title, parsedSpec.ram, parsedSpec.storage);
    const arabicName = resolveTranslatedName(title, 'ar', a.translations, a.localName || a.nameSecondary);
    const key = buildAccessoryConsolidationKey(a, kind, bId);

    pushEntry(key, {
      kind,
      detailModule: 'accessory',
      itemId: a.id,
      branchId: bId,
      productName: displayTitle,
      englishName: title,
      arabicName,
      brand: (a.brand || '').trim(),
      model: (a.modelCompatibility || title).trim(),
      category: subCatLabel,
      itemCode: (a.itemCode || a.sku || a.barcode || '').trim(),
      barcode: (a.barcode || '').trim(),
      ram: parsedSpec.ram,
      storage: parsedSpec.storage,
      color: cleanDisplayColor(a.color),
      purchasePrice: Number(a.purchasePrice) || 0,
      sellingPrice: Number(a.sellingPrice) || 0,
      barcodePrintPrice: a.barcodePrintPrice ?? a.mrp,
      costCode: normalizeDisplayedPriceCode(a.priceCode || a.costCode, a.purchasePrice, priceCodeMapping),
      warrantyPeriod: a.warrantyPeriod,
      unit: a.unit || 'PCS',
      piecesPerBox: a.piecesPerBox,
      minStockAlert: isNoStock ? 0 : Number(a.minStockAlert) || 0,
      noStockServiceWork: isNoStock,
      noStockTargetCategory: nsTarget,
      liveStockQty: isNoStock ? 0 : Math.max(0, Number(a.stock) || 0),
      isDamaged: false,
      historicalBarcodes: a.historicalBarcodes || [],
      historicalNames: a.historicalNames || [],
      createdAt: a.createdAt,
      raw: a,
    });
  }

  // 2. Pre-index transactions ONCE for O(1) lookup per consolidated product
  const purByItemId = new Map<string, PurchaseLineIndexEntry[]>();
  const purByBarcode = new Map<string, PurchaseLineIndexEntry[]>();
  const purByCode = new Map<string, PurchaseLineIndexEntry[]>();
  const purByImei = new Map<string, PurchaseLineIndexEntry[]>();
  const purByName = new Map<string, PurchaseLineIndexEntry[]>();

  purchases.forEach((p) => {
    if (p.isDeleted || p.status === 'cancelled') return;
    const bId = normalizeBranchId(p.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    (p.items || []).forEach((it, idx) => {
      const qty = Math.max(0, Number(it.convertedQty ?? it.quantity) || 0);
      if (qty <= 0) return;
      const rate = Number(it.newCost ?? it.unitCost ?? it.unitPrice ?? 0) || 0;
      const entry: PurchaseLineIndexEntry = {
        invoice: p,
        item: it,
        branchId: bId,
        qty,
        rate,
        total: Number((qty * rate).toFixed(2)),
        lineUid: `${p.id}::${idx}`,
      };
      if (it.itemId) addToIndex(purByItemId, it.itemId, entry);
      if (!isPlaceholderCode(it.barcode)) addToIndex(purByBarcode, normCode(it.barcode), entry);
      if (!isPlaceholderCode(it.productCode)) addToIndex(purByCode, normCode(it.productCode), entry);
      if (it.imei1) addToIndex(purByImei, normCode(it.imei1), entry);
      if (it.nameEn) addToIndex(purByName, norm(it.nameEn), entry);
    });
  });

  const saleByItemId = new Map<string, SaleLineIndexEntry[]>();
  const saleByBarcode = new Map<string, SaleLineIndexEntry[]>();
  const saleByCode = new Map<string, SaleLineIndexEntry[]>();
  const saleByImei = new Map<string, SaleLineIndexEntry[]>();
  const saleByName = new Map<string, SaleLineIndexEntry[]>();

  sales.forEach((s) => {
    if (s.isDeleted || s.status !== 'posted') return;
    const bId = normalizeBranchId(s.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    (s.items || []).forEach((it, idx) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) return;
      const rate = Number(it.unitPrice) || 0;
      const total = Number((it.total ?? rate * qty - (it.discount || 0)).toFixed(2));
      const entry: SaleLineIndexEntry = {
        invoice: s,
        item: it,
        branchId: bId,
        qty,
        rate,
        total,
        lineUid: `${s.id}::${idx}`,
      };
      if (it.itemId) addToIndex(saleByItemId, it.itemId, entry);
      if (!isPlaceholderCode(it.barcode)) addToIndex(saleByBarcode, normCode(it.barcode), entry);
      if (!isPlaceholderCode(it.productCode)) addToIndex(saleByCode, normCode(it.productCode), entry);
      if (it.imei1) addToIndex(saleByImei, normCode(it.imei1), entry);
      if (it.nameEn) addToIndex(saleByName, norm(it.nameEn), entry);
    });
  });

  const srByItemId = new Map<string, SalesReturnLineEntry[]>();
  const srByBarcode = new Map<string, SalesReturnLineEntry[]>();
  const srByCode = new Map<string, SalesReturnLineEntry[]>();
  const srByImei = new Map<string, SalesReturnLineEntry[]>();
  const srByName = new Map<string, SalesReturnLineEntry[]>();

  salesReturns.forEach((sr) => {
    const bId = normalizeBranchId(sr.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    (sr.items || []).forEach((it, idx) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) return;
      const entry: SalesReturnLineEntry = {
        doc: sr,
        item: it,
        branchId: bId,
        qty,
        isGoodRestock: sr.condition === 'good_restock' || !sr.condition,
        lineUid: `${sr.id}::${idx}`,
      };
      if (it.itemId) addToIndex(srByItemId, it.itemId, entry);
      if (!isPlaceholderCode(it.barcode)) addToIndex(srByBarcode, normCode(it.barcode), entry);
      if (!isPlaceholderCode(it.productCode)) addToIndex(srByCode, normCode(it.productCode), entry);
      if (it.imei1) addToIndex(srByImei, normCode(it.imei1), entry);
      if (it.nameEn) addToIndex(srByName, norm(it.nameEn), entry);
    });
  });

  const prByItemId = new Map<string, PurchaseReturnLineEntry[]>();
  const prByBarcode = new Map<string, PurchaseReturnLineEntry[]>();
  const prByCode = new Map<string, PurchaseReturnLineEntry[]>();
  const prByImei = new Map<string, PurchaseReturnLineEntry[]>();
  const prByName = new Map<string, PurchaseReturnLineEntry[]>();

  purchaseReturns.forEach((pr) => {
    const bId = normalizeBranchId(pr.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    (pr.items || []).forEach((it, idx) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      if (qty <= 0) return;
      const entry: PurchaseReturnLineEntry = {
        doc: pr,
        item: it,
        branchId: bId,
        qty,
        lineUid: `${pr.id}::${idx}`,
      };
      if (it.itemId) addToIndex(prByItemId, it.itemId, entry);
      if (!isPlaceholderCode(it.barcode)) addToIndex(prByBarcode, normCode(it.barcode), entry);
      if (!isPlaceholderCode(it.productCode)) addToIndex(prByCode, normCode(it.productCode), entry);
      if (it.imei1) addToIndex(prByImei, normCode(it.imei1), entry);
      if (it.nameEn) addToIndex(prByName, norm(it.nameEn), entry);
    });
  });

  const adjByItemId = new Map<string, StockAdjustment[]>();
  stockAdjustments.forEach((adj) => {
    const bId = normalizeBranchId(adj.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    if (adj.itemId) addToIndex(adjByItemId, adj.itemId, adj);
  });

  const batchByItemId = new Map<string, StockBatch[]>();
  const batchByBarcode = new Map<string, StockBatch[]>();
  stockBatches.forEach((bt) => {
    if (bt.isDeleted) return;
    const bId = normalizeBranchId(bt.branchId, defaultBranchId);
    if (!scopedBranchSet.has(bId)) return;
    if (bt.itemId) addToIndex(batchByItemId, bt.itemId, bt);
    if (!isPlaceholderCode(bt.barcode)) addToIndex(batchByBarcode, normCode(bt.barcode), bt);
  });

  // 3. Build Consolidated Products
  const consolidatedList: ConsolidatedStockProduct[] = [];

  for (const [consolidationKey, entries] of groups.entries()) {
    if (entries.length === 0) continue;

    // Choose primary representative entry: prefer in-stock entry, richer module priority, and complete metadata
    const modulePriority: Record<ConsolidatedModule, number> = { mobile: 3, watch: 2, accessory: 1 };
    const sortedEntries = [...entries].sort((a, b) => {
      if (b.liveStockQty !== a.liveStockQty) return b.liveStockQty - a.liveStockQty;
      if (modulePriority[b.detailModule] !== modulePriority[a.detailModule]) {
        return modulePriority[b.detailModule] - modulePriority[a.detailModule];
      }
      const aHasNonImeiBc = !isPlaceholderCode(a.barcode) && !isLikelyImei(a.barcode) ? 1 : 0;
      const bHasNonImeiBc = !isPlaceholderCode(b.barcode) && !isLikelyImei(b.barcode) ? 1 : 0;
      if (bHasNonImeiBc !== aHasNonImeiBc) return bHasNonImeiBc - aHasNonImeiBc;
      const aMetaScore = (a.ram ? 1 : 0) + (a.storage ? 1 : 0) + (a.brand ? 1 : 0) + (a.sellingPrice > 0 ? 1 : 0);
      const bMetaScore = (b.ram ? 1 : 0) + (b.storage ? 1 : 0) + (b.brand ? 1 : 0) + (b.sellingPrice > 0 ? 1 : 0);
      if (bMetaScore !== aMetaScore) return bMetaScore - aMetaScore;
      return String(b.raw.createdAt || '').localeCompare(String(a.raw.createdAt || ''));
    });

    const primary = sortedEntries[0];
    const groupBranchId = primary.branchId;
    const detailModule = primary.detailModule;
    const kind = primary.kind;
    const groupModules = new Set<ConsolidatedModule>(entries.map((e) => e.detailModule));
    const matchesGroupModule = (lineType?: string): boolean => {
      if (!lineType) return true;
      for (const m of groupModules) {
        if (lineMatchesModule(lineType, m)) return true;
      }
      return false;
    };

    const sourceItemIdSet = new Set<string>();
    const barcodeSet = new Set<string>();
    const nonImeiBarcodeSet = new Set<string>();
    const itemCodeSet = new Set<string>();
    const imeiSet = new Set<string>();
    const nameKeySet = new Set<string>();
    const historicalBarcodesSet = new Set<string>();
    const historicalNamesSet = new Set<string>();

    const imeiUnits: ConsolidatedImeiUnit[] = [];
    const liveBranchQtyMap = new Map<string, number>();

    let damagedCount = 0;

    for (const e of entries) {
      sourceItemIdSet.add(e.itemId);
      if (!isPlaceholderCode(e.barcode)) {
        barcodeSet.add(e.barcode);
        if (!isLikelyImei(e.barcode)) nonImeiBarcodeSet.add(e.barcode);
      }
      if (!isPlaceholderCode(e.itemCode)) itemCodeSet.add(e.itemCode);
      if (e.imei1) imeiSet.add(normCode(e.imei1));
      if (e.englishName) nameKeySet.add(norm(e.englishName));
      if (e.productName) nameKeySet.add(norm(e.productName));
      e.historicalBarcodes.forEach((hb) => {
        if (!isPlaceholderCode(hb)) {
          historicalBarcodesSet.add(hb.trim());
          barcodeSet.add(hb.trim());
        }
      });
      e.historicalNames.forEach((hn) => {
        if (hn.trim()) {
          historicalNamesSet.add(hn.trim());
          nameKeySet.add(norm(hn));
        }
      });

      liveBranchQtyMap.set(e.branchId, (liveBranchQtyMap.get(e.branchId) || 0) + e.liveStockQty);
      if (e.isDamaged) damagedCount += 1;

      if (e.kind === 'mobile') {
        const m = e.raw as MobileDevice;
        imeiUnits.push({
          id: m.id,
          imei1: m.imei1 || '',
          imei2: m.imei2,
          status: m.status,
          branchId: e.branchId,
          branchName: getBranchName(e.branchId),
          purchaseInvoiceNumber: m.purchaseInvoiceNumber,
          purchaseDate: m.purchaseDate,
          supplierName: m.supplierName,
          saleInvoiceNumber: m.saleInvoiceNumber,
          saleDate: m.saleDate,
          customerName: m.customerName,
          purchasePrice: Number(m.purchasePrice) || 0,
          sellingPrice: Number(m.sellingPrice) || 0,
          barcode: m.barcode,
        });
      }
    }

    // Prefer existing non-IMEI SKU barcode if available; otherwise keep existing primary barcode (NEVER generate new!)
    const canonicalBarcode =
      Array.from(nonImeiBarcodeSet)[0] ||
      primary.barcode ||
      Array.from(barcodeSet)[0] ||
      '-';
    const canonicalItemCode =
      primary.itemCode ||
      Array.from(itemCodeSet)[0] ||
      canonicalBarcode;

    // Guard against absorbing lines from a DIFFERENT barcode when falling back to name match
    const normalizedBarcodeSet = new Set<string>(Array.from(barcodeSet).map((b) => normCode(b)));
    const hasConflictingLineBarcode = (lineBarcode?: string, lineImei?: string): boolean => {
      if (nonImeiBarcodeSet.size === 0) return false;
      const lineBc = getSharedBarcodeMergeKey(lineBarcode, lineImei);
      if (!lineBc) return false;
      return !normalizedBarcodeSet.has(lineBc);
    };

    // Collect deduplicated matching Purchase History lines STRICTLY within groupBranchId (zero cross-branch mixing)
    const matchedPurchaseMap = new Map<string, PurchaseLineIndexEntry>();
    const collectPur = (list?: PurchaseLineIndexEntry[], checkBarcodeConflict = false) => {
      if (!list) return;
      for (const entry of list) {
        if (entry.branchId !== groupBranchId) continue;
        if (!matchesGroupModule(entry.item.itemType)) continue;
        if (checkBarcodeConflict && hasConflictingLineBarcode(entry.item.barcode, entry.item.imei1)) continue;
        matchedPurchaseMap.set(entry.lineUid, entry);
      }
    };
    sourceItemIdSet.forEach((id) => collectPur(purByItemId.get(id)));
    barcodeSet.forEach((bc) => collectPur(purByBarcode.get(normCode(bc))));
    itemCodeSet.forEach((ic) => collectPur(purByCode.get(normCode(ic)), true));
    imeiSet.forEach((im) => collectPur(purByImei.get(im)));
    if (matchedPurchaseMap.size === 0) {
      nameKeySet.forEach((nk) => collectPur(purByName.get(nk), true));
    }

    // Collect deduplicated matching Sales History lines STRICTLY within groupBranchId
    const matchedSaleMap = new Map<string, SaleLineIndexEntry>();
    const collectSale = (list?: SaleLineIndexEntry[], checkBarcodeConflict = false) => {
      if (!list) return;
      for (const entry of list) {
        if (entry.branchId !== groupBranchId) continue;
        if (!matchesGroupModule(entry.item.itemType)) continue;
        if (checkBarcodeConflict && hasConflictingLineBarcode(entry.item.barcode, entry.item.imei1)) continue;
        matchedSaleMap.set(entry.lineUid, entry);
      }
    };
    sourceItemIdSet.forEach((id) => collectSale(saleByItemId.get(id)));
    barcodeSet.forEach((bc) => collectSale(saleByBarcode.get(normCode(bc))));
    itemCodeSet.forEach((ic) => collectSale(saleByCode.get(normCode(ic)), true));
    imeiSet.forEach((im) => collectSale(saleByImei.get(im)));
    if (matchedSaleMap.size === 0) {
      nameKeySet.forEach((nk) => collectSale(saleByName.get(nk), true));
    }

    // Collect Sales Returns STRICTLY within groupBranchId
    const matchedSRMap = new Map<string, SalesReturnLineEntry>();
    const collectSR = (list?: SalesReturnLineEntry[]) => {
      if (!list) return;
      for (const entry of list) {
        if (entry.branchId !== groupBranchId) continue;
        if (!matchesGroupModule(entry.item.itemType || entry.doc.type)) continue;
        matchedSRMap.set(entry.lineUid, entry);
      }
    };
    sourceItemIdSet.forEach((id) => collectSR(srByItemId.get(id)));
    barcodeSet.forEach((bc) => collectSR(srByBarcode.get(normCode(bc))));
    itemCodeSet.forEach((ic) => collectSR(srByCode.get(normCode(ic))));
    imeiSet.forEach((im) => collectSR(srByImei.get(im)));

    // Collect Purchase Returns STRICTLY within groupBranchId
    const matchedPRMap = new Map<string, PurchaseReturnLineEntry>();
    const collectPR = (list?: PurchaseReturnLineEntry[]) => {
      if (!list) return;
      for (const entry of list) {
        if (entry.branchId !== groupBranchId) continue;
        if (!matchesGroupModule(entry.item.itemType || entry.doc.type)) continue;
        matchedPRMap.set(entry.lineUid, entry);
      }
    };
    sourceItemIdSet.forEach((id) => collectPR(prByItemId.get(id)));
    barcodeSet.forEach((bc) => collectPR(prByBarcode.get(normCode(bc))));
    itemCodeSet.forEach((ic) => collectPR(prByCode.get(normCode(ic))));
    imeiSet.forEach((im) => collectPR(prByImei.get(im)));

    // Collect Stock Adjustments STRICTLY within groupBranchId
    const matchedAdjMap = new Map<string, StockAdjustment>();
    sourceItemIdSet.forEach((id) => {
      (adjByItemId.get(id) || []).forEach((adj) => {
        if (normalizeBranchId(adj.branchId, defaultBranchId) === groupBranchId) {
          matchedAdjMap.set(adj.id, adj);
        }
      });
    });

    // Collect Batches STRICTLY within groupBranchId for weighted average purchase cost fallback
    const matchedBatchMap = new Map<string, StockBatch>();
    sourceItemIdSet.forEach((id) => {
      (batchByItemId.get(id) || []).forEach((bt) => {
        if (normalizeBranchId(bt.branchId, defaultBranchId) === groupBranchId) {
          matchedBatchMap.set(bt.id, bt);
        }
      });
    });
    barcodeSet.forEach((bc) => {
      (batchByBarcode.get(normCode(bc)) || []).forEach((bt) => {
        if (
          normalizeBranchId(bt.branchId, defaultBranchId) === groupBranchId &&
          matchesGroupModule(bt.itemType)
        ) {
          matchedBatchMap.set(bt.id, bt);
        }
      });
    });

    // Build strictly branch-isolated ledger bucket for groupBranchId
    const activeBranchesForProduct = new Set<string>([groupBranchId]);

    const branchMap = new Map<string, BranchStockLedgerRow>();
    const ensureBranch = (bId: string): BranchStockLedgerRow => {
      const existing = branchMap.get(bId);
      if (existing) return existing;
      const row: BranchStockLedgerRow = {
        branchId: bId,
        branchName: getBranchName(bId),
        openingQty: 0,
        purchasedQty: 0,
        soldQty: 0,
        salesReturnQty: 0,
        purchaseReturnQty: 0,
        adjustmentNetQty: 0,
        availableQty: 0,
        liveStoreQty: liveBranchQtyMap.get(bId) || 0,
      };
      branchMap.set(bId, row);
      return row;
    };

    activeBranchesForProduct.forEach((bId) => ensureBranch(bId));

    // Populate Purchase History
    const purchaseHistory: ProductPurchaseHistoryRow[] = [];
    matchedPurchaseMap.forEach((entry) => {
      const bRow = ensureBranch(entry.branchId);
      bRow.purchasedQty += entry.qty;
      purchaseHistory.push({
        id: entry.lineUid,
        invoiceId: entry.invoice.id,
        purchaseDate: entry.invoice.purchaseDate || entry.invoice.createdAt?.slice(0, 10) || '-',
        time: entry.invoice.createdAt?.slice(11, 16) || '',
        supplierName: entry.invoice.partyName || 'Supplier',
        invoiceNumber: entry.invoice.invoiceNumber || '-',
        itemName: entry.item.nameEn || primary.productName,
        qty: entry.qty,
        purchaseRate: entry.rate,
        totalAmount: entry.total,
        branchId: entry.branchId,
        branchName: getBranchName(entry.branchId),
      });
    });

    // Populate Sales History
    const salesHistory: ProductSalesHistoryRow[] = [];
    matchedSaleMap.forEach((entry) => {
      const bRow = ensureBranch(entry.branchId);
      bRow.soldQty += entry.qty;
      salesHistory.push({
        id: entry.lineUid,
        invoiceId: entry.invoice.id,
        saleDate: entry.invoice.saleDate || entry.invoice.createdAt?.slice(0, 10) || '-',
        time: entry.invoice.saleTime || entry.invoice.createdAt?.slice(11, 16) || '',
        customerName: entry.invoice.customerName || 'Walk-in Customer',
        invoiceNumber: entry.invoice.invoiceNumber || '-',
        productName: entry.item.nameEn || primary.productName,
        soldQty: entry.qty,
        sellingRate: entry.rate,
        totalAmount: entry.total,
        branchId: entry.branchId,
        branchName: getBranchName(entry.branchId),
      });
    });

    // Populate Movement History (Sales Returns, Purchase Returns, Transfers, Adjustments)
    const movementHistory: ProductMovementHistoryRow[] = [];

    matchedSRMap.forEach((entry) => {
      const bRow = ensureBranch(entry.branchId);
      if (entry.isGoodRestock) {
        bRow.salesReturnQty += entry.qty;
      }
      movementHistory.push({
        id: `sr-${entry.lineUid}`,
        date: entry.doc.returnDate || entry.doc.createdAt?.slice(0, 10) || '-',
        type: 'Sales Return',
        referenceNumber: entry.doc.returnNumber || entry.doc.originalInvoiceNumber || '-',
        partyOrRoute: entry.doc.customerName || 'Customer',
        qty: entry.qty,
        signedQty: entry.isGoodRestock ? entry.qty : 0,
        status: entry.doc.condition === 'good_restock' ? 'Restocked' : entry.doc.condition || 'Returned',
        branchName: getBranchName(entry.branchId),
        notes: entry.doc.reason,
      });
    });

    matchedPRMap.forEach((entry) => {
      const bRow = ensureBranch(entry.branchId);
      bRow.purchaseReturnQty += entry.qty;
      movementHistory.push({
        id: `pr-${entry.lineUid}`,
        date: entry.doc.returnDate || entry.doc.createdAt?.slice(0, 10) || '-',
        type: 'Purchase Return',
        referenceNumber: entry.doc.returnNumber || entry.doc.originalPurchaseNumber || '-',
        partyOrRoute: entry.doc.supplierName || 'Supplier',
        qty: entry.qty,
        signedQty: -entry.qty,
        status: entry.doc.status || 'Returned',
        branchName: getBranchName(entry.branchId),
        notes: entry.doc.reason,
      });
    });

    matchedAdjMap.forEach((adj) => {
      if (adj.type === 'return') return; // already counted via returns
      const bId = normalizeBranchId(adj.branchId, defaultBranchId);
      if (!scopedBranchSet.has(bId)) return;
      const bRow = ensureBranch(bId);
      bRow.adjustmentNetQty += Number(adj.quantityChange) || 0;
      movementHistory.push({
        id: `adj-${adj.id}`,
        date: adj.createdAt?.slice(0, 10) || '-',
        type: 'Adjustment',
        referenceNumber: adj.id.slice(-8).toUpperCase(),
        partyOrRoute: adj.authorizedBy || 'Admin',
        qty: Math.abs(Number(adj.quantityChange) || 0),
        signedQty: Number(adj.quantityChange) || 0,
        status: adj.type.toUpperCase(),
        branchName: getBranchName(bId),
        notes: adj.reason,
      });
    });

    // Reconcile per-branch Opening Stock & Available Stock strictly via ledger formula:
    // Available Stock = Opening Stock + Purchase + Sales Return - Sales - Purchase Return (+ Adjustments)
    const branchBreakdown: BranchStockLedgerRow[] = [];
    for (const row of branchMap.values()) {
      if (primary.noStockServiceWork) {
        row.openingQty = 0;
        row.availableQty = 0;
      } else {
        const netLedgerDelta =
          row.purchasedQty +
          row.salesReturnQty -
          row.soldQty -
          row.purchaseReturnQty +
          row.adjustmentNetQty;
        // Derive opening stock safely from live store inventory when legacy stock predates invoice logs
        const impliedOpening = Math.max(0, row.liveStoreQty - netLedgerDelta);
        row.openingQty = impliedOpening;
        row.availableQty = Math.max(
          0,
          row.openingQty +
            row.purchasedQty +
            row.salesReturnQty -
            row.soldQty -
            row.purchaseReturnQty +
            row.adjustmentNetQty
        );
      }
      branchBreakdown.push(row);
    }

    branchBreakdown.sort((a, b) => a.branchName.localeCompare(b.branchName));

    // Aggregate totals across scoped branches
    const openingStockQty = branchBreakdown.reduce((s, b) => s + b.openingQty, 0);
    const totalPurchasedQty = branchBreakdown.reduce((s, b) => s + b.purchasedQty, 0);
    const totalSoldQty = branchBreakdown.reduce((s, b) => s + b.soldQty, 0);
    const salesReturnQty = branchBreakdown.reduce((s, b) => s + b.salesReturnQty, 0);
    const purchaseReturnQty = branchBreakdown.reduce((s, b) => s + b.purchaseReturnQty, 0);
    const returnedQty = salesReturnQty + purchaseReturnQty;
    const adjustmentNetQty = branchBreakdown.reduce((s, b) => s + b.adjustmentNetQty, 0);
    const availableStockQty = primary.noStockServiceWork
      ? 0
      : Math.max(
          0,
          openingStockQty +
            totalPurchasedQty +
            salesReturnQty -
            totalSoldQty -
            purchaseReturnQty +
            adjustmentNetQty
        );

    // Sort histories newest first
    purchaseHistory.sort((a, b) => `${b.purchaseDate} ${b.time}`.localeCompare(`${a.purchaseDate} ${a.time}`));
    salesHistory.sort((a, b) => `${b.saleDate} ${b.time}`.localeCompare(`${a.saleDate} ${a.time}`));
    movementHistory.sort((a, b) => b.date.localeCompare(a.date));

    const totalPurchaseAmount = Number(
      purchaseHistory.reduce((s, p) => s + p.totalAmount, 0).toFixed(2)
    );
    const totalSalesAmount = Number(
      salesHistory.reduce((s, x) => s + x.totalAmount, 0).toFixed(2)
    );

    // Calculate Weighted Average Purchase Cost
    let weightedCostSum = 0;
    let weightedCostQty = 0;
    purchaseHistory.forEach((ph) => {
      if (ph.purchaseRate > 0 && ph.qty > 0) {
        weightedCostSum += ph.purchaseRate * ph.qty;
        weightedCostQty += ph.qty;
      }
    });
    if (weightedCostQty === 0) {
      matchedBatchMap.forEach((bt) => {
        const q = bt.initialQty > 0 ? bt.initialQty : bt.remainingQty;
        if (bt.purchasePrice > 0 && q > 0) {
          weightedCostSum += bt.purchasePrice * q;
          weightedCostQty += q;
        }
      });
    }
    const latestPurchaseCost =
      purchaseHistory.find((p) => p.purchaseRate > 0)?.purchaseRate ||
      sortedEntries.find((e) => e.purchasePrice > 0)?.purchasePrice ||
      0;
    const averagePurchaseCost =
      weightedCostQty > 0
        ? Number((weightedCostSum / weightedCostQty).toFixed(2))
        : Number(latestPurchaseCost.toFixed(2));

    const sellingPrice =
      primary.sellingPrice > 0
        ? primary.sellingPrice
        : sortedEntries.find((e) => e.sellingPrice > 0)?.sellingPrice || 0;
    const resolvedCostCode =
      primary.costCode ||
      sortedEntries.find((e) => e.costCode)?.costCode ||
      normalizeDisplayedPriceCode(undefined, latestPurchaseCost, priceCodeMapping);
    const resolvedBrand =
      primary.brand || sortedEntries.find((e) => e.brand && e.brand !== '-')?.brand || '-';
    const rawResolvedRam = primary.ram || sortedEntries.find((e) => e.ram)?.ram || undefined;
    const rawResolvedStorage = primary.storage || sortedEntries.find((e) => e.storage)?.storage || undefined;
    const mergedSpec = parseRamStorage(rawResolvedRam, rawResolvedStorage, (primary.raw as any)?.storageRam);
    const resolvedRam = mergedSpec.ram || undefined;
    const resolvedStorage = mergedSpec.storage || undefined;
    const resolvedProductName = formatProductDisplayName(
      primary.englishName || primary.productName,
      resolvedRam,
      resolvedStorage,
      (primary.raw as any)?.storageRam
    );
    const resolvedColor =
      cleanDisplayColor(primary.color) ||
      sortedEntries.map((e) => cleanDisplayColor(e.color)).find(Boolean) ||
      undefined;
    const resolvedWarranty = primary.warrantyPeriod || sortedEntries.find((e) => e.warrantyPeriod)?.warrantyPeriod;

    const totalStockCostValue = Number(
      (availableStockQty * (averagePurchaseCost > 0 ? averagePurchaseCost : latestPurchaseCost)).toFixed(2)
    );
    const totalStockRetailValue = Number((availableStockQty * sellingPrice).toFixed(2));

    const minStockAlert = entries.reduce((max, e) => Math.max(max, e.minStockAlert), 0);
    const statusLabel: ConsolidatedStockProduct['statusLabel'] = primary.noStockServiceWork
      ? 'Service Work'
      : availableStockQty <= 0 && damagedCount > 0
      ? 'Damaged'
      : availableStockQty <= 0
      ? 'Out of Stock'
      : minStockAlert > 0 && availableStockQty <= minStockAlert
      ? 'Low Stock'
      : 'Available';

    const branchDisplay = getBranchName(groupBranchId);

    // Ensure Arabic name is always populated cleanly
    const resolvedArabicName =
      entries.find((e) => e.arabicName && e.arabicName.trim())?.arabicName ||
      resolveTranslatedName(primary.englishName, 'ar');

    const productGroupKey = buildProductGroupKey(
      groupBranchId,
      kind,
      primary.englishName || primary.productName,
      resolvedBrand === '-' ? '' : resolvedBrand,
      primary.model
    );
    const productGroupName =
      stripRedundantSpec(
        primary.englishName || primary.productName,
        resolvedRam,
        resolvedStorage,
        (primary.raw as any)?.storageRam
      ) || primary.productName;

    consolidatedList.push({
      uid: `${groupBranchId}::${kind}::${primary.itemId}`,
      consolidationKey,
      primaryItemId: primary.itemId,
      sourceItemIds: Array.from(sourceItemIdSet),
      kind,
      detailModule,
      productName: resolvedProductName || primary.productName,
      itemCode: canonicalItemCode || '-',
      barcode: canonicalBarcode || '-',
      englishName: primary.englishName,
      arabicName: resolvedArabicName,
      brand: resolvedBrand,
      category: primary.category,
      branchId: groupBranchId,
      branchName: branchDisplay,
      totalPurchasedQty,
      totalSoldQty,
      availableStockQty,
      returnedQty,
      salesReturnQty,
      purchaseReturnQty,
      openingStockQty,
      adjustmentNetQty,
      purchaseCost: Number(latestPurchaseCost.toFixed(2)),
      averagePurchaseCost,
      sellingPrice: Number(sellingPrice.toFixed(2)),
      barcodePrintPrice: primary.barcodePrintPrice ?? sortedEntries.find((e) => e.barcodePrintPrice)?.barcodePrintPrice,
      costCode: resolvedCostCode,
      totalStockCostValue,
      totalStockRetailValue,
      model: primary.model,
      ram: resolvedRam,
      storage: resolvedStorage,
      color: resolvedColor,
      warrantyPeriod: resolvedWarranty,
      unit: primary.unit || sortedEntries.find((e) => e.unit)?.unit || 'PCS',
      piecesPerBox: primary.piecesPerBox || sortedEntries.find((e) => e.piecesPerBox && e.piecesPerBox > 1)?.piecesPerBox,
      minStockAlert,
      noStockServiceWork: primary.noStockServiceWork,
      noStockTargetCategory: primary.noStockTargetCategory,
      hasDamagedUnits: damagedCount > 0,
      damagedCount,
      statusLabel,
      allBarcodes: Array.from(barcodeSet),
      allItemCodes: Array.from(itemCodeSet),
      historicalBarcodes: Array.from(historicalBarcodesSet),
      historicalNames: Array.from(historicalNamesSet),
      imeiUnits,
      branchBreakdown,
      purchaseHistory,
      salesHistory,
      movementHistory,
      totalPurchaseAmount,
      totalSalesAmount,
      mergedEntryCount: entries.length,
      productGroupKey,
      productGroupName,
      productGroupTotalQty: availableStockQty,
      productGroupBarcodeCount: 1,
      latestCreatedAt: entries.reduce((latest, e) => (String(e.createdAt || '') > latest ? String(e.createdAt || '') : latest), ''),
      primaryRaw: primary.raw,
    });
  }

  // 4. Compute Group-wise total quantity per branch + kind + canonical product name
  //    (NEVER merges distinct barcodes; each barcode stays its own row with exact barcode qty + group total)
  const productGroupTotals = new Map<string, { totalQty: number; barcodeCount: number }>();
  for (const item of consolidatedList) {
    const prev = productGroupTotals.get(item.productGroupKey);
    if (prev) {
      prev.totalQty += item.noStockServiceWork ? 0 : item.availableStockQty;
      prev.barcodeCount += 1;
    } else {
      productGroupTotals.set(item.productGroupKey, {
        totalQty: item.noStockServiceWork ? 0 : item.availableStockQty,
        barcodeCount: 1,
      });
    }
  }
  for (const item of consolidatedList) {
    const stats = productGroupTotals.get(item.productGroupKey);
    if (stats) {
      item.productGroupTotalQty = stats.totalQty;
      item.productGroupBarcodeCount = stats.barcodeCount;
    }
  }

  return consolidatedList;
}

export function matchesStockMasterSearch(product: ConsolidatedStockProduct, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  if (norm(product.productName).includes(q)) return true;
  if (norm(product.englishName).includes(q)) return true;
  if (norm(product.arabicName).includes(q)) return true;
  if (norm(product.itemCode).includes(q)) return true;
  if (norm(product.barcode).includes(q)) return true;
  if (norm(product.model).includes(q)) return true;
  if (norm(product.brand).includes(q)) return true;
  if (norm(product.category).includes(q)) return true;
  if (norm(product.color).includes(q)) return true;
  if (norm(product.ram).includes(q)) return true;
  if (norm(product.storage).includes(q)) return true;
  if (product.allBarcodes.some((b) => norm(b).includes(q))) return true;
  if (product.allItemCodes.some((c) => norm(c).includes(q))) return true;
  if (product.historicalNames.some((n) => norm(n).includes(q))) return true;
  if (product.imeiUnits.some((u) => norm(u.imei1).includes(q) || norm(u.imei2).includes(q))) return true;
  if (product.noStockServiceWork && ('no stock service work'.includes(q) || 'no stock service'.includes(q))) return true;
  return false;
}
