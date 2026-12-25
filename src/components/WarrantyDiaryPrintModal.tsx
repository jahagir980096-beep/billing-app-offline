import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { resolveCommonPrintHeaderData } from '../utils/commonPrintHeader';
import {
  Check,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Branch,
  EmployeeUser,
  WarrantyDiaryEntry,
  WarrantyDiaryPaperSize,
  WarrantyDiaryPrintSettings,
  WarrantyDiaryPrinterPreset,
} from '../types/erp';
import { useLanguage } from '../i18n/LanguageContext';
import { erpStore } from '../services/erpStore';
import { printHtmlInHiddenIframe } from '../utils/directPrint';
import {
  isDesktopPrinterBridgeAvailable,
  listInstalledSystemPrinters,
} from '../services/networkPrintTransport';
import {
  applyWarrantyDiaryPrinterPreset,
  buildWarrantyDiaryPrintDocument,
  loadWarrantyDiaryPrintSettings,
  resetWarrantyDiaryPrintSettings,
  saveWarrantyDiaryPrintSettings,
  WarrantyDiaryPrintLabels,
} from '../utils/warrantyDiaryPrint';
import type { DesktopSystemPrinter } from '../../electron/types';
import type { BillPrinterProfile } from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import {
  buildUnifiedPrintCss,
  PRINT_GOOGLE_FONTS_LINK_HTML,
  subscribeUnifiedPrintStyle,
} from '../services/unifiedPrintStyleService';

export type WarrantyPrintScopeMode = 'single' | 'two' | 'selected' | 'complete';

export interface WarrantyDiaryPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  branch: Branch;
  entries: WarrantyDiaryEntry[];
  currentUser?: EmployeeUser | null;
  initialSelectedIds?: string[];
  initialScopeMode?: WarrantyPrintScopeMode;
  reportTitle?: string;
  printedBy?: string;
}

