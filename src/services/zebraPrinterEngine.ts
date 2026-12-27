import { ZebraGC420tConfig, ZebraMediaType, ZebraPrintMethod } from './zebraConfigService';
import { UNIFIED_LABEL_FONT_FAMILY } from '../components/BarcodeSvg';
import { cleanBarcodeSpecPart, sanitizeEnglishShopName } from '../utils/qrCode';
import { formatRamStorage } from '../utils/productSpecFormat';
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  sendRawBytesToNetworkPrinter,
  testNetworkPrinterConnection,
} from './networkPrintTransport';

export interface ZebraRenderableLabelItem {
  branchName?: string;
  nameEn: string;
  arabicName?: string;
  ram?: string;
  storage?: string;
  priceCode?: string;
  sellingPriceText?: string;
  currency?: string;
  distributorName?: string;
  barcode: string;
  itemCode?: string;
}

/**
 * High-clarity thermal font stacks with full Unicode fallback for English, Arabic (RTL joining),
 * Hindi & Nepali (Devanagari).
 */
export function resolveEnglishLabelFontStack(family?: string): string {
  const primary = family && family.trim() ? `'${family.trim()}'` : "'Tahoma'";
  return `${primary}, 'Tahoma', 'Arial', 'Noto Sans', 'Noto Sans Devanagari', 'Nirmala UI', 'Noto Sans Arabic', sans-serif`;
}

export function resolveArabicLabelFontStack(family?: string): string {
  const primary = family && family.trim() ? `'${family.trim()}'` : "'Tahoma'";
  return `${primary}, 'Tahoma', 'Arial', 'Noto Sans Arabic', 'Segoe UI', 'Noto Sans Devanagari', sans-serif`;
}

/**
 * Maps Print Density (1–5) and Print Method (DIRECT_THERMAL vs THERMAL_TRANSFER)
 * to 1-bit thermal monochrome luminance threshold (158–235).
 * Direct Thermal (^MTD) keeps full solid heat-burn density; Thermal Transfer (^MTT) trims
 * anti-aliased haloing slightly for razor-sharp wax/resin ribbon transfer on Zebra GC420t (203 DPI).
 */
export function resolveThermalMonochromeThreshold(
  printDensity?: number,
  printMethod?: ZebraPrintMethod
): number {
  const d = Math.max(1, Math.min(5, Math.round(Number(printDensity) || 3)));
  const base = Math.round(165 + (d - 1) * 17.5);
  if (printMethod === 'THERMAL_TRANSFER') {
    return Math.max(155, base - 6);
  }
  return base;
}

export type ZebraIssueCode =
  | 'NONE'
  | 'PRINTHEAD_OPEN'
  | 'MEDIA_OUT_OR_GAP'
  | 'RIBBON_OUT_OR_MODE_MISMATCH'
  | 'RIBBON_IN_DIRECT_THERMAL'
  | 'PAUSED'
  | 'PRINTER_DISCONNECTED'
  | 'UNKNOWN_ERROR';

export interface ZebraDiagnosticReport {
  checkedAt: string;
  connected: boolean;
  transport: string;
  rawResponse?: string;
  redSignalDetected: boolean;
  issues: {
    code: ZebraIssueCode;
    severity: 'ok' | 'warning' | 'error';
    title: string;
    detail: string;
    recommendedAction: string;
    autoFixable: boolean;
  }[];
}

export interface ZebraBrowserPrintDevice {
  name: string;
  uid: string;
  connection: string;
  deviceType: string;
  version?: number;
  provider?: string;
  manufacturer?: string;
}

export interface ZebraBrowserPrintDetection {
  available: boolean;
  baseUrl: string | null;
  device: ZebraBrowserPrintDevice | null;
  allPrinters: ZebraBrowserPrintDevice[];
  checkedAt: number;
  error: string | null;
}

export interface ZebraConnectionStatus {
  connected: boolean;
  transport:
    | 'windows_raw_usb'
    | 'zebra_browser_print'
    | 'browser_direct'
    | 'webusb'
    | 'webserial'
    | 'network_bridge'
    | 'lan_tcp'
    | 'wifi_tcp';
  deviceName: string;
  lastError: string | null;
}

export const ZEBRA_GC420T_DOTS_PER_MM = 8; // 203 DPI exact = 8 dpmm

export function mmToZebraDots(mm: number): number {
  return Math.max(8, Math.round(mm * ZEBRA_GC420T_DOTS_PER_MM));
}

export function getPrintMethodZpl(method: ZebraPrintMethod): string {
  return method === 'THERMAL_TRANSFER' ? '^MTT' : '^MTD';
}

export function getMediaTypeZpl(media: ZebraMediaType): string {
  if (media === 'BLACK_MARK') return '^MNM';
  if (media === 'CONTINUOUS') return '^MNN';
  return '^MNY';
}

export function getMediaModeZpl(cfg: ZebraGC420tConfig): string[] {
  const cutterActive = cfg.cutterMode !== 'NEVER' && cfg.tearDivisionMode === 'CUTTER';
  if (cutterActive || cfg.cutterMode === 'AFTER_EACH_LABEL') {
    return ['^MMC'];
  }
  if (cfg.tearDivisionMode === 'PEEL_OFF') {
    return ['^MMP'];
  }
  // Standard Tear-Off (^MMT) — never embed ~TA tilde commands inside ^XA...^XZ on Zebra GC420t
  return ['^MMT'];
}

export function getPrintDarknessZpl(cfg: ZebraGC420tConfig): string {
  const darknessStr = String(Math.max(0, Math.min(30, Math.round(cfg.darkness)))).padStart(2, '0');
  return `~SD${darknessStr}`;
}

/**
 * Per-label ZPL II format header emitted cleanly inside every ^XA...^XZ label block.
 * Avoids standalone empty ^XA...^XZ setup frames and avoids overriding ^ML during normal
 * print jobs, which eliminates Zebra GC420t gap-sensor Red LED faults on the 2nd label.
 */
function buildPerLabelSetupCommands(
  cfg: ZebraGC420tConfig,
  widthDots: number,
  heightDots: number
): string[] {
  const speed = Math.max(2, Math.min(4, Math.round(cfg.printSpeed)));
  // Clamp labelTopDots >= 0 during label print so top branch header is never clipped off-edge
  const safeLt = Math.max(0, Math.min(120, Math.round(cfg.labelTopDots || 0)));
  const ls = Math.max(-120, Math.min(120, Math.round(cfg.labelShiftDots || 0)));
  return [
    getPrintMethodZpl(cfg.printMethod),
    getMediaTypeZpl(cfg.mediaType),
    ...getMediaModeZpl(cfg),
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    `^LT${safeLt}`,
    `^LS${ls}`,
    `^PR${speed},${speed},${speed}`,
    '^LH0,0',
    '^PMN',
    '^PON',
  ];
}

/**
 * Generates exact Zebra GC420t (203 DPI / 8 dpmm) configuration / NVRAM setup block.
 * Tilde control commands (~SD, ~TA000) are placed strictly OUTSIDE ^XA...^XZ per ZPL II spec.
 */
export function buildZebraConfigZpl(cfg: ZebraGC420tConfig, saveToNvram = false): string {
  const pw = mmToZebraDots(cfg.widthMm);
  const ll = mmToZebraDots(cfg.heightMm);
  const gapMarkIn = Number.isFinite(cfg.gapMarkHeight) && cfg.gapMarkHeight > 0 ? cfg.gapMarkHeight : 0.12;
  const gapDots =
    cfg.mediaType === 'CONTINUOUS'
      ? 0
      : Math.max(8, Math.round(gapMarkIn * 203), Math.round(cfg.gapMm * ZEBRA_GC420T_DOTS_PER_MM));
  const speed = Math.max(2, Math.min(4, Math.round(cfg.printSpeed)));
  const lt = Math.max(0, Math.min(120, Math.round(cfg.labelTopDots || 0)));
  const ls = Math.max(-120, Math.min(120, Math.round(cfg.labelShiftDots || 0)));

  const lines = [
    getPrintDarknessZpl(cfg),
    '~TA000',
    '^XA',
    getPrintMethodZpl(cfg.printMethod),
    getMediaTypeZpl(cfg.mediaType),
    ...getMediaModeZpl(cfg),
    `^PW${pw}`,
    `^LL${ll}`,
    `^ML${Math.max(600, ll * 2 + gapDots)}`,
    `^LT${lt}`,
    `^LS${ls}`,
    `^PR${speed},${speed},${speed}`,
    '^LH0,0',
    '^PMN',
    '^PON',
    ...(saveToNvram ? ['^JUS'] : []),
    '^XZ',
  ];
  return lines.join('\r\n') + '\r\n';
}

/**
 * Generates an explicit Print Method switch ZPL command block (^MTD Direct Thermal or ^MTT Thermal Transfer)
 * prefixed with ~JA (cancel stale buffer) and saved permanently to printer NVRAM (^JUS) so the
 * Zebra GC420t immediately switches ribbon sensor & heat mode without requiring a reboot.
 */
export function buildZebraPrintMethodSwitchZpl(
  cfg: ZebraGC420tConfig,
  saveToNvram = true
): string {
  return ['~JA', buildZebraConfigZpl(cfg, saveToNvram).trim()].join('\r\n') + '\r\n';
}

/**
 * Calibrate Labels (~JC) + Apply Settings + Save to NVRAM (^JUS).
 * Resolves the classic Zebra GC420t red LED error after printing 1 label.
 */
