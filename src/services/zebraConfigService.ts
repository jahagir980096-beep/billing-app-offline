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
import { isAdminRole } from './security';
import { EmployeeUser } from '../types/erp';

export type BarcodeStickerPreset = '38x25' | '40x30' | '50x25' | '52x25' | 'custom';
export type ZebraPrintMethod = 'DIRECT_THERMAL' | 'THERMAL_TRANSFER';
export type ZebraMediaType = 'GAP_NOTCH' | 'BLACK_MARK' | 'CONTINUOUS';
export type ZebraTearDivisionMode = 'NONE' | 'TEAR_OFF' | 'PEEL_OFF' | 'CUTTER';
export type ZebraCutterMode = 'NEVER' | 'AFTER_EACH_LABEL' | 'AFTER_BATCH';
export type ZebraConnectionType =
  | 'browser_direct'
  | 'webusb'
  | 'webserial'
  | 'network_bridge'
  | 'lan_tcp'
  | 'wifi_tcp';

export type ZebraTextAlign = 'left' | 'center' | 'right';
export type ZebraEnglishFont = 'Arial' | 'Tahoma' | 'Noto Sans' | 'Segoe UI' | 'Roboto';
export type ZebraArabicFont = 'Tahoma' | 'Arial' | 'Noto Sans Arabic' | 'Segoe UI';

export interface ZebraGC420tConfig {
  printerModel: 'ZEBRA_GC420t';
  dpi: 203;
  preset: BarcodeStickerPreset;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  labelTopDots: number;
  labelShiftDots: number;
  printMethod: ZebraPrintMethod;
  mediaType: ZebraMediaType;
  tearDivisionMode: ZebraTearDivisionMode;
  gapMarkHeight: number;
  cutterMode: ZebraCutterMode;
  darkness: number;
  /** 1–5 thermal monochrome density (controls 1-bit pixel threshold for sharp text on Zebra GC420t) */
  printDensity?: number;
  printSpeed: number;
  fontSizePx: number;
  englishFontFamily?: ZebraEnglishFont;
  englishFontSizePx?: number;
  arabicFontFamily?: ZebraArabicFont;
  arabicFontSizePx?: number;
  productNameFontWeight?: number;
  weightPresetVersion?: number;
  fontPresetVersion?: number;
  fontSizeLockedByUser?: boolean;
  darknessPresetVersion?: number;
  darknessLockedByUser?: boolean;
  distributorFontSizePx?: number;
  priceFontSizePx?: number;
  textAlignment?: ZebraTextAlign;
  textOffsetYmm?: number;
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
  printScale?: number;
  barcodeHeightPx: number;
  barcodeWidthScale?: number;
  showSellingPrice: boolean;
  showPriceCode: boolean;
  showItemCode: boolean;
  showSecondaryName: boolean;
  showDistributorName?: boolean;
  connectionType: ZebraConnectionType;
  bridgeUrl: string;
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const ZEBRA_CONFIG_COLLECTION = 'system_settings';
export const ZEBRA_CONFIG_DOC_ID = 'zebra_gc420t_config';
export const ZEBRA_CONFIG_PATH = `${ZEBRA_CONFIG_COLLECTION}/${ZEBRA_CONFIG_DOC_ID}`;
const LOCAL_CACHE_KEY = 'my_shop_erp_zebra_gc420t_config_v2';

export const DEFAULT_ZEBRA_GC420T_CONFIG: ZebraGC420tConfig = {
  printerModel: 'ZEBRA_GC420t',
  dpi: 203,
  preset: '52x25',
  widthMm: 52,
  heightMm: 25,
  gapMm: 2,
  labelTopDots: 0,
  labelShiftDots: 0,
  printMethod: 'DIRECT_THERMAL',
  mediaType: 'GAP_NOTCH',
  tearDivisionMode: 'NONE',
  gapMarkHeight: 0.12,
  cutterMode: 'NEVER',
  darkness: 13,
  printDensity: 3,
  printSpeed: 3,
  fontSizePx: 9,
  englishFontFamily: 'Tahoma',
  englishFontSizePx: 9,
  arabicFontFamily: 'Tahoma',
  arabicFontSizePx: 9,
  productNameFontWeight: 400,
  weightPresetVersion: 2,
  fontPresetVersion: 4,
  fontSizeLockedByUser: false,
  darknessPresetVersion: 2,
  darknessLockedByUser: false,
  distributorFontSizePx: 8.5,
  priceFontSizePx: 9.5,
  textAlignment: 'center',
  textOffsetYmm: 0,
  marginTopMm: 0.55,
  marginBottomMm: 0.55,
  marginLeftMm: 2.2,
  marginRightMm: 2.2,
  printScale: 1.0,
  barcodeHeightPx: 24,
  barcodeWidthScale: 1.0,
  showSellingPrice: true,
  showPriceCode: true,
  showItemCode: true,
  showSecondaryName: true,
  showDistributorName: true,
  connectionType: 'browser_direct',
  bridgeUrl: 'http://127.0.0.1:9100/write',
  ipAddress: '',
  port: 9100,
  silentPrint: false,
};

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function sanitizeZebraGC420tConfig(
  raw?: Partial<ZebraGC420tConfig> | null
): ZebraGC420tConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const widthMm = clamp(Number(src.widthMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.widthMm), 20, 120, 52);
  const heightMm = clamp(Number(src.heightMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.heightMm), 15, 100, 25);
  const preset: BarcodeStickerPreset =
    src.preset === '38x25' ||
    src.preset === '40x30' ||
    src.preset === '50x25' ||
    src.preset === '52x25' ||
    src.preset === 'custom'
      ? src.preset
      : widthMm === 52 && heightMm === 25
      ? '52x25'
      : widthMm === 50 && heightMm === 25
      ? '50x25'
      : widthMm === 38 && heightMm === 25
      ? '38x25'
      : widthMm === 40 && heightMm === 30
      ? '40x30'
      : 'custom';

