import {
  WarrantyDiaryEntry,
  WarrantyDiaryEntryType,
  WarrantyDiaryPaperSize,
  WarrantyDiaryPrintSettings,
  WarrantyDiaryPrinterPreset,
  WarrantyDiaryProductItem,
  WarrantyDiaryStatus,
} from '../types/erp';
import {
  buildCommonPrintLayoutCss,
  getPrintFontStack,
} from '../services/unifiedPrintStyleService';

export interface WarrantyDiaryPrintLabels {
  appName: string;
  diaryTitle: string;
  branch: string;
  entryNumber: string;
  date: string;
  entryType: string;
  supplier: string;
  contact: string;
  mobile: string;
  carriedBy: string;
  products: string;
  originalProduct: string;
  replacementProduct: string;
  quantity: string;
  purchaseCost?: string;
  totalCost?: string;
  amount?: string;
  itemCode?: string;
  companyName?: string;
  displaySize?: string;
  ramGb?: string;
  description?: string;
  totalAmount?: string;
  barcode: string;
  billNumber: string;
  status: string;
  notes: string;
  totalRecords: string;
  totalQty: string;
  printedAt: string;
  reportScope: string;
  nonInventoryFootnote: string;
  entryTypeLabels: Record<WarrantyDiaryEntryType, string>;
  statusLabels: Record<WarrantyDiaryStatus, string>;
}

export interface WarrantyDiaryPrintPayload {
  branchId: string;
  branchName: string;
  branchTitle?: string;
  shopNameEn?: string;
  shopNameAr?: string;
  shopLogoUrl?: string;
  branchPhone?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchCrNumber?: string;
  branchVatNumber?: string;
  footerTermsEn?: string;
  footerNote?: string;
  reportTitle?: string;
  entries: WarrantyDiaryEntry[];
  printedBy?: string;
  printedAtLabel?: string;
}

export interface WarrantyDiaryPageMetrics {
  pageCss: string;
  widthMm: number;
  heightMm: number | null;
  printableWidthMm: number;
  previewWidthPx: number;
  isThermal: boolean;
  isLabel: boolean;
}

export interface BuiltWarrantyDiaryPrintDocument {
  title: string;
  pageCss: string;
  extraCss: string;
  bodyHtml: string;
  metrics: WarrantyDiaryPageMetrics;
}

const STORAGE_KEY_PREFIX = 'my_erp_warranty_diary_print_settings_v1_';

export const DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS: WarrantyDiaryPrintSettings = {
  printerId: 'system_dialog',
  printerPreset: 'a4_printer',
  paperSize: 'A4',
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: 'portrait',
  marginTopMm: 8,
  marginRightMm: 8,
  marginBottomMm: 8,
  marginLeftMm: 8,
  fontFamily: 'sans',
  fontSizePt: 10,
  scalePercent: 100,
  textAlign: 'left',
  lineSpacing: 1.35,
  printDensity: 10,
  copies: 1,
  showHeader: true,
  customHeaderText: '',
  showFooter: true,
  customFooterText: '',
  calibrationOffsetXmm: 0,
  calibrationOffsetYmm: 0,
};

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeWarrantyDiaryPrintSettings(
  raw?: Partial<WarrantyDiaryPrintSettings> | null
): WarrantyDiaryPrintSettings {
  const src = raw || {};
  const validPresets: WarrantyDiaryPrinterPreset[] = [
    'system_dialog',
    'epson_tm_u220',
    'thermal_58mm',
    'thermal_76mm',
    'thermal_80mm',
    'a4_printer',
    'zebra_gc420t',
  ];
  const validPaperSizes: WarrantyDiaryPaperSize[] = [
    '58mm',
    '76mm',
    '80mm',
    'A5',
    'A4',
    '52x25mm',
    'custom',
  ];
  const printerPreset = validPresets.includes(src.printerPreset as WarrantyDiaryPrinterPreset)
    ? (src.printerPreset as WarrantyDiaryPrinterPreset)
    : DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS.printerPreset;
  const paperSize = validPaperSizes.includes(src.paperSize as WarrantyDiaryPaperSize)
    ? (src.paperSize as WarrantyDiaryPaperSize)
    : DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS.paperSize;

  return {
    printerId: typeof src.printerId === 'string' && src.printerId.trim() ? src.printerId.trim() : 'system_dialog',
    printerPreset,
    paperSize,
    customWidthMm: clampNumber(src.customWidthMm ?? 210, 30, 420, 210),
    customHeightMm: clampNumber(src.customHeightMm ?? 297, 20, 600, 297),
    orientation: src.orientation === 'landscape' ? 'landscape' : 'portrait',
    marginTopMm: clampNumber(src.marginTopMm ?? 8, 0, 40, 8),
    marginRightMm: clampNumber(src.marginRightMm ?? 8, 0, 40, 8),
    marginBottomMm: clampNumber(src.marginBottomMm ?? 8, 0, 40, 8),
    marginLeftMm: clampNumber(src.marginLeftMm ?? 8, 0, 40, 8),
    fontFamily: src.fontFamily === 'mono' || src.fontFamily === 'serif' ? src.fontFamily : 'sans',
    fontSizePt: clampNumber(src.fontSizePt ?? 10, 6, 22, 10),
    scalePercent: clampNumber(src.scalePercent ?? 100, 50, 160, 100),
    textAlign: src.textAlign === 'center' || src.textAlign === 'right' ? src.textAlign : 'left',
    lineSpacing: clampNumber(src.lineSpacing ?? 1.35, 1.0, 2.2, 1.35),
    printDensity: clampNumber(src.printDensity ?? 10, 1, 15, 10),
    copies: Math.round(clampNumber(src.copies ?? 1, 1, 20, 1)),
    showHeader: src.showHeader !== false,
    customHeaderText: typeof src.customHeaderText === 'string' ? src.customHeaderText.slice(0, 200) : '',
    showFooter: src.showFooter !== false,
    customFooterText: typeof src.customFooterText === 'string' ? src.customFooterText.slice(0, 200) : '',
    calibrationOffsetXmm: clampNumber(src.calibrationOffsetXmm ?? 0, -15, 15, 0),
    calibrationOffsetYmm: clampNumber(src.calibrationOffsetYmm ?? 0, -15, 15, 0),
  };
}

export function applyWarrantyDiaryPrinterPreset(
  preset: WarrantyDiaryPrinterPreset,
  current: WarrantyDiaryPrintSettings
): WarrantyDiaryPrintSettings {
  switch (preset) {
    case 'epson_tm_u220':
    case 'thermal_76mm':
      return sanitizeWarrantyDiaryPrintSettings({
        ...current,
        printerPreset: preset,
        paperSize: '76mm',
        orientation: 'portrait',
        marginTopMm: 2,
        marginRightMm: 2,
        marginBottomMm: 3,
        marginLeftMm: 2,
        fontFamily: 'mono',
        fontSizePt: 9,
        scalePercent: 100,
        lineSpacing: 1.25,
        printDensity: 11,
      });
    case 'thermal_58mm':
      return sanitizeWarrantyDiaryPrintSettings({
        ...current,
        printerPreset: preset,
        paperSize: '58mm',
        orientation: 'portrait',
        marginTopMm: 2,
        marginRightMm: 1.5,
        marginBottomMm: 3,
        marginLeftMm: 1.5,
        fontFamily: 'mono',
        fontSizePt: 8,
        scalePercent: 100,
        lineSpacing: 1.2,
        printDensity: 11,
      });
    case 'thermal_80mm':
      return sanitizeWarrantyDiaryPrintSettings({
        ...current,
        printerPreset: preset,
        paperSize: '80mm',
        orientation: 'portrait',
        marginTopMm: 2,
        marginRightMm: 2,
        marginBottomMm: 3,
        marginLeftMm: 2,
        fontFamily: 'mono',
        fontSizePt: 9.5,
        scalePercent: 100,
        lineSpacing: 1.25,
        printDensity: 11,
      });
    case 'zebra_gc420t':
      return sanitizeWarrantyDiaryPrintSettings({
        ...current,
        printerPreset: preset,
        paperSize: '52x25mm',
        orientation: 'landscape',
        marginTopMm: 1,
        marginRightMm: 1,
        marginBottomMm: 1,
        marginLeftMm: 1,
        fontFamily: 'sans',
        fontSizePt: 7,
        scalePercent: 100,
        lineSpacing: 1.15,
        printDensity: 12,
      });
    case 'a4_printer':
    case 'system_dialog':
    default:
      return sanitizeWarrantyDiaryPrintSettings({
        ...current,
        printerPreset: preset,
        paperSize: 'A4',
        orientation: 'portrait',
        marginTopMm: 8,
        marginRightMm: 8,
        marginBottomMm: 8,
        marginLeftMm: 8,
        fontFamily: 'sans',
        fontSizePt: 9.5,
        scalePercent: 100,
        lineSpacing: 1.35,
        printDensity: 10,
      });
  }
}

