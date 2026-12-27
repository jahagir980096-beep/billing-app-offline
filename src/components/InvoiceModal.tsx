import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X, ShieldCheck, CheckSquare, Terminal, Sliders } from 'lucide-react';
import {
  SalesInvoice,
  PurchaseInvoice,
  ServiceJob,
  SalesReturn,
  PurchaseReturn,
  DailyCashRecord,
  WarrantyTicket,
  WarrantyCollectionTask,
  StockCheckSession,
  PrintingLanguage,
  BranchPrinterConfig,
  EmployeeUser,
  LineItem,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { getSecondaryInvoiceLabels, resolveTranslatedName } from '../services/autoTranslate';
import { BarcodeSvg } from './BarcodeSvg';
import {
  getQatarTodayYmd,
  formatInvoiceTimestamp,
  formatInvoiceTimeOnly,
  getSalesReprintFooterInfo,
} from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { getCountryRulesForCurrency, normalizeCurrencyCode } from '../utils/countryRules';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import {
  buildEpsonTmU220DualCopyEscPosDocument,
  buildEpsonTmU220EscPosDocument,
  dispatchEpsonTmU220EscPos,
  sanitizeEpsonTmU220Config,
} from '../services/epsonTmU220Engine';
import {
  BillPrinterProfile,
  mergeBillProfileIntoEpsonConfig,
  modalFormatToPaperSize,
  paperSizeToModalFormat,
  usePrinterProfiles,
} from '../services/printerProfileService';
import {
  GlobalReceiptPrintAdjustment,
  computeReceiptPrintMetrics,
  useGlobalReceiptPrintAdjustment,
} from '../services/receiptPrintAdjustmentService';
import {
  applyUnifiedPrintStyle,
  getPrintDarknessLevel,
  getPrintFontName,
  getPrintFontStack,
  PRINT_FONT_LABELS,
  PRINT_FONT_OPTIONS,
  PRINT_FONT_STACKS,
  PrintDarknessLevel,
  PrintFontName,
  setPrintFontName,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';
import { GlobalReceiptPrintAdjustmentControl } from './GlobalReceiptPrintAdjustmentControl';
import { PrinterProfileIndicatorBar } from './PrinterProfileWidgets';
import { DocumentActionBar, PrintPageFormat } from './DocumentActionBar';
import { cleanDisplayColor, formatProductDisplayName, formatRamStorage } from '../utils/productSpecFormat';

export type PrintModalFormat = 'a4' | 'half' | 'warranty_a4' | 'thermal76' | 'thermal80' | 'thermal58';

export type GlobalPrintDocumentType =
  | 'sale'
  | 'purchase'
  | 'service'
  | 'sales_return'
  | 'purchase_return'
  | 'daily_cash'
  | 'warranty'
  | 'stock_check';

export type GlobalPrintableRecord =
  | SalesInvoice
  | PurchaseInvoice
  | ServiceJob
  | SalesReturn
  | PurchaseReturn
  | DailyCashRecord
  | WarrantyTicket
  | WarrantyCollectionTask
  | StockCheckSession;

export type InvoiceCopyMode = 'customer' | 'shop' | 'both';

export interface InvoiceModalProps {
  isOpen?: boolean;
  onClose: () => void;
  invoice: GlobalPrintableRecord;
  type: GlobalPrintDocumentType;
  initialPrintFormat?: PrintModalFormat;
  initialCopyMode?: InvoiceCopyMode;
  currentUser?: EmployeeUser | null;
  quickPrintDirect?: boolean;
}

function numberToWordsInt(num: number): string {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const scales = ['', 'Thousand', 'Million', 'Billion'];

  if (num === 0) return 'Zero';
  const words: string[] = [];
  let scaleIdx = 0;
  let n = Math.floor(num);

  const chunkToWords = (chunk: number): string => {
    const parts: string[] = [];
    if (chunk >= 100) {
      parts.push(ones[Math.floor(chunk / 100)] + ' Hundred');
      chunk %= 100;
    }
    if (chunk >= 20) {
      parts.push(tens[Math.floor(chunk / 10)]);
      chunk %= 10;
    }
    if (chunk > 0) {
      parts.push(ones[chunk]);
    }
    return parts.join(' ');
  };

  while (n > 0) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const cw = chunkToWords(chunk);
      words.unshift(scales[scaleIdx] ? `${cw} ${scales[scaleIdx]}` : cw);
    }
    n = Math.floor(n / 1000);
    scaleIdx++;
  }

  return words.join(' ').trim();
}

export function amountToQarWords(amount: number, currency: string = 'QAR'): string {
  const safe = Math.max(0, Number(amount) || 0);
  const whole = Math.floor(safe);
  const subUnits = Math.round((safe - whole) * 100);
  const unitName =
    currency === 'NPR'
      ? 'Nepali Rupee'
      : currency === 'INR'
      ? 'Indian Rupee'
      : currency === 'USD'
      ? 'US Dollar'
      : currency === 'AED'
      ? 'UAE Dirham'
      : currency === 'SAR'
      ? 'Saudi Riyal'
      : 'Qatari Riyal';
  const subUnitName = currency === 'NPR' || currency === 'INR' ? 'Paisa' : currency === 'USD' ? 'Cents' : 'Dirhams';

  const mainWords = `${numberToWordsInt(whole)} ${unitName}`;
  if (subUnits > 0) {
    return `${mainWords} and ${numberToWordsInt(subUnits)} ${subUnitName} Only.`;
  }
  return `${mainWords} Only.`;
}

