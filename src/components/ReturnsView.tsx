import React, { useState, useEffect, useMemo, useRef } from 'react';
import { RotateCcw, CheckCircle2, X, ArrowLeft, Printer, Barcode, Trash2, Search } from 'lucide-react';
import {
  EmployeeUser,
  PaymentMethod,
  LineItem,
  FastSearchProduct,
  PurchaseReturnStatus,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isReadOnlySupervisor } from '../services/security';
import { getQatarTodayYmd, getQatarYear } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { InvoiceModal } from './InvoiceModal';
import { useCancelGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';
import { sortRecordsNewestFirst } from '../utils/sortNewestFirst';
import { formatProductDisplayName } from '../utils/productSpecFormat';

interface ReturnsViewProps {
  currentUser: EmployeeUser;
  initialMode?: 'sales' | 'purchase';
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const PURCHASE_RETURN_STATUS_OPTIONS: PurchaseReturnStatus[] = [
  'Received',
  'Not Received',
  'Defective',
  'Pending Supplier Confirmation',
];

function buildNextSequentialReturnNumber(prefix: 'PRET' | 'SRET', existingNumbers: string[]): string {
  const year = getQatarYear();
  const re = new RegExp(`^${prefix}-${year}-(\\d+)$`, 'i');
  let maxSeq = 0;
  for (const num of existingNumbers) {
    const m = String(num || '').trim().match(re);
    if (m) {
      const parsed = Number(m[1]);
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
  }
  const fallback = Math.max(maxSeq, existingNumbers.length);
  return `${prefix}-${year}-${String(fallback + 1).padStart(4, '0')}`;
}

function buildItemDescription(item: {
  nameEn?: string;
  brand?: string;
  model?: string;
  ram?: string;
  storage?: string;
  color?: string;
  imei1?: string;
}): string {
  const baseName = String(item.nameEn || '').trim().toLowerCase();
  const parts: string[] = [];
  const pushUnique = (val?: string) => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (lower === baseName) return;
    if (parts.some((p) => p.toLowerCase() === lower)) return;
    parts.push(trimmed);
  };
  pushUnique(item.brand);
  pushUnique(item.model);
  const spec = [item.ram, item.storage].filter(Boolean).join('/');
  pushUnique(spec);
  pushUnique(item.color);
  if (item.imei1) pushUnique(`IMEI: ${item.imei1}`);
  return parts.join(' · ');
}

function getPurchaseReturnStatusBadgeClass(status: PurchaseReturnStatus): string {
  switch (status) {
    case 'Received':
      return 'bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300';
    case 'Defective':
      return 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300';
    case 'Not Received':
      return 'bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300';
    case 'Pending Supplier Confirmation':
    default:
      return 'bg-pink-50 border-pink-300 text-pink-700 dark:bg-pink-950/40 dark:border-pink-800 dark:text-pink-300';
  }
}

interface ReturnGridRow {
  rowId: string;
  itemId: string;
  itemType: 'mobile' | 'watch' | 'accessory';
  productCode: string;
  barcode: string;
  nameEn: string;
  brand?: string;
  model?: string;
  color?: string;
  ram?: string;
  storage?: string;
  unit: string;
  imei1?: string;
  imei2?: string;
  serialNumber?: string;
  unitPrice: number;
  quantity: number;
  discount: number;
  total: number;
}

const createBlankReturnRow = (): ReturnGridRow => ({
  rowId: `pr-row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  itemId: '',
  itemType: 'accessory',
  productCode: '',
  barcode: '',
  nameEn: '',
  unit: 'PCS',
  unitPrice: 0,
  quantity: 1,
  discount: 0,
  total: 0,
});

const isReturnRowEmpty = (row: ReturnGridRow): boolean =>
  !row.itemId &&
  !row.productCode.trim() &&
  !row.barcode.trim() &&
  !row.nameEn.trim();

const normalizeReturnGridRows = (list: ReturnGridRow[]): ReturnGridRow[] => {
  const out = [...list];
  while (
    out.length > 1 &&
    isReturnRowEmpty(out[out.length - 1]) &&
    isReturnRowEmpty(out[out.length - 2])
  ) {
    out.pop();
  }
  if (out.length === 0 || !isReturnRowEmpty(out[out.length - 1])) {
    out.push(createBlankReturnRow());
  }
  return out;
};

type ReturnGridCol = 'itemCode' | 'barcode' | 'description' | 'cost' | 'qty';
const RETURN_GRID_COLS: ReturnGridCol[] = ['itemCode', 'barcode', 'description', 'cost', 'qty'];

export const ReturnsView: React.FC<ReturnsViewProps> = ({
  currentUser,
  initialMode = 'purchase',
  onBack,
  onDirtyChange,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const [, setStoreVer] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreVer((v) => v + 1)), []);

  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [mode, setMode] = useState<'sales' | 'purchase'>(initialMode);
  const [purSubMode, setPurSubMode] = useState<'new' | 'history'>('new');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [printModalDoc, setPrintModalDoc] = useState<{
    type: 'sales_return' | 'purchase_return';
    invoice: any;
  } | null>(null);

  // Sync mode if parent switches initialMode (e.g. mobile menu switching Purchase Return <-> Sales Return)
  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  // Suppliers strictly scoped to active branch
  const branchSuppliers = useMemo(
    () => erpStore.getBranchSuppliers(activeBranchId),
    [activeBranchId, erpStore.storeVersion]
  );

  // Reactive sequential return numbers (never duplicate after save)
  const returnNumber = useMemo(
    () => buildNextSequentialReturnNumber('PRET', erpStore.purchaseReturns.map((r) => r.returnNumber)),
    [erpStore.purchaseReturns.length, erpStore.storeVersion]
  );

  // Item-wise Purchase Return Form State
  const [selectedSupplierId, setSelectedSupplierId] = useState(() => branchSuppliers[0]?.id || '');
  const [supplierNameInput, setSupplierNameInput] = useState(() => branchSuppliers[0]?.name || '');
  const [returnDate, setReturnDate] = useState(() => getQatarTodayYmd());
  const [referenceNote, setReferenceNote] = useState('');
  const [prStatus, setPrStatus] = useState<PurchaseReturnStatus>('Received');
  const [cashReceivedInput, setCashReceivedInput] = useState('0');
  const [adjustSupplierBalance, setAdjustSupplierBalance] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Dynamic unlimited grid rows (starts with #1; automatically adds #2, #3, ... as items are entered) & remarks
  const [gridRows, setGridRows] = useState<ReturnGridRow[]>(() => [createBlankReturnRow()]);
  const [activeSuggestCell, setActiveSuggestCell] = useState<{
    rowIdx: number;
    field: 'itemCode' | 'barcode' | 'description';
  } | null>(null);
  const [remarks, setRemarks] = useState('');

  const addedItems: LineItem[] = useMemo(
    () =>
      gridRows
        .filter((r) => !isReturnRowEmpty(r) && Number(r.quantity || 0) > 0)
        .map((r) => ({
          itemId: r.itemId || r.barcode.trim() || r.productCode.trim() || r.rowId,
          itemType: r.itemType,
          productCode: r.productCode.trim() || undefined,
          nameEn: r.nameEn.trim() || r.productCode.trim() || r.barcode.trim() || 'Returned Item',
          brand: r.brand,
          model: r.model,
          color: r.color,
          ram: r.ram,
          storage: r.storage,
          unit: r.unit || 'PCS',
          imei1: r.imei1,
          imei2: r.imei2,
          serialNumber: r.serialNumber,
          barcode: r.barcode.trim() || undefined,
          unitPrice: Number(r.unitPrice || 0),
          quantity: Number(r.quantity || 1),
          discount: Number(r.discount || 0),
          total: Number((Number(r.unitPrice || 0) * Number(r.quantity || 1)).toFixed(2)),
        })),
    [gridRows]
  );

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const prevBranchRef = useRef<string>(activeBranchId);

  // Strict branch isolation: reset supplier & unsaved draft items when branch changes
  useEffect(() => {
    const branchChanged = prevBranchRef.current !== activeBranchId;
    if (branchChanged) {
      prevBranchRef.current = activeBranchId;
      const firstSup = branchSuppliers[0];
      setSelectedSupplierId(firstSup?.id || '');
      setSupplierNameInput(firstSup?.name || '');
      setGridRows([createBlankReturnRow()]);
      setActiveSuggestCell(null);
      setReferenceNote('');
      setRemarks('');
      setCashReceivedInput('0');
      setSearchQuery('');
      setShowSuggestions(false);
      setSaleInvId('');
      setSrLineQtys({});
      setSrReason('');
      setSrAmountOverride('');
      return;
    }
    const stillValid = branchSuppliers.some((s) => s.id === selectedSupplierId);
    if (!stillValid) {
      const firstSup = branchSuppliers[0];
      setSelectedSupplierId(firstSup?.id || '');
      setSupplierNameInput(firstSup?.name || '');
    }
  }, [activeBranchId, branchSuppliers, selectedSupplierId]);

  // Close search dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
      if (
        gridContainerRef.current &&
        !gridContainerRef.current.contains(event.target as Node)
      ) {
        setActiveSuggestCell(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Force cash received to 0 when return status is unconfirmed
  const isPrStatusConfirmed = prStatus === 'Received' || prStatus === 'Defective';
  useEffect(() => {
    if (!isPrStatusConfirmed && cashReceivedInput !== '0') {
      setCashReceivedInput('0');
    }
  }, [isPrStatusConfirmed, cashReceivedInput]);

  // Sales Return state
  const [saleInvId, setSaleInvId] = useState('');
  const [saleScanInput, setSaleScanInput] = useState('');
  const [srLineQtys, setSrLineQtys] = useState<Record<number, number>>({});
  const [srCondition, setSrCondition] = useState<'good_restock' | 'damaged' | 'faulty'>('good_restock');
  const [srRefundMethod, setSrRefundMethod] = useState<PaymentMethod>('cash');
  const [srCreditNote, setSrCreditNote] = useState(false);
  const [srReason, setSrReason] = useState('');
  const [srAmountOverride, setSrAmountOverride] = useState('');
  const [isSubmittingSalesReturn, setIsSubmittingSalesReturn] = useState(false);

  const scopedSales = useMemo(
    () => sortRecordsNewestFirst(erpStore.filterByBranch(erpStore.sales).filter((s) => s.status === 'posted')),
    [erpStore.sales, activeBranchId, erpStore.storeVersion]
  );
  const scopedSalesReturns = useMemo(
    () => sortRecordsNewestFirst(erpStore.filterByBranch(erpStore.salesReturns)),
    [erpStore.salesReturns, activeBranchId, erpStore.storeVersion]
  );
  const scopedPurchaseReturns = useMemo(
    () => sortRecordsNewestFirst(erpStore.filterByBranch(erpStore.purchaseReturns)),
    [erpStore.purchaseReturns, activeBranchId, erpStore.storeVersion]
  );

  // Selected Sale Invoice + returned summary
  const selectedSale = useMemo(
    () => scopedSales.find((s) => s.id === saleInvId) || null,
    [scopedSales, saleInvId]
  );

  const selectedSaleSummary = useMemo(() => {
    if (!selectedSale) return null;
    return erpStore.getReturnedQtySummaryForSale(selectedSale);
  }, [selectedSale, erpStore.salesReturns, erpStore.storeVersion]);

  // Initialize per-line return qtys whenever selectedSale changes
  useEffect(() => {
    if (!selectedSale || !selectedSaleSummary) {
      setSrLineQtys({});
      return;
    }
    const defaults: Record<number, number> = {};
    selectedSale.items.forEach((_, idx) => {
      defaults[idx] = Math.max(0, selectedSaleSummary.lineRemainingQty[idx] ?? 0);
    });
    setSrLineQtys(defaults);
    setSrAmountOverride('');
  }, [selectedSale?.id]);

  // Live proportional refund amount for selected sales return lines
  const computedSaleRefundAmount = useMemo(() => {
    if (!selectedSale || !selectedSaleSummary) return 0;
    const saleItemsTotal = selectedSale.items.reduce(
      (s, it) => s + Math.max(0, Number(it.total ?? (Number(it.unitPrice || 0) * Number(it.quantity || 0)))),
      0
    );
    const selectedTotal = selectedSale.items.reduce((s, it, idx) => {
      const maxRem = Math.max(0, selectedSaleSummary.lineRemainingQty[idx] ?? 0);
      const chosen = Math.max(0, Math.min(maxRem, Number(srLineQtys[idx] || 0)));
      if (chosen <= 0) return s;
      const lineQty = Math.max(1, Number(it.quantity || 1));
      const lineTotal = Math.max(0, Number(it.total ?? (Number(it.unitPrice || 0) * lineQty)));
      return s + (lineTotal / lineQty) * chosen;
    }, 0);
    const ratio = saleItemsTotal > 0 ? selectedTotal / saleItemsTotal : 0;
    const rawProportional =
      saleItemsTotal > 0 ? Number(selectedSale.grandTotal || 0) * ratio : selectedTotal;
    const maxRemainingRefund = Math.max(
      0,
      Number(selectedSale.grandTotal || 0) - selectedSaleSummary.totalRefunded
    );
    return Number(Math.min(maxRemainingRefund > 0 ? maxRemainingRefund : rawProportional, Math.max(0, rawProportional)).toFixed(2));
  }, [selectedSale, selectedSaleSummary, srLineQtys]);

  const effectiveSaleRefundAmount = useMemo(() => {
    if (srAmountOverride.trim() !== '') {
      const parsed = Number(srAmountOverride);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return computedSaleRefundAmount;
  }, [srAmountOverride, computedSaleRefundAmount]);

  // Supplier purchases stats for the selected supplier
  const supplierPurchases = useMemo(() => {
    if (!selectedSupplierId) return [];
    return erpStore
      .filterByBranch(erpStore.purchases)
      .filter((p) => p.partyId === selectedSupplierId && !p.isDeleted);
  }, [selectedSupplierId, erpStore.purchases, activeBranchId, erpStore.storeVersion]);

  const supplierPurchaseStats = useMemo(() => {
    const qty = supplierPurchases.reduce(
      (s, p) => s + p.items.reduce((is, it) => is + Number(it.quantity || 0), 0),
      0
    );
    const amount = supplierPurchases.reduce((s, p) => s + Number(p.totalAmount || 0), 0);
    return { qty, amount };
  }, [supplierPurchases]);

  // Autocomplete product suggestions (exclude no-stock services that cannot be returned to suppliers)
  const productSuggestions = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return erpStore
      .searchProductsFast(searchQuery.trim(), activeBranchId, 'all', { includeZeroStock: true, limit: 12 })
      .filter((p) => p.itemType !== 'no_stock_service')
      .slice(0, 10);
  }, [searchQuery, activeBranchId, erpStore.storeVersion]);

  const { confirmCancel } = useCancelGuard();
  const isReturnsDirty =
    mode === 'sales'
      ? Boolean(saleInvId || saleScanInput.trim() || srReason.trim() || srAmountOverride.trim() || srCreditNote)
      : Boolean(
          addedItems.length > 0 ||
            referenceNote.trim() ||
            remarks.trim() ||
            (Number(cashReceivedInput) || 0) > 0
        );

  useEffect(() => {
    onDirtyChange?.(isReturnsDirty);
    return () => onDirtyChange?.(false);
  }, [isReturnsDirty, onDirtyChange]);

  const handleGuardedBack = () => {
    if (!onBack) return;
    confirmCancel(isReturnsDirty, onBack);
  };

  const purchaseReturnsScrollRef = useRef<HTMLDivElement>(null);
  const {
    selectedKey: selectedPurchaseReturnId,
    captureItemPosition: capturePurchaseReturnPosition,
    handleContainerScroll: handlePurchaseReturnsScroll,
    handleListKeyDown: handlePurchaseReturnsKeyDown,
  } = useListFocusScrollRestore({
    viewKey: buildBranchViewKey(activeBranchId, 'purchase_returns_register'),
    items: scopedPurchaseReturns,
    getItemKey: (r) => r.id,
    containerRef: purchaseReturnsScrollRef,
    isOverlayOpen: mode !== 'purchase' || purSubMode !== 'history' || Boolean(printModalDoc),
    onActivateItem: (r) => setPrintModalDoc({ type: 'purchase_return', invoice: r }),
  });

  // Scan Barcode / IMEI / Product Code / Invoice # for Sales Return
  const handleSalesScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSaleScanInput('');
      return;
    }
    if (e.key !== 'Enter' || !saleScanInput.trim()) return;
    e.preventDefault();
    const q = saleScanInput.trim().toLowerCase();
    const hit = scopedSales.find((s) => {
      if (s.invoiceNumber.trim().toLowerCase() === q) return true;
      return (s.items || []).some((it) => {
        const bc = String(it.barcode || '').trim().toLowerCase();
        const code = String(it.productCode || '').trim().toLowerCase();
        const imei1 = String(it.imei1 || '').trim().toLowerCase();
        const itemId = String(it.itemId || '').trim().toLowerCase();
        const batchBc = String((it as any).batchBarcode || '').trim().toLowerCase();
        return bc === q || code === q || imei1 === q || itemId === q || batchBc === q;
      });
    });

    if (hit) {
      setSaleInvId(hit.id);
      setErrorMsg(null);
      setSuccessMsg(`${t('Matched Sale')} ${hit.invoiceNumber}`);
      setSaleScanInput('');
    } else {
      setErrorMsg(`${t('No sales invoice matched')} "${saleScanInput.trim()}".`);
    }
  };

  const handleSubmitSalesReturn = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSalesReturn) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    if (!selectedSale || !selectedSaleSummary) {
      setErrorMsg('Please select an original Sales Invoice.');
      return;
    }
    if (selectedSaleSummary.isFullyReturned) {
      setErrorMsg(`Invoice ${selectedSale.invoiceNumber} is already fully returned.`);
      return;
    }
    if (!srReason.trim()) {
      setErrorMsg('Return reason is required.');
      return;
    }

    const itemsToReturn: LineItem[] = [];
    selectedSale.items.forEach((origItem, idx) => {
      const maxRem = Math.max(0, selectedSaleSummary.lineRemainingQty[idx] ?? 0);
      const qty = Math.max(0, Math.min(maxRem, Math.floor(Number(srLineQtys[idx] || 0))));
      if (qty > 0) {
        const origQty = Math.max(1, Number(origItem.quantity || 1));
        const origTotal = Number(origItem.total ?? Number(origItem.unitPrice || 0) * origQty);
        itemsToReturn.push({
          ...origItem,
          quantity: qty,
          total: Number(((origTotal / origQty) * qty).toFixed(2)),
        });
      }
    });

    if (itemsToReturn.length === 0) {
      setErrorMsg('Please enter Return Qty > 0 for at least one item.');
      return;
    }

    const refundAmount = Number(effectiveSaleRefundAmount.toFixed(2));
    if (!Number.isFinite(refundAmount) || refundAmount < 0) {
      setErrorMsg('Please enter a valid refund amount.');
      return;
    }

    setIsSubmittingSalesReturn(true);
    try {
      const nextSrNumber = buildNextSequentialReturnNumber(
        'SRET',
        erpStore.salesReturns.map((r) => r.returnNumber)
      );
      const ret = erpStore.recordSalesReturn(
        {
          branchId: selectedSale.branchId || activeBranchId,
          returnNumber: nextSrNumber,
          originalInvoiceNumber: selectedSale.invoiceNumber,
          originalInvoiceId: selectedSale.id,
          returnDate: getQatarTodayYmd(),
          type: selectedSale.type === 'no_stock_service' ? 'service' : selectedSale.type,
          customerId: selectedSale.customerId,
          customerName: selectedSale.customerName,
          customerPhone: selectedSale.customerPhone,
          items: itemsToReturn,
          totalRefund: refundAmount,
          refundMethod: srRefundMethod,
          creditNoteIssued: srCreditNote,
          reason: srReason.trim(),
          condition: srCondition,
          processedBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(`Sales Return ${ret.returnNumber} processed.`);
      setPrintModalDoc({ type: 'sales_return', invoice: ret });
      setSaleInvId('');
      setSrLineQtys({});
      setSrReason('');
      setSrAmountOverride('');
      setSrCreditNote(false);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSubmittingSalesReturn(false);
    }
  };

  const focusGridCell = (rowIdx: number, col: ReturnGridCol, selectText = true) => {
    window.setTimeout(() => {
      const el = cellRefs.current[`${rowIdx}-${col}`];
      if (!el) return;
      el.focus();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (selectText) {
        el.select();
      }
    }, 20);
  };

  const buildRowFromProduct = (prod: FastSearchProduct, existingRowId?: string): ReturnGridRow => {
    const mappedItemType: 'mobile' | 'watch' | 'accessory' =
      prod.itemType === 'mobile'
        ? 'mobile'
        : prod.itemType === 'watch'
          ? 'watch'
          : 'accessory';
    const cost = Math.max(0, Number(prod.purchasePrice || 0));
    return {
      rowId: existingRowId || createBlankReturnRow().rowId,
      itemId: prod.id,
      itemType: mappedItemType,
      productCode: prod.productCode || '',
      barcode: prod.barcode || '',
      nameEn: prod.nameEn,
      brand: prod.brand || undefined,
      model: prod.model || undefined,
      color: prod.color || undefined,
      ram: prod.ram || undefined,
      storage: prod.storage || undefined,
      unit: prod.unit || 'PCS',
      imei1: prod.imei1 || undefined,
      imei2: prod.imei2 || undefined,
      serialNumber: prod.serialNumber || undefined,
      unitPrice: cost,
      quantity: 1,
      discount: 0,
      total: Number(cost.toFixed(2)),
    };
  };

  const findProductMatchForCell = (rawQuery: string): FastSearchProduct | null => {
    const q = rawQuery.trim();
    if (!q) return null;
    const ql = q.toLowerCase();
    const matches = erpStore
      .searchProductsFast(q, activeBranchId, 'all', { includeZeroStock: true, limit: 12 })
      .filter((p) => p.itemType !== 'no_stock_service');
    if (matches.length === 0) return null;
    const exactMatch = matches.find(
      (p) =>
        String(p.barcode || '').trim().toLowerCase() === ql ||
        String(p.productCode || '').trim().toLowerCase() === ql ||
        String(p.imei1 || '').trim().toLowerCase() === ql
    );
    return exactMatch || matches[0];
  };

  const applyProductToGridRow = (
    targetRowIdx: number,
    prod: FastSearchProduct,
    nextFocusCol: ReturnGridCol | null = 'cost'
  ): boolean => {
    if (prod.itemType === 'no_stock_service') {
      setErrorMsg(t('No-stock services cannot be added to a supplier purchase return.'));
      setActiveSuggestCell(null);
      return false;
    }

    const mappedItemType: 'mobile' | 'watch' | 'accessory' =
      prod.itemType === 'mobile'
        ? 'mobile'
        : prod.itemType === 'watch'
          ? 'watch'
          : 'accessory';
    const isSerializedMobile = mappedItemType === 'mobile' && Boolean(prod.imei1);

    if (isSerializedMobile) {
      const dupIdx = gridRows.findIndex(
        (r, i) =>
          i !== targetRowIdx &&
          !isReturnRowEmpty(r) &&
          (r.itemId === prod.id || (prod.imei1 && r.imei1 === prod.imei1))
      );
      if (dupIdx >= 0) {
        setErrorMsg(`Serialized mobile "${prod.nameEn}" (IMEI: ${prod.imei1}) is already added with qty 1.`);
        setActiveSuggestCell(null);
        return false;
      }
    }

    setGridRows((prev) => {
      const next = [...prev];
      while (next.length <= targetRowIdx) {
        next.push(createBlankReturnRow());
      }
      next[targetRowIdx] = buildRowFromProduct(prod, next[targetRowIdx]?.rowId);
      return normalizeReturnGridRows(next);
    });

    setActiveSuggestCell(null);
    setErrorMsg(null);
    if (nextFocusCol) {
      focusGridCell(targetRowIdx, nextFocusCol);
    }
    return true;
  };

  // Instant Auto-Add Product on Top Search/Scan/Click (populates active blank row and auto-creates next row)
  const handleAutoAddProduct = (prod: FastSearchProduct) => {
    if (prod.itemType === 'no_stock_service') {
      setErrorMsg(t('No-stock services cannot be added to a supplier purchase return.'));
      setShowSuggestions(false);
      return;
    }

    const mappedItemType: 'mobile' | 'watch' | 'accessory' =
      prod.itemType === 'mobile'
        ? 'mobile'
        : prod.itemType === 'watch'
          ? 'watch'
          : 'accessory';

    const isSerializedMobile = mappedItemType === 'mobile' && Boolean(prod.imei1);
    const cost = Math.max(0, Number(prod.purchasePrice || 0));

    const existingIndex = gridRows.findIndex((it) => {
      if (isReturnRowEmpty(it)) return false;
      if (isSerializedMobile) {
        return it.itemId === prod.id || (prod.imei1 && it.imei1 === prod.imei1);
      }
      return (
        it.itemId === prod.id ||
        (prod.barcode && it.barcode && it.barcode === prod.barcode && it.itemType === mappedItemType)
      );
    });

    if (existingIndex >= 0) {
      if (isSerializedMobile) {
        setErrorMsg(`Serialized mobile "${prod.nameEn}" (IMEI: ${prod.imei1}) is already added with qty 1.`);
        setSearchQuery('');
        setShowSuggestions(false);
        return;
      }
      setGridRows((prev) =>
        normalizeReturnGridRows(
          prev.map((it, idx) => {
            if (idx !== existingIndex) return it;
            const nextQty = Number(it.quantity || 1) + 1;
            const unitCost = Number(it.unitPrice ?? cost);
            return {
              ...it,
              quantity: nextQty,
              total: Number((unitCost * nextQty).toFixed(2)),
            };
          })
        )
      );
    } else {
      setGridRows((prev) => {
        const next = [...prev];
        const firstEmptyIdx = next.findIndex(isReturnRowEmpty);
        const insertIdx = firstEmptyIdx >= 0 ? firstEmptyIdx : next.length;
        next[insertIdx] = buildRowFromProduct(prod, next[insertIdx]?.rowId);
        return normalizeReturnGridRows(next);
      });
    }

    setSearchQuery('');
    setShowSuggestions(false);
    setErrorMsg(null);
  };

  const handleScanOrSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setShowSuggestions(false);
      return;
    }
    if (e.key === 'Enter' && searchQuery.trim()) {
      e.preventDefault();
      const matched = findProductMatchForCell(searchQuery);
      if (matched) {
        handleAutoAddProduct(matched);
      } else {
        setErrorMsg(`${t('No product found matching')} "${searchQuery.trim()}".`);
      }
    }
  };

  const handleGridCellFieldChange = (
    rowIdx: number,
    patch: Partial<Pick<ReturnGridRow, 'productCode' | 'barcode' | 'nameEn'>>
  ) => {
    setGridRows((prev) => {
      const next = [...prev];
      const existing = next[rowIdx] || createBlankReturnRow();
      next[rowIdx] = {
        ...existing,
        ...patch,
        itemId: '',
        ...(patch.nameEn !== undefined ? { ram: undefined, storage: undefined } : {}),
      };
      return normalizeReturnGridRows(next);
    });
  };

  const handleGridCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    col: ReturnGridCol
  ) => {
    if (e.key === 'Escape') {
      setActiveSuggestCell(null);
      return;
    }
    if (e.key === 'ArrowDown') {
      if (rowIdx < gridRows.length - 1) {
        e.preventDefault();
        setActiveSuggestCell(null);
        focusGridCell(rowIdx + 1, col);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (rowIdx > 0) {
        e.preventDefault();
        setActiveSuggestCell(null);
        focusGridCell(rowIdx - 1, col);
      }
      return;
    }
    if (e.key !== 'Enter') return;

    e.preventDefault();
    const currentRow = gridRows[rowIdx] || createBlankReturnRow();

    // Auto-resolve product if typing code / barcode / description and not yet matched
    if (col === 'itemCode' && currentRow.productCode.trim() && !currentRow.itemId) {
      const hit = findProductMatchForCell(currentRow.productCode);
      if (hit) {
        applyProductToGridRow(rowIdx, hit, 'barcode');
        return;
      }
    } else if (col === 'barcode' && currentRow.barcode.trim() && !currentRow.itemId) {
      const hit = findProductMatchForCell(currentRow.barcode);
      if (hit) {
        applyProductToGridRow(rowIdx, hit, 'description');
        return;
      }
    } else if (col === 'description' && currentRow.nameEn.trim() && !currentRow.itemId) {
      const hit = findProductMatchForCell(currentRow.nameEn);
      if (hit) {
        applyProductToGridRow(rowIdx, hit, 'cost');
        return;
      }
    }

    setActiveSuggestCell(null);

    const colIdx = RETURN_GRID_COLS.indexOf(col);
    for (let nextColIdx = colIdx + 1; nextColIdx < RETURN_GRID_COLS.length; nextColIdx++) {
      const candidateCol = RETURN_GRID_COLS[nextColIdx];
      const nextEl = cellRefs.current[`${rowIdx}-${candidateCol}`];
      if (nextEl && !nextEl.disabled) {
        focusGridCell(rowIdx, candidateCol);
        return;
      }
    }

    // Last column on the row: automatically ensure next numbered row exists and focus rowIdx + 1
    if (isReturnRowEmpty(currentRow)) {
      focusGridCell(rowIdx, 'itemCode', false);
      return;
    }

    const nextRowIdx = rowIdx + 1;
    setGridRows((prev) => {
      const next = normalizeReturnGridRows(prev);
      while (next.length <= nextRowIdx) {
        next.push(createBlankReturnRow());
      }
      return next;
    });
    focusGridCell(nextRowIdx, 'itemCode');
  };

  const handleUpdateLineQty = (index: number, newQtyVal: number) => {
    setGridRows((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it;
        const isSerialized = it.itemType === 'mobile' && Boolean(it.imei1);
        const qty = isSerialized ? 1 : Math.max(1, Math.floor(newQtyVal || 1));
        return {
          ...it,
          quantity: qty,
          total: Number((Number(it.unitPrice || 0) * qty).toFixed(2)),
        };
      })
    );
  };

  const handleUpdateLineCost = (index: number, newCostVal: number) => {
    const cost = Number.isFinite(newCostVal) ? Math.max(0, newCostVal) : 0;
    setGridRows((prev) =>
      prev.map((it, idx) => {
        if (idx !== index) return it;
        return {
          ...it,
          unitPrice: cost,
          total: Number((cost * Number(it.quantity || 1)).toFixed(2)),
        };
      })
    );
  };

  const handleDeleteItem = (index: number) => {
    setGridRows((prev) => {
      const target = prev[index];
      if (!target || (prev.length === 1 && isReturnRowEmpty(target))) {
        return [createBlankReturnRow()];
      }
      return normalizeReturnGridRows(prev.filter((_, i) => i !== index));
    });
  };

  const handleClearForm = () => {
    setGridRows([createBlankReturnRow()]);
    setActiveSuggestCell(null);
    setReferenceNote('');
    setRemarks('');
    setSearchQuery('');
    setPrStatus('Received');
    setCashReceivedInput('0');
    setAdjustSupplierBalance(true);
    setShowSuggestions(false);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const totalReturnQty = useMemo(
    () => addedItems.reduce((s, it) => s + Number(it.quantity || 0), 0),
    [addedItems]
  );
  const totalReturnAmount = useMemo(
    () =>
      Number(
        addedItems
          .reduce((s, it) => s + Number(it.total ?? Number(it.unitPrice || 0) * Number(it.quantity || 0)), 0)
          .toFixed(2)
      ),
    [addedItems]
  );

  const parsedCashReceived = useMemo(() => {
    if (!isPrStatusConfirmed) return 0;
    const val = Number(cashReceivedInput || 0);
    return Number.isFinite(val) && val >= 0 ? Number(val.toFixed(2)) : 0;
  }, [cashReceivedInput, isPrStatusConfirmed]);

  const supplierPayableReductionPreview = useMemo(() => {
    if (!adjustSupplierBalance) return 0;
    return Number(Math.max(0, totalReturnAmount - Math.min(totalReturnAmount, parsedCashReceived)).toFixed(2));
  }, [adjustSupplierBalance, totalReturnAmount, parsedCashReceived]);

  const derivedHeaderType: 'mobile' | 'watch' | 'accessory' = useMemo(() => {
    const firstType = addedItems[0]?.itemType;
    if (firstType === 'mobile') return 'mobile';
    if (firstType === 'watch') return 'watch';
    return 'accessory';
  }, [addedItems]);

  const handleSavePurchaseReturn = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    if (!selectedSupplierId) {
      setErrorMsg('Please select a supplier.');
      return;
    }
    if (addedItems.length === 0) {
      setErrorMsg('Please add at least one item to return.');
      return;
    }
    if (parsedCashReceived > totalReturnAmount) {
      setErrorMsg('Cash received cannot exceed total return amount.');
      return;
    }

    const supplierObj = branchSuppliers.find((s) => s.id === selectedSupplierId);
    const savedReturnNumber = returnNumber;

    try {
      const ret = erpStore.recordPurchaseReturn(
        {
          branchId: activeBranchId,
          returnNumber: savedReturnNumber,
          originalPurchaseNumber: referenceNote.trim() || supplierPurchases[0]?.invoiceNumber || 'DIRECT-RETURN',
          returnDate,
          type: derivedHeaderType,
          supplierId: selectedSupplierId,
          supplierName: supplierObj?.name || supplierNameInput || 'Supplier',
          items: addedItems,
          returnAmount: totalReturnAmount,
          cashReceivedAmount: parsedCashReceived,
          status: prStatus,
          reason: remarks.trim() || 'Purchase Return (Item-wise)',
          supplierBalanceAdjusted: adjustSupplierBalance,
          processedBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      handleClearForm();
      setSuccessMsg(
        isPrStatusConfirmed
          ? `Purchase Return ${ret.returnNumber} saved (${ret.status}). Stock adjusted.`
          : `Purchase Return ${ret.returnNumber} saved as "${ret.status}". Stock & cash unchanged until confirmed.`
      );
      setPrintModalDoc({ type: 'purchase_return', invoice: ret });
      setPurSubMode('history');
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleUpdateHistoryStatus = (returnId: string, nextStatus: PurchaseReturnStatus) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    try {
      erpStore.updatePurchaseReturnStatus(returnId, nextStatus, currentUser.name, currentUser.role);
      setSuccessMsg(`${t('Purchase return status updated to')} ${t(nextStatus)}.`);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden gap-2 p-2 text-xs" dir={dir}>
      {/* Top Header Banner — MY ERP SHOP Pink/Magenta Theme */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-pink-600 via-rose-600 to-pink-700 text-white rounded-xl px-3.5 py-2 shadow-md shrink-0">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={handleGuardedBack}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <h2 className="text-sm font-extrabold flex items-center gap-1.5">
            <RotateCcw className="w-4 h-4" />
            {mode === 'sales' ? t('Sales Returns') : t('Purchase Return (Item-wise)')}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {mode === 'purchase' && (
            <div className="flex bg-black/20 p-0.5 rounded-lg border border-pink-400/30 text-xs">
              <button
                type="button"
                onClick={() => setPurSubMode('history')}
                className={`px-2.5 py-1 rounded-md font-bold transition flex items-center gap-1 ${
                  purSubMode === 'history'
                    ? 'bg-white text-pink-700 shadow'
                    : 'text-pink-100 hover:text-white'
                }`}
              >
                <RotateCcw className="w-3 h-3" /> {t('History')} ({scopedPurchaseReturns.length})
              </button>
              <button
                type="button"
                onClick={() => setPurSubMode('new')}
                className={`px-2.5 py-1 rounded-md font-bold transition flex items-center gap-1 ${
                  purSubMode === 'new'
                    ? 'bg-white text-pink-700 shadow'
                    : 'text-pink-100 hover:text-white'
                }`}
              >
                {t('New Return')}
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'sales' ? 'purchase' : 'sales');
              setErrorMsg(null);
            }}
            className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold border border-white/25 transition"
          >
            {mode === 'sales' ? t('Purchase Returns') : t('Sales Returns')}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs flex justify-between items-center shrink-0">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200 text-xs flex justify-between items-center shrink-0">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {mode === 'sales' ? (
        /* SALES RETURN — COMPACT ITEM-WISE RETURN + FULL REGISTER */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 flex-1 min-h-0 overflow-hidden">
          <form
            onSubmit={handleSubmitSalesReturn}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 rounded-xl p-3 flex flex-col gap-2 overflow-y-auto text-xs"
          >
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between">
              <span>{t('Record Sales Return')}</span>
              <span className="text-[10px] font-mono text-pink-700 dark:text-pink-300">
                {buildNextSequentialReturnNumber('SRET', erpStore.salesReturns.map((r) => r.returnNumber))}
              </span>
            </h3>

            <div>
              <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                {t('Scan Barcode / IMEI / Invoice # + Enter')}
              </label>
              <input
                type="text"
                value={saleScanInput}
                onChange={(e) => setSaleScanInput(e.target.value)}
                onKeyDown={handleSalesScanKeyDown}
                placeholder={t('Scan barcode, IMEI or invoice #...')}
                className="w-full bg-pink-50/40 dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                {t('Original Sales Invoice')} *
              </label>
              <select
                value={saleInvId}
                onChange={(e) => setSaleInvId(e.target.value)}
                className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="">-- {t('Select Invoice')} --</option>
                {scopedSales.map((s) => {
                  const sum = erpStore.getReturnedQtySummaryForSale(s);
                  const statusTag = sum.isFullyReturned
                    ? ' [Fully Returned]'
                    : sum.isPartiallyReturned
                      ? ` [Partial Return: ${sum.totalReturnedQty}/${sum.totalSoldQty}]`
                      : '';
                  return (
                    <option key={s.id} value={s.id}>
                      {s.invoiceNumber} — {s.customerName} (QAR {Number(s.grandTotal || 0).toFixed(2)}){statusTag}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Item-wise return quantity table */}
            {selectedSale && selectedSaleSummary && (
              <div className="border border-pink-200 dark:border-pink-800/60 rounded-lg overflow-hidden">
                {/* Mobile Card View */}
                <div className="md:hidden max-h-52 overflow-y-auto divide-y divide-pink-100 dark:divide-slate-800 bg-white dark:bg-slate-950" data-erp-mobile-sr-items="true">
                  {selectedSale.items.map((it, idx) => {
                    const rem = Math.max(0, selectedSaleSummary.lineRemainingQty[idx] ?? 0);
                    return (
                      <div key={idx} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 dark:text-white break-words">{it.nameEn}</div>
                          <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300">
                            {it.barcode || it.imei1 || '—'} · {t('Sold')}: {it.quantity} · {t('Rem.')}: {rem}
                          </div>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={rem}
                          disabled={rem <= 0}
                          value={srLineQtys[idx] ?? 0}
                          onChange={(e) => {
                            const raw = Math.floor(Number(e.target.value) || 0);
                            const clamped = Math.max(0, Math.min(rem, raw));
                            setSrLineQtys((prev) => ({ ...prev, [idx]: clamped }));
                          }}
                          className="w-16 shrink-0 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1 text-center font-mono font-bold text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
                {/* PC Table View */}
                <div className="hidden md:block max-h-36 overflow-auto">
                  <table className="w-full text-start text-[11px]">
                    <thead className="bg-pink-50 dark:bg-pink-950/60 text-pink-800 dark:text-pink-200 font-bold sticky top-0">
                      <tr>
                        <th className="p-1.5">{t('Item')}</th>
                        <th className="p-1.5 text-center">{t('Sold')}</th>
                        <th className="p-1.5 text-center">{t('Rem.')}</th>
                        <th className="p-1.5 text-center w-16">{t('Ret Qty')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-pink-100 dark:divide-slate-800">
                      {selectedSale.items.map((it, idx) => {
                        const rem = Math.max(0, selectedSaleSummary.lineRemainingQty[idx] ?? 0);
                        return (
                          <tr key={idx}>
                            <td className="p-1.5">
                              <div className="font-semibold text-slate-900 dark:text-white truncate max-w-[160px]">
                                {it.nameEn}
                              </div>
                              {(it.barcode || it.imei1) && (
                                <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300">
                                  {it.barcode || it.imei1}
                                </div>
                              )}
                            </td>
                            <td className="p-1.5 text-center font-mono">{it.quantity}</td>
                            <td className="p-1.5 text-center font-mono text-pink-700 dark:text-pink-300 font-bold">
                              {rem}
                            </td>
                            <td className="p-1.5 text-center">
                              <input
                                type="number"
                                min={0}
                                max={rem}
                                disabled={rem <= 0}
                                value={srLineQtys[idx] ?? 0}
                                onChange={(e) => {
                                  const raw = Math.floor(Number(e.target.value) || 0);
                                  const clamped = Math.max(0, Math.min(rem, raw));
                                  setSrLineQtys((prev) => ({ ...prev, [idx]: clamped }));
                                }}
                                className="w-14 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded px-1 py-0.5 text-center font-mono font-bold text-[11px]"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                  {t('Item Condition')}
                </label>
                <select
                  value={srCondition}
                  onChange={(e) => setSrCondition(e.target.value as 'good_restock' | 'damaged' | 'faulty')}
                  className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="good_restock">{t('Good (Restock)')}</option>
                  <option value="damaged">{t('Damaged')}</option>
                  <option value="faulty">{t('Faulty')}</option>
                </select>
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                  {t('Refund Method')}
                </label>
                <select
                  value={srRefundMethod}
                  onChange={(e) => setSrRefundMethod(e.target.value as PaymentMethod)}
                  className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="cash">{t('Cash')}</option>
                  <option value="bank_transfer">{t('Bank Transfer')}</option>
                  <option value="card">{t('Card')}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                  {t('Refund Amount (QAR)')}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={srAmountOverride}
                  onChange={(e) => setSrAmountOverride(e.target.value)}
                  placeholder={computedSaleRefundAmount.toFixed(2)}
                  className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>
              <label className="flex items-center gap-2 pb-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={srCreditNote}
                  onChange={(e) => setSrCreditNote(e.target.checked)}
                  className="accent-pink-600 rounded"
                />
                <span>{t('Issue Credit Note')}</span>
              </label>
            </div>

            <div>
              <label className="text-slate-600 dark:text-slate-300 block mb-0.5 font-semibold">
                {t('Reason')} *
              </label>
              <input
                type="text"
                value={srReason}
                onChange={(e) => setSrReason(e.target.value)}
                placeholder={t('Reason...')}
                className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={isReadOnly || isSubmittingSalesReturn || Boolean(selectedSaleSummary?.isFullyReturned)}
              className="w-full py-2 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 disabled:opacity-50 text-white rounded-lg font-bold shadow mt-auto"
            >
              {isSubmittingSalesReturn
                ? t('Processing...')
                : `${t('Process Sales Return')} (QAR ${effectiveSaleRefundAmount.toFixed(2)})`}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 rounded-xl p-3 flex flex-col min-h-0 overflow-hidden">
            <h3 className="text-xs font-bold mb-2 text-slate-900 dark:text-white shrink-0">
              {t('Sales Return Register')} ({scopedSalesReturns.length})
            </h3>
            {/* Mobile Card View */}
            <div className="md:hidden overflow-y-auto flex-1 space-y-2" data-erp-mobile-sales-returns="true">
              {scopedSalesReturns.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-black text-pink-700 dark:text-pink-300">{r.returnNumber}</div>
                      <div className="font-bold text-slate-900 dark:text-white break-words">{r.customerName}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {r.returnDate} · Inv: {r.originalInvoiceNumber}
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="font-mono font-black text-rose-600 dark:text-rose-400">
                        QAR {Number(r.totalRefund || 0).toFixed(2)}
                      </div>
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-pink-700 dark:text-pink-300">
                        {r.condition === 'good_restock' ? t('Restock') : r.condition === 'damaged' ? t('Damaged') : t('Faulty')}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
                    {(r.items || []).map((it, i) => (
                      <div key={i} className="break-words">
                        <span className="font-semibold">{it.quantity}× {it.nameEn}</span>
                        {(it.barcode || it.imei1) && <span className="ms-1 font-mono text-[10px] text-slate-500">({it.barcode || it.imei1})</span>}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPrintModalDoc({ type: 'sales_return', invoice: r })}
                    className="w-full py-1.5 bg-pink-600 hover:bg-pink-500 text-white rounded-lg font-bold text-[11px]"
                  >
                    {t('Print')}
                  </button>
                </div>
              ))}
              {scopedSalesReturns.length === 0 && (
                <div className="p-6 text-center text-slate-400">{t('No sales returns recorded yet.')}</div>
              )}
            </div>
            {/* PC Table View */}
            <div className="hidden md:block overflow-auto flex-1">
              <table className="w-full text-start text-xs">
                <thead className="bg-pink-50 dark:bg-pink-950/60 text-pink-800 dark:text-pink-200 font-bold border-b border-pink-200 dark:border-pink-800 sticky top-0">
                  <tr>
                    <th className="p-2">{t('Return #')}</th>
                    <th className="p-2">{t('Date')}</th>
                    <th className="p-2">{t('Orig Inv')}</th>
                    <th className="p-2">{t('Customer')}</th>
                    <th className="p-2">{t('Items & Barcode')}</th>
                    <th className="p-2">{t('Condition')}</th>
                    <th className="p-2 text-end">{t('Refund')}</th>
                    <th className="p-2 text-end">{t('Print')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pink-100 dark:divide-slate-800">
                  {scopedSalesReturns.map((r) => (
                    <tr key={r.id} className="hover:bg-pink-50/50 dark:hover:bg-slate-800/60">
                      <td className="p-2 font-mono font-bold whitespace-nowrap">{r.returnNumber}</td>
                      <td className="p-2 font-mono whitespace-nowrap">{r.returnDate}</td>
                      <td className="p-2 font-mono text-pink-700 dark:text-pink-300 whitespace-nowrap">
                        {r.originalInvoiceNumber}
                      </td>
                      <td className="p-2">{r.customerName}</td>
                      <td className="p-2 text-[11px]">
                        {(r.items || []).map((it, i) => (
                          <div key={i} className="leading-tight">
                            <span className="font-semibold">{it.quantity}× {it.nameEn}</span>
                            {(it.barcode || it.imei1) && (
                              <span className="ms-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                ({it.barcode || it.imei1})
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td className="p-2 whitespace-nowrap">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-pink-700 dark:text-pink-300">
                          {r.condition === 'good_restock'
                            ? t('Restock')
                            : r.condition === 'damaged'
                              ? t('Damaged')
                              : t('Faulty')}
                        </span>
                      </td>
                      <td className="p-2 text-end font-mono text-rose-600 dark:text-rose-400 font-bold whitespace-nowrap">
                        {Number(r.totalRefund || 0).toFixed(2)}
                      </td>
                      <td className="p-2 text-end">
                        <button
                          type="button"
                          onClick={() => setPrintModalDoc({ type: 'sales_return', invoice: r })}
                          className="px-2 py-1 bg-pink-600 hover:bg-pink-500 text-white rounded font-bold text-[10px]"
                        >
                          {t('Print')}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {scopedSalesReturns.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-400">
                        {t('No sales returns recorded yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : purSubMode === 'history' ? (
        /* PURCHASE RETURN HISTORY REGISTER */
        <div className="bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 rounded-xl p-3 flex-1 min-h-0 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between pb-2 shrink-0">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400" /> {t('Purchase Return Register')}
            </h3>
            <button
              type="button"
              onClick={() => setPurSubMode('new')}
              className="px-3 py-1 rounded-lg bg-gradient-to-r from-pink-600 to-rose-600 text-white text-xs font-bold shadow transition"
            >
              + {t('New Return')}
            </button>
          </div>
          {/* Mobile Card View */}
          <div className="md:hidden overflow-y-auto flex-1 space-y-2" data-erp-mobile-purchase-returns="true">
            {scopedPurchaseReturns.map((r) => (
              <div
                key={r.id}
                onClick={() => capturePurchaseReturnPosition(r.id)}
                className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-black text-pink-700 dark:text-pink-300">{r.returnNumber}</div>
                    <div className="font-bold text-slate-900 dark:text-white break-words">{r.supplierName}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {r.returnDate} · {(r.items || []).length} {t('items')}
                    </div>
                  </div>
                  <div className="text-end shrink-0 font-mono font-black text-pink-700 dark:text-pink-300">
                    QAR {Number(r.returnAmount || 0).toFixed(2)}
                    <div className="text-[10px] font-normal text-slate-500">
                      {t('Cash Rec.')}: {Number(r.cashReceivedAmount || 0).toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                  <select
                    aria-label={t('Status')}
                    disabled={isReadOnly}
                    value={r.status}
                    onChange={(e) => handleUpdateHistoryStatus(r.id, e.target.value as PurchaseReturnStatus)}
                    className={`flex-1 px-2 py-1 rounded-lg border text-[11px] font-bold outline-none disabled:opacity-60 ${getPurchaseReturnStatusBadgeClass(r.status)}`}
                  >
                    {PURCHASE_RETURN_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {t(st)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPrintModalDoc({ type: 'purchase_return', invoice: r });
                    }}
                    className="px-3 py-1 bg-pink-600 hover:bg-pink-500 text-white rounded-lg text-[11px] font-bold shrink-0"
                  >
                    {t('Print')}
                  </button>
                </div>
              </div>
            ))}
            {scopedPurchaseReturns.length === 0 && (
              <div className="p-6 text-center text-slate-400">{t('No purchase returns recorded yet.')}</div>
            )}
          </div>
          {/* PC Table View */}
          <div
            ref={purchaseReturnsScrollRef}
            onScroll={handlePurchaseReturnsScroll}
            onKeyDown={handlePurchaseReturnsKeyDown}
            className="hidden md:block overflow-auto flex-1"
          >
            <table className="w-full text-start text-xs">
              <thead className="bg-pink-50 dark:bg-pink-950/60 text-pink-800 dark:text-pink-200 uppercase font-bold border-b border-pink-200 dark:border-pink-800 sticky top-0 z-10">
                <tr>
                  <th className="p-2">{t('Return #')}</th>
                  <th className="p-2">{t('Date')}</th>
                  <th className="p-2">{t('Supplier')}</th>
                  <th className="p-2">{t('Items')}</th>
                  <th className="p-2">{t('Status')}</th>
                  <th className="p-2 text-end">{t('Cash Rec.')}</th>
                  <th className="p-2 text-end">{t('Amount (QAR)')}</th>
                  <th className="p-2 text-end">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-100 dark:divide-slate-800">
                {scopedPurchaseReturns.map((r) => {
                  const isSelectedRow = selectedPurchaseReturnId === r.id;
                  return (
                    <tr
                      key={r.id}
                      data-erp-row-key={r.id}
                      tabIndex={isSelectedRow ? 0 : -1}
                      onClick={() => capturePurchaseReturnPosition(r.id)}
                      className={`cursor-pointer ${
                        isSelectedRow
                          ? 'bg-pink-50 dark:bg-pink-950/40 ring-1 ring-inset ring-pink-500'
                          : 'hover:bg-pink-50/40 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="p-2 font-mono font-bold whitespace-nowrap">{r.returnNumber}</td>
                      <td className="p-2 font-mono whitespace-nowrap">{r.returnDate}</td>
                      <td className="p-2 font-semibold">{r.supplierName}</td>
                      <td className="p-2 whitespace-nowrap">{(r.items || []).length} {t('items')}</td>
                      <td className="p-2" onClick={(e) => e.stopPropagation()}>
                        <select
                          aria-label={t('Status')}
                          disabled={isReadOnly}
                          value={r.status}
                          onChange={(e) =>
                            handleUpdateHistoryStatus(r.id, e.target.value as PurchaseReturnStatus)
                          }
                          className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold outline-none cursor-pointer disabled:opacity-60 ${getPurchaseReturnStatusBadgeClass(r.status)}`}
                        >
                          {PURCHASE_RETURN_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {t(st)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 text-end font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {Number(r.cashReceivedAmount || 0).toFixed(2)}
                      </td>
                      <td className="p-2 text-end font-mono text-pink-700 dark:text-pink-300 font-bold whitespace-nowrap">
                        {Number(r.returnAmount || 0).toFixed(2)}
                      </td>
                      <td className="p-2 text-end">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPrintModalDoc({ type: 'purchase_return', invoice: r });
                          }}
                          className="px-2 py-1 bg-pink-600 hover:bg-pink-500 text-white rounded text-[10px] font-bold"
                        >
                          {t('Print')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {scopedPurchaseReturns.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      {t('No purchase returns recorded yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* PURCHASE RETURN (ITEM-WISE) — FULL DISPLAY SINGLE SCREEN, AUTO-ADD ON SEARCH/SCAN */
        <div className="bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 rounded-xl p-2.5 flex-1 min-h-0 flex flex-col overflow-hidden shadow-sm gap-2">
          {/* TOP SECTION: COMPACT RETURN INFO + SUPPLIER PURCHASE SUMMARY + AUTO-ADD SEARCH */}
          <div className="space-y-1.5 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-lg bg-pink-50/70 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800/60 text-xs">
              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-0.5 text-[10.5px]">
                  {t('Return No.')}
                </label>
                <input
                  type="text"
                  readOnly
                  value={returnNumber}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 font-mono font-bold text-slate-900 dark:text-white text-xs"
                />
              </div>
              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-0.5 text-[10.5px]">
                  {t('Supplier')} *
                </label>
                <select
                  value={selectedSupplierId}
                  onChange={(e) => {
                    setSelectedSupplierId(e.target.value);
                    const sup = branchSuppliers.find((s) => s.id === e.target.value);
                    setSupplierNameInput(sup?.name || '');
                  }}
                  className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1 text-slate-900 dark:text-white font-semibold text-xs"
                >
                  <option value="">-- {t('Select Supplier')} --</option>
                  {branchSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-0.5 text-[10.5px]">
                  {t('Return Date')} *
                </label>
                <input
                  type="date"
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 font-mono text-slate-900 dark:text-white text-xs"
                />
              </div>
              <div>
                <label className="text-slate-700 dark:text-slate-300 font-bold block mb-0.5 text-[10.5px]">
                  {t('Reference (Optional)')}
                </label>
                <input
                  type="text"
                  value={referenceNote}
                  onChange={(e) => setReferenceNote(e.target.value)}
                  placeholder={t('Invoice No. / Note')}
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-slate-900 dark:text-white text-xs"
                />
              </div>
            </div>

            {/* Instant Search & Auto-Add Bar + Total Purchased (This Supplier) Card */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-stretch">
              <div ref={searchContainerRef} className="relative sm:col-span-8 flex flex-col justify-center">
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-pink-600 dark:text-pink-400 absolute start-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onKeyDown={handleScanOrSearchKeyDown}
                    placeholder={t('Scan Barcode or Search Item Name (Press Enter or Click to Auto-Add)...')}
                    className="w-full bg-white dark:bg-slate-950 border-2 border-pink-400 dark:border-pink-600 rounded-lg ps-8 pe-8 py-1.5 text-xs font-semibold text-slate-900 dark:text-white shadow-inner"
                  />
                  <span className="absolute end-2.5 text-pink-600 dark:text-pink-400 pointer-events-none">
                    <Barcode className="w-4 h-4" />
                  </span>
                </div>

                {/* Solid opaque dropdown (no liquid-glass bleed-through) */}
                {showSuggestions && productSuggestions.length > 0 && (
                  <div className="absolute top-full z-50 start-0 end-0 mt-1 bg-white dark:bg-slate-900 border-2 border-pink-400 dark:border-pink-600 rounded-xl shadow-2xl max-h-52 overflow-y-auto divide-y divide-pink-100 dark:divide-slate-800">
                    {productSuggestions.map((prod) => {
                      const desc = buildItemDescription(prod);
                      return (
                        <div
                          key={prod.id}
                          onClick={() => handleAutoAddProduct(prod)}
                          className="px-3 py-2 bg-white dark:bg-slate-900 hover:bg-pink-50 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">
                              {formatProductDisplayName(prod.nameEn, prod.ram, prod.storage)}
                            </div>
                            <div className="text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate">
                              {prod.productCode ? `Code: ${prod.productCode} · ` : ''}
                              {prod.barcode ? `BC: ${prod.barcode}` : 'BC: -'}
                              {desc ? ` · ${desc}` : ''}
                              {` · Cost: QAR ${Number(prod.purchasePrice || 0).toFixed(2)} · Stock: ${prod.availableStock}`}
                            </div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800 shrink-0">
                            {prod.itemType === 'mobile'
                              ? t('Mobile')
                              : prod.itemType === 'watch'
                                ? t('Watch')
                                : t('Accessory')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Total Purchased (This Supplier) summary card */}
              <div className="sm:col-span-4 flex items-center justify-between gap-2 px-3 py-1 rounded-lg bg-pink-50 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800/70">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-pink-800 dark:text-pink-200 uppercase truncate">
                    {t('Total Purchased (This Supplier)')}
                  </div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-300 truncate">
                    {supplierPurchases.length} {t('invoices')} · {supplierPurchaseStats.qty} {t('pcs')}
                  </div>
                </div>
                <div className="text-end font-mono font-extrabold text-xs text-pink-700 dark:text-pink-300 shrink-0">
                  QAR {supplierPurchaseStats.amount.toFixed(2)}
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden border border-pink-200 dark:border-pink-800/60 rounded-lg overflow-y-auto flex-1 min-h-[140px] divide-y divide-pink-100 dark:divide-slate-800 bg-white dark:bg-slate-950" data-erp-mobile-pr-added="true">
            {addedItems.map((item, idx) => {
              const lineAmount = (Number(item.unitPrice || 0) * Number(item.quantity || 0)).toFixed(2);
              const descText = buildItemDescription(item);
              const displayTitle = formatProductDisplayName(item.nameEn, item.ram, item.storage);
              const isSerialized = item.itemType === 'mobile' && Boolean(item.imei1);
              return (
                <div key={`${item.itemId}-${idx}`} className="p-2.5 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white break-words">
                        {idx + 1}. {displayTitle}
                      </div>
                      <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300">
                        {item.productCode ? `${item.productCode} · ` : ''}
                        {item.barcode || '-'}
                        {descText ? ` · ${descText}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(idx)}
                      className="p-1.5 rounded-lg bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 shrink-0"
                      title={t('Delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 items-end text-[10.5px]">
                    <div>
                      <span className="text-slate-500 block mb-0.5">{t('Cost (QAR)')}</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={item.unitPrice}
                        onChange={(e) => handleUpdateLineCost(idx, Number(e.target.value))}
                        className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1 font-mono font-bold text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">{t('Return Qty')}</span>
                      <input
                        type="number"
                        min="1"
                        max={isSerialized ? 1 : undefined}
                        disabled={isSerialized}
                        value={item.quantity}
                        onChange={(e) => handleUpdateLineQty(idx, Number(e.target.value))}
                        className="w-full bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 py-1 text-center font-mono font-bold text-xs disabled:opacity-60"
                      />
                    </div>
                    <div className="text-end pb-1 font-mono font-black text-pink-700 dark:text-pink-300">
                      {lineAmount}
                    </div>
                  </div>
                </div>
              );
            })}
            {addedItems.length === 0 && (
              <div className="p-5 text-center text-slate-400 font-medium text-xs">
                {t('Search or scan a product above — items will auto-add instantly.')}
              </div>
            )}
          </div>

          {/* ADDED ITEMS TABLE — Full Display Center Grid (Auto-advancing unlimited rows starting at #1; Enter advances columns & automatically spawns next row) */}
          <div
            ref={gridContainerRef}
            className="hidden md:flex md:flex-col flex-1 min-h-[210px] border border-pink-200 dark:border-pink-800/60 rounded-lg overflow-hidden bg-white dark:bg-slate-950"
          >
            <div className={`flex-1 min-h-0 overflow-auto ${activeSuggestCell ? 'pb-44' : ''}`}>
              <table className="w-full text-start text-xs border-collapse">
                <thead className="bg-pink-100 dark:bg-pink-950/70 text-pink-900 dark:text-pink-100 uppercase font-bold border-b border-pink-200 dark:border-pink-800 sticky top-0 z-10 text-[10.5px]">
                  <tr>
                    <th className="p-1.5 w-10 text-center border-e border-pink-200/70 dark:border-slate-800">#</th>
                    <th className="p-1.5 w-32 border-e border-pink-200/70 dark:border-slate-800">{t('Item Code')}</th>
                    <th className="p-1.5 w-36 border-e border-pink-200/70 dark:border-slate-800">{t('Barcode')}</th>
                    <th className="p-1.5 min-w-[230px] border-e border-pink-200/70 dark:border-slate-800">{t('Description')}</th>
                    <th className="p-1.5 text-end w-24 border-e border-pink-200/70 dark:border-slate-800">{t('Cost (QAR)')}</th>
                    <th className="p-1.5 text-center w-22 border-e border-pink-200/70 dark:border-slate-800">{t('Return Qty')}</th>
                    <th className="p-1.5 text-end w-24 border-e border-pink-200/70 dark:border-slate-800">{t('Amount')}</th>
                    <th className="p-1.5 text-center w-14">{t('Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-pink-100 dark:divide-slate-800">
                  {gridRows.map((row, idx) => {
                    const isEmptyRow = isReturnRowEmpty(row);
                    const lineAmount = isEmptyRow
                      ? '0.00'
                      : (Number(row.unitPrice || 0) * Number(row.quantity || 0)).toFixed(2);
                    const descText = buildItemDescription(row);
                    const displayTitle = row.itemId
                      ? formatProductDisplayName(row.nameEn, row.ram, row.storage)
                      : row.nameEn;
                    const isSerialized = row.itemType === 'mobile' && Boolean(row.imei1);

                    const renderRowSuggestDropdown = (
                      field: 'itemCode' | 'barcode' | 'description',
                      queryVal: string
                    ) => {
                      if (
                        !activeSuggestCell ||
                        activeSuggestCell.rowIdx !== idx ||
                        activeSuggestCell.field !== field ||
                        !queryVal.trim()
                      ) {
                        return null;
                      }
                      const matches = erpStore
                        .searchProductsFast(queryVal.trim(), activeBranchId, 'all', {
                          includeZeroStock: true,
                          limit: 12,
                        })
                        .filter((p) => p.itemType !== 'no_stock_service')
                        .slice(0, 10);
                      if (matches.length === 0) return null;
                      return (
                        <div className="absolute start-0 top-full mt-0.5 z-50 w-96 max-w-[80vw] bg-white dark:bg-slate-900 border-2 border-pink-400 dark:border-pink-600 rounded-xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-pink-100 dark:divide-slate-800">
                          {matches.map((prod) => {
                            const pDesc = buildItemDescription(prod);
                            return (
                              <button
                                key={prod.id}
                                type="button"
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  applyProductToGridRow(idx, prod, 'cost');
                                }}
                                className="w-full text-start px-2.5 py-1.5 bg-white dark:bg-slate-900 hover:bg-pink-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-white truncate">
                                    {formatProductDisplayName(prod.nameEn, prod.ram, prod.storage)}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate">
                                    {prod.productCode ? `${prod.productCode} · ` : ''}
                                    {prod.barcode || '-'}
                                    {pDesc ? ` · ${pDesc}` : ''}
                                    {` · Cost: QAR ${Number(prod.purchasePrice || 0).toFixed(2)} · Stock: ${prod.availableStock}`}
                                  </div>
                                </div>
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 shrink-0">
                                  {prod.itemType === 'mobile'
                                    ? t('Mobile')
                                    : prod.itemType === 'watch'
                                      ? t('Watch')
                                      : t('Accessory')}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    };

                    return (
                      <tr
                        key={row.rowId}
                        className={`h-9 transition-colors ${
                          isEmptyRow
                            ? 'bg-pink-50/30 dark:bg-slate-900/40 hover:bg-pink-50/60 dark:hover:bg-slate-800/50'
                            : 'hover:bg-pink-50/50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <td className="p-1.5 text-center font-mono font-bold text-slate-600 dark:text-slate-300 border-e border-pink-100/80 dark:border-slate-800 ltr-keep">
                          {idx + 1}
                        </td>

                        {/* Item Code */}
                        <td className="p-1 border-e border-pink-100/80 dark:border-slate-800 relative">
                          <input
                            ref={(el) => {
                              cellRefs.current[`${idx}-itemCode`] = el;
                            }}
                            type="text"
                            value={row.productCode}
                            onFocus={() => setActiveSuggestCell({ rowIdx: idx, field: 'itemCode' })}
                            onChange={(e) => {
                              handleGridCellFieldChange(idx, { productCode: e.target.value });
                              setActiveSuggestCell({ rowIdx: idx, field: 'itemCode' });
                            }}
                            onBlur={() =>
                              setTimeout(
                                () =>
                                  setActiveSuggestCell((c) =>
                                    c?.rowIdx === idx && c.field === 'itemCode' ? null : c
                                  ),
                                150
                              )
                            }
                            onKeyDown={(e) => handleGridCellKeyDown(e, idx, 'itemCode')}
                            placeholder={isEmptyRow ? t('Code / Enter') : '-'}
                            className="w-full h-7 bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-pink-400 dark:focus:border-pink-600 rounded px-1.5 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 outline-none ltr-keep"
                          />
                          {renderRowSuggestDropdown('itemCode', row.productCode)}
                        </td>

                        {/* Barcode */}
                        <td className="p-1 border-e border-pink-100/80 dark:border-slate-800 relative">
                          <input
                            ref={(el) => {
                              cellRefs.current[`${idx}-barcode`] = el;
                            }}
                            type="text"
                            value={row.barcode}
                            onFocus={() => setActiveSuggestCell({ rowIdx: idx, field: 'barcode' })}
                            onChange={(e) => {
                              handleGridCellFieldChange(idx, { barcode: e.target.value });
                              setActiveSuggestCell({ rowIdx: idx, field: 'barcode' });
                            }}
                            onBlur={() =>
                              setTimeout(
                                () =>
                                  setActiveSuggestCell((c) =>
                                    c?.rowIdx === idx && c.field === 'barcode' ? null : c
                                  ),
                                150
                              )
                            }
                            onKeyDown={(e) => handleGridCellKeyDown(e, idx, 'barcode')}
                            placeholder={isEmptyRow ? t('Scan Barcode') : '-'}
                            className="w-full h-7 bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-pink-400 dark:focus:border-pink-600 rounded px-1.5 font-mono text-[11px] text-pink-700 dark:text-pink-300 outline-none ltr-keep"
                          />
                          {renderRowSuggestDropdown('barcode', row.barcode)}
                        </td>

                        {/* Description */}
                        <td className="p-1 border-e border-pink-100/80 dark:border-slate-800 relative">
                          <div className="flex items-center gap-1 min-w-0">
                            <input
                              ref={(el) => {
                                cellRefs.current[`${idx}-description`] = el;
                              }}
                              type="text"
                              value={row.nameEn}
                              onFocus={() => setActiveSuggestCell({ rowIdx: idx, field: 'description' })}
                              onChange={(e) => {
                                handleGridCellFieldChange(idx, { nameEn: e.target.value });
                                setActiveSuggestCell({ rowIdx: idx, field: 'description' });
                              }}
                              onBlur={() =>
                                setTimeout(
                                  () =>
                                    setActiveSuggestCell((c) =>
                                      c?.rowIdx === idx && c.field === 'description' ? null : c
                                    ),
                                  150
                                )
                              }
                              onKeyDown={(e) => handleGridCellKeyDown(e, idx, 'description')}
                              placeholder={
                                idx === 0 && isEmptyRow
                                  ? t('Type item name or scan barcode...')
                                  : isEmptyRow
                                    ? t('Add next item...')
                                    : ''
                              }
                              title={displayTitle}
                              className="flex-1 min-w-0 h-7 bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-pink-400 dark:focus:border-pink-600 rounded px-1.5 font-bold text-slate-900 dark:text-white outline-none leading-tight"
                            />
                            {(row.ram || row.storage) && (
                              <span className="shrink-0 px-1 py-0.5 rounded bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-[9.5px] font-mono font-bold text-pink-700 dark:text-pink-300 ltr-keep">
                                {[row.ram, row.storage].filter(Boolean).join('/')}
                              </span>
                            )}
                          </div>
                          {descText && (
                            <div className="px-1.5 text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate">
                              {descText}
                            </div>
                          )}
                          {renderRowSuggestDropdown('description', row.nameEn)}
                        </td>

                        {/* Cost (QAR) */}
                        <td className="p-1 text-end font-mono border-e border-pink-100/80 dark:border-slate-800">
                          <input
                            ref={(el) => {
                              cellRefs.current[`${idx}-cost`] = el;
                            }}
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.unitPrice}
                            onChange={(e) => handleUpdateLineCost(idx, Number(e.target.value))}
                            onKeyDown={(e) => handleGridCellKeyDown(e, idx, 'cost')}
                            className="w-20 h-7 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded px-1.5 text-end font-mono font-bold text-xs text-slate-900 dark:text-white"
                          />
                        </td>

                        {/* Return Qty */}
                        <td className="p-1 text-center font-mono border-e border-pink-100/80 dark:border-slate-800">
                          <input
                            ref={(el) => {
                              cellRefs.current[`${idx}-qty`] = el;
                            }}
                            type="number"
                            min="1"
                            max={isSerialized ? 1 : undefined}
                            disabled={isSerialized}
                            title={isSerialized ? t('Serialized mobile IMEI quantity is fixed to 1') : undefined}
                            value={row.quantity}
                            onChange={(e) => handleUpdateLineQty(idx, Number(e.target.value))}
                            onKeyDown={(e) => handleGridCellKeyDown(e, idx, 'qty')}
                            className="w-16 h-7 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded px-1.5 text-center font-mono font-bold text-xs text-slate-900 dark:text-white disabled:opacity-60"
                          />
                        </td>

                        {/* Amount */}
                        <td className="p-1.5 text-end font-mono font-bold text-pink-700 dark:text-pink-300 whitespace-nowrap border-e border-pink-100/80 dark:border-slate-800 ltr-keep">
                          {lineAmount}
                        </td>

                        {/* Action */}
                        <td className="p-1.5 text-center">
                          {!isEmptyRow && (
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(idx)}
                              className="p-1 rounded bg-rose-100 dark:bg-rose-950 hover:bg-rose-200 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300"
                              title={t('Delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* BOTTOM FOOTER SECTION: FULL-WIDTH TOTALING STRIP + STATUS, CASH RECEIVED, REMARKS & ACTIONS */}
          <div className="shrink-0 space-y-2 pt-1.5 border-t border-pink-200 dark:border-slate-800">
            {/* Single-Level Totaling Row Matching Selling View */}
            <div className="erp-totals-row px-3 py-1.5 rounded-lg bg-pink-50/90 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="erp-totals-item flex items-center gap-1.5">
                  <span className="erp-totals-label text-slate-600 dark:text-slate-300 font-semibold uppercase">{t('Items')}:</span>
                  <span className="erp-totals-value font-mono font-bold text-slate-900 dark:text-white ltr-keep">{addedItems.length}</span>
                </div>
                <div className="erp-totals-item flex items-center gap-1.5">
                  <span className="erp-totals-label text-slate-600 dark:text-slate-300 font-semibold uppercase">{t('Total Qty')}:</span>
                  <span className="erp-totals-value font-mono font-bold text-slate-900 dark:text-white ltr-keep">{totalReturnQty}</span>
                </div>
                <div className="erp-totals-item flex items-center gap-1.5">
                  <span className="erp-totals-label text-slate-600 dark:text-slate-300 font-semibold uppercase">{t('Cash Rec.')}:</span>
                  <span className="erp-totals-value font-mono font-bold text-emerald-700 dark:text-emerald-300 ltr-keep">QAR {parsedCashReceived.toFixed(2)}</span>
                </div>
                <div className="erp-totals-item flex items-center gap-1.5">
                  <span className="erp-totals-label text-slate-600 dark:text-slate-300 font-semibold uppercase">{t('Payable Adj.')}:</span>
                  <span className="erp-totals-value font-mono font-bold text-pink-700 dark:text-pink-300 ltr-keep">QAR {supplierPayableReductionPreview.toFixed(2)}</span>
                </div>
              </div>
              <div className="erp-totals-item ms-auto flex items-center gap-2 pl-3 border-s border-pink-200 dark:border-pink-800">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase whitespace-nowrap">{t('Total')}:</span>
                <span className="text-sm sm:text-base font-black font-mono text-pink-700 dark:text-pink-300 tabular-nums whitespace-nowrap ltr-keep">
                  QAR {totalReturnAmount.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
              <div className="md:col-span-2">
                <label className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                  {t('Status')}
                </label>
                <select
                  value={prStatus}
                  onChange={(e) => setPrStatus(e.target.value as PurchaseReturnStatus)}
                  className="w-full h-8 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 text-xs font-bold text-slate-900 dark:text-white"
                >
                  {PURCHASE_RETURN_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {t(st)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                  {t('Cash Received (QAR)')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={totalReturnAmount || undefined}
                  step="0.01"
                  disabled={!isPrStatusConfirmed}
                  value={isPrStatusConfirmed ? cashReceivedInput : '0'}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  className="w-full h-8 bg-white dark:bg-slate-950 border border-pink-300 dark:border-pink-700 rounded-lg px-2 font-mono font-bold text-xs text-slate-900 dark:text-white disabled:opacity-50"
                />
              </div>

              <div className="md:col-span-2 pb-1">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={adjustSupplierBalance}
                    onChange={(e) => setAdjustSupplierBalance(e.target.checked)}
                    className="accent-pink-600 rounded"
                  />
                  <span>{t('Adjust Supplier Balance')}</span>
                </label>
              </div>

              <div className="md:col-span-3">
                <label className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                  {t('Remarks / Reason')}
                </label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={t('Remarks / Return reason (optional)...')}
                  className="w-full h-8 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="md:col-span-3 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={handleClearForm}
                  className="h-8 px-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-bold text-xs border border-slate-300 dark:border-slate-700"
                >
                  {t('Clear')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (addedItems.length === 0) {
                      setErrorMsg('No items added to print.');
                      return;
                    }
                    const previewRet = {
                      id: 'preview-' + Date.now(),
                      branchId: activeBranchId,
                      returnNumber,
                      originalPurchaseNumber: referenceNote || 'PREVIEW',
                      returnDate,
                      type: derivedHeaderType,
                      supplierId: selectedSupplierId,
                      supplierName:
                        branchSuppliers.find((s) => s.id === selectedSupplierId)?.name || 'Supplier',
                      items: addedItems,
                      returnAmount: totalReturnAmount,
                      cashReceivedAmount: parsedCashReceived,
                      status: prStatus,
                      reason: remarks || 'Preview',
                      supplierBalanceAdjusted: adjustSupplierBalance,
                      processedBy: currentUser.name,
                      createdAt: new Date().toISOString(),
                    };
                    setPrintModalDoc({ type: 'purchase_return', invoice: previewRet });
                  }}
                  className="h-8 px-2.5 rounded-lg border-2 border-pink-600 text-pink-700 dark:text-pink-300 hover:bg-pink-50 dark:hover:bg-pink-950/40 font-bold text-xs transition flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" /> {t('Print')}
                </button>
                <button
                  type="button"
                  onClick={handleSavePurchaseReturn}
                  disabled={isReadOnly || addedItems.length === 0}
                  className="h-8 px-3.5 rounded-lg bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-extrabold text-xs shadow transition flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {t('Save Return')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {printModalDoc && (
        <InvoiceModal
          invoice={printModalDoc.invoice}
          type={printModalDoc.type}
          currentUser={currentUser}
          onClose={() => setPrintModalDoc(null)}
        />
      )}
    </div>
  );
};
