import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  FileText,
  Download,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import type { Branch, DailyCashVoucher, EmployeeUser, EpsonTmU220HardwareConfig, ShopSettings } from '../types/erp';
import {
  amountToEnglishWordsQar,
  buildEpsonTmU220VoucherText,
  buildZebraVoucherZpl,
  resolveSupervisorStoreHeader,
  resolveVoucherSerialNumber,
  splitQarRiyalsDirhams,
} from '../services/supervisorDriverStoreService';
import {
  DEFAULT_EPSON_TM_U220_CONFIG,
  dispatchEpsonTmU220EscPos,
  encodeLineForEscPos,
  sanitizeEpsonTmU220Config,
} from '../services/epsonTmU220Engine';
import { zebraConfigStore } from '../services/zebraConfigService';
import { zebraPrinterTransport } from '../services/zebraPrinterEngine';
import type { BillPrinterProfile } from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import {
  buildUnifiedPrintCss,
  getPrintFontStack,
  PRINT_GOOGLE_FONTS_LINK_HTML,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';

export function escapeVoucherHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeVoucherImageUrl(rawUrl: string | undefined): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (/^(https?:\/\/|data:image\/[a-zA-Z0-9.+-]+;base64,|\/)/i.test(trimmed)) {
    return escapeVoucherHtml(trimmed);
  }
  return '';
}

export function buildEpsonTmU220VoucherEscPosBytes(
  epsonText: string,
  rawConfig?: Partial<EpsonTmU220HardwareConfig>,
): Uint8Array {
  const cfg = sanitizeEpsonTmU220Config(rawConfig || DEFAULT_EPSON_TM_U220_CONFIG);
  const bytes: number[] = [
    0x1b, 0x40, // ESC @ — Initialize printer
    0x1b, 0x4d, cfg.hardwareFont === 'FONT_B' ? 0x01 : 0x00, // Select Font A / Font B
  ];
  for (const line of String(epsonText || '').split('\n')) {
    bytes.push(...encodeLineForEscPos(line, cfg.arabicCodePage));
    bytes.push(0x0a);
  }
  const feedLines = Math.max(2, Math.min(8, Number(cfg.paperFeedLines ?? 4)));
  for (let i = 0; i < feedLines; i++) {
    bytes.push(0x0a);
  }
  if (cfg.autoCut !== false) {
    bytes.push(0x1d, 0x56, 0x42, 0x00); // GS V B 0 — Partial cut
  }
  return new Uint8Array(bytes);
}

export type VoucherTemplateStyle = 'official_bilingual' | 'detailed_accounting';
export type VoucherPrinterTarget =
  | 'a4_standard'
  | 'thermal_80mm'
  | 'thermal_76mm'
  | 'thermal_58mm'
  | 'epson_tm_u220'
  | 'zebra_gc420t';

interface OfficialCashVoucherModalProps {
  voucher: DailyCashVoucher | null;
  settings: ShopSettings;
  branch?: Branch | null;
  currentUser?: EmployeeUser | null;
  initialTemplate?: VoucherTemplateStyle;
  onClose: () => void;
}

/**
 * Unified Cash Receipt Voucher Preview, Print, PDF & Excel Modal:
 * 1. Official Bilingual Store Receipt Voucher (EN + AR magenta/burgundy #9E0B57 layout matching user's official voucher book, dynamic Shop/Branch settings, Arial + Arabic RTL).
 * 2. Detailed Driver/Supervisor Accounting Voucher (Closing, Driver Recv, Supervisor Recv, Pending, Remaining, Difference, Barcode).
 * 3. Multi-Printer Compatibility: A4, 80mm, 76mm, 58mm, Epson TM-U220 Direct Text-Only, Zebra GC420t 52x25mm ZPL.
 */
