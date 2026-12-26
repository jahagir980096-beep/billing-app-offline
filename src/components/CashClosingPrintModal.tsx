import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, CheckCircle2 } from 'lucide-react';
import {
  CardProductCategorySummaryItem,
  CardTipRecipientAggregate,
  CardTipSummaryItem,
  CashClosingCategory,
  DailyCashRecord,
  EmployeeUser,
  ShiftSlot,
} from '../types/erp';
import {
  BillPrinterProfile,
  BillProfilePaperSize,
  usePrinterProfiles,
} from '../services/printerProfileService';
import {
  computeReceiptPrintMetrics,
  ComputedReceiptPrintMetrics,
  GlobalReceiptPrintAdjustment,
  useGlobalReceiptPrintAdjustment,
} from '../services/receiptPrintAdjustmentService';
import { printHtmlInHiddenIframe } from '../utils/directPrint';
import {
  renderCommonPrintHeaderHtml,
  resolveCommonPrintHeaderData,
} from '../utils/commonPrintHeader';
import { erpStore } from '../services/erpStore';
import { formatQatarDateTime } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { addMoney, roundMoney, subMoney } from '../utils/moneyMath';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import {
  buildUnifiedPrintCss,
  getPrintFontStack,
  PRINT_GOOGLE_FONTS_LINK_HTML,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';

export interface CashClosingShiftRow {
  shiftName: string;
  invoiceCount: number;
  cashTotal: number;
  salesTotal: number;
}

export interface CashClosingItemRow {
  itemName: string;
  quantity: number;
  totalAmount: number;
}

export interface CashClosingSalesReturnRow {
  returnNumber: string;
  originalInvoiceNumber: string;
  customerName: string;
  refundMethod: string;
  creditNoteIssued: boolean;
  isCashRefund: boolean;
  totalRefund: number;
  itemsSummary: string;
  totalQty: number;
}

export interface CashClosingPrintPayload {
  targetBranchId: string;
  branchTitle: string;
  branchCode: string;
  branchAddress: string;
  branchPhone: string;
  targetDate: string;
  printedAt: string;
  category: CashClosingCategory;
  categoryLabel: string;
  categoryTitle: string;
  shiftSlot: ShiftSlot;
  shiftLabel: string;
  isClosed: boolean;
  statusLabel: string;
  collectorLine: string;
  collectorRoleLabel: string;
  handoverConfirmedAt?: string;
  closedBy?: string;
  totalCashFigure: number;
  grossCashIn: number;
  cardFeePercent: number;
  cardSalesTotal: number;
  cardFeeTotal: number;
  cardServiceChargeTotal: number;
  cardTipsTotal: number;
  cardManualAdjustmentTotal: number;
  cardSalesNet: number;
  cardTipsDetails: CardTipSummaryItem[];
  cardTipsByRecipient: CardTipRecipientAggregate[];
  cardByProductCategory: CardProductCategorySummaryItem[];
  combinedCashAndNetAtm: number;
  expectedDrawerPlusNetAtm: number;
  bankSalesTotal: number;
  creditSalesTotal: number;
  shiftRows: CashClosingShiftRow[];
  categorySales?: {
    mobile: number;
    watch: number;
    repairing: number;
  };
  itemRows: CashClosingItemRow[];
  totalItemQty: number;
  totalItemAmt: number;
  grossSales: number;
  netSales: number;
  totalSales: number;
  salesReturnsTotal: number;
  salesReturnCashRefunds: number;
  salesReturnRows: CashClosingSalesReturnRow[];
  teaExpenses: number;
  otherExpenses: number;
  openingCash: number;
  cashSales: number;
  customerPayments: number;
  driverCollections: number;
  totalPurchaseReturns: number;
  purchaseReturnCashReceived: number;
  cashPurchasesOnly: number;
  cashExpenses: number;
  supplierPayments: number;
  salaryAndOtherOut: number;
  hrAndRefundsOut: number;
  outflowsTotal: number;
  expectedCash: number;
  actualCash?: number;
  cashDiff?: number;
  discrepancyReason?: string;
}

export function buildCashClosingPayloadFromContext(opts: {
  record?: DailyCashRecord;
  category?: CashClosingCategory;
  shiftSlot?: ShiftSlot;
  branchId?: string;
  date?: string;
  fallbackOpeningCash?: number;
}): CashClosingPrintPayload {
  const rec = opts.record;
  const category: CashClosingCategory = rec?.closingCategory || opts.category || 'all';
  const shiftSlot: ShiftSlot = rec?.shiftSlot || opts.shiftSlot || 'full_day';
  const targetBranchId = rec?.branchId || opts.branchId || 'ALL';
  const targetDate = rec?.date || opts.date || new Date().toISOString().slice(0, 10);

  const branchObj =
    targetBranchId && targetBranchId !== 'ALL'
      ? erpStore.branches.find((b) => erpStore.isSameBranch(b.id, targetBranchId))
      : undefined;

  const branchTitle =
    rec?.branchName ||
    branchObj?.name ||
    (targetBranchId === 'ALL' ? 'ALL BRANCHES (CONSOLIDATED)' : erpStore.getBranchName(targetBranchId)) ||
    resolveCommonPrintHeaderData(targetBranchId).shopNameEn;
  const branchCode = branchObj?.branchCode ? ` (${branchObj.branchCode})` : '';
  const branchAddress = branchObj?.address || erpStore.settings.addressEn || '';
  const branchPhone = branchObj?.phone || erpStore.settings.phone || '';

  const summary = erpStore.computeLiveCashSummary(
    targetDate,
    rec ? rec.openingCash : targetBranchId === 'ALL' ? undefined : opts.fallbackOpeningCash ?? 0,
    targetBranchId,
    targetDate,
    category
  );

  const categoryTitle =
    category === 'repairing'
      ? 'MOBILE REPAIRING CLOSING'
      : category === 'mobile'
      ? 'MOBILE CLOSING'
      : category === 'watch'
      ? 'WATCH CLOSING'
      : 'ALL CATEGORIES CLOSING';

  const shiftLabel = rec?.shiftLabel || erpStore.getShiftSlotLabel(shiftSlot);
  const isClosed = Boolean(rec && (rec.status !== 'pending' || rec.isLocked));
  const statusLabel = isClosed ? 'CLOSED' : 'OPEN (LIVE PREVIEW)';

  const isShiftFiltered = shiftSlot === 'shift_1' || shiftSlot === 'shift_2';

  const scopedSalesReturnSource = isShiftFiltered
    ? summary.salesReturnRows.filter((sr) => sr.shiftKey === shiftSlot)
    : summary.salesReturnRows;

  const salesReturnRows: CashClosingSalesReturnRow[] = scopedSalesReturnSource.map((sr) => ({
    returnNumber: sr.returnNumber,
    originalInvoiceNumber: sr.originalInvoiceNumber,
    customerName: sr.customerName,
    refundMethod: sr.creditNoteIssued ? 'Credit Note' : sr.refundMethod.toUpperCase(),
    creditNoteIssued: sr.creditNoteIssued,
    isCashRefund: sr.isCashRefund,
    totalRefund: sr.totalRefund,
    totalQty: sr.items.reduce((s, it) => s + Number(it.quantity || 0), 0),
    itemsSummary: sr.items
      .map((it) => `${it.nameEn} x${it.quantity}${it.barcode ? ` [BC:${it.barcode}]` : ''}`)
      .join(', '),
  }));

  const shiftMetricsSlot = isShiftFiltered ? summary.shiftMetrics[shiftSlot] : undefined;

  const salesReturnsTotal =
    rec && typeof rec.salesReturnsTotal === 'number'
      ? roundMoney(rec.salesReturnsTotal)
      : shiftMetricsSlot
      ? shiftMetricsSlot.salesReturnsTotal
      : roundMoney(summary.salesReturnsTotal || 0);

  const liveCashReturnForScope = shiftMetricsSlot
    ? shiftMetricsSlot.totalCashReturns
    : roundMoney(summary.totalCashReturns || 0);

  const isLegacyClosedMissingReturn = Boolean(
    rec && rec.salesReturnCashRefunds === undefined && (rec.refundsOut || 0) === 0 && liveCashReturnForScope > 0
  );

  const salesReturnCashRefunds = rec
    ? isLegacyClosedMissingReturn
      ? liveCashReturnForScope
      : roundMoney(Math.max(rec.salesReturnCashRefunds ?? 0, rec.refundsOut ?? 0))
    : liveCashReturnForScope;

  const openingCash = roundMoney(rec ? rec.openingCash : summary.openingCash);
  const cashSales = roundMoney(
    rec ? rec.cashSales : shiftMetricsSlot ? shiftMetricsSlot.cashSales : summary.cashSales
  );
  const customerPayments = roundMoney(
    rec ? rec.customerPayments : shiftMetricsSlot ? shiftMetricsSlot.customerPayments : summary.customerPayments
  );
  const driverCollections = roundMoney(
    rec ? rec.driverCollections || 0 : shiftMetricsSlot ? shiftMetricsSlot.driverCollections : summary.driverCollections
  );
  const totalPurchaseReturns = roundMoney(
    rec && typeof rec.totalPurchaseReturns === 'number'
      ? rec.totalPurchaseReturns
      : shiftMetricsSlot
      ? shiftMetricsSlot.totalPurchaseReturns
      : summary.totalPurchaseReturns || 0
  );
  const purchaseReturnCashReceived = roundMoney(
    rec && typeof rec.purchaseReturnCashReceived === 'number'
      ? rec.purchaseReturnCashReceived
      : shiftMetricsSlot
      ? shiftMetricsSlot.purchaseReturnCashReceived
      : summary.purchaseReturnCashReceived || 0
  );
  const cashPurchasesOnly = roundMoney(
    rec ? rec.cashPurchasesOnly || 0 : shiftMetricsSlot ? shiftMetricsSlot.cashPurchasesOnly : summary.cashPurchasesOnly
  );
  const cashExpenses = roundMoney(
    rec ? rec.cashExpenses : shiftMetricsSlot ? shiftMetricsSlot.cashExpenses : summary.cashExpenses
  );
  const teaExpenses =
    rec && typeof rec.teaExpenses === 'number'
      ? roundMoney(rec.teaExpenses)
      : shiftMetricsSlot && !rec
      ? shiftMetricsSlot.teaExpenses
      : roundMoney(Math.min(cashExpenses, summary.teaExpenses || 0));
  const otherExpenses = Math.max(0, subMoney(cashExpenses, teaExpenses));
  const liveEffectiveSales = shiftMetricsSlot
    ? shiftMetricsSlot.salesTotal
    : roundMoney(summary.totalDailySales || 0);
  const recCardGross = rec ? roundMoney(rec.cardSalesTotal || 0) : 0;
  const recCardNetRaw = rec && typeof rec.cardSalesNet === 'number' ? roundMoney(rec.cardSalesNet) : recCardGross;
  const recCardNet =
    rec &&
    typeof rec.cardSalesNet === 'number' &&
    Math.abs(rec.cardSalesNet - Math.round(rec.cardSalesNet)) > 0.0001 &&
    Math.abs(recCardGross - roundMoney((shiftMetricsSlot ? shiftMetricsSlot.cardTotal : summary.cardSalesTotal) || 0)) < 0.02
      ? roundMoney((shiftMetricsSlot ? shiftMetricsSlot.cardNetTotal : summary.cardSalesNet) || 0)
      : recCardNetRaw;
  const recCardDed = Math.max(0, subMoney(recCardGross, recCardNet));
  const rawRecSales = rec
    ? roundMoney(
        typeof rec.grossSalesTotal === 'number'
          ? rec.grossSalesTotal
          : category === 'mobile'
          ? rec.mobileDailySales ?? summary.mobileDailySales
          : category === 'watch'
          ? rec.watchDailySales ?? summary.watchDailySales
          : category === 'repairing'
          ? rec.serviceDailySales ?? summary.serviceDailySales
          : summary.totalDailySales ||
            addMoney(rec.mobileDailySales || 0, rec.watchDailySales || 0, rec.serviceDailySales || 0)
      )
    : liveEffectiveSales;
  const isLegacyPreCommissionRec = Boolean(
    rec &&
      typeof rec.grossSalesTotal === 'number' &&
      recCardDed > 0 &&
      Math.abs(rawRecSales - addMoney(liveEffectiveSales, recCardDed)) < 0.02
  );
  const grossSales = isLegacyPreCommissionRec ? subMoney(rawRecSales, recCardDed) : rawRecSales;
  const netSales = subMoney(grossSales, salesReturnsTotal);
  // Total Sale reflects exact effective sales (with ATM/Card deduction, service charge & tips already deducted)
  const totalSales = grossSales;
  const supplierPayments = roundMoney(
    rec ? rec.supplierPayments : shiftMetricsSlot ? shiftMetricsSlot.supplierPayments : summary.supplierPayments
  );
  const salaryOut = roundMoney(
    rec ? rec.salaryAndAdvancesOut || 0 : shiftMetricsSlot ? shiftMetricsSlot.salaryAndAdvancesOut : summary.salaryAndAdvancesOut
  );
  const otherRefundsOut = rec
    ? Math.max(0, subMoney(rec.refundsOut || 0, salesReturnCashRefunds))
    : 0;
  const salaryAndOtherOut = addMoney(salaryOut, otherRefundsOut);
  const hrAndRefundsOut = addMoney(salaryOut, otherRefundsOut, salesReturnCashRefunds);

  const outflowsTotal = addMoney(cashPurchasesOnly, cashExpenses, supplierPayments, hrAndRefundsOut);

  const grossCashIn = rec
    ? addMoney(
        rec.cashSales,
        rec.customerPayments,
        rec.driverCollections || 0,
        rec.otherCashIn || 0,
        purchaseReturnCashReceived
      )
    : shiftMetricsSlot
    ? shiftMetricsSlot.totalCashReceived
    : roundMoney(summary.totalCashReceived);

  const expectedCash = rec
    ? isLegacyClosedMissingReturn
      ? subMoney(rec.expectedClosingCash, liveCashReturnForScope)
      : roundMoney(rec.expectedClosingCash)
    : shiftMetricsSlot
    ? addMoney(openingCash, shiftMetricsSlot.netCashInHand)
    : roundMoney(summary.expectedClosingCash);
  const actualCash = rec?.actualCountedCash !== undefined ? roundMoney(rec.actualCountedCash) : undefined;
  const cashDiff = rec?.cashDifference !== undefined ? roundMoney(rec.cashDifference) : undefined;

  // Total Cash (In Hand) = Net cash change before Opening Float (so Expected Drawer = Opening + Total Cash)
  const totalCashFigure = rec
    ? subMoney(expectedCash, rec.openingCash)
    : subMoney(grossCashIn, outflowsTotal);

  const cardFeePercent =
    typeof erpStore.settings.cardProcessingFeePercent === 'number'
      ? erpStore.settings.cardProcessingFeePercent
      : 2.5;
  const cardSalesTotal = roundMoney(
    rec ? rec.cardSalesTotal || 0 : shiftMetricsSlot ? shiftMetricsSlot.cardTotal : summary.cardSalesTotal
  );
  const liveCardGrossScope = shiftMetricsSlot ? shiftMetricsSlot.cardTotal : summary.cardSalesTotal;
  const liveCardNetScope = shiftMetricsSlot ? roundMoney(shiftMetricsSlot.cardNetTotal) : roundMoney(summary.cardSalesNet || 0);
  const liveCardFeeScope = shiftMetricsSlot ? roundMoney(shiftMetricsSlot.cardFeeTotal) : roundMoney(summary.cardFeeTotal || 0);
  const recCardIsLegacyFractional = Boolean(
    rec &&
      typeof rec.cardSalesNet === 'number' &&
      Math.abs(rec.cardSalesNet - Math.round(rec.cardSalesNet)) > 0.0001 &&
      Math.abs(roundMoney(rec.cardSalesTotal || 0) - roundMoney(liveCardGrossScope || 0)) < 0.02
  );
  const cardFeeTotal = roundMoney(
    recCardIsLegacyFractional
      ? liveCardFeeScope
      : rec && typeof rec.cardFeeTotal === 'number'
      ? rec.cardFeeTotal
      : liveCardFeeScope
  );
  const cardServiceChargeTotal = roundMoney(
    rec && typeof rec.cardServiceChargeTotal === 'number'
      ? rec.cardServiceChargeTotal
      : shiftMetricsSlot
      ? shiftMetricsSlot.cardServiceChargeTotal
      : summary.cardServiceChargeTotal || 0
  );
  const cardTipsTotal = roundMoney(
    rec && typeof rec.cardTipsTotal === 'number'
      ? rec.cardTipsTotal
      : shiftMetricsSlot
      ? shiftMetricsSlot.cardTipsTotal
      : summary.cardTipsTotal || 0
  );
  const cardManualAdjustmentTotal = roundMoney(
    rec && typeof rec.cardManualAdjustmentTotal === 'number'
      ? rec.cardManualAdjustmentTotal
      : shiftMetricsSlot
      ? shiftMetricsSlot.cardManualAdjustmentTotal
      : summary.cardManualAdjustmentTotal || 0
  );
  const cardSalesNet = recCardIsLegacyFractional
    ? liveCardNetScope
    : rec && typeof rec.cardSalesNet === 'number'
    ? roundMoney(rec.cardSalesNet)
    : liveCardNetScope;
  const cardTipsDetails: CardTipSummaryItem[] =
    rec && Array.isArray(rec.cardTipsDetails) && rec.cardTipsDetails.length > 0
      ? rec.cardTipsDetails
      : shiftMetricsSlot
      ? shiftMetricsSlot.cardTipsDetails
      : summary.cardTipsDetails || [];
  const cardTipsByRecipient: CardTipRecipientAggregate[] = (() => {
    const map = new Map<string, CardTipRecipientAggregate>();
    cardTipsDetails.forEach((it) => {
      const key = `${it.recipientType}::${it.recipientName.trim().toLowerCase()}`;
      const prev = map.get(key);
      if (prev) {
        prev.totalAmount = roundMoney(prev.totalAmount + it.amount);
        prev.count += 1;
      } else {
        map.set(key, {
          recipientType: it.recipientType,
          recipientTypeLabel: it.recipientTypeLabel,
          recipientName: it.recipientName,
          totalAmount: roundMoney(it.amount),
          count: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  })();
  const cardByProductCategory: CardProductCategorySummaryItem[] = shiftMetricsSlot
    ? shiftMetricsSlot.cardByProductCategory
    : summary.cardByProductCategory || [];
  const combinedCashAndNetAtm = addMoney(totalCashFigure, cardSalesNet);
  const expectedDrawerPlusNetAtm = addMoney(expectedCash, cardSalesNet);
  const bankSalesTotal = roundMoney(
    rec ? rec.bankSalesTotal || 0 : shiftMetricsSlot ? shiftMetricsSlot.bankTotal : summary.bankSalesTotal
  );
  const creditSalesTotal =
    rec && typeof rec.creditSalesTotal === 'number'
      ? roundMoney(rec.creditSalesTotal)
      : shiftMetricsSlot
      ? shiftMetricsSlot.creditTotal
      : roundMoney(summary.creditSalesTotal || 0);

  const shiftRows: CashClosingShiftRow[] = (
    rec?.shiftSalesBreakdown && rec.shiftSalesBreakdown.length > 0
      ? rec.shiftSalesBreakdown
      : summary.shiftBreakdown
  ).map((sh) => ({
    shiftName: sh.shiftName,
    invoiceCount: sh.invoiceCount,
    cashTotal: Number(sh.cashTotal || 0),
    salesTotal: Number(sh.salesTotal || 0),
  }));

  const itemRows: CashClosingItemRow[] = (
    rec?.itemSummarySnapshot && rec.itemSummarySnapshot.length > 0
      ? rec.itemSummarySnapshot
      : summary.unifiedSoldItems
  ).map((it) => ({
    itemName: it.itemName,
    quantity: Number(it.quantity || 0),
    totalAmount: Number(it.totalAmount || 0),
  }));

  const totalItemQty = itemRows.reduce((s, it) => s + it.quantity, 0);
  const totalItemAmt = itemRows.reduce((s, it) => s + it.totalAmount, 0);

  const printedAt = formatQatarDateTime(rec?.closedAt || new Date().toISOString());
  const collectorRoleLabel = rec?.collectedByRoleLabel || (rec?.collectedByRole ? erpStore.getCollectorRoleLabel(rec.collectedByRole) : 'Collector');
  const collectorLine = rec?.collectedByName
    ? `${collectorRoleLabel}: ${rec.collectedByName}`
    : 'Not Yet Collected (Open)';

  return {
    targetBranchId,
    branchTitle,
    branchCode,
    branchAddress,
    branchPhone,
    targetDate,
    printedAt,
    category,
    categoryLabel: erpStore.getClosingCategoryLabel(category),
    categoryTitle,
    shiftSlot,
    shiftLabel,
    isClosed,
    statusLabel,
    collectorLine,
    collectorRoleLabel,
    handoverConfirmedAt: rec?.handoverConfirmedAt ? formatQatarDateTime(rec.handoverConfirmedAt) : undefined,
    closedBy: rec?.closedBy,
    totalCashFigure,
    grossCashIn,
    cardFeePercent,
    cardSalesTotal,
    cardFeeTotal,
    cardServiceChargeTotal,
    cardTipsTotal,
    cardManualAdjustmentTotal,
    cardSalesNet,
    cardTipsDetails,
    cardTipsByRecipient,
    cardByProductCategory,
    combinedCashAndNetAtm,
    expectedDrawerPlusNetAtm,
    bankSalesTotal,
    creditSalesTotal,
    shiftRows,
    categorySales:
      category === 'all'
        ? {
            mobile: Number((rec?.mobileDailySales ?? summary.mobileDailySales) || 0),
            watch: Number((rec?.watchDailySales ?? summary.watchDailySales) || 0),
            repairing: Number((rec?.serviceDailySales ?? summary.serviceDailySales) || 0),
          }
        : undefined,
    itemRows,
    totalItemQty,
    totalItemAmt,
    grossSales,
    netSales,
    totalSales,
    salesReturnsTotal,
    salesReturnCashRefunds,
    salesReturnRows,
    teaExpenses,
    otherExpenses,
    openingCash,
    cashSales,
    customerPayments,
    driverCollections,
    totalPurchaseReturns,
    purchaseReturnCashReceived,
    cashPurchasesOnly,
    cashExpenses,
    supplierPayments,
    salaryAndOtherOut,
    hrAndRefundsOut,
    outflowsTotal,
    expectedCash,
    actualCash,
    cashDiff,
    discrepancyReason: rec?.discrepancyReason,
  };
}

const escapeHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function inferPaperSizeFromPrinterName(name: string, fallback: BillProfilePaperSize): BillProfilePaperSize {
  const lower = name.toLowerCase();
  if (lower.includes('58mm') || lower.includes('58 mm')) return '58mm';
  if (lower.includes('u220') || lower.includes('76mm') || lower.includes('76 mm')) return '76mm';
  if (lower.includes('80mm') || lower.includes('80 mm') || lower.includes('tm-t88') || lower.includes('tm-t20')) return '80mm';
  if (lower.includes('half') || lower.includes('a5')) return 'HALF_A4';
  if (lower.includes('a4') || lower.includes('laser') || lower.includes('inkjet') || lower.includes('brother') || lower.includes('hp ')) return 'A4';
  return fallback;
}

const PAPER_FORMAT_OPTIONS: {
  id: BillProfilePaperSize;
  label: string;
  sub: string;
  isSheet: boolean;
}[] = [
  { id: '76mm', label: '76mm Epson', sub: 'TM-U220 Safe', isSheet: false },
  { id: '58mm', label: '58mm Thermal', sub: 'Compact Roll', isSheet: false },
  { id: '80mm', label: '80mm POS', sub: 'Standard Roll', isSheet: false },
  { id: 'HALF_A4', label: 'A5 / Half-A4', sub: 'Half Sheet', isSheet: true },
  { id: 'A4', label: 'A4 Sheet', sub: 'Dedicated A4', isSheet: true },
];

/**
 * Generates clean Thermal/Epson slip HTML + CSS fitted strictly inside the printer's hardware printable area
 * (63.5mm for Epson TM-U220 76mm, 48mm for 58mm thermal, 72mm for 80mm POS) with zero right-side clipping
 * and clean thin/regular typography (400) with selective bold (600/700) only on key headings and totals.
 */
export function buildThermalSlipHtmlAndCss(
  data: CashClosingPrintPayload,
  paperSize: '76mm' | '58mm' | '80mm',
  metrics: ComputedReceiptPrintMetrics
): { bodyHtml: string; pageCss: string; extraCss: string; previewWidthMm: number } {
  const cur = erpStore.settings.currency || 'QAR';
  const is58 = paperSize === '58mm';
  const is76 = paperSize === '76mm';

  // Preserve exact hardware safe printable width & side margins (48mm for 58mm, 63.5mm for 76mm Epson, 72mm for 80mm)
  const contentMm = metrics.unscaledWidthMm;
  const padL = is58 ? 0.8 : metrics.padLeftMm;
  const padR = is58 ? 1.2 : Math.max(2, metrics.padRightMm);

  // Larger, clearly legible font sizes with normal weight (400) and sparing structural emphasis (600)
  const baseFont = is58 ? '11px' : is76 ? '12.5px' : '13px';
  const shopFont = is58 ? '13.5px' : is76 ? '15px' : '16px';
  const titleFont = is58 ? '11.5px' : is76 ? '13px' : '13.5px';
  const subFont = is58 ? '10px' : is76 ? '11px' : '11.5px';
  const secFont = is58 ? '10.5px' : is76 ? '11.5px' : '12px';
  const tblFont = is58 ? '10.5px' : is76 ? '12px' : '12.5px';
  const hlFont = is58 ? '12.5px' : is76 ? '14px' : '14.5px';

  const thermalHeaderLayout =
    paperSize === '58mm' ? 'thermal58' : paperSize === '76mm' ? 'thermal76' : 'thermal80';
  const commonHeader = resolveCommonPrintHeaderData(data.targetBranchId, {
    branchTitle: data.branchTitle,
    address: data.branchAddress,
    phone: data.branchPhone,
  });
  const commonHeaderHtml = renderCommonPrintHeaderHtml(commonHeader, {
    layout: thermalHeaderLayout,
    documentTitle: data.categoryTitle,
    documentSubtitle: `STATUS: ${data.statusLabel}`,
  });

  const bodyHtml = `
    <div class="cc-slip">
      ${commonHeaderHtml}

      <table class="cc-meta">
        <tr><td class="cc-k">Date:</td><td class="cc-r cc-v">${escapeHtml(data.targetDate)}</td></tr>
        <tr><td class="cc-k">Printed:</td><td class="cc-r cc-v">${escapeHtml(data.printedAt)}</td></tr>
        <tr><td class="cc-k">Category:</td><td class="cc-r cc-v">${escapeHtml(data.categoryLabel)}</td></tr>
        <tr><td class="cc-k">Shift:</td><td class="cc-r cc-v">${escapeHtml(data.shiftLabel)}</td></tr>
        <tr><td class="cc-k">Collected By:</td><td class="cc-r cc-v">${escapeHtml(data.collectorLine)}</td></tr>
        ${
          data.handoverConfirmedAt
            ? `<tr><td class="cc-k">Handover:</td><td class="cc-r cc-v">${escapeHtml(data.handoverConfirmedAt)}</td></tr>`
            : ''
        }
        ${data.closedBy ? `<tr><td class="cc-k">Closed By:</td><td class="cc-r cc-v">${escapeHtml(data.closedBy)}</td></tr>` : ''}
      </table>

      <div class="cc-sep"></div>

      <div class="cc-highlight">
        <div class="cc-hl-row">
          <span class="cc-em">TOTAL CASH (IN HAND)</span>
          <span class="cc-em cc-num">${cur} ${data.totalCashFigure.toFixed(2)}</span>
        </div>
        ${
          data.openingCash > 0
            ? `<div class="cc-hl-sub"><span>Opening: ${data.openingCash.toFixed(2)}</span><span>Drawer: ${data.expectedCash.toFixed(2)}</span></div>`
            : ''
        }
      </div>

      <div class="cc-sep"></div>

      <div class="cc-sec-title">CLOSING SUMMARY</div>
      <table class="cc-meta">
        <tr><td class="cc-k cc-em">Total Sale:</td><td class="cc-r cc-em cc-num">${cur} ${data.grossSales.toFixed(2)}</td></tr>
        <tr><td class="cc-k">Cash Return:</td><td class="cc-r cc-num">${Math.max(data.salesReturnCashRefunds, data.salesReturnsTotal) > 0 ? '-' : ''}${cur} ${Math.max(data.salesReturnCashRefunds, data.salesReturnsTotal).toFixed(2)}</td></tr>
        ${
          data.salesReturnsTotal > 0 && data.salesReturnCashRefunds > 0 && data.salesReturnsTotal !== data.salesReturnCashRefunds
            ? `<tr><td class="cc-k">Total Return:</td><td class="cc-r cc-num">-${data.salesReturnsTotal.toFixed(2)}</td></tr>`
            : ''
        }
        <tr><td class="cc-k">Net Sale:</td><td class="cc-r cc-num">${cur} ${data.netSales.toFixed(2)}</td></tr>
        ${data.openingCash > 0 ? `<tr class="cc-line-top"><td class="cc-k">Opening Cash:</td><td class="cc-r cc-num">${cur} ${data.openingCash.toFixed(2)}</td></tr>` : ''}
        <tr class="${data.openingCash > 0 ? '' : 'cc-line-top'}"><td class="cc-k">Gross Cash In:</td><td class="cc-r cc-num">${cur} ${data.grossCashIn.toFixed(2)}</td></tr>
        ${
          data.purchaseReturnCashReceived > 0
            ? `<tr><td class="cc-k">Pur. Return Cash In:</td><td class="cc-r cc-num">+${cur} ${data.purchaseReturnCashReceived.toFixed(2)}</td></tr>`
            : ''
        }
        ${
          data.totalPurchaseReturns > 0 && data.totalPurchaseReturns !== data.purchaseReturnCashReceived
            ? `<tr><td class="cc-k">Pur. Return Total:</td><td class="cc-r cc-num">${cur} ${data.totalPurchaseReturns.toFixed(2)}</td></tr>`
            : ''
        }
        <tr><td class="cc-k">Cash Purchase:</td><td class="cc-r cc-num">${data.cashPurchasesOnly > 0 ? '-' : ''}${cur} ${data.cashPurchasesOnly.toFixed(2)}</td></tr>
        <tr><td class="cc-k">Tea / Tip Expense:</td><td class="cc-r cc-num">${data.teaExpenses > 0 ? '-' : ''}${cur} ${data.teaExpenses.toFixed(2)}</td></tr>
        <tr><td class="cc-k">Other Expense:</td><td class="cc-r cc-num">${data.otherExpenses > 0 ? '-' : ''}${cur} ${data.otherExpenses.toFixed(2)}</td></tr>
        ${
          data.supplierPayments > 0
            ? `<tr><td class="cc-k">Supplier Cash Out:</td><td class="cc-r cc-num">-${cur} ${data.supplierPayments.toFixed(2)}</td></tr>`
            : ''
        }
        ${
          data.salaryAndOtherOut > 0
            ? `<tr><td class="cc-k">Salary / Other Out:</td><td class="cc-r cc-num">-${cur} ${data.salaryAndOtherOut.toFixed(2)}</td></tr>`
            : ''
        }
        <tr class="cc-line-top"><td class="cc-k cc-em">Total Cash (In Hand):</td><td class="cc-r cc-em cc-num">${cur} ${data.totalCashFigure.toFixed(2)}</td></tr>
        <tr><td class="cc-k cc-em">Expected Drawer:</td><td class="cc-r cc-em cc-num">${cur} ${data.expectedCash.toFixed(2)}</td></tr>
        ${
          data.actualCash !== undefined
            ? `<tr><td class="cc-k cc-em">Actual Cash:</td><td class="cc-r cc-em cc-num">${cur} ${data.actualCash.toFixed(2)}</td></tr>
               <tr><td class="cc-k">Cash Difference:</td><td class="cc-r cc-num">${(data.cashDiff ?? 0) > 0 ? '+' : ''}${cur} ${(data.cashDiff ?? 0).toFixed(2)}</td></tr>`
            : ''
        }
      </table>

      <div class="cc-sep"></div>
      <div class="cc-sec-title">ATM / CARD PAYMENT SUMMARY</div>
      <table class="cc-meta">
        <tr><td class="cc-k">1. Total Gross Card Payment:</td><td class="cc-r cc-num">${cur} ${data.cardSalesTotal.toFixed(2)}</td></tr>
        <tr><td class="cc-k">2. Total ATM Deduction (${data.cardFeePercent}%):</td><td class="cc-r cc-num">${cur} ${data.cardFeeTotal.toFixed(2)}</td></tr>
        <tr><td class="cc-k">3. Total Service Charge:</td><td class="cc-r cc-num">${cur} ${data.cardServiceChargeTotal.toFixed(2)}</td></tr>
        <tr><td class="cc-k">4. Total Tips:</td><td class="cc-r cc-num">${cur} ${data.cardTipsTotal.toFixed(2)}</td></tr>
        ${
          Math.abs(data.cardManualAdjustmentTotal) > 0.001
            ? `<tr><td class="cc-k">Manual Adjustment:</td><td class="cc-r cc-num">${cur} ${data.cardManualAdjustmentTotal.toFixed(2)}</td></tr>`
            : ''
        }
        <tr class="cc-line-top"><td class="cc-k cc-em">5. Final Net Amount Received by Shop:</td><td class="cc-r cc-em cc-num">${cur} ${data.cardSalesNet.toFixed(2)}</td></tr>
      </table>
      ${
        data.cardTipsByRecipient.length > 0
          ? `
      <div class="cc-sec-title">TIPS RECIPIENT DETAILS</div>
      <table class="cc-meta">
        ${data.cardTipsByRecipient
          .map(
            (r) =>
              `<tr><td class="cc-k">Tips Given to ${escapeHtml(r.recipientTypeLabel)} (${escapeHtml(r.recipientName)}):</td><td class="cc-r cc-num">${cur} ${r.totalAmount.toFixed(2)}</td></tr>`
          )
          .join('')}
      </table>`
          : ''
      }

      <div class="cc-sep"></div>
      <div class="cc-sec-title">NON-CASH (EXCL. FROM CASH)</div>
      <table class="cc-meta">
        <tr><td class="cc-k">Bank Transfer:</td><td class="cc-r cc-num">${cur} ${data.bankSalesTotal.toFixed(2)}</td></tr>
        <tr><td class="cc-k">Credit / Udhar:</td><td class="cc-r cc-num">${cur} ${data.creditSalesTotal.toFixed(2)}</td></tr>
      </table>

      ${
        data.salesReturnRows.length > 0
          ? `
      <div class="cc-sep"></div>
      <div class="cc-sec-title">SALES RETURN DETAILS (${data.salesReturnRows.length})</div>
      <table class="cc-meta">
        ${data.salesReturnRows
          .map(
            (sr) =>
              `<tr><td class="cc-k">${escapeHtml(sr.returnNumber)} (${escapeHtml(sr.refundMethod)})<br/>${escapeHtml(sr.itemsSummary)}</td><td class="cc-r cc-num">-${cur} ${sr.totalRefund.toFixed(2)}</td></tr>`
          )
          .join('')}
      </table>`
          : ''
      }

      ${data.discrepancyReason ? `<div class="cc-note">Note: ${escapeHtml(data.discrepancyReason)}</div>` : ''}

      <div class="cc-sig-row">
        <div class="cc-sig-col">
          <div class="cc-sig-line"></div>
          <div>Cashier / Staff</div>
        </div>
        <div class="cc-sig-col">
          <div class="cc-sig-line"></div>
          <div>${escapeHtml(data.collectorRoleLabel)} Sign</div>
        </div>
      </div>
    </div>
  `;

  const extraCss = `
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${metrics.rollWidthMm}mm;
      max-width: none;
      overflow: visible;
      background: #ffffff;
      color: #000000;
      font-family: ${getPrintFontStack()} !important;
      font-weight: 400;
      font-size: ${baseFont};
      line-height: 1.42;
      -webkit-font-smoothing: antialiased;
    }
    .cc-slip {
      width: ${contentMm}mm;
      min-width: ${contentMm}mm;
      max-width: ${contentMm}mm;
      margin: ${metrics.offsetXmm !== 0 ? '0' : '0 auto'};
      padding: 1.5mm ${padR}mm 2.5mm ${padL}mm;
      overflow: visible;
      height: auto;
      ${metrics.transformCss ? `transform: ${metrics.transformCss}; transform-origin: top left;` : ''}
    }
    @media print {
      html, body {
        width: ${metrics.rollWidthMm}mm !important;
        max-width: ${metrics.rollWidthMm}mm !important;
        margin: 0 !important;
        padding: 0 !important;
        zoom: 1 !important;
      }
      .cc-slip {
        width: ${contentMm}mm !important;
        min-width: ${contentMm}mm !important;
        max-width: ${contentMm}mm !important;
        margin: ${metrics.offsetXmm !== 0 ? '0' : '0 auto'} !important;
        ${metrics.transformCss ? `transform: ${metrics.transformCss} !important; transform-origin: top left !important;` : ''}
      }
    }
    .cc-center { text-align: center; }
    .cc-r { text-align: right; white-space: nowrap; }
    .cc-num { font-variant-numeric: tabular-nums; }
    .cc-em { font-weight: 600; }
    .cc-muted { color: #444; }
    .cc-wrap { word-break: break-word; overflow-wrap: anywhere; }
    .cc-shop {
      font-size: ${shopFont};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.2px;
      line-height: 1.25;
      word-break: break-word;
    }
    .cc-sub {
      font-size: ${subFont};
      font-weight: 400;
      color: #111;
      margin-top: 2px;
      word-break: break-word;
    }
    .cc-doc-title {
      font-size: ${titleFont};
      font-weight: 600;
      margin-top: 5px;
      border-top: 0.8px solid #222;
      border-bottom: 0.8px solid #222;
      padding: 3.5px 0;
      letter-spacing: 0.25px;
    }
    .cc-status {
      display: inline-block;
      margin-top: 4.5px;
      padding: 2px 7px;
      font-size: ${subFont};
      font-weight: 400;
      border: 0.8px solid #222;
      border-radius: 2px;
    }
    .cc-sep {
      border-top: 0.8px dashed #444;
      margin: 7px 0;
    }
    .cc-sec-title {
      font-size: ${secFont};
      font-weight: 600;
      text-transform: uppercase;
      margin: 6px 0 3.5px;
      letter-spacing: 0.3px;
      color: #000;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table.cc-meta td {
      padding: 2px 0;
      font-size: ${tblFont};
      font-weight: 400;
      vertical-align: top;
    }
    table.cc-meta td.cc-k {
      width: 50%;
      padding-right: 4px;
      word-break: break-word;
    }
    table.cc-meta td.cc-r {
      width: 50%;
      white-space: normal;
      word-break: break-word;
    }
    table.cc-meta td.cc-r.cc-num {
      white-space: nowrap;
    }
    table.cc-meta tr.cc-line-top td {
      border-top: 0.8px solid #333;
      padding-top: 3.5px;
    }
    table.cc-grid th, table.cc-grid td {
      padding: 3px 1.5px;
      font-size: ${tblFont};
      font-weight: 400;
      border-bottom: 0.6px dotted #888;
      vertical-align: top;
    }
    table.cc-grid th {
      border-bottom: 0.8px solid #222;
      text-align: left;
      font-weight: 600;
    }
    table.cc-grid th.cc-r {
      text-align: right;
    }
    table.cc-grid tfoot td {
      border-top: 0.8px solid #222;
      border-bottom: none;
      padding-top: 4px;
    }
    .cc-highlight {
      border: 1px solid #222;
      padding: 5px 6px;
      margin: 5px 0;
      border-radius: 2px;
    }
    .cc-hl-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px;
      font-size: ${hlFont};
    }
    .cc-hl-sub {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px;
      font-size: ${subFont};
      font-weight: 400;
      margin-top: 3px;
      border-top: 0.6px dotted #666;
      padding-top: 3px;
      color: #111;
    }
    .cc-note {
      font-size: ${subFont};
      font-weight: 400;
      margin-top: 5px;
      padding: 4px 5px;
      border: 0.7px solid #555;
      word-break: break-word;
    }
    .cc-sig-row {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 18px;
      font-size: ${subFont};
      font-weight: 400;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .cc-sig-col { flex: 1; min-width: 0; }
    .cc-sig-line {
      border-bottom: 0.8px solid #333;
      height: 16px;
      margin-bottom: 3px;
    }
  `;

  return {
    bodyHtml,
    pageCss: metrics.pageCss,
    extraCss,
    previewWidthMm: contentMm,
  };
}

/**
 * Generates a dedicated, independent A4 / A5 Cash Closing Statement layout
 * (completely separate from billing/invoice templates and thermal slips),
 * featuring clean thin/regular typography (400) with selective bold (600/700) on key headings and totals.
 */
export function buildDedicatedA4SheetHtmlAndCss(
  data: CashClosingPrintPayload,
  paperSize: 'A4' | 'HALF_A4'
): { bodyHtml: string; pageCss: string; extraCss: string; previewWidthMm: number } {
  const cur = erpStore.settings.currency || 'QAR';
  const isA5 = paperSize === 'HALF_A4';
  const pageCss = isA5
    ? 'size: A5 portrait; margin: 7mm 8mm;'
    : 'size: A4 portrait; margin: 10mm 12mm;';

  const commonHeader = resolveCommonPrintHeaderData(data.targetBranchId, {
    branchTitle: data.branchTitle,
    address: data.branchAddress,
    phone: data.branchPhone,
  });
  const commonHeaderHtml = renderCommonPrintHeaderHtml(commonHeader, {
    layout: isA5 ? 'a5' : 'a4',
    documentTitle: data.categoryTitle,
    documentSubtitle: 'Closing Report',
    rightMetaHtml: `<div class="a4-status-wrap"><span class="a4-status ${data.isClosed ? 'a4-status-closed' : 'a4-status-open'}">${escapeHtml(data.statusLabel)}</span></div>`,
  });

  const bodyHtml = `
    <div class="a4-sheet ${isA5 ? 'a4-compact' : ''}">
      ${commonHeaderHtml}

      <section class="a4-meta-grid">
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Closing Date</span><span class="a4-meta-val">${escapeHtml(data.targetDate)}</span></div>
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Category</span><span class="a4-meta-val">${escapeHtml(data.categoryLabel)}</span></div>
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Shift</span><span class="a4-meta-val">${escapeHtml(data.shiftLabel)}</span></div>
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Printed At</span><span class="a4-meta-val">${escapeHtml(data.printedAt)}</span></div>
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Branch</span><span class="a4-meta-val">${escapeHtml(data.branchTitle)}</span></div>
        <div class="a4-meta-cell"><span class="a4-meta-lbl">Closed By</span><span class="a4-meta-val">${escapeHtml(data.closedBy || '—')}</span></div>
      </section>

      <section class="a4-kpi-row">
        <div class="a4-kpi">
          <div class="a4-kpi-lbl">Total Sales</div>
          <div class="a4-kpi-val a4-em">${cur} ${data.grossSales.toFixed(2)}</div>
        </div>
        <div class="a4-kpi">
          <div class="a4-kpi-lbl">Cash Return</div>
          <div class="a4-kpi-val a4-em">${Math.max(data.salesReturnCashRefunds, data.salesReturnsTotal) > 0 ? '-' : ''}${cur} ${Math.max(data.salesReturnCashRefunds, data.salesReturnsTotal).toFixed(2)}</div>
        </div>
        <div class="a4-kpi a4-kpi-primary">
          <div class="a4-kpi-lbl a4-em">Total Cash (In Hand)</div>
          <div class="a4-kpi-val a4-em">${cur} ${data.totalCashFigure.toFixed(2)}</div>
        </div>
        <div class="a4-kpi">
          <div class="a4-kpi-lbl">ATM / Card</div>
          <div class="a4-kpi-val a4-em">${cur} ${data.cardSalesNet.toFixed(2)}</div>
        </div>
      </section>

      <section class="a4-panel a4-mt">
        <div class="a4-panel-title">Closing Report Summary</div>
        <table class="a4-table">
          <thead>
            <tr>
              <th style="width: 65%;">Summary Head</th>
              <th class="a4-r" style="width: 35%;">Amount (${cur})</th>
            </tr>
          </thead>
          <tbody>
            <tr><td class="a4-em">Total Sale</td><td class="a4-r a4-num a4-em">${cur} ${data.grossSales.toFixed(2)}</td></tr>
            <tr><td>Cash Return</td><td class="a4-r a4-num">${data.salesReturnCashRefunds > 0 ? '-' : ''}${cur} ${data.salesReturnCashRefunds.toFixed(2)}</td></tr>
            ${
              data.salesReturnsTotal !== data.salesReturnCashRefunds
                ? `<tr><td class="a4-muted">Total Sales Return (All)</td><td class="a4-r a4-num a4-muted">${data.salesReturnsTotal > 0 ? '-' : ''}${cur} ${data.salesReturnsTotal.toFixed(2)}</td></tr>`
                : ''
            }
            <tr><td>Net Sale</td><td class="a4-r a4-num">${cur} ${data.netSales.toFixed(2)}</td></tr>
            ${
              data.openingCash > 0
                ? `<tr class="a4-row-sub"><td>Opening Cash Float</td><td class="a4-r a4-num">${cur} ${data.openingCash.toFixed(2)}</td></tr>`
                : ''
            }
            <tr class="${data.openingCash > 0 ? '' : 'a4-row-sub'}"><td>Gross Cash Received</td><td class="a4-r a4-num">${cur} ${data.grossCashIn.toFixed(2)}</td></tr>
            ${
              data.purchaseReturnCashReceived > 0
                ? `<tr><td>Purchase Return Cash Received</td><td class="a4-r a4-num">+${cur} ${data.purchaseReturnCashReceived.toFixed(2)}</td></tr>`
                : ''
            }
            ${
              data.totalPurchaseReturns > 0 && data.totalPurchaseReturns !== data.purchaseReturnCashReceived
                ? `<tr><td class="a4-muted">Total Confirmed Purchase Returns</td><td class="a4-r a4-num a4-muted">${cur} ${data.totalPurchaseReturns.toFixed(2)}</td></tr>`
                : ''
            }
            <tr><td>Cash Purchase</td><td class="a4-r a4-num">${data.cashPurchasesOnly > 0 ? '-' : ''}${cur} ${data.cashPurchasesOnly.toFixed(2)}</td></tr>
            <tr><td>Tea / Tip Expense</td><td class="a4-r a4-num">${data.teaExpenses > 0 ? '-' : ''}${cur} ${data.teaExpenses.toFixed(2)}</td></tr>
            <tr><td>Other Cash Expense</td><td class="a4-r a4-num">${data.otherExpenses > 0 ? '-' : ''}${cur} ${data.otherExpenses.toFixed(2)}</td></tr>
            ${
              data.supplierPayments > 0
                ? `<tr><td>Supplier Cash Payments</td><td class="a4-r a4-num">-${cur} ${data.supplierPayments.toFixed(2)}</td></tr>`
                : ''
            }
            ${
              data.salaryAndOtherOut > 0
                ? `<tr><td>Salary / Other Cash Out</td><td class="a4-r a4-num">-${cur} ${data.salaryAndOtherOut.toFixed(2)}</td></tr>`
                : ''
            }
            <tr class="a4-row-total"><td class="a4-em">Total Cash (In Hand)</td><td class="a4-r a4-num a4-em">${cur} ${data.totalCashFigure.toFixed(2)}</td></tr>
            <tr><td class="a4-em">Expected Drawer</td><td class="a4-r a4-num a4-em">${cur} ${data.expectedCash.toFixed(2)}</td></tr>
            ${
              data.actualCash !== undefined
                ? `<tr><td class="a4-em">Actual Counted Cash</td><td class="a4-r a4-num a4-em">${cur} ${data.actualCash.toFixed(2)}</td></tr>
                   <tr><td>Cash Difference</td><td class="a4-r a4-num">${(data.cashDiff ?? 0) > 0 ? '+' : ''}${cur} ${(data.cashDiff ?? 0).toFixed(2)}</td></tr>`
                : ''
            }
          </tbody>
        </table>
      </section>

      <section class="a4-panel a4-mt">
        <div class="a4-panel-title">ATM / CARD PAYMENT SUMMARY</div>
        <table class="a4-table">
          <thead>
            <tr>
              <th style="width: 65%;">Description</th>
              <th class="a4-r" style="width: 35%;">Amount (${cur})</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>1. Total Gross Card Payment</td><td class="a4-r a4-num">${cur} ${data.cardSalesTotal.toFixed(2)}</td></tr>
            <tr><td>2. Total ATM Deduction (${data.cardFeePercent}%)</td><td class="a4-r a4-num">${cur} ${data.cardFeeTotal.toFixed(2)}</td></tr>
            <tr><td>3. Total Service Charge</td><td class="a4-r a4-num">${cur} ${data.cardServiceChargeTotal.toFixed(2)}</td></tr>
            <tr><td>4. Total Tips</td><td class="a4-r a4-num">${cur} ${data.cardTipsTotal.toFixed(2)}</td></tr>
            ${
              Math.abs(data.cardManualAdjustmentTotal) > 0.001
                ? `<tr><td>Manual Adjustment</td><td class="a4-r a4-num">${cur} ${data.cardManualAdjustmentTotal.toFixed(2)}</td></tr>`
                : ''
            }
            <tr class="a4-row-total"><td class="a4-em">5. Final Net Amount Received by Shop</td><td class="a4-r a4-num a4-em">${cur} ${data.cardSalesNet.toFixed(2)}</td></tr>
          </tbody>
        </table>
      </section>

      ${
        data.cardTipsByRecipient.length > 0
          ? `
      <section class="a4-panel a4-mt">
        <div class="a4-panel-title">Tips Recipient Details</div>
        <table class="a4-table">
          <tbody>
            ${data.cardTipsByRecipient
              .map(
                (r) =>
                  `<tr><td style="width: 65%;">Tips Given to ${escapeHtml(r.recipientTypeLabel)} (${escapeHtml(r.recipientName)})</td><td class="a4-r a4-num" style="width: 35%;">${cur} ${r.totalAmount.toFixed(2)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
          : ''
      }

      ${
        data.cardByProductCategory.some((c) => c.grossAmount > 0 || c.tipsAmount > 0)
          ? `
      <section class="a4-panel a4-mt">
        <div class="a4-panel-title">Product Category Wise ATM Summary</div>
        <table class="a4-table">
          <thead>
            <tr>
              <th>Category</th>
              <th class="a4-r">Gross</th>
              <th class="a4-r">Fee (${data.cardFeePercent}%)</th>
              <th class="a4-r">Service</th>
              <th class="a4-r">Tips</th>
              <th class="a4-r">Final Net</th>
            </tr>
          </thead>
          <tbody>
            ${data.cardByProductCategory
              .filter((c) => c.grossAmount > 0 || c.tipsAmount > 0)
              .map(
                (c) =>
                  `<tr><td>${escapeHtml(c.categoryLabel)}</td><td class="a4-r a4-num">${c.grossAmount.toFixed(2)}</td><td class="a4-r a4-num">${c.feeAmount.toFixed(2)}</td><td class="a4-r a4-num">${c.serviceChargeAmount.toFixed(2)}</td><td class="a4-r a4-num">${c.tipsAmount.toFixed(2)}</td><td class="a4-r a4-num a4-em">${c.netAmount.toFixed(2)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
          : ''
      }

      <section class="a4-panel a4-mt">
        <div class="a4-panel-title">Other Non-Cash Payments Reference (Excluded from Cash Drawer)</div>
        <table class="a4-table">
          <tbody>
            <tr><td style="width: 65%;">Bank Transfer</td><td class="a4-r a4-num" style="width: 35%;">${cur} ${data.bankSalesTotal.toFixed(2)}</td></tr>
            <tr><td>Credit / Udhar</td><td class="a4-r a4-num">${cur} ${data.creditSalesTotal.toFixed(2)}</td></tr>
          </tbody>
        </table>
      </section>

      ${data.discrepancyReason ? `<div class="a4-note"><strong>Closing Note:</strong> ${escapeHtml(data.discrepancyReason)}</div>` : ''}

      <footer class="a4-signatures">
        <div class="a4-sig-box">
          <div class="a4-sig-line"></div>
          <div class="a4-sig-lbl">Cashier / Staff</div>
        </div>
        <div class="a4-sig-box">
          <div class="a4-sig-line"></div>
          <div class="a4-sig-lbl">${escapeHtml(data.collectorRoleLabel)} Signature</div>
        </div>
        <div class="a4-sig-box">
          <div class="a4-sig-line"></div>
          <div class="a4-sig-lbl">Admin / Manager Approval</div>
        </div>
      </footer>
    </div>
  `;

  const extraCss = `
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: ${getPrintFontStack()} !important;
      font-weight: 400;
      font-size: ${isA5 ? '11.5px' : '13.5px'};
      line-height: 1.48;
      -webkit-font-smoothing: antialiased;
    }
    .a4-sheet {
      width: ${isA5 ? '132mm' : '186mm'};
      max-width: ${isA5 ? '132mm' : '186mm'};
      margin: 0 auto;
      padding: 2mm 0;
      height: auto;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .a4-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .a4-table th, .a4-table td {
      vertical-align: middle;
      word-break: break-word;
    }
    .a4-num {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    @media print {
      html, body {
        width: ${isA5 ? '132mm' : '186mm'} !important;
        max-width: ${isA5 ? '132mm' : '186mm'} !important;
        margin: 0 auto !important;
        padding: 0 !important;
        zoom: 1 !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .a4-sheet {
        width: ${isA5 ? '132mm' : '186mm'} !important;
        max-width: ${isA5 ? '132mm' : '186mm'} !important;
        margin: 0 auto !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
    }
    .a4-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1.2px solid #0f172a;
    }
    .a4-shop {
      font-size: ${isA5 ? '16.5px' : '20px'};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.25px;
      color: #0f172a;
      line-height: 1.25;
    }
    .a4-sub {
      font-size: ${isA5 ? '10px' : '12px'};
      font-weight: 400;
      color: #334155;
      margin-top: 2px;
    }
    .a4-doc-meta {
      text-align: right;
    }
    .a4-doc-title {
      font-size: ${isA5 ? '13.5px' : '16px'};
      font-weight: 600;
      letter-spacing: 0.3px;
      color: #0f172a;
    }
    .a4-doc-sub {
      font-size: ${isA5 ? '10px' : '11.5px'};
      font-weight: 400;
      color: #475569;
      margin-top: 2px;
    }
    .a4-status-wrap {
      margin-top: 6px;
    }
    .a4-status {
      display: inline-block;
      padding: 2.5px 9px;
      font-size: ${isA5 ? '9.5px' : '11px'};
      font-weight: 400;
      letter-spacing: 0.35px;
      border-radius: 3px;
      border: 1px solid #0f172a;
    }
    .a4-status-closed {
      background: #f1f5f9;
      color: #0f172a;
    }
    .a4-status-open {
      background: #ffffff;
      color: #334155;
      border-style: dashed;
    }
    .a4-meta-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: ${isA5 ? '7px 10px' : '8px 16px'};
      padding: 10px 0;
      border-bottom: 0.8px solid #cbd5e1;
    }
    .a4-meta-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .a4-meta-lbl {
      font-size: ${isA5 ? '9px' : '10.5px'};
      font-weight: 400;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      color: #64748b;
    }
    .a4-meta-val {
      font-size: ${isA5 ? '11px' : '13px'};
      font-weight: 400;
      color: #0f172a;
      word-break: break-word;
    }
    .a4-kpi-row {
      display: grid;
      grid-template-columns: repeat(${isA5 ? '2' : '4'}, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .a4-kpi {
      border: 0.8px solid #cbd5e1;
      border-radius: 4px;
      padding: ${isA5 ? '8px 10px' : '10px 12px'};
      background: #ffffff;
    }
    .a4-kpi-primary {
      border: 1.2px solid #0f172a;
      background: #f8fafc;
    }
    .a4-kpi-lbl {
      font-size: ${isA5 ? '9px' : '10.5px'};
      font-weight: 400;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      color: #475569;
    }
    .a4-kpi-val {
      font-size: ${isA5 ? '14px' : '16.5px'};
      font-weight: 400;
      font-variant-numeric: tabular-nums;
      color: #0f172a;
      margin-top: 3px;
    }
    .a4-two-col {
      display: grid;
      grid-template-columns: ${isA5 ? '1fr' : '1fr 1fr'};
      gap: 14px;
      margin-top: 14px;
      align-items: start;
    }
    .a4-panel {
      border: 0.8px solid #cbd5e1;
      border-radius: 4px;
      padding: ${isA5 ? '9px 10px' : '11px 13px'};
    }
    .a4-mt { margin-top: 12px; }
    .a4-panel-title {
      font-size: ${isA5 ? '10.5px' : '12px'};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.35px;
      color: #0f172a;
      padding-bottom: 6px;
      margin-bottom: 6px;
      border-bottom: 0.8px solid #cbd5e1;
    }
    .a4-table {
      width: 100%;
      border-collapse: collapse;
    }
    .a4-table thead {
      display: table-header-group;
    }
    .a4-table tfoot {
      display: table-row-group;
    }
    .a4-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .a4-table th, .a4-table td {
      padding: ${isA5 ? '4.5px 5px' : '6px 7px'};
      font-size: ${isA5 ? '11px' : '12.5px'};
      font-weight: 400;
      border-bottom: 0.6px solid #e2e8f0;
      text-align: left;
      vertical-align: top;
    }
    .a4-table th {
      font-weight: 600;
      color: #1e293b;
      border-bottom: 0.9px solid #94a3b8;
      background: #f8fafc;
    }
    .a4-table tr:last-child td {
      border-bottom: none;
    }
    .a4-table tr.a4-row-sub td {
      border-top: 0.8px solid #94a3b8;
      padding-top: 6px;
    }
    .a4-table tr.a4-row-total td {
      border-top: 1px solid #0f172a;
      background: #f8fafc;
      padding-top: 6px;
      padding-bottom: 6px;
    }
    .a4-table tfoot td {
      border-top: 1px solid #0f172a;
      border-bottom: none;
      background: #f8fafc;
      padding: 6.5px 7px;
    }
    .a4-r { text-align: right !important; white-space: nowrap; }
    .a4-center { text-align: center !important; }
    .a4-num { font-variant-numeric: tabular-nums; }
    .a4-em { font-weight: 600 !important; }
    .a4-muted { color: #64748b; }
    .a4-note {
      margin-top: 12px;
      padding: 8px 11px;
      border: 0.8px solid #cbd5e1;
      border-radius: 4px;
      font-size: ${isA5 ? '10.8px' : '12.5px'};
      font-weight: 400;
      color: #1e293b;
    }
    .a4-signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 20px;
      margin-top: ${isA5 ? '22px' : '30px'};
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .a4-sig-box { text-align: center; }
    .a4-sig-line {
      border-bottom: 0.8px solid #334155;
      height: 26px;
      margin-bottom: 5px;
    }
    .a4-sig-lbl {
      font-size: ${isA5 ? '10px' : '11.5px'};
      font-weight: 400;
      color: #334155;
    }
  `;

  return {
    bodyHtml,
    pageCss,
    extraCss,
    previewWidthMm: isA5 ? 148 : 210,
  };
}

interface CashClosingPrintModalProps {
  data: CashClosingPrintPayload;
  initialPaperSize?: BillProfilePaperSize;
  currentUser: EmployeeUser;
  onClose: () => void;
}

export const CashClosingPrintModal: React.FC<CashClosingPrintModalProps> = ({
  data,
  initialPaperSize,
  currentUser,
  onClose,
}) => {
  const { t } = useLanguage();
  const branchObj = useMemo(
    () =>
      data.targetBranchId && data.targetBranchId !== 'ALL'
        ? erpStore.branches.find((b) => erpStore.isSameBranch(b.id, data.targetBranchId))
        : undefined,
    [data.targetBranchId]
  );

  const { billProfile, savedBillPrinters, recordLastUsedPrinter } = usePrinterProfiles(
    data.targetBranchId === 'ALL' ? undefined : data.targetBranchId,
    branchObj?.printerConfig,
    branchObj?.barcodePrinterConfig
  );

  const { adjustment } = useGlobalReceiptPrintAdjustment();
  const [liveAdjDraft, setLiveAdjDraft] = useState<GlobalReceiptPrintAdjustment | null>(null);
  const [styleTick, setStyleTick] = useState(0);

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setStyleTick((v) => v + 1));
  }, []);

  const effectiveAdjustment = liveAdjDraft || adjustment;

  const [selectedPrinterName, setSelectedPrinterName] = useState<string>(() => {
    if (initialPaperSize === 'A4' || initialPaperSize === 'HALF_A4') {
      const a4Printer = savedBillPrinters.find((p) => p.toLowerCase().includes('a4'));
      return a4Printer || billProfile.printerName;
    }
    return billProfile.printerName;
  });

  const [paperSize, setPaperSize] = useState<BillProfilePaperSize>(
    () => initialPaperSize || billProfile.paperSize || '76mm'
  );
  const [printedNotice, setPrintedNotice] = useState<string | null>(null);

  const handlePrintRef = React.useRef<() => void>(() => {});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'F8') {
        e.preventDefault();
        e.stopPropagation();
        handlePrintRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handlePaperSizeSelect = (nextSize: BillProfilePaperSize) => {
    setPaperSize(nextSize);
    // Keep printer selection helpful if switching between A4 and thermal
    if (nextSize === 'A4' || nextSize === 'HALF_A4') {
      if (!selectedPrinterName.toLowerCase().includes('a4') && !selectedPrinterName.toLowerCase().includes('laser')) {
        const a4Match = savedBillPrinters.find((p) => p.toLowerCase().includes('a4'));
        if (a4Match) setSelectedPrinterName(a4Match);
      }
    } else if (nextSize === '58mm') {
      const match58 = savedBillPrinters.find((p) => p.toLowerCase().includes('58mm'));
      if (match58) setSelectedPrinterName(match58);
    } else if (nextSize === '76mm') {
      const match76 = savedBillPrinters.find((p) => p.toLowerCase().includes('u220') || p.toLowerCase().includes('76mm'));
      if (match76) setSelectedPrinterName(match76);
    } else if (nextSize === '80mm') {
      const match80 = savedBillPrinters.find((p) => p.toLowerCase().includes('80mm') || p.toLowerCase().includes('tm-t88'));
      if (match80) setSelectedPrinterName(match80);
    }
  };

  const printDoc = useMemo(() => {
    void styleTick;
    if (paperSize === 'A4' || paperSize === 'HALF_A4') {
      return buildDedicatedA4SheetHtmlAndCss(data, paperSize);
    }
    const rollMm = paperSize === '58mm' ? 58 : paperSize === '80mm' ? 80 : 76;
    const metrics = computeReceiptPrintMetrics(rollMm, effectiveAdjustment, 'auto');
    return buildThermalSlipHtmlAndCss(data, paperSize, metrics);
  }, [data, paperSize, effectiveAdjustment, styleTick]);

  const previewSrcDoc = useMemo(() => {
    void styleTick;
    const isSheet = paperSize === 'A4' || paperSize === 'HALF_A4';
    return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  ${PRINT_GOOGLE_FONTS_LINK_HTML}
  <style>
    ${printDoc.extraCss}
    ${buildUnifiedPrintCss()}
    body {
      background: #ffffff;
      padding: ${isSheet ? '12px 14px' : '6px 0'};
    }
  </style>
</head>
<body data-erp-print-surface="true" class="${isSheet ? 'erp-common-print-doc' : 'erp-common-print-thermal'}">${printDoc.bodyHtml}</body>
</html>`;
  }, [printDoc, paperSize, styleTick]);

  const handlePrint = () => {
    // Keep A4/A5 closing sheet sizing completely isolated so it never overwrites the POS thermal bill printer profile
    if (paperSize !== 'A4' && paperSize !== 'HALF_A4') {
      recordLastUsedPrinter('bill', {
        printerName: selectedPrinterName,
        paperSize,
      });
    }
    printHtmlInHiddenIframe(printDoc.bodyHtml, {
      title: `${data.branchTitle}-${data.categoryTitle}-${data.targetDate}`,
      printerName: selectedPrinterName,
      pageCss: printDoc.pageCss,
      extraCss: printDoc.extraCss,
      excludeGlobalStyles: true,
      dir: 'ltr',
    });
    setPrintedNotice(`Sent to ${selectedPrinterName} (${paperSize})`);
    window.setTimeout(() => setPrintedNotice(null), 3500);
  };
  handlePrintRef.current = handlePrint;

  const isSheetMode = paperSize === 'A4' || paperSize === 'HALF_A4';
  const previewFrameWidthPx =
    paperSize === '58mm'
      ? 230
      : paperSize === '76mm'
      ? 295
      : paperSize === '80mm'
      ? 325
      : paperSize === 'HALF_A4'
      ? 540
      : 720;

  const activeRollMm = paperSize === '58mm' ? 58 : paperSize === '80mm' ? 80 : 76;

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl h-[95vh] max-h-[95vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <UnifiedPrintModalChrome
          documentTitle={`CASH CLOSING · ${data.categoryTitle}`}
          branchTitle={data.branchTitle}
          branchId={data.targetBranchId === 'ALL' ? undefined : data.targetBranchId}
          currentUser={currentUser}
          activePaperLabel={paperSize === 'HALF_A4' ? 'A5' : paperSize}
          formatOptions={PAPER_FORMAT_OPTIONS.map((opt) => ({
            id: opt.id,
            label: opt.label,
          }))}
          activeFormatId={paperSize}
          onSelectFormat={(id) => handlePaperSizeSelect(id as BillProfilePaperSize)}
          activeRollWidthMm={activeRollMm}
          onReceiptAdjDraftChange={setLiveAdjDraft}
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.printerName) {
              setSelectedPrinterName(billProf.printerName);
            }
            if (billProf.paperSize) {
              setPaperSize(billProf.paperSize);
            }
          }}
          onTestPrint={handlePrint}
          onPrint={handlePrint}
          printLabel={`${t('Print')} (${paperSize === 'HALF_A4' ? 'A5' : paperSize})`}
          extraMeta={`${data.shiftLabel} • ${data.targetDate}`}
          statusToast={
            printedNotice ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-semibold">
                <CheckCircle2 className="w-3 h-3" />
                {printedNotice}
              </span>
            ) : undefined
          }
          onClose={onClose}
        />

        {/* Scrollable Exact Print Preview Area (ONLY this area scrolls) */}
        <div className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950/90 p-4 flex justify-center items-start">
          <div
            className="bg-white rounded-lg shadow-lg border border-slate-300 overflow-hidden transition-all h-full min-h-[540px]"
            style={{ width: `${previewFrameWidthPx}px`, maxWidth: '100%' }}
          >
            <iframe
              title="Cash Closing Print Preview"
              srcDoc={previewSrcDoc}
              className="w-full h-full border-0 block bg-white"
              style={{ minHeight: isSheetMode ? '640px' : '560px' }}
            />
          </div>
        </div>

        {/* Fixed Non-Scrolling Footer Actions */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            {printedNotice ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {printedNotice}
              </span>
            ) : (
              <span>
                {isSheetMode
                  ? `${paperSize === 'A4' ? 'Dedicated A4' : 'A5 / Half-A4'} Closing Layout • Large Readable Regular Text`
                  : `Safe Printable Width: ${printDoc.previewWidthMm}mm (${paperSize} Roll) • Large Clear Text, Zero Side Clipping`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t('Close')}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('Print Now')} ({paperSize === 'HALF_A4' ? 'A5' : paperSize})
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export interface SoldItemsA4PrintPayload {
  branchTitle: string;
  branchCode?: string;
  branchAddress?: string;
  branchPhone?: string;
  targetDate: string;
  categoryLabel: string;
  printedAt: string;
  itemRows: CashClosingItemRow[];
  totalItemQty: number;
  totalItemAmt: number;
}

/**
 * Dedicated A4 Sold Items ("बेचा हुआ सामान") sheet builder with strict A4 sizing (`size: A4 portrait; margin: 10mm 12mm`),
 * fixed column layout, wrapped item descriptions, right-aligned tabular numbers, repeating thead, and zero clipping/overlap.
 */
export function buildSoldItemsA4HtmlAndCss(data: SoldItemsA4PrintPayload): {
  bodyHtml: string;
  pageCss: string;
  extraCss: string;
} {
  const cur = erpStore.settings.currency || 'QAR';
  const pageCss = 'size: A4 portrait; margin: 10mm 12mm;';
  const commonHeader = resolveCommonPrintHeaderData((data as any).branchId, {
    branchTitle: data.branchTitle,
    address: data.branchAddress,
    phone: data.branchPhone,
  });
  const commonHeaderHtml = renderCommonPrintHeaderHtml(commonHeader, {
    layout: 'a4',
    documentTitle: 'SOLD ITEMS REPORT (A4)',
    documentSubtitle: `Date: ${data.targetDate} • ${data.categoryLabel}`,
    rightMetaHtml: `<div class="a4-sold-sub">Printed: ${escapeHtml(data.printedAt)}</div>`,
  });
  const bodyHtml = `
    <div class="a4-sold-sheet">
      ${commonHeaderHtml}

      <section class="a4-sold-summary-strip">
        <div class="a4-sold-pill"><span>Items</span><strong>${data.itemRows.length}</strong></div>
        <div class="a4-sold-pill"><span>Total Qty</span><strong>${data.totalItemQty}</strong></div>
        <div class="a4-sold-pill a4-sold-pill-accent"><span>Total Amount</span><strong>${cur} ${data.totalItemAmt.toFixed(2)}</strong></div>
      </section>

      <table class="a4-sold-table">
        <colgroup>
          <col style="width: 6%;" />
          <col style="width: 52%;" />
          <col style="width: 10%;" />
          <col style="width: 15%;" />
          <col style="width: 17%;" />
        </colgroup>
        <thead>
          <tr>
            <th class="a4-c">#</th>
            <th>Item Description</th>
            <th class="a4-r">Qty</th>
            <th class="a4-r">Rate (${cur})</th>
            <th class="a4-r">Amount (${cur})</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.itemRows.length > 0
              ? data.itemRows
                  .map((it, idx) => {
                    const rate = it.quantity > 0 ? it.totalAmount / it.quantity : 0;
                    return `
              <tr>
                <td class="a4-c a4-num a4-muted">${idx + 1}</td>
                <td class="a4-desc">${escapeHtml(it.itemName)}</td>
                <td class="a4-r a4-num">${it.quantity}</td>
                <td class="a4-r a4-num">${rate.toFixed(2)}</td>
                <td class="a4-r a4-num a4-em">${it.totalAmount.toFixed(2)}</td>
              </tr>`;
                  })
                  .join('')
              : `<tr><td colspan="5" class="a4-c a4-muted" style="padding: 18px 8px;">No sold items recorded for this date.</td></tr>`
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2" class="a4-em">TOTAL SOLD ITEMS</td>
            <td class="a4-r a4-num a4-em">${data.totalItemQty}</td>
            <td class="a4-r a4-muted">—</td>
            <td class="a4-r a4-num a4-em">${cur} ${data.totalItemAmt.toFixed(2)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;

  const extraCss = `
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: ${getPrintFontStack()} !important;
      font-weight: 400;
      font-size: 12.5px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    .a4-sold-sheet {
      width: 100%;
      max-width: 186mm;
      margin: 0 auto;
      padding: 2mm 0;
    }
    .a4-sold-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      padding-bottom: 9px;
      border-bottom: 1.4px solid #0f172a;
    }
    .a4-sold-brand { min-width: 0; flex: 1; }
    .a4-sold-shop {
      font-size: 18px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.25px;
      color: #0f172a;
      line-height: 1.25;
      word-break: break-word;
    }
    .a4-sold-meta { text-align: right; shrink: 0; }
    .a4-sold-title {
      font-size: 14.5px;
      font-weight: 700;
      letter-spacing: 0.35px;
      color: #0f172a;
    }
    .a4-sold-sub {
      font-size: 11px;
      color: #334155;
      margin-top: 2px;
    }
    .a4-sold-summary-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 10px 0 12px;
    }
    .a4-sold-pill {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 6px 10px;
      border: 0.8px solid #cbd5e1;
      border-radius: 4px;
      background: #f8fafc;
      font-size: 11.5px;
    }
    .a4-sold-pill span {
      text-transform: uppercase;
      font-size: 10px;
      color: #475569;
      letter-spacing: 0.25px;
    }
    .a4-sold-pill strong {
      font-size: 13px;
      font-variant-numeric: tabular-nums;
      color: #0f172a;
    }
    .a4-sold-pill-accent {
      border-color: #0f172a;
      background: #f1f5f9;
    }
    .a4-sold-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      border: 0.8px solid #94a3b8;
    }
    .a4-sold-table thead { display: table-header-group; }
    .a4-sold-table tfoot { display: table-row-group; }
    .a4-sold-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .a4-sold-table th, .a4-sold-table td {
      padding: 6px 7px;
      font-size: 11.8px;
      border: 0.6px solid #cbd5e1;
      vertical-align: top;
      text-align: left;
    }
    .a4-sold-table th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      border-bottom: 1px solid #64748b;
    }
    .a4-sold-table tbody tr:nth-child(even) {
      background: #fafafa;
    }
    .a4-sold-table tfoot td {
      background: #f1f5f9;
      border-top: 1.2px solid #0f172a;
      padding: 7px;
      font-size: 12.2px;
    }
    .a4-desc {
      word-break: break-word;
      overflow-wrap: anywhere;
      white-space: normal;
    }
    .a4-c { text-align: center !important; }
    .a4-r { text-align: right !important; white-space: nowrap; }
    .a4-num { font-variant-numeric: tabular-nums; }
    .a4-em { font-weight: 700 !important; }
    .a4-muted { color: #64748b; }
  `;

  return { bodyHtml, pageCss, extraCss };
}

export const SoldItemsA4PrintModal: React.FC<{
  data: SoldItemsA4PrintPayload;
  currentUser?: EmployeeUser | null;
  onClose: () => void;
}> = ({ data, currentUser, onClose }) => {
  const { t } = useLanguage();
  const [selectedPrinterName, setSelectedPrinterName] = useState<string | undefined>(undefined);
  const [styleTick, setStyleTick] = useState(0);

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setStyleTick((v) => v + 1));
  }, []);

  const printDoc = useMemo(() => {
    void styleTick;
    return buildSoldItemsA4HtmlAndCss(data);
  }, [data, styleTick]);

  const previewSrcDoc = useMemo(() => {
    void styleTick;
    return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  ${PRINT_GOOGLE_FONTS_LINK_HTML}
  <style>
    ${printDoc.extraCss}
    ${buildUnifiedPrintCss()}
    body { background: #ffffff; padding: 14px 16px; }
  </style>
</head>
<body data-erp-print-surface="true" class="erp-common-print-doc">${printDoc.bodyHtml}</body>
</html>`;
  }, [printDoc, styleTick]);

  const handlePrint = () => {
    printHtmlInHiddenIframe(printDoc.bodyHtml, {
      title: `${data.branchTitle}-Sold-Items-A4-${data.targetDate}`,
      printerName: selectedPrinterName,
      pageCss: printDoc.pageCss,
      extraCss: printDoc.extraCss,
      excludeGlobalStyles: true,
      dir: 'ltr',
    });
  };

  const handlePrintRef = React.useRef(handlePrint);
  handlePrintRef.current = handlePrint;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'F8') {
        e.preventDefault();
        e.stopPropagation();
        handlePrintRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const soldItemsModal = (
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl h-[95vh] max-h-[95vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <UnifiedPrintModalChrome
          documentTitle="SOLD ITEMS A4"
          branchTitle={data.branchTitle}
          branchId={(data as any).branchId}
          currentUser={currentUser}
          activePaperLabel="A4"
          formatOptions={[{ id: 'A4', label: 'A4 Sheet' }]}
          activeFormatId="A4"
          onSelectFormat={() => {}}
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.printerName) setSelectedPrinterName(billProf.printerName);
          }}
          onTestPrint={handlePrint}
          onPrint={handlePrint}
          printLabel={t('Print A4 (F8)')}
          extraMeta={`${data.targetDate} • ${data.categoryLabel} • ${data.itemRows.length} ${t('items')} • ${t('Qty')}: ${data.totalItemQty}`}
          onClose={onClose}
        />

        <div className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950/90 p-4 flex justify-center items-start">
          <div
            className="bg-white rounded-lg shadow-lg border border-slate-300 overflow-hidden h-full min-h-[600px]"
            style={{ width: '760px', maxWidth: '100%' }}
          >
            <iframe
              title="Sold Items A4 Print Preview"
              srcDoc={previewSrcDoc}
              className="w-full h-full border-0 block bg-white"
              style={{ minHeight: '650px' }}
            />
          </div>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            A4 Portrait (210 × 297 mm) • Clean Column Alignment &amp; Balanced Margins • F8 to Print
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t('Close')}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('Print A4 (F8)')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(soldItemsModal, document.body) : soldItemsModal;
};
