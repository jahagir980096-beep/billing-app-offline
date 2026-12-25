import {
  BranchPrinterConfig,
  EpsonTmU220ArabicCodePage,
  EpsonTmU220HardwareConfig,
  EpsonTmU220HardwareFont,
  EpsonTmU220PaperWidthMm,
} from '../types/erp';
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  sendRawBytesToNetworkPrinter,
} from './networkPrintTransport';

/**
 * Default Epson TM-U220 9-Pin Impact Dot-Matrix Hardware Configuration.
 * Note: Epson TM-U220 uses a physical ERC-38 (B/BR) ink ribbon and 9-pin impact head.
 * It does NOT support thermal darkness commands (~SD or GS ( K).
 */
export const DEFAULT_EPSON_TM_U220_CONFIG: EpsonTmU220HardwareConfig = {
  paperWidthMm: 76, // 76mm default (also supports 69.5mm and 57.5mm)
  hardwareFont: 'FONT_A', // FONT_A: 9x9 dots (12 CPI), FONT_B: 7x9 dots (16 CPI)
  fontSizePx: 14, // 14px default for general thermal/browser printing (adjustable 11px-20px)
  boldEnabled: true, // ESC E 1
  doubleWidth: false, // ESC ! bit 5 / GS !
  doubleHeight: false, // ESC ! bit 4 / GS !
  lineSpacingMm: 4.23, // 4.23mm = 1/6 inch hardware default (ESC 2)
  characterSpacingDots: 0, // ESC SP 0 (0 to 8 half-dots)
  marginTopMm: 2,
  marginLeftMm: 2,
  marginRightMm: 2,
  textAlignment: 'left', // ESC a 0
  paperFeedLines: 4, // ESC d 4
  autoCut: true, // GS V 66 0 (TM-U220A/B with auto-cutter)
  bilingualArabicEnglish: true,
  arabicCodePage: 'PC864',
  headerSpacingMm: 1.5,
  footerText: 'Thank you & visit again',
  connectionMode: 'browser_driver',
  localBridgeUrl: 'http://127.0.0.1:9100/escpos',
  ipAddress: '',
  port: 9100,
  silentPrint: false,
};

export const DEFAULT_GLOBAL_BILL_PRINTER_CONFIG: BranchPrinterConfig = {
  defaultPaperSize: '76mm',
  a4Template: 'classic_burgundy',
  thermalEnabled: true,
  thermalModel: 'Epson TM-U220 (76mm Impact)',
  thermalWidthMm: 76,
  thermalContentWidthMm: 72,
  thermalPageHeightMm: 0,
  thermalItemRowsLimit: 0,
  thermalLineSpacing: 1.3,
  boldThermalText: true,
  fontSizePx: 14,
  bilingualArabicEnglish: true,
  headerSpacingMm: 1.5,
  footerText: 'Thank you & visit again',
  connectionType: 'browser_driver',
  marginTopMm: 2,
  marginRightMm: 2,
  marginBottomMm: 2,
  marginLeftMm: 2,
  fontSizePt: 10.5,
  alignment: 'left',
  autoCut: true,
  showQrCode: false,
  epsonTmU220: { ...DEFAULT_EPSON_TM_U220_CONFIG },
};

export function sanitizeEpsonTmU220Config(
  raw?: Partial<EpsonTmU220HardwareConfig> | null
): EpsonTmU220HardwareConfig {
  const base = DEFAULT_EPSON_TM_U220_CONFIG;
  if (!raw) return { ...base };
  const paperWidthMm: EpsonTmU220PaperWidthMm =
    Number(raw.paperWidthMm) === 57.5
      ? 57.5
      : Number(raw.paperWidthMm) === 69.5
      ? 69.5
      : 76;
  const hardwareFont: EpsonTmU220HardwareFont =
    raw.hardwareFont === 'FONT_B' ? 'FONT_B' : 'FONT_A';
  const fontSizePx = Math.max(11, Math.min(20, Math.round(Number(raw.fontSizePx) || base.fontSizePx)));
  const lineSpacingMm = Math.max(2.5, Math.min(10, Number(raw.lineSpacingMm) || base.lineSpacingMm));
  const characterSpacingDots = Math.max(
    0,
    Math.min(8, Math.round(Number(raw.characterSpacingDots) || 0))
  );
  const marginTopMm = Math.max(0, Math.min(25, Number(raw.marginTopMm ?? base.marginTopMm)));
  const marginLeftMm = Math.max(0, Math.min(15, Number(raw.marginLeftMm ?? base.marginLeftMm)));
  const marginRightMm = Math.max(0, Math.min(15, Number(raw.marginRightMm ?? base.marginRightMm)));
  const paperFeedLines = Math.max(0, Math.min(12, Math.round(Number(raw.paperFeedLines ?? base.paperFeedLines))));
  const headerSpacingMm = Math.max(0, Math.min(15, Number(raw.headerSpacingMm ?? base.headerSpacingMm)));
  const textAlignment =
    raw.textAlignment === 'center' || raw.textAlignment === 'right' ? raw.textAlignment : 'left';
  const arabicCodePage: EpsonTmU220ArabicCodePage =
    raw.arabicCodePage === 'WPC1256' || raw.arabicCodePage === 'GRAPHICS_FALLBACK'
      ? raw.arabicCodePage
      : 'PC864';

  return {
    paperWidthMm,
    hardwareFont,
    fontSizePx,
    boldEnabled: raw.boldEnabled !== false,
    doubleWidth: Boolean(raw.doubleWidth),
    doubleHeight: Boolean(raw.doubleHeight),
    lineSpacingMm: Math.round(lineSpacingMm * 100) / 100,
    characterSpacingDots,
    marginTopMm,
    marginLeftMm,
    marginRightMm,
    textAlignment,
    paperFeedLines,
    autoCut: raw.autoCut !== false,
    bilingualArabicEnglish: raw.bilingualArabicEnglish !== false,
    arabicCodePage,
    headerSpacingMm,
    footerText: typeof raw.footerText === 'string' ? raw.footerText : base.footerText,
    connectionMode:
      raw.connectionMode === 'webusb' ||
      raw.connectionMode === 'webserial' ||
      raw.connectionMode === 'local_bridge' ||
      raw.connectionMode === 'lan_tcp' ||
      raw.connectionMode === 'wifi_tcp'
        ? raw.connectionMode
        : 'browser_driver',
    localBridgeUrl: raw.localBridgeUrl || base.localBridgeUrl,
    ipAddress: typeof raw.ipAddress === 'string' ? raw.ipAddress.trim().slice(0, 64) : '',
    port:
      Number.isInteger(Number(raw.port)) && Number(raw.port) >= 1 && Number(raw.port) <= 65535
        ? Number(raw.port)
        : DEFAULT_NETWORK_PRINTER_PORT,
    silentPrint: Boolean(raw.silentPrint),
  };
}

