import React, { useEffect, useState } from 'react';
import {
  applyUnifiedPrintStyle,
  DARKNESS_PRESETS,
  getPrintDarknessLevel,
  getPrintFontName,
  PRINT_FONT_LABELS,
  PRINT_FONT_OPTIONS,
  PRINT_FONT_STACKS,
  PrintDarknessLevel,
  PrintFontName,
  setPrintDarknessLevel,
  setPrintFontName,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';
import { Check, Globe, RotateCcw, Sliders } from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import {
  DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT,
  GlobalReceiptPrintAdjustment,
  ReceiptPrintFont,
  ReceiptWidthFitMode,
  sanitizeGlobalReceiptPrintAdjustment,
  useGlobalReceiptPrintAdjustment,
} from '../services/receiptPrintAdjustmentService';
import { useLanguage } from '../i18n/LanguageContext';

export interface GlobalReceiptPrintAdjustmentControlProps {
  currentUser?: EmployeeUser | null;
  /** Live preview callback so InvoiceModal / SettingsView previews update immediately while sliding */
  onDraftChange?: (draft: GlobalReceiptPrintAdjustment) => void;
  /** Optional active roll width in mm to display calculated safe width */
  activeRollWidthMm?: number;
  /** Compact inline layout (e.g. inside InvoiceModal toolbar) vs full card (SettingsView) */
  compact?: boolean;
  onSaved?: (msg: string) => void;
}

export const GlobalReceiptPrintAdjustmentControl: React.FC<
  GlobalReceiptPrintAdjustmentControlProps
> = ({
  currentUser,
  onDraftChange,
  activeRollWidthMm = 76,
  compact = false,
  onSaved,
}) => {
  const { t } = useLanguage();
  const { adjustment, saveLocalAdjustment, saveGlobalAdjustment, resetGlobalAdjustment } =
    useGlobalReceiptPrintAdjustment();
  // All logged-in staff can adjust receipt print settings (no Admin-only restriction)
  const canEdit = true;

  const [draft, setDraft] = useState<GlobalReceiptPrintAdjustment>(adjustment);
  const [darknessLevel, setDarknessLevel] = useState<PrintDarknessLevel>(() => getPrintDarknessLevel());
  const [saving, setSaving] = useState(false);
  const [hasPendingCloudSync, setHasPendingCloudSync] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDraft(adjustment);
  }, [adjustment]);

  useEffect(() => {
    applyUnifiedPrintStyle(getPrintDarknessLevel(), adjustment.fontFamily || getPrintFontName());
    return subscribeUnifiedPrintStyle(() => {
      setDarknessLevel(getPrintDarknessLevel());
    });
  }, []);

  const updateDraft = (patch: Partial<GlobalReceiptPrintAdjustment>) => {
    const next = sanitizeGlobalReceiptPrintAdjustment({ ...draft, ...patch });
    setDraft(next);
    setHasPendingCloudSync(true);
    if (patch.fontFamily) {
      setPrintFontName(next.fontFamily || 'Verdana');
    }
    // Persist immediately to localStorage so re-prints & reloads keep exact Epson TM-U220 sizing
    saveLocalAdjustment(next, currentUser);
    if (onDraftChange) onDraftChange(next);
  };

  const handleDarknessChange = (lvl: PrintDarknessLevel) => {
    const applied = setPrintDarknessLevel(lvl);
    setDarknessLevel(applied);
    applyUnifiedPrintStyle(applied, draft.fontFamily || getPrintFontName());
  };

  const hasUnsavedChanges =
    hasPendingCloudSync ||
    draft.scalePercent !== adjustment.scalePercent ||
    draft.widthFitMode !== adjustment.widthFitMode ||
    draft.customWidthMm !== adjustment.customWidthMm ||
    draft.marginTopMm !== adjustment.marginTopMm ||
    draft.marginRightMm !== adjustment.marginRightMm ||
    draft.marginBottomMm !== adjustment.marginBottomMm ||
    draft.marginLeftMm !== adjustment.marginLeftMm ||
    draft.offsetXmm !== adjustment.offsetXmm ||
    draft.offsetYmm !== adjustment.offsetYmm ||
    draft.rightSafetyPadMm !== adjustment.rightSafetyPadMm ||
    draft.fontFamily !== adjustment.fontFamily;

  const handleSave = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveGlobalAdjustment(draft, currentUser);
      if (res.savedToCloud) setHasPendingCloudSync(false);
      const msg = res.savedToCloud
        ? t('Saved globally for all existing & future branches')
        : res.warning || t('Saved locally — will sync globally when online');
      setFeedback({ type: 'ok', text: msg });
      if (onSaved) onSaved(msg);
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to save print adjustment') });
    } finally {
      setSaving(false);
    }
  };

  // One-click Auto Fix: keeps chosen font, restores safe centered fit (no side shift/clipping) and crisp normal darkness
  const handleAutoFix = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const fixed = { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT, fontFamily: draft.fontFamily || 'Verdana' };
      setDraft(fixed);
      saveLocalAdjustment(fixed, currentUser);
      if (getPrintDarknessLevel() > 3) {
        const crispLevel = setPrintDarknessLevel(3);
        setDarknessLevel(crispLevel);
        applyUnifiedPrintStyle(crispLevel, fixed.fontFamily || 'Verdana');
      }
      if (onDraftChange) onDraftChange(fixed);
      const res = await saveGlobalAdjustment(fixed, currentUser);
      if (res.savedToCloud) setHasPendingCloudSync(false);
      const msg = res.savedToCloud
        ? t('Auto Fix applied: bill centered & saved for all branches')
        : res.warning || t('Auto Fix applied locally');
      setFeedback({ type: 'ok', text: msg });
      if (onSaved) onSaved(msg);
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to auto fix') });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const defaults = { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT };
      setDraft(defaults);
      if (onDraftChange) onDraftChange(defaults);
      const res = await resetGlobalAdjustment(currentUser);
      if (res.savedToCloud) setHasPendingCloudSync(false);
      const msg = res.savedToCloud
        ? t('Reset to safe anti-clipping defaults for all branches')
        : res.warning || t('Reset locally');
      setFeedback({ type: 'ok', text: msg });
      if (onSaved) onSaved(msg);
      window.setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to reset') });
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono text-slate-900 dark:text-white disabled:opacity-60';

  return (
    <div
      className={
        compact
          ? 'p-2.5 rounded-xl bg-cyan-50/80 dark:bg-slate-900 border border-cyan-300/80 dark:border-cyan-800/70 space-y-2 text-[11px]'
          : 'p-3.5 rounded-2xl bg-cyan-50/70 dark:bg-cyan-950/25 border border-cyan-200 dark:border-cyan-800/60 space-y-3 text-xs'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sliders className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
          <span className="font-bold text-slate-900 dark:text-white">
            {t('Global Receipt Print Adjustment (All Existing & Future Branches)')}
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
            <Globe className="w-3 h-3" /> {t('Auto-Synced')}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {feedback && (
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                feedback.type === 'err'
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              }`}
            >
              {feedback.text}
            </span>
          )}
          {canEdit && (
            <>
              <label className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold text-[11px]">
                <span>{t('Font')}:</span>
                <select
                  aria-label={t('Bill Font')}
                  value={draft.fontFamily || 'Verdana'}
                  onChange={(e) => updateDraft({ fontFamily: e.target.value as ReceiptPrintFont })}
                  style={{ fontFamily: PRINT_FONT_STACKS[draft.fontFamily || 'Verdana'] }}
                  className="bg-transparent text-slate-900 dark:text-white font-bold text-[11px] outline-none cursor-pointer py-0.5"
                >
                  {PRINT_FONT_OPTIONS.map((fontOption: PrintFontName) => (
                    <option
                      key={fontOption}
                      value={fontOption}
                      style={{ fontFamily: PRINT_FONT_STACKS[fontOption] }}
                    >
                      {PRINT_FONT_LABELS[fontOption]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={saving}
                onClick={handleAutoFix}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-white font-bold text-[11px] disabled:opacity-50"
                title={t('Auto Fix: center bill, remove side shift & clipping, save for all branches')}
              >
                <Check className="w-3 h-3" /> {t('Auto Fix')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-[11px] disabled:opacity-50"
                title={t('Restore default safe anti-clipping fit for all branches')}
              >
                <RotateCcw className="w-3 h-3" /> {t('Reset')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] text-white transition disabled:opacity-50 ${
                  hasUnsavedChanges
                    ? 'bg-cyan-600 hover:bg-cyan-500 shadow-sm'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                <Check className="w-3 h-3" />
                {saving
                  ? t('Saving...')
                  : hasUnsavedChanges
                  ? t('Save Globally (All Branches)')
                  : t('Saved Globally')}
              </button>
            </>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="text-[10.5px] text-slate-600 dark:text-slate-400">
          {t('Managed globally by Admin. Applied automatically to every receipt printed from this branch.')}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
        {/* Scale % */}
        <div className="col-span-2">
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5 font-semibold">
            {t('Scale %')} ({draft.scalePercent}%)
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="range"
              min={65}
              max={115}
              step={1}
              disabled={!canEdit}
              value={draft.scalePercent}
              onChange={(e) => updateDraft({ scalePercent: Number(e.target.value) || 100 })}
              className="flex-1 accent-cyan-600 cursor-pointer"
            />
            <input
              type="number"
              min={65}
              max={115}
              step={1}
              disabled={!canEdit}
              value={draft.scalePercent}
              onChange={(e) => updateDraft({ scalePercent: Number(e.target.value) || 100 })}
              className="w-14 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-center font-mono text-xs text-slate-900 dark:text-white disabled:opacity-60"
            />
          </div>
        </div>

        {/* Width Fit Mode */}
        <div className="col-span-2">
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5 font-semibold">
            {t('Width Fit')} ({activeRollWidthMm}mm)
          </label>
          <div className="flex items-center gap-1.5">
            <select
              disabled={!canEdit}
              value={draft.widthFitMode}
              onChange={(e) =>
                updateDraft({ widthFitMode: e.target.value as ReceiptWidthFitMode })
              }
              className={`${inputCls} font-sans font-semibold`}
            >
              <option value="auto_safe">{t('Auto Safe (No Right Clip)')}</option>
              <option value="compact_fit">{t('Compact Fit (-3mm Safe)')}</option>
              <option value="full_roll">{t('Full Roll Width')}</option>
              <option value="custom_mm">{t('Custom Width (mm)')}</option>
            </select>
            {draft.widthFitMode === 'custom_mm' && (
              <input
                type="number"
                min={42}
                max={80}
                step={0.5}
                disabled={!canEdit}
                value={draft.customWidthMm}
                onChange={(e) => updateDraft({ customWidthMm: Number(e.target.value) || 63.5 })}
                className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-center font-mono text-xs text-slate-900 dark:text-white disabled:opacity-60"
                title={t('Custom printable width in mm')}
              />
            )}
          </div>
        </div>

        {/* Left & Right Margin */}
        <div>
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
            {t('Margin L (mm)')}
          </label>
          <input
            type="number"
            min={0}
            max={20}
            step={0.5}
            disabled={!canEdit}
            value={draft.marginLeftMm}
            onChange={(e) => updateDraft({ marginLeftMm: Number(e.target.value) || 0 })}
            className={inputCls}
          />
        </div>
        <div>
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
            {t('Margin R (mm)')}
          </label>
          <input
            type="number"
            min={0}
            max={20}
            step={0.5}
            disabled={!canEdit}
            value={draft.marginRightMm}
            onChange={(e) => updateDraft({ marginRightMm: Number(e.target.value) || 0 })}
            className={inputCls}
          />
        </div>

        {/* Horizontal & Vertical Offset */}
        <div>
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
            {t('Offset X (mm)')}
          </label>
          <input
            type="number"
            min={-12}
            max={12}
            step={0.1}
            disabled={!canEdit}
            value={draft.offsetXmm}
            onChange={(e) => updateDraft({ offsetXmm: Number(e.target.value) || 0 })}
            className={inputCls}
            title={t('Negative shifts left away from right edge; positive shifts right')}
          />
        </div>
        <div>
          <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
            {t('Offset Y (mm)')}
          </label>
          <input
            type="number"
            min={-12}
            max={12}
            step={0.1}
            disabled={!canEdit}
            value={draft.offsetYmm}
            onChange={(e) => updateDraft({ offsetYmm: Number(e.target.value) || 0 })}
            className={inputCls}
          />
        </div>
      </div>

      {!compact && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
          <div>
            <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
              {t('Top Margin (mm)')}
            </label>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              disabled={!canEdit}
              value={draft.marginTopMm}
              onChange={(e) => updateDraft({ marginTopMm: Number(e.target.value) || 0 })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
              {t('Bottom Margin (mm)')}
            </label>
            <input
              type="number"
              min={0}
              max={20}
              step={0.5}
              disabled={!canEdit}
              value={draft.marginBottomMm}
              onChange={(e) => updateDraft({ marginBottomMm: Number(e.target.value) || 0 })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5">
              {t('Right Safety Pad (mm)')}
            </label>
            <input
              type="number"
              min={0.5}
              max={8}
              step={0.5}
              disabled={!canEdit}
              value={draft.rightSafetyPadMm}
              onChange={(e) => updateDraft({ rightSafetyPadMm: Number(e.target.value) || 2 })}
              className={inputCls}
            />
          </div>
          <div className="flex items-end">
            <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
              {adjustment.updatedAt
                ? `${t('Last synced')}: ${adjustment.updatedBy || 'Admin'} (${adjustment.updatedAt.slice(0, 16).replace('T', ' ')})`
                : t('Using built-in anti-clipping default across all branches.')}
            </div>
          </div>
        </div>
      )}

      {/* Real Working Dynamic Print Font & Real Working Print Darkness Control (Applies Live & Print) */}
      <div
        data-erp-unified-print-darkness-bar="true"
        className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-[11px]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold"
            style={{ fontFamily: PRINT_FONT_STACKS[draft.fontFamily || 'Verdana'] }}
          >
            {PRINT_FONT_LABELS[draft.fontFamily || 'Verdana']} · Abc 123 · QAR 99.00
          </span>
          <span className="font-bold text-slate-700 dark:text-slate-300">{t('Print Darkness')}:</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5">
            {([1, 2, 3, 4, 5] as PrintDarknessLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => handleDarknessChange(lvl)}
                className={`w-6 h-5 rounded text-[10px] font-bold transition cursor-pointer ${
                  darknessLevel === lvl
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title={DARKNESS_PRESETS[lvl].label}
              >
                {lvl}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={1}
            max={5}
            step={1}
            aria-label={t('Print Darkness Level')}
            value={darknessLevel}
            onChange={(e) => handleDarknessChange(Number(e.target.value) as PrintDarknessLevel)}
            className="w-28 accent-indigo-600 cursor-pointer"
          />
          <span className="font-mono font-bold text-slate-900 dark:text-white min-w-[130px]">
            {DARKNESS_PRESETS[darknessLevel].label}
          </span>
        </div>
      </div>
    </div>
  );
};