export function loadWarrantyDiaryPrintSettings(branchId: string): WarrantyDiaryPrintSettings {
  if (typeof window === 'undefined' || !branchId) {
    return { ...DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${branchId}`);
    if (!raw) return { ...DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<WarrantyDiaryPrintSettings>;
    return sanitizeWarrantyDiaryPrintSettings(parsed);
  } catch {
    return { ...DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS };
  }
}

export function saveWarrantyDiaryPrintSettings(
  branchId: string,
  settings: WarrantyDiaryPrintSettings
): WarrantyDiaryPrintSettings {
  const clean = sanitizeWarrantyDiaryPrintSettings(settings);
  if (typeof window !== 'undefined' && branchId) {
    try {
      window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${branchId}`, JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors
    }
  }
  return clean;
}

export function resetWarrantyDiaryPrintSettings(branchId: string): WarrantyDiaryPrintSettings {
  if (typeof window !== 'undefined' && branchId) {
    try {
      window.localStorage.removeItem(`${STORAGE_KEY_PREFIX}${branchId}`);
    } catch {
      // Ignore
    }
  }
  return { ...DEFAULT_WARRANTY_DIARY_PRINT_SETTINGS };
}

export function getWarrantyDiaryPageMetrics(
  settings: WarrantyDiaryPrintSettings
): WarrantyDiaryPageMetrics {
  const s = sanitizeWarrantyDiaryPrintSettings(settings);
  const { paperSize, orientation, customWidthMm, customHeightMm, marginLeftMm, marginRightMm } = s;

  if (paperSize === '58mm') {
    const printableWidthMm = Math.max(46, 58 - marginLeftMm - marginRightMm);
    return {
      pageCss: 'size: 58mm auto; margin: 0;',
      widthMm: 58,
      heightMm: null,
      printableWidthMm,
      previewWidthPx: 260,
      isThermal: true,
      isLabel: false,
    };
  }
  if (paperSize === '76mm') {
    const printableWidthMm = Math.max(64, 76 - marginLeftMm - marginRightMm);
    return {
      pageCss: 'size: 76mm auto; margin: 0;',
      widthMm: 76,
      heightMm: null,
      printableWidthMm,
      previewWidthPx: 325,
      isThermal: true,
      isLabel: false,
    };
  }
  if (paperSize === '80mm') {
    const printableWidthMm = Math.max(68, 80 - marginLeftMm - marginRightMm);
    return {
      pageCss: 'size: 80mm auto; margin: 0;',
      widthMm: 80,
      heightMm: null,
      printableWidthMm,
      previewWidthPx: 345,
      isThermal: true,
      isLabel: false,
    };
  }
  if (paperSize === '52x25mm') {
    return {
      pageCss: 'size: 52mm 25mm; margin: 0;',
      widthMm: 52,
      heightMm: 25,
      printableWidthMm: Math.max(44, 52 - marginLeftMm - marginRightMm),
      previewWidthPx: 290,
      isThermal: false,
      isLabel: true,
    };
  }
  if (paperSize === 'A5') {
    const widthMm = orientation === 'landscape' ? 210 : 148;
    const heightMm = orientation === 'landscape' ? 148 : 210;
    return {
      pageCss: `size: A5 ${orientation}; margin: ${s.marginTopMm}mm ${s.marginRightMm}mm ${s.marginBottomMm}mm ${s.marginLeftMm}mm;`,
      widthMm,
      heightMm,
      printableWidthMm: Math.max(100, widthMm - marginLeftMm - marginRightMm),
      previewWidthPx: orientation === 'landscape' ? 760 : 560,
      isThermal: false,
      isLabel: false,
    };
  }
  if (paperSize === 'custom') {
    const w = orientation === 'landscape' ? Math.max(customWidthMm, customHeightMm) : customWidthMm;
    const h = orientation === 'landscape' ? Math.min(customWidthMm, customHeightMm) : customHeightMm;
    const isThermal = w <= 90;
    const isLabel = w <= 70 && h <= 50;
    return {
      pageCss: isThermal
        ? `size: ${w}mm auto; margin: 0;`
        : `size: ${w}mm ${h}mm; margin: ${s.marginTopMm}mm ${s.marginRightMm}mm ${s.marginBottomMm}mm ${s.marginLeftMm}mm;`,
      widthMm: w,
      heightMm: isThermal ? null : h,
      printableWidthMm: Math.max(40, w - marginLeftMm - marginRightMm),
      previewWidthPx: Math.min(860, Math.max(260, Math.round(w * 3.6))),
      isThermal,
      isLabel,
    };
  }

  // Default A4
  const widthMm = orientation === 'landscape' ? 297 : 210;
  const heightMm = orientation === 'landscape' ? 210 : 297;
  return {
    pageCss: `size: A4 ${orientation}; margin: ${s.marginTopMm}mm ${s.marginRightMm}mm ${s.marginBottomMm}mm ${s.marginLeftMm}mm;`,
    widthMm,
    heightMm,
    printableWidthMm: Math.max(150, widthMm - marginLeftMm - marginRightMm),
    previewWidthPx: orientation === 'landscape' ? 880 : 720,
    isThermal: false,
    isLabel: false,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getFontFamilyCss(family: WarrantyDiaryPrintSettings['fontFamily']): string {
  if (family === 'serif') return "Georgia, 'Times New Roman', Times, serif";
  if (family === 'mono') return "'Courier New', 'Lucida Console', monospace";
  return getPrintFontStack();
}

function getDensityFontWeight(density: number): number {
  if (density >= 13) return 700;
  if (density >= 11) return 600;
  if (density <= 5) return 400;
  return 500;
}

export function getEntryItemsForPrint(entry: WarrantyDiaryEntry): WarrantyDiaryProductItem[] {
  if (Array.isArray(entry.items) && entry.items.length > 0) {
    return entry.items;
  }
  const qty = Math.max(1, Number(entry.quantity) || 1);
  const totalCost = Number(entry.totalCost ?? entry.totalAmount) || 0;
  const purchaseCost = qty > 0 && totalCost > 0 ? Number((totalCost / qty).toFixed(2)) : 0;
  return [
    {
      id: `${entry.id}_item_1`,
      itemCode: '',
      productName: entry.productName || '-',
      companyName: '',
      quantity: qty,
      purchaseCost,
      totalCost,
      amount: totalCost,
      supplierName: entry.supplierName || '',
      status: entry.status || 'SENDING_PRODUCT',
      barcode: entry.barcode || '',
      originalProductName: entry.originalProductName || undefined,
      replacementProductName: entry.replacementProductName || undefined,
    },
  ];
}

function formatPrintAmount(value?: number): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '0.00';
  return num.toFixed(2);
}

function formatItemDescriptionForPrint(item: WarrantyDiaryProductItem): string {
  const baseDesc = (item.description || '').trim();
  const ram = (item.ramGb || '').trim();
  const storage = (item.storageGb || '').trim();
  const missingSpecs: string[] = [];
  if (ram && !baseDesc.toLowerCase().includes(ram.toLowerCase())) {
    missingSpecs.push(ram);
  }
  if (storage && !baseDesc.toLowerCase().includes(storage.toLowerCase())) {
    missingSpecs.push(storage);
  }
  if (missingSpecs.length === 0) return baseDesc;
  const specPrefix = missingSpecs.join(' / ');
  return baseDesc ? `${specPrefix} — ${baseDesc}` : specPrefix;
}

export function getItemPurchaseCostForPrint(item: WarrantyDiaryProductItem): number {
  const pc = Number(item.purchaseCost);
  if (Number.isFinite(pc) && pc >= 0 && item.purchaseCost !== undefined) {
    return Number(pc.toFixed(2));
  }
  const qty = Math.max(1, Number(item.quantity) || 1);
  const tc = Number(item.totalCost ?? item.amount);
  if (Number.isFinite(tc) && tc > 0) {
    return Number((tc / qty).toFixed(2));
  }
  return 0;
}

export function getItemTotalCostForPrint(item: WarrantyDiaryProductItem): number {
  const qty = Math.max(1, Number(item.quantity) || 1);
  if (item.totalCost !== undefined && Number.isFinite(Number(item.totalCost))) {
    return Number(Math.max(0, Number(item.totalCost)).toFixed(2));
  }
  if (item.purchaseCost !== undefined && Number.isFinite(Number(item.purchaseCost))) {
    return Number((Math.max(0, Number(item.purchaseCost)) * qty).toFixed(2));
  }
  const amt = Number(item.amount);
  return Number.isFinite(amt) && amt > 0 ? Number(amt.toFixed(2)) : 0;
}

export function getEntryTotalCostForPrint(entry: WarrantyDiaryEntry): number {
  const items = getEntryItemsForPrint(entry);
  const sum = items.reduce((acc, it) => acc + getItemTotalCostForPrint(it), 0);
  if (sum > 0) return Number(sum.toFixed(2));
  const fallback = Number(entry.totalCost ?? entry.totalAmount) || 0;
  return Number(Math.max(0, fallback).toFixed(2));
}

function getShopMonogram(name: string): string {
  const words = (name || 'ERP').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase();
  }
  return (words[0] || 'ER').slice(0, 2).toUpperCase();
}

