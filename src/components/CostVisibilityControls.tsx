/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Independent Visibility Toggle Buttons:
 * 1. `CostVisibilityToggleButton` — strictly controls Purchase Cost (`Cost` / `L/C` / `POST`) via F11.
 *    NEVER hides or affects Total Sale Profit or Item-Wise Profit.
 * 2. `TotalSaleProfitToggleButton` — separate Admin-only ON/OFF switch for aggregate Total Sale Profit.
 *    NEVER affects Purchase Cost (F11) or Item-Wise Profit.
 */
import React from 'react';
import { Eye, EyeOff, TrendingUp } from 'lucide-react';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import { useLanguage } from '../i18n/LanguageContext';

interface CostVisibilityToggleButtonProps {
  compact?: boolean;
  darkBar?: boolean;
  className?: string;
}

export const CostVisibilityToggleButton: React.FC<CostVisibilityToggleButtonProps> = ({
  compact = false,
  darkBar = false,
  className = '',
}) => {
  const { isCostRevealed, requestToggleCost } = useCostVisibility();
  const { t } = useLanguage();

  const toneClass = darkBar
    ? isCostRevealed
      ? 'bg-emerald-600/25 hover:bg-emerald-600/35 border-emerald-400/60 text-emerald-100'
      : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-100'
    : isCostRevealed
    ? 'bg-emerald-100/90 dark:bg-emerald-950/65 hover:bg-emerald-200/80 dark:hover:bg-emerald-900/65 border-emerald-500/60 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
    : 'bg-amber-100/80 dark:bg-amber-950/55 hover:bg-amber-200/80 dark:hover:bg-amber-900/55 border-amber-400/70 dark:border-amber-700/80 text-amber-950 dark:text-amber-200';

  const sizeClass = compact
    ? 'px-1.5 py-0.5 text-[10px] gap-1'
    : 'px-2.5 py-1 text-[11px] gap-1.5';

  return (
    <button
      type="button"
      onClick={requestToggleCost}
      className={`inline-flex items-center justify-center rounded border font-bold transition shrink-0 whitespace-nowrap ${sizeClass} ${toneClass} ${className}`}
      title={
        isCostRevealed
          ? t('Purchase Cost only is visible — Click or press F11 to hide Cost (does not affect Sale Profit)')
          : t('Purchase Cost only is hidden — Click or press F11 to show Cost (does not affect Sale Profit)')
      }
    >
      {isCostRevealed ? (
        <Eye className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      ) : (
        <EyeOff className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      )}
      <span>{isCostRevealed ? t('Hide Cost') : t('Show Cost')}</span>
      <span
        className={`font-mono text-[9px] px-1 rounded border leading-tight ${
          darkBar
            ? 'bg-black/25 border-white/25 text-white/90'
            : 'bg-white/70 dark:bg-slate-900/70 border-current/25 opacity-85'
        }`}
      >
        F11
      </span>
    </button>
  );
};

interface TotalSaleProfitToggleButtonProps {
  compact?: boolean;
  darkBar?: boolean;
  className?: string;
}

export const TotalSaleProfitToggleButton: React.FC<TotalSaleProfitToggleButtonProps> = ({
  compact = false,
  darkBar = false,
  className = '',
}) => {
  const { isTotalSaleProfitVisible, canManageTotalSaleProfit, toggleTotalSaleProfit } =
    useCostVisibility();
  const { t } = useLanguage();

  if (!canManageTotalSaleProfit) return null;

  const toneClass = darkBar
    ? isTotalSaleProfitVisible
      ? 'bg-cyan-600/25 hover:bg-cyan-600/35 border-cyan-400/60 text-cyan-100'
      : 'bg-rose-600/25 hover:bg-rose-600/35 border-rose-400/60 text-rose-100'
    : isTotalSaleProfitVisible
    ? 'bg-cyan-50 dark:bg-cyan-950/60 hover:bg-cyan-100 dark:hover:bg-cyan-900/60 border-cyan-400/70 dark:border-cyan-700 text-cyan-900 dark:text-cyan-200'
    : 'bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 border-rose-400/70 dark:border-rose-700 text-rose-800 dark:text-rose-200';

  const sizeClass = compact
    ? 'px-1.5 py-0.5 text-[10px] gap-1'
    : 'px-2.5 py-1 text-[11px] gap-1.5';

  return (
    <button
      type="button"
      onClick={toggleTotalSaleProfit}
      className={`inline-flex items-center justify-center rounded border font-bold transition shrink-0 whitespace-nowrap ${sizeClass} ${toneClass} ${className}`}
      title={
        isTotalSaleProfitVisible
          ? t('Total Sale Profit summaries are ON — Click to turn OFF (Item-wise profit stays ON; Purchase Cost F11 is separate)')
          : t('Total Sale Profit summaries are OFF — Click to turn ON (Item-wise profit remains visible)')
      }
    >
      {isTotalSaleProfitVisible ? (
        <TrendingUp className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      ) : (
        <EyeOff className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      )}
      <span>
        {t('Total Profit')}: {isTotalSaleProfitVisible ? t('ON') : t('OFF')}
      </span>
    </button>
  );
};

interface CostMaskHintBadgeProps {
  className?: string;
}

export const CostMaskHintButton: React.FC<CostMaskHintBadgeProps> = ({ className = '' }) => {
  const { isCostRevealed, requestToggleCost } = useCostVisibility();
  const { t } = useLanguage();

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        requestToggleCost();
      }}
      className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9.5px] font-mono font-bold hover:bg-amber-200/70 dark:hover:bg-amber-900/50 transition ${className}`}
      title={
        isCostRevealed
          ? t('Hide Purchase Cost (F11)')
          : t('Show Purchase Cost (F11)')
      }
    >
      {isCostRevealed ? (
        <Eye className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <EyeOff className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
      )}
    </button>
  );
};
