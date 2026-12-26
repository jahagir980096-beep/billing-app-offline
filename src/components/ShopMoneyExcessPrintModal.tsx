import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Minus,
  Plus,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { EmployeeUser, ShopMoneyAccessRecord } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';
import { printHtmlInHiddenIframe } from '../utils/directPrint';
import {
  renderCommonPrintHeaderHtml,
  resolveCommonPrintHeaderData,
} from '../utils/commonPrintHeader';
import {
  isDesktopPrinterBridgeAvailable,
  listInstalledSystemPrinters,
} from '../services/networkPrintTransport';
import type { DesktopSystemPrinter } from '../../electron/types';
import type { BillPrinterProfile } from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { getPrintFontStack, subscribeUnifiedPrintStyle } from '../services/unifiedPrintStyleService';

export type ShopMoneyPaperSize = '58mm' | '76mm' | '80mm' | 'A5' | 'A4';
export type ShopMoneyPrintOrientation = 'portrait' | 'landscape';

export interface ShopMoneyReceiptPrintPayload {
  mode: 'receipt';
  record: ShopMoneyAccessRecord;
  branchId: string;
  branchName: string;
  companyName: string;
}

export interface ShopMoneyRegisterPrintPayload {
  mode: 'register';
  records: ShopMoneyAccessRecord[];
  summary: {
    totalShopMoneyAccess: number;
    pendingAmount: number;
    adjustedAmount: number;
    totalRecords: number;
  };
  branchId: string;
  branchName: string;
  companyName: string;
  filterLabel?: string;
}

export type ShopMoneyPrintPayload =
  | ShopMoneyReceiptPrintPayload
  | ShopMoneyRegisterPrintPayload;

export const SHOP_MONEY_PAPER_SIZES: ShopMoneyPaperSize[] = [
  '58mm',
  '76mm',
  '80mm',
  'A5',
  'A4',
];

