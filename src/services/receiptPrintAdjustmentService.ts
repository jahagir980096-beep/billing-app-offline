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
import { EmployeeUser } from '../types/erp';
import {
  PRINT_FONT_STACKS,
  PrintFontName,
  sanitizePrintFontName,
  setPrintFontName,
} from './unifiedPrintStyleService';

export type ReceiptPrintFont = PrintFontName;

export const RECEIPT_PRINT_FONT_STACKS: Record<ReceiptPrintFont, string> = PRINT_FONT_STACKS;

export type ReceiptWidthFitMode = 'auto_safe' | 'compact_fit' | 'full_roll' | 'custom_mm';

export interface GlobalReceiptPrintAdjustment {
  /** Print scale percentage (65–115%, default 100%) */
  scalePercent: number;
  /** Width fit strategy preventing right-side clipping across roll widths */
  widthFitMode: ReceiptWidthFitMode;
  /** Used when widthFitMode === 'custom_mm' (42–80mm, default 63.5mm) */
  customWidthMm: number;
  /** Page & content margins in mm */
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  /** Fine horizontal shift in mm (-10 to +10; negative shifts left away from right edge) */
  offsetXmm: number;
  /** Fine vertical shift in mm (-10 to +10) */
  offsetYmm: number;
  /** Extra inner right-edge safety padding in mm (default 2mm) */
  rightSafetyPadMm: number;
  /** Global bill/receipt font (Verdana default, Tahoma, Arial) */
  fontFamily?: ReceiptPrintFont;
  updatedAt?: string;
  updatedBy?: string;
}

export const RECEIPT_PRINT_ADJ_COLLECTION = 'system_settings';
export const RECEIPT_PRINT_ADJ_DOC_ID = 'global_receipt_print_config';
export const RECEIPT_PRINT_ADJ_PATH = `${RECEIPT_PRINT_ADJ_COLLECTION}/${RECEIPT_PRINT_ADJ_DOC_ID}`;
const LOCAL_CACHE_KEY = 'my_shop_erp_global_receipt_print_adj_v1';

export const DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT: GlobalReceiptPrintAdjustment = {
  scalePercent: 100,
  widthFitMode: 'auto_safe',
  customWidthMm: 63.5,
  marginTopMm: 1.5,
  marginRightMm: 1.5,
  marginBottomMm: 1.5,
  marginLeftMm: 1.5,
  offsetXmm: -0.6,
  offsetYmm: 0,
  rightSafetyPadMm: 1.5,
  fontFamily: 'Verdana',
};

function clampNumber(val: unknown, min: number, max: number, fallback: number, decimals = 1): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

export function sanitizeGlobalReceiptPrintAdjustment(
  raw?: Partial<GlobalReceiptPrintAdjustment> | null
): GlobalReceiptPrintAdjustment {
  const src = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT;
  const widthFitMode: ReceiptWidthFitMode =
    src.widthFitMode === 'compact_fit' ||
    src.widthFitMode === 'full_roll' ||
    src.widthFitMode === 'custom_mm'
      ? src.widthFitMode
      : 'auto_safe';

  return {
    scalePercent: Math.round(clampNumber(src.scalePercent ?? d.scalePercent, 65, 115, d.scalePercent, 0)),
    widthFitMode,
    customWidthMm: clampNumber(src.customWidthMm ?? d.customWidthMm, 42, 80, d.customWidthMm, 1),
    marginTopMm: clampNumber(src.marginTopMm ?? d.marginTopMm, 0, 20, d.marginTopMm, 1),
    marginRightMm: clampNumber(src.marginRightMm ?? d.marginRightMm, 0, 20, d.marginRightMm, 1),
    marginBottomMm: clampNumber(src.marginBottomMm ?? d.marginBottomMm, 0, 20, d.marginBottomMm, 1),
    marginLeftMm: clampNumber(src.marginLeftMm ?? d.marginLeftMm, 0, 20, d.marginLeftMm, 1),
    offsetXmm: clampNumber(src.offsetXmm ?? d.offsetXmm, -12, 12, d.offsetXmm, 1),
    offsetYmm: clampNumber(src.offsetYmm ?? d.offsetYmm, -12, 12, d.offsetYmm, 1),
    rightSafetyPadMm: clampNumber(src.rightSafetyPadMm ?? d.rightSafetyPadMm, 0.5, 8, d.rightSafetyPadMm, 1),
    fontFamily: sanitizePrintFontName(src.fontFamily),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 50) : undefined,
    updatedBy: typeof src.updatedBy === 'string' ? src.updatedBy.slice(0, 100) : undefined,
  };
}