function formatBillDate(rawDate?: string): string {
  if (!rawDate) return '';
  const match = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return rawDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${match[3]}-${months[monthIdx]}-${match[1]}`;
}

function formatSlashDate(rawDate?: string): string {
  if (!rawDate) return '';
  const match = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return rawDate;
  return `${match[3]}/${match[2]}/${match[1].slice(-2)}`;
}

function computeWarrantyExpiryDate(purchaseDateStr?: string, warrantyText?: string): string {
  const baseYmd = (purchaseDateStr || getQatarTodayYmd()).trim().slice(0, 10);
  const m = baseYmd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 'As Per Invoice Terms';
  const expiry = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const raw = (warrantyText || erpStore.settings.defaultWarrantyPeriod || '1 Year').toLowerCase();
  const numMatch = raw.match(/(\d+)/);
  const count = numMatch ? Math.max(1, Number(numMatch[1])) : 1;
  if (raw.includes('year') || raw.includes('yr')) {
    expiry.setUTCFullYear(expiry.getUTCFullYear() + count);
  } else if (raw.includes('month') || raw.includes('mo')) {
    expiry.setUTCMonth(expiry.getUTCMonth() + count);
  } else if (raw.includes('week')) {
    expiry.setUTCDate(expiry.getUTCDate() + count * 7);
  } else if (raw.includes('day')) {
    expiry.setUTCDate(expiry.getUTCDate() + count);
  } else {
    expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  }
  const yyyy = expiry.getUTCFullYear();
  const mm = String(expiry.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(expiry.getUTCDate()).padStart(2, '0');
  return formatBillDate(`${yyyy}-${mm}-${dd}`);
}

function splitRiyalDirham(amount: number): { qr: string; dh: string } {
  const clean = Math.max(0, Number(amount) || 0);
  const roundedCents = Math.round(clean * 100);
  const qr = Math.floor(roundedCents / 100);
  const dh = roundedCents % 100;
  return {
    qr: String(qr),
    dh: String(dh).padStart(2, '0'),
  };
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  isOpen = true,
  onClose,
  invoice,
  type,
  initialPrintFormat,
  initialCopyMode,
  currentUser,
  quickPrintDirect = false,
}) => {
  const { t, dir } = useLanguage();
  const settings = erpStore.settings;

  const isSale = type === 'sale';
  const isPurchase = type === 'purchase';
  const isService = type === 'service';
  const isSalesReturn = type === 'sales_return';
  const isPurchaseReturn = type === 'purchase_return';
  const isDailyCash = type === 'daily_cash';
  const isWarrantyDoc = type === 'warranty';
  const isStockCheck = type === 'stock_check';

  const saleInv = isSale ? (invoice as SalesInvoice) : null;
  const isCardSaleInvoice =
    isSale &&
    Boolean(
      saleInv &&
        (saleInv.paymentMethod === 'card' ||
          (saleInv.paymentMethod === 'split' && (saleInv.splitPayment?.card || 0) > 0) ||
          (saleInv.cardGrossAmount || 0) > 0)
    );
  const purInv = isPurchase ? (invoice as PurchaseInvoice) : null;
  const srvJob = isService ? (invoice as ServiceJob) : null;
  const salesRet = isSalesReturn ? (invoice as SalesReturn) : null;
  const purRet = isPurchaseReturn ? (invoice as PurchaseReturn) : null;
  const cashRec = isDailyCash ? (invoice as DailyCashRecord) : null;
  const stockCheckRec = isStockCheck ? (invoice as StockCheckSession) : null;
  const warrantyRec = isWarrantyDoc
    ? (invoice as Partial<WarrantyCollectionTask> & Partial<WarrantyTicket>)
    : null;

  // Strictly respect global instant F11 purchase cost visibility (never modifies stock or sales receipts)
  const { isCostRevealed } = useCostVisibility();
  const canSeePurchaseCost = isCostRevealed;

  const invoiceOwnBranchId =
    (invoice as any)?.branchId && (invoice as any).branchId !== 'ALL'
      ? (invoice as any).branchId
      : undefined;
  const rawResolvedBranchId =
    invoiceOwnBranchId ||
    (erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL' ? erpStore.openedBranchId : undefined) ||
    (erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId() : erpStore.activeBranchId);
  const resolvedBranchId = erpStore.resolveCanonicalBranchId(rawResolvedBranchId);
  const resolvedBranch = erpStore.branches.find((b) => b.id === resolvedBranchId);
  const documentLogoUrl = erpStore.getDocumentLogoUrl(resolvedBranchId);
  const printerCfg = erpStore.getResolvedPrinterConfig(
    resolvedBranchId,
    isSale ? saleInv?.printerSnapshot : undefined
  );
  const {
    billProfile,
    billSource,
    recordLastUsedPrinter,
  } = usePrinterProfiles(resolvedBranchId, printerCfg, resolvedBranch?.barcodePrinterConfig);
  const epsonCfg = mergeBillProfileIntoEpsonConfig(
    sanitizeEpsonTmU220Config(printerCfg.epsonTmU220),
    billProfile,
    billSource
  );

  const getDefaultPrintFormat = (): PrintModalFormat => {
    if (initialPrintFormat) return initialPrintFormat;
    if (isWarrantyDoc || saleInv?.invoiceFormat === 'warranty_a4') return 'warranty_a4';
    // Stock Check Report defaults to A4 layout
    if (isStockCheck) return 'a4';
    if (billSource === 'device') {
      return paperSizeToModalFormat(billProfile.paperSize) as PrintModalFormat;
    }
    if (printerCfg.thermalEnabled && printerCfg.defaultPaperSize !== 'A4' && printerCfg.defaultPaperSize !== 'HALF_A4') {
      if (printerCfg.thermalWidthMm === 58) return 'thermal58';
      if (printerCfg.thermalWidthMm === 80) return 'thermal80';
      return 'thermal76';
    }
    if (printerCfg.defaultPaperSize === 'HALF_A4') return 'half';
    if (printerCfg.defaultPaperSize === '76mm') return 'thermal76';
    if (printerCfg.defaultPaperSize === '80mm') return 'thermal80';
    if (printerCfg.defaultPaperSize === '58mm') return 'thermal58';
    return 'a4';
  };

  const [printFormat, setPrintFormat] = useState<PrintModalFormat>(getDefaultPrintFormat);
  const printableAreaRef = useRef<HTMLDivElement>(null);
  const [billFontSizePx, setBillFontSizePx] = useState<number>(() => {
    const cfgPx = printerCfg.fontSizePx || epsonCfg.fontSizePx || 14;
    try {
      const saved = Number(localStorage.getItem('my_shop_erp_bill_font_px_v1'));
      if (saved >= 11 && saved <= 20) return saved;
    } catch {}
    return Math.max(11, Math.min(20, cfgPx));
  });
  const [billBold, setBillBold] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('my_shop_erp_bill_bold_v2');
      if (saved !== null) return saved === '1';
    } catch {}
    return false;
  });
  const secondaryLang: PrintingLanguage = erpStore.getSavedSecondaryPrintLang();
  const [printCopyMode, setPrintCopyMode] = useState<InvoiceCopyMode>(() =>
    initialCopyMode === 'shop' ? 'shop' : initialCopyMode === 'both' ? 'both' : 'customer'
  );
  const [showCardCopyPrompt, setShowCardCopyPrompt] = useState(false);
  const [isTestPrint, setIsTestPrint] = useState(false);
  const [reprintNow, setReprintNow] = useState<Date>(() => new Date());
  const [savedDefaultToast, setSavedDefaultToast] = useState(false);
  const [escPosStatusToast, setEscPosStatusToast] = useState<string | null>(null);
  const { adjustment: globalReceiptAdj, saveLocalAdjustment } = useGlobalReceiptPrintAdjustment();
  const [liveReceiptAdjDraft, setLiveReceiptAdjDraft] = useState<GlobalReceiptPrintAdjustment | null>(null);
  const [showPrintFitPanel, setShowPrintFitPanel] = useState(false);
  const [printDarknessLevel, setPrintDarknessLevelState] = useState<PrintDarknessLevel>(() =>
    getPrintDarknessLevel()
  );
  const [livePrintFontName, setLivePrintFontName] = useState<PrintFontName>(() =>
    globalReceiptAdj.fontFamily || getPrintFontName()
  );
  const activeReceiptAdj = liveReceiptAdjDraft || globalReceiptAdj;
  const activePrintFontName: PrintFontName =
    livePrintFontName || activeReceiptAdj.fontFamily || getPrintFontName();
  const activePrintFontStack = getPrintFontStack(activePrintFontName);

  const handleDirectPrintFontChange = (nextFont: PrintFontName) => {
    const applied = setPrintFontName(nextFont);
    setLivePrintFontName(applied);
    const saved = saveLocalAdjustment({ ...activeReceiptAdj, fontFamily: applied }, currentUser);
    setLiveReceiptAdjDraft(saved);
  };

  useEffect(() => {
    const next = activeReceiptAdj.fontFamily || getPrintFontName();
    setLivePrintFontName(next);
  }, [activeReceiptAdj.fontFamily]);

  useEffect(() => {
    applyUnifiedPrintStyle(getPrintDarknessLevel(), activePrintFontName);
    return subscribeUnifiedPrintStyle(() => {
      setPrintDarknessLevelState(getPrintDarknessLevel());
      setLivePrintFontName(getPrintFontName());
    });
  }, [activePrintFontName]);

  const salesReprintInfo =
    isSale && saleInv
      ? getSalesReprintFooterInfo(
          saleInv.createdAt,
          saleInv.saleDate,
          saleInv.invoiceTime || saleInv.saleTime,
          reprintNow,
          saleInv.id
        )
      : { isReprint: false, reprintTimestampText: '' };

  const originalSaleTimeDisplay = isSale
    ? saleInv?.saleTime || saleInv?.invoiceTime || formatInvoiceTimeOnly(saleInv?.createdAt) || ''
    : '';

  const partyPhone = isService
    ? srvJob?.customerPhone
    : isSale
    ? saleInv?.customerPhone
    : isPurchase
    ? purInv?.partyPhone
    : isSalesReturn
    ? salesRet?.customerPhone
    : isWarrantyDoc
    ? warrantyRec?.customerPhone
    : '';
  const [waNumber, setWaNumber] = useState(partyPhone || '');

  useEffect(() => {
    try {
      localStorage.setItem('my_shop_erp_bill_font_px_v1', String(billFontSizePx));
      localStorage.setItem('my_shop_erp_bill_bold_v2', billBold ? '1' : '0');
    } catch {}
  }, [billFontSizePx, billBold]);

  useEffect(() => {
    setWaNumber(partyPhone || '');
  }, [partyPhone]);

  useEffect(() => {
    if (isOpen) {
      setReprintNow(new Date());
    }
  }, [isOpen, invoice]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (isOpen) {
      setPrintFormat(getDefaultPrintFormat());
      setPrintCopyMode(initialCopyMode === 'shop' ? 'shop' : 'customer');
      setIsTestPrint(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, invoice, type, initialPrintFormat, initialCopyMode, isCardSaleInvoice, saleInv?.invoiceFormat]);

  useEffect(() => {
    if (!isOpen || !quickPrintDirect || !invoice) return;
    const resolvedQuickCopy: InvoiceCopyMode = initialCopyMode === 'shop' ? 'shop' : 'customer';
    const printTimer = window.setTimeout(() => {
      triggerPrintWithCopyMode(resolvedQuickCopy, false);
    }, 60);
    const closeTimer = window.setTimeout(() => {
      onCloseRef.current();
    }, 320);
    return () => {
      window.clearTimeout(printTimer);
      window.clearTimeout(closeTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, quickPrintDirect, invoice, initialCopyMode, isCardSaleInvoice]);

  const livePrintActionsRef = useRef<{
    dispatch: (mode?: InvoiceCopyMode) => Promise<void>;
    browserPrint: (mode: InvoiceCopyMode, testFlag?: boolean) => void;
  }>({
    dispatch: async () => {},
    browserPrint: () => {},
  });

  useEffect(() => {
    if (!isOpen || quickPrintDirect || !invoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        e.stopPropagation();
        void livePrintActionsRef.current.dispatch(printCopyMode === 'shop' ? 'shop' : 'customer');
        return;
      }
      if (e.key !== 'Enter') return;
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button') return;
      e.preventDefault();
      e.stopPropagation();
      livePrintActionsRef.current.browserPrint(printCopyMode === 'shop' ? 'shop' : 'customer', false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, quickPrintDirect, invoice, printCopyMode]);

  if (!isOpen || !invoice) return null;

  // Normalize Document Number, Date, Party, and Items across all 10 document types
  const invoiceNumber = isService
    ? srvJob?.jobNumber
    : isSale
    ? saleInv?.invoiceNumber
    : isPurchase
    ? purInv?.invoiceNumber
    : isSalesReturn
    ? salesRet?.returnNumber
    : isPurchaseReturn
    ? purRet?.returnNumber
    : isDailyCash
    ? `CASH-${cashRec?.date || getQatarTodayYmd()}`
    : isWarrantyDoc
    ? warrantyRec?.warrantyRefNumber || warrantyRec?.rmaNumber || 'WRN-001'
    : isStockCheck
    ? stockCheckRec?.sessionNumber
    : 'DOC-001';

  const invoiceDate = isService
    ? srvJob?.serviceDate
    : isSale
    ? saleInv?.saleDate
    : isPurchase
    ? purInv?.purchaseDate
    : isSalesReturn
    ? salesRet?.returnDate
    : isPurchaseReturn
    ? purRet?.returnDate
    : isDailyCash
    ? cashRec?.date
    : isWarrantyDoc
    ? warrantyRec?.collectionDate || warrantyRec?.sentDate || warrantyRec?.createdAt?.slice(0, 10)
    : isStockCheck
    ? (stockCheckRec?.createdAt || '').slice(0, 10)
    : getQatarTodayYmd();

  const partyName = isService
    ? srvJob?.customerName
    : isSale
    ? saleInv?.customerName
    : isPurchase
    ? purInv?.partyName
    : isSalesReturn
    ? `${salesRet?.customerName || 'Customer'} (Orig: ${salesRet?.originalInvoiceNumber || '-'})`
    : isPurchaseReturn
    ? `${purRet?.supplierName || 'Supplier'} (Orig: ${purRet?.originalPurchaseNumber || '-'})`
    : isDailyCash
    ? `${erpStore.getBranchName(cashRec?.branchId || resolvedBranchId)} Drawer`
    : isWarrantyDoc
    ? warrantyRec?.customerName
    : isStockCheck
    ? `${stockCheckRec?.branchName || erpStore.getBranchName(resolvedBranchId)} — Physical Count`
    : 'Cash Customer';

  const normalizedItems: LineItem[] = (() => {
    if (isSale && saleInv) return saleInv.items || [];
    if (isPurchase && purInv) return purInv.items || [];
    if (isSalesReturn && salesRet) return salesRet.items || [];
    if (isPurchaseReturn && purRet) return purRet.items || [];
    if (isWarrantyDoc && warrantyRec) {
      return [
        {
          itemId: warrantyRec.id || 'wrn-1',
          nameEn: `${warrantyRec.brandName || warrantyRec.brand || ''} ${
            warrantyRec.productName || warrantyRec.model || 'Warranty Device'
          }`.trim(),
          imei1: warrantyRec.imeiOrSerial,
          warranty: warrantyRec.warrantyDetails || settings.defaultWarrantyPeriod || '1 Year',
          quantity: 1,
          unitPrice: warrantyRec.collectionFeeAmount || warrantyRec.collectedAmount || 0,
          discount: 0,
          total: warrantyRec.collectionFeeAmount || warrantyRec.collectedAmount || 0,
        },
      ];
    }
    if (isStockCheck && stockCheckRec) {
      return (stockCheckRec.items || []).map((sIt) => {
        const phys = sIt.physicalCount ?? sIt.systemStock;
        const unitVal = canSeePurchaseCost ? sIt.costPrice || 0 : 0;
        const formattedTitle = formatProductDisplayName(sIt.productName, sIt.ram, sIt.storage);
        return {
          itemId: sIt.itemId,
          productCode: sIt.itemCode,
          barcode: sIt.barcode,
          nameEn: `${formattedTitle} [Sys:${sIt.systemStock} | Phys:${phys}${
            sIt.shortQty > 0 ? ` | Short:${sIt.shortQty}` : ''
          }${sIt.excessQty > 0 ? ` | Excess:${sIt.excessQty}` : ''}]`,
          localName: sIt.localName,
          color: sIt.color,
          ram: sIt.ram,
          storage: sIt.storage,
          quantity: phys,
          unitPrice: unitVal,
          discount: 0,
          total: Number((phys * unitVal).toFixed(2)),
        };
      });
    }
    if (isDailyCash && cashRec) {
      const catFilter = cashRec.closingCategory || 'all';
      const liveForPrint = erpStore.computeLiveCashSummary(
        cashRec.date,
        cashRec.openingCash,
        cashRec.branchId,
        cashRec.date,
        catFilter
      );
      const mobileSalesVal =
        typeof cashRec.mobileDailySales === 'number'
          ? cashRec.mobileDailySales
          : liveForPrint.mobileDailySales;
      const watchSalesVal =
        typeof cashRec.watchDailySales === 'number'
          ? cashRec.watchDailySales
          : liveForPrint.watchDailySales;
      const repairingSalesVal =
        typeof cashRec.serviceDailySales === 'number'
          ? cashRec.serviceDailySales
          : liveForPrint.serviceDailySales;
      const rows: { label: string; amt: number }[] = [];
      if (catFilter === 'all') {
        rows.push({ label: 'Mobile Sales (Category Total)', amt: mobileSalesVal || 0 });
        rows.push({ label: 'Watch Sales (Category Total)', amt: watchSalesVal || 0 });
        rows.push({ label: 'Mobile Repairing Sales (Category Total)', amt: repairingSalesVal || 0 });
      } else {
        rows.push({
          label: `${erpStore.getClosingCategoryLabel(catFilter)} Sales (${cashRec.shiftLabel || erpStore.getShiftSlotLabel(cashRec.shiftSlot || 'full_day')})`,
          amt: liveForPrint.totalDailySales || 0,
        });
      }
      const shiftRows =
        cashRec.shiftSalesBreakdown && cashRec.shiftSalesBreakdown.length > 0
          ? cashRec.shiftSalesBreakdown
          : liveForPrint.shiftBreakdown;
      shiftRows.forEach((sh) => {
        rows.push({ label: `${sh.shiftName} Sales (${sh.timeRange})`, amt: sh.salesTotal || 0 });
      });
      const teaExpForPrint = Number((liveForPrint.teaExpenses || 0).toFixed(2));
      const totalCashExpForPrint = Number((cashRec.cashExpenses || 0).toFixed(2));
      const otherCashExpForPrint = Number(Math.max(0, totalCashExpForPrint - teaExpForPrint).toFixed(2));
      const srCashRefundForPrint =
        typeof cashRec.salesReturnCashRefunds === 'number'
          ? cashRec.salesReturnCashRefunds
          : liveForPrint.salesReturnCashRefunds;
      const otherRefundsForPrint = Number(
        Math.max(0, (cashRec.refundsOut || 0) - srCashRefundForPrint).toFixed(2)
      );

      rows.push(
        { label: 'Opening Drawer Cash', amt: cashRec.openingCash || 0 },
        { label: 'Total Cash Sales (+)', amt: cashRec.cashSales || 0 },
        { label: 'Customer Dues Collected (+)', amt: cashRec.customerPayments || 0 },
        { label: 'Driver Cash Collections (+)', amt: cashRec.driverCollections || 0 },
        { label: 'Cash Purchases Out (-)', amt: cashRec.cashPurchasesOnly || 0 }
      );
      if (teaExpForPrint > 0) {
        rows.push(
          { label: 'Cash Expenses Out (-)', amt: otherCashExpForPrint },
          { label: 'Tea Expense Out (-)', amt: teaExpForPrint }
        );
      } else {
        rows.push({ label: 'Cash Expenses Out (-)', amt: totalCashExpForPrint });
      }
      rows.push(
        { label: 'Supplier Payments Out (-)', amt: cashRec.supplierPayments || 0 },
        { label: 'Salary & Advances Out (-)', amt: cashRec.salaryAndAdvancesOut || 0 },
        { label: 'Sales Return (Cash Out) (-)', amt: srCashRefundForPrint }
      );
      if (otherRefundsForPrint > 0) {
        rows.push({ label: 'Other Refunds Out (-)', amt: otherRefundsForPrint });
      }
      rows.push({ label: 'Expected Closing Cash', amt: cashRec.expectedClosingCash || 0 });
      if (cashRec.actualCountedCash !== undefined) {
        const collectorSuffix = cashRec.collectedByName
          ? ` — Collected by ${cashRec.collectedByRoleLabel || 'Staff'}: ${cashRec.collectedByName}`
          : '';
        rows.push({
          label: `Actual Counted Physical Cash${collectorSuffix}`,
          amt: cashRec.actualCountedCash,
        });
      }
      const atmGrossForPrint = Number((cashRec.cardSalesTotal ?? liveForPrint.cardSalesTotal ?? 0).toFixed(2));
      const atmFeeForPrint = Number((cashRec.cardFeeTotal ?? liveForPrint.cardFeeTotal ?? 0).toFixed(2));
      const atmSvcForPrint = Number((cashRec.cardServiceChargeTotal ?? liveForPrint.cardServiceChargeTotal ?? 0).toFixed(2));
      const atmTipsForPrint = Number((cashRec.cardTipsTotal ?? liveForPrint.cardTipsTotal ?? 0).toFixed(2));
      const cashRecCardIsLegacyFrac = Boolean(
        typeof cashRec.cardSalesNet === 'number' &&
          Math.abs(cashRec.cardSalesNet - Math.round(cashRec.cardSalesNet)) > 0.0001 &&
          Math.abs((cashRec.cardSalesTotal ?? 0) - (liveForPrint.cardSalesTotal ?? 0)) < 0.02
      );
      const atmNetForPrint = Number(
        (cashRecCardIsLegacyFrac
          ? liveForPrint.cardSalesNet ?? 0
          : cashRec.cardSalesNet ?? liveForPrint.cardSalesNet ?? 0
        ).toFixed(2)
      );
      const atmTipDetailsForPrint =
        cashRec.cardTipsDetails && cashRec.cardTipsDetails.length > 0
          ? cashRec.cardTipsDetails
          : liveForPrint.cardTipsDetails || [];
      if (atmGrossForPrint > 0 || atmNetForPrint > 0) {
        rows.push(
          { label: 'ATM / CARD PAYMENT SUMMARY — Total Gross Card Payment', amt: atmGrossForPrint },
          { label: 'Total ATM Deduction (2.5%) (-)', amt: atmFeeForPrint },
          { label: 'Total Service Charge (-)', amt: atmSvcForPrint },
          { label: 'Total Tips (-)', amt: atmTipsForPrint }
        );
        atmTipDetailsForPrint.forEach((tip) => {
          rows.push({
            label: `Tips Given to ${tip.recipientTypeLabel}: ${tip.recipientName} (${tip.productCategoryLabel})`,
            amt: tip.amount,
          });
        });
        rows.push({ label: 'Final Net Amount Received by Shop', amt: atmNetForPrint });
      }
      if (cashRec.bankSalesTotal !== undefined && cashRec.bankSalesTotal > 0) {
        rows.push({ label: 'Bank Transfer Total', amt: cashRec.bankSalesTotal });
      }
      return rows.map((r, i) => ({
        itemId: `dc-${i}`,
        nameEn: r.label,
        quantity: 1,
        unitPrice: r.amt,
        discount: 0,
        total: r.amt,
      }));
    }
    return [];
  })();

  const items = normalizedItems;

  const grandTotal = isService
    ? srvJob?.totalAmount || 0
    : isSale
    ? saleInv?.grandTotal || 0
    : isPurchase
    ? (canSeePurchaseCost ? purInv?.totalAmount || 0 : 0)
    : isSalesReturn
    ? salesRet?.totalRefund || 0
    : isPurchaseReturn
    ? (canSeePurchaseCost ? purRet?.returnAmount || 0 : 0)
    : isDailyCash
    ? cashRec?.actualCountedCash ?? cashRec?.expectedClosingCash ?? 0
    : isWarrantyDoc
    ? warrantyRec?.collectionFeeAmount || warrantyRec?.collectedAmount || 0
    : isStockCheck
    ? (canSeePurchaseCost ? stockCheckRec?.totalShortValue || 0 : 0)
    : 0;

  const paidAmount = isService
    ? srvJob?.advancePaid || 0
    : isSale
    ? saleInv?.paidAmount || 0
    : isPurchase
    ? (canSeePurchaseCost ? purInv?.paidAmount || 0 : 0)
    : isSalesReturn
    ? salesRet?.totalRefund || 0
    : isPurchaseReturn
    ? (canSeePurchaseCost ? purRet?.returnAmount || 0 : 0)
    : isDailyCash
    ? cashRec?.actualCountedCash ?? cashRec?.expectedClosingCash ?? 0
    : isWarrantyDoc
    ? warrantyRec?.collectedAmount || 0
    : grandTotal;

  const receivedAmount = isSale && typeof saleInv?.receivedAmount === 'number' ? saleInv.receivedAmount : paidAmount;
  const returnChange = isSale && typeof saleInv?.returnChange === 'number' ? saleInv.returnChange : 0;
  const balance = isService
    ? srvJob?.balanceDue || 0
    : isSale
    ? saleInv?.balance || 0
    : isPurchase
    ? (canSeePurchaseCost ? purInv?.balance || 0 : 0)
    : isDailyCash
    ? Math.abs(cashRec?.cashDifference || 0)
    : 0;
  const tax = isService ? 0 : isSale ? saleInv?.tax || 0 : isPurchase ? purInv?.tax || 0 : 0;
  const discount = isService ? 0 : isSale ? saleInv?.discount || 0 : isPurchase ? purInv?.discount || 0 : 0;
  const currency = normalizeCurrencyCode(settings.currency);
  const paymentMethod = isService
    ? 'cash'
    : isSale
    ? saleInv?.paymentMethod || 'cash'
    : isPurchase
    ? purInv?.paymentMethod || 'cash'
    : isSalesReturn
    ? salesRet?.refundMethod || 'cash'
    : 'cash';
  const employeeName = isService
    ? srvJob?.technicianName || srvJob?.employeeName
    : isSale
    ? saleInv?.employeeName || saleInv?.createdBy
    : isPurchase
    ? purInv?.salesman || purInv?.employeeName || purInv?.createdBy
    : isSalesReturn
    ? salesRet?.processedBy
    : isPurchaseReturn
    ? purRet?.processedBy
    : isDailyCash
    ? cashRec?.closedBy || cashRec?.openedBy
    : isWarrantyDoc
    ? warrantyRec?.createdBy
    : isStockCheck
    ? stockCheckRec?.checkedByName
    : '';
  const invFormat = saleInv?.invoiceFormat || 'normal';

  const hasCardPayment = isCardSaleInvoice;
  const cardBreakdown = (() => {
    if (!hasCardPayment || !saleInv) return null;
    const bd = erpStore.getSaleCardBreakdown(saleInv);
    const cashPart = saleInv.paymentMethod === 'split' ? Number(saleInv.splitPayment?.cash || 0) : 0;
    const totalTaken = Number((bd.cardGrossAmount + cashPart).toFixed(2));
    const tipsRecipient =
      bd.cardTipsAmount > 0
        ? bd.cardTipsRecipientName || erpStore.getCardTipRecipientTypeLabel(bd.cardTipsRecipientType)
        : '';
    return {
      gross: bd.cardGrossAmount,
      cashPart,
      totalTaken,
      feePct: bd.cardFeePercent,
      feeAmt: bd.cardFeeAmount,
      serviceAmt: bd.cardServiceChargeAmount,
      tipsAmt: bd.cardTipsAmount,
      tipsRecipient,
      manualAdj: bd.cardManualAdjustment,
      manualReason: saleInv.cardAdjustmentReason,
      totalDeduction: bd.cardTotalDeduction,
      netReceived: bd.cardNetAmount,
    };
  })();

  const linkedSaleReturnSummary =
    isSale && saleInv ? erpStore.getReturnedQtySummaryForSale(saleInv) : null;
  const hasLinkedSalesReturn = Boolean(
    linkedSaleReturnSummary && linkedSaleReturnSummary.totalReturnedQty > 0
  );

  /**
   * Exact Document-Specific Titles as required by Step 2:
   * - Sales Invoice -> CASH INVOICE (or SALES RETURN when returned)
   * - Sales Return -> SALES RETURN
   * - Purchase Bill -> PURCHASE BILL
   * - Purchase Return -> PURCHASE RETURN
   * - Daily Cash Closing -> DAILY CASH CLOSING
   * - Warranty -> WARRANTY SHEET
   * - Stock Check -> STOCK CHECK REPORT
   */
  const getHeaderTitle = () => {
    if (isSalesReturn || hasLinkedSalesReturn) return 'SALES RETURN';
    if (isPurchaseReturn) return 'PURCHASE RETURN';
    if (isPurchase) return purInv?.goodsReceiptOnly ? 'GOODS RECEIPT NOTE' : 'PURCHASE BILL';
    if (isDailyCash) {
      const cat = cashRec?.closingCategory;
      if (cat === 'repairing') return 'MOBILE REPAIRING CLOSING';
      if (cat === 'mobile') return 'MOBILE CASH CLOSING';
      if (cat === 'watch') return 'WATCH CASH CLOSING';
      return 'DAILY CASH CLOSING';
    }
    if (isWarrantyDoc || printFormat === 'warranty_a4') return 'WARRANTY SHEET';
    if (isStockCheck) return 'STOCK CHECK REPORT';
    if (isService) return 'DEVICE HANDOVER RECEIPT';
    if (invFormat === 'vat') return 'TAX / VAT INVOICE';
    if (balance > 0.01 && paidAmount <= 0) return 'CREDIT INVOICE';
    return 'CASH INVOICE';
  };

  const getHeaderArabicTitle = () => {
    if (isSalesReturn || hasLinkedSalesReturn) return 'مرتجع مبيعات';
    if (isPurchaseReturn) return 'مرتجع مشتريات';
    if (isPurchase) return 'فاتورة مشتريات';
    if (isDailyCash) return 'إغلاق الصندوق اليومي';
    if (isWarrantyDoc || printFormat === 'warranty_a4') return 'شهادة الضمان';
    if (isStockCheck) return 'تقرير جرد المخزون';
    if (isService) return 'إيصال استلام جهاز';
    if (invFormat === 'vat') return 'فاتورة ضريبية';
    if (balance > 0.01 && paidAmount <= 0) return 'فاتورة آجلة';
    return 'الفاتورة النقدية';
  };

  const isGenericShopPlaceholder = (val?: string | null): boolean => {
    const clean = (val || '').trim().toLowerCase();
    return (
      !clean ||
      clean === 'my erp' ||
      clean === 'my erp shop' ||
      clean === 'my shop erp' ||
      clean === 'shop' ||
      clean === 'all branches' ||
      clean === 'all branches (consolidated)'
    );
  };
  const historicalBranchShopName =
    (isSale ? saleInv?.branchShopName : undefined) ||
    (isPurchase ? purInv?.branchShopName : undefined) ||
    (isService ? srvJob?.branchShopName : undefined) ||
    (isSalesReturn ? salesRet?.branchShopName : undefined) ||
    (isPurchaseReturn ? purRet?.branchShopName : undefined);
  const historicalBranchShopNameAr =
    (isSale ? saleInv?.branchShopNameAr : undefined) ||
    (isPurchase ? purInv?.branchShopNameAr : undefined) ||
    (isSalesReturn ? salesRet?.branchShopNameAr : undefined) ||
    (isPurchaseReturn ? purRet?.branchShopNameAr : undefined);
  const historicalBranchName =
    (isSale ? saleInv?.branchName : undefined) ||
    (isPurchase ? purInv?.branchName : undefined) ||
    (isService ? srvJob?.branchName : undefined) ||
    (isSalesReturn ? salesRet?.branchName : undefined) ||
    (isPurchaseReturn ? purRet?.branchName : undefined) ||
    (isStockCheck ? stockCheckRec?.branchName : undefined);
  const historicalBranchAddress =
    (isSale ? saleInv?.branchAddress : undefined) ||
    (isPurchase ? purInv?.branchAddress : undefined) ||
    (isService ? srvJob?.branchAddress : undefined) ||
    (isSalesReturn ? salesRet?.branchAddress : undefined) ||
    (isPurchaseReturn ? purRet?.branchAddress : undefined);
  const historicalBranchAddressAr =
    (isSale ? saleInv?.branchAddressAr : undefined) ||
    (isPurchase ? purInv?.branchAddressAr : undefined) ||
    (isService ? srvJob?.branchAddressAr : undefined) ||
    (isSalesReturn ? salesRet?.branchAddressAr : undefined) ||
    (isPurchaseReturn ? purRet?.branchAddressAr : undefined);
  const historicalBranchPhone =
    (isSale ? saleInv?.branchPhone : undefined) ||
    (isPurchase ? purInv?.branchPhone : undefined) ||
    (isService ? srvJob?.branchPhone : undefined) ||
    (isSalesReturn ? salesRet?.branchPhone : undefined) ||
    (isPurchaseReturn ? purRet?.branchPhone : undefined);
  const historicalBranchTaxInfo =
    (isSale ? saleInv?.branchTaxInfo : undefined) ||
    (isPurchase ? purInv?.branchTaxInfo : undefined) ||
    (isService ? srvJob?.branchTaxInfo : undefined) ||
    (isSalesReturn ? salesRet?.branchTaxInfo : undefined) ||
    (isPurchaseReturn ? purRet?.branchTaxInfo : undefined);

  // IMMUTABLE HISTORICAL SNAPSHOT PRIORITY:
  // Every bill ALWAYS displays its own recorded historical branch/shop details first.
  // Only if a legacy bill is genuinely missing a snapshot field do we backfill that specific
  // missing field from that bill's own resolvedBranchId (never from an unrelated active branch).
  const cleanHistShopName =
    historicalBranchShopName && !isGenericShopPlaceholder(historicalBranchShopName)
      ? historicalBranchShopName.trim()
      : '';
  const cleanHistBranchName =
    historicalBranchName && !isGenericShopPlaceholder(historicalBranchName)
      ? historicalBranchName.trim()
      : '';
  const liveBranchShopName = resolvedBranch?.shopName?.trim() || resolvedBranch?.name?.trim() || '';
  const liveBranchName = resolvedBranch?.name?.trim() || '';
  const nonGenericGlobalShopName = !isGenericShopPlaceholder(settings.shopNameEn)
    ? settings.shopNameEn.trim()
    : '';
  const receiptShopName =
    cleanHistShopName ||
    cleanHistBranchName ||
    liveBranchShopName ||
    nonGenericGlobalShopName ||
    erpStore.getBranchName(resolvedBranchId);
  const branchTitle =
    cleanHistBranchName ||
    liveBranchName ||
    erpStore.getBranchName(resolvedBranchId);
  // Customer bills & receipts print Shop Name, Address, and Mobile Number only (no duplicate branch subtitle line)
  const showBranchSubtitle = false;
  const branchAddressLine =
    historicalBranchAddress?.trim() ||
    resolvedBranch?.address?.trim() ||
    settings.addressEn ||
    '';
  const rawBranchAddressAr =
    historicalBranchAddressAr?.trim() ||
    resolvedBranch?.addressAr?.trim() ||
    (branchAddressLine ? resolveTranslatedName(branchAddressLine, 'ar') : '');
  const branchAddressAr =
    rawBranchAddressAr && rawBranchAddressAr.trim() !== branchAddressLine.trim()
      ? rawBranchAddressAr.trim()
      : '';
  const branchPhoneLine =
    historicalBranchPhone?.trim() ||
    resolvedBranch?.phone?.trim() ||
    settings.phone ||
    '';
  const branchTaxLine = resolvedBranch
    ? (resolvedBranch.taxGstNumber?.trim() || '')
    : (historicalBranchTaxInfo?.trim() || '');
  const shopNameMatchesLiveBranch =
    Boolean(liveBranchShopName) &&
    receiptShopName.trim().toLowerCase() === liveBranchShopName.trim().toLowerCase();
  const shopArabicName =
    historicalBranchShopNameAr?.trim() ||
    (shopNameMatchesLiveBranch && resolvedBranch?.shopNameAr?.trim()) ||
    resolveTranslatedName(receiptShopName, 'ar') ||
    (shopNameMatchesLiveBranch && settings.shopNameAr && !isGenericShopPlaceholder(settings.shopNameEn)
      ? settings.shopNameAr
      : receiptShopName);

  const currentParty =
    isPurchase && purInv
      ? erpStore.parties.find((p) => p.id === purInv.partyId)
      : isSale && saleInv
      ? erpStore.parties.find((p) => p.id === saleInv.customerId)
      : isService && srvJob
      ? erpStore.parties.find((p) => p.phone === srvJob.customerPhone || p.name === srvJob.customerName)
      : undefined;

  const totalBalanceDisplay =
    isPurchase && purInv
      ? Math.max(
          currentParty && currentParty.currentBalance < 0 ? Math.abs(currentParty.currentBalance) : 0,
          (purInv.supplierPreviousOutstanding || 0) + (purInv.goodsReceiptOnly ? 0 : balance)
        )
      : isSale
      ? currentParty
        ? Math.max(Math.abs(currentParty.currentBalance), balance)
        : balance
      : balance;

  const conv = (qarVal: number) => erpStore.convertFromBaseQar(qarVal, currency);
  const purSubtotalQr =
    purInv && canSeePurchaseCost ? purInv.supplierCostInQr ?? purInv.subtotal * (purInv.exchangeRate || 1) : 0;
  const purExpenses = purInv && canSeePurchaseCost ? purInv.additionalExpenses || 0 : 0;
  const subtotalDisplay = isPurchase
    ? purSubtotalQr
    : isService || isSalesReturn || isPurchaseReturn || isDailyCash || isWarrantyDoc || isStockCheck
    ? grandTotal
    : conv(saleInv?.subtotal || grandTotal);

  const discountDisplay = isPurchase ? (canSeePurchaseCost ? discount : 0) : conv(discount);
  const grandTotalDisplay = isPurchase ? grandTotal : conv(grandTotal);
  const totalBalanceInCurrency = isPurchase ? totalBalanceDisplay : conv(totalBalanceDisplay);

  const totalQtySum = isService
    ? 1
    : isDailyCash
    ? items.length
    : items.reduce((s, item) => s + (Number(item.quantity) || 0), 0);

  const labels = getSecondaryInvoiceLabels(secondaryLang);

  // Build ESC/POS payload for Epson TM-U220 (supports Customer Copy, Shop Copy, or Dual-Copy with auto-cut)
  const buildCurrentEscPosDocument = (modeOverride?: InvoiceCopyMode) => {
    const activeCopyMode = modeOverride || printCopyMode;
    const basePayload = {
      shopNameEn: receiptShopName,
      shopNameAr: secondaryLang !== 'none' ? shopArabicName : undefined,
      branchAddress: [showBranchSubtitle ? branchTitle : '', branchAddressLine].filter(Boolean).join(' - '),
      branchAddressAr: secondaryLang !== 'none' && branchAddressAr ? branchAddressAr : undefined,
      branchPhone: branchPhoneLine,
      crNumber: branchTaxLine,
      documentTitleEn: getHeaderTitle(),
      documentTitleAr: secondaryLang !== 'none' ? getHeaderArabicTitle() : undefined,
      documentNumber: invoiceNumber || 'INV-001',
      dateStr: formatSlashDate(invoiceDate),
      timeStr: isSale ? (originalSaleTimeDisplay || undefined) : undefined,
      partyLabel: isPurchase || isPurchaseReturn ? 'Supp' : 'Cust',
      partyName: partyName || 'CASH CUSTOMER',
      partyPhone: partyPhone || '',
      staffName: employeeName || '',
      currency,
      items: items.map((it) => {
        const unitPriceDisp = isPurchase
          ? canSeePurchaseCost
            ? it.unitCost ?? it.unitPrice * (purInv?.exchangeRate || 1)
            : 0
          : conv(it.unitPrice);
        const totalDisp = isPurchase
          ? Number((unitPriceDisp * it.quantity).toFixed(2))
          : conv(it.total);
        const secName = resolveTranslatedName(
          it.nameEn,
          secondaryLang === 'none' ? 'ar' : secondaryLang,
          it.translations,
          it.nameSecondary || it.localName
        );
        const resolvedCatMob = it.itemId ? erpStore.mobilePhones.find((m) => m.id === it.itemId) : undefined;
        const resolvedCatWat = !resolvedCatMob && it.itemId ? erpStore.watches.find((w) => w.id === it.itemId) : undefined;
        const resolvedCatAcc = !resolvedCatMob && !resolvedCatWat && it.itemId ? erpStore.accessories.find((a) => a.id === it.itemId) : undefined;
        const resolvedNameWithSpec = isStockCheck
          ? it.nameEn
          : formatProductDisplayName(
              it.nameEn,
              it.ram || resolvedCatMob?.ram || resolvedCatWat?.ram || resolvedCatAcc?.ram,
              it.storage || resolvedCatMob?.storage || resolvedCatWat?.storage || resolvedCatAcc?.storage,
              resolvedCatMob?.storageRam,
              ' / ',
              resolvedCatMob?.model || (it as any).model
            );
        return {
          nameEn: /[\u0600-\u06FF]/.test(resolvedNameWithSpec) ? resolvedNameWithSpec : resolvedNameWithSpec.toUpperCase(),
          nameAr: secondaryLang !== 'none' ? secName : undefined,
          quantity: it.quantity,
          unit: it.unit || 'PCS',
          unitPrice: unitPriceDisp,
          total: totalDisp,
          imeiOrSerial: it.imei1 || it.serialNumber,
          warranty: !isPurchase && it.warranty ? it.warranty : undefined,
        };
      }),
      totalQty: totalQtySum,
      subTotal: subtotalDisplay,
      discount: discountDisplay,
      grandTotal: grandTotalDisplay,
      paidAmount: isPurchase ? paidAmount : conv(paidAmount),
      balanceDue: totalBalanceInCurrency,
      paymentMethod,
      footerText: printerCfg.footerText || epsonCfg.footerText || 'Thank you & visit again',
      reprintFooter: (() => {
        if (!isSale || !saleInv) return undefined;
        const freshReprint = getSalesReprintFooterInfo(
          saleInv.createdAt,
          saleInv.saleDate,
          saleInv.invoiceTime || saleInv.saleTime,
          new Date(),
          saleInv.id
        );
        return freshReprint.isReprint
          ? { label: 'REPRINT', timestamp: freshReprint.reprintTimestampText }
          : undefined;
      })(),
    };

    const escPosCfg = {
      ...epsonCfg,
      paperWidthMm: printFormat === 'thermal58' ? 57.5 : epsonCfg.paperWidthMm,
      boldEnabled: billBold,
      fontSizePx: billFontSizePx,
      bilingualArabicEnglish: secondaryLang !== 'none',
    };

    if (hasCardPayment && cardBreakdown) {
      const customerPayload = {
        ...basePayload,
        copyLabel: 'CUSTOMER COPY',
        customerCardPayment: {
          cardSwiped: conv(cardBreakdown.gross),
          cashPaid: cardBreakdown.cashPart > 0 ? conv(cardBreakdown.cashPart) : 0,
          totalGiven: conv(cardBreakdown.totalTaken),
        },
        cardBreakdown: undefined,
      };
      const shopPayload = {
        ...basePayload,
        copyLabel: 'SHOP COPY',
        customerCardPayment: undefined,
        cardBreakdown: {
          gross: conv(cardBreakdown.gross),
          cashPart: conv(cardBreakdown.cashPart),
          totalTaken: conv(cardBreakdown.totalTaken),
          feePct: cardBreakdown.feePct,
          feeAmt: conv(cardBreakdown.feeAmt),
          serviceAmt: conv(cardBreakdown.serviceAmt),
          tipsAmt: conv(cardBreakdown.tipsAmt),
          tipsRecipient: cardBreakdown.tipsRecipient,
          manualAdj: conv(cardBreakdown.manualAdj),
          totalDeduction: conv(cardBreakdown.totalDeduction),
          netReceived: conv(cardBreakdown.netReceived),
        },
      };

      if (activeCopyMode === 'both') {
        return buildEpsonTmU220DualCopyEscPosDocument(customerPayload, shopPayload, escPosCfg);
      }
      if (activeCopyMode === 'shop') {
        return buildEpsonTmU220EscPosDocument(shopPayload, escPosCfg);
      }
      return buildEpsonTmU220EscPosDocument(customerPayload, escPosCfg);
    }

    return buildEpsonTmU220EscPosDocument(basePayload, escPosCfg);
  };

  const handleDispatchRawEscPos = async (modeOverride?: InvoiceCopyMode) => {
    const activeCopyMode = modeOverride || printCopyMode;
    if (epsonCfg.connectionMode === 'browser_driver') {
      triggerPrintWithCopyMode(activeCopyMode, false);
      return;
    }
    if (hasCardPayment && activeCopyMode === 'both') {
      // Print Customer Copy and Shop Copy as two completely separate ESC/POS jobs (never combined together)
      setEscPosStatusToast(t('Printing 1/2: Customer Copy...'));
      const custDoc = buildCurrentEscPosDocument('customer');
      const res1 = await dispatchEpsonTmU220EscPos(custDoc.bytes, epsonCfg);
      if (!res1.ok) {
        setEscPosStatusToast(res1.message);
        window.setTimeout(() => setEscPosStatusToast(null), 4000);
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 450));
      setEscPosStatusToast(t('Printing 2/2: Shop Copy...'));
      const shopDoc = buildCurrentEscPosDocument('shop');
      const res2 = await dispatchEpsonTmU220EscPos(shopDoc.bytes, epsonCfg);
      setEscPosStatusToast(res2.ok ? t('Customer Copy & Shop Copy printed separately.') : res2.message);
      window.setTimeout(() => setEscPosStatusToast(null), 4000);
      return;
    }
    const docData = buildCurrentEscPosDocument(activeCopyMode);
    const res = await dispatchEpsonTmU220EscPos(docData.bytes, epsonCfg);
    setEscPosStatusToast(res.message);
    window.setTimeout(() => setEscPosStatusToast(null), 4000);
  };

  // Zero file downloads: receipt prints directly via browser driver or native ESC/POS hardware link

  const epson76PaperW = epsonCfg.paperWidthMm || 76;
  const thermalLineSpacing = printerCfg.thermalLineSpacing || 1.38;
  const thermalPageH =
    printerCfg.thermalPageHeightMm && printerCfg.thermalPageHeightMm > 0
      ? `${printerCfg.thermalPageHeightMm}mm`
      : 'auto';
  const isThermalPrintFormat =
    printFormat === 'thermal58' || printFormat === 'thermal76' || printFormat === 'thermal80';
  const activeRollWidthMm =
    printFormat === 'thermal58' ? 58 : printFormat === 'thermal80' ? 80 : epson76PaperW;
  const thermalMetrics = computeReceiptPrintMetrics(activeRollWidthMm, activeReceiptAdj, thermalPageH);

  const dynamicPageCss = isThermalPrintFormat
    ? thermalMetrics.pageCss
    : printFormat === 'half'
    ? `size: A5 portrait; margin: ${printerCfg.marginTopMm || 5}mm ${printerCfg.marginRightMm || 5}mm ${
        printerCfg.marginBottomMm || 5
      }mm ${printerCfg.marginLeftMm || 5}mm;`
    : `size: A4 portrait; margin: ${printerCfg.marginTopMm || 5}mm ${printerCfg.marginRightMm || 5}mm ${
        printerCfg.marginBottomMm || 5
      }mm ${printerCfg.marginLeftMm || 5}mm;`;
  const dynamicPageRule = `@page { ${dynamicPageCss} }`;

  const effectiveThermalFontSizePx = isThermalPrintFormat
    ? Number((billFontSizePx * thermalMetrics.autoFontScale).toFixed(2))
    : billFontSizePx;

  // Receipt lines carry fixed Tailwind sizes; scale them with the Font control (14px = 100%)
  // and the active roll width's Auto-Fit scale (58mm ~0.76x, 76mm ~0.90x, 80mm 1.00x).
  const scaledReceiptTextCss = Array.from(
    new Set([7, 7.5, 8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13, 14, 15, 16, 18])
  )
    .map((px) => {
      const escaped = String(px).replace('.', '\\.');
      return `[class*="print-receipt-"] .text-\\[${escaped}px\\] { font-size: ${((px * effectiveThermalFontSizePx) / 14).toFixed(2)}px !important; }`;
    })
    .concat(
      ([['xs', 12], ['sm', 14], ['base', 16]] as const).map(
        ([name, px]) =>
          `[class*="print-receipt-"] .text-${name} { font-size: ${((px * effectiveThermalFontSizePx) / 14).toFixed(2)}px !important; }`
      )
    )
    .join('\n');

  const thermalPrintFontCss = isThermalPrintFormat
    ? `
      .print-receipt-58mm, .print-receipt-76mm, .print-receipt-80mm {
        font-size: ${effectiveThermalFontSizePx}px !important;
        ${billBold ? 'font-weight: 700 !important;' : ''}
        padding-top: ${printerCfg.headerSpacingMm ?? epsonCfg.headerSpacingMm ?? 1.5}mm !important;
      }
      ${
        billBold
          ? `.print-receipt-58mm *:not(svg):not(svg *):not(img), .print-receipt-76mm *:not(svg):not(svg *):not(img), .print-receipt-80mm *:not(svg):not(svg *):not(img) { font-weight: 700 !important; }`
          : ''
      }
      ${scaledReceiptTextCss}
    `
    : '';

  const liveActiveBillFontCss = `
    [data-erp-print-surface="true"]:not(.barcode-sticker),
    [data-erp-print-surface="true"]:not(.barcode-sticker) *:not([dir="rtl"]) {
      font-family: ${activePrintFontStack} !important;
    }
    [data-erp-print-surface="true"]:not(.barcode-sticker) [dir="rtl"] {
      font-family: 'Noto Sans Arabic', ${activePrintFontStack} !important;
    }
    [data-erp-bill-bold="true"],
    [data-erp-bill-bold="true"] *:not(svg):not(svg *):not(img) {
      font-weight: 700 !important;
    }
  `;

  const triggerPrintWithCopyMode = (
    mode: InvoiceCopyMode,
    testFlag = false,
    onAfterSinglePrint?: () => void
  ) => {
    // When "Both Copies" is selected on a Card invoice, print Customer Copy FIRST as a single job,
    // then print Shop Copy SECOND as a separate job (NEVER combined together on one receipt/page).
    if (hasCardPayment && mode === 'both' && !testFlag) {
      if (
        isThermalPrintFormat &&
        (epsonCfg.connectionMode === 'lan_tcp' || epsonCfg.connectionMode === 'wifi_tcp')
      ) {
        void handleDispatchRawEscPos('both');
        return;
      }
      setEscPosStatusToast(t('Printing 1/2: Customer Copy...'));
      triggerPrintWithCopyMode('customer', false, () => {
        window.setTimeout(() => {
          setEscPosStatusToast(t('Printing 2/2: Shop Copy...'));
          triggerPrintWithCopyMode('shop', false, () => {
            setPrintCopyMode('both');
            setEscPosStatusToast(t('Customer Copy & Shop Copy printed separately.'));
            window.setTimeout(() => setEscPosStatusToast(null), 4000);
          });
        }, 400);
      });
      return;
    }

    setIsTestPrint(testFlag);
    setPrintCopyMode(mode);
    setReprintNow(new Date());
    if (!testFlag && printFormat !== 'warranty_a4' && !isStockCheck) {
      recordLastUsedPrinter('bill', {
        printerName: billProfile.printerName,
        paperSize: modalFormatToPaperSize(printFormat),
      });
    }
    // When LAN or Wi-Fi Raw TCP is configured for thermal receipts, route main Print button directly
    // through Epson TM-U220 ESC/POS TCP Port 9100 (zero dialog; stops with clear error if offline/wrong IP).
    if (
      isThermalPrintFormat &&
      (epsonCfg.connectionMode === 'lan_tcp' || epsonCfg.connectionMode === 'wifi_tcp')
    ) {
      void handleDispatchRawEscPos(mode);
      return;
    }
    const thermalExtra = `
      .dual-copy-page-break {
        page-break-before: always !important;
        break-before: page !important;
      }
      ${thermalMetrics.printExtraCss}
      ${thermalPrintFontCss}
    `;
    const standardExtra = `
      html, body {
        width: 100% !important;
        max-width: 100% !important;
        overflow-x: hidden !important;
        box-sizing: border-box !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      .print-invoice-a4, .print-invoice-half, .a4-warranty-sheet {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 auto !important;
        padding: 2mm !important;
        box-shadow: none !important;
        border: none !important;
        border-radius: 0 !important;
        box-sizing: border-box !important;
        overflow-x: hidden !important;
      }
      .print-invoice-a4 .overflow-x-auto,
      .print-invoice-half .overflow-x-auto,
      .a4-warranty-sheet .overflow-x-auto {
        overflow: visible !important;
        max-width: 100% !important;
      }
      .print-invoice-a4 table,
      .print-invoice-half table,
      .a4-warranty-sheet table {
        width: 100% !important;
        max-width: 100% !important;
        table-layout: auto !important;
        border-collapse: collapse !important;
      }
      .print-invoice-a4 td, .print-invoice-a4 th,
      .print-invoice-half td, .print-invoice-half th,
      .a4-warranty-sheet td, .a4-warranty-sheet th {
        overflow-wrap: anywhere !important;
        word-break: break-word !important;
      }
      .dual-copy-page-break {
        page-break-before: always !important;
        break-before: page !important;
      }
    `;
    const matchesBillProfilePaper = isThermalPrintFormat
      ? billProfile.paperSize === '76mm' ||
        billProfile.paperSize === '80mm' ||
        billProfile.paperSize === '58mm'
      : modalFormatToPaperSize(printFormat) === billProfile.paperSize;
    const useSilentElectronPrint = Boolean(epsonCfg.silentPrint && matchesBillProfilePaper);

    window.setTimeout(() => {
      printElementInHiddenIframe(printableAreaRef.current, {
        title: `${invoiceNumber || 'Document'}-${getHeaderTitle()}-${hasCardPayment ? `${mode}-` : ''}${printFormat}`,
        printerName: billProfile.printerName,
        dir: 'ltr',
        pageCss: dynamicPageCss,
        extraCss: isThermalPrintFormat ? thermalExtra : standardExtra,
        silent: useSilentElectronPrint,
        strictSilentPrinter: useSilentElectronPrint,
        onAfterPrint: onAfterSinglePrint,
        onSilentPrintError: useSilentElectronPrint
          ? (err) => {
              setEscPosStatusToast(
                err.error ||
                  `Printer "${billProfile.printerName}" not found. Print cancelled to prevent wrong printer output.`
              );
              window.setTimeout(() => setEscPosStatusToast(null), 6000);
            }
          : undefined,
      });
    }, 90);
  };

  livePrintActionsRef.current = {
    dispatch: handleDispatchRawEscPos,
    browserPrint: triggerPrintWithCopyMode,
  };

  const itemLines = items
    .slice(0, 15)
    .map((i) => `- ${i.nameEn} x${i.quantity} (${erpStore.formatMoney(i.total, currency)})`)
    .join('\n');
  const waSummaryText = `*${receiptShopName}*${showBranchSubtitle ? ` (${branchTitle})` : ''}\n*${getHeaderTitle()}*: *${invoiceNumber}*\nDate: ${invoiceDate}\nParty: ${
    partyName || 'Cash Customer'
  }\n${itemLines}\n*Total:* ${erpStore.formatMoney(grandTotal, currency)}\nThank you!`;
  const resolvedPdfFormat: PrintPageFormat =
    printFormat === 'half'
      ? 'a5'
      : printFormat === 'thermal58'
      ? 'thermal58'
      : printFormat === 'thermal76'
      ? 'thermal76'
      : printFormat === 'thermal80'
      ? 'thermal80'
      : 'a4';

  const rowCount = isService && items.length === 0 ? 1 : items.length;
  const targetA4Rows = printFormat === 'half' ? 6 : 12;
  const blankFillerRowsCount = Math.max(0, targetA4Rows - rowCount);

  const handleSaveFormatAsBranchDefault = () => {
    if (!resolvedBranch) return;
    const isThermal = printFormat === 'thermal58' || printFormat === 'thermal76' || printFormat === 'thermal80';
    const nextWidth: 58 | 76 | 80 = printFormat === 'thermal58' ? 58 : printFormat === 'thermal80' ? 80 : 76;
    const nextPaper: BranchPrinterConfig['defaultPaperSize'] =
      printFormat === 'thermal58'
        ? '58mm'
        : printFormat === 'thermal80'
        ? '80mm'
        : printFormat === 'thermal76'
        ? '76mm'
        : printFormat === 'half'
        ? 'HALF_A4'
        : 'A4';
    erpStore.saveBranchPrinterConfig(
      resolvedBranch.id,
      {
        printerConfig: {
          ...printerCfg,
          defaultPaperSize: nextPaper,
          thermalEnabled: isThermal ? true : printerCfg.thermalEnabled,
          thermalWidthMm: isThermal ? nextWidth : printerCfg.thermalWidthMm,
          fontSizePx: billFontSizePx,
          boldThermalText: billBold,
        },
      },
      currentUser?.name || resolvedBranch.managerName || 'Admin',
      currentUser?.role || 'branch_admin'
    );
    setSavedDefaultToast(true);
    setTimeout(() => setSavedDefaultToast(false), 2200);
  };

  const footerNoteText = printerCfg.footerText || epsonCfg.footerText || 'Thank you & visit again';

  const modalContent = (
    <div
      className={
        quickPrintDirect
          ? 'print-overlay-wrapper fixed -left-[9999px] top-0 opacity-0 pointer-events-none z-[-1]'
          : 'print-overlay-wrapper fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4 overflow-y-auto'
      }
      dir="ltr"
    >
      <style>{`${liveActiveBillFontCss} ${isThermalPrintFormat ? scaledReceiptTextCss : ''} @media print { ${dynamicPageRule} ${liveActiveBillFontCss} ${isThermalPrintFormat ? `${thermalMetrics.printExtraCss} ${thermalPrintFontCss}` : ''} }`}</style>
      <div className="print-overlay-card bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-4xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden my-auto">
        {/* Top Toolbar (No Print) */}
        <div
          dir={dir}
          className="no-print flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-300 dark:border-slate-700 flex-wrap">
              {(['a4', 'half', 'warranty_a4', 'thermal76', 'thermal80', 'thermal58'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => {
                    setPrintFormat(fmt);
                    if (fmt !== 'warranty_a4' && !isStockCheck) {
                      recordLastUsedPrinter('bill', {
                        printerName: billProfile.printerName,
                        paperSize: modalFormatToPaperSize(fmt),
                      });
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap shrink-0 transition ${
                    printFormat === fmt
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {fmt === 'a4'
                    ? t('A4 Sheet')
                    : fmt === 'half'
                    ? t('A5 / Half-A4')
                    : fmt === 'warranty_a4'
                    ? t('Warranty 2-Copy')
                    : fmt === 'thermal76'
                    ? `${epson76PaperW}mm TM-U220`
                    : fmt === 'thermal80'
                    ? t('80mm POS')
                    : t('58mm (57.5mm)')}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSaveFormatAsBranchDefault}
              className="px-2.5 py-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-bold hover:border-cyan-500 transition"
              title={t('Save currently selected paper size as default for this branch')}
            >
              {savedDefaultToast ? `✓ ${t('Saved Branch Default')}` : t('Set Branch Default')}
            </button>

            <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-xl px-2 py-1">
              <span className="text-slate-600 dark:text-slate-400 font-semibold whitespace-nowrap">
                {t('Font')}:
              </span>
              <select
                data-erp-direct-font-select="true"
                aria-label={t('Bill Font')}
                value={activePrintFontName}
                onChange={(e) => handleDirectPrintFontChange(e.target.value as PrintFontName)}
                style={{ fontFamily: activePrintFontStack }}
                className="bg-transparent text-slate-900 dark:text-white font-bold text-[11px] outline-none cursor-pointer pr-1"
                title={t('Change Bill Font Style (applies live & on print)')}
              >
                {PRINT_FONT_OPTIONS.map((fontOpt) => (
                  <option
                    key={fontOpt}
                    value={fontOpt}
                    style={{ fontFamily: PRINT_FONT_STACKS[fontOpt] }}
                  >
                    {PRINT_FONT_LABELS[fontOpt]}
                  </option>
                ))}
              </select>
            </div>

            {isThermalPrintFormat && (
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-700 rounded-xl px-2.5 py-1">
                <span className="text-slate-600 dark:text-slate-400 font-semibold whitespace-nowrap">
                  {t('Size')}:
                </span>
                <input
                  type="range"
                  min={11}
                  max={20}
                  step={1}
                  value={billFontSizePx}
                  onChange={(e) => setBillFontSizePx(Math.max(11, Math.min(20, Number(e.target.value) || 14)))}
                  className="w-16 accent-cyan-600 cursor-pointer"
                  aria-label={t('Bill Font Size')}
                />
                <span className="font-mono font-black text-cyan-700 dark:text-cyan-300 w-9 text-center ltr-keep">
                  {billFontSizePx}px
                </span>
                <button
                  type="button"
                  onClick={() => setBillBold((b) => !b)}
                  className={`px-2 py-0.5 rounded-lg border font-black text-[11px] transition ${
                    billBold
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-600 dark:border-cyan-600'
                      : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                  title={t('Toggle Bold Thermal Bill Text')}
                >
                  B
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowPrintFitPanel((v) => !v)}
              className={`px-2.5 py-1 rounded-xl border font-bold text-[11px] flex items-center gap-1 transition whitespace-nowrap ${
                showPrintFitPanel
                  ? 'bg-cyan-600 text-white border-cyan-600'
                  : 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700 hover:bg-cyan-100'
              }`}
              title={t('Global Receipt Width, Font, Darkness, Scale & Margin Adjustment (All Branches)')}
            >
              <Sliders className="w-3 h-3" />
              <span>{t('Print Fit')}</span>
              <span className="text-[10px] opacity-80 ltr-keep">({activePrintFontName} · D{printDarknessLevel})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(printFormat === 'thermal76' || printFormat === 'thermal58' || printFormat === 'thermal80') &&
              epsonCfg.connectionMode !== 'browser_driver' && (
                <button
                  type="button"
                  onClick={() => handleDispatchRawEscPos()}
                  className="flex items-center gap-1 px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-semibold whitespace-nowrap shrink-0 transition"
                  title="Send native ESC/POS commands directly to Epson TM-U220"
                >
                  <Terminal className="w-3.5 h-3.5" /> ESC/POS
                </button>
              )}

            <button
              type="button"
              onClick={() => triggerPrintWithCopyMode(printCopyMode, true)}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-xl font-bold whitespace-nowrap shrink-0 transition"
              title={t('Run a Test Print with current branch paper margin & font settings')}
            >
              <CheckSquare className="w-3.5 h-3.5" /> {t('Test Print')}
            </button>

            <DocumentActionBar
              targetRef={printableAreaRef}
              documentData={invoice as unknown as Record<string, unknown>}
              renderingType={printFormat}
              documentNumber={invoiceNumber}
              branchName={branchTitle}
              documentTitle={getHeaderTitle()}
              pdfFormat={resolvedPdfFormat}
              thermalWidthMm={epson76PaperW}
              whatsappPhone={waNumber}
              onUpdateWhatsappPhone={setWaNumber}
              showWhatsappPhoneInput={true}
              whatsappMessage={waSummaryText}
              onPrint={() => {
                if (hasCardPayment) {
                  setShowCardCopyPrompt(true);
                } else {
                  triggerPrintWithCopyMode('customer', false);
                }
              }}
              printLabel={
                hasCardPayment
                  ? printCopyMode === 'both'
                    ? t('Print Both (Separate)')
                    : printCopyMode === 'shop'
                    ? t('Print Shop Copy')
                    : t('Print Customer Copy')
                  : t('Print')
              }
            />

            <button
              type="button"
              data-erp-direct-whatsapp-bill-btn="true"
              onClick={() => {
                const digits = String(waNumber || '').replace(/[^0-9]/g, '');
                const url = digits
                  ? `https://wa.me/${digits}?text=${encodeURIComponent(waSummaryText)}`
                  : `https://wa.me/?text=${encodeURIComponent(waSummaryText)}`;
                window.open(url, '_blank', 'noopener,noreferrer');
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm flex items-center gap-1.5 whitespace-nowrap"
              title={waNumber ? `Send bill to WhatsApp (${waNumber})` : t('Send bill on WhatsApp')}
            >
              <span>WhatsApp Bill</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ATM / POS Card Copy Selector (Customer Copy / Shop Copy / Both Separate) */}
        {hasCardPayment && (
          <div
            dir={dir}
            className="no-print px-4 sm:px-5 py-2 bg-indigo-50/95 dark:bg-indigo-950/50 border-b border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-wide text-[11px]">
                {t('ATM / POS Card Copy')}:
              </span>
              <div className="inline-flex flex-wrap bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-indigo-300 dark:border-indigo-700">
                {(
                  [
                    { id: 'customer' as const, label: t('Customer Copy') },
                    { id: 'shop' as const, label: t('Shop Copy') },
                    { id: 'both' as const, label: t('Both (Separate)') },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPrintCopyMode(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                      printCopyMode === opt.id
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {printCopyMode === 'both' && (
              <span className="text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                {t('Prints Customer Copy first, then Shop Copy separately')}
              </span>
            )}
          </div>
        )}

        {/* Card Copy Print Choice Popup (Customer Copy / Shop Copy / Both Separate) */}
        {hasCardPayment && showCardCopyPrompt && (
          <div
            className="no-print fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
            onClick={() => setShowCardCopyPrompt(false)}
          >
            <div
              dir={dir}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {t('Select Card Receipt Print Copy')}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('Choose single copy or print both separately')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCardCopyPrompt(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCardCopyPrompt(false);
                    triggerPrintWithCopyMode('customer', false);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-900 dark:text-indigo-100 font-bold text-xs text-start flex items-center justify-between transition"
                >
                  <span>1. {t('Customer Copy (Single)')}</span>
                  <span className="text-[10px] font-semibold opacity-75">{t('1 Print')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCardCopyPrompt(false);
                    triggerPrintWithCopyMode('shop', false);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-100 font-bold text-xs text-start flex items-center justify-between transition"
                >
                  <span>2. {t('Shop Copy (Single)')}</span>
                  <span className="text-[10px] font-semibold opacity-75">{t('1 Print')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCardCopyPrompt(false);
                    triggerPrintWithCopyMode('both', false);
                  }}
                  className="w-full px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs text-start flex items-center justify-between shadow-sm transition"
                >
                  <span>3. {t('Both Copies (Separate)')}</span>
                  <span className="text-[10px] font-semibold opacity-90">{t('Customer → Shop')}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowCardCopyPrompt(false)}
                className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition"
              >
                {t('Cancel')}
              </button>
            </div>
          </div>
        )}

        {/* Branch printer & saved device profile indicator */}
        <div
          dir={dir}
          className="no-print px-4 sm:px-5 py-2 bg-slate-100 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 space-y-1.5"
        >
          <PrinterProfileIndicatorBar
            kind="bill"
            branchId={resolvedBranchId}
            currentUser={currentUser}
            activePaperLabel={
              printFormat === 'a4'
                ? 'A4'
                : printFormat === 'half'
                ? 'A5 / Half-A4'
                : printFormat === 'warranty_a4'
                ? 'Warranty A4'
                : printFormat === 'thermal58'
                ? '58mm'
                : printFormat === 'thermal80'
                ? '80mm'
                : `${epson76PaperW}mm`
            }
            compact
            onProfileApplied={(prof) => {
              const bp = prof as BillPrinterProfile;
              if (!isWarrantyDoc && !isStockCheck) {
                setPrintFormat(paperSizeToModalFormat(bp.paperSize) as PrintModalFormat);
              }
            }}
          />
          <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              {t('Document')}: <strong className="text-cyan-700 dark:text-cyan-400">{getHeaderTitle()}</strong> •{' '}
              {t('Branch')}: <strong className="text-slate-900 dark:text-white">{branchTitle}</strong> •{' '}
              {t('TM-U220')}:{' '}
              <strong>
                {epsonCfg.paperWidthMm}mm / {epsonCfg.hardwareFont === 'FONT_B' ? 'Font B (7x9)' : 'Font A (9x9)'}
              </strong>
              {isSale && saleInv && (
                <span className="ltr-keep">
                  {' '}• {t('Bill Time')}:{' '}
                  <strong className="text-slate-900 dark:text-white tabular-nums">
                    {formatInvoiceTimestamp(saleInv.createdAt, saleInv.saleDate, saleInv.invoiceTime || saleInv.saleTime)}
                  </strong>
                </span>
              )}
              {isPurchase && purInv && (
                <span className="ltr-keep">
                  {' '}• {t('Purchase Time')}:{' '}
                  <strong className="text-slate-900 dark:text-white tabular-nums">
                    {formatInvoiceTimestamp(purInv.createdAt, purInv.purchaseDate, purInv.purchaseTime)}
                  </strong>
                </span>
              )}
              {isStockCheck && (
                <span className="ml-2 text-emerald-700 dark:text-emerald-400 font-bold">
                  • READ-ONLY REPORT (Stock Quantities Protected)
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              {escPosStatusToast && (
                <span className="px-2 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-200 font-bold">
                  {escPosStatusToast}
                </span>
              )}
              {isTestPrint && (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">
                  {t('TEST PRINT MODE ACTIVE')}
                </span>
              )}
            </div>
          </div>
          {showPrintFitPanel && (
            <div className="pt-1">
              <GlobalReceiptPrintAdjustmentControl
                compact
                currentUser={currentUser}
                activeRollWidthMm={activeRollWidthMm}
                onDraftChange={setLiveReceiptAdjDraft}
              />
            </div>
          )}
        </div>

        {/* Printable Canvas — Pure White #FFFFFF, Unbroken Full-Height Preview */}
        <div className="print-overlay-body flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto bg-white flex justify-center items-start" dir="ltr">
          {printFormat === 'warranty_a4' ? (
            <div
              ref={printableAreaRef}
              data-erp-print-surface="true"
              className="erp-common-print-doc a4-warranty-sheet bg-white text-slate-900 border border-slate-300 w-full max-w-[210mm] h-fit shrink-0 p-4 space-y-3"
              style={{ fontFamily: activePrintFontStack }}
              dir="ltr"
            >
              {(['CUSTOMER COPY', 'SHOP / WARRANTY PROVIDER COPY'] as const).map((copyLabel, copyIdx) => {
                const primaryItem = items[0];
                const productTitle =
                  isService && srvJob
                    ? `${srvJob.brand} ${srvJob.model} (${srvJob.problemDescription})`
                    : primaryItem
                    ? primaryItem.nameEn
                    : 'Warranty Product';
                const productSecTitle = resolveTranslatedName(
                  productTitle,
                  secondaryLang,
                  undefined,
                  primaryItem?.nameSecondary || primaryItem?.localName
                );
                const serialOrImei =
                  isService && srvJob
                    ? srvJob.imeiOrSerial || srvJob.imei2 || srvJob.jobNumber
                    : primaryItem?.imei1 || primaryItem?.serialNumber || primaryItem?.barcode || invoiceNumber || '—';
                const warrantyPeriodText =
                  isService && srvJob
                    ? srvJob.warrantyDetails || settings.defaultWarrantyPeriod || '1 Year'
                    : primaryItem?.warranty || settings.defaultWarrantyPeriod || '1 Year';
                const expiryFormatted = computeWarrantyExpiryDate(invoiceDate, warrantyPeriodText);
                const shopSecName =
                  secondaryLang === 'ar' ? shopArabicName : resolveTranslatedName(receiptShopName, secondaryLang);

                return (
                  <React.Fragment key={copyLabel}>
                    <div className="a4-warranty-half border border-slate-800 p-4 rounded-sm flex flex-col justify-between gap-2.5 bg-white text-black font-normal leading-relaxed">
                      <div className="flex items-start justify-between border-b border-slate-800 pb-2 gap-3">
                        <div className="flex items-center gap-2.5">
                          {documentLogoUrl && (
                            <img
                              src={documentLogoUrl}
                              alt={receiptShopName}
                              className="w-10 h-10 object-contain border border-slate-300 p-0.5 shrink-0"
                            />
                          )}
                          <div>
                            <div className="text-sm font-semibold uppercase text-[#781239] leading-tight">
                              {receiptShopName}
                            </div>
                            {secondaryLang !== 'none' && shopSecName && shopSecName !== receiptShopName && (
                              <div className="text-xs font-medium text-[#781239]" dir={labels.dir}>
                                {shopSecName}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-700 font-mono font-normal">
                              {showBranchSubtitle ? `${branchTitle} · ` : ''}{branchAddressLine}{branchPhoneLine ? ` · Tel: ${branchPhoneLine}` : ''}{' '}
                              {branchTaxLine ? `· ${getCountryRulesForCurrency(settings.currency).printRegLabel}: ${branchTaxLine}` : ''}
                              {getCountryRulesForCurrency(settings.currency).printTaxLabel && settings.vatNumber
                                ? ` · ${getCountryRulesForCurrency(settings.currency).printTaxLabel}: ${settings.vatNumber}`
                                : ''}
                            </div>
                            {branchAddressAr && (
                              <div
                                className="text-[10px] text-slate-700 font-normal leading-snug text-left"
                                style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                                dir="rtl"
                              >
                                {branchAddressAr}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="text-center px-2">
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#781239] text-white text-[10px] font-semibold uppercase tracking-wider rounded-sm">
                            <ShieldCheck className="w-3 h-3" /> WARRANTY SHEET
                          </div>
                          {secondaryLang !== 'none' && (
                            <div className="text-[11px] font-medium text-[#781239] mt-0.5" dir={labels.dir}>
                              {labels.warrantyTitle}
                            </div>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div className="px-2 py-0.5 border border-slate-800 text-[9.5px] font-medium uppercase bg-white">
                            COPY {copyIdx + 1}: {copyLabel}
                          </div>
                          {secondaryLang !== 'none' && (
                            <div className="text-[9.5px] font-normal text-slate-700 mt-0.5" dir={labels.dir}>
                              {copyIdx === 0 ? labels.customerCopy : labels.shopCopy}
                            </div>
                          )}
                          <div className="mt-1 flex justify-end">
                            <BarcodeSvg
                              value={invoiceNumber || 'WAR-001'}
                              width={1}
                              height={22}
                              fontSize={7}
                              displayValue={false}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-normal">
                        <div className="border border-slate-700 p-2 space-y-1">
                          <div>
                            <span className="font-medium text-slate-600">Ref / Invoice #: </span>
                            <span className="font-mono font-semibold text-black">{invoiceNumber}</span>
                          </div>
                          <div>
                            <span className="font-medium text-slate-600">
                              Customer {secondaryLang !== 'none' ? `(${labels.customer})` : ''}:{' '}
                            </span>
                            <span className="font-medium uppercase">{partyName || 'Cash Customer'}</span>
                          </div>
                          <div>
                            <span className="font-medium text-slate-600">Mobile / Phone: </span>
                            <span className="font-mono font-normal">{partyPhone || '—'}</span>
                          </div>
                        </div>

                        <div className="border border-slate-700 p-2 space-y-1">
                          <div className="flex justify-between gap-2">
                            <span className="font-medium text-slate-600">
                              Date {secondaryLang !== 'none' ? `(${labels.purchaseDate})` : ''}:
                            </span>
                            <span className="font-mono font-normal">{formatBillDate(invoiceDate)}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="font-medium text-slate-600">
                              Warranty Period {secondaryLang !== 'none' ? `(${labels.warrantyPeriod})` : ''}:
                            </span>
                            <span className="font-medium text-[#781239]">{warrantyPeriodText}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="font-medium text-slate-600">
                              Expiry Date {secondaryLang !== 'none' ? `(${labels.expiryDate})` : ''}:
                            </span>
                            <span className="font-mono font-semibold text-emerald-800">{expiryFormatted}</span>
                          </div>
                        </div>
                      </div>

                      <table className="w-full border-collapse border border-slate-800 text-[11px] font-normal bg-white">
                        <thead>
                          <tr className="bg-white font-medium text-slate-900">
                            <th className="border border-slate-800 px-2 py-1 text-center w-10 font-medium">Sl #</th>
                            <th className="border border-slate-800 px-2 py-1 text-left font-medium">
                              Product Name &amp; Model {secondaryLang !== 'none' ? `(${labels.item})` : ''}
                            </th>
                            <th className="border border-slate-800 px-2 py-1 text-left w-48 font-medium">
                              Serial / IMEI {secondaryLang !== 'none' ? `(${labels.serialImei})` : ''}
                            </th>
                            <th className="border border-slate-800 px-2 py-1 text-center w-14 font-medium">Qty</th>
                            <th className="border border-slate-800 px-2 py-1 text-right w-24 font-medium">Amount ({currency})</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.length > 0 ? (
                            items.slice(0, 4).map((it, idx) => {
                              const secItem = resolveTranslatedName(
                                it.nameEn,
                                secondaryLang,
                                it.translations,
                                it.nameSecondary || it.localName
                              );
                              return (
                                <tr key={(it.itemId || 'w') + idx}>
                                  <td className="border border-slate-800 px-2 py-1 text-center font-mono font-normal">
                                    {idx + 1}
                                  </td>
                                  <td className="border border-slate-800 px-2 py-1">
                                    <div className="font-medium uppercase">{it.nameEn}</div>
                                    {secItem && secItem !== it.nameEn && (
                                      <div className="text-[10px] text-slate-700 font-normal" dir={labels.dir}>
                                        {secItem}
                                      </div>
                                    )}
                                  </td>
                                  <td className="border border-slate-800 px-2 py-1 font-mono text-[10px]">
                                    {it.imei1 || it.serialNumber || it.barcode || '—'}
                                  </td>
                                  <td className="border border-slate-800 px-2 py-1 text-center font-normal">
                                    {it.quantity}
                                  </td>
                                  <td className="border border-slate-800 px-2 py-1 text-right font-mono font-medium">
                                    {conv(it.total).toFixed(2)}
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td className="border border-slate-800 px-2 py-1 text-center font-mono font-normal">1</td>
                              <td className="border border-slate-800 px-2 py-1">
                                <div className="font-medium uppercase">{productTitle}</div>
                                {productSecTitle && productSecTitle !== productTitle && (
                                  <div className="text-[10px] text-slate-700 font-normal" dir={labels.dir}>
                                    {productSecTitle}
                                  </div>
                                )}
                              </td>
                              <td className="border border-slate-800 px-2 py-1 font-mono text-[10px]">{serialOrImei}</td>
                              <td className="border border-slate-800 px-2 py-1 text-center font-normal">1</td>
                              <td className="border border-slate-800 px-2 py-1 text-right font-mono font-medium">
                                {grandTotalDisplay.toFixed(2)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>

                      {isWarrantyDoc && warrantyRec?.problemDescription && (
                        <div className="text-[10px] border border-slate-400 p-1.5 bg-white">
                          <span className="font-medium">Reported Issue / Notes:</span> {warrantyRec.problemDescription}
                          {warrantyRec.companyName ? ` • Service Center: ${warrantyRec.companyName}` : ''}
                        </div>
                      )}

                      <div className="flex items-end justify-between gap-4 pt-1">
                        <div className="text-[9.5px] text-slate-600 max-w-xs space-y-0.5">
                          <div className="font-medium text-slate-800">Warranty Terms:</div>
                          <div>
                            Covers manufacturing defects within valid warranty period. Physical damage, liquid damage,
                            or tampered seals void warranty.
                          </div>
                        </div>

                        <div className="flex items-end gap-6 text-[10px] font-medium text-slate-800 shrink-0">
                          <div className="w-36 text-center">
                            <div className="h-7 border-b border-slate-700" />
                            <div className="mt-0.5">Customer Signature</div>
                          </div>
                          <div className="w-40 text-center">
                            <div className="h-7 border-b border-slate-700" />
                            <div className="mt-0.5">Shop Stamp &amp; Auth. Sign</div>
                          </div>
                        </div>
                      </div>
                      <div className="pt-1 text-center text-[8px] leading-tight text-slate-500 font-normal border-t border-slate-200/80">
                        {salesReprintInfo.isReprint && (
                          <div className="font-mono text-[8px] text-slate-700 pb-0.5">
                            <span className="font-semibold tracking-wider uppercase">REPRINT</span>
                            <span> · {salesReprintInfo.reprintTimestampText}</span>
                          </div>
                        )}
                        <div>Power by Billing App</div>
                        <div>Create by Jahangir</div>
                      </div>
                    </div>
                    {copyIdx === 0 && (
                      <div className="a4-warranty-divider flex items-center gap-2 text-[9px] font-mono uppercase tracking-widest text-slate-500">
                        <div className="flex-1 border-t-2 border-dashed border-slate-400" />
                        <span>Tear / Cut Here — Identical Copy #{invoiceNumber}</span>
                        <div className="flex-1 border-t-2 border-dashed border-slate-400" />
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          ) : printFormat === 'a4' || printFormat === 'half' ? (
            /* Burgundy / Maroon (#781239) Bilingual EN + AR Official A4 / A5 Document */
            (() => {
              const invStatus = (invoice as any)?.status;
              const grandSplit = splitRiyalDirham(grandTotalDisplay);
              const a4CopyVariants: Array<'standard' | 'customer' | 'shop'> = hasCardPayment
                ? printCopyMode === 'both'
                  ? ['customer', 'shop']
                  : [printCopyMode]
                : ['standard'];

              return (
                <div
                  ref={printableAreaRef}
                  data-erp-print-surface="true"
                  className={`erp-common-print-doc ${
                    printFormat === 'half' ? 'max-w-xl' : 'max-w-[210mm]'
                  } w-full h-fit shrink-0 space-y-6`}
                  style={{ fontFamily: activePrintFontStack }}
                  dir="ltr"
                >
                  {a4CopyVariants.map((copyVariant, copyIdx) => {
                    const isCustomerCardCopy = copyVariant === 'customer';
                    const isShopCardCopy = copyVariant === 'shop';

                    return (
                      <div
                        key={copyVariant}
                        className={`${
                          printFormat === 'half'
                            ? 'print-invoice-half max-w-xl p-5 print:p-2 text-[11px]'
                            : 'print-invoice-a4 max-w-[210mm] p-6 print:p-2 text-xs'
                        } ${copyIdx > 0 ? 'dual-copy-page-break' : ''} bg-white text-[#781239] border border-slate-300 w-full h-fit shrink-0 space-y-3 font-normal leading-relaxed`}
                        dir="ltr"
                      >
                        {isTestPrint && (
                          <div className="border border-dashed border-[#781239] text-center py-1 text-[10px] font-semibold uppercase tracking-widest bg-white">
                            TEST PRINT PREVIEW — {branchTitle} ({printFormat.toUpperCase()})
                          </div>
                        )}

                        {/* 1. Classic Bilingual Maroon Shop Masthead */}
                        <div className="flex items-center justify-between gap-4 pb-2 border-b-[1.5px] border-[#781239]">
                          <div className="flex items-center gap-3">
                            {documentLogoUrl ? (
                              <img
                                src={documentLogoUrl}
                                alt={receiptShopName}
                                className="w-14 h-14 object-contain border border-[#781239]/40 rounded p-0.5 shrink-0"
                              />
                            ) : (
                              <div className="w-14 h-14 bg-[#781239] text-white flex flex-col items-center justify-center font-semibold rounded-sm shrink-0 leading-none">
                                <span className="text-lg tracking-tighter">
                                  {(receiptShopName || 'ER').slice(0, 2).toUpperCase()}
                                </span>
                                <span className="text-[7px] uppercase tracking-wider mt-0.5">ERP</span>
                              </div>
                            )}
                            <div>
                              <h1 className="text-base sm:text-xl font-semibold tracking-wide text-[#781239] uppercase leading-tight">
                                {receiptShopName}
                              </h1>
                              {shopArabicName && shopArabicName.trim() !== receiptShopName.trim() && (
                                <div
                                  className="text-base sm:text-lg font-semibold text-[#781239] leading-snug text-right sm:text-left break-words whitespace-normal"
                                  style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                                  dir="rtl"
                                >
                                  {shopArabicName}
                                </div>
                              )}
                              <div className="text-[10px] font-normal text-[#781239]/90">
                                {[
                                  showBranchSubtitle ? branchTitle : '',
                                  branchAddressLine,
                                  branchPhoneLine ? `Tel: ${branchPhoneLine}` : '',
                                  branchTaxLine ? `${getCountryRulesForCurrency(settings.currency).printRegLabel}: ${branchTaxLine}` : '',
                                  (getCountryRulesForCurrency(settings.currency).printTaxLabel || invFormat === 'vat') && settings.vatNumber
                                    ? `${getCountryRulesForCurrency(settings.currency).printTaxLabel || 'VAT'}: ${settings.vatNumber}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </div>
                              {branchAddressAr && (
                                <div
                                  className="text-[10px] font-normal text-[#781239]/90 leading-snug text-left"
                                  style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                                  dir="rtl"
                                >
                                  {branchAddressAr}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <BarcodeSvg
                              value={invoiceNumber || 'INV-001'}
                              width={1}
                              height={24}
                              fontSize={7}
                              displayValue={false}
                            />
                            {invStatus === 'cancelled' && (
                              <div className="mt-1 px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-400 text-[9px] font-semibold uppercase">
                                VOID / CANCELLED
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 2. Centered Bilingual Title */}
                        <div className="text-center space-y-0.5">
                          <div className="text-base sm:text-lg font-semibold tracking-wide text-[#781239] flex items-center justify-center gap-3">
                            <span className="uppercase">{getHeaderTitle()}</span>
                            {secondaryLang !== 'none' && <span dir="rtl">{getHeaderArabicTitle()}</span>}
                          </div>
                          {(isCustomerCardCopy || isShopCardCopy) && (
                            <div className="inline-block px-3 py-0.5 border border-[#781239] text-[10px] font-mono font-semibold uppercase tracking-widest text-[#781239]">
                              {isCustomerCardCopy ? 'CUSTOMER COPY' : 'SHOP COPY'}
                            </div>
                          )}
                          <div className="text-[10px] font-normal text-[#781239]/85">
                            Wholesale &amp; Retail — Mobile, Watches, Accessories &amp; Service
                          </div>
                        </div>

                  {/* 3. Document No & Date + Party / Branch Row */}
                  <div className="space-y-2 text-[11.5px] font-normal text-[#781239]">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">No.</span>
                        <span className="font-mono font-semibold text-sm text-[#781239] tracking-wide border-b border-dotted border-[#781239] px-2">
                          {invoiceNumber}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span>Date:</span>
                        <span className="font-mono font-medium text-slate-900 border-b border-dotted border-[#781239] px-3 min-w-[110px] text-center">
                          {formatBillDate(invoiceDate)}
                          {isSale && originalSaleTimeDisplay ? ` ${originalSaleTimeDisplay}` : ''}
                        </span>
                        {secondaryLang !== 'none' && <span dir="rtl">التاريخ</span>}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span>{isStockCheck ? 'Audit Scope:' : 'Mr./Messrs:'}</span>
                      <span className="flex-1 border-b border-dotted border-[#781239] px-2 font-medium text-slate-900 uppercase">
                        {partyName || 'Cash Customer'}
                        {partyPhone ? ` (${partyPhone})` : ''}
                        {isService && srvJob ? ` — Device: ${srvJob.brand} ${srvJob.model}` : ''}
                      </span>
                      {secondaryLang !== 'none' && (
                        <span dir="rtl" className="shrink-0">
                          السيد / السادة
                        </span>
                      )}
                    </div>
                    {isSalesReturn && salesRet && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-slate-800 border border-[#781239]/50 px-2 py-1">
                        <span>
                          <strong>Orig Inv:</strong> {salesRet.originalInvoiceNumber}
                        </span>
                        <span>
                          <strong>Condition:</strong> {salesRet.condition}
                        </span>
                        {salesRet.reason && (
                          <span className="truncate">
                            <strong>Reason:</strong> {salesRet.reason}
                          </span>
                        )}
                      </div>
                    )}
                    {hasLinkedSalesReturn && linkedSaleReturnSummary && (
                      <div className="text-[10.5px] font-mono text-slate-900 border border-[#781239] bg-rose-50/40 px-2.5 py-1.5 space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#781239]">
                          <span>
                            SALES RETURN ({linkedSaleReturnSummary.returns.map((r) => r.returnNumber).join(', ')})
                          </span>
                          <span>
                            Returned Qty: {linkedSaleReturnSummary.totalReturnedQty}/{linkedSaleReturnSummary.totalSoldQty} · Refund: {currency} {conv(linkedSaleReturnSummary.totalRefunded).toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-800">
                          {linkedSaleReturnSummary.returnedItemSummary
                            .map(
                              (ri) =>
                                `${ri.nameEn} ×${ri.quantity}${ri.barcode ? ` (BC: ${ri.barcode})` : ''}${ri.imei1 ? ` (IMEI: ${ri.imei1})` : ''}`
                            )
                            .join(' • ')}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 4. Premium Unified Bordered Item Table (No. | Item Name | Description / Model | Qty | Price | Discount | Amount) */}
                  {(() => {
                    const hasLineDiscounts = items.some((it) => Number(it.discount || 0) > 0);
                    const totalLeafCols = hasLineDiscounts ? 9 : 8;
                    const footerLabelColSpan = hasLineDiscounts ? 7 : 6;
                    return (
                      <div className="border-[1.5px] border-[#781239] bg-white overflow-x-auto print:overflow-visible">
                        <table className="w-full border-collapse text-[11px] font-normal text-[#781239] bg-white">
                          <thead>
                            <tr className="border-b-[1.5px] border-[#781239] bg-white">
                              <th
                                rowSpan={2}
                                className="border-r border-[#781239] px-1.5 py-1.5 text-center w-9 font-semibold align-middle"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10px]">
                                    م
                                  </div>
                                )}
                                <div className="uppercase tracking-wider text-[9.5px]">No.</div>
                              </th>
                              <th
                                rowSpan={2}
                                className="border-r border-[#781239] px-2.5 py-1.5 text-left font-semibold align-middle min-w-[150px]"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10.5px]">
                                    اسم الصنف
                                  </div>
                                )}
                                <div className="uppercase tracking-wider text-[9.5px]">Item Name / Product Name</div>
                              </th>
                              <th
                                rowSpan={2}
                                className="border-r border-[#781239] px-2 py-1.5 text-left font-semibold align-middle w-[24%]"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10.5px]">
                                    الوصف / الموديل
                                  </div>
                                )}
                                <div className="uppercase tracking-wider text-[9.5px]">Description / Model</div>
                              </th>
                              <th
                                rowSpan={2}
                                className="border-r border-[#781239] px-1.5 py-1.5 text-center w-12 font-semibold align-middle"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10.5px]">
                                    الكمية
                                  </div>
                                )}
                                <div className="text-[9.5px] uppercase">Qty</div>
                              </th>
                              <th
                                colSpan={2}
                                className="border-r border-[#781239] border-b border-[#781239] px-1.5 py-1 text-center font-semibold"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10px]">
                                    السعر
                                  </div>
                                )}
                                <div className="text-[9.5px] uppercase">Price</div>
                              </th>
                              {hasLineDiscounts && (
                                <th
                                  rowSpan={2}
                                  className="border-r border-[#781239] px-1.5 py-1.5 text-right w-16 font-semibold align-middle"
                                >
                                  {secondaryLang !== 'none' && (
                                    <div dir="rtl" className="text-[10px]">
                                      الخصم
                                    </div>
                                  )}
                                  <div className="text-[9.5px] uppercase">Discount</div>
                                </th>
                              )}
                              <th
                                colSpan={2}
                                className="border-b border-[#781239] px-1.5 py-1 text-center font-semibold"
                              >
                                {secondaryLang !== 'none' && (
                                  <div dir="rtl" className="text-[10px]">
                                    المبلغ الإجمالي
                                  </div>
                                )}
                                <div className="text-[9.5px] uppercase">Amount</div>
                              </th>
                            </tr>
                            <tr className="border-b-[1.5px] border-[#781239] bg-white text-[9px]">
                              <th className="border-r border-[#781239] px-1 py-0.5 text-center w-14 font-medium">
                                {secondaryLang !== 'none' && currency === 'QAR' && <div>ريال</div>}
                                <div>{currency === 'QAR' ? 'Q.Rs.' : currency}</div>
                              </th>
                              <th className="border-r border-[#781239] px-1 py-0.5 text-center w-9 font-medium">
                                {secondaryLang !== 'none' && currency === 'QAR' && <div>درهم</div>}
                                <div>{currency === 'NPR' || currency === 'INR' ? 'Ps.' : 'Dh.'}</div>
                              </th>
                              <th className="border-r border-[#781239] px-1 py-0.5 text-center w-14 font-medium">
                                {secondaryLang !== 'none' && currency === 'QAR' && <div>ريال</div>}
                                <div>{currency === 'QAR' ? 'Q.Rs.' : currency}</div>
                              </th>
                              <th className="px-1 py-0.5 text-center w-9 font-medium">
                                {secondaryLang !== 'none' && currency === 'QAR' && <div>درهم</div>}
                                <div>{currency === 'NPR' || currency === 'INR' ? 'Ps.' : 'Dh.'}</div>
                              </th>
                            </tr>
                          </thead>

                          <tbody>
                            {items.map((item, idx) => {
                              const secName = resolveTranslatedName(
                                item.nameEn,
                                secondaryLang === 'none' ? 'ar' : secondaryLang,
                                item.translations,
                                item.nameSecondary || item.localName
                              );
                              const unitPriceDisplay = isPurchase
                                ? canSeePurchaseCost
                                  ? item.unitCost ?? item.unitPrice * (purInv?.exchangeRate || 1)
                                  : 0
                                : conv(item.unitPrice);
                              const rowAmtDisplay = isPurchase
                                ? Number((unitPriceDisplay * item.quantity).toFixed(2))
                                : conv(item.total);
                              const lineDiscDisplay = Number(conv(item.discount || 0).toFixed(2));
                              const uSplit = splitRiyalDirham(unitPriceDisplay);
                              const tSplit = splitRiyalDirham(rowAmtDisplay);
                              const catMob = !isStockCheck && item.itemId ? erpStore.mobilePhones.find((m) => m.id === item.itemId) : undefined;
                              const catWat = !isStockCheck && !catMob && item.itemId ? erpStore.watches.find((w) => w.id === item.itemId) : undefined;
                              const catAcc = !isStockCheck && !catMob && !catWat && item.itemId ? erpStore.accessories.find((a) => a.id === item.itemId) : undefined;
                              const resolvedProductName = isStockCheck
                                ? item.nameEn
                                : formatProductDisplayName(
                                    item.nameEn,
                                    item.ram || catMob?.ram || catWat?.ram || catAcc?.ram,
                                    item.storage || catMob?.storage || catWat?.storage || catAcc?.storage,
                                    catMob?.storageRam,
                                    ' / ',
                                    catMob?.model || (item as any).model
                                  );
                              const resolvedItemBc = erpStore.resolveBarcodeForLineItem(item, resolvedBranchId);
                              const descParts: string[] = [];
                              if ((item as any).description) descParts.push(String((item as any).description));
                              else if (catAcc?.description) descParts.push(catAcc.description);
                              const displayColor =
                                item.itemType === 'mobile' && erpStore.settings.mobileColorEnabled === false
                                  ? ''
                                  : cleanDisplayColor(item.color);
                              if (displayColor) descParts.push(displayColor);
                              if (item.productCode) descParts.push(`Code: ${item.productCode}`);
                              if (resolvedItemBc) descParts.push(`BC: ${resolvedItemBc}`);
                              if (item.imei1) descParts.push(`IMEI: ${item.imei1}`);
                              if (item.serialNumber) descParts.push(`S/N: ${item.serialNumber}`);
                              const cleanWarrantyStr = String(item.warranty || '').trim();
                              const hasRealWarranty = Boolean(
                                cleanWarrantyStr &&
                                  !/^(no\s*warranty|none|n\/?a|0(\s*(days?|months?|years?))?|-|بدون\s*ضمان)$/i.test(
                                    cleanWarrantyStr
                                  )
                              );
                              if (hasRealWarranty && !isPurchase) descParts.push(`Warranty: ${cleanWarrantyStr}`);

                              return (
                                <tr
                                  key={(item.itemId || 'line') + idx}
                                  className="border-b border-dotted border-[#781239]/60 text-slate-900 break-inside-avoid"
                                >
                                  <td className="border-r border-[#781239] px-1.5 py-1.5 text-center font-medium align-top tabular-nums">
                                    {idx + 1}
                                  </td>
                                  <td className="border-r border-[#781239] px-2.5 py-1.5 align-top text-left">
                                    <div className="font-medium text-slate-900 leading-snug break-words whitespace-normal text-left">
                                      {/[\u0600-\u06FF]/.test(resolvedProductName) ? resolvedProductName : resolvedProductName.toUpperCase()}
                                      {hasLinkedSalesReturn &&
                                        linkedSaleReturnSummary &&
                                        (linkedSaleReturnSummary.lineReturnedQty[idx] || 0) > 0 && (
                                          <span className="ml-1.5 inline-block px-1 py-0 border border-[#781239] text-[9px] font-semibold text-[#781239] uppercase">
                                            Returned: {linkedSaleReturnSummary.lineReturnedQty[idx]}/{item.quantity}
                                          </span>
                                        )}
                                    </div>
                                    {secondaryLang !== 'none' && secName && secName !== item.nameEn && (
                                      <div
                                        className="text-[10px] text-slate-700 font-normal leading-snug break-words whitespace-normal mt-0.5 text-left"
                                        dir={labels.dir || 'rtl'}
                                      >
                                        {secName}
                                      </div>
                                    )}
                                  </td>
                                  <td className="border-r border-[#781239] px-2 py-1.5 align-top text-[9.5px] text-slate-700 leading-snug break-words whitespace-normal">
                                    {descParts.length > 0 ? (
                                      <div className="space-y-0.5 font-mono">
                                        {descParts.map((part, pIdx) => (
                                          <div key={pIdx} className="break-words">
                                            {part}
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                  <td className="border-r border-[#781239] px-1.5 py-1.5 text-center font-mono font-normal align-top tabular-nums">
                                    {item.quantity}
                                  </td>
                                  <td className="border-r border-[#781239] px-1.5 py-1.5 text-right font-mono font-normal align-top tabular-nums">
                                    {uSplit.qr}
                                  </td>
                                  <td className="border-r border-[#781239] px-1 py-1.5 text-center font-mono font-normal align-top tabular-nums">
                                    {uSplit.dh}
                                  </td>
                                  {hasLineDiscounts && (
                                    <td className="border-r border-[#781239] px-1.5 py-1.5 text-right font-mono font-normal align-top tabular-nums text-rose-700">
                                      {lineDiscDisplay > 0 ? `-${lineDiscDisplay.toFixed(2)}` : '—'}
                                    </td>
                                  )}
                                  <td className="border-r border-[#781239] px-1.5 py-1.5 text-right font-mono font-medium align-top tabular-nums">
                                    {tSplit.qr}
                                  </td>
                                  <td className="px-1 py-1.5 text-center font-mono font-medium align-top tabular-nums">
                                    {tSplit.dh}
                                  </td>
                                </tr>
                              );
                            })}

                            {isService && srvJob && (
                              <tr className="border-b border-dotted border-[#781239]/60 text-slate-900">
                                <td colSpan={totalLeafCols} className="px-3 py-2.5 space-y-1">
                                  <div className="font-semibold text-xs">
                                    {srvJob.deviceType} — {srvJob.brand} {srvJob.model}
                                  </div>
                                  {srvJob.imeiOrSerial && (
                                    <div className="text-[10px] font-mono text-slate-700">
                                      IMEI 1 / S/N: {srvJob.imeiOrSerial}
                                      {srvJob.imei2 ? ` | IMEI 2: ${srvJob.imei2}` : ''}
                                    </div>
                                  )}
                                  {srvJob.accessoriesReceived && (
                                    <div className="text-[10px] text-slate-700">
                                      SIM / Card &amp; Accessories: {srvJob.accessoriesReceived}
                                    </div>
                                  )}
                                  <div className="text-[10.5px] text-slate-900">
                                    Problem / Condition: {srvJob.problemDescription}
                                  </div>
                                  {srvJob.deliveryDate && (
                                    <div className="text-[10px] font-mono text-slate-700">
                                      Expected Return: {srvJob.deliveryDate}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            )}

                            {!isService &&
                              Array.from({ length: blankFillerRowsCount }).map((_, bIdx) => (
                                <tr key={`blank-${bIdx}`} className="border-b border-dotted border-[#781239]/40 h-6">
                                  <td className="border-r border-[#781239]" />
                                  <td className="border-r border-[#781239]" />
                                  <td className="border-r border-[#781239]" />
                                  <td className="border-r border-[#781239]" />
                                  <td className="border-r border-[#781239]" />
                                  <td className="border-r border-[#781239]" />
                                  {hasLineDiscounts && <td className="border-r border-[#781239]" />}
                                  <td className="border-r border-[#781239]" />
                                  <td />
                                </tr>
                              ))}

                            {/* Solid Maroon Footer Row (Hidden for Non-Billing Handover Job Sheet) */}
                            {!isService && (
                              <tr className="border-t-[1.5px] border-[#781239] bg-white font-medium text-[#781239]">
                                <td colSpan={footerLabelColSpan} className="border-r border-[#781239] px-2.5 py-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                                    <span className="font-semibold text-xs shrink-0">
                                      Total {currency === 'QAR' ? 'QRs' : currency} :
                                    </span>
                                    <span className="text-[10px] font-normal text-slate-800 break-words leading-tight min-w-0 flex-1">
                                      {amountToQarWords(grandTotalDisplay, currency)}
                                    </span>
                                    {secondaryLang !== 'none' && (
                                      <span dir="rtl" className="font-medium text-xs shrink-0">
                                        المجموع فقط :
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="border-r border-[#781239] px-1.5 py-2 text-right font-mono font-semibold text-sm text-slate-900 tabular-nums">
                                  {grandSplit.qr}
                                </td>
                                <td className="px-1 py-2 text-center font-mono font-semibold text-sm text-slate-900 tabular-nums">
                                  {grandSplit.dh}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}

                  {/* 5. Financial Breakdown & Card Copy Summary (Hidden for Non-Billing Handover Job Sheet) */}
                  {!isService && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono font-normal text-slate-800 px-1 tabular-nums">
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Qty: <span className="font-medium">{totalQtySum}</span>
                        </span>
                        <span>
                          Subtotal: <span className="font-medium">{subtotalDisplay.toFixed(2)}</span>
                        </span>
                        {discount > 0 && (
                          <span className="text-rose-700">
                            Discount: <span className="font-medium">-{discountDisplay.toFixed(2)}</span>
                          </span>
                        )}
                        {isPurchase && purExpenses > 0 && (
                          <span>
                            Expenses: <span className="font-medium">{purExpenses.toFixed(2)}</span>
                          </span>
                        )}
                        {tax > 0 && (
                          <span>
                            Tax: <span className="font-medium">{conv(tax).toFixed(2)}</span>
                          </span>
                        )}
                        <span>
                          Mode: <span className="font-medium uppercase">{paymentMethod}</span>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Paid: <span className="font-medium">{(isPurchase ? paidAmount : conv(paidAmount)).toFixed(2)}</span>
                        </span>
                        {totalBalanceInCurrency > 0 && (
                          <span>
                            Bal Due: <span className="font-medium">{totalBalanceInCurrency.toFixed(2)}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {isCustomerCardCopy && cardBreakdown && (
                    <div className="border border-slate-800 bg-white p-2 text-[10px] font-mono font-normal text-slate-900 flex flex-wrap gap-x-5 gap-y-1">
                      <span className="font-semibold uppercase">Customer Payment (Card / ATM):</span>
                      <span className="font-semibold">
                        Card / ATM Paid: {currency} {conv(cardBreakdown.gross).toFixed(2)}
                      </span>
                      {cardBreakdown.cashPart > 0 && (
                        <span>
                          Cash Paid: {currency} {conv(cardBreakdown.cashPart).toFixed(2)}
                        </span>
                      )}
                      {cardBreakdown.cashPart > 0 && (
                        <span className="font-semibold">
                          Total Paid: {currency} {conv(cardBreakdown.totalTaken).toFixed(2)}
                        </span>
                      )}
                    </div>
                  )}

                  {isShopCardCopy && cardBreakdown && (
                    <div className="border border-slate-800 bg-white p-2 text-[10px] font-mono font-normal text-slate-900 flex flex-wrap gap-x-5 gap-y-1">
                      <span className="font-semibold uppercase">ATM / POS Settlement (Shop Copy):</span>
                      <span>
                        Total Taken: {currency} {conv(cardBreakdown.totalTaken).toFixed(2)}
                      </span>
                      {cardBreakdown.cashPart > 0 && (
                        <span>
                          (Card: {currency} {conv(cardBreakdown.gross).toFixed(2)} + Cash: {currency}{' '}
                          {conv(cardBreakdown.cashPart).toFixed(2)})
                        </span>
                      )}
                      <span>
                        Amount Cut ({cardBreakdown.feePct}%): -{currency} {conv(cardBreakdown.feeAmt).toFixed(2)}
                      </span>
                      <span>
                        Service Charge: -{currency} {conv(cardBreakdown.serviceAmt).toFixed(2)}
                      </span>
                      {cardBreakdown.tipsAmt > 0 && (
                        <span>
                          Tips{cardBreakdown.tipsRecipient ? ` (${cardBreakdown.tipsRecipient})` : ''}: -{currency} {conv(cardBreakdown.tipsAmt).toFixed(2)}
                        </span>
                      )}
                      {Math.abs(cardBreakdown.manualAdj) > 0.001 && (
                        <span>
                          Adj: {cardBreakdown.manualAdj > 0 ? '-' : '+'}
                          {currency} {Math.abs(conv(cardBreakdown.manualAdj)).toFixed(2)}
                        </span>
                      )}
                      <span>
                        Total Deducted: -{currency} {conv(cardBreakdown.totalDeduction).toFixed(2)}
                      </span>
                      <span className="font-semibold">
                        Shop Net: {currency} {Number.isInteger(conv(cardBreakdown.netReceived)) ? conv(cardBreakdown.netReceived).toFixed(0) : conv(cardBreakdown.netReceived).toFixed(2)}
                      </span>
                    </div>
                  )}

                  {/* 6. Bilingual Bottom Signature Line */}
                  {(settings.termsEn || settings.a4FooterNote || footerNoteText) && (
                    <div className="text-[9.5px] text-slate-600 font-normal flex flex-wrap justify-between gap-2 border-t border-[#781239]/30 pt-1.5">
                      <span>{settings.termsEn}</span>
                      <span className="font-medium text-[#781239]">{settings.a4FooterNote || footerNoteText}</span>
                    </div>
                  )}

                  <div className="flex items-end justify-between gap-8 pt-4 text-[11px] font-medium text-[#781239] break-inside-avoid">
                    <div className="flex items-center gap-2 flex-1">
                      <span>Received by</span>
                      <span className="flex-1 border-b border-dotted border-[#781239] h-4" />
                      {secondaryLang !== 'none' && <span dir="rtl">توقيع المستلم</span>}
                    </div>
                    <div className="flex items-center gap-2 flex-1">
                      <span>{isStockCheck ? 'Verified By' : 'Authorized Sig.'}</span>
                      <span className="flex-1 border-b border-dotted border-[#781239] h-4 text-center text-[10px] font-mono font-normal text-slate-800">
                        {employeeName || ''}
                      </span>
                      {secondaryLang !== 'none' && <span dir="rtl">توقيع البائع</span>}
                    </div>
                  </div>
                  <div className="pt-1 text-center text-[8.5px] leading-tight text-slate-500 font-normal border-t border-slate-200/80">
                    {salesReprintInfo.isReprint && (
                      <div className="font-mono text-[8.5px] text-slate-700 pb-0.5">
                        <span className="font-semibold tracking-wider uppercase">REPRINT</span>
                        <span> · {salesReprintInfo.reprintTimestampText}</span>
                      </div>
                    )}
                    <div>Power by Billing App</div>
                    <div>Create by Jahangir</div>
                  </div>
                </div>
                    );
                  })}
                </div>
              );
            })()
          ) : (
            /* 58mm (57.5mm) / 76mm Epson TM-U220 / 80mm Bilingual Receipt — Safe Box-Sized Anti-Right-Clip Layout */
            (() => {
              const thermalCopyVariants: Array<'standard' | 'customer' | 'shop'> = hasCardPayment
                ? printCopyMode === 'both'
                  ? ['customer', 'shop']
                  : [printCopyMode]
                : ['standard'];

              const renderThermalReceiptCopy = (copyVariant: 'standard' | 'customer' | 'shop') => {
                const isCustomerCardCopy = copyVariant === 'customer';
                const isShopCardCopy = copyVariant === 'shop';
                // Keep ATM / POS Card Customer Copy & Shop Copy strictly text-only for crisp direct Epson TM-U220 printing
                const isTextOnlyCardCopy = isCustomerCardCopy || isShopCardCopy;

                return (
                  <div className="space-y-1.5">
                    {isTestPrint && (
                      <div className="text-center text-[0.82em] font-semibold border border-dashed border-black py-0.5 bg-white">
                        *** TEST PRINT ({printFormat === 'thermal76' ? `TM-U220 ${epson76PaperW}MM` : printFormat.toUpperCase()}) ***
                      </div>
                    )}

                    {/* Bilingual Centered Masthead + Dynamic Active Branch Profile */}
                    <div className="text-center space-y-0.5 break-words">
                      {documentLogoUrl && !isTextOnlyCardCopy && (
                        <div className="flex justify-center pb-1">
                          <img
                            src={documentLogoUrl}
                            alt={receiptShopName}
                            className="max-h-14 max-w-[46mm] object-contain mx-auto bg-white"
                          />
                        </div>
                      )}
                      <div
                        className={`font-bold tracking-wide uppercase break-words ${
                          epsonCfg.doubleWidth ? 'text-[1.18em] tracking-wider' : 'text-[1.06em]'
                        } ${epsonCfg.doubleHeight ? 'leading-relaxed' : 'leading-tight'}`}
                      >
                        {receiptShopName}
                      </div>
                      {shopArabicName && shopArabicName.trim() !== receiptShopName.trim() && (
                        <div
                          className="font-bold text-[1.08em] leading-snug break-words whitespace-normal"
                          style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                          dir="rtl"
                        >
                          {shopArabicName}
                        </div>
                      )}
                      {showBranchSubtitle && (
                        <div className="text-[0.86em] font-normal leading-tight break-words">{branchTitle}</div>
                      )}
                      {branchAddressLine && (
                        <div className="text-[0.84em] font-normal leading-tight break-words">{branchAddressLine}</div>
                      )}
                      {branchAddressAr && (
                        <div
                          className="text-[0.84em] font-normal leading-snug break-words whitespace-normal"
                          style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                          dir="rtl"
                        >
                          {branchAddressAr}
                        </div>
                      )}
                      {branchPhoneLine && (
                        <div className="text-[0.84em] font-mono font-normal break-words">Mob No: {branchPhoneLine}</div>
                      )}
                      {branchTaxLine && (
                        <div className="text-[0.8em] font-mono font-normal break-words">
                          {getCountryRulesForCurrency(settings.currency).printRegLabel}: {branchTaxLine}
                        </div>
                      )}
                      {getCountryRulesForCurrency(settings.currency).printTaxLabel && settings.vatNumber && (
                        <div className="text-[0.8em] font-mono font-normal break-words">
                          {getCountryRulesForCurrency(settings.currency).printTaxLabel}: {settings.vatNumber}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-black my-1" />

                    <div className="text-center space-y-0.5 py-0.5">
                      {secondaryLang !== 'none' && (
                        <div className="font-bold text-[1.02em]" dir="rtl">
                          {getHeaderArabicTitle()}
                        </div>
                      )}
                      <div className="font-bold text-[1.02em] tracking-wider uppercase">{getHeaderTitle()}</div>
                      {isCustomerCardCopy && (
                        <div className="font-bold text-[0.88em] tracking-wide uppercase whitespace-nowrap">
                          *** CUSTOMER COPY ***
                        </div>
                      )}
                      {isShopCardCopy && (
                        <div className="font-bold text-[0.88em] tracking-wide uppercase whitespace-nowrap">
                          *** SHOP COPY ***
                        </div>
                      )}
                    </div>

                    <div className="border-t border-black my-1" />

                    {/* Bilingual Metadata Strip (Safe right-edge flex wrapping) */}
                    <div className="space-y-0.5 text-[0.88em] font-normal">
                      <div className="flex justify-between items-start gap-1 min-w-0">
                        <span className="shrink-0">
                          No. {secondaryLang !== 'none' && <span dir="rtl">فاتورة</span>}
                        </span>
                        <span className="font-mono font-bold text-right min-w-0 break-all">: {invoiceNumber}</span>
                      </div>
                      <div className="flex justify-between items-start gap-1 min-w-0">
                        <span className="shrink-0">
                          Date {secondaryLang !== 'none' && <span dir="rtl">تاريخ</span>}
                        </span>
                        <span className="font-mono text-right min-w-0 break-words">
                          : {formatSlashDate(invoiceDate)} {isSale && originalSaleTimeDisplay ? originalSaleTimeDisplay : ''}
                        </span>
                      </div>
                      <div className="flex justify-between items-start gap-1 min-w-0">
                        <span className="shrink-0">
                          {isPurchase || isPurchaseReturn ? 'Supp' : 'Cust'}{' '}
                          {secondaryLang !== 'none' && (
                            <span dir="rtl">{isPurchase || isPurchaseReturn ? 'مورد' : 'زبون'}</span>
                          )}
                        </span>
                        <span className="font-normal text-right min-w-0 break-words">: {partyName || 'CASH CUSTOMER'}</span>
                      </div>
                      <div className="flex justify-between items-start gap-1 min-w-0">
                        <span className="shrink-0">
                          Phone {secondaryLang !== 'none' && <span dir="rtl">هاتف</span>}
                        </span>
                        <span className="font-mono text-right min-w-0 break-all">: {partyPhone || ''}</span>
                      </div>
                      {employeeName && (
                        <div className="flex justify-between items-start gap-1 min-w-0">
                          <span className="shrink-0">
                            Staff {secondaryLang !== 'none' && <span dir="rtl">بائع</span>}
                          </span>
                          <span className="text-right min-w-0 break-words">: {employeeName}</span>
                        </div>
                      )}
                      {isSalesReturn && salesRet?.originalInvoiceNumber && (
                        <div className="flex justify-between items-start gap-1 min-w-0">
                          <span className="shrink-0">Orig Inv</span>
                          <span className="font-mono text-right min-w-0 break-all">: {salesRet.originalInvoiceNumber}</span>
                        </div>
                      )}
                      {hasLinkedSalesReturn && linkedSaleReturnSummary && (
                        <div className="flex justify-between items-start gap-1 min-w-0">
                          <span className="shrink-0">Return #</span>
                          <span className="font-mono text-right min-w-0 break-all">
                            : {linkedSaleReturnSummary.returns.map((r) => r.returnNumber).join(', ')}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-black my-1" />

                    {/* Bilingual Column Headers (No Amount Column on Non-Billing Handover Job Sheet) */}
                    {isService && srvJob ? (
                      <div className="text-center font-semibold text-[0.86em] uppercase tracking-wide">
                        DEVICE HANDOVER DETAILS (NOT A BILL)
                      </div>
                    ) : (
                      <div className="flex justify-between items-end gap-2 font-medium text-[0.9em]">
                        <div className="min-w-0">
                          {secondaryLang !== 'none' && (
                            <div className="text-[0.88em] font-normal" dir="rtl">
                              المواصفات
                            </div>
                          )}
                          <div>Item Description</div>
                        </div>
                        <div className="text-right shrink-0">
                          {secondaryLang !== 'none' && (
                            <div className="text-[0.88em] font-normal" dir="rtl">
                              المبلغ
                            </div>
                          )}
                          <div>Amount</div>
                        </div>
                      </div>
                    )}

                    <div className="border-t border-black my-1" />

                    {/* Items List — Clean left-aligned one-by-one rows */}
                    <div className="space-y-1.5 font-normal text-left">
                      {!isService &&
                        (printerCfg.thermalItemRowsLimit && printerCfg.thermalItemRowsLimit > 0
                          ? items.slice(0, printerCfg.thermalItemRowsLimit)
                          : items
                        ).map((item, idx) => {
                          const secName = resolveTranslatedName(
                            item.nameEn,
                            secondaryLang === 'none' ? 'ar' : secondaryLang,
                            item.translations,
                            item.nameSecondary || item.localName
                          );
                          const unitPriceDisp = isPurchase
                            ? canSeePurchaseCost
                              ? item.unitCost ?? item.unitPrice * (purInv?.exchangeRate || 1)
                              : 0
                            : conv(item.unitPrice);
                          const totalDisp = isPurchase
                            ? Number((unitPriceDisp * item.quantity).toFixed(2))
                            : conv(item.total);
                          const cleanThermalWarranty = String(item.warranty || '').trim();
                          const hasRealThermalWarranty = Boolean(
                            cleanThermalWarranty &&
                              !/^(no\s*warranty|none|n\/?a|0(\s*(days?|months?|years?))?|-|بدون\s*ضمان)$/i.test(
                                cleanThermalWarranty
                              )
                          );

                          return (
                            <div
                              key={idx}
                              className="space-y-0.5 text-black text-left pb-1.5 border-b border-dotted border-black/35 last:border-b-0 last:pb-0"
                            >
                              <div className="font-normal uppercase leading-snug text-black text-[0.98em] break-words whitespace-normal text-left">
                                <span className="mr-1 tabular-nums">{idx + 1}.</span>
                                {(() => {
                                  if (isStockCheck) return /[\u0600-\u06FF]/.test(item.nameEn) ? item.nameEn : item.nameEn.toUpperCase();
                                  const catMob = item.itemId ? erpStore.mobilePhones.find((m) => m.id === item.itemId) : undefined;
                                  const catWat = !catMob && item.itemId ? erpStore.watches.find((w) => w.id === item.itemId) : undefined;
                                  const catAcc = !catMob && !catWat && item.itemId ? erpStore.accessories.find((a) => a.id === item.itemId) : undefined;
                                  const fullNm = formatProductDisplayName(
                                    item.nameEn,
                                    item.ram || catMob?.ram || catWat?.ram || catAcc?.ram,
                                    item.storage || catMob?.storage || catWat?.storage || catAcc?.storage,
                                    catMob?.storageRam,
                                    ' / ',
                                    catMob?.model || (item as any).model
                                  );
                                  return /[\u0600-\u06FF]/.test(fullNm) ? fullNm : fullNm.toUpperCase();
                                })()}
                              </div>
                              {secondaryLang !== 'none' && secName && secName !== item.nameEn && (
                                <div
                                  className="text-[0.88em] font-normal leading-snug text-black break-words whitespace-normal text-left"
                                  dir={labels.dir || 'rtl'}
                                >
                                  {secName}
                                </div>
                              )}
                              {(isSalesReturn || hasLinkedSalesReturn) && (() => {
                                const resolvedThermalBc = erpStore.resolveBarcodeForLineItem(item, resolvedBranchId);
                                if (!resolvedThermalBc) return null;
                                return (
                                  <div className="text-[0.82em] font-normal text-black break-all text-left tabular-nums">
                                    BC: {resolvedThermalBc}
                                  </div>
                                );
                              })()}
                              {(item.imei1 || item.serialNumber) && (
                                <div className="text-[0.82em] font-normal text-black break-all text-left tabular-nums">
                                  {item.imei1 ? `IMEI: ${item.imei1}` : `S/N: ${item.serialNumber}`}
                                </div>
                              )}
                              {!isPurchase && hasRealThermalWarranty && (
                                <div className="text-[0.82em] font-normal text-black text-left">
                                  Warranty: {cleanThermalWarranty}
                                </div>
                              )}
                              {hasLinkedSalesReturn &&
                                linkedSaleReturnSummary &&
                                (linkedSaleReturnSummary.lineReturnedQty[idx] || 0) > 0 && (
                                  <div className="text-[0.82em] font-semibold text-black text-left tabular-nums">
                                    Returned Qty: {linkedSaleReturnSummary.lineReturnedQty[idx]} / {item.quantity}
                                  </div>
                                )}
                              <div className="flex justify-between items-baseline gap-2 font-normal tabular-nums text-[0.94em] text-black">
                                <span className="shrink-0 text-left">
                                  {item.quantity} {item.unit || 'PCS'} @{' '}
                                  {unitPriceDisp % 1 === 0 ? unitPriceDisp.toFixed(0) : unitPriceDisp.toFixed(2)}
                                </span>
                                <span className="font-semibold text-right shrink-0">{totalDisp.toFixed(2)}</span>
                              </div>
                            </div>
                          );
                        })}

                      {isService && srvJob && (
                        <div className="space-y-1 text-[0.9em] text-black">
                          <div>
                            <strong>Device:</strong> {srvJob.deviceType} — {srvJob.brand} {srvJob.model}
                          </div>
                          {srvJob.imeiOrSerial && (
                            <div className="font-mono break-all">
                              <strong>IMEI 1:</strong> {srvJob.imeiOrSerial}
                            </div>
                          )}
                          {srvJob.imei2 && (
                            <div className="font-mono break-all">
                              <strong>IMEI 2:</strong> {srvJob.imei2}
                            </div>
                          )}
                          {srvJob.accessoriesReceived && (
                            <div className="break-words">
                              <strong>SIM/Card &amp; Acc:</strong> {srvJob.accessoriesReceived}
                            </div>
                          )}
                          <div className="break-words">
                            <strong>Problem / Cond:</strong> {srvJob.problemDescription}
                          </div>
                          {srvJob.deliveryDate && (
                            <div className="font-mono">
                              <strong>Return Date:</strong> {srvJob.deliveryDate}
                            </div>
                          )}
                          <div>
                            <strong>Status:</strong> {srvJob.status}
                          </div>
                          {srvJob.warrantyDetails && (
                            <div className="text-[0.82em] pt-0.5 break-words">
                              <strong>Note:</strong> {srvJob.warrantyDetails}
                            </div>
                          )}
                        </div>
                      )}
                      {hasLinkedSalesReturn && linkedSaleReturnSummary && (
                        <div className="border-t border-dashed border-black pt-1 space-y-0.5 text-[0.84em] font-mono text-black">
                          <div className="font-semibold uppercase">
                            SALES RETURN ({linkedSaleReturnSummary.totalReturnedQty}/{linkedSaleReturnSummary.totalSoldQty})
                          </div>
                          {linkedSaleReturnSummary.returnedItemSummary.map((ri, rIdx) => (
                            <div key={rIdx} className="leading-snug break-words">
                              {ri.nameEn} x{ri.quantity}
                              {ri.barcode ? ` [BC:${ri.barcode}]` : ''}
                            </div>
                          ))}
                          <div className="flex justify-between gap-2 font-medium">
                            <span>Refund:</span>
                            <span>{conv(linkedSaleReturnSummary.totalRefunded).toFixed(2)}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-black my-1" />

                    {/* Footer Bilingual Summary — For Non-Billing Handover Job Sheets show Signatures ONLY (Zero Money/Price Fields) */}
                    {isService && srvJob ? (
                      <div className="space-y-3 pt-2 text-[0.86em] text-black">
                        <div className="pt-3">
                          <div className="text-center min-h-[14px] text-[0.85em]">
                            {srvJob.customerSignature || ''}
                          </div>
                          <div className="border-t border-dashed border-black pt-0.5 text-center font-semibold uppercase">
                            Customer Signature
                          </div>
                        </div>
                        <div className="pt-3">
                          <div className="text-center min-h-[14px] text-[0.85em]">
                            {srvJob.technicianSignature || srvJob.technicianName || ''}
                          </div>
                          <div className="border-t border-dashed border-black pt-0.5 text-center font-semibold uppercase">
                            Authorized Shop Signature
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5 font-mono font-normal tabular-nums text-[0.92em]">
                        <div className="flex justify-between gap-1.5">
                          <span className="whitespace-nowrap">
                            Total Qty {secondaryLang !== 'none' && <span dir="rtl" style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}>الكمية الاجمالية</span>}
                          </span>
                          <span className="font-medium shrink-0 tabular-nums">{totalQtySum}</span>
                        </div>
                        <div className="flex justify-between gap-1.5">
                          <span className="whitespace-nowrap">
                            Sub Total {secondaryLang !== 'none' && <span dir="rtl" style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}>المبلغ</span>}:
                          </span>
                          <span className="shrink-0 tabular-nums">{subtotalDisplay.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between gap-1.5">
                          <span className="whitespace-nowrap">
                            Discount {secondaryLang !== 'none' && <span dir="rtl" style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}>خصم</span>}:
                          </span>
                          <span className="shrink-0 tabular-nums">{discountDisplay.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between items-baseline gap-1.5 text-[1.08em] font-bold pt-0.5">
                          <span className="whitespace-nowrap">
                            Total {secondaryLang !== 'none' && <span dir="rtl" style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}>المجموع</span>}:
                          </span>
                          <span className="shrink-0 tabular-nums">{grandTotalDisplay.toFixed(2)}</span>
                        </div>

                        {/* Customer Copy (ATM / POS Card): strictly show ONLY customer payment given/swiped */}
                        {isCustomerCardCopy && cardBreakdown ? (
                          <>
                            <div className="border-t border-dashed border-black my-1" />
                            <div className="flex justify-between gap-2 font-semibold text-[0.86em] pt-0.5">
                              <span className="whitespace-nowrap">Card/ATM Paid:</span>
                              <span className="whitespace-nowrap shrink-0 tabular-nums">
                                {currency} {conv(cardBreakdown.gross).toFixed(2)}
                              </span>
                            </div>
                            {cardBreakdown.cashPart > 0 && (
                              <>
                                <div className="flex justify-between text-[0.88em]">
                                  <span>Cash Paid:</span>
                                  <span className="whitespace-nowrap shrink-0 tabular-nums">
                                    {currency} {conv(cardBreakdown.cashPart).toFixed(2)}
                                  </span>
                                </div>
                                <div className="flex justify-between font-semibold text-[0.9em]">
                                  <span>Total Paid:</span>
                                  <span className="whitespace-nowrap shrink-0 tabular-nums">
                                    {currency} {conv(cardBreakdown.totalTaken).toFixed(2)}
                                  </span>
                                </div>
                              </>
                            )}
                            {balance > 0 && (
                              <div className="flex justify-between font-medium text-[0.88em]">
                                <span>Balance Due:</span>
                                <span className="whitespace-nowrap shrink-0 tabular-nums">{conv(balance).toFixed(2)}</span>
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            {(paidAmount > 0 || balance > 0) && (
                              <div className="flex justify-between text-[0.88em] pt-0.5">
                                <span>Paid ({paymentMethod.toUpperCase()}):</span>
                                <span className="whitespace-nowrap shrink-0 tabular-nums">{(isPurchase ? paidAmount : conv(paidAmount)).toFixed(2)}</span>
                              </div>
                            )}
                            {balance > 0 && (
                              <div className="flex justify-between font-medium text-[0.88em]">
                                <span>Balance Due:</span>
                                <span className="whitespace-nowrap shrink-0 tabular-nums">{(isPurchase ? balance : conv(balance)).toFixed(2)}</span>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    {/* Shop Copy (ATM / POS Card): show total taken, amount cut, service charge, total deducted & shop net */}
                    {isShopCardCopy && cardBreakdown && (
                      <>
                        <div className="border-t border-dashed border-black my-1" />
                        <div className="space-y-0.5 text-[0.84em] font-mono font-normal tabular-nums bg-white">
                          <div className="font-semibold text-center uppercase">
                            ATM / POS SETTLEMENT (SHOP COPY)
                          </div>
                          {cardBreakdown.cashPart > 0 && (
                            <>
                              <div className="flex justify-between items-baseline gap-1">
                                <span className="whitespace-nowrap">Card Swiped:</span>
                                <span className="whitespace-nowrap shrink-0">
                                  {currency} {conv(cardBreakdown.gross).toFixed(2)}
                                </span>
                              </div>
                              <div className="flex justify-between items-baseline gap-1">
                                <span className="whitespace-nowrap">Cash Taken:</span>
                                <span className="whitespace-nowrap shrink-0">
                                  {currency} {conv(cardBreakdown.cashPart).toFixed(2)}
                                </span>
                              </div>
                            </>
                          )}
                          <div className="flex justify-between items-baseline gap-1 font-medium">
                            <span className="whitespace-nowrap">Total Taken:</span>
                            <span className="whitespace-nowrap shrink-0">
                              {currency} {conv(cardBreakdown.totalTaken).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between items-baseline gap-1">
                            <span className="whitespace-nowrap">Card Fee ({cardBreakdown.feePct}%):</span>
                            <span className="whitespace-nowrap shrink-0">
                              -{currency} {conv(cardBreakdown.feeAmt).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between items-baseline gap-1">
                            <span className="whitespace-nowrap">Service Charge:</span>
                            <span className="whitespace-nowrap shrink-0">
                              -{currency} {conv(cardBreakdown.serviceAmt).toFixed(2)}
                            </span>
                          </div>
                          {cardBreakdown.tipsAmt > 0 && (
                            <div className="flex justify-between items-baseline gap-1">
                              <span className="truncate">
                                Tips{cardBreakdown.tipsRecipient ? ` (${cardBreakdown.tipsRecipient})` : ''}:
                              </span>
                              <span className="whitespace-nowrap shrink-0">
                                -{currency} {conv(cardBreakdown.tipsAmt).toFixed(2)}
                              </span>
                            </div>
                          )}
                          {Math.abs(cardBreakdown.manualAdj) > 0.001 && (
                            <div className="flex justify-between items-baseline gap-1">
                              <span className="whitespace-nowrap">Adjustment:</span>
                              <span className="whitespace-nowrap shrink-0">
                                {cardBreakdown.manualAdj > 0 ? '-' : '+'}
                                {currency} {Math.abs(conv(cardBreakdown.manualAdj)).toFixed(2)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between items-baseline gap-1">
                            <span className="whitespace-nowrap">Total Deducted:</span>
                            <span className="whitespace-nowrap shrink-0">
                              -{currency} {conv(cardBreakdown.totalDeduction).toFixed(2)}
                            </span>
                          </div>
                          <div className="border-t border-dotted border-black my-0.5" />
                          <div className="flex justify-between items-baseline gap-1 font-semibold">
                            <span className="whitespace-nowrap">Shop Net:</span>
                            <span className="whitespace-nowrap shrink-0">
                              {currency} {Number.isInteger(conv(cardBreakdown.netReceived)) ? conv(cardBreakdown.netReceived).toFixed(0) : conv(cardBreakdown.netReceived).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </>
                    )}

                    <div className="border-t border-black my-1.5" />
                    <div className="text-center py-0.5 space-y-0.5 font-normal">
                      <div className="font-normal text-[0.94em]">{footerNoteText}</div>
                      {secondaryLang !== 'none' && (
                        <div
                          className="text-[0.86em]"
                          style={{ fontFamily: `'Noto Sans Arabic', ${activePrintFontStack}` }}
                          dir="rtl"
                        >
                          شكراً لزيارتكم
                        </div>
                      )}
                      {salesReprintInfo.isReprint && (
                        <div className="text-[0.72em] leading-tight font-mono pt-0.5 break-words">
                          <div className="font-semibold tracking-wider uppercase">REPRINT</div>
                          <div>{salesReprintInfo.reprintTimestampText}</div>
                        </div>
                      )}
                      <div className="text-[0.7em] leading-tight opacity-80 pt-0.5 break-words">
                        <div>Power by Billing App</div>
                        <div>Create by Jahangir</div>
                      </div>
                    </div>
                    <div className="border-t border-black my-1" />
                  </div>
                );
              };

              return (
                <div
                  ref={printableAreaRef}
                  data-erp-print-surface="true"
                  data-erp-bill-bold={billBold ? 'true' : 'false'}
                  className={`erp-common-print-thermal ${
                    printFormat === 'thermal76'
                      ? 'print-receipt-76mm'
                      : printFormat === 'thermal80'
                      ? 'print-receipt-80mm'
                      : 'print-receipt-58mm'
                  } mx-auto bg-white text-black border border-slate-300 h-fit shrink-0 box-border overflow-x-hidden`}
                  style={{
                    width: `${thermalMetrics.unscaledWidthMm}mm`,
                    maxWidth: `${thermalMetrics.unscaledWidthMm}mm`,
                    boxSizing: 'border-box',
                    fontSize: `${effectiveThermalFontSizePx}px`,
                    lineHeight:
                      printFormat === 'thermal76'
                        ? Math.max(1.2, Math.min(1.85, (epsonCfg.lineSpacingMm || 4.23) / 3.25))
                        : thermalLineSpacing,
                    letterSpacing:
                      printFormat === 'thermal76' && epsonCfg.characterSpacingDots > 0
                        ? `${epsonCfg.characterSpacingDots * 0.45}px`
                        : '0.01em',
                    paddingTop: `${printerCfg.headerSpacingMm ?? epsonCfg.headerSpacingMm ?? 1.5}mm`,
                    paddingRight: `${thermalMetrics.padRightMm}mm`,
                    paddingBottom: '1.5mm',
                    paddingLeft: `${thermalMetrics.padLeftMm}mm`,
                    transform: thermalMetrics.transformCss,
                    transformOrigin: 'top center',
                    fontFamily: activePrintFontStack,
                    backgroundColor: '#FFFFFF',
                    fontWeight: billBold ? 700 : 400,
                    textAlign: printerCfg.alignment || epsonCfg.textAlignment || 'left',
                    WebkitPrintColorAdjust: 'exact',
                    printColorAdjust: 'exact',
                  }}
                  dir="ltr"
                >
                  {thermalCopyVariants.map((variant, idx) => (
                    <React.Fragment key={variant}>
                      {idx > 0 && (
                        <div className="my-4 py-1.5 border-y border-dashed border-black text-center text-[0.78em] font-mono tracking-widest uppercase">
                          --- CUT / TEAR HERE ---
                        </div>
                      )}
                      {renderThermalReceiptCopy(variant)}
                    </React.Fragment>
                  ))}
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
