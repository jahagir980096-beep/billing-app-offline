import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from './offlineFirestoreShim';
import {
  auth,
  classifyFirestoreFailure,
  db,
  ensureCloudSession,
  handleFirestoreError,
  isFirestoreQuotaCircuitOpen,
  onFirebaseAuthChange,
  onQuotaCircuitChange,
  OperationType,
} from '../firebase';
import {
  BranchBarcodePrinterConfig,
  BranchPrinterConfig,
  EmployeeUser,
  EpsonTmU220HardwareConfig,
} from '../types/erp';
import type {
  ZebraConnectionType,
  ZebraCutterMode,
  ZebraGC420tConfig,
  ZebraMediaType,
  ZebraPrintMethod,
  ZebraTearDivisionMode,
} from './zebraConfigService';
import { isAdminRole } from './security';

export type PrinterKind = 'barcode' | 'bill';
export type PrinterConnectionMode =
  | 'browser_driver'
  | 'webusb'
  | 'webserial'
  | 'local_bridge'
  | 'lan_tcp'
  | 'wifi_tcp';
export type BarcodeProfilePaperSize = '52x25' | '50x25' | '38x25' | '40x30' | 'custom';
export type BillProfilePaperSize = '76mm' | '80mm' | '58mm' | 'HALF_A4' | 'A4';
export type PrintModalFormatLike = 'a4' | 'half' | 'warranty_a4' | 'thermal76' | 'thermal80' | 'thermal58';

export interface BarcodePrinterProfile {
  printerName: string;
  paperSize: BarcodeProfilePaperSize;
  connectionMode: PrinterConnectionMode;
  bridgeUrl: string;
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
  printMethod?: ZebraPrintMethod;
  mediaType?: ZebraMediaType;
  tearDivisionMode?: ZebraTearDivisionMode;
  gapMarkHeight?: number;
  cutterMode?: ZebraCutterMode;
  lastUsedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BillPrinterProfile {
  printerName: string;
  paperSize: BillProfilePaperSize;
  connectionMode: PrinterConnectionMode;
  bridgeUrl: string;
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
  lastUsedAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BranchPrinterProfiles {
  barcode?: Partial<BarcodePrinterProfile>;
  bill?: Partial<BillPrinterProfile>;
}

export interface DevicePrinterState {
  deviceId: string;
  deviceLabel: string;
  byBranch: Record<string, BranchPrinterProfiles>;
  savedBarcodePrinters: string[];
  savedBillPrinters: string[];
  updatedAt?: string;
}

export interface CloudPrinterProfilesDoc {
  byBranch: Record<string, BranchPrinterProfiles>;
  savedBarcodePrinters: string[];
  savedBillPrinters: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export type PrinterProfileSource = 'device' | 'branch_cloud' | 'default';

export interface ResolvedPrinterProfile<T> {
  profile: T;
  source: PrinterProfileSource;
}

export const PRINTER_PROFILES_COLLECTION = 'system_settings';
export const PRINTER_PROFILES_DOC_ID = 'printer_profiles';
export const PRINTER_PROFILES_PATH = `${PRINTER_PROFILES_COLLECTION}/${PRINTER_PROFILES_DOC_ID}`;

const DEVICE_STORAGE_KEY = 'my_shop_erp_printer_profiles_v1';
const DEVICE_ID_STORAGE_KEY = 'my_shop_erp_device_id_v1';
const GLOBAL_BRANCH_KEY = 'ALL';

export const BUILTIN_BARCODE_PRINTERS: string[] = [
  'Zebra GC420t',
  'Zebra ZD220 / ZD230',
  'Zebra GK420d / GK420t',
  'TSC TE200 / TE210',
  'Xprinter XP-365B / XP-420B',
  'Godex G500',
];

export const BUILTIN_BILL_PRINTERS: string[] = [
  'Epson TM-U220',
  'Epson TM-T88 / TM-T20 (80mm)',
  '58mm Thermal POS Printer',
  'A4 / A5 Laser & Inkjet Printer',
  'Brother / HP Office LaserJet (A4)',
];

export const DEFAULT_BARCODE_PRINTER_PROFILE: BarcodePrinterProfile = {
  printerName: 'Zebra GC420t',
  paperSize: '52x25',
  connectionMode: 'browser_driver',
  bridgeUrl: 'http://127.0.0.1:9100/write',
  ipAddress: '',
  port: 9100,
  silentPrint: false,
};

export const DEFAULT_BILL_PRINTER_PROFILE: BillPrinterProfile = {
  printerName: 'Epson TM-U220',
  paperSize: '76mm',
  connectionMode: 'browser_driver',
  bridgeUrl: 'http://127.0.0.1:9100/write',
  ipAddress: '',
  port: 9100,
  silentPrint: false,
};

function sanitizeConnectionMode(raw: unknown): PrinterConnectionMode {
  if (
    raw === 'webusb' ||
    raw === 'webserial' ||
    raw === 'local_bridge' ||
    raw === 'network_bridge' ||
    raw === 'lan_tcp' ||
    raw === 'wifi_tcp'
  ) {
    return raw === 'network_bridge' ? 'local_bridge' : raw;
  }
  return 'browser_driver';
}

function sanitizeIpAddress(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 64);
}

function sanitizePrinterPort(raw: unknown): number {
  const n = Number(raw);
  if (Number.isInteger(n) && n >= 1 && n <= 65535) return n;
  return 9100;
}

function sanitizeBarcodePaperSize(raw: unknown): BarcodeProfilePaperSize {
  if (raw === '52x25' || raw === '50x25' || raw === '38x25' || raw === '40x30' || raw === 'custom') {
    return raw;
  }
  return '52x25';
}

function sanitizeBillPaperSize(raw: unknown): BillProfilePaperSize {
  if (raw === '76mm' || raw === '80mm' || raw === '58mm' || raw === 'HALF_A4' || raw === 'A4') {
    return raw;
  }
  return '76mm';
}

function sanitizeOptionalPrintMethod(raw: unknown): ZebraPrintMethod | undefined {
  if (raw === 'DIRECT_THERMAL' || raw === 'THERMAL_TRANSFER') return raw;
  return undefined;
}

function sanitizeOptionalMediaType(raw: unknown): ZebraMediaType | undefined {
  if (raw === 'GAP_NOTCH' || raw === 'BLACK_MARK' || raw === 'CONTINUOUS') return raw;
  return undefined;
}

function sanitizeOptionalTearMode(raw: unknown): ZebraTearDivisionMode | undefined {
  if (raw === 'NONE' || raw === 'TEAR_OFF' || raw === 'PEEL_OFF' || raw === 'CUTTER') return raw;
  return undefined;
}

function sanitizeOptionalCutterMode(raw: unknown): ZebraCutterMode | undefined {
  if (raw === 'NEVER' || raw === 'AFTER_EACH_LABEL' || raw === 'AFTER_BATCH') return raw;
  return undefined;
}

function sanitizeOptionalGapMarkHeight(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0.01, Math.min(1, Math.round(n * 100) / 100));
}

function cleanPrinterName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 80);
  return trimmed || fallback;
}

