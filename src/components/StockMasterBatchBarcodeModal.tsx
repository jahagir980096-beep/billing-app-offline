import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  Trash2,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isAdminRole } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import {
  BarcodeDarknessControl,
  BarcodeSizeControlsBar,
  BarcodeStickerSettings,
  UnifiedBarcodeStickerCard,
  UnifiedStickerItem,
  ZebraConnectionStatusStrip,
  ZebraMediaSettingsPanel,
  computeBarcodeDarknessVisuals,
  printBarcodeBatchWithZebraFallback,
  resolveDynamicBarcodeBranchName,
  zebraConfigToStickerSettings,
} from './UnifiedBarcodeSticker';
import {
  ZebraGC420tConfig,
  useZebraGC420tConfig,
} from '../services/zebraConfigService';
import {
  executeZebraCalibrate,
  zebraPrinterTransport,
} from '../services/zebraPrinterEngine';
import {
  BarcodePrinterProfile,
  mergeBarcodeProfileIntoZebraConfig,
  usePrinterProfiles,
} from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';

export interface BatchBarcodeQueueItem {
  uid: string;
  sticker: UnifiedStickerItem;
  availableStock: number;
  copies: number;
}

interface StockMasterBatchBarcodeModalProps {
  items: BatchBarcodeQueueItem[];
  onClose: () => void;
  canViewPricePoints?: boolean;
  currentUser?: EmployeeUser;
  title?: string;
}