function resolveBranding(payload: WarrantyDiaryPrintPayload, labels: WarrantyDiaryPrintLabels) {
  const shopNameEn = (payload.shopNameEn || payload.branchName || labels.appName || 'Billing App').trim();
  const shopNameAr = (payload.shopNameAr || '').trim();
  const branchTitle = (payload.branchTitle || payload.branchName || '').trim();
  const showBranchLine =
    Boolean(branchTitle) && branchTitle.toLowerCase() !== shopNameEn.toLowerCase();
  const logoUrl = (payload.shopLogoUrl || '').trim();
  const address = (payload.branchAddress || '').trim();
  const addressAr = (payload.branchAddressAr || '').trim();
  const phone = (payload.branchPhone || '').trim();
  const crNumber = (payload.branchCrNumber || '').trim();
  const vatNumber = (payload.branchVatNumber || '').trim();
  const footerTermsEn = (payload.footerTermsEn || '').trim();
  const footerNote = (payload.footerNote || '').trim();

  return {
    shopNameEn,
    shopNameAr,
    branchTitle,
    showBranchLine,
    logoUrl,
    monogram: getShopMonogram(shopNameEn),
    address,
    addressAr,
    phone,
    crNumber,
    vatNumber,
    footerTermsEn,
    footerNote,
  };
}

