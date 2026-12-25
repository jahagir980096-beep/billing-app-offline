const UNIFIED_PRINT_DARKNESS_KEY = 'my_shop_erp_unified_print_darkness_v1';
const UNIFIED_PRINT_FONT_KEY = 'my_shop_erp_unified_print_font_v1';
const UNIFIED_UI_FONT_KEY = 'my_shop_erp_ui_font_v1';
const RECEIPT_ADJ_CACHE_KEY = 'my_shop_erp_global_receipt_print_adj_v1';
const STYLE_TAG_ID = 'erp-unified-print-style';

export const PRINT_GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Merriweather:wght@400;700&family=Montserrat:wght@400;600;700&family=Noto+Sans+Arabic:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700;800&family=Noto+Sans:wght@400;500;600;700&family=Open+Sans:wght@400;600;700&family=Oswald:wght@400;600;700&family=Playfair+Display:wght@500;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;600;700&family=Roboto+Condensed:wght@400;600;700&display=swap';

export const PRINT_GOOGLE_FONTS_LINK_HTML = `<link rel="stylesheet" href="${PRINT_GOOGLE_FONTS_HREF}" />`;

export type PrintDarknessLevel = 1 | 2 | 3 | 4 | 5;

export type PrintFontName =
  | 'Verdana'
  | 'Tahoma'
  | 'Arial'
  | 'Poppins'
  | 'Oswald'
  | 'Georgia'
  | 'Times New Roman'
  | 'Courier New';

export const PRINT_FONT_STACKS: Record<PrintFontName, string> = {
  Verdana: "Verdana, 'Open Sans', Geneva, sans-serif",
  Tahoma: "Tahoma, 'Roboto Condensed', 'Trebuchet MS', sans-serif",
  Arial: "Arial, 'Noto Sans', Helvetica, sans-serif",
  Poppins: "'Poppins', 'Plus Jakarta Sans', sans-serif",
  Oswald: "'Oswald', 'Roboto Condensed', Impact, sans-serif",
  Georgia: "Georgia, 'Merriweather', 'Palatino Linotype', serif",
  'Times New Roman': "'Times New Roman', 'Playfair Display', Times, serif",
  'Courier New': "'Courier New', 'IBM Plex Mono', 'Lucida Console', monospace",
};

export const PRINT_FONT_LABELS: Record<PrintFontName, string> = {
  Verdana: 'Verdana (Clean Sans)',
  Tahoma: 'Tahoma (Compact POS)',
  Arial: 'Arial (Crisp Classic)',
  Poppins: 'Poppins (Modern Rounded)',
  Oswald: 'Oswald (Tall Condensed)',
  Georgia: 'Georgia (Editorial Serif)',
  'Times New Roman': 'Times New Roman (Classic)',
  'Courier New': 'Courier New (Receipt Mono)',
};

export const PRINT_FONT_OPTIONS: PrintFontName[] = [
  'Verdana',
  'Tahoma',
  'Arial',
  'Poppins',
  'Oswald',
  'Georgia',
  'Times New Roman',
  'Courier New',
];

export const UNIFIED_PRINT_FONT_FAMILY = "Verdana, 'Open Sans', Tahoma, Arial, sans-serif";

export function sanitizePrintFontName(raw: unknown): PrintFontName {
  if (
    raw === 'Verdana' ||
    raw === 'Tahoma' ||
    raw === 'Arial' ||
    raw === 'Poppins' ||
    raw === 'Oswald' ||
    raw === 'Georgia' ||
    raw === 'Times New Roman' ||
    raw === 'Courier New'
  ) {
    return raw;
  }
  return 'Verdana';
}

export type UiFontName =
  | 'Plus Jakarta Sans'
  | 'Poppins'
  | 'Open Sans'
  | 'Montserrat'
  | 'Roboto Condensed'
  | 'Merriweather'
  | 'IBM Plex Mono';

export const UI_FONT_OPTIONS: UiFontName[] = [
  'Plus Jakarta Sans',
  'Poppins',
  'Open Sans',
  'Montserrat',
  'Roboto Condensed',
  'Merriweather',
  'IBM Plex Mono',
];

