import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Laptop,
  Network,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Wifi,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isAdminRole } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import {
  BarcodePrinterProfile,
  BarcodeProfilePaperSize,
  BillPrinterProfile,
  BillProfilePaperSize,
  BUILTIN_BARCODE_PRINTERS,
  BUILTIN_BILL_PRINTERS,
  formatConnectionModeLabel,
  PrinterConnectionMode,
  PrinterKind,
  usePrinterProfiles,
} from '../services/printerProfileService';
import {
  DEFAULT_NETWORK_PRINTER_PORT,
  isDesktopPrinterBridgeAvailable,
  listInstalledSystemPrinters,
  sendRawBytesToNetworkPrinter,
  testNetworkPrinterConnection,
} from '../services/networkPrintTransport';
import {
  applyZebraPrintMethodToHardware,
  buildTestBarcodeItem,
  renderLabelToZplGfa,
} from '../services/zebraPrinterEngine';
import { zebraConfigStore, ZebraPrintMethod } from '../services/zebraConfigService';
import { buildEpsonTmU220TestPrintEscPos } from '../services/epsonTmU220Engine';
import type { DesktopSystemPrinter } from '../../electron/types';

interface PrinterProfileIndicatorBarProps {
  kind: PrinterKind;
  branchId?: string;
  currentUser?: EmployeeUser | null;
  activePaperLabel?: string;
  compact?: boolean;
  onProfileApplied?: (profile: BarcodePrinterProfile | BillPrinterProfile) => void;
}

