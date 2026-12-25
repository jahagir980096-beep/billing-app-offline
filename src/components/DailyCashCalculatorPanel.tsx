import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Delete, X, Copy, Check, History, Trash2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CalcOperator,
  CalculatorState,
  MAX_CALC_HISTORY_ENTRIES,
  calcAppendDecimal,
  calcAppendDigit,
  calcAppendOperator,
  calcBackspace,
  calcClear,
  calcClearHistory,
  calcEvaluate,
  calcReuseHistoryResult,
  createInitialCalculatorState,
  evaluateArithmeticExpression,
  formatDisplayExpression,
  getCalcLivePreview,
} from '../utils/calculatorEngine';
import { roundMoney } from '../utils/moneyMath';

interface DailyCashCalculatorPanelProps {
  branchLabel?: string;
  onClose: () => void;
  disabledHotkeys?: boolean;
  titleLabel?: string;
  shortcutHint?: string;
  dockedInsideFlex?: boolean;
  onApplyAmount?: (amount: number) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export const DailyCashCalculatorPanel: React.FC<DailyCashCalculatorPanelProps> = ({
  branchLabel,
  onClose,
  disabledHotkeys = false,
  titleLabel,
  shortcutHint = 'F9',
  dockedInsideFlex = false,
  onApplyAmount,
}) => {
  const { t } = useLanguage();
  const panelRef = useRef<HTMLDivElement>(null);

  const [calcState, setCalcState] = useState<CalculatorState>(() => createInitialCalculatorState());
  const [copied, setCopied] = useState<boolean>(false);

  const { expression, lastFormula, errorMsg, history } = calcState;

  // Focus the docked calculator panel cleanly on mount so keyboard input works immediately
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const handleClear = useCallback(() => {
    setCalcState((prev) => calcClear(prev));
  }, []);

  const handleBackspace = useCallback(() => {
    setCalcState((prev) => calcBackspace(prev));
  }, []);

  const handleAppendDigit = useCallback((digit: string) => {
    setCalcState((prev) => calcAppendDigit(prev, digit));
  }, []);

  const handleAppendDecimal = useCallback(() => {
    setCalcState((prev) => calcAppendDecimal(prev));
  }, []);

  const handleAppendOperator = useCallback((op: CalcOperator) => {
    setCalcState((prev) => calcAppendOperator(prev, op));
  }, []);

  const handleEvaluate = useCallback(() => {
    setCalcState((prev) => calcEvaluate(prev));
  }, []);

  const handleReuseHistoryResult = useCallback((resultValue: string) => {
    setCalcState((prev) => calcReuseHistoryResult(prev, resultValue));
  }, []);

  const handleClearHistory = useCallback(() => {
    setCalcState((prev) => calcClearHistory(prev));
  }, []);

  // Live preview of current expression while typing an arithmetic chain
  const livePreview = useMemo(() => getCalcLivePreview(calcState), [calcState]);

  const handleCopyResult = () => {
    const val = errorMsg ? '0' : expression;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(val)
        .then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        })
        .catch(() => {});
    }
  };

  // Physical keyboard support (strictly NO Escape binding so Escape never closes or navigates out of Daily Cash)
  useEffect(() => {
    if (disabledHotkeys) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') return;

      // Allow staff to type freely in Daily Cash inputs (actual cash, password, date, employee filter)
      if (isEditableElement(e.target)) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleAppendDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        handleAppendDecimal();
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        handleAppendOperator(e.key);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEvaluate();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'c' || e.key === 'C' || e.key === 'Delete') {
        e.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    disabledHotkeys,
    handleAppendDigit,
    handleAppendDecimal,
    handleAppendOperator,
    handleEvaluate,
    handleBackspace,
    handleClear,
  ]);

  const keepPanelFocus = (e: React.MouseEvent) => {
    e.preventDefault();
    panelRef.current?.focus({ preventScroll: true });
  };

  const btnBase =
    'h-10 rounded-xl font-mono text-sm font-bold flex items-center justify-center transition active:scale-[0.97] select-none border';
  const btnDigit = `${btnBase} bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800`;
  const btnOp = `${btnBase} bg-cyan-50 dark:bg-cyan-950/50 border-cyan-200 dark:border-cyan-800/70 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-100 dark:hover:bg-cyan-900/60 text-base`;
  const btnAction = `${btnBase} bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700`;

  const handleApplyToField = () => {
    if (!onApplyAmount || errorMsg) return;
    const res = evaluateArithmeticExpression(expression);
    if (!res.ok) {
      setCalcState((prev) => ({ ...prev, errorMsg: res.error }));
      return;
    }
    const num = Number(res.value);
    if (!Number.isFinite(num) || num < 0) {
      setCalcState((prev) => ({ ...prev, errorMsg: 'Amount cannot be negative' }));
      return;
    }
    onApplyAmount(roundMoney(num));
  };

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      dir="ltr"
      aria-label={titleLabel || t('Daily Cash Calculator')}
      className={
        dockedInsideFlex
          ? 'no-print w-full md:w-[272px] lg:w-[284px] shrink-0 h-full bg-white dark:bg-slate-900 border-t md:border-t-0 md:border-s border-slate-300 dark:border-slate-800 shadow-sm outline-none focus:ring-2 focus:ring-cyan-500/40 flex flex-col overflow-hidden'
          : 'no-print w-full md:w-[276px] lg:w-[292px] shrink-0 self-stretch bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm outline-none focus:ring-2 focus:ring-cyan-500/40 flex flex-col'
      }
    >
      {/* Full-Height Column inside the right-side dock */}
      <div
        className={
          dockedInsideFlex
            ? 'flex flex-col h-full min-h-0 overflow-hidden'
            : 'md:sticky md:top-2 flex flex-col md:h-[calc(100vh-5.5rem)] min-h-[540px] max-h-full overflow-hidden rounded-2xl'
        }
      >
        {/* Compact Header */}
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Calculator className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black text-slate-900 dark:text-white leading-tight truncate">
                  {titleLabel || t('Cash Calculator')}
                </span>
                {shortcutHint && (
                  <span className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[9px] font-bold leading-none shrink-0">
                    {shortcutHint}
                  </span>
                )}
              </div>
              {branchLabel && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                  {branchLabel}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onApplyAmount && (
              <button
                type="button"
                onMouseDown={keepPanelFocus}
                onClick={handleApplyToField}
                title="Apply calculated amount to voucher"
                className="px-1.5 h-6 rounded-lg text-[10px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition"
              >
                Use
              </button>
            )}
            <button
              type="button"
              onMouseDown={keepPanelFocus}
              onClick={handleCopyResult}
              title={t('Copy result')}
              className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title={shortcutHint ? `${t('Hide Calculator')} (${shortcutHint})` : t('Hide Calculator')}
              aria-label={t('Close calculator')}
              className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Numeric Display */}
        <div className="p-3 bg-slate-50/70 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-h-[16px] text-right font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {lastFormula || livePreview || '\u00A0'}
          </div>
          <div
            className={`text-right font-mono font-black tracking-tight tabular-nums break-all leading-tight mt-0.5 ${
              errorMsg
                ? 'text-sm text-rose-600 dark:text-rose-400'
                : expression.length > 14
                ? 'text-lg text-slate-900 dark:text-white'
                : 'text-2xl text-slate-900 dark:text-white'
            }`}
          >
            {errorMsg || formatDisplayExpression(expression)}
          </div>
        </div>

        {/* Keypad Grid */}
        <div
          onMouseDown={keepPanelFocus}
          className="p-2.5 grid grid-cols-4 gap-1.5 bg-slate-50/30 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0"
        >
          <button
            type="button"
            onClick={handleClear}
            className={`${btnBase} bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60`}
            title="Clear (C / Delete)"
          >
            C
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className={btnAction}
            title="Backspace"
            aria-label="Backspace"
          >
            <Delete className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => handleAppendOperator('/')} className={btnOp} title="Divide (/)">
            ÷
          </button>
          <button type="button" onClick={() => handleAppendOperator('*')} className={btnOp} title="Multiply (*)">
            ×
          </button>

          <button type="button" onClick={() => handleAppendDigit('7')} className={btnDigit}>
            7
          </button>
          <button type="button" onClick={() => handleAppendDigit('8')} className={btnDigit}>
            8
          </button>
          <button type="button" onClick={() => handleAppendDigit('9')} className={btnDigit}>
            9
          </button>
          <button type="button" onClick={() => handleAppendOperator('-')} className={btnOp} title="Subtract (-)">
            −
          </button>

          <button type="button" onClick={() => handleAppendDigit('4')} className={btnDigit}>
            4
          </button>
          <button type="button" onClick={() => handleAppendDigit('5')} className={btnDigit}>
            5
          </button>
          <button type="button" onClick={() => handleAppendDigit('6')} className={btnDigit}>
            6
          </button>
          <button type="button" onClick={() => handleAppendOperator('+')} className={btnOp} title="Add (+)">
            +
          </button>

          <button type="button" onClick={() => handleAppendDigit('1')} className={btnDigit}>
            1
          </button>
          <button type="button" onClick={() => handleAppendDigit('2')} className={btnDigit}>
            2
          </button>
          <button type="button" onClick={() => handleAppendDigit('3')} className={btnDigit}>
            3
          </button>
          <button
            type="button"
            onClick={handleEvaluate}
            className="row-span-2 rounded-xl font-mono text-lg font-black flex items-center justify-center transition active:scale-[0.97] select-none bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs border border-emerald-600"
            title="Equals (Enter)"
          >
            =
          </button>

          <button type="button" onClick={() => handleAppendDigit('0')} className={`${btnDigit} col-span-2`}>
            0
          </button>
          <button type="button" onClick={handleAppendDecimal} className={btnDigit}>
            .
          </button>
        </div>

        {/* Recent Calculation History (Last 5 Calculations) */}
        <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900">
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
              <History className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>{t('Calculation History')}</span>
              <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                ({history.length}/{MAX_CALC_HISTORY_ENTRIES})
              </span>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onMouseDown={keepPanelFocus}
                onClick={handleClearHistory}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
              >
                <Trash2 className="w-3 h-3" />
                {t('Clear History')}
              </button>
            )}
          </div>

          <div
            onMouseDown={keepPanelFocus}
            className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5"
          >
            {history.length === 0 ? (
              <div className="h-full min-h-[110px] flex flex-col items-center justify-center text-center px-3 text-[11px] text-slate-400 dark:text-slate-500">
                <span>{t('No recent calculations yet.')}</span>
                <span className="text-[10px] mt-0.5">
                  {t('Last 5 results appear here — click any entry to reuse.')}
                </span>
              </div>
            ) : (
              history.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => handleReuseHistoryResult(entry.result)}
                  title={t('Click to reuse result')}
                  className="w-full text-left px-2.5 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:bg-cyan-50/70 dark:hover:bg-cyan-950/40 hover:border-cyan-300 dark:hover:border-cyan-700 transition group"
                >
                  <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {entry.formula} =
                  </div>
                  <div className="text-sm font-mono font-bold text-slate-900 dark:text-white group-hover:text-cyan-700 dark:group-hover:text-cyan-300 text-right tabular-nums truncate">
                    {entry.result}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Compact Footer Hint */}
        <div className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between shrink-0">
          <span>Enter: = · C: Clear</span>
          {shortcutHint ? (
            <span className="font-mono font-semibold">Toggle: {shortcutHint}</span>
          ) : (
            <span className="font-mono font-semibold">Side Panel</span>
          )}
        </div>
      </div>
    </aside>
  );
};
