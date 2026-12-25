import React, { useEffect, useState } from 'react';
import { CheckSquare, Printer, Sliders, X } from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { useLanguage } from '../i18n/LanguageContext';
import { PrinterProfileIndicatorBar } from './PrinterProfileWidgets';
import { GlobalReceiptPrintAdjustmentControl } from './GlobalReceiptPrintAdjustmentControl';
import {
  GlobalReceiptPrintAdjustment,
  useGlobalReceiptPrintAdjustment,
} from '../services/receiptPrintAdjustmentService';
import {
  applyUnifiedPrintStyle,
  getPrintDarknessLevel,
  getPrintFontName,
  getPrintFontStack,
  PRINT_FONT_LABELS,
  PRINT_FONT_OPTIONS,
  PRINT_FONT_STACKS,
  PrintDarknessLevel,
  PrintFontName,
  setPrintFontName,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';
import { BarcodePrinterProfile, BillPrinterProfile } from '../services/printerProfileService';

export interface PrintFormatOption {
  id: string;
  label: string;
}

export interface UnifiedPrintModalChromeProps {
  /** Document title displayed in the InvoiceModal-style metadata strip (e.g. "CASH CLOSING", "PAYMENT VOUCHER") */
  documentTitle: string;
  /** Branch name displayed in the metadata strip */
  branchTitle: string;
  /** Branch ID passed to PrinterProfileIndicatorBar */
  branchId?: string;
  /** Logged-in user for printer profile & print fit controls */
  currentUser?: EmployeeUser | null;
  /** Printer profile type: 'bill' (default) or 'barcode' */
  printerKind?: 'bill' | 'barcode';
  /** Active paper label displayed inside PrinterProfileIndicatorBar (e.g., "A4", "76mm", "58mm") */
  activePaperLabel: string;
  /** Paper format pill buttons shown at top-left (exact InvoiceModal style) */
  formatOptions?: PrintFormatOption[];
  activeFormatId?: string;
  onSelectFormat?: (id: string) => void;
  /** Optional thermal/receipt font size & bold controls */
  showFontSizeControl?: boolean;
  fontSizePx?: number;
  onFontSizeChange?: (px: number) => void;
  isBold?: boolean;
  onToggleBold?: () => void;
  /** Optional active roll width in mm passed to Print Fit panel */
  activeRollWidthMm?: number;
  /** Live callback when user changes Print Fit settings (Font / Scale / Margin / Darkness) */
  onReceiptAdjDraftChange?: (draft: GlobalReceiptPrintAdjustment) => void;
  /** Callback when user picks a printer from the Change Printer dropdown */
  onPrinterProfileApplied?: (profile: BillPrinterProfile | BarcodePrinterProfile) => void;
  /** Optional Test Print action */
  onTestPrint?: () => void;
  /** Primary Print action */
  onPrint?: () => void;
  printLabel?: string;
  printDisabled?: boolean;
  /** Optional extra controls rendered on the left (after format pills) or right (before Close X) */
  extraLeftControls?: React.ReactNode;
  extraRightControls?: React.ReactNode;
  /** Optional extra metadata shown after Branch in the summary strip */
  extraMeta?: React.ReactNode;
  /** Optional status notice pill displayed on the right of the metadata strip */
  statusToast?: React.ReactNode;
  /** Close modal callback */
  onClose: () => void;
}

/**
 * MY ERP SHOP — Unified Invoice-Style Print Modal Header & Printer Control Bar.
 *
 * Ensures EVERY print modal (Cash Closing, Shop Access, Payment Voucher, Recharge,
 * Official Cash Voucher, Warranty Diary, Repair Handover/RMA, Sold Items A4) renders the
 * exact same top paper format selector, Font/Darkness Print Fit bar, PrinterProfileIndicatorBar
 * ("Bill Printer · Model · Paper · Saved on This PC · Change Printer"), Test Print, and Print
 * buttons as InvoiceModal.
 */
export const UnifiedPrintModalChrome: React.FC<UnifiedPrintModalChromeProps> = ({
  documentTitle,
  branchTitle,
  branchId,
  currentUser,
  printerKind = 'bill',
  activePaperLabel,
  formatOptions,
  activeFormatId,
  onSelectFormat,
  showFontSizeControl = false,
  fontSizePx = 14,
  onFontSizeChange,
  isBold = false,
  onToggleBold,
  activeRollWidthMm = 76,
  onReceiptAdjDraftChange,
  onPrinterProfileApplied,
  onTestPrint,
  onPrint,
  printLabel,
  printDisabled = false,
  extraLeftControls,
  extraRightControls,
  extraMeta,
  statusToast,
  onClose,
}) => {
  const { t, dir } = useLanguage();
  const { adjustment, saveLocalAdjustment } = useGlobalReceiptPrintAdjustment();
  const [showPrintFitPanel, setShowPrintFitPanel] = useState(false);
  const [showMobileOptions, setShowMobileOptions] = useState(false);
  const [darknessLevel, setDarknessLevel] = useState<PrintDarknessLevel>(() =>
    getPrintDarknessLevel()
  );
  const [fontName, setFontName] = useState<PrintFontName>(() => adjustment.fontFamily || getPrintFontName());

  const handleDirectFontChange = (nextFont: PrintFontName) => {
    const applied = setPrintFontName(nextFont);
    setFontName(applied);
    const saved = saveLocalAdjustment({ ...adjustment, fontFamily: applied }, currentUser);
    if (onReceiptAdjDraftChange) onReceiptAdjDraftChange(saved);
  };

  useEffect(() => {
    const nextFont = adjustment.fontFamily || getPrintFontName();
    setFontName(nextFont);
    applyUnifiedPrintStyle(getPrintDarknessLevel(), nextFont);
  }, [adjustment.fontFamily]);

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => {
      setDarknessLevel(getPrintDarknessLevel());
      setFontName(getPrintFontName());
    });
  }, []);

  return (
    <>
      {/* Mobile Compact Header (< md): keeps Live Print Preview immediately visible above the fold */}
      <div
        dir={dir}
        data-erp-unified-print-mobile-bar="true"
        className="no-print md:hidden shrink-0 bg-white dark:bg-slate-900 border-b border-pink-100 dark:border-slate-800"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white truncate uppercase">
                {documentTitle}
              </span>
              <span
                className="shrink-0 px-1.5 py-0.5 rounded-md bg-pink-50 dark:bg-pink-950/70 border border-pink-200 dark:border-pink-800 text-[10px] font-extrabold text-pink-700 dark:text-pink-300"
                dir="ltr"
              >
                {activePaperLabel}
              </span>
            </div>
            <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {branchTitle}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobileOptions((v) => !v)}
              aria-expanded={showMobileOptions}
              aria-label={t('Print Options')}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border text-[11px] font-bold transition ${
                showMobileOptions
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-pink-50 dark:bg-slate-800 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-slate-700'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>

            {onPrint && (
              <button
                type="button"
                disabled={printDisabled}
                onClick={onPrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-pink-600 hover:bg-pink-500 active:scale-[0.98] disabled:opacity-50 text-white rounded-xl text-xs font-extrabold whitespace-nowrap shadow-xs transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t('Print')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close')}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl bg-slate-100 dark:bg-slate-800 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {statusToast && (
          <div className="px-3 pb-2 flex items-center gap-2 text-[11px]">{statusToast}</div>
        )}

        {showMobileOptions && (
          <div className="px-3 pb-3 pt-2 border-t border-pink-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900 space-y-2.5 max-h-[50vh] overflow-y-auto text-xs">
            {formatOptions && formatOptions.length > 0 && onSelectFormat && (
              <div className="flex flex-wrap gap-1.5">
                {formatOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectFormat(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                      activeFormatId === opt.id
                        ? 'bg-pink-600 text-white border-pink-600'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {extraLeftControls && <div className="flex flex-wrap gap-1.5">{extraLeftControls}</div>}

            <div className="flex flex-wrap items-center gap-2">
              {printerKind !== 'barcode' && (
                <div className="flex-1 min-w-[160px] flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-pink-200 dark:border-pink-800 rounded-xl px-2.5 py-1.5">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold text-[11px] whitespace-nowrap">
                    {t('Font')}:
                  </span>
                  <select
                    aria-label={t('Bill Font')}
                    value={fontName}
                    onChange={(e) => handleDirectFontChange(e.target.value as PrintFontName)}
                    style={{ fontFamily: getPrintFontStack(fontName) }}
                    className="flex-1 min-w-0 bg-transparent text-slate-900 dark:text-white font-bold text-[11px] outline-none cursor-pointer"
                  >
                    {PRINT_FONT_OPTIONS.map((fontOpt) => (
                      <option
                        key={fontOpt}
                        value={fontOpt}
                        style={{ fontFamily: PRINT_FONT_STACKS[fontOpt] }}
                      >
                        {PRINT_FONT_LABELS[fontOpt]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowPrintFitPanel((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl border font-bold text-[11px] inline-flex items-center gap-1 whitespace-nowrap ${
                  showPrintFitPanel
                    ? 'bg-pink-600 text-white border-pink-600'
                    : 'bg-pink-50 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-800'
                }`}
              >
                <Sliders className="w-3 h-3" />
                <span>{t('Print Fit')}</span>
                <span className="text-[10px] opacity-80 ltr-keep">D{darknessLevel}</span>
              </button>

              {onTestPrint && (
                <button
                  type="button"
                  onClick={onTestPrint}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white rounded-xl font-bold text-[11px] whitespace-nowrap"
                >
                  <CheckSquare className="w-3.5 h-3.5" /> {t('Test Print')}
                </button>
              )}
            </div>

            {showFontSizeControl && onFontSizeChange && (
              <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-pink-200 dark:border-pink-800 rounded-xl px-2.5 py-1.5">
                <span className="text-slate-600 dark:text-slate-400 font-semibold text-[11px]">
                  {t('Size')}:
                </span>
                <input
                  type="range"
                  min={11}
                  max={20}
                  step={1}
                  value={fontSizePx}
                  onChange={(e) =>
                    onFontSizeChange(Math.max(11, Math.min(20, Number(e.target.value) || 14)))
                  }
                  className="flex-1 accent-pink-600 cursor-pointer"
                  aria-label={t('Bill Font Size')}
                />
                <span className="font-mono font-black text-pink-700 dark:text-pink-300 w-9 text-center ltr-keep text-[11px]">
                  {fontSizePx}px
                </span>
                {onToggleBold && (
                  <button
                    type="button"
                    onClick={onToggleBold}
                    className={`px-2 py-0.5 rounded-lg border font-black text-[11px] ${
                      isBold
                        ? 'bg-pink-600 text-white border-pink-600'
                        : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:border-slate-600'
                    }`}
                  >
                    B
                  </button>
                )}
              </div>
            )}

            {extraRightControls && <div className="flex flex-wrap gap-1.5">{extraRightControls}</div>}

            <PrinterProfileIndicatorBar
              kind={printerKind}
              branchId={branchId}
              currentUser={currentUser}
              activePaperLabel={activePaperLabel}
              compact
              onProfileApplied={onPrinterProfileApplied}
            />

            {showPrintFitPanel && (
              <GlobalReceiptPrintAdjustmentControl
                compact
                currentUser={currentUser}
                activeRollWidthMm={activeRollWidthMm}
                onDraftChange={onReceiptAdjDraftChange}
              />
            )}

            {extraMeta && (
              <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-400">
                {extraMeta}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Header (md+): Exact preserved InvoiceModal-style Toolbar & Printer Bar */}
      <div className="hidden md:block no-print shrink-0">
        {/* Row 1: Exact InvoiceModal Top Toolbar */}
        <div
          dir={dir}
          data-erp-unified-print-toolbar="true"
          className="no-print shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            {formatOptions && formatOptions.length > 0 && onSelectFormat && (
              <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-300 dark:border-slate-700 flex-wrap">
                {formatOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectFormat(opt.id)}
                    className={`px-2.5 py-1 rounded-lg font-bold whitespace-nowrap shrink-0 transition ${
                      activeFormatId === opt.id
                        ? 'bg-pink-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {extraLeftControls}

            {printerKind !== 'barcode' && (
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-pink-300 dark:border-pink-700 rounded-xl px-2 py-1">
                <span className="text-slate-600 dark:text-slate-400 font-semibold whitespace-nowrap">
                  {t('Font')}:
                </span>
                <select
                  data-erp-direct-font-select="true"
                  aria-label={t('Bill Font')}
                  value={fontName}
                  onChange={(e) => handleDirectFontChange(e.target.value as PrintFontName)}
                  style={{ fontFamily: getPrintFontStack(fontName) }}
                  className="bg-transparent text-slate-900 dark:text-white font-bold text-[11px] outline-none cursor-pointer pr-1"
                  title={t('Change Bill Font Style (applies live & on print)')}
                >
                  {PRINT_FONT_OPTIONS.map((fontOpt) => (
                    <option
                      key={fontOpt}
                      value={fontOpt}
                      style={{ fontFamily: PRINT_FONT_STACKS[fontOpt] }}
                    >
                      {PRINT_FONT_LABELS[fontOpt]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {showFontSizeControl && onFontSizeChange && (
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-pink-300 dark:border-pink-700 rounded-xl px-2.5 py-1">
                <span className="text-slate-600 dark:text-slate-400 font-semibold whitespace-nowrap">
                  {t('Size')}:
                </span>
                <input
                  type="range"
                  min={11}
                  max={20}
                  step={1}
                  value={fontSizePx}
                  onChange={(e) =>
                    onFontSizeChange(Math.max(11, Math.min(20, Number(e.target.value) || 14)))
                  }
                  className="w-16 accent-pink-600 cursor-pointer"
                  aria-label={t('Bill Font Size')}
                />
                <span className="font-mono font-black text-pink-700 dark:text-pink-300 w-9 text-center ltr-keep">
                  {fontSizePx}px
                </span>
                {onToggleBold && (
                  <button
                    type="button"
                    onClick={onToggleBold}
                    className={`px-2 py-0.5 rounded-lg border font-black text-[11px] transition ${
                      isBold
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-pink-600 dark:border-pink-600'
                        : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                    }`}
                    title={t('Toggle Bold Thermal Bill Text')}
                  >
                    B
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowPrintFitPanel((v) => !v)}
              className={`px-2.5 py-1 rounded-xl border font-bold text-[11px] flex items-center gap-1 transition whitespace-nowrap ${
                showPrintFitPanel
                  ? 'bg-pink-600 text-white border-pink-600'
                  : 'bg-pink-50 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 border-pink-300 dark:border-pink-700 hover:bg-pink-100'
              }`}
              title={t('Global Receipt Width, Font, Darkness, Scale & Margin Adjustment (All Branches)')}
            >
              <Sliders className="w-3 h-3" />
              <span>{t('Print Fit')}</span>
              <span className="text-[10px] opacity-80 ltr-keep">
                ({fontName} · D{darknessLevel})
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onTestPrint && (
              <button
                type="button"
                onClick={onTestPrint}
                className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-xl font-bold whitespace-nowrap shrink-0 transition"
                title={t('Run a Test Print with current branch paper margin & font settings')}
              >
                <CheckSquare className="w-3.5 h-3.5" /> {t('Test Print')}
              </button>
            )}

            {onPrint && (
              <button
                type="button"
                disabled={printDisabled}
                onClick={onPrint}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white rounded-xl font-bold whitespace-nowrap shrink-0 shadow-sm transition"
              >
                <Printer className="w-3.5 h-3.5" /> {printLabel || t('Print')}
              </button>
            )}

            {extraRightControls}

            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close')}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Row 2: Exact InvoiceModal Printer Model Bar + Document Strip + Expandable Print Fit Panel */}
        <div
          dir={dir}
          className="no-print shrink-0 px-4 sm:px-5 py-2 bg-slate-100 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 space-y-1.5"
        >
          <PrinterProfileIndicatorBar
            kind={printerKind}
            branchId={branchId}
            currentUser={currentUser}
            activePaperLabel={activePaperLabel}
            compact
            onProfileApplied={onPrinterProfileApplied}
          />

          <div className="text-[10.5px] font-mono text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span className="truncate">
              {t('Document')}:{' '}
              <strong className="text-pink-700 dark:text-pink-400 uppercase">{documentTitle}</strong> •{' '}
              {t('Branch')}: <strong className="text-slate-900 dark:text-white">{branchTitle}</strong>
              {extraMeta ? <> • {extraMeta}</> : null}
            </span>
            {statusToast && <div className="flex items-center gap-2">{statusToast}</div>}
          </div>

          {showPrintFitPanel && (
            <div className="pt-1">
              <GlobalReceiptPrintAdjustmentControl
                compact
                currentUser={currentUser}
                activeRollWidthMm={activeRollWidthMm}
                onDraftChange={onReceiptAdjDraftChange}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
};