/**
 * Computes true safe printable width & CSS layout metrics for 57.5/58mm, 69.5mm, 76mm (Epson TM-U220),
 * and 80mm POS receipt rolls so right-aligned amounts, invoice numbers, and timestamps never clip.
 */
export interface ComputedReceiptPrintMetrics {
  rollWidthMm: number;
  /** Target rendered receipt width inside the roll's printable area */
  contentWidthMm: number;
  /** Unscaled CSS width when scale > 100% so magnified content still fits inside printable area */
  unscaledWidthMm: number;
  scaleFactor: number;
  /** Automatic typography scale factor matched to roll width (58mm ~0.76, 76mm ~0.90, 80mm 1.00) */
  autoFontScale: number;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  offsetXmm: number;
  offsetYmm: number;
  padLeftMm: number;
  padRightMm: number;
  /** Inline CSS transform (undefined at default 100% / 0,0 for sharpest 9-pin impact rendering) */
  transformCss?: string;
  /** @page rule content without wrapping `@page { ... }` */
  pageCss: string;
  /** Comprehensive containment & calibration CSS for hidden-iframe printing */
  printExtraCss: string;
  isCustomized: boolean;
}

export function getSafePrintableWidthForRoll(
  rollWidthMm: number,
  mode: ReceiptWidthFitMode,
  customWidthMm: number
): number {
  const safeRoll = Math.max(54, Math.min(82, Number(rollWidthMm) || 76));
  // True physical printable widths (with 3mm safety margin inside print head so right edge NEVER clips):
  // - 57.5/58mm roll (48mm head)   -> 45mm safe content
  // - 69.5mm roll    (57.5mm head) -> 54mm safe content
  // - 76mm TM-U220   (63.5mm head) -> 59.5mm safe content
  // - 80mm thermal   (72mm head)   -> 68mm safe content
  const hardwareSafe =
    safeRoll <= 59
      ? 45
      : safeRoll <= 71
      ? 54
      : safeRoll <= 77
      ? 59.5
      : 68;

  if (mode === 'custom_mm') {
    return Math.max(40, Math.min(safeRoll - 2, customWidthMm || hardwareSafe));
  }
  if (mode === 'compact_fit') {
    return Math.max(40, Math.round((hardwareSafe - 3) * 10) / 10);
  }
  if (mode === 'full_roll') {
    return Math.max(46, Math.round((safeRoll - 4) * 10) / 10);
  }
  // 'auto_safe' default
  return hardwareSafe;
}