/**
 * Returns official Epson TM-U220 printable columns based on paper width (76mm / 69.5mm / 57.5mm),
 * hardware font (Font A 9x9 dots vs Font B 7x9 dots), character spacing, and double-width flag.
 */
export function getEpsonTmU220Columns(config: EpsonTmU220HardwareConfig): number {
  let baseCols = 33;
  if (config.paperWidthMm === 76) {
    baseCols = config.hardwareFont === 'FONT_B' ? 40 : 33;
  } else if (config.paperWidthMm === 69.5) {
    baseCols = config.hardwareFont === 'FONT_B' ? 36 : 30;
  } else {
    // 57.5mm
    baseCols = config.hardwareFont === 'FONT_B' ? 30 : 25;
  }

  if (config.characterSpacingDots > 0) {
    const baseDots = config.hardwareFont === 'FONT_B' ? 9 : 12;
    baseCols = Math.max(16, Math.floor((baseCols * baseDots) / (baseDots + config.characterSpacingDots)));
  }

  if (config.doubleWidth) {
    baseCols = Math.max(10, Math.floor(baseCols / 2));
  }

  return baseCols;
}

/**
 * Wraps long product names or text cleanly at word boundaries without cutting off or overlapping right-side totals.
 */
export function wrapReceiptText(text: string, maxWidth: number): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  if (maxWidth <= 4 || clean.length <= maxWidth) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxWidth) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxWidth) {
        lines.push(word.slice(i, i + maxWidth));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Formats a two-column receipt row (e.g., Item Description on left, Amount on right)
 * ensuring long descriptions wrap cleanly across lines and never collide with or truncate the amount.
 */
export function formatTwoColumnEscPosRow(
  leftText: string,
  rightText: string,
  totalColumns: number
): string[] {
  const safeCols = Math.max(20, totalColumns);
  const cleanRight = (rightText || '').trim();
  const cleanLeft = (leftText || '').trim();

  if (!cleanRight) {
    return wrapReceiptText(cleanLeft, safeCols);
  }

  const minGap = 2;
  const maxLeftWidth = Math.max(8, safeCols - cleanRight.length - minGap);
  const wrappedLeft = wrapReceiptText(cleanLeft, maxLeftWidth);

  return wrappedLeft.map((line, idx) => {
    if (idx === wrappedLeft.length - 1) {
      const spaces = Math.max(1, safeCols - line.length - cleanRight.length);
      return `${line}${' '.repeat(spaces)}${cleanRight}`;
    }
    return line;
  });
}

export function containsArabicScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text || '');
}

/**
 * Contextual Arabic letter table for CP864 / WPC1256 ESC/POS printers:
 * Maps base Unicode Arabic letters (0x0621..0x064A) to Windows-1256 / CP864 single-byte values
 * with visual RTL reversal so hardware impact printers with Arabic ROM print readable script.
 */
const WPC1256_ARABIC_MAP: Record<number, number> = {
  0x0621: 0xc1, // Hamza
  0x0622: 0xc2, // Alef Madda
  0x0623: 0xc3, // Alef Hamza Above
  0x0624: 0xc4, // Waw Hamza
  0x0625: 0xc5, // Alef Hamza Below
  0x0626: 0xc6, // Yeh Hamza
  0x0627: 0xc7, // Alef
  0x0628: 0xc8, // Beh
  0x0629: 0xc9, // Teh Marbuta
  0x062a: 0xca, // Teh
  0x062b: 0xcb, // Theh
  0x062c: 0xcc, // Jeem
  0x062d: 0xcd, // Hah
  0x062e: 0xce, // Khah
  0x062f: 0xcf, // Dal
  0x0630: 0xd0, // Thal
  0x0631: 0xd1, // Reh
  0x0632: 0xd2, // Zain
  0x0633: 0xd3, // Seen
  0x0634: 0xd4, // Sheen
  0x0635: 0xd5, // Sad
  0x0636: 0xd6, // Dad
  0x0637: 0xd8, // Tah
  0x0638: 0xd9, // Zah
  0x0639: 0xda, // Ain
  0x063a: 0xdb, // Ghain
  0x0640: 0xdc, // Tatweel
  0x0641: 0xdd, // Feh
  0x0642: 0xde, // Qaf
  0x0643: 0xdf, // Kaf
  0x0644: 0xe1, // Lam
  0x0645: 0xe3, // Meem
  0x0646: 0xe4, // Noon
  0x0647: 0xe5, // Heh
  0x0648: 0xe6, // Waw
  0x0649: 0xec, // Alef Maksura
  0x064a: 0xed, // Yeh
  0x0660: 0x30,
  0x0661: 0x31,
  0x0662: 0x32,
  0x0663: 0x33,
  0x0664: 0x34,
  0x0665: 0x35,
  0x0666: 0x36,
  0x0667: 0x37,
  0x0668: 0x38,
  0x0669: 0x39,
};