  const printMethod: ZebraPrintMethod =
    src.printMethod === 'THERMAL_TRANSFER' ? 'THERMAL_TRANSFER' : 'DIRECT_THERMAL';
  const mediaType: ZebraMediaType =
    src.mediaType === 'BLACK_MARK' || src.mediaType === 'CONTINUOUS'
      ? src.mediaType
      : 'GAP_NOTCH';
  const tearDivisionMode: ZebraTearDivisionMode =
    src.tearDivisionMode === 'TEAR_OFF' ||
    src.tearDivisionMode === 'PEEL_OFF' ||
    src.tearDivisionMode === 'CUTTER'
      ? src.tearDivisionMode
      : 'NONE';
  const cutterMode: ZebraCutterMode =
    src.cutterMode === 'AFTER_EACH_LABEL' || src.cutterMode === 'AFTER_BATCH'
      ? src.cutterMode
      : 'NEVER';
  const gapMarkHeight = Number(
    clamp(Number(src.gapMarkHeight ?? DEFAULT_ZEBRA_GC420T_CONFIG.gapMarkHeight), 0.01, 1.0, 0.12).toFixed(2)
  );
  const connectionType: ZebraConnectionType =
    src.connectionType === 'webusb' ||
    src.connectionType === 'webserial' ||
    src.connectionType === 'network_bridge' ||
    src.connectionType === 'lan_tcp' ||
    src.connectionType === 'wifi_tcp'
      ? src.connectionType
      : 'browser_direct';
  const parsedPort = Number(src.port);
  const port = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 9100;

  const englishFontFamily: ZebraEnglishFont =
    src.englishFontFamily === 'Arial' ||
    src.englishFontFamily === 'Tahoma' ||
    src.englishFontFamily === 'Noto Sans' ||
    src.englishFontFamily === 'Segoe UI' ||
    src.englishFontFamily === 'Roboto'
      ? src.englishFontFamily
      : 'Tahoma';
  const arabicFontFamily: ZebraArabicFont =
    src.arabicFontFamily === 'Arial' ||
    src.arabicFontFamily === 'Noto Sans Arabic' ||
    src.arabicFontFamily === 'Segoe UI'
      ? src.arabicFontFamily
      : 'Tahoma';
  const textAlignment: ZebraTextAlign =
    src.textAlignment === 'left' || src.textAlignment === 'right' ? src.textAlignment : 'center';
  const rawWeightVersion = Number(src.weightPresetVersion ?? 1);
  const rawProdWeight = Number(src.productNameFontWeight ?? DEFAULT_ZEBRA_GC420T_CONFIG.productNameFontWeight);
  // Migrate legacy pre-v2 saved default (700) to crisp normal (400) automatically
  const effectiveProdWeight = rawWeightVersion < 2 && rawProdWeight === 700 ? 400 : rawProdWeight;
  const productNameFontWeight =
    Math.round(clamp(effectiveProdWeight, 400, 900, 400) / 100) * 100;