export function buildZebraCalibrateZpl(cfg: ZebraGC420tConfig): string {
  return [
    '~JA',
    buildZebraConfigZpl(cfg, false).trim(),
    '~JC',
    '^XA^JUS^XZ',
  ].join('\r\n') + '\r\n';
}

/**
 * Automated Red Signal Fix Sequence:
 * Clears paused/error buffer (~JA, ~PS), locks Print Method (^MTD/^MTT) + Media Tracking (^MNY/^MNM/^MNN),
 * locks exact 52x25mm dimensions (^PW416^LL200), calibrates media/gap sensors (~JC), and saves (^JUS).
 */
export function buildRedSignalFixZpl(cfg: ZebraGC420tConfig): string {
  return [
    '~JA',
    '~PS',
    buildZebraConfigZpl(cfg, false).trim(),
    '~JC',
    '^XA^JUS^XZ',
  ].join('\r\n') + '\r\n';
}

export function buildZebraRestoreDefaultsZpl(cfg: ZebraGC420tConfig): string {
  return [
    '~JA',
    '^XA^JUF^XZ',
    buildZebraConfigZpl(cfg, true).trim(),
    '~JC',
    '^XA^JUS^XZ',
  ].join('\r\n') + '\r\n';
}

export function buildZebraStatusQueryZpl(): string {
  return '~HQES\r\n';
}

/**
 * Parses Zebra GC420t ~HQES response nibbles for Errors & Warnings.
 * Reference Zebra ZPL II ~HQES layout:
 *   ERRORS:   <flag> <nibble2> <nibble1>
 *   WARNINGS: <flag> <nibble2> <nibble1>
 * Error bits (nibble1):
 *   0x00000001 = Media Out
 *   0x00000002 = Ribbon Out (or Direct Thermal roll loaded while printer is in ^MTT mode)
 *   0x00000004 = Head Open
 *   0x00000008 = Cutter Fault
 *   0x00000010 = Head Over Temp
 * Warning bits (nibble1):
 *   0x00000001 = Need to Calibrate Media
 *   0x00000008 = Ribbon In (while in Direct Thermal ^MTD mode)
 */
export function parseHqesResponse(
  rawText: string,
  cfg: ZebraGC420tConfig,
  transport: string
): ZebraDiagnosticReport {
  const checkedAt = new Date().toISOString();
  const issues: ZebraDiagnosticReport['issues'] = [];

  const errMatch = rawText.match(/ERRORS:\s*(\d)\s+([0-9A-Fa-f]{8})\s+([0-9A-Fa-f]{8})/);
  const warnMatch = rawText.match(/WARNINGS:\s*(\d)\s+([0-9A-Fa-f]{8})\s+([0-9A-Fa-f]{8})/);

  const errFlag = errMatch ? Number(errMatch[1]) : 0;
  const errLow = errMatch ? parseInt(errMatch[3], 16) : 0;
  const warnFlag = warnMatch ? Number(warnMatch[1]) : 0;
  const warnLow = warnMatch ? parseInt(warnMatch[3], 16) : 0;

  if (errFlag === 1) {
    if (errLow & 0x00000004) {
      issues.push({
        code: 'PRINTHEAD_OPEN',
        severity: 'error',
        title: 'Printhead Open (Red LED)',
        detail: 'Top cover / printhead latch is not fully closed.',
        recommendedAction: 'Press the top cover firmly until both green latches click shut, then clear error.',
        autoFixable: false,
      });
    }
    if (errLow & 0x00000002) {
      issues.push({
        code: 'RIBBON_OUT_OR_MODE_MISMATCH',
        severity: 'error',
        title: 'Ribbon Out / Print Method Mismatch (Red LED)',
        detail:
          cfg.printMethod === 'DIRECT_THERMAL'
            ? 'Printer is expecting a ribbon (^MTT), but Direct Thermal (^MTD, no ribbon) is selected.'
            : 'Thermal Transfer (^MTT) is active, but ribbon is missing, broken, or not seated on the spindle.',
        recommendedAction:
          cfg.printMethod === 'DIRECT_THERMAL'
            ? 'Send ^MTD (Direct Thermal) + ~JC calibration + ^JUS save to switch printer off ribbon sensing.'
            : 'Reload wax/resin ribbon or switch Print Method to Direct Thermal (^MTD) if using thermal stickers.',
        autoFixable: true,
      });
    }
    if (errLow & 0x00000001) {
      issues.push({
        code: 'MEDIA_OUT_OR_GAP',
        severity: 'error',
        title: 'Media Out / Gap Sensor Misaligned (Red LED after 1 label)',
        detail: 'GC420t did not detect the gap/notch between 52x25mm labels or label roll is out.',
        recommendedAction: 'Verify 52x25mm roll is centered between guides, then run Calibrate Labels (~JC) with ^MNY + ^PW416^LL200.',
        autoFixable: true,
      });
    }
    if (issues.length === 0) {
      issues.push({
        code: 'UNKNOWN_ERROR',
        severity: 'error',
        title: `Zebra Hardware Error (0x${errLow.toString(16).padStart(8, '0').toUpperCase()})`,
        detail: 'Printer reported an active fault flag in ~HQES.',
        recommendedAction: 'Run Auto-Fix Red Signal (~JA + ~JC + ^JUS) and verify cover/media.',
        autoFixable: true,
      });
    }
  }

  if (warnFlag === 1) {
    if (warnLow & 0x00000001) {
      issues.push({
        code: 'MEDIA_OUT_OR_GAP',
        severity: 'warning',
        title: 'Media Calibration Needed',
        detail: 'Printer flagged media sensor recalibration warning.',
        recommendedAction: 'Run Calibrate Labels (~JC) and save (^JUS).',
        autoFixable: true,
      });
    }
    if (warnLow & 0x00000008) {
      issues.push({
        code: 'RIBBON_IN_DIRECT_THERMAL',
        severity: 'warning',
        title: 'Ribbon Detected While in Direct Thermal Mode',
        detail: 'A ribbon roll is installed while ^MTD (Direct Thermal) is active.',
        recommendedAction: 'Either switch Print Method to Thermal Transfer (^MTT) or remove the ribbon.',
        autoFixable: true,
      });
    }
  }

  if (issues.length === 0) {
    issues.push({
      code: 'NONE',
      severity: 'ok',
      title: 'Zebra GC420t Ready (Green LED)',
      detail: `~HQES verified clean. Configured for ${cfg.widthMm}x${cfg.heightMm}mm (${mmToZebraDots(cfg.widthMm)}x${mmToZebraDots(cfg.heightMm)} dots @ 203 DPI), ${cfg.printMethod === 'DIRECT_THERMAL' ? 'Direct Thermal (^MTD)' : 'Thermal Transfer (^MTT)'}, ${cfg.mediaType}, Gap/Mark ${cfg.gapMarkHeight ?? 0.12}, Tear: ${cfg.tearDivisionMode || 'NONE'}, Cutter: ${cfg.cutterMode || 'NEVER'}.`,
      recommendedAction: 'Ready to print.',
      autoFixable: false,
    });
  }

  return {
    checkedAt,
    connected: true,
    transport,
    rawResponse: rawText.trim(),
    redSignalDetected: issues.some((i) => i.severity === 'error'),
    issues,
  };
}

/**
 * Formats RAM / Storage spec string cleanly (e.g., "8GB/256GB") and hides N/A or empty values
 * for non-mobile categories (Watch, Perfume, Accessories).
 */
function formatSpec(ram?: string, storage?: string): string {
  return formatRamStorage(cleanBarcodeSpecPart(ram), cleanBarcodeSpecPart(storage), undefined, ' / ');
}

const ZPL_REPEAT_LOW = 'GHIJKLMNOPQRSTUVWXY'; // 1..19
const ZPL_REPEAT_HIGH = 'ghijklmnopqrstuvwxyz'; // 20..400 (step 20)

function encodeZplRepeatCount(count: number, hexChar: string): string {
  if (count <= 0) return '';
  if (count === 1) return hexChar;
  if (count === 2) return hexChar + hexChar;
  let rem = count;
  let out = '';
  while (rem >= 400) {
    out += 'z';
    rem -= 400;
  }
  if (rem >= 20) {
    const highIdx = Math.floor(rem / 20) - 1;
    out += ZPL_REPEAT_HIGH[highIdx];
    rem %= 20;
  }
  if (rem >= 1) {
    out += ZPL_REPEAT_LOW[rem - 1];
  }
  return out + hexChar;
}

/**
 * Official ZPL II ASCII Hex compression for ^GFA bitmaps:
 * - `,` fills remainder of row with 0s (white)
 * - `!` fills remainder of row with Fs (black)
 * - `:` repeats the exact previous row
 * - `G`–`Y` / `g`–`z` RLE repeat counts for consecutive identical nibbles
 * Cuts a 52x25mm 203 DPI label payload by ~75–85% (from ~20.8 KB to ~2–4 KB),
 * preventing Zebra GC420t USB/receive-buffer overflow on the 2nd+ label.
 */