export const UI_FONT_STACKS: Record<UiFontName, string> = {
  'Plus Jakarta Sans': "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Noto Sans Arabic', system-ui, sans-serif",
  Poppins: "'Poppins', 'Noto Sans Devanagari', 'Noto Sans Arabic', system-ui, sans-serif",
  'Open Sans': "'Open Sans', 'Noto Sans Devanagari', 'Noto Sans Arabic', system-ui, sans-serif",
  Montserrat: "'Montserrat', 'Noto Sans Devanagari', 'Noto Sans Arabic', system-ui, sans-serif",
  'Roboto Condensed': "'Roboto Condensed', 'Noto Sans Devanagari', 'Noto Sans Arabic', system-ui, sans-serif",
  Merriweather: "'Merriweather', 'Noto Sans Devanagari', 'Noto Sans Arabic', Georgia, serif",
  'IBM Plex Mono': "'IBM Plex Mono', 'Noto Sans Devanagari', 'Noto Sans Arabic', monospace",
};

export const UI_FONT_LABELS: Record<UiFontName, string> = {
  'Plus Jakarta Sans': 'Plus Jakarta Sans (Default ERP)',
  Poppins: 'Poppins (Modern Rounded)',
  'Open Sans': 'Open Sans (Clean Readable)',
  Montserrat: 'Montserrat (Bold Geometric)',
  'Roboto Condensed': 'Roboto Condensed (Compact)',
  Merriweather: 'Merriweather (Classic Serif)',
  'IBM Plex Mono': 'IBM Plex Mono (Monospace)',
};

export function sanitizeUiFontName(raw: unknown): UiFontName {
  if (
    raw === 'Plus Jakarta Sans' ||
    raw === 'Poppins' ||
    raw === 'Open Sans' ||
    raw === 'Montserrat' ||
    raw === 'Roboto Condensed' ||
    raw === 'Merriweather' ||
    raw === 'IBM Plex Mono'
  ) {
    return raw;
  }
  return 'Plus Jakarta Sans';
}

/**
 * Single Source of Truth for ALL printable documents across MY ERP SHOP.
 * Changing any token here automatically updates Sales Invoice, Purchase Invoice,
 * Sales/Purchase Return, Cash Closing, ATM Closing/Receive, Payment Voucher,
 * Expense Receipt, Service Job Sheet, Handover Slip, Recharge, Warranty Diary,
 * Driver Collection, Party Statements & Reports.
 */
export const UNIFIED_PRINT_THEME = {
  fontFamily: UNIFIED_PRINT_FONT_FAMILY,
  arabicFontFamily: "'Noto Sans Arabic', 'Tahoma', 'Arial', sans-serif",
  accentColor: '#781239',
  accentLightBg: '#fdf2f6',
  accentSubtext: '#5c1a36',
  textPrimary: '#0f172a',
  textMuted: '#475569',
  borderColor: '#cbd5e1',
  borderStrong: '#781239',
  thermalInk: '#000000',
  tableHeaderBg: '#781239',
  tableHeaderText: '#ffffff',
  tableStripeBg: '#f8fafc',
} as const;

export const DARKNESS_PRESETS: Record<
  PrintDarknessLevel,
  {
    label: string;
    fontWeight: number;
    color: string;
    opacity: number;
    contrast: number;
    strokePx: number;
  }
> = {
  1: { label: '1 - Light', fontWeight: 400, color: '#64748b', opacity: 0.72, contrast: 0.86, strokePx: 0 },
  2: { label: '2 - Soft', fontWeight: 400, color: '#1e293b', opacity: 0.92, contrast: 1.0, strokePx: 0 },
  3: { label: '3 - Normal (Crisp Black)', fontWeight: 400, color: '#000000', opacity: 1, contrast: 1.0, strokePx: 0 },
  4: { label: '4 - Dark', fontWeight: 400, color: '#000000', opacity: 1, contrast: 1.24, strokePx: 0.14 },
  5: { label: '5 - Max Thermal Black', fontWeight: 400, color: '#000000', opacity: 1, contrast: 1.44, strokePx: 0.28 },
};

