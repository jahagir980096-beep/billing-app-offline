import React from 'react';
import { AlertTriangle, CheckCircle2, Eye, Layers, Search } from 'lucide-react';
import { CatalogDuplicateAnalysis, CatalogCategoryKey } from '../utils/catalogDuplicatePreview';
import { useLanguage } from '../i18n/LanguageContext';

interface CatalogLiveSidePreviewProps {
  analysis: CatalogDuplicateAnalysis;
  branchName: string;
  categoryType: CatalogCategoryKey;
  isEditMode?: boolean;
}

const CATEGORY_LABELS: Record<CatalogCategoryKey, string> = {
  mobile: 'Mobile',
  watch: 'Watch',
  general_accessories: 'General Accessories',
  service: 'Mobile Repairing',
  no_stock_service: 'No Stock Service',
};

export const CatalogLiveSidePreview: React.FC<CatalogLiveSidePreviewProps> = ({
  analysis,
  branchName,
  categoryType,
  isEditMode = false,
}) => {
  const { t } = useLanguage();
  const { exactMatch, similarMatches, recentItems, totalInDepartment, queryActive, normalizedCandidate } =
    analysis;

  const displayList = queryActive ? similarMatches : recentItems;

  return (
    <aside className="w-full lg:w-[300px] xl:w-[330px] shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden flex flex-col lg:sticky lg:top-0 lg:max-h-[calc(100vh-88px)]">
      {/* Compact Header */}
      <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Eye className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h4 className="text-[11.5px] font-black text-slate-900 dark:text-white leading-tight truncate">
              {t('Live Side Preview')}
            </h4>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              {branchName} · {t(CATEGORY_LABELS[categoryType])}
            </div>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono font-bold text-[10px] shrink-0">
          {totalInDepartment} {t('Items')}
        </span>
      </div>

      {/* Live Typed Entry Summary */}
      <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 space-y-1">
        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {isEditMode ? t('Editing Entry') : t('Current Entry')}
        </div>
        {normalizedCandidate.displayName || normalizedCandidate.model || normalizedCandidate.specLabel ? (
          <div className="space-y-0.5">
            <div className="text-xs font-black text-slate-900 dark:text-white leading-snug break-words">
              {normalizedCandidate.displayName || normalizedCandidate.model || '—'}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
              {normalizedCandidate.model && (
                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                  {t('Model')}: {normalizedCandidate.model}
                </span>
              )}
              {normalizedCandidate.specLabel && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 font-mono font-bold">
                  {normalizedCandidate.specLabel}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Search className="w-3 h-3 shrink-0" />
            <span>{t('Type Name, Model or GB/RAM to check existing items live...')}</span>
          </div>
        )}
      </div>

      {/* Duplicate Status Banner */}
      <div className="px-3.5 pt-2.5 pb-1.5">
        {exactMatch ? (
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-400 dark:border-rose-700 space-y-1.5">
            <div className="flex items-start gap-1.5 text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11.5px] font-black leading-tight">
                  {t('Already entered')} — {t('Duplicate Blocked')}
                </div>
                <div className="text-[10.5px] font-medium text-rose-700 dark:text-rose-300 leading-snug mt-0.5">
                  {t('This exact Name, Model and GB/RAM already exists in this branch & department.')}
                </div>
              </div>
            </div>
            <div className="p-2 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-rose-200 dark:border-rose-800 space-y-0.5">
              <div className="text-[11px] font-black text-slate-900 dark:text-white leading-tight break-words">
                {exactMatch.nameEn}
              </div>
              <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-600 dark:text-slate-300 font-mono">
                {exactMatch.model && <span>{exactMatch.model}</span>}
                {exactMatch.specLabel && (
                  <span className="px-1 py-0.5 rounded bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 font-bold">
                    {exactMatch.specLabel}
                  </span>
                )}
                {exactMatch.itemCode && <span>· {exactMatch.itemCode}</span>}
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span>
                  {t('Stock')}: <strong className="text-slate-800 dark:text-slate-200">{exactMatch.stock}</strong>
                </span>
                {exactMatch.sellingPrice > 0 && (
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    QAR {exactMatch.sellingPrice.toFixed(2)}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : queryActive && similarMatches.length > 0 ? (
          <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/70 flex items-start gap-1.5 text-amber-900 dark:text-amber-200">
            <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-[10.5px] leading-snug">
              <span className="font-black">{similarMatches.length} {t('similar / variant item(s) found')}</span>
              <span className="block text-amber-700 dark:text-amber-300">
                {t('Review existing entries below before adding a new variant.')}
              </span>
            </div>
          </div>
        ) : queryActive ? (
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-[10.5px] font-bold">
              {t('Unique entry — no duplicate found in this department.')}
            </span>
          </div>
        ) : null}
      </div>

      {/* Matching / Existing Items List */}
      <div className="px-3.5 pb-3 pt-1 flex-1 overflow-y-auto space-y-1.5 max-h-[300px] lg:max-h-none">
        <div className="text-[10px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center justify-between">
          <span>
            {queryActive
              ? t('Matching & Similar Items')
              : t('Existing Items in Department')}
          </span>
          {displayList.length > 0 && (
            <span className="font-mono font-bold text-slate-400">{displayList.length}</span>
          )}
        </div>

        {displayList.length === 0 ? (
          <div className="p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-500 dark:text-slate-400">
            {queryActive
              ? t('No similar items found in this branch & department.')
              : t('No items registered in this department yet.')}
          </div>
        ) : (
          <div className="space-y-1.5">
            {displayList.map((item) => (
              <div
                key={item.id}
                className={`p-2 rounded-xl border transition ${
                  item.matchReason === 'same_name_diff_spec'
                    ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-300/80 dark:border-amber-800/70'
                    : 'bg-slate-50/80 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="text-[11px] font-bold text-slate-900 dark:text-white leading-snug break-words min-w-0">
                    {item.nameEn}
                  </div>
                  {item.matchReason === 'same_name_diff_spec' && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[9.5px] font-black shrink-0 whitespace-nowrap">
                      {t('Other Variant')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px]">
                  {item.model &&
                    item.model.toLowerCase() !== item.nameEn.toLowerCase() && (
                      <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-mono">
                        {item.model}
                      </span>
                    )}
                  {item.specLabel && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-cyan-800 dark:text-cyan-200 font-mono font-bold">
                      {item.specLabel}
                    </span>
                  )}
                  {item.subCategory && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {t(item.subCategory)}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                  <span className="truncate">{item.itemCode || item.barcode || '—'}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span>
                      {t('Qty')}:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">{item.stock}</strong>
                    </span>
                    {item.sellingPrice > 0 && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                        {item.sellingPrice.toFixed(0)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