function compressZplGfaHexRows(hexRows: string[]): string {
  let prevRow = '';
  const out: string[] = [];

  for (let r = 0; r < hexRows.length; r++) {
    const row = hexRows[r];
    if (r > 0 && row === prevRow) {
      out.push(':');
      continue;
    }
    prevRow = row;

    // Trim trailing 0s (white) or Fs (black) using ZPL row-fill shortcuts
    let end = row.length;
    let suffix = '';
    if (end > 0 && row[end - 1] === '0') {
      let zeroEnd = end;
      while (zeroEnd > 0 && row[zeroEnd - 1] === '0') zeroEnd--;
      if (end - zeroEnd >= 2 || zeroEnd === 0) {
        end = zeroEnd;
        suffix = ',';
      }
    } else if (end > 0 && row[end - 1] === 'F') {
      let fEnd = end;
      while (fEnd > 0 && row[fEnd - 1] === 'F') fEnd--;
      if (end - fEnd >= 2 || fEnd === 0) {
        end = fEnd;
        suffix = '!';
      }
    }

    let compressed = '';
    let i = 0;
    while (i < end) {
      const ch = row[i];
      let run = 1;
      while (i + run < end && row[i + run] === ch) {
        run++;
      }
      compressed += encodeZplRepeatCount(run, ch);
      i += run;
    }
    out.push(compressed + suffix);
  }

  return out.join('');
}

