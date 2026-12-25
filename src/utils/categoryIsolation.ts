import {
  AccessoryItem,
  LineItem,
  MobileDevice,
  NoStockServiceItem,
  NoStockTargetCategory,
  NoStockWorkKind,
  PurchaseInvoice,
  RecordCategory,
  SalesInvoice,
  ServiceJob,
  StockBatch,
  TransactionType,
  WatchItem,
} from '../types/erp';

export type CategoryFilterScope = 'all' | RecordCategory;

export interface CategoryCatalogLookup {
  mobileIds?: Set<string>;
  watchIds?: Set<string>;
  watchBarcodes?: Set<string>;
  watchCodes?: Set<string>;
  generalAccessoryIds?: Set<string>;
  repairingIds?: Set<string>;
  noStockIds?: Set<string>;
  noStockTargetById?: Map<string, NoStockTargetCategory>;
  accessorySubCategoryById?: Map<string, string>;
  customAccessorySubCategories?: string[];
}

export const DEFAULT_GENERAL_ACCESSORY_SUBCATEGORIES: string[] = [
  'Mobile Cover',
  'Router',
  'Headphone / Earphones',
  'Charger / Cable',
  'Screen Protector / Glass',
  'Gaming Accessories',
  'Speaker / Power Bank',
  'Memory Card / Pendrive',
  'Other Accessories',
];

const LEGACY_GENERAL_ACCESSORY_LABELS = new Set([
  'normal stock',
  'normal stock item',
  'normal_stock',
  'general stock',
  'general accessories',
  'general accessory',
  'general_accessories',
  'accessories',
  'accessory',
]);

const REPAIRING_PART_SUBCATEGORIES = new Set([
  'lcd / display',
  'lcd',
  'display',
  'mic',
  'charging port / flex',
  'charging port',
  'battery',
  'speaker / ringer',
  'camera',
  'back glass / housing',
  'ic / motherboard',
  'ear speaker',
  'touch / glass',
  'service / repair work',
  'no stock service',
  'no stock service work',
  'other spare part',
  'spare parts',
  'spare part',
]);

const EXCLUDED_REPAIRING_SUBCATEGORIES = new Set([
  'normal stock',
  'normal stock item',
  'normal_stock',
  'general stock',
  'general accessories',
  'general accessory',
  'general_accessories',
  'mobile',
  'mobile phone',
  'mobile phones',
  'watch',
  'watches',
]);

/**
 * Checks whether an item/category is explicitly under the "No Stock Service" rule
 * (allowed to be billed freely even when stock is 0 or untracked).
 */
export function isNoStockServiceCategory(
  category?: string | null,
  noStockFlag?: boolean,
  itemType?: string | null
): boolean {
  if (itemType === 'no_stock_service') return true;
  if (Boolean(noStockFlag)) return true;
  const v = (category || '').trim().toLowerCase();
  return (
    v === 'no stock service' ||
    v === 'no stock service work' ||
    v === 'no_stock_service' ||
    v === 'no stock item' ||
    v === 'no_stock_item'
  );
}

/**
 * Resolves the target department/category for a No Stock item or No Stock Service Work.
 * Legacy records without an explicit `noStockTargetCategory` keep their existing category
 * (defaulting to 'repairing') until edited by the user.
 */
export function resolveNoStockTargetCategory(item: {
  noStockTargetCategory?: NoStockTargetCategory | null;
  noStockWorkKind?: NoStockWorkKind | null;
  recordCategory?: RecordCategory | null;
  category?: string | null;
}): NoStockTargetCategory {
  if (
    item.noStockTargetCategory === 'normal' ||
    item.noStockTargetCategory === 'mobile' ||
    item.noStockTargetCategory === 'watch' ||
    item.noStockTargetCategory === 'general_accessories' ||
    item.noStockTargetCategory === 'repairing'
  ) {
    return item.noStockTargetCategory;
  }
  if (item.noStockWorkKind === 'service_work') return 'repairing';
  const normRec = normalizeRecordCategory(item.recordCategory);
  if (normRec) return normRec;
  const normCat = normalizeRecordCategory(item.category);
  if (normCat) return normCat;
  return 'repairing';
}