const listeners = new Set<() => void>();
let memoryDarknessLevel: PrintDarknessLevel | null = null;
let memoryFontName: PrintFontName | null = null;

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function getPrintDarknessLevel(): PrintDarknessLevel {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = Number(localStorage.getItem(UNIFIED_PRINT_DARKNESS_KEY));
      if (raw >= 1 && raw <= 5) return Math.round(raw) as PrintDarknessLevel;
    }
  } catch {
    // ignore storage errors
  }
  return memoryDarknessLevel ?? 3;
}

export function getPrintFontName(): PrintFontName {
  try {
    if (typeof localStorage !== 'undefined') {
      const direct = localStorage.getItem(UNIFIED_PRINT_FONT_KEY);
      if (direct) return sanitizePrintFontName(direct);
      const cachedAdjRaw = localStorage.getItem(RECEIPT_ADJ_CACHE_KEY);
      if (cachedAdjRaw) {
        const parsed = JSON.parse(cachedAdjRaw) as { fontFamily?: unknown };
        if (parsed && parsed.fontFamily) return sanitizePrintFontName(parsed.fontFamily);
      }
    }
  } catch {
    // ignore storage errors
  }
  return memoryFontName ?? 'Verdana';
}

export function getPrintFontStack(fontName: PrintFontName = getPrintFontName()): string {
  return PRINT_FONT_STACKS[sanitizePrintFontName(fontName)] || PRINT_FONT_STACKS.Verdana;
}

export function buildCommonPrintLayoutCss(fontStack: string = getPrintFontStack()): string {
  const T = UNIFIED_PRINT_THEME;
  return `
    /* ===== MY ERP SHOP — CENTRALIZED COMMON PRINT LAYOUT CSS ===== */
    .erp-common-print-doc,
    .erp-common-print-doc *:not([dir="rtl"]) {
      font-family: ${fontStack} !important;
      box-sizing: border-box;
    }
    .erp-common-print-doc [dir="rtl"] {
      font-family: 'Noto Sans Arabic', ${fontStack} !important;
    }
    .erp-common-print-doc {
      background: #ffffff;
      color: ${T.textPrimary};
      font-size: 11px;
      line-height: 1.4;
      font-variant-numeric: tabular-nums;
    }
    .erp-common-print-doc .erp-common-table,
    .erp-common-print-doc table.erp-common-table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0;
      font-size: 10.5px;
    }
    .erp-common-print-doc .erp-common-table th {
      background: ${T.tableHeaderBg};
      color: ${T.tableHeaderText} !important;
      font-weight: 700;
      text-align: left;
      padding: 6px 8px;
      border: 1px solid ${T.borderStrong};
      text-transform: uppercase;
      letter-spacing: 0.2px;
    }
    .erp-common-print-doc .erp-common-table td {
      padding: 5px 8px;
      border: 1px solid ${T.borderColor};
      color: ${T.textPrimary};
      vertical-align: top;
    }
    .erp-common-print-doc .erp-common-table tbody tr:nth-child(even) {
      background: ${T.tableStripeBg};
    }
    .erp-common-print-doc .erp-common-meta-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 14px;
      padding: 8px 10px;
      background: ${T.tableStripeBg};
      border: 1px solid ${T.borderColor};
      border-radius: 4px;
      margin-bottom: 10px;
      font-size: 10.5px;
    }
    .erp-common-print-doc .erp-common-summary-box {
      border: 1.5px solid ${T.borderStrong};
      background: ${T.accentLightBg};
      border-radius: 4px;
      padding: 8px 10px;
      margin-top: 8px;
    }
    .erp-common-print-doc .erp-common-signatures {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 24px;
      margin-top: 20px;
      padding-top: 10px;
      border-top: 1px solid ${T.borderColor};
    }
    .erp-common-print-doc .erp-common-sig-line {
      border-bottom: 1px solid #000000;
      height: 22px;
      margin-bottom: 4px;
    }
    .erp-common-print-doc .erp-common-sig-label {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      color: ${T.textMuted};
      text-align: center;
    }
    .erp-common-print-doc .erp-common-footer {
      margin-top: 12px;
      padding-top: 6px;
      border-top: 1.5px solid ${T.borderStrong};
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9.5px;
      color: ${T.textMuted};
    }

    /* ===== CENTRALIZED THERMAL RECEIPT LAYOUT (58mm / 76mm / 80mm) ===== */
    .erp-common-print-thermal,
    .erp-common-print-thermal *:not([dir="rtl"]) {
      font-family: ${fontStack} !important;
      box-sizing: border-box;
    }
    .erp-common-print-thermal [dir="rtl"] {
      font-family: 'Noto Sans Arabic', ${fontStack} !important;
    }
    .erp-common-print-thermal {
      background: #ffffff;
      color: ${T.thermalInk};
      font-size: 11px;
      line-height: 1.35;
      font-variant-numeric: tabular-nums;
      margin: 0 auto;
    }
    .erp-common-print-thermal .erp-common-divider {
      border-top: 1px dashed #000000;
      margin: 6px 0;
    }
    .erp-common-print-thermal .erp-common-divider-solid {
      border-top: 1.5px solid #000000;
      margin: 6px 0;
    }
    .erp-common-print-thermal .erp-common-kv-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      margin: 2px 0;
      font-size: 10.5px;
    }
    .erp-common-print-thermal .erp-common-total-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
      padding: 4px 0;
      border-top: 1.5px solid #000000;
      border-bottom: 1.5px solid #000000;
      font-size: 12px;
      font-weight: 800;
      margin: 6px 0;
    }
    .erp-common-print-thermal .erp-common-signatures {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 14px;
      padding-top: 6px;
    }
    .erp-common-print-thermal .erp-common-sig-line {
      border-bottom: 1px solid #000000;
      height: 18px;
      margin-bottom: 3px;
    }
    .erp-common-print-thermal .erp-common-sig-label {
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      text-align: center;
    }
    .erp-common-print-thermal .erp-common-footer {
      margin-top: 8px;
      padding-top: 5px;
      border-top: 1px dashed #000000;
      text-align: center;
      font-size: 9px;
      line-height: 1.3;
    }
  `;
}

