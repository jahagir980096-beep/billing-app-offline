import { erpStore } from '../services/erpStore';
import { combineProductAndModelName } from '../services/autoTranslate';
import { isGeneralAccessoryItem, isNoStockServiceCategory } from './categoryIsolation';
import { formatRamStorage, parseRamStorage, stripVariantSpecFromTitle } from './productSpecFormat';

export type CatalogCategoryKey =
  | 'mobile'
  | 'watch'
  | 'general_accessories'
  | 'service'
  | 'no_stock_service';

export interface CatalogPreviewMatchItem {
  id: string;
  nameEn: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  specLabel: string;
  itemCode: string;
  barcode: string;
  subCategory?: string;
  stock: number;
  sellingPrice: number;
  isExactDuplicate: boolean;
  matchReason: 'exact' | 'same_name_diff_spec' | 'same_model' | 'similar';
  score: number;
}

export interface CatalogDuplicateAnalysis {
  exactMatch: CatalogPreviewMatchItem | null;
  similarMatches: CatalogPreviewMatchItem[];
  recentItems: CatalogPreviewMatchItem[];
  totalInDepartment: number;
  queryActive: boolean;
  normalizedCandidate: {
    displayName: string;
    model: string;
    specLabel: string;
  };
}

/**
 * Collapses extra spaces, trims, and lowercases strings for duplicate comparison.
 */