export function formatNoStockTargetLabel(
  target?: NoStockTargetCategory | null,
  workKind?: NoStockWorkKind | null
): string {
  const t = target || (workKind === 'service_work' ? 'repairing' : 'normal');
  switch (t) {
    case 'repairing':
      return 'No Stock · Service Work';
    case 'mobile':
      return 'No Stock · Mobile';
    case 'watch':
      return 'No Stock · Watch';
    case 'general_accessories':
      return 'No Stock · General';
    case 'normal':
    default:
      return 'No Stock · Normal';
  }
}

/**
 * Checks if a sub-category string belongs to General Accessories (including legacy "Normal Stock").
 */
export function isGeneralAccessorySubCategory(
  subCategory?: string | null,
  customSubCategories?: string[]
): boolean {
  const v = (subCategory || '').trim().toLowerCase();
  if (!v) return false;
  if (LEGACY_GENERAL_ACCESSORY_LABELS.has(v)) return true;
  if (DEFAULT_GENERAL_ACCESSORY_SUBCATEGORIES.some((c) => c.toLowerCase() === v)) return true;
  if (
    Array.isArray(customSubCategories) &&
    customSubCategories.some((c) => (c || '').trim().toLowerCase() === v)
  ) {
    return true;
  }
  return false;
}

/**
 * Normalizes legacy General Accessory sub-category display text (e.g., "Normal Stock" -> "Other Accessories").
 */
export function normalizeGeneralAccessorySubCategoryLabel(subCategory?: string | null): string {
  const raw = (subCategory || '').trim();
  if (!raw) return 'Other Accessories';
  const low = raw.toLowerCase();
  if (
    low === 'normal stock' ||
    low === 'normal stock item' ||
    low === 'normal_stock' ||
    low === 'general stock' ||
    low === 'general accessories' ||
    low === 'general_accessories'
  ) {
    return 'Other Accessories';
  }
  return raw;
}

/**
 * Normalizes any legacy department / transaction type / scope string into the strict
 * 4-category domain: "mobile" | "watch" | "repairing" | "general_accessories".
 */
export function normalizeRecordCategory(raw?: string | null): RecordCategory | null {
  if (!raw) return null;
  const v = String(raw).trim().toLowerCase();
  if (
    v === 'mobile' ||
    v === 'mobiles' ||
    v === 'mobile_phone' ||
    v === 'mobile_phones' ||
    v === 'mobile_accessories' ||
    v === 'mobile_sales' ||
    v === 'mobile_purchase' ||
    v === 'mobile phone' ||
    v === 'mobile phones'
  ) {
    return 'mobile';
  }
  if (
    v === 'watch' ||
    v === 'watches' ||
    v === 'watch_module' ||
    v === 'watch_sales' ||
    v === 'watch_purchase'
  ) {
    return 'watch';
  }
  if (
    v === 'general_accessories' ||
    v === 'general_accessory' ||
    v === 'general accessories' ||
    v === 'general accessory' ||
    v === 'normal_stock' ||
    v === 'normal stock' ||
    v === 'normal stock item' ||
    v === 'general stock'
  ) {
    return 'general_accessories';
  }
  if (
    v === 'repairing' ||
    v === 'mobile_repairing' ||
    v === 'mobile repairing' ||
    v === 'service' ||
    v === 'mobile_service' ||
    v === 'repair_service' ||
    v === 'service_management' ||
    v === 'no_stock_service' ||
    v === 'no stock service' ||
    v === 'no stock service work' ||
    v === 'spare_parts' ||
    v === 'spare parts'
  ) {
    return 'repairing';
  }
  return null;
}

