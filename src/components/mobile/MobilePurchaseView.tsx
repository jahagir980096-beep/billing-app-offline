import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  Calendar,
  CheckCircle2,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import {
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
} from '../../services/mobileWebStockService';
import { EmployeeUser, LineItem, PaymentMethod, PurchaseInvoice, TransactionType } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { isReadOnlySupervisor } from '../../services/security';
import { addMoney, roundMoney, subMoney } from '../../utils/moneyMath';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { InvoiceModal } from '../InvoiceModal';
import { NumericInput } from '../NumericInput';

export interface MobilePurchaseViewProps {
  currentUser: EmployeeUser;
}

interface PurchaseCatalogItem {
  id: string;
  itemType: 'mobile' | 'watch' | 'accessory';
  nameEn: string;
  brand: string;
  barcode: string;
  sku: string;
  extraCodes: string[];
  stock: number;
  purchasePrice: number;
  sellingPrice: number;
  distributorName: string;
}

interface PurchaseLineDraft {
  itemId: string;
  itemType: 'mobile' | 'watch' | 'accessory';
  nameEn: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  sellingPrice: number;
  distributorName: string;
}

export const MobilePurchaseView: React.FC<MobilePurchaseViewProps> = ({ currentUser }) => {
  const { t } = useLanguage();
  const todayStr = useShopTodayYmd();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [subTab, setSubTab] = useState<'new' | 'history'>('new');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'mobile' | 'watch' | 'accessory'>('all');
  const [supplierId, setSupplierId] = useState<string>('');
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() => `PUR-${Date.now().toString().slice(-6)}`);
  const [purchaseDate, setPurchaseDate] = useState<string>(todayStr);
  const [productQuery, setProductQuery] = useState<string>('');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [discountInput, setDiscountInput] = useState<string>('');
  const [taxInput, setTaxInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('credit');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseInvoice | null>(null);
  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const suppliers = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.parties, activeBranchId)
        .filter((p) => !p.isDeleted && (p.type === 'supplier' || p.type === 'both')),
    [activeBranchId, storeTick]
  );

  // Unified branch purchase catalog: Mobiles (deduplicated variants) + Watches + Accessories
  const purchaseCatalog = useMemo<PurchaseCatalogItem[]>(() => {
    const items: PurchaseCatalogItem[] = [];

    const mobileVariants = groupMobileUnitsByVariant(getMobileUnitsForBranch(activeBranchId));
    mobileVariants.forEach((v) => {
      const primary = v.units[0];
      if (!primary) return;
      const extraCodes = Array.from(
        new Set(
          v.units.flatMap((u) => [
            u.barcode,
            u.sku,
            u.imei1,
            u.imei2,
            u.serialNumber,
            ...(u.raw.historicalBarcodes || []),
          ])
        )
      ).filter(Boolean) as string[];
      items.push({
        id: primary.id,
        itemType: 'mobile',
        nameEn: v.productName,
        brand: v.brand || '',
        barcode: v.primaryBarcode || primary.imei1 || primary.id,
        sku: primary.sku || '',
        extraCodes,
        stock: v.availableStock,
        purchasePrice: Number(v.purchasePrice || 0),
        sellingPrice: Number(v.sellingPrice || 0),
        distributorName: v.supplierName || '',
      });
    });

    erpStore
      .filterByBranch(erpStore.watches, activeBranchId)
      .filter((w) => !w.isDeleted)
      .forEach((w) => {
        items.push({
          id: w.id,
          itemType: 'watch',
          nameEn: `${w.brand || ''} ${w.model || ''}`.trim() || w.nameEn || 'Watch',
          brand: w.brand || '',
          barcode: w.barcode || w.serialNumber || w.id,
          sku: w.itemCode || '',
          extraCodes: [w.barcode, w.itemCode, w.serialNumber, ...(w.historicalBarcodes || [])].filter(Boolean) as string[],
          stock: Math.max(0, Number(w.stock || 0)),
          purchasePrice: Number(w.purchasePrice || 0),
          sellingPrice: Number(w.sellingPrice || 0),
          distributorName: w.distributorName || '',
        });
      });

    erpStore
      .filterByBranch(erpStore.accessories, activeBranchId)
      .filter((a) => !a.isDeleted)
      .forEach((a) => {
        items.push({
          id: a.id,
          itemType: 'accessory',
          nameEn: a.nameEn || 'Accessory',
          brand: a.brand || '',
          barcode: a.barcode || a.sku || a.id,
          sku: a.sku || a.itemCode || '',
          extraCodes: [a.barcode, a.sku, a.itemCode, ...(a.historicalBarcodes || [])].filter(Boolean) as string[],
          stock: Math.max(0, Number(a.stock || 0)),
          purchasePrice: Number(a.purchasePrice || 0),
          sellingPrice: Number(a.sellingPrice || 0),
          distributorName: a.distributorName || '',
        });
      });

    return items;
  }, [activeBranchId, storeTick]);

  const matchingProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const scoped =
      catalogFilter === 'all'
        ? purchaseCatalog
        : purchaseCatalog.filter((item) => item.itemType === catalogFilter);
    if (!q) return scoped.slice(0, 20);
    return scoped
      .filter(
        (item) =>
          item.nameEn.toLowerCase().includes(q) ||
          item.brand.toLowerCase().includes(q) ||
          item.barcode.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          item.extraCodes.some((c) => c.toLowerCase().includes(q))
      )
      .slice(0, 25);
  }, [purchaseCatalog, catalogFilter, productQuery]);

  const recentPurchases = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.purchases, activeBranchId)
        .filter((p) => !p.isDeleted)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .slice(0, 40),
    [activeBranchId, successMsg, storeTick]
  );

  const addProductLine = (item: PurchaseCatalogItem) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.itemId === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          itemId: item.id,
          itemType: item.itemType,
          nameEn: item.nameEn,
          barcode: item.barcode || item.sku || item.id,
          quantity: 1,
          unitPrice: Math.max(0, Number(item.purchasePrice || 0)),
          sellingPrice: Number(item.sellingPrice || 0),
          distributorName: item.distributorName || '',
        },
      ];
    });
    setProductQuery('');
  };

  const submitPurchaseBarcodeSearch = (rawOverride?: string): boolean => {
    const trimmed = (rawOverride ?? productQuery).trim();
    if (!trimmed) return false;
    setErrorMsg(null);
    const low = trimmed.toLowerCase();
    const exactItem = purchaseCatalog.find(
      (item) =>
        item.barcode.trim().toLowerCase() === low ||
        item.sku.trim().toLowerCase() === low ||
        item.extraCodes.some((c) => c.trim().toLowerCase() === low)
    );
    if (exactItem) {
      addProductLine(exactItem);
      return true;
    }
    const resolved = erpStore.resolveBarcodeScan(trimmed, activeBranchId, 'all', { includeZeroStock: true });
    if (resolved?.product) {
      const matchedItem = purchaseCatalog.find((item) => item.id === resolved.product.id);
      if (matchedItem) {
        addProductLine(matchedItem);
        return true;
      }
    }
    if (matchingProducts.length > 0) {
      addProductLine(matchingProducts[0]);
      return true;
    }
    setErrorMsg(`${t('Barcode / Product not found')}: "${trimmed}"`);
    return false;
  };

  const handlePurchaseQueryChange = (val: string) => {
    setProductQuery(val);
    if (errorMsg) setErrorMsg(null);
    const trimmed = val.trim();
    if (trimmed.length >= 8) {
      const low = trimmed.toLowerCase();
      const exactMatches = purchaseCatalog.filter(
        (item) =>
          item.barcode.trim().toLowerCase() === low ||
          item.sku.trim().toLowerCase() === low ||
          item.extraCodes.some((c) => c.trim().toLowerCase() === low)
      );
      if (exactMatches.length === 1) {
        addProductLine(exactMatches[0]);
      }
    }
  };

  const updateLine = (itemId: string, patch: Partial<PurchaseLineDraft>) => {
    setLines((prev) =>
      prev
        .map((l) => (l.itemId === itemId ? { ...l, ...patch } : l))
        .filter((l) => l.quantity > 0)
    );
  };

  const subtotal = useMemo(
    () => roundMoney(lines.reduce((sum, l) => addMoney(sum, roundMoney(l.quantity * l.unitPrice)), 0)),
    [lines]
  );
  const discountVal = Math.max(0, roundMoney(Number(discountInput || 0)));
  const taxVal = Math.max(0, roundMoney(Number(taxInput || 0)));
  const grandTotal = Math.max(0, roundMoney(subMoney(subtotal, discountVal) + taxVal));
  const paidVal =
    paymentMethod === 'credit'
      ? Math.max(0, Math.min(grandTotal, roundMoney(Number(paidAmountInput || 0))))
      : grandTotal;
  const supplierDue = Math.max(0, subMoney(grandTotal, paidVal));

  const handleSavePurchase = async () => {
    if (isReadOnly || saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const chosenSupplier = suppliers.find((s) => s.id === supplierId);
    if (!chosenSupplier) {
      setErrorMsg(t('Please select a Supplier first.'));
      return;
    }
    if (lines.length === 0) {
      setErrorMsg(t('Please add at least one product to the purchase invoice.'));
      return;
    }
    setSaving(true);
    try {
      const invoiceItems: LineItem[] = lines.map((l) => ({
        itemId: l.itemId,
        nameEn: l.nameEn,
        barcode: l.barcode,
        distributorName: l.distributorName?.trim() || undefined,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        supplierCost: l.unitPrice,
        sellingPrice: l.sellingPrice,
        discount: 0,
        total: roundMoney(l.quantity * l.unitPrice),
      }));

      const primaryPurchaseType: TransactionType = lines[0]?.itemType || 'accessory';
      const saved = await erpStore.postPurchaseInvoice(
        {
          invoiceNumber: invoiceNumber.trim() || `PUR-${Date.now().toString().slice(-6)}`,
          branchId: activeBranchId,
          purchaseDate,
          type: primaryPurchaseType,
          partyId: chosenSupplier.id,
          partyName: chosenSupplier.name,
          partyPhone: chosenSupplier.phone,
          items: invoiceItems,
          subtotal,
          discount: discountVal,
          tax: taxVal,
          totalAmount: grandTotal,
          paymentMethod,
          paidAmount: paidVal,
          balance: supplierDue,
          status: 'posted',
          employeeName: currentUser.name,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      setLines([]);
      setDiscountInput('');
      setTaxInput('');
      setPaidAmountInput('');
      setInvoiceNumber(`PUR-${Date.now().toString().slice(-6)}`);
      setSuccessMsg(`${t('Purchase Saved & Stock Updated')}: ${saved.invoiceNumber}`);
      setViewingPurchase(saved);
    } catch (err: any) {
      setErrorMsg(err?.message || t('Unable to save purchase invoice.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-purchase="true">
      {/* Segmented Switch: New Purchase vs Purchase History */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setSubTab('new')}
          className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 erp-m-tap ${
            subTab === 'new'
              ? 'bg-[#7D1747] text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          {t('New Purchase')}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 erp-m-tap ${
            subTab === 'history'
              ? 'bg-[#7D1747] text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          {t('Purchases')} ({recentPurchases.length})
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs font-semibold flex justify-between items-center gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-200 text-xs font-semibold flex justify-between items-center gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {subTab === 'new' ? (
        <div className="space-y-3">
          {/* Supplier, Invoice #, Date */}
          <div className="erp-m-card p-3.5 space-y-2.5">
            <div>
              <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                {t('Supplier')} *
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="erp-m-input"
              >
                <option value="">{t('Select Supplier...')}</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.phone ? `(${s.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {t('Invoice Number')}
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="erp-m-input font-mono ltr-keep text-xs px-2.5"
                />
              </div>
              <div className="min-w-0">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                  <Calendar className="w-3 h-3" /> {t('Purchase Date')}
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="erp-m-input font-mono ltr-keep text-xs px-2 max-w-full"
                />
              </div>
            </div>
          </div>

          {/* Product Search & Barcode Scan */}
          <div className="erp-m-card p-3.5 space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitPurchaseBarcodeSearch();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  enterKeyHint="go"
                  value={productQuery}
                  onChange={(e) => handlePurchaseQueryChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.keyCode === 13) {
                      if (!productQuery.trim()) return;
                      e.preventDefault();
                      submitPurchaseBarcodeSearch();
                    }
                  }}
                  placeholder={t('Search mobile / watch / accessory or barcode...')}
                  className="erp-m-input pl-10 pr-3"
                />
              </div>
              {productQuery.trim().length > 0 && (
                <button
                  type="submit"
                  aria-label={t('Add Barcode')}
                  className="shrink-0 h-11 px-3 rounded-2xl bg-emerald-600 text-white flex items-center justify-center gap-1 shadow-sm font-extrabold text-xs erp-m-tap"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('Add')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                aria-label={t('Scan Barcode')}
                className="shrink-0 w-11 h-11 rounded-2xl bg-sky-600 text-white flex items-center justify-center shadow-sm erp-m-tap"
              >
                <Barcode className="w-5 h-5" />
              </button>
            </form>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar">
              {(
                [
                  { id: 'all', label: `${t('All')} (${purchaseCatalog.length})` },
                  { id: 'mobile', label: t('Mobiles') },
                  { id: 'watch', label: t('Watches') },
                  { id: 'accessory', label: t('Accessories') },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setCatalogFilter(pill.id)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold erp-m-tap ${
                    catalogFilter === pill.id
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5">
              {matchingProducts.map((item) => (
                <button
                  key={`${item.itemType}-${item.id}`}
                  type="button"
                  onClick={() => addProductLine(item)}
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center justify-between gap-2 text-left erp-m-tap"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                        {item.itemType}
                      </span>
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {item.nameEn}
                      </div>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 ltr-keep mt-0.5">
                      {item.barcode || item.sku} · {t('Stock')}: {item.stock}
                    </div>
                    <div className="text-[10.5px] font-mono ltr-keep flex items-center gap-2 mt-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold">
                        {t('Cost')}: {currency} {Number(item.purchasePrice || 0).toFixed(2)}
                      </span>
                      <span className="text-[#7D1747] dark:text-[#E9B7C8] font-black">
                        {t('Sell')}: {currency} {Number(item.sellingPrice || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-bold">
                    + {t('Add')}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Added Purchase Lines */}
          {lines.length > 0 && (
            <div className="erp-m-card p-3.5 space-y-2.5">
              <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <ShoppingCart className="w-4 h-4 text-sky-600" />
                {t('Purchase Items')} ({lines.length})
              </h4>
              {lines.map((line) => (
                <div
                  key={line.itemId}
                  className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {line.nameEn}
                    </div>
                    <button
                      type="button"
                      onClick={() => updateLine(line.itemId, { quantity: 0 })}
                      className="text-rose-500 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 items-end">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-0.5">{t('Qty')}</label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateLine(line.itemId, { quantity: line.quantity - 1 })}
                          className="w-9 h-9 rounded-xl bg-white dark:bg-slate-700 flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <NumericInput
                          mode="integer"
                          min={1}
                          defaultOnBlur={1}
                          value={line.quantity}
                          onChangeValue={(val) => updateLine(line.itemId, { quantity: Math.max(1, val) })}
                          className="erp-m-input text-center font-mono ltr-keep py-1.5 px-2 min-h-[36px]"
                        />
                        <button
                          type="button"
                          onClick={() => updateLine(line.itemId, { quantity: line.quantity + 1 })}
                          className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                        {t('Purchase Price')} ({currency})
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        emptyWhenZero
                        placeholder="0"
                        value={line.unitPrice}
                        onChangeValue={(val) => updateLine(line.itemId, { unitPrice: Math.max(0, val) })}
                        className="erp-m-input font-mono ltr-keep py-1.5 px-2.5 min-h-[36px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      {t('Distributor Name')}
                    </label>
                    <input
                      type="text"
                      list="erp-mobile-distributors-list"
                      data-erp-mobile-purchase-distributor="true"
                      value={line.distributorName}
                      onChange={(e) => updateLine(line.itemId, { distributorName: e.target.value })}
                      onBlur={(e) => {
                        const clean = erpStore.normalizeDistributorName(e.target.value);
                        if (clean) erpStore.registerDistributorName(clean);
                        if (clean !== line.distributorName) {
                          updateLine(line.itemId, { distributorName: clean });
                        }
                      }}
                      placeholder={t('RP, Al Rashid...')}
                      className="erp-m-input py-1.5 px-2.5 min-h-[34px] text-xs"
                    />
                  </div>
                </div>
              ))}
              <datalist id="erp-mobile-distributors-list">
                {erpStore.getKnownDistributorNames(activeBranchId).map((dist) => (
                  <option key={dist} value={dist} />
                ))}
              </datalist>
            </div>
          )}

          {/* Totals, Discount, Tax, Payment & Save */}
          <div className="erp-m-card p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {t('Discount')} ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="erp-m-input font-mono ltr-keep"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {t('Tax')} ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={taxInput}
                  onChange={(e) => setTaxInput(e.target.value)}
                  className="erp-m-input font-mono ltr-keep"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'credit', label: t('Credit') },
                  { id: 'cash', label: t('Cash') },
                  { id: 'bank_transfer', label: t('Bank') },
                ] as const
              ).map((pm) => (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => setPaymentMethod(pm.id)}
                  className={`min-h-[40px] rounded-xl text-xs font-bold border erp-m-tap ${
                    paymentMethod === pm.id
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {pm.label}
                </button>
              ))}
            </div>

            {paymentMethod === 'credit' && (
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  {t('Paid Now')} ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                  className="erp-m-input font-mono ltr-keep"
                />
              </div>
            )}

            <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800/90 space-y-1 text-xs font-mono ltr-keep">
              <div className="flex justify-between">
                <span>{t('Grand Total')}</span>
                <strong className="text-sm">{currency} {grandTotal.toFixed(2)}</strong>
              </div>
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                <span>{t('Paid Amount')}</span>
                <span>{currency} {paidVal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-rose-600 dark:text-rose-400 font-bold">
                <span>{t('Supplier Due')}</span>
                <span>{currency} {supplierDue.toFixed(2)}</span>
              </div>
            </div>

            {!isReadOnly && (
              <button
                type="button"
                disabled={saving || lines.length === 0}
                onClick={() => void handleSavePurchase()}
                className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg erp-m-tap"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? t('Saving Purchase...') : t('Save Purchase & Update Stock')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {recentPurchases.length === 0 ? (
            <div className="erp-m-card p-6 text-center text-xs text-slate-500">
              {t('No purchases recorded for this branch yet.')}
            </div>
          ) : (
            recentPurchases.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setViewingPurchase(p)}
                className="erp-m-card erp-m-tap w-full p-3.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {p.partyName}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-500 ltr-keep mt-0.5">
                    {p.invoiceNumber} · {p.purchaseDate}
                  </div>
                </div>
                <div className="text-right shrink-0 font-mono ltr-keep">
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    {currency} {Number(p.totalAmount || 0).toFixed(2)}
                  </div>
                  {Number(p.balance || 0) > 0 && (
                    <div className="text-[10px] font-bold text-rose-600">
                      {t('Due')}: {Number(p.balance || 0).toFixed(2)}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      )}

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        keepStreamAlive
        onItemDetected={(detected) => {
          const codeLower = (detected.code || '').trim().toLowerCase();
          const found = purchaseCatalog.find(
            (item) =>
              item.id === detected.id ||
              (codeLower &&
                (item.barcode.trim().toLowerCase() === codeLower ||
                  item.sku.trim().toLowerCase() === codeLower ||
                  item.extraCodes.some((c) => c.trim().toLowerCase() === codeLower)))
          );
          if (found) {
            addProductLine(found);
          } else if (detected.id && detected.nameEn) {
            setLines((prev) => {
              const idx = prev.findIndex((l) => l.itemId === detected.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
                return next;
              }
              return [
                ...prev,
                {
                  itemId: detected.id,
                  itemType: detected.type || 'accessory',
                  nameEn: detected.nameEn,
                  barcode: detected.code || detected.id,
                  quantity: 1,
                  unitPrice: Math.max(0, Number(detected.purchaseCost || 0)),
                  sellingPrice: Number(detected.price || 0),
                  distributorName: '',
                },
              ];
            });
          } else {
            setProductQuery(detected.code || detected.nameEn || '');
          }
          setIsScannerOpen(false);
        }}
      />

      {viewingPurchase && (
        <InvoiceModal
          isOpen
          onClose={() => setViewingPurchase(null)}
          invoice={viewingPurchase}
          type="purchase"
          currentUser={currentUser}
        />
      )}
    </div>
  );
};
