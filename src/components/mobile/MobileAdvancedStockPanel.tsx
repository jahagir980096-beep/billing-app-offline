import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  Barcode,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Printer,
  RotateCcw,
  Search,
  Smartphone,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { BarcodeSvg } from '../BarcodeSvg';
import { UnifiedPrintFooter, UnifiedPrintHeader } from '../UnifiedPrintHeader';
import { printElementInHiddenIframe } from '../../utils/directPrint';
import { isAdminRole } from '../../services/security';
import {
  computeMobileStockCalculation,
  filterMobileUnits,
  getMobileUnitHistory,
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
  MobileUnitRecord,
} from '../../services/mobileWebStockService';

export type MobileAdvancedViewId =
  | 'complete'
  | 'available'
  | 'sold'
  | 'unsold'
  | 'low_stock'
  | 'out_of_stock'
  | 'damaged'
  | 'returned'
  | 'imei_wise'
  | 'barcode_wise'
  | 'brand_wise'
  | 'model_wise'
  | 'storage_wise'
  | 'color_wise'
  | 'branch_wise'
  | 'purchase_history'
  | 'sales_history'
  | 'adjustment_history'
  | 'movement_history'
  | 'valuation';

interface MobileAdvancedStockPanelProps {
  currentUser: EmployeeUser;
}

const VIEW_OPTIONS: Array<{ id: MobileAdvancedViewId; label: string }> = [
  { id: 'complete', label: '1. Complete Mobile Stock' },
  { id: 'available', label: '2. Available Mobile Stock' },
  { id: 'sold', label: '3. Sold Mobile List' },
  { id: 'unsold', label: '4. Unsold Mobile List' },
  { id: 'low_stock', label: '5. Low Stock List' },
  { id: 'out_of_stock', label: '6. Out of Stock List' },
  { id: 'damaged', label: '7. Damaged Mobile Stock' },
  { id: 'returned', label: '8. Returned Mobile Stock' },
  { id: 'imei_wise', label: '9. IMEI-wise Stock List' },
  { id: 'barcode_wise', label: '10. Barcode-wise Stock List' },
  { id: 'brand_wise', label: '11. Brand-wise Stock' },
  { id: 'model_wise', label: '12. Model-wise Stock' },
  { id: 'storage_wise', label: '13. Storage-wise Stock' },
  { id: 'color_wise', label: '14. Color-wise Stock' },
  { id: 'branch_wise', label: '15. Branch-wise Mobile Stock' },
  { id: 'purchase_history', label: '16. Purchase History' },
  { id: 'sales_history', label: '17. Sales History' },
  { id: 'adjustment_history', label: '18. Stock Adjustment History' },
  { id: 'movement_history', label: '19. Stock Movement History' },
  { id: 'valuation', label: '20. Stock Valuation Report' },
];

const PAGE_SIZE = 25;