export function normalizeCategoryScope(raw?: string | null): CategoryFilterScope {
  if (!raw || String(raw).trim().toLowerCase() === 'all') return 'all';
  return normalizeRecordCategory(raw) || 'all';
}

/**
 * Checks whether an AccessoryItem belongs strictly to General Accessories
 * (including backward compatibility for legacy "Normal Stock" items).
 */
export function isGeneralAccessoryItem(
  acc: AccessoryItem,
  customSubCategories?: string[]
): boolean {
  if (acc.isDeleted) return false;
  if (isNoStockServiceCategory(acc.category, acc.noStockServiceWork)) return false;
  if (acc.recordCategory === 'general_accessories') return true;
  if (acc.recordCategory === 'mobile' || acc.recordCategory === 'watch') return false;
  const sub = (acc.category || '').trim().toLowerCase();
  if (LEGACY_GENERAL_ACCESSORY_LABELS.has(sub)) return true;
  if (acc.recordCategory === 'repairing') return false;
  return isGeneralAccessorySubCategory(acc.category, customSubCategories);
}

/**
 * Ensures an AccessoryItem is strictly a Mobile Repairing spare part or No Stock Service Work
 * (strictly excludes General Accessories / legacy Normal Stock / Mobile / Watch).
 */
export function isStrictRepairingAccessory(
  acc: AccessoryItem,
  customSubCategories?: string[]
): boolean {
  if (acc.isDeleted) return false;
  if (isNoStockServiceCategory(acc.category, acc.noStockServiceWork)) {
    return resolveNoStockTargetCategory(acc) === 'repairing';
  }
  if (isGeneralAccessoryItem(acc, customSubCategories)) return false;
  if (acc.recordCategory && acc.recordCategory !== 'repairing') return false;
  const sub = (acc.category || '').trim().toLowerCase();
  if (EXCLUDED_REPAIRING_SUBCATEGORIES.has(sub)) return false;
  return true;
}

/**
 * Resolves the exact category of a single invoice line item with strict Mobile / Watch /
 * General Accessories / Mobile Repairing isolation so regular mobile phone bills never bleed
 * into Mobile Repairing.
 */
export function isExplicitWatchIdentityText(item: {
  nameEn?: string | null;
  productCode?: string | null;
  model?: string | null;
  brand?: string | null;
}): boolean {
  const code = (item.productCode || '').trim();
  if (/^watch[-_\s]/i.test(code)) return true;
  const text = `${item.nameEn || ''} ${item.model || ''} ${item.brand || ''}`.trim();
  if (!text) return false;
  if (/\bwatch(es)?\b/i.test(text)) return true;
  if (/\b(naviforce|skmei|curren|poedagar|olevs|g-shock|edifice)\b/i.test(text)) return true;
  return false;
}

