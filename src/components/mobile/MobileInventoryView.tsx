import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  ClipboardCheck,
  History,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, ModuleId } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { isReadOnlySupervisor } from '../../services/security';
import { BarcodeScannerModal } from '../BarcodeScannerModal';
import { UnifiedAddProductModal } from '../UnifiedAddProductModal';
import { MobileAdvancedStockPanel } from './MobileAdvancedStockPanel';
import { cleanDisplayColor } from '../../utils/productSpecFormat';
import {
  getMobileUnitsForBranch,
  groupMobileUnitsByVariant,
} from '../../services/mobileWebStockService';

export interface MobileInventoryViewProps {
  currentUser: EmployeeUser;
  onNavigate: (moduleId: ModuleId) => void;
}

interface UnifiedStockCardItem {
  id: string;
  kind: 'mobile' | 'watch' | 'accessory';
  name: string;
  brand: string;
  category: string;
  sku: string;
  barcode: string;
  imei?: string;
  qty: number;
  minStock: number;
  purchasePrice: number;
  sellingPrice: number;
  imageUrl?: string;
  specs?: string;
}

export const MobileInventoryView: React.FC<MobileInventoryViewProps> = ({
  currentUser,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId = erpStore.activeBranchId;

  const [subTab, setSubTab] = useState<'mobile_stock' | 'stock' | 'checking' | 'history' | 'adjustments'>('mobile_stock');
  const [query, setQuery] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | 'mobile' | 'watch' | 'accessory' | 'low'>('all');
  const [selectedItem, setSelectedItem] = useState<UnifiedStockCardItem | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [storeTick, setStoreTick] = useState(0);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const stockItems = useMemo<UnifiedStockCardItem[]>(() => {
    const list: UnifiedStockCardItem[] = [];
    const mobileVariants = groupMobileUnitsByVariant(getMobileUnitsForBranch(activeBranchId));
    mobileVariants
      .filter((v) => v.availableStock > 0)
      .forEach((v) => {
        const firstUnit = v.units.find((u) => u.availableStock > 0) || v.units[0];
        list.push({
          id: firstUnit.id,
          kind: 'mobile',
          name: v.productName,
          brand: v.brand || '—',
          category: t('Mobiles'),
          sku: v.sku,
          barcode: v.primaryBarcode || firstUnit.imei1 || '—',
          imei: v.units.filter((u) => u.availableStock > 0 && u.imei1).map((u) => u.imei1).join(', ') || undefined,
          qty: v.availableStock,
          minStock: Math.max(1, Number(erpStore.settings.lowStockThresholdDefault || 2)),
          purchasePrice: v.purchasePrice,
          sellingPrice: v.sellingPrice,
          imageUrl: firstUnit.raw.imageUrl,
          specs: [v.ram, v.storage, v.color].filter(Boolean).join(' · '),
        });
      });

    erpStore
      .filterByBranch(erpStore.watches, activeBranchId)
      .filter((w) => !w.isDeleted && Number(w.stock || 0) > 0)
      .forEach((w) => {
        list.push({
          id: w.id,
          kind: 'watch',
          name: `${w.brand || ''} ${w.model || ''}`.trim() || w.nameEn || 'Watch',
          brand: w.brand || '—',
          category: t('Watches'),
          sku: w.itemCode || w.id,
          barcode: w.barcode || w.serialNumber || '—',
          imei: w.serialNumber,
          qty: Math.max(0, Number(w.stock || 0)),
          minStock: 1,
          purchasePrice: Number(w.purchasePrice || 0),
          sellingPrice: Number(w.sellingPrice || 0),
          imageUrl: w.imageUrl,
          specs: [cleanDisplayColor(w.color), w.storage].filter(Boolean).join(' · '),
        });
      });

    erpStore.filterByBranch(erpStore.accessories, activeBranchId)
      .filter((a) => !a.isDeleted)
      .forEach((a) => {
      list.push({
        id: a.id,
        kind: 'accessory',
        name: a.nameEn || 'Accessory',
        brand: a.brand || '—',
        category: a.category || t('Accessories'),
        sku: a.sku || a.id,
        barcode: a.barcode || '—',
        qty: Math.max(0, Number(a.stock || 0)),
        minStock: Math.max(1, Number(a.minStockAlert || 2)),
        purchasePrice: Number(a.purchasePrice || 0),
        sellingPrice: Number(a.sellingPrice || 0),
        imageUrl: a.imageUrl,
        specs: [cleanDisplayColor(a.color), a.modelCompatibility].filter(Boolean).join(' · '),
      });
    });

    return list;
  }, [activeBranchId, t, storeTick]);

  const filteredStock = useMemo(() => {
    const q = query.trim().toLowerCase();
    return stockItems
      .filter((it) => {
        if (filterKind === 'low' && it.qty > it.minStock) return false;
        if (filterKind !== 'all' && filterKind !== 'low' && it.kind !== filterKind) return false;
        if (!q) return true;
        return (
          it.name.toLowerCase().includes(q) ||
          it.brand.toLowerCase().includes(q) ||
          it.sku.toLowerCase().includes(q) ||
          it.barcode.toLowerCase().includes(q) ||
          (it.imei || '').toLowerCase().includes(q) ||
          (it.specs || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [filterKind, query, stockItems]);

  const stockAdjustments = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.stockAdjustments, activeBranchId)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .slice(0, 30),
    [activeBranchId, storeTick]
  );

  const stockCheckSessions = useMemo(
    () =>
      erpStore
        .filterByBranch(erpStore.stockCheckSessions, activeBranchId)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .slice(0, 20),
    [activeBranchId, storeTick]
  );

  const stockMovements = useMemo(() => {
    const rows: Array<{ id: string; title: string; ref: string; date: string; qtyDelta: string; isIn: boolean }> = [];
    erpStore
      .filterByBranch(erpStore.purchases, activeBranchId)
      .filter((p) => p.status === 'posted' && !p.isDeleted)
      .slice(0, 20)
      .forEach((p) => {
        const qty = (p.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
        rows.push({
          id: `in-${p.id}`,
          title: p.partyName || t('Purchase'),
          ref: p.invoiceNumber,
          date: p.purchaseDate,
          qtyDelta: `+${qty}`,
          isIn: true,
        });
      });
    erpStore
      .filterByBranch(erpStore.sales, activeBranchId)
      .filter((s) => s.status === 'posted')
      .slice(0, 20)
      .forEach((s) => {
        const qty = (s.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0);
        rows.push({
          id: `out-${s.id}`,
          title: s.customerName || t('Sale'),
          ref: s.invoiceNumber,
          date: s.saleDate,
          qtyDelta: `-${qty}`,
          isIn: false,
        });
      });
    return rows.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 35);
  }, [activeBranchId, t, storeTick]);

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-inventory="true">
      {/* Quick Add Product bar for all non-read-only staff (Admin, Manager, Branch Staff, Salesman) */}
      {!isReadOnly && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setShowAddProductModal(true)}
            className="px-3 py-1.5 rounded-xl bg-[#7D1747] hover:bg-[#641139] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm erp-m-tap"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Add Product')}</span>
          </button>
        </div>
      )}

      {/* Sub-module Tabs: Mobile Stock | All Stock | Check | History | Adjust */}
      <div className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
        {(
          [
            { id: 'mobile_stock', label: t('Mobiles'), icon: Package },
            { id: 'stock', label: t('All'), icon: Boxes },
            { id: 'checking', label: t('Check'), icon: ClipboardCheck },
            { id: 'history', label: t('History'), icon: History },
            { id: 'adjustments', label: t('Adjust'), icon: SlidersHorizontal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[38px] rounded-xl text-[10.5px] font-extrabold flex items-center justify-center gap-1 erp-m-tap ${
                subTab === tab.id
                  ? 'bg-[#7D1747] text-white shadow-sm'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {subTab === 'mobile_stock' && <MobileAdvancedStockPanel currentUser={currentUser} />}

      {subTab === 'stock' && (
        <>
          {/* Search + Barcode Scan */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search product, SKU, barcode, IMEI...')}
                className="erp-m-input pl-10 pr-3"
              />
            </div>
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              aria-label={t('Scan Barcode')}
              className="shrink-0 w-11 h-11 rounded-2xl bg-[#7D1747] text-white flex items-center justify-center shadow-sm erp-m-tap"
            >
              <Barcode className="w-5 h-5" />
            </button>
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar pb-0.5">
            {(
              [
                { id: 'all', label: `${t('All')} (${stockItems.length})` },
                { id: 'mobile', label: t('Mobiles') },
                { id: 'watch', label: t('Watches') },
                { id: 'accessory', label: t('Accessories') },
                { id: 'low', label: t('Low Stock') },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterKind(f.id)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold erp-m-tap ${
                  filterKind === f.id
                    ? 'bg-[#7D1747] text-white'
                    : 'erp-m-card text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Stock Cards */}
          <div className="space-y-2.5">
            {filteredStock.length === 0 ? (
              <div className="erp-m-card p-6 text-center text-xs text-slate-500">
                {t('No matching stock items found.')}
              </div>
            ) : (
              filteredStock.map((item) => {
                const statusBadge =
                  item.qty <= 0
                    ? { label: t('Out of Stock'), cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300' }
                    : item.qty <= item.minStock
                    ? { label: `${t('Low')}: ${item.qty}`, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' }
                    : { label: `${t('Qty')}: ${item.qty}`, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' };

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className="erp-m-card erp-m-tap w-full p-3 flex items-center gap-3 text-left"
                  >
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="w-14 h-14 rounded-2xl object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[#7D1747] dark:text-[#E9B7C8] shrink-0">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1">
                          {item.name}
                        </div>
                        <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge.cls}`}>
                          {statusBadge.label}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.brand} · {item.category}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400 ltr-keep truncate">
                        SKU: {item.sku} · {item.barcode}
                      </div>
                      <div className="flex items-center justify-between mt-1.5 text-[11px] font-mono ltr-keep">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t('Cost')}: {isCostRevealed ? `${currency} ${item.purchasePrice.toFixed(2)}` : MASKED_COST_TEXT}
                        </span>
                        <span className="font-black text-[#7D1747] dark:text-[#E9B7C8]">
                          {t('Sell')}: {currency} {item.sellingPrice.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </>
      )}

      {subTab === 'checking' && (
        <div className="space-y-2.5">
          <div className="erp-m-card p-3.5 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">{t('Physical Stock Checking')}</h4>
              <p className="text-[11px] text-slate-500">{stockCheckSessions.length} {t('sessions')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock_checking')}
              className="px-3 py-2 rounded-xl bg-[#7D1747] text-white text-xs font-bold erp-m-tap"
            >
              {t('Open Full Session')}
            </button>
          </div>
          {stockCheckSessions.length === 0 ? (
            <div className="erp-m-card p-6 text-center text-xs text-slate-500">
              {t('No stock checking sessions found for this branch.')}
            </div>
          ) : (
            stockCheckSessions.map((s) => (
              <div key={s.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white font-mono ltr-keep">
                    {s.sessionNumber}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    {s.branchName} · {s.status}
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-300">
                  {s.items?.length || 0} {t('items')}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="space-y-2">
          {stockMovements.length === 0 ? (
            <div className="erp-m-card p-6 text-center text-xs text-slate-500">
              {t('No recent stock movements recorded.')}
            </div>
          ) : (
            stockMovements.map((m) => (
              <div key={m.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{m.title}</div>
                  <div className="text-[10.5px] font-mono text-slate-500 ltr-keep">
                    {m.ref} · {m.date}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-black font-mono ltr-keep ${
                    m.isIn
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  {m.qtyDelta}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'adjustments' && (
        <div className="space-y-2.5">
          <div className="erp-m-card p-3.5 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">{t('Stock Adjustments')}</h4>
              <p className="text-[11px] text-slate-500">{stockAdjustments.length} {t('records')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock_adjustments')}
              className="px-3 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold erp-m-tap"
            >
              {t('Record Adjustment')}
            </button>
          </div>
          {stockAdjustments.length === 0 ? (
            <div className="erp-m-card p-6 text-center text-xs text-slate-500">
              {t('No stock adjustments recorded for this branch.')}
            </div>
          ) : (
            stockAdjustments.map((adj) => (
              <div key={adj.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                    <span className="truncate">{adj.itemLabel}</span>
                  </div>
                  <div className="text-[10.5px] text-slate-500 truncate mt-0.5">
                    {adj.reason} · {(adj.createdAt || '').slice(0, 10)}
                  </div>
                </div>
                <span className="text-xs font-mono font-black text-rose-600 ltr-keep shrink-0">
                  {adj.quantityChange}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Product Detail Bottom Sheet */}
      {selectedItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setSelectedItem(null)}>
            <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {selectedItem.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80">
                    <div className="text-[10px] text-slate-500">{t('Available Stock')}</div>
                    <div className="text-base font-black font-mono text-emerald-600 ltr-keep">{selectedItem.qty}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80">
                    <div className="text-[10px] text-slate-500">{t('Selling Price')}</div>
                    <div className="text-base font-black font-mono text-[#7D1747] dark:text-[#E9B7C8] ltr-keep">
                      {currency} {selectedItem.sellingPrice.toFixed(2)}
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="flex justify-between"><span className="text-slate-500">{t('Brand')}:</span><strong>{selectedItem.brand}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">{t('Category')}:</span><strong>{selectedItem.category}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">SKU:</span><strong className="font-mono ltr-keep">{selectedItem.sku}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">{t('Barcode')}:</span><strong className="font-mono ltr-keep">{selectedItem.barcode}</strong></div>
                  {selectedItem.imei && (
                    <div className="flex justify-between"><span className="text-slate-500">IMEI / Serial:</span><strong className="font-mono ltr-keep">{selectedItem.imei}</strong></div>
                  )}
                  {selectedItem.specs && (
                    <div className="flex justify-between"><span className="text-slate-500">{t('Specs')}:</span><strong>{selectedItem.specs}</strong></div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('Purchase Cost')}:</span>
                    <strong className="font-mono ltr-keep">
                      {isCostRevealed ? `${currency} ${selectedItem.purchasePrice.toFixed(2)}` : MASKED_COST_TEXT}
                    </strong>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      onNavigate('sales_billing');
                    }}
                    className="min-h-[44px] rounded-2xl bg-[#7D1747] text-white font-bold erp-m-tap"
                  >
                    {t('Sell in POS')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedItem(null);
                      onNavigate('barcode_mgmt');
                    }}
                    className="min-h-[44px] rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-white font-bold erp-m-tap"
                  >
                    {t('Print Barcode')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        keepStreamAlive
        onItemDetected={(detected) => {
          setQuery(detected.code || detected.nameEn || '');
          setIsScannerOpen(false);
        }}
      />

      {showAddProductModal && !isReadOnly && (
        <UnifiedAddProductModal
          isOpen={showAddProductModal}
          onClose={() => setShowAddProductModal(false)}
          currentUser={currentUser}
          branchId={activeBranchId}
          mode="dashboard"
          initialCategoryHint="mobile"
          onProductCreated={() => {
            setStoreTick((n) => n + 1);
          }}
        />
      )}
    </div>
  );
};
