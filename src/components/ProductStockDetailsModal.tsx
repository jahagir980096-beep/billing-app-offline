import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ShoppingCart,
  ArrowDownLeft,
  ArrowLeftRight,
  Barcode as BarcodeIcon,
  Copy,
  Check,
  Edit3,
  Save,
  Printer,
  Smartphone,
  Building2,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import { EmployeeUser } from '../types/erp';
import {
  canEditSellingPrice,
  canEditBarcodePrintPrice,
  canViewCostPolicy,
  canViewProfitAndCost,
  canViewSellingPricePolicy,
  DEFAULT_PRICE_CODE_MAPPING,
  normalizeDisplayedPriceCode,
  isAdminRole,
  isReadOnlySupervisor,
  isSuperAdmin,
} from '../services/security';
import { BarcodeSvg } from './BarcodeSvg';
import { resolveDynamicBarcodeBranchName } from './UnifiedBarcodeSticker';
import { NumericInput } from './NumericInput';
import { WarrantyField } from './WarrantyField';
import { useLanguage } from '../i18n/LanguageContext';
import {
  extractNetworkTag,
  ensureNetworkTagInName,
  formatProductDisplayName,
  formatRamStorage,
} from '../utils/productSpecFormat';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton } from './CostVisibilityControls';
import { EmployeeEditPasswordModal } from './EmployeeEditPasswordModal';

interface ProductStockDetailsModalProps {
  itemId: string;
  module: 'mobile' | 'watch' | 'accessory';
  currentUser: EmployeeUser;
  branchFilter?: string;
  initialTab?: 'overview' | 'batches' | 'purchases' | 'sales' | 'movements' | 'imeis' | 'edit';
  readOnly?: boolean;
  onClose: () => void;
  onPrintBarcode?: (payload: {
    branchId?: string;
    nameEn: string;
    localName?: string;
    barcode: string;
    itemCode?: string;
    ram?: string;
    storage?: string;
    price: number;
    barcodePrintPrice?: number;
    priceCode?: string;
    warrantyPeriod?: string;
  }) => void;
}