export function computeReceiptPrintMetrics(
  rawRollWidthMm: number,
  rawAdj?: Partial<GlobalReceiptPrintAdjustment> | null,
  pageHeightCss: string = 'auto'
): ComputedReceiptPrintMetrics {
  const adj = sanitizeGlobalReceiptPrintAdjustment(rawAdj);
  const rollWidthMm = Math.max(54, Math.min(82, Number(rawRollWidthMm) || 76));

  const basePrintable = getSafePrintableWidthForRoll(rollWidthMm, adj.widthFitMode, adj.customWidthMm);
  // In 'auto_safe' mode, horizontal margins are handled cleanly inside the physical print head
  // (printer drivers already center the print head on the paper roll — adding extra @page left
  // margin + CSS margin-left:auto pushes the right edge past the print head and clips characters).
  const effPageMarginLeftMm = adj.widthFitMode === 'auto_safe' ? 0 : adj.marginLeftMm;
  const effPageMarginRightMm = adj.widthFitMode === 'auto_safe' ? 0 : adj.marginRightMm;
  const availableAfterMargins = Math.max(40, rollWidthMm - effPageMarginLeftMm - effPageMarginRightMm);
  const fitted =
    adj.widthFitMode === 'custom_mm' || adj.widthFitMode === 'auto_safe'
      ? basePrintable
      : basePrintable - adj.marginLeftMm - adj.marginRightMm;
  const contentWidthMm = Math.round(Math.max(40, Math.min(fitted, availableAfterMargins)) * 10) / 10;

  // Automatic typography scale matched to roll printable width so 58mm & 76mm auto-fit cleanly
  // without awkward wrapping, orphan colons, or column collisions.
  const autoFontScale =
    contentWidthMm <= 47
      ? 0.74
      : contentWidthMm <= 56
      ? 0.82
      : contentWidthMm <= 62
      ? 0.86
      : 0.96;

  const scaleFactor = adj.scalePercent / 100;
  // If scale > 1, shrink pre-scale width by 1/scale so final visual width remains <= contentWidthMm (zero right clip).
  // If scale <= 1, keep full contentWidthMm and scale down proportionally away from the right edge.
  const unscaledWidthMm =
    scaleFactor > 1
      ? Math.round((contentWidthMm / scaleFactor) * 10) / 10
      : contentWidthMm;

  const hasTransform =
    adj.scalePercent !== 100 || adj.offsetXmm !== 0 || adj.offsetYmm !== 0;

  const transformParts: string[] = [];
  if (adj.offsetXmm !== 0 || adj.offsetYmm !== 0) {
    transformParts.push(`translate(${adj.offsetXmm}mm, ${adj.offsetYmm}mm)`);
  }
  if (adj.scalePercent !== 100) {
    transformParts.push(`scale(${scaleFactor.toFixed(4)})`);
  }
  const transformCss = hasTransform ? transformParts.join(' ') : undefined;

  // Balanced horizontal safety padding (respects user rightSafetyPadMm without forcing hidden 1mm asymmetry)
  const padRightMm = Math.max(1.2, adj.rightSafetyPadMm);
  const padLeftMm = Math.max(1.2, Math.min(adj.rightSafetyPadMm, 1.5));

  const pageCss = `size: ${rollWidthMm}mm ${pageHeightCss}; margin: ${adj.marginTopMm}mm ${effPageMarginRightMm}mm ${adj.marginBottomMm}mm ${effPageMarginLeftMm}mm;`;

  const receiptRuleBlock = `
    html, body {
      width: 100% !important;
      max-width: ${rollWidthMm}mm !important;
      min-width: 0 !important;
      overflow: visible !important;
      box-sizing: border-box !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
    }
    *, *::before, *::after {
      box-sizing: border-box !important;
    }
    .print-receipt-58mm, .print-receipt-76mm, .print-receipt-80mm {
      width: ${unscaledWidthMm}mm !important;
      min-width: ${unscaledWidthMm}mm !important;
      max-width: ${unscaledWidthMm}mm !important;
      margin-top: 0 !important;
      margin-bottom: 0 !important;
      margin-left: 0 !important;
      margin-right: auto !important;
      padding-left: ${padLeftMm}mm !important;
      padding-right: ${padRightMm}mm !important;
      padding-bottom: 1.5mm !important;
      box-sizing: border-box !important;
      overflow: visible !important;
      box-shadow: none !important;
      border: none !important;
      border-radius: 0 !important;
      background: #ffffff !important;
      ${
        transformCss
          ? `transform: ${transformCss} !important; transform-origin: top left !important;`
          : 'transform: none !important; transform-origin: top left !important;'
      }
    }
    .print-receipt-58mm *, .print-receipt-76mm *, .print-receipt-80mm * {
      max-width: 100% !important;
      box-sizing: border-box !important;
      overflow-wrap: anywhere !important;
      word-break: break-word !important;
    }
    .print-receipt-58mm .flex, .print-receipt-76mm .flex, .print-receipt-80mm .flex {
      min-width: 0 !important;
    }
    .print-receipt-58mm .flex > *, .print-receipt-76mm .flex > *, .print-receipt-80mm .flex > * {
      min-width: 0 !important;
    }
  `;

  const fontStack = RECEIPT_PRINT_FONT_STACKS[adj.fontFamily || 'Verdana'];
  const fontRule = `
    .print-receipt-58mm, .print-receipt-76mm, .print-receipt-80mm,
    .print-receipt-58mm *:not([dir="rtl"]), .print-receipt-76mm *:not([dir="rtl"]), .print-receipt-80mm *:not([dir="rtl"]) {
      font-family: ${fontStack} !important;
    }
  `;
  const printExtraCss = receiptRuleBlock + fontRule;

  const d = DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT;
  const isCustomized =
    adj.scalePercent !== d.scalePercent ||
    adj.widthFitMode !== d.widthFitMode ||
    adj.marginTopMm !== d.marginTopMm ||
    adj.marginRightMm !== d.marginRightMm ||
    adj.marginBottomMm !== d.marginBottomMm ||
    adj.marginLeftMm !== d.marginLeftMm ||
    adj.offsetXmm !== d.offsetXmm ||
    adj.offsetYmm !== d.offsetYmm ||
    adj.rightSafetyPadMm !== d.rightSafetyPadMm ||
    (adj.fontFamily || 'Verdana') !== (d.fontFamily || 'Verdana');

  return {
    rollWidthMm,
    contentWidthMm,
    unscaledWidthMm,
    scaleFactor,
    autoFontScale,
    marginTopMm: adj.marginTopMm,
    marginRightMm: adj.marginRightMm,
    marginBottomMm: adj.marginBottomMm,
    marginLeftMm: adj.marginLeftMm,
    offsetXmm: adj.offsetXmm,
    offsetYmm: adj.offsetYmm,
    padLeftMm,
    padRightMm,
    transformCss,
    pageCss,
    printExtraCss,
    isCustomized,
  };
}