  // Migrate legacy un-locked pre-v4 defaults (6 / 6.5 / 5.5) cleanly to new global default size 9
  const rawFontVersion = Number(src.fontPresetVersion ?? 1);
  const isUserLockedFont = Boolean(src.fontSizeLockedByUser);
  const shouldMigrateFontTo9 = rawFontVersion < 4 && !isUserLockedFont;

  const rawFontSize = Number(src.fontSizePx ?? DEFAULT_ZEBRA_GC420T_CONFIG.fontSizePx);
  const effectiveFontSize =
    shouldMigrateFontTo9 && (Math.abs(rawFontSize - 6) < 0.05 || Math.abs(rawFontSize - 9) < 0.05)
      ? 9
      : rawFontSize;

  const rawEngFontSize = Number(src.englishFontSizePx ?? DEFAULT_ZEBRA_GC420T_CONFIG.englishFontSizePx);
  const effectiveEngFontSize =
    shouldMigrateFontTo9 && (Math.abs(rawEngFontSize - 6) < 0.05 || Math.abs(rawEngFontSize - 8.2) < 0.05)
      ? 9
      : rawEngFontSize;

  const rawArFontSize = Number(src.arabicFontSizePx ?? DEFAULT_ZEBRA_GC420T_CONFIG.arabicFontSizePx);
  const effectiveArFontSize =
    shouldMigrateFontTo9 && (Math.abs(rawArFontSize - 6) < 0.05 || Math.abs(rawArFontSize - 7.6) < 0.05)
      ? 9
      : rawArFontSize;

  const rawPriceFontSize = Number(src.priceFontSizePx ?? DEFAULT_ZEBRA_GC420T_CONFIG.priceFontSizePx);
  const effectivePriceFontSize =
    shouldMigrateFontTo9 && (Math.abs(rawPriceFontSize - 6.5) < 0.05 || Math.abs(rawPriceFontSize - 9) < 0.05)
      ? 9.5
      : rawPriceFontSize;

  const rawDistFontSize = Number(src.distributorFontSizePx ?? DEFAULT_ZEBRA_GC420T_CONFIG.distributorFontSizePx);
  const effectiveDistFontSize =
    shouldMigrateFontTo9 && (Math.abs(rawDistFontSize - 5.5) < 0.05 || Math.abs(rawDistFontSize - 6.2) < 0.05)
      ? 8.5
      : rawDistFontSize;

  // Migrate legacy un-locked default darkness (15) cleanly to new global default (13)
  const rawDarknessVersion = Number(src.darknessPresetVersion ?? 1);
  const isUserLockedDarkness = Boolean(src.darknessLockedByUser);
  const rawDarkness = Number(src.darkness ?? DEFAULT_ZEBRA_GC420T_CONFIG.darkness);
  const effectiveDarkness =
    rawDarknessVersion < 2 && !isUserLockedDarkness && rawDarkness === 15 ? 13 : rawDarkness;