export function encodeLineForEscPos(
  line: string,
  arabicCodePage: EpsonTmU220ArabicCodePage
): number[] {
  const bytes: number[] = [];
  if (!containsArabicScript(line)) {
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      bytes.push(code >= 0x20 && code <= 0x7e ? code : 0x20);
    }
    return bytes;
  }

  if (arabicCodePage === 'GRAPHICS_FALLBACK') {
    // When raw ESC/POS stream is used on a non-Arabic ROM unit, strip non-ASCII to avoid garbage bytes;
    // the OS/Browser Driver path renders full shaped Arabic natively.
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i);
      if (code >= 0x20 && code <= 0x7e) {
        bytes.push(code);
      }
    }
    return bytes;
  }

  // Visual RTL ordering for single-byte Arabic code pages (PC864 / WPC1256)
  const chars = Array.from(line).reverse();
  for (const ch of chars) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (WPC1256_ARABIC_MAP[code] !== undefined) {
      bytes.push(WPC1256_ARABIC_MAP[code]);
    } else {
      bytes.push(0x20);
    }
  }
  return bytes;
}

export interface EscPosReceiptItem {
  nameEn: string;
  nameAr?: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  total: number;
  imeiOrSerial?: string;
  warranty?: string;
}

export interface EscPosReceiptPayload {
  shopNameEn: string;
  shopNameAr?: string;
  branchAddress: string;
  branchAddressAr?: string;
  branchPhone: string;
  crNumber?: string;
  documentTitleEn: string;
  documentTitleAr?: string;
  /** Optional copy banner printed under the document title (e.g. "CUSTOMER COPY" or "SHOP COPY") */
  copyLabel?: string;
  documentNumber: string;
  dateStr: string;
  timeStr?: string;
  partyLabel: string;
  partyLabelAr?: string;
  partyName: string;
  partyPhone?: string;
  staffName?: string;
  currency: string;
  items: EscPosReceiptItem[];
  totalQty: number;
  subTotal: number;
  discount: number;
  grandTotal: number;
  paidAmount?: number;
  balanceDue?: number;
  paymentMethod?: string;
  /** Customer Copy only: clean payment amount given/swiped by customer (no shop fees/deductions) */
  customerCardPayment?: {
    cardSwiped: number;
    cashPaid?: number;
    totalGiven: number;
  };
  /** Shop Copy only: full ATM/POS settlement breakdown (total taken, amount cut, service charge, shop net) */
  cardBreakdown?: {
    gross: number;
    cashPart?: number;
    totalTaken?: number;
    feePct: number;
    feeAmt: number;
    serviceAmt?: number;
    tipsAmt?: number;
    tipsRecipient?: string;
    manualAdj?: number;
    totalDeduction?: number;
    netReceived: number;
  };
  footerText?: string;
  /** Optional small footer reprint stamp printed only when sales receipt is reprinted >= 3 days (>= 72h) after original creation */
  reprintFooter?: {
    label?: string;
    timestamp: string;
  };
}

/**
 * Generates native Epson TM-U220 ESC/POS command bytes and a human-readable command trace.
 * Uses only genuine Epson TM-U220 ESC/POS commands:
 * - ESC @ (Initialize)
 * - ESC t n (Character code table)
 * - ESC ! n (Font A 9x9 / Font B 7x9, Bold, Double Height, Double Width)
 * - GS ! n (Character size)
 * - ESC E n (Emphasized/Bold ON/OFF)
 * - ESC 2 / ESC 3 n (Line spacing: 4.23mm default 1/6 inch or custom n/144 inch)
 * - ESC SP n (Character spacing)
 * - ESC a n (Alignment: 0=Left, 1=Center, 2=Right)
 * - ESC J n / ESC d n (Paper feed)
 * - GS V 66 0 (Auto-cutter partial cut)
 */