export function buildUnifiedPrintCss(
  level: PrintDarknessLevel = getPrintDarknessLevel(),
  fontName: PrintFontName = getPrintFontName()
): string {
  const safeLevel = Math.min(5, Math.max(1, Math.round(level))) as PrintDarknessLevel;
  const safeFont = sanitizePrintFontName(fontName);
  const fontStack = getPrintFontStack(safeFont);
  const preset = DARKNESS_PRESETS[safeLevel] || DARKNESS_PRESETS[3];

  const thermalStrokeRule =
    preset.strokePx > 0
      ? `-webkit-text-stroke: ${preset.strokePx}px ${preset.color} !important; text-shadow: 0 0 ${preset.strokePx}px ${preset.color} !important;`
      : '-webkit-text-stroke: 0px transparent !important; text-shadow: none !important;';

  const docStrokeRule =
    preset.strokePx > 0
      ? `-webkit-text-stroke: ${preset.strokePx}px currentColor !important; text-shadow: 0 0 ${preset.strokePx}px currentColor !important;`
      : '-webkit-text-stroke: 0px transparent !important; text-shadow: none !important;';

  // Screen preview only: never emit CSS filter inside @media print because Chromium rasterizes filtered
  // print layers into low-DPI bitmaps, making Epson TM-U220 (9-pin) and thermal text blurry/thick.
  const screenFilterRule =
    preset.contrast !== 1 ? `filter: contrast(${preset.contrast}) !important;` : 'filter: none !important;';
  const screenOpacityRule =
    preset.opacity !== 1 ? `opacity: ${preset.opacity} !important;` : 'opacity: 1 !important;';

  const billFontSelectors = `
    .erp-common-print-doc,
    .erp-common-print-doc *:not([dir="rtl"]),
    .erp-common-print-thermal,
    .erp-common-print-thermal *:not([dir="rtl"]),
    .print-receipt-58mm,
    .print-receipt-58mm *:not([dir="rtl"]),
    .print-receipt-76mm,
    .print-receipt-76mm *:not([dir="rtl"]),
    .print-receipt-80mm,
    .print-receipt-80mm *:not([dir="rtl"]),
    .print-invoice-a4,
    .print-invoice-a4 *:not([dir="rtl"]),
    .print-invoice-half,
    .print-invoice-half *:not([dir="rtl"]),
    .a4-warranty-sheet,
    .a4-warranty-sheet *:not([dir="rtl"]),
    .erp-print-preview-surface,
    .erp-print-preview-surface *:not([dir="rtl"]),
    [data-erp-print-surface="true"]:not(.barcode-sticker),
    [data-erp-print-surface="true"]:not(.barcode-sticker) *:not([dir="rtl"])
  `;

  const rtlFontSelectors = `
    .erp-common-print-doc [dir="rtl"],
    .erp-common-print-thermal [dir="rtl"],
    .print-receipt-58mm [dir="rtl"],
    .print-receipt-76mm [dir="rtl"],
    .print-receipt-80mm [dir="rtl"],
    .print-invoice-a4 [dir="rtl"],
    .print-invoice-half [dir="rtl"],
    .a4-warranty-sheet [dir="rtl"],
    .erp-print-preview-surface [dir="rtl"],
    [data-erp-print-surface="true"]:not(.barcode-sticker) [dir="rtl"]
  `;

  const billSurfaceContainers = `
    [data-erp-print-surface="true"]:not(.barcode-sticker),
    .erp-common-print-doc,
    .erp-common-print-thermal,
    .print-receipt-58mm,
    .print-receipt-76mm,
    .print-receipt-80mm,
    .print-invoice-a4,
    .print-invoice-half,
    .a4-warranty-sheet,
    .erp-print-preview-surface
  `;

  const thermalTextSelectors = `
    .erp-common-print-thermal,
    .erp-common-print-thermal *:not(svg):not(svg *):not(img),
    .print-receipt-58mm,
    .print-receipt-58mm *:not(svg):not(svg *):not(img),
    .print-receipt-76mm,
    .print-receipt-76mm *:not(svg):not(svg *):not(img),
    .print-receipt-80mm,
    .print-receipt-80mm *:not(svg):not(svg *):not(img)
  `;

  const docTextSelectors = `
    .erp-common-print-doc,
    .erp-common-print-doc *:not(svg):not(svg *):not(img):not(th):not(th *),
    .print-invoice-a4,
    .print-invoice-a4 *:not(svg):not(svg *):not(img):not(th):not(th *),
    .print-invoice-half,
    .print-invoice-half *:not(svg):not(svg *):not(img):not(th):not(th *),
    .a4-warranty-sheet,
    .a4-warranty-sheet *:not(svg):not(svg *):not(img):not(th):not(th *),
    .erp-print-preview-surface,
    .erp-print-preview-surface *:not(svg):not(svg *):not(img):not(th):not(th *)
  `;

  const explicitBillBoldCss = `
    [data-erp-bill-bold="true"],
    [data-erp-bill-bold="true"] *:not(svg):not(svg *):not(img) {
      font-weight: 700 !important;
    }
  `;

  return `
    ${buildCommonPrintLayoutCss(fontStack)}
    /* MY ERP SHOP Dynamic Print Font (${safeFont}) & Crisp Vector Print Darkness (Level ${safeLevel}: ${preset.label}) */
    ${billFontSelectors} {
      font-family: ${fontStack} !important;
    }
    ${rtlFontSelectors} {
      font-family: 'Noto Sans Arabic', ${fontStack} !important;
    }
    ${billSurfaceContainers} {
      ${screenFilterRule}
      ${screenOpacityRule}
    }
    ${thermalTextSelectors} {
      color: ${preset.color} !important;
      ${thermalStrokeRule}
    }
    ${docTextSelectors} {
      ${docStrokeRule}
    }
    ${explicitBillBoldCss}
    .barcode-sticker, .barcode-sticker *, svg.barcode-svg text {
      font-family: ${UNIFIED_PRINT_FONT_FAMILY} !important;
    }
    @media print {
      body, body *:not([dir="rtl"]):not(.barcode-sticker):not(.barcode-sticker *),
      .erp-print-sheet, .erp-print-sheet *:not([dir="rtl"]),
      .print-area, .print-area *:not([dir="rtl"]),
      ${billFontSelectors} {
        font-family: ${fontStack} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      ${rtlFontSelectors}, body [dir="rtl"] {
        font-family: 'Noto Sans Arabic', ${fontStack} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body, .erp-print-sheet, .print-area,
      ${billSurfaceContainers} {
        filter: none !important;
        ${screenOpacityRule}
      }
      ${thermalTextSelectors} {
        color: ${preset.color} !important;
        ${thermalStrokeRule}
      }
      ${docTextSelectors} {
        ${docStrokeRule}
      }
      ${explicitBillBoldCss}
      .barcode-sticker, .barcode-sticker *, svg.barcode-svg text {
        font-family: ${UNIFIED_PRINT_FONT_FAMILY} !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  `;
}