  return {
    printerModel: 'ZEBRA_GC420t',
    dpi: 203,
    preset,
    widthMm,
    heightMm,
    gapMm: clamp(Number(src.gapMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.gapMm), 0, 20, 2),
    labelTopDots: Math.round(clamp(Number(src.labelTopDots ?? 0), -120, 120, 0)),
    labelShiftDots: Math.round(clamp(Number(src.labelShiftDots ?? 0), -120, 120, 0)),
    printMethod,
    mediaType,
    tearDivisionMode,
    gapMarkHeight,
    cutterMode,
    darkness: Math.round(clamp(effectiveDarkness, 0, 30, 13)),
    printDensity: Math.round(clamp(Number(src.printDensity ?? DEFAULT_ZEBRA_GC420T_CONFIG.printDensity), 1, 5, 3)),
    printSpeed: Math.round(clamp(Number(src.printSpeed ?? DEFAULT_ZEBRA_GC420T_CONFIG.printSpeed), 2, 4, 3)),
    fontSizePx: Number(clamp(effectiveFontSize, 5, 14, 9).toFixed(1)),
    englishFontFamily,
    englishFontSizePx: Number(clamp(effectiveEngFontSize, 5, 14, 9).toFixed(1)),
    arabicFontFamily,
    arabicFontSizePx: Number(clamp(effectiveArFontSize, 5, 14, 9).toFixed(1)),
    productNameFontWeight,
    weightPresetVersion: 2,
    fontPresetVersion: 4,
    fontSizeLockedByUser: isUserLockedFont,
    darknessPresetVersion: 2,
    darknessLockedByUser: isUserLockedDarkness,
    distributorFontSizePx: Number(clamp(effectiveDistFontSize, 4.5, 12, 8.5).toFixed(1)),
    priceFontSizePx: Number(clamp(effectivePriceFontSize, 5, 14, 9.5).toFixed(1)),
    textAlignment,
    textOffsetYmm: Number(
      clamp(Number(src.textOffsetYmm ?? DEFAULT_ZEBRA_GC420T_CONFIG.textOffsetYmm), -3, 3, 0).toFixed(2)
    ),
    marginTopMm: Number(
      clamp(Number(src.marginTopMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.marginTopMm), 0, 5, 0.55).toFixed(2)
    ),
    marginBottomMm: Number(
      clamp(Number(src.marginBottomMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.marginBottomMm), 0, 5, 0.55).toFixed(2)
    ),
    marginLeftMm: Number(
      clamp(Number(src.marginLeftMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.marginLeftMm), 0.5, 8, 2.2).toFixed(2)
    ),
    marginRightMm: Number(
      clamp(Number(src.marginRightMm ?? DEFAULT_ZEBRA_GC420T_CONFIG.marginRightMm), 0.5, 8, 2.2).toFixed(2)
    ),
    printScale: Number(
      clamp(Number(src.printScale ?? DEFAULT_ZEBRA_GC420T_CONFIG.printScale), 0.85, 1.15, 1.0).toFixed(2)
    ),
    barcodeHeightPx: Math.round(
      clamp(Number(src.barcodeHeightPx ?? DEFAULT_ZEBRA_GC420T_CONFIG.barcodeHeightPx), 14, 42, 24)
    ),
    barcodeWidthScale: Number(
      clamp(Number(src.barcodeWidthScale ?? DEFAULT_ZEBRA_GC420T_CONFIG.barcodeWidthScale), 0.8, 1.5, 1.0).toFixed(2)
    ),
    showSellingPrice: src.showSellingPrice !== false,
    showPriceCode: src.showPriceCode !== false,
    showItemCode: src.showItemCode !== false,
    showSecondaryName: src.showSecondaryName !== false,
    showDistributorName: src.showDistributorName !== false,
    connectionType,
    bridgeUrl:
      typeof src.bridgeUrl === 'string' && src.bridgeUrl.trim()
        ? src.bridgeUrl.trim().slice(0, 200)
        : DEFAULT_ZEBRA_GC420T_CONFIG.bridgeUrl,
    ipAddress: typeof src.ipAddress === 'string' ? src.ipAddress.trim().slice(0, 64) : '',
    port,
    silentPrint: Boolean(src.silentPrint),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 50) : undefined,
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy.slice(0, 100) : undefined,
  };
}

function readLocalCache(): ZebraGC420tConfig {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_ZEBRA_GC420T_CONFIG };
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return { ...DEFAULT_ZEBRA_GC420T_CONFIG };
    return sanitizeZebraGC420tConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ZEBRA_GC420T_CONFIG };
  }
}

function writeLocalCache(cfg: ZebraGC420tConfig): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage quota restrictions
  }
}

