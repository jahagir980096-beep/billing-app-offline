import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Printer,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { BarcodeSvg } from '../BarcodeSvg';
import { printElementInHiddenIframe } from '../../utils/directPrint';
import {
  filterMobileUnits,
  generateBarcodesForAllEligibleMobiles,
  generateMobileBarcodeForUnit,
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
  MobileBarcodeStatus,
  MobileUnitRecord,
  MobileVariantSummary,
} from '../../services/mobileWebStockService';

export interface MobileBarcodeViewProps {
  currentUser: EmployeeUser;
}

const PAGE_SIZE = 25;

export const MobileBarcodeView: React.FC<MobileBarcodeViewProps> = () => {
  const { t } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId = erpStore.activeBranchId;

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'eligible' | MobileBarcodeStatus>('all');
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState<'all' | 'available'>('all');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [includeImeiOnPrint, setIncludeImeiOnPrint] = useState(true);
  const [includePriceOnPrint, setIncludePriceOnPrint] = useState(true);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printBatchUnits, setPrintBatchUnits] = useState<MobileUnitRecord[]>([]);
  const [storeTick, setStoreTick] = useState(0);

  const printSheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const allMobileUnits = useMemo(
    () => getMobileUnitsForBranch(activeBranchId),
    [activeBranchId, storeTick]
  );

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    allMobileUnits.forEach((u) => {
      if (u.brand) set.add(u.brand);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allMobileUnits]);

  const modelOptions = useMemo(() => {
    const set = new Set<string>();
    allMobileUnits.forEach((u) => {
      if (brandFilter !== 'ALL' && u.brand.toLowerCase() !== brandFilter.toLowerCase()) return;
      if (u.model) set.add(u.model);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allMobileUnits, brandFilter]);

  const filteredUnits = useMemo(() => {
    const base = filterMobileUnits(allMobileUnits, {
      query,
      brand: brandFilter,
      model: modelFilter,
      status: stockFilter === 'available' ? 'available' : 'all',
      barcodeStatus:
        statusFilter === 'all' || statusFilter === 'eligible' ? 'all' : statusFilter,
    });
    if (statusFilter === 'eligible') {
      return base.filter((u) => u.barcodeStatus !== 'valid');
    }
    return base;
  }, [allMobileUnits, query, brandFilter, modelFilter, stockFilter, statusFilter]);

  const groupedVariants = useMemo<MobileVariantSummary[]>(
    () => groupMobileUnitsByVariant(filteredUnits),
    [filteredUnits]
  );

  const pickRepresentativeUnit = (grp: MobileVariantSummary): MobileUnitRecord =>
    grp.units.find((u) => u.availableStock > 0 && u.barcodeStatus === 'valid') ||
    grp.units.find((u) => u.barcodeStatus === 'valid') ||
    grp.units.find((u) => u.availableStock > 0) ||
    grp.units[0];

  const getGroupBarcodeStatus = (grp: MobileVariantSummary): MobileBarcodeStatus => {
    const rep = pickRepresentativeUnit(grp);
    if (grp.units.some((u) => u.barcodeStatus !== 'valid')) {
      return grp.units.find((u) => u.barcodeStatus === 'duplicate')?.barcodeStatus ||
        grp.units.find((u) => u.barcodeStatus === 'missing')?.barcodeStatus ||
        grp.units.find((u) => u.barcodeStatus === 'dummy')?.barcodeStatus ||
        rep.barcodeStatus;
    }
    return rep.barcodeStatus;
  };

  useEffect(() => {
    setPage(1);
  }, [query, brandFilter, modelFilter, stockFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(groupedVariants.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedGroups = useMemo(
    () => groupedVariants.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [groupedVariants, safePage]
  );

  const stats = useMemo(() => {
    let valid = 0;
    let missing = 0;
    let duplicate = 0;
    let dummy = 0;
    for (const u of allMobileUnits) {
      if (u.barcodeStatus === 'valid') valid += 1;
      else if (u.barcodeStatus === 'missing') missing += 1;
      else if (u.barcodeStatus === 'duplicate') duplicate += 1;
      else dummy += 1;
    }
    return {
      total: allMobileUnits.length,
      valid,
      eligible: missing + duplicate + dummy,
      missing,
      duplicate,
      dummy,
    };
  }, [allMobileUnits]);

  const selectedUnits = useMemo(() => {
    const idSet = new Set(selectedIds);
    return groupedVariants
      .filter((g) => idSet.has(pickRepresentativeUnit(g).id))
      .map((g) => pickRepresentativeUnit(g));
  }, [groupedVariants, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = groupedVariants.map((g) => pickRepresentativeUnit(g).id);
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      const fSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !fSet.has(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
    }
  };

  const handleGenerateSingle = async (unit: MobileUnitRecord) => {
    setBusyId(unit.id);
    setFeedback(null);
    try {
      const res = await generateMobileBarcodeForUnit(unit.id);
      setFeedback({
        type: 'ok',
        text: res.updated
          ? `${t('Barcode generated')}: ${unit.productName} → ${res.barcode}`
          : `${unit.productName}: ${res.reason}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to generate barcode.') });
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateAllEligible = async () => {
    if (stats.eligible === 0) {
      setFeedback({ type: 'ok', text: t('All mobile products already have valid unique barcodes.') });
      return;
    }
    setBulkBusy(true);
    setFeedback(null);
    try {
      const res = await generateBarcodesForAllEligibleMobiles(activeBranchId);
      setFeedback({
        type: 'ok',
        text: `${t('Generated')}: ${res.generatedCount} · ${t('Existing valid preserved')}: ${res.skippedValidCount}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Bulk barcode generation failed.') });
    } finally {
      setBulkBusy(false);
    }
  };

  const triggerPrintUnits = (unitsToPrint: MobileUnitRecord[]) => {
    const printable = unitsToPrint.filter((u) => u.barcode && u.barcodeStatus !== 'missing' && u.barcodeStatus !== 'dummy');
    if (printable.length === 0) {
      setFeedback({
        type: 'err',
        text: t('Selected mobile product(s) do not have a valid barcode yet. Generate barcode first.'),
      });
      return;
    }
    flushSync(() => {
      setPrintBatchUnits(printable);
    });
    if (!printSheetRef.current) return;
    printElementInHiddenIframe(printSheetRef.current, {
      title: `Mobile-Barcodes-${printable.length}`,
      pageCss: 'size: 52mm 25mm; margin: 0;',
      dir: 'ltr',
    });
  };

  const statusBadge = (st: MobileBarcodeStatus) => {
    if (st === 'valid') {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="w-2.5 h-2.5" /> {t('Valid')}
        </span>
      );
    }
    if (st === 'missing') {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          <AlertTriangle className="w-2.5 h-2.5" /> {t('Missing')}
        </span>
      );
    }
    if (st === 'duplicate') {
      return (
        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
          <AlertTriangle className="w-2.5 h-2.5" /> {t('Duplicate')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
        <AlertTriangle className="w-2.5 h-2.5" /> {t('Dummy')}
      </span>
    );
  };

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-barcode="true">
      {/* Compact Barcode Summary Header */}
      <div className="grid grid-cols-4 gap-1.5">
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9.5px] font-bold uppercase text-slate-500">{t('Mobiles')}</div>
          <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">{stats.total}</div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9.5px] font-bold uppercase text-emerald-600">{t('Valid')}</div>
          <div className="text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">{stats.valid}</div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9.5px] font-bold uppercase text-amber-600">{t('Needs BC')}</div>
          <div className="text-sm font-black text-amber-700 dark:text-amber-400 tabular-nums">{stats.eligible}</div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9.5px] font-bold uppercase text-pink-600">{t('Selected')}</div>
          <div className="text-sm font-black text-pink-700 dark:text-pink-400 tabular-nums">{selectedIds.length}</div>
        </div>
      </div>

      {/* Search + Camera Scanner */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search mobile name, brand, model, IMEI, barcode, SKU...')}
            className="erp-m-input pl-10 pr-3"
          />
        </div>
        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="shrink-0 min-h-[44px] px-3.5 rounded-2xl bg-[#7D1747] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm erp-m-tap"
        >
          <Camera className="w-4 h-4" />
          {t('Scan')}
        </button>
      </div>

      {/* Filters Row (Status, Brand, Model, Stock) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="erp-m-input text-xs py-2"
        >
          <option value="all">{t('All Barcodes')} ({stats.total})</option>
          <option value="valid">{t('Valid Only')} ({stats.valid})</option>
          <option value="eligible">{t('Needs Barcode')} ({stats.eligible})</option>
          <option value="missing">{t('Missing')} ({stats.missing})</option>
          <option value="duplicate">{t('Duplicate')} ({stats.duplicate})</option>
        </select>
        <select
          value={brandFilter}
          onChange={(e) => {
            setBrandFilter(e.target.value);
            setModelFilter('ALL');
          }}
          className="erp-m-input text-xs py-2"
        >
          <option value="ALL">{t('All Brands')}</option>
          {brandOptions.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select
          value={modelFilter}
          onChange={(e) => setModelFilter(e.target.value)}
          className="erp-m-input text-xs py-2"
        >
          <option value="ALL">{t('All Models')}</option>
          {modelOptions.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value as any)}
          className="erp-m-input text-xs py-2"
        >
          <option value="all">{t('All Units')}</option>
          <option value="available">{t('Available Stock Only')}</option>
        </select>
      </div>

      {/* Bulk Actions + Print Options */}
      <div className="erp-m-card p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSelectAllFiltered}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-bold flex items-center gap-1"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {t('Select Filtered')} ({groupedVariants.length})
            </button>
            <button
              type="button"
              disabled={bulkBusy || stats.eligible === 0}
              onClick={handleGenerateAllEligible}
              className="px-2.5 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {bulkBusy ? t('Generating...') : `${t('Generate Missing')} (${stats.eligible})`}
            </button>
          </div>

          <button
            type="button"
            disabled={selectedUnits.length === 0 && groupedVariants.length === 0}
            onClick={() =>
              triggerPrintUnits(
                selectedUnits.length > 0
                  ? selectedUnits
                  : groupedVariants.map((g) => pickRepresentativeUnit(g))
              )
            }
            className="px-3 py-1.5 rounded-xl bg-[#7D1747] hover:bg-[#641139] disabled:opacity-40 text-white text-[11px] font-black flex items-center gap-1.5 shadow-sm"
          >
            <Printer className="w-3.5 h-3.5" />
            {selectedUnits.length > 0
              ? `${t('Print Selected')} (${selectedUnits.length})`
              : `${t('Print Filtered')} (${groupedVariants.length})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={includeImeiOnPrint}
              onChange={(e) => setIncludeImeiOnPrint(e.target.checked)}
              className="rounded border-slate-300"
            />
            {t('Show IMEI on Label')}
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={includePriceOnPrint}
              onChange={(e) => setIncludePriceOnPrint(e.target.checked)}
              className="rounded border-slate-300"
            />
            {t('Show Selling Price')}
          </label>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="ml-auto text-rose-600 dark:text-rose-400 font-bold"
            >
              {t('Clear Selection')}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3 py-2 rounded-xl text-xs font-bold border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Grouped Mobile Products Barcode List (1 card per product variant with combined count) */}
      {pagedGroups.length === 0 ? (
        <div className="erp-m-card p-8 text-center space-y-1.5">
          <Barcode className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
            {t('No Mobile Products Found')}
          </div>
          <p className="text-[11px] text-slate-500">
            {t('Adjust search or filters to view real mobile products in this branch.')}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {pagedGroups.map((grp) => {
            const u = pickRepresentativeUnit(grp);
            const grpStatus = getGroupBarcodeStatus(grp);
            const isSelected = selectedIds.includes(u.id);
            const specText = [grp.ram, grp.storage, grp.color].filter(Boolean).join(' · ');
            const imeiCount = grp.units.filter((x) => Boolean(x.imei1)).length;
            const displayBarcode = grp.primaryBarcode || u.barcode;
            const needsGenerateUnit = grp.units.find((x) => x.barcodeStatus !== 'valid');
            return (
              <div
                key={grp.variantKey}
                className={`erp-m-card p-3 space-y-2 transition ${
                  isSelected ? 'ring-2 ring-[#7D1747]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleSelect(u.id)}
                    className="flex items-start gap-2 text-left min-w-0 flex-1"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#7D1747] shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 dark:text-white leading-snug break-words">
                        {grp.productName}
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        {grp.brand} · {grp.model}
                        {specText ? ` · ${specText}` : ''}
                      </div>
                    </div>
                  </button>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {statusBadge(grpStatus)}
                    <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                      {t('Avail')}: <strong className="text-emerald-700 dark:text-emerald-400">{grp.availableStock}</strong>
                      {grp.totalUnits !== grp.availableStock ? (
                        <span className="text-slate-400"> / {grp.totalUnits}</span>
                      ) : null}
                    </span>
                  </div>
                </div>

                {/* Real Mapping Details */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2 tabular-nums">
                  <div>
                    <span className="text-slate-500">Barcode: </span>
                    <strong className="text-slate-900 dark:text-white">{displayBarcode || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">SKU: </span>
                    <span className="text-slate-800 dark:text-slate-200">{grp.sku || u.sku}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">IMEI: </span>
                    <strong className="text-slate-900 dark:text-white">
                      {imeiCount > 1 ? `${imeiCount} units` : u.imei1 || '—'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Branch: </span>
                    <span className="text-slate-800 dark:text-slate-200">{grp.branchName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Cost: </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      {isCostRevealed ? `${currency} ${grp.purchasePrice.toFixed(2)}` : MASKED_COST_TEXT}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Sell: </span>
                    <strong className="text-[#7D1747] dark:text-[#E9B7C8]">
                      {currency} {grp.sellingPrice.toFixed(2)}
                    </strong>
                  </div>
                </div>

                {/* Live Scanner-Compatible Barcode Preview + Row Actions */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="bg-white px-2 py-1 rounded-lg border border-slate-200 overflow-hidden max-w-[170px]">
                    {displayBarcode && grpStatus !== 'dummy' ? (
                      <BarcodeSvg value={displayBarcode} height={26} width={1.1} displayValue fontSize={9} />
                    ) : (
                      <span className="text-[10px] font-bold text-amber-700">{t('No Valid Barcode')}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {needsGenerateUnit && (
                      <button
                        type="button"
                        disabled={busyId === needsGenerateUnit.id}
                        onClick={() => handleGenerateSingle(needsGenerateUnit)}
                        className="px-2.5 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        {busyId === needsGenerateUnit.id ? '...' : t('Generate')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!displayBarcode || grpStatus === 'missing' || grpStatus === 'dummy'}
                      onClick={() => triggerPrintUnits([u])}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Printer className="w-3 h-3" />
                      {t('Print')}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> {t('Prev')}
          </button>
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            {safePage} / {totalPages} ({groupedVariants.length})
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold flex items-center gap-1"
          >
            {t('Next')} <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Hidden Printable Multi-Barcode Sheet (Unified Arial Font + Scanner-Compatible Code128) */}
      <div className="hidden">
        <div ref={printSheetRef} dir="ltr" data-erp-print-surface="true" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
          {printBatchUnits.map((u) => (
            <div
              key={u.id}
              className="barcode-sticker"
              style={{
                width: '50mm',
                minHeight: '23mm',
                padding: '1.5mm',
                pageBreakAfter: 'always',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#ffffff',
                color: '#000000',
                fontFamily: 'Arial, Helvetica, sans-serif',
              }}
            >
              <div style={{ fontSize: '8.5px', fontWeight: 800, textAlign: 'center', lineHeight: 1.15 }}>
                {u.productName}
              </div>
              <div style={{ fontSize: '7.5px', fontWeight: 600, textAlign: 'center' }}>
                {u.brand} {u.model}
              </div>
              <BarcodeSvg value={u.barcode} height={32} width={1.3} displayValue fontSize={9} />
              {includeImeiOnPrint && u.imei1 && (
                <div style={{ fontSize: '7px', fontWeight: 700, textAlign: 'center' }}>
                  IMEI: {u.imei1}
                </div>
              )}
              {includePriceOnPrint && u.sellingPrice > 0 && (
                <div style={{ fontSize: '9px', fontWeight: 800, textAlign: 'center' }}>
                  {currency} {u.sellingPrice.toFixed(2)}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        keepStreamAlive
        onItemDetected={(detected) => {
          setQuery(detected.code || detected.nameEn || '');
          setIsScannerOpen(false);
        }}
      />
    </div>
  );
};