function readLocalCache(): GlobalReceiptPrintAdjustment {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT };
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT };
    return sanitizeGlobalReceiptPrintAdjustment(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT };
  }
}

function writeLocalCache(cfg: GlobalReceiptPrintAdjustment): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage quota restrictions
  }
}

type Listener = (
  cfg: GlobalReceiptPrintAdjustment,
  meta: { syncedFromCloud: boolean; syncError: string | null }
) => void;

class ReceiptPrintAdjustmentStore {
  private current: GlobalReceiptPrintAdjustment = readLocalCache();
  private syncedFromCloud = false;
  private syncError: string | null = null;
  private listeners = new Set<Listener>();
  private unsubSnapshot: (() => void) | null = null;
  private initialized = false;

  getSnapshot(): GlobalReceiptPrintAdjustment {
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
    if (this.unsubSnapshot || !auth.currentUser || isFirestoreQuotaCircuitOpen()) return;
    const ref = doc(db, RECEIPT_PRINT_ADJ_COLLECTION, RECEIPT_PRINT_ADJ_DOC_ID);
    this.unsubSnapshot = onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          const next = sanitizeGlobalReceiptPrintAdjustment(
            snap.data() as Partial<GlobalReceiptPrintAdjustment>
          );
          const localTs = this.current.updatedAt ? Date.parse(this.current.updatedAt) : 0;
          const cloudTs = next.updatedAt ? Date.parse(next.updatedAt) : 0;
          // Preserve a fresher local terminal calibration until synced; accept cloud when newer or equal
          if (!localTs || (cloudTs && cloudTs >= localTs)) {
            this.current = next;
            writeLocalCache(next);
            setPrintFontName(next.fontFamily || 'Verdana');
          }
        }
        this.syncedFromCloud = true;
        this.syncError = null;
        this.emit();
      },
      (err) => {
        const diag = classifyFirestoreFailure(err, { collection: RECEIPT_PRINT_ADJ_COLLECTION });
        this.syncError = err instanceof Error ? err.message : String(err);
        if (diag?.category === 'quota_exceeded') {
          this.detachSnapshot();
          this.emit();
          return;
        }
        this.emit();
        try {
          handleFirestoreError(err, OperationType.GET, RECEIPT_PRINT_ADJ_PATH);
        } catch {
          // Keep operating smoothly from cached calibration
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

  /**
   * Immediately persists receipt width, zoom/scale, and margin adjustments to localStorage
   * so re-prints and page reloads retain the exact Epson TM-U220 calibration on this terminal.
   */
  saveLocalAdjustment(
    patch: Partial<GlobalReceiptPrintAdjustment>,
    currentUser?: EmployeeUser | null
  ): GlobalReceiptPrintAdjustment {
    const sanitized = sanitizeGlobalReceiptPrintAdjustment({
      ...this.current,
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.name || this.current.updatedBy || 'Local Terminal',
    });
    this.current = sanitized;
    writeLocalCache(sanitized);
    setPrintFontName(sanitized.fontFamily || 'Verdana');
    this.emit();
    return sanitized;
  }

  /**
   * Saves the Admin's manual receipt adjustment once to Firestore (`system_settings/global_receipt_print_config`),
   * applying immediately across all existing branches and every future dynamically created branch.
   */
  async saveGlobalAdjustment(
    patch: Partial<GlobalReceiptPrintAdjustment>,
    currentUser?: EmployeeUser | null
  ): Promise<{ savedToCloud: boolean; config: GlobalReceiptPrintAdjustment; warning?: string }> {
    const sanitized = sanitizeGlobalReceiptPrintAdjustment({
      ...this.current,
      ...patch,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.name || auth.currentUser?.email || 'Admin',
    });

    this.current = sanitized;
    writeLocalCache(sanitized);
    setPrintFontName(sanitized.fontFamily || 'Verdana');
    this.emit();

    let activeUser = auth.currentUser;
    if (!activeUser) {
      activeUser = await ensureCloudSession().catch(() => null);
    }

    if (!activeUser) {
      return {
        savedToCloud: false,
        config: sanitized,
        warning: 'Saved locally (offline). Will sync to all branches when online.',
      };
    }

    try {
      const ref = doc(db, RECEIPT_PRINT_ADJ_COLLECTION, RECEIPT_PRINT_ADJ_DOC_ID);
      await setDoc(ref, sanitized, { merge: true });
      this.syncedFromCloud = true;
      this.syncError = null;
      this.emit();
      return { savedToCloud: true, config: sanitized };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, RECEIPT_PRINT_ADJ_PATH);
      } catch (wrapped) {
        this.syncError = wrapped instanceof Error ? wrapped.message : String(err);
        this.emit();
      }
      return {
        savedToCloud: false,
        config: sanitized,
        warning: 'Saved locally; Firestore cloud sync reported an error.',
      };
    }
  }

  async resetGlobalAdjustment(
    currentUser?: EmployeeUser | null
  ): Promise<{ savedToCloud: boolean; config: GlobalReceiptPrintAdjustment; warning?: string }> {
    return this.saveGlobalAdjustment({ ...DEFAULT_GLOBAL_RECEIPT_PRINT_ADJUSTMENT }, currentUser);
  }
}