export function applyUnifiedPrintStyle(
  level: PrintDarknessLevel = getPrintDarknessLevel(),
  fontName: PrintFontName = getPrintFontName()
): void {
  if (typeof document === 'undefined') return;
  const safeLevel = Math.min(5, Math.max(1, Math.round(level))) as PrintDarknessLevel;
  const safeFont = sanitizePrintFontName(fontName);
  let tag = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = STYLE_TAG_ID;
    document.head.appendChild(tag);
  }
  tag.textContent = buildUnifiedPrintCss(safeLevel, safeFont);
  document.documentElement.dataset.erpPrintFont = safeFont;
  document.documentElement.dataset.erpPrintDarkness = String(safeLevel);
}

export function setPrintDarknessLevel(level: PrintDarknessLevel): PrintDarknessLevel {
  const clamped = Math.min(5, Math.max(1, Math.round(level))) as PrintDarknessLevel;
  memoryDarknessLevel = clamped;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UNIFIED_PRINT_DARKNESS_KEY, String(clamped));
    }
  } catch {
    // ignore storage errors
  }
  applyUnifiedPrintStyle(clamped, getPrintFontName());
  notifyListeners();
  return clamped;
}

export function setPrintFontName(fontName: PrintFontName): PrintFontName {
  const safe = sanitizePrintFontName(fontName);
  memoryFontName = safe;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UNIFIED_PRINT_FONT_KEY, safe);
    }
  } catch {
    // ignore storage errors
  }
  applyUnifiedPrintStyle(getPrintDarknessLevel(), safe);
  notifyListeners();
  return safe;
}

export function subscribeUnifiedPrintStyle(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let memoryUiFontName: UiFontName | null = null;

export function getUiFontName(): UiFontName {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(UNIFIED_UI_FONT_KEY);
      if (saved) return sanitizeUiFontName(saved);
    }
  } catch {
    // ignore storage errors
  }
  return memoryUiFontName ?? 'Plus Jakarta Sans';
}

export function applyUiFontStyle(fontName: UiFontName = getUiFontName()): void {
  if (typeof document === 'undefined') return;
  const safe = sanitizeUiFontName(fontName);
  const stack = UI_FONT_STACKS[safe] || UI_FONT_STACKS['Plus Jakarta Sans'];
  document.documentElement.style.setProperty('--erp-ui-font', stack);
  document.documentElement.dataset.uiFont = safe;
}

export function setUiFontName(fontName: UiFontName): UiFontName {
  const safe = sanitizeUiFontName(fontName);
  memoryUiFontName = safe;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(UNIFIED_UI_FONT_KEY, safe);
    }
  } catch {
    // ignore storage errors
  }
  applyUiFontStyle(safe);
  notifyListeners();
  return safe;
}