export const ProductStockDetailsModal: React.FC<ProductStockDetailsModalProps> = ({
  itemId,
  module,
  currentUser,
  branchFilter,
  initialTab = 'overview',
  readOnly = false,
  onClose,
  onPrintBarcode,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const safeInitialTab = initialTab === 'edit' ? 'purchases' : initialTab;
  const [tab, setTab] = useState<'overview' | 'batches' | 'purchases' | 'sales' | 'movements' | 'imeis' | 'edit'>(safeInitialTab);
  const [editUnlocked, setEditUnlocked] = useState(false);
  const [passwordPromptOpen, setPasswordPromptOpen] = useState(false);
  useEffect(() => {
    setEditUnlocked(false);
    setPasswordPromptOpen(false);
    setTab(initialTab === 'edit' ? 'purchases' : initialTab);
  }, [itemId, initialTab, readOnly]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editMsg, setEditMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const [, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const effectiveBranchFilter = isAdminRole(currentUser.role)
    ? branchFilter
    : erpStore.getLockedBranchIdForUser(currentUser) || currentUser.branchId;

  const details = useMemo(
    () => erpStore.getProductCompleteHistory(itemId, module, effectiveBranchFilter),
    [erpStore.storeVersion, itemId, module, effectiveBranchFilter, tab, saving]
  );

  const { isCostRevealed, isTotalSaleProfitVisible, showCost } = useCostVisibility();
  const canSeeCost = isCostRevealed;
  const canSeeItemProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canSeeTotalProfit = canSeeItemProfit && isTotalSaleProfitVisible;
  const canSeeSelling = canViewSellingPricePolicy(
    currentUser,
    erpStore.settings.hideSellingPriceGlobally,
    erpStore.settings.hideSellingPriceFromStaff,
    erpStore.customRoles
  );
  const canEditProduct =
    !isReadOnlySupervisor(currentUser.role) &&
    currentUser.role !== 'driver' &&
    erpStore.getEffectiveModuleAccess(currentUser, 'inventory', 'edit');

  const requestOpenEditMode = useCallback(() => {
    if (!canEditProduct) return;
    if (editUnlocked) {
      setTab('edit');
      return;
    }
    setPasswordPromptOpen(true);
  }, [canEditProduct, editUnlocked]);

  // Capture F2 & Escape inside Product Details so Edit Mode always opens cleanly in foreground
  // and underlying list F2 handlers never open a second modal behind this window.
  useEffect(() => {
    const handleModalHotkeys = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        if (!canEditProduct) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        requestOpenEditMode();
      } else if (e.key === 'Escape') {
        if (passwordPromptOpen) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleModalHotkeys, true);
    return () => window.removeEventListener('keydown', handleModalHotkeys, true);
  }, [canEditProduct, passwordPromptOpen, requestOpenEditMode, onClose]);

  const latestPurchaseDate = useMemo(() => {
    const dates = [
      ...(details.purchaseHistory || []).map((p) => p.date).filter(Boolean),
      ...(details.batches || []).map((b) => b.purchaseDate).filter(Boolean),
    ].sort((a, b) => String(b).localeCompare(String(a)));
    return dates[0] || '';
  }, [details.purchaseHistory, details.batches]);

  const [editDeviceType, setEditDeviceType] = useState<'Android' | 'Keypad' | 'iPhone' | ''>(details.deviceType || '');
  const [editNameEn, setEditNameEn] = useState(details.productName);
  const [editLocalName, setEditLocalName] = useState(details.localName);
  const [editBrand, setEditBrand] = useState(details.brand);
  const [editModel, setEditModel] = useState(details.model);
  const [editCategory, setEditCategory] = useState(details.category);
  const [editItemCode, setEditItemCode] = useState(details.itemCode);
  const [editBarcode, setEditBarcode] = useState(details.barcode);
  const [editRam, setEditRam] = useState(details.ram || '');
  const [editStorage, setEditStorage] = useState(details.storage || '');
  const [editWarranty, setEditWarranty] = useState(details.warrantyPeriod || '');
  const [editCost, setEditCost] = useState(details.purchaseCost);
  const [editPriceCode, setEditPriceCode] = useState(
    details.priceCode || (details.purchaseCost > 0 ? erpStore.generatePriceCodeForCost(details.purchaseCost).priceCode : '')
  );
  const [editSelling, setEditSelling] = useState(details.sellingPrice);
  const [editBarcodePrintPrice, setEditBarcodePrintPrice] = useState<string>(
    details.barcodePrintPrice !== undefined ? String(details.barcodePrintPrice) : ''
  );

  useEffect(() => {
    setEditDeviceType(details.deviceType || '');
    setEditNameEn(details.productName);
    setEditLocalName(details.localName || '');
    setEditBrand(details.brand || '');
    setEditModel(details.model || '');
    setEditCategory(details.category || '');
    setEditItemCode(details.itemCode);
    setEditBarcode(details.barcode);
    setEditRam(details.ram || '');
    setEditStorage(details.storage || '');
    setEditWarranty(details.warrantyPeriod || '');
    setEditCost(details.purchaseCost);
    setEditPriceCode(
      details.priceCode || (details.purchaseCost > 0 ? erpStore.generatePriceCodeForCost(details.purchaseCost).priceCode : '')
    );
    setEditSelling(details.sellingPrice);
    setEditBarcodePrintPrice(
      details.barcodePrintPrice !== undefined ? String(details.barcodePrintPrice) : ''
    );
  }, [
    itemId,
    module,
    details.deviceType,
    details.productName,
    details.localName,
    details.brand,
    details.model,
    details.category,
    details.barcode,
    details.itemCode,
    details.ram,
    details.storage,
    details.warrantyPeriod,
    details.purchaseCost,
    details.priceCode,
    details.sellingPrice,
    details.barcodePrintPrice,
  ]);

  const copyText = (txt: string, key: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setEditMsg(null);
    try {
      await erpStore.updateProductCategoryOrDetails(
        {
          itemId,
          module,
          deviceType: editDeviceType,
          nameEn: ensureNetworkTagInName(editNameEn, editModel),
          localName: editLocalName,
          brand: editBrand,
          model: editModel,
          category: editCategory,
          itemCode: editItemCode,
          barcode: editBarcode,
          ram: editRam.trim(),
          storage: editStorage.trim(),
          warrantyPeriod: editWarranty.trim() || undefined,
          purchasePrice: canEditProduct ? editCost : undefined,
          priceCode: canEditProduct ? editPriceCode.trim().toUpperCase() : undefined,
          sellingPrice: canEditSellingPrice(
            currentUser,
            erpStore.settings.allowManualSellingPrice,
            erpStore.settings.fixedSellingPriceEnabled,
            'catalog'
          )
            ? editSelling
            : undefined,
          barcodePrintPrice: canEditBarcodePrintPrice(currentUser)
            ? (editBarcodePrintPrice.trim() !== '' ? Math.max(0, Number(editBarcodePrintPrice) || 0) : undefined)
            : undefined,
        },
        currentUser.name,
        currentUser.role
      );
      setEditMsg({ type: 'ok', text: t('Product details & category updated without touching historical invoices.') });
    } catch (err: any) {
      setEditMsg({ type: 'err', text: err?.message || t('Failed to update product.') });
    } finally {
      setSaving(false);
    }
  };

  const handlePrintBarcodeLabel = () => {
    if (onPrintBarcode) {
      const codes = erpStore.generatePriceCodeForCost(details.purchaseCost);
      onPrintBarcode({
        branchId: effectiveBranchFilter,
        nameEn: details.productName,
        localName: details.localName,
        barcode: details.barcode,
        itemCode: details.itemCode,
        ram: details.ram,
        storage: details.storage,
        price: details.sellingPrice,
        barcodePrintPrice: details.barcodePrintPrice,
        priceCode: codes.priceCode,
        warrantyPeriod: details.warrantyPeriod,
      });
      return;
    }
    window.print();
  };

  const statusBadge =
    details.availableStock <= 0
      ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300'
      : details.availableStock <= (erpStore.settings.lowStockThresholdDefault || 3)
      ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300'
      : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300';

  const modalContent = (
    <>
      <div
        dir={dir}
        data-modal-layer="product-details"
        className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-2 sm:p-4 no-print"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-lg bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[11px] font-black uppercase">
                  {details.category}
                </span>
                <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-black ${statusBadge}`}>
                  {details.availableStock <= 0 ? `${t('OUT OF STOCK')} (0)` : `${t('IN STOCK')}: ${details.availableStock}`}
                </span>
                {details.itemCode && (
                  <span className="px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono text-[11px] font-bold ltr-keep">
                    {details.itemCode}
                  </span>
                )}
                {formatRamStorage(details.ram, details.storage) && (
                  <span className="px-2 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-bold ltr-keep">
                    {formatRamStorage(details.ram, details.storage)}
                  </span>
                )}
                {details.warrantyPeriod && (
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                    {t('Warranty')}: {details.warrantyPeriod}
                  </span>
                )}
                {!canEditProduct && (
                  <span className="px-2 py-0.5 rounded-lg bg-slate-200/90 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-[10px] font-bold uppercase tracking-wide">
                    {t('Read-Only Details')}
                  </span>
                )}
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white mt-1 truncate">
                {formatProductDisplayName(details.productName, details.ram, details.storage) || t('Product Stock Details')}
              </h3>
              {details.localName && (
                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium" dir="auto">
                  {details.localName}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <CostVisibilityToggleButton compact />
              {canEditProduct && (
                <button
                  type="button"
                  data-testid="product-details-f2-edit-btn"
                  onClick={requestOpenEditMode}
                  title={t('Edit Product Details (F2)')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition shadow-sm ${
                    tab === 'edit'
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t('F2 Edit')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handlePrintBarcodeLabel}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('Print Barcode')}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 px-4 sm:px-6 py-3 bg-slate-50/70 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">{t('Barcode')}</span>
            <div className="flex items-center justify-between gap-1 mt-0.5">
              <span className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate ltr-keep">{details.barcode || '-'}</span>
              {details.barcode && (
                <button
                  type="button"
                  onClick={() => copyText(details.barcode, 'bc')}
                  className="text-cyan-600 hover:text-cyan-500"
                  title={t('Copy Barcode')}
                >
                  {copiedKey === 'bc' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>

          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">
              {details.productGroupBarcodeCount > 1 ? t('Barcode Stock') : t('Available Stock')}
            </span>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-sm font-black font-mono text-cyan-700 dark:text-cyan-400 ltr-keep">{details.availableStock} PCS</span>
              {details.productGroupBarcodeCount > 1 && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950/70 text-cyan-800 dark:text-cyan-300 ltr-keep">
                  {t('Group')}: {details.productGroupTotalQty} ({details.productGroupBarcodeCount} BC)
                </span>
              )}
            </div>
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 block mt-0.5 ltr-keep">
              {t('Purchase Date')}: {latestPurchaseDate || '—'}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-amber-50/85 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                {t('Purchase Cost')}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900 text-amber-950 dark:text-amber-100 font-mono text-[10px] font-black ltr-keep">
                {details.priceCode || erpStore.generatePriceCodeForCost(details.purchaseCost).priceCode || '—'}
              </span>
            </div>
            <div className="text-sm font-black font-mono tabular-nums text-right text-amber-950 dark:text-amber-100 ltr-keep mt-0.5">
              {canSeeCost ? erpStore.formatMoney(details.purchaseCost) : MASKED_COST_TEXT}
            </div>
          </div>

          {canSeeSelling && (
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">{t('Selling Price')}</span>
              <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-400 ltr-keep">
                {normalizeCurrencyCode(erpStore.settings?.currency)} {details.sellingPrice.toFixed(2)}
              </span>
              {details.barcodePrintPrice !== undefined && details.barcodePrintPrice > 0 && (
                <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-300 block mt-0.5 ltr-keep">
                  {t('Label Price')}: {normalizeCurrencyCode(erpStore.settings?.currency)} {details.barcodePrintPrice.toFixed(2)}
                </span>
              )}
            </div>
          )}

          {canSeeTotalProfit && (
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">{t('Historical Net Profit')}</span>
              <span
                className={`text-sm font-black font-mono ltr-keep ${
                  details.totalProfitLoss >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'
                }`}
              >
                {normalizeCurrencyCode(erpStore.settings?.currency)} {details.totalProfitLoss.toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1.5 bg-white dark:bg-slate-900">
          {[
            { id: 'overview', label: t('Branch Stock'), icon: Building2 },
            { id: 'batches', label: `${t('Stock Batches')} (${(details.batches || []).length})`, icon: BarcodeIcon },
            { id: 'purchases', label: `${t('Purchases')} (${details.purchaseHistory.length})`, icon: ArrowDownLeft },
            { id: 'sales', label: `${t('Sales')} (${details.salesHistory.length})`, icon: ShoppingCart },
            { id: 'movements', label: `${t('Movements')} (${details.movementHistory.length})`, icon: ArrowLeftRight },
            ...(module === 'mobile'
              ? [{ id: 'imeis', label: `${t('IMEIs')} (${details.imeiList.length})`, icon: Smartphone }]
              : []),
            ...(canEditProduct ? [{ id: 'edit', label: `${t('Edit Details')} (F2)`, icon: Edit3 }] : []),
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => {
                  if (tabItem.id === 'edit') {
                    requestOpenEditMode();
                  } else {
                    setTab(tabItem.id as any);
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                  tab === tabItem.id
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tabItem.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  {t('Branch-Wise Available Stock')}
                </h4>
                <div className="overflow-auto max-h-[46vh] rounded-lg border border-slate-200 dark:border-slate-700">
                  <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase">
                      <tr>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Branch')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Available Qty')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Status')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {details.branchStockRows
                        .filter((r) => !effectiveBranchFilter || effectiveBranchFilter === 'ALL' || r.branchId === effectiveBranchFilter)
                        .map((b) => (
                          <tr
                            key={b.branchId}
                            tabIndex={0}
                            data-erp-nav-row="true"
                            className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none"
                          >
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-medium text-slate-900 dark:text-white">{b.branchName}</td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono tabular-nums font-medium text-end text-slate-900 dark:text-white ltr-keep">{b.qty}</td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  b.qty <= 0
                                    ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                    : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {b.qty <= 0 ? t('Out of Stock') : t('In Stock')}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-500 block">{t('Total Purchased')}</span>
                    <span className="text-xs font-semibold font-mono text-slate-900 dark:text-white ltr-keep">
                      {details.totalPurchasedQty} PCS
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-500 block">{t('Total Sold')}</span>
                    <span className="text-xs font-semibold font-mono text-slate-900 dark:text-white ltr-keep">
                      {details.totalSoldQty} PCS
                    </span>
                  </div>
                  {canSeeSelling && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] text-slate-500 block">{t('Total Revenue')}</span>
                      <span className="text-xs font-semibold font-mono text-cyan-700 dark:text-cyan-400 ltr-keep">
                        {normalizeCurrencyCode(erpStore.settings?.currency)} {details.totalSalesRevenue.toFixed(2)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Barcode Preview Card */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col items-center justify-center text-center space-y-2">
                <span className="text-[11px] font-semibold uppercase text-slate-500 flex items-center gap-1">
                  <BarcodeIcon className="w-3.5 h-3.5" /> {t('Label Preview')}
                </span>
                <div dir="ltr" className="bg-white p-3 rounded-lg border border-slate-200 w-full flex flex-col items-center">
                  <p className="text-[11px] font-bold text-slate-900 truncate max-w-full">
                    {resolveDynamicBarcodeBranchName(effectiveBranchFilter)}
                  </p>
                  <p className="text-xs font-medium text-slate-800 truncate max-w-full">{details.productName}</p>
                  {details.localName && (
                    <p className="text-[11px] text-slate-600 truncate max-w-full" dir="auto">
                      {details.localName}
                    </p>
                  )}
                  <BarcodeSvg value={details.barcode || details.itemCode || itemId} height={44} />
                  {canSeeSelling && (
                    <p className="text-xs font-semibold text-slate-900">{normalizeCurrencyCode(erpStore.settings?.currency)} {details.sellingPrice.toFixed(2)}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handlePrintBarcodeLabel}
                  className="w-full py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" /> {t('Print / Reprint Barcode')}
                </button>
              </div>
            </div>
          )}

          {tab === 'batches' && (
            <div className="space-y-2">
              <div className="overflow-auto max-h-[52vh] rounded-lg border border-slate-200 dark:border-slate-700">
                <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase">
                    <tr>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Batch #')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Date')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Supplier / Ref')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Batch Barcode')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Warranty')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Rem / Init Qty')}</th>
                      {erpStore.canViewPricePoints(currentUser) && <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-center">{t('Price Code')}</th>}
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Batch Cost')}</th>
                      {canSeeSelling && <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Selling Price')}</th>}
                      {onPrintBarcode && <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-center">{t('Label')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(details.batches || []).length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-4 py-6 text-center text-slate-400">
                          {t('No purchase stock batches recorded for this item yet.')}
                        </td>
                      </tr>
                    ) : (
                      (details.batches || []).map((b) => (
                        <tr
                          key={b.id}
                          tabIndex={0}
                          data-erp-nav-row="true"
                          className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none"
                        >
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono font-medium text-indigo-700 dark:text-indigo-300 whitespace-nowrap ltr-keep">{b.batchNumber}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono whitespace-nowrap ltr-keep">{b.purchaseDate}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800">
                            <div>{b.supplierName || b.purchaseInvoiceNumber || '—'}</div>
                            {b.distributorName && (
                              <div className="text-[10px] font-bold text-[#7D1747] dark:text-[#F8B4CB]">
                                {t('Dist')}: {b.distributorName}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono text-cyan-700 dark:text-cyan-300 whitespace-nowrap ltr-keep">{b.batchBarcode}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">{b.warrantyPeriod || details.warrantyPeriod || '—'}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums whitespace-nowrap ltr-keep">
                            <span className={b.remainingQty > 0 ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-400'}>
                              {b.remainingQty}
                            </span>
                            <span className="text-slate-400"> / {b.initialQty}</span>
                          </td>
                          {erpStore.canViewPricePoints(currentUser) && (
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center font-mono font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap ltr-keep">
                              {normalizeDisplayedPriceCode(
                                b.priceCode,
                                b.purchasePrice,
                                erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING,
                                erpStore.settings.previousPriceCodeMappings
                              ) || '—'}
                            </td>
                          )}
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums whitespace-nowrap text-amber-800 dark:text-amber-300 ltr-keep">
                            {canSeeCost ? `${normalizeCurrencyCode(erpStore.settings?.currency)} ${b.purchasePrice.toFixed(2)}` : MASKED_COST_TEXT}
                          </td>
                          {canSeeSelling && (
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono font-medium text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap ltr-keep">
                              {normalizeCurrencyCode(erpStore.settings?.currency)} {(b.sellingPrice ?? details.sellingPrice).toFixed(2)}
                            </td>
                          )}
                          {onPrintBarcode && (
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onPrintBarcode({
                                    branchId: b.branchId || effectiveBranchFilter,
                                    nameEn: details.productName,
                                    localName: details.localName,
                                    barcode: b.batchBarcode || details.barcode,
                                    itemCode: details.itemCode,
                                    price: b.sellingPrice ?? details.sellingPrice,
                                    barcodePrintPrice: b.barcodePrintPrice ?? details.barcodePrintPrice,
                                    priceCode: b.priceCode,
                                    warrantyPeriod: b.warrantyPeriod || details.warrantyPeriod,
                                  })
                                }
                                className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 font-medium text-[10px]"
                              >
                                <Printer className="w-3 h-3 inline mr-0.5" />
                                {t('Print')}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'purchases' && (
            <div className="space-y-2.5">
              {(() => {
                const latestPurchase = details.purchaseHistory[0];
                const meta = (details as any).purchaseSummaryMeta as
                  | { supplierName?: string; purchaseDate?: string; purchaseInvoiceNumber?: string; createdAt?: string }
                  | undefined;
                const displayDate = latestPurchase?.date || meta?.purchaseDate || (meta?.createdAt ? meta.createdAt.slice(0, 10) : '—');
                const displayParty = latestPurchase?.supplierName || meta?.supplierName || t('Direct / Opening Stock');
                const displayBill = latestPurchase?.invoiceNumber || meta?.purchaseInvoiceNumber || '—';
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase text-slate-500 block">{t('Purchase Date')}</span>
                      <span className="text-[11px] font-mono font-medium text-slate-900 dark:text-white ltr-keep tabular-nums">
                        {displayDate}
                        {latestPurchase?.time ? ` ${latestPurchase.time}` : ''}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase text-slate-500 block">{t('Party / Supplier')}</span>
                      <span className="text-[11px] font-medium text-cyan-700 dark:text-cyan-300 truncate block">{displayParty}</span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase text-slate-500 block">{t('Bill No')}</span>
                      <span className="text-[11px] font-mono font-medium text-slate-900 dark:text-white ltr-keep">{displayBill}</span>
                    </div>
                  </div>
                );
              })()}
              <div className="overflow-auto max-h-[46vh] rounded-lg border border-slate-200 dark:border-slate-700">
                <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase">
                    <tr>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Purchase Date')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Bill No')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Party / Supplier')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Branch')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Qty')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Unit Cost')}</th>
                      <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.purchaseHistory.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                          {t('No purchase bills recorded for this product.')}
                        </td>
                      </tr>
                    ) : (
                      details.purchaseHistory.map((p, idx) => (
                        <tr
                          key={`${p.id}-${idx}`}
                          tabIndex={0}
                          data-erp-nav-row="true"
                          className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none"
                        >
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono tabular-nums whitespace-nowrap ltr-keep">{p.date} {p.time}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono font-medium text-cyan-700 dark:text-cyan-400 whitespace-nowrap ltr-keep">{p.invoiceNumber}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800">
                            <div>{p.supplierName}</div>
                            {p.distributorName && (
                              <div className="text-[10px] font-bold text-[#7D1747] dark:text-[#F8B4CB]">
                                {t('Dist')}: {p.distributorName}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">{p.branchName}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono font-medium tabular-nums ltr-keep">{p.qty}</td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums whitespace-nowrap text-amber-800 dark:text-amber-300 ltr-keep">
                            {canSeeCost ? `${normalizeCurrencyCode(erpStore.settings?.currency)} ${p.unitCost.toFixed(2)}` : MASKED_COST_TEXT}
                          </td>
                          <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono font-medium tabular-nums whitespace-nowrap text-amber-800 dark:text-amber-300 ltr-keep">
                            {canSeeCost ? `${normalizeCurrencyCode(erpStore.settings?.currency)} ${p.total.toFixed(2)}` : MASKED_COST_TEXT}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'sales' && (
            <div className="overflow-auto max-h-[52vh] rounded-lg border border-slate-200 dark:border-slate-700">
              <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase">
                  <tr>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Date & Time')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Invoice #')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Customer')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Branch')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Qty')}</th>
                    {canSeeSelling && <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Sell Price')}</th>}
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Hist. Cost')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Profit / Loss')}</th>
                  </tr>
                </thead>
                <tbody>
                  {details.salesHistory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                        {t('No sales recorded for this product yet.')}
                      </td>
                    </tr>
                  ) : (
                    details.salesHistory.map((s, idx) => (
                      <tr
                        key={`${s.id}-${idx}`}
                        tabIndex={0}
                        data-erp-nav-row="true"
                        className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none"
                      >
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono whitespace-nowrap ltr-keep">{s.date} {s.time}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono font-medium text-indigo-700 dark:text-indigo-400 whitespace-nowrap ltr-keep">{s.invoiceNumber}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800">{s.customerName}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">{s.branchName}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono font-medium ltr-keep">{s.qty}</td>
                        {canSeeSelling && <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums whitespace-nowrap ltr-keep">{normalizeCurrencyCode(erpStore.settings?.currency)} {s.unitSell.toFixed(2)}</td>}
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums whitespace-nowrap ltr-keep">
                          {canSeeCost ? `${normalizeCurrencyCode(erpStore.settings?.currency)} ${s.historicalUnitCost.toFixed(2)}` : MASKED_COST_TEXT}
                        </td>
                        <td
                          className={`px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums font-medium whitespace-nowrap ltr-keep ${
                            !canSeeItemProfit
                              ? 'text-slate-400'
                              : s.lineProfit >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600'
                          }`}
                        >
                          {canSeeItemProfit ? `${normalizeCurrencyCode(erpStore.settings?.currency)} ${s.lineProfit.toFixed(2)}` : MASKED_COST_TEXT}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'movements' && (
            <div className="overflow-auto max-h-[52vh] rounded-lg border border-slate-200 dark:border-slate-700">
              <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase">
                  <tr>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Date & Time')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Type')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Branch / Route')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Reference')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium text-end">{t('Qty')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('Notes')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 font-medium">{t('By')}</th>
                  </tr>
                </thead>
                <tbody>
                  {details.movementHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                        {t('No transfers or stock adjustments recorded.')}
                      </td>
                    </tr>
                  ) : (
                    details.movementHistory.map((m) => (
                      <tr
                        key={m.id}
                        tabIndex={0}
                        data-erp-nav-row="true"
                        className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none"
                      >
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono whitespace-nowrap ltr-keep">{new Date(m.dateTime).toLocaleString()}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-medium whitespace-nowrap">{m.type}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">{m.branchName}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono whitespace-nowrap ltr-keep">{m.reference}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono font-medium ltr-keep">{m.qtyChange}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800">{m.notes}</td>
                        <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">{m.actor}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'imeis' && module === 'mobile' && (
            <div className="space-y-2">
              {details.imeiList.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">{t('No IMEI numbers recorded for this mobile model.')}</p>
              ) : (
                details.imeiList.map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                  >
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white ltr-keep">{entry}</span>
                    <button
                      type="button"
                      onClick={() => copyText(entry.split(' ')[0], `imei-${idx}`)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-[11px] font-bold"
                    >
                      {copiedKey === `imei-${idx}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      {t('Copy IMEI')}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'edit' && canEditProduct && (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              {editMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold ${
                    editMsg.type === 'ok'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-300'
                  }`}
                >
                  {editMsg.text}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Product / English Name')}
                  </label>
                  <input
                    type="text"
                    value={editNameEn}
                    onChange={(e) => setEditNameEn(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Arabic / Local Name')}
                  </label>
                  <input
                    type="text"
                    value={editLocalName}
                    onChange={(e) => setEditLocalName(e.target.value)}
                    dir="auto"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Category')}
                  </label>
                  <input
                    type="text"
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('Brand / Model')}
                    </label>
                    <div className="flex items-center gap-1">
                      {(['4G', '5G'] as const).map((net) => {
                        const isActive = extractNetworkTag(editModel) === net;
                        return (
                          <button
                            key={net}
                            type="button"
                            onClick={() => {
                              const opposite = net === '5G' ? '4G' : '5G';
                              const sameRe = new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'i');
                              const oppRe = new RegExp(`(^|\\s)${opposite}(?=$|\\s)`, 'i');
                              let nextModel = editModel;
                              if (sameRe.test(editModel)) {
                                nextModel = editModel.replace(new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim();
                              } else if (oppRe.test(editModel)) {
                                nextModel = editModel.replace(oppRe, `$1${net}`).replace(/\s{2,}/g, ' ').trim();
                              } else {
                                nextModel = editModel.trim() ? `${editModel.trim()} ${net}` : net;
                              }
                              setEditModel(nextModel);
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] border leading-none transition ${
                              isActive
                                ? 'bg-cyan-600 border-cyan-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-400'
                            }`}
                          >
                            {net}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editBrand}
                      onChange={(e) => setEditBrand(e.target.value)}
                      placeholder={t('Brand')}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={editModel}
                      onChange={(e) => setEditModel(e.target.value)}
                      placeholder={t('Model')}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Item Code')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editItemCode}
                    onChange={(e) => setEditItemCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('Barcode')}
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                      {t('Auto · Read-Only')}
                    </span>
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    readOnly
                    disabled
                    value={editBarcode}
                    title={t('Auto-generated unique branch barcode (read-only)')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 px-3 py-2 text-base md:text-xs font-mono font-bold text-slate-700 dark:text-slate-300 cursor-not-allowed select-all"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Device Type')}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(['Android', 'Keypad', 'iPhone'] as const).map((dt) => (
                      <button
                        key={dt}
                        type="button"
                        onClick={() => setEditDeviceType((prev) => (prev === dt ? '' : dt))}
                        className={`px-3.5 py-1.5 rounded-lg font-bold text-xs border transition ${
                          editDeviceType === dt
                            ? 'bg-cyan-600 border-cyan-600 text-white shadow-sm'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-400'
                        }`}
                      >
                        {dt}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('RAM')}
                  </label>
                  <div className="flex flex-wrap gap-1 mb-1.5" dir="ltr">
                    <button
                      type="button"
                      onClick={() => setEditRam('')}
                      className={`px-2 py-0.5 rounded-md font-bold text-[10px] border ${
                        editRam === '' ? 'bg-slate-700 border-slate-700 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('None')}
                    </button>
                    {['2GB', '3GB', '4GB', '6GB', '8GB', '12GB', '16GB'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setEditRam(r)}
                        className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] border ${
                          editRam === r ? 'bg-cyan-600 border-cyan-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    value={editRam}
                    onChange={(e) => setEditRam(e.target.value)}
                    placeholder={t('None or custom RAM (e.g. 8GB)')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Storage Capacity')}
                  </label>
                  <div className="flex flex-wrap gap-1 mb-1.5" dir="ltr">
                    <button
                      type="button"
                      onClick={() => setEditStorage('')}
                      className={`px-2 py-0.5 rounded-md font-bold text-[10px] border ${
                        editStorage === '' ? 'bg-slate-700 border-slate-700 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('None')}
                    </button>
                    {['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setEditStorage(st)}
                        className={`px-2 py-0.5 rounded-md font-mono font-bold text-[10px] border ${
                          editStorage === st ? 'bg-cyan-600 border-cyan-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    value={editStorage}
                    onChange={(e) => setEditStorage(e.target.value)}
                    placeholder={t('None or custom storage (e.g. 128GB)')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <WarrantyField
                  value={editWarranty}
                  onChange={setEditWarranty}
                />
                {canEditProduct && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-amber-700 dark:text-amber-300 mb-1">
                        {`${t('Purchase Rate / Cost')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                      </label>
                      {canSeeCost ? (
                        <NumericInput
                          mode="decimal"
                          min={0}
                          value={editCost}
                          onChangeValue={(v) => {
                            const nextCost = v > 0 ? v : 0;
                            setEditCost(nextCost);
                            setEditPriceCode(
                              nextCost > 0 ? erpStore.generatePriceCodeForCost(nextCost).priceCode : ''
                            );
                          }}
                          className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={showCost}
                          className="w-full rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 px-3 py-2 text-xs font-mono font-bold text-amber-800 dark:text-amber-200 text-left hover:bg-amber-100 dark:hover:bg-amber-950/70 transition"
                        >
                          {MASKED_COST_TEXT} · {t('Click or press F11 to show')}
                        </button>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-cyan-700 dark:text-cyan-300 mb-1">
                        {t('Price Code (Auto-Generated)')}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={editPriceCode}
                        onChange={(e) => setEditPriceCode(e.target.value.toUpperCase())}
                        placeholder={t('Auto-fills from Purchase Rate')}
                        className="w-full rounded-xl border border-cyan-400 dark:border-cyan-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono font-bold uppercase tracking-wider text-cyan-800 dark:text-cyan-200"
                      />
                    </div>
                  </>
                )}
                {canEditSellingPrice(
                  currentUser,
                  erpStore.settings.allowManualSellingPrice,
                  erpStore.settings.fixedSellingPriceEnabled,
                  'catalog'
                ) && (
                  <div>
                    <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-300 mb-1">
                      {`${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      value={editSelling}
                      onChangeValue={setEditSelling}
                      className="w-full rounded-xl border border-emerald-300 dark:border-emerald-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                )}
                {canEditBarcodePrintPrice(currentUser) && (
                  <div>
                    <label className="block text-xs font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                      {`${t('Barcode Print Price (MRP / Shelf Price)')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                    </label>
                    <NumericInput
                      mode="decimal"
                      min={0}
                      emptyWhenZero={true}
                      value={Number(editBarcodePrintPrice) || 0}
                      onChangeValue={(v) => setEditBarcodePrintPrice(v === 0 ? '' : String(v))}
                      placeholder={t('Optional independent label price')}
                      className="w-full rounded-xl border border-indigo-300 dark:border-indigo-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold shadow"
                >
                  <Save className="w-4 h-4" />
                  {saving ? t('Saving...') : t('Save Changes')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
      </div>

      <EmployeeEditPasswordModal
        isOpen={passwordPromptOpen}
        currentUser={currentUser}
        itemLabel={details.productName}
        onVerified={() => {
          setPasswordPromptOpen(false);
          setEditUnlocked(true);
          setTab('edit');
        }}
        onCancel={() => setPasswordPromptOpen(false)}
      />
    </>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
