import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Barcode as BarcodeIcon,
  CheckCheck,
  CheckCircle2,
  CheckSquare,
  Filter,
  History,
  ListChecks,
  Package,
  PlusCircle,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { EmployeeUser, ExpenseOutRecord, ExpenseProductStockItem } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { expenseProductAndAtmService } from '../services/expenseProductAndAtmService';
import { useLanguage } from '../i18n/LanguageContext';
import { triggerSavedToast } from '../services/notifySave';
import {
  renderCommonPrintFooterHtml,
  renderCommonPrintHeaderHtml,
  resolveCommonPrintHeaderData,
} from '../utils/commonPrintHeader';
import { printHtmlInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import {
  buildUnifiedPrintCss,
  getPrintFontStack,
  PRINT_GOOGLE_FONTS_LINK_HTML,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';
import {
  GlobalReceiptPrintAdjustment,
  useGlobalReceiptPrintAdjustment,
} from '../services/receiptPrintAdjustmentService';
import type { BillPrinterProfile } from '../services/printerProfileService';

interface ExpenseProductPanelProps {
  currentUser: EmployeeUser;
  branchId: string;
  defaultSupplier?: string;
  defaultInvoiceRef?: string;
  isModal?: boolean;
  isFullDisplay?: boolean;
  onCloseModal?: () => void;
}

type ExpenseVoucherPrintFormat = 'A4' | 'THERMAL_80' | 'EPSON_76' | 'THERMAL_58';

interface BranchStockCandidate {
  module: 'mobile' | 'watch' | 'accessory';
  id: string;
  name: string;
  barcode: string;
  itemCode: string;
  imei?: string;
  availableStock: number;
  costPrice: number;
  supplier: string;
  invoiceRef?: string;
  categoryLabel: string;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDate(ymd?: string): string {
  if (!ymd) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd.trim());
  if (!match) return ymd;
  const yy = match[1].slice(-2);
  const mm = Number(match[2]) - 1;
  const dd = match[3];
  const monthLabel = MONTHS_SHORT[mm] || match[2];
  return `${dd}-${monthLabel}-${yy}`;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function escapeHtml(val?: string | number | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isItemPending(item: ExpenseProductStockItem): boolean {
  return Number(item.availableQuantity || 0) > 0 && item.expenseStatus !== 'consumed';
}

function getPendingItemCost(item: ExpenseProductStockItem): number {
  const avail = Math.max(0, Number(item.availableQuantity || 0));
  const unit = Math.max(0, Number(item.purchasePrice || 0));
  return round2(avail * unit);
}

export const ExpenseProductPanel: React.FC<ExpenseProductPanelProps> = ({
  currentUser,
  branchId,
  defaultSupplier = '',
  defaultInvoiceRef = '',
  isModal = false,
  isFullDisplay = false,
  onCloseModal,
}) => {
  const { t } = useLanguage();
  const [open, setOpen] = useState(isModal || isFullDisplay ? true : false);
  const [, setTick] = useState(0);

  // Add Product form state
  const [productName, setProductName] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [purchaseQuantity, setPurchaseQuantity] = useState('1');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [supplier, setSupplier] = useState(defaultSupplier);
  const [invoiceRefInput, setInvoiceRefInput] = useState(defaultInvoiceRef);
  const [selectedStockItem, setSelectedStockItem] = useState<BranchStockCandidate | null>(null);
  const [autoExpenseOnStockAdd, setAutoExpenseOnStockAdd] = useState(true);
  const [stockDropdownOpen, setStockDropdownOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Filter & Selection state (matching Stitch reference design)
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSupplier, setFilterSupplier] = useState('all');
  const [filterSelection, setFilterSelection] = useState<'all' | 'selected' | 'unselected'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'Pending' | 'Expensed'>('all');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [showVoucherHistory, setShowVoucherHistory] = useState(false);
  const [showSideExpenseList, setShowSideExpenseList] = useState(true);
  const [sideListTab, setSideListTab] = useState<'pending' | 'all' | 'expensed'>('pending');

  // Unified Print Modal state (uses the exact same UnifiedPrintModalChrome as InvoiceModal & PaymentVoucherPrintModal)
  const [printingOutRecords, setPrintingOutRecords] = useState<ExpenseOutRecord[] | null>(null);
  const [printFormat, setPrintFormat] = useState<ExpenseVoucherPrintFormat>('EPSON_76');
  const [selectedPrinterName, setSelectedPrinterName] = useState<string | undefined>(undefined);
  const [receiptFontSizePx, setReceiptFontSizePx] = useState<number>(13);
  const [receiptBold, setReceiptBold] = useState<boolean>(false);
  const [printStyleTick, setPrintStyleTick] = useState<number>(0);
  const { adjustment: globalPrintAdj } = useGlobalReceiptPrintAdjustment();
  const [liveAdjDraft, setLiveAdjDraft] = useState<GlobalReceiptPrintAdjustment | null>(null);

  const selectAllCheckboxRef = useRef<HTMLInputElement | null>(null);
  const addFormContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const unsubExp = expenseProductAndAtmService.subscribe(() => setTick((v) => v + 1));
    const unsubErp = erpStore.subscribe(() => setTick((v) => v + 1));
    return () => {
      unsubExp();
      unsubErp();
    };
  }, []);

  useEffect(() => {
    if (!stockDropdownOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (addFormContainerRef.current && !addFormContainerRef.current.contains(ev.target as Node)) {
        setStockDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [stockDropdownOpen]);

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setPrintStyleTick((v) => v + 1));
  }, []);

  // Close print modal cleanly on Escape without triggering parent Back navigation
  useEffect(() => {
    if (!printingOutRecords || printingOutRecords.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPrintingOutRecords(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [printingOutRecords]);

  const currencyLabel = erpStore.settings.currency || 'QAR';
  const formatCurrency = (amount: number) => `${currencyLabel} ${round2(amount).toFixed(2)}`;

  // Resolve strict concrete branch ID for saving new records (never 'ALL')
  const effectiveBranchId = useMemo(() => {
    if (branchId && branchId !== 'ALL') return branchId;
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') return erpStore.activeBranchId;
    if (currentUser?.branchId && currentUser.branchId !== 'ALL') return currentUser.branchId;
    return erpStore.getDefaultBranchId() || 'br-main';
  }, [branchId, currentUser?.branchId]);

  // Strictly branch-isolated live data (zero dummy data)
  const scopeBranchId = branchId === 'ALL' ? 'ALL' : effectiveBranchId;
  const items = expenseProductAndAtmService.listExpenseProducts(scopeBranchId);
  const outRecords = expenseProductAndAtmService.listExpenseOutRecords(scopeBranchId);

  // Strictly branch-isolated in-stock items from Stock Master (Accessories/Parts, Watches, Mobiles)
  const branchStockItems: BranchStockCandidate[] = [];
  erpStore.accessories.forEach((a) => {
    if (!a.isDeleted && !a.noStockServiceWork && a.branchId === effectiveBranchId && Number(a.stock || 0) > 0) {
      branchStockItems.push({
        module: 'accessory',
        id: a.id,
        name: a.nameEn || a.sku || a.barcode,
        barcode: a.barcode || '',
        itemCode: a.itemCode || a.sku || '',
        availableStock: Number(a.stock || 0),
        costPrice: Number(a.purchasePrice || 0),
        supplier: a.supplierName || 'Shop Stock',
        categoryLabel: a.category || 'Accessory / Part',
      });
    }
  });
  erpStore.watches.forEach((w) => {
    if (!w.isDeleted && w.branchId === effectiveBranchId && Number(w.stock || 0) > 0) {
      branchStockItems.push({
        module: 'watch',
        id: w.id,
        name: w.nameEn || `${w.brand} ${w.model}`.trim(),
        barcode: w.barcode || '',
        itemCode: w.itemCode || w.serialNumber || '',
        availableStock: Number(w.stock || 0),
        costPrice: Number(w.purchasePrice || 0),
        supplier: w.supplierName || 'Shop Stock',
        categoryLabel: 'Watch',
      });
    }
  });
  erpStore.mobilePhones.forEach((m) => {
    if (!m.isDeleted && m.branchId === effectiveBranchId && m.status === 'in_stock') {
      branchStockItems.push({
        module: 'mobile',
        id: m.id,
        name: m.nameEn || `${m.brand} ${m.model}`.trim(),
        barcode: m.barcode || m.imei1 || '',
        itemCode: m.productCode || m.imei1 || '',
        imei: m.imei1 || undefined,
        availableStock: 1,
        costPrice: Number(m.purchasePrice || 0),
        supplier: m.supplierName || 'Shop Stock',
        invoiceRef: m.purchaseInvoiceNumber || undefined,
        categoryLabel: 'Mobile',
      });
    }
  });

  const stockPickerQuery = (productName.trim() || barcodeInput.trim()).toLowerCase();
  const matchedStockSuggestions = branchStockItems
    .filter((st) => {
      if (!stockPickerQuery) return true;
      return (
        st.name.toLowerCase().includes(stockPickerQuery) ||
        st.barcode.toLowerCase().includes(stockPickerQuery) ||
        st.itemCode.toLowerCase().includes(stockPickerQuery) ||
        (st.imei || '').toLowerCase().includes(stockPickerQuery) ||
        st.categoryLabel.toLowerCase().includes(stockPickerQuery)
      );
    })
    .slice(0, 12);

  const handleSelectBranchStockItem = (st: BranchStockCandidate) => {
    setSelectedStockItem(st);
    setProductName(st.name);
    setBarcodeInput(st.barcode || st.itemCode);
    setPurchaseQuantity('1');
    setPurchasePrice(String(round2(st.costPrice)));
    setSupplier(st.supplier || 'Shop Stock');
    if (st.invoiceRef) {
      setInvoiceRefInput(st.invoiceRef);
    } else if (!invoiceRefInput.trim()) {
      setInvoiceRefInput(`STK-USE-${Date.now().toString().slice(-4)}`);
    }
    setStockDropdownOpen(false);
    setError(null);
  };

  // Lookup product by id & latest active voucher by product id
  const productById = useMemo(() => {
    const map = new Map<string, ExpenseProductStockItem>();
    items.forEach((it) => map.set(it.id, it));
    return map;
  }, [items]);

  const latestVoucherByProductId = useMemo(() => {
    const map = new Map<string, ExpenseOutRecord>();
    outRecords.forEach((rec) => {
      if (rec.status === 'active' && !map.has(rec.expenseProductId)) {
        map.set(rec.expenseProductId, rec);
      }
    });
    return map;
  }, [outRecords]);

  // Unique suppliers from real items in this branch
  const availableSuppliers = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.supplier && it.supplier.trim()) set.add(it.supplier.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  // Pending & Selected metrics
  const pendingItems = useMemo(() => items.filter((it) => isItemPending(it)), [items]);
  const expensedItems = useMemo(() => items.filter((it) => !isItemPending(it)), [items]);
  const sideListItems = useMemo(() => {
    if (sideListTab === 'pending') return pendingItems;
    if (sideListTab === 'expensed') return expensedItems;
    return items;
  }, [sideListTab, pendingItems, expensedItems, items]);
  const totalPendingQty = useMemo(
    () => pendingItems.reduce((sum, it) => sum + Math.max(0, Number(it.availableQuantity || 0)), 0),
    [pendingItems]
  );

  const selectedPendingItems = useMemo(
    () => pendingItems.filter((it) => Boolean(selectedIds[it.id])),
    [pendingItems, selectedIds]
  );

  const totalItemsCount = items.length;

  const pendingCostTotal = useMemo(
    () => round2(pendingItems.reduce((sum, it) => sum + getPendingItemCost(it), 0)),
    [pendingItems]
  );

  const selectedCostTotal = useMemo(
    () => round2(selectedPendingItems.reduce((sum, it) => sum + getPendingItemCost(it), 0)),
    [selectedPendingItems]
  );

  const selectedCount = selectedPendingItems.length;

  // Keep header checkbox indeterminate state in sync
  useEffect(() => {
    const el = selectAllCheckboxRef.current;
    if (!el) return;
    if (pendingItems.length > 0 && selectedCount === pendingItems.length) {
      el.checked = true;
      el.indeterminate = false;
    } else if (selectedCount > 0) {
      el.checked = false;
      el.indeterminate = true;
    } else {
      el.checked = false;
      el.indeterminate = false;
    }
  }, [pendingItems.length, selectedCount]);

  // Filtered rows matching search (name, barcode, itemCode, supplier, invoice, stock-out date, voucher)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const pending = isItemPending(item);
      const displayStatus: 'Pending' | 'Expensed' = pending ? 'Pending' : 'Expensed';
      const isSelected = pending && Boolean(selectedIds[item.id]);
      const linkedVoucher = latestVoucherByProductId.get(item.id);
      const stockOutDate = item.lastExpenseOutDate || linkedVoucher?.date || '';
      const stockOutVoucher = item.lastExpenseOutInvoice || linkedVoucher?.id || '';

      const matchesStatus = filterStatus === 'all' || displayStatus === filterStatus;
      const matchesSupplier = filterSupplier === 'all' || item.supplier === filterSupplier;
      const matchesSelection =
        filterSelection === 'all' ||
        (filterSelection === 'selected' && isSelected) ||
        (filterSelection === 'unselected' && !isSelected);
      const matchesQuery =
        !q ||
        item.productName.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.itemCode || '').toLowerCase().includes(q) ||
        (item.supplier || '').toLowerCase().includes(q) ||
        (item.invoiceReference || '').toLowerCase().includes(q) ||
        stockOutDate.toLowerCase().includes(q) ||
        formatShortDate(stockOutDate).toLowerCase().includes(q) ||
        stockOutVoucher.toLowerCase().includes(q);

      return matchesStatus && matchesSupplier && matchesSelection && matchesQuery;
    });
  }, [items, searchQuery, filterSupplier, filterSelection, filterStatus, selectedIds, latestVoucherByProductId]);

  const liveAutoCost = round2((Number(purchaseQuantity) || 0) * (Number(purchasePrice) || 0));

  // Helper to post real shop expense into ERP Cashbook (synced with offline-first store & Firestore)
  const postToShopCashbook = (rec: ExpenseOutRecord, supplierName: string) => {
    if (rec.totalCost <= 0) return;
    try {
      erpStore.addCashbookEntry(
        {
          branchId: rec.branchId || effectiveBranchId,
          type: 'cash_out',
          category: 'shop_supplies',
          amount: rec.totalCost,
          paymentMethod: 'cash',
          referenceId: rec.id,
          referenceType: 'direct',
          partyName: supplierName || 'Shop Consumables',
          description: `EXPENSE OUT: ${rec.productName}${rec.barcode ? ` [${rec.barcode}]` : ''} x ${rec.quantityOut}${rec.invoiceReference ? ` | Inv: ${rec.invoiceReference}` : ''}`,
          date: rec.date,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
    } catch {
      // Non-blocking if cashbook has any guard
    }
  };

  // Resolve active print document HTML & CSS for live preview + print (preserves Epson TM-U220 & Zebra GC420t 52x25mm)
  const activePrintAdj = liveAdjDraft || globalPrintAdj;

  const builtPrintDoc = useMemo(() => {
    void printStyleTick;
    if (!printingOutRecords || printingOutRecords.length === 0) {
      return { bodyHtml: '', pageCss: 'size: A4 portrait; margin: 10mm;', extraCss: '', branchTitle: '', voucherNo: '' };
    }
    const records = printingOutRecords;
    const primary = records[0];
    const headerData = resolveCommonPrintHeaderData(primary.branchId || effectiveBranchId);
    const grandTotal = round2(records.reduce((s, r) => s + r.totalCost, 0));
    const voucherNo = records.length === 1 ? primary.id : `${primary.id} (+${records.length - 1})`;
    const fontStack = getPrintFontStack(activePrintAdj.fontFamily);
    const weightCss = receiptBold ? '700' : '500';
    const scalePct = Number(activePrintAdj.scalePercent || 100);
    const leftMm = Number(activePrintAdj.marginLeftMm || 0);
    const rightMm = Number(activePrintAdj.marginRightMm || 0);

    const resolveRecordMeta = (rec: ExpenseOutRecord) => {
      const prod = productById.get(rec.expenseProductId);
      return {
        barcode: rec.barcode || prod?.barcode || '',
        itemCode: rec.itemCode || prod?.itemCode || '',
        invoiceRef: rec.invoiceReference || prod?.invoiceReference || '',
        supplier: prod?.supplier || '',
      };
    };

    if (printFormat === 'EPSON_76') {
      // Preserves Epson TM-U220 direct text receipt layout (76mm)
      const lines: string[] = [
        headerData.branchTitle,
        'EXPENSE OUT VOUCHER / إيصال صرف مصروف',
        '========================================',
        `Voucher #   : ${voucherNo}`,
        `Out Date    : ${primary.date}`,
        `Issued By   : ${primary.issuedBy}`,
        '----------------------------------------',
      ];
      records.forEach((r, index) => {
        const meta = resolveRecordMeta(r);
        lines.push(`${index + 1}. ${r.productName}`);
        if (meta.barcode || meta.itemCode) {
          lines.push(`   Code/BC  : ${[meta.itemCode, meta.barcode].filter(Boolean).join(' / ')}`);
        }
        if (meta.invoiceRef) {
          lines.push(`   Inv Ref  : ${meta.invoiceRef}`);
        }
        lines.push(
          `   Qty ${r.quantityOut} x ${formatCurrency(r.unitCost)} = ${formatCurrency(r.totalCost)}`
        );
      });
      lines.push('----------------------------------------');
      lines.push(`TOTAL EXPENSE: ${formatCurrency(grandTotal)}`);
      lines.push('========================================');
      lines.push('Thank You / شكرا');

      return {
        branchTitle: headerData.branchTitle,
        voucherNo,
        pageCss: `size: 76mm auto; margin: 1mm ${rightMm}mm 2mm ${leftMm}mm;`,
        extraCss: `
          body { margin: 0; padding: 0; background: #fff; color: #000; font-family: ${fontStack}; }
          .epson-pre {
            font-family: 'Courier New', Courier, monospace;
            font-size: ${Math.max(10, Math.min(18, receiptFontSizePx - 1))}px;
            font-weight: ${weightCss};
            line-height: 1.35;
            white-space: pre-wrap;
            word-break: break-word;
            margin: 0;
            padding: 3mm 2mm;
            width: 72mm;
            zoom: ${scalePct}%;
          }
        `,
        bodyHtml: `<pre class="epson-pre">${escapeHtml(lines.join('\n'))}</pre>`,
      };
    }

    const isThermal = printFormat === 'THERMAL_80' || printFormat === 'THERMAL_58';
    const rollWidthMm = printFormat === 'THERMAL_58' ? 58 : 80;
    const contentWidthMm = printFormat === 'THERMAL_58' ? 54 : 76;

    const headerHtml = renderCommonPrintHeaderHtml(headerData, {
      layout: isThermal ? 'thermal76' : 'a4',
      documentTitle: 'EXPENSE OUT VOUCHER / إيصال صرف مصروف',
      documentSubtitle: voucherNo,
    });
    const footerHtml = renderCommonPrintFooterHtml(headerData, {
      layout: isThermal ? 'thermal76' : 'a4',
      signatures: ['Issued By / الموظف', 'Approved By / المدير'],
      noteText: 'Shop Consumables / Expense Out Receipt',
    });

    if (isThermal) {
      const itemsHtml = records
        .map((r) => {
          const meta = resolveRecordMeta(r);
          const subLine = [
            meta.barcode ? `BC: ${meta.barcode}` : '',
            meta.itemCode ? `Code: ${meta.itemCode}` : '',
            meta.invoiceRef ? `Inv: ${meta.invoiceRef}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          return `
            <div style="padding:3px 0;border-bottom:1px dashed #94a3b8;">
              <div style="display:flex;justify-content:space-between;gap:4px;">
                <strong>${escapeHtml(r.productName)}</strong>
                <strong>${escapeHtml(formatCurrency(r.totalCost))}</strong>
              </div>
              ${subLine ? `<div style="font-size:0.85em;color:#334155;">${escapeHtml(subLine)}</div>` : ''}
              <div style="display:flex;justify-content:space-between;font-size:0.88em;">
                <span>Qty: ${r.quantityOut} × ${escapeHtml(formatCurrency(r.unitCost))}</span>
                <span>Out: ${escapeHtml(r.date)}</span>
              </div>
            </div>
          `;
        })
        .join('');

      return {
        branchTitle: headerData.branchTitle,
        voucherNo,
        pageCss: `size: ${rollWidthMm}mm auto; margin: 2mm ${rightMm}mm 2mm ${leftMm}mm;`,
        extraCss: `
          body {
            margin: 0;
            padding: 0;
            background: #fff;
            color: #000;
            font-family: ${fontStack};
            font-size: ${receiptFontSizePx}px;
            font-weight: ${weightCss};
          }
          .thermal-wrap {
            width: ${contentWidthMm}mm;
            padding: 2mm;
            box-sizing: border-box;
            zoom: ${scalePct}%;
          }
        `,
        bodyHtml: `
          <div class="erp-common-print-thermal thermal-wrap" data-erp-print-surface="true">
            ${headerHtml}
            <div class="erp-common-kv-row"><span>Voucher #:</span><strong>${escapeHtml(voucherNo)}</strong></div>
            <div class="erp-common-kv-row"><span>Stock Out Date:</span><strong>${escapeHtml(primary.date)}</strong></div>
            <div class="erp-common-kv-row"><span>Branch:</span><span>${escapeHtml(headerData.branchTitle)}</span></div>
            <div class="erp-common-kv-row"><span>Issued By:</span><span>${escapeHtml(primary.issuedBy)}</span></div>
            <div class="erp-common-divider"></div>
            ${itemsHtml}
            <div class="erp-common-total-row" style="margin-top:6px;">
              <span>Total Expense:</span>
              <span>${escapeHtml(formatCurrency(grandTotal))}</span>
            </div>
            ${footerHtml}
          </div>
        `,
      };
    }

    // A4 Sheet
    const rowsHtml = records
      .map((r, idx) => {
        const meta = resolveRecordMeta(r);
        const codeCell = [meta.barcode, meta.itemCode].filter(Boolean).join(' / ') || '—';
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${escapeHtml(r.productName)}</strong></td>
            <td style="font-family:monospace;">${escapeHtml(codeCell)}</td>
            <td style="font-family:monospace;">${escapeHtml(meta.invoiceRef || '—')}</td>
            <td style="white-space:nowrap;">${escapeHtml(formatShortDate(r.date))}</td>
            <td style="text-align:right;font-family:monospace;">${r.quantityOut}</td>
            <td style="text-align:right;font-family:monospace;">${escapeHtml(formatCurrency(r.unitCost))}</td>
            <td style="text-align:right;font-family:monospace;"><strong>${escapeHtml(formatCurrency(r.totalCost))}</strong></td>
          </tr>
        `;
      })
      .join('');

    return {
      branchTitle: headerData.branchTitle,
      voucherNo,
      pageCss: 'size: A4 portrait; margin: 10mm;',
      extraCss: `
        body { margin: 0; padding: 0; background: #fff; color: #0f172a; font-family: ${fontStack}; }
        .a4-wrap { padding: 14px; font-size: 12px; }
        .erp-common-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        .erp-common-table th, .erp-common-table td { border: 1px solid #cbd5e1; padding: 6px 8px; }
        .erp-common-table th { background: #f8fafc; font-size: 11px; text-transform: uppercase; text-align: left; }
        .erp-common-meta-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; margin: 10px 0; font-size: 12px; }
      `,
      bodyHtml: `
        <div class="erp-common-print-doc a4-wrap" data-erp-print-surface="true">
          ${headerHtml}
          <div class="erp-common-meta-grid">
            <div><strong>Voucher #:</strong> ${escapeHtml(voucherNo)}</div>
            <div><strong>Stock Out Date:</strong> ${escapeHtml(formatShortDate(primary.date))} (${escapeHtml(primary.date)})</div>
            <div><strong>Branch:</strong> ${escapeHtml(headerData.branchTitle)}</div>
            <div><strong>Issued By:</strong> ${escapeHtml(primary.issuedBy)}</div>
          </div>
          <table class="erp-common-table">
            <thead>
              <tr>
                <th style="text-align:center;width:36px;">#</th>
                <th>Product / Item Name</th>
                <th>Barcode / Code</th>
                <th>Invoice Ref</th>
                <th>Out Date</th>
                <th style="text-align:right;">Qty Out</th>
                <th style="text-align:right;">Unit Cost</th>
                <th style="text-align:right;">Total Cost</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr>
                <td colspan="7" style="text-align:right;"><strong>Grand Total Expense</strong></td>
                <td style="text-align:right;font-family:monospace;"><strong>${escapeHtml(formatCurrency(grandTotal))}</strong></td>
              </tr>
            </tfoot>
          </table>
          ${footerHtml}
        </div>
      `,
    };
  }, [
    printingOutRecords,
    printFormat,
    effectiveBranchId,
    productById,
    activePrintAdj,
    receiptFontSizePx,
    receiptBold,
    printStyleTick,
    currencyLabel,
  ]);

  const previewHtmlDoc = useMemo(() => {
    void printStyleTick;
    const isThermal = printFormat !== 'A4';
    const surfaceCls = isThermal ? 'erp-common-print-thermal' : 'erp-common-print-doc';
    return `<!doctype html><html><head><meta charset="utf-8" />${PRINT_GOOGLE_FONTS_LINK_HTML}<style>${builtPrintDoc.extraCss}\n${buildUnifiedPrintCss()}</style></head><body data-erp-print-surface="true" class="${surfaceCls}">${builtPrintDoc.bodyHtml}</body></html>`;
  }, [builtPrintDoc, printFormat, printStyleTick]);

  const handlePrintNow = () => {
    if (!printingOutRecords || printingOutRecords.length === 0) return;
    printHtmlInHiddenIframe(builtPrintDoc.bodyHtml, {
      title: `EXPENSE-OUT-${printingOutRecords[0].id}`,
      printerName: selectedPrinterName,
      pageCss: builtPrintDoc.pageCss,
      extraCss: builtPrintDoc.extraCss,
      dir: 'ltr',
    });
  };

  const activePaperLabel =
    printFormat === 'A4'
      ? 'A4'
      : printFormat === 'THERMAL_80'
      ? '80mm'
      : printFormat === 'EPSON_76'
      ? '76mm'
      : '58mm';

  // Add Expense Product handler (supports BOTH manual consumables AND Branch Stock Master items used in shop)
  const handleAddExpenseProduct = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const trimmedName = productName.trim();
    const trimmedCode = barcodeInput.trim();
    const qtyNum = Number(purchaseQuantity);
    const priceNum = Number(purchasePrice);
    if (!trimmedName) {
      setError(t('Please enter a product name.'));
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError(t('Purchase quantity must be greater than 0.'));
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError(t('Unit cost cannot be negative.'));
      return;
    }

    try {
      let stockDeductedLabel = '';
      if (selectedStockItem) {
        // Re-verify live available stock in this branch before deducting
        const liveStock = branchStockItems.find(
          (s) => s.module === selectedStockItem.module && s.id === selectedStockItem.id
        );
        if (!liveStock || liveStock.availableStock <= 0) {
          setError(t('Selected stock item is no longer available in this branch.'));
          return;
        }
        if (selectedStockItem.module === 'mobile' && qtyNum !== 1) {
          setError(t('Serialized mobile unit quantity must be 1.'));
          return;
        }
        if (qtyNum > liveStock.availableStock) {
          setError(
            `Only ${liveStock.availableStock} unit(s) available in Stock Master for "${liveStock.name}".`
          );
          return;
        }

        erpStore.recordStockAdjustment(
          {
            branchId: effectiveBranchId,
            module: selectedStockItem.module,
            itemId: selectedStockItem.id,
            itemLabel: liveStock.name,
            type: selectedStockItem.module === 'mobile' ? 'damaged' : 'correction',
            quantityChange: -qtyNum,
            imei: selectedStockItem.imei,
            reason: `Shop Internal Use — Added to Expense Product (${invoiceRefInput.trim() || 'Shop Use'})`,
            authorizedBy: currentUser.name,
          },
          currentUser.name,
          currentUser.role
        );
        stockDeductedLabel = ` (-${qtyNum} from Stock)`;
      }

      const todayYmd = new Date().toISOString().slice(0, 10);
      const created = expenseProductAndAtmService.recordExpenseProductPurchase({
        branchId: effectiveBranchId,
        productName: trimmedName,
        barcode: (selectedStockItem?.barcode || trimmedCode) || undefined,
        itemCode: (selectedStockItem?.itemCode || trimmedCode) || undefined,
        purchaseQuantity: qtyNum,
        purchasePrice: priceNum,
        purchaseDate: todayYmd,
        supplier:
          supplier.trim() ||
          selectedStockItem?.supplier ||
          defaultSupplier ||
          (selectedStockItem ? 'Shop Stock' : 'Direct Cash Purchase'),
        invoiceReference:
          invoiceRefInput.trim() ||
          defaultInvoiceRef ||
          (selectedStockItem
            ? `STK-USE-${Date.now().toString().slice(-4)}`
            : `INV-${Date.now().toString().slice(-4)}`),
        createdBy: currentUser.name,
        sourceStockModule: selectedStockItem?.module,
        sourceStockItemId: selectedStockItem?.id,
      });

      if (selectedStockItem && autoExpenseOnStockAdd) {
        const outRec = expenseProductAndAtmService.issueExpenseOut({
          expenseProductId: created.id,
          quantityOut: created.availableQuantity,
          date: todayYmd,
          remarks: 'Shop Internal Stock Use',
          issuedBy: currentUser.name,
        });
        postToShopCashbook(outRec, created.supplier);
        setSuccess(
          `${t('Shop Stock Used & Added to Expense')}: ${created.productName}${stockDeductedLabel} • ${formatCurrency(outRec.totalCost)}`
        );
        triggerSavedToast(
          `Stock deducted & added to Expense: ${created.productName} (${formatCurrency(outRec.totalCost)})`
        );
      } else {
        setSelectedIds((prev) => ({ ...prev, [created.id]: true }));
        setSuccess(
          `${t('Added')}: ${created.productName}${stockDeductedLabel} (${formatCurrency(created.totalCost)})`
        );
        triggerSavedToast(`Expense Product added: ${created.productName}`);
      }

      setSelectedStockItem(null);
      setStockDropdownOpen(false);
      setProductName('');
      setBarcodeInput('');
      setPurchaseQuantity('1');
      setPurchasePrice('0');
      setSupplier(defaultSupplier);
      setInvoiceRefInput(defaultInvoiceRef);
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to add Expense Product.'));
    }
  };

  // Expense single row
  const handleExpenseSingle = (item: ExpenseProductStockItem) => {
    setError(null);
    setSuccess(null);
    try {
      const rec = expenseProductAndAtmService.issueExpenseOut({
        expenseProductId: item.id,
        quantityOut: item.availableQuantity,
        remarks: 'Expense Out',
        issuedBy: currentUser.name,
      });
      postToShopCashbook(rec, item.supplier);
      setSelectedIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setSuccess(`${t('Expensed')}: ${item.productName} (${formatCurrency(rec.totalCost)})`);
      triggerSavedToast(`Expensed: ${item.productName}`);
      setPrintingOutRecords([rec]);
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to expense item.'));
    }
  };

  // Expense selected items
  const handleExpenseSelected = () => {
    if (selectedPendingItems.length === 0) return;
    setError(null);
    setSuccess(null);
    const createdVouchers: ExpenseOutRecord[] = [];
    try {
      selectedPendingItems.forEach((item) => {
        const rec = expenseProductAndAtmService.issueExpenseOut({
          expenseProductId: item.id,
          quantityOut: item.availableQuantity,
          remarks: 'Expense Selected',
          issuedBy: currentUser.name,
        });
        postToShopCashbook(rec, item.supplier);
        createdVouchers.push(rec);
      });
      setSelectedIds({});
      setSuccess(`${createdVouchers.length} ${t('item(s) expensed and posted to Shop Expenses.')}`);
      triggerSavedToast(`Expensed ${createdVouchers.length} selected item(s)`);
      if (createdVouchers.length > 0) {
        setPrintingOutRecords(createdVouchers);
      }
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to expense selected items.'));
    }
  };

  // Expense all pending items
  const handleExpenseAll = () => {
    if (pendingItems.length === 0) return;
    setError(null);
    setSuccess(null);
    const createdVouchers: ExpenseOutRecord[] = [];
    try {
      pendingItems.forEach((item) => {
        const rec = expenseProductAndAtmService.issueExpenseOut({
          expenseProductId: item.id,
          quantityOut: item.availableQuantity,
          remarks: 'Expense All',
          issuedBy: currentUser.name,
        });
        postToShopCashbook(rec, item.supplier);
        createdVouchers.push(rec);
      });
      setSelectedIds({});
      setSuccess(
        `${t('All')} ${createdVouchers.length} ${t('pending item(s) expensed and posted to Shop Expenses.')}`
      );
      triggerSavedToast(`Expensed all ${createdVouchers.length} item(s)`);
      if (createdVouchers.length > 0) {
        setPrintingOutRecords(createdVouchers);
      }
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to expense all items.'));
    }
  };

  const handleToggleSelectAll = (checked: boolean) => {
    if (!checked) {
      setSelectedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    pendingItems.forEach((item) => {
      next[item.id] = true;
    });
    setSelectedIds(next);
  };

  const handleSelectFiltered = () => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      filteredItems.forEach((item) => {
        if (isItemPending(item)) next[item.id] = true;
      });
      return next;
    });
  };

  const handleDeselectFiltered = () => {
    setSelectedIds((prev) => {
      const next = { ...prev };
      filteredItems.forEach((item) => {
        delete next[item.id];
      });
      return next;
    });
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setFilterSupplier('all');
    setFilterSelection('all');
    setFilterStatus('all');
  };

  const handleDeleteItem = (item: ExpenseProductStockItem) => {
    setError(null);
    setSuccess(null);
    try {
      // If a pending item came from Branch Stock Master, restore its unused qty back to stock safely
      if (
        item.sourceStockModule &&
        item.sourceStockItemId &&
        item.sourceStockModule !== 'mobile' &&
        item.availableQuantity > 0
      ) {
        try {
          erpStore.recordStockAdjustment(
            {
              branchId: item.branchId || effectiveBranchId,
              module: item.sourceStockModule,
              itemId: item.sourceStockItemId,
              itemLabel: item.productName,
              type: 'correction',
              quantityChange: item.availableQuantity,
              reason: `Restored from deleted pending Expense Product (${item.id})`,
              authorizedBy: currentUser.name,
            },
            currentUser.name,
            currentUser.role
          );
        } catch {
          // Non-blocking if original stock record was removed
        }
      }
      expenseProductAndAtmService.deleteExpenseProduct(item.id);
      setSelectedIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      setSuccess(`${t('Deleted')}: ${item.productName}`);
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to delete product.'));
    }
  };

  const handleCancelVoucher = (rec: ExpenseOutRecord) => {
    setError(null);
    setSuccess(null);
    try {
      expenseProductAndAtmService.cancelExpenseOut(rec.id, currentUser.name);
      setSuccess(`${t('Cancelled & restored stock')}: ${rec.productName} (+${rec.quantityOut})`);
      setTick((v) => v + 1);
    } catch (err: any) {
      setError(err?.message || t('Failed to cancel Expense Out.'));
    }
  };

  // Unified ERP Print Modal (Exact same toolbar as InvoiceModal / PaymentVoucherPrintModal)
  const printModalNode =
    printingOutRecords && printingOutRecords.length > 0 ? (
      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-2 sm:p-4">
        <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-xl max-w-5xl w-full h-[94vh] max-h-[94vh] flex flex-col shadow-2xl border border-slate-300 dark:border-slate-700 overflow-hidden">
          <UnifiedPrintModalChrome
            documentTitle={`EXPENSE OUT VOUCHER · ${builtPrintDoc.voucherNo}`}
            branchTitle={builtPrintDoc.branchTitle}
            branchId={printingOutRecords[0].branchId || effectiveBranchId}
            currentUser={currentUser}
            printerKind="bill"
            activePaperLabel={activePaperLabel}
            formatOptions={[
              { id: 'A4', label: 'A4 Sheet' },
              { id: 'THERMAL_80', label: '80mm Thermal' },
              { id: 'EPSON_76', label: '76mm TM-U220' },
              { id: 'THERMAL_58', label: '58mm Thermal' },
            ]}
            activeFormatId={printFormat}
            onSelectFormat={(id) => setPrintFormat(id as ExpenseVoucherPrintFormat)}
            showFontSizeControl={printFormat !== 'A4'}
            fontSizePx={receiptFontSizePx}
            onFontSizeChange={setReceiptFontSizePx}
            isBold={receiptBold}
            onToggleBold={() => setReceiptBold((b) => !b)}
            activeRollWidthMm={printFormat === 'THERMAL_58' ? 58 : printFormat === 'THERMAL_80' ? 80 : 76}
            onReceiptAdjDraftChange={setLiveAdjDraft}
            onPrinterProfileApplied={(prof) => {
              const billProf = prof as BillPrinterProfile;
              if (billProf.paperSize === 'A4') setPrintFormat('A4');
              else if (billProf.paperSize === '80mm') setPrintFormat('THERMAL_80');
              else if (billProf.paperSize === '58mm') setPrintFormat('THERMAL_58');
              else setPrintFormat('EPSON_76');
              if (billProf.printerName) {
                setSelectedPrinterName(billProf.printerName);
              }
            }}
            onTestPrint={handlePrintNow}
            onPrint={handlePrintNow}
            printLabel={`Print (${activePaperLabel})`}
            extraMeta={`Out Date: ${printingOutRecords[0].date} · Items: ${printingOutRecords.length}`}
            onClose={() => setPrintingOutRecords(null)}
          />

          <div className="flex-1 min-h-0 overflow-auto bg-slate-200 dark:bg-slate-950 p-4 flex justify-center items-start">
            <iframe
              title={`Expense Out Print Preview ${builtPrintDoc.voucherNo}`}
              srcDoc={previewHtmlDoc}
              className="bg-white shadow-lg border border-slate-300 rounded"
              style={{
                width:
                  printFormat === 'A4'
                    ? '760px'
                    : printFormat === 'THERMAL_58'
                    ? '240px'
                    : '320px',
                minHeight: '500px',
                height: printFormat === 'A4' ? '720px' : '560px',
              }}
            />
          </div>
        </div>
      </div>
    ) : null;

  const workspaceContent = (
    <div className="flex flex-col flex-1 min-h-0 bg-[#FFF8F6] dark:bg-[#1A110E] text-[#231916] dark:text-[#F1DFD8] rounded-lg border border-[#DBC1B9]/80 dark:border-[#55433D] overflow-hidden">
      {/* Main Body + Automatic Right-Side Expense Stock List */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Compact Fixed Top Controls + Always-Visible Scrollable Table Area */}
        <div className="flex-1 min-w-0 min-h-0 p-2 sm:p-2.5 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 space-y-2">
          {/* Compact Single-Row Title & Inline KPI Pills */}
          <section className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h1 className="text-[13px] sm:text-[14px] leading-tight font-bold tracking-tight text-[#231916] dark:text-[#F1DFD8] truncate">
                EXPENSE PRODUCT — Shop Consumables &amp; Separate Stock
              </h1>
              <button
                type="button"
                onClick={() => setShowSideExpenseList((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border transition-colors ${
                  showSideExpenseList
                    ? 'bg-[#873B1E] text-white border-[#873B1E]'
                    : 'bg-[#FFF1EC] dark:bg-[#271D1A] text-[#873B1E] dark:text-[#FFB59C] border-[#DBC1B9] dark:border-[#55433D] hover:bg-[#FDEAE3]'
                }`}
                title="Show / Hide automatic side list of Expense Stock items"
              >
                <ShoppingBag className="w-3 h-3" />
                <span>Stock List ({pendingItems.length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0 text-[11px]">
              <div className="px-2 py-0.5 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-[#55433D] dark:text-[#DBC1B9]">
                  TOTAL ITEMS:
                </span>
                <span className="font-mono font-bold text-[#231916] dark:text-[#F1DFD8] tabular-nums">
                  {totalItemsCount}
                </span>
              </div>
              <div className="px-2 py-0.5 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-[#55433D] dark:text-[#DBC1B9]">
                  PENDING COST:
                </span>
                <span className="font-mono font-bold text-[#873B1E] dark:text-[#FFB59C] tabular-nums ltr-keep">
                  {formatCurrency(pendingCostTotal)}
                </span>
              </div>
              <div className="px-2 py-0.5 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-[#55433D] dark:text-[#DBC1B9]">
                  SELECTED COST:
                </span>
                <span className="font-mono font-bold text-[#005B5F] dark:text-[#7DD5D9] tabular-nums ltr-keep">
                  {formatCurrency(selectedCostTotal)}
                </span>
              </div>
            </div>
          </section>

        {/* Feedback Banners */}
        {error && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[#FFDAD6] dark:bg-rose-950/60 border border-[#BA1A1A]/35 text-[#93000A] dark:text-rose-200 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {success && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[#DDF5E6] dark:bg-emerald-950/60 border border-[#1E6F43]/35 text-[#134B2D] dark:text-emerald-200 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{success}</span>
            <button type="button" onClick={() => setSuccess(null)} className="opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Add New Expense Product Bar (Supports manual consumables OR selecting any Branch Stock Master item used in shop) */}
        <section
          ref={addFormContainerRef}
          aria-label="Add Expense Product"
          className="relative z-30 p-2 rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916] space-y-1.5"
        >
          <form
            onSubmit={handleAddExpenseProduct}
            className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-[2.1fr_1.3fr_0.7fr_0.95fr_1.15fr_1fr_1.2fr] gap-1.5 items-end"
          >
            <div className="relative flex flex-col gap-0.5 col-span-2 sm:col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                  Product / Item Name
                </span>
                {branchStockItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStockDropdownOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-[#005B5F] dark:text-[#7DD5D9] hover:underline leading-none"
                    title="Pick any item from this branch's Stock Master used in shop"
                  >
                    <Package className="w-3 h-3" />
                    <span>Pick Stock ({branchStockItems.length})</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                required
                value={productName}
                onFocus={() => {
                  if (branchStockItems.length > 0) setStockDropdownOpen(true);
                }}
                onChange={(e) => {
                  setProductName(e.target.value);
                  if (selectedStockItem && e.target.value !== selectedStockItem.name) {
                    setSelectedStockItem(null);
                  }
                  if (branchStockItems.length > 0) setStockDropdownOpen(true);
                }}
                placeholder="Type consumable or search Stock item..."
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] placeholder:text-[#88726C] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />

              {/* Live Branch Stock Master Picker Dropdown (100% Solid Opaque — never bleeds background through) */}
              {stockDropdownOpen && branchStockItems.length > 0 && (
                <div className="absolute left-0 top-full mt-1 z-[60] isolate w-full sm:w-[440px] max-h-64 overflow-y-auto rounded-lg border-2 border-[#C7A9A0] dark:border-[#6A544D] bg-[#FFFFFF] dark:bg-[#231916] shadow-2xl">
                  <div className="sticky top-0 z-10 flex items-center justify-between px-3 py-1.5 bg-[#FFF1EC] dark:bg-[#271D1A] border-b border-[#DBC1B9] dark:border-[#55433D] text-[10.5px] font-bold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                    <span>Branch Stock Master ({matchedStockSuggestions.length} matches)</span>
                    <button
                      type="button"
                      onClick={() => setStockDropdownOpen(false)}
                      className="text-[#55433D] hover:text-[#231916] dark:text-[#DBC1B9]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {matchedStockSuggestions.length === 0 ? (
                    <div className="px-3 py-3 bg-[#FFFFFF] dark:bg-[#231916] text-xs text-[#55433D] dark:text-[#DBC1B9]">
                      No matching in-stock item. Continue typing to add as a separate consumable.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#DBC1B9]/70 dark:divide-[#55433D]/70 bg-[#FFFFFF] dark:bg-[#231916]">
                      {matchedStockSuggestions.map((st) => (
                        <button
                          key={`${st.module}-${st.id}`}
                          type="button"
                          onClick={() => handleSelectBranchStockItem(st)}
                          className="w-full text-left px-3 py-2 bg-[#FFFFFF] dark:bg-[#231916] hover:bg-[#FFF1EC] dark:hover:bg-[#322824] transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-[#231916] dark:text-[#F1DFD8] truncate">
                              {st.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-[#55433D] dark:text-[#DBC1B9]">
                              <span className="px-1.5 py-0.2 rounded bg-[#FFF1EC] dark:bg-[#1A110E] text-[#873B1E] dark:text-[#FFB59C] font-sans font-semibold">
                                {st.categoryLabel}
                              </span>
                              {st.barcode && <span>BC: {st.barcode}</span>}
                              {st.itemCode && st.itemCode !== st.barcode && (
                                <span>Code: {st.itemCode}</span>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-[11.5px] font-mono font-bold text-[#873B1E] dark:text-[#FFB59C] ltr-keep">
                              {formatCurrency(st.costPrice)}
                            </div>
                            <div className="text-[10.5px] font-semibold text-[#005B5F] dark:text-[#7DD5D9] tabular-nums">
                              Stock: {st.availableStock}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                Barcode / Code
              </span>
              <input
                type="text"
                value={barcodeInput}
                onFocus={() => {
                  if (branchStockItems.length > 0 && barcodeInput.trim()) setStockDropdownOpen(true);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setBarcodeInput(val);
                  if (branchStockItems.length > 0 && val.trim()) setStockDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && barcodeInput.trim()) {
                    const needle = barcodeInput.trim().toLowerCase();
                    const exact = branchStockItems.find(
                      (st) =>
                        st.barcode.toLowerCase() === needle ||
                        st.itemCode.toLowerCase() === needle ||
                        (st.imei || '').toLowerCase() === needle
                    );
                    if (exact) {
                      e.preventDefault();
                      handleSelectBranchStockItem(exact);
                    }
                  }
                }}
                placeholder="Scan or code"
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs font-mono text-[#231916] dark:text-[#F1DFD8] placeholder:text-[#88726C] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                Qty
              </span>
              <input
                type="number"
                min="0.01"
                max={selectedStockItem ? selectedStockItem.availableStock : undefined}
                step="any"
                required
                value={purchaseQuantity}
                onChange={(e) => setPurchaseQuantity(e.target.value)}
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] font-mono tabular-nums focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                Unit Cost ({currencyLabel})
              </span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] font-mono tabular-nums focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                Supplier
              </span>
              <input
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Supplier"
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] placeholder:text-[#88726C] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-0.5">
              <span className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] leading-none">
                Invoice No.
              </span>
              <input
                type="text"
                value={invoiceRefInput}
                onChange={(e) => setInvoiceRefInput(e.target.value)}
                placeholder="INV-..."
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs font-mono text-[#231916] dark:text-[#F1DFD8] placeholder:text-[#88726C] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              />
            </label>

            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-[#55433D] dark:text-[#DBC1B9] tabular-nums truncate leading-none">
                Auto:{' '}
                <strong className="text-[#873B1E] dark:text-[#FFB59C] font-mono ltr-keep">
                  {formatCurrency(liveAutoCost)}
                </strong>
              </span>
              <button
                type="submit"
                className="w-full h-7 inline-flex items-center justify-center gap-1 px-2.5 rounded-md bg-[#873B1E] hover:bg-[#A65233] text-white text-xs font-semibold transition-colors shadow-2xs whitespace-nowrap"
              >
                <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{selectedStockItem ? 'Use & Add' : 'Add Product'}</span>
              </button>
            </div>
          </form>

          {/* Linked Branch Stock Confirmation Strip */}
          {selectedStockItem && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#E6F4F4] dark:bg-[#0F2A2C] border border-[#005B5F]/30 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-2 text-[#004447] dark:text-[#7DD5D9] font-semibold">
                <Package className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Stock Master ({selectedStockItem.categoryLabel}) · Avail:{' '}
                  <strong className="font-mono">{selectedStockItem.availableStock}</strong> · Cost:{' '}
                  <strong className="font-mono">{formatCurrency(selectedStockItem.costPrice)}</strong>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#004447] dark:text-[#7DD5D9] font-semibold">
                  <input
                    type="checkbox"
                    checked={autoExpenseOnStockAdd}
                    onChange={(e) => setAutoExpenseOnStockAdd(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#005B5F]"
                  />
                  <span>Deduct Stock &amp; Add to Shop Expense Now</span>
                </label>
                <button
                  type="button"
                  onClick={() => setSelectedStockItem(null)}
                  className="inline-flex items-center gap-0.5 text-[#55433D] dark:text-[#DBC1B9] hover:text-[#BA1A1A] font-semibold"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Unlink</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Compact Expense Selection Filter Panel */}
        <section
          aria-label="Expense Selection Filter"
          className="p-2 rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916] flex flex-col gap-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#DBC1B9]/70 dark:border-[#55433D] pb-1.5">
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#873B1E] dark:text-[#FFB59C]" />
              <h2 className="text-xs font-semibold text-[#231916] dark:text-[#F1DFD8]">
                Expense Selection Filter
              </h2>
              <span className="px-1.5 py-0.2 rounded-full bg-[#FDEAE3] dark:bg-[#322824] text-[#55433D] dark:text-[#DBC1B9] text-[10.5px] font-semibold tabular-nums">
                {filteredItems.length} shown
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={handleSelectFiltered}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF1EC] dark:bg-[#271D1A] text-[#873B1E] dark:text-[#FFB59C] text-[11px] font-semibold hover:bg-[#FDEAE3] dark:hover:bg-[#322824] transition-colors"
              >
                <CheckSquare className="w-3 h-3" />
                <span>Select Filtered</span>
              </button>
              <button
                type="button"
                onClick={handleDeselectFiltered}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#55433D] dark:text-[#DBC1B9] text-[11px] font-semibold hover:bg-[#FFF1EC] dark:hover:bg-[#271D1A] transition-colors"
              >
                <Square className="w-3 h-3" />
                <span>Deselect Filtered</span>
              </button>
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[#55433D] dark:text-[#DBC1B9] text-[11px] font-semibold hover:bg-[#FFF1EC] dark:hover:bg-[#271D1A] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
              {outRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowVoucherHistory((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold transition-colors ${
                    showVoucherHistory
                      ? 'border-[#005B5F] bg-[#005B5F] text-white'
                      : 'border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#005B5F] dark:text-[#7DD5D9] hover:bg-[#FFF1EC]'
                  }`}
                >
                  <History className="w-3 h-3" />
                  <span>Vouchers ({outRecords.length})</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-1.5 items-end">
            <div className="lg:col-span-5 flex flex-col gap-0.5">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#88726C] absolute left-2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search Item / Barcode / Invoice"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product, barcode, code, supplier, invoice..."
                  className="w-full h-7 pl-7 pr-2.5 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] placeholder:text-[#88726C] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <select
                aria-label="Supplier filter"
                value={filterSupplier}
                onChange={(e) => setFilterSupplier(e.target.value)}
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              >
                <option value="all">All Suppliers</option>
                {availableSuppliers.map((sup) => (
                  <option key={sup} value={sup}>
                    {sup}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Selection State"
                value={filterSelection}
                onChange={(e) => setFilterSelection(e.target.value as 'all' | 'selected' | 'unselected')}
                className="w-full h-7 px-2 rounded-md border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] text-xs text-[#231916] dark:text-[#F1DFD8] focus:border-[#873B1E] focus:ring-1 focus:ring-[#873B1E] focus:outline-none"
              >
                <option value="all">All Rows</option>
                <option value="selected">Selected Only</option>
                <option value="unselected">Unselected Only</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <div className="flex items-center gap-1">
                {(['all', 'Pending', 'Expensed'] as const).map((statusKey) => {
                  const active = filterStatus === statusKey;
                  return (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setFilterStatus(statusKey)}
                      className={`flex-1 h-7 px-1.5 rounded-md text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-[#392E2A] text-[#FFEDE7] dark:bg-[#F1DFD8] dark:text-[#392E2A]'
                          : 'border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#55433D] dark:text-[#DBC1B9] hover:bg-[#FFF1EC] dark:hover:bg-[#271D1A]'
                      }`}
                    >
                      {statusKey === 'all' ? 'All' : statusKey}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
        </div>

        {/* Full-Display Scrollable Selectable Table (Never Pushed Off-Screen When Adding Items) */}
        <section className="flex-1 min-h-[190px] w-full overflow-auto rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-[#FFF1EC] dark:bg-[#271D1A] border-b border-[#DBC1B9] dark:border-[#55433D]">
              <tr>
                <th scope="col" className="w-10 px-2.5 py-2.5 text-center">
                  <input
                    ref={selectAllCheckboxRef}
                    type="checkbox"
                    aria-label="Select all pending expense items"
                    onChange={(e) => handleToggleSelectAll(e.target.checked)}
                    className="w-4 h-4 rounded-sm border-[#88726C] accent-[#873B1E] text-[#873B1E] focus:ring-[#873B1E] cursor-pointer"
                  />
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  PRODUCT / ITEM NAME
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  BARCODE / CODE
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9] text-right">
                  PUR QTY
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9] text-right">
                  UNIT PRICE
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#873B1E] dark:text-[#FFB59C] text-right">
                  ITEM COST (AUTO)
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9] text-right">
                  AVAIL QTY
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  PURCHASE DATE
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#005B5F] dark:text-[#7DD5D9]">
                  STOCK OUT DATE
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  SUPPLIER
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  INVOICE REF
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                  EXPENSE STATUS
                </th>
                <th scope="col" className="px-2.5 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9] text-right">
                  ACTION
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DBC1B9]/80 dark:divide-[#55433D]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-6 py-10 text-center text-[13px] text-[#55433D] dark:text-[#DBC1B9]">
                    No expense products found for this branch. Add a product above or mark any Purchase Entry row as EXPENSE.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => {
                  const pending = isItemPending(item);
                  const isSelected = pending && Boolean(selectedIds[item.id]);
                  const linkedVoucher = latestVoucherByProductId.get(item.id);
                  const rowTotalCost = round2(item.purchaseQuantity * item.purchasePrice);
                  const stockOutDate = item.lastExpenseOutDate || linkedVoucher?.date;
                  const stockOutVoucherNo = item.lastExpenseOutInvoice || linkedVoucher?.id;
                  const hasDistinctCode =
                    item.itemCode && item.barcode && item.itemCode !== item.barcode;

                  return (
                    <tr
                      key={item.id}
                      aria-selected={isSelected ? 'true' : 'false'}
                      className={`${
                        isSelected ? 'bg-[#FFF1EC] dark:bg-[#271D1A]' : ''
                      } hover:bg-[#FFF1EC]/75 dark:hover:bg-[#322824]/70 transition-colors`}
                    >
                      <td className="px-2.5 py-2.5 text-center">
                        {pending ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelectedIds((prev) => {
                                const next = { ...prev };
                                if (checked) next[item.id] = true;
                                else delete next[item.id];
                                return next;
                              });
                            }}
                            aria-label={`Select ${item.productName}`}
                            className="w-4 h-4 rounded-sm border-[#88726C] accent-[#873B1E] text-[#873B1E] focus:ring-[#873B1E] cursor-pointer"
                          />
                        ) : (
                          <CheckCircle2 className="w-[18px] h-[18px] text-[#1E6F43] dark:text-emerald-400 mx-auto" />
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 text-[13px] font-medium text-[#231916] dark:text-[#F1DFD8]">
                        <div className="leading-snug">{item.productName}</div>
                        {item.sourceStockModule && (
                          <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.2 rounded bg-[#E6F4F4] dark:bg-[#0F2A2C] text-[#005B5F] dark:text-[#7DD5D9] text-[10px] font-semibold">
                            <Package className="w-2.5 h-2.5" />
                            <span>From Stock ({item.sourceStockModule})</span>
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[11.5px] text-[#55433D] dark:text-[#DBC1B9] whitespace-nowrap">
                        {item.barcode || item.itemCode ? (
                          <div className="flex flex-col gap-0.5">
                            {item.barcode && (
                              <span className="inline-flex items-center gap-1 text-[#231916] dark:text-[#F1DFD8] font-semibold">
                                <BarcodeIcon className="w-3 h-3 text-[#873B1E] dark:text-[#FFB59C] shrink-0" />
                                {item.barcode}
                              </span>
                            )}
                            {hasDistinctCode && (
                              <span className="text-[10.5px] text-[#55433D] dark:text-[#DBC1B9]">
                                Code: {item.itemCode}
                              </span>
                            )}
                            {!item.barcode && item.itemCode && (
                              <span className="text-[#231916] dark:text-[#F1DFD8] font-semibold">
                                {item.itemCode}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="opacity-50">—</span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[12.5px] text-[#231916] dark:text-[#F1DFD8] text-right tabular-nums">
                        {item.purchaseQuantity}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[12.5px] text-[#55433D] dark:text-[#DBC1B9] text-right tabular-nums ltr-keep whitespace-nowrap">
                        {formatCurrency(item.purchasePrice)}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[12.5px] font-semibold text-[#873B1E] dark:text-[#FFB59C] text-right tabular-nums ltr-keep whitespace-nowrap">
                        {formatCurrency(rowTotalCost)}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[12.5px] text-[#231916] dark:text-[#F1DFD8] text-right tabular-nums">
                        {item.availableQuantity}
                      </td>

                      <td className="px-2.5 py-2.5 text-[12px] text-[#55433D] dark:text-[#DBC1B9] tabular-nums whitespace-nowrap">
                        {formatShortDate(item.purchaseDate)}
                      </td>

                      <td className="px-2.5 py-2.5 text-[12px] tabular-nums whitespace-nowrap">
                        {stockOutDate ? (
                          <div className="flex flex-col">
                            <span className="font-semibold text-[#005B5F] dark:text-[#7DD5D9]">
                              {formatShortDate(stockOutDate)}
                            </span>
                            {stockOutVoucherNo && (
                              <span className="font-mono text-[10px] text-[#55433D] dark:text-[#DBC1B9]">
                                {stockOutVoucherNo}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#88726C] opacity-60">—</span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 text-[12px] text-[#231916] dark:text-[#F1DFD8]">
                        {item.supplier || '—'}
                      </td>

                      <td className="px-2.5 py-2.5 font-mono text-[12px] text-[#55433D] dark:text-[#DBC1B9] whitespace-nowrap">
                        {item.invoiceReference || '—'}
                      </td>

                      <td className="px-2.5 py-2.5">
                        {pending ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFF0D6] dark:bg-amber-950/60 text-[#5C3500] dark:text-amber-300 text-[11px] font-semibold">
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#DDF5E6] dark:bg-emerald-950/60 text-[#134B2D] dark:text-emerald-300 text-[11px] font-semibold">
                            Expensed
                          </span>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                        {pending ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleExpenseSingle(item)}
                              className="px-2.5 py-1 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#873B1E] dark:text-[#FFB59C] text-[11.5px] font-semibold hover:bg-[#FDEAE3] dark:hover:bg-[#322824] transition-colors"
                            >
                              Expense
                            </button>
                            {linkedVoucher && (
                              <button
                                type="button"
                                onClick={() => setPrintingOutRecords([linkedVoucher])}
                                title={t('Print Expense Out Bill')}
                                className="inline-flex items-center justify-center w-7 h-7 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#005B5F] dark:text-[#7DD5D9] hover:bg-[#FFF1EC] transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(item)}
                              aria-label={`Delete ${item.productName}`}
                              title="Delete"
                              className="inline-flex items-center justify-center w-7 h-7 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#55433D] dark:text-[#DBC1B9] hover:text-[#BA1A1A] hover:border-[#BA1A1A]/50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <span className="text-[12px] text-[#55433D] dark:text-[#DBC1B9]">Completed</span>
                            {linkedVoucher && (
                              <button
                                type="button"
                                onClick={() => setPrintingOutRecords([linkedVoucher])}
                                title={t('Print Expense Out Bill')}
                                className="inline-flex items-center justify-center w-7 h-7 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#005B5F] dark:text-[#7DD5D9] hover:bg-[#FFF1EC] transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>

        {/* Optional Toggleable Expense Out Vouchers & Print History */}
        {showVoucherHistory && outRecords.length > 0 && (
          <section className="shrink-0 p-2.5 rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916] space-y-1.5">
            <div className="flex items-center justify-between border-b border-[#DBC1B9]/70 dark:border-[#55433D] pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#55433D] dark:text-[#DBC1B9]">
                Expense Out Vouchers &amp; Print History ({outRecords.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowVoucherHistory(false)}
                className="text-[#55433D] hover:text-[#231916] dark:text-[#DBC1B9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {outRecords.slice(0, 30).map((rec) => {
                const prod = productById.get(rec.expenseProductId);
                const bc = rec.barcode || prod?.barcode;
                const inv = rec.invoiceReference || prod?.invoiceReference;
                return (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#FFF8F6] dark:bg-[#1A110E] border border-[#DBC1B9]/70 dark:border-[#55433D] text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono font-bold text-[#005B5F] dark:text-[#7DD5D9]">
                        {rec.id}
                      </span>
                      <span className="font-semibold text-[#231916] dark:text-[#F1DFD8]">
                        {rec.productName}
                      </span>
                      {bc && (
                        <span className="font-mono text-[11px] text-[#55433D] dark:text-[#DBC1B9]">
                          [{bc}]
                        </span>
                      )}
                      {inv && (
                        <span className="font-mono text-[11px] text-[#873B1E] dark:text-[#FFB59C]">
                          Inv: {inv}
                        </span>
                      )}
                      <span className="font-mono font-bold text-[#BA1A1A] dark:text-rose-400">
                        -{rec.quantityOut}
                      </span>
                      <span className="text-[#55433D] dark:text-[#DBC1B9] ltr-keep">
                        ({formatCurrency(rec.totalCost)}) · Out: {formatShortDate(rec.date)} · {rec.issuedBy}
                      </span>
                      {rec.status === 'cancelled' && (
                        <span className="px-1.5 py-0.5 rounded bg-[#E8D6D0] dark:bg-[#322824] text-[10px] font-bold">
                          CANCELLED
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPrintingOutRecords([rec])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#005B5F]/30 bg-white dark:bg-[#231916] text-[#005B5F] dark:text-[#7DD5D9] text-[11px] font-semibold hover:bg-[#005B5F]/10"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Bill</span>
                      </button>
                      {rec.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleCancelVoucher(rec)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#231916] text-[#55433D] dark:text-[#DBC1B9] text-[11px] font-semibold hover:bg-[#FFF1EC]"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Cancel &amp; Restore</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        </div>

        {/* Automatic Right-Side Live Expense Stock List (Shows every Expense Item currently in stock + count) */}
        {showSideExpenseList && (
          <aside
            aria-label="Expense Stock Side List"
            className="w-full lg:w-[275px] xl:w-[295px] shrink-0 border-t lg:border-t-0 lg:border-s border-[#DBC1B9] dark:border-[#55433D] bg-[#FFFFFF] dark:bg-[#201613] flex flex-col min-h-0 max-h-[260px] lg:max-h-none"
          >
            <div className="shrink-0 px-3 py-2.5 bg-[#FFF1EC] dark:bg-[#271D1A] border-b border-[#DBC1B9] dark:border-[#55433D] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <ShoppingBag className="w-4 h-4 text-[#873B1E] dark:text-[#FFB59C] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-[#231916] dark:text-[#F1DFD8] truncate">
                    Expense Stock List
                  </div>
                  <div className="text-[10.5px] font-semibold text-[#55433D] dark:text-[#DBC1B9] tabular-nums">
                    {pendingItems.length} In Stock ({totalPendingQty} qty) · {items.length} Total
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSideExpenseList(false)}
                className="p-1 rounded hover:bg-[#FDEAE3] dark:hover:bg-[#322824] text-[#55433D] dark:text-[#DBC1B9]"
                title="Hide Side List"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Live Stock Value & Quick Tabs */}
            <div className="shrink-0 px-2.5 py-2 border-b border-[#DBC1B9]/80 dark:border-[#55433D] bg-[#FFF8F6] dark:bg-[#1A110E] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#55433D] dark:text-[#DBC1B9]">In-Stock Value:</span>
                <span className="font-mono font-bold text-[#873B1E] dark:text-[#FFB59C] ltr-keep">
                  {formatCurrency(pendingCostTotal)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => setSideListTab('pending')}
                  className={`px-1.5 py-1 rounded text-[10.5px] font-bold transition-colors ${
                    sideListTab === 'pending'
                      ? 'bg-[#873B1E] text-white'
                      : 'bg-[#FFFFFF] dark:bg-[#231916] border border-[#DBC1B9] dark:border-[#55433D] text-[#55433D] dark:text-[#DBC1B9] hover:bg-[#FFF1EC]'
                  }`}
                >
                  In Stock ({pendingItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSideListTab('all')}
                  className={`px-1.5 py-1 rounded text-[10.5px] font-bold transition-colors ${
                    sideListTab === 'all'
                      ? 'bg-[#392E2A] text-[#FFEDE7] dark:bg-[#F1DFD8] dark:text-[#392E2A]'
                      : 'bg-[#FFFFFF] dark:bg-[#231916] border border-[#DBC1B9] dark:border-[#55433D] text-[#55433D] dark:text-[#DBC1B9] hover:bg-[#FFF1EC]'
                  }`}
                >
                  All ({items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSideListTab('expensed')}
                  className={`px-1.5 py-1 rounded text-[10.5px] font-bold transition-colors ${
                    sideListTab === 'expensed'
                      ? 'bg-[#1E6F43] text-white'
                      : 'bg-[#FFFFFF] dark:bg-[#231916] border border-[#DBC1B9] dark:border-[#55433D] text-[#55433D] dark:text-[#DBC1B9] hover:bg-[#FFF1EC]'
                  }`}
                >
                  Done ({expensedItems.length})
                </button>
              </div>
            </div>

            {/* Scrollable Live Expense Items */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#DBC1B9]/65 dark:divide-[#55433D]/70">
              {sideListItems.length === 0 ? (
                <div className="px-3 py-6 text-center text-[11.5px] text-[#55433D] dark:text-[#DBC1B9]">
                  {sideListTab === 'pending'
                    ? 'No pending expense items in stock right now.'
                    : sideListTab === 'expensed'
                    ? 'No expensed items yet.'
                    : 'No expense items added for this branch yet.'}
                </div>
              ) : (
                sideListItems.map((it) => {
                  const pending = isItemPending(it);
                  const isSel = pending && Boolean(selectedIds[it.id]);
                  const linkedVoucher = latestVoucherByProductId.get(it.id);
                  const outDate = it.lastExpenseOutDate || linkedVoucher?.date;
                  return (
                    <div
                      key={it.id}
                      onClick={() => {
                        setSearchQuery(it.barcode || it.productName);
                      }}
                      className={`px-3 py-2 cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#FFF1EC] dark:bg-[#2D211D]'
                          : 'bg-[#FFFFFF] dark:bg-[#201613] hover:bg-[#FFF8F6] dark:hover:bg-[#2A1E1A]'
                      }`}
                      title="Click to filter this item in main list"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="text-[12px] font-bold text-[#231916] dark:text-[#F1DFD8] leading-snug break-words">
                            {it.productName}
                          </div>
                          {(it.barcode || it.itemCode) && (
                            <div className="text-[10px] font-mono text-[#55433D] dark:text-[#DBC1B9] truncate">
                              {it.barcode ? `BC: ${it.barcode}` : it.itemCode}
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums ${
                            pending
                              ? 'bg-[#FFF0D6] dark:bg-amber-950/70 text-[#5C3500] dark:text-amber-300'
                              : 'bg-[#DDF5E6] dark:bg-emerald-950/70 text-[#134B2D] dark:text-emerald-300'
                          }`}
                        >
                          {pending ? `Qty: ${it.availableQuantity}` : 'Expensed'}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="font-mono font-bold text-[#873B1E] dark:text-[#FFB59C] ltr-keep">
                          {formatCurrency(pending ? getPendingItemCost(it) : round2(it.purchaseQuantity * it.purchasePrice))}
                        </span>
                        <span className="text-[#55433D] dark:text-[#DBC1B9] tabular-nums truncate">
                          {outDate ? `Out: ${formatShortDate(outDate)}` : formatShortDate(it.purchaseDate)}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-mono text-[#88726C] dark:text-[#B89F96] truncate">
                          {it.invoiceReference || it.supplier || '—'}
                        </span>
                        {pending && (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              handleExpenseSingle(it);
                            }}
                            className="px-2 py-0.5 rounded border border-[#DBC1B9] dark:border-[#55433D] bg-[#FFF1EC] dark:bg-[#271D1A] text-[#873B1E] dark:text-[#FFB59C] text-[10px] font-bold hover:bg-[#873B1E] hover:text-white transition-colors shrink-0"
                          >
                            Expense
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Sticky Bottom Action Bar (Exact Match to Reference Design) */}
      <footer className="shrink-0 bg-white dark:bg-[#231916] border-t border-[#DBC1B9] dark:border-[#55433D] px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[#FDEAE3] dark:bg-[#322824] text-[#873B1E] dark:text-[#FFB59C] border border-[#DBC1B9] dark:border-[#55433D] text-[12px] font-semibold tabular-nums">
              {selectedCount}
            </span>
            <span className="text-[13px] text-[#231916] dark:text-[#F1DFD8]">
              {selectedCount > 0
                ? `${selectedCount} item(s) selected for expense • ${formatCurrency(selectedCostTotal)}`
                : 'Select items above to expense individually, or use Expense All'}
            </span>
          </div>

          {selectedCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds({})}
              className="px-3 py-1.5 rounded-lg border border-[#DBC1B9] dark:border-[#55433D] bg-white dark:bg-[#1A110E] text-[#231916] dark:text-[#F1DFD8] text-[12.5px] font-semibold hover:bg-[#FFF1EC] dark:hover:bg-[#271D1A] transition-colors"
            >
              Clear Selection
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={handleExpenseSelected}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#392E2A] hover:bg-[#4E3F3A] text-[#FFEDE7] dark:bg-[#F1DFD8] dark:text-[#392E2A] text-[12.5px] font-semibold disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <ListChecks className="w-4 h-4 shrink-0" />
            <span>Expense Selected ({formatCurrency(selectedCostTotal)})</span>
          </button>

          <button
            type="button"
            disabled={pendingItems.length === 0}
            onClick={handleExpenseAll}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#873B1E] hover:bg-[#A65233] text-white text-[12.5px] font-semibold disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <CheckCheck className="w-4 h-4 shrink-0" />
            <span>Expense All ({formatCurrency(pendingCostTotal)})</span>
          </button>
        </div>
      </footer>

      {/* Unified Print Modal (rendered via portal for clean z-index over ERP layout) */}
      {printModalNode &&
        (typeof document !== 'undefined' ? createPortal(printModalNode, document.body) : printModalNode)}
    </div>
  );

  // Full-Display mode embedded directly inside Advanced Stock Master (keeps sidebar + Back/Dashboard/Forward intact)
  if (isFullDisplay) {
    return workspaceContent;
  }

  if (isModal) {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
        <div className="w-full max-w-6xl h-[92dvh] flex flex-col rounded-2xl shadow-2xl overflow-hidden">
          {onCloseModal && (
            <div className="shrink-0 bg-[#FFF1EC] dark:bg-[#271D1A] border-b border-[#DBC1B9] dark:border-[#55433D] px-4 py-2 flex items-center justify-between">
              <span className="text-xs font-bold text-[#873B1E] dark:text-[#FFB59C]">
                EXPENSE PRODUCT — Full Display
              </span>
              <button
                type="button"
                onClick={onCloseModal}
                className="p-1 rounded hover:bg-[#FDEAE3] text-[#55433D]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {workspaceContent}
        </div>
      </div>
    );
  }

  return (
    <div data-erp-expense-product-section="true" className="my-2">
      <button
        type="button"
        data-erp-expense-product-btn="true"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#873B1E] hover:bg-[#A65233] text-white text-xs font-bold shadow-sm transition"
      >
        <ShoppingBag className="w-3.5 h-3.5" />
        <span>
          {t('EXPENSE PRODUCT STOCK')} ({items.length})
        </span>
      </button>

      {open && <div className="mt-2">{workspaceContent}</div>}
    </div>
  );
};
