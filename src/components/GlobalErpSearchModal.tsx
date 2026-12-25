import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  ArrowRight,
  Package,
  FileText,
  Users,
  LayoutGrid,
  Building2,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';
import type { EmployeeUser, ModuleId } from '../types/erp';

export interface SearchableMenuEntry {
  id: ModuleId;
  label: string;
}

interface GlobalErpSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: EmployeeUser;
  accessibleModules: SearchableMenuEntry[];
  onNavigate: (moduleId: ModuleId, recordId?: string) => void;
}

interface SearchResultItem {
  id: string;
  group: 'module' | 'product' | 'invoice' | 'party';
  title: string;
  subtitle: string;
  badge?: string;
  moduleId: ModuleId;
  recordId?: string;
}

export const GlobalErpSearchModal: React.FC<GlobalErpSearchModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  accessibleModules,
  onNavigate,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const accessibleSet = useMemo(
    () => new Set(accessibleModules.map((m) => m.id)),
    [accessibleModules]
  );

  const results = useMemo<SearchResultItem[]>(() => {
    if (!isOpen) return [];
    const q = query.trim().toLowerCase();
    const out: SearchResultItem[] = [];

    // 1. Modules (strictly permission-filtered)
    for (const mod of accessibleModules) {
      if (!q || mod.label.toLowerCase().includes(q) || mod.id.replace(/_/g, ' ').includes(q)) {
        out.push({
          id: `mod:${mod.id}`,
          group: 'module',
          title: mod.label,
          subtitle: t('Open ERP module'),
          badge: t('Module'),
          moduleId: mod.id,
        });
      }
      if (!q && out.length >= 8) break;
    }

    if (!q) return out;

    // 2. Branch-isolated Stock (Mobiles, Watches, Accessories/Parts) — only if user can access inventory
    if (accessibleSet.has('inventory')) {
      const mobiles = erpStore.filterByBranch(erpStore.mobilePhones);
      for (const m of mobiles) {
        const hay = `${m.brand} ${m.model} ${m.nameEn || ''} ${m.imei1} ${m.imei2 || ''} ${m.barcode || ''} ${m.productCode || ''}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            id: `mob:${m.id}`,
            group: 'product',
            title: `${m.brand} ${m.model}`,
            subtitle: `IMEI: ${m.imei1}${m.barcode ? ` · ${m.barcode}` : ''} · ${erpStore.formatMoney(m.sellingPrice)}`,
            badge: m.status === 'in_stock' ? t('In Stock') : m.status,
            moduleId: 'inventory',
            recordId: m.id,
          });
          if (out.length >= 20) break;
        }
      }

      const watches = erpStore.filterByBranch(erpStore.watches);
      for (const w of watches) {
        const hay = `${w.brand} ${w.model} ${w.nameEn || ''} ${w.barcode || ''} ${w.itemCode || ''}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            id: `wat:${w.id}`,
            group: 'product',
            title: w.nameEn || `${w.brand} ${w.model}`,
            subtitle: `${t('Qty')}: ${w.stock}${w.barcode ? ` · ${w.barcode}` : ''} · ${erpStore.formatMoney(w.sellingPrice)}`,
            badge: t('Watch'),
            moduleId: 'inventory',
            recordId: w.id,
          });
          if (out.length >= 24) break;
        }
      }

      const accs = erpStore.filterByBranch(erpStore.accessories);
      for (const a of accs) {
        const hay = `${a.nameEn} ${a.localName || ''} ${a.sku || ''} ${a.barcode || ''} ${a.itemCode || ''} ${a.category || ''}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            id: `acc:${a.id}`,
            group: 'product',
            title: a.nameEn || a.localName || a.sku,
            subtitle: `${t('Qty')}: ${a.stock}${a.barcode ? ` · ${a.barcode}` : ''} · ${erpStore.formatMoney(a.sellingPrice)}`,
            badge: a.category || t('Item'),
            moduleId: 'inventory',
            recordId: a.id,
          });
          if (out.length >= 28) break;
        }
      }
    }

    // 3. Branch-isolated Sales Invoices
    if (accessibleSet.has('sales_billing')) {
      const sales = erpStore.filterByBranch(erpStore.sales).filter((s) => !s.isDeleted);
      for (const s of sales) {
        const hay = `${s.invoiceNumber} ${s.customerName || ''} ${s.customerPhone || ''}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({
            id: `sale:${s.id}`,
            group: 'invoice',
            title: s.invoiceNumber,
            subtitle: `${s.customerName || t('Walk-in Customer')} · ${s.saleDate} · ${erpStore.formatMoney(s.grandTotal)}`,
            badge: t('Invoice'),
            moduleId: 'sales_billing',
            recordId: s.id,
          });
          if (out.length >= 34) break;
        }
      }
    }

    // 4. Branch-isolated Customers & Suppliers
    if (accessibleSet.has('customers') || accessibleSet.has('suppliers')) {
      const parties = erpStore.filterByBranch(erpStore.parties).filter((p) => !p.isDeleted);
      for (const p of parties) {
        const hay = `${p.name} ${p.phone || ''} ${p.code || ''} ${p.crNumber || ''}`.toLowerCase();
        if (hay.includes(q)) {
          const isSup = p.type === 'supplier';
          const targetMod: ModuleId = isSup && accessibleSet.has('suppliers') ? 'suppliers' : 'customers';
          if (!accessibleSet.has(targetMod)) continue;
          out.push({
            id: `party:${p.id}`,
            group: 'party',
            title: p.name,
            subtitle: `${p.phone || '—'} · ${t('Balance')}: ${erpStore.formatMoney(p.currentBalance || 0)}`,
            badge: isSup ? t('Supplier') : t('Customer'),
            moduleId: targetMod,
            recordId: p.id,
          });
          if (out.length >= 40) break;
        }
      }
    }

    return out;
  }, [isOpen, query, accessibleModules, accessibleSet, t, currentUser.id, erpStore.activeBranchId]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (results.length > 0 ? Math.min(results.length - 1, prev + 1) : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        e.preventDefault();
        const chosen = results[selectedIndex];
        onClose();
        onNavigate(chosen.moduleId, chosen.recordId);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose, onNavigate, results, selectedIndex]);

  if (!isOpen) return null;

  const renderGroupIcon = (group: SearchResultItem['group']) => {
    if (group === 'product') return <Package className="w-4 h-4 text-[#7D1747] dark:text-[#E9B7C8]" />;
    if (group === 'invoice') return <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    if (group === 'party') return <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    return <LayoutGrid className="w-4 h-4 text-[#7D1747] dark:text-[#E9B7C8]" />;
  };

  return (
    <div
      data-erp-global-search-modal="true"
      className="fixed inset-0 z-[96] flex items-start justify-center pt-[10vh] bg-[#251923]/55 liquid-glass-backdrop p-3 sm:p-4 no-print"
      dir={dir}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="liquid-glass-modal border rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[76dvh] text-xs">
        {/* Search Input Header */}
        <div className="px-4 py-3 border-b border-[#E9B7C8]/60 dark:border-slate-700/70 flex items-center gap-2.5 bg-[#F8E9EF]/55 dark:bg-[#4A102D]/20">
          <Search className="w-4 h-4 text-[#7D1747] dark:text-[#E9B7C8] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search ERP modules, products, IMEI, barcode, invoice #, customer, supplier...')}
            className="flex-1 bg-transparent text-sm font-semibold text-[#251923] dark:text-white placeholder:text-[#81717B] dark:placeholder:text-slate-400 focus:outline-none"
          />
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/70 dark:bg-slate-800/75 border border-[#E9B7C8]/60 dark:border-slate-700 text-[10px] font-bold text-[#4A102D] dark:text-[#E9B7C8] shrink-0">
            <Building2 className="w-3 h-3" />
            {erpStore.activeBranchId === 'ALL'
              ? t('All Branches')
              : erpStore.getBranchName(erpStore.activeBranchId)}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close Search')}
            className="w-7 h-7 rounded-lg liquid-glass-control border flex items-center justify-center text-[#251923] dark:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center text-[#81717B] dark:text-slate-400">
              {t('No matching modules, items, invoices, or parties found in this branch.')}
            </div>
          ) : (
            results.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onClose();
                    onNavigate(item.moduleId, item.recordId);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-start transition ${
                    active
                      ? 'bg-[#F8E9EF] dark:bg-[#7D1747]/35 border border-[#7D1747]/40 dark:border-[#E9B7C8]/40'
                      : 'border border-transparent hover:bg-white/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/80 dark:bg-slate-900/75 border border-[#E9B7C8]/50 dark:border-slate-700 flex items-center justify-center shrink-0">
                      {renderGroupIcon(item.group)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-[#251923] dark:text-white truncate">{item.title}</div>
                      <div className="text-[11px] text-[#81717B] dark:text-slate-400 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span className="px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-[#E9B7C8]/55 dark:border-slate-700 text-[10px] font-bold text-[#4A102D] dark:text-[#E9B7C8]">
                        {item.badge}
                      </span>
                    )}
                    <ArrowRight className={`w-3.5 h-3.5 text-[#81717B] ${isRtl ? 'rotate-180' : ''}`} />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-[#E9B7C8]/50 dark:border-slate-700/70 bg-white/45 dark:bg-slate-900/50 flex items-center justify-between text-[10.5px] text-[#81717B] dark:text-slate-400">
          <div className="flex items-center gap-2.5 ltr-keep">
            <span><kbd className="erp-kbd">↑↓</kbd> {t('Navigate')}</span>
            <span><kbd className="erp-kbd">Enter</kbd> {t('Open')}</span>
            <span><kbd className="erp-kbd">Esc</kbd> {t('Close')}</span>
          </div>
          <span className="ltr-keep">{results.length} {t('results')}</span>
        </div>
      </div>
    </div>
  );
};