export const OfficialCashVoucherModal: React.FC<OfficialCashVoucherModalProps> = ({
  voucher,
  settings,
  branch,
  currentUser,
  initialTemplate = 'official_bilingual',
  onClose,
}) => {
  const [template, setTemplate] = useState<VoucherTemplateStyle>(initialTemplate);
  const [printerTarget, setPrinterTarget] = useState<VoucherPrinterTarget>('a4_standard');
  const [copiedMsg, setCopiedMsg] = useState('');
  const [styleTick, setStyleTick] = useState(0);
  const barcodeSvgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setStyleTick((v) => v + 1));
  }, []);

  useEffect(() => {
    setTemplate(initialTemplate);
  }, [initialTemplate, voucher?.id]);

  useEffect(() => {
    if (!voucher || !barcodeSvgRef.current) return;
    try {
      JsBarcode(barcodeSvgRef.current, voucher.voucherNumber, {
        format: 'CODE128',
        width: 1.8,
        height: 44,
        displayValue: true,
        fontSize: 13,
        font: 'Arial',
        margin: 4,
      });
    } catch {
      // ignore invalid barcode characters
    }
  }, [voucher, template, printerTarget]);

  const headerInfo = useMemo(
    () => resolveSupervisorStoreHeader(settings, voucher, branch),
    [voucher, branch, settings],
  );

  if (!voucher) return null;

  void styleTick;
  const activePrintFontStack = getPrintFontStack();
  const cur = settings?.currency || 'QAR';
  const { riyals, dirhams } = splitQarRiyalsDirhams(voucher.supervisorReceivedAmount);
  const amountWords = amountToEnglishWordsQar(voucher.supervisorReceivedAmount, cur);
  const serialNumber = resolveVoucherSerialNumber(voucher);
  const isThermalTarget =
    printerTarget === 'thermal_58mm' ||
    printerTarget === 'thermal_76mm' ||
    printerTarget === 'thermal_80mm';
  const thermalPaperMm =
    printerTarget === 'thermal_58mm' ? '58mm' : printerTarget === 'thermal_76mm' ? '76mm' : '80mm';
  const thermalPreviewMaxWidthClass =
    printerTarget === 'thermal_58mm'
      ? 'max-w-[240px]'
      : printerTarget === 'thermal_76mm'
      ? 'max-w-[300px]'
      : 'max-w-[324px]';
  const [yyyy, mm, dd] = (voucher.voucherDate || '').split('-');
  const epsonText = buildEpsonTmU220VoucherText(voucher, settings);
  const zebraZpl = buildZebraVoucherZpl(voucher, cur);

  const handleExportExcel = () => {
    const rows = [
      {
        'Voucher No': voucher.voucherNumber,
        'Serial No': serialNumber,
        'Voucher Date': voucher.voucherDate,
        'Voucher Time': voucher.voucherTime,
        Branch: voucher.branchName,
        'Closing Ref': voucher.closingRefNumber || '',
        'Collection Ref': voucher.collectionRefNumber || '',
        Salesman: voucher.salesmanName,
        Driver: voucher.driverName,
        Supervisor: voucher.supervisorName,
        [`Cash Closing (${cur})`]: voucher.cashClosingAmount,
        [`Driver Received (${cur})`]: voucher.driverReceivedAmount,
        [`Supervisor Received (${cur})`]: voucher.supervisorReceivedAmount,
        [`Previous Pending (${cur})`]: voucher.previousPendingAmount,
        [`Remaining Amount (${cur})`]: voucher.remainingAmount,
        [`Cash Difference (${cur})`]: voucher.cashDifference,
        'Difference Reason': voucher.differenceReason || '',
        'Payment Mode': voucher.paymentMode.toUpperCase(),
        'In Settlement Of': voucher.inSettlementOf,
        Status: voucher.approvalStatus.toUpperCase(),
        'Confirmed By': voucher.confirmedBy,
        'Confirmed At': voucher.confirmedAt,
      },
    ];
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cash Voucher');
    if (voucher.includedReceiveDetails && voucher.includedReceiveDetails.length > 0) {
      const detailRows = voucher.includedReceiveDetails.map((d, idx) => ({
        '#': idx + 1,
        'Receive Ref': d.receiveRefNumber,
        'Closing Ref': d.closingRefNumber,
        'Closing Date': d.closingDate,
        'Received Date': d.receivedDate,
        'Driver / Given By': d.driverName,
        Salesman: d.salesmanName,
        Mode: d.paymentMode.toUpperCase(),
        [`Amount (${cur})`]: Number(d.amount || 0),
        Remarks: d.remarks || '',
      }));
      const wsDetails = XLSX.utils.json_to_sheet(detailRows);
      XLSX.utils.book_append_sheet(wb, wsDetails, 'Included Receipts');
    }
    XLSX.writeFile(wb, `${voucher.voucherNumber}_${voucher.voucherDate}.xlsx`);
  };

  const handleCopyRaw = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`${label} copied!`);
      setTimeout(() => setCopiedMsg(''), 2500);
    } catch {
      setCopiedMsg('Copy failed');
    }
  };

  const generateInlineBarcodeSvg = (codeValue: string): string => {
    try {
      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(svgEl, codeValue, {
        format: 'CODE128',
        width: 1.3,
        height: 24,
        displayValue: true,
        fontSize: 9,
        font: 'Arial',
        margin: 1,
      });
      return new XMLSerializer().serializeToString(svgEl);
    } catch {
      return `<div class="code">${escapeVoucherHtml(codeValue)}</div>`;
    }
  };

  const buildPrintableHtml = (): string => {
    const esc = escapeVoucherHtml;
    const safeShopEn = esc(headerInfo.shopEn);
    const safeShopAr = esc(headerInfo.shopAr);
    const safeSubtitleEn = esc(headerInfo.subtitleEn);
    const safeSubtitleAr = esc(headerInfo.subtitleAr);
    const safeDivisionEn = esc(headerInfo.divisionEn);
    const safeDivisionAr = esc(headerInfo.divisionAr);
    const safePhone = esc(headerInfo.phone);
    const safeAddress = esc(headerInfo.address);
    const safeCrNumber = esc(headerInfo.crNumber);
    const safeLogoUrl = sanitizeVoucherImageUrl(headerInfo.logoUrl);
    const safeFallbackMonogram = esc(headerInfo.fallbackMonogram);
    const safeStoreSupervisor = esc(headerInfo.supervisorName);
    const safeVoucherNo = esc(voucher.voucherNumber);
    const safeReceiptBookNo = esc(serialNumber);
    const safeVoucherDate = esc(voucher.voucherDate);
    const safeVoucherTime = esc(voucher.voucherTime);
    const safeBranchName = esc(voucher.branchName);
    const safeSalesmanName = esc(voucher.salesmanName);
    const safeDriverName = esc(voucher.driverName);
    const safeSupervisorName = esc(voucher.supervisorName || headerInfo.supervisorName);
    const safeConfirmedBy = esc(voucher.confirmedBy);
    const safeClosingRef = esc(voucher.closingRefNumber || '—');
    const safeCollectionRef = esc(voucher.collectionRefNumber || '—');
    const safeAmountWords = esc(amountWords);
    const safeReceivedFrom = esc(
      voucher.receivedFromLabel ||
        `${voucher.branchName} (Driver: ${voucher.driverName} / Salesman: ${voucher.salesmanName})`,
    );
    const safePaymentDetail = esc(
      voucher.paymentMode === 'cash'
        ? 'CASH'
        : `${voucher.paymentMode.toUpperCase()} ${voucher.chequeNumber || ''}`.trim(),
    );
    const safeChequeDate = esc(voucher.chequeDate || voucher.voucherDate);
    const safeDrawnOn = esc(
      voucher.drawnOn ||
        `${voucher.branchName} — Ref: ${voucher.closingRefNumber || voucher.collectionRefNumber || voucher.voucherNumber}`,
    );
    const safeSettlement = esc(voucher.inSettlementOf);
    const safeDiffReason = esc(voucher.differenceReason || 'Noted');
    const safeRemarks = esc(voucher.remarks || voucher.inSettlementOf);
    const safeStatus = esc(voucher.approvalStatus.toUpperCase());
    const safeRiyals = esc(riyals);
    const safeDirhams = esc(dirhams);
    const safeDd = esc(dd || '--');
    const safeMm = esc(mm || '--');
    const safeYyyy = esc(yyyy || '----');
    const thermalIncludedHtml = '';
    const officialIncludedHtml = '';
    const detailedIncludedHtml = '';

    if (printerTarget === 'epson_tm_u220') {
      return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} - Epson TM-U220</title>
<style>
  @page { size: 76mm auto; margin: 2mm; }
  body { font-family: 'Courier New', monospace; font-size: 12px; font-weight: 700; color: #000; margin: 0; padding: 2mm; white-space: pre; line-height: 1.25; }
</style>
</head>
<body>${esc(epsonText)}</body>
</html>`;
    }

    if (printerTarget === 'zebra_gc420t') {
      const inlineBarcodeSvg = generateInlineBarcodeSvg(voucher.voucherNumber);
      return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} - Zebra GC420t 52x25mm</title>
<style>
  @page { size: 52mm 25mm; margin: 0; }
  body { margin: 0; padding: 1mm 1.5mm; font-family: Arial, sans-serif; width: 49mm; height: 23mm; box-sizing: border-box; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }
  .top { font-size: 6.5pt; font-weight: 700; display: flex; justify-content: space-between; }
  .mid { font-size: 8pt; font-weight: 800; text-align: center; line-height: 1.1; }
  .bc { display: flex; justify-content: center; align-items: center; max-height: 11mm; overflow: hidden; }
  .bc svg { max-width: 47mm; max-height: 10.5mm; height: auto; }
  .code { font-family: 'Courier New', monospace; font-size: 8pt; font-weight: 700; text-align: center; letter-spacing: 0.8px; border: 1px solid #000; padding: 1px 3px; }
  .bot { font-size: 5.8pt; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
</head>
<body>
  <div class="top"><span>${esc(voucher.branchName.slice(0, 18))}</span><span>${safeVoucherDate}</span></div>
  <div class="mid">${cur} ${voucher.supervisorReceivedAmount.toFixed(2)}</div>
  <div class="bc">${inlineBarcodeSvg}</div>
  <div class="bot">DRV: ${esc(voucher.driverName.slice(0, 12))} | SUP: ${esc(voucher.supervisorName.slice(0, 12))}</div>
</body>
</html>`;
    }

    if (printerTarget === 'thermal_58mm' || printerTarget === 'thermal_76mm' || printerTarget === 'thermal_80mm') {
      const widthMm = printerTarget === 'thermal_58mm' ? '58mm' : printerTarget === 'thermal_76mm' ? '76mm' : '80mm';
      const contentWidthMm = printerTarget === 'thermal_58mm' ? '54mm' : printerTarget === 'thermal_76mm' ? '72mm' : '76mm';
      const baseFontPx = printerTarget === 'thermal_58mm' ? '10px' : '11px';
      const thermalBarcodeSvg = generateInlineBarcodeSvg(voucher.voucherNumber);

      if (template === 'official_bilingual') {
        return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} (${widthMm} Thermal)</title>
${PRINT_GOOGLE_FONTS_LINK_HTML}
<style>
  @page { size: ${widthMm} auto; margin: 1.5mm; }
  * { box-sizing: border-box; }
  html, body { width: ${contentWidthMm}; max-width: ${contentWidthMm}; margin: 0 auto; padding: 0; background: #fff; color: #000; font-family: ${getPrintFontStack()}; font-size: ${baseFontPx}; line-height: 1.3; }
  .receipt { width: 100%; padding: 1.5mm; }
  .center { text-align: center; }
  .bold { font-weight: 600; }
  .ar { direction: rtl; font-family: 'Noto Sans Arabic', ${getPrintFontStack()}; }
  .hr { border-top: 1px dashed #000; margin: 5px 0; }
  .hr-solid { border-top: 1.5px solid #000; margin: 5px 0; }
  .amt-box { border: 1.5px solid #000; padding: 4px 6px; margin: 5px 0; display: flex; justify-content: space-between; align-items: center; }
  .kv { width: 100%; border-collapse: collapse; font-size: ${baseFontPx}; }
  .kv td { padding: 2px 0; vertical-align: top; }
  .kv td:first-child { font-weight: 700; }
  .kv td:last-child { text-align: right; font-weight: 400; }
  .field { border-bottom: 1px dotted #444; padding: 3px 0; font-size: 10px; }
  .field-lbl { display: flex; justify-content: space-between; font-weight: 700; font-size: 9.5px; }
  .field-val { font-weight: 400; margin-top: 1px; word-break: break-word; }
  .field-val-em { font-weight: 400; margin-top: 1px; word-break: break-word; }
  .sigs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; margin-top: 14px; text-align: center; font-size: 8.5px; font-weight: 700; }
  .sig-line { border-top: 1px dashed #000; padding-top: 2px; margin-top: 14px; font-weight: 700; }
  ${buildUnifiedPrintCss()}
</style>
</head>
<body data-erp-print-surface="true" class="erp-common-print-thermal">
<div class="receipt">
  ${safeLogoUrl ? `<div class="center" style="margin-bottom:3px"><img src="${safeLogoUrl}" alt="${safeShopEn}" style="max-height:36px;max-width:96px;object-fit:contain;margin:0 auto" /></div>` : ''}
  <div class="center bold" style="font-size:13px">${safeShopEn}</div>
  ${safeShopAr ? `<div class="center ar bold" style="font-size:12px">${safeShopAr}</div>` : ''}
  ${safeDivisionEn ? `<div class="center" style="font-size:9px;font-weight:400">${safeDivisionEn}</div>` : ''}
  ${safeAddress ? `<div class="center" style="font-size:9.5px">${safeAddress}</div>` : ''}
  ${safePhone ? `<div class="center" style="font-size:9.5px">Tel: ${safePhone}</div>` : ''}
  ${safeCrNumber ? `<div class="center" style="font-size:9px">CR: ${safeCrNumber}</div>` : ''}
  <div class="hr-solid"></div>
  <div class="center bold" style="font-size:11.5px">CASH / CHEQUE RECEIPT VOUCHER</div>
  <div class="center ar bold" style="font-size:11px">سند قبض نقداً / شيك</div>
  <div class="hr"></div>
  <table class="kv">
    <tr><td>Serial No. / الرقم</td><td>No. ${safeReceiptBookNo}</td></tr>
    <tr><td>Voucher Ref</td><td>${safeVoucherNo}</td></tr>
    <tr><td>Date / التاريخ</td><td>${safeDd}/${safeMm}/${safeYyyy} ${safeVoucherTime}</td></tr>
    <tr><td>Branch / الفرع</td><td>${safeBranchName}</td></tr>
  </table>
  <div class="amt-box">
    <span style="font-weight:400">${cur} ${voucher.supervisorReceivedAmount.toFixed(2)}</span>
    <span class="ar" style="font-weight:700">المبلغ</span>
  </div>
  <div class="field">
    <div class="field-lbl"><span>Received From</span><span class="ar">استلمنا من</span></div>
    <div class="field-val">${safeReceivedFrom}</div>
  </div>
  <div class="field">
    <div class="field-lbl"><span>The Sum of ${cur}.</span><span class="ar">مبلغ وقدره</span></div>
    <div class="field-val">${safeAmountWords}</div>
  </div>
  <div class="field">
    <div class="field-lbl"><span>Cash / Cheque</span><span class="ar">نقداً / شيك</span></div>
    <div class="field-val">${safePaymentDetail} | ${safeChequeDate}</div>
  </div>
  <div class="field">
    <div class="field-lbl"><span>Drawn On</span><span class="ar">مسحوب على</span></div>
    <div class="field-val">${safeDrawnOn}</div>
  </div>
  <div class="field" style="border-bottom:none">
    <div class="field-lbl"><span>In Settlement Of</span><span class="ar">وذلك عن</span></div>
    <div class="field-val">${safeSettlement}${Math.abs(voucher.cashDifference) > 0.009 ? ` (Diff: ${cur} ${voucher.cashDifference.toFixed(2)})` : ''}</div>
  </div>
  ${thermalIncludedHtml}
  <div class="hr"></div>
  <div class="sigs">
    <div><div class="sig-line">Manager</div></div>
    <div><div class="sig-line">Accountant</div></div>
    <div><div class="sig-line">Receiver</div></div>
  </div>
</div>
</body>
</html>`;
      }

      return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} (${widthMm} Thermal)</title>
${PRINT_GOOGLE_FONTS_LINK_HTML}
<style>
  @page { size: ${widthMm} auto; margin: 1.5mm; }
  * { box-sizing: border-box; }
  html, body { width: ${contentWidthMm}; max-width: ${contentWidthMm}; margin: 0 auto; padding: 0; background: #fff; color: #000; font-family: ${getPrintFontStack()}; font-size: ${baseFontPx}; line-height: 1.3; }
  .receipt { width: 100%; padding: 1.5mm; }
  .center { text-align: center; }
  .bold { font-weight: 600; }
  .ar { direction: rtl; font-family: 'Noto Sans Arabic', ${getPrintFontStack()}; }
  .hr { border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; font-size: ${baseFontPx}; }
  td { padding: 2px 0; vertical-align: top; font-weight: 400; }
  td:first-child { font-weight: 700; }
  td:last-child { text-align: right; font-weight: 400; }
  .bc { text-align: center; margin-top: 6px; }
  .bc svg { max-width: 100%; height: auto; }
  ${buildUnifiedPrintCss()}
</style>
</head>
<body data-erp-print-surface="true" class="erp-common-print-thermal">
<div class="receipt">
  ${safeLogoUrl ? `<div class="center" style="margin-bottom:3px"><img src="${safeLogoUrl}" alt="${safeShopEn}" style="max-height:36px;max-width:96px;object-fit:contain;margin:0 auto" /></div>` : ''}
  <div class="center bold" style="font-size:13px">${safeShopEn}</div>
  ${safeShopAr ? `<div class="center ar bold" style="font-size:12px">${safeShopAr}</div>` : ''}
  ${safeDivisionEn ? `<div class="center" style="font-size:9px;font-weight:400">${safeDivisionEn}</div>` : ''}
  ${safeAddress ? `<div class="center" style="font-size:9.5px">${safeAddress}</div>` : ''}
  ${safePhone ? `<div class="center" style="font-size:9.5px">Tel: ${safePhone}</div>` : ''}
  ${safeCrNumber ? `<div class="center" style="font-size:9px">CR: ${safeCrNumber}</div>` : ''}
  <div class="hr"></div>
  <div class="center bold">CASH RECEIPT VOUCHER</div>
  <div class="center" style="font-size:9.5px">(Accounting Detail • ${widthMm})</div>
  <div class="hr"></div>
  <table>
    <tr><td>Serial No</td><td>No. ${safeReceiptBookNo}</td></tr>
    <tr><td>Voucher No</td><td>${safeVoucherNo}</td></tr>
    <tr><td>Date / Time</td><td>${safeVoucherDate} ${safeVoucherTime}</td></tr>
    <tr><td>Branch</td><td>${safeBranchName}</td></tr>
    <tr><td>Closing Ref</td><td>${safeClosingRef}</td></tr>
    <tr><td>Salesman</td><td>${safeSalesmanName}</td></tr>
    <tr><td>Driver</td><td>${safeDriverName}</td></tr>
    <tr><td>Supervisor</td><td>${safeSupervisorName}</td></tr>
  </table>
  <div class="hr"></div>
  <table>
    <tr><td>Cash Closing</td><td>${cur} ${voucher.cashClosingAmount.toFixed(2)}</td></tr>
    <tr><td>Driver Recv</td><td>${cur} ${voucher.driverReceivedAmount.toFixed(2)}</td></tr>
    <tr><td style="font-weight:700">Total Received</td><td style="font-weight:400">${cur} ${voucher.supervisorReceivedAmount.toFixed(2)}</td></tr>
    <tr><td>Prev Pending</td><td>${cur} ${voucher.previousPendingAmount.toFixed(2)}</td></tr>
    <tr><td>Remaining</td><td>${cur} ${voucher.remainingAmount.toFixed(2)}</td></tr>
    ${Math.abs(voucher.cashDifference) > 0.009 ? `<tr><td>Difference</td><td>${cur} ${voucher.cashDifference.toFixed(2)}</td></tr>` : ''}
  </table>
  ${thermalIncludedHtml}
  <div class="hr"></div>
  <div style="font-size:9.5px;font-weight:400"><strong>In Words:</strong> ${safeAmountWords}</div>
  <div style="font-size:9.5px;font-weight:400"><strong>Settlement:</strong> ${safeSettlement}</div>
  <div style="font-size:9.5px;font-weight:400"><strong>Status:</strong> ${safeStatus}</div>
  <div class="hr"></div>
  <div style="display:flex;justify-content:space-between;margin-top:16px;font-size:9.5px;font-weight:700">
    <span>Driver Sign</span><span>Supervisor Sign</span>
  </div>
  <div class="bc">${thermalBarcodeSvg}</div>
</div>
</body>
</html>`;
    }

    // A4 Landscape Print — Official Bilingual or Detailed Accounting
    if (template === 'official_bilingual') {
      return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} - Official Cash Receipt Voucher</title>
${PRINT_GOOGLE_FONTS_LINK_HTML}
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: ${getPrintFontStack()}; color: #9E0B57; margin: 0; padding: 0; background: #fff; }
  .sheet { border: 2px solid #9E0B57; border-radius: 6px; padding: 14px 20px; max-width: 268mm; margin: 0 auto; position: relative; }
  .ar { direction: rtl; font-family: 'Noto Sans Arabic', ${getPrintFontStack()}; }
  .header { display: grid; grid-template-columns: 1fr 120px 1fr; gap: 10px; align-items: start; }
  .shop-en { font-size: 18px; font-weight: 600; letter-spacing: 0.25px; }
  .shop-ar { font-size: 20px; font-weight: 600; text-align: right; }
  .sub { font-size: 11px; font-weight: 400; margin-top: 2px; }
  .meta-lines { font-size: 11px; font-weight: 400; line-height: 1.45; margin-top: 6px; }
  .meta-lbl { font-weight: 700; }
  .meta-em { font-weight: 400; color: #111; }
  .logo-box { text-align: center; }
  .logo-box img { max-height: 68px; max-width: 108px; object-fit: contain; }
  .logo-fallback { background: #9E0B57; color: #fff; font-weight: 700; font-size: 20px; padding: 12px 10px; border-radius: 4px; }
  .title-block { text-align: center; margin-top: 4px; }
  .title-ar { font-size: 17px; font-weight: 700; }
  .title-en { font-size: 15px; font-weight: 700; border-bottom: 1.5px solid #9E0B57; display: inline-block; padding-bottom: 2px; }
  .amount-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 10px; gap: 12px; }
  .amt-table { border-collapse: collapse; }
  .amt-table th { font-size: 11px; padding: 2px 10px; font-weight: 700; }
  .amt-table td { border: 1.5px solid #9E0B57; padding: 6px 12px; font-size: 15px; font-weight: 400; color: #111; text-align: center; min-width: 54px; font-variant-numeric: tabular-nums; }
  .amt-label { color: #9E0B57 !important; font-style: italic; font-weight: 700 !important; font-size: 13px !important; }
  .vno { font-size: 20px; font-weight: 400; color: #DC2626; font-variant-numeric: tabular-nums; }
  .vno-prefix { color: #9E0B57; font-size: 16px; font-weight: 700; margin-right: 4px; }
  .date-box { font-size: 13px; font-weight: 700; }
  .date-val { color: #111; font-weight: 400; border-bottom: 1px solid #9E0B57; padding: 0 8px; font-variant-numeric: tabular-nums; }
  .body-box { border: 1.5px solid #9E0B57; padding: 10px 14px; margin-top: 10px; }
  .field-row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 6px 0; border-bottom: 1px dotted #9E0B57; font-size: 13px; font-weight: 700; }
  .field-val { flex: 1; text-align: center; color: #111; font-weight: 400; font-size: 13px; }
  .field-val-em { flex: 1; text-align: center; color: #111; font-weight: 400; font-size: 13px; }
  .sig-box { border: 1.5px solid #9E0B57; margin-top: 10px; padding: 10px 14px 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; text-align: center; font-size: 12px; font-weight: 700; }
  .sig-line { border-bottom: 1px dashed #9E0B57; height: 26px; margin-top: 4px; color: #111; font-size: 11px; font-weight: 400; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 2px; }
  .watermark { position: absolute; top: 45%; left: 50%; transform: translate(-50%,-50%) rotate(-18deg); font-size: 56px; font-weight: 700; color: rgba(220,38,38,0.18); pointer-events: none; }
  ${buildUnifiedPrintCss()}
</style>
</head>
<body data-erp-print-surface="true" class="erp-common-print-doc">
  <div class="sheet">
    ${voucher.approvalStatus === 'cancelled' ? '<div class="watermark">CANCELLED</div>' : ''}
    <div class="header">
      <div>
        <div class="shop-en">${safeShopEn}</div>
        ${safeSubtitleEn ? `<div class="sub">${safeSubtitleEn}</div>` : ''}
        <div class="meta-lines">
          ${safePhone ? `<div><span class="meta-lbl">Mob.:</span> ${safePhone}</div>` : ''}
          ${safeAddress ? `<div>${safeAddress}</div>` : ''}
          ${safeCrNumber ? `<div><span class="meta-lbl">CR No.:</span> ${safeCrNumber}</div>` : ''}
          ${safeStoreSupervisor ? `<div><span class="meta-lbl">Supervisor:</span> <span class="meta-em">${safeStoreSupervisor}</span></div>` : ''}
          <div><span class="meta-lbl">Branch:</span> <span class="meta-em">${safeBranchName}</span></div>
        </div>
      </div>
      <div class="logo-box">
        ${safeLogoUrl ? `<img src="${safeLogoUrl}" alt="${safeShopEn}" />` : `<div class="logo-fallback">${safeFallbackMonogram}</div>`}
        ${safeDivisionAr ? `<div class="ar" style="font-size:11px;font-weight:700;margin-top:4px">${safeDivisionAr}</div>` : ''}
        ${safeDivisionEn ? `<div style="font-size:10px;font-weight:400;font-style:italic">${safeDivisionEn}</div>` : ''}
        <div style="font-size:10.5px;font-weight:400;margin-top:3px">${safeVoucherNo}</div>
      </div>
      <div class="ar">
        ${safeShopAr ? `<div class="shop-ar">${safeShopAr}</div>` : `<div class="shop-ar">${safeShopEn}</div>`}
        ${safeSubtitleAr ? `<div class="sub">${safeSubtitleAr}</div>` : ''}
        <div class="meta-lines">
          ${safePhone ? `<div><span class="meta-lbl">جوال :</span> ${safePhone}</div>` : ''}
          ${safeAddress ? `<div>${safeAddress}</div>` : ''}
          ${safeCrNumber ? `<div><span class="meta-lbl">س.ت رقم :</span> ${safeCrNumber}</div>` : ''}
          ${safeStoreSupervisor ? `<div><span class="meta-lbl">المشرف :</span> <span class="meta-em">${safeStoreSupervisor}</span></div>` : ''}
          <div><span class="meta-lbl">الفرع :</span> <span class="meta-em">${safeBranchName}</span></div>
        </div>
      </div>
    </div>

    <div class="title-block">
      <div class="title-ar ar">سند قبض نقداً / شيك</div>
      <div class="title-en">Cash/Cheque Receipt Voucher</div>
    </div>

    <div class="amount-row">
      <table class="amt-table">
        <tr><th></th><th>${cur} ريال</th><th>Dh درهم</th><th></th></tr>
        <tr>
          <td class="amt-label">Amount</td>
          <td>${safeRiyals}</td>
          <td>${safeDirhams}</td>
          <td class="amt-label ar">المبلغ</td>
        </tr>
      </table>
      <div class="vno"><span class="vno-prefix">No.</span>${safeReceiptBookNo}</div>
      <div class="date-box">Date : <span class="date-val">${safeDd} / ${safeMm} / ${safeYyyy}</span> <span class="ar">: التاريخ</span></div>
    </div>

    <div class="body-box">
      <div class="field-row">
        <span>Received from Mr./Messrs.</span>
        <span class="field-val">${safeReceivedFrom}</span>
        <span class="ar">استلمنا من السيد / السادة</span>
      </div>
      <div class="field-row">
        <span>The Sum of ${cur}.</span>
        <span class="field-val">${safeAmountWords}</span>
        <span class="ar">مبلغ و قدره</span>
      </div>
      <div class="field-row">
        <span>By Cash / Cheque No.</span>
        <span class="field-val">${safePaymentDetail} &nbsp;|&nbsp; Date: ${safeChequeDate}</span>
        <span class="ar">نقداً / شيك رقم</span>
      </div>
      <div class="field-row">
        <span>Drawn on</span>
        <span class="field-val">${safeDrawnOn}</span>
        <span class="ar">مسحوب على</span>
      </div>
      <div class="field-row" style="border-bottom:none">
        <span>In Settlement of</span>
        <span class="field-val">${safeSettlement}${Math.abs(voucher.cashDifference) > 0.009 ? ` (Diff: ${cur} ${voucher.cashDifference.toFixed(2)} — ${safeDiffReason})` : ''}</span>
        <span class="ar">وذلك عن</span>
      </div>
    </div>
    ${officialIncludedHtml}

    <div class="sig-box">
      <div>
        <div>Manager Sign. &nbsp; <span class="ar">توقيع المدير</span></div>
        <div class="sig-line">${safeConfirmedBy}</div>
      </div>
      <div>
        <div>Accountant Sign. &nbsp; <span class="ar">توقيع المحاسب</span></div>
        <div class="sig-line">${safeSupervisorName}</div>
      </div>
      <div>
        <div>Receiver Sign. &nbsp; <span class="ar">توقيع المستلم</span></div>
        <div class="sig-line">${safeDriverName}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
    }

    // Detailed Accounting Voucher (A4 Landscape)
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${safeVoucherNo} - Detailed Cash Receipt Voucher</title>
${PRINT_GOOGLE_FONTS_LINK_HTML}
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: ${getPrintFontStack()}; color: #0f172a; margin: 0; }
  .card { max-width: 268mm; margin: 0 auto; border: 2px solid #1e3a8a; border-radius: 10px; overflow: hidden; }
  .top { background: #1e3a8a; color: #fff; padding: 12px 18px; text-align: center; }
  .subhead { background: #eff6ff; padding: 8px 18px; border-bottom: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 13px; }
  .content { padding: 14px 18px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 13px; }
  th, td { padding: 6px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; font-weight: 400; }
  td:first-child { font-weight: 700; }
  td.num { text-align: right; font-weight: 400; font-variant-numeric: tabular-nums; }
  td.num-em { text-align: right; font-weight: 400; font-variant-numeric: tabular-nums; }
  .summary { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; }
  .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 20px; text-align: center; font-size: 12px; font-weight: 700; }
  .sig-l { border-top: 1px solid #475569; padding-top: 6px; margin-top: 24px; font-weight: 700; }
  ${buildUnifiedPrintCss()}
</style>
</head>
<body data-erp-print-surface="true" class="erp-common-print-doc">
  <div class="card">
    <div class="top">
      ${safeLogoUrl ? `<div style="margin-bottom:6px"><img src="${safeLogoUrl}" alt="${safeShopEn}" style="max-height:46px;max-width:110px;object-fit:contain;background:#fff;padding:3px 6px;border-radius:6px" /></div>` : ''}
      <div style="font-size:19px;font-weight:700">${safeShopEn}</div>
      ${safeShopAr ? `<div style="font-size:15px;font-weight:700;direction:rtl">${safeShopAr}</div>` : ''}
      ${safeDivisionEn ? `<div style="font-size:11px;opacity:0.95;font-weight:400;margin-top:2px">${safeDivisionEn}</div>` : ''}
      <div style="font-size:11px;opacity:0.9;margin-top:4px">${safeAddress} ${safePhone ? `• Tel: ${safePhone}` : ''}${safeCrNumber ? ` • CR: ${safeCrNumber}` : ''}</div>
      <div style="margin-top:6px;font-size:14px;font-weight:700;letter-spacing:0.5px">CASH RECEIPT VOUCHER (Accounting Detail)</div>
    </div>
    <div class="subhead">
      <div><strong>Voucher No:</strong> <span style="font-weight:400">${safeVoucherNo}</span> &nbsp;|&nbsp; <strong>Serial:</strong> <span style="font-weight:400;color:#DC2626">No. ${safeReceiptBookNo}</span></div>
      <div><strong>Date:</strong> <span style="font-weight:400">${safeVoucherDate} ${safeVoucherTime}</span></div>
      <div><strong>Status:</strong> <span style="font-weight:400">${safeStatus}</span></div>
    </div>
    <div class="content">
      <div class="grid-2">
        <table>
          <tr><td>Branch</td><td class="num">${safeBranchName}</td></tr>
          <tr><td>Closing / Collection Ref</td><td class="num">${safeClosingRef} / ${safeCollectionRef}</td></tr>
          <tr><td>Salesman</td><td class="num">${safeSalesmanName}</td></tr>
          <tr><td>Driver</td><td class="num">${safeDriverName}</td></tr>
          <tr><td>Supervisor</td><td class="num">${safeSupervisorName}</td></tr>
        </table>
        <div class="summary">
          <table style="margin:0">
            <tr><td>Cash Closing Amount</td><td class="num">${cur} ${voucher.cashClosingAmount.toFixed(2)}</td></tr>
            <tr><td>Driver Received Amount</td><td class="num">${cur} ${voucher.driverReceivedAmount.toFixed(2)}</td></tr>
            <tr><td style="font-weight:700">Total Received Amount</td><td class="num" style="color:#047857;font-size:15px">${cur} ${voucher.supervisorReceivedAmount.toFixed(2)}</td></tr>
            <tr><td>Previous Pending</td><td class="num">${cur} ${voucher.previousPendingAmount.toFixed(2)}</td></tr>
            <tr><td>Remaining Amount</td><td class="num">${cur} ${voucher.remainingAmount.toFixed(2)}</td></tr>
            ${Math.abs(voucher.cashDifference) > 0.009 ? `<tr><td>Cash Difference</td><td class="num" style="color:#dc2626">${cur} ${voucher.cashDifference.toFixed(2)}</td></tr>` : ''}
          </table>
        </div>
      </div>
      ${detailedIncludedHtml}
      <p style="font-size:12px;margin-top:8px;font-weight:400"><strong>The Sum of ${cur}.:</strong> <span style="font-weight:400">${safeAmountWords}</span></p>
      <p style="font-size:12px;font-weight:400"><strong>Remarks:</strong> ${safeRemarks}</p>
      ${voucher.differenceReason ? `<p style="font-size:12px;color:#b91c1c;font-weight:400"><strong>Difference Reason:</strong> ${safeDiffReason}</p>` : ''}
      <div class="sigs">
        <div class="sig-l">Driver Signature <span style="font-weight:400">(${safeDriverName})</span></div>
        <div class="sig-l">Supervisor Signature <span style="font-weight:400">(${safeSupervisorName})</span></div>
      </div>
    </div>
  </div>
</body>
</html>`;
  };

  const triggerIframePrint = (html: string) => {
    // Robust print: works on Web, mobile browsers and Electron. Falls back to a new tab if iframe print is blocked.
    const fallbackWindow = () => {
      try {
        const w = window.open('', '_blank');
        if (w) {
          w.document.open();
          w.document.write(html);
          w.document.close();
          w.focus();
          setTimeout(() => {
            try { w.print(); } catch { /* user can print manually */ }
          }, 400);
          return;
        }
      } catch { /* ignore */ }
      setCopiedMsg('Print blocked by browser — please allow pop-ups and try again.');
      setTimeout(() => setCopiedMsg(''), 4000);
    };
    try {
      const old = document.getElementById('__voucher_print_iframe');
      if (old?.parentNode) old.parentNode.removeChild(old);
      const iframe = document.createElement('iframe');
      iframe.id = '__voucher_print_iframe';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.left = '-10000px';
      iframe.style.top = '0';
      iframe.style.width = '1100px';
      iframe.style.height = '800px';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const win = iframe.contentWindow;
      const doc = win?.document;
      if (!win || !doc) {
        fallbackWindow();
        return;
      }
      let printed = false;
      const cleanup = () => {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 60000);
      };
      const doPrint = () => {
        if (printed) return;
        printed = true;
        try {
          win.focus();
          win.print();
          cleanup();
        } catch {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
          fallbackWindow();
        }
      };
      doc.open();
      doc.write(html);
      doc.close();
      iframe.onload = () => setTimeout(doPrint, 150);
      setTimeout(doPrint, 900);
    } catch {
      fallbackWindow();
    }
  };

  const handlePrint = async () => {
    // 1. Epson TM-U220 Direct ESC/POS Hardware Engine (preserves existing branch/global Epson settings)
    if (printerTarget === 'epson_tm_u220') {
      const epsonCfg = sanitizeEpsonTmU220Config(
        branch?.printerConfig?.epsonTmU220 || settings.printerConfig?.epsonTmU220 || DEFAULT_EPSON_TM_U220_CONFIG,
      );
      if (epsonCfg.connectionMode !== 'browser_driver') {
        const escPosBytes = buildEpsonTmU220VoucherEscPosBytes(epsonText, epsonCfg);
        const res = await dispatchEpsonTmU220EscPos(escPosBytes, epsonCfg);
        if (res.ok) {
          setCopiedMsg(res.message);
          setTimeout(() => setCopiedMsg(''), 3500);
          return;
        }
        setCopiedMsg(`${res.message} — Opening OS direct text print fallback...`);
        setTimeout(() => setCopiedMsg(''), 3500);
      }
      triggerIframePrint(buildPrintableHtml());
      return;
    }

    // 2. Zebra GC420t 52x25mm Direct ZPL Barcode Engine (preserves existing Zebra GC420t settings)
    if (printerTarget === 'zebra_gc420t') {
      const zebraCfg = zebraConfigStore.getSnapshot();
      if (zebraCfg.connectionType !== 'browser_direct') {
        const zplRes = await zebraPrinterTransport.sendRawZpl(zebraZpl, zebraCfg);
        if (zplRes.sent) {
          setCopiedMsg(`Sent 52x25mm ZPL barcode directly to Zebra GC420t (${zplRes.transport}).`);
          setTimeout(() => setCopiedMsg(''), 3500);
          return;
        }
        setCopiedMsg(`${zplRes.error || 'Direct ZPL unavailable'} — Opening 52x25mm barcode label fallback...`);
        setTimeout(() => setCopiedMsg(''), 3500);
      }
      triggerIframePrint(buildPrintableHtml());
      return;
    }

    // 3. A4 Landscape / PDF & 58mm/76mm/80mm Thermal POS
    triggerIframePrint(buildPrintableHtml());
  };

  return (
    <div className="fixed inset-0 z-[1150] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        <UnifiedPrintModalChrome
          documentTitle={`CASH RECEIPT VOUCHER · ${voucher.voucherNumber}`}
          branchTitle={voucher.branchName}
          branchId={branch?.id || voucher.branchId}
          currentUser={currentUser}
          printerKind="bill"
          activePaperLabel={
            printerTarget === 'a4_standard'
              ? 'A4'
              : printerTarget === 'thermal_80mm'
                ? '80mm'
                : printerTarget === 'thermal_76mm'
                  ? '76mm'
                  : printerTarget === 'thermal_58mm'
                    ? '58mm'
                    : '76mm Text'
          }
          formatOptions={[
            { id: 'a4_standard', label: 'A4 Sheet' },
            { id: 'thermal_76mm', label: '76mm TM-U220' },
            { id: 'thermal_80mm', label: '80mm POS' },
            { id: 'thermal_58mm', label: '58mm (57.5mm)' },
            { id: 'epson_tm_u220', label: 'TM-U220 Text' },
          ]}
          activeFormatId={printerTarget === 'zebra_gc420t' ? 'a4_standard' : printerTarget}
          onSelectFormat={(id) => setPrinterTarget(id as VoucherPrinterTarget)}
          activeRollWidthMm={
            printerTarget === 'thermal_58mm' ? 58 : printerTarget === 'thermal_80mm' ? 80 : 76
          }
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.paperSize === 'A4' || billProf.paperSize === 'HALF_A4') {
              setPrinterTarget('a4_standard');
            } else if (billProf.paperSize === '58mm') {
              setPrinterTarget('thermal_58mm');
            } else if (billProf.paperSize === '80mm') {
              setPrinterTarget('thermal_80mm');
            } else if (billProf.paperSize === '76mm') {
              setPrinterTarget('thermal_76mm');
            }
          }}
          extraLeftControls={
            <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-1 text-[11px]">
              <button
                type="button"
                onClick={() => setTemplate('official_bilingual')}
                className={`px-2 py-0.5 rounded-lg font-bold transition-colors ${
                  template === 'official_bilingual'
                    ? 'bg-[#9E0B57] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Official Bilingual
              </button>
              <button
                type="button"
                onClick={() => setTemplate('detailed_accounting')}
                className={`px-2 py-0.5 rounded-lg font-bold transition-colors ${
                  template === 'detailed_accounting'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Accounting Detail
              </button>
            </div>
          }
          onTestPrint={handlePrint}
          onPrint={handlePrint}
          printLabel="Print / PDF"
          extraRightControls={
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white whitespace-nowrap shrink-0 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </button>
          }
          extraMeta={`${voucher.voucherDate} ${voucher.voucherTime}`}
          onClose={onClose}
        />

        {/* Preview Canvas */}
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain bg-slate-100 dark:bg-slate-950 flex-1 min-h-0">
          {copiedMsg && (
            <div className="mb-3 rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              {copiedMsg}
            </div>
          )}

          {printerTarget === 'epson_tm_u220' ? (
            <div className="max-w-md mx-auto bg-white rounded-xl border border-slate-300 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700">Epson TM-U220 Direct Text-Only Output (40-Col)</span>
                <button
                  type="button"
                  onClick={() => handleCopyRaw(epsonText, 'Epson TM-U220 text')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Text
                </button>
              </div>
              <pre className="font-mono text-xs leading-relaxed text-slate-900 bg-slate-50 p-3 rounded-lg border border-slate-200 overflow-x-auto">
                {epsonText}
              </pre>
            </div>
          ) : printerTarget === 'zebra_gc420t' ? (
            <div className="max-w-md mx-auto bg-white rounded-xl border border-slate-300 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">Zebra GC420t 52×25 mm Barcode Label Preview</span>
                <button
                  type="button"
                  onClick={() => handleCopyRaw(zebraZpl, 'ZPL Command')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy ZPL
                </button>
              </div>
              <div className="mx-auto w-[260px] h-[125px] border-2 border-dashed border-slate-400 rounded-md bg-white p-2 flex flex-col justify-between text-slate-900">
                <div className="flex justify-between text-[10px] font-bold">
                  <span>{voucher.branchName}</span>
                  <span>{voucher.voucherDate}</span>
                </div>
                <div className="text-center text-sm font-black">
                  {cur} {voucher.supervisorReceivedAmount.toFixed(2)}
                </div>
                <div className="flex justify-center">
                  <svg ref={barcodeSvgRef} className="max-h-11" />
                </div>
              </div>
              <pre className="font-mono text-[10px] text-slate-700 bg-slate-50 p-2 rounded border border-slate-200 overflow-x-auto">
                {zebraZpl}
              </pre>
            </div>
          ) : isThermalTarget ? (
            /* LIVE THERMAL POS RECEIPT PREVIEW (58mm / 76mm / 80mm — BOTH TEMPLATES) */
            <div className="flex flex-col items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-lg bg-slate-800 text-white px-3 py-1 text-[11px] font-bold shadow-sm">
                <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {thermalPaperMm} Thermal POS Paper Layout •{' '}
                  {template === 'official_bilingual' ? 'Official Bilingual' : 'Accounting Detail'}
                </span>
              </div>

              <div
                data-erp-print-surface="true"
                style={{ fontFamily: activePrintFontStack }}
                className={`erp-common-print-thermal w-full ${thermalPreviewMaxWidthClass} mx-auto bg-white border border-slate-300 shadow-md px-3 py-3.5 text-slate-900 relative`}
              >
                {voucher.approvalStatus === 'cancelled' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <span className="text-3xl font-black text-red-600/20 -rotate-12 border-2 border-red-600/20 px-3 py-1 rounded">
                      CANCELLED
                    </span>
                  </div>
                )}

                <div className="text-center leading-tight">
                  {headerInfo.logoUrl && (
                    <img
                      src={headerInfo.logoUrl}
                      alt={headerInfo.shopEn}
                      className="max-h-9 max-w-[90px] object-contain mx-auto mb-1"
                    />
                  )}
                  <div className="text-xs font-black uppercase tracking-tight">{headerInfo.shopEn}</div>
                  {headerInfo.shopAr && <div className="text-[11px] font-bold" dir="rtl">{headerInfo.shopAr}</div>}
                  {headerInfo.divisionEn && (
                    <div className="text-[9px] font-bold text-slate-700">{headerInfo.divisionEn}</div>
                  )}
                  {headerInfo.address && <div className="text-[9.5px] text-slate-600 mt-0.5">{headerInfo.address}</div>}
                  {headerInfo.phone && <div className="text-[9.5px] text-slate-600">Tel: {headerInfo.phone}</div>}
                  {headerInfo.crNumber && <div className="text-[9px] text-slate-500">CR: {headerInfo.crNumber}</div>}
                </div>

                <div className="border-t border-dashed border-slate-800 my-2" />

                <div className="text-center leading-tight">
                  <div className="text-[11px] font-extrabold uppercase">
                    {template === 'official_bilingual' ? 'CASH / CHEQUE RECEIPT VOUCHER' : 'CASH RECEIPT VOUCHER'}
                  </div>
                  {template === 'official_bilingual' ? (
                    <div className="text-[11px] font-bold" dir="rtl">سند قبض نقداً / شيك</div>
                  ) : (
                    <div className="text-[9.5px] text-slate-600">Accounting Detail ({thermalPaperMm})</div>
                  )}
                </div>

                <div className="border-t border-dashed border-slate-800 my-2" />

                {template === 'official_bilingual' ? (
                  <div className="space-y-1.5 text-[10.5px]">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Serial No.:</span>
                      <span className="font-normal text-red-600 tabular-nums">No. {serialNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Voucher Ref:</span>
                      <span className="font-mono font-normal">{voucher.voucherNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Date:</span>
                      <span className="font-normal tabular-nums">{dd || '--'}/{mm || '--'}/{yyyy || '----'} {voucher.voucherTime}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Branch:</span>
                      <span className="font-normal text-right">{voucher.branchName}</span>
                    </div>

                    <div className="border border-slate-900 rounded px-2 py-1.5 my-1.5 flex items-center justify-between bg-slate-50">
                      <span className="text-xs font-normal tabular-nums">{cur} {voucher.supervisorReceivedAmount.toFixed(2)}</span>
                      <span className="text-[10.5px] font-bold" dir="rtl">المبلغ</span>
                    </div>

                    <div className="border-b border-dotted border-slate-400 pb-1">
                      <div className="flex justify-between text-[9.5px] font-bold text-slate-700">
                        <span>Received From</span>
                        <span dir="rtl">استلمنا من</span>
                      </div>
                      <div className="font-normal text-slate-900 leading-snug">
                        {voucher.receivedFromLabel ||
                          `${voucher.branchName} — ${voucher.driverName} (${voucher.salesmanName})`}
                      </div>
                    </div>

                    <div className="border-b border-dotted border-slate-400 pb-1">
                      <div className="flex justify-between text-[9.5px] font-bold text-slate-700">
                        <span>The Sum of {cur}.</span>
                        <span dir="rtl">مبلغ وقدره</span>
                      </div>
                      <div className="font-normal text-slate-900 leading-snug">{amountWords}</div>
                    </div>

                    <div className="border-b border-dotted border-slate-400 pb-1">
                      <div className="flex justify-between text-[9.5px] font-bold text-slate-700">
                        <span>Cash / Cheque</span>
                        <span dir="rtl">نقداً / شيك</span>
                      </div>
                      <div className="font-normal text-slate-900">
                        {voucher.paymentMode === 'cash'
                          ? 'CASH'
                          : `${voucher.paymentMode.toUpperCase()} ${voucher.chequeNumber || ''}`}{' '}
                        | {voucher.chequeDate || voucher.voucherDate}
                      </div>
                    </div>

                    <div className="border-b border-dotted border-slate-400 pb-1">
                      <div className="flex justify-between text-[9.5px] font-bold text-slate-700">
                        <span>In Settlement Of</span>
                        <span dir="rtl">وذلك عن</span>
                      </div>
                      <div className="font-normal text-slate-900 leading-snug">{voucher.inSettlementOf}</div>
                    </div>

                    <div className="border-t border-dashed border-slate-800 pt-3 mt-2 grid grid-cols-3 gap-2 text-center text-[9px] font-normal">
                      <div>
                        <div className="border-b border-dashed border-slate-500 pb-0.5 truncate font-normal">{voucher.confirmedBy}</div>
                        <div className="text-slate-700 font-bold mt-0.5">Manager</div>
                      </div>
                      <div>
                        <div className="border-b border-dashed border-slate-500 pb-0.5 truncate font-normal">{voucher.supervisorName}</div>
                        <div className="text-slate-700 font-bold mt-0.5">Accountant</div>
                      </div>
                      <div>
                        <div className="border-b border-dashed border-slate-500 pb-0.5 truncate font-normal">{voucher.driverName}</div>
                        <div className="text-slate-700 font-bold mt-0.5">Receiver</div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 text-[10.5px]">
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Serial No:</span>
                      <span className="font-normal text-red-600 tabular-nums">No. {serialNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Voucher No:</span>
                      <span className="font-mono font-normal">{voucher.voucherNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Date / Time:</span>
                      <span className="tabular-nums font-normal">{voucher.voucherDate} {voucher.voucherTime}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Branch:</span>
                      <span className="text-right font-normal">{voucher.branchName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Salesman:</span>
                      <span className="text-right font-normal">{voucher.salesmanName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Driver:</span>
                      <span className="text-right font-normal">{voucher.driverName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold text-slate-700">Supervisor:</span>
                      <span className="text-right font-normal">{voucher.supervisorName}</span>
                    </div>

                    <div className="border-t border-dashed border-slate-800 my-1.5" />

                    <div className="flex justify-between">
                      <span className="font-bold">Cash Closing:</span>
                      <span className="tabular-nums font-normal">{cur} {voucher.cashClosingAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold">Driver Recv:</span>
                      <span className="tabular-nums font-normal">{cur} {voucher.driverReceivedAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="font-bold">Total Received:</span>
                      <span className="tabular-nums font-normal text-emerald-700">{cur} {voucher.supervisorReceivedAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold">Prev Pending:</span>
                      <span className="tabular-nums font-normal">{cur} {voucher.previousPendingAmount.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-bold">Remaining:</span>
                      <span className="tabular-nums font-normal">{cur} {voucher.remainingAmount.toFixed(2)}</span>
                    </div>
                    {Math.abs(voucher.cashDifference) > 0.009 && (
                      <div className="flex justify-between text-rose-700">
                        <span className="font-bold">Difference:</span>
                        <span className="tabular-nums font-normal">{cur} {voucher.cashDifference.toFixed(2)}</span>
                      </div>
                    )}

                    <div className="border-t border-dashed border-slate-800 my-1.5" />
                    <div className="text-[9.5px] leading-snug font-normal">
                      <span className="font-bold">The Sum of {cur}.:</span> <span className="font-normal">{amountWords}</span>
                    </div>
                    <div className="text-[9.5px] font-normal">
                      <span className="font-bold">Status:</span> {voucher.approvalStatus.toUpperCase()}
                    </div>
                    <div className="flex justify-between pt-4 text-[9.5px] font-bold">
                      <span>Driver Sign</span>
                      <span>Supervisor Sign</span>
                    </div>
                    <div className="flex justify-center pt-1">
                      <svg ref={barcodeSvgRef} className="max-w-full" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : template === 'official_bilingual' ? (
            /* OFFICIAL BILINGUAL STORE RECEIPT VOUCHER (#9E0B57 Magenta/Burgundy) */
            <div
              data-erp-print-surface="true"
              style={{ fontFamily: activePrintFontStack }}
              className="erp-common-print-doc max-w-3xl mx-auto bg-white rounded-lg border-2 border-[#9E0B57] p-4 sm:p-6 shadow-md relative text-[#9E0B57]"
            >
              {voucher.approvalStatus === 'cancelled' && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="text-6xl font-black text-red-600/20 -rotate-12 border-4 border-red-600/20 px-6 py-2 rounded-xl">
                    CANCELLED
                  </span>
                </div>
              )}

              {/* Bilingual Store Header */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight leading-tight uppercase">
                    {headerInfo.shopEn}
                  </h2>
                  {headerInfo.subtitleEn && (
                    <p className="text-[11px] font-normal">{headerInfo.subtitleEn}</p>
                  )}
                  <div className="mt-2 text-[11px] leading-relaxed space-y-0.5 font-normal">
                    {headerInfo.phone && <div><span className="font-bold">Mob.:</span> {headerInfo.phone}</div>}
                    {headerInfo.address && <div>{headerInfo.address}</div>}
                    {headerInfo.crNumber && <div><span className="font-bold">CR No.:</span> {headerInfo.crNumber}</div>}
                    {headerInfo.supervisorName && (
                      <div><span className="font-bold">Supervisor:</span> <span className="font-normal text-slate-900">{headerInfo.supervisorName}</span></div>
                    )}
                    <div><span className="font-bold">Branch:</span> <span className="font-normal text-slate-900">{voucher.branchName}</span></div>
                  </div>
                </div>

                <div className="flex flex-col items-center text-center">
                  {headerInfo.logoUrl ? (
                    <img
                      src={headerInfo.logoUrl}
                      alt={headerInfo.shopEn}
                      className="max-h-16 max-w-[120px] object-contain"
                    />
                  ) : (
                    <div className="bg-[#9E0B57] text-white font-bold text-xl px-4 py-2.5 rounded tracking-wide">
                      {headerInfo.fallbackMonogram}
                    </div>
                  )}
                  {headerInfo.divisionAr && (
                    <div className="mt-1.5 text-sm font-bold" dir="rtl">{headerInfo.divisionAr}</div>
                  )}
                  {headerInfo.divisionEn && (
                    <div className="text-xs font-normal italic">{headerInfo.divisionEn}</div>
                  )}
                </div>

                <div className="text-right" dir="rtl">
                  <h2 className="text-xl font-bold leading-tight">
                    {headerInfo.shopAr || headerInfo.shopEn}
                  </h2>
                  {headerInfo.subtitleAr && (
                    <p className="text-[11px] font-normal">{headerInfo.subtitleAr}</p>
                  )}
                  <div className="mt-2 text-[11px] leading-relaxed space-y-0.5 font-normal">
                    {headerInfo.phone && <div><span className="font-bold">جوال :</span> {headerInfo.phone}</div>}
                    {headerInfo.address && <div>{headerInfo.address}</div>}
                    {headerInfo.crNumber && <div><span className="font-bold">س.ت رقم :</span> {headerInfo.crNumber}</div>}
                    {headerInfo.supervisorName && (
                      <div><span className="font-bold">المشرف :</span> <span className="font-normal text-slate-900">{headerInfo.supervisorName}</span></div>
                    )}
                    <div><span className="font-bold">الفرع :</span> <span className="font-normal text-slate-900">{voucher.branchName}</span></div>
                  </div>
                </div>
              </div>

              {/* Center Title */}
              <div className="text-center mt-2">
                <div className="text-base font-bold" dir="rtl">سند قبض نقداً / شيك</div>
                <div className="inline-block text-sm font-bold border-b border-[#9E0B57] pb-0.5">
                  Cash/Cheque Receipt Voucher
                </div>
              </div>

              {/* Amount Box | No. | Date */}
              <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                <table className="border-collapse">
                  <thead>
                    <tr className="text-[11px] font-bold">
                      <th></th>
                      <th className="px-2 pb-0.5 font-bold">{cur} ريال</th>
                      <th className="px-2 pb-0.5 font-bold">Dh درهم</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-[#9E0B57] px-2.5 py-1.5 text-xs italic font-bold">Amount</td>
                      <td className="border border-[#9E0B57] px-4 py-1.5 text-base font-normal text-slate-900 tabular-nums text-center min-w-[76px]">
                        {riyals}
                      </td>
                      <td className="border border-[#9E0B57] px-3 py-1.5 text-base font-normal text-slate-900 tabular-nums text-center min-w-[46px]">
                        {dirhams}
                      </td>
                      <td className="border border-[#9E0B57] px-2.5 py-1.5 text-xs font-bold" dir="rtl">المبلغ</td>
                    </tr>
                  </tbody>
                </table>

                <div className="text-lg">
                  <span className="font-bold">No. </span>
                  <span className="font-normal text-red-600 tabular-nums">
                    {serialNumber}
                  </span>
                  <div className="text-[10px] font-normal text-slate-600 text-center">{voucher.voucherNumber}</div>
                </div>

                <div className="text-xs font-bold flex items-center gap-1.5">
                  <span>Date :</span>
                  <span className="text-slate-900 border-b border-[#9E0B57] px-2 tabular-nums font-normal">
                    {dd || '--'} / {mm || '--'} / {yyyy || '----'}
                  </span>
                  <span dir="rtl">: التاريخ</span>
                </div>
              </div>

              {/* Main Receipt Lines (Bold side headers, thin/normal written text) */}
              <div className="mt-4 border-[1.5px] border-[#9E0B57] p-3.5 space-y-2.5 text-xs font-normal">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dotted border-[#9E0B57] pb-1.5">
                  <span className="font-bold">Received from Mr./Messrs.</span>
                  <span className="flex-1 text-center text-slate-900 text-sm font-normal">
                    {voucher.receivedFromLabel ||
                      `${voucher.branchName} — Driver: ${voucher.driverName} (Salesman: ${voucher.salesmanName})`}
                  </span>
                  <span className="font-bold" dir="rtl">استلمنا من السيد / السادة</span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dotted border-[#9E0B57] pb-1.5">
                  <span className="font-bold">The Sum of {cur}.</span>
                  <span className="flex-1 text-center text-slate-900 text-sm font-normal">{amountWords}</span>
                  <span className="font-bold" dir="rtl">مبلغ و قدره</span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dotted border-[#9E0B57] pb-1.5">
                  <span className="font-bold">By Cash / Cheque No.</span>
                  <span className="flex-1 text-center text-slate-900 font-normal">
                    {voucher.paymentMode === 'cash'
                      ? 'CASH'
                      : `${voucher.paymentMode.toUpperCase()} ${voucher.chequeNumber || ''}`}{' '}
                    &nbsp;|&nbsp; Date: {voucher.chequeDate || voucher.voucherDate}
                  </span>
                  <span className="font-bold" dir="rtl">نقداً / شيك رقم</span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dotted border-[#9E0B57] pb-1.5">
                  <span className="font-bold">Drawn on</span>
                  <span className="flex-1 text-center text-slate-900 font-normal">
                    {voucher.drawnOn || `${voucher.branchName} • Closing Ref: ${voucher.closingRefNumber || voucher.voucherNumber}`}
                  </span>
                  <span className="font-bold" dir="rtl">مسحوب على</span>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-bold">In Settlement of</span>
                  <span className="flex-1 text-center text-slate-900 font-normal">
                    {voucher.inSettlementOf}
                    {Math.abs(voucher.cashDifference) > 0.009 && (
                      <span className="ml-2 text-red-600">
                        (Diff: {cur} {voucher.cashDifference.toFixed(2)} — {voucher.differenceReason || 'Noted'})
                      </span>
                    )}
                  </span>
                  <span className="font-bold" dir="rtl">وذلك عن</span>
                </div>
              </div>

              {/* 3 Signature Columns */}
              <div className="mt-3 border border-[#9E0B57] p-3 grid grid-cols-3 gap-4 text-center text-xs font-normal">
                <div>
                  <div className="font-bold">Manager Sign. <span dir="rtl">توقيع المدير</span></div>
                  <div className="mt-6 border-b border-dashed border-[#9E0B57] text-slate-900 pb-0.5 text-[11px] font-normal">
                    {voucher.confirmedBy}
                  </div>
                </div>
                <div>
                  <div className="font-bold">Accountant Sign. <span dir="rtl">توقيع المحاسب</span></div>
                  <div className="mt-6 border-b border-dashed border-[#9E0B57] text-slate-900 pb-0.5 text-[11px] font-normal">
                    {voucher.supervisorName}
                  </div>
                </div>
                <div>
                  <div className="font-bold">Receiver Sign. <span dir="rtl">توقيع المستلم</span></div>
                  <div className="mt-6 border-b border-dashed border-[#9E0B57] text-slate-900 pb-0.5 text-[11px] font-normal">
                    {voucher.driverName}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* DETAILED DRIVER COLLECTION & SUPERVISOR ACCOUNTING VOUCHER */
            <div
              data-erp-print-surface="true"
              style={{ fontFamily: activePrintFontStack }}
              className="erp-common-print-doc max-w-lg mx-auto bg-white rounded-xl border-2 border-blue-900 overflow-hidden shadow-md text-slate-900"
            >
              <div className="p-4 text-center border-b border-slate-200">
                {headerInfo.logoUrl && (
                  <img
                    src={headerInfo.logoUrl}
                    alt={headerInfo.shopEn}
                    className="max-h-12 max-w-[110px] object-contain mx-auto mb-1.5"
                  />
                )}
                <div className="text-lg font-semibold text-blue-950">{headerInfo.shopEn}</div>
                {headerInfo.shopAr && <div className="text-sm font-semibold text-blue-900" dir="rtl">{headerInfo.shopAr}</div>}
                {headerInfo.divisionEn && (
                  <div className="text-[11px] font-normal text-blue-700 mt-0.5">{headerInfo.divisionEn}</div>
                )}
                <div className="text-[11px] text-slate-600 mt-0.5 font-normal">
                  {headerInfo.address} {headerInfo.phone ? `• Tel: ${headerInfo.phone}` : ''}
                  {headerInfo.crNumber ? ` • CR: ${headerInfo.crNumber}` : ''}
                </div>
              </div>
              <div className="bg-blue-950 text-white py-2 px-4 text-center">
                <div className="text-sm font-semibold tracking-wide">CASH RECEIPT VOUCHER</div>
                <div className="text-[11px] text-blue-200 font-normal">(Accounting Detail)</div>
              </div>
              <div className="p-4 space-y-3 text-xs font-normal">
                <div className="grid grid-cols-2 gap-y-1.5 border-b border-slate-200 pb-3">
                  <span className="font-bold text-slate-700">Serial No.:</span>
                  <span className="font-normal text-red-600 text-right tabular-nums">No. {serialNumber}</span>
                  <span className="font-bold text-slate-700">Voucher No.:</span>
                  <span className="text-right tabular-nums font-normal">{voucher.voucherNumber}</span>
                  <span className="font-bold text-slate-700">Voucher Date:</span>
                  <span className="text-right tabular-nums font-normal">{voucher.voucherDate} | {voucher.voucherTime}</span>
                  <span className="font-bold text-slate-700">Branch:</span>
                  <span className="font-normal text-right">{voucher.branchName}</span>
                  <span className="font-bold text-slate-700">Closing Ref:</span>
                  <span className="text-right tabular-nums font-normal">{voucher.closingRefNumber || '—'}</span>
                  <span className="font-bold text-slate-700">Salesman:</span>
                  <span className="text-right font-normal">{voucher.salesmanName}</span>
                  <span className="font-bold text-slate-700">Driver:</span>
                  <span className="text-right font-normal">{voucher.driverName}</span>
                  <span className="font-bold text-slate-700">Supervisor:</span>
                  <span className="text-right font-normal">{voucher.supervisorName}</span>
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-700">Cash Closing Amount</span>
                    <span className="tabular-nums font-normal">{cur} {voucher.cashClosingAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-700">Driver Received Amount</span>
                    <span className="tabular-nums font-normal">{cur} {voucher.driverReceivedAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-800">Total Received Amount</span>
                    <span className="font-normal text-emerald-700 tabular-nums text-sm">
                      {cur} {voucher.supervisorReceivedAmount.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-bold text-slate-700">Previous Pending</span>
                    <span className="tabular-nums font-normal">{cur} {voucher.previousPendingAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1.5">
                    <span className="font-bold text-slate-800">Remaining Amount</span>
                    <span className="text-blue-900 tabular-nums font-normal">
                      {cur} {voucher.remainingAmount.toFixed(2)}
                    </span>
                  </div>
                  {Math.abs(voucher.cashDifference) > 0.009 && (
                    <div className="flex justify-between text-rose-700 pt-1">
                      <span className="flex items-center gap-1 font-bold">
                        <AlertTriangle className="w-3.5 h-3.5" /> Cash Difference
                      </span>
                      <span className="tabular-nums font-normal">{cur} {voucher.cashDifference.toFixed(2)}</span>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-700 font-normal">
                  <span className="font-bold">The Sum of {cur}.: </span>
                  <span className="font-normal text-slate-900">{amountWords}</span>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="font-bold text-slate-700">Status:</span>
                  <span
                    className={`px-3 py-1 rounded-md text-xs font-normal ${
                      voucher.approvalStatus === 'approved'
                        ? 'bg-emerald-600 text-white'
                        : voucher.approvalStatus === 'cancelled'
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {voucher.approvalStatus.toUpperCase()}
                  </span>
                </div>

                <div className="text-[11px] text-slate-700 font-normal">
                  <span className="font-bold">Remarks:</span> {voucher.remarks || voucher.inSettlementOf}
                </div>

                <div className="grid grid-cols-2 gap-6 pt-4 text-center font-normal">
                  <div>
                    <div className="border-b border-slate-400 h-7 flex items-end justify-center text-[11px] pb-0.5 font-normal">
                      {voucher.driverName}
                    </div>
                    <div className="text-[10px] font-bold text-slate-700 mt-1">Driver Signature</div>
                  </div>
                  <div>
                    <div className="border-b border-slate-400 h-7 flex items-end justify-center text-[11px] pb-0.5 font-normal">
                      {voucher.supervisorName}
                    </div>
                    <div className="text-[10px] font-bold text-slate-700 mt-1">Supervisor Signature</div>
                  </div>
                </div>

                <div className="flex justify-center pt-2">
                  <svg ref={barcodeSvgRef} />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <FileText className="w-3.5 h-3.5" />
            <span>Confirmed by {voucher.confirmedBy} on {voucher.voucherDate}</span>
          </div>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            <Download className="w-3.5 h-3.5" /> Save as PDF via Print
          </button>
        </div>
      </div>
    </div>
  );
};