export const MobileAdvancedStockPanel: React.FC<MobileAdvancedStockPanelProps> = ({
  currentUser,
}) => {
  const { t } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const currency = erpStore.settings.currency || 'QAR';
  const canSwitchBranch = isAdminRole(currentUser.role) || currentUser.role === 'supervisor';

  const [activeView, setActiveView] = useState<MobileAdvancedViewId>('complete');
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [storageFilter, setStorageFilter] = useState('ALL');
  const [colorFilter, setColorFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState<string>(erpStore.activeBranchId || 'ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minQty, setMinQty] = useState('');
  const [page, setPage] = useState(1);

  const [selectedUnit, setSelectedUnit] = useState<MobileUnitRecord | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [storeTick, setStoreTick] = useState(0);
  const reportPrintRef = useRef<HTMLDivElement>(null);
  const singleBarcodeRef = useRef<HTMLDivElement>(null);

  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const effectiveBranchId = canSwitchBranch
    ? branchFilter
    : erpStore.resolveCanonicalBranchId(currentUser.branchId || erpStore.activeBranchId);

  const allUnits = useMemo(
    () => getMobileUnitsForBranch(effectiveBranchId),
    [effectiveBranchId, storeTick]
  );

  const ledger = useMemo(
    () => computeMobileStockCalculation(effectiveBranchId),
    [effectiveBranchId, storeTick]
  );

  const filterLists = useMemo(() => {
    const brands = new Set<string>();
    const models = new Set<string>();
    const storages = new Set<string>();
    const colors = new Set<string>();
    for (const u of allUnits) {
      if (u.brand) brands.add(u.brand);
      if (u.model && (brandFilter === 'ALL' || u.brand === brandFilter)) models.add(u.model);
      if (u.storage) storages.add(u.storage);
      if (u.color) colors.add(u.color);
    }
    return {
      brands: Array.from(brands).sort(),
      models: Array.from(models).sort(),
      storages: Array.from(storages).sort(),
      colors: Array.from(colors).sort(),
    };
  }, [allUnits, brandFilter]);

  const mappedStatusFilter = useMemo(() => {
    if (
      activeView === 'available' ||
      activeView === 'sold' ||
      activeView === 'unsold' ||
      activeView === 'low_stock' ||
      activeView === 'out_of_stock' ||
      activeView === 'damaged' ||
      activeView === 'returned'
    ) {
      return activeView;
    }
    return 'all';
  }, [activeView]);

  const filteredUnits = useMemo(
    () =>
      filterMobileUnits(allUnits, {
        query,
        status: mappedStatusFilter,
        brand: brandFilter,
        model: modelFilter,
        storage: storageFilter,
        color: colorFilter,
        branchId: effectiveBranchId,
        purchaseDateFrom: dateFrom || undefined,
        purchaseDateTo: dateTo || undefined,
        minAvailableQty: minQty !== '' ? Number(minQty) : null,
      }),
    [allUnits, query, mappedStatusFilter, brandFilter, modelFilter, storageFilter, colorFilter, effectiveBranchId, dateFrom, dateTo, minQty]
  );

  const filteredVariants = useMemo(
    () => groupMobileUnitsByVariant(filteredUnits),
    [filteredUnits]
  );

  // Grouping summary for Brand / Model / Storage / Color / Branch views
  const groupedSummaryRows = useMemo(() => {
    if (!['brand_wise', 'model_wise', 'storage_wise', 'color_wise', 'branch_wise'].includes(activeView)) {
      return [];
    }
    const map = new Map<string, { label: string; total: number; available: number; sold: number; costValue: number; retailValue: number }>();
    for (const u of filteredUnits) {
      const key =
        activeView === 'brand_wise'
          ? u.brand || 'Unknown'
          : activeView === 'model_wise'
          ? `${u.brand} ${u.model}`.trim()
          : activeView === 'storage_wise'
          ? [u.ram, u.storage].filter(Boolean).join(' / ') || 'Unspecified'
          : activeView === 'color_wise'
          ? u.color || 'Unspecified'
          : u.branchName || u.branchId;
      const cur = map.get(key) || { label: key, total: 0, available: 0, sold: 0, costValue: 0, retailValue: 0 };
      cur.total += 1;
      if (u.availableStock > 0) {
        cur.available += 1;
        cur.costValue += u.purchasePrice;
        cur.retailValue += u.sellingPrice;
      }
      if (u.stockStatus === 'sold') cur.sold += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.available - a.available || a.label.localeCompare(b.label));
  }, [activeView, filteredUnits]);

  // Real Mobile Purchase, Sales, Adjustment & Movement History
  const txHistoryRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const inDateRange = (d?: string) => {
      const clean = (d || '').slice(0, 10);
      if (dateFrom && clean && clean < dateFrom) return false;
      if (dateTo && clean && clean > dateTo) return false;
      return true;
    };
    const isMobLine = (it: any, docType?: string) =>
      it.itemType === 'mobile' || it.recordCategory === 'mobile' || (docType === 'mobile' && !it.itemType);

    const rows: Array<{
      id: string;
      type: string;
      ref: string;
      date: string;
      party: string;
      product: string;
      imei: string;
      qty: number;
      amount: number;
    }> = [];

    if (activeView === 'purchase_history' || activeView === 'movement_history') {
      for (const p of erpStore.filterByBranch(erpStore.purchases || [], effectiveBranchId)) {
        if (p.isDeleted || p.status !== 'posted' || !inDateRange(p.purchaseDate)) continue;
        for (const it of p.items || []) {
          if (!isMobLine(it, p.type)) continue;
          const row = {
            id: `pur-${p.id}-${it.itemId || it.nameEn}`,
            type: 'PURCHASE (+)',
            ref: p.invoiceNumber,
            date: p.purchaseDate,
            party: p.partyName || 'Supplier',
            product: it.nameEn || `${it.brand || ''} ${it.model || ''}`.trim(),
            imei: it.imei1 || '—',
            qty: Number(it.quantity || 1),
            amount: Number(it.total || 0),
          };
          if (!q || `${row.ref} ${row.party} ${row.product} ${row.imei}`.toLowerCase().includes(q)) {
            rows.push(row);
          }
        }
      }
    }

    if (activeView === 'sales_history' || activeView === 'movement_history') {
      for (const s of erpStore.filterByBranch(erpStore.sales || [], effectiveBranchId)) {
        if (s.isDeleted || s.status !== 'posted' || !inDateRange(s.saleDate)) continue;
        for (const it of s.items || []) {
          if (!isMobLine(it, s.type)) continue;
          const row = {
            id: `sal-${s.id}-${it.itemId || it.nameEn}`,
            type: 'SALE (-)',
            ref: s.invoiceNumber,
            date: s.saleDate,
            party: s.customerName || 'Customer',
            product: it.nameEn || `${it.brand || ''} ${it.model || ''}`.trim(),
            imei: it.imei1 || '—',
            qty: -Number(it.quantity || 1),
            amount: Number(it.total || 0),
          };
          if (!q || `${row.ref} ${row.party} ${row.product} ${row.imei}`.toLowerCase().includes(q)) {
            rows.push(row);
          }
        }
      }
    }

    if (activeView === 'adjustment_history' || activeView === 'movement_history') {
      for (const adj of erpStore.filterByBranch(erpStore.stockAdjustments || [], effectiveBranchId)) {
        if ((adj as any).isDeleted || !inDateRange(adj.createdAt)) continue;
        if ((adj as any).itemType && (adj as any).itemType !== 'mobile') continue;
        const row = {
          id: `adj-${adj.id}`,
          type: 'ADJUSTMENT',
          ref: adj.id,
          date: (adj.createdAt || '').slice(0, 10),
          party: (adj as any).adjustedBy || 'Staff',
          product: (adj as any).itemName || adj.reason || 'Mobile Adjustment',
          imei: (adj as any).imei1 || '—',
          qty: Number((adj as any).quantityChange ?? (adj as any).difference ?? 0),
          amount: 0,
        };
        if (!q || `${row.ref} ${row.product} ${row.party}`.toLowerCase().includes(q)) {
          rows.push(row);
        }
      }
    }

    return rows.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [activeView, effectiveBranchId, query, dateFrom, dateTo, storeTick]);

  useEffect(() => {
    setPage(1);
  }, [activeView, query, brandFilter, modelFilter, storageFilter, colorFilter, effectiveBranchId, dateFrom, dateTo, minQty]);

  const isUnitLevelView =
    activeView === 'imei_wise' ||
    activeView === 'barcode_wise' ||
    activeView === 'sold' ||
    activeView === 'damaged' ||
    activeView === 'returned' ||
    /^\d{14,17}$/.test(query.trim());

  const isGroupedSummaryView = groupedSummaryRows.length > 0 || ['brand_wise', 'model_wise', 'storage_wise', 'color_wise', 'branch_wise'].includes(activeView);
  const isTxView = ['purchase_history', 'sales_history', 'adjustment_history', 'movement_history'].includes(activeView);

  const totalCount = isTxView
    ? txHistoryRows.length
    : isGroupedSummaryView
    ? groupedSummaryRows.length
    : isUnitLevelView
    ? filteredUnits.length
    : filteredVariants.length;

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const sliceStart = (safePage - 1) * PAGE_SIZE;

  const currentViewTitle = VIEW_OPTIONS.find((v) => v.id === activeView)?.label || 'Mobile Stock';

  const handleExportExcel = () => {
    let sheetRows: Record<string, any>[] = [];
    if (isTxView) {
      sheetRows = txHistoryRows.map((r) => ({
        Type: r.type,
        Ref: r.ref,
        Date: r.date,
        Party: r.party,
        Product: r.product,
        IMEI: r.imei,
        Qty: r.qty,
        Amount: r.amount,
      }));
    } else if (isGroupedSummaryView) {
      sheetRows = groupedSummaryRows.map((g) => ({
        Group: g.label,
        TotalUnits: g.total,
        AvailableStock: g.available,
        SoldUnits: g.sold,
        CostValue: isCostRevealed ? Number(g.costValue.toFixed(2)) : 'HIDDEN',
        RetailValue: Number(g.retailValue.toFixed(2)),
      }));
    } else if (isUnitLevelView) {
      sheetRows = filteredUnits.map((u) => ({
        ProductName: u.productName,
        Brand: u.brand,
        Model: u.model,
        RAM: u.ram,
        Storage: u.storage,
        Color: u.color,
        SKU: u.sku,
        Barcode: u.barcode,
        IMEI1: u.imei1,
        IMEI2: u.imei2,
        PurchasePrice: isCostRevealed ? u.purchasePrice : 'HIDDEN',
        SellingPrice: u.sellingPrice,
        Status: u.stockStatus,
        Branch: u.branchName,
        Supplier: u.supplierName,
        PurchaseDate: u.purchaseDate,
      }));
    } else {
      sheetRows = filteredVariants.map((v) => ({
        ProductName: v.productName,
        Brand: v.brand,
        Model: v.model,
        RAM: v.ram,
        Storage: v.storage,
        Color: v.color,
        SKU: v.sku,
        Barcode: v.primaryBarcode,
        AvailableStock: v.availableStock,
        SoldCount: v.soldCount,
        ReturnedCount: v.returnedCount,
        DamagedCount: v.damagedCount,
        PurchasePrice: isCostRevealed ? v.purchasePrice : 'HIDDEN',
        SellingPrice: v.sellingPrice,
        CostValuation: isCostRevealed ? Number(v.stockValue.toFixed(2)) : 'HIDDEN',
        RetailValuation: Number(v.retailValue.toFixed(2)),
        Branch: v.branchName,
      }));
    }
    const ws = XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ Notice: 'No records' }]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mobile Stock');
    XLSX.writeFile(wb, `Billing-App-Mobile-${activeView}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handlePrintReport = () => {
    if (!reportPrintRef.current) return;
    printElementInHiddenIframe(reportPrintRef.current, {
      title: `Mobile-Stock-${activeView}`,
      pageCss: 'size: A4 portrait; margin: 10mm;',
      dir: 'ltr',
    });
  };

  const selectedUnitHistory = useMemo(
    () => (selectedUnit ? getMobileUnitHistory(selectedUnit) : null),
    [selectedUnit]
  );

  const resetFilters = () => {
    setQuery('');
    setBrandFilter('ALL');
    setModelFilter('ALL');
    setStorageFilter('ALL');
    setColorFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setMinQty('');
  };

  return (
    <div className="space-y-3" data-erp-mobile-advanced-stock="true">
      {/* Compact Stock Ledger Summary (Exact Synchronized Calculation) */}
      <div className="grid grid-cols-4 gap-1.5">
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9px] font-bold uppercase text-emerald-600">{t('Available')}</div>
          <div className="text-sm font-black text-emerald-700 dark:text-emerald-400 tabular-nums">{ledger.availableStock}</div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9px] font-bold uppercase text-indigo-600">{t('Sold')}</div>
          <div className="text-sm font-black text-indigo-700 dark:text-indigo-400 tabular-nums">{ledger.soldStock}</div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9px] font-bold uppercase text-amber-600">{t('Low/Out')}</div>
          <div className="text-sm font-black text-amber-700 dark:text-amber-400 tabular-nums">
            {ledger.lowStockModels}/{ledger.outOfStockModels}
          </div>
        </div>
        <div className="erp-m-card p-2 text-center">
          <div className="text-[9px] font-bold uppercase text-slate-500">{t('Value')}</div>
          <div className="text-[11px] font-black text-slate-900 dark:text-white tabular-nums truncate">
            {isCostRevealed ? `${currency} ${ledger.totalCostValuation.toFixed(0)}` : MASKED_COST_TEXT}
          </div>
        </div>
      </div>

      {/* 20 Advanced Stock Options Selector + Print & Excel */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          value={activeView}
          onChange={(e) => setActiveView(e.target.value as MobileAdvancedViewId)}
          className="erp-m-input flex-1 min-w-[180px] text-xs font-bold py-2"
          aria-label={t('Mobile Stock View')}
        >
          {VIEW_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handlePrintReport}
          className="px-2.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-[11px] font-bold flex items-center gap-1"
          title={t('Print Report')}
        >
          <Printer className="w-3.5 h-3.5" /> {t('Print')}
        </button>
        <button
          type="button"
          onClick={handleExportExcel}
          className="px-2.5 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"
          title={t('Export Excel')}
        >
          <Download className="w-3.5 h-3.5" /> Excel
        </button>
      </div>

      {/* Search + Camera Scanner + Filter Toggle */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search mobile, brand, model, IMEI, barcode, SKU, RAM/Storage...')}
            className="erp-m-input pl-9 pr-3 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={() => setIsScannerOpen(true)}
          className="shrink-0 w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shadow-sm"
          title={t('Scan Barcode / IMEI')}
        >
          <Camera className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          className={`shrink-0 h-10 px-2.5 rounded-xl border text-xs font-bold flex items-center gap-1 ${
            showFilters
              ? 'bg-indigo-600 border-indigo-600 text-white'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Collapsible Advanced Stock Filters */}
      {showFilters && (
        <div className="erp-m-card p-3 space-y-2 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <select value={brandFilter} onChange={(e) => { setBrandFilter(e.target.value); setModelFilter('ALL'); }} className="erp-m-input text-xs py-1.5">
              <option value="ALL">{t('All Brands')}</option>
              {filterLists.brands.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <select value={modelFilter} onChange={(e) => setModelFilter(e.target.value)} className="erp-m-input text-xs py-1.5">
              <option value="ALL">{t('All Models')}</option>
              {filterLists.models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={storageFilter} onChange={(e) => setStorageFilter(e.target.value)} className="erp-m-input text-xs py-1.5">
              <option value="ALL">{t('All Storage')}</option>
              {filterLists.storages.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={colorFilter} onChange={(e) => setColorFilter(e.target.value)} className="erp-m-input text-xs py-1.5">
              <option value="ALL">{t('All Colors')}</option>
              {filterLists.colors.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {canSwitchBranch && (
              <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="erp-m-input text-xs py-1.5">
                <option value="ALL">{t('All Branches')}</option>
                {erpStore.branches.filter((b) => !b.isDeleted).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            )}
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="erp-m-input text-xs py-1.5" title={t('Purchase Date From')} />
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="erp-m-input text-xs py-1.5" title={t('Purchase Date To')} />
            <input type="number" min="0" value={minQty} onChange={(e) => setMinQty(e.target.value)} placeholder={t('Min Avail Qty')} className="erp-m-input text-xs py-1.5" />
          </div>
          <div className="flex justify-between items-center pt-1">
            <span className="text-[10.5px] text-slate-500">
              {t('Open')}: {ledger.openingStock} · {t('Pur')}: +{ledger.totalPurchase} · {t('Pur Ret')}: -{ledger.purchaseReturn} · {t('Sales')}: -{ledger.totalSales} · {t('Ret')}: +{ledger.salesReturn}
            </span>
            <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600">
              <RotateCcw className="w-3 h-3" /> {t('Reset')}
            </button>
          </div>
        </div>
      )}

      {/* Main Content List (Duplicate-Free Variants / IMEI Units / Grouped Summary / History) */}
      {totalCount === 0 ? (
        <div className="erp-m-card p-8 text-center space-y-1">
          <Smartphone className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{t('No Mobile Stock Records')}</div>
          <div className="text-[11px] text-slate-500">{t('Clear search or change view filter to see all real mobile records.')}</div>
        </div>
      ) : isTxView ? (
        <div className="space-y-1.5">
          {txHistoryRows.slice(sliceStart, sliceStart + PAGE_SIZE).map((r) => (
            <div key={r.id} className="erp-m-card p-3 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-black text-slate-900 dark:text-white truncate">{r.product}</div>
                <div className="text-[10.5px] text-slate-500 tabular-nums">
                  {r.type} · {r.ref} · {r.date} · {r.party}
                  {r.imei !== '—' ? ` · IMEI: ${r.imei}` : ''}
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className={`font-black ${r.qty >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {r.qty >= 0 ? `+${r.qty}` : r.qty}
                </div>
                {r.amount > 0 && <div className="text-[10.5px] font-bold text-slate-600">{currency} {r.amount.toFixed(2)}</div>}
              </div>
            </div>
          ))}
        </div>
      ) : isGroupedSummaryView ? (
        <div className="space-y-1.5">
          {groupedSummaryRows.slice(sliceStart, sliceStart + PAGE_SIZE).map((g) => (
            <div key={g.label} className="erp-m-card p-3 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-black text-slate-900 dark:text-white truncate">{g.label}</div>
                <div className="text-[10.5px] text-slate-500 tabular-nums">
                  {t('Total')}: {g.total} · {t('Sold')}: {g.sold} · {t('Retail')}: {currency} {g.retailValue.toFixed(2)}
                </div>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">{g.available} {t('Avail')}</div>
                <div className="text-[10px] text-slate-500">
                  {isCostRevealed ? `${currency} ${g.costValue.toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : isUnitLevelView ? (
        <div className="space-y-1.5">
          {filteredUnits.slice(sliceStart, sliceStart + PAGE_SIZE).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => setSelectedUnit(u)}
              className="w-full text-left erp-m-card p-3 space-y-1 hover:ring-1 hover:ring-[#0F766E] transition"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 dark:text-white truncate">{u.productName}</div>
                  <div className="text-[10.5px] text-slate-500">
                    {u.brand} · {u.model} {[u.ram, u.storage, u.color].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                  u.availableStock > 0
                    ? 'bg-emerald-100 text-emerald-700'
                    : u.stockStatus === 'sold'
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-rose-100 text-rose-700'
                }`}>
                  {u.stockStatus}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
                <span>IMEI: <strong>{u.imei1 || '—'}</strong> · BC: <strong>{u.barcode || '—'}</strong></span>
                <strong className="text-[#0F766E] dark:text-[#99F6E4]">{currency} {u.sellingPrice.toFixed(2)}</strong>
              </div>
            </button>
          ))}
        </div>
      ) : (
        /* Duplicate-Free Variant List (Complete / Available / Unsold / Low / Out / Valuation) */
        <div className="space-y-2">
          {filteredVariants.slice(sliceStart, sliceStart + PAGE_SIZE).map((v) => (
            <button
              key={v.variantKey}
              type="button"
              onClick={() => setSelectedUnit(v.units[0])}
              className="w-full text-left erp-m-card p-3 space-y-1.5 hover:ring-1 hover:ring-[#0F766E] transition"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 dark:text-white leading-snug">{v.productName}</div>
                  <div className="text-[10.5px] text-slate-500">
                    {v.brand} · {v.model} {[v.ram, v.storage, v.color].filter(Boolean).join(' · ')} · {v.branchName}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    v.availableStock > 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                  }`}>
                    {t('Avail')}: {v.availableStock}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
                <span>
                  BC: <strong>{v.primaryBarcode || '—'}</strong> · {t('Sold')}: {v.soldCount} · {t('Units')}: {v.totalUnits}
                </span>
                <span>
                  {isCostRevealed && <span className="mr-2 text-slate-500">Cost: {currency} {v.purchasePrice.toFixed(2)}</span>}
                  <strong className="text-[#0F766E] dark:text-[#99F6E4]">{currency} {v.sellingPrice.toFixed(2)}</strong>
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold flex items-center gap-1">
            <ChevronLeft className="w-3.5 h-3.5" /> {t('Prev')}
          </button>
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            {safePage} / {totalPages} ({totalCount})
          </span>
          <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold flex items-center gap-1">
            {t('Next')} <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Full Mobile Product Details Modal (All 19 Real Fields + Real Purchase & Sales History + Print Barcode) */}
      {selectedUnit &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3">
            <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                <div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">{selectedUnit.productName}</div>
                  <div className="text-[11px] text-slate-500">{selectedUnit.brand} · {selectedUnit.model} · {selectedUnit.branchName}</div>
                </div>
                <button type="button" onClick={() => setSelectedUnit(null)} className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-950/70 rounded-xl p-3 tabular-nums">
                <div><span className="text-slate-500">SKU:</span> <strong>{selectedUnit.sku}</strong></div>
                <div><span className="text-slate-500">Barcode:</span> <strong>{selectedUnit.barcode || '—'}</strong></div>
                <div><span className="text-slate-500">IMEI 1:</span> <strong>{selectedUnit.imei1 || '—'}</strong></div>
                <div><span className="text-slate-500">IMEI 2:</span> <strong>{selectedUnit.imei2 || '—'}</strong></div>
                <div><span className="text-slate-500">RAM:</span> <strong>{selectedUnit.ram || '—'}</strong></div>
                <div><span className="text-slate-500">Storage:</span> <strong>{selectedUnit.storage || '—'}</strong></div>
                <div><span className="text-slate-500">Color:</span> <strong>{selectedUnit.color || '—'}</strong></div>
                <div><span className="text-slate-500">Status:</span> <strong className="uppercase">{selectedUnit.stockStatus}</strong></div>
                <div><span className="text-slate-500">Available Qty:</span> <strong className="text-emerald-600">{selectedUnit.variantAvailableStock}</strong></div>
                <div><span className="text-slate-500">Supplier:</span> <strong>{selectedUnit.supplierName}</strong></div>
                <div><span className="text-slate-500">Purchase Date:</span> <strong>{selectedUnit.purchaseDate || '—'}</strong></div>
                <div><span className="text-slate-500">Branch:</span> <strong>{selectedUnit.branchName}</strong></div>
                <div><span className="text-slate-500">Purchase Price:</span> <strong>{isCostRevealed ? `${currency} ${selectedUnit.purchasePrice.toFixed(2)}` : MASKED_COST_TEXT}</strong></div>
                <div><span className="text-slate-500">Selling Price:</span> <strong className="text-[#0F766E] dark:text-[#99F6E4]">{currency} {selectedUnit.sellingPrice.toFixed(2)}</strong></div>
              </div>

              {selectedUnit.barcode && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-slate-200">
                  <div ref={singleBarcodeRef} data-erp-print-surface="true" className="bg-white text-black p-1 text-center" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
                    <div className="text-[9px] font-bold">{selectedUnit.productName}</div>
                    <BarcodeSvg value={selectedUnit.barcode} height={30} width={1.2} displayValue fontSize={9} />
                    {selectedUnit.imei1 && <div className="text-[8px]">IMEI: {selectedUnit.imei1}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!singleBarcodeRef.current) return;
                      printElementInHiddenIframe(singleBarcodeRef.current, {
                        title: `Barcode-${selectedUnit.barcode}`,
                        pageCss: 'size: 50mm 25mm; margin: 1mm;',
                        dir: 'ltr',
                      });
                    }}
                    className="px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-black flex items-center gap-1.5"
                  >
                    <Barcode className="w-4 h-4" /> {t('Print Barcode')}
                  </button>
                </div>
              )}

              {/* Real Purchase & Sales History */}
              {selectedUnitHistory && (
                <div className="space-y-2 text-xs">
                  <div>
                    <div className="font-black text-slate-700 dark:text-slate-300 mb-1">
                      {t('Purchase History')} ({selectedUnitHistory.purchases.length})
                    </div>
                    {selectedUnitHistory.purchases.length === 0 ? (
                      <div className="text-[11px] text-slate-500">{t('No purchase invoices linked yet.')}</div>
                    ) : (
                      <div className="space-y-1">
                        {selectedUnitHistory.purchases.slice(0, 5).map((p) => (
                          <div key={p.id} className="flex justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 tabular-nums">
                            <span>{p.invoiceNumber} · {p.date} · {p.supplier}</span>
                            <strong>+{p.qty}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="font-black text-slate-700 dark:text-slate-300 mb-1">
                      {t('Sales History')} ({selectedUnitHistory.sales.length})
                    </div>
                    {selectedUnitHistory.sales.length === 0 ? (
                      <div className="text-[11px] text-slate-500">{t('No sales invoices linked yet.')}</div>
                    ) : (
                      <div className="space-y-1">
                        {selectedUnitHistory.sales.slice(0, 5).map((s) => (
                          <div key={s.id} className="flex justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 tabular-nums">
                            <span>{s.invoiceNumber} · {s.date} · {s.customer}</span>
                            <strong>{currency} {s.total.toFixed(2)}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Hidden Printable Unified Report Sheet */}
      <div className="hidden">
        <div ref={reportPrintRef} data-erp-print-surface="true" className="erp-common-print-doc p-4">
          <UnifiedPrintHeader
            branchId={effectiveBranchId}
            documentTitle={`MOBILE STOCK REPORT — ${currentViewTitle}`}
            subtitle={`Available: ${ledger.availableStock} | Sold: ${ledger.soldStock} | Cost Value: ${isCostRevealed ? `${currency} ${ledger.totalCostValuation.toFixed(2)}` : 'HIDDEN'}`}
          />
          <table className="erp-common-table">
            <thead>
              <tr>
                <th>Product / Group</th>
                <th>Brand / Model</th>
                <th>Barcode / IMEI</th>
                <th style={{ textAlign: 'right' }}>Avail</th>
                <th style={{ textAlign: 'right' }}>Price</th>
              </tr>
            </thead>
            <tbody>
              {filteredVariants.slice(0, 200).map((v) => (
                <tr key={v.variantKey}>
                  <td>{v.productName}</td>
                  <td>{v.brand} {v.model}</td>
                  <td>{v.primaryBarcode || '—'}</td>
                  <td style={{ textAlign: 'right' }}>{v.availableStock}</td>
                  <td style={{ textAlign: 'right' }}>{currency} {v.sellingPrice.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <UnifiedPrintFooter branchId={effectiveBranchId} noteText="Mobile Web Advanced Stock Report" />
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