export function resolveLineItemCategory(
  item: Pick<
    LineItem,
    'itemId' | 'itemType' | 'isNoStockService' | 'noStockTargetCategory' | 'category' | 'recordCategory' | 'imei1' | 'imei2'
  > & {
    nameEn?: string;
    productCode?: string;
    brand?: string;
    model?: string;
    barcode?: string;
  },
  fallbackType?: TransactionType | string,
  catalogLookup?: CategoryCatalogLookup
): RecordCategory {
  // 1. Explicit No Stock Item / No Stock Service Work:
  // Route strictly by its configured target category (Normal / Mobile / Watch / General / Repairing).
  // Legacy items without an explicit target stay in 'repairing' until edited.
  if (isNoStockServiceCategory(item.category, item.isNoStockService, item.itemType)) {
    const explicitTarget =
      item.noStockTargetCategory ||
      (item.itemId ? catalogLookup?.noStockTargetById?.get(item.itemId) : undefined);
    if (explicitTarget === 'mobile') return 'mobile';
    if (explicitTarget === 'watch') return 'watch';
    if (explicitTarget === 'general_accessories') return 'general_accessories';
    if (explicitTarget === 'repairing') return 'repairing';
    if (explicitTarget === 'normal') {
      if (
        item.recordCategory === 'mobile' ||
        item.recordCategory === 'watch' ||
        item.recordCategory === 'general_accessories'
      ) {
        return item.recordCategory;
      }
      const fb = normalizeRecordCategory(fallbackType);
      if (fb === 'mobile' || fb === 'watch' || fb === 'general_accessories') return fb;
      return 'general_accessories';
    }
    if (
      item.recordCategory === 'mobile' ||
      item.recordCategory === 'watch' ||
      item.recordCategory === 'general_accessories'
    ) {
      return item.recordCategory;
    }
    return 'repairing';
  }

  const imei1Clean = (item.imei1 || '').trim();
  const imei2Clean = (item.imei2 || '').trim();
  const bcClean = (item.barcode || '').trim();
  const codeClean = (item.productCode || '').trim();
  const subLow = (item.category || '').trim().toLowerCase();
  const hasRealMobileImei =
    (/^\d{14,17}$/.test(imei1Clean) && imei1Clean !== bcClean) ||
    (/^\d{14,17}$/.test(imei2Clean) && imei2Clean !== bcClean);
  const isExplicitRepairingPart =
    item.recordCategory === 'repairing' ||
    item.itemType === 'service' ||
    Boolean(subLow && REPAIRING_PART_SUBCATEGORIES.has(subLow)) ||
    Boolean(catalogLookup?.repairingIds && item.itemId && catalogLookup.repairingIds.has(item.itemId)) ||
    Boolean(catalogLookup?.noStockIds && item.itemId && catalogLookup.noStockIds.has(item.itemId));
  const isExplicitGenAcc =
    item.recordCategory === 'general_accessories' ||
    Boolean(catalogLookup?.generalAccessoryIds && item.itemId && catalogLookup.generalAccessoryIds.has(item.itemId)) ||
    isGeneralAccessorySubCategory(item.category, catalogLookup?.customAccessorySubCategories);

  // 2. Strong Watch signals — checked BEFORE Mobile when no real 14-17 digit mobile IMEI is present,
  // so any watch (including legacy watches mistakenly stored with mob-* IDs or itemType='mobile')
  // resolves strictly to 'watch' in POS, Watch Sales History, Cash Closing, and Reports.
  if (
    !hasRealMobileImei &&
    !isExplicitRepairingPart &&
    !isExplicitGenAcc &&
    (item.itemType === 'watch' ||
      item.recordCategory === 'watch' ||
      (item.itemId || '').startsWith('wat-') ||
      Boolean(catalogLookup?.watchIds && item.itemId && catalogLookup.watchIds.has(item.itemId)) ||
      Boolean(bcClean && catalogLookup?.watchBarcodes && catalogLookup.watchBarcodes.has(bcClean.toLowerCase())) ||
      Boolean(codeClean && catalogLookup?.watchCodes && catalogLookup.watchCodes.has(codeClean.toLowerCase())) ||
      normalizeRecordCategory(item.category) === 'watch' ||
      isExplicitWatchIdentityText(item))
  ) {
    return 'watch';
  }

  // 3. Strong Mobile Phone signals — regular mobile phones must NEVER resolve to repairing
  if (
    item.itemType === 'mobile' ||
    item.recordCategory === 'mobile' ||
    Boolean(imei1Clean || imei2Clean) ||
    (item.itemId || '').startsWith('mob-') ||
    (catalogLookup?.mobileIds && item.itemId && catalogLookup.mobileIds.has(item.itemId))
  ) {
    return 'mobile';
  }

  // 4. Strong General Accessories signals (explicit, catalog ID, or accessory sub-category / legacy Normal Stock)
  if (
    item.recordCategory === 'general_accessories' ||
    (catalogLookup?.generalAccessoryIds && item.itemId && catalogLookup.generalAccessoryIds.has(item.itemId)) ||
    isGeneralAccessorySubCategory(item.category, catalogLookup?.customAccessorySubCategories)
  ) {
    return 'general_accessories';
  }

  // 5. Strict Mobile Repairing signals
  if (
    item.recordCategory === 'repairing' ||
    (catalogLookup?.repairingIds && item.itemId && catalogLookup.repairingIds.has(item.itemId)) ||
    (catalogLookup?.noStockIds && item.itemId && catalogLookup.noStockIds.has(item.itemId)) ||
    item.itemType === 'service'
  ) {
    return 'repairing';
  }

  // 6. Ambiguous 'accessory' itemType: check if repairing sub-category or explicit repairing/service tag, else General Accessories
  if (item.itemType === 'accessory') {
    const subLow = (item.category || '').trim().toLowerCase();
    if (
      (subLow && REPAIRING_PART_SUBCATEGORIES.has(subLow)) ||
      normalizeRecordCategory(item.category) === 'repairing' ||
      normalizeRecordCategory(fallbackType) === 'repairing'
    ) {
      return 'repairing';
    }
    return 'general_accessories';
  }

  // 7. Fallbacks
  const fromCategory = normalizeRecordCategory(item.category);
  if (fromCategory) return fromCategory;
  const fromFallback = normalizeRecordCategory(fallbackType);
  if (fromFallback) return fromFallback;
  return 'mobile';
}