const MEDIA_OVERRIDE_KEY = `${LOCAL_CACHE_KEY}_device_media`;
type MediaSettings = Pick<
  ZebraGC420tConfig,
  | 'printMethod'
  | 'mediaType'
  | 'tearDivisionMode'
  | 'gapMarkHeight'
  | 'cutterMode'
  | 'darkness'
  | 'printDensity'
  | 'preset'
  | 'widthMm'
  | 'heightMm'
  | 'barcodeHeightPx'
  | 'barcodeWidthScale'
  | 'printScale'
  | 'textAlignment'
  | 'textOffsetYmm'
  | 'marginTopMm'
  | 'marginBottomMm'
  | 'marginLeftMm'
  | 'marginRightMm'
  | 'showSellingPrice'
  | 'showPriceCode'
  | 'showItemCode'
  | 'showSecondaryName'
  | 'showDistributorName'
  | 'fontSizePx'
  | 'englishFontFamily'
  | 'englishFontSizePx'
  | 'arabicFontFamily'
  | 'arabicFontSizePx'
  | 'productNameFontWeight'
  | 'distributorFontSizePx'
  | 'priceFontSizePx'
  | 'fontPresetVersion'
  | 'fontSizeLockedByUser'
  | 'darknessPresetVersion'
  | 'darknessLockedByUser'
  | 'gapMm'
  | 'labelTopDots'
  | 'labelShiftDots'
  | 'printSpeed'
  | 'connectionType'
  | 'bridgeUrl'
  | 'ipAddress'
  | 'port'
  | 'silentPrint'
>;

const MEDIA_OVERRIDE_KEYS: (keyof MediaSettings)[] = [
  'printMethod',
  'mediaType',
  'tearDivisionMode',
  'gapMarkHeight',
  'cutterMode',
  'darkness',
  'printDensity',
  'preset',
  'widthMm',
  'heightMm',
  'barcodeHeightPx',
  'barcodeWidthScale',
  'printScale',
  'textAlignment',
  'textOffsetYmm',
  'marginTopMm',
  'marginBottomMm',
  'marginLeftMm',
  'marginRightMm',
  'showSellingPrice',
  'showPriceCode',
  'showItemCode',
  'showSecondaryName',
  'showDistributorName',
  'fontSizePx',
  'englishFontFamily',
  'englishFontSizePx',
  'arabicFontFamily',
  'arabicFontSizePx',
  'productNameFontWeight',
  'distributorFontSizePx',
  'priceFontSizePx',
  'fontPresetVersion',
  'fontSizeLockedByUser',
  'darknessPresetVersion',
  'darknessLockedByUser',
  'gapMm',
  'labelTopDots',
  'labelShiftDots',
  'printSpeed',
  'connectionType',
  'bridgeUrl',
  'ipAddress',
  'port',
  'silentPrint',
];

function extractMediaOverridePatch(raw: Partial<ZebraGC420tConfig>): Partial<MediaSettings> {
  const patch: Partial<MediaSettings> = {};
  for (const k of MEDIA_OVERRIDE_KEYS) {
    if (raw[k] !== undefined) {
      (patch as any)[k] = raw[k];
    }
  }
  return patch;
}

