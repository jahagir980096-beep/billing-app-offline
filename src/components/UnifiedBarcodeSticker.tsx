import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  CheckCircle2,
  AlertTriangle,
  Lock,
  RefreshCw,
  Save,
  Sliders,
  X,
  Wifi,
  WifiOff,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
} from 'lucide-react';
import { BarcodeSvg, UNIFIED_LABEL_FONT_FAMILY } from './BarcodeSvg';
import { cleanBarcodeSpecPart, sanitizeEnglishShopName } from '../utils/qrCode';
import { CurrencyCode, BranchBarcodePrinterConfig, EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import { resolveTranslatedName } from '../services/autoTranslate';
import { DEFAULT_PRICE_CODE_MAPPING, isAdminRole, normalizeDisplayedPriceCode } from '../services/security';
import { printHtmlInHiddenIframe } from '../utils/directPrint';
import { useLanguage } from '../i18n/LanguageContext';
import {
  cleanDisplayColor,
  ensureNetworkTagInName,
  formatRamStorage,
  parseRamStorage,
  stripVariantSpecFromTitle,
} from '../utils/productSpecFormat';
import {
  BarcodeStickerPreset,
  DEFAULT_ZEBRA_GC420T_CONFIG,
  ZebraCutterMode,
  ZebraGC420tConfig,
  ZebraMediaType,
  ZebraPrintMethod,
  ZebraTearDivisionMode,
  useZebraGC420tConfig,
  zebraConfigStore,
} from '../services/zebraConfigService';
import {
  applyZebraPrintMethodToHardware,
  buildZebraConfigZpl,
  copyZplToClipboard,
  downloadZplFile,
  executeZebraCalibrate,
  renderBatchToZplGfa,
  renderLabelToZplGfa,
  resolveArabicLabelFontStack,
  resolveEnglishLabelFontStack,
  zebraPrinterTransport,
  ZebraRenderableLabelItem,
} from '../services/zebraPrinterEngine';
import {
  BarcodePrinterProfile,
  mergeBarcodeProfileIntoZebraConfig,
  printerProfileStore,
  usePrinterProfiles,
} from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';

export type { BarcodeStickerPreset };

export interface BarcodeStickerSettings {
  preset: BarcodeStickerPreset;
  widthMm: number;
  heightMm: number;
  fontSizePx: number;
  barcodeHeightPx: number;
  showSellingPrice: boolean;
  showPriceCode: boolean;
  showItemCode: boolean;
  showSecondaryName?: boolean;
  showDistributorName?: boolean;
  englishFontFamily?: ZebraGC420tConfig['englishFontFamily'];
  englishFontSizePx?: number;
  arabicFontFamily?: ZebraGC420tConfig['arabicFontFamily'];
  arabicFontSizePx?: number;
  productNameFontWeight?: number;
  distributorFontSizePx?: number;
  priceFontSizePx?: number;
  textAlignment?: ZebraGC420tConfig['textAlignment'];
  textOffsetYmm?: number;
  darkness?: number;
  printDensity?: number;
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
  printScale?: number;
  barcodeWidthScale?: number;
  printMethod?: ZebraPrintMethod;
}

export interface UnifiedStickerItem {
  id?: string;
  branchId?: string;
  branchName?: string;
  nameEn: string;
  arabicName?: string;
  ram?: string;
  storage?: string;
  priceCode?: string;
  sellingPrice?: number;
  mrp?: number;
  distributorName?: string;
  barcode: string;
  itemCode?: string;
  color?: string;
  warrantyPeriod?: string;
  currency?: CurrencyCode;
}

function isConcreteBranchLabel(value?: string | null): boolean {
  const clean = (value || '').trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  return (
    lower !== 'all' &&
    lower !== 'all branches' &&
    lower !== 'all branches (consolidated)' &&
    lower !== 'my erp' &&
    lower !== 'my erp shop' &&
    lower !== 'my shop erp' &&
    lower !== 'shop' &&
    lower !== 'undefined' &&
    lower !== 'null'
  );
}

/**
 * Dynamically resolves the active/item branch Shop Name (or Branch Name) strictly in ENGLISH ONLY
 * directly from live Firestore-synced erpStore branch state (works for all existing & future branches
 * across Mobile, Watch, Perfume, Accessories — never Arabic, never hardcoded to a single shop).
 */
export function resolveDynamicBarcodeBranchName(
  preferredBranchId?: string | null,
  preferredBranchName?: string | null
): string {
  const branches = Array.isArray(erpStore.branches) ? erpStore.branches : [];
  const pickEnglishLabel = (...candidates: (string | null | undefined)[]): string => {
    for (const raw of candidates) {
      const en = sanitizeEnglishShopName(raw);
      if (isConcreteBranchLabel(en)) return en;
    }
    return '';
  };

  const lookupBranchHeaderById = (rawId?: string | null): string => {
    const id = (rawId || '').trim();
    if (!id || id.toUpperCase() === 'ALL') return '';
    const match = branches.find(
      (b) => b.id === id || (b.branchCode && b.branchCode.toUpperCase() === id.toUpperCase())
    );
    if (!match) return '';
    return pickEnglishLabel(match.shopName, match.name, match.branchCode);
  };

  // 1. Live lookup by item/explicit branchId (stays up-to-date even if branch is renamed or newly created)
  const byPreferredId = lookupBranchHeaderById(preferredBranchId);
  if (byPreferredId) return byPreferredId;

  // 2. Currently opened branch workspace (Super Admin / active branch session)
  const byOpened = lookupBranchHeaderById(erpStore.openedBranchId);
  if (byOpened) return byOpened;

  // 3. Currently active / logged-in branch
  const byActive = lookupBranchHeaderById(erpStore.activeBranchId);
  if (byActive) return byActive;

  // 4. Explicit non-placeholder English branchName passed by caller
  const byExplicit = pickEnglishLabel(preferredBranchName);
  if (byExplicit) return byExplicit;

  // 5. First active non-deleted branch in live branch list
  const fallbackBranch =
    branches.find((b) => !b.isDeleted && b.isActive !== false && Boolean(pickEnglishLabel(b.shopName, b.name, b.branchCode))) ||
    branches.find((b) => !b.isDeleted && Boolean(pickEnglishLabel(b.shopName, b.name, b.branchCode))) ||
    branches.find((b) => Boolean(pickEnglishLabel(b.shopName, b.name, b.branchCode)));
  if (fallbackBranch) {
    const fb = pickEnglishLabel(fallbackBranch.shopName, fallbackBranch.name, fallbackBranch.branchCode);
    if (fb) return fb;
  }

  // 6. Final non-empty English fallback from shop settings
  const globalEn = pickEnglishLabel(erpStore.settings?.shopNameEn);
  return globalEn || 'SHOP BRANCH';
}

export const BARCODE_PRESETS: {
  id: Exclude<BarcodeStickerPreset, 'custom'>;
  label: string;
  widthMm: number;
  heightMm: number;
}[] = [
  { id: '52x25', label: '52×25mm', widthMm: 52, heightMm: 25 },
  { id: '50x25', label: '50×25mm', widthMm: 50, heightMm: 25 },
  { id: '38x25', label: '38×25mm', widthMm: 38, heightMm: 25 },
  { id: '40x30', label: '40×30mm', widthMm: 40, heightMm: 30 },
];

export function zebraConfigToStickerSettings(cfg: ZebraGC420tConfig): BarcodeStickerSettings {
  return {
    preset: cfg.preset,
    widthMm: cfg.widthMm,
    heightMm: cfg.heightMm,
    fontSizePx: cfg.fontSizePx,
    barcodeHeightPx: cfg.barcodeHeightPx,
    showSellingPrice: cfg.showSellingPrice,
    showPriceCode: cfg.showPriceCode,
    showItemCode: cfg.showItemCode,
    showSecondaryName: cfg.showSecondaryName,
    showDistributorName: cfg.showDistributorName,
    englishFontFamily: cfg.englishFontFamily,
    englishFontSizePx: cfg.englishFontSizePx,
    arabicFontFamily: cfg.arabicFontFamily,
    arabicFontSizePx: cfg.arabicFontSizePx,
    productNameFontWeight: cfg.productNameFontWeight,
    distributorFontSizePx: cfg.distributorFontSizePx,
    priceFontSizePx: cfg.priceFontSizePx,
    textAlignment: cfg.textAlignment,
    textOffsetYmm: cfg.textOffsetYmm,
    darkness: cfg.darkness,
    printDensity: cfg.printDensity,
    marginTopMm: cfg.marginTopMm,
    marginBottomMm: cfg.marginBottomMm,
    marginLeftMm: cfg.marginLeftMm,
    marginRightMm: cfg.marginRightMm,
    printScale: cfg.printScale,
    barcodeWidthScale: cfg.barcodeWidthScale,
    printMethod: cfg.printMethod,
  };
}

export function loadBarcodeStickerSettings(
  _branchCfg?: Partial<BranchBarcodePrinterConfig>
): BarcodeStickerSettings {
  return zebraConfigToStickerSettings(zebraConfigStore.getSnapshot());
}

function stickerSettingsToZebraPatch(cfg: BarcodeStickerSettings): Partial<ZebraGC420tConfig> {
  return {
    preset: cfg.preset,
    widthMm: cfg.widthMm,
    heightMm: cfg.heightMm,
    fontSizePx: cfg.fontSizePx,
    barcodeHeightPx: cfg.barcodeHeightPx,
    showSellingPrice: cfg.showSellingPrice,
    showPriceCode: cfg.showPriceCode,
    showItemCode: cfg.showItemCode,
    showSecondaryName: cfg.showSecondaryName !== false,
    ...(cfg.showDistributorName !== undefined ? { showDistributorName: cfg.showDistributorName } : {}),
    ...(cfg.englishFontFamily !== undefined ? { englishFontFamily: cfg.englishFontFamily } : {}),
    ...(cfg.englishFontSizePx !== undefined ? { englishFontSizePx: cfg.englishFontSizePx } : {}),
    ...(cfg.arabicFontFamily !== undefined ? { arabicFontFamily: cfg.arabicFontFamily } : {}),
    ...(cfg.arabicFontSizePx !== undefined ? { arabicFontSizePx: cfg.arabicFontSizePx } : {}),
    ...(cfg.productNameFontWeight !== undefined ? { productNameFontWeight: cfg.productNameFontWeight } : {}),
    ...(cfg.distributorFontSizePx !== undefined ? { distributorFontSizePx: cfg.distributorFontSizePx } : {}),
    ...(cfg.priceFontSizePx !== undefined ? { priceFontSizePx: cfg.priceFontSizePx } : {}),
    ...(cfg.textAlignment !== undefined ? { textAlignment: cfg.textAlignment } : {}),
    ...(cfg.textOffsetYmm !== undefined ? { textOffsetYmm: cfg.textOffsetYmm } : {}),
    ...(cfg.darkness !== undefined ? { darkness: cfg.darkness } : {}),
    ...(cfg.printDensity !== undefined ? { printDensity: cfg.printDensity } : {}),
    ...(cfg.marginTopMm !== undefined ? { marginTopMm: cfg.marginTopMm } : {}),
    ...(cfg.marginBottomMm !== undefined ? { marginBottomMm: cfg.marginBottomMm } : {}),
    ...(cfg.marginLeftMm !== undefined ? { marginLeftMm: cfg.marginLeftMm } : {}),
    ...(cfg.marginRightMm !== undefined ? { marginRightMm: cfg.marginRightMm } : {}),
    ...(cfg.printScale !== undefined ? { printScale: cfg.printScale } : {}),
    ...(cfg.barcodeWidthScale !== undefined ? { barcodeWidthScale: cfg.barcodeWidthScale } : {}),
    ...(cfg.printMethod !== undefined ? { printMethod: cfg.printMethod } : {}),
  };
}

export function saveBarcodeStickerSettings(cfg: BarcodeStickerSettings): void {
  zebraConfigStore.setLocalPreview(stickerSettingsToZebraPatch(cfg));
}

/**
 * Live-synced unified sticker settings hook backed by Firestore `system_settings/zebra_gc420t_config`.
 * Guarantees identical 52x25mm layout across ALL branches, screens, modals, and roles.
 */
export function useBarcodeStickerSettings(_branchCfg?: Partial<BranchBarcodePrinterConfig>) {
  const { config, setLocalPreview } = useZebraGC420tConfig();
  const cfg = zebraConfigToStickerSettings(config);

  const setCfg = (
    updater: BarcodeStickerSettings | ((prev: BarcodeStickerSettings) => BarcodeStickerSettings)
  ) => {
    const next = typeof updater === 'function' ? updater(cfg) : updater;
    setLocalPreview(stickerSettingsToZebraPatch(next));
  };

  return [cfg, setCfg] as const;
}

export function formatRamStorageSpec(ram?: string, storage?: string): string {
  return formatRamStorage(cleanBarcodeSpecPart(ram), cleanBarcodeSpecPart(storage), undefined, ' / ');
}

/**
 * Strictly guards sellingPrice against IMEI (14–16 digits), barcode numbers, or product codes.
 * Only allows valid positive numeric prices (< 10,000,000) that do not equal any identifier string.
 */
export function sanitizeNumericSellingPrice(
  value: unknown,
  forbiddenCodes: (string | undefined | null)[] = []
): number {
  if (value === null || value === undefined || value === '') return 0;
  const rawStr = String(value).trim();
  if (!rawStr) return 0;

  // Reject 14–16 digit IMEI strings or pure long barcode numbers
  const digitsOnly = rawStr.replace(/[^\d]/g, '');
  if (digitsOnly.length >= 10 && !rawStr.includes('.')) return 0;

  // Reject if value matches any barcode, IMEI, or product code
  const normalizedRaw = rawStr.toLowerCase();
  for (const code of forbiddenCodes) {
    const c = (code || '').trim().toLowerCase();
    if (c && c.length >= 4 && normalizedRaw === c) {
      return 0;
    }
  }

  const num = Number(rawStr.replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0 || num >= 10_000_000) return 0;
  return Math.round(num * 100) / 100;
}

export function formatStrictStickerPrice(amount: number, currency?: CurrencyCode): string {
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const activeCurrency = normalizeCurrencyCode(currency || erpStore.settings?.currency);
  const converted = erpStore.convertFromBaseQar(amount, activeCurrency);
  const formatted = converted.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${activeCurrency} ${formatted}`;
}

export function formatZeroStickerPrice(currency?: CurrencyCode): string {
  const activeCurrency = normalizeCurrencyCode(currency || erpStore.settings?.currency);
  return `${activeCurrency} 00.00`;
}

export function stripSpecFromTitle(nameEn: string, spec: string): string {
  if (!spec || !nameEn) return nameEn;
  return stripVariantSpecFromTitle(nameEn, undefined, undefined, spec);
}

/**
 * Ensures the bottom-left fallback slot NEVER repeats the product name (e.g. "Samsung A17 5g", "SG-GLASS" vs "SG GLASS")
 * or duplicates the barcode number already printed beneath the bars.
 * Only genuine compact item/SKU codes are permitted when Selling Price is hidden.
 */
export function sanitizeStickerFallbackItemCode(
  itemCode?: string | null,
  nameEn?: string | null,
  displayNameEn?: string | null,
  canonicalBarcode?: string | null
): string {
  const clean = (itemCode || '').trim();
  if (!clean) return '';
  const normalizeCmp = (val?: string | null) =>
    (val || '').trim().toLowerCase().replace(/[-_./\s]+/g, ' ').trim();
  const norm = normalizeCmp(clean);
  const normName = normalizeCmp(nameEn);
  const normDisplay = normalizeCmp(displayNameEn);
  const normBarcode = (canonicalBarcode || '').trim().toLowerCase();

  // Never repeat the product title or the barcode digits in the bottom-left price/code slot
  if (!norm || norm === normName || norm === normDisplay || clean.toLowerCase() === normBarcode) return '';
  if (normName && norm.length >= 4 && (normName.includes(norm) || norm.includes(normName))) return '';
  if (normDisplay && norm.length >= 4 && (normDisplay.includes(norm) || norm.includes(normDisplay))) return '';
  // Reject multi-word descriptive product names (real item codes/SKUs are compact tokens without spaces)
  if (/\s/.test(clean) && /[a-zA-Z]/.test(clean)) return '';
  return clean;
}

export function buildUnifiedStickerItem(
  raw: {
    id?: string;
    branchId?: string;
    branchName?: string;
    nameEn?: string;
    productName?: string;
    description?: string;
    localName?: string;
    nameSecondary?: string;
    translations?: Record<string, string>;
    ram?: string;
    storage?: string;
    storageRam?: string;
    priceCode?: string;
    costCode?: string;
    purchasePrice?: number;
    costPrice?: number;
    sellingPrice?: number;
    unitPrice?: number;
    mrp?: number;
    barcodePrintPrice?: number;
    preferProvidedPrice?: boolean;
    barcode?: string;
    imei1?: string;
    itemCode?: string;
    productCode?: string;
    sku?: string;
    itemType?: string;
    model?: string;
    color?: string;
    warrantyPeriod?: string;
    distributorName?: string;
    currency?: CurrencyCode;
  },
  priceMap: Record<string, string> = erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING,
  currency: CurrencyCode = normalizeCurrencyCode(erpStore.settings?.currency)
): UnifiedStickerItem {
  const nameEn = ensureNetworkTagInName(
    (raw.nameEn || raw.productName || raw.description || 'Product').trim(),
    raw.model
  );
  const arabicName = resolveTranslatedName(
    nameEn,
    'ar',
    raw.translations,
    raw.localName || raw.nameSecondary
  );
  let rawRam = (raw.ram || '').trim();
  let rawStorage = (raw.storage || '').trim();
  let rawStorageRam = (raw.storageRam || '').trim();
  const costVal = Number(raw.purchasePrice ?? raw.costPrice ?? 0) || 0;
  const priceCode = normalizeDisplayedPriceCode(
    raw.priceCode || raw.costCode,
    costVal,
    priceMap,
    erpStore.settings.previousPriceCodeMappings
  );

  const resolvedBranchId =
    raw.branchId && raw.branchId !== 'ALL'
      ? raw.branchId
      : erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
      ? erpStore.openedBranchId
      : erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
      ? erpStore.activeBranchId
      : undefined;
  const resolvedBranchName = resolveDynamicBarcodeBranchName(resolvedBranchId, raw.branchName);

  // Strict single canonical product barcode (NEVER print a 14-16 digit IMEI on a product barcode label)
  const itemCode = (raw.itemCode || raw.productCode || raw.sku || '').trim();
  const rawBarcode = (raw.barcode || '').trim();
  const isRawImei = erpStore.isLikelyImei(rawBarcode, raw.imei1, undefined, Boolean(raw.imei1));
  let explicitBarcode = isRawImei ? '' : rawBarcode;
  const safeItemCode = erpStore.isLikelyImei(itemCode, raw.imei1, undefined, Boolean(raw.imei1)) ? '' : itemCode;
  // Strict branch-isolated live master & batch lookup (never leak another branch's price or metadata)
  const isSameTargetBranch = (branchId?: string): boolean => {
    if (!resolvedBranchId || resolvedBranchId === 'ALL') return true;
    return erpStore.isSameBranch(branchId, resolvedBranchId);
  };
  const rawId = (raw.id || '').trim();
  const lookupBarcodes = new Set<string>(
    [explicitBarcode, rawBarcode]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter((v) => v.length > 0 && !erpStore.isLikelyImei(v, raw.imei1, undefined, Boolean(raw.imei1)))
  );
  const lookupCodeLow = safeItemCode.toLowerCase();
  const lookupNameKey = erpStore.normalizeProductNameIdentity(nameEn);

  const recMatchesBarcode = (rec: any): boolean => {
    if (lookupBarcodes.size === 0) return false;
    const rBc = String(rec?.barcode || '').trim().toLowerCase();
    const rBatchBc = String(rec?.batchBarcode || '').trim().toLowerCase();
    if ((rBc && lookupBarcodes.has(rBc)) || (rBatchBc && lookupBarcodes.has(rBatchBc))) return true;
    if (Array.isArray(rec?.historicalBarcodes)) {
      return rec.historicalBarcodes.some((hb: string) =>
        lookupBarcodes.has(String(hb || '').trim().toLowerCase())
      );
    }
    return false;
  };
  const recMatchesCode = (rec: any): boolean => {
    if (!lookupCodeLow) return false;
    const rCode = String(rec?.productCode || rec?.itemCode || rec?.sku || '').trim().toLowerCase();
    return Boolean(rCode && rCode === lookupCodeLow);
  };
  const recMatchesExactName = (rec: any): boolean => {
    if (!lookupNameKey || lookupBarcodes.size > 0) return false;
    const rKey = erpStore.normalizeProductNameIdentity(rec?.nameEn || '', rec?.brand, rec?.model);
    return Boolean(rKey && rKey === lookupNameKey);
  };

  const branchMobs = erpStore.mobilePhones.filter((m) => !m.isDeleted && isSameTargetBranch(m.branchId));
  const branchWatches = erpStore.watches.filter((w) => !w.isDeleted && isSameTargetBranch(w.branchId));
  const branchAccs = erpStore.accessories.filter((a) => !a.isDeleted && isSameTargetBranch(a.branchId));

  const pickPreferredMobile = (matches: typeof branchMobs) => {
    if (matches.length === 0) return undefined;
    const inStock = matches.filter((m) => String(m.status || 'in_stock').toLowerCase() === 'in_stock');
    if (inStock.length > 0) return inStock[inStock.length - 1];
    const outOfStock = matches.filter((m) => String(m.status || '').toLowerCase() === 'out_of_stock');
    if (outOfStock.length > 0) return outOfStock[outOfStock.length - 1];
    return matches[matches.length - 1];
  };

  // Match across branches-isolated catalogs by strongest key first: id -> barcode -> itemCode -> exact name (when no barcode)
  let liveMob = rawId ? branchMobs.find((m) => m.id === rawId) : undefined;
  let liveWat = !liveMob && rawId ? branchWatches.find((w) => w.id === rawId) : undefined;
  let liveAcc = !liveMob && !liveWat && rawId ? branchAccs.find((a) => a.id === rawId) : undefined;

  // If a sold mobile was matched directly by id, prefer its active in_stock sibling in the same branch
  if (liveMob) {
    const mobBcSet = new Set<string>(lookupBarcodes);
    [liveMob.barcode, liveMob.batchBarcode, ...(liveMob.historicalBarcodes || [])]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter(Boolean)
      .forEach((v) => mobBcSet.add(v));
    const mobPcLow = lookupCodeLow || String(liveMob.productCode || '').trim().toLowerCase();
    const siblingMobs = branchMobs.filter((m) => {
      if (m.id === liveMob!.id) return true;
      const mBc = String(m.barcode || '').trim().toLowerCase();
      const mBatchBc = String(m.batchBarcode || '').trim().toLowerCase();
      if (mobBcSet.size > 0 && ((mBc && mobBcSet.has(mBc)) || (mBatchBc && mobBcSet.has(mBatchBc)))) {
        return true;
      }
      if (
        mobBcSet.size > 0 &&
        Array.isArray(m.historicalBarcodes) &&
        m.historicalBarcodes.some((hb) => mobBcSet.has(String(hb || '').trim().toLowerCase()))
      ) {
        return true;
      }
      if (mobPcLow && String(m.productCode || '').trim().toLowerCase() === mobPcLow) return true;
      return false;
    });
    liveMob = pickPreferredMobile(siblingMobs) || liveMob;
  }

  if (!liveMob && !liveWat && !liveAcc && lookupBarcodes.size > 0) {
    liveMob = pickPreferredMobile(branchMobs.filter(recMatchesBarcode));
    if (!liveMob) liveWat = branchWatches.find(recMatchesBarcode);
    if (!liveMob && !liveWat) liveAcc = branchAccs.find(recMatchesBarcode);
  }
  if (!liveMob && !liveWat && !liveAcc && lookupCodeLow) {
    liveMob = pickPreferredMobile(branchMobs.filter(recMatchesCode));
    if (!liveMob) liveWat = branchWatches.find(recMatchesCode);
    if (!liveMob && !liveWat) liveAcc = branchAccs.find(recMatchesCode);
  }
  if (!liveMob && !liveWat && !liveAcc && lookupNameKey && lookupBarcodes.size === 0) {
    liveMob = pickPreferredMobile(branchMobs.filter(recMatchesExactName));
    if (!liveMob) liveWat = branchWatches.find(recMatchesExactName);
    if (!liveMob && !liveWat) liveAcc = branchAccs.find(recMatchesExactName);
  }

  if (liveMob || liveWat || liveAcc) {
    if (!explicitBarcode) {
      const liveCode = (liveMob?.barcode || liveWat?.barcode || liveAcc?.barcode || '').trim();
      if (liveCode && !erpStore.isLikelyImei(liveCode, liveMob?.imei1, liveMob?.imei2, Boolean(liveMob))) {
        explicitBarcode = liveCode;
      }
    }
    if (!rawRam) {
      rawRam = (liveMob?.ram || liveWat?.ram || liveAcc?.ram || '').trim();
    }
    if (!rawStorage) {
      rawStorage = (liveMob?.storage || liveWat?.storage || liveAcc?.storage || '').trim();
    }
    if (!rawStorageRam && liveMob?.storageRam) {
      rawStorageRam = liveMob.storageRam.trim();
    }
  }
  const parsedSpec = parseRamStorage(rawRam, rawStorage, rawStorageRam);
  const ram = parsedSpec.ram;
  const storage = parsedSpec.storage;
  const canonicalBarcode = (
    explicitBarcode ||
    safeItemCode ||
    erpStore.generateUniqueBranchBarcode(resolvedBranchId)
  ).trim();

  const matchedMasterId = (liveMob?.id || liveWat?.id || liveAcc?.id || rawId || '').trim();
  const branchBatches = erpStore.stockBatches.filter((b) => !b.isDeleted && isSameTargetBranch(b.branchId));
  const matchingBatches = branchBatches.filter((b) => {
    if (matchedMasterId && b.itemId === matchedMasterId) return true;
    if (lookupBarcodes.size > 0) {
      const bBc = String(b.barcode || '').trim().toLowerCase();
      const bBatchBc = String(b.batchBarcode || '').trim().toLowerCase();
      if ((bBc && lookupBarcodes.has(bBc)) || (bBatchBc && lookupBarcodes.has(bBatchBc))) return true;
    }
    if (canonicalBarcode) {
      const canonLow = canonicalBarcode.toLowerCase();
      if (
        String(b.barcode || '').trim().toLowerCase() === canonLow ||
        String(b.batchBarcode || '').trim().toLowerCase() === canonLow
      ) {
        return true;
      }
    }
    if (lookupCodeLow && String(b.productCode || '').trim().toLowerCase() === lookupCodeLow) return true;
    return false;
  });
  const latestBatch =
    matchingBatches.filter((b) => (b.remainingQty || 0) > 0).slice(-1)[0] ||
    matchingBatches.slice(-1)[0];

  const forbiddenForPrice = [canonicalBarcode, itemCode, raw.barcode, raw.imei1, raw.productCode, raw.sku];
  const pickFirstPositivePrice = (...candidates: unknown[]): number => {
    for (const c of candidates) {
      const valid = sanitizeNumericSellingPrice(c, forbiddenForPrice);
      if (valid > 0) return valid;
    }
    return 0;
  };
  const liveItemAny = (liveMob || liveWat || liveAcc) as
    | { sellingPrice?: number; barcodePrintPrice?: number; mrp?: number; unitPrice?: number }
    | undefined;
  const masterHasLabelOrSellingPrice =
    pickFirstPositivePrice(
      liveItemAny?.barcodePrintPrice,
      latestBatch?.barcodePrintPrice,
      liveItemAny?.mrp,
      liveItemAny?.sellingPrice,
      latestBatch?.sellingPrice
    ) > 0;
  // Barcode label MUST show the item's master barcodePrintPrice / mrp / sellingPrice set at creation or purchase time,
  // never a discounted invoice sold unitPrice (unless caller explicitly previews an unsaved row via preferProvidedPrice).
  const sellingPrice = raw.preferProvidedPrice
    ? pickFirstPositivePrice(
        raw.barcodePrintPrice,
        raw.mrp,
        raw.sellingPrice,
        liveItemAny?.barcodePrintPrice,
        latestBatch?.barcodePrintPrice,
        liveItemAny?.mrp,
        liveItemAny?.sellingPrice,
        latestBatch?.sellingPrice,
        raw.unitPrice
      )
    : pickFirstPositivePrice(
        liveItemAny?.barcodePrintPrice,
        latestBatch?.barcodePrintPrice,
        liveItemAny?.mrp,
        raw.barcodePrintPrice,
        liveItemAny?.sellingPrice,
        latestBatch?.sellingPrice,
        raw.mrp,
        raw.sellingPrice,
        raw.unitPrice
      );
  const mrpVal = raw.preferProvidedPrice
    ? pickFirstPositivePrice(
        raw.barcodePrintPrice,
        raw.mrp,
        liveItemAny?.barcodePrintPrice,
        latestBatch?.barcodePrintPrice,
        liveItemAny?.mrp
      )
    : masterHasLabelOrSellingPrice
    ? pickFirstPositivePrice(
        liveItemAny?.barcodePrintPrice,
        latestBatch?.barcodePrintPrice,
        liveItemAny?.mrp,
        raw.barcodePrintPrice
      )
    : pickFirstPositivePrice(raw.barcodePrintPrice, raw.mrp);

  const liveDist = (liveMob?.distributorName || liveWat?.distributorName || liveAcc?.distributorName || '').trim();
  const rawDist = String((raw as { distributorName?: string }).distributorName || '').trim();
  const batchDist =
    !rawDist && !liveDist
      ? (matchingBatches.find((b) => Boolean(b.distributorName?.trim()))?.distributorName || '').trim()
      : '';
  const resolvedDistributorName = rawDist || liveDist || batchDist || undefined;

  return {
    id: raw.id,
    branchId: resolvedBranchId,
    branchName: resolvedBranchName,
    nameEn,
    arabicName,
    ram,
    storage,
    priceCode,
    sellingPrice,
    mrp: mrpVal > 0 ? mrpVal : undefined,
    distributorName: resolvedDistributorName,
    barcode: canonicalBarcode,
    itemCode,
    color:
      raw.itemType === 'mobile' && erpStore.settings.mobileColorEnabled === false
        ? undefined
        : cleanDisplayColor(raw.color) || undefined,
    warrantyPeriod: raw.warrantyPeriod,
    currency: normalizeCurrencyCode(currency || erpStore.settings?.currency),
  };
}

export function toZebraRenderableItem(
  item: UnifiedStickerItem,
  canViewPricePoints = true
): ZebraRenderableLabelItem {
  const effectivePrice =
    item.mrp && item.mrp > 0
      ? item.mrp
      : item.sellingPrice && item.sellingPrice > 0
      ? item.sellingPrice
      : 0;
  const branchName = resolveDynamicBarcodeBranchName(item.branchId, item.branchName);
  const strippedNameEn = stripVariantSpecFromTitle(item.nameEn, item.ram, item.storage);
  const safeFallbackItemCode = sanitizeStickerFallbackItemCode(
    item.itemCode,
    item.nameEn,
    strippedNameEn,
    item.barcode
  );
  return {
    branchName,
    nameEn: strippedNameEn,
    arabicName: item.arabicName,
    ram: item.ram,
    storage: item.storage,
    priceCode: canViewPricePoints ? item.priceCode : undefined,
    sellingPriceText: effectivePrice > 0 ? formatStrictStickerPrice(effectivePrice, normalizeCurrencyCode(erpStore.settings?.currency)) : '',
    currency: normalizeCurrencyCode(erpStore.settings?.currency),
    distributorName: item.distributorName?.trim() || undefined,
    barcode: item.barcode,
    itemCode: safeFallbackItemCode || undefined,
  };
}

let debouncedBarcodeLayoutSaveTimer: number | null = null;
let latestPendingBarcodeLayoutSave: {
  next: BarcodeStickerSettings;
  user?: EmployeeUser;
} | null = null;

export function scheduleDebouncedBarcodeLayoutSave(
  next: BarcodeStickerSettings,
  currentUser?: EmployeeUser,
  delayMs = 450
): void {
  latestPendingBarcodeLayoutSave = { next, user: currentUser };
  if (typeof window === 'undefined') return;
  if (debouncedBarcodeLayoutSaveTimer !== null) {
    window.clearTimeout(debouncedBarcodeLayoutSaveTimer);
  }
  debouncedBarcodeLayoutSaveTimer = window.setTimeout(() => {
    debouncedBarcodeLayoutSaveTimer = null;
    const pending = latestPendingBarcodeLayoutSave;
    latestPendingBarcodeLayoutSave = null;
    if (!pending) return;
    const n = pending.next;
    void zebraConfigStore
      .saveBarcodeLayoutSettings(
        {
          preset: n.preset,
          widthMm: n.widthMm,
          heightMm: n.heightMm,
          fontSizePx: n.fontSizePx,
          englishFontFamily: n.englishFontFamily,
          englishFontSizePx: n.englishFontSizePx,
          arabicFontFamily: n.arabicFontFamily,
          arabicFontSizePx: n.arabicFontSizePx,
          productNameFontWeight: n.productNameFontWeight,
          distributorFontSizePx: n.distributorFontSizePx,
          priceFontSizePx: n.priceFontSizePx,
          fontPresetVersion: 4,
          fontSizeLockedByUser: true,
          barcodeHeightPx: n.barcodeHeightPx,
          barcodeWidthScale: n.barcodeWidthScale,
          showSellingPrice: n.showSellingPrice,
          showPriceCode: n.showPriceCode,
          showItemCode: n.showItemCode,
          showSecondaryName: n.showSecondaryName !== false,
          showDistributorName: n.showDistributorName !== false,
          textAlignment: n.textAlignment,
          textOffsetYmm: n.textOffsetYmm,
          marginTopMm: n.marginTopMm,
          marginBottomMm: n.marginBottomMm,
          marginLeftMm: n.marginLeftMm,
          marginRightMm: n.marginRightMm,
          printScale: n.printScale,
          darkness: n.darkness,
          printDensity: n.printDensity,
        },
        pending.user
      )
      .catch(() => {});
  }, delayMs);
}

interface BarcodeSizeControlsBarProps {
  cfg: BarcodeStickerSettings;
  onChange: (next: BarcodeStickerSettings) => void;
  canViewPricePoints?: boolean;
  readOnly?: boolean;
  currentUser?: EmployeeUser;
}

export const BarcodeSizeControlsBar: React.FC<BarcodeSizeControlsBarProps> = ({
  cfg,
  onChange,
  canViewPricePoints = true,
  readOnly = false,
  currentUser,
}) => {
  const { t } = useLanguage();
  const [liveCfg, setLiveCfg] = useState<BarcodeStickerSettings>(cfg);
  const liveCfgRef = useRef<BarcodeStickerSettings>(cfg);
  const [savingLayout, setSavingLayout] = useState(false);
  const [savedLayoutFlash, setSavedLayoutFlash] = useState(false);

  useEffect(() => {
    setLiveCfg(cfg);
    liveCfgRef.current = cfg;
  }, [cfg]);

  const applyAndPreview = (patch: Partial<BarcodeStickerSettings>) => {
    const next = { ...liveCfgRef.current, ...patch };
    liveCfgRef.current = next;
    setLiveCfg(next);
    zebraConfigStore.saveDeviceMedia(patch);
    scheduleDebouncedBarcodeLayoutSave(next, currentUser);
    onChange(next);
  };

  const handleSaveAllLayout = async () => {
    const cur = liveCfgRef.current;
    setSavingLayout(true);
    try {
      await zebraConfigStore.saveBarcodeLayoutSettings(
        {
          preset: cur.preset,
          widthMm: cur.widthMm,
          heightMm: cur.heightMm,
          barcodeHeightPx: cur.barcodeHeightPx,
          barcodeWidthScale: cur.barcodeWidthScale,
          printScale: cur.printScale,
          darkness: cur.darkness,
          printDensity: cur.printDensity,
          fontSizePx: cur.fontSizePx,
          englishFontFamily: cur.englishFontFamily,
          englishFontSizePx: cur.englishFontSizePx,
          arabicFontFamily: cur.arabicFontFamily,
          arabicFontSizePx: cur.arabicFontSizePx,
          productNameFontWeight: cur.productNameFontWeight,
          distributorFontSizePx: cur.distributorFontSizePx,
          priceFontSizePx: cur.priceFontSizePx,
          textAlignment: cur.textAlignment,
          textOffsetYmm: cur.textOffsetYmm,
          marginTopMm: cur.marginTopMm,
          marginBottomMm: cur.marginBottomMm,
          marginLeftMm: cur.marginLeftMm,
          marginRightMm: cur.marginRightMm,
          showSellingPrice: cur.showSellingPrice,
          showPriceCode: cur.showPriceCode,
          showItemCode: cur.showItemCode,
          showSecondaryName: cur.showSecondaryName !== false,
          showDistributorName: cur.showDistributorName !== false,
        },
        currentUser
      );
      setSavedLayoutFlash(true);
      window.setTimeout(() => setSavedLayoutFlash(false), 1800);
    } finally {
      setSavingLayout(false);
    }
  };

  const widthScale = Math.max(0.8, Math.min(1.5, Number(liveCfg.barcodeWidthScale ?? 1.0) || 1.0));
  const labelScale = Math.max(0.85, Math.min(1.15, Number(liveCfg.printScale ?? 1.0) || 1.0));

  return (
    <div
      data-erp-barcode-size-controls="true"
      className="no-print p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-slate-800 space-y-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-pink-600 shrink-0" />
          {t('Zebra GC420t Unified Label Layout')}
          <span className="px-1.5 py-0.5 rounded-md bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-[9.5px] font-bold text-pink-700 dark:text-pink-300">
            {readOnly ? t('This PC') : t('Admin + This PC')}
          </span>
        </span>
        <span className="font-mono text-[11px] font-bold text-pink-700 dark:text-pink-300 tabular-nums ltr-keep">
          {cfg.widthMm} × {cfg.heightMm} mm · {Math.round(widthScale * 100)}% · {cfg.fontSizePx}px
        </span>
      </div>

      {/* Sticker Presets */}
      <div className="flex flex-wrap gap-1.5">
        {BARCODE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() =>
              applyAndPreview({
                preset: p.id,
                widthMm: p.widthMm,
                heightMm: p.heightMm,
              })
            }
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold font-mono transition ${
              cfg.preset === p.id
                ? 'bg-pink-600 border-pink-600 text-white shadow-xs'
                : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-pink-400'
            }`}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => applyAndPreview({ preset: 'custom' })}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
            cfg.preset === 'custom'
              ? 'bg-pink-600 border-pink-600 text-white shadow-xs'
              : 'bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-pink-400'
          }`}
        >
          {t('Custom Size')}
        </button>
      </div>

      {/* Barcode Size (Smaller / Larger) + Font Size + Darkness inside Settings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {/* Barcode Width / Size (Smaller <-> Larger) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-pink-50/50 dark:bg-slate-900 border border-pink-200 dark:border-pink-900/60">
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {t('Barcode Size (Width)')}:
          </span>
          <div className="flex items-center gap-1 flex-1 justify-end min-w-[165px]">
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  barcodeWidthScale: Number(Math.max(0.8, widthScale - 0.05).toFixed(2)),
                })
              }
              disabled={widthScale <= 0.8}
              aria-label={t('Smaller Barcode')}
              className="w-6 h-6 rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40"
            >
              −
            </button>
            <input
              type="range"
              min={0.8}
              max={1.5}
              step={0.05}
              aria-label={t('Barcode Width Scale')}
              value={widthScale}
              onChange={(e) =>
                applyAndPreview({
                  barcodeWidthScale: Number(
                    Math.max(0.8, Math.min(1.5, Number(e.target.value) || 1.0)).toFixed(2)
                  ),
                })
              }
              className="flex-1 min-w-[70px] accent-pink-600 cursor-pointer"
            />
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  barcodeWidthScale: Number(Math.min(1.5, widthScale + 0.05).toFixed(2)),
                })
              }
              disabled={widthScale >= 1.5}
              aria-label={t('Larger Barcode')}
              className="w-6 h-6 rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40"
            >
              +
            </button>
            <span className="font-mono font-black text-pink-700 dark:text-pink-300 text-[11px] w-10 text-right tabular-nums ltr-keep">
              {Math.round(widthScale * 100)}%
            </span>
          </div>
        </div>

        {/* Bar Height (Smaller <-> Taller) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-pink-50/50 dark:bg-slate-900 border border-pink-200 dark:border-pink-900/60">
          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {t('Bar Height (px)')}:
          </span>
          <div className="flex items-center gap-1 flex-1 justify-end min-w-[165px]">
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  barcodeHeightPx: Math.max(14, (liveCfg.barcodeHeightPx || 24) - 2),
                })
              }
              disabled={(liveCfg.barcodeHeightPx || 24) <= 14}
              aria-label={t('Decrease Bar Height')}
              className="w-6 h-6 rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40"
            >
              −
            </button>
            <input
              type="range"
              min={14}
              max={42}
              step={1}
              aria-label={t('Bar Height (px)')}
              value={liveCfg.barcodeHeightPx || 24}
              onChange={(e) =>
                applyAndPreview({
                  barcodeHeightPx: Math.max(14, Math.min(42, Number(e.target.value) || 24)),
                })
              }
              className="flex-1 min-w-[70px] accent-pink-600 cursor-pointer"
            />
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  barcodeHeightPx: Math.min(42, (liveCfg.barcodeHeightPx || 24) + 2),
                })
              }
              disabled={(liveCfg.barcodeHeightPx || 24) >= 42}
              aria-label={t('Increase Bar Height')}
              className="w-6 h-6 rounded-lg border border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-pink-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40"
            >
              +
            </button>
            <span className="font-mono font-black text-pink-700 dark:text-pink-300 text-[11px] w-10 text-right tabular-nums ltr-keep">
              {liveCfg.barcodeHeightPx || 24}px
            </span>
          </div>
        </div>
      </div>

      {/* Overall Print Scale + Label WxH Dimensions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Width (mm)')}</label>
          <input
            type="number"
            min={20}
            max={120}
            value={liveCfg.widthMm}
            onChange={(e) =>
              applyAndPreview({
                preset: 'custom',
                widthMm: Math.max(20, Math.min(120, Number(e.target.value) || 52)),
              })
            }
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-white ltr-keep"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Height (mm)')}</label>
          <input
            type="number"
            min={15}
            max={100}
            value={liveCfg.heightMm}
            onChange={(e) =>
              applyAndPreview({
                preset: 'custom',
                heightMm: Math.max(15, Math.min(100, Number(e.target.value) || 25)),
              })
            }
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-white ltr-keep"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Print Scale')}</label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  printScale: Number(Math.max(0.85, labelScale - 0.03).toFixed(2)),
                })
              }
              disabled={labelScale <= 0.85}
              className="w-6 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white font-black text-xs disabled:opacity-40"
            >
              −
            </button>
            <input
              type="number"
              min={0.85}
              max={1.15}
              step={0.02}
              value={labelScale}
              onChange={(e) =>
                applyAndPreview({
                  printScale: Number(
                    Math.max(0.85, Math.min(1.15, Number(e.target.value) || 1.0)).toFixed(2)
                  ),
                })
              }
              className="w-full min-w-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-center text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-white ltr-keep"
            />
            <button
              type="button"
              onClick={() =>
                applyAndPreview({
                  printScale: Number(Math.min(1.15, labelScale + 0.03).toFixed(2)),
                })
              }
              disabled={labelScale >= 1.15}
              className="w-6 h-7 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white font-black text-xs disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Font Size (px)')}</label>
          <input
            type="number"
            min={5}
            max={14}
            step={0.5}
            value={liveCfg.fontSizePx}
            onChange={(e) => {
              const nextSz = Math.max(5, Math.min(14, Number(e.target.value) || 9));
              applyAndPreview({
                fontSizePx: nextSz,
                englishFontSizePx: nextSz,
                arabicFontSizePx: nextSz,
                priceFontSizePx: Number(Math.min(14, nextSz + 0.5).toFixed(1)),
                distributorFontSizePx: Number(Math.max(4.5, nextSz - 0.5).toFixed(1)),
              });
            }}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold tabular-nums text-slate-900 dark:text-white ltr-keep"
          />
        </div>
      </div>

      {/* Font Size Quick Control inside Settings */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-pink-200 dark:border-pink-900/60">
        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {t('Font Size')} (5–14 · {t('Default')} 9):
        </span>
        <BarcodeFontSizeControl
          value={liveCfg.fontSizePx ?? 9}
          currentUser={currentUser}
          compact
          onChanged={(nextSz) =>
            applyAndPreview({
              fontSizePx: nextSz,
              englishFontSizePx: nextSz,
              arabicFontSizePx: nextSz,
              priceFontSizePx: Number(Math.min(14, nextSz + 0.5).toFixed(1)),
              distributorFontSizePx: Number(Math.max(4.5, nextSz - 0.5).toFixed(1)),
            })
          }
        />
      </div>

      {/* Barcode Darkness directly inside Settings too */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-pink-200 dark:border-pink-900/60">
        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {t('Barcode Darkness')} (0–30):
        </span>
        <BarcodeDarknessControl
          value={liveCfg.darkness ?? 13}
          printDensity={liveCfg.printDensity ?? 3}
          currentUser={currentUser}
          compact
          onChanged={(d) => applyAndPreview({ darkness: d })}
        />
      </div>

      {/* Label Field Visibility + Save Button */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap gap-3 text-[11px]">
          <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveCfg.showSellingPrice}
              onChange={(e) => applyAndPreview({ showSellingPrice: e.target.checked })}
              className="accent-pink-600"
            />
            {t('Selling Price')}
          </label>
          {canViewPricePoints && (
            <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={liveCfg.showPriceCode}
                onChange={(e) => applyAndPreview({ showPriceCode: e.target.checked })}
                className="accent-pink-600"
              />
              {t('Price Code')}
            </label>
          )}
          <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveCfg.showSecondaryName !== false}
              onChange={(e) => applyAndPreview({ showSecondaryName: e.target.checked })}
              className="accent-pink-600"
            />
            {t('Secondary / Arabic Name')}
          </label>
          <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveCfg.showItemCode}
              onChange={(e) => applyAndPreview({ showItemCode: e.target.checked })}
              className="accent-pink-600"
            />
            {t('Item Code')}
          </label>
          <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={liveCfg.showDistributorName !== false}
              onChange={(e) => applyAndPreview({ showDistributorName: e.target.checked })}
              className="accent-pink-600"
            />
            {t('Distributor Name')}
          </label>
        </div>

        <button
          type="button"
          disabled={savingLayout}
          onClick={() => void handleSaveAllLayout()}
          className={`px-3 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1 transition shrink-0 ${
            savedLayoutFlash
              ? 'bg-emerald-600 text-white'
              : 'bg-pink-600 hover:bg-pink-500 text-white shadow-xs'
          }`}
        >
          <Save className="w-3 h-3" />
          {savedLayoutFlash ? t('Saved') : t('Save Barcode Size')}
        </button>
      </div>

      {/* Real Zebra GC420t Print Clarity & Calibration Controls (affects BOTH live preview & real printer output) */}
      <details className="rounded-xl border border-pink-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 p-2.5">
        <summary className="cursor-pointer text-[11px] font-bold text-[#7D1747] dark:text-[#F8B4CB] flex items-center gap-1.5 select-none">
          <Sliders className="w-3.5 h-3.5" />
          {t('Print Clarity & Calibration (English / Arabic Fonts, Darkness, Density, Margins, Scale)')}
        </summary>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pt-2.5 text-[11px]">
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('English Font')}</label>
            <select
              value={cfg.englishFontFamily || 'Tahoma'}
              onChange={(e) =>
                applyAndPreview({ englishFontFamily: e.target.value as ZebraGC420tConfig['englishFontFamily'] })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Arial">Arial (Crisp)</option>
              <option value="Tahoma">Tahoma</option>
              <option value="Noto Sans">Noto Sans</option>
              <option value="Segoe UI">Segoe UI</option>
              <option value="Roboto">Roboto</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('English Size (px)')}</label>
            <input
              type="number"
              min={5}
              max={14}
              step={0.5}
              value={cfg.englishFontSizePx ?? 6}
              onChange={(e) =>
                applyAndPreview({ englishFontSizePx: Math.max(5, Math.min(14, Number(e.target.value) || 6)) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Arabic Font (RTL)')}</label>
            <select
              value={cfg.arabicFontFamily || 'Tahoma'}
              onChange={(e) =>
                applyAndPreview({ arabicFontFamily: e.target.value as ZebraGC420tConfig['arabicFontFamily'] })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="Tahoma">Tahoma (Sharp Arabic)</option>
              <option value="Arial">Arial</option>
              <option value="Noto Sans Arabic">Noto Sans Arabic</option>
              <option value="Segoe UI">Segoe UI</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Arabic Size (px)')}</label>
            <input
              type="number"
              min={5}
              max={14}
              step={0.5}
              value={cfg.arabicFontSizePx ?? 6}
              onChange={(e) =>
                applyAndPreview({ arabicFontSizePx: Math.max(5, Math.min(14, Number(e.target.value) || 6)) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Product Weight')}</label>
            <select
              value={cfg.productNameFontWeight ?? 400}
              onChange={(e) => applyAndPreview({ productNameFontWeight: Number(e.target.value) || 400 })}
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value={400}>Normal / Thin (400 · Default)</option>
              <option value={500}>Medium (500)</option>
              <option value={600}>SemiBold (600)</option>
              <option value={700}>Bold (700)</option>
              <option value={800}>ExtraBold (800)</option>
              <option value={900}>Black (900)</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Price Size (px)')}</label>
            <input
              type="number"
              min={5}
              max={14}
              step={0.5}
              value={cfg.priceFontSizePx ?? 6.5}
              onChange={(e) =>
                applyAndPreview({ priceFontSizePx: Math.max(5, Math.min(14, Number(e.target.value) || 6.5)) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Distributor Size (px)')}</label>
            <input
              type="number"
              min={4.5}
              max={12}
              step={0.5}
              value={cfg.distributorFontSizePx ?? 5.5}
              onChange={(e) =>
                applyAndPreview({ distributorFontSizePx: Math.max(4.5, Math.min(12, Number(e.target.value) || 5.5)) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Text Alignment')}</label>
            <select
              value={cfg.textAlignment || 'center'}
              onChange={(e) =>
                applyAndPreview({ textAlignment: e.target.value as ZebraGC420tConfig['textAlignment'] })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="center">{t('Center')}</option>
              <option value="left">{t('Left')}</option>
              <option value="right">{t('Right')}</option>
            </select>
          </div>
          <div className="col-span-2">
            <label className="text-[10px] font-semibold text-slate-500 flex items-center justify-between mb-0.5">
              <span>{t('Print Darkness (0-30)')}</span>
              <span className="font-mono font-bold text-pink-700 dark:text-pink-300 ltr-keep">
                {cfg.darkness ?? 13} · {computeBarcodeDarknessVisuals(cfg.darkness ?? 13, cfg.printDensity ?? 3).label}
              </span>
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                aria-label={t('Print Darkness (0-30)')}
                value={cfg.darkness ?? 13}
                onChange={(e) =>
                  applyAndPreview({ darkness: Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0))) })
                }
                className="flex-1 accent-pink-600 cursor-pointer"
              />
              <input
                type="number"
                min={0}
                max={30}
                value={cfg.darkness ?? 13}
                onChange={(e) =>
                  applyAndPreview({ darkness: Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0))) })
                }
                className="w-14 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-center text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Print Density (1-5)')}</label>
            <input
              type="number"
              min={1}
              max={5}
              value={cfg.printDensity ?? 3}
              onChange={(e) =>
                applyAndPreview({ printDensity: Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 3))) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Text Y-Offset (mm)')}</label>
            <input
              type="number"
              min={-3}
              max={3}
              step={0.25}
              value={cfg.textOffsetYmm ?? 0}
              onChange={(e) =>
                applyAndPreview({ textOffsetYmm: Math.max(-3, Math.min(3, Number(e.target.value) || 0)) })
              }
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Margin L/R (mm)')}</label>
            <input
              type="number"
              min={0.5}
              max={8}
              step={0.2}
              value={cfg.marginLeftMm ?? 2.2}
              onChange={(e) => {
                const m = Math.max(0.5, Math.min(8, Number(e.target.value) || 2.2));
                applyAndPreview({ marginLeftMm: m, marginRightMm: m });
              }}
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Margin T/B (mm)')}</label>
            <input
              type="number"
              min={0}
              max={5}
              step={0.15}
              value={cfg.marginTopMm ?? 0.55}
              onChange={(e) => {
                const m = Math.max(0, Math.min(5, Number(e.target.value) || 0.55));
                applyAndPreview({ marginTopMm: m, marginBottomMm: m });
              }}
              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-slate-900 dark:text-white ltr-keep"
            />
          </div>
        </div>
      </details>
    </div>
  );
};

interface ZebraMediaSettingsPanelProps {
  currentUser?: EmployeeUser;
  branchId?: string;
  compact?: boolean;
  onNotice?: (notice: { type: 'ok' | 'err'; text: string }) => void;
}

export const ZebraMediaSettingsPanel: React.FC<ZebraMediaSettingsPanelProps> = ({
  currentUser,
  branchId,
  compact = false,
  onNotice,
}) => {
  const { t } = useLanguage();
  const { config: zebraCfg, saveConfig } = useZebraGC420tConfig();
  const isAdmin = !currentUser || isAdminRole(currentUser.role);
  const [draft, setDraft] = useState(() => ({
    printMethod: zebraCfg.printMethod || DEFAULT_ZEBRA_GC420T_CONFIG.printMethod,
    mediaType: zebraCfg.mediaType || DEFAULT_ZEBRA_GC420T_CONFIG.mediaType,
    tearDivisionMode: zebraCfg.tearDivisionMode || DEFAULT_ZEBRA_GC420T_CONFIG.tearDivisionMode,
    gapMarkHeight:
      typeof zebraCfg.gapMarkHeight === 'number'
        ? zebraCfg.gapMarkHeight
        : DEFAULT_ZEBRA_GC420T_CONFIG.gapMarkHeight,
    cutterMode: zebraCfg.cutterMode || DEFAULT_ZEBRA_GC420T_CONFIG.cutterMode,
  }));
  const [busy, setBusy] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [lastSwitchZpl, setLastSwitchZpl] = useState<string>('');
  const [localMsg, setLocalMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraft({
      printMethod: zebraCfg.printMethod || DEFAULT_ZEBRA_GC420T_CONFIG.printMethod,
      mediaType: zebraCfg.mediaType || DEFAULT_ZEBRA_GC420T_CONFIG.mediaType,
      tearDivisionMode: zebraCfg.tearDivisionMode || DEFAULT_ZEBRA_GC420T_CONFIG.tearDivisionMode,
      gapMarkHeight:
        typeof zebraCfg.gapMarkHeight === 'number'
          ? zebraCfg.gapMarkHeight
          : DEFAULT_ZEBRA_GC420T_CONFIG.gapMarkHeight,
      cutterMode: zebraCfg.cutterMode || DEFAULT_ZEBRA_GC420T_CONFIG.cutterMode,
    });
  }, [
    zebraCfg.printMethod,
    zebraCfg.mediaType,
    zebraCfg.tearDivisionMode,
    zebraCfg.gapMarkHeight,
    zebraCfg.cutterMode,
  ]);

  const emitMsg = (notice: { type: 'ok' | 'err'; text: string }) => {
    setLocalMsg(notice);
    onNotice?.(notice);
  };

  const describeMediaSummary = (vals: typeof draft) => {
    const modeLabel =
      vals.printMethod === 'THERMAL_TRANSFER'
        ? 'Thermal Transfer (^MTT)'
        : 'Direct Thermal (^MTD)';
    const mediaLabel =
      vals.mediaType === 'BLACK_MARK'
        ? 'Black Mark (^MNM)'
        : vals.mediaType === 'CONTINUOUS'
        ? 'Continuous (^MNN)'
        : 'Label with Gaps (^MNY)';
    const gapLabel = Number(vals.gapMarkHeight || 0.12).toFixed(2);
    const cutterLabel = vals.cutterMode === 'NEVER' ? 'Cutter OFF' : `Cutter ${vals.cutterMode}`;
    return `${modeLabel} · ${mediaLabel} · ${gapLabel} in · ${cutterLabel}`;
  };

  const handleSave = async (override?: typeof draft) => {
    const nextVals = override || draft;
    setBusy(true);
    setLocalMsg(null);
    try {
      const mergedPatch: Partial<ZebraGC420tConfig> = {
        printMethod: nextVals.printMethod,
        mediaType: nextVals.mediaType,
        tearDivisionMode: nextVals.tearDivisionMode,
        gapMarkHeight: Math.max(0.01, Math.min(1, Number(nextVals.gapMarkHeight) || 0.12)),
        cutterMode: nextVals.cutterMode,
      };
      const resolvedBranch = branchId || erpStore.openedBranchId || erpStore.activeBranchId || 'ALL';
      const summary = describeMediaSummary(nextVals);
      if (isAdmin) {
        const res = await saveConfig(mergedPatch, currentUser);
        await printerProfileStore.savePrinterProfile(
          'barcode',
          {
            printMethod: mergedPatch.printMethod,
            mediaType: mergedPatch.mediaType,
            tearDivisionMode: mergedPatch.tearDivisionMode,
            gapMarkHeight: mergedPatch.gapMarkHeight,
            cutterMode: mergedPatch.cutterMode,
          },
          { branchId: resolvedBranch, scope: 'both', currentUser }
        );
        const hwRes = await applyZebraPrintMethodToHardware(res.config);
        setLastSwitchZpl(hwRes.zpl);
        emitMsg({
          type: hwRes.sent ? 'ok' : 'err',
          text: hwRes.sent
            ? t('Switched Zebra GC420t hardware NVRAM (^JUS) via {transport}: {summary}', {
                transport: hwRes.transport === 'windows_raw_usb' ? 'Windows EXE Raw USB' : hwRes.transport,
                summary,
              })
            : t('Saved setting ({summary}), but Web Browser cannot switch Zebra USB hardware directly. Open Billing App Windows EXE app for 1-click Direct Thermal / Thermal Transfer switching (or download .ZPL).', {
                summary,
              }),
        });
      } else {
        zebraConfigStore.saveDeviceMedia(mergedPatch);
        await printerProfileStore.savePrinterProfile(
          'barcode',
          {
            printMethod: mergedPatch.printMethod,
            mediaType: mergedPatch.mediaType,
            tearDivisionMode: mergedPatch.tearDivisionMode,
            gapMarkHeight: mergedPatch.gapMarkHeight,
            cutterMode: mergedPatch.cutterMode,
          },
          { branchId: resolvedBranch, scope: 'device', currentUser }
        );
        const localCfg = zebraConfigStore.getSnapshot();
        const hwRes = await applyZebraPrintMethodToHardware(localCfg);
        setLastSwitchZpl(hwRes.zpl);
        emitMsg({
          type: 'ok',
          text: hwRes.sent
            ? t('Saved on this PC & switched printer NVRAM (^JUS): {summary}', { summary })
            : t('Saved on this PC: {summary}.', { summary }),
        });
      }
    } catch (err: any) {
      emitMsg({ type: 'err', text: err?.message || t('Failed to save Zebra GC420t media settings.') });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickModeSwitch = async (nextMethod: ZebraPrintMethod) => {
    const nextVals = { ...draft, printMethod: nextMethod };
    setDraft(nextVals);
    await handleSave(nextVals);
  };

  const handleCalibrate = async () => {
    setCalibrating(true);
    setLocalMsg(null);
    try {
      const targetCfg: ZebraGC420tConfig = {
        ...zebraCfg,
        printMethod: draft.printMethod,
        mediaType: draft.mediaType,
        tearDivisionMode: draft.tearDivisionMode,
        gapMarkHeight: Math.max(0.01, Math.min(1, Number(draft.gapMarkHeight) || 0.12)),
        cutterMode: draft.cutterMode,
      };
      const res = await executeZebraCalibrate(targetCfg);
      setLastSwitchZpl(res.zpl);
      if (res.sent) {
        emitMsg({
          type: 'ok',
          text: t('Zebra GC420t label gap calibration (~JC + ^JUS) sent via {transport}.', {
            transport: res.transport,
          }),
        });
      } else {
        emitMsg({
          type: 'ok',
          text: t('Copied Zebra GC420t calibration ZPL (~JC) to clipboard. Paste into Zebra Setup Utilities or hold the printer FEED button for 2 flashes to clear Red LED gap errors.'),
        });
      }
    } catch (err: any) {
      emitMsg({ type: 'err', text: err?.message || t('Failed to calibrate Zebra GC420t.') });
    } finally {
      setCalibrating(false);
    }
  };

  const handleApplyRecommendedDefaults = async () => {
    const defaults = {
      printMethod: 'DIRECT_THERMAL' as ZebraPrintMethod,
      mediaType: 'GAP_NOTCH' as ZebraMediaType,
      tearDivisionMode: 'NONE' as ZebraTearDivisionMode,
      gapMarkHeight: 0.12,
      cutterMode: 'NEVER' as ZebraCutterMode,
    };
    setDraft(defaults);
    await handleSave(defaults);
  };

  return (
    <div className="no-print p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-pink-600" />
          {t('Zebra GC420t Manual Print & Media Settings')}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={handleApplyRecommendedDefaults}
            className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10.5px] font-bold transition"
          >
            {t('GC420t Defaults')}
          </button>
          <button
            type="button"
            disabled={calibrating}
            onClick={handleCalibrate}
            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-[10.5px] font-bold flex items-center gap-1 transition"
          >
            <RefreshCw className={`w-3 h-3 ${calibrating ? 'animate-spin' : ''}`} />
            {calibrating ? t('Calibrating...') : t('Calibrate (~JC)')}
          </button>
        </div>
      </div>

      {/* Live 1-Click Direct Thermal (^MTD) vs Thermal Transfer (^MTT) Switch */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleQuickModeSwitch('DIRECT_THERMAL')}
          className={`px-2.5 py-1.5 rounded-lg border text-left transition disabled:opacity-60 ${
            draft.printMethod === 'DIRECT_THERMAL'
              ? 'bg-pink-600 border-pink-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-400'
          }`}
        >
          <div className="font-bold text-[11px] flex items-center justify-between gap-1">
            <span>{t('Direct Thermal')}</span>
            <span className="font-mono text-[10px] opacity-90 ltr-keep">^MTD</span>
          </div>
          <div className="text-[9.5px] opacity-85">{t('Without Ribbon (Thermal Stickers)')}</div>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleQuickModeSwitch('THERMAL_TRANSFER')}
          className={`px-2.5 py-1.5 rounded-lg border text-left transition disabled:opacity-60 ${
            draft.printMethod === 'THERMAL_TRANSFER'
              ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-indigo-400'
          }`}
        >
          <div className="font-bold text-[11px] flex items-center justify-between gap-1">
            <span>{t('Thermal Transfer')}</span>
            <span className="font-mono text-[10px] opacity-90 ltr-keep">^MTT</span>
          </div>
          <div className="text-[9.5px] opacity-85">{t('With Wax / Resin Ribbon')}</div>
        </button>
      </div>

      {/* Honest Hardware Capability Status: Windows EXE Direct USB vs Web Browser */}
      {typeof window !== 'undefined' &&
      Boolean((window as any)?.myErpDesktop?.printer?.sendRawWindowsUsb) ? (
        <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-[10.5px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            {t('Windows EXE Direct USB Active — Direct Thermal (^MTD) & Thermal Transfer (^MTT) switch Zebra GC420t hardware directly over USB.')}
          </span>
        </div>
      ) : (
        <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[10.5px] font-semibold text-amber-900 dark:text-amber-200 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>
            {t('Web Browser Note: Chrome/Edge cannot directly switch Zebra USB hardware between Direct Thermal & Thermal Transfer. Use the Billing App Windows EXE app for real 1-click USB hardware switching (or use Download .ZPL).')}
          </span>
        </div>
      )}

      <div className={`grid gap-2 items-end ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-3 lg:grid-cols-5'}`}>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5 truncate">{t('Print Mode')}</label>
          <select
            value={draft.printMethod}
            onChange={(e) => setDraft({ ...draft, printMethod: e.target.value as ZebraPrintMethod })}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-semibold text-slate-900 dark:text-white disabled:opacity-60"
          >
            <option value="DIRECT_THERMAL">{t('Direct Thermal')} (^MTD)</option>
            <option value="THERMAL_TRANSFER">{t('Thermal Transfer')} (^MTT)</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Media Type')}</label>
          <select
            value={draft.mediaType}
            onChange={(e) => setDraft({ ...draft, mediaType: e.target.value as ZebraMediaType })}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-semibold text-slate-900 dark:text-white disabled:opacity-60"
          >
            <option value="GAP_NOTCH">{t('Label with Gaps')}</option>
            <option value="BLACK_MARK">{t('Black Mark')}</option>
            <option value="CONTINUOUS">{t('Continuous')}</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Tear / Division Mode')}</label>
          <select
            value={draft.tearDivisionMode}
            onChange={(e) => setDraft({ ...draft, tearDivisionMode: e.target.value as ZebraTearDivisionMode })}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-semibold text-slate-900 dark:text-white disabled:opacity-60"
          >
            <option value="NONE">{t('None')}</option>
            <option value="TEAR_OFF">{t('Tear Off')}</option>
            <option value="PEEL_OFF">{t('Peel Off')}</option>
            <option value="CUTTER">{t('Cutter')}</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Gap / Mark Height')}</label>
          <input
            type="number"
            min={0.01}
            max={1}
            step={0.01}
            value={draft.gapMarkHeight}
            onChange={(e) => setDraft({ ...draft, gapMarkHeight: Number(e.target.value) || 0.12 })}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-mono font-semibold tabular-nums text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold text-slate-500 block mb-0.5">{t('Cutter')}</label>
          <select
            value={draft.cutterMode}
            onChange={(e) => setDraft({ ...draft, cutterMode: e.target.value as ZebraCutterMode })}
            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-semibold text-slate-900 dark:text-white disabled:opacity-60"
          >
            <option value="NEVER">{t('Never')}</option>
            <option value="AFTER_EACH_LABEL">{t('After Each Label')}</option>
            <option value="AFTER_BATCH">{t('After Batch')}</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 ltr-keep">
          {draft.printMethod === 'DIRECT_THERMAL' ? '^MTD' : '^MTT'} ·{' '}
          {draft.mediaType === 'GAP_NOTCH' ? '^MNY' : draft.mediaType === 'BLACK_MARK' ? '^MNM' : '^MNN'} ·{' '}
          Gap {Number(draft.gapMarkHeight || 0.12).toFixed(2)} in · Cutter {draft.cutterMode === 'NEVER' ? 'OFF' : draft.cutterMode}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {lastSwitchZpl && (
            <>
              <button
                type="button"
                onClick={async () => {
                  await copyZplToClipboard(lastSwitchZpl);
                  emitMsg({ type: 'ok', text: t('Copied Zebra ZPL switch commands to clipboard.') });
                }}
                className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-bold flex items-center gap-1 transition"
              >
                <Copy className="w-3 h-3" />
                {t('Copy ZPL')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const file =
                    draft.printMethod === 'THERMAL_TRANSFER'
                      ? 'zebra-gc420t-thermal-transfer-mtt.zpl'
                      : 'zebra-gc420t-direct-thermal-mtd.zpl';
                  downloadZplFile(lastSwitchZpl, file);
                }}
                className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-bold flex items-center gap-1 transition"
              >
                <Download className="w-3 h-3" />
                {t('Download .ZPL')}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSave()}
            className="px-2.5 py-1 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white text-[10.5px] font-bold flex items-center gap-1 transition"
          >
            <Save className="w-3 h-3" />
            {busy ? t('Saving...') : t('Save Media Settings')}
          </button>
        </div>
      </div>

      {!onNotice && localMsg && (
        <div
          className={`px-2.5 py-1.5 rounded-lg border text-[10.5px] font-semibold ${
            localMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}
        >
          {localMsg.text}
        </div>
      )}
    </div>
  );
};

interface UnifiedBarcodeStickerCardProps {
  item: UnifiedStickerItem;
  cfg: BarcodeStickerSettings;
  canViewPricePoints?: boolean;
  showBorder?: boolean;
}

/**
 * UNIFIED 52x25MM ZEBRA GC420t BARCODE LABEL CARD (IDENTICAL ACROSS ALL SCREENS, MODALS, BRANCHES & ROLES)
 * Exact Vertical Hierarchy (strictly bounded within 52x25mm — Code 128 Zebra barcode ONLY, NO QR code):
 *   1. Shop Name (English ONLY, dynamically from active branch/session, bold) + horizontal separator line
 *   2. English Product Name — Regular/Thin (400) with subtle letter-spacing (0.04em)
 *   3. Arabic Name — own line (RTL, auto-hidden if empty)
 *   4. RAM/Storage — separate line directly below Arabic in noticeably larger, clearly readable font (auto-hidden if empty/N/A)
 *   5. Bottom Section: Horizontally centered Zebra Code 128 barcode + barcode/item # below it,
 *      with dynamic Currency & Price (left) and dynamic Price Code (right) pulled slightly inward from outer edges
 */
export const UnifiedBarcodeStickerCard: React.FC<UnifiedBarcodeStickerCardProps> = ({
  item,
  cfg,
  canViewPricePoints = true,
  showBorder = true,
}) => {
  const branchHeaderText = resolveDynamicBarcodeBranchName(item.branchId, item.branchName);
  const ramStorage = formatRamStorageSpec(item.ram, item.storage);
  const displayNameEn = stripVariantSpecFromTitle(item.nameEn, item.ram, item.storage);
  const effectivePrice =
    item.mrp && item.mrp > 0
      ? item.mrp
      : item.sellingPrice && item.sellingPrice > 0
      ? item.sellingPrice
      : 0;
  const activeStickerCurrency = normalizeCurrencyCode(erpStore.settings?.currency);
  const priceText = cfg.showSellingPrice
    ? effectivePrice > 0
      ? formatStrictStickerPrice(effectivePrice, activeStickerCurrency)
      : formatZeroStickerPrice(activeStickerCurrency)
    : '';
  const showCodeValue = cfg.showPriceCode && canViewPricePoints && Boolean(item.priceCode);
  const canonicalBarcode = (item.barcode || item.itemCode || '000001').trim();
  const safeFallbackItemCode = sanitizeStickerFallbackItemCode(
    item.itemCode,
    item.nameEn,
    displayNameEn,
    canonicalBarcode
  );
  const showItemCodeFallback = Boolean(!cfg.showSellingPrice && cfg.showItemCode && safeFallbackItemCode);
  const primaryPriceLabel = priceText || (showItemCodeFallback ? safeFallbackItemCode : '');
  const showSecondary = cfg.showSecondaryName !== false && Boolean(item.arabicName?.trim());
  const isArabicSecondary = Boolean(item.arabicName && /[\u0600-\u06FF]/.test(item.arabicName));
  const isArabicTitle = /[\u0600-\u06FF]/.test(displayNameEn);
  const distributorLabel =
    cfg.showDistributorName !== false && item.distributorName?.trim()
      ? `DIST: ${item.distributorName.trim().toUpperCase()}`
      : '';

  const englishFontStack = resolveEnglishLabelFontStack(cfg.englishFontFamily);
  const arabicFontStack = resolveArabicLabelFontStack(cfg.arabicFontFamily);
  const printScale = Math.max(0.85, Math.min(1.15, Number(cfg.printScale) || 1.0));
  const masterFont = Math.max(5, Math.min(14, Number(cfg.fontSizePx) || 9));
  const textAlign = cfg.textAlignment || 'center';
  const titleWeight = Math.max(400, Math.min(900, Math.round(cfg.productNameFontWeight ?? 400)));

  const branchTextSize = Number((Math.max(5.5, masterFont * 1.15) * printScale).toFixed(1));
  const titleTextSize = Number(((cfg.englishFontSizePx ?? masterFont) * printScale).toFixed(1));
  const arabicTextSize = Number(((cfg.arabicFontSizePx ?? masterFont) * printScale).toFixed(1));
  const specTextSize = Number((masterFont * printScale).toFixed(1));
  const priceTextSize = Number(((cfg.priceFontSizePx ?? Math.min(14, masterFont + 0.5)) * printScale).toFixed(1));
  const priceCodeSize = Number(((cfg.priceFontSizePx ?? Math.min(14, masterFont + 0.5)) * 0.94 * printScale).toFixed(1));
  const distTextSize = Number(((cfg.distributorFontSizePx ?? Math.max(4.5, masterFont - 0.5)) * printScale).toFixed(1));
  const subCodeSize = Number((Math.max(4.8, masterFont * 0.92) * printScale).toFixed(1));

  const mTop = cfg.marginTopMm ?? 0.55;
  const mBottom = cfg.marginBottomMm ?? 0.55;
  const mLeft = cfg.marginLeftMm ?? 2.2;
  const mRight = cfg.marginRightMm ?? 2.2;
  const offsetYmm = cfg.textOffsetYmm ?? 0;

  // Dynamically fit centered Code 128 barcode height strictly inside remaining 52x25mm vertical budget
  const cardInnerHeightPx = Math.max(54, Math.round((cfg.heightMm - mTop - mBottom) * 3.78));
  const topUsedPx =
    (branchHeaderText ? Math.round(branchTextSize * 1.12) + 4 : 0) +
    Math.round(titleTextSize * 1.1) +
    (showSecondary ? Math.round(arabicTextSize * 1.14) : 0) +
    (ramStorage ? Math.round(specTextSize * 1.12) : 0);
  const hasFooter = Boolean(primaryPriceLabel || showCodeValue);
  const footerUsedPx =
    Math.round(subCodeSize * 1.1) +
    (hasFooter ? Math.round(Math.max(priceTextSize, priceCodeSize) * 1.12) + 2 : 0) +
    (distributorLabel ? Math.round(distTextSize * 1.15) + 1 : 0) +
    2;
  const maxFitBarcodePx = Math.max(14, cardInnerHeightPx - topUsedPx - footerUsedPx);
  const barcodeHeightPx = Math.max(14, Math.min(28, Math.round(cfg.barcodeHeightPx || 24), maxFitBarcodePx));
  const baseBarWidth = canonicalBarcode.length > 16 ? 0.9 : canonicalBarcode.length > 12 ? 1.05 : 1.2;
  const barWidth = Number((baseBarWidth * (cfg.barcodeWidthScale ?? 1.0)).toFixed(2));

  const darknessVis = computeBarcodeDarknessVisuals(cfg.darkness ?? 13, cfg.printDensity ?? 3);
  const darknessStrokeStyle: React.CSSProperties =
    darknessVis.strokePx > 0
      ? {
          WebkitTextStroke: `${darknessVis.strokePx}px ${darknessVis.color}`,
          textShadow: `0 0 ${darknessVis.strokePx}px ${darknessVis.color}`,
        }
      : {
          WebkitTextStroke: '0px transparent',
          textShadow: 'none',
        };

  return (
    <div
      dir="ltr"
      data-barcode-darkness={String(cfg.darkness ?? 13)}
      data-barcode-density={String(cfg.printDensity ?? 3)}
      data-print-method={cfg.printMethod || 'DIRECT_THERMAL'}
      className={`unified-sticker-card bg-white text-black flex flex-col justify-between overflow-hidden select-none shrink-0 ${
        showBorder ? 'border border-slate-300 rounded-sm shadow-xs' : ''
      }`}
      style={{
        width: `${cfg.widthMm}mm`,
        height: `${cfg.heightMm}mm`,
        padding: `${mTop}mm ${mRight}mm ${mBottom}mm ${mLeft}mm`,
        boxSizing: 'border-box',
        fontFamily: englishFontStack,
        fontSize: `${cfg.fontSizePx}px`,
        lineHeight: 1.04,
        color: darknessVis.color,
        opacity: darknessVis.opacity,
        filter: darknessVis.contrast !== 1 ? `contrast(${darknessVis.contrast})` : undefined,
        WebkitFontSmoothing: 'none',
        textRendering: 'geometricPrecision',
      }}
    >
      {/* Top Block: 1. Bold Shop Name + Separator, 2. Thin/Normal Product Name, 3. Thin Arabic Name, 4. Thin RAM/Storage */}
      <div
        className="w-full min-w-0 shrink-0"
        style={{
          textAlign,
          transform: offsetYmm ? `translateY(${offsetYmm}mm)` : undefined,
        }}
      >
        {branchHeaderText && (
          <div
            dir="ltr"
            className="unified-sticker-shop-header text-black truncate w-full border-b border-black pb-[1.5px] mb-[1.5px] ltr-keep"
            style={{
              fontFamily: englishFontStack,
              fontWeight: 700,
              fontSize: `${branchTextSize}px`,
              lineHeight: 1.06,
              textAlign,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: darknessVis.color,
              borderBottom: `1.5px solid ${darknessVis.color}`,
              ...darknessStrokeStyle,
            }}
          >
            {branchHeaderText}
          </div>
        )}

        <div
          dir={isArabicTitle ? 'rtl' : 'ltr'}
          className="unified-sticker-product-name text-black truncate w-full"
          style={{
            fontFamily: isArabicTitle ? arabicFontStack : englishFontStack,
            fontWeight: titleWeight,
            letterSpacing: '0px',
            fontSize: `${titleTextSize}px`,
            lineHeight: 1.08,
            textAlign,
            color: darknessVis.color,
            unicodeBidi: 'isolate',
            ...darknessStrokeStyle,
          }}
        >
          {isArabicTitle ? displayNameEn : displayNameEn.toUpperCase()}
        </div>

        {showSecondary && (
          <div
            dir={isArabicSecondary ? 'rtl' : 'ltr'}
            className="unified-sticker-arabic-name text-black truncate w-full"
            style={{
              fontFamily: isArabicSecondary ? arabicFontStack : englishFontStack,
              fontWeight: 400,
              letterSpacing: '0px',
              fontSize: `${arabicTextSize}px`,
              lineHeight: 1.12,
              textAlign,
              color: darknessVis.color,
              unicodeBidi: 'isolate',
              ...darknessStrokeStyle,
            }}
          >
            {item.arabicName}
          </div>
        )}

        {ramStorage && (
          <div
            className="text-black truncate w-full ltr-keep"
            style={{
              fontFamily: englishFontStack,
              fontWeight: 400,
              fontSize: `${specTextSize}px`,
              lineHeight: 1.08,
              textAlign,
              color: darknessVis.color,
              fontVariantNumeric: 'tabular-nums',
              ...darknessStrokeStyle,
            }}
          >
            {ramStorage}
          </div>
        )}
      </div>

      {/* 5. Bottom Section: Centered Code 128 Barcode + Slightly Bold Barcode # + Slightly Bold Price & Price Code + Normal DIST: Line */}
      <div className="w-full min-w-0 flex flex-col justify-end flex-1 overflow-hidden pt-[1px]">
        <div className="w-full min-w-0 flex flex-col items-center overflow-hidden">
          <div
            className="w-full flex justify-center"
            style={{
              opacity: darknessVis.opacity,
              filter: darknessVis.contrast !== 1 ? `contrast(${darknessVis.contrast})` : undefined,
            }}
          >
            <BarcodeSvg
              value={canonicalBarcode}
              format="CODE128"
              width={barWidth}
              height={barcodeHeightPx}
              margin={0}
              align="center"
              displayValue={false}
            />
          </div>
          <div
            className="text-black truncate max-w-full ltr-keep mt-[1px] leading-none text-center"
            style={{
              fontFamily: englishFontStack,
              fontWeight: 500,
              fontSize: `${subCodeSize}px`,
              lineHeight: 1.06,
              color: darknessVis.color,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.02em',
              ...darknessStrokeStyle,
            }}
          >
            {canonicalBarcode}
          </div>
        </div>

        {hasFooter && (
          <div className="w-full min-w-0 flex items-baseline justify-between gap-1 mt-[1px] px-0.5 overflow-hidden shrink-0">
            <div
              className="text-black truncate ltr-keep leading-none text-left flex-1 min-w-0"
              style={{
                fontFamily: englishFontStack,
                fontWeight: 600,
                fontSize: `${priceTextSize}px`,
                lineHeight: 1.05,
                color: darknessVis.color,
                fontVariantNumeric: 'tabular-nums',
                ...darknessStrokeStyle,
              }}
            >
              {primaryPriceLabel}
            </div>

            {showCodeValue && (
              <div
                className="text-black shrink-0 ltr-keep text-right tracking-[0.02em] pl-1 leading-none"
                style={{
                  fontFamily: englishFontStack,
                  fontWeight: 600,
                  fontSize: `${priceCodeSize}px`,
                  lineHeight: 1.05,
                  color: darknessVis.color,
                  fontVariantNumeric: 'tabular-nums',
                  ...darknessStrokeStyle,
                }}
              >
                {item.priceCode}
              </div>
            )}
          </div>
        )}

        {distributorLabel && (
          <div
            data-erp-sticker-distributor="true"
            className="text-black truncate w-full ltr-keep leading-none px-0.5 mt-[1px] shrink-0"
            style={{
              fontFamily: englishFontStack,
              fontWeight: 400,
              fontSize: `${distTextSize}px`,
              lineHeight: 1.06,
              textAlign,
              color: darknessVis.color,
              ...darknessStrokeStyle,
            }}
          >
            {distributorLabel}
          </div>
        )}
      </div>
    </div>
  );
};

export function computeBarcodeDarknessVisuals(
  darkness: number = 13,
  printDensity: number = 3
): {
  color: string;
  opacity: number;
  contrast: number;
  strokePx: number;
  label: string;
} {
  const safeDark = Math.max(0, Math.min(30, Number.isFinite(Number(darkness)) ? Number(darkness) : 13));
  const safeDensity = Math.max(1, Math.min(5, Number.isFinite(Number(printDensity)) ? Number(printDensity) : 3));
  const eff = Math.max(0, Math.min(30, safeDark + (safeDensity - 3) * 1.5));

  if (eff <= 6) {
    return {
      color: '#52525b',
      opacity: Number((0.62 + (eff / 6) * 0.14).toFixed(2)),
      contrast: 0.86,
      strokePx: 0,
      label: 'Very Light',
    };
  }
  if (eff <= 12) {
    return {
      color: '#27272a',
      opacity: Number((0.78 + ((eff - 6) / 6) * 0.16).toFixed(2)),
      contrast: 0.96,
      strokePx: 0,
      label: 'Light',
    };
  }
  if (eff <= 17) {
    return {
      color: '#000000',
      opacity: 1,
      contrast: 1.0,
      strokePx: 0,
      label: 'Normal Dark',
    };
  }
  if (eff <= 23) {
    return {
      color: '#000000',
      opacity: 1,
      contrast: Number((1.2 + ((eff - 17) / 6) * 0.14).toFixed(2)),
      strokePx: 0.14,
      label: 'Extra Dark',
    };
  }
  return {
    color: '#000000',
    opacity: 1,
    contrast: Number((1.38 + ((eff - 23) / 7) * 0.18).toFixed(2)),
    strokePx: 0.28,
    label: 'Max Thermal Black',
  };
}

export function printUnifiedBarcodeStickers(
  containerEl: HTMLElement | null,
  cfg: Pick<BarcodeStickerSettings, 'widthMm' | 'heightMm'> &
    Partial<Pick<BarcodeStickerSettings, 'darkness' | 'printDensity'>>,
  title = 'Barcode Stickers',
  printerName?: string,
  extraOpts?: {
    silent?: boolean;
    strictSilentPrinter?: boolean;
    onSilentPrintError?: (err: { code?: string; error?: string; printerName?: string }) => void;
  }
): void {
  if (!containerEl) return;
  const w = Math.max(20, cfg.widthMm);
  const h = Math.max(15, cfg.heightMm);
  const darknessVis = computeBarcodeDarknessVisuals(cfg.darkness ?? 15, cfg.printDensity ?? 3);
  const darknessStrokeCss =
    darknessVis.strokePx > 0
      ? `-webkit-text-stroke: ${darknessVis.strokePx}px ${darknessVis.color} !important; text-shadow: 0 0 ${darknessVis.strokePx}px ${darknessVis.color} !important;`
      : '-webkit-text-stroke: 0px transparent !important; text-shadow: none !important;';
  // 0.4mm width & 0.5mm height safety buffers prevent Chromium sub-pixel rounding from feeding blank gap pages (Zebra GC420t Red LED error)
  const safeW = Math.max(19, Number((w - 0.4).toFixed(1)));
  const safeH = Math.max(14, Number((h - 0.5).toFixed(1)));
  const stickerNodes = Array.from(containerEl.querySelectorAll('.unified-sticker-card'));
  const pagesHtml =
    stickerNodes.length > 0
      ? stickerNodes
          .map(
            (node, idx) =>
              `<div class="barcode-label unified-sticker-page${idx === stickerNodes.length - 1 ? ' last-sticker' : ''}">${node.outerHTML}</div>`
          )
          .join('')
      : `<div class="barcode-label unified-sticker-page last-sticker">${containerEl.innerHTML}</div>`;

  printHtmlInHiddenIframe(pagesHtml, {
    title,
    printerName,
    dir: 'ltr',
    pageCss: `size: ${w}mm ${h}mm; margin: 0mm !important;`,
    excludeGlobalStyles: true,
    silent: extraOpts?.silent,
    strictSilentPrinter: extraOpts?.strictSilentPrinter,
    onSilentPrintError: extraOpts?.onSilentPrintError,
    extraCss: `
      *, *::before, *::after {
        box-sizing: border-box;
        font-family: ${UNIFIED_LABEL_FONT_FAMILY};
      }
      html, body {
        width: ${w}mm !important;
        max-width: ${w}mm !important;
        height: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow-x: hidden !important;
        overflow-y: visible !important;
        background: #ffffff !important;
        color: ${darknessVis.color} !important;
      }
      .barcode-label,
      .unified-sticker-page {
        width: ${safeW}mm !important;
        max-width: ${safeW}mm !important;
        height: ${safeH}mm !important;
        max-height: ${safeH}mm !important;
        overflow: hidden !important;
        margin: 0 auto !important;
        padding: 0 !important;
        box-sizing: border-box !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        page-break-after: always !important;
        break-after: page !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        background: #ffffff !important;
      }
      .barcode-label:last-child,
      .unified-sticker-page:last-child,
      .unified-sticker-page.last-sticker {
        page-break-after: auto !important;
        break-after: auto !important;
      }
      .unified-sticker-card {
        border: none !important;
        border-radius: 0 !important;
        box-shadow: none !important;
        width: ${safeW}mm !important;
        max-width: ${safeW}mm !important;
        height: ${safeH}mm !important;
        max-height: ${safeH}mm !important;
        padding: 0.55mm 2.35mm 0.55mm 2.35mm !important;
        margin: 0 !important;
        box-sizing: border-box !important;
        background: #ffffff !important;
        color: ${darknessVis.color} !important;
        opacity: ${darknessVis.opacity} !important;
        filter: ${darknessVis.contrast !== 1 ? `contrast(${darknessVis.contrast})` : 'none'} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
        text-rendering: geometricPrecision !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        overflow: hidden !important;
      }
      .unified-sticker-card *:not(svg):not(svg *) {
        color: ${darknessVis.color} !important;
        ${darknessStrokeCss}
      }
      .unified-sticker-card .w-full { width: 100% !important; }
      .unified-sticker-card .min-w-0 { min-width: 0 !important; }
      .unified-sticker-card .max-w-full { max-width: 100% !important; }
      .unified-sticker-card .shrink-0 { flex-shrink: 0 !important; }
      .unified-sticker-card .flex-1 { flex: 1 1 0% !important; }
      .unified-sticker-card .flex { display: flex !important; }
      .unified-sticker-card .inline-flex { display: inline-flex !important; }
      .unified-sticker-card .flex-col { flex-direction: column !important; }
      .unified-sticker-card .items-start { align-items: flex-start !important; }
      .unified-sticker-card .items-center { align-items: center !important; }
      .unified-sticker-card .items-baseline { align-items: baseline !important; }
      .unified-sticker-card .justify-between { justify-content: space-between !important; }
      .unified-sticker-card .justify-center { justify-content: center !important; }
      .unified-sticker-card .justify-end { justify-content: flex-end !important; }
      .unified-sticker-card .text-center { text-align: center !important; }
      .unified-sticker-card .text-left { text-align: left !important; }
      .unified-sticker-card .text-right { text-align: right !important; }
      .unified-sticker-card .gap-1 { gap: 0.25rem !important; }
      .unified-sticker-card .gap-1\\.5 { gap: 0.375rem !important; }
      .unified-sticker-card .px-0\\.5 { padding-left: 0.125rem !important; padding-right: 0.125rem !important; }
      .unified-sticker-card .pl-1 { padding-left: 0.25rem !important; }
      .unified-sticker-card .pt-\\[1px\\] { padding-top: 1px !important; }
      .unified-sticker-card .pb-\\[1px\\] { padding-bottom: 1px !important; }
      .unified-sticker-card .pb-\\[1\\.5px\\] { padding-bottom: 1.5px !important; }
      .unified-sticker-card .mb-\\[1\\.5px\\] { margin-bottom: 1.5px !important; }
      .unified-sticker-card .mb-\\[2px\\] { margin-bottom: 2px !important; }
      .unified-sticker-card .mt-\\[1px\\] { margin-top: 1px !important; }
      .unified-sticker-card .mt-\\[1\\.5px\\] { margin-top: 1.5px !important; }
      .unified-sticker-card .border-b { border-bottom: 1px solid #000000 !important; }
      .unified-sticker-card .border-black { border-color: #000000 !important; }
      .unified-sticker-card .overflow-hidden { overflow: hidden !important; }
      .unified-sticker-card .truncate {
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
      }
      .unified-sticker-card .text-black { color: #000000 !important; }
      .unified-sticker-card .bg-white { background-color: #ffffff !important; }
      .unified-sticker-card .leading-none { line-height: 1 !important; }
      .unified-sticker-card .tracking-\\[0\\.03em\\] { letter-spacing: 0.03em !important; }
      .unified-sticker-card .tracking-\\[0\\.04em\\] { letter-spacing: 0.04em !important; }
      .unified-sticker-card .tracking-\\[0\\.06em\\] { letter-spacing: 0.06em !important; }
      .unified-sticker-card .unified-sticker-shop-header {
        font-weight: 900 !important;
        letter-spacing: 0.07em !important;
        text-transform: uppercase !important;
        color: #000000 !important;
        border-bottom: 1.5px solid #000000 !important;
      }
      .unified-sticker-card .font-normal { font-weight: 400 !important; }
      .unified-sticker-card .unified-sticker-product-name {
        font-weight: 400 !important;
        letter-spacing: 0.04em !important;
        color: #000000 !important;
      }
      .unified-sticker-card .ltr-keep { direction: ltr !important; unicode-bidi: isolate !important; }
      .unified-sticker-card .block { display: block !important; }
      .unified-sticker-card svg.barcode-svg {
        max-width: 100% !important;
        display: block !important;
        shape-rendering: crispEdges !important;
      }
    `,
  });
}

export interface ZebraBatchPrintResult {
  mode: 'zebra_zpl' | 'browser_fallback' | 'network_error';
  transport: string;
  deviceName?: string;
  totalLabels: number;
  zpl: string;
  error?: string;
}

/**
 * Single-job Zebra GC420t batch print pipeline:
 * 1. Combines all barcode labels & copies into ONE batched ZPL job (52x25mm Direct Thermal / Label with Gaps)
 *    to prevent GC420t gap-sensor / buffer red LED stalls.
 * 2. Routes LAN/Wi-Fi TCP Port 9100 directly to Zebra ZPL TCP and STRICTLY BLOCKS browser fallback on network failure
 *    so labels are NEVER sent to the wrong OS/Bill printer.
 * 3. For local USB/OS Driver mode, uses Zebra Browser Print / WebUSB / Electron Native Silent Print cleanly.
 */
export async function printBarcodeBatchWithZebraFallback(params: {
  entries: { item: UnifiedStickerItem; copies: number }[];
  cfg?: ZebraGC420tConfig;
  branchId?: string;
  canViewPricePoints?: boolean;
  fallbackContainerEl: HTMLElement | null;
  jobTitle: string;
  printerName?: string;
  silent?: boolean;
  onSilentPrintError?: (err: { code?: string; error?: string; printerName?: string }) => void;
  onFallbackPrint?: () => void;
}): Promise<ZebraBatchPrintResult> {
  const {
    entries,
    canViewPricePoints = true,
    fallbackContainerEl,
    jobTitle,
    printerName,
    onFallbackPrint,
  } = params;
  const resolvedProfile = printerProfileStore.resolveBarcodeProfile(
    params.branchId || erpStore.openedBranchId || erpStore.activeBranchId
  );
  const activeCfg: ZebraGC420tConfig = params.cfg
    ? params.cfg
    : mergeBarcodeProfileIntoZebraConfig(
        zebraConfigStore.getSnapshot(),
        resolvedProfile.profile,
        resolvedProfile.source
      );
  const effectivePrinterName = printerName || resolvedProfile.profile.printerName;
  const effectiveSilent = Boolean(params.silent ?? activeCfg.silentPrint);

  const normalizedEntries = entries
    .filter((e) => e.item && Math.max(0, Math.round(e.copies)) > 0)
    .map((e) => ({
      item: toZebraRenderableItem(e.item, canViewPricePoints),
      copies: Math.max(1, Math.min(500, Math.round(e.copies))),
    }));
  const totalLabels = normalizedEntries.reduce((sum, e) => sum + e.copies, 0);
  if (normalizedEntries.length === 0) {
    return { mode: 'browser_fallback', transport: 'none', totalLabels: 0, zpl: '' };
  }

  const zpl = await renderBatchToZplGfa(normalizedEntries, activeCfg);
  const sendRes = await zebraPrinterTransport.sendRawZpl(zpl, activeCfg);
  if (sendRes.sent) {
    const st = zebraPrinterTransport.getStatus();
    return {
      mode: 'zebra_zpl',
      transport: sendRes.transport,
      deviceName: st.deviceName || effectivePrinterName || 'Zebra GC420t',
      totalLabels,
      zpl,
    };
  }

  // Strictly block browser fallback ONLY for LAN / Wi-Fi TCP network printers so labels are never sent to the wrong local printer
  if (activeCfg.connectionType === 'lan_tcp' || activeCfg.connectionType === 'wifi_tcp') {
    return {
      mode: 'network_error',
      transport: sendRes.transport || activeCfg.connectionType,
      deviceName: effectivePrinterName || 'Zebra GC420t',
      totalLabels,
      zpl,
      error:
        sendRes.error ||
        'Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.',
    };
  }

  // Local USB / WebUSB / Driver mode: automatically fall back to exact 52x25mm Windows Zebra Driver / Electron Silent Print
  // so barcode printing continues working even when Zebra Browser Print isn't running or the USB port changed.
  if (fallbackContainerEl) {
    printUnifiedBarcodeStickers(
      fallbackContainerEl,
      activeCfg,
      jobTitle,
      effectivePrinterName,
      {
        silent: effectiveSilent,
        strictSilentPrinter: effectiveSilent,
        onSilentPrintError: params.onSilentPrintError,
      }
    );
  }
  onFallbackPrint?.();

  return {
    mode: 'browser_fallback',
    transport: effectiveSilent ? 'electron_silent' : 'browser_driver',
    deviceName: effectivePrinterName || 'Zebra GC420t',
    totalLabels,
    zpl,
  };
}

interface ZebraConnectionStatusStripProps {
  connectedPrinter: string | null;
  checking: boolean;
  onRefresh: () => void;
  showSettings?: boolean;
  onToggleSettings?: () => void;
  sizeSummary?: string;
}

/**
 * Compact one-line Zebra Browser Print connection status strip for all Barcode Print modals.
 * Gives immediate connected / disconnected feedback plus optional collapsed Settings toggle.
 */
export const ZebraConnectionStatusStrip: React.FC<ZebraConnectionStatusStripProps> = ({
  connectedPrinter,
  checking,
  onRefresh,
  showSettings,
  onToggleSettings,
  sizeSummary = '52×25mm',
}) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        {connectedPrinter ? (
          <>
            <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">
              {t('Zebra Connected')}: <span className="ltr-keep">{connectedPrinter}</span>
            </span>
          </>
        ) : (
          <>
            <WifiOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-semibold text-amber-800 dark:text-amber-300 truncate">
              {checking
                ? t('Checking Zebra Browser Print...')
                : t('Zebra Browser Print Disconnected (Browser Print Fallback)')}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px] font-bold ltr-keep">
          {sizeSummary}
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={checking}
          title={t('Re-check Zebra Browser Print')}
          className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold flex items-center gap-1 disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
          {t('Check')}
        </button>
        {onToggleSettings && (
          <button
            type="button"
            onClick={onToggleSettings}
            className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold flex items-center gap-1"
          >
            <Sliders className="w-3 h-3" />
            {t('Settings')}
            {showSettings ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>
    </div>
  );
};

interface BarcodeDarknessControlProps {
  value?: number;
  printDensity?: number;
  currentUser?: EmployeeUser;
  compact?: boolean;
  onChanged?: (nextDarkness: number) => void;
}

/**
 * Reusable Barcode Darkness control with - / Slider / + and permanent Save button.
 * Persists via zebraConfigStore.saveDarkness() so the saved value stays locked and never snaps back to 18.
 */
export const BarcodeDarknessControl: React.FC<BarcodeDarknessControlProps> = ({
  value = 15,
  printDensity = 3,
  currentUser,
  compact = false,
  onChanged,
}) => {
  const { t } = useLanguage();
  const normalized = Math.max(0, Math.min(30, Math.round(Number(value ?? 15) || 0)));
  const [draft, setDraft] = useState<number>(normalized);
  const draftRef = useRef<number>(normalized);
  const saveTimerRef = useRef<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setDraft(normalized);
    draftRef.current = normalized;
  }, [normalized]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const commitDarkness = async (target: number) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const clamped = Math.max(0, Math.min(30, Math.round(target)));
    draftRef.current = clamped;
    setDraft(clamped);
    setSaving(true);
    try {
      await zebraConfigStore.saveDarkness(clamped, currentUser);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const applyInstantDarkness = (target: number) => {
    const clamped = Math.max(0, Math.min(30, Math.round(target)));
    draftRef.current = clamped;
    setDraft(clamped);
    zebraConfigStore.setLocalPreview({ darkness: clamped });
    onChanged?.(clamped);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void zebraConfigStore.saveDarkness(draftRef.current, currentUser).catch(() => {});
    }, 450);
  };

  const stepBy = (delta: number) => {
    applyInstantDarkness(draftRef.current + delta);
  };

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? '' : 'justify-end flex-1 min-w-[210px]'}`}>
      <button
        type="button"
        disabled={draft <= 0}
        onClick={() => stepBy(-1)}
        title={t('Decrease Darkness')}
        aria-label={t('Decrease Darkness')}
        className="w-6 h-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40 transition"
      >
        −
      </button>
      <input
        type="range"
        min={0}
        max={30}
        step={1}
        aria-label={t('Barcode Darkness')}
        value={draft}
        onChange={(e) => {
          applyInstantDarkness(Number(e.target.value) || 0);
        }}
        className={`${compact ? 'w-20 sm:w-28' : 'w-24 sm:w-32'} accent-pink-600 cursor-pointer`}
      />
      <button
        type="button"
        disabled={draft >= 30}
        onClick={() => stepBy(1)}
        title={t('Increase Darkness')}
        aria-label={t('Increase Darkness')}
        className="w-6 h-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40 transition"
      >
        +
      </button>
      <span className="font-mono font-black text-pink-700 dark:text-pink-300 tabular-nums whitespace-nowrap ltr-keep">
        {draft}/30 · {computeBarcodeDarknessVisuals(draft, printDensity).label}
      </span>
      <button
        type="button"
        disabled={saving}
        onClick={() => void commitDarkness(draftRef.current)}
        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1 transition ${
          savedFlash
            ? 'bg-emerald-600 text-white'
            : 'bg-pink-600 hover:bg-pink-500 text-white'
        }`}
      >
        <Save className="w-3 h-3" />
        {savedFlash ? t('Saved') : t('Save')}
      </button>
    </div>
  );
};

interface BarcodeFontSizeControlProps {
  value?: number;
  currentUser?: EmployeeUser;
  compact?: boolean;
  onChanged?: (nextSize: number) => void;
}

/**
 * Reusable Barcode Font Size control with quick presets (5, 6, 7, 8, 9, 10), − / + steppers,
 * custom number input (5–14), and permanent Save button. Persists via zebraConfigStore.saveFontSettings()
 * so the saved font size stays locked across reloads, offline mode, Browser Print, and Zebra ZPL.
 */
export const BarcodeFontSizeControl: React.FC<BarcodeFontSizeControlProps> = ({
  value = 9,
  currentUser,
  compact = false,
  onChanged,
}) => {
  const { t } = useLanguage();
  const normalized = Number(Math.max(5, Math.min(14, Number(value ?? 9) || 9)).toFixed(1));
  const [draft, setDraft] = useState<number>(normalized);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    setDraft(normalized);
  }, [normalized]);

  const previewSize = (target: number) => {
    const clamped = Number(Math.max(5, Math.min(14, target)).toFixed(1));
    setDraft(clamped);
    zebraConfigStore.setLocalPreview({
      fontSizePx: clamped,
      englishFontSizePx: clamped,
      arabicFontSizePx: clamped,
      priceFontSizePx: Number(Math.min(14, clamped + 0.5).toFixed(1)),
      distributorFontSizePx: Number(Math.max(4.5, clamped - 0.5).toFixed(1)),
    });
    onChanged?.(clamped);
  };

  const commitSize = async (target: number) => {
    const clamped = Number(Math.max(5, Math.min(14, target)).toFixed(1));
    setDraft(clamped);
    setSaving(true);
    try {
      await zebraConfigStore.saveFontSettings(
        {
          fontSizePx: clamped,
          englishFontSizePx: clamped,
          arabicFontSizePx: clamped,
          priceFontSizePx: Number(Math.min(14, clamped + 0.5).toFixed(1)),
          distributorFontSizePx: Number(Math.max(4.5, clamped - 0.5).toFixed(1)),
        },
        currentUser
      );
      onChanged?.(clamped);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-erp-barcode-font-control="true"
      className={`flex flex-wrap items-center gap-1 ${compact ? '' : 'justify-end flex-1'}`}
    >
      <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
        {[5, 6, 7, 8, 9, 10].map((sz) => (
          <button
            key={sz}
            type="button"
            disabled={saving}
            onClick={() => previewSize(sz)}
            title={`${t('Set Font Size')} ${sz}`}
            className={`px-1.5 py-0.5 text-[10px] font-mono font-bold transition border-r last:border-r-0 border-slate-200 dark:border-slate-800 ${
              Math.abs(draft - sz) < 0.25
                ? 'bg-pink-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {sz}
          </button>
        ))}
      </div>
      <button
        type="button"
        disabled={saving || draft <= 5}
        onClick={() => previewSize(draft - 0.5)}
        title={t('Decrease Font Size')}
        aria-label={t('Decrease Font Size')}
        className="w-6 h-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40 transition"
      >
        −
      </button>
      <input
        type="number"
        min={5}
        max={14}
        step={0.5}
        aria-label={t('Barcode Font Size')}
        value={draft}
        onChange={(e) => {
          const val = Number(e.target.value);
          if (Number.isFinite(val) && val > 0) {
            previewSize(val);
          }
        }}
        className="w-12 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1 py-0.5 text-center text-[11px] font-mono font-bold tabular-nums text-pink-700 dark:text-pink-300 ltr-keep"
      />
      <button
        type="button"
        disabled={saving || draft >= 14}
        onClick={() => previewSize(draft + 0.5)}
        title={t('Increase Font Size')}
        aria-label={t('Increase Font Size')}
        className="w-6 h-6 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-40 transition"
      >
        +
      </button>
      <button
        type="button"
        disabled={saving}
        onClick={() => void commitSize(draft)}
        className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1 transition ${
          savedFlash
            ? 'bg-emerald-600 text-white'
            : 'bg-pink-600 hover:bg-pink-500 text-white'
        }`}
      >
        <Save className="w-3 h-3" />
        {savedFlash ? t('Saved') : t('Save')}
      </button>
    </div>
  );
};

interface QuickBarcodeModalProps {
  item: UnifiedStickerItem | null;
  onClose: () => void;
  canViewPricePoints?: boolean;
  defaultCopies?: number;
  currentUser?: EmployeeUser;
}

export const QuickUnifiedBarcodeModal: React.FC<QuickBarcodeModalProps> = ({
  item,
  onClose,
  canViewPricePoints = true,
  defaultCopies = 1,
  currentUser,
}) => {
  const { t, dir } = useLanguage();
  const { config: zebraCfg, saveConfig } = useZebraGC420tConfig();
  const cfg = zebraConfigToStickerSettings(zebraCfg);
  const canEditGlobal = currentUser ? isAdminRole(currentUser.role) : false;
  const activeBranchForPrinter =
    (erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL' ? erpStore.openedBranchId : '') ||
    (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : '') ||
    currentUser?.branchId ||
    erpStore.activeBranchId;
  const { barcodeProfile, barcodeSource, recordLastUsedPrinter } = usePrinterProfiles(activeBranchForPrinter);
  const [copies, setCopies] = useState(Math.max(1, defaultCopies));
  const [zplNotice, setZplNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [checkingZebra, setCheckingZebra] = useState(false);
  const [detectedBpPrinter, setDetectedBpPrinter] = useState<string | null>(null);
  const stackRef = React.useRef<HTMLDivElement>(null);

  const probeZebra = async (forceRefresh: boolean) => {
    setCheckingZebra(true);
    try {
      const det = await zebraPrinterTransport.detectBrowserPrint(forceRefresh);
      setDetectedBpPrinter(det.available && det.device ? det.device.name || 'Zebra GC420t' : null);
    } finally {
      setCheckingZebra(false);
    }
  };

  useEffect(() => {
    setCopies(Math.max(1, defaultCopies));
    setZplNotice(null);
    setShowSettingsDrawer(false);
    if (!item) return;
    void probeZebra(false);
  }, [defaultCopies, item?.barcode, item?.id]);

  const printZplRef = useRef<() => Promise<void> | void>(() => {});

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onF7 = (e: KeyboardEvent) => {
      if (e.key !== 'F7') return;
      e.preventDefault();
      e.stopPropagation();
      if (!printing) {
        void printZplRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onF7, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onF7, true);
    };
  }, [item, onClose, printing]);

  if (!item) return null;

  const resolvedItem: UnifiedStickerItem = {
    ...item,
    branchId:
      item.branchId && item.branchId !== 'ALL'
        ? item.branchId
        : activeBranchForPrinter && activeBranchForPrinter !== 'ALL'
        ? activeBranchForPrinter
        : undefined,
    branchName: resolveDynamicBarcodeBranchName(
      item.branchId && item.branchId !== 'ALL' ? item.branchId : activeBranchForPrinter,
      item.branchName
    ),
  };

  const handleAdminSettingChange = (next: BarcodeStickerSettings) => {
    scheduleDebouncedBarcodeLayoutSave(next, currentUser);
  };

  const handlePrintDirectZpl = async () => {
    setPrinting(true);
    setZplNotice(null);
    recordLastUsedPrinter('barcode', {
      printerName: detectedBpPrinter || barcodeProfile.printerName,
      connectionMode: barcodeProfile.connectionMode,
    });
    try {
      const effectiveCfg: ZebraGC420tConfig = mergeBarcodeProfileIntoZebraConfig(
        zebraCfg,
        barcodeProfile,
        barcodeSource
      );
      const res = await printBarcodeBatchWithZebraFallback({
        entries: [{ item: resolvedItem, copies }],
        cfg: effectiveCfg,
        branchId: activeBranchForPrinter,
        canViewPricePoints,
        fallbackContainerEl: stackRef.current,
        jobTitle: `Barcode-${resolvedItem.barcode}`,
        printerName: detectedBpPrinter || barcodeProfile.printerName,
        silent: Boolean(effectiveCfg.silentPrint),
        onSilentPrintError: (err) => {
          setZplNotice({
            type: 'err',
            text:
              err.error ||
              t('Configured barcode printer "{name}" was not found on this PC.', {
                name: barcodeProfile.printerName,
              }),
          });
        },
      });
      if (res.mode === 'zebra_zpl') {
        setDetectedBpPrinter(res.deviceName || 'Zebra GC420t');
        setZplNotice({
          type: 'ok',
          text: t('Sent {count} label(s) to {printer} via {transport}.', {
            count: res.totalLabels,
            printer: res.deviceName || barcodeProfile.printerName,
            transport:
              res.transport === 'lan_tcp'
                ? 'LAN TCP (9100)'
                : res.transport === 'wifi_tcp'
                ? 'Wi-Fi TCP (9100)'
                : 'Zebra Browser Print',
          }),
        });
      } else if (res.mode === 'network_error') {
        setZplNotice({
          type: 'err',
          text:
            res.error ||
            t('Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.'),
        });
      } else {
        setDetectedBpPrinter(null);
        setZplNotice({
          type: effectiveCfg.silentPrint ? 'ok' : 'warn',
          text: effectiveCfg.silentPrint
            ? t('Sent {count} label(s) silently to {printer}.', {
                count: res.totalLabels,
                printer: barcodeProfile.printerName,
              })
            : t(
                'Zebra Browser Print is disconnected — opened browser print fallback for {count} label(s). Check Zebra Browser Print service & USB cable to print directly to Zebra GC420t.',
                { count: res.totalLabels }
              ),
        });
      }
    } catch (err: any) {
      setZplNotice({ type: 'err', text: err?.message || t('Failed to render Zebra ZPL label.') });
    } finally {
      setPrinting(false);
    }
  };

  printZplRef.current = handlePrintDirectZpl;

  const modalNode = (
    <div
      dir={dir}
      data-modal-layer="barcode-print"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-3 sm:p-4 overflow-hidden no-print"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-5xl h-[92vh] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs">
        <UnifiedPrintModalChrome
          documentTitle={t('Barcode Label Print')}
          branchTitle={erpStore.getBranchName(activeBranchForPrinter)}
          branchId={activeBranchForPrinter}
          currentUser={currentUser}
          printerKind="barcode"
          activePaperLabel={`${cfg.widthMm}×${cfg.heightMm}mm`}
          formatOptions={[
            { id: '52x25', label: '52×25mm Zebra' },
            { id: '50x25', label: '50×25mm' },
            { id: '40x30', label: '40×30mm' },
            { id: '38x25', label: '38×25mm' },
          ]}
          activeFormatId={`${cfg.widthMm}x${cfg.heightMm}`}
          onSelectFormat={(id) => {
            const [w, h] = id.split('x').map(Number);
            if (w && h) {
              void zebraConfigStore.saveBarcodeLayoutSettings({ widthMm: w, heightMm: h }, currentUser);
            }
          }}
          onPrinterProfileApplied={(prof) => {
            const bp = prof as BarcodePrinterProfile;
            setZplNotice({
              type: 'ok',
              text: t('Active barcode printer set to {name}.', { name: bp.printerName }),
            });
          }}
          onTestPrint={() => void handlePrintDirectZpl()}
          onPrint={() => void handlePrintDirectZpl()}
          printDisabled={printing}
          printLabel={`${t('Print')} (${copies})`}
          extraMeta={`${copies} ${copies === 1 ? t('Label') : t('Labels')}`}
          onClose={onClose}
        />

        {/* Responsive 2-column body: Left scrollable controls & full unclipped settings, Right live preview */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          <div className="lg:col-span-7 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-2.5 min-h-0 bg-slate-50/50 dark:bg-slate-900/90">
            <ZebraConnectionStatusStrip
              connectedPrinter={detectedBpPrinter}
              checking={checkingZebra}
              onRefresh={() => void probeZebra(true)}
              showSettings={showSettingsDrawer}
              onToggleSettings={() => setShowSettingsDrawer((v) => !v)}
              sizeSummary={`${cfg.widthMm}×${cfg.heightMm}mm`}
            />

            {/* Live Barcode Darkness Slider (0-30) + Quick Print Mode Switch (^MTD / ^MTT) */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/70 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  {t('Print Mode')}:
                </span>
                <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden">
                  <button
                    type="button"
                    onClick={async () => {
                      const effectiveMethod: ZebraPrintMethod = 'DIRECT_THERMAL';
                      if (canEditGlobal) {
                        const saved = await saveConfig({ printMethod: effectiveMethod }, currentUser);
                        await printerProfileStore.savePrinterProfile(
                          'barcode',
                          { printMethod: effectiveMethod },
                          { branchId: activeBranchForPrinter, scope: 'both', currentUser }
                        );
                        const hw = await applyZebraPrintMethodToHardware(saved.config);
                        setZplNotice({
                          type: 'ok',
                          text: hw.sent
                            ? t('Switched Zebra GC420t to Direct Thermal (^MTD · No Ribbon) & saved to NVRAM.')
                            : t('Switched to Direct Thermal (^MTD · No Ribbon) and synced.'),
                        });
                      } else {
                        zebraConfigStore.saveDeviceMedia({ printMethod: effectiveMethod });
                        await printerProfileStore.savePrinterProfile(
                          'barcode',
                          { printMethod: effectiveMethod },
                          { branchId: activeBranchForPrinter, scope: 'device', currentUser }
                        );
                        const hw = await applyZebraPrintMethodToHardware(zebraConfigStore.getSnapshot());
                        setZplNotice({
                          type: 'ok',
                          text: hw.sent
                            ? t('Switched this PC printer to Direct Thermal (^MTD).')
                            : t('Saved Direct Thermal (^MTD) on this PC.'),
                        });
                      }
                    }}
                    className={`px-2 py-0.5 text-[10px] font-bold transition ${
                      (barcodeProfile.printMethod || zebraCfg.printMethod) !== 'THERMAL_TRANSFER'
                        ? 'bg-pink-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t('Direct Thermal')} (^MTD)
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const effectiveMethod: ZebraPrintMethod = 'THERMAL_TRANSFER';
                      if (canEditGlobal) {
                        const saved = await saveConfig({ printMethod: effectiveMethod }, currentUser);
                        await printerProfileStore.savePrinterProfile(
                          'barcode',
                          { printMethod: effectiveMethod },
                          { branchId: activeBranchForPrinter, scope: 'both', currentUser }
                        );
                        const hw = await applyZebraPrintMethodToHardware(saved.config);
                        setZplNotice({
                          type: 'ok',
                          text: hw.sent
                            ? t('Switched Zebra GC420t to Thermal Transfer (^MTT · With Ribbon) & saved to NVRAM.')
                            : t('Switched to Thermal Transfer (^MTT · With Ribbon) and synced.'),
                        });
                      } else {
                        zebraConfigStore.saveDeviceMedia({ printMethod: effectiveMethod });
                        await printerProfileStore.savePrinterProfile(
                          'barcode',
                          { printMethod: effectiveMethod },
                          { branchId: activeBranchForPrinter, scope: 'device', currentUser }
                        );
                        const hw = await applyZebraPrintMethodToHardware(zebraConfigStore.getSnapshot());
                        setZplNotice({
                          type: 'ok',
                          text: hw.sent
                            ? t('Switched this PC printer to Thermal Transfer (^MTT).')
                            : t('Saved Thermal Transfer (^MTT) on this PC.'),
                        });
                      }
                    }}
                    className={`px-2 py-0.5 text-[10px] font-bold transition ${
                      (barcodeProfile.printMethod || zebraCfg.printMethod) === 'THERMAL_TRANSFER'
                        ? 'bg-slate-800 text-white'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t('Thermal Transfer')} (^MTT)
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px] justify-end">
                <span className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  {t('Barcode Darkness')}:
                </span>
                <BarcodeDarknessControl
                  value={cfg.darkness ?? 13}
                  printDensity={cfg.printDensity ?? 3}
                  currentUser={currentUser}
                  compact
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <div className="font-bold text-slate-900 dark:text-white truncate text-[11.5px]">
                  {/[\u0600-\u06FF]/.test(resolvedItem.nameEn) ? resolvedItem.nameEn : resolvedItem.nameEn.toUpperCase()}
                </div>
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate ltr-keep">
                  {resolvedItem.branchName} · {resolvedItem.barcode}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mr-1">
                  {t('Qty')}:
                </span>
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-bold text-slate-800 dark:text-slate-200"
                >
                  -
                </button>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                  className="w-14 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-white text-center ltr-keep"
                />
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.min(200, c + 1))}
                  className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-bold text-slate-800 dark:text-slate-200"
                >
                  +
                </button>
              </div>
            </div>

            {showSettingsDrawer && (
              <div className="space-y-2.5 rounded-xl border border-pink-200 dark:border-slate-800 p-2.5 bg-pink-50/40 dark:bg-slate-950/90">
                <BarcodeSizeControlsBar
                  cfg={cfg}
                  onChange={handleAdminSettingChange}
                  canViewPricePoints={canViewPricePoints}
                  readOnly={!canEditGlobal}
                  currentUser={currentUser}
                />
                <ZebraMediaSettingsPanel
                  compact
                  currentUser={currentUser}
                  branchId={activeBranchForPrinter}
                  onNotice={setZplNotice}
                />
              </div>
            )}

            {zplNotice && (
              <div
                className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                  zplNotice.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                    : zplNotice.type === 'warn'
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                    : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                }`}
              >
                {zplNotice.type === 'ok' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                )}
                <span className="leading-snug">{zplNotice.text}</span>
              </div>
            )}
          </div>

          {/* Right Live Preview Column (Always visible beside controls on desktop) */}
          <div className="lg:col-span-5 p-3.5 flex-1 min-h-[180px] lg:min-h-0 flex flex-col border-t lg:border-t-0 lg:border-s border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
            <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 shrink-0">
              <span>{t('Queued Labels Preview (Scroll to Inspect)')}</span>
              <span className="font-mono font-bold text-pink-700 dark:text-pink-300 tabular-nums ltr-keep">
                {copies} × {cfg.widthMm}×{cfg.heightMm}mm
              </span>
            </div>
            <div
              ref={stackRef}
              dir="ltr"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-100 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-2.5 ltr-keep"
            >
              {Array.from({ length: copies }).map((_, idx) => (
                <div key={idx} className="flex flex-col items-center gap-1 shrink-0">
                  {copies > 1 && (
                    <span className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      #{idx + 1} / {copies}
                    </span>
                  )}
                  <UnifiedBarcodeStickerCard
                    item={resolvedItem}
                    cfg={cfg}
                    canViewPricePoints={canViewPricePoints}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Compact Fixed Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              setZplNotice(null);
              const res = await executeZebraCalibrate(zebraCfg);
              setZplNotice({
                type: 'ok',
                text: res.sent
                  ? t('Calibration (~JC) sent to Zebra GC420t.')
                  : t('Copied Zebra calibration (~JC). Paste in Zebra Setup Utilities or hold FEED 2 flashes.'),
              });
            }}
            className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1 text-[11px]"
          >
            <RefreshCw className="w-3 h-3" /> {t('Calibrate')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={printing}
              onClick={() => void handlePrintDirectZpl()}
              className="px-4 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 text-xs shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              {printing ? t('Printing...') : `${t('Print')} (${copies})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