export const StockMasterBatchBarcodeModal: React.FC<StockMasterBatchBarcodeModalProps> = ({
  items,
  onClose,
  canViewPricePoints = true,
  currentUser,
  title,
}) => {
  const { t, dir } = useLanguage();
  const { config: zebraCfg, saveBarcodeLayoutSettings } = useZebraGC420tConfig();
  const cfg = zebraConfigToStickerSettings(zebraCfg);
  const canEditGlobal = currentUser ? isAdminRole(currentUser.role) : false;
  const activeBranchForPrinter =
    (erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL' ? erpStore.openedBranchId : '') ||
    (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : '') ||
    currentUser?.branchId ||
    erpStore.activeBranchId;
  const { barcodeProfile, barcodeSource, recordLastUsedPrinter } = usePrinterProfiles(activeBranchForPrinter);

  const [queue, setQueue] = useState<BatchBarcodeQueueItem[]>(() => items);
  const [printing, setPrinting] = useState(false);
  const [checkingZebra, setCheckingZebra] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [detectedBpPrinter, setDetectedBpPrinter] = useState<string | null>(null);
  const previewStackRef = useRef<HTMLDivElement>(null);

  const probeZebra = async (forceRefresh: boolean) => {
    setCheckingZebra(true);
    try {
      const det = await zebraPrinterTransport.detectBrowserPrint(forceRefresh);
      setDetectedBpPrinter(det.available && det.device ? det.device.name || 'Zebra GC420t' : null);
    } finally {
      setCheckingZebra(false);
    }
  };

  useEffect(() => {
    setQueue(items);
    setNotice(null);
    setShowSettingsDrawer(false);
    void probeZebra(false);
  }, [items]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const resolvedEntries = useMemo(() => {
    return queue
      .filter((q) => q.copies > 0)
      .map((q) => {
        const bId =
          q.sticker.branchId && q.sticker.branchId !== 'ALL'
            ? q.sticker.branchId
            : activeBranchForPrinter && activeBranchForPrinter !== 'ALL'
            ? activeBranchForPrinter
            : undefined;
        return {
          uid: q.uid,
          copies: Math.max(1, Math.min(200, Math.round(q.copies))),
          item: {
            ...q.sticker,
            branchId: bId,
            branchName: resolveDynamicBarcodeBranchName(bId, q.sticker.branchName),
          } as UnifiedStickerItem,
        };
      });
  }, [queue, activeBranchForPrinter]);

  const totalLabels = useMemo(
    () => resolvedEntries.reduce((sum, e) => sum + e.copies, 0),
    [resolvedEntries]
  );

  const flatPreviewLabels = useMemo(() => {
    const list: { key: string; item: UnifiedStickerItem }[] = [];
    for (const entry of resolvedEntries) {
      for (let idx = 0; idx < entry.copies; idx++) {
        list.push({ key: `${entry.uid}-${idx}`, item: entry.item });
      }
    }
    return list;
  }, [resolvedEntries]);

  const effectiveStickerCfg: BarcodeStickerSettings = useMemo(
    () => ({
      ...cfg,
      showSecondaryName: cfg.showSecondaryName !== false,
    }),
    [cfg]
  );

  const handleAdminSettingChange = (next: BarcodeStickerSettings) => {
    void saveBarcodeLayoutSettings(
      {
        preset: next.preset,
        widthMm: next.widthMm,
        heightMm: next.heightMm,
        fontSizePx: next.fontSizePx,
        englishFontFamily: next.englishFontFamily,
        englishFontSizePx: next.englishFontSizePx,
        arabicFontFamily: next.arabicFontFamily,
        arabicFontSizePx: next.arabicFontSizePx,
        productNameFontWeight: next.productNameFontWeight,
        distributorFontSizePx: next.distributorFontSizePx,
        priceFontSizePx: next.priceFontSizePx,
        fontPresetVersion: 3,
        fontSizeLockedByUser: true,
        barcodeHeightPx: next.barcodeHeightPx,
        barcodeWidthScale: next.barcodeWidthScale,
        showSellingPrice: next.showSellingPrice,
        showPriceCode: next.showPriceCode,
        showItemCode: next.showItemCode,
        showSecondaryName: next.showSecondaryName !== false,
        showDistributorName: next.showDistributorName !== false,
        textAlignment: next.textAlignment,
        textOffsetYmm: next.textOffsetYmm,
        marginTopMm: next.marginTopMm,
        marginBottomMm: next.marginBottomMm,
        marginLeftMm: next.marginLeftMm,
        marginRightMm: next.marginRightMm,
        printScale: next.printScale,
        darkness: next.darkness,
        printDensity: next.printDensity,
      },
      currentUser
    );
  };

  const handleUpdateCopies = (uid: string, copies: number) => {
    const safe = Math.max(0, Math.min(200, Math.round(copies) || 0));
    setQueue((prev) => prev.map((x) => (x.uid === uid ? { ...x, copies: safe } : x)));
  };

  const handleRemove = (uid: string) => {
    setQueue((prev) => prev.filter((x) => x.uid !== uid));
  };

  const handleSetAllCopies = (mode: 'one' | 'stock') => {
    setQueue((prev) =>
      prev.map((x) => ({
        ...x,
        copies: mode === 'one' ? 1 : Math.max(1, Math.min(200, x.availableStock || 1)),
      }))
    );
  };

  const handleBatchPrint = async () => {
    if (resolvedEntries.length === 0) {
      setNotice({ type: 'err', text: t('Set at least 1 copy to print.') });
      return;
    }
    setPrinting(true);
    setNotice(null);
    recordLastUsedPrinter('barcode', {
      printerName: detectedBpPrinter || barcodeProfile.printerName,
      connectionMode: barcodeProfile.connectionMode,
    });
    try {
      const effectiveCfg: ZebraGC420tConfig = {
        ...mergeBarcodeProfileIntoZebraConfig(zebraCfg, barcodeProfile, barcodeSource),
        showSecondaryName: effectiveStickerCfg.showSecondaryName !== false,
      };
      const res = await printBarcodeBatchWithZebraFallback({
        entries: resolvedEntries.map((e) => ({ item: e.item, copies: e.copies })),
        cfg: effectiveCfg,
        branchId: activeBranchForPrinter,
        canViewPricePoints,
        fallbackContainerEl: previewStackRef.current,
        jobTitle: `StockMaster-Barcodes-${resolvedEntries.length}-items`,
        printerName: detectedBpPrinter || barcodeProfile.printerName,
        silent: Boolean(effectiveCfg.silentPrint),
        onSilentPrintError: (err) => {
          setNotice({
            type: 'err',
            text:
              err.error ||
              t('Configured barcode printer "{name}" was not found on this PC.', {
                name: barcodeProfile.printerName,
              }),
          });
        },
      });
      if (res.mode === 'zebra_zpl') {
        setDetectedBpPrinter(res.deviceName || 'Zebra GC420t');
        setNotice({
          type: 'ok',
          text: t('Sent {count} label(s) to {printer} via {transport}.', {
            count: res.totalLabels,
            printer: res.deviceName || barcodeProfile.printerName,
            transport:
              res.transport === 'lan_tcp'
                ? 'LAN TCP (9100)'
                : res.transport === 'wifi_tcp'
                ? 'Wi-Fi TCP (9100)'
                : 'Zebra Browser Print',
          }),
        });
      } else if (res.mode === 'network_error') {
        setNotice({
          type: 'err',
          text:
            res.error ||
            t('Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.'),
        });
      } else {
        setDetectedBpPrinter(null);
        setNotice({
          type: effectiveCfg.silentPrint ? 'ok' : 'warn',
          text: effectiveCfg.silentPrint
            ? t('Sent {count} label(s) silently to {printer}.', {
                count: res.totalLabels,
                printer: barcodeProfile.printerName,
              })
            : t(
                'Zebra Browser Print is disconnected — opened browser print fallback for {count} label(s). Check Zebra Browser Print service & USB cable to print directly to Zebra GC420t.',
                { count: res.totalLabels }
              ),
        });
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || t('Failed to print barcode batch.') });
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-4 overflow-hidden no-print"
    >
      <div className="bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 rounded-2xl w-full max-w-6xl h-[92vh] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs">
        <UnifiedPrintModalChrome
          documentTitle={title || t('Barcode Label Print Queue')}
          branchTitle={erpStore.getBranchName(activeBranchForPrinter)}
          branchId={activeBranchForPrinter}
          currentUser={currentUser}
          printerKind="barcode"
          activePaperLabel={`${effectiveStickerCfg.widthMm}×${effectiveStickerCfg.heightMm}mm`}
          formatOptions={[
            { id: '52x25', label: '52×25mm Zebra' },
            { id: '50x25', label: '50×25mm' },
            { id: '40x30', label: '40×30mm' },
            { id: '38x25', label: '38×25mm' },
          ]}
          activeFormatId={`${effectiveStickerCfg.widthMm}x${effectiveStickerCfg.heightMm}`}
          onSelectFormat={(id) => {
            const [w, h] = id.split('x').map(Number);
            if (w && h) {
              void saveBarcodeLayoutSettings({ widthMm: w, heightMm: h }, currentUser);
            }
          }}
          onPrinterProfileApplied={(prof) => {
            const bp = prof as BarcodePrinterProfile;
            setNotice({
              type: 'ok',
              text: t('Active barcode printer set to {name}.', { name: bp.printerName }),
            });
          }}
          onTestPrint={() => void handleBatchPrint()}
          onPrint={() => void handleBatchPrint()}
          printDisabled={totalLabels === 0 || printing}
          printLabel={`${t('Print')} (${totalLabels})`}
          extraMeta={`${queue.length} ${t('Items')} · ${totalLabels} ${t('Labels')}`}
          onClose={onClose}
        />

        {/* Zebra Connection Strip + Live Barcode Darkness Slider (0-30) */}
        <div className="px-4 pt-2.5 pb-2 space-y-2 shrink-0 bg-slate-50/70 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800">
          <ZebraConnectionStatusStrip
            connectedPrinter={detectedBpPrinter}
            checking={checkingZebra}
            onRefresh={() => void probeZebra(true)}
            showSettings={showSettingsDrawer}
            onToggleSettings={() => setShowSettingsDrawer((v) => !v)}
            sizeSummary={`${effectiveStickerCfg.widthMm}×${effectiveStickerCfg.heightMm}mm`}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-900/60 text-[11px]">
            <span className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {t('Barcode Darkness')}:
            </span>
            <BarcodeDarknessControl
              value={effectiveStickerCfg.darkness ?? 15}
              printDensity={effectiveStickerCfg.printDensity ?? 3}
              currentUser={currentUser}
            />
          </div>

          {showSettingsDrawer && (
            <div className="space-y-2 max-h-[38vh] overflow-y-auto overscroll-contain pr-0.5 rounded-xl border border-pink-200 dark:border-slate-800 p-2.5 bg-pink-50/40 dark:bg-slate-950/90">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                <div className="lg:col-span-7">
                  <BarcodeSizeControlsBar
                    cfg={effectiveStickerCfg}
                    onChange={handleAdminSettingChange}
                    canViewPricePoints={canViewPricePoints}
                    readOnly={!canEditGlobal}
                    currentUser={currentUser}
                  />
                </div>
                <div className="lg:col-span-5">
                  <ZebraMediaSettingsPanel compact branchId={activeBranchForPrinter} currentUser={currentUser} onNotice={setNotice} />
                </div>
              </div>
            </div>
          )}

          {notice && (
            <div
              className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2 ${
                notice.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                  : notice.type === 'warn'
                  ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
              }`}
            >
              {notice.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug">{notice.text}</span>
            </div>
          )}
        </div>

        {/* Scrollable Queue + Scrollable Barcode Preview Inside Modal Body */}
        <div className="p-3.5 sm:px-4 sm:py-3 flex-1 min-h-[200px] grid grid-cols-1 md:grid-cols-12 gap-3 overflow-hidden">
          {/* Left: Scrollable Item Queue */}
          <div className="md:col-span-6 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-0">
            <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <span className="font-bold text-[11px] text-slate-700 dark:text-slate-200">
                {t('Queued Items')} ({queue.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleSetAllCopies('one')}
                  className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  {t('All = 1')}
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllCopies('stock')}
                  className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                >
                  {t('Match Stock')}
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800/80">
              {queue.map((q) => (
                <div
                  key={q.uid}
                  className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[11.5px] text-slate-900 dark:text-white truncate">
                      {q.sticker.nameEn}
                    </div>
                    {q.sticker.arabicName && (
                      <div
                        dir="rtl"
                        className="text-[10.5px] text-slate-600 dark:text-slate-300 truncate"
                      >
                        {q.sticker.arabicName}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate ltr-keep">
                      {q.sticker.barcode} · {t('Stock')}: {q.availableStock}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={q.copies}
                      onChange={(e) => handleUpdateCopies(q.uid, Number(e.target.value))}
                      className="w-14 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-0.5 text-center font-mono font-bold tabular-nums text-slate-900 dark:text-white ltr-keep"
                      aria-label={t('Copies')}
                    />
                    <button
                      type="button"
                      onClick={() => handleRemove(q.uid)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      title={t('Remove')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {queue.length === 0 && (
                <div className="p-6 text-center text-slate-500">
                  {t('No barcode items in print queue.')}
                </div>
              )}
            </div>
          </div>

          {/* Right: Scrollable 52x25mm Label Preview Stack */}
          <div className="md:col-span-6 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-0">
            <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="font-bold text-[11px] text-slate-700 dark:text-slate-200">
                {t('Label Preview (Scroll)')}
              </span>
              <span className="font-mono text-[10.5px] font-bold text-pink-700 dark:text-pink-300 tabular-nums ltr-keep">
                {totalLabels} {totalLabels === 1 ? t('label') : t('labels')}
              </span>
            </div>
            <div
              ref={previewStackRef}
              dir="ltr"
              className="flex-1 min-h-[150px] overflow-y-auto overscroll-contain bg-slate-100 dark:bg-slate-950 p-3 flex flex-col items-center gap-2.5 ltr-keep"
            >
              {flatPreviewLabels.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  {t('Set quantity above 0 to preview labels.')}
                </div>
              ) : (
                flatPreviewLabels.map((entry, idx) => (
                  <div key={entry.key} className="flex flex-col items-center gap-1 shrink-0">
                    {flatPreviewLabels.length > 1 && (
                      <span className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        #{idx + 1} / {flatPreviewLabels.length}
                      </span>
                    )}
                    <UnifiedBarcodeStickerCard
                      item={entry.item}
                      cfg={effectiveStickerCfg}
                      canViewPricePoints={canViewPricePoints}
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Compact Fixed Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              setNotice(null);
              const res = await executeZebraCalibrate(zebraCfg);
              setNotice({
                type: 'ok',
                text: res.sent
                  ? t('Calibration (~JC) sent to Zebra GC420t.')
                  : t('Copied Zebra calibration (~JC) to clipboard.'),
              });
            }}
            className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1 text-[11px]"
          >
            <RefreshCw className="w-3 h-3" /> {t('Calibrate')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
            >
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={printing || totalLabels === 0}
              onClick={() => void handleBatchPrint()}
              className="px-4 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-bold flex items-center gap-1.5 shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              {printing ? t('Printing...') : `${t('Print Labels')} (${totalLabels})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
