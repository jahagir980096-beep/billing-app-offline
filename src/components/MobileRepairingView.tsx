import React, { useEffect, useMemo, useState } from 'react';
import {
  Wrench,
  Plus,
  Search,
  Package,
  ShoppingCart,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Barcode as BarcodeIcon,
  Edit3,
  Trash2,
  Printer,
  Eye,
  X,
  ArrowLeft,
  History,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { isNoStockServiceCategory, resolveLineItemCategory } from '../utils/categoryIsolation';
import {
  AccessoryItem,
  EmployeeUser,
  LineItem,
  PaymentMethod,
  PurchaseInvoice,
  SalesInvoice,
} from '../types/erp';
import {
  isAdminRole,
  isReadOnlySupervisor,
} from '../services/security';
import { getQatarTodayYmd, getQatarYear } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { InvoiceModal } from './InvoiceModal';
import { SalesBillingView } from './SalesBillingView';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import {
  buildUnifiedStickerItem,
  QuickUnifiedBarcodeModal,
  UnifiedStickerItem,
} from './UnifiedBarcodeSticker';
import { NumericInput } from './NumericInput';
import { formatProductDisplayName } from '../utils/productSpecFormat';
import { MASKED_COST_TEXT, useCostVisibility } from '../contexts/CostVisibilityContext';

interface MobileRepairingViewProps {
  currentUser: EmployeeUser;
  onNavigateModule?: (moduleId: any) => void;
  onOpenAddRepairingStock?: () => void;
  onOpenEditRepairingStock?: (itemId: string) => void;
  onBack?: () => void;
}

const REPAIR_PART_CATEGORIES = [
  'LCD / Display',
  'Mic',
  'Charging Port / Flex',
  'Battery',
  'Speaker / Ringer',
  'Camera',
  'Back Glass / Housing',
  'IC / Motherboard',
  'Ear Speaker',
  'Touch / Glass',
  'No Stock Service',
  'Service / Repair Work',
  'Other Spare Part',
];

export const MobileRepairingView: React.FC<MobileRepairingViewProps> = ({
  currentUser,
  onNavigateModule,
  onOpenAddRepairingStock,
  onOpenEditRepairingStock,
  onBack,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const { isCostRevealed, showCost } = useCostVisibility();
  const canSeeCost = isCostRevealed;
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [activeTab, setActiveTab] = useState<'billing' | 'items' | 'purchases' | 'stock' | 'sales'>('billing');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'in_stock' | 'low' | 'out' | 'no_stock_work'>('all');
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(-1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Repairing Purchase Entry State
  const [isPurchaseFormOpen, setIsPurchaseFormOpen] = useState(false);
  const [purDate, setPurDate] = useState(getQatarTodayYmd());
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purSupplierBillNo, setPurSupplierBillNo] = useState('');
  const [purPaymentType, setPurPaymentType] = useState<'cash' | 'credit'>('credit');
  const [purPaymentMethod, setPurPaymentMethod] = useState<PaymentMethod>('cash');
  const [purNotes, setPurNotes] = useState('');
  const [purSelectedPartId, setPurSelectedPartId] = useState('');
  const [purAddQty, setPurAddQty] = useState<number>(1);
  const [purAddCost, setPurAddCost] = useState<number>(0);
  const [purAddSelling, setPurAddSelling] = useState<number>(0);
  const [purLines, setPurLines] = useState<LineItem[]>([]);
  const [purSaving, setPurSaving] = useState(false);

  // Modals
  const [inspectItemId, setInspectItemId] = useState<string | null>(null);
  const [inspectReadOnly, setInspectReadOnly] = useState<boolean>(true);
  const [barcodeStickerItem, setBarcodeStickerItem] = useState<UnifiedStickerItem | null>(null);
  const [previewPurchase, setPreviewPurchase] = useState<PurchaseInvoice | null>(null);
  const [previewSale, setPreviewSale] = useState<SalesInvoice | null>(null);

  // Archive Modal
  const [archiveTarget, setArchiveTarget] = useState<AccessoryItem | null>(null);
  const [archiveReason, setArchiveReason] = useState('');

  const isRepairingLineItem = (it: LineItem): boolean =>
    resolveLineItemCategory(it, undefined, erpStore.buildCategoryCatalogLookup()) === 'repairing';

  // Scoped Repairing Parts (query-level strict Mobile Repairing spare parts — zero Mobile or Watch items)
  const repairingParts = useMemo(() => {
    return erpStore.getRepairingPartsStrict();
  }, [erpStore.storeVersion, erpStore.accessories, erpStore.activeBranchId]);

  const suppliers = useMemo(() => {
    return erpStore
      .filterByBranch(erpStore.parties)
      .filter((p) => !p.isDeleted && (p.type === 'supplier' || p.type === 'both'));
  }, [erpStore.storeVersion, erpStore.parties, erpStore.activeBranchId]);

  // Strict Mobile Repairing Purchases ONLY (query-level isolation — never Mobile or Watch purchases)
  const repairingPurchases = useMemo(() => {
    return erpStore.getPurchasesByCategory('repairing');
  }, [erpStore.storeVersion, erpStore.purchases, erpStore.activeBranchId]);

  // Strict Mobile Repairing Sales ONLY (query-level isolation — never Mobile sales or Watch bills)
  const repairingSales = useMemo(() => {
    return erpStore.getSalesByCategory('repairing');
  }, [erpStore.storeVersion, erpStore.sales, erpStore.activeBranchId]);

  // Filtered parts list
  const filteredParts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return repairingParts.filter((a) => {
      if (categoryFilter !== 'all' && (a.category || 'Other Spare Part') !== categoryFilter) {
        return false;
      }
      if (activeTab === 'stock') {
        const isNoStockWork = isNoStockServiceCategory(a.category, a.noStockServiceWork);
        if (stockStatusFilter === 'no_stock_work' && !isNoStockWork) return false;
        if (stockStatusFilter === 'in_stock' && (isNoStockWork || a.stock <= 0)) return false;
        if (stockStatusFilter === 'low' && (isNoStockWork || !(a.stock > 0 && a.stock <= (a.minStockAlert || 3)))) return false;
        if (stockStatusFilter === 'out' && (isNoStockWork || a.stock > 0)) return false;
      }
      if (!q) return true;
      return (
        a.nameEn.toLowerCase().includes(q) ||
        (a.localName || '').toLowerCase().includes(q) ||
        (a.sku || '').toLowerCase().includes(q) ||
        (a.itemCode || '').toLowerCase().includes(q) ||
        (a.barcode || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q) ||
        (a.supplierName || '').toLowerCase().includes(q) ||
        (isNoStockServiceCategory(a.category, a.noStockServiceWork) && ('no stock service work'.includes(q) || 'no stock service'.includes(q)))
      );
    });
  }, [repairingParts, search, categoryFilter, activeTab, stockStatusFilter]);

  const countableRepairingParts = useMemo(
    () => repairingParts.filter((a) => !isNoStockServiceCategory(a.category, a.noStockServiceWork)),
    [repairingParts]
  );

  // Arrow Up / Down navigation + F2 Edit, F7 Barcode Print, F8 Print Invoice
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPurchaseFormOpen || inspectItemId || barcodeStickerItem || previewPurchase || previewSale) return;
      if (e.key === 'F7') {
        const target = filteredParts[selectedRowIdx] || filteredParts[0];
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          openBarcodeModal(target);
        }
        return;
      }
      if (e.key === 'F8') {
        if (activeTab === 'sales' && repairingSales[0]) {
          e.preventDefault();
          e.stopPropagation();
          setPreviewSale(repairingSales[0]);
        } else if (repairingPurchases[0]) {
          e.preventDefault();
          e.stopPropagation();
          setPreviewPurchase(repairingPurchases[0]);
        } else if (repairingSales[0]) {
          e.preventDefault();
          e.stopPropagation();
          setPreviewSale(repairingSales[0]);
        }
        return;
      }
      if (activeTab !== 'items' && activeTab !== 'stock') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedRowIdx((prev) => Math.min(filteredParts.length - 1, prev + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedRowIdx((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'F2' && !isReadOnly) {
        const target = filteredParts[selectedRowIdx];
        if (target) {
          e.preventDefault();
          if (onOpenEditRepairingStock) {
            onOpenEditRepairingStock(target.id);
          } else {
            setInspectReadOnly(false);
            setInspectItemId(target.id);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, filteredParts, repairingPurchases, repairingSales, selectedRowIdx, isReadOnly, onOpenEditRepairingStock, isPurchaseFormOpen, inspectItemId, barcodeStickerItem, previewPurchase, previewSale]);

  // Summary metrics (exclude No Stock Service Work items from physical low/out-of-stock counters)
  const noStockWorkCount = repairingParts.filter((a) => isNoStockServiceCategory(a.category, a.noStockServiceWork)).length;
  const totalPartsQty = countableRepairingParts.reduce((sum, a) => sum + Math.max(0, a.stock || 0), 0);
  const lowStockCount = countableRepairingParts.filter((a) => a.stock > 0 && a.stock <= (a.minStockAlert || 3)).length;
  const outOfStockCount = countableRepairingParts.filter((a) => a.stock <= 0).length;
  const todayYmd = getQatarTodayYmd();
  const todayRepairingSales = useMemo(() => {
    const live = erpStore.computeLiveCashSummary(todayYmd, undefined, activeBranchId);
    return live.serviceDailySales;
  }, [erpStore.storeVersion, todayYmd, activeBranchId, erpStore.sales]);

  const handleConfirmArchive = () => {
    if (!archiveTarget) return;
    if (!archiveReason.trim()) {
      setFeedback({ type: 'err', text: t('Audit reason is required to archive this part.') });
      return;
    }
    try {
      erpStore.softDeleteProduct('accessory', archiveTarget.id, archiveReason.trim(), currentUser.name, currentUser.role);
      setFeedback({ type: 'ok', text: `${archiveTarget.nameEn} ${t('archived.')}` });
      setArchiveTarget(null);
      setArchiveReason('');
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to archive item.') });
    }
  };

  // Repairing Purchase helpers
  const handleSelectPurchasePart = (partId: string) => {
    setPurSelectedPartId(partId);
    const acc = repairingParts.find((a) => a.id === partId);
    if (acc) {
      setPurAddCost(acc.purchasePrice || 0);
      setPurAddSelling(acc.sellingPrice || 0);
      setPurAddQty(1);
    }
  };

  const handleAddPurchaseLine = () => {
    setFeedback(null);
    const acc = repairingParts.find((a) => a.id === purSelectedPartId);
    if (!acc) {
      setFeedback({ type: 'err', text: t('Select a Mobile Repairing part first.') });
      return;
    }
    if (!purAddQty || purAddQty <= 0) {
      setFeedback({ type: 'err', text: t('Enter a valid Quantity.') });
      return;
    }
    if (!purAddCost || purAddCost <= 0) {
      setFeedback({ type: 'err', text: t('Enter a valid Purchase Cost.') });
      return;
    }
    const codes = erpStore.generatePriceCodeForCost(purAddCost);
    const lineTotal = Number((purAddQty * purAddCost).toFixed(2));
    const newLine: LineItem = {
      itemId: acc.id,
      itemType: 'service',
      productCode: acc.itemCode || acc.sku,
      nameEn: acc.nameEn,
      localName: acc.localName,
      category: acc.category || 'Spare Parts',
      barcode: acc.barcode,
      quantity: purAddQty,
      unitPrice: purAddCost,
      supplierCost: purAddCost,
      unitCost: purAddCost,
      newCost: purAddCost,
      sellingPrice: purAddSelling > 0 ? purAddSelling : acc.sellingPrice,
      purchaseCost: purAddCost,
      costCode: codes.priceCode,
      priceCode: codes.priceCode,
      numericCostCode: codes.numericCostCode,
      discount: 0,
      total: lineTotal,
    };
    setPurLines((prev) => [...prev, newLine]);
    setPurSelectedPartId('');
    setPurAddQty(1);
    setPurAddCost(0);
    setPurAddSelling(0);
  };

  const purTotalAmount = purLines.reduce((sum, l) => sum + l.total, 0);

  const handleSaveRepairingPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (isReadOnly || purSaving) return;
    const supplier = suppliers.find((s) => s.id === purSupplierId);
    if (!supplier) {
      setFeedback({ type: 'err', text: t('Please select a Supplier.') });
      return;
    }
    if (purLines.length === 0) {
      setFeedback({ type: 'err', text: t('Add at least one Mobile Repairing item to the purchase.') });
      return;
    }
    setPurSaving(true);
    try {
      const paidAmt = purPaymentType === 'credit' ? 0 : purTotalAmount;
      const balanceAmt = Number((purTotalAmount - paidAmt).toFixed(2));
      const invNum = `RPUR-${getQatarYear()}-${Date.now().toString().slice(-5)}`;
      const saved = await erpStore.postPurchaseInvoice(
        {
          branchId: activeBranchId,
          type: 'service',
          invoiceNumber: invNum,
          supplierBillNumber: purSupplierBillNo.trim() || invNum,
          purchaseDate: purDate,
          partyId: supplier.id,
          partyName: supplier.name,
          items: purLines,
          subtotal: purTotalAmount,
          discount: 0,
          additionalExpenses: 0,
          tax: 0,
          totalAmount: purTotalAmount,
          paidAmount: paidAmt,
          balance: balanceAmt,
          paymentType: purPaymentType,
          paymentMethod: purPaymentType === 'credit' ? 'credit' : purPaymentMethod,
          currency: erpStore.settings.currency,
          exchangeRate: 1,
          status: 'posted',
          notes: purNotes.trim() || 'Mobile Repairing Spare Parts Purchase',
          createdBy: currentUser.name,
          employeeName: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setFeedback({
        type: 'ok',
        text: `${t('Repairing Purchase posted & stock updated')}: ${saved.invoiceNumber}`,
      });
      setPurLines([]);
      setPurSupplierBillNo('');
      setPurNotes('');
      setPurPaymentType('credit');
      setIsPurchaseFormOpen(false);
      setPreviewPurchase(saved);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to post repairing purchase.') });
    } finally {
      setPurSaving(false);
    }
  };

  const openBarcodeModal = (item: AccessoryItem) => {
    const sticker = buildUnifiedStickerItem({
      id: item.id,
      branchId: item.branchId || activeBranchId,
      nameEn: item.nameEn,
      localName: item.localName,
      barcode: item.barcode || item.sku || item.id,
      itemCode: item.itemCode || item.sku,
      priceCode: item.priceCode || item.costCode,
      sellingPrice: item.sellingPrice,
      barcodePrintPrice: item.barcodePrintPrice,
      mrp: item.mrp,
      warrantyPeriod: item.warrantyPeriod,
      currency: erpStore.settings.currency,
    });
    setBarcodeStickerItem(sticker);
  };

  return (
    <div
      dir={dir}
      className={
        activeTab === 'billing'
          ? 'flex-1 min-h-0 h-full flex flex-col gap-2 overflow-hidden'
          : 'flex-1 min-h-0 overflow-y-auto space-y-4 pr-0.5'
      }
    >
      {activeTab !== 'billing' && (
        <>
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1 shrink-0"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <span className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-black text-slate-900 dark:text-white truncate">
                {t('Mobile Repairing')}
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300">
                {erpStore.getBranchName(activeBranchId)}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('Spare parts catalog (LCD, Mic, Charging Port, Battery, Flex), Repairing Purchases, Stock Tracking & Sales History')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && (
            <>
              {(onOpenAddRepairingStock || onNavigateModule) && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAddRepairingStock
                      ? onOpenAddRepairingStock()
                      : onNavigateModule?.('inventory')
                  }
                  className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  title={t('Repairing stock & No Stock Service Work items are managed inside Add Product -> Mobile Repairing')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('Add in Add Product')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('purchases');
                  setIsPurchaseFormOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                {t('New Repairing Purchase')}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('billing')}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
          >
            <Printer className="w-3.5 h-3.5" />
            {t('Repairing Billing (POS)')}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            {t('Repairing Items')}
          </span>
          <div className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5 ltr-keep">
            {repairingParts.length}
          </div>
          <span className="text-[10px] text-slate-500">
            {t('Active SKUs')} · {noStockWorkCount} {t('No Stock Service Work')}
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            {t('Total Units in Stock')}
          </span>
          <div className="text-lg font-black text-purple-600 dark:text-purple-400 font-mono mt-0.5 ltr-keep">
            {totalPartsQty}
          </div>
          <span className="text-[10px] text-slate-500">{t('Available in branch')}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            {t('Low / Out of Stock')}
          </span>
          <div className="text-lg font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5 ltr-keep">
            {lowStockCount} / {outOfStockCount}
          </div>
          <span className="text-[10px] text-slate-500">{t('Low stock / Zero qty')}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
            {t("Today's Repairing Sales")}
          </span>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5 ltr-keep">
            {erpStore.formatMoney(todayRepairingSales)}
          </div>
          <span className="text-[10px] text-slate-500">{todayYmd}</span>
        </div>
      </div>
        </>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-wrap items-center gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('billing')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
              activeTab === 'billing'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Printer className="w-3.5 h-3.5" />
            {t('Repairing Billing (POS)')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('items')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
              activeTab === 'items'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            {t('Repairing Items')} ({repairingParts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
              activeTab === 'purchases'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {t('Repairing Purchases')} ({repairingPurchases.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('stock')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
              activeTab === 'stock'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {t('Stock Tracking')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sales')}
            className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
              activeTab === 'sales'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {t('Repairing Sales')} ({repairingSales.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(activeTab === 'items' || activeTab === 'stock') && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="all">{t('All Part Types')}</option>
              {REPAIR_PART_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search LCD, Mic, Charging Port, Barcode...')}
              className="bg-transparent text-xs text-slate-900 dark:text-white outline-none w-full"
            />
          </div>
        </div>
      </div>

      {/* TAB 1 & TAB 3: REPAIRING ITEMS / STOCK TRACKING (Compact 10-15 Row Scrollable Table) */}
      {(activeTab === 'items' || activeTab === 'stock') && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          {activeTab === 'stock' && (
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `${t('All')} (${repairingParts.length})` },
                  { id: 'in_stock', label: `${t('In Stock')} (${countableRepairingParts.filter((a) => a.stock > 0).length})` },
                  { id: 'low', label: `${t('Low Stock')} (${lowStockCount})` },
                  { id: 'out', label: `${t('Out of Stock')} (${outOfStockCount})` },
                  { id: 'no_stock_work', label: `${t('No Stock Service Work')} (${noStockWorkCount})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStockStatusFilter(chip.id)}
                  className={`px-2.5 py-1 rounded-md font-semibold transition ${
                    stockStatusFilter === chip.id
                      ? 'bg-purple-600 text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          <div className="overflow-auto max-h-[460px]">
            <table className={`w-full text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-[10px] uppercase font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2">#</th>
                  <th className="px-2.5 py-2">{t('Code / Barcode')}</th>
                  <th className="px-2.5 py-2">{t('Part Name')}</th>
                  <th className="px-2.5 py-2">{t('Part Type')}</th>
                  <th className="px-2.5 py-2 text-center whitespace-nowrap">{t('No Stock Service Work')}</th>
                  <th className="px-2.5 py-2">{t('Supplier')}</th>
                  <th className="px-2.5 py-2 text-center">{t('Stock')}</th>
                  <th className="px-2.5 py-2 text-end">{t('Cost')}</th>
                  <th className="px-2.5 py-2 text-center">{t('Price Code')}</th>
                  <th className="px-2.5 py-2 text-end">{t('Selling')}</th>
                  <th className="px-2.5 py-2 text-center">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredParts.map((item, idx) => {
                  const isNoStockWork = Boolean(item.noStockServiceWork);
                  const isLow = !isNoStockWork && item.stock > 0 && item.stock <= (item.minStockAlert || 3);
                  const isOut = !isNoStockWork && item.stock <= 0;
                  const isSelected = idx === selectedRowIdx;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedRowIdx(idx)}
                      onDoubleClick={() => {
                        setSelectedRowIdx(idx);
                        setInspectReadOnly(true);
                        setInspectItemId(item.id);
                      }}
                      title={t('Double-click row for Read-Only Stock & Purchase Details')}
                      className={`cursor-pointer transition ${
                        isSelected
                          ? 'bg-purple-50 dark:bg-purple-950/40'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-2.5 py-1.5 text-slate-400 font-mono">{idx + 1}</td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-700 dark:text-slate-300" dir="ltr">
                        <div className="font-semibold text-slate-900 dark:text-white">{item.itemCode || item.sku}</div>
                        <div className="text-[10px] text-slate-500">{item.barcode}</div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatProductDisplayName(item.nameEn, item.ram, item.storage)}
                        </div>
                        {item.localName && (
                          <div className="text-[10px] text-slate-500">{item.localName}</div>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                        <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 text-[10px]">
                          {item.category || 'Spare Part'}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                        {isNoStockWork ? (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-semibold">
                            {t('No Stock Service Work')}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-slate-600 dark:text-slate-400 truncate max-w-[120px]">
                        {item.supplierName || '-'}
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono">
                        {isNoStockWork ? (
                          <span
                            className="px-2 py-0.5 rounded font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px]"
                            title={t('Always selectable without physical stock quantity')}
                          >
                            {t('No Stock')}
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded font-semibold ${
                              isOut
                                ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                                : isLow
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {item.stock}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono text-slate-700 dark:text-slate-300 ltr-keep">
                        {canSeeCost ? (
                          (item.purchasePrice || 0).toFixed(2)
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              showCost();
                            }}
                            title={t('Purchase cost hidden — click or press F11 to show')}
                            className="text-amber-600 dark:text-amber-400 hover:underline font-semibold"
                          >
                            {MASKED_COST_TEXT}
                          </button>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-mono text-slate-600 dark:text-slate-300">
                        {item.priceCode || item.costCode || (item.purchasePrice > 0 ? erpStore.generatePriceCodeForCost(item.purchasePrice).priceCode : '-')}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono font-semibold text-emerald-700 dark:text-emerald-400 ltr-keep">
                        {(item.sellingPrice || 0).toFixed(2)}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectReadOnly(true);
                              setInspectItemId(item.id);
                            }}
                            title={t('View Stock & Movements')}
                            className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openBarcodeModal(item);
                            }}
                            title={t('Print Barcode Sticker')}
                            className="p-1 rounded bg-cyan-50 dark:bg-cyan-950/60 hover:bg-cyan-100 text-cyan-700 dark:text-cyan-300"
                          >
                            <BarcodeIcon className="w-3.5 h-3.5" />
                          </button>
                          {!isReadOnly && (onOpenEditRepairingStock || onNavigateModule) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onOpenEditRepairingStock) {
                                  onOpenEditRepairingStock(item.id);
                                } else {
                                  onNavigateModule?.('inventory');
                                }
                              }}
                              title={t('Edit in Add Product')}
                              className="p-1 rounded bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-amber-700 dark:text-amber-300"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {!isReadOnly && isAdminRole(currentUser.role) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setArchiveTarget(item);
                                setArchiveReason('');
                              }}
                              title={t('Archive Part')}
                              className="p-1 rounded bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 text-rose-600 dark:text-rose-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredParts.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-slate-500">
                      {t('No Mobile Repairing items found. Add repairing stock or No Stock Service Work items from Add Product -> Mobile Repairing.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: REPAIRING PURCHASES */}
      {activeTab === 'purchases' && (
        <div className="space-y-4">
          {isPurchaseFormOpen && !isReadOnly && (
            <form
              onSubmit={handleSaveRepairingPurchase}
              className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-cyan-400 dark:border-cyan-600/60 shadow-sm space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <h3 className="font-black text-slate-900 dark:text-white text-sm flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4 text-cyan-600" />
                  {t('Record Mobile Repairing Parts Purchase')}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsPurchaseFormOpen(false)}
                  className="text-slate-400 hover:text-slate-800 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">{t('Supplier *')}</label>
                  <select
                    value={purSupplierId}
                    onChange={(e) => setPurSupplierId(e.target.value)}
                    required
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">-- {t('Select Supplier')} --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">{t('Supplier Bill #')}</label>
                  <input
                    type="text"
                    value={purSupplierBillNo}
                    onChange={(e) => setPurSupplierBillNo(e.target.value)}
                    placeholder="BILL-..."
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">{t('Purchase Date *')}</label>
                  <input
                    type="date"
                    value={purDate}
                    onChange={(e) => setPurDate(e.target.value)}
                    required
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">{t('Payment Type')}</label>
                  <select
                    value={purPaymentType}
                    onChange={(e) => setPurPaymentType(e.target.value as 'cash' | 'credit')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="cash">{t('Cash / Paid Now')}</option>
                    <option value="credit">{t('Credit (Supplier Payable)')}</option>
                  </select>
                </div>
                {purPaymentType === 'cash' && (
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 font-semibold mb-1">{t('Payment Method')}</label>
                    <select
                      value={purPaymentMethod}
                      onChange={(e) => setPurPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="cash">{t('Cash')}</option>
                      <option value="bank_transfer">{t('Bank Transfer')}</option>
                      <option value="card">{t('Card')}</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Add Repairing Part Line */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('Select Repairing Spare Part')}
                  </label>
                  <select
                    value={purSelectedPartId}
                    onChange={(e) => handleSelectPurchasePart(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">-- {t('Choose LCD, Mic, Battery, Port...')} --</option>
                    {countableRepairingParts.map((a) => {
                      const pCode =
                        a.priceCode ||
                        a.costCode ||
                        (a.purchasePrice > 0 ? erpStore.generatePriceCodeForCost(a.purchasePrice).priceCode : '-');
                      return (
                        <option key={a.id} value={a.id}>
                          {a.nameEn} ({a.category}) — {t('Stock')}: {a.stock} | {t('Cost')}:{' '}
                          {canSeeCost ? `QR ${(a.purchasePrice || 0).toFixed(2)}` : MASKED_COST_TEXT} ({pCode}) |{' '}
                          {t('Sell')}: QR {(a.sellingPrice || 0).toFixed(2)}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('Qty *')}
                  </label>
                  <NumericInput
                    value={purAddQty}
                    mode="integer"
                    onChangeValue={(v) => setPurAddQty(Math.max(1, Math.round(v)))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('Unit Cost *')}
                  </label>
                  {canSeeCost ? (
                    <NumericInput
                      value={purAddCost}
                      onChangeValue={setPurAddCost}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 font-mono text-slate-900 dark:text-white"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => showCost()}
                      title={t('Purchase cost hidden — click or press F11 to show')}
                      className="w-full bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-lg px-2.5 py-2 font-mono text-amber-700 dark:text-amber-300 text-start font-bold"
                    >
                      {MASKED_COST_TEXT}
                    </button>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {t('Selling Price')}
                  </label>
                  <NumericInput
                    value={purAddSelling}
                    onChangeValue={setPurAddSelling}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={handleAddPurchaseLine}
                    className="w-10 h-10 rounded-full bg-black hover:bg-slate-800 text-white font-black flex items-center justify-center shadow-md transition"
                    title={t('Add Item')}
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {purLines.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-100 dark:bg-slate-950 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2 text-start">{t('Item')}</th>
                        <th className="px-2.5 py-2 text-center">{t('Qty')}</th>
                        <th className="px-2.5 py-2 text-end">{t('Unit Cost')}</th>
                        <th className="px-2.5 py-2 text-center">{t('Price Code')}</th>
                        <th className="px-2.5 py-2 text-end">{t('Total')}</th>
                        <th className="px-2.5 py-2 text-center">{t('Remove')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {purLines.map((line, i) => (
                        <tr key={i}>
                          <td className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white">{line.nameEn}</td>
                          <td className="px-2.5 py-1.5 text-center font-mono">{line.quantity}</td>
                          <td className="px-2.5 py-1.5 text-end font-mono ltr-keep">
                            {canSeeCost ? line.unitPrice.toFixed(2) : MASKED_COST_TEXT}
                          </td>
                          <td className="px-2.5 py-1.5 text-center font-mono text-purple-700 dark:text-purple-300">{line.priceCode}</td>
                          <td className="px-2.5 py-1.5 text-end font-mono font-bold ltr-keep">
                            {canSeeCost ? line.total.toFixed(2) : MASKED_COST_TEXT}
                          </td>
                          <td className="px-2.5 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setPurLines((prev) => prev.filter((_, idx) => idx !== i))}
                              className="text-rose-600 hover:text-rose-500 font-bold"
                            >
                              <X className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={purNotes}
                    onChange={(e) => setPurNotes(e.target.value)}
                    placeholder={t('Optional notes...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-sm font-mono font-black text-slate-900 dark:text-white ltr-keep">
                    {t('Total')}: {canSeeCost ? erpStore.formatMoney(purTotalAmount) : MASKED_COST_TEXT}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPurchaseFormOpen(false)}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                  >
                    {t('Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={purSaving || purLines.length === 0}
                    className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-black"
                  >
                    {purSaving ? t('Posting...') : t('Post Purchase & Update Stock')}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-black uppercase text-slate-700 dark:text-slate-200">
                {t('Mobile Repairing Purchase History')}
              </h3>
              {!isReadOnly && !isPurchaseFormOpen && (
                <button
                  type="button"
                  onClick={() => setIsPurchaseFormOpen(true)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('Add Purchase')}
                </button>
              )}
            </div>
            <div className="overflow-auto max-h-[420px]">
              <table className={`w-full text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-950 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">{t('Purchase #')}</th>
                    <th className="px-3 py-2">{t('Date')}</th>
                    <th className="px-3 py-2">{t('Supplier')}</th>
                    <th className="px-3 py-2">{t('Parts Purchased')}</th>
                    <th className="px-3 py-2 text-end">{t('Total')}</th>
                    <th className="px-3 py-2 text-center">{t('Status')}</th>
                    <th className="px-3 py-2 text-center">{t('Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {repairingPurchases
                    .filter((p) => {
                      const q = search.trim().toLowerCase();
                      const repItems = p.items.filter(
                        (it) => it.itemType === 'service' || it.itemType === 'accessory'
                      );
                      if (!q) return true;
                      return (
                        p.invoiceNumber.toLowerCase().includes(q) ||
                        p.partyName.toLowerCase().includes(q) ||
                        repItems.some((it) => it.nameEn.toLowerCase().includes(q))
                      );
                    })
                    .map((pur) => {
                      const repItems = pur.items.filter(
                        (it) => it.itemType === 'service' || it.itemType === 'accessory'
                      );
                      const hasOnlyRepairing = repItems.length === pur.items.length;
                      const repairingPurTotal = hasOnlyRepairing
                        ? pur.totalAmount
                        : repItems.reduce((sum, it) => sum + (it.total || 0), 0);
                      return (
                      <tr key={pur.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-mono font-semibold text-cyan-700 dark:text-cyan-300 ltr-keep">
                          {pur.invoiceNumber}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400 ltr-keep">
                          {pur.purchaseDate}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{pur.partyName}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-300 max-w-[260px] truncate">
                          {repItems.map((it) => `${it.nameEn} ×${it.quantity}`).join(', ') || t('Repairing Parts')}
                        </td>
                        <td className="px-3 py-2 text-end font-mono font-bold text-slate-900 dark:text-white ltr-keep">
                          {canSeeCost ? erpStore.formatMoney(repairingPurTotal, pur.currency) : MASKED_COST_TEXT}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            {t(pur.status)}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => setPreviewPurchase(pur)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-bold inline-flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3" /> {t('Print')}
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                  {repairingPurchases.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        {t('No Mobile Repairing purchases recorded yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 0: DEDICATED MOBILE REPAIRING POS BILLING (STRICTLY REPAIRING ITEMS & REPAIRING BILLS ONLY) */}
      {activeTab === 'billing' && (
        <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <SalesBillingView
            key="sales-repairing-pos"
            currentUser={currentUser}
            initialDepartment="service"
            categoryScope="service"
            onNavigateModule={onNavigateModule}
            hideInlineBack
          />
        </div>
      )}

      {/* TAB 4: REPAIRING SALES HISTORY */}
      {activeTab === 'sales' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-black uppercase text-slate-800 dark:text-slate-100">
                {t('Mobile Repairing Sales History')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('Only Mobile Repairing bills (old & new) — strictly isolated from Mobile, Watch & Accessories bills.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('billing')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              {t('New Repairing Bill (POS)')}
            </button>
          </div>
          <div className="overflow-auto max-h-[450px]">
            <table className={`w-full text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-950 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2">{t('Invoice #')}</th>
                  <th className="px-3 py-2">{t('Date')}</th>
                  <th className="px-3 py-2">{t('Customer')}</th>
                  <th className="px-3 py-2">{t('Repairing Items')}</th>
                  <th className="px-3 py-2 text-end">{t('Repairing Total')}</th>
                  <th className="px-3 py-2 text-center">{t('Status')}</th>
                  <th className="px-3 py-2 text-center">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {repairingSales
                  .filter((inv) => {
                    const q = search.trim().toLowerCase();
                    const repItems = inv.items.filter((it) => isRepairingLineItem(it));
                    if (!q) return true;
                    return (
                      inv.invoiceNumber.toLowerCase().includes(q) ||
                      inv.customerName.toLowerCase().includes(q) ||
                      (inv.customerPhone || '').toLowerCase().includes(q) ||
                      repItems.some((it) => it.nameEn.toLowerCase().includes(q))
                    );
                  })
                  .map((inv) => {
                    const repItems = inv.items.filter((it) => isRepairingLineItem(it));
                    const isPureRepairing = repItems.length === inv.items.length;
                    const repairingOnlyTotal = isPureRepairing
                      ? inv.grandTotal
                      : repItems.reduce((sum, it) => sum + (it.total || 0), 0);
                    return (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-white ltr-keep">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400 ltr-keep">
                        {inv.saleDate}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900 dark:text-white">{inv.customerName}</div>
                        {inv.customerPhone && (
                          <div className="text-[10px] text-slate-500 font-mono ltr-keep">{inv.customerPhone}</div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300 max-w-[260px] truncate">
                        {repItems.map((it) => `${it.nameEn} ×${it.quantity}`).join(', ') || t('Mobile Repairing')}
                      </td>
                      <td className="px-3 py-2 text-end font-mono font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">
                        {erpStore.formatMoney(repairingOnlyTotal, inv.currency)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            inv.status === 'posted'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {t(inv.status)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setPreviewSale(inv)}
                          className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" /> {t('Print')}
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                {repairingSales.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      {t('No Mobile Repairing sales invoices yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Repairing Stock is managed inside Add Product -> Mobile Repairing */}

      {/* Archive Confirmation Modal */}
      {archiveTarget && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-5 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                {t('Archive Repairing Part')}
              </h3>
              <button type="button" onClick={() => setArchiveTarget(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Archive')} <strong className="text-slate-900 dark:text-white">{archiveTarget.nameEn}</strong>?
            </p>
            <input
              type="text"
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder={t('Enter audit reason...')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
              >
                {t('Confirm Archive')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Details Modal */}
      {inspectItemId && (
        <ProductStockDetailsModal
          itemId={inspectItemId}
          module="accessory"
          currentUser={currentUser}
          branchFilter={activeBranchId}
          initialTab={inspectReadOnly ? 'purchases' : !isReadOnly ? 'edit' : 'overview'}
          readOnly={inspectReadOnly}
          onClose={() => setInspectItemId(null)}
          onPrintBarcode={(payload) => {
            setInspectItemId(null);
            setBarcodeStickerItem(
              buildUnifiedStickerItem({
                id: inspectItemId,
                branchId: payload.branchId || activeBranchId,
                nameEn: payload.nameEn,
                localName: payload.localName,
                barcode: payload.barcode,
                itemCode: payload.itemCode,
                sellingPrice: payload.price,
                barcodePrintPrice: payload.barcodePrintPrice,
                priceCode: payload.priceCode,
                warrantyPeriod: payload.warrantyPeriod,
                currency: erpStore.settings.currency,
              })
            );
          }}
        />
      )}

      {/* Zebra Barcode Sticker Modal */}
      {barcodeStickerItem && (
        <QuickUnifiedBarcodeModal
          item={barcodeStickerItem}
          onClose={() => setBarcodeStickerItem(null)}
          currentUser={currentUser}
        />
      )}

      {/* Purchase Print Preview Modal */}
      {previewPurchase && (
        <InvoiceModal
          isOpen={!!previewPurchase}
          onClose={() => setPreviewPurchase(null)}
          invoice={previewPurchase}
          type="purchase"
        />
      )}

      {/* Sale Print Preview Modal */}
      {previewSale && (
        <InvoiceModal
          isOpen={!!previewSale}
          onClose={() => setPreviewSale(null)}
          invoice={previewSale}
          type="sale"
        />
      )}
    </div>
  );
};