function mergeUniquePrinterNames(base: string[], extra: (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of [...base, ...extra]) {
    const clean = typeof candidate === 'string' ? candidate.trim().slice(0, 80) : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function getOrCreateDeviceId(): { deviceId: string; defaultLabel: string } {
  const defaultLabel =
    typeof navigator !== 'undefined'
      ? navigator.platform
        ? `Counter PC (${navigator.platform.slice(0, 24)})`
        : 'Counter Browser'
      : 'Counter Browser';
  try {
    if (typeof window === 'undefined') {
      return { deviceId: 'dev-server', defaultLabel };
    }
    let id = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!id) {
      id = `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    }
    return { deviceId: id, defaultLabel };
  } catch {
    return { deviceId: 'dev-local', defaultLabel };
  }
}

function normalizeBranchKey(branchId?: string): string {
  const clean = (branchId || '').trim();
  if (!clean || clean === 'ALL') return GLOBAL_BRANCH_KEY;
  return clean.slice(0, 60);
}

function sanitizePartialBarcode(raw?: Partial<BarcodePrinterProfile> | null): Partial<BarcodePrinterProfile> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<BarcodePrinterProfile> = {};
  if (typeof raw.printerName === 'string' && raw.printerName.trim()) {
    out.printerName = raw.printerName.trim().slice(0, 80);
  }
  if (raw.paperSize) out.paperSize = sanitizeBarcodePaperSize(raw.paperSize);
  if (raw.connectionMode) out.connectionMode = sanitizeConnectionMode(raw.connectionMode);
  if (typeof raw.bridgeUrl === 'string' && raw.bridgeUrl.trim()) {
    out.bridgeUrl = raw.bridgeUrl.trim().slice(0, 200);
  }
  if (typeof raw.ipAddress === 'string') out.ipAddress = sanitizeIpAddress(raw.ipAddress);
  if (raw.port !== undefined) out.port = sanitizePrinterPort(raw.port);
  if (typeof raw.silentPrint === 'boolean') out.silentPrint = raw.silentPrint;
  const pm = sanitizeOptionalPrintMethod(raw.printMethod);
  if (pm) out.printMethod = pm;
  const mt = sanitizeOptionalMediaType(raw.mediaType);
  if (mt) out.mediaType = mt;
  const tm = sanitizeOptionalTearMode(raw.tearDivisionMode);
  if (tm) out.tearDivisionMode = tm;
  const gmh = sanitizeOptionalGapMarkHeight(raw.gapMarkHeight);
  if (gmh !== undefined) out.gapMarkHeight = gmh;
  const cm = sanitizeOptionalCutterMode(raw.cutterMode);
  if (cm) out.cutterMode = cm;
  if (typeof raw.lastUsedAt === 'string') out.lastUsedAt = raw.lastUsedAt.slice(0, 50);
  if (typeof raw.updatedAt === 'string') out.updatedAt = raw.updatedAt.slice(0, 50);
  if (typeof raw.updatedBy === 'string') out.updatedBy = raw.updatedBy.slice(0, 100);
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizePartialBill(raw?: Partial<BillPrinterProfile> | null): Partial<BillPrinterProfile> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<BillPrinterProfile> = {};
  if (typeof raw.printerName === 'string' && raw.printerName.trim()) {
    out.printerName = raw.printerName.trim().slice(0, 80);
  }
  if (raw.paperSize) out.paperSize = sanitizeBillPaperSize(raw.paperSize);
  if (raw.connectionMode) out.connectionMode = sanitizeConnectionMode(raw.connectionMode);
  if (typeof raw.bridgeUrl === 'string' && raw.bridgeUrl.trim()) {
    out.bridgeUrl = raw.bridgeUrl.trim().slice(0, 200);
  }
  if (typeof raw.ipAddress === 'string') out.ipAddress = sanitizeIpAddress(raw.ipAddress);
  if (raw.port !== undefined) out.port = sanitizePrinterPort(raw.port);
  if (typeof raw.silentPrint === 'boolean') out.silentPrint = raw.silentPrint;
  if (typeof raw.lastUsedAt === 'string') out.lastUsedAt = raw.lastUsedAt.slice(0, 50);
  if (typeof raw.updatedAt === 'string') out.updatedAt = raw.updatedAt.slice(0, 50);
  if (typeof raw.updatedBy === 'string') out.updatedBy = raw.updatedBy.slice(0, 100);
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeByBranchMap(raw: unknown): Record<string, BranchPrinterProfiles> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, BranchPrinterProfiles> = {};
  for (const [k, val] of Object.entries(raw as Record<string, any>)) {
    if (!k || !val || typeof val !== 'object') continue;
    const key = normalizeBranchKey(k);
    const barcode = sanitizePartialBarcode(val.barcode);
    const bill = sanitizePartialBill(val.bill);
    if (barcode || bill) {
      result[key] = {
        ...(barcode ? { barcode } : {}),
        ...(bill ? { bill } : {}),
      };
    }
  }
  return result;
}

function readLocalDeviceState(): DevicePrinterState {
  const { deviceId, defaultLabel } = getOrCreateDeviceId();
  const fallback: DevicePrinterState = {
    deviceId,
    deviceLabel: defaultLabel,
    byBranch: {},
    savedBarcodePrinters: [...BUILTIN_BARCODE_PRINTERS],
    savedBillPrinters: [...BUILTIN_BILL_PRINTERS],
  };
  try {
    if (typeof window === 'undefined') return fallback;
    const raw = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<DevicePrinterState>;
    return {
      deviceId,
      deviceLabel:
        typeof parsed.deviceLabel === 'string' && parsed.deviceLabel.trim()
          ? parsed.deviceLabel.trim().slice(0, 60)
          : defaultLabel,
      byBranch: sanitizeByBranchMap(parsed.byBranch),
      savedBarcodePrinters: mergeUniquePrinterNames(
        BUILTIN_BARCODE_PRINTERS,
        Array.isArray(parsed.savedBarcodePrinters) ? parsed.savedBarcodePrinters : []
      ),
      savedBillPrinters: mergeUniquePrinterNames(
        BUILTIN_BILL_PRINTERS,
        Array.isArray(parsed.savedBillPrinters) ? parsed.savedBillPrinters : []
      ),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return fallback;
  }
}

function writeLocalDeviceState(state: DevicePrinterState): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeCloudDoc(raw?: Partial<CloudPrinterProfilesDoc> | null): CloudPrinterProfilesDoc {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    byBranch: sanitizeByBranchMap(src.byBranch),
    savedBarcodePrinters: mergeUniquePrinterNames(
      BUILTIN_BARCODE_PRINTERS,
      Array.isArray(src.savedBarcodePrinters) ? src.savedBarcodePrinters : []
    ),
    savedBillPrinters: mergeUniquePrinterNames(
      BUILTIN_BILL_PRINTERS,
      Array.isArray(src.savedBillPrinters) ? src.savedBillPrinters : []
    ),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 50) : undefined,
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy.slice(0, 100) : undefined,
  };
}

export function modalFormatToPaperSize(fmt: PrintModalFormatLike): BillProfilePaperSize {
  if (fmt === 'a4' || fmt === 'warranty_a4') return 'A4';
  if (fmt === 'half') return 'HALF_A4';
  if (fmt === 'thermal80') return '80mm';
  if (fmt === 'thermal58') return '58mm';
  return '76mm';
}

export function paperSizeToModalFormat(paper: BillProfilePaperSize): PrintModalFormatLike {
  if (paper === 'A4') return 'a4';
  if (paper === 'HALF_A4') return 'half';
  if (paper === '80mm') return 'thermal80';
  if (paper === '58mm') return 'thermal58';
  return 'thermal76';
}

export function formatConnectionModeLabel(mode: PrinterConnectionMode): string {
  if (mode === 'lan_tcp') return 'LAN / Ethernet (TCP 9100)';
  if (mode === 'wifi_tcp') return 'Wi-Fi Network (TCP 9100)';
  if (mode === 'webusb') return 'Direct USB (WebUSB)';
  if (mode === 'webserial') return 'Serial COM (WebSerial)';
  if (mode === 'local_bridge') return 'Local Print Bridge (127.0.0.1)';
  return 'USB / OS Driver';
}

/**
 * Merges a resolved BillPrinterProfile (Per-PC local override > Branch default > System default)
 * into the branch's Epson TM-U220 hardware config without mutating paper width, font, or auto-cut settings.
 */
export function mergeBillProfileIntoEpsonConfig(
  baseEpsonCfg: EpsonTmU220HardwareConfig,
  billProfile: BillPrinterProfile,
  billSource: PrinterProfileSource
): EpsonTmU220HardwareConfig {
  const useProfileMode =
    billSource === 'device' || billProfile.connectionMode !== 'browser_driver';
  const connectionMode = useProfileMode
    ? billProfile.connectionMode
    : baseEpsonCfg.connectionMode;
  const profileIp = (billProfile.ipAddress || '').trim();
  const baseIp = (baseEpsonCfg.ipAddress || '').trim();
  const ipAddress =
    billSource === 'device'
      ? profileIp || baseIp
      : profileIp || baseIp;
  const port =
    billSource === 'device'
      ? sanitizePrinterPort(billProfile.port ?? baseEpsonCfg.port ?? 9100)
      : sanitizePrinterPort(billProfile.port ?? baseEpsonCfg.port ?? 9100);
  const silentPrint =
    billSource === 'device'
      ? Boolean(billProfile.silentPrint)
      : Boolean(billProfile.silentPrint || baseEpsonCfg.silentPrint);

  return {
    ...baseEpsonCfg,
    connectionMode,
    localBridgeUrl: billProfile.bridgeUrl || baseEpsonCfg.localBridgeUrl,
    ipAddress,
    port,
    silentPrint,
  };
}

/**
 * Maps a PrinterConnectionMode to ZebraConnectionType cleanly.
 */
export function profileModeToZebraConnectionType(mode: PrinterConnectionMode): ZebraConnectionType {
  if (mode === 'local_bridge') return 'network_bridge';
  if (mode === 'browser_driver') return 'browser_direct';
  return mode;
}

/**
 * Merges a resolved BarcodePrinterProfile (Per-PC local override > Branch default > System default)
 * into the Zebra GC420t hardware config without altering 52x25mm label dimensions or print quality.
 */
export function mergeBarcodeProfileIntoZebraConfig(
  baseZebraCfg: ZebraGC420tConfig,
  barcodeProfile: BarcodePrinterProfile,
  barcodeSource: PrinterProfileSource
): ZebraGC420tConfig {
  const mappedMode = profileModeToZebraConnectionType(barcodeProfile.connectionMode);
  const useProfileMode =
    barcodeSource === 'device' || barcodeProfile.connectionMode !== 'browser_driver';
  const connectionType: ZebraConnectionType = useProfileMode
    ? mappedMode
    : baseZebraCfg.connectionType;
  const profileIp = (barcodeProfile.ipAddress || '').trim();
  const baseIp = (baseZebraCfg.ipAddress || '').trim();
  const ipAddress = profileIp || baseIp;
  const port = sanitizePrinterPort(barcodeProfile.port ?? baseZebraCfg.port ?? 9100);
  const silentPrint =
    barcodeSource === 'device'
      ? Boolean(barcodeProfile.silentPrint)
      : Boolean(barcodeProfile.silentPrint || baseZebraCfg.silentPrint);

  return {
    ...baseZebraCfg,
    connectionType,
    bridgeUrl: barcodeProfile.bridgeUrl || baseZebraCfg.bridgeUrl,
    ipAddress,
    port,
    silentPrint,
    printMethod: barcodeProfile.printMethod || baseZebraCfg.printMethod,
    mediaType: barcodeProfile.mediaType || baseZebraCfg.mediaType,
    tearDivisionMode: barcodeProfile.tearDivisionMode || baseZebraCfg.tearDivisionMode,
    gapMarkHeight: barcodeProfile.gapMarkHeight ?? baseZebraCfg.gapMarkHeight,
    cutterMode: barcodeProfile.cutterMode || baseZebraCfg.cutterMode,
  };
}

type Listener = () => void;

class PrinterProfileStore {
  private deviceState: DevicePrinterState = readLocalDeviceState();
  private cloudState: CloudPrinterProfilesDoc = {
    byBranch: {},
    savedBarcodePrinters: [...BUILTIN_BARCODE_PRINTERS],
    savedBillPrinters: [...BUILTIN_BILL_PRINTERS],
  };
  private syncedFromCloud = false;
  private syncError: string | null = null;
  private listeners = new Set<Listener>();
  private unsubSnapshot: (() => void) | null = null;
  private initialized = false;

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private detachSnapshot() {
    if (this.unsubSnapshot) {
      try {
        this.unsubSnapshot();
      } catch {}
      this.unsubSnapshot = null;
    }
  }

  private attachSnapshot() {
    if (this.unsubSnapshot || !auth.currentUser || isFirestoreQuotaCircuitOpen()) return;
    const ref = doc(db, PRINTER_PROFILES_COLLECTION, PRINTER_PROFILES_DOC_ID);
    this.unsubSnapshot = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          this.cloudState = sanitizeCloudDoc(snap.data() as Partial<CloudPrinterProfilesDoc>);
        }
        this.syncedFromCloud = true;
        this.syncError = null;
        this.emit();
      },
      (err) => {
        const diag = classifyFirestoreFailure(err, { collection: PRINTER_PROFILES_COLLECTION });
        this.syncError = err instanceof Error ? err.message : String(err);
        if (diag?.category === 'quota_exceeded') {
          this.detachSnapshot();
          this.emit();
          return;
        }
        this.emit();
        try {
          handleFirestoreError(err, OperationType.GET, PRINTER_PROFILES_PATH);
        } catch {
          // Keep operating smoothly from per-device localStorage cache
        }
      }
    );
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;

    onQuotaCircuitChange((open) => {
      if (open) {
        this.detachSnapshot();
      } else if (auth.currentUser) {
        this.attachSnapshot();
      }
    });

    onFirebaseAuthChange((user) => {
      if (user) {
        this.attachSnapshot();
      } else {
        this.detachSnapshot();
      }
    });

    if (auth.currentUser) {
      this.attachSnapshot();
    } else if (!isFirestoreQuotaCircuitOpen()) {
      void ensureCloudSession().then((u) => {
        if (u) this.attachSnapshot();
      });
    }
  }

  subscribe(listener: Listener): () => void {
    this.init();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getDeviceState(): DevicePrinterState {
    return this.deviceState;
  }

  getCloudState(): CloudPrinterProfilesDoc {
    return this.cloudState;
  }

  getMeta(): { syncedFromCloud: boolean; syncError: string | null } {
    return { syncedFromCloud: this.syncedFromCloud, syncError: this.syncError };
  }

  getSavedBarcodePrinters(): string[] {
    return mergeUniquePrinterNames(
      BUILTIN_BARCODE_PRINTERS,
      [...this.cloudState.savedBarcodePrinters, ...this.deviceState.savedBarcodePrinters]
    );
  }

  getSavedBillPrinters(): string[] {
    return mergeUniquePrinterNames(
      BUILTIN_BILL_PRINTERS,
      [...this.cloudState.savedBillPrinters, ...this.deviceState.savedBillPrinters]
    );
  }

  setDeviceLabel(label: string) {
    const clean = label.trim().slice(0, 60);
    if (!clean) return;
    this.deviceState = {
      ...this.deviceState,
      deviceLabel: clean,
      updatedAt: new Date().toISOString(),
    };
    writeLocalDeviceState(this.deviceState);
    this.emit();
  }

  resolveBarcodeProfile(
    branchId?: string,
    branchBarcodeCfg?: Partial<BranchBarcodePrinterConfig>
  ): ResolvedPrinterProfile<BarcodePrinterProfile> {
    const bKey = normalizeBranchKey(branchId);
    const devBranch = this.deviceState.byBranch[bKey]?.barcode;
    const devGlobal = this.deviceState.byBranch[GLOBAL_BRANCH_KEY]?.barcode;
    const cloudBranch = this.cloudState.byBranch[bKey]?.barcode;
    const cloudGlobal = this.cloudState.byBranch[GLOBAL_BRANCH_KEY]?.barcode;

    const branchFallbackName = branchBarcodeCfg?.printerName || branchBarcodeCfg?.model;
    const branchFallbackConn = branchBarcodeCfg?.connectionType
      ? sanitizeConnectionMode(branchBarcodeCfg.connectionType)
      : undefined;

    const picked = devBranch || devGlobal || cloudBranch || cloudGlobal;
    const source: 'device' | 'branch_cloud' | 'default' =
      devBranch || devGlobal
        ? 'device'
        : cloudBranch || cloudGlobal || branchBarcodeCfg?.printerName
        ? 'branch_cloud'
        : 'default';

    return {
      source,
      profile: {
        printerName: cleanPrinterName(
          picked?.printerName || cloudBranch?.printerName || branchFallbackName,
          DEFAULT_BARCODE_PRINTER_PROFILE.printerName
        ),
        paperSize: sanitizeBarcodePaperSize(picked?.paperSize || cloudBranch?.paperSize),
        connectionMode: sanitizeConnectionMode(
          picked?.connectionMode || cloudBranch?.connectionMode || branchFallbackConn
        ),
        bridgeUrl:
          picked?.bridgeUrl ||
          cloudBranch?.bridgeUrl ||
          DEFAULT_BARCODE_PRINTER_PROFILE.bridgeUrl,
        ipAddress: sanitizeIpAddress(
          picked?.ipAddress ?? cloudBranch?.ipAddress ?? branchBarcodeCfg?.ipAddress ?? ''
        ),
        port: sanitizePrinterPort(picked?.port ?? cloudBranch?.port ?? branchBarcodeCfg?.port ?? 9100),
        silentPrint: Boolean(
          picked?.silentPrint ?? cloudBranch?.silentPrint ?? branchBarcodeCfg?.silentPrint ?? false
        ),
        printMethod: sanitizeOptionalPrintMethod(
          picked?.printMethod ?? cloudBranch?.printMethod ?? branchBarcodeCfg?.printMethod
        ),
        mediaType: sanitizeOptionalMediaType(
          picked?.mediaType ?? cloudBranch?.mediaType ?? branchBarcodeCfg?.mediaType
        ),
        tearDivisionMode: sanitizeOptionalTearMode(
          picked?.tearDivisionMode ?? cloudBranch?.tearDivisionMode ?? branchBarcodeCfg?.tearDivisionMode
        ),
        gapMarkHeight: sanitizeOptionalGapMarkHeight(
          picked?.gapMarkHeight ?? cloudBranch?.gapMarkHeight ?? branchBarcodeCfg?.gapMarkHeight
        ),
        cutterMode: sanitizeOptionalCutterMode(
          picked?.cutterMode ?? cloudBranch?.cutterMode ?? branchBarcodeCfg?.cutterMode
        ),
        lastUsedAt: picked?.lastUsedAt,
        updatedAt: picked?.updatedAt,
        updatedBy: picked?.updatedBy,
      },
    };
  }

  resolveBillProfile(
    branchId?: string,
    branchPrinterCfg?: Partial<BranchPrinterConfig>
  ): ResolvedPrinterProfile<BillPrinterProfile> {
    const bKey = normalizeBranchKey(branchId);
    const devBranch = this.deviceState.byBranch[bKey]?.bill;
    const devGlobal = this.deviceState.byBranch[GLOBAL_BRANCH_KEY]?.bill;
    const cloudBranch = this.cloudState.byBranch[bKey]?.bill;
    const cloudGlobal = this.cloudState.byBranch[GLOBAL_BRANCH_KEY]?.bill;

    const branchFallbackName =
      branchPrinterCfg?.printerName || branchPrinterCfg?.thermalModel;
    const branchFallbackPaper = branchPrinterCfg?.defaultPaperSize;
    const branchFallbackConn = branchPrinterCfg?.epsonTmU220?.connectionMode
      ? sanitizeConnectionMode(branchPrinterCfg.epsonTmU220.connectionMode)
      : branchPrinterCfg?.connectionType === 'lan_tcp'
      ? 'lan_tcp'
      : branchPrinterCfg?.connectionType === 'wifi_tcp'
      ? 'wifi_tcp'
      : branchPrinterCfg?.connectionType === 'usb'
      ? 'webusb'
      : branchPrinterCfg?.connectionType === 'network'
      ? 'local_bridge'
      : undefined;

    const picked = devBranch || devGlobal || cloudBranch || cloudGlobal;
    const source: 'device' | 'branch_cloud' | 'default' =
      devBranch || devGlobal
        ? 'device'
        : cloudBranch || cloudGlobal || branchPrinterCfg?.printerName
        ? 'branch_cloud'
        : 'default';

    return {
      source,
      profile: {
        printerName: cleanPrinterName(
          picked?.printerName || cloudBranch?.printerName || branchFallbackName,
          DEFAULT_BILL_PRINTER_PROFILE.printerName
        ),
        paperSize: sanitizeBillPaperSize(
          picked?.paperSize || cloudBranch?.paperSize || branchFallbackPaper
        ),
        connectionMode: sanitizeConnectionMode(
          picked?.connectionMode || cloudBranch?.connectionMode || branchFallbackConn
        ),
        bridgeUrl:
          picked?.bridgeUrl ||
          cloudBranch?.bridgeUrl ||
          branchPrinterCfg?.epsonTmU220?.localBridgeUrl ||
          DEFAULT_BILL_PRINTER_PROFILE.bridgeUrl,
        ipAddress: sanitizeIpAddress(
          picked?.ipAddress ??
            cloudBranch?.ipAddress ??
            branchPrinterCfg?.epsonTmU220?.ipAddress ??
            branchPrinterCfg?.ipAddress ??
            ''
        ),
        port: sanitizePrinterPort(
          picked?.port ??
            cloudBranch?.port ??
            branchPrinterCfg?.epsonTmU220?.port ??
            branchPrinterCfg?.port ??
            9100
        ),
        silentPrint: Boolean(
          picked?.silentPrint ??
            cloudBranch?.silentPrint ??
            branchPrinterCfg?.epsonTmU220?.silentPrint ??
            branchPrinterCfg?.silentPrint ??
            false
        ),
        lastUsedAt: picked?.lastUsedAt,
        updatedAt: picked?.updatedAt,
        updatedBy: picked?.updatedBy,
      },
    };
  }

  async savePrinterProfile(
    kind: PrinterKind,
    patch: Partial<BarcodePrinterProfile> | Partial<BillPrinterProfile>,
    options: {
      branchId?: string;
      scope?: 'device' | 'branch' | 'both';
      currentUser?: EmployeeUser | null;
    } = {}
  ): Promise<{ savedLocally: boolean; savedToCloud: boolean; warning?: string }> {
    const bKey = normalizeBranchKey(options.branchId);
    const scope = options.scope || 'device';
    const now = new Date().toISOString();
    const actor = options.currentUser?.name || auth.currentUser?.email || 'Operator';

    const existingDevice = this.deviceState.byBranch[bKey] || {};
    const existingBarcode = this.resolveBarcodeProfile(bKey).profile;
    const existingBill = this.resolveBillProfile(bKey).profile;

    if (kind === 'barcode') {
      const p = patch as Partial<BarcodePrinterProfile>;
      const nextBarcode: BarcodePrinterProfile = {
        ...existingBarcode,
        ...p,
        printerName: cleanPrinterName(p.printerName ?? existingBarcode.printerName, DEFAULT_BARCODE_PRINTER_PROFILE.printerName),
        paperSize: sanitizeBarcodePaperSize(p.paperSize ?? existingBarcode.paperSize),
        connectionMode: sanitizeConnectionMode(p.connectionMode ?? existingBarcode.connectionMode),
        bridgeUrl: (p.bridgeUrl || existingBarcode.bridgeUrl || DEFAULT_BARCODE_PRINTER_PROFILE.bridgeUrl).trim(),
        ipAddress: sanitizeIpAddress(p.ipAddress !== undefined ? p.ipAddress : existingBarcode.ipAddress),
        port: sanitizePrinterPort(p.port !== undefined ? p.port : existingBarcode.port),
        silentPrint: p.silentPrint !== undefined ? Boolean(p.silentPrint) : Boolean(existingBarcode.silentPrint),
        printMethod: sanitizeOptionalPrintMethod(p.printMethod !== undefined ? p.printMethod : existingBarcode.printMethod),
        mediaType: sanitizeOptionalMediaType(p.mediaType !== undefined ? p.mediaType : existingBarcode.mediaType),
        tearDivisionMode: sanitizeOptionalTearMode(
          p.tearDivisionMode !== undefined ? p.tearDivisionMode : existingBarcode.tearDivisionMode
        ),
        gapMarkHeight: sanitizeOptionalGapMarkHeight(
          p.gapMarkHeight !== undefined ? p.gapMarkHeight : existingBarcode.gapMarkHeight
        ),
        cutterMode: sanitizeOptionalCutterMode(p.cutterMode !== undefined ? p.cutterMode : existingBarcode.cutterMode),
        updatedAt: now,
        updatedBy: actor,
      };
      this.deviceState = {
        ...this.deviceState,
        byBranch: {
          ...this.deviceState.byBranch,
          [bKey]: {
            ...existingDevice,
            barcode: nextBarcode,
          },
        },
        savedBarcodePrinters: mergeUniquePrinterNames(this.deviceState.savedBarcodePrinters, [
          nextBarcode.printerName,
        ]),
        updatedAt: now,
      };
    } else {
      const p = patch as Partial<BillPrinterProfile>;
      const nextBill: BillPrinterProfile = {
        ...existingBill,
        ...p,
        printerName: cleanPrinterName(p.printerName ?? existingBill.printerName, DEFAULT_BILL_PRINTER_PROFILE.printerName),
        paperSize: sanitizeBillPaperSize(p.paperSize ?? existingBill.paperSize),
        connectionMode: sanitizeConnectionMode(p.connectionMode ?? existingBill.connectionMode),
        bridgeUrl: (p.bridgeUrl || existingBill.bridgeUrl || DEFAULT_BILL_PRINTER_PROFILE.bridgeUrl).trim(),
        ipAddress: sanitizeIpAddress(p.ipAddress !== undefined ? p.ipAddress : existingBill.ipAddress),
        port: sanitizePrinterPort(p.port !== undefined ? p.port : existingBill.port),
        silentPrint: p.silentPrint !== undefined ? Boolean(p.silentPrint) : Boolean(existingBill.silentPrint),
        updatedAt: now,
        updatedBy: actor,
      };
      this.deviceState = {
        ...this.deviceState,
        byBranch: {
          ...this.deviceState.byBranch,
          [bKey]: {
            ...existingDevice,
            bill: nextBill,
          },
        },
        savedBillPrinters: mergeUniquePrinterNames(this.deviceState.savedBillPrinters, [
          nextBill.printerName,
        ]),
        updatedAt: now,
      };
    }

    writeLocalDeviceState(this.deviceState);
    this.emit();

    if (scope === 'device') {
      return { savedLocally: true, savedToCloud: false };
    }

    if (options.currentUser && !isAdminRole(options.currentUser.role)) {
      return {
        savedLocally: true,
        savedToCloud: false,
        warning: 'Saved for this computer only (Admin role required to push branch-wide cloud defaults).',
      };
    }

    const existingCloudBranch = this.cloudState.byBranch[bKey] || {};
    const nextCloudDoc: CloudPrinterProfilesDoc = {
      byBranch: {
        ...this.cloudState.byBranch,
        [bKey]: {
          ...existingCloudBranch,
          ...(kind === 'barcode'
            ? { barcode: this.deviceState.byBranch[bKey]?.barcode }
            : { bill: this.deviceState.byBranch[bKey]?.bill }),
        },
      },
      savedBarcodePrinters: this.getSavedBarcodePrinters(),
      savedBillPrinters: this.getSavedBillPrinters(),
      updatedAt: now,
      updatedBy: actor,
    };

    this.cloudState = nextCloudDoc;
    this.emit();

    let activeUser = auth.currentUser;
    if (!activeUser) {
      activeUser = await ensureCloudSession().catch(() => null);
    }
    if (!activeUser) {
      return {
        savedLocally: true,
        savedToCloud: false,
        warning: 'Saved locally on this computer. Will sync to Firestore when cloud session is active.',
      };
    }

    try {
      const ref = doc(db, PRINTER_PROFILES_COLLECTION, PRINTER_PROFILES_DOC_ID);
      await setDoc(ref, nextCloudDoc, { merge: true });
      this.syncedFromCloud = true;
      this.syncError = null;
      this.emit();
      return { savedLocally: true, savedToCloud: true };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, PRINTER_PROFILES_PATH);
      } catch (wrapped) {
        this.syncError = wrapped instanceof Error ? wrapped.message : String(err);
        this.emit();
      }
      return {
        savedLocally: true,
        savedToCloud: false,
        warning: 'Saved locally on this computer; cloud sync skipped.',
      };
    }
  }

  recordLastUsedPrinter(
    kind: PrinterKind,
    branchId: string | undefined,
    patch: Partial<BarcodePrinterProfile> | Partial<BillPrinterProfile>
  ): void {
    const bKey = normalizeBranchKey(branchId);
    const now = new Date().toISOString();
    const existingBranch = this.deviceState.byBranch[bKey] || {};

    if (kind === 'barcode') {
      const current = this.resolveBarcodeProfile(bKey).profile;
      const p = patch as Partial<BarcodePrinterProfile>;
      const printerName = cleanPrinterName(p.printerName ?? current.printerName, DEFAULT_BARCODE_PRINTER_PROFILE.printerName);
      this.deviceState = {
        ...this.deviceState,
        byBranch: {
          ...this.deviceState.byBranch,
          [bKey]: {
            ...existingBranch,
            barcode: {
              ...current,
              ...p,
              printerName,
              paperSize: sanitizeBarcodePaperSize(p.paperSize ?? current.paperSize),
              connectionMode: sanitizeConnectionMode(p.connectionMode ?? current.connectionMode),
              lastUsedAt: now,
            },
          },
        },
        savedBarcodePrinters: mergeUniquePrinterNames(this.deviceState.savedBarcodePrinters, [printerName]),
        updatedAt: now,
      };
    } else {
      const current = this.resolveBillProfile(bKey).profile;
      const p = patch as Partial<BillPrinterProfile>;
      const printerName = cleanPrinterName(p.printerName ?? current.printerName, DEFAULT_BILL_PRINTER_PROFILE.printerName);
      this.deviceState = {
        ...this.deviceState,
        byBranch: {
          ...this.deviceState.byBranch,
          [bKey]: {
            ...existingBranch,
            bill: {
              ...current,
              ...p,
              printerName,
              paperSize: sanitizeBillPaperSize(p.paperSize ?? current.paperSize),
              connectionMode: sanitizeConnectionMode(p.connectionMode ?? current.connectionMode),
              lastUsedAt: now,
            },
          },
        },
        savedBillPrinters: mergeUniquePrinterNames(this.deviceState.savedBillPrinters, [printerName]),
        updatedAt: now,
      };
    }

    writeLocalDeviceState(this.deviceState);
    this.emit();
  }

  async addCustomPrinterName(kind: PrinterKind, name: string, syncCloud = false): Promise<string> {
    const clean = name.trim().slice(0, 80);
    if (!clean) return '';

    if (kind === 'barcode') {
      this.deviceState = {
        ...this.deviceState,
        savedBarcodePrinters: mergeUniquePrinterNames(this.deviceState.savedBarcodePrinters, [clean]),
        updatedAt: new Date().toISOString(),
      };
    } else {
      this.deviceState = {
        ...this.deviceState,
        savedBillPrinters: mergeUniquePrinterNames(this.deviceState.savedBillPrinters, [clean]),
        updatedAt: new Date().toISOString(),
      };
    }
    writeLocalDeviceState(this.deviceState);
    this.emit();

    if (syncCloud) {
      let activeUser = auth.currentUser;
      if (!activeUser) {
        activeUser = await ensureCloudSession().catch(() => null);
      }
      if (activeUser) {
        try {
          const ref = doc(db, PRINTER_PROFILES_COLLECTION, PRINTER_PROFILES_DOC_ID);
          const nextCloud: CloudPrinterProfilesDoc = {
            ...this.cloudState,
            savedBarcodePrinters: this.getSavedBarcodePrinters(),
            savedBillPrinters: this.getSavedBillPrinters(),
            updatedAt: new Date().toISOString(),
          };
          this.cloudState = nextCloud;
          await setDoc(ref, nextCloud, { merge: true });
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.WRITE, PRINTER_PROFILES_PATH);
          } catch {}
        }
      }
    }
    return clean;
  }

  removeCustomPrinterName(kind: PrinterKind, name: string): void {
    const key = name.trim().toLowerCase();
    const builtins = new Set(
      (kind === 'barcode' ? BUILTIN_BARCODE_PRINTERS : BUILTIN_BILL_PRINTERS).map((x) => x.toLowerCase())
    );
    if (builtins.has(key)) return;

    if (kind === 'barcode') {
      this.deviceState = {
        ...this.deviceState,
        savedBarcodePrinters: this.deviceState.savedBarcodePrinters.filter((x) => x.toLowerCase() !== key),
      };
      this.cloudState = {
        ...this.cloudState,
        savedBarcodePrinters: this.cloudState.savedBarcodePrinters.filter((x) => x.toLowerCase() !== key),
      };
    } else {
      this.deviceState = {
        ...this.deviceState,
        savedBillPrinters: this.deviceState.savedBillPrinters.filter((x) => x.toLowerCase() !== key),
      };
      this.cloudState = {
        ...this.cloudState,
        savedBillPrinters: this.cloudState.savedBillPrinters.filter((x) => x.toLowerCase() !== key),
      };
    }
    writeLocalDeviceState(this.deviceState);
    this.emit();
  }
}

export const printerProfileStore = new PrinterProfileStore();

export function usePrinterProfiles(
  branchId?: string,
  branchPrinterCfg?: Partial<BranchPrinterConfig>,
  branchBarcodeCfg?: Partial<BranchBarcodePrinterConfig>
) {
  const [, setTick] = useState(0);

  useEffect(() => {
    return printerProfileStore.subscribe(() => setTick((t) => t + 1));
  }, []);

  const barcodeResolved = printerProfileStore.resolveBarcodeProfile(branchId, branchBarcodeCfg);
  const billResolved = printerProfileStore.resolveBillProfile(branchId, branchPrinterCfg);
  const deviceState = printerProfileStore.getDeviceState();
  const meta = printerProfileStore.getMeta();

  return {
    deviceId: deviceState.deviceId,
    deviceLabel: deviceState.deviceLabel,
    barcodeProfile: barcodeResolved.profile,
    barcodeSource: barcodeResolved.source,
    billProfile: billResolved.profile,
    billSource: billResolved.source,
    savedBarcodePrinters: printerProfileStore.getSavedBarcodePrinters(),
    savedBillPrinters: printerProfileStore.getSavedBillPrinters(),
    syncedFromCloud: meta.syncedFromCloud,
    syncError: meta.syncError,
    savePrinterProfile: (
      kind: PrinterKind,
      patch: Partial<BarcodePrinterProfile> | Partial<BillPrinterProfile>,
      scope: 'device' | 'branch' | 'both' = 'device',
      currentUser?: EmployeeUser | null
    ) =>
      printerProfileStore.savePrinterProfile(kind, patch, {
        branchId,
        scope,
        currentUser,
      }),
    recordLastUsedPrinter: (
      kind: PrinterKind,
      patch: Partial<BarcodePrinterProfile> | Partial<BillPrinterProfile>
    ) => printerProfileStore.recordLastUsedPrinter(kind, branchId, patch),
    addCustomPrinterName: (kind: PrinterKind, name: string, syncCloud = false) =>
      printerProfileStore.addCustomPrinterName(kind, name, syncCloud),
    removeCustomPrinterName: (kind: PrinterKind, name: string) =>
      printerProfileStore.removeCustomPrinterName(kind, name),
    setDeviceLabel: (label: string) => printerProfileStore.setDeviceLabel(label),
  };
}
