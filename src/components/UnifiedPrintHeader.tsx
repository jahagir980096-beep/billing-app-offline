import React from 'react';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { resolveCommonPrintHeaderData } from '../utils/commonPrintHeader';
import { getPrintFontStack, UNIFIED_PRINT_THEME } from '../services/unifiedPrintStyleService';
import { erpStore } from '../services/erpStore';
import { getCountryRulesForCurrency } from '../utils/phoneCountryCode';

export interface UnifiedPrintHeaderProps {
  /** Module-specific document title (e.g., "Advanced Stock Master", "Cash Book & Expenses", "Sales Report") */
  documentTitle: string;
  /** Optional subtitle or date range line */
  subtitle?: string;
  /** Optional document/receipt/invoice number displayed prominently */
  documentNumber?: string;
  /** Active branch ID or 'ALL' to resolve exact branch branding */
  branchId?: string;
  /** Optional right-side summary lines (module-specific KPIs like Total Qty / Value) */
  rightMeta?: React.ReactNode;
  /** Layout variant: 'a4' (Maroon Bilingual Masthead) or 'thermal' (Centered Bilingual Thermal Masthead) */
  layout?: 'a4' | 'thermal';
  /** When true, only renders in @media print (hidden on screen) */
  printOnly?: boolean;
  /** Optional extra CSS classes */
  className?: string;
}

/**
 * MY ERP SHOP — Unified Common Invoice & Document Print Header (Single Source of Truth)
 *
 * Uses resolveCommonPrintHeaderData() + UNIFIED_PRINT_THEME + active global print font so every printable module
 * (Sales, Purchase, Returns, Cash Closing, ATM Closing, Shop Access, Payment Vouchers,
 * Repair Handover/Job Sheet, Recharge, Driver Collection, Reports, Stock Master,
 * Cash Book, Party Statements & Dues) displays the exact same bilingual branding,
 * font, spacing, and borders.
 */
