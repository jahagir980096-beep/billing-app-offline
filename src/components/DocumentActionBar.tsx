import React from 'react';
import { Printer } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { erpStore } from '../services/erpStore';
import { printElementInHiddenIframe } from '../utils/directPrint';

export type PrintPageFormat =
  | 'a4'
  | 'a4-landscape'
  | 'a5'
  | 'thermal58'
  | 'thermal76'
  | 'thermal80';

export type DocumentRenderingType =
  | 'A4'
  | 'A4_LANDSCAPE'
  | 'A5'
  | 'HALF_A4'
  | 'WARRANTY_A4'
  | 'THERMAL'
  | 'THERMAL_58'
  | 'THERMAL_76'
  | 'THERMAL_80'
  | 'half'
  | 'warranty_a4'
  | PrintPageFormat;

export interface DocumentActionData {
  id?: string;
  documentNumber?: string;
  invoiceNumber?: string;
  billNumber?: string;
  voucherNumber?: string;
  transferNumber?: string;
  rmaNumber?: string;
  receiptNumber?: string;
  receiptNo?: string;
  taskNumber?: string;
  jobNumber?: string;
  returnNumber?: string;
  documentTitle?: string;
  title?: string;
  branchId?: string;
  branchName?: string;
  partyName?: string;
  customerName?: string;
  supplierName?: string;
  driverName?: string;
  employeeName?: string;
  partyPhone?: string;
  customerPhone?: string;
  whatsappPhone?: string;
  phone?: string;
  grandTotal?: number;
  totalAmount?: number;
  netPayable?: number;
  amount?: number;
  currency?: string;
  date?: string;
  saleDate?: string;
  purchaseDate?: string;
  summaryText?: string;
  [key: string]: unknown;
}

export function resolvePrintPageFormat(
  renderingType?: DocumentRenderingType,
  fallbackFormat?: PrintPageFormat,
  thermalWidthMm?: number
): PrintPageFormat {
  const raw = (renderingType || fallbackFormat || 'a4').toString().toLowerCase();
  if (raw === 'a4-landscape' || raw === 'a4_landscape') return 'a4-landscape';
  if (raw === 'a5' || raw === 'half' || raw === 'half_a4') return 'a5';
  if (raw === 'thermal58' || raw === 'thermal_58') return 'thermal58';
  if (raw === 'thermal80' || raw === 'thermal_80') return 'thermal80';
  if (raw === 'thermal76' || raw === 'thermal_76') return 'thermal76';
  if (raw === 'thermal') {
    if (thermalWidthMm && thermalWidthMm <= 60) return 'thermal58';
    if (thermalWidthMm && thermalWidthMm >= 79) return 'thermal80';
    return 'thermal76';
  }
  return 'a4';
}

function buildDefaultPageCss(format: PrintPageFormat, thermalWidthMm?: number): string {
  switch (format) {
    case 'a4-landscape':
      return 'size: A4 landscape; margin: 8mm;';
    case 'a5':
      return 'size: A5 portrait; margin: 6mm;';
    case 'thermal58':
      return 'size: 58mm auto; margin: 1.5mm;';
    case 'thermal76':
      return `size: ${Math.max(54, Math.min(82, Number(thermalWidthMm) || 76))}mm auto; margin: 1.5mm;`;
    case 'thermal80':
      return 'size: 80mm auto; margin: 1.5mm;';
    case 'a4':
    default:
      return 'size: A4 portrait; margin: 8mm;';
  }
}

export interface DocumentActionBarProps {
  /** Target DOM element getter (e.g. `() => printRef.current`) */
  getTargetElement?: () => HTMLElement | null;
  /** Optional React ref to the printable document container */
  targetRef?: React.RefObject<HTMLElement | null>;
  /** Optional structured document payload */
  documentData?: DocumentActionData;
  /** Rendering format (`A4`, `A5`, `Thermal`, `A4_LANDSCAPE`, `thermal58`, `thermal76`, `thermal80`) */
  renderingType?: DocumentRenderingType;
  /** Legacy prop alias kept for drop-in compatibility */
  pdfFormat?: PrintPageFormat;
  documentNumber?: string;
  branchName?: string;
  documentTitle?: string;
  thermalWidthMm?: number;
  whatsappPhone?: string;
  onUpdateWhatsappPhone?: (phone: string) => void;
  showWhatsappPhoneInput?: boolean;
  whatsappMessage?: string;
  /** Custom print handler; defaults to `printElementInHiddenIframe` */
  onPrint?: () => void;
  printLabel?: string;
  printerName?: string;
  printDir?: 'ltr' | 'rtl';
  extraPrintActions?: React.ReactNode;
  compact?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Direct-Print-Only Document Action Bar for MY ERP SHOP.
 * Zero PDF generation and zero file downloads — bills & documents open strictly to print directly.
 */
export const DocumentActionBar: React.FC<DocumentActionBarProps> = ({
  getTargetElement,
  targetRef,
  documentData,
  renderingType,
  pdfFormat,
  documentNumber,
  documentTitle,
  thermalWidthMm,
  onPrint,
  printLabel,
  printerName,
  printDir = 'ltr',
  extraPrintActions,
  compact = false,
  disabled = false,
  className = '',
}) => {
  const { t } = useLanguage();

  const resolvedFormat = resolvePrintPageFormat(renderingType, pdfFormat, thermalWidthMm);

  const resolvedDocNumber =
    documentNumber ||
    documentData?.documentNumber ||
    documentData?.invoiceNumber ||
    documentData?.billNumber ||
    documentData?.voucherNumber ||
    documentData?.transferNumber ||
    documentData?.rmaNumber ||
    documentData?.receiptNumber ||
    documentData?.receiptNo ||
    documentData?.taskNumber ||
    documentData?.jobNumber ||
    documentData?.returnNumber ||
    undefined;

  const resolvedTitle =
    documentTitle ||
    documentData?.documentTitle ||
    documentData?.title ||
    erpStore.settings.shopNameEn ||
    'MY ERP SHOP';

  const resolveElement = (): HTMLElement | null => {
    if (getTargetElement) return getTargetElement();
    if (targetRef) return targetRef.current;
    return null;
  };

  const handlePrint = () => {
    if (disabled) return;
    if (onPrint) {
      onPrint();
      return;
    }
    printElementInHiddenIframe(resolveElement(), {
      title: resolvedDocNumber ? `${resolvedTitle} - ${resolvedDocNumber}` : resolvedTitle,
      printerName,
      dir: printDir,
      pageCss: buildDefaultPageCss(resolvedFormat, thermalWidthMm),
    });
  };

  const btnPad = compact ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs';

  return (
    <div className={`no-print flex flex-wrap items-center gap-1.5 ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={handlePrint}
        className={`flex items-center gap-1.5 ${btnPad} bg-cyan-600 hover:bg-cyan-500 active:bg-cyan-700 disabled:opacity-45 text-white rounded-lg font-semibold whitespace-nowrap shrink-0 transition shadow-sm cursor-pointer`}
      >
        <Printer className="w-3.5 h-3.5" />
        <span>{printLabel || t('Print')}</span>
      </button>

      {extraPrintActions}
    </div>
  );
};