function sanitizeZplFieldText(text: string): string {
  return text.replace(/[\^~\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeCode128Payload(raw: string): string {
  const ascii = (raw || '')
    .replace(/[\^~\r\n]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  return ascii || '000001';
}

function estimateCode128Modules(payload: string): number {
  const isAllDigits = /^\d+$/.test(payload);
  if (isAllDigits && payload.length >= 4) {
    // Code 128C auto compresses digit pairs (11 modules per pair) + Start(11) + Check(11) + Stop(13) = 35
    return 35 + Math.floor(payload.length / 2) * 11 + (payload.length % 2 ? 22 : 0);
  }
  // Code 128B encodes 11 modules/char
  return 35 + payload.length * 11;
}

function chooseCode128ModuleDots(payload: string, maxWidthDots: number): number {
  const estimatedModules = estimateCode128Modules(payload);
  return estimatedModules * 2 <= maxWidthDots ? 2 : 1;
}

/**
 * Renders ONE 52x25mm (or configured mm) label onto a 203 DPI (8 dpmm) 1-bit Monochrome Canvas
 * paired with a hardware-native Zebra Code 128 (^BCN) linear barcode (strictly NO QR code):
 *   1. Top Header: Dynamic Shop/Branch Name (English ONLY, bold, centered) + horizontal separator line
 *   2. English Product Name — Regular/Thin (400) with subtle letter-spacing (0.04em)
 *   3. Arabic Name — own line (RTL, auto-hidden if empty)
 *   4. RAM/Storage — separate line directly below Arabic in noticeably larger, clearly readable font (auto-hidden if empty/N/A)
 *   5. Bottom Section (strictly inside 52x25mm with inward side padding): Horizontally centered Zebra Code 128 barcode
 *      + larger, clear centered barcode/item number + inward-padded Currency & Price (left) and Price Code (right)
 */
export async function renderLabelToZplGfa(
  item: ZebraRenderableLabelItem,
  cfg: ZebraGC420tConfig,
  copies = 1,
  includeHeaderSetup = true
): Promise<string> {
  const widthDots = Math.ceil(mmToZebraDots(cfg.widthMm) / 8) * 8; // byte-aligned width (52mm = 416 dots exact)
  const heightDots = mmToZebraDots(cfg.heightMm); // 25mm = 200 dots exact
  const bytesPerRow = widthDots / 8;
  const totalBytes = bytesPerRow * heightDots;

  const canonicalBarcode = (item.barcode || item.itemCode || '000001').trim();
  const safeBarcodePayload = sanitizeCode128Payload(canonicalBarcode);
  const safeCopies = Math.max(1, Math.min(500, Math.round(copies)));
  // Enforce English-only dynamic branch/shop name (never Arabic, never hardcoded)
  const branchHeader = sanitizeEnglishShopName(item.branchName);
  const perLabelSetup = buildPerLabelSetupCommands(cfg, widthDots, heightDots);

  if (typeof document === 'undefined') {
    // Fallback pure ZPL if invoked outside browser DOM (centered native Zebra Code 128 ^BCN only — NO QR code)
    const safeBranch = sanitizeZplFieldText(branchHeader).slice(0, 34);
    const rawFallbackName = sanitizeZplFieldText(item.nameEn || 'Product').slice(0, 32);
    const safeName = /[\u0600-\u06FF]/.test(rawFallbackName) ? rawFallbackName : rawFallbackName.toUpperCase();
    const safeSpec = sanitizeZplFieldText(formatSpec(item.ram, item.storage)).slice(0, 24);
    const zeroPriceFallback = `${item.currency || 'QAR'} 00.00`;
    const safePrice = sanitizeZplFieldText(
      cfg.showSellingPrice ? (item.sellingPriceText || zeroPriceFallback) : ''
    );
    const safeCode = sanitizeZplFieldText(cfg.showPriceCode && item.priceCode ? item.priceCode : '');
    const safeDist =
      cfg.showDistributorName !== false && item.distributorName?.trim()
        ? sanitizeZplFieldText(`DIST: ${item.distributorName.trim().toUpperCase()}`).slice(0, 26)
        : '';
    const fbPadLeft = Math.max(8, mmToZebraDots(cfg.marginLeftMm ?? 2.2));
    const fbPadRight = Math.max(8, mmToZebraDots(cfg.marginRightMm ?? 2.2));
    const fbInnerW = Math.max(80, widthDots - fbPadLeft - fbPadRight);
    const fbAlignChar = cfg.textAlignment === 'left' ? 'L' : cfg.textAlignment === 'right' ? 'R' : 'C';
    const fbOffsetY = Math.round((cfg.textOffsetYmm || 0) * ZEBRA_GC420T_DOTS_PER_MM);
    const baseModW = chooseCode128ModuleDots(safeBarcodePayload, Math.max(120, fbInnerW - 8));
    const modW = Math.max(1, Math.min(3, Math.round(baseModW * (cfg.barcodeWidthScale || 1))));
    const bcWidth = estimateCode128Modules(safeBarcodePayload) * modW;
    const fbBarcodeX = Math.max(fbPadLeft, Math.round((widthDots - bcWidth) / 2));
    const rawSafeItemCode = sanitizeZplFieldText(item.itemCode || '');
    const normFbName = safeName.toLowerCase().replace(/[-_./\s]+/g, ' ').trim();
    const normFbCode = rawSafeItemCode.toLowerCase().replace(/[-_./\s]+/g, ' ').trim();
    const isCodeDuplicateOfName =
      !rawSafeItemCode ||
      normFbCode === normFbName ||
      rawSafeItemCode.toLowerCase() === safeBarcodePayload.toLowerCase() ||
      (/\s/.test(rawSafeItemCode) && /[a-zA-Z]/.test(rawSafeItemCode));
    const safeLeftFooter =
      safePrice || (!cfg.showSellingPrice && !isCodeDuplicateOfName && cfg.showItemCode ? rawSafeItemCode : '');
    const fbBarcodeH = 56;
    const explicitEngSize = cfg.englishFontSizePx ?? (cfg.fontSizePx && cfg.fontSizePx !== 9 ? cfg.fontSizePx : undefined);
    const fbNameFontH =
      explicitEngSize && explicitEngSize !== 8.2
        ? Math.max(11, Math.min(28, Math.round(explicitEngSize * 2.1)))
        : 17;
    const fbNameFontW =
      explicitEngSize && explicitEngSize !== 8.2
        ? Math.max(10, Math.min(26, Math.round(explicitEngSize * 1.9)))
        : 15;
    return [
      includeHeaderSetup ? getPrintDarknessZpl(cfg) : '',
      '^XA',
      ...perLabelSetup,
      safeBranch ? `^FO${fbPadLeft},${Math.max(2, 4 + fbOffsetY)}^FB${fbInnerW},1,0,${fbAlignChar},0^A0N,22,24^FD${safeBranch.toUpperCase()}^FS` : '',
      safeBranch ? `^FO${fbPadLeft},${Math.max(24, 27 + fbOffsetY)}^GB${fbInnerW},2,2^FS` : '',
      `^FO${fbPadLeft},${Math.max(6, (safeBranch ? 32 : 8) + fbOffsetY)}^FB${fbInnerW},1,0,${fbAlignChar},0^A0N,${fbNameFontH},${fbNameFontW}^FD${safeName}^FS`,
      safeSpec ? `^FO${fbPadLeft},${Math.max(26, (safeBranch ? 52 : 30) + fbOffsetY)}^FB${fbInnerW},1,0,${fbAlignChar},0^A0N,17,17^FD${safeSpec}^FS` : '',
      `^FO${fbBarcodeX},76^BY${modW},2,${fbBarcodeH}^BCN,${fbBarcodeH},N,N,N,A^FD${safeBarcodePayload}^FS`,
      `^FO${fbPadLeft},${76 + fbBarcodeH + 4}^FB${fbInnerW},1,0,C,0^A0N,16,16^FD${safeBarcodePayload}^FS`,
      safeLeftFooter ? `^FO${fbPadLeft + 2},${safeDist ? 154 : 162}^A0N,22,20^FD${safeLeftFooter}^FS` : '',
      safeCode ? `^FO${Math.round(widthDots * 0.55)},${safeDist ? 156 : 164}^FB${Math.max(56, widthDots - Math.round(widthDots * 0.55) - fbPadRight - 2)},1,0,R,0^A0N,21,19^FD${safeCode}^FS` : '',
      safeDist ? `^FO${fbPadLeft + 2},178^FB${fbInnerW - 4},1,0,${fbAlignChar},0^A0N,14,13^FD${safeDist}^FS` : '',
      `^PQ${safeCopies},0,0,N`,
      '^XZ',
    ]
      .filter(Boolean)
      .join('\r\n') + '\r\n';
  }

  try {
    if ((document as any).fonts?.ready) {
      await Promise.race([(document as any).fonts.ready, new Promise((r) => setTimeout(r, 300))]);
    }
  } catch {
    // Proceed even if fonts API unavailable
  }

  const canvas = document.createElement('canvas');
  canvas.width = widthDots;
  canvas.height = heightDots;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for Zebra bitmap rendering.');
  }

  // Pure white background + crisp monochrome black ink
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthDots, heightDots);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';

  const englishFontStack = resolveEnglishLabelFontStack(cfg.englishFontFamily);
  const arabicFontStack = resolveArabicLabelFontStack(cfg.arabicFontFamily);
  const printScale = Math.max(0.85, Math.min(1.15, Number(cfg.printScale) || 1.0));
  const padLeft = Math.max(6, Math.round(mmToZebraDots(cfg.marginLeftMm ?? 2.2)));
  const padRight = Math.max(6, Math.round(mmToZebraDots(cfg.marginRightMm ?? 2.2)));
  const innerW = Math.max(80, widthDots - padLeft - padRight);
  const scale = (heightDots / 200) * printScale;
  const effectiveMasterFont = Math.max(5, Math.min(14, Number(cfg.fontSizePx) || 9));
  const textAlign: CanvasTextAlign =
    cfg.textAlignment === 'left' ? 'left' : cfg.textAlignment === 'right' ? 'right' : 'center';
  const anchorX =
    textAlign === 'left'
      ? padLeft
      : textAlign === 'right'
      ? widthDots - padRight
      : Math.round(padLeft + innerW / 2);

  const truncateText = (text: string, maxW: number): string => {
    if (!text) return '';
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 2 && ctx.measureText(`${t}…`).width > maxW) {
      t = t.slice(0, -1);
    }
    return `${t}…`;
  };

  // Safe top/bottom margins + user vertical calibration offset
  const topMargin = Math.max(2, Math.round(mmToZebraDots(cfg.marginTopMm ?? 0.55) + (cfg.textOffsetYmm || 0) * ZEBRA_GC420T_DOTS_PER_MM));
  const bottomMargin = Math.max(2, Math.round(mmToZebraDots(cfg.marginBottomMm ?? 0.55)));
  let curY = topMargin;

  // 1. TOP HEADER: PROMINENT BOLD SHOP / BRANCH NAME (ENGLISH ONLY) + CRISP SEPARATOR LINE
  if (branchHeader) {
    const branchUpper = branchHeader.toUpperCase();
    const branchFontSize = Math.max(11, Math.round(Math.max(5.5, effectiveMasterFont * 1.15) * 2.15 * scale));
    ctx.direction = 'ltr';
    ctx.font = `700 ${branchFontSize}px ${englishFontStack}`;
    ctx.textAlign = textAlign;
    const headerText = truncateText(branchUpper, innerW);
    ctx.fillText(headerText, anchorX, Math.round(curY));
    curY += Math.round(branchFontSize * 1.04) + Math.max(2, Math.round(2 * scale));

    const lineThickness = Math.max(2, Math.round(2 * scale));
    ctx.fillStyle = '#000000';
    ctx.fillRect(padLeft, Math.round(curY), innerW, lineThickness);
    curY += lineThickness + Math.max(2, Math.round(2 * scale));
  }

  // 2. PRODUCT NAME — CLEAN NORMAL / THIN WEIGHT (Default 400 so only top shop name is heavy bold)
  const effectiveEngSize = Math.max(5, Math.min(14, Number(cfg.englishFontSizePx ?? effectiveMasterFont) || 6));
  const titleFontSize = Math.max(10, Math.round(effectiveEngSize * 2.15 * scale));
  const titleWeight = Math.max(400, Math.min(900, Math.round(cfg.productNameFontWeight || 400)));
  const rawTitleOrig = (item.nameEn || 'Product').trim();
  const titleHasArabic = /[\u0600-\u06FF]/.test(rawTitleOrig);
  const rawTitleText = titleHasArabic ? rawTitleOrig : rawTitleOrig.toUpperCase();
  // NEVER apply letterSpacing to Arabic/Devanagari scripts (preserves Arabic RTL letter joining!)
  const ctxSpacing = ctx as unknown as { letterSpacing?: string };
  if (typeof ctxSpacing.letterSpacing === 'string') {
    ctxSpacing.letterSpacing = '0px';
  }
  ctx.direction = titleHasArabic ? 'rtl' : 'ltr';
  ctx.font = `${titleWeight} ${titleFontSize}px ${titleHasArabic ? arabicFontStack : englishFontStack}`;
  ctx.textAlign = textAlign;
  const titleToDraw = titleHasArabic ? `\u2067${truncateText(rawTitleText, innerW)}\u2069` : truncateText(rawTitleText, innerW);
  ctx.fillText(titleToDraw, anchorX, Math.round(curY));
  curY += Math.round(titleFontSize * 1.08);

  // 3. ARABIC / SECONDARY NAME — RAZOR-SHARP NORMAL RTL WITH ZERO LETTER-SPACING SO ARABIC JOINING IS 100% INTACT
  const secondaryText = cfg.showSecondaryName ? (item.arabicName || '').trim() : '';
  if (secondaryText) {
    const effectiveArSize = Math.max(5, Math.min(14, Number(cfg.arabicFontSizePx ?? effectiveMasterFont) || 6));
    const arabicFontSize = Math.max(10, Math.round(effectiveArSize * 2.15 * scale));
    const isArabic = /[\u0600-\u06FF]/.test(secondaryText);
    if (typeof ctxSpacing.letterSpacing === 'string') {
      ctxSpacing.letterSpacing = '0px';
    }
    ctx.font = `400 ${arabicFontSize}px ${isArabic ? arabicFontStack : englishFontStack}`;
    ctx.textAlign = textAlign;
    ctx.direction = isArabic ? 'rtl' : 'ltr';
    const arDraw = isArabic ? `\u2067${truncateText(secondaryText, innerW)}\u2069` : truncateText(secondaryText, innerW);
    ctx.fillText(arDraw, anchorX, Math.round(curY));
    curY += Math.round(arabicFontSize * 1.1);
  }

  // 4. RAM / STORAGE SPEC — CLEAN NORMAL LINE (AUTO-HIDDEN IF EMPTY)
  const specText = formatSpec(item.ram, item.storage);
  if (specText) {
    const specFontSize = Math.max(10, Math.round(effectiveMasterFont * 2.05 * scale));
    ctx.direction = 'ltr';
    ctx.font = `400 ${specFontSize}px ${englishFontStack}`;
    ctx.textAlign = textAlign;
    ctx.fillText(truncateText(specText, innerW), anchorX, Math.round(curY));
    curY += Math.round(specFontSize * 1.08);
  }

  // 5. BOTTOM SECTION: HARDWARE-NATIVE ZEBRA CODE 128 (^BCN) + BARCODE NUMBER + PRICE & PRICE CODE + OPTIONAL DIST: LINE
  const zeroPriceCanvasFallback = `${item.currency || 'QAR'} 00.00`;
  const priceText = cfg.showSellingPrice
    ? (item.sellingPriceText ? item.sellingPriceText.trim() : zeroPriceCanvasFallback)
    : '';
  const priceCodeText = cfg.showPriceCode && item.priceCode ? item.priceCode.trim() : '';
  const distText =
    cfg.showDistributorName !== false && item.distributorName?.trim()
      ? `DIST: ${item.distributorName.trim().toUpperCase()}`
      : '';
  const rawItemCode = (item.itemCode || '').trim();
  const normRawName = rawTitleText.toLowerCase().replace(/[-_./\s]+/g, ' ').trim();
  const normItemCode = rawItemCode.toLowerCase().replace(/[-_./\s]+/g, ' ').trim();
  const isSafeFallbackItemCode =
    Boolean(rawItemCode) &&
    normItemCode !== normRawName &&
    rawItemCode.toLowerCase() !== canonicalBarcode.toLowerCase() &&
    !(normRawName && normItemCode.length >= 4 && (normRawName.includes(normItemCode) || normItemCode.includes(normRawName))) &&
    !(/\s/.test(rawItemCode) && /[a-zA-Z]/.test(rawItemCode));
  const itemCodeFallback = !cfg.showSellingPrice && cfg.showItemCode && isSafeFallbackItemCode ? rawItemCode : '';
  const primaryPriceLabel = priceText || itemCodeFallback;

  const effectivePriceSize = Math.max(5, Math.min(14, Number(cfg.priceFontSizePx ?? Math.max(5.5, effectiveMasterFont + 0.5)) || 6.5));
  const effectiveDistSize = Math.max(4.5, Math.min(12, Number(cfg.distributorFontSizePx ?? Math.max(4.5, effectiveMasterFont - 0.5)) || 5.5));
  const priceFontSize = Math.max(11, Math.round(effectivePriceSize * 2.15 * scale));
  const priceCodeFontSize = Math.max(10, Math.round(effectivePriceSize * 2.02 * scale));
  const distFontSize = Math.max(9, Math.round(effectiveDistSize * 2.05 * scale));
  const codeSubFontSize = Math.max(9, Math.round(Math.max(4.8, effectiveMasterFont * 0.92) * 2.05 * scale));

  const hasFooterRow = Boolean(primaryPriceLabel || priceCodeText);
  const distRowHeight = distText ? Math.round(distFontSize * 1.12) + 1 : 0;
  const footerHeight = hasFooterRow ? Math.max(priceFontSize, priceCodeFontSize) + Math.round(2 * scale) : 0;
  const distY = heightDots - bottomMargin - distRowHeight;
  const footerY = distY - footerHeight;
  const subCodeHeight = Math.round(codeSubFontSize * 1.08);
  const barcodeTopY = Math.round(curY + Math.max(2, Math.round(2 * scale)));
  const barcodeMaxBottomY = (hasFooterRow || distText ? footerY - Math.round(2 * scale) : heightDots - bottomMargin) - subCodeHeight - Math.round(2 * scale);
  const requestedBarcodeH = Math.round((cfg.barcodeHeightPx || 24) * 2.1 * scale);
  const barcodeHeightDots = Math.max(28, Math.min(62, requestedBarcodeH, Math.round(barcodeMaxBottomY - barcodeTopY)));
  const baseModuleDots = chooseCode128ModuleDots(safeBarcodePayload, Math.max(120, innerW - 8));
  const barcodeModuleDots = Math.max(1, Math.min(3, Math.round(baseModuleDots * (cfg.barcodeWidthScale || 1))));
  const estimatedBarcodeWidthDots = estimateCode128Modules(safeBarcodePayload) * barcodeModuleDots;
  const barcodeX = Math.max(padLeft, Math.round((widthDots - estimatedBarcodeWidthDots) / 2));

  // Centered barcode number below hardware-native ^BCN Code 128 bars (slightly bold 500)
  const subCodeY = Math.round(barcodeTopY + barcodeHeightDots + Math.max(2, Math.round(2 * scale)));
  ctx.direction = 'ltr';
  if (subCodeY + codeSubFontSize <= (hasFooterRow || distText ? footerY + 2 : heightDots - bottomMargin)) {
    ctx.font = `500 ${codeSubFontSize}px ${englishFontStack}`;
    ctx.textAlign = 'center';
    ctx.fillText(truncateText(canonicalBarcode, innerW), Math.round(widthDots / 2), subCodeY);
  }

  // Bottom footer line: Price (left, slightly bold 600) & Price Code (right, slightly bold 600)
  const footerLeftX = padLeft + 2;
  const footerRightX = widthDots - padRight - 2;
  const footerInnerW = Math.max(80, footerRightX - footerLeftX);

  let reservedRightW = 0;
  if (priceCodeText) {
    ctx.font = `600 ${priceCodeFontSize}px ${englishFontStack}`;
    ctx.textAlign = 'right';
    const maxCodeW = Math.round(footerInnerW * 0.4);
    const renderedCode = truncateText(priceCodeText, maxCodeW);
    reservedRightW = Math.ceil(ctx.measureText(renderedCode).width) + Math.round(8 * scale);
    const codeY = Math.round(footerY + Math.max(0, (footerHeight - priceCodeFontSize) / 2));
    ctx.fillText(renderedCode, footerRightX, codeY);
  }

  if (primaryPriceLabel) {
    const leftPriceMaxW = Math.max(80, footerInnerW - reservedRightW);
    ctx.font = `600 ${priceFontSize}px ${englishFontStack}`;
    ctx.textAlign = 'left';
    let chosenSize = priceFontSize;
    while (chosenSize > 12 && ctx.measureText(primaryPriceLabel).width > leftPriceMaxW) {
      chosenSize -= 1;
      ctx.font = `600 ${chosenSize}px ${englishFontStack}`;
    }
    const priceY = Math.round(footerY + Math.max(0, (footerHeight - chosenSize) / 2));
    ctx.fillText(truncateText(primaryPriceLabel, leftPriceMaxW), footerLeftX, priceY);
  }

  // Optional Distributor Name cleanly below Price (normal 400, auto-hidden when empty)
  if (distText) {
    ctx.direction = 'ltr';
    ctx.font = `400 ${distFontSize}px ${englishFontStack}`;
    ctx.textAlign = textAlign;
    ctx.fillText(truncateText(distText, footerInnerW), anchorX, Math.round(distY));
  }

  // Threshold canvas RGBA -> 1-bit monochrome hex rows calibrated by printDensity (1–5) & printMethod
  const monoThreshold = resolveThermalMonochromeThreshold(cfg.printDensity, cfg.printMethod);
  const imgData = ctx.getImageData(0, 0, widthDots, heightDots).data;
  const hexRows: string[] = [];
  for (let y = 0; y < heightDots; y++) {
    let rowHex = '';
    for (let byteIdx = 0; byteIdx < bytesPerRow; byteIdx++) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = byteIdx * 8 + bit;
        const p = (y * widthDots + x) * 4;
        const r = imgData[p];
        const g = imgData[p + 1];
        const b = imgData[p + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum < monoThreshold) {
          byteVal |= 1 << (7 - bit);
        }
      }
      rowHex += byteVal.toString(16).toUpperCase().padStart(2, '0');
    }
    hexRows.push(rowHex);
  }

  const gfaData = compressZplGfaHexRows(hexRows);

  return [
    includeHeaderSetup ? getPrintDarknessZpl(cfg) : '',
    '^XA',
    ...perLabelSetup,
    `^FO0,0^GFA,${totalBytes},${totalBytes},${bytesPerRow},${gfaData}^FS`,
    `^FO${barcodeX},${barcodeTopY}^BY${barcodeModuleDots},2,${barcodeHeightDots}^BCN,${barcodeHeightDots},N,N,N,A^FD${safeBarcodePayload}^FS`,
    `^PQ${safeCopies},0,0,N`,
    '^XZ',
  ]
    .filter(Boolean)
    .join('\r\n') + '\r\n';
}