function buildThermalReceiptHtml(
  payload: WarrantyDiaryPrintPayload,
  settings: WarrantyDiaryPrintSettings,
  metrics: WarrantyDiaryPageMetrics,
  dir: 'ltr' | 'rtl',
  labels: WarrantyDiaryPrintLabels
): string {
  const entries = payload.entries.filter((e) => e.branchId === payload.branchId);
  const branding = resolveBranding(payload, labels);
  const totalQty = entries.reduce((sum, e) => sum + (Number(e.quantity) || 0), 0);
  const grandTotalCost = entries.reduce((sum, e) => sum + getEntryTotalCostForPrint(e), 0);
  const purchaseCostLabel = labels.purchaseCost || labels.amount || 'Purchase Cost';
  const totalCostLabel = labels.totalCost || labels.totalAmount || 'Total Cost';
  const receiptClass =
    settings.paperSize === '58mm'
      ? 'print-receipt-58mm'
      : settings.paperSize === '80mm'
      ? 'print-receipt-80mm'
      : 'print-receipt-76mm';

  const entriesHtml = entries
    .map((entry, idx) => {
      const items = getEntryItemsForPrint(entry);
      const entryNum = entry.entryNumber || entry.id.slice(0, 10);
      const typeLabel = labels.entryTypeLabels[entry.entryType] || entry.entryType;
      const statusLabel = labels.statusLabels[entry.status] || entry.status;
      const distinctSuppliers = Array.from(
        new Set(
          items
            .map((it) => (it.supplierName || entry.supplierName || '').trim())
            .filter(Boolean)
        )
      );
      const supplierText =
        distinctSuppliers.length > 0
          ? distinctSuppliers.join(', ')
          : (entry.supplierName || '').trim() || '-';
      const contactLine = [entry.contactName, entry.contactMobile].filter(Boolean).join(' / ');

      const itemsHtml = items
        .map((it, itemIdx) => {
          const itemStatus = it.status || entry.status;
          const itemStatusLabel = labels.statusLabels[itemStatus] || itemStatus;
          const unitCost = getItemPurchaseCostForPrint(it);
          const rowTotal = getItemTotalCostForPrint(it);
          const codeTag = it.itemCode ? `[${escapeHtml(it.itemCode)}] ` : '';
          const companyTag = it.companyName ? ` (${escapeHtml(it.companyName)})` : '';
          const costMeta =
            unitCost > 0 || rowTotal > 0
              ? `<div class="wd-t-sub">${escapeHtml(purchaseCostLabel)}: ${formatPrintAmount(unitCost)} × ${escapeHtml(it.quantity)} = <strong>${formatPrintAmount(rowTotal)}</strong></div>`
              : '';
          const bcLine = it.barcode ? `<div class="wd-t-sub">${escapeHtml(labels.barcode)}: ${escapeHtml(it.barcode)}</div>` : '';
          const itemSupplier = (it.supplierName || entry.supplierName || '').trim();
          const supStatusLine = `<div class="wd-t-sub">${itemSupplier ? `${escapeHtml(labels.supplier)}: ${escapeHtml(itemSupplier)} | ` : ''}${escapeHtml(labels.status)}: <strong>${escapeHtml(itemStatusLabel)}</strong></div>`;
          const formattedDesc = formatItemDescriptionForPrint(it);
          const descLine = formattedDesc ? `<div class="wd-t-sub">${escapeHtml(formattedDesc)}</div>` : '';
          return `
            <div class="wd-t-item">
              <div class="wd-t-item-row">
                <span class="wd-t-item-name">${itemIdx + 1}. ${codeTag}${escapeHtml(it.productName)}${companyTag}</span>
                <span class="wd-t-item-qty">x${escapeHtml(it.quantity)}</span>
              </div>
              ${descLine}
              ${costMeta}
              ${bcLine}
              ${supStatusLine}
            </div>`;
        })
        .join('');

      const changePairHtml =
        entry.entryType === 'change_receipt_product' && (entry.originalProductName || entry.replacementProductName)
          ? `<div class="wd-t-kv"><span>${escapeHtml(labels.originalProduct)}:</span> <strong>${escapeHtml(entry.originalProductName || '-')}</strong></div>
             <div class="wd-t-kv"><span>${escapeHtml(labels.replacementProduct)}:</span> <strong>${escapeHtml(entry.replacementProductName || '-')}</strong></div>`
          : '';

      const entryCost = getEntryTotalCostForPrint(entry);

      return `
        <section class="wd-t-entry">
          <div class="wd-t-entry-head">
            <strong>#${idx + 1} ${escapeHtml(entryNum)}</strong>
            <span>${escapeHtml(entry.entryDate)}</span>
          </div>
          <div class="wd-t-status-pill">${escapeHtml(statusLabel)}</div>
          <div class="wd-t-kv"><span>${escapeHtml(labels.entryType)}:</span> <strong>${escapeHtml(typeLabel)}</strong></div>
          <div class="wd-t-kv"><span>${escapeHtml(labels.supplier)}:</span> <strong>${escapeHtml(supplierText)}</strong></div>
          ${contactLine ? `<div class="wd-t-kv"><span>${escapeHtml(labels.contact)}:</span> <strong>${escapeHtml(contactLine)}</strong></div>` : ''}
          <div class="wd-t-kv"><span>${escapeHtml(labels.carriedBy)}:</span> <strong>${escapeHtml(entry.carriedBy || '-')}</strong></div>
          ${entry.billNumber ? `<div class="wd-t-kv"><span>${escapeHtml(labels.billNumber)}:</span> <strong>${escapeHtml(entry.billNumber)}</strong></div>` : ''}
          ${entryCost > 0 ? `<div class="wd-t-kv"><span>${escapeHtml(totalCostLabel)}:</span> <strong>${formatPrintAmount(entryCost)}</strong></div>` : ''}
          ${changePairHtml}
          <div class="wd-t-items-box">
            <div class="wd-t-items-title">${escapeHtml(labels.products)} (${escapeHtml(labels.quantity)}: ${escapeHtml(entry.quantity)})</div>
            ${itemsHtml}
          </div>
          ${entry.notes ? `<div class="wd-t-notes"><span>${escapeHtml(labels.notes)}:</span> ${escapeHtml(entry.notes)}</div>` : ''}
        </section>`;
    })
    .join('<div class="wd-t-sep"></div>');

  // Exact Existing ERP Thermal Sales Invoice Header
  const logoHtml = branding.logoUrl
    ? `<div class="wd-t-logo-wrap"><img src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.shopNameEn)}" class="wd-t-logo" /></div>`
    : '';

  const headerHtml = settings.showHeader
    ? `<header class="wd-t-header">
        ${logoHtml}
        <div class="wd-t-brand">${escapeHtml(branding.shopNameEn.toUpperCase())}</div>
        ${branding.shopNameAr ? `<div class="wd-t-brand-ar" dir="rtl">${escapeHtml(branding.shopNameAr)}</div>` : ''}
        ${branding.showBranchLine ? `<div class="wd-t-branch">${escapeHtml(branding.branchTitle)}</div>` : ''}
        ${branding.address ? `<div class="wd-t-meta">${escapeHtml(branding.address)}</div>` : ''}
        ${branding.addressAr ? `<div class="wd-t-meta" dir="rtl">${escapeHtml(branding.addressAr)}</div>` : ''}
        ${branding.phone ? `<div class="wd-t-meta">Mob No: ${escapeHtml(branding.phone)}</div>` : ''}
        ${branding.crNumber ? `<div class="wd-t-meta">CR: ${escapeHtml(branding.crNumber)}${branding.vatNumber ? ` | VAT: ${escapeHtml(branding.vatNumber)}` : ''}</div>` : ''}
        <div class="wd-t-sep-strong"></div>
        <div class="wd-t-doc-title">${escapeHtml(payload.reportTitle || labels.diaryTitle)}</div>
        ${settings.customHeaderText ? `<div class="wd-t-custom">${escapeHtml(settings.customHeaderText)}</div>` : ''}
      </header>`
    : '';

  const footerHtml = settings.showFooter
    ? `<footer class="wd-t-footer">
        <div class="wd-t-summary">
          <span>${escapeHtml(labels.totalRecords)}: <strong>${entries.length}</strong></span>
          <span>${escapeHtml(labels.totalQty)}: <strong>${totalQty}</strong></span>
        </div>
        ${grandTotalCost > 0 ? `<div class="wd-t-summary-total">${escapeHtml(totalCostLabel)}: <strong>${formatPrintAmount(grandTotalCost)}</strong></div>` : ''}
        ${payload.printedAtLabel ? `<div class="wd-t-meta">${escapeHtml(labels.printedAt)}: ${escapeHtml(payload.printedAtLabel)}</div>` : ''}
        ${settings.customFooterText ? `<div class="wd-t-custom">${escapeHtml(settings.customFooterText)}</div>` : ''}
        <div class="wd-t-footnote">${escapeHtml(labels.nonInventoryFootnote)}</div>
        <div class="wd-t-thanks" dir="rtl">شكراً لزيارتكم</div>
        <div class="wd-t-powered">Power by Billing App • Create by Jahangir</div>
      </footer>`
    : '';

  return `
    <div class="wd-print-root wd-thermal-root ${receiptClass}" dir="${dir}" data-paper="${escapeHtml(settings.paperSize)}" data-width-mm="${metrics.widthMm}">
      ${headerHtml}
      <div class="wd-t-sep-strong"></div>
      ${entriesHtml}
      <div class="wd-t-sep-strong"></div>
      ${footerHtml}
    </div>`;
}

function buildZebraLabelHtml(
  payload: WarrantyDiaryPrintPayload,
  _settings: WarrantyDiaryPrintSettings,
  dir: 'ltr' | 'rtl',
  labels: WarrantyDiaryPrintLabels
): string {
  const entries = payload.entries.filter((e) => e.branchId === payload.branchId);
  const branding = resolveBranding(payload, labels);
  const totalCostLabel = labels.totalCost || labels.totalAmount || 'Cost';

  const cards = entries
    .map((entry) => {
      const items = getEntryItemsForPrint(entry);
      const entryNum = entry.entryNumber || entry.id.slice(0, 10);
      const statusLabel = labels.statusLabels[entry.status] || entry.status;
      const productSummary = items
        .map((it) => {
          const specs = [it.ramGb, it.storageGb].filter(Boolean).join(' / ');
          return `${it.productName}${specs ? ` [${specs}]` : ''} (x${it.quantity})`;
        })
        .join(', ');
      const distinctSuppliers = Array.from(
        new Set(
          items
            .map((it) => (it.supplierName || entry.supplierName || '').trim())
            .filter(Boolean)
        )
      );
      const supplierLabelText =
        distinctSuppliers.length > 0 ? distinctSuppliers.join(', ') : entry.supplierName || '-';
      const firstBarcode = items.find((it) => it.barcode)?.barcode || entry.barcode || '';
      const contactShort = [entry.contactName, entry.contactMobile].filter(Boolean).join(' ');
      const entryCost = getEntryTotalCostForPrint(entry);

      return `
        <div class="wd-label-card" dir="${dir}">
          <div class="wd-label-top">
            <strong>${escapeHtml(branding.shopNameEn)}${branding.showBranchLine ? ` • ${escapeHtml(branding.branchTitle)}` : ''}</strong>
            <span>${escapeHtml(entry.entryDate)}</span>
          </div>
          <div class="wd-label-row">
            <strong>${escapeHtml(entryNum)}</strong>
            <span>${escapeHtml(statusLabel)}</span>
          </div>
          <div class="wd-label-product">${escapeHtml(productSummary)}</div>
          <div class="wd-label-meta">
            ${escapeHtml(labels.supplier)}: ${escapeHtml(supplierLabelText)} | ${escapeHtml(labels.carriedBy)}: ${escapeHtml(entry.carriedBy || '-')}
          </div>
          <div class="wd-label-meta">
            ${entry.billNumber ? `${escapeHtml(labels.billNumber)}: ${escapeHtml(entry.billNumber)} ` : ''}
            ${entryCost > 0 ? `| ${escapeHtml(totalCostLabel)}: ${formatPrintAmount(entryCost)} ` : ''}
            ${firstBarcode ? `| ${escapeHtml(labels.barcode)}: ${escapeHtml(firstBarcode)} ` : ''}
            ${contactShort ? `| ${escapeHtml(contactShort)}` : ''}
          </div>
          ${entry.notes ? `<div class="wd-label-note">${escapeHtml(entry.notes)}</div>` : ''}
        </div>`;
    })
    .join('');

  return `<div class="wd-print-root wd-label-sheet" dir="${dir}" data-paper="52x25mm">${cards}</div>`;
}