export function resolveSaleCategory(
  inv: Pick<SalesInvoice, 'category' | 'type' | 'invoiceFormat' | 'items'>,
  catalogLookup?: CategoryCatalogLookup
): RecordCategory {
  const items = Array.isArray(inv.items) ? inv.items : [];
  if (items.length > 0) {
    const cats = new Set<RecordCategory>(
      items.map((it) => resolveLineItemCategory(it, inv.type, catalogLookup))
    );
    if (cats.size === 1) {
      return Array.from(cats)[0];
    }
    // Mixed unified invoice: honor explicit category only if present in items, else dominant subtotal category
    const explicit = normalizeRecordCategory(inv.category);
    if (explicit && cats.has(explicit)) return explicit;
    const totals: Record<RecordCategory, number> = {
      mobile: 0,
      watch: 0,
      repairing: 0,
      general_accessories: 0,
    };
    items.forEach((it) => {
      const c = resolveLineItemCategory(it, inv.type, catalogLookup);
      totals[c] += Math.max(0, Number(it.total || 0)) || 1;
    });
    const ranked = (['mobile', 'watch', 'general_accessories', 'repairing'] as RecordCategory[])
      .filter((c) => cats.has(c))
      .sort((a, b) => totals[b] - totals[a]);
    return ranked[0] || 'mobile';
  }
  if (inv.invoiceFormat === 'mobile' || inv.invoiceFormat === 'warranty_a4') return 'mobile';
  if (inv.invoiceFormat === 'watch') return 'watch';
  return normalizeRecordCategory(inv.category) || normalizeRecordCategory(inv.type) || 'mobile';
}

export function resolvePurchaseCategory(
  pur: Pick<PurchaseInvoice, 'category' | 'type' | 'items'>,
  catalogLookup?: CategoryCatalogLookup
): RecordCategory {
  const items = Array.isArray(pur.items) ? pur.items : [];
  if (items.length > 0) {
    const cats = new Set<RecordCategory>(
      items.map((it) => resolveLineItemCategory(it, pur.type, catalogLookup))
    );
    if (cats.size === 1) {
      return Array.from(cats)[0];
    }
    const explicit = normalizeRecordCategory(pur.category);
    if (explicit && cats.has(explicit)) return explicit;
    return normalizeRecordCategory(pur.type) || Array.from(cats)[0];
  }
  return normalizeRecordCategory(pur.category) || normalizeRecordCategory(pur.type) || 'mobile';
}