export async function renderBatchToZplGfa(
  entries: { item: ZebraRenderableLabelItem; copies: number }[],
  cfg: ZebraGC420tConfig
): Promise<string> {
  if (entries.length === 0) return '';
  // Emit darkness (~SD) once outside ^XA...^XZ; every label block contains full clean
  // ^MTD/^MNY/^MMT/^PW/^LL/^LH0,0/.../^PQn,0,0,N/^XZ closure with zero empty setup blocks.
  const chunks: string[] = [getPrintDarknessZpl(cfg)];
  for (const entry of entries) {
    const zpl = await renderLabelToZplGfa(entry.item, cfg, Math.max(1, Math.round(entry.copies)), false);
    chunks.push(zpl.trim());
  }
  return chunks.join('\r\n') + '\r\n';
}

const ZEBRA_BROWSER_PRINT_CANDIDATES_HTTPS = [
  'https://localhost:9101',
  'http://127.0.0.1:9100',
  'http://localhost:9100',
];

const ZEBRA_BROWSER_PRINT_CANDIDATES_HTTP = [
  'http://127.0.0.1:9100',
  'http://localhost:9100',
  'https://localhost:9101',
];

function getZebraBrowserPrintCandidates(): string[] {
  if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
    return ZEBRA_BROWSER_PRINT_CANDIDATES_HTTPS;
  }
  return ZEBRA_BROWSER_PRINT_CANDIDATES_HTTP;
}

function pickPreferredZebraGC420t(
  printers: ZebraBrowserPrintDevice[],
  defaultDevice: ZebraBrowserPrintDevice | null
): ZebraBrowserPrintDevice | null {
  const pool: ZebraBrowserPrintDevice[] = [];
  if (defaultDevice?.uid) pool.push(defaultDevice);
  printers.forEach((p) => {
    if (p?.uid && !pool.some((x) => x.uid === p.uid)) {
      pool.push(p);
    }
  });
  if (pool.length === 0) return null;

  const exactGC420t = pool.find((p) => /gc420t/i.test(`${p.name} ${p.uid}`));
  if (exactGC420t) return exactGC420t;

  const anyGC420 = pool.find((p) => /gc420/i.test(`${p.name} ${p.uid}`));
  if (anyGC420) return anyGC420;

  const anyZebra = pool.find((p) => /zebra|zdesigner|zpl|zd\d|gk420|gx420/i.test(`${p.name} ${p.uid} ${p.manufacturer || ''}`));
  if (anyZebra) return anyZebra;

  return defaultDevice || pool[0];
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 1200): Promise<any | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: controller.signal });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function probeZebraBrowserPrintOrigin(
  baseUrl: string
): Promise<{ baseUrl: string; device: ZebraBrowserPrintDevice | null; allPrinters: ZebraBrowserPrintDevice[] } | null> {
  const [defaultData, availableData] = await Promise.all([
    fetchJsonWithTimeout(`${baseUrl}/default?type=printer`, 1200),
    fetchJsonWithTimeout(`${baseUrl}/available`, 1200),
  ]);

  if (!defaultData && !availableData) return null;

  const defaultDev: ZebraBrowserPrintDevice | null =
    defaultData && typeof defaultData === 'object' && defaultData.uid
      ? (defaultData as ZebraBrowserPrintDevice)
      : null;

  const availableList: ZebraBrowserPrintDevice[] = Array.isArray(availableData?.printer)
    ? availableData.printer.filter((p: any) => p && typeof p.uid === 'string')
    : [];

  const chosen = pickPreferredZebraGC420t(availableList, defaultDev);
  return {
    baseUrl,
    device: chosen,
    allPrinters: availableList.length > 0 ? availableList : defaultDev ? [defaultDev] : [],
  };
}

export function buildTestBarcodeItem(branchName?: string): ZebraRenderableLabelItem {
  return {
    branchName: (branchName || '').trim() || undefined,
    nameEn: 'iPhone 15 Pro Max',
    arabicName: 'آيفون 15 برو ماكس',
    ram: '8GB',
    storage: '256GB',
    priceCode: 'ABCF',
    sellingPriceText: 'QAR 3,650.00',
    barcode: '880152560001',
    itemCode: 'IP15PM-256',
  };
}