/** Media & darkness settings saved on this PC; they win over stale cloud snapshots until synced. */
function readMediaOverride(): Partial<MediaSettings> {
  try {
    if (typeof window === 'undefined') return {};
    return JSON.parse(window.localStorage.getItem(MEDIA_OVERRIDE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeMediaOverride(patch: Partial<MediaSettings>) {
  try {
    if (typeof window === 'undefined') return;
    const merged = { ...readMediaOverride(), ...patch };
    window.localStorage.setItem(MEDIA_OVERRIDE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota restrictions
  }
}

function clearMediaOverrideKeys(keys: (keyof MediaSettings)[]) {
  try {
    if (typeof window === 'undefined') return;
    const existing = readMediaOverride();
    let changed = false;
    for (const k of keys) {
      if (k in existing) {
        delete existing[k];
        changed = true;
      }
    }
    if (!changed) return;
    if (Object.keys(existing).length === 0) {
      window.localStorage.removeItem(MEDIA_OVERRIDE_KEY);
    } else {
      window.localStorage.setItem(MEDIA_OVERRIDE_KEY, JSON.stringify(existing));
    }
  } catch {
    // Ignore storage errors
  }
}

type Listener = (cfg: ZebraGC420tConfig, meta: { syncedFromCloud: boolean; syncError: string | null }) => void;

class ZebraGC420tConfigStore {
  private current: ZebraGC420tConfig = sanitizeZebraGC420tConfig({
    ...readLocalCache(),
    ...readMediaOverride(),
  });
  private syncedFromCloud = false;
  private syncError: string | null = null;
  private listeners = new Set<Listener>();
  private unsubSnapshot: (() => void) | null = null;
  private initialized = false;

  getSnapshot(): ZebraGC420tConfig {
    return this.current;
  }

  getMeta(): { syncedFromCloud: boolean; syncError: string | null } {
    return { syncedFromCloud: this.syncedFromCloud, syncError: this.syncError };
  }

  private emit() {
    const meta = this.getMeta();
    this.listeners.forEach((fn) => fn(this.current, meta));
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
    if (this.unsubSnapshot) return;
    if (!auth.currentUser || isFirestoreQuotaCircuitOpen()) return;
    const ref = doc(db, ZEBRA_CONFIG_COLLECTION, ZEBRA_CONFIG_DOC_ID);
    this.unsubSnapshot = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const next = sanitizeZebraGC420tConfig({
            ...(snap.data() as Partial<ZebraGC420tConfig>),
            ...readMediaOverride(),
          });
          this.current = next;
          writeLocalCache(next);
        }
        this.syncedFromCloud = true;
        this.syncError = null;
        this.emit();
      },
      (err) => {
        const diag = classifyFirestoreFailure(err, { collection: ZEBRA_CONFIG_COLLECTION });
        const msg = err instanceof Error ? err.message : String(err);
        this.syncError = msg;
        if (diag?.category === 'quota_exceeded') {
          this.detachSnapshot();
          this.emit();
          return;
        }
        this.emit();
        try {
          handleFirestoreError(err, OperationType.GET, ZEBRA_CONFIG_PATH);
        } catch {
          // Logged structurally via handleFirestoreError; keep UI functional with cached settings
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
    listener(this.current, this.getMeta());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setLocalPreview(nextRaw: Partial<ZebraGC420tConfig>) {
    const overridePatch = extractMediaOverridePatch(nextRaw);
    if (Object.keys(overridePatch).length > 0) {
      writeMediaOverride(overridePatch);
    }
    const next = sanitizeZebraGC420tConfig({ ...this.current, ...nextRaw });
    this.current = next;
    writeLocalCache(next);
    this.emit();
  }

  saveDeviceMedia(media: Partial<MediaSettings>) {
    writeMediaOverride(media);
    this.setLocalPreview(media);
  }

  /**
   * Permanently saves exact barcode darkness (0–30) so it NEVER snaps back to an older cloud value (e.g. 18).
   * Always locks locally on this PC immediately, and also syncs to Firestore when called by an Admin.
   */
  async saveDarkness(
    darkness: number,
    currentUser?: EmployeeUser
  ): Promise<{ savedToCloud: boolean; darkness: number; config: ZebraGC420tConfig }> {
    const clamped = Math.round(clamp(Number(darkness), 0, 30, DEFAULT_ZEBRA_GC420T_CONFIG.darkness));
    const darknessPatch: Partial<ZebraGC420tConfig> = {
      darkness: clamped,
      darknessPresetVersion: 2,
      darknessLockedByUser: true,
    };
    writeMediaOverride(darknessPatch);
    this.setLocalPreview(darknessPatch);

    const canSyncCloud = !currentUser || isAdminRole(currentUser.role);
    if (!canSyncCloud) {
      return { savedToCloud: false, darkness: clamped, config: this.current };
    }
    try {
      const res = await this.saveToFirestore(darknessPatch, currentUser);
      return { savedToCloud: res.savedToCloud, darkness: res.config.darkness, config: res.config };
    } catch {
      return { savedToCloud: false, darkness: clamped, config: this.current };
    }
  }

  /**
   * Permanently saves barcode font size(s) (5–14, default 6) so the saved size stays fixed
   * across browser reloads, offline sessions, and cloud syncs.
   */
  async saveFontSettings(
    patch: Partial<
      Pick<
        ZebraGC420tConfig,
        | 'fontSizePx'
        | 'englishFontFamily'
        | 'englishFontSizePx'
        | 'arabicFontFamily'
        | 'arabicFontSizePx'
        | 'productNameFontWeight'
        | 'priceFontSizePx'
        | 'distributorFontSizePx'
      >
    >,
    currentUser?: EmployeeUser
  ): Promise<{ savedToCloud: boolean; fontSizePx: number; config: ZebraGC420tConfig }> {
    const lockedPatch: Partial<ZebraGC420tConfig> = {
      ...patch,
      fontPresetVersion: 4,
      fontSizeLockedByUser: true,
    };
    const nextCfg = sanitizeZebraGC420tConfig({
      ...this.current,
      ...lockedPatch,
    });
    const overrideData: Partial<MediaSettings> = {
      fontSizePx: nextCfg.fontSizePx,
      englishFontFamily: nextCfg.englishFontFamily,
      englishFontSizePx: nextCfg.englishFontSizePx,
      arabicFontFamily: nextCfg.arabicFontFamily,
      arabicFontSizePx: nextCfg.arabicFontSizePx,
      productNameFontWeight: nextCfg.productNameFontWeight,
      priceFontSizePx: nextCfg.priceFontSizePx,
      distributorFontSizePx: nextCfg.distributorFontSizePx,
      fontPresetVersion: 4,
      fontSizeLockedByUser: true,
    };
    writeMediaOverride(overrideData);
    this.setLocalPreview(overrideData);

    const canSyncCloud = !currentUser || isAdminRole(currentUser.role);
    if (!canSyncCloud) {
      return { savedToCloud: false, fontSizePx: nextCfg.fontSizePx, config: this.current };
    }
    try {
      const res = await this.saveToFirestore(overrideData, currentUser);
      return { savedToCloud: res.savedToCloud, fontSizePx: res.config.fontSizePx, config: res.config };
    } catch {
      return { savedToCloud: false, fontSizePx: nextCfg.fontSizePx, config: this.current };
    }
  }

  /**
   * Saves barcode sticker size, bar height, bar width scale, print scale, visibility toggles,
   * and margins. Always persists locally on this PC (so Branch PCs can resize barcodes smoothly),
   * and also syncs globally to Firestore when saved by an Admin.
   */
  async saveBarcodeLayoutSettings(
    patch: Partial<ZebraGC420tConfig>,
    currentUser?: EmployeeUser
  ): Promise<{ savedToCloud: boolean; config: ZebraGC420tConfig }> {
    const nextCfg = sanitizeZebraGC420tConfig({
      ...this.current,
      ...patch,
      fontPresetVersion: 4,
      fontSizeLockedByUser: true,
      darknessPresetVersion: 2,
      darknessLockedByUser: true,
    });
    const overrideData: Partial<MediaSettings> = {
      preset: nextCfg.preset,
      widthMm: nextCfg.widthMm,
      heightMm: nextCfg.heightMm,
      barcodeHeightPx: nextCfg.barcodeHeightPx,
      barcodeWidthScale: nextCfg.barcodeWidthScale,
      printScale: nextCfg.printScale,
      darkness: nextCfg.darkness,
      printDensity: nextCfg.printDensity,
      textAlignment: nextCfg.textAlignment,
      textOffsetYmm: nextCfg.textOffsetYmm,
      marginTopMm: nextCfg.marginTopMm,
      marginBottomMm: nextCfg.marginBottomMm,
      marginLeftMm: nextCfg.marginLeftMm,
      marginRightMm: nextCfg.marginRightMm,
      showSellingPrice: nextCfg.showSellingPrice,
      showPriceCode: nextCfg.showPriceCode,
      showItemCode: nextCfg.showItemCode,
      showSecondaryName: nextCfg.showSecondaryName,
      showDistributorName: nextCfg.showDistributorName,
      fontSizePx: nextCfg.fontSizePx,
      englishFontFamily: nextCfg.englishFontFamily,
      englishFontSizePx: nextCfg.englishFontSizePx,
      arabicFontFamily: nextCfg.arabicFontFamily,
      arabicFontSizePx: nextCfg.arabicFontSizePx,
      productNameFontWeight: nextCfg.productNameFontWeight,
      distributorFontSizePx: nextCfg.distributorFontSizePx,
      priceFontSizePx: nextCfg.priceFontSizePx,
      fontPresetVersion: 4,
      fontSizeLockedByUser: true,
      darknessPresetVersion: 2,
      darknessLockedByUser: true,
      gapMm: nextCfg.gapMm,
      labelTopDots: nextCfg.labelTopDots,
      labelShiftDots: nextCfg.labelShiftDots,
      printSpeed: nextCfg.printSpeed,
      connectionType: nextCfg.connectionType,
      bridgeUrl: nextCfg.bridgeUrl,
      ipAddress: nextCfg.ipAddress,
      port: nextCfg.port,
      silentPrint: nextCfg.silentPrint,
    };
    writeMediaOverride(overrideData);
    this.setLocalPreview(overrideData);

    const canSyncCloud = !currentUser || isAdminRole(currentUser.role);
    if (!canSyncCloud) {
      return { savedToCloud: false, config: this.current };
    }
    try {
      const res = await this.saveToFirestore(overrideData, currentUser);
      return { savedToCloud: res.savedToCloud, config: res.config };
    } catch {
      return { savedToCloud: false, config: this.current };
    }
  }

  async saveToFirestore(
    nextRaw: Partial<ZebraGC420tConfig>,
    currentUser?: EmployeeUser
  ): Promise<{ savedToCloud: boolean; config: ZebraGC420tConfig; warning?: string }> {
    if (currentUser && !isAdminRole(currentUser.role)) {
      throw new Error('Only Admin or Super Admin can modify global Zebra GC420t barcode settings.');
    }

    // Lock explicitly modified media/darkness/font keys locally first so stale onSnapshot events
    // arriving during or after an offline write NEVER revert the user's chosen value.
    const overridePatch = extractMediaOverridePatch(nextRaw);
    if (Object.keys(overridePatch).length > 0) {
      writeMediaOverride(overridePatch);
    }

    const sanitized = sanitizeZebraGC420tConfig({
      ...this.current,
      ...nextRaw,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.name || auth.currentUser?.email || 'Admin',
    });

    this.current = sanitized;
    writeLocalCache(sanitized);
    this.emit();

    let activeUser = auth.currentUser;
    if (!activeUser) {
      activeUser = await ensureCloudSession().catch(() => null);
    }

    if (!activeUser) {
      return {
        savedToCloud: false,
        config: sanitized,
        warning: 'Saved locally (offline). Will sync to Firestore once online.',
      };
    }

    try {
      const ref = doc(db, ZEBRA_CONFIG_COLLECTION, ZEBRA_CONFIG_DOC_ID);
      await setDoc(ref, sanitized, { merge: true });
      // Keep explicitly saved local overrides persisted so stale onSnapshot events
      // or reloads NEVER reset the user's saved settings back to older defaults.
      this.syncedFromCloud = true;
      this.syncError = null;
      this.emit();
      return { savedToCloud: true, config: sanitized };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, ZEBRA_CONFIG_PATH);
      } catch (wrapped) {
        const message = wrapped instanceof Error ? wrapped.message : String(err);
        this.syncError = message;
        this.emit();
        return {
          savedToCloud: false,
          config: sanitized,
          warning: 'Saved locally; Firestore cloud sync reported an error.',
        };
      }
      return { savedToCloud: false, config: sanitized };
    }
  }
}

export const zebraConfigStore = new ZebraGC420tConfigStore();

export function useZebraGC420tConfig() {
  const [config, setConfig] = useState<ZebraGC420tConfig>(() => zebraConfigStore.getSnapshot());
  const [meta, setMeta] = useState(() => zebraConfigStore.getMeta());

  useEffect(() => {
    return zebraConfigStore.subscribe((nextCfg, nextMeta) => {
      setConfig(nextCfg);
      setMeta(nextMeta);
    });
  }, []);

  const saveConfig = async (
    patch: Partial<ZebraGC420tConfig>,
    currentUser?: EmployeeUser
  ) => {
    return zebraConfigStore.saveToFirestore(patch, currentUser);
  };

  const saveDarkness = async (darkness: number, currentUser?: EmployeeUser) => {
    return zebraConfigStore.saveDarkness(darkness, currentUser);
  };

  const saveFontSettings = async (
    patch: Parameters<typeof zebraConfigStore.saveFontSettings>[0],
    currentUser?: EmployeeUser
  ) => {
    return zebraConfigStore.saveFontSettings(patch, currentUser);
  };

  const saveBarcodeLayoutSettings = async (
    patch: Partial<ZebraGC420tConfig>,
    currentUser?: EmployeeUser
  ) => {
    return zebraConfigStore.saveBarcodeLayoutSettings(patch, currentUser);
  };

  return {
    config,
    syncedFromCloud: meta.syncedFromCloud,
    syncError: meta.syncError,
    saveConfig,
    saveDarkness,
    saveFontSettings,
    saveBarcodeLayoutSettings,
    setLocalPreview: (patch: Partial<ZebraGC420tConfig>) => zebraConfigStore.setLocalPreview(patch),
  };
}