function buildSalesInvoiceMastheadHtml(
  payload: WarrantyDiaryPrintPayload,
  settings: WarrantyDiaryPrintSettings,
  labels: WarrantyDiaryPrintLabels,
  entriesCount: number,
  totalQty: number,
  grandTotalCost: number
): string {
  if (!settings.showHeader) return '';
  const branding = resolveBranding(payload, labels);
  const totalCostLabel = labels.totalCost || labels.totalAmount || 'Total Cost';

  const logoBlock = branding.logoUrl
    ? `<img src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.shopNameEn)}" class="wd-inv-logo-img" />`
    : `<div class="wd-inv-logo-monogram">${escapeHtml(branding.monogram)}</div>`;

  const metaParts: string[] = [];
  if (branding.branchTitle) metaParts.push(`${labels.branch}: ${branding.branchTitle}`);
  if (branding.address) metaParts.push(branding.address);
  if (branding.phone) metaParts.push(`Tel: ${branding.phone}`);
  if (branding.crNumber) metaParts.push(`CR: ${branding.crNumber}`);
  if (branding.vatNumber) metaParts.push(`VAT: ${branding.vatNumber}`);

  return `
    <header class="wd-inv-masthead">
      <div class="wd-inv-mast-row">
        <div class="wd-inv-logo-box">${logoBlock}</div>
        <div class="wd-inv-shop-block">
          <div class="wd-inv-shop-en">${escapeHtml(branding.shopNameEn.toUpperCase())}</div>
          ${branding.shopNameAr ? `<div class="wd-inv-shop-ar" dir="rtl">${escapeHtml(branding.shopNameAr)}</div>` : ''}
          ${metaParts.length > 0 ? `<div class="wd-inv-shop-meta">${escapeHtml(metaParts.join('  •  '))}</div>` : ''}
          ${branding.addressAr ? `<div class="wd-inv-shop-meta" dir="rtl" style="text-align: left;">${escapeHtml(branding.addressAr)}</div>` : ''}
        </div>
        <div class="wd-inv-doc-badge">
          <div class="wd-inv-doc-title">${escapeHtml(payload.reportTitle || labels.diaryTitle)}</div>
          ${payload.printedAtLabel ? `<div class="wd-inv-doc-meta">${escapeHtml(labels.printedAt)}: ${escapeHtml(payload.printedAtLabel)}</div>` : ''}
          <div class="wd-inv-doc-meta">
            <strong>${escapeHtml(labels.totalRecords)}:</strong> ${entriesCount}
            &nbsp;|&nbsp;
            <strong>${escapeHtml(labels.totalQty)}:</strong> ${totalQty}
            ${grandTotalCost > 0 ? `&nbsp;|&nbsp;<strong>${escapeHtml(totalCostLabel)}:</strong> ${formatPrintAmount(grandTotalCost)}` : ''}
          </div>
          ${settings.customHeaderText ? `<div class="wd-inv-doc-custom">${escapeHtml(settings.customHeaderText)}</div>` : ''}
        </div>
      </div>
    </header>`;
}

function buildSalesInvoiceFooterHtml(
  payload: WarrantyDiaryPrintPayload,
  settings: WarrantyDiaryPrintSettings,
  labels: WarrantyDiaryPrintLabels,
  entriesCount: number
): string {
  if (!settings.showFooter) return '';
  const branding = resolveBranding(payload, labels);
  const termsLine = settings.customFooterText || branding.footerNote || branding.footerTermsEn || '';

  return `
    <footer class="wd-inv-footer">
      <div class="wd-inv-sig-row">
        <div class="wd-inv-sig-col">
          <div class="wd-inv-sig-line"></div>
          <div class="wd-inv-sig-label">Received By / Carried By</div>
        </div>
        <div class="wd-inv-sig-col">
          <div class="wd-inv-sig-line"></div>
          <div class="wd-inv-sig-label">Authorized Signature (${escapeHtml(branding.branchTitle || branding.shopNameEn)})</div>
        </div>
      </div>
      ${termsLine ? `<div class="wd-inv-terms">${escapeHtml(termsLine)}</div>` : ''}
      <div class="wd-inv-footnote">${escapeHtml(labels.nonInventoryFootnote)}</div>
      <div class="wd-inv-powered">
        <span>${escapeHtml(branding.shopNameEn)} — ${escapeHtml(branding.branchTitle || payload.branchName)} (${entriesCount} ${escapeHtml(labels.totalRecords)})</span>
        <span><strong>Power by Billing App</strong> • Create by Jahangir</span>
      </div>
    </footer>`;
}