/**
 * Splits a multi-label ZPL payload strictly on complete ^XA...^XZ boundaries so each
 * transmitted chunk stays safely below the Zebra GC420t USB/receive FIFO ceiling (~16 KB).
 */
function splitZplIntoSafeChunks(zpl: string, maxChunkChars = 14000): string[] {
  const normalized = zpl.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars || !normalized.includes('^XZ')) {
    return [normalized + '\r\n'];
  }

  // Match complete ^XA...^XZ label frames (preserving any leading ~SD / ~JA / ~JC preamble before first ^XA)
  const firstXaIdx = normalized.indexOf('^XA');
  const preamble = firstXaIdx > 0 ? normalized.slice(0, firstXaIdx).trim() : '';
  const body = firstXaIdx >= 0 ? normalized.slice(firstXaIdx) : normalized;

  const blocks: string[] = [];
  const blockRegex = /\^XA[\s\S]*?\^XZ/g;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  while ((match = blockRegex.exec(body)) !== null) {
    const between = body.slice(lastIndex, match.index).trim();
    if (between) blocks.push(between);
    blocks.push(match[0]);
    lastIndex = blockRegex.lastIndex;
  }
  const trailing = body.slice(lastIndex).trim();
  if (trailing) blocks.push(trailing);

  if (blocks.length <= 1) {
    return [normalized + '\r\n'];
  }

  const chunks: string[] = [];
  let current = preamble ? preamble + '\r\n' : '';
  for (const block of blocks) {
    const candidate = current ? `${current}${block}\r\n` : `${block}\r\n`;
    if (current && candidate.length > maxChunkChars) {
      chunks.push(current);
      current = `${block}\r\n`;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) {
    chunks.push(current);
  }
  return chunks;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined') {
      window.setTimeout(resolve, ms);
    } else {
      setTimeout(resolve, ms);
    }
  });
}

/**
 * Hardware connection manager supporting WebUSB (Zebra VID 0x0A5F), WebSerial,
 * Local Zebra Browser Print / HTTP Raw Bridge, and Browser Direct Print fallback.
 */
class ZebraPrinterTransportManager {
  private usbDevice: any = null;
  private usbOutEndpoint: number | null = null;
  private usbInEndpoint: number | null = null;
  private serialPort: any = null;
  private browserPrintCache: ZebraBrowserPrintDetection | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();
  private lastWriteCompletedAt = 0;
  private status: ZebraConnectionStatus = {
    connected: false,
    transport: 'browser_direct',
    deviceName: 'System / Direct Thermal Driver',
    lastError: null,
  };

  getStatus(): ZebraConnectionStatus {
    return { ...this.status };
  }

  getBrowserPrintDetection(): ZebraBrowserPrintDetection | null {
    return this.browserPrintCache ? { ...this.browserPrintCache } : null;
  }