export const UnifiedPrintHeader: React.FC<UnifiedPrintHeaderProps> = ({
  documentTitle,
  subtitle,
  documentNumber,
  branchId,
  rightMeta,
  layout = 'a4',
  printOnly = false,
  className = '',
}) => {
  const header = resolveCommonPrintHeaderData(branchId);
  const countryRules = getCountryRulesForCurrency(erpStore.settings?.currency);
  const vatNumber = String(erpStore.settings?.vatNumber || '').trim();
  const printedDate = getQatarTodayYmd();
  const unifiedFont = getPrintFontStack();
  const arabicFont = `'Noto Sans Arabic', ${unifiedFont}`;
  const metaParts = [
    header.showBranchSubtitle
      ? `${header.branchTitle}${header.branchCode ? ` (${header.branchCode})` : ''}`
      : branchId === 'ALL'
      ? 'All Branches'
      : '',
    header.address,
    header.phone ? `Tel: ${header.phone}` : '',
    header.crNumber ? `${countryRules.registrationShortLabel}: ${header.crNumber}` : '',
    vatNumber ? `${countryRules.taxShortLabel}: ${vatNumber}` : '',
  ].filter(Boolean);

  if (layout === 'thermal') {
    return (
      <div
        data-erp-unified-print-header="true"
        data-erp-common-invoice-header="true"
        style={{ fontFamily: unifiedFont }}
        className={`${printOnly ? 'hidden print:block' : 'block'} text-center border-b-[1.5px] border-black pb-2 mb-2 text-black break-words ${className}`}
      >
        {header.logoUrl && (
          <img
            src={header.logoUrl}
            alt={header.shopNameEn}
            className="max-h-10 max-w-[40mm] object-contain mx-auto mb-1 bg-white"
          />
        )}
        <div className="text-[13px] font-extrabold uppercase tracking-wide text-black leading-tight">
          {header.shopNameEn}
        </div>
        {header.shopNameAr && (
          <div
            className="text-[12.5px] font-bold leading-snug text-black"
            style={{ fontFamily: arabicFont }}
            dir="rtl"
          >
            {header.shopNameAr}
          </div>
        )}
        {header.showBranchSubtitle && (
          <div className="text-[10px] font-bold text-black mt-0.5">
            {header.branchTitle}
            {header.branchCode ? ` (${header.branchCode})` : ''}
          </div>
        )}
        {header.address && <div className="text-[9.5px] text-black mt-0.5">{header.address}</div>}
        {header.addressAr && (
          <div
            className="text-[9.5px] text-black leading-snug"
            style={{ fontFamily: arabicFont }}
            dir="rtl"
          >
            {header.addressAr}
          </div>
        )}
        {header.phone && (
          <div className="text-[9.5px] text-black tabular-nums" dir="ltr">
            Mob No: {header.phone}
          </div>
        )}
        {header.crNumber && (
          <div className="text-[9px] text-black tabular-nums" dir="ltr">
            {countryRules.registrationShortLabel}: {header.crNumber}
          </div>
        )}
        {vatNumber && (
          <div className="text-[9px] text-black tabular-nums" dir="ltr">
            {countryRules.taxShortLabel}: {vatNumber}
          </div>
        )}
        <div className="mt-1.5 pt-1.5 border-t border-dashed border-black">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-black">
            {documentTitle}
          </div>
          {documentNumber && (
            <div className="text-[10px] font-bold text-black tabular-nums">{documentNumber}</div>
          )}
          {subtitle && <div className="text-[9px] text-black mt-0.5">{subtitle}</div>}
          {rightMeta}
        </div>
      </div>
    );
  }

  return (
    <div
      data-erp-unified-print-header="true"
      data-erp-common-invoice-header="true"
      style={{
        borderBottomColor: UNIFIED_PRINT_THEME.accentColor,
        fontFamily: unifiedFont,
      }}
      className={`${printOnly ? 'hidden print:flex' : 'flex'} items-center justify-between gap-4 border-b-2 pb-2.5 mb-3 text-slate-900 ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {header.logoUrl ? (
          <img
            src={header.logoUrl}
            alt={header.shopNameEn}
            className="w-12 h-12 object-contain border border-[#134E4A]/40 rounded p-0.5 shrink-0 bg-white"
          />
        ) : (
          <div
            className="w-12 h-12 text-white flex flex-col items-center justify-center font-semibold rounded-sm shrink-0 leading-none"
            style={{ backgroundColor: UNIFIED_PRINT_THEME.accentColor }}
          >
            <span className="text-base tracking-tighter">
              {(header.shopNameEn || 'ER').slice(0, 2).toUpperCase()}
            </span>
            <span className="text-[7px] uppercase tracking-wider mt-0.5">ERP</span>
          </div>
        )}
        <div className="min-w-0">
          <h1
            className="text-base sm:text-lg font-bold tracking-wide uppercase leading-tight"
            style={{ color: UNIFIED_PRINT_THEME.accentColor }}
          >
            {header.shopNameEn}
          </h1>
          {header.shopNameAr && (
            <div
              className="text-sm sm:text-base font-semibold leading-snug break-words whitespace-normal"
              style={{
                fontFamily: arabicFont,
                color: UNIFIED_PRINT_THEME.accentColor,
              }}
              dir="rtl"
            >
              {header.shopNameAr}
            </div>
          )}
          {metaParts.length > 0 && (
            <div
              className="text-[10px] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
              style={{ color: UNIFIED_PRINT_THEME.accentSubtext }}
            >
              <span>{metaParts.join(' • ')}</span>
            </div>
          )}
          {header.addressAr && (
            <div
              className="text-[10px] mt-0.5 leading-snug text-left"
              style={{
                fontFamily: arabicFont,
                color: UNIFIED_PRINT_THEME.accentSubtext,
              }}
              dir="rtl"
            >
              {header.addressAr}
            </div>
          )}
        </div>
      </div>

      <div className="text-right text-[10.5px] tabular-nums text-slate-700 shrink-0 space-y-0.5 ltr-keep">
        <div
          className="text-xs font-extrabold uppercase tracking-wide"
          style={{ color: UNIFIED_PRINT_THEME.accentColor }}
        >
          {documentTitle}
        </div>
        {documentNumber && (
          <div className="text-[11px] font-bold text-slate-900">{documentNumber}</div>
        )}
        {subtitle && <div className="font-bold text-slate-800">{subtitle}</div>}
        <div>
          Date: <strong>{printedDate}</strong>
        </div>
        {rightMeta}
      </div>
    </div>
  );
};

export interface UnifiedPrintFooterProps {
  branchId?: string;
  layout?: 'a4' | 'thermal';
  signatures?: string[];
  noteText?: string;
  className?: string;
}

/**
 * MY ERP SHOP — Unified Common Print Footer (Signatures + Branch Name + Timestamp)
 */
export const UnifiedPrintFooter: React.FC<UnifiedPrintFooterProps> = ({
  branchId,
  layout = 'a4',
  signatures = [],
  noteText,
  className = '',
}) => {
  const header = resolveCommonPrintHeaderData(branchId);
  const printedDate = getQatarTodayYmd();

  return (
    <div
      data-erp-common-print-footer="true"
      className={className}
    >
      {signatures.length > 0 && (
        <div
          className="erp-common-signatures"
          style={{
            gridTemplateColumns: `repeat(${Math.min(3, signatures.length)}, minmax(0, 1fr))`,
          }}
        >
          {signatures.map((label) => (
            <div key={label}>
              <div className="erp-common-sig-line" />
              <div className="erp-common-sig-label">{label}</div>
            </div>
          ))}
        </div>
      )}
      {layout === 'thermal' ? (
        <div className="erp-common-footer">
          {noteText && <div className="font-bold mb-0.5">{noteText}</div>}
          <div>
            {header.shopNameEn}
            {header.showBranchSubtitle ? ` • ${header.branchTitle}` : ''}
          </div>
          <div>{printedDate}</div>
        </div>
      ) : (
        <div className="erp-common-footer">
          <span>
            {header.shopNameEn}
            {header.showBranchSubtitle ? ` — ${header.branchTitle}` : ''}
            {noteText ? ` • ${noteText}` : ''}
          </span>
          <span>Printed: {printedDate}</span>
        </div>
      )}
    </div>
  );
};