export function normalizeCatalogText(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Normalizes a RAM or Storage token (e.g. " 8 GB " -> "8gb", "256  gb" -> "256gb").
 */
export function normalizeSpecPart(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function buildNormalizedSpecKey(
  ram?: string | null,
  storage?: string | null,
  storageRam?: string | null
): { ramNorm: string; storageNorm: string; key: string; label: string } {
  const parsed = parseRamStorage(ram, storage, storageRam);
  const ramNorm = normalizeSpecPart(parsed.ram);
  const storageNorm = normalizeSpecPart(parsed.storage);
  const label = formatRamStorage(parsed.ram, parsed.storage);
  return {
    ramNorm,
    storageNorm,
    key: `${ramNorm}|${storageNorm}`,
    label,
  };
}

interface InternalCatalogEntry {
  id: string;
  nameEn: string;
  brand: string;
  model: string;
  ram: string;
  storage: string;
  storageRam?: string;
  itemCode: string;
  barcode: string;
  subCategory?: string;
  stock: number;
  sellingPrice: number;
}

function collectDepartmentCatalogEntries(
  branchId: string,
  categoryType: CatalogCategoryKey,
  excludeIds?: string[]
): InternalCatalogEntry[] {
  const canonicalBranchId = erpStore.resolveCanonicalBranchId(
    branchId && branchId !== 'ALL' && branchId !== 'ACTIVE'
      ? branchId
      : erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId()
      : erpStore.activeBranchId
  );
  const excludeSet = new Set((excludeIds || []).filter(Boolean));
  const customSubs = erpStore.getAccessorySubCategories();

  if (categoryType === 'mobile') {
    // Group identical mobile catalog records (name + model + ram + storage) within the branch
    const grouped = new Map<string, InternalCatalogEntry>();
    for (const m of erpStore.mobilePhones) {
      if (m.isDeleted) continue;
      if (!erpStore.isSameBranch(m.branchId, canonicalBranchId)) continue;
      if (excludeSet.has(m.id)) continue;
      const spec = parseRamStorage(m.ram, m.storage, m.storageRam);
      const rawName = (m.nameEn || `${m.brand || ''} ${m.model || ''}`).trim();
      const groupKey = [
        normalizeCatalogText(rawName),
        normalizeCatalogText(m.model),
        normalizeSpecPart(spec.ram),
        normalizeSpecPart(spec.storage),
      ].join('::');
      const existing = grouped.get(groupKey);
      const unitQty = m.status === 'in_stock' ? Math.max(0, Number(m.quantity ?? 1)) : 0;
      if (existing) {
        existing.stock += unitQty;
        if (!existing.itemCode && m.productCode) existing.itemCode = m.productCode;
        if (!existing.barcode && m.barcode) existing.barcode = m.barcode;
      } else {
        grouped.set(groupKey, {
          id: m.id,
          nameEn: rawName,
          brand: (m.brand || '').trim(),
          model: (m.model || '').trim(),
          ram: spec.ram,
          storage: spec.storage,
          storageRam: m.storageRam,
          itemCode: (m.productCode || '').trim(),
          barcode: (m.barcode || '').trim(),
          stock: unitQty,
          sellingPrice: Number(m.sellingPrice || 0),
        });
      }
    }
    return Array.from(grouped.values());
  }

  if (categoryType === 'watch') {
    return erpStore.watches
      .filter(
        (w) =>
          !w.isDeleted &&
          erpStore.isSameBranch(w.branchId, canonicalBranchId) &&
          !excludeSet.has(w.id)
      )
      .map((w) => {
        const spec = parseRamStorage(w.ram, w.storage);
        return {
          id: w.id,
          nameEn: (w.nameEn || `${w.brand || ''} ${w.model || ''}`).trim(),
          brand: (w.brand || '').trim(),
          model: (w.model || '').trim(),
          ram: spec.ram,
          storage: spec.storage,
          itemCode: (w.itemCode || '').trim(),
          barcode: (w.barcode || '').trim(),
          stock: Math.max(0, Number(w.stock || 0)),
          sellingPrice: Number(w.sellingPrice || 0),
        };
      });
  }

  if (categoryType === 'no_stock_service') {
    const isAllScope = branchId === 'ALL';
    const out: InternalCatalogEntry[] = [];
    for (const a of erpStore.accessories) {
      if (a.isDeleted) continue;
      if (!isAllScope && !erpStore.isSameBranch(a.branchId, canonicalBranchId)) continue;
      if (excludeSet.has(a.id)) continue;
      if (!isNoStockServiceCategory(a.category, a.noStockServiceWork)) continue;
      const spec = parseRamStorage(a.ram, a.storage);
      out.push({
        id: a.id,
        nameEn: (a.nameEn || '').trim(),
        brand: (a.brand || '').trim(),
        model: (a.modelCompatibility || a.nameEn || '').trim(),
        ram: spec.ram,
        storage: spec.storage,
        itemCode: (a.itemCode || a.sku || '').trim(),
        barcode: (a.barcode || '').trim(),
        subCategory: a.category,
        stock: 0,
        sellingPrice: Number(a.sellingPrice || 0),
      });
    }
    for (const ns of erpStore.noStockServices) {
      if (ns.isDeleted) continue;
      if (
        !isAllScope &&
        ns.branchId &&
        ns.branchId !== 'ALL' &&
        !erpStore.isSameBranch(ns.branchId, canonicalBranchId)
      ) {
        continue;
      }
      if (excludeSet.has(ns.id)) continue;
      out.push({
        id: ns.id,
        nameEn: (ns.serviceName || '').trim(),
        brand: '',
        model: (ns.serviceName || '').trim(),
        ram: '',
        storage: '',
        itemCode: (ns.serviceCode || '').trim(),
        barcode: '',
        subCategory: 'No Stock Service',
        stock: 0,
        sellingPrice: Number(ns.sellingPrice || 0),
      });
    }
    return out;
  }

  if (categoryType === 'general_accessories') {
    return erpStore.accessories
      .filter(
        (a) =>
          !a.isDeleted &&
          erpStore.isSameBranch(a.branchId, canonicalBranchId) &&
          !excludeSet.has(a.id) &&
          !isNoStockServiceCategory(a.category, a.noStockServiceWork) &&
          isGeneralAccessoryItem(a, customSubs)
      )
      .map((a) => {
        const spec = parseRamStorage(a.ram, a.storage);
        return {
          id: a.id,
          nameEn: (a.nameEn || '').trim(),
          brand: (a.brand || '').trim(),
          model: (a.modelCompatibility || a.nameEn || '').trim(),
          ram: spec.ram,
          storage: spec.storage,
          itemCode: (a.itemCode || a.sku || '').trim(),
          barcode: (a.barcode || '').trim(),
          subCategory: a.category,
          stock: Math.max(0, Number(a.stock || 0)),
          sellingPrice: Number(a.sellingPrice || 0),
        };
      });
  }

  // 'service' (Mobile Repairing spare parts & service items)
  return erpStore.accessories
    .filter(
      (a) =>
        !a.isDeleted &&
        erpStore.isSameBranch(a.branchId, canonicalBranchId) &&
        !excludeSet.has(a.id) &&
        !isGeneralAccessoryItem(a, customSubs)
    )
    .map((a) => {
      const spec = parseRamStorage(a.ram, a.storage);
      return {
        id: a.id,
        nameEn: (a.nameEn || '').trim(),
        brand: (a.brand || '').trim(),
        model: (a.modelCompatibility || a.nameEn || '').trim(),
        ram: spec.ram,
        storage: spec.storage,
        itemCode: (a.itemCode || a.sku || '').trim(),
        barcode: (a.barcode || '').trim(),
        subCategory: a.category,
        stock: Math.max(0, Number(a.stock || 0)),
        sellingPrice: Number(a.sellingPrice || 0),
      };
    });
}

function isExactSameProductIdentity(
  cand: {
    nameNorm: string;
    baseNameNorm: string;
    combinedNameNorm: string;
    modelNorm: string;
    rawModelNorm: string;
    specKey: string;
  },
  existing: {
    nameNorm: string;
    baseNameNorm: string;
    combinedNameNorm: string;
    modelNorm: string;
    specKey: string;
  },
  categoryType: CatalogCategoryKey
): { exactNameAndModel: boolean; exactSpec: boolean } {
  const exactSpec = cand.specKey === existing.specKey;

  // Name match (either full combined name or stripped base name matches)
  const nameMatches =
    Boolean(cand.combinedNameNorm && existing.combinedNameNorm && cand.combinedNameNorm === existing.combinedNameNorm) ||
    Boolean(cand.nameNorm && existing.nameNorm && cand.nameNorm === existing.nameNorm) ||
    Boolean(cand.baseNameNorm && existing.baseNameNorm && cand.baseNameNorm === existing.baseNameNorm);

  if (!nameMatches) {
    return { exactNameAndModel: false, exactSpec };
  }

  // For categories without a separate Model input (general accessories, service, no_stock_service),
  // matching normalized Name + Spec is an exact match.
  if (
    categoryType === 'general_accessories' ||
    categoryType === 'service' ||
    categoryType === 'no_stock_service'
  ) {
    const bothHaveDistinctModels =
      Boolean(cand.rawModelNorm) &&
      Boolean(existing.modelNorm) &&
      cand.rawModelNorm !== cand.nameNorm &&
      existing.modelNorm !== existing.nameNorm;
    const modelMatches = bothHaveDistinctModels ? cand.rawModelNorm === existing.modelNorm : true;
    return { exactNameAndModel: modelMatches, exactSpec };
  }

  // For Mobile and Watch: verify Model also matches (case-insensitive, extra spaces collapsed).
  // Also catches the case where user typed full name+model into Name field and left Model blank.
  const modelMatches =
    cand.modelNorm === existing.modelNorm ||
    (!cand.rawModelNorm &&
      Boolean(existing.modelNorm) &&
      (cand.combinedNameNorm === existing.combinedNameNorm ||
        cand.nameNorm.includes(existing.modelNorm))) ||
    (!existing.modelNorm && !cand.rawModelNorm);

  return { exactNameAndModel: modelMatches, exactSpec };
}

/**
 * Analyzes an in-progress or submitted catalog product against existing records
 * strictly within the target branch and department.
 */
export function analyzeCatalogDuplicatesAndMatches(params: {
  branchId: string;
  categoryType: CatalogCategoryKey;
  nameEn: string;
  brand?: string;
  model?: string;
  ram?: string;
  storage?: string;
  storageRam?: string;
  excludeIds?: string[];
}): CatalogDuplicateAnalysis {
  const entries = collectDepartmentCatalogEntries(
    params.branchId,
    params.categoryType,
    params.excludeIds
  );

  const rawNameTrim = String(params.nameEn || '').trim().replace(/\s+/g, ' ');
  const rawModelTrim = String(params.model || '').trim().replace(/\s+/g, ' ');
  const rawBrandTrim = String(params.brand || '').trim().replace(/\s+/g, ' ');

  const effectiveDisplayName =
    params.categoryType === 'mobile' || params.categoryType === 'watch'
      ? combineProductAndModelName(rawNameTrim || `${rawBrandTrim} ${rawModelTrim}`.trim(), rawModelTrim) ||
        rawNameTrim ||
        rawModelTrim
      : rawNameTrim;

  const candSpec = buildNormalizedSpecKey(params.ram, params.storage, params.storageRam);
  const candNameNorm = normalizeCatalogText(rawNameTrim);
  const candCombinedNorm = normalizeCatalogText(effectiveDisplayName);
  const candBaseNameNorm = normalizeCatalogText(
    stripVariantSpecFromTitle(effectiveDisplayName, params.ram, params.storage, params.storageRam)
  );
  const candRawModelNorm = normalizeCatalogText(rawModelTrim);
  const candModelNorm = candRawModelNorm || candCombinedNorm;

  const queryActive = Boolean(
    candNameNorm.length >= 1 || candRawModelNorm.length >= 1 || candSpec.label.length >= 1
  );

  const searchTerms = Array.from(
    new Set(
      [candNameNorm, candRawModelNorm, candSpec.ramNorm, candSpec.storageNorm]
        .join(' ')
        .split(/\s+/)
        .map((tok) => tok.trim())
        .filter((tok) => tok.length >= 2)
    )
  );

  let exactMatch: CatalogPreviewMatchItem | null = null;
  const similar: CatalogPreviewMatchItem[] = [];

  for (const item of entries) {
    const itemSpec = buildNormalizedSpecKey(item.ram, item.storage, item.storageRam);
    const itemCombinedName =
      params.categoryType === 'mobile' || params.categoryType === 'watch'
        ? combineProductAndModelName(item.nameEn, item.model) || item.nameEn
        : item.nameEn;
    const itemNameNorm = normalizeCatalogText(item.nameEn);
    const itemCombinedNorm = normalizeCatalogText(itemCombinedName);
    const itemBaseNameNorm = normalizeCatalogText(
      stripVariantSpecFromTitle(itemCombinedName, item.ram, item.storage, item.storageRam)
    );
    const itemModelNorm = normalizeCatalogText(item.model) || itemCombinedNorm;

    const identityCheck =
      candNameNorm || candRawModelNorm
        ? isExactSameProductIdentity(
            {
              nameNorm: candNameNorm,
              baseNameNorm: candBaseNameNorm,
              combinedNameNorm: candCombinedNorm,
              modelNorm: candModelNorm,
              rawModelNorm: candRawModelNorm,
              specKey: candSpec.key,
            },
            {
              nameNorm: itemNameNorm,
              baseNameNorm: itemBaseNameNorm,
              combinedNameNorm: itemCombinedNorm,
              modelNorm: itemModelNorm,
              specKey: itemSpec.key,
            },
            params.categoryType
          )
        : { exactNameAndModel: false, exactSpec: false };

    if (identityCheck.exactNameAndModel && identityCheck.exactSpec) {
      const hit: CatalogPreviewMatchItem = {
        id: item.id,
        nameEn: item.nameEn,
        brand: item.brand,
        model: item.model,
        ram: item.ram,
        storage: item.storage,
        specLabel: itemSpec.label,
        itemCode: item.itemCode,
        barcode: item.barcode,
        subCategory: item.subCategory,
        stock: item.stock,
        sellingPrice: item.sellingPrice,
        isExactDuplicate: true,
        matchReason: 'exact',
        score: 1000,
      };
      if (!exactMatch) exactMatch = hit;
      continue;
    }

    if (!queryActive) continue;

    // Score similar / related variants
    let score = 0;
    let reason: CatalogPreviewMatchItem['matchReason'] = 'similar';

    if (identityCheck.exactNameAndModel && !identityCheck.exactSpec) {
      score = 600;
      reason = 'same_name_diff_spec';
    } else {
      const haystack = normalizeCatalogText(
        `${item.nameEn} ${item.brand} ${item.model} ${itemSpec.label} ${item.subCategory || ''}`
      );
      if (candRawModelNorm.length >= 2 && itemModelNorm === candRawModelNorm) {
        score += 380;
        reason = 'same_model';
      } else if (candRawModelNorm.length >= 2 && itemModelNorm.includes(candRawModelNorm)) {
        score += 240;
        reason = 'same_model';
      }
      if (candNameNorm.length >= 2 && (itemNameNorm.includes(candNameNorm) || candNameNorm.includes(itemNameNorm))) {
        score += 220;
      }
      if (candBaseNameNorm.length >= 2 && itemBaseNameNorm.includes(candBaseNameNorm)) {
        score += 160;
      }
      if (searchTerms.length > 0) {
        let matchedTokens = 0;
        for (const tok of searchTerms) {
          if (haystack.includes(tok)) {
            matchedTokens++;
          }
        }
        if (matchedTokens > 0) {
          score += matchedTokens * 55;
        }
      }
      if (candSpec.key !== '|' && itemSpec.key === candSpec.key && score > 0) {
        score += 45;
      } else if (candSpec.key !== '|' && !candNameNorm && !candRawModelNorm && itemSpec.key === candSpec.key) {
        score += 110;
      }
    }

    if (score >= 55) {
      similar.push({
        id: item.id,
        nameEn: item.nameEn,
        brand: item.brand,
        model: item.model,
        ram: item.ram,
        storage: item.storage,
        specLabel: itemSpec.label,
        itemCode: item.itemCode,
        barcode: item.barcode,
        subCategory: item.subCategory,
        stock: item.stock,
        sellingPrice: item.sellingPrice,
        isExactDuplicate: false,
        matchReason: reason,
        score,
      });
    }
  }

  similar.sort((a, b) => b.score - a.score || a.nameEn.localeCompare(b.nameEn));

  const recentItems: CatalogPreviewMatchItem[] = entries.slice(0, 8).map((item) => {
    const itemSpec = buildNormalizedSpecKey(item.ram, item.storage, item.storageRam);
    return {
      id: item.id,
      nameEn: item.nameEn,
      brand: item.brand,
      model: item.model,
      ram: item.ram,
      storage: item.storage,
      specLabel: itemSpec.label,
      itemCode: item.itemCode,
      barcode: item.barcode,
      subCategory: item.subCategory,
      stock: item.stock,
      sellingPrice: item.sellingPrice,
      isExactDuplicate: false,
      matchReason: 'similar',
      score: 0,
    };
  });

  return {
    exactMatch,
    similarMatches: similar.slice(0, 12),
    recentItems,
    totalInDepartment: entries.length,
    queryActive,
    normalizedCandidate: {
      displayName: effectiveDisplayName,
      model: rawModelTrim,
      specLabel: candSpec.label,
    },
  };
}

/**
 * Direct blocking check used by erpStore.saveCatalogProduct and UI save handlers.
 */
export function findExactCatalogDuplicate(params: {
  branchId: string;
  categoryType: CatalogCategoryKey;
  nameEn: string;
  brand?: string;
  model?: string;
  ram?: string;
  storage?: string;
  storageRam?: string;
  excludeIds?: string[];
}): CatalogPreviewMatchItem | null {
  return analyzeCatalogDuplicatesAndMatches(params).exactMatch;
}
