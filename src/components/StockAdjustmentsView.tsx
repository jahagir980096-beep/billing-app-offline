import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, Lock, X, CheckCircle2, ArrowLeft, Barcode } from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser } from '../types/erp';
import { isReadOnlySupervisor } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import { formatProductDisplayName } from '../utils/productSpecFormat';
import { MASKED_COST_TEXT, useCostVisibility } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton } from './CostVisibilityControls';
import { useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';

interface StockAdjustmentsViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const StockAdjustmentsView: React.FC<StockAdjustmentsViewProps> = ({ currentUser, onBack, onDirtyChange }) => {
  const { t, dir, isRtl } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const activeBranchId = erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId;

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [module, setModule] = useState<'mobile' | 'watch' | 'accessory'>('mobile');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [type, setType] = useState<'damaged' | 'correction' | 'return'>('damaged');
  const [quantityChange, setQuantityChange] = useState<number>(-1);
  const [reason, setReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedProductDetails = useMemo(() => {
    if (!selectedItemId) return null;
    if (module === 'mobile') {
      const m = erpStore.mobilePhones.find((x) => !x.isDeleted && x.id === selectedItemId);
      if (!m) return null;
      return {
        nameEn: formatProductDisplayName(m.nameEn || `${m.brand} ${m.model}`, m.ram, m.storage, m.storageRam),
        localName: m.localName,
        code: m.productCode || m.barcode || '',
        barcode: m.barcode && !erpStore.isLikelyImei(m.barcode, m.imei1, m.imei2, true) ? m.barcode : '',
        color: m.color,
        warranty: m.warrantyPeriod,
        stock: m.status === 'in_stock' ? 1 : 0,
        purchasePrice: m.purchasePrice,
        sellingPrice: m.sellingPrice,
        priceCode: m.priceCode || m.costCode,
      };
    }
    if (module === 'watch') {
      const w = erpStore.watches.find((x) => !x.isDeleted && x.id === selectedItemId);
      if (!w) return null;
      return {
        nameEn: formatProductDisplayName(w.nameEn || `${w.brand} ${w.model}`, w.ram, w.storage),
        localName: w.localName,
        code: w.itemCode,
        barcode: w.barcode,
        color: w.color,
        warranty: w.warrantyPeriod,
        stock: w.stock,
        purchasePrice: w.purchasePrice,
        sellingPrice: w.sellingPrice,
        priceCode: w.priceCode || w.costCode,
      };
    }
    const a = erpStore.accessories.find((x) => !x.isDeleted && x.id === selectedItemId);
    if (!a) return null;
    return {
      nameEn: formatProductDisplayName(a.nameEn, a.ram, a.storage),
      localName: a.localName,
      code: a.itemCode || a.sku,
      barcode: a.barcode,
      color: a.color,
      warranty: a.warrantyPeriod,
      stock: a.stock,
      purchasePrice: a.purchasePrice,
      sellingPrice: a.sellingPrice,
      priceCode: a.priceCode || a.costCode,
    };
  }, [erpStore.storeVersion, module, selectedItemId]);

  const selectedStockSummary = useMemo(() => {
    if (!selectedItemId || !selectedProductDetails) return null;
    return erpStore.getBarcodeAndGroupStockSummary(
      activeBranchId,
      module,
      selectedItemId,
      selectedProductDetails.barcode
    );
  }, [erpStore.storeVersion, activeBranchId, module, selectedItemId, selectedProductDetails]);

  const itemBatches = useMemo(() => {
    if (!selectedItemId || !selectedProductDetails) return [];
    return erpStore.getActiveBatchesForProduct(activeBranchId, {
      itemId: selectedItemId,
      itemType: module,
      barcode: selectedProductDetails.barcode,
      productCode: selectedProductDetails.code,
    });
  }, [erpStore.storeVersion, activeBranchId, module, selectedItemId, selectedProductDetails]);

  const handleScanLookup = (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    const res = erpStore.resolveBarcodeScan(trimmed, activeBranchId, 'all', { includeZeroStock: true });
    if (!res) {
      setErrorMsg(`No product or batch matched barcode "${trimmed}".`);
      return;
    }
    const mod: 'mobile' | 'watch' | 'accessory' =
      res.product.itemType === 'mobile' ? 'mobile' : res.product.itemType === 'watch' ? 'watch' : 'accessory';
    setModule(mod);
    setSelectedItemId(res.product.id);
    setSelectedBatchId(res.matchedBatch?.id || res.batches[0]?.id || '');
    setScanInput('');
    setErrorMsg(null);
  };

  const handleRecordAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor role is strictly Read-Only. Stock adjustments are disabled.');
      return;
    }
    if (!selectedItemId || !reason.trim()) {
      setErrorMsg('Please select an item and provide an audit reason.');
      return;
    }

    let itemLabel = '';
    let imei = '';

    if (module === 'mobile') {
      const mob = erpStore.mobilePhones.find((m) => !m.isDeleted && m.id === selectedItemId);
      if (mob) {
        itemLabel = formatProductDisplayName(mob.nameEn || `${mob.brand} ${mob.model}`, mob.ram, mob.storage, mob.storageRam);
        imei = mob.imei1;
      }
    } else if (module === 'watch') {
      const wat = erpStore.watches.find((w) => !w.isDeleted && w.id === selectedItemId);
      if (wat) itemLabel = formatProductDisplayName(wat.nameEn || `${wat.brand} ${wat.model}`, wat.ram, wat.storage);
    } else if (module === 'accessory') {
      const acc = erpStore.accessories.find((a) => !a.isDeleted && a.id === selectedItemId);
      if (acc) itemLabel = formatProductDisplayName(acc.nameEn, acc.ram, acc.storage);
    }

    const chosenBatch = itemBatches.find((b) => b.id === selectedBatchId);

    try {
      erpStore.recordStockAdjustment(
        {
          branchId: activeBranchId,
          module,
          itemId: selectedItemId,
          itemLabel,
          type,
          quantityChange,
          imei,
          batchId: chosenBatch?.id,
          batchNumber: chosenBatch?.batchNumber,
          reason: reason.trim(),
          authorizedBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      setIsAddOpen(false);
      setSelectedItemId('');
      setSelectedBatchId('');
      setReason('');
      setSuccessMsg(`Stock adjustment recorded for ${itemLabel}.`);
    } catch (err: any) {
      setErrorMsg(err.message || 'Stock adjustment failed.');
    }
  };

  const adjustments = erpStore.filterByBranch(erpStore.stockAdjustments);

  const isAddModalDirty =
    isAddOpen &&
    Boolean(
      selectedItemId ||
        selectedBatchId ||
        scanInput.trim() ||
        reason.trim() ||
        quantityChange !== -1 ||
        type !== 'damaged'
    );

  const closeAddModalClean = () => {
    setIsAddOpen(false);
    setSelectedItemId('');
    setSelectedBatchId('');
    setScanInput('');
    setReason('');
    setQuantityChange(-1);
    setType('damaged');
  };

  const tableScrollRef = useRef<HTMLDivElement>(null);

  const { requestClose: requestCloseAddModal } = useDirtyCloseGuard({
    isOpen: isAddOpen,
    isDirty: isAddModalDirty,
    onClose: closeAddModalClean,
  });

  useEffect(() => {
    onDirtyChange?.(isAddModalDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isAddModalDirty, onDirtyChange]);

  const listRestore = useListFocusScrollRestore({
    viewKey: buildBranchViewKey(activeBranchId, 'stock_adjustments_list'),
    items: adjustments,
    getItemKey: (a) => a.id,
    containerRef: tableScrollRef,
    isOverlayOpen: isAddOpen,
  });

  return (
    <div className="flex flex-col lg:h-[calc(100vh-4.75rem)] min-h-[560px] gap-2" dir={dir}>
      {/* Compact Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 transition"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">{t('Stock Adjustments & Damaged Write-Offs')}</h2>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {t('Audited stock write-offs, damaged unit logs & physical inventory count balancing')} ({adjustments.length})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-semibold text-[11px] rounded-lg transition"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('Record Stock Adjustment')}
          </button>
        </div>
      </div>

      {isReadOnly && (
        <div className="shrink-0 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 rounded-lg text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{t('Supervisor Read-Only Mode: Stock adjustment creation is disabled.')}</span>
        </div>
      )}

      {errorMsg && (
        <div className="shrink-0 px-3 py-1.5 bg-rose-50 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-500 rounded-lg text-[11px] text-rose-800 dark:text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {successMsg && (
        <div className="shrink-0 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-500 rounded-lg text-[11px] text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Mobile Card View (Zero horizontal clipping on phones) */}
      <div className="md:hidden space-y-2 pb-2" data-erp-mobile-stock-adjustments="true">
        {adjustments.map((adj) => (
          <div
            key={adj.id}
            onClick={() => listRestore.captureItemPosition(adj.id)}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 p-3 shadow-xs space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-snug break-words">
                  {adj.itemLabel}
                </div>
                {adj.imei && (
                  <div className="text-[10.5px] font-mono text-[#7D1747] dark:text-[#F8B4CB] ltr-keep">{adj.imei}</div>
                )}
              </div>
              <span
                className={`shrink-0 px-2 py-0.5 rounded-lg text-[11px] font-black font-mono tabular-nums ltr-keep ${
                  adj.quantityChange < 0
                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                }`}
              >
                {adj.quantityChange > 0 ? `+${adj.quantityChange}` : adj.quantityChange}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="px-1.5 py-0.5 rounded bg-pink-50 dark:bg-pink-950/40 text-[#7D1747] dark:text-[#F8B4CB] font-bold uppercase">
                {t(adj.type)}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 uppercase">
                {t(adj.module)}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {erpStore.getBranchName(adj.branchId)} · {new Date(adj.createdAt).toLocaleDateString()}
              </span>
            </div>
            <div className="text-[11px] text-slate-700 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
              {adj.reason}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {t('Authorized By')}: <strong className="text-slate-700 dark:text-slate-200">{adj.authorizedBy}</strong>
            </div>
          </div>
        ))}
        {adjustments.length === 0 && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
            {t('No stock adjustments recorded yet.')}
          </div>
        )}
      </div>

      {/* Desktop PC Box-Grid Table (100% preserved for Desktop) */}
      <div
        ref={tableScrollRef}
        onScroll={listRestore.handleContainerScroll}
        onKeyDown={listRestore.handleListKeyDown}
        className="hidden md:block flex-1 min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 overflow-auto shadow-sm"
      >
        <table className="w-full border-collapse text-start text-[11px]">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200">
            <tr>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Date')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Branch')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Segment')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Type')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5">{t('Item Details')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">{t('Qty Delta')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5">{t('Audit Reason')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Authorized By')}</th>
            </tr>
          </thead>
          <tbody>
            {adjustments.map((adj) => {
              const isSelectedRow = listRestore.selectedKey === adj.id;
              return (
              <tr
                key={adj.id}
                tabIndex={0}
                data-erp-row-key={adj.id}
                data-erp-nav-row="true"
                onClick={() => listRestore.captureItemPosition(adj.id)}
                className={`focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                  isSelectedRow
                    ? 'bg-cyan-50 dark:bg-cyan-950/50'
                    : 'odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-900 dark:even:bg-slate-800/35'
                }`}
              >
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap ltr-keep">
                  {new Date(adj.createdAt).toLocaleDateString()}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {erpStore.getBranchName(adj.branchId)}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-800 dark:text-slate-200 uppercase whitespace-nowrap">
                  {t(adj.module)}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 whitespace-nowrap">
                  <span className={`text-[10px] font-semibold uppercase ${adj.type === 'damaged' ? 'text-rose-700 dark:text-rose-400' : adj.type === 'return' ? 'text-amber-700 dark:text-amber-300' : 'text-blue-700 dark:text-blue-300'}`}>
                    {t(adj.type)}
                  </span>
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-900 dark:text-white font-medium truncate max-w-[260px]">
                  {adj.itemLabel}{' '}
                  {adj.imei && <span className="font-mono text-cyan-700 dark:text-cyan-300 ltr-keep">({adj.imei})</span>}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-center font-semibold font-mono tabular-nums ltr-keep">
                  <span className={adj.quantityChange < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                    {adj.quantityChange > 0 ? `+${adj.quantityChange}` : adj.quantityChange}
                  </span>
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-700 dark:text-slate-300 truncate max-w-[260px]">
                  {adj.reason}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {adj.authorizedBy}
                </td>
              </tr>
              );
            })}
            {adjustments.length === 0 && (
              <tr>
                <td colSpan={8} className="text-center p-8 text-slate-500">
                  {t('No stock adjustments recorded yet. Inventory matches physical counts.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4" dir={dir}>
          <form onSubmit={handleRecordAdjustment} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">{t('Record Stock Adjustment')}</h3>
              <div className="flex items-center gap-2">
                <CostVisibilityToggleButton compact />
                <button type="button" onClick={requestCloseAddModal} className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2">
                {(['mobile', 'watch', 'accessory'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { setModule(m); setSelectedItemId(''); setSelectedBatchId(''); }}
                    className={`p-2 rounded-xl border text-center font-bold uppercase transition ${module === m ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-500 text-cyan-700 dark:text-cyan-300' : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'}`}
                  >
                    {t(m)}
                  </button>
                ))}
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Scan Barcode / Batch Barcode + Enter')}</label>
                <div className="relative">
                  <Barcode className="w-3.5 h-3.5 text-cyan-600 absolute start-3 top-2.5" />
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && scanInput.trim()) {
                        e.preventDefault();
                        handleScanLookup(scanInput);
                      }
                    }}
                    placeholder={t('Scan barcode or IMEI to auto-fill product & batch...')}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-cyan-300 dark:border-cyan-700 rounded-xl ps-8 pe-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Select Item')} *</label>
                <select
                  value={selectedItemId}
                  onChange={(e) => {
                    setSelectedItemId(e.target.value);
                    setSelectedBatchId('');
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  required
                >
                  <option value="">-- {t('Choose Item')} --</option>
                  {module === 'mobile' && erpStore.filterByBranch(erpStore.mobilePhones).filter((m) => m.status === 'in_stock').map((m) => (
                    <option key={m.id} value={m.id}>{m.brand} {m.model} (IMEI: {m.imei1})</option>
                  ))}
                  {module === 'watch' && erpStore.filterByBranch(erpStore.watches).map((w) => (
                    <option key={w.id} value={w.id}>{w.brand} {w.model} ({t('Stock')}: {w.stock})</option>
                  ))}
                  {module === 'accessory' && erpStore.filterByBranch(erpStore.accessories).map((a) => (
                    <option key={a.id} value={a.id}>{a.nameEn} ({t('Stock')}: {a.stock})</option>
                  ))}
                </select>
              </div>

              {selectedProductDetails && (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1 text-[11px]">
                  <div className="font-bold text-slate-900 dark:text-white truncate">{selectedProductDetails.nameEn}</div>
                  <div className="flex flex-wrap gap-2 font-mono text-[10px] text-slate-600 dark:text-slate-300 ltr-keep">
                    <span>{selectedProductDetails.barcode || selectedProductDetails.code}</span>
                    {selectedProductDetails.color && <span>· {selectedProductDetails.color}</span>}
                    {selectedProductDetails.warranty && <span>· {selectedProductDetails.warranty}</span>}
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                      · Avail: {selectedStockSummary ? selectedStockSummary.barcodeQty : selectedProductDetails.stock}
                    </span>
                    {selectedStockSummary && selectedStockSummary.distinctBarcodeCount > 1 && (
                      <span className="text-cyan-700 dark:text-cyan-300 font-bold">
                        · Group: {selectedStockSummary.groupQty} ({selectedStockSummary.distinctBarcodeCount} BC)
                      </span>
                    )}
                    <span className="text-amber-700 dark:text-amber-300 font-bold">
                      · Cost: {isCostRevealed ? `QAR ${Number(selectedProductDetails.purchasePrice || 0).toFixed(2)}` : MASKED_COST_TEXT}
                    </span>
                    {erpStore.canViewPricePoints(currentUser) && selectedProductDetails.priceCode && (
                      <span className="text-cyan-700 dark:text-cyan-300 font-bold">· Code: {selectedProductDetails.priceCode}</span>
                    )}
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                      · Sell: QAR {Number(selectedProductDetails.sellingPrice || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {itemBatches.length > 0 && (
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Stock Batch (Optional)')}</label>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  >
                    <option value="">-- {t('Auto FIFO / Default')} --</option>
                    {itemBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batchNumber} · Qty: {b.remainingQty} · Cost: {isCostRevealed ? `QAR ${Number(b.purchasePrice || 0).toFixed(2)}` : MASKED_COST_TEXT} · Code: {b.priceCode || b.costCode || '-'} · Sell: QAR {Number(b.sellingPrice || 0).toFixed(2)} · {b.warrantyPeriod || 'Std'}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Adjustment Type')}</label>
                  <select value={type} onChange={(e) => setType(e.target.value as any)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    <option value="damaged">{t('Damaged / Broken')}</option>
                    <option value="correction">{t('Count Correction')}</option>
                    <option value="return">{t('Return to Vendor')}</option>
                  </select>
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Qty Change')}</label>
                  <input type="number" dir="ltr" value={quantityChange} onChange={(e) => setQuantityChange(parseInt(e.target.value) || 0)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold font-mono tabular-nums" required />
                </div>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Mandatory Audit Reason')} *</label>
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('Explain damaged unit or stock count adjustment...')} rows={2} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" required />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={requestCloseAddModal}
                className="px-4 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition"
              >
                {t('Cancel')}
              </button>
              <button type="submit" className="flex-1 py-3 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white font-bold text-xs rounded-xl shadow-lg transition">
                {t('Commit Adjustment')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