export const WarrantyDiaryPrintModal: React.FC<WarrantyDiaryPrintModalProps> = ({
  isOpen,
  onClose,
  branch,
  entries,
  currentUser,
  initialSelectedIds = [],
  initialScopeMode = 'complete',
  reportTitle,
  printedBy,
}) => {
  const { tr, dir } = useLanguage();
  const wd = tr.warrantyDiary;

  // Strict branch isolation guard
  const branchEntries = useMemo(
    () => entries.filter((e) => e.branchId === branch.id),
    [entries, branch.id]
  );

  const [settings, setSettings] = useState<WarrantyDiaryPrintSettings>(() =>
    loadWarrantyDiaryPrintSettings(branch.id)
  );
  const [scopeMode, setScopeMode] = useState<WarrantyPrintScopeMode>(initialScopeMode);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [osPrinters, setOsPrinters] = useState<DesktopSystemPrinter[]>([]);
  const [isDesktop, setIsDesktop] = useState(false);
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false);
  const [styleTick, setStyleTick] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    return subscribeUnifiedPrintStyle(() => setStyleTick((v) => v + 1));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSettings(loadWarrantyDiaryPrintSettings(branch.id));
    setFeedback(null);

    const validInitial = initialSelectedIds.filter((id) =>
      branchEntries.some((entry) => entry.id === id)
    );
    if (validInitial.length > 0) {
      setSelectedIds(validInitial);
      if (initialScopeMode === 'single' || validInitial.length === 1) {
        setScopeMode('single');
      } else if (initialScopeMode === 'two' || validInitial.length === 2) {
        setScopeMode('two');
      } else {
        setScopeMode(initialScopeMode);
      }
    } else {
      setSelectedIds(branchEntries.slice(0, 2).map((e) => e.id));
      setScopeMode(initialScopeMode);
    }

    const desktopAvailable = isDesktopPrinterBridgeAvailable();
    setIsDesktop(desktopAvailable);
    if (desktopAvailable) {
      void listInstalledSystemPrinters().then((res) => {
        if (res.ok && Array.isArray(res.printers)) {
          setOsPrinters(res.printers);
        }
      });
    } else {
      setOsPrinters([]);
    }
  }, [isOpen, branch.id, branchEntries, initialSelectedIds, initialScopeMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const entriesToPrint = useMemo(() => {
    if (branchEntries.length === 0) return [];
    if (scopeMode === 'complete') return branchEntries;
    if (scopeMode === 'single') {
      const picked = branchEntries.find((e) => selectedIds.includes(e.id)) || branchEntries[0];
      return picked ? [picked] : [];
    }
    if (scopeMode === 'two') {
      const picked = branchEntries.filter((e) => selectedIds.includes(e.id)).slice(0, 2);
      if (picked.length > 0) return picked;
      return branchEntries.slice(0, 2);
    }
    const selected = branchEntries.filter((e) => selectedIds.includes(e.id));
    return selected.length > 0 ? selected : branchEntries.slice(0, 1);
  }, [branchEntries, scopeMode, selectedIds]);

  const printLabels: WarrantyDiaryPrintLabels = useMemo(
    () => ({
      appName: 'MY ERP SHOP',
      diaryTitle: wd.moduleTitle,
      branch: wd.branchLabel,
      entryNumber: wd.colEntryNumber,
      date: wd.colDate,
      entryType: wd.colEntryType,
      supplier: wd.colSupplier,
      contact: wd.colContact,
      mobile: wd.labelContactMobile,
      carriedBy: wd.colCarriedBy,
      products: wd.colProductName,
      itemCode: wd.colItemCode,
      companyName: wd.colCompanyName,
      description: wd.colDescription,
      originalProduct: wd.labelOriginalProductName,
      replacementProduct: wd.labelReplacementProductName,
      quantity: wd.colQuantity,
      purchaseCost: wd.colPurchaseCost,
      totalCost: wd.colTotalCost,
      amount: wd.colPurchaseCost,
      totalAmount: wd.colTotalCost,
      barcode: wd.colBarcode,
      billNumber: wd.colBillNumber,
      status: wd.colStatus,
      notes: wd.colNotes,
      totalRecords: wd.summaryTotalRecords,
      totalQty: wd.printTotalQty,
      printedAt: wd.printPrintedAt,
      reportScope: wd.printScopeLabel,
      nonInventoryFootnote: wd.zeroStockNoticeBody,
      entryTypeLabels: {
        receipt_product: wd.badgeReceipt,
        change_receipt_product: wd.badgeChange,
        bill_return_received: wd.badgeReturn,
      },
      statusLabels: {
        SENDING_PRODUCT: wd.statusSendingItem || wd.statusSendingProduct,
        PENDING_PRODUCT: wd.statusPendingItem || wd.statusPendingProduct,
        PRODUCT_RECEIVED: wd.statusReceivingItem || wd.statusProductReceived,
        CHANGE_PRODUCT_RECEIVED: wd.statusChangeItemReceived || wd.statusChangeProductReceived,
        RETURN_BILL_RECEIVED: wd.statusReturnBillReceived,
        RECORDED: wd.statusRecorded,
      },
    }),
    [wd]
  );

  const builtDoc = useMemo(() => {
    const nowLabel = new Date().toLocaleString();
    const shopSettings = erpStore.settings;
    const hdr = resolveCommonPrintHeaderData(branch.id);
    return buildWarrantyDiaryPrintDocument(
      {
        branchId: branch.id,
        branchName: hdr.shopNameEn,
        branchTitle: hdr.branchTitle,
        shopNameEn: hdr.shopNameEn,
        shopNameAr: hdr.shopNameAr,
        shopLogoUrl: hdr.logoUrl || branch.logoUrl || '',
        branchPhone: hdr.phone,
        branchAddress: hdr.address,
        branchAddressAr: hdr.addressAr,
        branchCrNumber: hdr.crNumber || shopSettings?.crNumber || '',
        branchVatNumber: shopSettings?.vatNumber || '',
        footerTermsEn: shopSettings?.termsEn || '',
        footerNote: shopSettings?.a4FooterNote || '',
        reportTitle: reportTitle || wd.moduleTitle,
        entries: entriesToPrint,
        printedBy,
        printedAtLabel: nowLabel,
      },
      settings,
      dir,
      printLabels
    );
  }, [branch, entriesToPrint, reportTitle, printedBy, settings, dir, printLabels, wd.moduleTitle, styleTick]);

  const previewSrcDoc = useMemo(() => {
    void styleTick;
    const isThermalPaper =
      settings.paperSize === '58mm' ||
      settings.paperSize === '76mm' ||
      settings.paperSize === '80mm';
    return `<!DOCTYPE html>
<html lang="en" dir="${dir}">
<head>
  <meta charset="utf-8" />
  ${PRINT_GOOGLE_FONTS_LINK_HTML}
  <style>
    html, body { margin: 0; padding: 10px; background: #ffffff; color: #000000; }
    ${builtDoc.extraCss}
    ${buildUnifiedPrintCss()}
  </style>
</head>
<body data-erp-print-surface="true" class="${isThermalPaper ? 'erp-common-print-thermal' : 'erp-common-print-doc'}">
  ${builtDoc.bodyHtml}
</body>
</html>`;
  }, [builtDoc, dir, settings.paperSize, styleTick]);

  if (!isOpen) return null;

  const updateField = <K extends keyof WarrantyDiaryPrintSettings>(
    key: K,
    value: WarrantyDiaryPrintSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setFeedback(null);
  };

  const handlePresetChange = (preset: WarrantyDiaryPrinterPreset) => {
    setSettings((prev) => applyWarrantyDiaryPrinterPreset(preset, prev));
    setFeedback(null);
  };

  const handleSaveSettings = () => {
    const saved = saveWarrantyDiaryPrintSettings(branch.id, settings);
    setSettings(saved);
    setFeedback({ type: 'success', text: wd.printSettingsSaved });
  };

  const handleResetSettings = () => {
    const reset = resetWarrantyDiaryPrintSettings(branch.id);
    setSettings(reset);
    setFeedback({ type: 'success', text: wd.printSettingsReset });
  };

  const toggleRecordSelection = (entryId: string) => {
    setSelectedIds((prev) => {
      if (scopeMode === 'single') return [entryId];
      if (prev.includes(entryId)) {
        return prev.filter((id) => id !== entryId);
      }
      if (scopeMode === 'two' && prev.length >= 2) {
        return [prev[1], entryId];
      }
      return [...prev, entryId];
    });
  };

  const triggerPrint = (forceSystemDialog: boolean) => {
    if (entriesToPrint.length === 0) {
      setFeedback({ type: 'error', text: wd.printNoRecordsSelected });
      return;
    }

    const useSilent =
      !forceSystemDialog &&
      isDesktop &&
      settings.printerId !== 'system_dialog' &&
      Boolean(settings.printerId.trim());

    printHtmlInHiddenIframe(builtDoc.bodyHtml, {
      title: builtDoc.title,
      pageCss: builtDoc.pageCss,
      extraCss: builtDoc.extraCss,
      dir,
      excludeGlobalStyles: true,
      printerName: settings.printerId !== 'system_dialog' ? settings.printerId : undefined,
      silent: useSilent,
      strictSilentPrinter: useSilent,
      copies: settings.copies,
      onSilentPrintError: (err) => {
        setFeedback({
          type: 'error',
          text: err.error || wd.printFailedNotice,
        });
      },
    });

    if (useSilent) {
      setFeedback({
        type: 'success',
        text: wd.printSentSuccess.replace('{printer}', settings.printerId),
      });
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 p-2 sm:p-4 backdrop-blur-[1px]"
      dir={dir}
      role="dialog"
      aria-modal="true"
      aria-label={wd.printModalTitle}
    >
      <div className="flex h-[95vh] max-h-[95vh] w-full max-w-[1360px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <UnifiedPrintModalChrome
          documentTitle={wd.printModalTitle}
          branchTitle={branch.shopName || branch.name}
          branchId={branch.id}
          currentUser={currentUser}
          printerKind="bill"
          activePaperLabel={settings.paperSize === '52x25mm' ? 'A4' : settings.paperSize}
          formatOptions={[
            { id: 'A4', label: 'A4 Sheet' },
            { id: 'A5', label: 'A5 / Half-A4' },
            { id: '76mm', label: '76mm TM-U220' },
            { id: '80mm', label: '80mm POS' },
            { id: '58mm', label: '58mm (57.5mm)' },
          ]}
          activeFormatId={settings.paperSize === '52x25mm' ? 'A4' : settings.paperSize}
          onSelectFormat={(id) => updateField('paperSize', id as WarrantyDiaryPaperSize)}
          activeRollWidthMm={
            settings.paperSize === '58mm' ? 58 : settings.paperSize === '80mm' ? 80 : 76
          }
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.paperSize === 'A4') updateField('paperSize', 'A4');
            else if (billProf.paperSize === 'HALF_A4') updateField('paperSize', 'A5');
            else if (
              billProf.paperSize === '58mm' ||
              billProf.paperSize === '76mm' ||
              billProf.paperSize === '80mm'
            ) {
              updateField('paperSize', billProf.paperSize);
            }
            if (billProf.printerName) {
              updateField('printerId', billProf.printerName);
            }
          }}
          onTestPrint={() => triggerPrint(true)}
          onPrint={() => triggerPrint(false)}
          extraRightControls={
            <>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap shrink-0"
              >
                <Save className="h-3.5 w-3.5" />
                {wd.printSaveSettings}
              </button>
              <button
                type="button"
                onClick={handleResetSettings}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {wd.printResetSettings}
              </button>
            </>
          }
          extraMeta={`${entriesToPrint.length} / ${branchEntries.length} ${wd.summaryTotalRecords}`}
          onClose={onClose}
        />

        {/* Feedback Banner */}
        {feedback && (
          <div
            className={`px-4 py-2 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'border-b border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-b border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Compact Fixed Top Controls: Items to Print + Printer / Paper + Settings Toggle */}
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Items to Print Scope Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-600 me-1">{wd.printScopeLabel}:</span>
              {(
                [
                  ['single', wd.printScopeOne],
                  ['two', wd.printScopeTwo],
                  ['selected', wd.printScopeSelected],
                  ['complete', wd.printScopeComplete],
                ] as [WarrantyPrintScopeMode, string][]
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setScopeMode(mode)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                    scopeMode === mode
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
              <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                {entriesToPrint.length} {wd.printItemsSelected}
              </span>
            </div>

            {/* Quick Printer Preset, Target Printer & Advanced Settings Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={settings.printerPreset}
                onChange={(e) => handlePresetChange(e.target.value as WarrantyDiaryPrinterPreset)}
                aria-label={wd.printModelPreset}
                className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900"
              >
                <option value="a4_printer">A4 / A5 Office Printer</option>
                <option value="epson_tm_u220">Epson TM-U220 (76mm)</option>
                <option value="thermal_58mm">58mm Thermal</option>
                <option value="thermal_76mm">76mm Thermal</option>
                <option value="thermal_80mm">80mm Thermal</option>
                <option value="system_dialog">{wd.printSystemDialogOption}</option>
              </select>

              <select
                value={settings.printerId}
                onChange={(e) => updateField('printerId', e.target.value)}
                aria-label={wd.printTargetPrinter}
                className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-900 max-w-[200px]"
              >
                <option value="system_dialog">{wd.printSystemDialogOption}</option>
                {osPrinters.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name}
                    {p.isDefault ? ' ★' : ''}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setShowAdvancedSettings((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                  showAdvancedSettings
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showAdvancedSettings ? 'Hide Print Settings' : 'Print Settings'}
              </button>
            </div>
          </div>

          {/* Inline compact item picker only when selecting specific items */}
          {scopeMode !== 'complete' && branchEntries.length > 0 && !showAdvancedSettings && (
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-1 border-t border-slate-100">
              {branchEntries.map((entry) => {
                const checked = selectedIds.includes(entry.id);
                return (
                  <label
                    key={entry.id}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] ${
                      checked
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-900 font-bold'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRecordSelection(entry.id)}
                      className="h-3 w-3 rounded border-slate-300 text-indigo-600"
                    />
                    <span className="font-mono">{entry.entryNumber || entry.id.slice(0, 8)}</span>
                    <span className="max-w-[140px] truncate">{entry.productName}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Main Split: Advanced Settings HIDDEN by default so Live Preview gets Full Width */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left Advanced Settings Panel (Only visible when user clicks "Print Settings") */}
          {showAdvancedSettings && (
          <div className="overflow-y-auto border-b border-slate-200 bg-slate-50/70 p-3.5 lg:col-span-4 lg:border-b-0 lg:border-e">
            <div className="space-y-3.5">
              {/* 1. Item Selection Mode */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">{wd.printScopeLabel}</span>
                  <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                    {entriesToPrint.length} {wd.printItemsSelected}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(
                    [
                      ['single', wd.printScopeOne],
                      ['two', wd.printScopeTwo],
                      ['selected', wd.printScopeSelected],
                      ['complete', wd.printScopeComplete],
                    ] as [WarrantyPrintScopeMode, string][]
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setScopeMode(mode)}
                      className={`rounded-md border px-2 py-1.5 text-[11px] font-semibold transition ${
                        scopeMode === mode
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {scopeMode !== 'complete' && branchEntries.length > 0 && (
                  <div className="mt-2.5 max-h-36 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-1.5">
                    {branchEntries.map((entry) => {
                      const checked = selectedIds.includes(entry.id);
                      return (
                        <label
                          key={entry.id}
                          className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs ${
                            checked ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-white'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRecordSelection(entry.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                          />
                          <span className="font-mono text-[11px] font-bold text-slate-700">
                            {entry.entryNumber || entry.id.slice(0, 8)}
                          </span>
                          <span className="truncate font-medium">{entry.productName}</span>
                          <span className="ms-auto shrink-0 text-[11px] text-slate-500">
                            {entry.entryDate}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Printer Preset & OS Printer */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-600" />
                  <span>{wd.printPrinterSelection}</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printModelPreset}
                    </label>
                    <select
                      value={settings.printerPreset}
                      onChange={(e) =>
                        handlePresetChange(e.target.value as WarrantyDiaryPrinterPreset)
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="a4_printer">A4 / A5 Office Printer</option>
                      <option value="epson_tm_u220">Epson TM-U220 (76mm Thermal)</option>
                      <option value="thermal_58mm">58mm Thermal Receipt</option>
                      <option value="thermal_76mm">76mm Thermal Receipt</option>
                      <option value="thermal_80mm">80mm Thermal Receipt</option>
                      <option value="system_dialog">{wd.printSystemDialogOption}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printTargetPrinter}
                    </label>
                    <select
                      value={settings.printerId}
                      onChange={(e) => updateField('printerId', e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                    >
                      <option value="system_dialog">{wd.printSystemDialogOption}</option>
                      {osPrinters.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.displayName || p.name}
                          {p.isDefault ? ' ★' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* 3. Paper Size, Orientation & Margins */}
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printPaperSize}
                    </label>
                    <select
                      value={settings.paperSize === '52x25mm' ? 'A4' : settings.paperSize}
                      onChange={(e) =>
                        updateField('paperSize', e.target.value as WarrantyDiaryPaperSize)
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="A4">A4 (210×297 mm)</option>
                      <option value="A5">A5 (148×210 mm)</option>
                      <option value="76mm">76mm (Epson TM-U220)</option>
                      <option value="80mm">80mm Thermal</option>
                      <option value="58mm">58mm Thermal</option>
                      <option value="custom">{wd.printCustomPaper}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printOrientation}
                    </label>
                    <select
                      value={settings.orientation}
                      onChange={(e) =>
                        updateField('orientation', e.target.value as 'portrait' | 'landscape')
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="portrait">{wd.printPortrait}</option>
                      <option value="landscape">{wd.printLandscape}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printCopies}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={settings.copies}
                      onChange={(e) => updateField('copies', Number(e.target.value) || 1)}
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {settings.paperSize === 'custom' && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {wd.printCustomWidth} (mm)
                      </label>
                      <input
                        type="number"
                        min={30}
                        max={420}
                        value={settings.customWidthMm}
                        onChange={(e) =>
                          updateField('customWidthMm', Number(e.target.value) || 210)
                        }
                        className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        {wd.printCustomHeight} (mm)
                      </label>
                      <input
                        type="number"
                        min={20}
                        max={600}
                        value={settings.customHeightMm}
                        onChange={(e) =>
                          updateField('customHeightMm', Number(e.target.value) || 297)
                        }
                        className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}

                <div className="mt-2.5">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {wd.printMargins} (mm)
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ['marginTopMm', wd.printMarginTop],
                        ['marginRightMm', wd.printMarginRight],
                        ['marginBottomMm', wd.printMarginBottom],
                        ['marginLeftMm', wd.printMarginLeft],
                      ] as const
                    ).map(([key, lbl]) => (
                      <div key={key}>
                        <label className="block text-[10px] text-slate-500">{lbl}</label>
                        <input
                          type="number"
                          min={0}
                          max={40}
                          step={0.5}
                          value={settings[key]}
                          onChange={(e) => updateField(key, Number(e.target.value) || 0)}
                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. Typography, Independent Font Size & Scale/Zoom, Alignment, Density */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printFontFamily}
                    </label>
                    <select
                      value={settings.fontFamily}
                      onChange={(e) =>
                        updateField('fontFamily', e.target.value as 'sans' | 'mono' | 'serif')
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="sans">Sans-Serif</option>
                      <option value="mono">Monospace (Receipt)</option>
                      <option value="serif">Serif</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printFontSize} ({settings.fontSizePt}pt)
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateField('fontSizePt', Math.max(6, Number((settings.fontSizePt - 0.5).toFixed(1))))
                        }
                        className="flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-slate-50 hover:bg-slate-200"
                        title={wd.printDecreaseFont}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        min={6}
                        max={22}
                        step={0.5}
                        value={settings.fontSizePt}
                        onChange={(e) => updateField('fontSizePt', Number(e.target.value) || 10)}
                        className="w-full rounded border border-slate-300 px-2 py-1 text-center text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateField('fontSizePt', Math.min(22, Number((settings.fontSizePt + 0.5).toFixed(1))))
                        }
                        className="flex h-7 w-7 items-center justify-center rounded border border-slate-300 bg-slate-50 hover:bg-slate-200"
                        title={wd.printIncreaseFont}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Independent Zoom / Scale */}
                <div>
                  <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>{wd.printScaleZoom}</span>
                    <span className="font-mono text-indigo-700">{settings.scalePercent}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={160}
                    step={5}
                    value={settings.scalePercent}
                    onChange={(e) => updateField('scalePercent', Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printTextAlign}
                    </label>
                    <select
                      value={settings.textAlign}
                      onChange={(e) =>
                        updateField('textAlign', e.target.value as 'left' | 'center' | 'right')
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="left">{wd.printAlignLeft}</option>
                      <option value="center">{wd.printAlignCenter}</option>
                      <option value="right">{wd.printAlignRight}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printLineSpacing}
                    </label>
                    <input
                      type="number"
                      min={1.0}
                      max={2.2}
                      step={0.05}
                      value={settings.lineSpacing}
                      onChange={(e) => updateField('lineSpacing', Number(e.target.value) || 1.3)}
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                      {wd.printDensity} ({settings.printDensity})
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={15}
                      value={settings.printDensity}
                      onChange={(e) => updateField('printDensity', Number(e.target.value))}
                      className="mt-1.5 w-full accent-indigo-600"
                    />
                  </div>
                </div>
              </div>

              {/* 5. Header/Footer & Calibration */}
              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={settings.showHeader}
                      onChange={(e) => updateField('showHeader', e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    {wd.printShowHeader}
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={settings.showFooter}
                      onChange={(e) => updateField('showFooter', e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    {wd.printShowFooter}
                  </label>
                </div>

                {settings.showHeader && (
                  <input
                    type="text"
                    value={settings.customHeaderText}
                    onChange={(e) => updateField('customHeaderText', e.target.value)}
                    placeholder={wd.printCustomHeaderPlaceholder}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                )}
                {settings.showFooter && (
                  <input
                    type="text"
                    value={settings.customFooterText}
                    onChange={(e) => updateField('customFooterText', e.target.value)}
                    placeholder={wd.printCustomFooterPlaceholder}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      {wd.printCalibrationX} (mm)
                    </label>
                    <input
                      type="number"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={settings.calibrationOffsetXmm}
                      onChange={(e) =>
                        updateField('calibrationOffsetXmm', Number(e.target.value) || 0)
                      }
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600">
                      {wd.printCalibrationY} (mm)
                    </label>
                    <input
                      type="number"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={settings.calibrationOffsetYmm}
                      onChange={(e) =>
                        updateField('calibrationOffsetYmm', Number(e.target.value) || 0)
                      }
                      className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Right Live Preview Pane (Full Width when Print Settings are hidden) */}
          <div className={`flex min-h-0 flex-col bg-slate-200/80 ${showAdvancedSettings ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
            <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-2">
              <div className="text-xs font-bold text-slate-700">
                {wd.printPreviewHeading} —{' '}
                <span className="font-mono text-indigo-700">
                  {settings.paperSize} ({builtDoc.metrics.widthMm}mm) • {settings.fontSizePt}pt ×{' '}
                  {settings.scalePercent}%
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => triggerPrint(false)}
                  disabled={entriesToPrint.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {wd.printDirectBtn}
                </button>
                <button
                  type="button"
                  onClick={() => triggerPrint(true)}
                  disabled={entriesToPrint.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {wd.printSystemDialogBtn}
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-start justify-center overflow-auto p-4">
              {entriesToPrint.length === 0 ? (
                <div className="mt-12 rounded-lg border border-slate-300 bg-white px-6 py-8 text-center text-sm text-slate-500">
                  {wd.printNoRecordsSelected}
                </div>
              ) : (
                <div
                  className="overflow-hidden rounded border border-slate-300 bg-white shadow-lg"
                  style={{
                    width: `${builtDoc.metrics.previewWidthPx}px`,
                    maxWidth: '100%',
                    minHeight: builtDoc.metrics.isLabel ? '160px' : '520px',
                  }}
                >
                  <iframe
                    title={wd.printPreviewHeading}
                    srcDoc={previewSrcDoc}
                    className="h-[68vh] w-full border-0 bg-white"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