export const PrinterProfileIndicatorBar: React.FC<PrinterProfileIndicatorBarProps> = ({
  kind,
  branchId,
  currentUser,
  activePaperLabel,
  compact = false,
  onProfileApplied,
}) => {
  const { t, dir } = useLanguage();
  const targetBranchId =
    branchId && branchId !== 'ALL'
      ? branchId
      : erpStore.activeBranchId !== 'ALL'
      ? erpStore.activeBranchId
      : erpStore.getDefaultBranchId();
  const branchObj = erpStore.branches.find((b) => b.id === targetBranchId);
  const resolvedBranchPrinter = erpStore.getResolvedPrinterConfig(targetBranchId);
  const resolvedBranchBarcode = erpStore.getResolvedBarcodePrinterConfig(targetBranchId);

  const {
    deviceLabel,
    barcodeProfile,
    barcodeSource,
    billProfile,
    billSource,
    savedBarcodePrinters,
    savedBillPrinters,
    savePrinterProfile,
    addCustomPrinterName,
  } = usePrinterProfiles(targetBranchId, resolvedBranchPrinter, resolvedBranchBarcode);

  const isBarcode = kind === 'barcode';
  const activeProfile = isBarcode ? barcodeProfile : billProfile;
  const activeSource = isBarcode ? barcodeSource : billSource;
  const savedList = isBarcode ? savedBarcodePrinters : savedBillPrinters;
  const isAdmin = currentUser ? isAdminRole(currentUser.role) : true;

  const [open, setOpen] = useState(false);
  const [selectedName, setSelectedName] = useState(activeProfile.printerName);
  const [newPrinterInput, setNewPrinterInput] = useState('');
  const [paperSize, setPaperSize] = useState<string>(activeProfile.paperSize);
  const [connMode, setConnMode] = useState<PrinterConnectionMode>(activeProfile.connectionMode);
  const [bridgeUrl, setBridgeUrl] = useState(activeProfile.bridgeUrl);
  const [ipAddress, setIpAddress] = useState(activeProfile.ipAddress || '');
  const [port, setPort] = useState<number>(activeProfile.port || DEFAULT_NETWORK_PRINTER_PORT);
  const [silentPrint, setSilentPrint] = useState<boolean>(Boolean(activeProfile.silentPrint));
  const [osPrinters, setOsPrinters] = useState<DesktopSystemPrinter[]>([]);
  const [testingNet, setTestingNet] = useState(false);
  const [netStatus, setNetStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const isDesktopApp = isDesktopPrinterBridgeAvailable();

  useEffect(() => {
    setSelectedName(activeProfile.printerName);
    setPaperSize(activeProfile.paperSize);
    setConnMode(activeProfile.connectionMode);
    setBridgeUrl(activeProfile.bridgeUrl);
    setIpAddress(activeProfile.ipAddress || '');
    setPort(activeProfile.port || DEFAULT_NETWORK_PRINTER_PORT);
    setSilentPrint(Boolean(activeProfile.silentPrint));
  }, [
    activeProfile.printerName,
    activeProfile.paperSize,
    activeProfile.connectionMode,
    activeProfile.bridgeUrl,
    activeProfile.ipAddress,
    activeProfile.port,
    activeProfile.silentPrint,
  ]);

  useEffect(() => {
    if (!open || !isDesktopApp) return;
    void listInstalledSystemPrinters().then((res) => {
      if (res.ok) setOsPrinters(res.printers);
    });
  }, [open, isDesktopApp]);

  const mergedPrinterOptions = Array.from(
    new Set([...osPrinters.map((p) => p.displayName || p.name).filter(Boolean), ...savedList])
  );

  const handleQuickNetworkTest = async () => {
    if (connMode !== 'lan_tcp' && connMode !== 'wifi_tcp') return;
    setTestingNet(true);
    setNetStatus(null);
    try {
      const res = await testNetworkPrinterConnection({
        ipAddress,
        port,
        transportMode: connMode,
      });
      setNetStatus({ ok: res.ok, text: res.message });
    } finally {
      setTestingNet(false);
    }
  };

  const handleSave = async (scope: 'device' | 'both') => {
    const finalName = (newPrinterInput.trim() || selectedName).trim();
    if (!finalName) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (newPrinterInput.trim()) {
        await addCustomPrinterName(kind, finalName, scope === 'both' && isAdmin);
      }
      const patch = isBarcode
        ? ({
            printerName: finalName,
            paperSize: paperSize as BarcodeProfilePaperSize,
            connectionMode: connMode,
            bridgeUrl: bridgeUrl.trim() || 'http://127.0.0.1:9100/write',
            ipAddress: ipAddress.trim(),
            port: Number(port) || DEFAULT_NETWORK_PRINTER_PORT,
            silentPrint,
          } satisfies Partial<BarcodePrinterProfile>)
        : ({
            printerName: finalName,
            paperSize: paperSize as BillProfilePaperSize,
            connectionMode: connMode,
            bridgeUrl: bridgeUrl.trim() || 'http://127.0.0.1:9100/write',
            ipAddress: ipAddress.trim(),
            port: Number(port) || DEFAULT_NETWORK_PRINTER_PORT,
            silentPrint,
          } satisfies Partial<BillPrinterProfile>);

      const res = await savePrinterProfile(kind, patch, scope, currentUser);
      setNewPrinterInput('');
      setSelectedName(finalName);

      if (onProfileApplied) {
        onProfileApplied(
          isBarcode
            ? { ...barcodeProfile, ...(patch as Partial<BarcodePrinterProfile>) }
            : { ...billProfile, ...(patch as Partial<BillPrinterProfile>) }
        );
      }

      setFeedback(
        res.savedToCloud
          ? t('Saved "{name}" for this PC & synced to branch.', { name: finalName })
          : t('Saved "{name}" for this PC ({branch}).', {
              name: finalName,
              branch: branchObj?.name || t('Active Branch'),
            })
      );
      window.setTimeout(() => {
        setFeedback(null);
        setOpen(false);
      }, 1100);
    } finally {
      setBusy(false);
    }
  };

  const sourceLabel =
    activeSource === 'device'
      ? t('Saved on This PC')
      : activeSource === 'branch_cloud'
      ? t('Branch Cloud Default')
      : t('System Default');

  return (
    <div
      dir={dir}
      className={`no-print rounded-xl border ${
        isBarcode
          ? 'bg-pink-50/75 dark:bg-pink-950/25 border-pink-200 dark:border-pink-800/70'
          : 'bg-rose-50/60 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/70'
      } ${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'} text-xs space-y-2`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg font-bold text-[10.5px] ${
              isBarcode
                ? 'bg-pink-600 text-white'
                : 'bg-pink-800 text-white'
            }`}
          >
            {isBarcode ? <Barcode className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
            {isBarcode ? t('Barcode Printer') : t('Bill Printer')}
          </span>
          <span className="font-black text-slate-900 dark:text-white truncate ltr-keep">
            {activeProfile.printerName}
          </span>
          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 ltr-keep">
            · {activePaperLabel || activeProfile.paperSize} · {formatConnectionModeLabel(activeProfile.connectionMode)}
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-slate-300/80 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            <Laptop className="w-2.5 h-2.5" />
            {sourceLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 text-slate-800 dark:text-slate-100 font-bold text-[11px] shrink-0 transition"
        >
          <Printer className="w-3 h-3 text-pink-600 dark:text-pink-400" />
          <span>{t('Change Printer')}</span>
          {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {open && (
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                {t('Select Saved Printer')}
              </label>
              <select
                value={selectedName}
                onChange={(e) => {
                  setSelectedName(e.target.value);
                  setNewPrinterInput('');
                }}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-bold text-slate-900 dark:text-white"
              >
                {mergedPrinterOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                {t('Or Type New Printer Name')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={newPrinterInput}
                onChange={(e) => setNewPrinterInput(e.target.value)}
                placeholder={isBarcode ? 'e.g. Zebra ZD220 / TSC' : 'e.g. Epson TM-T88 / HP A4'}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white ltr-keep"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                {t('Paper / Label Size')}
              </label>
              {isBarcode ? (
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value)}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-mono font-bold text-slate-900 dark:text-white"
                >
                  <option value="52x25">52×25mm (Zebra Default)</option>
                  <option value="50x25">50×25mm</option>
                  <option value="38x25">38×25mm</option>
                  <option value="40x30">40×30mm</option>
                  <option value="custom">Custom</option>
                </select>
              ) : (
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value)}
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="76mm">76mm (Epson TM-U220)</option>
                  <option value="80mm">80mm Thermal POS</option>
                  <option value="58mm">58mm Compact POS</option>
                  <option value="HALF_A4">A5 / Half-A4 Sheet</option>
                  <option value="A4">A4 Full Sheet</option>
                </select>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                {t('Connection Mode')}
              </label>
              <select
                value={connMode}
                onChange={(e) => setConnMode(e.target.value as PrinterConnectionMode)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="browser_driver">{t('USB / OS Driver (Default)')}</option>
                <option value="webusb">{t('Direct USB (WebUSB)')}</option>
                <option value="lan_tcp">{t('LAN / Ethernet (TCP 9100)')}</option>
                <option value="wifi_tcp">{t('Wi-Fi Network (TCP 9100)')}</option>
                <option value="webserial">{t('Serial Port (WebSerial)')}</option>
                <option value="local_bridge">{t('Local Print Bridge (127.0.0.1:9100)')}</option>
              </select>
            </div>
          </div>

          {(connMode === 'lan_tcp' || connMode === 'wifi_tcp') && (
            <div className="space-y-2 p-2.5 rounded-xl bg-white/85 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                    {connMode === 'wifi_tcp' ? t('Wi-Fi Printer IP Address') : t('LAN Printer IP Address')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={ipAddress}
                    onChange={(e) => setIpAddress(e.target.value)}
                    placeholder="192.168.1.100"
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono ltr-keep"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                    {t('TCP Port (Default 9100)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value) || DEFAULT_NETWORK_PRINTER_PORT)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono ltr-keep"
                  />
                </div>
                <div>
                  <button
                    type="button"
                    disabled={testingNet}
                    onClick={() => void handleQuickNetworkTest()}
                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white font-bold text-[11px]"
                  >
                    {connMode === 'wifi_tcp' ? <Wifi className="w-3 h-3" /> : <Network className="w-3 h-3" />}
                    {testingNet ? t('Testing...') : t('Test Connection')}
                  </button>
                </div>
              </div>
              {netStatus && (
                <div
                  className={`px-2 py-1 rounded-lg border text-[10.5px] font-semibold flex items-center gap-1.5 ${
                    netStatus.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {netStatus.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{netStatus.text}</span>
                </div>
              )}
            </div>
          )}

          {connMode === 'browser_driver' && isDesktopApp && (
            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={silentPrint}
                onChange={(e) => setSilentPrint(e.target.checked)}
                className="rounded border-slate-400"
              />
              {t('Silent Print (Send directly to selected Windows printer without Print Dialog)')}
            </label>
          )}

          {connMode === 'local_bridge' && (
            <div className="max-w-sm">
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-0.5">
                {t('Local Bridge URL')}
              </label>
              <input
                type="text"
                dir="ltr"
                value={bridgeUrl}
                onChange={(e) => setBridgeUrl(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono ltr-keep"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
              {t('PC')}: <strong>{deviceLabel}</strong> · {t('Branch')}:{' '}
              <strong>{branchObj?.name || targetBranchId}</strong>
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSave('device')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-bold text-[11px] transition"
              >
                <Save className="w-3 h-3" />
                {t('Save for This PC')}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSave('both')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-white font-bold text-[11px] transition"
                >
                  <RefreshCw className="w-3 h-3" />
                  {t('Save PC + Branch Default')}
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface PrinterProfilesSettingsCardProps {
  currentUser: EmployeeUser;
  branchId?: string;
  onNotice?: (notice: { type: 'ok' | 'err'; text: string }) => void;
}

export const PrinterProfilesSettingsCard: React.FC<PrinterProfilesSettingsCardProps> = ({
  currentUser,
  branchId,
  onNotice,
}) => {
  const { t, dir } = useLanguage();
  const isAdmin = isAdminRole(currentUser.role);
  const branches = erpStore.branches;
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    if (branchId && branchId !== 'ALL') return branchId;
    if (erpStore.activeBranchId !== 'ALL') return erpStore.activeBranchId;
    return branches[0]?.id || 'ALL';
  });

  const targetBranchObj = branches.find((b) => b.id === selectedBranchId);
  const {
    deviceLabel,
    barcodeProfile,
    barcodeSource,
    billProfile,
    billSource,
    savedBarcodePrinters,
    savedBillPrinters,
    syncedFromCloud,
    savePrinterProfile,
    addCustomPrinterName,
    removeCustomPrinterName,
    setDeviceLabel,
  } = usePrinterProfiles(
    selectedBranchId,
    targetBranchObj?.printerConfig,
    targetBranchObj?.barcodePrinterConfig
  );

  const [pcLabelDraft, setPcLabelDraft] = useState(deviceLabel);
  const [bcDraft, setBcDraft] = useState<BarcodePrinterProfile>(barcodeProfile);
  const [billDraft, setBillDraft] = useState<BillPrinterProfile>(billProfile);
  const [newBarcodeName, setNewBarcodeName] = useState('');
  const [newBillName, setNewBillName] = useState('');
  const [busyKind, setBusyKind] = useState<PrinterKind | null>(null);
  const [localMsg, setLocalMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [installedPrinters, setInstalledPrinters] = useState<DesktopSystemPrinter[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [bcTestBusy, setBcTestBusy] = useState(false);
  const [billTestBusy, setBillTestBusy] = useState(false);
  const [bcTestResult, setBcTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [billTestResult, setBillTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const isDesktopApp = isDesktopPrinterBridgeAvailable();

  const refreshInstalledPrinters = async () => {
    if (!isDesktopApp) return;
    setLoadingPrinters(true);
    try {
      const res = await listInstalledSystemPrinters();
      if (res.ok) {
        setInstalledPrinters(res.printers);
      }
    } finally {
      setLoadingPrinters(false);
    }
  };

  useEffect(() => {
    if (isDesktopApp) {
      void refreshInstalledPrinters();
    }
  }, [isDesktopApp]);

  const barcodePrinterOptions = Array.from(
    new Set([
      ...installedPrinters.map((p) => p.displayName || p.name).filter(Boolean),
      ...savedBarcodePrinters,
    ])
  );
  const billPrinterOptions = Array.from(
    new Set([
      ...installedPrinters.map((p) => p.displayName || p.name).filter(Boolean),
      ...savedBillPrinters,
    ])
  );

  useEffect(() => {
    setPcLabelDraft(deviceLabel);
  }, [deviceLabel]);

  useEffect(() => {
    setBcDraft(barcodeProfile);
  }, [
    selectedBranchId,
    barcodeProfile.printerName,
    barcodeProfile.paperSize,
    barcodeProfile.connectionMode,
    barcodeProfile.bridgeUrl,
    barcodeProfile.ipAddress,
    barcodeProfile.port,
    barcodeProfile.silentPrint,
    barcodeProfile.printMethod,
  ]);

  useEffect(() => {
    setBillDraft(billProfile);
  }, [
    selectedBranchId,
    billProfile.printerName,
    billProfile.paperSize,
    billProfile.connectionMode,
    billProfile.bridgeUrl,
    billProfile.ipAddress,
    billProfile.port,
    billProfile.silentPrint,
  ]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setLocalMsg({ type, text });
    onNotice?.({ type, text });
  };

  const handleTestNetworkConnection = async (kind: PrinterKind) => {
    const draft = kind === 'barcode' ? bcDraft : billDraft;
    if (draft.connectionMode !== 'lan_tcp' && draft.connectionMode !== 'wifi_tcp') return;
    if (kind === 'barcode') {
      setBcTestBusy(true);
      setBcTestResult(null);
    } else {
      setBillTestBusy(true);
      setBillTestResult(null);
    }
    try {
      const res = await testNetworkPrinterConnection({
        ipAddress: draft.ipAddress || '',
        port: draft.port || DEFAULT_NETWORK_PRINTER_PORT,
        transportMode: draft.connectionMode,
      });
      const out = { ok: res.ok, text: res.message };
      if (kind === 'barcode') setBcTestResult(out);
      else setBillTestResult(out);
      notify(res.ok ? 'ok' : 'err', res.message);
    } finally {
      if (kind === 'barcode') setBcTestBusy(false);
      else setBillTestBusy(false);
    }
  };

  const handleTestNetworkPrint = async (kind: PrinterKind) => {
    const draft = kind === 'barcode' ? bcDraft : billDraft;
    if (draft.connectionMode !== 'lan_tcp' && draft.connectionMode !== 'wifi_tcp') return;
    if (kind === 'barcode') {
      setBcTestBusy(true);
      setBcTestResult(null);
    } else {
      setBillTestBusy(true);
      setBillTestResult(null);
    }
    try {
      if (kind === 'barcode') {
        const zCfg = zebraConfigStore.getSnapshot();
        const zpl = await renderLabelToZplGfa(
          buildTestBarcodeItem(targetBranchObj?.shopName || targetBranchObj?.name),
          zCfg,
          1,
          true
        );
        const res = await sendRawBytesToNetworkPrinter({
          ipAddress: draft.ipAddress || '',
          port: draft.port || DEFAULT_NETWORK_PRINTER_PORT,
          data: zpl,
          transportMode: draft.connectionMode,
          protocol: 'zpl',
        });
        setBcTestResult({ ok: res.ok, text: res.message });
        notify(res.ok ? 'ok' : 'err', res.message);
      } else {
        const billPayload = buildEpsonTmU220TestPrintEscPos(
          targetBranchObj?.shopName || erpStore.settings.shopNameEn || 'MY ERP SHOP',
          targetBranchObj?.shopNameAr || erpStore.settings.shopNameAr || '',
          targetBranchObj?.address || erpStore.settings.addressEn || '',
          targetBranchObj?.phone || erpStore.settings.phone || '',
          targetBranchObj?.printerConfig?.epsonTmU220
        );
        const res = await sendRawBytesToNetworkPrinter({
          ipAddress: draft.ipAddress || '',
          port: draft.port || DEFAULT_NETWORK_PRINTER_PORT,
          data: billPayload.bytes,
          transportMode: draft.connectionMode,
          protocol: 'escpos',
        });
        setBillTestResult({ ok: res.ok, text: res.message });
        notify(res.ok ? 'ok' : 'err', res.message);
      }
    } finally {
      if (kind === 'barcode') setBcTestBusy(false);
      else setBillTestBusy(false);
    }
  };

  const handleAddPrinter = async (kind: PrinterKind) => {
    const raw = kind === 'barcode' ? newBarcodeName : newBillName;
    const clean = raw.trim();
    if (!clean) return;
    await addCustomPrinterName(kind, clean, isAdmin);
    if (kind === 'barcode') {
      setBcDraft((prev) => ({ ...prev, printerName: clean }));
      setNewBarcodeName('');
    } else {
      setBillDraft((prev) => ({ ...prev, printerName: clean }));
      setNewBillName('');
    }
    notify('ok', t('Added printer "{name}" to saved list.', { name: clean }));
  };

  const handleSave = async (kind: PrinterKind, scope: 'device' | 'both') => {
    setBusyKind(kind);
    try {
      if (pcLabelDraft.trim() && pcLabelDraft.trim() !== deviceLabel) {
        setDeviceLabel(pcLabelDraft.trim());
      }
      const res =
        kind === 'barcode'
          ? await savePrinterProfile('barcode', bcDraft, scope, currentUser)
          : await savePrinterProfile('bill', billDraft, scope, currentUser);

      if (kind === 'barcode' && bcDraft.printMethod) {
        if (isAdmin && scope === 'both') {
          const zRes = await zebraConfigStore.saveToFirestore(
            { printMethod: bcDraft.printMethod },
            currentUser || undefined
          );
          await applyZebraPrintMethodToHardware(zRes.config);
        } else {
          zebraConfigStore.saveDeviceMedia({ printMethod: bcDraft.printMethod });
          await applyZebraPrintMethodToHardware(zebraConfigStore.getSnapshot());
        }
      }

      const savedName = kind === 'barcode' ? bcDraft.printerName : billDraft.printerName;
      notify(
        'ok',
        res.savedToCloud
          ? t('Saved "{name}" for this computer & synced branch cloud profile.', { name: savedName })
          : res.warning || t('Saved "{name}" for this computer ({pc}).', { name: savedName, pc: pcLabelDraft })
      );
    } catch (err: any) {
      notify('err', err?.message || t('Failed to save printer profile.'));
    } finally {
      setBusyKind(null);
    }
  };

  const builtinBarcodeSet = new Set(BUILTIN_BARCODE_PRINTERS.map((x) => x.toLowerCase()));
  const builtinBillSet = new Set(BUILTIN_BILL_PRINTERS.map((x) => x.toLowerCase()));

  return (
    <div
      dir={dir}
      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4 text-xs"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Printer className="w-4 h-4 text-pink-600 dark:text-pink-400" />
            {t('Printer Settings — Saved Profiles per Computer & Branch')}
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {t('Configure Barcode and Bill printers separately for each computer or branch. Adding a new printer never requires code or layout changes.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1">
            <Laptop className="w-3.5 h-3.5 text-pink-600" />
            <input
              type="text"
              value={pcLabelDraft}
              onChange={(e) => setPcLabelDraft(e.target.value)}
              onBlur={() => {
                if (pcLabelDraft.trim()) setDeviceLabel(pcLabelDraft.trim());
              }}
              aria-label={t('Computer / Counter Name')}
              className="w-36 bg-transparent font-bold text-slate-800 dark:text-slate-100 outline-none text-base md:text-xs"
              placeholder={t('Counter PC Name')}
            />
          </div>

          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs font-bold text-slate-900 dark:text-white"
          >
            <option value="ALL">{t('All / Fallback Default')}</option>
            {branches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name} ({br.branchCode})
              </option>
            ))}
          </select>

          <span
            className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
              syncedFromCloud
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            {syncedFromCloud ? t('Firestore Synced') : t('Local Storage Ready')}
          </span>

          {isDesktopApp && (
            <button
              type="button"
              disabled={loadingPrinters}
              onClick={() => void refreshInstalledPrinters()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 text-slate-800 dark:text-slate-100 font-bold text-[11px] disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loadingPrinters ? 'animate-spin' : ''}`} />
              {t('Windows Printers')} ({installedPrinters.length})
            </button>
          )}
        </div>
      </div>

      {/* Two-Column Split: Barcode vs Bill Printer Profiles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* LEFT: BARCODE / LABEL PRINTER PROFILE */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Barcode className="w-4 h-4 text-pink-600" />
              {t('Barcode / Label Printing')}
            </div>
            <span className="px-2 py-0.5 rounded bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-pink-800 dark:text-pink-200 text-[10px] font-bold">
              {barcodeSource === 'device'
                ? t('This PC')
                : barcodeSource === 'branch_cloud'
                ? t('Branch Cloud')
                : t('Default')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Active Barcode Printer')}
              </label>
              <select
                value={bcDraft.printerName}
                onChange={(e) => setBcDraft({ ...bcDraft, printerName: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-bold text-slate-900 dark:text-white"
              >
                {barcodePrinterOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Add / Save New Label Printer')}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  dir="ltr"
                  value={newBarcodeName}
                  onChange={(e) => setNewBarcodeName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddPrinter('barcode');
                    }
                  }}
                  placeholder="e.g. Zebra ZD220"
                  className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white ltr-keep"
                />
                <button
                  type="button"
                  onClick={() => void handleAddPrinter('barcode')}
                  className="px-2.5 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('Add')}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Sticker Label Size (52×25mm Preserved)')}
              </label>
              <select
                value={bcDraft.paperSize}
                onChange={(e) =>
                  setBcDraft({ ...bcDraft, paperSize: e.target.value as BarcodeProfilePaperSize })
                }
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-mono font-bold text-slate-900 dark:text-white"
              >
                <option value="52x25">52×25mm (Zebra GC420t Standard)</option>
                <option value="50x25">50×25mm</option>
                <option value="38x25">38×25mm</option>
                <option value="40x30">40×30mm</option>
                <option value="custom">Custom Layout Size</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Connection Type (USB / LAN / Wi-Fi)')}
              </label>
              <select
                value={bcDraft.connectionMode}
                onChange={(e) =>
                  setBcDraft({
                    ...bcDraft,
                    connectionMode: e.target.value as PrinterConnectionMode,
                  })
                }
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="browser_driver">{t('USB / OS Driver (Default)')}</option>
                <option value="webusb">{t('Direct USB (WebUSB)')}</option>
                <option value="lan_tcp">{t('LAN / Ethernet (TCP 9100)')}</option>
                <option value="wifi_tcp">{t('Wi-Fi Network (TCP 9100)')}</option>
                <option value="webserial">{t('Serial Port (WebSerial)')}</option>
                <option value="local_bridge">{t('Local Print Bridge (127.0.0.1:9100)')}</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Zebra Print Mode (Direct Thermal vs Thermal Transfer)')}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setBcDraft({ ...bcDraft, printMethod: 'DIRECT_THERMAL' as ZebraPrintMethod })}
                  className={`px-2.5 py-1.5 rounded-xl border text-left text-[11px] font-bold transition ${
                    (bcDraft.printMethod || zebraConfigStore.getSnapshot().printMethod) !== 'THERMAL_TRANSFER'
                      ? 'bg-pink-600 border-pink-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {t('Direct Thermal')} (^MTD · {t('No Ribbon')})
                </button>
                <button
                  type="button"
                  onClick={() => setBcDraft({ ...bcDraft, printMethod: 'THERMAL_TRANSFER' as ZebraPrintMethod })}
                  className={`px-2.5 py-1.5 rounded-xl border text-left text-[11px] font-bold transition ${
                    (bcDraft.printMethod || zebraConfigStore.getSnapshot().printMethod) === 'THERMAL_TRANSFER'
                      ? 'bg-pink-800 border-pink-800 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {t('Thermal Transfer')} (^MTT · {t('With Ribbon')})
                </button>
              </div>
            </div>
          </div>

          {(bcDraft.connectionMode === 'lan_tcp' || bcDraft.connectionMode === 'wifi_tcp') && (
            <div className="p-2.5 rounded-xl bg-pink-50/60 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    {bcDraft.connectionMode === 'wifi_tcp'
                      ? t('Wi-Fi Printer Static IP (Zebra GC420t)')
                      : t('LAN Printer Static IP (Zebra GC420t)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={bcDraft.ipAddress || ''}
                    onChange={(e) => setBcDraft({ ...bcDraft, ipAddress: e.target.value })}
                    placeholder="192.168.1.101"
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-xs ltr-keep"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    {t('Port (9100)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={bcDraft.port ?? DEFAULT_NETWORK_PRINTER_PORT}
                    onChange={(e) =>
                      setBcDraft({ ...bcDraft, port: Number(e.target.value) || DEFAULT_NETWORK_PRINTER_PORT })
                    }
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-xs ltr-keep"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={bcTestBusy}
                  onClick={() => void handleTestNetworkConnection('barcode')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px] disabled:opacity-50"
                >
                  {bcDraft.connectionMode === 'wifi_tcp' ? <Wifi className="w-3 h-3" /> : <Network className="w-3 h-3" />}
                  {bcTestBusy ? t('Testing...') : t('Test Connection')}
                </button>
                <button
                  type="button"
                  disabled={bcTestBusy}
                  onClick={() => void handleTestNetworkPrint('barcode')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-700 hover:bg-pink-600 text-white font-bold text-[11px] disabled:opacity-50"
                >
                  <Printer className="w-3 h-3" />
                  {t('Test ZPL Print')}
                </button>
              </div>
              {bcTestResult && (
                <div
                  className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-semibold flex items-center gap-1.5 ${
                    bcTestResult.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {bcTestResult.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                  <span>{bcTestResult.text}</span>
                </div>
              )}
            </div>
          )}

          {bcDraft.connectionMode === 'browser_driver' && isDesktopApp && (
            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(bcDraft.silentPrint)}
                onChange={(e) => setBcDraft({ ...bcDraft, silentPrint: e.target.checked })}
                className="rounded border-slate-400"
              />
              {t('Silent Print via Windows Driver (Auto-falls back to Print Dialog if offline)')}
            </label>
          )}

          <div className="flex flex-wrap gap-1.5">
            {savedBarcodePrinters.map((p) => {
              const selected = p === bcDraft.printerName;
              const isCustom = !builtinBarcodeSet.has(p.toLowerCase());
              return (
                <span
                  key={p}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10.5px] font-semibold ${
                    selected
                      ? 'bg-pink-600 border-pink-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setBcDraft({ ...bcDraft, printerName: p })}
                    className="ltr-keep"
                  >
                    {p}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => removeCustomPrinterName('barcode', p)}
                      aria-label={`Remove ${p}`}
                      className="opacity-70 hover:opacity-100"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={busyKind === 'barcode'}
              onClick={() => void handleSave('barcode', 'device')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-bold text-[11px]"
            >
              <Save className="w-3.5 h-3.5" />
              {t('Save Barcode Printer (This PC)')}
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={busyKind === 'barcode'}
                onClick={() => void handleSave('barcode', 'both')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('Save PC + Branch')}
              </button>
            )}
          </div>
        </div>

        {/* RIGHT: BILL / RECEIPT PRINTER PROFILE */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-pink-700 dark:text-pink-400" />
              {t('Bill / Receipt Printing')}
            </div>
            <span className="px-2 py-0.5 rounded bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 text-pink-800 dark:text-pink-200 text-[10px] font-bold">
              {billSource === 'device'
                ? t('This PC')
                : billSource === 'branch_cloud'
                ? t('Branch Cloud')
                : t('Default')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Active Bill Printer')}
              </label>
              <select
                value={billDraft.printerName}
                onChange={(e) => setBillDraft({ ...billDraft, printerName: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-bold text-slate-900 dark:text-white"
              >
                {billPrinterOptions.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Add / Save New Bill Printer')}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  dir="ltr"
                  value={newBillName}
                  onChange={(e) => setNewBillName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddPrinter('bill');
                    }
                  }}
                  placeholder="e.g. Epson TM-U220 / HP A4"
                  className="flex-1 min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white ltr-keep"
                />
                <button
                  type="button"
                  onClick={() => void handleAddPrinter('bill')}
                  className="px-2.5 py-1.5 rounded-xl bg-pink-700 hover:bg-pink-600 text-white font-bold flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('Add')}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Remembered Bill Paper Format')}
              </label>
              <select
                value={billDraft.paperSize}
                onChange={(e) =>
                  setBillDraft({ ...billDraft, paperSize: e.target.value as BillProfilePaperSize })
                }
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-bold text-slate-900 dark:text-white"
              >
                <option value="76mm">76mm (Epson TM-U220)</option>
                <option value="80mm">80mm Thermal POS</option>
                <option value="58mm">58mm Compact POS</option>
                <option value="HALF_A4">A5 / Half-A4 Invoice</option>
                <option value="A4">A4 Classic / Modern Sheet</option>
              </select>
            </div>

            <div>
              <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                {t('Connection Type (USB / LAN / Wi-Fi)')}
              </label>
              <select
                value={billDraft.connectionMode}
                onChange={(e) =>
                  setBillDraft({
                    ...billDraft,
                    connectionMode: e.target.value as PrinterConnectionMode,
                  })
                }
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-base md:text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="browser_driver">{t('USB / OS Driver (Default)')}</option>
                <option value="webusb">{t('Direct USB (WebUSB)')}</option>
                <option value="lan_tcp">{t('LAN / Ethernet (TCP 9100)')}</option>
                <option value="wifi_tcp">{t('Wi-Fi Network (TCP 9100)')}</option>
                <option value="webserial">{t('Serial Port (WebSerial)')}</option>
                <option value="local_bridge">{t('Local Print Bridge (127.0.0.1:9100)')}</option>
              </select>
            </div>
          </div>

          {(billDraft.connectionMode === 'lan_tcp' || billDraft.connectionMode === 'wifi_tcp') && (
            <div className="p-2.5 rounded-xl bg-pink-50/60 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    {billDraft.connectionMode === 'wifi_tcp'
                      ? t('Wi-Fi Printer Static IP (Epson TM-U220)')
                      : t('LAN Printer Static IP (Epson TM-U220)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={billDraft.ipAddress || ''}
                    onChange={(e) => setBillDraft({ ...billDraft, ipAddress: e.target.value })}
                    placeholder="192.168.1.102"
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-xs ltr-keep"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                    {t('Port (9100)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={billDraft.port ?? DEFAULT_NETWORK_PRINTER_PORT}
                    onChange={(e) =>
                      setBillDraft({ ...billDraft, port: Number(e.target.value) || DEFAULT_NETWORK_PRINTER_PORT })
                    }
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-xs ltr-keep"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={billTestBusy}
                  onClick={() => void handleTestNetworkConnection('bill')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px] disabled:opacity-50"
                >
                  {billDraft.connectionMode === 'wifi_tcp' ? <Wifi className="w-3 h-3" /> : <Network className="w-3 h-3" />}
                  {billTestBusy ? t('Testing...') : t('Test Connection')}
                </button>
                <button
                  type="button"
                  disabled={billTestBusy}
                  onClick={() => void handleTestNetworkPrint('bill')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-700 hover:bg-pink-600 text-white font-bold text-[11px] disabled:opacity-50"
                >
                  <Printer className="w-3 h-3" />
                  {t('Test ESC/POS Print')}
                </button>
              </div>
              {billTestResult && (
                <div
                  className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-semibold flex items-center gap-1.5 ${
                    billTestResult.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {billTestResult.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                  <span>{billTestResult.text}</span>
                </div>
              )}
            </div>
          )}

          {billDraft.connectionMode === 'browser_driver' && isDesktopApp && (
            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(billDraft.silentPrint)}
                onChange={(e) => setBillDraft({ ...billDraft, silentPrint: e.target.checked })}
                className="rounded border-slate-400"
              />
              {t('Silent Print via Windows Driver (Auto-falls back to Print Dialog if offline)')}
            </label>
          )}

          <div className="flex flex-wrap gap-1.5">
            {savedBillPrinters.map((p) => {
              const selected = p === billDraft.printerName;
              const isCustom = !builtinBillSet.has(p.toLowerCase());
              return (
                <span
                  key={p}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10.5px] font-semibold ${
                    selected
                      ? 'bg-pink-700 border-pink-700 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setBillDraft({ ...billDraft, printerName: p })}
                    className="ltr-keep"
                  >
                    {p}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => removeCustomPrinterName('bill', p)}
                      aria-label={`Remove ${p}`}
                      className="opacity-70 hover:opacity-100"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={busyKind === 'bill'}
              onClick={() => void handleSave('bill', 'device')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-pink-700 hover:bg-pink-600 disabled:opacity-50 text-white font-bold text-[11px]"
            >
              <Save className="w-3.5 h-3.5" />
              {t('Save Bill Printer (This PC)')}
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={busyKind === 'bill'}
                onClick={() => void handleSave('bill', 'both')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-[11px]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('Save PC + Branch')}
              </button>
            )}
          </div>
        </div>
      </div>

      {localMsg && (
        <div
          className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex items-center gap-2 ${
            localMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{localMsg.text}</span>
        </div>
      )}
    </div>
  );
};