function buildSheetReportHtml(
  payload: WarrantyDiaryPrintPayload,
  settings: WarrantyDiaryPrintSettings,
  dir: 'ltr' | 'rtl',
  labels: WarrantyDiaryPrintLabels
): string {
  const entries = payload.entries.filter((e) => e.branchId === payload.branchId);
  const totalQty = entries.reduce((sum, e) => sum + (Number(e.quantity) || 0), 0);
  const grandTotalCost = entries.reduce((sum, e) => sum + getEntryTotalCostForPrint(e), 0);
  const itemCodeLabel = labels.itemCode || 'Item Code';
  const companyLabel = labels.companyName || 'Company';
  const purchaseCostLabel = labels.purchaseCost || labels.amount || 'Purchase Cost';
  const totalCostLabel = labels.totalCost || labels.totalAmount || 'Total Cost';

  const headerHtml = buildSalesInvoiceMastheadHtml(
    payload,
    settings,
    labels,
    entries.length,
    totalQty,
    grandTotalCost
  );
  const footerHtml = buildSalesInvoiceFooterHtml(payload, settings, labels, entries.length);

  // Single-entry Sales-Invoice-style document layout with dedicated complete product info table
  if (entries.length === 1) {
    const entry = entries[0];
    const items = getEntryItemsForPrint(entry);
    const entryNum = entry.entryNumber || entry.id.slice(0, 10);
    const typeLabel = labels.entryTypeLabels[entry.entryType] || entry.entryType;
    const statusLabel = labels.statusLabels[entry.status] || entry.status;
    const entryTotalCost = getEntryTotalCostForPrint(entry);
    const entrySuppliers = Array.from(
      new Set(
        items
          .map((it) => (it.supplierName || entry.supplierName || '').trim())
          .filter(Boolean)
      )
    );
    const headerSupplierDisplay =
      entrySuppliers.length > 0 ? entrySuppliers.join(', ') : entry.supplierName || '-';

    const itemRowsHtml = items
      .map((it, idx) => {
        const unitCost = getItemPurchaseCostForPrint(it);
        const rowTotal = getItemTotalCostForPrint(it);
        const itemStatus = it.status || entry.status;
        const itemStatusLabel = labels.statusLabels[itemStatus] || itemStatus;
        const rowSupplier = (it.supplierName || entry.supplierName || '').trim();
        const formattedDesc = formatItemDescriptionForPrint(it);
        return `
          <tr>
            <td class="wd-col-num">${idx + 1}</td>
            <td class="wd-col-code">${escapeHtml(it.itemCode || '-')}</td>
            <td class="wd-col-bc">${escapeHtml(it.barcode || '-')}</td>
            <td class="wd-col-desc">
              <div class="wd-strong">${escapeHtml(it.productName)}</div>
              ${formattedDesc ? `<div class="wd-s-muted">${escapeHtml(formattedDesc)}</div>` : ''}
              ${rowSupplier ? `<div class="wd-s-muted"><strong>${escapeHtml(labels.supplier)}:</strong> ${escapeHtml(rowSupplier)}</div>` : ''}
            </td>
            <td class="wd-col-comp">${escapeHtml(it.companyName || '-')}</td>
            <td class="wd-col-qty">${escapeHtml(it.quantity)}</td>
            <td class="wd-col-money">${formatPrintAmount(unitCost)}</td>
            <td class="wd-col-money wd-strong">${formatPrintAmount(rowTotal)}</td>
            <td class="wd-col-st"><span class="wd-status-badge">${escapeHtml(itemStatusLabel)}</span></td>
          </tr>`;
      })
      .join('');

    const changeMetaHtml =
      entry.entryType === 'change_receipt_product' && (entry.originalProductName || entry.replacementProductName)
        ? `<div class="wd-inv-note-bar">
            <strong>${escapeHtml(labels.originalProduct)}:</strong> ${escapeHtml(entry.originalProductName || '-')}
            &nbsp;→&nbsp;
            <strong>${escapeHtml(labels.replacementProduct)}:</strong> ${escapeHtml(entry.replacementProductName || '-')}
          </div>`
        : '';

    return `
      <div class="wd-print-root wd-sheet-root" dir="${dir}" data-paper="${escapeHtml(settings.paperSize)}">
        ${headerHtml}
        <section class="wd-inv-meta-grid">
          <div class="wd-inv-meta-box">
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.entryNumber)}:</span> <strong>${escapeHtml(entryNum)}</strong></div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.billNumber)}:</span> <strong>${escapeHtml(entry.billNumber || entryNum)}</strong></div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.date)}:</span> <strong>${escapeHtml(entry.entryDate)}</strong></div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.entryType)}:</span> <strong>${escapeHtml(typeLabel)}</strong></div>
          </div>
          <div class="wd-inv-meta-box">
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.supplier)}:</span> <strong>${escapeHtml(headerSupplierDisplay)}</strong></div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.contact)}:</span> <strong>${escapeHtml(entry.contactName || '-')}</strong>${entry.contactMobile ? ` (${escapeHtml(entry.contactMobile)})` : ''}</div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.carriedBy)}:</span> <strong>${escapeHtml(entry.carriedBy || '-')}</strong></div>
            <div><span class="wd-inv-meta-k">${escapeHtml(labels.status)}:</span> <span class="wd-status-badge">${escapeHtml(statusLabel)}</span></div>
          </div>
        </section>
        ${changeMetaHtml}
        <table class="wd-s-table wd-s-invoice-table">
          <thead>
            <tr>
              <th class="wd-col-num">#</th>
              <th class="wd-col-code">${escapeHtml(itemCodeLabel)}</th>
              <th class="wd-col-bc">${escapeHtml(labels.barcode)}</th>
              <th class="wd-col-desc">${escapeHtml(labels.products)} / ${escapeHtml(labels.description || 'Description')}</th>
              <th class="wd-col-comp">${escapeHtml(companyLabel)}</th>
              <th class="wd-col-qty">${escapeHtml(labels.quantity)}</th>
              <th class="wd-col-money">${escapeHtml(purchaseCostLabel)}</th>
              <th class="wd-col-money">${escapeHtml(totalCostLabel)}</th>
              <th class="wd-col-st">${escapeHtml(labels.status)}</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml}
          </tbody>
          <tfoot>
            <tr class="wd-inv-total-row">
              <td colspan="5" class="wd-inv-total-label">${escapeHtml(totalCostLabel)} (${items.length} ${escapeHtml(labels.products)})</td>
              <td class="wd-col-qty">${escapeHtml(entry.quantity)}</td>
              <td class="wd-col-money">—</td>
              <td class="wd-col-money">${formatPrintAmount(entryTotalCost)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        ${entry.notes ? `<div class="wd-inv-note-bar"><strong>${escapeHtml(labels.notes)}:</strong> ${escapeHtml(entry.notes)}</div>` : ''}
        ${footerHtml}
      </div>`;
  }

  // Multi-entry (2 / Selected / Complete 15+ Batch Report) A4 / A5 Layout with exact ERP Sales Invoice Masthead & Maroon Table
  const rowsHtml = entries
    .map((entry, idx) => {
      const items = getEntryItemsForPrint(entry);
      const entryNum = entry.entryNumber || entry.id.slice(0, 10);
      const typeLabel = labels.entryTypeLabels[entry.entryType] || entry.entryType;
      const statusLabel = labels.statusLabels[entry.status] || entry.status;
      const entryCost = getEntryTotalCostForPrint(entry);
      const distinctSuppliers = Array.from(
        new Set(
          items
            .map((it) => (it.supplierName || entry.supplierName || '').trim())
            .filter(Boolean)
        )
      );
      const rowSupplierDisplay =
        distinctSuppliers.length > 0 ? distinctSuppliers.join(', ') : entry.supplierName || '-';

      const itemsListHtml = items
        .map((it) => {
          const code = it.itemCode ? `<span class="wd-s-muted">[${escapeHtml(it.itemCode)}]</span> ` : '';
          const comp = it.companyName ? ` <span class="wd-s-muted">(${escapeHtml(it.companyName)})</span>` : '';
          const bc = it.barcode ? ` <span class="wd-s-muted">BC:${escapeHtml(it.barcode)}</span>` : '';
          const unitCost = getItemPurchaseCostForPrint(it);
          const rowTotal = getItemTotalCostForPrint(it);
          const costTag =
            unitCost > 0 || rowTotal > 0
              ? ` • ${escapeHtml(purchaseCostLabel)}: ${formatPrintAmount(unitCost)} | <strong>${formatPrintAmount(rowTotal)}</strong>`
              : '';
          const itemSt = it.status || entry.status;
          const itemStLabel = labels.statusLabels[itemSt] || itemSt;
          const itemSupName = (it.supplierName || entry.supplierName || '').trim();
          const itemSup = itemSupName
            ? ` • ${escapeHtml(labels.supplier)}: ${escapeHtml(itemSupName)}`
            : '';
          const formattedDesc = formatItemDescriptionForPrint(it);
          const desc = formattedDesc ? `<div class="wd-s-muted">${escapeHtml(formattedDesc)}</div>` : '';
          return `<div class="wd-s-prod-line">• ${code}<strong>${escapeHtml(it.productName)}</strong>${comp} (x${escapeHtml(it.quantity)}${costTag})${bc}${itemSup} — <span class="wd-s-muted">[${escapeHtml(itemStLabel)}]</span>${desc}</div>`;
        })
        .join('');

      const changeMetaHtml =
        entry.entryType === 'change_receipt_product' && (entry.originalProductName || entry.replacementProductName)
          ? `<div class="wd-s-muted">${escapeHtml(labels.originalProduct)}: ${escapeHtml(entry.originalProductName || '-')} → ${escapeHtml(labels.replacementProduct)}: ${escapeHtml(entry.replacementProductName || '-')}</div>`
          : '';

      const contactHtml =
        entry.contactName || entry.contactMobile
          ? `<div>${escapeHtml(entry.contactName || '-')}</div><div class="wd-s-muted">${escapeHtml(entry.contactMobile || '')}</div>`
          : '<span class="wd-s-muted">-</span>';

      return `
        <tr>
          <td class="wd-col-num">${idx + 1}</td>
          <td class="wd-col-id">
            <div class="wd-strong">${escapeHtml(entryNum)}</div>
            <div class="wd-s-muted">${escapeHtml(entry.entryDate)}</div>
            <div class="wd-s-type">${escapeHtml(typeLabel)}</div>
          </td>
          <td class="wd-col-supplier">
            <div class="wd-strong">${escapeHtml(rowSupplierDisplay)}</div>
            ${entry.billNumber ? `<div class="wd-s-muted">${escapeHtml(labels.billNumber)}: ${escapeHtml(entry.billNumber)}</div>` : ''}
          </td>
          <td class="wd-col-products">
            ${changeMetaHtml}
            ${itemsListHtml}
          </td>
          <td class="wd-col-qty">
            <div>${escapeHtml(entry.quantity)}</div>
            ${entryCost > 0 ? `<div class="wd-s-cost">${formatPrintAmount(entryCost)}</div>` : ''}
          </td>
          <td class="wd-col-contact">
            ${contactHtml}
            <div class="wd-s-carried">${escapeHtml(labels.carriedBy)}: <strong>${escapeHtml(entry.carriedBy || '-')}</strong></div>
          </td>
          <td class="wd-col-status">
            <span class="wd-status-badge wd-st-${escapeHtml(entry.status.toLowerCase())}">${escapeHtml(statusLabel)}</span>
            ${entry.notes ? `<div class="wd-s-note">${escapeHtml(entry.notes)}</div>` : ''}
          </td>
        </tr>`;
    })
    .join('');

  return `
    <div class="wd-print-root wd-sheet-root" dir="${dir}" data-paper="${escapeHtml(settings.paperSize)}">
      ${headerHtml}
      <table class="wd-s-table">
        <thead>
          <tr>
            <th class="wd-col-num">#</th>
            <th class="wd-col-id">${escapeHtml(labels.entryNumber)} / ${escapeHtml(labels.date)}</th>
            <th class="wd-col-supplier">${escapeHtml(labels.supplier)} / ${escapeHtml(labels.billNumber)}</th>
            <th class="wd-col-products">${escapeHtml(labels.products)} &amp; ${escapeHtml(labels.barcode)}</th>
            <th class="wd-col-qty">${escapeHtml(labels.quantity)} / ${escapeHtml(totalCostLabel)}</th>
            <th class="wd-col-contact">${escapeHtml(labels.contact)} / ${escapeHtml(labels.carriedBy)}</th>
            <th class="wd-col-status">${escapeHtml(labels.status)} / ${escapeHtml(labels.notes)}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr class="wd-inv-total-row">
            <td colspan="4" class="wd-inv-total-label">${escapeHtml(labels.totalRecords)}: ${entries.length}</td>
            <td class="wd-col-qty">
              <div>${totalQty}</div>
              ${grandTotalCost > 0 ? `<div class="wd-s-cost">${formatPrintAmount(grandTotalCost)}</div>` : ''}
            </td>
            <td colspan="2"></td>
          </tr>
        </tfoot>
      </table>
      ${footerHtml}
    </div>`;
}