  /**
   * Automatically detects local Zebra Browser Print service on localhost (9101 HTTPS / 9100 HTTP)
   * and selects the default Zebra GC420t printer if installed.
   */
  async detectBrowserPrint(forceRefresh = false): Promise<ZebraBrowserPrintDetection> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return {
        available: false,
        baseUrl: null,
        device: null,
        allPrinters: [],
        checkedAt: Date.now(),
        error: 'Browser environment required for Zebra Browser Print.',
      };
    }

    const now = Date.now();
    if (forceRefresh) {
      this.browserPrintCache = null;
    } else if (this.browserPrintCache) {
      const ttl = this.browserPrintCache.available ? 60_000 : 12_000;
      if (now - this.browserPrintCache.checkedAt < ttl) {
        return { ...this.browserPrintCache };
      }
    }

    // 0. Windows Desktop EXE native Raw USB Spooler (winspool.drv RAW passthrough — zero extra software needed)
    const desktopPrinterBridge = (window as any)?.myErpDesktop?.printer;
    if (
      desktopPrinterBridge &&
      typeof desktopPrinterBridge.sendRawWindowsUsb === 'function' &&
      typeof desktopPrinterBridge.listSystemPrinters === 'function'
    ) {
      try {
        const listed = await desktopPrinterBridge.listSystemPrinters();
        const osPrinters: any[] = Array.isArray(listed?.printers) ? listed.printers : [];
        const zebraMatch =
          osPrinters.find((p) => /gc420t/i.test(`${p?.name || ''} ${p?.displayName || ''}`)) ||
          osPrinters.find((p) => /gc420/i.test(`${p?.name || ''} ${p?.displayName || ''}`)) ||
          osPrinters.find((p) =>
            /zebra|zdesigner|zpl|gk420|gx420|zd\d{3}/i.test(
              `${p?.name || ''} ${p?.displayName || ''} ${p?.description || ''}`
            )
          );
        if (zebraMatch?.name) {
          const dev: ZebraBrowserPrintDevice = {
            name: `${zebraMatch.name} (Windows EXE Raw USB)`,
            uid: String(zebraMatch.name),
            connection: 'usb',
            deviceType: 'printer',
            provider: 'windows_raw_usb',
          };
          this.browserPrintCache = {
            available: true,
            baseUrl: 'windows-raw-usb://spooler',
            device: dev,
            allPrinters: osPrinters
              .filter((p) => /zebra|zdesigner|gc420|zpl|gk420|gx420|zd\d{3}/i.test(`${p?.name || ''} ${p?.displayName || ''}`))
              .map((p) => ({
                name: String(p.name),
                uid: String(p.name),
                connection: 'usb',
                deviceType: 'printer',
                provider: 'windows_raw_usb',
              })),
            checkedAt: now,
            error: null,
          };
          this.status = {
            connected: true,
            transport: 'windows_raw_usb',
            deviceName: dev.name,
            lastError: null,
          };
          return { ...this.browserPrintCache };
        }
      } catch {
        // Fall through to Zebra Browser Print check
      }
    }

    const candidates = getZebraBrowserPrintCandidates();
    const probes = await Promise.all(candidates.map((origin) => probeZebraBrowserPrintOrigin(origin)));
    const hit = probes.find((p) => p !== null && p.device !== null) || probes.find((p) => p !== null);

    if (hit && hit.device) {
      this.browserPrintCache = {
        available: true,
        baseUrl: hit.baseUrl,
        device: hit.device,
        allPrinters: hit.allPrinters,
        checkedAt: now,
        error: null,
      };
      if (!this.usbDevice && !this.serialPort) {
        this.status = {
          connected: true,
          transport: 'zebra_browser_print',
          deviceName: `${hit.device.name || 'Zebra GC420t'} (Zebra Browser Print)`,
          lastError: null,
        };
      }
      return { ...this.browserPrintCache };
    }

    this.browserPrintCache = {
      available: false,
      baseUrl: hit?.baseUrl || null,
      device: null,
      allPrinters: hit?.allPrinters || [],
      checkedAt: now,
      error: hit
        ? 'Zebra Browser Print is running on localhost, but no Zebra GC420t / default printer was returned.'
        : 'Zebra Browser Print service not detected on localhost (9101/9100). Falling back to browser print.',
    };

    if (this.status.transport === 'zebra_browser_print') {
      this.status = {
        connected: false,
        transport: 'browser_direct',
        deviceName: 'System / Direct Thermal Driver',
        lastError: this.browserPrintCache.error,
      };
    }

    return { ...this.browserPrintCache };
  }

  private async writeSingleChunkViaBrowserPrint(
    zplChunk: string,
    detection: ZebraBrowserPrintDetection
  ): Promise<{ ok: boolean; responseText?: string; error?: string }> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      // Official Zebra Browser Print /write endpoint accepts JSON { device, data }
      // Using text/plain avoids CORS OPTIONS preflight issues on local Zebra Browser Print agents.
      const res = await fetch(`${detection.baseUrl}/write`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          device: detection.device,
          data: zplChunk,
        }),
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`Zebra Browser Print write failed (HTTP ${res.status})`);
      }

      let responseText: string | undefined;
      if (zplChunk.includes('~HQES')) {
        try {
          const readCtrl = new AbortController();
          const readTimer = window.setTimeout(() => readCtrl.abort(), 1500);
          const readRes = await fetch(`${detection.baseUrl}/read`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ device: detection.device }),
            signal: readCtrl.signal,
          });
          window.clearTimeout(readTimer);
          if (readRes.ok) {
            const txt = await readRes.text();
            if (txt && txt.trim()) responseText = txt;
          }
        } catch {
          // Optional status read timeout
        }
      }
      return { ok: true, responseText };
    } catch (err: any) {
      window.clearTimeout(timer);
      return { ok: false, error: err?.message || 'Zebra Browser Print write failed.' };
    }
  }

  private async writeViaBrowserPrint(
    zpl: string,
    detection: ZebraBrowserPrintDetection
  ): Promise<{ sent: boolean; transport: string; responseText?: string; error?: string }> {
    if (!detection.available || !detection.baseUrl || !detection.device) {
      return {
        sent: false,
        transport: 'zebra_browser_print',
        error: detection.error || 'Zebra Browser Print unavailable.',
      };
    }

    const chunks = splitZplIntoSafeChunks(zpl, 14000);
    let lastResponseText: string | undefined;

    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) {
        // Brief non-blocking pace between label chunks so GC420t finishes feeding cleanly without red LED
        await sleepMs(180);
      }
      const res = await this.writeSingleChunkViaBrowserPrint(chunks[i], detection);
      if (!res.ok) {
        // Invalidate cache so next print retries detection cleanly
        this.browserPrintCache = null;
        return {
          sent: false,
          transport: 'zebra_browser_print',
          error: res.error || 'Zebra Browser Print write failed.',
        };
      }
      if (res.responseText) lastResponseText = res.responseText;
    }

    this.status = {
      connected: true,
      transport: 'zebra_browser_print',
      deviceName: `${detection.device.name || 'Zebra GC420t'} (Zebra Browser Print)`,
      lastError: null,
    };
    return {
      sent: true,
      transport: 'zebra_browser_print',
      responseText: lastResponseText,
    };
  }

  async connectWebUsb(): Promise<ZebraConnectionStatus> {
    const nav = navigator as any;
    if (!nav.usb) {
      this.status = {
        connected: false,
        transport: 'webusb',
        deviceName: 'WebUSB Unsupported',
        lastError: 'WebUSB requires Chrome/Edge on desktop. Use Local ZPL Bridge or Direct Thermal Print instead.',
      };
      return this.getStatus();
    }
    try {
      const device = await nav.usb.requestDevice({
        filters: [{ vendorId: 0x0a5f }], // Zebra Technologies VID
      });
      await device.open();
      if (device.configuration === null) {
        await device.selectConfiguration(1);
      }
      const iface = device.configuration.interfaces[0];
      await device.claimInterface(iface.interfaceNumber);
      const alt = iface.alternates[0];
      const outEp = alt.endpoints.find((e: any) => e.direction === 'out');
      const inEp = alt.endpoints.find((e: any) => e.direction === 'in');
      this.usbDevice = device;
      this.usbOutEndpoint = outEp?.endpointNumber ?? null;
      this.usbInEndpoint = inEp?.endpointNumber ?? null;
      this.status = {
        connected: true,
        transport: 'webusb',
        deviceName: device.productName || 'Zebra GC420t (WebUSB)',
        lastError: null,
      };
      return this.getStatus();
    } catch (err: any) {
      this.status = {
        connected: false,
        transport: 'webusb',
        deviceName: 'Zebra GC420t (Disconnected)',
        lastError: err?.message || 'USB connection cancelled or blocked by OS driver.',
      };
      return this.getStatus();
    }
  }

  /**
   * Silently re-opens a previously authorized Zebra WebUSB printer (VID 0x0A5F) without showing a popup.
   * Handles page reloads and USB port changes cleanly.
   */
  async tryAutoReconnectWebUsb(): Promise<boolean> {
    if (this.usbDevice?.opened && this.usbOutEndpoint !== null) {
      return true;
    }
    // Clear any stale/disconnected USB handle (e.g. after switching USB ports)
    if (this.usbDevice && !this.usbDevice.opened) {
      this.usbDevice = null;
      this.usbOutEndpoint = null;
      this.usbInEndpoint = null;
    }
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    if (!nav?.usb?.getDevices) return false;
    try {
      const devices: any[] = await nav.usb.getDevices();
      const zebra =
        devices.find((d) => d && d.vendorId === 0x0a5f && /gc420/i.test(String(d.productName || ''))) ||
        devices.find((d) => d && d.vendorId === 0x0a5f);
      if (!zebra) return false;
      if (!zebra.opened) {
        await zebra.open();
      }
      if (zebra.configuration === null) {
        await zebra.selectConfiguration(1);
      }
      const iface = zebra.configuration?.interfaces?.[0];
      if (!iface) return false;
      await zebra.claimInterface(iface.interfaceNumber);
      const alt = iface.alternates?.[0];
      const outEp = alt?.endpoints?.find((e: any) => e.direction === 'out');
      const inEp = alt?.endpoints?.find((e: any) => e.direction === 'in');
      if (!outEp) return false;
      this.usbDevice = zebra;
      this.usbOutEndpoint = outEp.endpointNumber;
      this.usbInEndpoint = inEp?.endpointNumber ?? null;
      this.status = {
        connected: true,
        transport: 'webusb',
        deviceName: zebra.productName || 'Zebra GC420t (WebUSB)',
        lastError: null,
      };
      return true;
    } catch {
      this.usbDevice = null;
      this.usbOutEndpoint = null;
      this.usbInEndpoint = null;
      return false;
    }
  }

  async connectWebSerial(): Promise<ZebraConnectionStatus> {
    const nav = navigator as any;
    if (!nav.serial) {
      this.status = {
        connected: false,
        transport: 'webserial',
        deviceName: 'WebSerial Unsupported',
        lastError: 'WebSerial requires Chrome/Edge on desktop. Use Local ZPL Bridge or Direct Thermal Print instead.',
      };
      return this.getStatus();
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      this.serialPort = port;
      this.status = {
        connected: true,
        transport: 'webserial',
        deviceName: 'Zebra GC420t (Serial COM)',
        lastError: null,
      };
      return this.getStatus();
    } catch (err: any) {
      this.status = {
        connected: false,
        transport: 'webserial',
        deviceName: 'Serial Port (Disconnected)',
        lastError: err?.message || 'Serial port selection cancelled.',
      };
      return this.getStatus();
    }
  }

  async testBridgeConnection(bridgeUrl: string): Promise<ZebraConnectionStatus> {
    try {
      const cleanUrl = bridgeUrl.trim();
      if (!cleanUrl) throw new Error('Bridge URL is empty.');
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 2500);
      const res = await fetch(cleanUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '~HQES\r\n',
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.status = {
        connected: true,
        transport: 'network_bridge',
        deviceName: `Zebra Bridge (${cleanUrl})`,
        lastError: null,
      };
      return this.getStatus();
    } catch (err: any) {
      this.status = {
        connected: false,
        transport: 'network_bridge',
        deviceName: 'Local ZPL Bridge (Offline)',
        lastError:
          err?.name === 'AbortError'
            ? 'Bridge timed out (start Zebra Browser Print or local raw bridge on localhost).'
            : err?.message || 'Unable to reach local Zebra bridge.',
      };
      return this.getStatus();
    }
  }

  async testTcpConnection(
    ipAddress: string,
    port = DEFAULT_NETWORK_PRINTER_PORT,
    mode: 'lan_tcp' | 'wifi_tcp' = 'lan_tcp'
  ): Promise<ZebraConnectionStatus> {
    const label = mode === 'wifi_tcp' ? 'Wi-Fi' : 'LAN';
    const res = await testNetworkPrinterConnection({
      ipAddress,
      port,
      transportMode: mode,
    });
    if (res.ok) {
      this.status = {
        connected: true,
        transport: mode,
        deviceName: `Zebra GC420t (${label} ${res.ipAddress}:${res.port})`,
        lastError: null,
      };
    } else {
      this.status = {
        connected: false,
        transport: mode,
        deviceName: `Zebra GC420t (${label} Offline)`,
        lastError: res.message,
      };
    }
    return this.getStatus();
  }

  async disconnect(): Promise<void> {
    try {
      if (this.usbDevice?.opened) {
        await this.usbDevice.close();
      }
    } catch {}
    try {
      if (this.serialPort) {
        await this.serialPort.close();
      }
    } catch {}
    this.usbDevice = null;
    this.usbOutEndpoint = null;
    this.usbInEndpoint = null;
    this.serialPort = null;
    this.status = {
      connected: false,
      transport: 'browser_direct',
      deviceName: 'System / Direct Thermal Driver',
      lastError: null,
    };
  }

  async sendRawZpl(
    zpl: string,
    cfg: ZebraGC420tConfig
  ): Promise<{ sent: boolean; transport: string; responseText?: string; error?: string }> {
    // Serialize all print jobs through a FIFO queue with a brief inter-job settle gap so
    // rapid consecutive labels never interleave or overflow the GC420t buffer (Label #2 Red LED fix).
    const runTask = async (): Promise<{
      sent: boolean;
      transport: string;
      responseText?: string;
      error?: string;
    }> => {
      const elapsed = Date.now() - this.lastWriteCompletedAt;
      if (this.lastWriteCompletedAt > 0 && elapsed < 180) {
        await sleepMs(180 - elapsed);
      }

      const result = await this.dispatchRawZplInternal(zpl, cfg);
      if (result.sent) {
        this.lastWriteCompletedAt = Date.now();
      }
      return result;
    };

    const nextPromise = this.writeQueue.then(runTask, runTask);
    this.writeQueue = nextPromise.then(
      () => undefined,
      () => undefined
    );
    return nextPromise;
  }

  private async dispatchRawZplInternal(
    zpl: string,
    cfg: ZebraGC420tConfig
  ): Promise<{ sent: boolean; transport: string; responseText?: string; error?: string }> {
    const chunks = splitZplIntoSafeChunks(zpl, 14000);
    const encoder = new TextEncoder();

    // 0. Direct LAN / Wi-Fi Raw TCP Port 9100 (explicitly selected in Zebra or Printer Profile settings)
    if (cfg.connectionType === 'lan_tcp' || cfg.connectionType === 'wifi_tcp') {
      const targetIp = (cfg.ipAddress || '').trim();
      const targetPort = cfg.port || DEFAULT_NETWORK_PRINTER_PORT;
      const modeLabel = cfg.connectionType === 'wifi_tcp' ? 'Wi-Fi' : 'LAN';
      for (let i = 0; i < chunks.length; i++) {
        if (i > 0) await sleepMs(140);
        const res = await sendRawBytesToNetworkPrinter({
          ipAddress: targetIp,
          port: targetPort,
          data: chunks[i],
          transportMode: cfg.connectionType,
          protocol: 'zpl',
        });
        if (!res.ok) {
          this.status = {
            connected: false,
            transport: cfg.connectionType,
            deviceName: `Zebra GC420t (${modeLabel} Offline)`,
            lastError: res.message,
          };
          return {
            sent: false,
            transport: cfg.connectionType,
            error: res.message,
          };
        }
      }
      this.status = {
        connected: true,
        transport: cfg.connectionType,
        deviceName: `Zebra GC420t (${modeLabel} ${targetIp}:${targetPort})`,
        lastError: null,
      };
      return {
        sent: true,
        transport: cfg.connectionType,
      };
    }

    // 0.5. Windows Desktop EXE Native Raw USB Spooler (winspool.drv RAW passthrough)
    // Sends raw ZPL (^MTD / ^MTT, calibration, and labels) directly to the Windows Zebra USB printer on ANY USB port
    // without requiring Zebra Browser Print or Zadig/WinUSB drivers.
    const desktopPrinterBridge =
      typeof window !== 'undefined' ? (window as any)?.myErpDesktop?.printer : null;
    if (desktopPrinterBridge && typeof desktopPrinterBridge.sendRawWindowsUsb === 'function') {
      try {
        const preferredName =
          this.browserPrintCache?.device?.provider === 'windows_raw_usb'
            ? this.browserPrintCache.device.uid
            : '';
        const winRes = await desktopPrinterBridge.sendRawWindowsUsb({
          printerName: preferredName,
          dataText: zpl,
          docTitle: 'Billing App Zebra ZPL',
        });
        if (winRes?.ok) {
          const resolvedName = winRes.printerName || preferredName || 'Zebra GC420t';
          this.status = {
            connected: true,
            transport: 'windows_raw_usb',
            deviceName: `${resolvedName} (Windows EXE Raw USB)`,
            lastError: null,
          };
          return {
            sent: true,
            transport: 'windows_raw_usb',
          };
        }
      } catch {
        // Fall through to WebUSB / Browser Print if Windows spooler call fails
      }
    }

    // 1. WebUSB (auto-rebinds previously paired Zebra USB printer if page reloaded or USB port changed)
    if ((!this.usbDevice || !this.usbDevice.opened || this.usbOutEndpoint === null) && cfg.connectionType === 'webusb') {
      await this.tryAutoReconnectWebUsb();
    }
    if (this.usbDevice && this.usbOutEndpoint !== null) {
      try {
        for (let i = 0; i < chunks.length; i++) {
          if (i > 0) await sleepMs(120);
          await this.usbDevice.transferOut(this.usbOutEndpoint, encoder.encode(chunks[i]));
        }
        let responseText: string | undefined;
        if (zpl.includes('~HQES') && this.usbInEndpoint !== null) {
          try {
            const readRes = await Promise.race([
              this.usbDevice.transferIn(this.usbInEndpoint, 512),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1200)),
            ]);
            if ((readRes as any)?.data) {
              responseText = new TextDecoder().decode((readRes as any).data);
            }
          } catch {}
        }
        return { sent: true, transport: 'webusb', responseText };
      } catch {
        // Stale USB handle (e.g. cable moved to another USB port) — drop it and fall through to Browser Print / Driver
        this.usbDevice = null;
        this.usbOutEndpoint = null;
        this.usbInEndpoint = null;
      }
    }

    // 2. WebSerial
    if (this.serialPort?.writable) {
      try {
        const writer = this.serialPort.writable.getWriter();
        try {
          for (let i = 0; i < chunks.length; i++) {
            if (i > 0) await sleepMs(120);
            await writer.write(encoder.encode(chunks[i]));
          }
        } finally {
          writer.releaseLock();
        }
        let responseText: string | undefined;
        if (zpl.includes('~HQES') && this.serialPort.readable) {
          const reader = this.serialPort.readable.getReader();
          try {
            const readRes = await Promise.race([
              reader.read(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1200)),
            ]);
            if ((readRes as any)?.value) {
              responseText = new TextDecoder().decode((readRes as any).value);
            }
          } catch {} finally {
            reader.releaseLock();
          }
        }
        return { sent: true, transport: 'webserial', responseText };
      } catch (err: any) {
        return { sent: false, transport: 'webserial', error: err?.message || 'Serial write failed.' };
      }
    }

    // 3. Auto-detected Local Zebra Browser Print (localhost:9101 / 127.0.0.1:9100)
    // If cached device write fails (e.g. after switching USB ports), re-probe fresh once and retry.
    const bp = await this.detectBrowserPrint(false);
    if (bp.available && bp.device) {
      const bpRes = await this.writeViaBrowserPrint(zpl, bp);
      if (bpRes.sent) {
        return bpRes;
      }
      const freshBp = await this.detectBrowserPrint(true);
      if (freshBp.available && freshBp.device) {
        const retryRes = await this.writeViaBrowserPrint(zpl, freshBp);
        if (retryRes.sent) {
          return retryRes;
        }
      }
    }

    // 4. Custom Local HTTP ZPL Bridge (when explicitly configured)
    if (cfg.connectionType === 'network_bridge' && cfg.bridgeUrl) {
      try {
        let lastText = '';
        for (let i = 0; i < chunks.length; i++) {
          if (i > 0) await sleepMs(120);
          const res = await fetch(cfg.bridgeUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: chunks[i],
          });
          lastText = await res.text().catch(() => '');
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        }
        return { sent: true, transport: 'network_bridge', responseText: lastText || undefined };
      } catch (err: any) {
        return { sent: false, transport: 'network_bridge', error: err?.message || 'Local ZPL bridge error.' };
      }
    }

    return {
      sent: false,
      transport: 'browser_direct',
      error: 'Zebra Browser Print not detected on localhost. Using browser window.print() fallback.',
    };
  }

  async runStatusCheck(cfg: ZebraGC420tConfig): Promise<ZebraDiagnosticReport> {
    const res = await this.sendRawZpl(buildZebraStatusQueryZpl(), cfg);
    if (res.sent && res.responseText) {
      return parseHqesResponse(res.responseText, cfg, res.transport);
    }
    if (res.sent) {
      return {
        checkedAt: new Date().toISOString(),
        connected: true,
        transport: res.transport,
        redSignalDetected: false,
        issues: [
          {
            code: 'NONE',
            severity: 'ok',
            title: 'Status Query (~HQES) Sent to Zebra GC420t',
            detail: 'Printer accepted ~HQES command without write errors. If red LED is still flashing after 1 label, run Calibrate Labels (~JC).',
            recommendedAction: 'If red LED persists, run Auto-Fix Red Signal (~JC + ^MTD/^MTT + ^JUS).',
            autoFixable: true,
          },
        ],
      };
    }

    return {
      checkedAt: new Date().toISOString(),
      connected: false,
      transport: cfg.connectionType,
      redSignalDetected: false,
      issues: [
        {
          code: 'PRINTER_DISCONNECTED',
          severity: 'warning',
          title: 'Direct Raw ZPL Link Not Active (OS Driver Mode)',
          detail:
            'Browser Direct Print works through your Windows/macOS Zebra GC420t driver. Connect via WebUSB, WebSerial, or Local Bridge to send raw ~JC calibration and read live ~HQES sensor telemetry directly.',
          recommendedAction:
            'Connect WebUSB / WebSerial / Local Bridge, or copy the ~JC calibration ZPL command to send via Zebra Setup Utilities.',
          autoFixable: true,
        },
      ],
    };
  }
}