export const receiptPrintAdjustmentStore = new ReceiptPrintAdjustmentStore();

export function useGlobalReceiptPrintAdjustment() {
  const [adjustment, setAdjustment] = useState<GlobalReceiptPrintAdjustment>(() =>
    receiptPrintAdjustmentStore.getSnapshot()
  );
  const [meta, setMeta] = useState(() => receiptPrintAdjustmentStore.getMeta());

  useEffect(() => {
    return receiptPrintAdjustmentStore.subscribe((nextCfg, nextMeta) => {
      setAdjustment(nextCfg);
      setMeta(nextMeta);
    });
  }, []);

  return {
    adjustment,
    syncedFromCloud: meta.syncedFromCloud,
    syncError: meta.syncError,
    saveLocalAdjustment: (
      patch: Partial<GlobalReceiptPrintAdjustment>,
      currentUser?: EmployeeUser | null
    ) => receiptPrintAdjustmentStore.saveLocalAdjustment(patch, currentUser),
    saveGlobalAdjustment: (
      patch: Partial<GlobalReceiptPrintAdjustment>,
      currentUser?: EmployeeUser | null
    ) => receiptPrintAdjustmentStore.saveGlobalAdjustment(patch, currentUser),
    resetGlobalAdjustment: (currentUser?: EmployeeUser | null) =>
      receiptPrintAdjustmentStore.resetGlobalAdjustment(currentUser),
  };
}