/**
 * Strictly checks if a sales invoice belongs 100% to the target category (zero bleeding).
 * - 'all' returns true (unified main All Invoices view).
 * - 'repairing' strictly rejects any invoice containing mobile phones, IMEIs, watches, or general accessories.
 * - 'mobile' | 'watch' | 'general_accessories' requires resolved category === target AND
 *   every line item (when present) to belong strictly to target.
 */
export function isStrictSaleInCategory(
  inv: SalesInvoice,
  scope: CategoryFilterScope | string,
  catalogLookup?: CategoryCatalogLookup
): boolean {
  const normalized = normalizeCategoryScope(scope);
  if (normalized === 'all') return true;

  const items = Array.isArray(inv.items) ? inv.items : [];
  if (normalized === 'repairing') {
    if (items.length === 0) {
      if (inv.invoiceFormat === 'mobile' || inv.invoiceFormat === 'watch' || inv.invoiceFormat === 'warranty_a4') {
        return false;
      }
      return resolveSaleCategory(inv, catalogLookup) === 'repairing';
    }
    // Hard isolation guard: NEVER allow any invoice containing mobile/IMEI/watch/general_accessories into Mobile Repairing
    const hasNonRepairingItem = items.some((it) => {
      if (Boolean((it.imei1 || '').trim() || (it.imei2 || '').trim())) return true;
      if (it.itemType === 'mobile' || it.itemType === 'watch') return true;
      if (catalogLookup?.mobileIds && it.itemId && catalogLookup.mobileIds.has(it.itemId)) return true;
      if (catalogLookup?.watchIds && it.itemId && catalogLookup.watchIds.has(it.itemId)) return true;
      return resolveLineItemCategory(it, inv.type, catalogLookup) !== 'repairing';
    });
    if (hasNonRepairingItem) return false;
    return true;
  }

  if (resolveSaleCategory(inv, catalogLookup) !== normalized) return false;
  if (items.length === 0) return true;
  return items.every((it) => resolveLineItemCategory(it, inv.type, catalogLookup) === normalized);
}

/**
 * Strictly checks if a purchase invoice belongs 100% to the target category (zero bleeding).
 */
export function isStrictPurchaseInCategory(
  pur: PurchaseInvoice,
  scope: CategoryFilterScope | string,
  catalogLookup?: CategoryCatalogLookup
): boolean {
  const normalized = normalizeCategoryScope(scope);
  if (normalized === 'all') return true;
  if (resolvePurchaseCategory(pur, catalogLookup) !== normalized) return false;
  const items = Array.isArray(pur.items) ? pur.items : [];
  if (items.length === 0) return true;
  return items.every((it) => resolveLineItemCategory(it, pur.type, catalogLookup) === normalized);
}

export interface GeneralAccessorySoldRow {
  rowKey: string;
  saleId: string;
  saleDate: string;
  saleTime?: string;
  invoiceNumber: string;
  subCategory: string;
  itemName: string;
  localName?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  currency: string;
  customerName: string;
  status: string;
}

/**
 * Extracts strictly sold General Accessories line items from sales invoices
 * for the read-only General Accessories sales history tab.
 */
export function extractGeneralAccessorySoldRows(
  sales: SalesInvoice[],
  catalogLookup?: CategoryCatalogLookup
): GeneralAccessorySoldRow[] {
  const rows: GeneralAccessorySoldRow[] = [];
  sales.forEach((inv) => {
    if (inv.isDeleted || inv.status === 'cancelled') return;
    const items = Array.isArray(inv.items) ? inv.items : [];
    items.forEach((it, idx) => {
      if (resolveLineItemCategory(it, inv.type, catalogLookup) !== 'general_accessories') return;
      const catalogSub = catalogLookup?.accessorySubCategoryById?.get(it.itemId);
      const subCategory = normalizeGeneralAccessorySubCategoryLabel(it.category || catalogSub);
      rows.push({
        rowKey: `${inv.id}-${idx}-${it.itemId}`,
        saleId: inv.id,
        saleDate: inv.saleDate || '',
        saleTime: inv.saleTime,
        invoiceNumber: inv.invoiceNumber,
        subCategory,
        itemName: it.nameEn,
        localName: it.localName || it.nameSecondary,
        quantity: Number(it.quantity || 0),
        unitPrice: Number(it.unitPrice || 0),
        total: Number(it.total || 0),
        currency: inv.currency || 'QAR',
        customerName: inv.customerName || 'Cash Sale',
        status: inv.status,
      });
    });
  });
  return rows;
}

