import React, { useState } from 'react';
import { History, Search, Smartphone, Watch, Package, ArrowLeft, Eye } from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { canViewProfitAndCost, isReadOnlySupervisor } from '../services/security';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import { useLanguage } from '../i18n/LanguageContext';
import { formatProductDisplayName } from '../utils/productSpecFormat';

interface StockHistoryViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

export const StockHistoryView: React.FC<StockHistoryViewProps> = ({ currentUser, onBack }) => {
  const { t, dir, isRtl } = useLanguage();
  const [query, setQuery] = useState('');
  const [detailsTarget, setDetailsTarget] = useState<{ itemId: string; module: 'mobile' | 'watch' | 'accessory' } | null>(null);
  const canViewProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const q = query.trim().toLowerCase();

  const resolveItemTarget = (
    itemId?: string,
    txType?: string,
    imeiOrBarcode?: string
  ): { itemId: string; module: 'mobile' | 'watch' | 'accessory' } | null => {
    if (itemId) {
      if (txType === 'mobile' && erpStore.mobilePhones.some((m) => m.id === itemId)) return { itemId, module: 'mobile' };
      if (txType === 'watch' && erpStore.watches.some((w) => w.id === itemId)) return { itemId, module: 'watch' };
      if (txType === 'service' && erpStore.accessories.some((a) => a.id === itemId)) return { itemId, module: 'accessory' };
      if (erpStore.mobilePhones.some((m) => m.id === itemId)) return { itemId, module: 'mobile' };
      if (erpStore.watches.some((w) => w.id === itemId)) return { itemId, module: 'watch' };
      if (erpStore.accessories.some((a) => a.id === itemId)) return { itemId, module: 'accessory' };
    }
    if (imeiOrBarcode && imeiOrBarcode !== '-') {
      const m = erpStore.mobilePhones.find((x) => x.imei1 === imeiOrBarcode || x.barcode === imeiOrBarcode);
      if (m) return { itemId: m.id, module: 'mobile' };
      const w = erpStore.watches.find((x) => x.barcode === imeiOrBarcode);
      if (w) return { itemId: w.id, module: 'watch' };
      const a = erpStore.accessories.find((x) => x.barcode === imeiOrBarcode);
      if (a) return { itemId: a.id, module: 'accessory' };
    }
    return null;
  };

  // Build unified movement timeline across sales, purchases, transfers, returns, adjustments
  const movements: {
    date: string;
    ref: string;
    type: string;
    itemLabel: string;
    imeiOrBarcode: string;
    qtyChange: string;
    party: string;
    profit?: number;
    target?: { itemId: string; module: 'mobile' | 'watch' | 'accessory' } | null;
  }[] = [];

  const formatMovementItemName = (
    nameEn: string,
    ram?: string,
    storage?: string,
    itemId?: string
  ): string => {
    const mob = itemId ? erpStore.mobilePhones.find((m) => m.id === itemId) : undefined;
    const wat = !mob && itemId ? erpStore.watches.find((w) => w.id === itemId) : undefined;
    const acc = !mob && !wat && itemId ? erpStore.accessories.find((a) => a.id === itemId) : undefined;
    return formatProductDisplayName(
      nameEn,
      ram || mob?.ram || wat?.ram || acc?.ram,
      storage || mob?.storage || wat?.storage || acc?.storage,
      mob?.storageRam
    );
  };

  erpStore.filterByBranch(erpStore.purchases).forEach((p) => {
    p.items.forEach((it) => {
      movements.push({
        date: p.purchaseDate,
        ref: p.invoiceNumber,
        type: 'PURCHASE (+)',
        itemLabel: formatMovementItemName(it.nameEn, it.ram, it.storage, it.itemId),
        imeiOrBarcode: it.imei1 || it.barcode || '-',
        qtyChange: `+${it.quantity}`,
        party: p.partyName,
        target: resolveItemTarget(it.itemId, p.type, it.imei1 || it.barcode),
      });
    });
  });

  erpStore.filterByBranch(erpStore.sales).forEach((s) => {
    s.items.forEach((it) => {
      const prof = erpStore.getSaleLineNetProfit(s, it).itemProfit;
      movements.push({
        date: s.saleDate,
        ref: s.invoiceNumber,
        type: s.status === 'cancelled' ? 'SALE CANCELLED' : 'SALE (-)',
        itemLabel: formatMovementItemName(it.nameEn, it.ram, it.storage, it.itemId),
        imeiOrBarcode: it.imei1 || it.barcode || '-',
        qtyChange: `-${it.quantity}`,
        party: s.customerName,
        profit: prof,
        target: resolveItemTarget(it.itemId, s.type, it.imei1 || it.barcode),
      });
    });
  });

  erpStore.filterByBranch(erpStore.salesReturns).forEach((sr) => {
    sr.items.forEach((it) => {
      movements.push({
        date: sr.returnDate,
        ref: sr.returnNumber,
        type: `SALES RETURN (${sr.condition})`,
        itemLabel: formatMovementItemName(it.nameEn, it.ram, it.storage, it.itemId),
        imeiOrBarcode: it.imei1 || it.barcode || '-',
        qtyChange: sr.condition === 'good_restock' ? `+${it.quantity}` : '0 (Damaged)',
        party: sr.customerName,
        target: resolveItemTarget(it.itemId, undefined, it.imei1 || it.barcode),
      });
    });
  });

  erpStore.filterByBranch(erpStore.purchaseReturns).forEach((pr) => {
    pr.items.forEach((it) => {
      movements.push({
        date: pr.returnDate,
        ref: pr.returnNumber,
        type: `PURCHASE RETURN (${pr.status})`,
        itemLabel: formatMovementItemName(it.nameEn, it.ram, it.storage, it.itemId),
        imeiOrBarcode: it.imei1 || it.barcode || '-',
        qtyChange: pr.status === 'Not Received' ? '0 (Locked)' : `-${it.quantity}`,
        party: pr.supplierName,
        target: resolveItemTarget(it.itemId, undefined, it.imei1 || it.barcode),
      });
    });
  });

  const filteredMovements = movements
    .filter((m) => {
      if (!q) return true;
      return (
        m.itemLabel.toLowerCase().includes(q) ||
        m.imeiOrBarcode.toLowerCase().includes(q) ||
        m.ref.toLowerCase().includes(q) ||
        m.party.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="flex flex-col lg:h-[calc(100vh-4.75rem)] min-h-[560px] gap-2" dir={dir}>
      {/* Compact Header & Live Search */}
      <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm">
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
          <History className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {t('Stock History & Universal Product Traceability')}
            </h2>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <Smartphone className="w-3 h-3 text-cyan-600" /> {t('Mobiles')}:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-white ltr-keep">
                  {erpStore.filterByBranch(erpStore.mobilePhones).filter((m) => m.status === 'in_stock').length}
                </span>
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Watch className="w-3 h-3 text-amber-600" /> {t('Watches')}:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-white ltr-keep">
                  {erpStore.filterByBranch(erpStore.watches).reduce((s, w) => s + w.stock, 0)}
                </span>
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Package className="w-3 h-3 text-emerald-600" /> {t('Spare Parts')}:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-white ltr-keep">
                  {erpStore.filterByBranch(erpStore.accessories).reduce((s, a) => s + a.stock, 0)}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-80">
            <Search className={`w-3.5 h-3.5 text-slate-400 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-2`} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Scan or type IMEI, Barcode, Invoice#, Model...')}
              className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1 text-base md:text-[11px] text-slate-900 dark:text-white font-mono focus:border-cyan-500 outline-none`}
            />
          </div>
          <span className="font-mono text-[10.5px] text-slate-500 whitespace-nowrap ltr-keep">
            {filteredMovements.length} rows
          </span>
        </div>
      </div>

      {/* Mobile Card View (Mobile keeps proper stacked cards with zero horizontal clipping) */}
      <div className="md:hidden space-y-2 pb-2" data-erp-mobile-stock-history="true">
        {filteredMovements.slice(0, 200).map((m, idx) => {
          const isPositive = m.qtyChange.startsWith('+');
          const isNegative = m.qtyChange.startsWith('-');
          return (
            <div
              key={idx}
              onClick={() => m.target && setDetailsTarget(m.target)}
              className={`rounded-2xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 p-3 shadow-xs space-y-1.5 ${
                m.target ? 'active:scale-[0.99] transition-transform cursor-pointer' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-snug break-words">
                    {m.itemLabel}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-bold text-[#7D1747] dark:text-[#F8B4CB] ltr-keep">{m.ref}</span>
                    <span>·</span>
                    <span className="font-mono ltr-keep">{m.date}</span>
                  </div>
                </div>
                <span
                  className={`shrink-0 px-2 py-0.5 rounded-lg text-[11px] font-black font-mono tabular-nums ltr-keep ${
                    isPositive
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : isNegative
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m.qtyChange}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                <div className="min-w-0 flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="px-1.5 py-0.5 rounded bg-pink-50 dark:bg-pink-950/40 text-[#7D1747] dark:text-[#F8B4CB] font-bold uppercase text-[9.5px]">
                    {m.type}
                  </span>
                  <span className="font-mono ltr-keep text-slate-500 dark:text-slate-400">{m.imeiOrBarcode}</span>
                </div>
                {m.target && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailsTarget(m.target!);
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-pink-50 dark:bg-pink-950/50 text-[#7D1747] dark:text-[#F8B4CB] border border-pink-200 dark:border-pink-800 text-[10.5px] font-bold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" /> {t('Details')}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-600 dark:text-slate-400">
                <span className="truncate">{m.party}</span>
                {canViewProfit && typeof m.profit === 'number' && (
                  <span className="shrink-0 font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums ltr-keep">
                    {t('Profit')}: QAR {m.profit.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
        {filteredMovements.length === 0 && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
            {t('No stock movements match your search.')}
          </div>
        )}
      </div>

      {/* Desktop PC Spreadsheet Table (100% preserved for Desktop) */}
      <div className="hidden md:block flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl overflow-auto shadow-sm">
        <table className="w-full border-collapse text-start text-[11px]">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200">
            <tr>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Date')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Ref #')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Movement Type')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5">{t('Product')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('IMEI / Barcode')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">{t('Qty')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Party / Staff')}</th>
              {canViewProfit && (
                <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end whitespace-nowrap">{t('Item Profit')}</th>
              )}
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">{t('Details')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredMovements.slice(0, 200).map((m, idx) => (
              <tr
                key={idx}
                tabIndex={0}
                data-erp-nav-row="true"
                onDoubleClick={() => m.target && setDetailsTarget(m.target)}
                title={m.target ? t('Double-click row for Read-Only Stock & Purchase Details') : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && m.target) {
                    e.preventDefault();
                    setDetailsTarget(m.target);
                  }
                }}
                className={`odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-900 dark:even:bg-slate-800/35 ${m.target ? 'cursor-pointer' : ''}`}
              >
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap ltr-keep">
                  {m.date}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 font-mono font-semibold text-cyan-700 dark:text-cyan-400 whitespace-nowrap ltr-keep">
                  {m.ref}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-[10px] uppercase text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  {m.type}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-900 dark:text-white font-medium truncate max-w-[260px]">
                  {m.itemLabel}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap ltr-keep">
                  {m.imeiOrBarcode}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-center font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                  {m.qtyChange}
                </td>
                <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {m.party}
                </td>
                {canViewProfit && (
                  <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-end font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                    {typeof m.profit === 'number' ? `QAR ${m.profit.toFixed(2)}` : '-'}
                  </td>
                )}
                <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-0.5 text-center whitespace-nowrap">
                  {m.target ? (
                    <button
                      type="button"
                      onClick={() => setDetailsTarget(m.target!)}
                      className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 hover:bg-cyan-100 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 text-[10px] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" /> {t('Details')}
                    </button>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
            {filteredMovements.length === 0 && (
              <tr>
                <td colSpan={canViewProfit ? 9 : 8} className="p-8 text-center text-slate-500">
                  {t('No stock movements match your search.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {detailsTarget && (
        <ProductStockDetailsModal
          itemId={detailsTarget.itemId}
          module={detailsTarget.module}
          currentUser={currentUser}
          branchFilter={erpStore.activeBranchId}
          initialTab="purchases"
          readOnly={true}
          onClose={() => setDetailsTarget(null)}
        />
      )}
    </div>
  );
};