export function buildWarrantyDiaryPrintDocument(
  payload: WarrantyDiaryPrintPayload,
  rawSettings: WarrantyDiaryPrintSettings,
  dir: 'ltr' | 'rtl',
  labels: WarrantyDiaryPrintLabels
): BuiltWarrantyDiaryPrintDocument {
  const settings = sanitizeWarrantyDiaryPrintSettings(rawSettings);
  const metrics = getWarrantyDiaryPageMetrics(settings);
  const fontFamilyCss = getFontFamilyCss(settings.fontFamily);
  const weight = getDensityFontWeight(settings.printDensity);
  const effectiveFontPt = Number(((settings.fontSizePt * settings.scalePercent) / 100).toFixed(2));
  const branding = resolveBranding(payload, labels);
  const title = `${branding.shopNameEn} - ${payload.reportTitle || labels.diaryTitle} (${payload.branchName})`;

  const offsetCss =
    settings.calibrationOffsetXmm !== 0 || settings.calibrationOffsetYmm !== 0
      ? `transform: translate(${settings.calibrationOffsetXmm}mm, ${settings.calibrationOffsetYmm}mm);`
      : '';

  const extraCss = `
    ${buildCommonPrintLayoutCss(fontFamilyCss)}
    .wd-print-root {
      font-family: ${fontFamilyCss} !important;
      font-size: ${effectiveFontPt}pt;
      line-height: ${settings.lineSpacing};
      font-weight: ${weight};
      text-align: ${settings.textAlign};
      color: #000000;
      background: #ffffff;
      box-sizing: border-box;
      font-variant-numeric: tabular-nums;
      ${offsetCss}
    }
    .wd-print-root *:not([dir="rtl"]), .wd-print-root *:not([dir="rtl"])::before, .wd-print-root *:not([dir="rtl"])::after {
      box-sizing: border-box;
      font-family: ${fontFamilyCss} !important;
    }

    /* TRUE THERMAL RECEIPT LAYOUT (58mm / 76mm Epson TM-U220 / 80mm — Exact ERP Sales Invoice Header) */
    .wd-thermal-root {
      width: ${metrics.printableWidthMm}mm;
      max-width: ${metrics.widthMm}mm;
      margin: 0 auto;
      padding: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .wd-t-header {
      text-align: center;
      margin-bottom: 4px;
    }
    .wd-t-logo-wrap {
      display: flex;
      justify-content: center;
      margin-bottom: 3px;
    }
    .wd-t-logo {
      max-height: 48px;
      max-width: 44mm;
      object-fit: contain;
    }
    .wd-t-brand-ar {
      font-size: 1.15em;
      font-weight: 800;
      line-height: 1.25;
      margin-bottom: 1px;
    }
    .wd-t-brand {
      font-size: 1.2em;
      font-weight: 800;
      letter-spacing: 0.4px;
    }
    .wd-t-branch {
      font-size: 1.0em;
      font-weight: 700;
    }
    .wd-t-doc-title {
      font-size: 0.98em;
      font-weight: 800;
      margin-top: 2px;
      text-transform: uppercase;
    }
    .wd-t-meta, .wd-t-custom {
      font-size: 0.84em;
      color: #111111;
    }
    .wd-t-sep-strong {
      border-top: 1.5px solid #000000;
      margin: 4px 0;
    }
    .wd-t-sep {
      border-top: 1px dashed #000000;
      margin: 6px 0;
    }
    .wd-t-entry {
      break-inside: avoid;
      page-break-inside: avoid;
      padding: 2px 0;
    }
    .wd-t-entry-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      font-size: 0.98em;
    }
    .wd-t-status-pill {
      display: inline-block;
      margin: 2px 0 3px;
      padding: 1px 5px;
      border: 1px solid #000000;
      font-size: 0.84em;
      font-weight: 700;
      text-transform: uppercase;
    }
    .wd-t-kv {
      font-size: 0.9em;
      margin: 1px 0;
    }
    .wd-t-items-box {
      margin-top: 4px;
      padding-top: 3px;
      border-top: 1px dotted #000000;
    }
    .wd-t-items-title {
      font-size: 0.88em;
      font-weight: 700;
      margin-bottom: 2px;
    }
    .wd-t-item {
      margin: 2px 0;
    }
    .wd-t-item-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
    }
    .wd-t-item-name {
      flex: 1;
      font-weight: 600;
    }
    .wd-t-item-qty {
      font-weight: 700;
      white-space: nowrap;
    }
    .wd-t-sub {
      font-size: 0.82em;
      padding-inline-start: 8px;
    }
    .wd-t-notes {
      margin-top: 3px;
      font-size: 0.86em;
      border-top: 1px dotted #444444;
      padding-top: 2px;
    }
    .wd-t-footer {
      text-align: center;
      margin-top: 4px;
    }
    .wd-t-summary {
      display: flex;
      justify-content: space-between;
      font-size: 0.92em;
      margin-bottom: 2px;
    }
    .wd-t-summary-total {
      font-size: 1em;
      border-top: 1px dashed #000000;
      border-bottom: 1px dashed #000000;
      padding: 2px 0;
      margin: 3px 0;
    }
    .wd-t-footnote {
      font-size: 0.76em;
      margin-top: 3px;
    }
    .wd-t-thanks {
      font-size: 0.9em;
      font-weight: 700;
      margin-top: 4px;
    }
    .wd-t-powered {
      font-size: 0.74em;
      margin-top: 2px;
    }

    /* ZEBRA GC420t 52x25mm LABEL LAYOUT */
    .wd-label-sheet {
      width: 52mm;
      margin: 0 auto;
    }
    .wd-label-card {
      width: 52mm;
      min-height: 24.5mm;
      padding: ${settings.marginTopMm}mm ${settings.marginRightMm}mm ${settings.marginBottomMm}mm ${settings.marginLeftMm}mm;
      border: 0.2mm solid #000000;
      page-break-after: always;
      break-after: page;
      overflow: hidden;
    }
    .wd-label-card:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .wd-label-top, .wd-label-row {
      display: flex;
      justify-content: space-between;
      gap: 3px;
      font-size: 0.85em;
    }
    .wd-label-product {
      font-weight: 700;
      font-size: 0.92em;
      margin: 1px 0;
    }
    .wd-label-meta, .wd-label-note {
      font-size: 0.76em;
      line-height: 1.15;
    }

    /* A4 / A5 / CUSTOM — EXACT EXISTING ERP SALES INVOICE CLASSIC MAROON (#781239) LAYOUT */
    .wd-sheet-root {
      width: 100%;
      max-width: 100%;
    }
    .wd-inv-masthead {
      border-bottom: 2px solid #781239;
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .wd-inv-mast-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .wd-inv-logo-box {
      flex-shrink: 0;
    }
    .wd-inv-logo-img {
      width: 56px;
      height: 56px;
      object-fit: contain;
      border: 1px solid rgba(120, 18, 57, 0.35);
      border-radius: 6px;
      padding: 2px;
      background: #ffffff;
    }
    .wd-inv-logo-monogram {
      width: 54px;
      height: 54px;
      border-radius: 8px;
      background: #781239;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.35em;
      font-weight: 800;
      letter-spacing: 0.5px;
    }
    .wd-inv-shop-block {
      flex: 1;
      min-width: 0;
    }
    .wd-inv-shop-ar {
      font-size: 1.15em;
      font-weight: 800;
      color: #781239;
      line-height: 1.25;
    }
    .wd-inv-shop-en {
      font-size: 1.38em;
      font-weight: 800;
      color: #781239;
      letter-spacing: 0.4px;
      line-height: 1.15;
    }
    .wd-inv-shop-meta {
      font-size: 0.84em;
      color: #334155;
      margin-top: 3px;
    }
    .wd-inv-doc-badge {
      text-align: ${dir === 'rtl' ? 'left' : 'right'};
      border-inline-start: 2px solid rgba(120, 18, 57, 0.25);
      padding-inline-start: 10px;
      flex-shrink: 0;
      max-width: 42%;
    }
    .wd-inv-doc-title {
      font-size: 1.05em;
      font-weight: 800;
      color: #781239;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .wd-inv-doc-meta {
      font-size: 0.84em;
      color: #1e293b;
      margin-top: 2px;
    }
    .wd-inv-doc-custom {
      font-size: 0.84em;
      color: #475569;
      margin-top: 2px;
    }
    .wd-inv-meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 10px;
    }
    .wd-inv-meta-box {
      border: 1px solid rgba(120, 18, 57, 0.35);
      border-radius: 6px;
      padding: 6px 9px;
      background: #fffafb;
      font-size: 0.9em;
      line-height: 1.5;
    }
    .wd-inv-meta-k {
      color: #781239;
      font-weight: 700;
    }
    .wd-inv-note-bar {
      margin: 6px 0 8px;
      padding: 5px 8px;
      border: 1px solid rgba(120, 18, 57, 0.28);
      border-radius: 4px;
      background: #fffafb;
      font-size: 0.88em;
    }
    .wd-s-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: auto;
      border: 1.5px solid #781239;
    }
    .wd-s-table thead {
      display: table-header-group;
    }
    .wd-s-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .wd-s-table th {
      background: #fdf2f6;
      color: #781239;
      font-weight: 800;
      border: 1px solid rgba(120, 18, 57, 0.45);
      padding: 5px 6px;
      font-size: 0.88em;
      text-align: inherit;
    }
    .wd-s-table td {
      border: 1px solid rgba(120, 18, 57, 0.28);
      padding: 5px 6px;
      vertical-align: top;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .wd-inv-total-row td {
      background: #fdf2f6;
      color: #781239;
      font-weight: 800;
      border-top: 1.5px solid #781239;
    }
    .wd-inv-total-label {
      text-align: ${dir === 'rtl' ? 'left' : 'right'};
      font-weight: 800;
    }
    .wd-col-num { width: 3.5%; text-align: center; }
    .wd-col-code { width: 8.5%; font-variant-numeric: tabular-nums; font-size: 0.86em; }
    .wd-col-bc { width: 11%; font-variant-numeric: tabular-nums; font-size: 0.84em; }
    .wd-col-desc { width: 21%; }
    .wd-col-comp { width: 9%; }
    .wd-col-spec { width: 8%; text-align: center; font-size: 0.88em; white-space: nowrap; }
    .wd-col-money { width: 8.5%; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .wd-col-st { width: 10%; }
    .wd-col-id { width: 14%; }
    .wd-col-supplier { width: 15%; }
    .wd-col-products { width: 30%; }
    .wd-col-qty { width: 6.5%; text-align: center; font-weight: 700; }
    .wd-col-contact { width: 14%; }
    .wd-col-status { width: 14%; }
    .wd-strong { font-weight: 700; color: #0f172a; }
    .wd-s-muted { font-size: 0.84em; color: #334155; }
    .wd-s-cost { font-size: 0.84em; color: #781239; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .wd-s-type { font-size: 0.82em; font-weight: 600; color: #781239; margin-top: 2px; }
    .wd-s-prod-line { margin-bottom: 2px; }
    .wd-s-carried { margin-top: 3px; font-size: 0.85em; border-top: 1px dotted rgba(120, 18, 57, 0.35); padding-top: 2px; }
    .wd-status-badge {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 0.8em;
      font-weight: 700;
      border: 1px solid #781239;
      color: #781239;
      background: #fdf2f6;
    }
    .wd-s-note {
      margin-top: 4px;
      font-size: 0.84em;
      color: #1e293b;
    }
    .wd-inv-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1.5px solid #781239;
      font-size: 0.82em;
      color: #334155;
    }
    .wd-inv-sig-row {
      display: flex;
      justify-content: space-between;
      gap: 32px;
      margin-bottom: 10px;
      padding-top: 14px;
    }
    .wd-inv-sig-col {
      flex: 1;
      text-align: center;
    }
    .wd-inv-sig-line {
      border-bottom: 1px dotted #781239;
      margin-bottom: 3px;
      height: 12px;
    }
    .wd-inv-sig-label {
      font-size: 0.85em;
      font-weight: 700;
      color: #781239;
    }
    .wd-inv-terms {
      margin-bottom: 3px;
      color: #1e293b;
    }
    .wd-inv-footnote {
      font-size: 0.84em;
      color: #475569;
    }
    .wd-inv-powered {
      margin-top: 5px;
      padding-top: 4px;
      border-top: 1px dotted rgba(120, 18, 57, 0.3);
      display: flex;
      justify-content: space-between;
      font-size: 0.84em;
      color: #781239;
    }
  `;

  const bodyHtml = metrics.isLabel
    ? buildZebraLabelHtml(payload, settings, dir, labels)
    : metrics.isThermal
    ? buildThermalReceiptHtml(payload, settings, metrics, dir, labels)
    : buildSheetReportHtml(payload, settings, dir, labels);

  return {
    title,
    pageCss: metrics.pageCss,
    extraCss,
    bodyHtml,
    metrics,
  };
}