export function stampMobileCategory(m: MobileDevice): MobileDevice {
  if (m.category === 'mobile') return m;
  return { ...m, category: 'mobile' };
}

export function stampWatchCategory(w: WatchItem): WatchItem {
  if (w.category === 'watch') return w;
  return { ...w, category: 'watch' };
}

export function stampAccessoryCategory(
  a: AccessoryItem,
  customSubCategories?: string[]
): AccessoryItem {
  const sub = (a.category || '').trim().toLowerCase();
  let resolved: RecordCategory;
  if (isNoStockServiceCategory(a.category, a.noStockServiceWork)) {
    const target = resolveNoStockTargetCategory(a);
    resolved = target === 'normal' ? 'general_accessories' : target;
  } else if (a.recordCategory === 'general_accessories' || isGeneralAccessoryItem(a, customSubCategories)) {
    resolved = 'general_accessories';
  } else if (a.recordCategory) {
    resolved = a.recordCategory;
  } else if (sub === 'mobile' || sub === 'mobile phone' || sub === 'mobile phones') {
    resolved = 'mobile';
  } else if (sub === 'watch' || sub === 'watches') {
    resolved = 'watch';
  } else {
    resolved = 'repairing';
  }
  if (a.recordCategory === resolved) return a;
  return { ...a, recordCategory: resolved };
}

export function stampNoStockServiceCategory(ns: NoStockServiceItem): NoStockServiceItem {
  const target = resolveNoStockTargetCategory({
    noStockTargetCategory: ns.noStockTargetCategory,
    noStockWorkKind: ns.noStockWorkKind,
    recordCategory: ns.category,
  });
  const resolved: RecordCategory = target === 'normal' ? 'general_accessories' : target;
  if (ns.category === resolved) return ns;
  return { ...ns, category: resolved };
}

export function stampStockBatchCategory(b: StockBatch): StockBatch {
  const resolved = normalizeRecordCategory(b.category) || normalizeRecordCategory(b.itemType) || 'mobile';
  if (b.category === resolved) return b;
  return { ...b, category: resolved };
}

export function stampSaleCategory(
  inv: SalesInvoice,
  catalogLookup?: CategoryCatalogLookup
): SalesInvoice {
  const resolved = resolveSaleCategory(inv, catalogLookup);
  const items = Array.isArray(inv.items)
    ? inv.items.map((it) => {
        const lineCat = resolveLineItemCategory(it, inv.type, catalogLookup);
        return it.recordCategory === lineCat ? it : { ...it, recordCategory: lineCat };
      })
    : [];
  return {
    ...inv,
    category: resolved,
    items,
  };
}

export function stampPurchaseCategory(
  pur: PurchaseInvoice,
  catalogLookup?: CategoryCatalogLookup
): PurchaseInvoice {
  const resolved = resolvePurchaseCategory(pur, catalogLookup);
  const items = Array.isArray(pur.items)
    ? pur.items.map((it) => {
        const lineCat = resolveLineItemCategory(it, pur.type, catalogLookup);
        return it.recordCategory === lineCat ? it : { ...it, recordCategory: lineCat };
      })
    : [];
  return {
    ...pur,
    category: resolved,
    items,
  };
}

export function stampServiceJobCategory(job: ServiceJob): ServiceJob {
  if (job.category === 'repairing') return job;
  return { ...job, category: 'repairing' };
}
