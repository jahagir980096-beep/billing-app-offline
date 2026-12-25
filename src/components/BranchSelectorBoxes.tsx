import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, CheckCircle2, ChevronLeft, ChevronRight, Store } from 'lucide-react';
import { SINGLE_BRANCH_MODE, MAX_ACTIVE_BRANCHES } from '../config/offlineAppConfig';

export interface BranchSelectorBoxItem {
  id: string;
  name: string;
  code?: string;
  metric1Label: string;
  metric1Value: string | number;
  metric2Label: string;
  metric2Value: string | number;
  metric2Alert?: boolean;
  amountLabel: string;
  amountValue: string;
}

interface BranchSelectorBoxesProps {
  items: BranchSelectorBoxItem[];
  showAllBox?: boolean;
  allLabel?: string;
  allItem?: Omit<BranchSelectorBoxItem, 'id' | 'name'>;
  mode: 'ALL' | 'SINGLE' | 'MULTIPLE';
  selectedBranchId?: string;
  selectedBranchIds?: string[];
  onSelectAll?: () => void;
  onSelectSingle: (branchId: string) => void;
  onToggleMultiple?: (branchId: string) => void;
  compact?: boolean;
  className?: string;
}

export const BranchSelectorBoxes: React.FC<BranchSelectorBoxesProps> = ({
  items: rawItems,
  showAllBox: rawShowAllBox = true,
  allLabel = 'All Branches',
  allItem,
  mode,
  selectedBranchId,
  selectedBranchIds = [],
  onSelectAll,
  onSelectSingle,
  onToggleMultiple,
  compact = false,
  className = '',
}) => {
  const items = SINGLE_BRANCH_MODE ? rawItems.slice(0, MAX_ACTIVE_BRANCHES) : rawItems;
  const showAllBox = SINGLE_BRANCH_MODE ? false : rawShowAllBox;
  const isAllSelected = !SINGLE_BRANCH_MODE && mode === 'ALL';
  const multiSet = new Set(selectedBranchIds);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const absLeft = Math.abs(el.scrollLeft);
    setCanScrollLeft(absLeft > 2);
    setCanScrollRight(absLeft < maxScroll - 2);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => updateScrollState();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollState);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateScrollState());
      ro.observe(el);
    }
    const raf = window.requestAnimationFrame(updateScrollState);
    return () => {
      window.cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollState);
      ro?.disconnect();
    };
  }, [items.length, updateScrollState]);

  const scrollByStep = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const isRtl =
      typeof document !== 'undefined' &&
      (document.dir === 'rtl' || document.documentElement.dir === 'rtl');
    const step = Math.max(230, Math.round(el.clientWidth * 0.7));
    const delta = direction === 'right' ? (isRtl ? -step : step) : isRtl ? step : -step;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleBranchClick = (branchId: string) => {
    if (mode === 'MULTIPLE' && onToggleMultiple) {
      onToggleMultiple(branchId);
      return;
    }
    onSelectSingle(branchId);
  };

  if (items.length === 0 && !showAllBox) return null;

  const hasAllBox = Boolean(showAllBox && onSelectAll && allItem);
  const showArrows = items.length > 1;
  const hasOverflow = canScrollLeft || canScrollRight;

  return (
    <div className={`flex items-stretch gap-1.5 sm:gap-2 min-w-0 ${className}`}>
      {hasAllBox && allItem && onSelectAll && (
        <button
          type="button"
          onClick={onSelectAll}
          className={`relative shrink-0 w-[148px] sm:w-[215px] text-left rounded-2xl border transition-all shadow-sm flex items-start gap-2 sm:gap-2.5 ${
            compact ? 'p-2 sm:p-2.5' : 'p-2.5 sm:p-3'
          } ${
            isAllSelected
              ? 'bg-[#8E335C]/5 dark:bg-[#8E335C]/15 border-[#8E335C] ring-2 ring-[#8E335C]/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#8E335C]/50'
          }`}
        >
          <div
            className={`${
              compact ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'
            } flex items-center justify-center shrink-0 ${
              isAllSelected
                ? 'bg-[#8E335C] text-white'
                : 'bg-[#8E335C]/10 text-[#8E335C] dark:bg-[#8E335C]/20 dark:text-rose-200'
            }`}
          >
            <Building2 className={compact ? 'w-4 h-4' : 'w-4.5 h-4.5'} />
          </div>
          <div className="min-w-0 flex-1 pr-5">
            <div
              className={`font-extrabold ${compact ? 'text-xs' : 'text-[13px]'} uppercase truncate ${
                isAllSelected
                  ? 'text-[#78284C] dark:text-rose-200'
                  : 'text-slate-800 dark:text-slate-100'
              }`}
            >
              {allLabel}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums flex items-center gap-1.5 flex-wrap">
              <span>
                {allItem.metric1Label}:{' '}
                <strong className="text-slate-900 dark:text-white">{allItem.metric1Value}</strong>
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className={allItem.metric2Alert ? 'text-rose-700 dark:text-rose-300 font-bold' : ''}>
                {allItem.metric2Label}: <strong>{allItem.metric2Value}</strong>
              </span>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums truncate">
              {allItem.amountLabel}:{' '}
              <strong
                className={
                  isAllSelected
                    ? 'text-[#78284C] dark:text-rose-200'
                    : 'text-slate-900 dark:text-white'
                }
              >
                {allItem.amountValue}
              </strong>
            </div>
          </div>
          {isAllSelected && (
            <span className="absolute top-2 right-2 w-4.5 h-4.5 rounded-full bg-[#8E335C] text-white flex items-center justify-center shadow-sm">
              <CheckCircle2 className="w-3 h-3" />
            </span>
          )}
        </button>
      )}

      {showArrows && (
        <button
          type="button"
          onClick={() => scrollByStep('left')}
          disabled={!canScrollLeft}
          aria-label="Scroll branches left"
          title="Previous branches"
          className={`shrink-0 w-6 sm:w-7 rounded-xl border flex items-center justify-center transition-colors shadow-sm ${
            canScrollLeft
              ? 'bg-[#FCE7EF] hover:bg-[#8E335C] text-[#0F766E] hover:text-white border-[#DFACC0] cursor-pointer dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700'
              : hasOverflow
              ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed dark:bg-slate-900 dark:text-slate-600 dark:border-slate-800'
              : 'bg-slate-50/70 text-slate-300 border-slate-200/80 cursor-default dark:bg-slate-900/60 dark:text-slate-600 dark:border-slate-800'
          }`}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}

      <div
        ref={scrollRef}
        className="flex-1 min-w-0 flex items-stretch gap-2 sm:gap-2.5 overflow-x-auto scroll-smooth py-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {items.map((br) => {
          const isSelected =
            mode === 'SINGLE'
              ? selectedBranchId === br.id
              : mode === 'MULTIPLE'
              ? multiSet.has(br.id)
              : false;
          return (
            <button
              key={br.id}
              type="button"
              onClick={() => handleBranchClick(br.id)}
              className={`relative shrink-0 flex-1 min-w-[165px] sm:min-w-[205px] max-w-[320px] text-left rounded-2xl border transition-all shadow-sm flex items-start gap-2 sm:gap-2.5 ${
                compact ? 'p-2 sm:p-2.5' : 'p-2.5 sm:p-3'
              } ${
                isSelected
                  ? 'bg-[#8E335C]/5 dark:bg-[#8E335C]/15 border-[#8E335C] ring-2 ring-[#8E335C]/20'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#8E335C]/50'
              }`}
            >
              <div
                className={`${
                  compact ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'
                } flex items-center justify-center shrink-0 ${
                  isSelected
                    ? 'bg-[#8E335C] text-white'
                    : 'bg-[#8E335C]/10 text-[#8E335C] dark:bg-[#8E335C]/20 dark:text-rose-200'
                }`}
              >
                <Store className={compact ? 'w-4 h-4' : 'w-4.5 h-4.5'} />
              </div>
              <div className="min-w-0 flex-1 pr-6">
                <div
                  className={`font-extrabold ${compact ? 'text-xs' : 'text-[13px]'} uppercase truncate ${
                    isSelected
                      ? 'text-[#78284C] dark:text-rose-200'
                      : 'text-slate-800 dark:text-slate-100'
                  }`}
                >
                  {br.name}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums flex items-center gap-1.5 flex-wrap">
                  <span>
                    {br.metric1Label}:{' '}
                    <strong className="text-slate-900 dark:text-white">{br.metric1Value}</strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">|</span>
                  <span className={br.metric2Alert ? 'text-rose-700 dark:text-rose-300 font-bold' : ''}>
                    {br.metric2Label}: <strong>{br.metric2Value}</strong>
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums truncate">
                  {br.amountLabel}:{' '}
                  <strong
                    className={
                      isSelected
                        ? 'text-[#78284C] dark:text-rose-200'
                        : 'text-slate-900 dark:text-white'
                    }
                  >
                    {br.amountValue}
                  </strong>
                </div>
              </div>
              {mode === 'MULTIPLE' ? (
                <span className="absolute top-2.5 right-2.5 flex items-center justify-center">
                  <input
                    type="checkbox"
                    readOnly
                    checked={isSelected}
                    tabIndex={-1}
                    className="w-4 h-4 accent-[#8E335C] rounded pointer-events-none"
                  />
                </span>
              ) : (
                isSelected && (
                  <span className="absolute top-2 right-2 w-4.5 h-4.5 rounded-full bg-[#8E335C] text-white flex items-center justify-center shadow-sm">
                    <CheckCircle2 className="w-3 h-3" />
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>

      {showArrows && (
        <button
          type="button"
          onClick={() => scrollByStep('right')}
          disabled={!canScrollRight}
          aria-label="Scroll branches right"
          title="More branches"
          className={`shrink-0 w-6 sm:w-7 rounded-xl border flex items-center justify-center transition-colors shadow-sm ${
            canScrollRight
              ? 'bg-[#FCE7EF] hover:bg-[#8E335C] text-[#0F766E] hover:text-white border-[#DFACC0] cursor-pointer dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700'
              : hasOverflow
              ? 'bg-slate-50 text-slate-300 border-slate-200 cursor-not-allowed dark:bg-slate-900 dark:text-slate-600 dark:border-slate-800'
              : 'bg-slate-50/70 text-slate-300 border-slate-200/80 cursor-default dark:bg-slate-900/60 dark:text-slate-600 dark:border-slate-800'
          }`}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