export const zebraPrinterTransport = new ZebraPrinterTransportManager();

export async function copyZplToClipboard(zpl: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(zpl);
      return true;
    }
  } catch {
    // Clipboard unavailable
  }
  return false;
}

export function downloadZplFile(zpl: string, filename = 'zebra-gc420t-config.zpl'): boolean {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    const blob = new Blob([zpl], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return true;
  } catch {
    return false;
  }
}

export interface ZebraPrintMethodApplyResult {
  sent: boolean;
  transport: string;
  zpl: string;
  methodCode: '^MTD' | '^MTT';
  methodLabel: string;
  error?: string;
}

export async function applyZebraPrintMethodToHardware(
  cfg: ZebraGC420tConfig
): Promise<ZebraPrintMethodApplyResult> {
  const methodCode: '^MTD' | '^MTT' = cfg.printMethod === 'THERMAL_TRANSFER' ? '^MTT' : '^MTD';
  const methodLabel =
    cfg.printMethod === 'THERMAL_TRANSFER'
      ? 'Thermal Transfer (^MTT · With Ribbon)'
      : 'Direct Thermal (^MTD · No Ribbon)';
  const zpl = buildZebraPrintMethodSwitchZpl(cfg, true);
  const res = await zebraPrinterTransport.sendRawZpl(zpl, cfg);
  return {
    sent: res.sent,
    transport: res.transport,
    zpl,
    methodCode,
    methodLabel,
    error: res.error,
  };
}

export async function executeZebraCalibrate(
  cfg: ZebraGC420tConfig
): Promise<{ sent: boolean; downloaded: boolean; copied: boolean; transport: string; zpl: string }> {
  const calZpl = buildZebraCalibrateZpl(cfg);
  const res = await zebraPrinterTransport.sendRawZpl(calZpl, cfg);
  if (res.sent) {
    return { sent: true, downloaded: false, copied: false, transport: res.transport, zpl: calZpl };
  }
  const copied = await copyZplToClipboard(calZpl);
  return { sent: false, downloaded: false, copied, transport: res.transport, zpl: calZpl };
}