type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatQar(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDisplayDate(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '-';
  const [y, m, d] = ymd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[(m - 1) % 12] || ''} ${y}`;
}

export function isThermalPaperSize(size: ShopMoneyPaperSize): boolean {
  return size === '58mm' || size === '76mm' || size === '80mm';
}

export function getShopMoneyPageCss(
  paperSize: ShopMoneyPaperSize,
  orientation: ShopMoneyPrintOrientation
): { pageCss: string; contentWidthCss: string; previewMaxWidthPx: number } {
  switch (paperSize) {
    case '58mm':
      return {
        pageCss: 'size: 58mm auto; margin: 1.5mm;',
        contentWidthCss: '54mm',
        previewMaxWidthPx: 235,
      };
    case '76mm':
      return {
        pageCss: 'size: 76mm auto; margin: 2mm;',
        contentWidthCss: '72mm',
        previewMaxWidthPx: 300,
      };
    case '80mm':
      return {
        pageCss: 'size: 80mm auto; margin: 2mm;',
        contentWidthCss: '75mm',
        previewMaxWidthPx: 325,
      };
    case 'A5':
      return {
        pageCss: `size: A5 ${orientation}; margin: 8mm;`,
        contentWidthCss: orientation === 'landscape' ? '194mm' : '132mm',
        previewMaxWidthPx: orientation === 'landscape' ? 620 : 440,
      };
    case 'A4':
    default:
      return {
        pageCss: `size: A4 ${orientation}; margin: 10mm;`,
        contentWidthCss: orientation === 'landscape' ? '277mm' : '190mm',
        previewMaxWidthPx: orientation === 'landscape' ? 760 : 560,
      };
  }
}

function renderSingleReceiptSheet(
  payload: ShopMoneyReceiptPrintPayload,
  paperSize: ShopMoneyPaperSize,
  dir: 'ltr' | 'rtl',
  t: TranslateFn,
  printedAt: string,
  copyIndex: number,
  totalCopies: number
): string {
  const cur = erpStore.settings.currency || 'QAR';
  const { record, branchId, branchName } = payload;
  const thermal = isThermalPaperSize(paperSize);
  const compact58 = paperSize === '58mm';
  const isAdjusted = record.settlementStatus === 'ADJUSTED';
  const statusLabel = isAdjusted
    ? t('shopMoneyExcess.receiptStatusAdjusted')
    : t('shopMoneyExcess.receiptStatusPending');
  const valueAlign = dir === 'rtl' ? 'left' : 'right';
  const keyAlign = dir === 'rtl' ? 'right' : 'left';
  const copyBadge =
    totalCopies > 1
      ? `<div style="font-size: ${compact58 ? 9.5 : 10.5}px; font-weight: 700; color: #475569; margin-top: 3px;">${escapeHtml(
          t('shopMoneyExcess.printCopyBadge', { current: copyIndex, total: totalCopies })
        )}</div>`
      : '';

  const headerData = resolveCommonPrintHeaderData(branchId || record.branchId, {
    branchTitle: record.branchName || branchName,
  });
  const headerLayout =
    paperSize === '58mm'
      ? 'thermal58'
      : paperSize === '76mm'
      ? 'thermal76'
      : paperSize === '80mm'
      ? 'thermal80'
      : paperSize === 'A5'
      ? 'a5'
      : 'a4';

  const commonHeaderHtml = renderCommonPrintHeaderHtml(headerData, {
    layout: headerLayout,
    documentTitle: t('shopMoneyExcess.receiptTitle'),
    documentSubtitle: t('shopMoneyExcess.receiptSubtitle'),
    rightMetaHtml: copyBadge,
    dir,
  });

  if (thermal) {
    const baseFont = compact58 ? 11.5 : paperSize === '76mm' ? 12.5 : 13;
    const pad = compact58 ? '6px 4px' : '10px 6px';

    return `
      <div dir="${dir}" style="font-family: ${getPrintFontStack()}; color: #000000; width: 100%; box-sizing: border-box; padding: ${pad}; font-size: ${baseFont}px; line-height: 1.4;">
        ${commonHeaderHtml}

        <table style="width: 100%; border-collapse: collapse; font-size: ${Math.max(10, baseFont - 0.5)}px; margin-bottom: 8px;">
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.colInvoiceNo'))}:</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 800; direction: ltr;">${escapeHtml(record.invoiceNumber)}</td>
          </tr>
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.colDate'))}:</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 700; direction: ltr;">${escapeHtml(formatDisplayDate(record.date))}</td>
          </tr>
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.colBranchName'))}:</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 700;">${escapeHtml(headerData.branchTitle)}</td>
          </tr>
        </table>

        <table style="width: 100%; border-collapse: collapse; font-size: ${Math.max(10, baseFont - 0.5)}px; border-top: 1.5px solid #000000; border-bottom: 1.5px solid #000000; margin-bottom: 8px;">
          <thead>
            <tr style="border-bottom: 1px solid #000000;">
              <th style="padding: 4px 2px; text-align: ${keyAlign}; font-weight: 800; text-transform: uppercase;">${escapeHtml(t('Description'))}</th>
              <th style="padding: 4px 2px; text-align: ${valueAlign}; font-weight: 800; text-transform: uppercase;">${escapeHtml(t('Amount'))}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding: 5px 2px; text-align: ${keyAlign}; vertical-align: top;">
                <div style="font-weight: 800;">${escapeHtml(t('shopMoneyExcess.colExcessAmount'))}</div>
                <div style="font-size: ${Math.max(9, baseFont - 2)}px; margin-top: 2px;">${escapeHtml(statusLabel)}${
                  isAdjusted && record.adjustmentDate ? ` (${escapeHtml(formatDisplayDate(record.adjustmentDate))})` : ''
                }</div>
              </td>
              <td style="padding: 5px 2px; text-align: ${valueAlign}; font-weight: 800; direction: ltr; vertical-align: top;">${cur} ${escapeHtml(formatQar(record.amount))}</td>
            </tr>
          </tbody>
        </table>

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px;">
          <tr>
            <td style="padding: 5px 0; text-align: ${keyAlign}; font-size: ${baseFont + 1}px; font-weight: 900; text-transform: uppercase;">${escapeHtml(t('Total Amount'))}</td>
            <td style="padding: 5px 0; text-align: ${valueAlign}; font-size: ${baseFont + 2}px; font-weight: 900; direction: ltr;">${cur} ${escapeHtml(formatQar(record.amount))}</td>
          </tr>
        </table>

        <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; margin-top: 14px; margin-bottom: 8px; font-size: ${Math.max(9, baseFont - 2)}px;">
          <div style="flex: 1; text-align: center; border-top: 1px solid #000000; padding-top: 4px; font-weight: 700;">${escapeHtml(t('Staff Sign'))}</div>
          <div style="flex: 1; text-align: center; border-top: 1px solid #000000; padding-top: 4px; font-weight: 700;">${escapeHtml(t('Manager / Stamp'))}</div>
        </div>

        <div style="text-align: center; font-size: ${Math.max(8.5, baseFont - 2.5)}px; border-top: 1px dashed #000000; padding-top: 5px;">
          ${escapeHtml(t('shopMoneyExcess.receiptPrintedOn', { time: printedAt }))}
        </div>
      </div>
    `;
  }

  // A4 / A5 Unified Sales Invoice Layout (Matches Sales Invoice Maroon Masthead, 2-Col Meta Box, Maroon Table & Right Totals Box)
  const isA5 = paperSize === 'A5';
  return `
    <div dir="${dir}" style="font-family: ${getPrintFontStack()}; color: #0f172a; width: 100%; box-sizing: border-box; padding: ${isA5 ? '16px' : '24px'}; border: 1.5px solid #134E4A; background: #ffffff;">
      ${commonHeaderHtml}

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; font-size: ${isA5 ? 11.5 : 12.5}px;">
        <div style="border: 1px solid #cbd5e1; padding: 10px 12px; background: #ffffff;">
          <div style="font-size: 10px; font-weight: 800; color: #134E4A; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 4px;">${escapeHtml(t('shopMoneyExcess.colBranchName'))}</div>
          <div style="font-weight: 800; color: #0f172a;">${escapeHtml(headerData.branchTitle)}${headerData.branchCode ? ` (${escapeHtml(headerData.branchCode)})` : ''}</div>
          ${headerData.address ? `<div style="font-size: 10.5px; color: #475569; margin-top: 2px;">${escapeHtml(headerData.address)}</div>` : ''}
          ${headerData.phone ? `<div style="font-size: 10.5px; color: #475569; direction: ltr; margin-top: 1px;">Tel: ${escapeHtml(headerData.phone)}</div>` : ''}
        </div>
        <div style="border: 1px solid #cbd5e1; padding: 10px 12px; background: #ffffff;">
          <table style="width: 100%; border-collapse: collapse; font-size: ${isA5 ? 11 : 12}px;">
            <tr>
              <td style="padding: 2px 0; font-weight: 700; color: #475569;">${escapeHtml(t('shopMoneyExcess.colInvoiceNo'))}:</td>
              <td style="padding: 2px 0; font-weight: 900; text-align: ${valueAlign}; direction: ltr;">${escapeHtml(record.invoiceNumber)}</td>
            </tr>
            <tr>
              <td style="padding: 2px 0; font-weight: 700; color: #475569;">${escapeHtml(t('shopMoneyExcess.colDate'))}:</td>
              <td style="padding: 2px 0; font-weight: 700; text-align: ${valueAlign}; direction: ltr;">${escapeHtml(formatDisplayDate(record.date))}</td>
            </tr>
            <tr>
              <td style="padding: 2px 0; font-weight: 700; color: #475569;">${escapeHtml(t('Status'))}:</td>
              <td style="padding: 2px 0; font-weight: 800; text-align: ${valueAlign}; color: ${isAdjusted ? '#065f46' : '#134E4A'};">${escapeHtml(statusLabel)}</td>
            </tr>
          </table>
        </div>
      </div>

      <table style="width: 100%; border-collapse: collapse; font-size: ${isA5 ? 11.5 : 12.5}px; margin-bottom: 16px;">
        <thead>
          <tr style="background: #134E4A; color: #ffffff;">
            <th style="padding: 8px 10px; border: 1px solid #134E4A; text-align: center; width: 42px; font-weight: 800;">SL</th>
            <th style="padding: 8px 10px; border: 1px solid #134E4A; text-align: ${keyAlign}; font-weight: 800;">${escapeHtml(t('Description'))}</th>
            <th style="padding: 8px 10px; border: 1px solid #134E4A; text-align: ${keyAlign}; font-weight: 800;">${escapeHtml(t('shopMoneyExcess.colInvoiceNo'))}</th>
            <th style="padding: 8px 10px; border: 1px solid #134E4A; text-align: ${keyAlign}; font-weight: 800;">${escapeHtml(t('Status'))}</th>
            <th style="padding: 8px 10px; border: 1px solid #134E4A; text-align: ${valueAlign}; font-weight: 800; width: 140px;">${escapeHtml(t('Amount'))} (${cur})</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="padding: 9px 10px; border: 1px solid #cbd5e1; text-align: center; font-weight: 700;">1</td>
            <td style="padding: 9px 10px; border: 1px solid #cbd5e1; text-align: ${keyAlign}; font-weight: 800;">
              ${escapeHtml(t('shopMoneyExcess.colExcessAmount'))}
              ${
                isAdjusted && record.adjustmentDate
                  ? `<div style="font-size: 10.5px; font-weight: 600; color: #475569; margin-top: 2px;">${escapeHtml(t('shopMoneyExcess.receiptAdjustedDate'))}: ${escapeHtml(formatDisplayDate(record.adjustmentDate))}</div>`
                  : ''
              }
            </td>
            <td style="padding: 9px 10px; border: 1px solid #cbd5e1; text-align: ${keyAlign}; font-weight: 700; direction: ltr;">${escapeHtml(record.invoiceNumber)}</td>
            <td style="padding: 9px 10px; border: 1px solid #cbd5e1; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(statusLabel)}</td>
            <td style="padding: 9px 10px; border: 1px solid #cbd5e1; text-align: ${valueAlign}; font-weight: 900; direction: ltr;">${escapeHtml(formatQar(record.amount))}</td>
          </tr>
        </tbody>
      </table>

      <div style="display: flex; justify-content: flex-end; margin-bottom: 24px;">
        <table style="width: ${isA5 ? '230px' : '270px'}; border-collapse: collapse; font-size: ${isA5 ? 12 : 13}px;">
          <tr>
            <td style="padding: 6px 10px; border: 1px solid #cbd5e1; font-weight: 700; color: #475569;">${escapeHtml(t('Subtotal'))}</td>
            <td style="padding: 6px 10px; border: 1px solid #cbd5e1; text-align: ${valueAlign}; font-weight: 800; direction: ltr;">${cur} ${escapeHtml(formatQar(record.amount))}</td>
          </tr>
          <tr style="background: #134E4A; color: #ffffff;">
            <td style="padding: 8px 10px; border: 1px solid #134E4A; font-weight: 900; text-transform: uppercase;">${escapeHtml(t('Total Amount'))}</td>
            <td style="padding: 8px 10px; border: 1px solid #134E4A; text-align: ${valueAlign}; font-weight: 900; font-size: ${isA5 ? 14 : 16}px; direction: ltr;">${cur} ${escapeHtml(formatQar(record.amount))}</td>
          </tr>
        </table>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 28px; margin-bottom: 16px; padding-top: 14px; font-size: 11px; color: #334155;">
        <div style="flex: 1; text-align: center; border-top: 1px solid #64748b; padding-top: 6px; font-weight: 700;">${escapeHtml(t('Prepared / Staff Signature'))}</div>
        <div style="flex: 1; text-align: center; border-top: 1px solid #64748b; padding-top: 6px; font-weight: 700;">${escapeHtml(t('Authorized Sign & Shop Stamp'))}</div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 8px;">
        <span>${escapeHtml(t('shopMoneyExcess.separateRegisterTitle'))}</span>
        <span>${escapeHtml(t('shopMoneyExcess.receiptPrintedOn', { time: printedAt }))}</span>
      </div>
    </div>
  `;
}

function renderRegisterStatementSheet(
  payload: ShopMoneyRegisterPrintPayload,
  paperSize: ShopMoneyPaperSize,
  dir: 'ltr' | 'rtl',
  t: TranslateFn,
  printedAt: string,
  copyIndex: number,
  totalCopies: number
): string {
  const cur = erpStore.settings.currency || 'QAR';
  const { records, summary, branchId, branchName, filterLabel } = payload;
  const thermal = isThermalPaperSize(paperSize);
  const compact58 = paperSize === '58mm';
  const valueAlign = dir === 'rtl' ? 'left' : 'right';
  const keyAlign = dir === 'rtl' ? 'right' : 'left';
  const copyBadge =
    totalCopies > 1
      ? `<div style="font-size: 10px; font-weight: 700; color: #475569; margin-top: 2px;">${escapeHtml(
          t('shopMoneyExcess.printCopyBadge', { current: copyIndex, total: totalCopies })
        )}</div>`
      : '';

  const headerData = resolveCommonPrintHeaderData(branchId, {
    branchTitle: branchName,
  });
  const headerLayout =
    paperSize === '58mm'
      ? 'thermal58'
      : paperSize === '76mm'
      ? 'thermal76'
      : paperSize === '80mm'
      ? 'thermal80'
      : paperSize === 'A5'
      ? 'a5'
      : 'a4';

  const commonHeaderHtml = renderCommonPrintHeaderHtml(headerData, {
    layout: headerLayout,
    documentTitle: t('shopMoneyExcess.printRegisterTitle'),
    documentSubtitle: filterLabel || t('shopMoneyExcess.separateRegisterTitle'),
    rightMetaHtml: copyBadge,
    dir,
  });

  if (thermal) {
    const baseFont = compact58 ? 10 : 11.5;
    const rowsHtml = records
      .map((rec) => {
        const badge =
          rec.settlementStatus === 'ADJUSTED'
            ? t('shopMoneyExcess.adjustedBadge')
            : t('shopMoneyExcess.pendingBadge');
        return `
          <div style="border-bottom: 1px dotted #94a3b8; padding: 5px 0;">
            <div style="display: flex; justify-content: space-between; font-weight: 800;">
              <span style="font-family: ${getPrintFontStack()}; direction: ltr;">${escapeHtml(rec.invoiceNumber)}</span>
              <span style="direction: ltr;">${cur} ${escapeHtml(formatQar(rec.amount))}</span>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: ${Math.max(8.5, baseFont - 1.5)}px; color: #334155;">
              <span style="direction: ltr;">${escapeHtml(formatDisplayDate(rec.date))}</span>
              <span>${escapeHtml(badge)}</span>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div dir="${dir}" style="font-family: ${getPrintFontStack()}; color: #000000; width: 100%; box-sizing: border-box; padding: 6px; font-size: ${baseFont}px; line-height: 1.4;">
        ${commonHeaderHtml}

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px; border-bottom: 1.5px dashed #000000;">
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.totalExcessTitle'))}</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 900; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.totalShopMoneyAccess))}</td>
          </tr>
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.pendingExcessTitle'))}</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 800; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.pendingAmount))}</td>
          </tr>
          <tr>
            <td style="padding: 3px 0; text-align: ${keyAlign}; font-weight: 700;">${escapeHtml(t('shopMoneyExcess.adjustedAmountTitle'))}</td>
            <td style="padding: 3px 0; text-align: ${valueAlign}; font-weight: 800; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.adjustedAmount))}</td>
          </tr>
        </table>

        <div>${rowsHtml}</div>

        <div style="text-align: center; font-size: ${Math.max(8.5, baseFont - 2)}px; border-top: 1px dashed #000000; margin-top: 10px; padding-top: 6px;">
          ${escapeHtml(t('shopMoneyExcess.receiptPrintedOn', { time: printedAt }))}
        </div>
      </div>
    `;
  }

  // A4 / A5 Branch Register Statement Table
  const isA5 = paperSize === 'A5';
  const rowsHtml = records
    .map((rec, idx) => {
      const isAdjusted = rec.settlementStatus === 'ADJUSTED';
      const badge = isAdjusted
        ? t('shopMoneyExcess.adjustedBadge')
        : t('shopMoneyExcess.pendingBadge');
      return `
        <tr style="background: ${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
          <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-family: ${getPrintFontStack()}; font-weight: 700; direction: ltr;">${escapeHtml(rec.invoiceNumber)}</td>
          <td style="padding: 6px 8px; border: 1px solid #cbd5e1; direction: ltr;">${escapeHtml(formatDisplayDate(rec.date))}</td>
          <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 600;">${escapeHtml(rec.branchName)}</td>
          <td style="padding: 6px 8px; border: 1px solid #cbd5e1; text-align: ${valueAlign}; font-weight: 800; direction: ltr;">${escapeHtml(formatQar(rec.amount))}</td>
          <td style="padding: 6px 8px; border: 1px solid #cbd5e1; font-weight: 700; color: ${isAdjusted ? '#065f46' : '#92400e'};">${escapeHtml(badge)}${isAdjusted && rec.adjustmentDate ? ` (${escapeHtml(formatDisplayDate(rec.adjustmentDate))})` : ''}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div dir="${dir}" style="font-family: ${getPrintFontStack()}; color: #0f172a; width: 100%; box-sizing: border-box; padding: ${isA5 ? '14px' : '20px'}; background: #ffffff;">
      ${commonHeaderHtml}

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 14px;">
        <tr>
          <td style="width: 33.3%; padding: 8px 10px; border: 1px solid #99f6e4; background: #f0fdfa;">
            <div style="font-size: 10px; font-weight: 700; color: #0f766e;">${escapeHtml(t('shopMoneyExcess.totalExcessTitle'))}</div>
            <div style="font-size: ${isA5 ? 15 : 18}px; font-weight: 900; margin-top: 2px; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.totalShopMoneyAccess))}</div>
          </td>
          <td style="width: 33.3%; padding: 8px 10px; border: 1px solid #fde68a; background: #fffbeb;">
            <div style="font-size: 10px; font-weight: 700; color: #92400e;">${escapeHtml(t('shopMoneyExcess.pendingExcessTitle'))}</div>
            <div style="font-size: ${isA5 ? 15 : 18}px; font-weight: 900; margin-top: 2px; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.pendingAmount))}</div>
          </td>
          <td style="width: 33.3%; padding: 8px 10px; border: 1px solid #a7f3d0; background: #ecfdf5;">
            <div style="font-size: 10px; font-weight: 700; color: #065f46;">${escapeHtml(t('shopMoneyExcess.adjustedAmountTitle'))}</div>
            <div style="font-size: ${isA5 ? 15 : 18}px; font-weight: 900; margin-top: 2px; direction: ltr;">${cur} ${escapeHtml(formatQar(summary.adjustedAmount))}</div>
          </td>
        </tr>
      </table>

      <table style="width: 100%; border-collapse: collapse; font-size: ${isA5 ? 10.5 : 12}px;">
        <thead>
          <tr style="background: #0f766e; color: #ffffff;">
            <th style="padding: 7px 8px; border: 1px solid #0f766e; text-align: ${keyAlign};">${escapeHtml(t('shopMoneyExcess.colInvoiceNo'))}</th>
            <th style="padding: 7px 8px; border: 1px solid #0f766e; text-align: ${keyAlign};">${escapeHtml(t('shopMoneyExcess.colDate'))}</th>
            <th style="padding: 7px 8px; border: 1px solid #0f766e; text-align: ${keyAlign};">${escapeHtml(t('shopMoneyExcess.colBranchName'))}</th>
            <th style="padding: 7px 8px; border: 1px solid #0f766e; text-align: ${valueAlign};">${escapeHtml(t('shopMoneyExcess.colExcessAmount'))}</th>
            <th style="padding: 7px 8px; border: 1px solid #0f766e; text-align: ${keyAlign};">${escapeHtml(t('shopMoneyExcess.colStatus'))}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>

      <div style="display: flex; justify-content: space-between; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; margin-top: 14px; padding-top: 7px;">
        <span>${escapeHtml(t('shopMoneyExcess.printRecordsCount', { count: records.length }))}</span>
        <span>${escapeHtml(t('shopMoneyExcess.receiptPrintedOn', { time: printedAt }))}</span>
      </div>
    </div>
  `;
}

export function buildShopMoneyPrintDocument(
  payload: ShopMoneyPrintPayload,
  options: {
    paperSize: ShopMoneyPaperSize;
    orientation: ShopMoneyPrintOrientation;
    copies: number;
    duplicateForBrowserCopies: boolean;
    dir: 'ltr' | 'rtl';
    t: TranslateFn;
    printedAt?: string;
  }
): {
  bodyHtml: string;
  pageCss: string;
  extraCss: string;
  title: string;
} {
  const safeCopies = Math.max(1, Math.min(10, Math.floor(Number(options.copies) || 1)));
  const printedAt = options.printedAt || new Date().toLocaleString('en-GB', { hour12: true });
  const { pageCss, contentWidthCss } = getShopMoneyPageCss(options.paperSize, options.orientation);
  const thermal = isThermalPaperSize(options.paperSize);

  const sheetCount = options.duplicateForBrowserCopies ? safeCopies : 1;
  const sheets: string[] = [];

  for (let i = 1; i <= sheetCount; i += 1) {
    const inner =
      payload.mode === 'receipt'
        ? renderSingleReceiptSheet(
            payload,
            options.paperSize,
            options.dir,
            options.t,
            printedAt,
            i,
            options.duplicateForBrowserCopies ? safeCopies : 1
          )
        : renderRegisterStatementSheet(
            payload,
            options.paperSize,
            options.dir,
            options.t,
            printedAt,
            i,
            options.duplicateForBrowserCopies ? safeCopies : 1
          );
    const breakClass = i < sheetCount ? 'sma-print-sheet sma-copy-break' : 'sma-print-sheet';
    sheets.push(`<div class="${breakClass}">${inner}</div>`);
  }

  const extraCss = `
    .sma-print-sheet {
      width: ${thermal ? contentWidthCss : '100%'};
      max-width: ${contentWidthCss};
      margin: 0 auto;
      box-sizing: border-box;
    }
    .sma-copy-break {
      page-break-after: always;
      break-after: page;
    }
  `;

  const title =
    payload.mode === 'receipt'
      ? `${options.t('shopMoneyExcess.receiptTitle')} - ${payload.record.invoiceNumber}`
      : `${options.t('shopMoneyExcess.printRegisterTitle')} - ${payload.branchName}`;

  return {
    bodyHtml: sheets.join('\n'),
    pageCss,
    extraCss,
    title,
  };
}

interface ShopMoneyExcessPrintModalProps {
  payload: ShopMoneyPrintPayload;
  currentUser?: EmployeeUser | null;
  onClose: () => void;
}

interface PrinterOption {
  id: string;
  label: string;
  printerName?: string;
  isDirectCapable: boolean;
  suggestedPaper?: ShopMoneyPaperSize;
}

export const ShopMoneyExcessPrintModal: React.FC<ShopMoneyExcessPrintModalProps> = ({
  payload,
  currentUser,
  onClose,
}) => {
  const { dir, t } = useLanguage();
  const isDesktopBridge = isDesktopPrinterBridgeAvailable();

  const branchPrinterCfg = useMemo(
    () => erpStore.getResolvedPrinterConfig(payload.branchId),
    [payload.branchId]
  );

  const defaultPaper: ShopMoneyPaperSize = useMemo(() => {
    if (payload.mode === 'register') return 'A4';
    if (branchPrinterCfg.thermalEnabled) {
      if (branchPrinterCfg.thermalWidthMm === 58) return '58mm';
      if (branchPrinterCfg.thermalWidthMm === 76) return '76mm';
      return '80mm';
    }
    return '80mm';
  }, [payload.mode, branchPrinterCfg.thermalEnabled, branchPrinterCfg.thermalWidthMm]);

  const [paperSize, setPaperSize] = useState<ShopMoneyPaperSize>(defaultPaper);
  const [orientation, setOrientation] = useState<ShopMoneyPrintOrientation>('portrait');
  const [copies, setCopies] = useState<number>(1);
  const [systemPrinters, setSystemPrinters] = useState<DesktopSystemPrinter[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState<boolean>(false);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>('SYSTEM_DIALOG');
  const [printStatus, setPrintStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showMobileSettings, setShowMobileSettings] = useState<boolean>(false);

  const refreshSystemPrinters = useCallback(async () => {
    if (!isDesktopBridge) return;
    setLoadingPrinters(true);
    try {
      const res = await listInstalledSystemPrinters();
      if (res.ok && res.printers.length > 0) {
        setSystemPrinters(res.printers);
      } else {
        setSystemPrinters([]);
      }
    } finally {
      setLoadingPrinters(false);
    }
  }, [isDesktopBridge]);

  useEffect(() => {
    void refreshSystemPrinters();
  }, [refreshSystemPrinters]);

  // Build available printer options (System Dialog + Branch Configured Printer + Electron Windows OS Printers)
  const printerOptions = useMemo<PrinterOption[]>(() => {
    const list: PrinterOption[] = [
      {
        id: 'SYSTEM_DIALOG',
        label: t('shopMoneyExcess.printerSystemDialog'),
        isDirectCapable: false,
      },
    ];

    const seenNames = new Set<string>();
    const cfgName = (branchPrinterCfg.printerName || '').trim();
    if (cfgName) {
      seenNames.add(cfgName.toLowerCase());
      const thermalHint: ShopMoneyPaperSize =
        branchPrinterCfg.thermalWidthMm === 58
          ? '58mm'
          : branchPrinterCfg.thermalWidthMm === 76
          ? '76mm'
          : '80mm';
      const installedMatch = systemPrinters.some(
        (p) => p.name.trim().toLowerCase() === cfgName.toLowerCase()
      );
      list.push({
        id: `BRANCH_CFG::${cfgName}`,
        label: `${cfgName} (${t('shopMoneyExcess.printerBranchDefault')})`,
        printerName: cfgName,
        isDirectCapable: isDesktopBridge && installedMatch,
        suggestedPaper: payload.mode === 'receipt' ? thermalHint : undefined,
      });
    }

    for (const sp of systemPrinters) {
      const clean = (sp.name || '').trim();
      if (!clean || seenNames.has(clean.toLowerCase())) continue;
      seenNames.add(clean.toLowerCase());
      list.push({
        id: `OS::${clean}`,
        label: sp.isDefault
          ? `${clean} (${t('shopMoneyExcess.printerOsDefault')})`
          : clean,
        printerName: clean,
        isDirectCapable: isDesktopBridge,
      });
    }

    return list;
  }, [branchPrinterCfg.printerName, branchPrinterCfg.thermalWidthMm, isDesktopBridge, payload.mode, systemPrinters, t]);

  const selectedPrinter = useMemo(
    () => printerOptions.find((o) => o.id === selectedPrinterId) || printerOptions[0],
    [printerOptions, selectedPrinterId]
  );

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const [styleTick, setStyleTick] = useState(0);
  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setStyleTick((v) => v + 1));
  }, []);

  const previewDoc = useMemo(() => {
    void styleTick;
    return buildShopMoneyPrintDocument(payload, {
      paperSize,
      orientation,
      copies: 1,
      duplicateForBrowserCopies: false,
      dir,
      t,
    });
  }, [payload, paperSize, orientation, dir, t, styleTick]);

  const { previewMaxWidthPx } = useMemo(
    () => getShopMoneyPageCss(paperSize, orientation),
    [paperSize, orientation]
  );

  const executePrint = (forceSystemDialog: boolean) => {
    setPrintStatus(null);
    const useSilent = !forceSystemDialog && Boolean(selectedPrinter?.isDirectCapable && selectedPrinter?.printerName);
    const doc = buildShopMoneyPrintDocument(payload, {
      paperSize,
      orientation,
      copies,
      duplicateForBrowserCopies: !useSilent,
      dir,
      t,
    });

    printHtmlInHiddenIframe(doc.bodyHtml, {
      title: doc.title,
      pageCss: doc.pageCss,
      extraCss: doc.extraCss,
      dir,
      excludeGlobalStyles: true,
      printerName: selectedPrinter?.printerName,
      silent: useSilent,
      strictSilentPrinter: useSilent,
      copies,
      onSilentPrintError: (err) => {
        setPrintStatus({
          type: 'error',
          message:
            err?.error ||
            t('shopMoneyExcess.printSilentFailed', {
              printer: selectedPrinter?.printerName || '',
            }),
        });
      },
    });

    if (useSilent) {
      setPrintStatus({
        type: 'success',
        message: t('shopMoneyExcess.printSentSuccess', {
          printer: selectedPrinter?.printerName || '',
        }),
      });
    }
  };

  const paperOptions: { id: ShopMoneyPaperSize; label: string; desc: string }[] = [
    { id: '58mm', label: '58 mm', desc: t('shopMoneyExcess.paperThermal58') },
    { id: '76mm', label: '76 mm', desc: t('shopMoneyExcess.paperThermal76') },
    { id: '80mm', label: '80 mm', desc: t('shopMoneyExcess.paperThermal80') },
    { id: 'A5', label: 'A5', desc: t('shopMoneyExcess.paperA5') },
    { id: 'A4', label: 'A4', desc: t('shopMoneyExcess.paperA4') },
  ];

  const showOrientation = paperSize === 'A4' || paperSize === 'A5';

  const modalContent = (
    <div
      dir={dir}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-money-print-modal-title"
    >
      <div className="w-full max-w-5xl h-[100dvh] sm:h-[95vh] max-h-[100dvh] sm:max-h-[95vh] rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl flex flex-col overflow-hidden">
        <UnifiedPrintModalChrome
          documentTitle={
            payload.mode === 'receipt'
              ? `${t('shopMoneyExcess.printModalTitle')} · ${payload.record.invoiceNumber}`
              : t('shopMoneyExcess.printRegisterTitle')
          }
          branchTitle={payload.branchName}
          branchId={payload.branchId}
          currentUser={currentUser}
          activePaperLabel={paperSize}
          formatOptions={[
            { id: 'A4', label: 'A4 Sheet' },
            { id: 'A5', label: 'A5 / Half-A4' },
            { id: '76mm', label: '76mm TM-U220' },
            { id: '80mm', label: '80mm POS' },
            { id: '58mm', label: '58mm (57.5mm)' },
          ]}
          activeFormatId={paperSize}
          onSelectFormat={(id) => setPaperSize(id as ShopMoneyPaperSize)}
          activeRollWidthMm={paperSize === '58mm' ? 58 : paperSize === '80mm' ? 80 : 76}
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.paperSize === 'A4') setPaperSize('A4');
            else if (billProf.paperSize === 'HALF_A4') setPaperSize('A5');
            else if (billProf.paperSize === '58mm' || billProf.paperSize === '76mm' || billProf.paperSize === '80mm') {
              setPaperSize(billProf.paperSize);
            }
            if (billProf.printerName) {
              const matched = printerOptions.find(
                (o) => o.printerName?.toLowerCase() === billProf.printerName.toLowerCase()
              );
              if (matched) setSelectedPrinterId(matched.id);
            }
          }}
          onTestPrint={() => executePrint(true)}
          onPrint={() => executePrint(!selectedPrinter?.isDirectCapable)}
          printLabel={
            selectedPrinter?.isDirectCapable
              ? t('shopMoneyExcess.printDirectBtn')
              : t('Print')
          }
          onClose={onClose}
        />

        {/* Mobile Compact Paper Size Bar (< lg) */}
        <div className="lg:hidden shrink-0 px-3 py-2 bg-pink-50/60 dark:bg-slate-900 border-b border-pink-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {paperOptions.map((opt) => {
              const active = paperSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaperSize(opt.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-xl border text-[11px] font-extrabold transition ${
                    active
                      ? 'border-pink-600 bg-pink-600 text-white shadow-xs'
                      : 'border-pink-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                  dir="ltr"
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setShowMobileSettings((v) => !v)}
              className="inline-flex items-center gap-1.5 font-bold text-pink-700 dark:text-pink-300"
            >
              <span>
                {showMobileSettings ? '▲' : '▼'} {t('shopMoneyExcess.printSelectPrinter')} ·{' '}
                {t('shopMoneyExcess.printCopies')}: {copies}
                {showOrientation ? ` · ${orientation === 'portrait' ? t('shopMoneyExcess.printPortrait') : t('shopMoneyExcess.printLandscape')}` : ''}
              </span>
            </button>
            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 truncate max-w-[40%]">
              {selectedPrinter?.label || 'System Print'}
            </span>
          </div>
        </div>

        {/* Body: Mobile preview-first + collapsible settings, Desktop 12-col split view preserved */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* Left Settings Column (Desktop always visible; Mobile collapsible) */}
          <div
            className={`${
              showMobileSettings ? 'block' : 'hidden'
            } lg:block lg:col-span-5 lg:order-1 order-2 shrink-0 max-h-[48vh] lg:max-h-none border-t lg:border-t-0 lg:border-e border-slate-200 dark:border-slate-800 p-3.5 sm:p-5 space-y-4 overflow-y-auto bg-white dark:bg-slate-900`}
          >
            {/* 1. Printer Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sma-printer-select"
                  className="text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  {t('shopMoneyExcess.printSelectPrinter')}
                </label>
                {isDesktopBridge && (
                  <button
                    type="button"
                    onClick={() => void refreshSystemPrinters()}
                    disabled={loadingPrinters}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-pink-700 dark:text-pink-400 hover:underline disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingPrinters ? 'animate-spin' : ''}`} />
                    {t('shopMoneyExcess.printRefreshPrinters')}
                  </button>
                )}
              </div>

              <select
                id="sma-printer-select"
                value={selectedPrinterId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedPrinterId(nextId);
                  setPrintStatus(null);
                  const opt = printerOptions.find((o) => o.id === nextId);
                  if (opt?.suggestedPaper) {
                    setPaperSize(opt.suggestedPaper);
                  }
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-pink-500/40"
              >
                {printerOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedPrinter?.isDirectCapable
                  ? t('shopMoneyExcess.printDirectReadyHint')
                  : t('shopMoneyExcess.printDialogHint')}
              </p>
            </div>

            {/* 2. Paper Size Selector (Desktop only — mobile already shows compact pills above preview) */}
            <div className="hidden lg:block space-y-1.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('shopMoneyExcess.printPaperSize')}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-3 gap-2">
                {paperOptions.map((opt) => {
                  const active = paperSize === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaperSize(opt.id)}
                      className={`px-2.5 py-2 rounded-xl border text-start transition-colors ${
                        active
                          ? 'border-pink-600 bg-pink-600 text-white shadow-xs'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 hover:border-pink-400'
                      }`}
                    >
                      <div className="text-xs font-extrabold" dir="ltr">
                        {opt.label}
                      </div>
                      <div
                        className={`text-[10px] truncate mt-0.5 ${
                          active ? 'text-pink-50' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Orientation (for A4 & A5) */}
            {showOrientation && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('shopMoneyExcess.printOrientation')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['portrait', 'landscape'] as ShopMoneyPrintOrientation[]).map((ori) => (
                    <button
                      key={ori}
                      type="button"
                      onClick={() => setOrientation(ori)}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        orientation === ori
                          ? 'border-pink-600 bg-pink-50 dark:bg-pink-950/60 text-pink-800 dark:text-pink-200'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-pink-400'
                      }`}
                    >
                      {ori === 'portrait'
                        ? t('shopMoneyExcess.printPortrait')
                        : t('shopMoneyExcess.printLandscape')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Copies Selector (1 - 10) */}
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('shopMoneyExcess.printCopies')}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  disabled={copies <= 1}
                  aria-label="Decrease copies"
                  className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center text-sm font-black text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                  {copies}
                </span>
                <button
                  type="button"
                  onClick={() => setCopies((c) => Math.min(10, c + 1))}
                  disabled={copies >= 10}
                  aria-label="Increase copies"
                  className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Inline Print Feedback (Desktop) */}
            {printStatus && (
              <div
                className={`hidden lg:flex items-start gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold ${
                  printStatus.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {printStatus.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{printStatus.message}</span>
              </div>
            )}

            {/* Action Buttons (Desktop — Mobile uses sticky bottom footer below) */}
            <div className="hidden lg:block space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {selectedPrinter?.isDirectCapable ? (
                <>
                  <button
                    type="button"
                    onClick={() => executePrint(false)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                  >
                    <Printer className="w-4 h-4" />
                    <span>{t('shopMoneyExcess.printDirectBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => executePrint(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors"
                  >
                    <FileText className="w-4 h-4" />
                    <span>{t('shopMoneyExcess.printSystemDialogBtn')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => executePrint(true)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 text-white text-xs sm:text-sm font-extrabold shadow-xs transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>{t('shopMoneyExcess.printSystemDialogBtn')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition-colors"
              >
                {t('shopMoneyExcess.printCloseBtn')}
              </button>
            </div>
          </div>

          {/* Right Live Preview Column (First & full-height on mobile!) */}
          <div className="order-1 lg:order-2 flex-1 lg:col-span-7 bg-slate-100 dark:bg-slate-950/90 p-3 sm:p-5 flex flex-col min-h-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 mb-2 sm:mb-3 shrink-0">
              <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                {t('shopMoneyExcess.printLivePreview')}
              </span>
              <span className="text-[10.5px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-pink-200 dark:border-slate-700 text-pink-700 dark:text-pink-300" dir="ltr">
                {paperSize}
                {showOrientation ? ` · ${orientation}` : ''}
                {copies > 1 ? ` · ×${copies}` : ''}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-200/70 dark:bg-slate-900/70 p-2.5 sm:p-4 flex justify-center items-start">
              <div
                data-erp-print-surface="true"
                className={`${isThermalPaperSize(paperSize) ? 'erp-common-print-thermal' : 'erp-common-print-doc'} bg-white text-slate-900 shadow-lg rounded-md overflow-hidden transition-all`}
                style={{ width: '100%', maxWidth: `${previewMaxWidthPx}px` }}
                // Preview HTML is generated solely by buildShopMoneyPrintDocument with strict HTML escaping
                dangerouslySetInnerHTML={{ __html: previewDoc.bodyHtml }}
              />
            </div>
          </div>
        </div>

        {/* Sticky Mobile Bottom Action Bar (< lg) */}
        <div
          className="lg:hidden shrink-0 px-3 py-2.5 bg-white dark:bg-slate-900 border-t border-pink-100 dark:border-slate-800 space-y-2"
          style={{ paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))' }}
        >
          {printStatus && (
            <div
              className={`flex items-start gap-2 px-3 py-2 rounded-xl border text-[11px] font-semibold ${
                printStatus.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {printStatus.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span>{printStatus.message}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold shrink-0"
            >
              {t('shopMoneyExcess.printCloseBtn')}
            </button>
            <button
              type="button"
              onClick={() => executePrint(!selectedPrinter?.isDirectCapable)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-700 active:scale-[0.99] text-white text-sm font-extrabold shadow-sm transition"
            >
              <Printer className="w-4 h-4" />
              <span>{t('Print')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