export function buildEpsonTmU220EscPosDocument(
  payload: EscPosReceiptPayload,
  rawConfig?: Partial<EpsonTmU220HardwareConfig>
): {
  bytes: Uint8Array;
  commandTrace: string[];
  columns: number;
  textPreviewLines: string[];
} {
  const cfg = sanitizeEpsonTmU220Config(rawConfig);
  const cols = getEpsonTmU220Columns(cfg);
  const out: number[] = [];
  const trace: string[] = [];
  const previewLines: string[] = [];

  const pushBytes = (...b: number[]) => {
    out.push(...b);
  };

  const pushLine = (text: string) => {
    previewLines.push(text);
    const encoded = encodeLineForEscPos(text, cfg.arabicCodePage);
    if (encoded.length > 0) {
      out.push(...encoded);
      out.push(0x0a); // LF
    }
  };

  const separator = (char = '-') => char.repeat(cols);

  // 1. ESC @ - Initialize printer
  pushBytes(0x1b, 0x40);
  trace.push('ESC @ (0x1B 0x40) — Initialize Epson TM-U220');

  // 2. ESC t n - Select Character Code Table
  if (cfg.bilingualArabicEnglish && cfg.arabicCodePage === 'PC864') {
    pushBytes(0x1b, 0x74, 37); // Page 37 (PC864 Arabic on Epson TM series)
    trace.push('ESC t 37 (0x1B 0x74 0x25) — Select PC864 Arabic Code Table');
  } else if (cfg.bilingualArabicEnglish && cfg.arabicCodePage === 'WPC1256') {
    pushBytes(0x1b, 0x74, 50); // Page 50 (Windows-1256 Arabic)
    trace.push('ESC t 50 (0x1B 0x74 0x32) — Select WPC1256 Arabic Code Table');
  } else {
    pushBytes(0x1b, 0x74, 0); // Page 0 (PC437 USA/Standard Europe)
    trace.push('ESC t 0 (0x1B 0x74 0x00) — Select PC437 Standard ASCII Table');
  }

  // 3. ESC 2 or ESC 3 n - Line Spacing
  if (Math.abs(cfg.lineSpacingMm - 4.23) < 0.08) {
    pushBytes(0x1b, 0x32);
    trace.push('ESC 2 (0x1B 0x32) — Default 1/6 inch (4.23mm) Line Spacing');
  } else {
    const nUnits = Math.max(18, Math.min(120, Math.round((cfg.lineSpacingMm / 25.4) * 144)));
    pushBytes(0x1b, 0x33, nUnits);
    trace.push(`ESC 3 ${nUnits} (0x1B 0x33) — Custom Line Spacing (${cfg.lineSpacingMm}mm)`);
  }

  // 4. ESC SP n - Right-side character spacing
  pushBytes(0x1b, 0x20, cfg.characterSpacingDots);
  trace.push(`ESC SP ${cfg.characterSpacingDots} (0x1B 0x20) — Character Spacing ${cfg.characterSpacingDots} dots`);

  // 5. ESC ! n & ESC M n - Hardware Font A (9x9) vs Font B (7x9) + Bold + Double Width/Height
  const fontBit = cfg.hardwareFont === 'FONT_B' ? 0x01 : 0x00;
  const boldBit = cfg.boldEnabled ? 0x08 : 0x00;
  const dhBit = cfg.doubleHeight ? 0x10 : 0x00;
  const dwBit = cfg.doubleWidth ? 0x20 : 0x00;
  const modeByte = fontBit | boldBit | dhBit | dwBit;
  pushBytes(0x1b, 0x21, modeByte);
  trace.push(
    `ESC ! 0x${modeByte.toString(16).padStart(2, '0').toUpperCase()} — ${
      cfg.hardwareFont === 'FONT_B' ? 'Font B (7x9 dots)' : 'Font A (9x9 dots)'
    }, Bold=${cfg.boldEnabled ? 'ON' : 'OFF'}, DoubleW=${cfg.doubleWidth ? 'ON' : 'OFF'}, DoubleH=${cfg.doubleHeight ? 'ON' : 'OFF'}`
  );

  // 6. GS ! n - Character size register
  const gsSizeByte = (cfg.doubleWidth ? 0x10 : 0x00) | (cfg.doubleHeight ? 0x01 : 0x00);
  pushBytes(0x1d, 0x21, gsSizeByte);
  trace.push(`GS ! 0x${gsSizeByte.toString(16).padStart(2, '0').toUpperCase()} — Character Size Register`);

  // 7. ESC E n - Emphasized mode
  pushBytes(0x1b, 0x45, cfg.boldEnabled ? 1 : 0);
  trace.push(`ESC E ${cfg.boldEnabled ? 1 : 0} (0x1B 0x45) — Bold Emphasized Mode`);

  // 8. Top Margin / Header Spacing feed (ESC J n)
  const topFeedUnits = Math.max(0, Math.round(((cfg.marginTopMm + cfg.headerSpacingMm) / 25.4) * 144));
  if (topFeedUnits > 0) {
    pushBytes(0x1b, 0x4a, Math.min(255, topFeedUnits));
    trace.push(`ESC J ${Math.min(255, topFeedUnits)} (0x1B 0x4A) — Top & Header Spacing Feed`);
  }

  // 9. Centered Shop Header (ESC a 1)
  pushBytes(0x1b, 0x61, 1);
  trace.push('ESC a 1 (0x1B 0x61 0x01) — Center Alignment (Masthead)');

  pushLine(payload.shopNameEn);
  if (cfg.bilingualArabicEnglish && payload.shopNameAr && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine(payload.shopNameAr);
  }
  if (payload.branchAddress) pushLine(payload.branchAddress);
  if (cfg.bilingualArabicEnglish && payload.branchAddressAr && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine(payload.branchAddressAr);
  }
  if (payload.branchPhone) pushLine(`Mob No: ${payload.branchPhone}`);
  if (payload.crNumber) pushLine(`CR: ${payload.crNumber}`);

  pushLine(separator('-'));
  if (cfg.bilingualArabicEnglish && payload.documentTitleAr && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine(payload.documentTitleAr);
  }
  pushLine(payload.documentTitleEn);
  if (payload.copyLabel) {
    pushLine(`*** ${payload.copyLabel.toUpperCase()} ***`);
  }
  pushLine(separator('-'));

  // 10. Body Alignment (ESC a n)
  const alignByte = cfg.textAlignment === 'center' ? 1 : cfg.textAlignment === 'right' ? 2 : 0;
  pushBytes(0x1b, 0x61, alignByte);
  trace.push(`ESC a ${alignByte} (0x1B 0x61) — Body Alignment (${cfg.textAlignment.toUpperCase()})`);

  pushLine(`No.   : ${payload.documentNumber}`);
  pushLine(`Date  : ${payload.dateStr}${payload.timeStr ? ` ${payload.timeStr}` : ''}`);
  pushLine(`${payload.partyLabel.padEnd(5, ' ')} : ${payload.partyName}`);
  if (payload.partyPhone !== undefined) {
    pushLine(`Phone : ${payload.partyPhone || ''}`);
  }
  if (payload.staffName) {
    pushLine(`Staff : ${payload.staffName}`);
  }

  pushLine(separator('-'));
  for (const row of formatTwoColumnEscPosRow('Item Description', 'Amount', cols)) {
    pushLine(row);
  }
  pushLine(separator('-'));

  // 11. Items with clean word-wrap and non-overlapping totals
  for (const item of payload.items) {
    for (const line of wrapReceiptText(item.nameEn.toUpperCase(), cols)) {
      pushLine(line);
    }
    if (cfg.bilingualArabicEnglish && item.nameAr && item.nameAr !== item.nameEn && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
      for (const arLine of wrapReceiptText(item.nameAr, cols)) {
        pushLine(arLine);
      }
    }
    if (item.imeiOrSerial) {
      pushLine(`IMEI/SN: ${item.imeiOrSerial}`);
    }
    const cleanW = String(item.warranty || '').trim();
    if (
      cleanW &&
      !/^(no\s*warranty|none|n\/?a|0(\s*(days?|months?|years?))?|-|بدون\s*ضمان)$/i.test(cleanW)
    ) {
      pushLine(`Warranty: ${cleanW}`);
    }
    const unitStr = item.unit || 'PCS';
    const priceClean = item.unitPrice % 1 === 0 ? item.unitPrice.toFixed(0) : item.unitPrice.toFixed(2);
    const qtyPriceLeft = `  ${item.quantity} ${unitStr} @ ${priceClean}`;
    const totalRight = item.total.toFixed(2);
    for (const row of formatTwoColumnEscPosRow(qtyPriceLeft, totalRight, cols)) {
      pushLine(row);
    }
  }

  pushLine(separator('-'));

  // 12. Totals Summary
  for (const row of formatTwoColumnEscPosRow('Total Qty :', String(payload.totalQty), cols)) {
    pushLine(row);
  }
  for (const row of formatTwoColumnEscPosRow('Sub Total :', payload.subTotal.toFixed(2), cols)) {
    pushLine(row);
  }
  for (const row of formatTwoColumnEscPosRow('Discount  :', payload.discount.toFixed(2), cols)) {
    pushLine(row);
  }
  for (const row of formatTwoColumnEscPosRow('Total     :', `${payload.grandTotal.toFixed(2)}`, cols)) {
    pushLine(row);
  }

  if (payload.customerCardPayment) {
    // Customer Copy: show ONLY clean payment amount given/swiped by customer (strictly no shop deductions/fees)
    pushLine(separator('-'));
    for (const row of formatTwoColumnEscPosRow(
      'Card / ATM Paid:',
      `${payload.currency} ${payload.customerCardPayment.cardSwiped.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
    if ((payload.customerCardPayment.cashPaid || 0) > 0) {
      for (const row of formatTwoColumnEscPosRow(
        'Cash Paid :',
        `${payload.currency} ${(payload.customerCardPayment.cashPaid || 0).toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
      for (const row of formatTwoColumnEscPosRow(
        'Total Paid:',
        `${payload.currency} ${payload.customerCardPayment.totalGiven.toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
    }
    if (typeof payload.balanceDue === 'number' && payload.balanceDue > 0) {
      for (const row of formatTwoColumnEscPosRow('Balance   :', payload.balanceDue.toFixed(2), cols)) {
        pushLine(row);
      }
    }
  } else {
    if (typeof payload.paidAmount === 'number') {
      const paidLabel = payload.paymentMethod ? `Paid (${payload.paymentMethod.toUpperCase()}):` : 'Paid      :';
      for (const row of formatTwoColumnEscPosRow(paidLabel, payload.paidAmount.toFixed(2), cols)) {
        pushLine(row);
      }
    }
    if (typeof payload.balanceDue === 'number' && payload.balanceDue > 0) {
      for (const row of formatTwoColumnEscPosRow('Balance   :', payload.balanceDue.toFixed(2), cols)) {
        pushLine(row);
      }
    }
  }

  if (payload.cardBreakdown) {
    const totalTaken =
      payload.cardBreakdown.totalTaken !== undefined
        ? payload.cardBreakdown.totalTaken
        : payload.cardBreakdown.gross + (payload.cardBreakdown.cashPart || 0);
    const serviceAmt = payload.cardBreakdown.serviceAmt ?? 0;
    const tipsAmt = payload.cardBreakdown.tipsAmt ?? 0;
    const tipsRecipient = (payload.cardBreakdown.tipsRecipient || '').trim();
    const manualAdj = payload.cardBreakdown.manualAdj ?? 0;
    const totalDeduction =
      payload.cardBreakdown.totalDeduction !== undefined
        ? payload.cardBreakdown.totalDeduction
        : Number((payload.cardBreakdown.feeAmt + serviceAmt + tipsAmt + manualAdj).toFixed(2));

    pushLine(separator('-'));
    pushLine('ATM / POS SETTLEMENT (SHOP COPY)');
    if ((payload.cardBreakdown.cashPart || 0) > 0) {
      for (const row of formatTwoColumnEscPosRow(
        'Card Swiped:',
        `${payload.currency} ${payload.cardBreakdown.gross.toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
      for (const row of formatTwoColumnEscPosRow(
        'Cash Taken:',
        `${payload.currency} ${(payload.cardBreakdown.cashPart || 0).toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
    }
    for (const row of formatTwoColumnEscPosRow(
      'Total Taken:',
      `${payload.currency} ${totalTaken.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
    for (const row of formatTwoColumnEscPosRow(
      `Amount Cut (${payload.cardBreakdown.feePct}%):`,
      `-${payload.currency} ${payload.cardBreakdown.feeAmt.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
    for (const row of formatTwoColumnEscPosRow(
      'Service Charge:',
      `-${payload.currency} ${serviceAmt.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
    if (tipsAmt > 0) {
      const tipsLabel = tipsRecipient ? `Tips (${tipsRecipient}):` : 'Tips:';
      for (const row of formatTwoColumnEscPosRow(
        tipsLabel,
        `-${payload.currency} ${tipsAmt.toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
    }
    if (Math.abs(manualAdj) > 0.001) {
      const adjSign = manualAdj > 0 ? '-' : '+';
      for (const row of formatTwoColumnEscPosRow(
        'Adjustment:',
        `${adjSign}${payload.currency} ${Math.abs(manualAdj).toFixed(2)}`,
        cols
      )) {
        pushLine(row);
      }
    }
    for (const row of formatTwoColumnEscPosRow(
      'Total Deducted:',
      `-${payload.currency} ${totalDeduction.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
    for (const row of formatTwoColumnEscPosRow(
      'Shop Net  :',
      `${payload.currency} ${payload.cardBreakdown.netReceived.toFixed(2)}`,
      cols
    )) {
      pushLine(row);
    }
  }

  pushLine(separator('-'));

  // 13. Centered Footer (ESC a 1)
  pushBytes(0x1b, 0x61, 1);
  const footer = (payload.footerText ?? cfg.footerText) || 'Thank you & visit again';
  for (const line of wrapReceiptText(footer, cols)) {
    pushLine(line);
  }
  // Small compact Font B footer (optional >=3-day REPRINT stamp + credit footer)
  pushBytes(0x1b, 0x21, 0x01);
  pushBytes(0x1b, 0x45, 0);
  if (payload.reprintFooter?.timestamp) {
    const fontBCols = cfg.paperWidthMm === 57.5 ? 30 : cfg.paperWidthMm === 69.5 ? 36 : 40;
    pushLine(payload.reprintFooter.label || 'REPRINT');
    for (const rLine of wrapReceiptText(payload.reprintFooter.timestamp, fontBCols)) {
      pushLine(rLine);
    }
  }
  pushLine('Power by Billing App');
  pushLine('Create by Jahangir');
  pushBytes(0x1b, 0x21, modeByte);
  pushBytes(0x1b, 0x45, cfg.boldEnabled ? 1 : 0);
  pushLine(separator('-'));

  // 14. ESC d n - Feed paper lines
  if (cfg.paperFeedLines > 0) {
    pushBytes(0x1b, 0x64, cfg.paperFeedLines);
    trace.push(`ESC d ${cfg.paperFeedLines} (0x1B 0x64) — Feed ${cfg.paperFeedLines} Lines`);
  }

  // 15. GS V 66 0 - Auto Cut (TM-U220A/B)
  if (cfg.autoCut) {
    pushBytes(0x1d, 0x56, 0x42, 0x00);
    trace.push('GS V 66 0 (0x1D 0x56 0x42 0x00) — Partial Paper Cut');
  }

  return {
    bytes: new Uint8Array(out),
    commandTrace: trace,
    columns: cols,
    textPreviewLines: previewLines,
  };
}

/**
 * Generates a combined Dual-Copy Epson TM-U220 ESC/POS stream for ATM / POS card payments:
 * Copy 1 (Customer Copy — clean payment amount only) -> Feed & Auto-Cut -> Copy 2 (Shop Copy — deductions, service charge, total taken & shop net).
 */
export function buildEpsonTmU220DualCopyEscPosDocument(
  customerPayload: EscPosReceiptPayload,
  shopPayload: EscPosReceiptPayload,
  rawConfig?: Partial<EpsonTmU220HardwareConfig>
): {
  bytes: Uint8Array;
  commandTrace: string[];
  columns: number;
  textPreviewLines: string[];
} {
  const customerDoc = buildEpsonTmU220EscPosDocument(
    {
      ...customerPayload,
      copyLabel: customerPayload.copyLabel || 'CUSTOMER COPY',
      cardBreakdown: undefined,
    },
    rawConfig
  );
  const shopDoc = buildEpsonTmU220EscPosDocument(
    {
      ...shopPayload,
      copyLabel: shopPayload.copyLabel || 'SHOP COPY',
      customerCardPayment: undefined,
    },
    rawConfig
  );

  const combined = new Uint8Array(customerDoc.bytes.length + shopDoc.bytes.length);
  combined.set(customerDoc.bytes, 0);
  combined.set(shopDoc.bytes, customerDoc.bytes.length);

  return {
    bytes: combined,
    commandTrace: [
      '=== COPY 1: CUSTOMER COPY ===',
      ...customerDoc.commandTrace,
      '=== COPY 2: SHOP COPY ===',
      ...shopDoc.commandTrace,
    ],
    columns: customerDoc.columns,
    textPreviewLines: [
      ...customerDoc.textPreviewLines,
      '='.repeat(customerDoc.columns),
      ...shopDoc.textPreviewLines,
    ],
  };
}

/**
 * Generates the official Epson TM-U220 Hardware Verification Test Print
 * demonstrating: Shop Name, English Text, Arabic Text (where supported),
 * Font A (9x9) and Font B (7x9) samples, Normal/Bold/Double Width/Double Height formatting,
 * Sample Price, Sample Total, selected Paper Width, and selected Printer Font.
 */
export function buildEpsonTmU220TestPrintEscPos(
  shopNameEn: string,
  shopNameAr: string,
  branchAddress: string,
  branchPhone: string,
  rawConfig?: Partial<EpsonTmU220HardwareConfig>
): {
  bytes: Uint8Array;
  commandTrace: string[];
  columns: number;
  textPreviewLines: string[];
} {
  const cfg = sanitizeEpsonTmU220Config(rawConfig);
  const cols = getEpsonTmU220Columns(cfg);
  const out: number[] = [];
  const trace: string[] = [];
  const preview: string[] = [];

  const pushBytes = (...b: number[]) => out.push(...b);
  const pushLine = (text: string) => {
    preview.push(text);
    const enc = encodeLineForEscPos(text, cfg.arabicCodePage);
    out.push(...enc, 0x0a);
  };
  const sep = () => '-'.repeat(cols);

  // ESC @
  pushBytes(0x1b, 0x40);
  trace.push('ESC @ (0x1B 0x40) — Initialize Epson TM-U220');

  // ESC t n
  const tableByte =
    cfg.bilingualArabicEnglish && cfg.arabicCodePage === 'PC864'
      ? 37
      : cfg.bilingualArabicEnglish && cfg.arabicCodePage === 'WPC1256'
      ? 50
      : 0;
  pushBytes(0x1b, 0x74, tableByte);
  trace.push(`ESC t ${tableByte} — Code Table (${cfg.arabicCodePage})`);

  // Line Spacing ESC 2 / ESC 3
  if (Math.abs(cfg.lineSpacingMm - 4.23) < 0.08) {
    pushBytes(0x1b, 0x32);
    trace.push('ESC 2 — 4.23mm (1/6 inch) Line Spacing');
  } else {
    const nUnits = Math.max(18, Math.min(120, Math.round((cfg.lineSpacingMm / 25.4) * 144)));
    pushBytes(0x1b, 0x33, nUnits);
    trace.push(`ESC 3 ${nUnits} — ${cfg.lineSpacingMm}mm Line Spacing`);
  }

  // Character spacing ESC SP n
  pushBytes(0x1b, 0x20, cfg.characterSpacingDots);
  trace.push(`ESC SP ${cfg.characterSpacingDots} — Character Spacing`);

  // Center Masthead (ESC a 1)
  pushBytes(0x1b, 0x61, 1);
  if (cfg.bilingualArabicEnglish && shopNameAr && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine(shopNameAr);
  }
  pushBytes(0x1b, 0x45, 1); // Bold ON
  pushLine(shopNameEn);
  pushBytes(0x1b, 0x45, cfg.boldEnabled ? 1 : 0);
  if (branchAddress) pushLine(branchAddress);
  if (branchPhone) pushLine(`Mob No: ${branchPhone}`);
  pushLine(sep());
  if (cfg.bilingualArabicEnglish && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine('الفاتورة النقدية');
  }
  pushLine('EPSON TM-U220 TEST PRINT');
  pushLine(sep());

  // Left align hardware specs
  pushBytes(0x1b, 0x61, 0);
  pushLine(`Paper Width  : ${cfg.paperWidthMm}mm (${cols} cols)`);
  pushLine(`Printer Font : ${cfg.hardwareFont === 'FONT_B' ? 'Font B (7x9 dots)' : 'Font A (9x9 dots)'}`);
  pushLine(`Line Spacing : ${cfg.lineSpacingMm}mm (ESC 2/3)`);
  pushLine(`Char Spacing : ${cfg.characterSpacingDots} dots (ESC SP)`);
  pushLine(sep());

  // Hardware Font A (9x9) Sample
  pushBytes(0x1b, 0x21, 0x00);
  trace.push('ESC ! 0x00 — Font A (9x9 dots) Normal Sample');
  pushLine('FONT A (9x9 DOTS): ABCDEFG 12345');

  // Hardware Font B (7x9) Sample
  pushBytes(0x1b, 0x21, 0x01);
  trace.push('ESC ! 0x01 — Font B (7x9 dots) Compact Sample');
  pushLine('FONT B (7x9 DOTS): ABCDEFGHIJKLM 12345');

  // Restore configured font & show Normal / Bold / Double Width / Double Height
  const baseFontBit = cfg.hardwareFont === 'FONT_B' ? 0x01 : 0x00;

  pushBytes(0x1b, 0x21, baseFontBit);
  pushBytes(0x1b, 0x45, 0);
  pushLine('STYLE 1: NORMAL IMPACT TEXT');

  pushBytes(0x1b, 0x45, 1);
  trace.push('ESC E 1 — Bold Emphasized Sample');
  pushLine('STYLE 2: BOLD EMPHASIZED (ESC E 1)');

  pushBytes(0x1b, 0x21, baseFontBit | 0x20);
  trace.push('ESC ! +0x20 — Double Width Sample');
  pushLine('DBL WIDTH');

  pushBytes(0x1b, 0x21, baseFontBit | 0x10);
  trace.push('ESC ! +0x10 — Double Height Sample');
  pushLine('DOUBLE HEIGHT SAMPLE');

  // Restore configured active mode
  const activeMode =
    baseFontBit |
    (cfg.boldEnabled ? 0x08 : 0x00) |
    (cfg.doubleHeight ? 0x10 : 0x00) |
    (cfg.doubleWidth ? 0x20 : 0x00);
  pushBytes(0x1b, 0x21, activeMode);
  pushBytes(0x1b, 0x45, cfg.boldEnabled ? 1 : 0);

  pushLine(sep());
  for (const r of formatTwoColumnEscPosRow('Item Description', 'Amount', cols)) pushLine(r);
  pushLine(sep());
  pushLine('REMOTE TCL BIG');
  if (cfg.bilingualArabicEnglish && cfg.arabicCodePage !== 'GRAPHICS_FALLBACK') {
    pushLine('جهاز تحكم عن بعد كبير');
  }
  for (const r of formatTwoColumnEscPosRow('  1 PCS @ 11', '11.00', cols)) pushLine(r);
  pushLine(sep());
  for (const r of formatTwoColumnEscPosRow('Total Qty :', '1', cols)) pushLine(r);
  for (const r of formatTwoColumnEscPosRow('Sub Total :', '11.00', cols)) pushLine(r);
  for (const r of formatTwoColumnEscPosRow('Discount  :', '0.00', cols)) pushLine(r);
  for (const r of formatTwoColumnEscPosRow('Total     :', '11.00', cols)) pushLine(r);
  pushLine(sep());

  pushBytes(0x1b, 0x61, 1);
  pushLine(cfg.footerText || 'Thank you & visit again');
  pushBytes(0x1b, 0x21, 0x01);
  pushBytes(0x1b, 0x45, 0);
  pushLine('Power by Billing App');
  pushLine('Create by Jahangir');
  pushBytes(0x1b, 0x21, activeMode);
  pushBytes(0x1b, 0x45, cfg.boldEnabled ? 1 : 0);
  pushLine(sep());

  if (cfg.paperFeedLines > 0) {
    pushBytes(0x1b, 0x64, cfg.paperFeedLines);
  }
  if (cfg.autoCut) {
    pushBytes(0x1d, 0x56, 0x42, 0x00);
  }

  return {
    bytes: new Uint8Array(out),
    commandTrace: trace,
    columns: cols,
    textPreviewLines: preview,
  };
}

// Direct ESC/POS hardware dispatch and browser print only (zero file downloads)

/**
 * Dispatches raw ESC/POS bytes to an Epson TM-U220 via WebUSB (Vendor 0x04B8),
 * WebSerial, or Local HTTP ESC/POS Bridge when hardware transport is selected.
 */
export async function dispatchEpsonTmU220EscPos(
  bytes: Uint8Array,
  config: EpsonTmU220HardwareConfig
): Promise<{ ok: boolean; transport: string; message: string }> {
  if (config.connectionMode === 'webusb') {
    const nav = navigator as any;
    if (!nav.usb) {
      return {
        ok: false,
        transport: 'webusb',
        message: 'WebUSB is not available in this browser. Use Browser OS Driver or Local Bridge.',
      };
    }
    try {
      const device = await nav.usb.requestDevice({
        filters: [{ vendorId: 0x04b8 }], // Seiko Epson Corp.
      });
      await device.open();
      if (device.configuration === null) {
        await device.selectConfiguration(1);
      }
      const iface = device.configuration.interfaces[0];
      await device.claimInterface(iface.interfaceNumber);
      const outEndpoint = iface.alternate.endpoints.find((e: any) => e.direction === 'out');
      if (!outEndpoint) {
        throw new Error('No USB OUT endpoint found on Epson TM-U220.');
      }
      await device.transferOut(outEndpoint.endpointNumber, bytes);
      return {
        ok: true,
        transport: 'webusb',
        message: `Sent ${bytes.byteLength} ESC/POS bytes to Epson TM-U220 via WebUSB.`,
      };
    } catch (err: any) {
      return {
        ok: false,
        transport: 'webusb',
        message: err?.message || 'WebUSB connection to Epson TM-U220 cancelled or failed.',
      };
    }
  }

  if (config.connectionMode === 'webserial') {
    const nav = navigator as any;
    if (!nav.serial) {
      return {
        ok: false,
        transport: 'webserial',
        message: 'WebSerial is not available in this browser. Use Browser OS Driver.',
      };
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      const writer = port.writable.getWriter();
      await writer.write(bytes);
      writer.releaseLock();
      await port.close();
      return {
        ok: true,
        transport: 'webserial',
        message: `Sent ${bytes.byteLength} ESC/POS bytes to Epson TM-U220 via RS-232 Serial (9600 baud).`,
      };
    } catch (err: any) {
      return {
        ok: false,
        transport: 'webserial',
        message: err?.message || 'WebSerial transmission failed.',
      };
    }
  }

  if (config.connectionMode === 'local_bridge') {
    const url = (config.localBridgeUrl || 'http://127.0.0.1:9100/escpos').trim();
    try {
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: ab,
      });
      if (!res.ok) {
        throw new Error(`Local bridge returned HTTP ${res.status}`);
      }
      return {
        ok: true,
        transport: 'local_bridge',
        message: `Sent ${bytes.byteLength} ESC/POS bytes to Local Bridge (${url}).`,
      };
    } catch (err: any) {
      return {
        ok: false,
        transport: 'local_bridge',
        message: `Local ESC/POS bridge unreachable at ${url} (${err?.message || 'Network error'}).`,
      };
    }
  }

  if (config.connectionMode === 'lan_tcp' || config.connectionMode === 'wifi_tcp') {
    const modeLabel = config.connectionMode === 'wifi_tcp' ? 'Wi-Fi' : 'LAN';
    const targetIp = (config.ipAddress || '').trim();
    const targetPort = config.port || DEFAULT_NETWORK_PRINTER_PORT;
    const res = await sendRawBytesToNetworkPrinter({
      ipAddress: targetIp,
      port: targetPort,
      data: bytes,
      transportMode: config.connectionMode,
      protocol: 'escpos',
    });
    if (res.ok) {
      return {
        ok: true,
        transport: config.connectionMode,
        message: `Sent ${res.bytesSent} ESC/POS bytes to Epson TM-U220 via ${modeLabel} (${res.ipAddress}:${res.port}).`,
      };
    }
    return {
      ok: false,
      transport: config.connectionMode,
      message: `${modeLabel} printer error (${res.code}): ${res.message}`,
    };
  }

  return {
    ok: true,
    transport: 'browser_driver',
    message: 'Using OS / Browser Printer Driver spooler.',
  };
}
