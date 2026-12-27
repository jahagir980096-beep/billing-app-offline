import React, { useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Barcode,
  Printer,
  Search,
  Copy,
  Check,
  KeyRound,
  ArrowLeft,
  Edit3,
  X,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Wrench,
  Usb,
  Network,
  Wifi,
  RefreshCw,
  Download,
  RotateCcw,
  Save,
  Lock,
  Activity,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser, PrintingLanguage } from '../types/erp';
import {
  decodeCostCode,
  isAdminRole,
  DEFAULT_PRICE_CODE_MAPPING,
  normalizeDisplayedPriceCode,
  canEditSellingPrice,
  canEditBarcodePrintPrice,
  isReadOnlySupervisor,
} from '../services/security';
import { resolveTranslatedName } from '../services/autoTranslate';
import { useLanguage } from '../i18n/LanguageContext';
import {
  BARCODE_PRESETS,
  buildUnifiedStickerItem,
  resolveDynamicBarcodeBranchName,
  UnifiedBarcodeStickerCard,
  UnifiedStickerItem,
  printUnifiedBarcodeStickers,
  sanitizeNumericSellingPrice,
  formatStrictStickerPrice,
  toZebraRenderableItem,
  zebraConfigToStickerSettings,
} from './UnifiedBarcodeSticker';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import { EmployeeEditPasswordModal } from './EmployeeEditPasswordModal';
import {
  cleanDisplayColor,
  ensureNetworkTagInName,
  formatProductDisplayName,
  formatRamStorage,
  parseRamStorage,
} from '../utils/productSpecFormat';
import {
  DEFAULT_ZEBRA_GC420T_CONFIG,
  useZebraGC420tConfig,
  zebraConfigStore,
  ZebraConnectionType,
  ZebraCutterMode,
  ZebraGC420tConfig,
  ZebraMediaType,
  ZebraPrintMethod,
  ZebraTearDivisionMode,
} from '../services/zebraConfigService';
import {
  applyZebraPrintMethodToHardware,
  buildRedSignalFixZpl,
  buildTestBarcodeItem,
  buildZebraCalibrateZpl,
  buildZebraConfigZpl,
  buildZebraRestoreDefaultsZpl,
  copyZplToClipboard,
  downloadZplFile,
  mmToZebraDots,
  renderBatchToZplGfa,
  renderLabelToZplGfa,
  ZebraConnectionStatus,
  ZebraDiagnosticReport,
  zebraPrinterTransport,
} from '../services/zebraPrinterEngine';
import {
  BarcodePrinterProfile,
  mergeBarcodeProfileIntoZebraConfig,
  printerProfileStore,
  usePrinterProfiles,
} from '../services/printerProfileService';
import { DEFAULT_NETWORK_PRINTER_PORT } from '../services/networkPrintTransport';
import { PrinterProfileIndicatorBar } from './PrinterProfileWidgets';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { hasFormSnapshotChanged, useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';

interface BarcodeManagerViewProps {
  currentUser?: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

interface DeduplicatedCatalogItem {
  key: string;
  id: string;
  branchId: string;
  branchName: string;
  itemType: 'mobile' | 'watch' | 'service';
  typeLabel: string;
  itemCode: string;
  barcode: string;
  nameEn: string;
  nameSecondary: string;
  ram: string;
  storage: string;
  variantStr: string;
  qty: number;
  purchasePrice: number;
  sellingPrice: number;
  mrp?: number;
  priceCode: string;
  brand: string;
  model: string;
  color: string;
  warrantyPeriod: string;
  batchNumber?: string;
  batchBarcode?: string;
  isBatchRow?: boolean;
}

export const BarcodeManagerView: React.FC<BarcodeManagerViewProps> = ({ currentUser, onBack, onDirtyChange }) => {
  const { t, dir, isRtl } = useLanguage();
  const isAdmin = currentUser ? isAdminRole(currentUser.role) : true;
  const isReadOnly = currentUser ? isReadOnlySupervisor(currentUser.role) : false;
  const canEditBarcodeSettings =
    isAdmin ||
    (!isReadOnly &&
      Boolean(
        currentUser && erpStore.getEffectiveModuleAccess(currentUser, 'barcode_mgmt', 'edit')
      ));
  const { isCostRevealed, showCost } = useCostVisibility();
  const canViewCost = isCostRevealed;
  const canViewPricePoints = currentUser ? erpStore.canViewPricePoints(currentUser) : true;
  const canViewSelling = currentUser ? erpStore.canViewSellingPrice(currentUser) : true;
  const allowEditSelling = currentUser
    ? canEditSellingPrice(
        currentUser,
        erpStore.settings.allowManualSellingPrice !== false,
        erpStore.settings.fixedSellingPriceEnabled,
        'catalog'
      )
    : true;
  const allowEditBarcodePrice = currentUser ? canEditBarcodePrintPrice(currentUser) : true;

  // Live Firestore-synced global Zebra GC420t config (system_settings/zebra_gc420t_config)
  const { config: syncedConfig, syncedFromCloud, saveConfig } = useZebraGC420tConfig();
  const [draftConfig, setDraftConfig] = useState<ZebraGC420tConfig | null>(null);

  const [activeTab, setActiveTab] = useState<'labels' | 'setup'>('labels');
  const [search, setSearch] = useState('');
  const lockedUserBranch = isAdmin
    ? null
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser?.branchId);
  const liveSessionBranchId = lockedUserBranch
    ? lockedUserBranch
    : erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
    ? erpStore.openedBranchId
    : erpStore.activeBranchId === 'ALL'
    ? 'ALL'
    : erpStore.activeBranchId;
  const [branchFilter, setBranchFilter] = useState<string>(liveSessionBranchId);
  const [storeTick, setStoreTick] = useState(0);

  const prevSessionBranchRef = useRef<string>(liveSessionBranchId);

  useEffect(() => {
    if (prevSessionBranchRef.current !== liveSessionBranchId) {
      prevSessionBranchRef.current = liveSessionBranchId;
      setBranchFilter(liveSessionBranchId);
    }
  }, [liveSessionBranchId]);

  useEffect(() => {
    const unsub = erpStore.subscribe(() => {
      setStoreTick((v) => v + 1);
      const nextBranch = lockedUserBranch
        ? lockedUserBranch
        : erpStore.openedBranchId && erpStore.openedBranchId !== 'ALL'
        ? erpStore.openedBranchId
        : erpStore.activeBranchId === 'ALL'
        ? 'ALL'
        : erpStore.activeBranchId;
      if (prevSessionBranchRef.current !== nextBranch) {
        prevSessionBranchRef.current = nextBranch;
        setBranchFilter(nextBranch);
      }
    });
    return unsub;
  }, [lockedUserBranch]);

  const resolvedPrinterBranch = branchFilter === 'ALL' ? (erpStore.openedBranchId || erpStore.activeBranchId) : branchFilter;
  const { barcodeProfile, barcodeSource, recordLastUsedPrinter } = usePrinterProfiles(resolvedPrinterBranch);
  const mergedSyncedConfig = useMemo(
    () => mergeBarcodeProfileIntoZebraConfig(syncedConfig, barcodeProfile, barcodeSource),
    [syncedConfig, barcodeProfile, barcodeSource]
  );
  const activeConfig: ZebraGC420tConfig = draftConfig || mergedSyncedConfig;
  const activeStickerCfg = useMemo(() => zebraConfigToStickerSettings(activeConfig), [activeConfig]);
  const BARCODE_PRINT_LANG_KEY = 'my_shop_erp_barcode_print_lang_v1';
  const initialPrintLang: PrintingLanguage = (() => {
    try {
      const saved = window.localStorage.getItem(BARCODE_PRINT_LANG_KEY);
      if (saved === 'ar' || saved === 'ne' || saved === 'hi' || saved === 'none') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return erpStore.getSavedSecondaryPrintLang();
  })();
  const [printLang, setPrintLang] = useState<PrintingLanguage>(initialPrintLang);
  const [labelCopies, setLabelCopies] = useState<number>(1);
  const [setupPreviewZoom, setSetupPreviewZoom] = useState<1 | 1.3>(1.3);
  const [setupPreviewSource, setSetupPreviewSource] = useState<'selected' | 'sample'>('selected');
  const [selectedRowKeys, setSelectedRowKeys] = useState<Record<string, boolean>>({});
  const [rowPrintQty, setRowPrintQty] = useState<Record<string, number>>({});
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [cipherInput, setCipherInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [readOnlyDetailsTarget, setReadOnlyDetailsTarget] = useState<{
    itemId: string;
    module: 'mobile' | 'watch' | 'accessory';
  } | null>(null);

  // Zebra GC420t hardware connection, diagnostics & ZPL preview state
  const [connStatus, setConnStatus] = useState<ZebraConnectionStatus>(() =>
    zebraPrinterTransport.getStatus()
  );
  const [diagnosticReport, setDiagnosticReport] = useState<ZebraDiagnosticReport | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [lastGeneratedZpl, setLastGeneratedZpl] = useState<string>('');
  const [showZplInspector, setShowZplInspector] = useState(false);

  // Auto-detect local Zebra Browser Print (localhost:9101 / 127.0.0.1:9100) on mount
  // and ensure any duplicate/shared barcodes are auto-synced cleanly in the background.
  useEffect(() => {
    let mounted = true;
    void zebraPrinterTransport.detectBrowserPrint(false).then(() => {
      if (mounted) {
        setConnStatus(zebraPrinterTransport.getStatus());
      }
    });
    if (!isReadOnly) {
      void erpStore
        .runAllBranchBarcodeAutoFix({
          force: false,
          operator: currentUser?.name || 'System Auto-Sync',
          operatorRole: currentUser?.role || 'super_admin',
        })
        .catch(() => {
          erpStore.reconcileDuplicateBarcodes(
            currentUser?.name || 'System Auto-Sync',
            currentUser?.role || 'super_admin'
          );
        });
    }
    return () => {
      mounted = false;
    };
  }, [isReadOnly]);

  // Print queue rendered in offscreen container for hidden-iframe driver print
  const [iframePrintQueue, setIframePrintQueue] = useState<
    { key: string; sticker: UnifiedStickerItem }[]
  >([]);
  const printStackRef = useRef<HTMLDivElement>(null);

  const [editTarget, setEditTarget] = useState<{
    id: string;
    branchId: string;
    itemType: 'mobile' | 'watch' | 'service';
    nameEn: string;
    localName: string;
    itemCode: string;
    barcode: string;
    brand: string;
    model: string;
    ram: string;
    storage: string;
    sellingPrice: string;
    purchasePrice: string;
    mrp: string;
    warrantyPeriod: string;
  } | null>(null);
  const [pendingEditRow, setPendingEditRow] = useState<DeduplicatedCatalogItem | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isAutoFixingBarcodes, setIsAutoFixingBarcodes] = useState(false);

  const handleRunAllBranchBarcodeAutoFix = async () => {
    if (!isAdmin || isAutoFixingBarcodes) return;
    setIsAutoFixingBarcodes(true);
    setFeedback(null);
    try {
      const res = await erpStore.runAllBranchBarcodeAutoFix({
        force: true,
        operator: currentUser?.name || 'Admin',
        operatorRole: currentUser?.role || 'super_admin',
      });
      setFeedback({
        type: 'ok',
        text: `${t('Branch Barcodes Synced')}: ${res.branchesProcessed} ${t('branches')}, ${res.regeneratedCount} ${t('barcodes updated')}, ${res.consolidatedCount} ${t('duplicates consolidated')}, ${res.imeiFixedCount} ${t('IMEIs detached')}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || t('Failed to auto-fix branch barcodes.'),
      });
    } finally {
      setIsAutoFixingBarcodes(false);
    }
  };

  const priceMap = erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING;
  const currency = erpStore.settings.currency || 'QAR';
  const effectiveBranchScope = isAdmin ? branchFilter : erpStore.activeBranchId;

  const resolveSecondary = (title: string, stored?: string): string => {
    if (printLang === 'none') return '';
    return resolveTranslatedName(title, printLang, undefined, stored);
  };

  /**
   * Auto-fetch ALL purchased/saved items WITHOUT scattering or duplicates.
   * Items with the same product name/identity in the same branch are grouped cleanly into ONE row
   * with accurate aggregated in-stock Qty, preferring active in-stock metadata while preserving all records.
   */
  const allItems = useMemo<DeduplicatedCatalogItem[]>(() => {
    const map = new Map<string, DeduplicatedCatalogItem>();
    const rowHasInStock = new Map<string, boolean>();
    const cleanSpecVal = (v?: string | null): string => {
      const s = (v || '').trim();
      if (!s) return '';
      if (/^(smartphones?|mobiles?|phones?|watches?|accessories|spare\s*parts?|standard|none|n\/a|-)$/i.test(s)) {
        return '';
      }
      return s;
    };

    // 1. Mobile Phones (grouped cleanly by branch + canonical product name; never using IMEI as barcode)
    erpStore
      .filterByBranch(erpStore.mobilePhones, effectiveBranchScope)
      .filter((m) => !m.isDeleted)
      .forEach((m) => {
        const parsedSpec = parseRamStorage(cleanSpecVal(m.ram), cleanSpecVal(m.storage), cleanSpecVal(m.storageRam));
        const ram = parsedSpec.ram;
        const storage = parsedSpec.storage;
        const variantStr = formatRamStorage(ram, storage);
        const title = ensureNetworkTagInName((m.nameEn || `${m.brand} ${m.model}`).trim(), m.model);
        const safeMobileBarcode =
          m.barcode && !erpStore.isLikelyImei(m.barcode, m.imei1, m.imei2, true) ? m.barcode.trim() : '';
        const itemCode = (m.productCode || safeMobileBarcode || m.id.slice(-6).toUpperCase()).trim();
        const canonicalBarcode = (safeMobileBarcode || m.productCode || itemCode).trim();
        const isInStock = m.status === 'in_stock';
        const qtyUnit = isInStock ? 1 : 0;
        const sell = sanitizeNumericSellingPrice(m.sellingPrice, [canonicalBarcode, itemCode, m.imei1, m.imei2]);
        const mrpVal = sanitizeNumericSellingPrice(m.barcodePrintPrice ?? m.mrp, [canonicalBarcode, itemCode, m.imei1]);
        const canonBranch = erpStore.resolveCanonicalBranchId(m.branchId || 'br-main');
        const canonName = erpStore.normalizeProductNameIdentity(m.nameEn, m.brand, m.model) || canonicalBarcode.toLowerCase() || m.id;
        const primaryCodeKey = safeMobileBarcode
          ? `bc::${safeMobileBarcode.toLowerCase()}`
          : m.productCode?.trim()
          ? `code::${m.productCode.trim().toLowerCase()}`
          : `name::${canonName}`;
        const dedupeKey = `mobile::${canonBranch}::${primaryCodeKey}`;

        const existing = map.get(dedupeKey);
        if (existing) {
          existing.qty += qtyUnit;
          const prevWasInStock = Boolean(rowHasInStock.get(dedupeKey));
          // Prefer metadata (barcode, variant, price, code) from an active in-stock unit over older sold units
          if (isInStock && !prevWasInStock) {
            existing.id = m.id;
            if (safeMobileBarcode) existing.barcode = safeMobileBarcode;
            if (m.productCode?.trim()) existing.itemCode = m.productCode.trim();
            if (ram) existing.ram = ram;
            if (storage) existing.storage = storage;
            existing.variantStr = formatRamStorage(existing.ram, existing.storage);
            if (sell > 0) existing.sellingPrice = sell;
            if (mrpVal > 0) existing.mrp = mrpVal;
            if ((Number(m.purchasePrice) || 0) > 0) {
              existing.purchasePrice = Number(m.purchasePrice) || 0;
              existing.priceCode = normalizeDisplayedPriceCode(m.priceCode || m.costCode, existing.purchasePrice, priceMap);
            }
            if (m.warrantyPeriod?.trim()) existing.warrantyPeriod = m.warrantyPeriod.trim();
            rowHasInStock.set(dedupeKey, true);
          } else {
            if (existing.sellingPrice <= 0 && sell > 0) existing.sellingPrice = sell;
            if (existing.purchasePrice <= 0 && (Number(m.purchasePrice) || 0) > 0) {
              existing.purchasePrice = Number(m.purchasePrice) || 0;
              existing.priceCode = normalizeDisplayedPriceCode(m.priceCode || m.costCode, existing.purchasePrice, priceMap);
            }
            if (!existing.ram && ram) existing.ram = ram;
            if (!existing.storage && storage) existing.storage = storage;
            existing.variantStr = formatRamStorage(existing.ram, existing.storage);
          }
          return;
        }

        rowHasInStock.set(dedupeKey, isInStock);
        map.set(dedupeKey, {
          key: dedupeKey,
          id: m.id,
          branchId: canonBranch,
          branchName: resolveDynamicBarcodeBranchName(canonBranch),
          itemType: 'mobile',
          typeLabel: 'Mobile',
          itemCode,
          barcode: canonicalBarcode,
          nameEn: title,
          nameSecondary: resolveSecondary(title, m.localName || m.nameSecondary),
          ram,
          storage,
          variantStr,
          qty: qtyUnit,
          purchasePrice: Number(m.purchasePrice) || 0,
          sellingPrice: sell,
          mrp: mrpVal > 0 ? mrpVal : undefined,
          priceCode: normalizeDisplayedPriceCode(m.priceCode || m.costCode, m.purchasePrice, priceMap),
          brand: m.brand || '',
          model: m.model || '',
          color: erpStore.settings.mobileColorEnabled !== false ? cleanDisplayColor(m.color) : '',
          warrantyPeriod: m.warrantyPeriod || '1 Year',
        });
      });

    // 2. Watches (grouped cleanly by branch + canonical product name)
    erpStore
      .filterByBranch(erpStore.watches, effectiveBranchScope)
      .filter((w) => !w.isDeleted)
      .forEach((w) => {
        const title = (w.nameEn || `${w.brand} ${w.model}`).trim();
        const itemCode = (w.itemCode || w.barcode || w.id.slice(-6).toUpperCase()).trim();
        const canonicalBarcode = (w.barcode || itemCode).trim();
        const qty = Math.max(0, Number(w.stock) || 0);
        const sell = sanitizeNumericSellingPrice(w.sellingPrice, [canonicalBarcode, itemCode]);
        const mrpVal = sanitizeNumericSellingPrice(w.barcodePrintPrice ?? w.mrp, [canonicalBarcode, itemCode]);
        const canonBranch = erpStore.resolveCanonicalBranchId(w.branchId || 'br-main');
        const canonName = erpStore.normalizeProductNameIdentity(w.nameEn, w.brand, w.model) || canonicalBarcode.toLowerCase() || w.id;
        const watchBcKey = (w.barcode || '').trim().toLowerCase();
        const watchCodeKey = (w.itemCode || '').trim().toLowerCase();
        const dedupeKey = watchBcKey
          ? `watch::${canonBranch}::bc::${watchBcKey}`
          : watchCodeKey
          ? `watch::${canonBranch}::code::${watchCodeKey}`
          : `watch::${canonBranch}::name::${canonName}`;

        const existing = map.get(dedupeKey);
        if (existing) {
          existing.qty += qty;
          if (existing.sellingPrice <= 0 && sell > 0) existing.sellingPrice = sell;
          return;
        }

        map.set(dedupeKey, {
          key: dedupeKey,
          id: w.id,
          branchId: canonBranch,
          branchName: resolveDynamicBarcodeBranchName(canonBranch),
          itemType: 'watch',
          typeLabel: 'Watch',
          itemCode,
          barcode: canonicalBarcode,
          nameEn: title,
          nameSecondary: resolveSecondary(title, w.localName || w.nameSecondary),
          ram: cleanSpecVal(w.ram),
          storage: cleanSpecVal(w.storage),
          variantStr: formatRamStorage(cleanSpecVal(w.ram), cleanSpecVal(w.storage)),
          qty,
          purchasePrice: Number(w.purchasePrice) || 0,
          sellingPrice: sell,
          mrp: mrpVal > 0 ? mrpVal : undefined,
          priceCode: normalizeDisplayedPriceCode(w.priceCode || w.costCode, w.purchasePrice, priceMap),
          brand: w.brand || '',
          model: w.model || '',
          color: cleanDisplayColor(w.color),
          warrantyPeriod: w.warrantyPeriod || '1 Year',
        });
      });

    // 3. Accessories & Spare Parts (grouped cleanly by branch + canonical product name)
    erpStore
      .filterByBranch(erpStore.accessories, effectiveBranchScope)
      .filter((a) => !a.isDeleted)
      .forEach((a) => {
        const itemCode = (a.itemCode || a.sku || a.barcode || a.id.slice(-6).toUpperCase()).trim();
        const canonicalBarcode = (a.barcode || itemCode).trim();
        const qty = Math.max(0, Number(a.stock) || 0);
        const sell = sanitizeNumericSellingPrice(a.sellingPrice, [canonicalBarcode, itemCode]);
        const mrpVal = sanitizeNumericSellingPrice(a.barcodePrintPrice ?? a.mrp, [canonicalBarcode, itemCode]);
        const brId = erpStore.resolveCanonicalBranchId(erpStore.getDefaultBranchId(a.branchId));
        const canonName = erpStore.normalizeProductNameIdentity(a.nameEn, a.brand, '') || canonicalBarcode.toLowerCase() || a.id;
        const accMode = a.noStockServiceWork ? 'ns' : 'st';
        const accBcKey = (a.barcode || '').trim().toLowerCase();
        const accCodeKey = (a.itemCode || a.sku || '').trim().toLowerCase();
        const dedupeKey = accBcKey
          ? `service::${brId}::${accMode}::bc::${accBcKey}`
          : accCodeKey
          ? `service::${brId}::${accMode}::code::${accCodeKey}`
          : `service::${brId}::${accMode}::name::${canonName}`;

        const existing = map.get(dedupeKey);
        if (existing) {
          existing.qty += qty;
          if (existing.sellingPrice <= 0 && sell > 0) existing.sellingPrice = sell;
          return;
        }

        map.set(dedupeKey, {
          key: dedupeKey,
          id: a.id,
          branchId: brId,
          branchName: resolveDynamicBarcodeBranchName(brId),
          itemType: 'service',
          typeLabel: a.category === 'Normal Stock' ? 'Stock' : 'Part',
          itemCode,
          barcode: canonicalBarcode,
          nameEn: a.nameEn.trim(),
          nameSecondary: resolveSecondary(a.nameEn, a.localName || a.nameSecondary),
          ram: cleanSpecVal(a.ram),
          storage: cleanSpecVal(a.storage),
          variantStr: formatRamStorage(cleanSpecVal(a.ram), cleanSpecVal(a.storage)),
          qty,
          purchasePrice: Number(a.purchasePrice) || 0,
          sellingPrice: sell,
          mrp: mrpVal > 0 ? mrpVal : undefined,
          priceCode: normalizeDisplayedPriceCode(a.priceCode || a.costCode, a.purchasePrice, priceMap),
          brand: a.brand || '',
          model: a.nameEn || '',
          color: cleanDisplayColor(a.color),
          warrantyPeriod: a.warrantyPeriod || '3 Months',
        });
      });

    // 4. Multi-Batch Entries (attach single/matching batches cleanly to parent; only render extra row for distinct-barcode secondary batches)
    erpStore
      .filterByBranch(erpStore.stockBatches, effectiveBranchScope)
      .filter((b) => !b.isDeleted && b.remainingQty > 0)
      .forEach((b) => {
        const bNorm = b.itemType === 'accessory' ? 'service' : b.itemType;
        const canonBr = erpStore.resolveCanonicalBranchId(b.branchId || 'br-main');
        const batchCanonName = erpStore.normalizeProductNameIdentity(b.nameEn, b.brand, b.model);
        const batchBcNorm = (b.barcode || '').trim().toLowerCase();
        const parentRow =
          (batchBcNorm ? map.get(`${bNorm}::${canonBr}::bc::${batchBcNorm}`) : undefined) ||
          (batchBcNorm ? map.get(`${bNorm}::${canonBr}::st::bc::${batchBcNorm}`) : undefined) ||
          map.get(`${bNorm}::${canonBr}::name::${batchCanonName}`) ||
          map.get(`${bNorm}::${canonBr}::st::name::${batchCanonName}`) ||
          Array.from(map.values()).find(
            (r) =>
              r.id === b.itemId ||
              (r.branchId === canonBr &&
                r.itemType === bNorm &&
                Boolean(batchBcNorm) &&
                r.barcode.toLowerCase() === batchBcNorm)
          );
        const batchBc = (b.batchBarcode || b.barcode || '').trim();
        const batchPCode = normalizeDisplayedPriceCode(b.priceCode, b.purchasePrice, priceMap);
        const differsFromParent =
          !parentRow ||
          (Boolean(batchBc) && batchBc.toLowerCase() !== parentRow.barcode.toLowerCase()) ||
          Math.abs(b.purchasePrice - parentRow.purchasePrice) > 0.01 ||
          batchPCode !== parentRow.priceCode ||
          (b.warrantyPeriod && b.warrantyPeriod !== parentRow.warrantyPeriod);
        if (!differsFromParent || (parentRow && (!batchBc || batchBc.toLowerCase() === parentRow.barcode.toLowerCase()))) {
          if (parentRow && !parentRow.batchNumber) {
            parentRow.batchNumber = b.batchNumber;
            parentRow.batchBarcode = b.batchBarcode;
          }
          return;
        }
        const batchKey = `batch::${b.id}`;
        map.set(batchKey, {
          key: batchKey,
          id: b.itemId,
          branchId: canonBr,
          branchName: resolveDynamicBarcodeBranchName(canonBr),
          itemType: bNorm,
          typeLabel: bNorm === 'mobile' ? 'Mobile Batch' : bNorm === 'watch' ? 'Watch Batch' : 'Stock Batch',
          itemCode: b.productCode || parentRow?.itemCode || b.batchNumber,
          barcode: batchBc || parentRow?.barcode || b.productCode || b.batchNumber,
          nameEn: `${b.nameEn || parentRow?.nameEn || 'Item'} [${b.batchNumber}]`,
          nameSecondary: parentRow?.nameSecondary || resolveSecondary(b.nameEn),
          ram: parentRow?.ram || '',
          storage: parentRow?.storage || '',
          variantStr: parentRow?.variantStr || '',
          qty: b.remainingQty,
          purchasePrice: b.purchasePrice,
          sellingPrice: b.sellingPrice ?? parentRow?.sellingPrice ?? 0,
          mrp: parentRow?.mrp,
          priceCode: batchPCode,
          brand: parentRow?.brand || '',
          model: parentRow?.model || '',
          color: parentRow?.color || '',
          warrantyPeriod: b.warrantyPeriod || parentRow?.warrantyPeriod || '1 Year',
          batchNumber: b.batchNumber,
          batchBarcode: b.batchBarcode,
          isBatchRow: true,
        });
      });

    return Array.from(map.values()).sort(
      (a, b) =>
        a.branchName.localeCompare(b.branchName) ||
        a.nameEn.localeCompare(b.nameEn, undefined, { sensitivity: 'base' }) ||
        a.barcode.localeCompare(b.barcode)
    );
  }, [erpStore.mobilePhones, erpStore.watches, erpStore.accessories, erpStore.stockBatches, erpStore.branches, effectiveBranchScope, printLang, priceMap, storeTick]);

  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(allItems[0]?.key || null);
  const selectedItem = allItems.find((i) => i.key === selectedItemKey) || allItems[0] || null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.nameEn.toLowerCase().includes(q) ||
        item.nameSecondary.toLowerCase().includes(q) ||
        item.itemCode.toLowerCase().includes(q) ||
        item.barcode.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.branchName.toLowerCase().includes(q) ||
        item.variantStr.toLowerCase().includes(q)
    );
  }, [allItems, search]);

  const buildStickerForRow = (row: DeduplicatedCatalogItem): UnifiedStickerItem => {
    return buildUnifiedStickerItem(
      {
        id: row.id,
        branchId: row.branchId,
        branchName: row.branchName,
        nameEn: row.nameEn,
        localName: row.nameSecondary,
        ram: row.ram,
        storage: row.storage,
        priceCode: row.priceCode,
        purchasePrice: row.purchasePrice,
        sellingPrice: row.sellingPrice,
        barcodePrintPrice: row.mrp,
        mrp: row.mrp,
        barcode: row.batchBarcode || row.barcode,
        itemCode: row.itemCode,
        color: row.color,
        warrantyPeriod: row.warrantyPeriod,
        currency,
      },
      priceMap,
      currency
    );
  };

  const selectedStickerItem = useMemo(() => {
    if (!selectedItem) return null;
    return buildStickerForRow(selectedItem);
  }, [selectedItem, priceMap, currency, branchFilter, erpStore.activeBranchId, erpStore.openedBranchId, erpStore.branches.length]);

  const setupSampleStickerItem = useMemo(() => {
    const sample = buildTestBarcodeItem();
    return buildUnifiedStickerItem(
      {
        branchId: resolvedPrinterBranch,
        nameEn: sample.nameEn,
        localName: sample.arabicName,
        ram: sample.ram,
        storage: sample.storage,
        priceCode: sample.priceCode,
        sellingPrice: 3650,
        preferProvidedPrice: true,
        barcode: sample.barcode,
        itemCode: sample.itemCode,
        currency,
      },
      priceMap,
      currency
    );
  }, [resolvedPrinterBranch, priceMap, currency]);

  const setupPreviewStickerItem = useMemo(() => {
    if (setupPreviewSource === 'sample') return setupSampleStickerItem;
    return selectedStickerItem || setupSampleStickerItem;
  }, [setupPreviewSource, selectedStickerItem, setupSampleStickerItem]);

  const selectedBatchRows = useMemo(
    () => filtered.filter((row) => selectedRowKeys[row.key]),
    [filtered, selectedRowKeys]
  );

  const totalBatchLabels = useMemo(
    () =>
      selectedBatchRows.reduce(
        (sum, row) => sum + Math.max(1, rowPrintQty[row.key] ?? Math.max(1, row.qty)),
        0
      ),
    [selectedBatchRows, rowPrintQty]
  );

  const patchDraftConfig = (patch: Partial<ZebraGC420tConfig>) => {
    if (!canEditBarcodeSettings) return;
    zebraConfigStore.saveDeviceMedia(patch);
    setDraftConfig((prev) => ({ ...(prev || mergedSyncedConfig), ...patch }));
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(text);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  // Trigger hidden-iframe direct driver printing with exact 52x25mm page dimensions
  const triggerIframePrintQueue = (
    entries: { sticker: UnifiedStickerItem; copies: number }[],
    jobTitle: string
  ) => {
    const flat: { key: string; sticker: UnifiedStickerItem }[] = [];
    entries.forEach((entry, eIdx) => {
      const count = Math.max(1, Math.min(200, Math.round(entry.copies)));
      for (let i = 0; i < count; i++) {
        flat.push({ key: `${entry.sticker.barcode}-${eIdx}-${i}`, sticker: entry.sticker });
      }
    });
    if (flat.length === 0) return;
    setIframePrintQueue(flat);
    window.setTimeout(() => {
      printUnifiedBarcodeStickers(
        printStackRef.current,
        activeStickerCfg,
        jobTitle,
        barcodeProfile.printerName,
        {
          silent: Boolean(activeConfig.silentPrint),
          strictSilentPrinter: Boolean(activeConfig.silentPrint),
          onSilentPrintError: (err) => {
            setFeedback({
              type: 'err',
              text:
                err.error ||
                t('Configured barcode printer "{name}" was not found on this PC. Print cancelled.', {
                  name: barcodeProfile.printerName,
                }),
            });
          },
        }
      );
    }, 90);
  };

  // Unified Print Engine: uses direct Zebra ZPL (^GFA bitmap, 203 DPI) when hardware transport is connected,
  // or falls back seamlessly to hidden-iframe exact 52x25mm direct driver print.
  const executeLabelPrint = async (
    entries: { sticker: UnifiedStickerItem; copies: number }[],
    jobTitle: string,
    forceZplDownload = false
  ) => {
    if (entries.length === 0) return;
    setIsPrinting(true);
    setFeedback(null);
    if (!forceZplDownload) {
      recordLastUsedPrinter('barcode', {
        printerName: barcodeProfile.printerName,
        connectionMode: barcodeProfile.connectionMode,
      });
    }
    try {
      const zpl = await renderBatchToZplGfa(
        entries.map((e) => ({
          item: toZebraRenderableItem(e.sticker, canViewPricePoints),
          copies: e.copies,
        })),
        activeConfig
      );
      setLastGeneratedZpl(zpl);

      if (forceZplDownload) {
        await copyZplToClipboard(zpl);
        setFeedback({
          type: 'ok',
          text: t('Copied ZPL commands ({count} label job) to clipboard for Zebra GC420t.', {
            count: entries.reduce((s, e) => s + e.copies, 0),
          }),
        });
        return;
      }

      // Automatically send ONE single batched ZPL job via Zebra Browser Print (localhost) or WebUSB/WebSerial
      // to prevent Zebra GC420t red LED stalls; fall back to browser window.print() ONLY if unavailable.
      const res = await zebraPrinterTransport.sendRawZpl(zpl, activeConfig);
      setConnStatus(zebraPrinterTransport.getStatus());
      if (res.sent) {
        const transportLabel =
          res.transport === 'zebra_browser_print' ? 'Zebra Browser Print (localhost)' : res.transport;
        setFeedback({
          type: 'ok',
          text: t('Sent {count} label(s) in 1 batched ZPL job to Zebra GC420t via {transport} (no skipped labels).', {
            count: entries.reduce((s, e) => s + e.copies, 0),
            transport: transportLabel,
          }),
        });
        return;
      }

      if (activeConfig.connectionType === 'lan_tcp' || activeConfig.connectionType === 'wifi_tcp') {
        setFeedback({
          type: 'err',
          text:
            res.error ||
            t('Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.'),
        });
        return;
      }

      // Local USB / Driver fallback: print exact 52x25mm labels through Windows Zebra driver / Electron silent print
      triggerIframePrintQueue(entries, jobTitle);
      setFeedback({
        type: 'ok',
        text: t('Opened Zebra driver print for {count} label(s) ({printer}).', {
          count: entries.reduce((s, e) => s + e.copies, 0),
          printer: barcodeProfile.printerName || 'Zebra GC420t',
        }),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to print barcode labels.') });
    } finally {
      setIsPrinting(false);
    }
  };

  // Step A: Connect Printer
  const handleConnectPrinter = async (mode: ZebraConnectionType) => {
    setFeedback(null);
    if (isAdmin) {
      patchDraftConfig({ connectionType: mode });
    }
    if (mode === 'webusb') {
      const st = await zebraPrinterTransport.connectWebUsb();
      setConnStatus(st);
      setFeedback({
        type: st.connected ? 'ok' : 'warn',
        text: st.connected
          ? `${t('Connected')}: ${st.deviceName}`
          : st.lastError || t('WebUSB connection not completed.'),
      });
    } else if (mode === 'webserial') {
      const st = await zebraPrinterTransport.connectWebSerial();
      setConnStatus(st);
      setFeedback({
        type: st.connected ? 'ok' : 'warn',
        text: st.connected
          ? `${t('Connected')}: ${st.deviceName}`
          : st.lastError || t('Serial port connection not completed.'),
      });
    } else if (mode === 'lan_tcp' || mode === 'wifi_tcp') {
      const targetIp = (activeConfig.ipAddress || '').trim();
      const targetPort = activeConfig.port || DEFAULT_NETWORK_PRINTER_PORT;
      if (!targetIp) {
        setFeedback({
          type: 'warn',
          text: t('Enter the Zebra printer IP address (e.g. 192.168.1.100) and Port 9100, then click Test Connection.'),
        });
        return;
      }
      const st = await zebraPrinterTransport.testTcpConnection(targetIp, targetPort, mode);
      setConnStatus(st);
      setFeedback({
        type: st.connected ? 'ok' : 'err',
        text: st.connected
          ? `${t('Connected')}: ${st.deviceName}`
          : st.lastError || t('Unable to reach Zebra network printer. Check IP, Port 9100, or use USB / System Driver.'),
      });
    } else if (mode === 'network_bridge') {
      const st = await zebraPrinterTransport.testBridgeConnection(activeConfig.bridgeUrl);
      setConnStatus(st);
      setFeedback({
        type: st.connected ? 'ok' : 'warn',
        text: st.connected
          ? `${t('Connected')}: ${st.deviceName}`
          : st.lastError || t('Local Zebra ZPL bridge unreachable.'),
      });
    } else {
      await zebraPrinterTransport.disconnect();
      setConnStatus(zebraPrinterTransport.getStatus());
      setFeedback({
        type: 'ok',
        text: t('Switched to System / Direct Thermal Driver mode (52×25mm hidden-iframe printing).'),
      });
    }
  };

  // Step B: Run Live Status Check (~HQES)
  const handleRunStatusCheck = async () => {
    setIsCheckingStatus(true);
    setFeedback(null);
    try {
      const report = await zebraPrinterTransport.runStatusCheck(activeConfig);
      setDiagnosticReport(report);
      setConnStatus(zebraPrinterTransport.getStatus());
      setFeedback({
        type: report.redSignalDetected ? 'err' : report.connected ? 'ok' : 'warn',
        text: report.issues[0]?.title || t('Status check completed.'),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Status check failed.') });
    } finally {
      setIsCheckingStatus(false);
    }
  };

  // Step B: Calibrate Labels (~JC) & Automated Red Signal Fix
  const handleRunRedSignalFix = async (overrideMethod?: ZebraPrintMethod, overrideMedia?: ZebraMediaType) => {
    const targetCfg: ZebraGC420tConfig = {
      ...activeConfig,
      ...(overrideMethod ? { printMethod: overrideMethod } : {}),
      ...(overrideMedia ? { mediaType: overrideMedia } : {}),
    };
    if (isAdmin && (overrideMethod || overrideMedia)) {
      patchDraftConfig({
        ...(overrideMethod ? { printMethod: overrideMethod } : {}),
        ...(overrideMedia ? { mediaType: overrideMedia } : {}),
      });
    }

    const fixZpl = buildRedSignalFixZpl(targetCfg);
    setLastGeneratedZpl(fixZpl);

    const res = await zebraPrinterTransport.sendRawZpl(fixZpl, targetCfg);
    if (res.sent) {
      setFeedback({
        type: 'ok',
        text: t('Sent Red Signal Fix & Media Calibration (~JC + {method} + {media} + ^JUS) to Zebra GC420t.', {
          method: targetCfg.printMethod === 'DIRECT_THERMAL' ? '^MTD' : '^MTT',
          media: targetCfg.mediaType === 'GAP_NOTCH' ? '^MNY' : targetCfg.mediaType === 'BLACK_MARK' ? '^MNM' : '^MNN',
        }),
      });
      const recheck = await zebraPrinterTransport.runStatusCheck(targetCfg);
      setDiagnosticReport(recheck);
    } else {
      await copyZplToClipboard(fixZpl);
      setFeedback({
        type: 'warn',
        text: t('Printer is in OS Driver mode — copied Red Signal Fix & Calibration ZPL (~JC + ^MNY + ^PW416^LL200 + ^JUS) to clipboard. Paste into Zebra Setup Utilities ("Open Communication With Printer") to clear Red LED.'),
      });
    }
  };

  const handleCalibrateOnly = async () => {
    const calZpl = buildZebraCalibrateZpl(activeConfig);
    setLastGeneratedZpl(calZpl);
    const res = await zebraPrinterTransport.sendRawZpl(calZpl, activeConfig);
    if (res.sent) {
      setFeedback({
        type: 'ok',
        text: t('Calibration command (~JC + ^PW{pw}^LL{ll} + ^JUS) sent to Zebra GC420t.', {
          pw: mmToZebraDots(activeConfig.widthMm),
          ll: mmToZebraDots(activeConfig.heightMm),
        }),
      });
    } else {
      await copyZplToClipboard(calZpl);
      setFeedback({
        type: 'warn',
        text: t('Copied calibration command (~JC + ^MNY + ^PW416^LL200 + ^JUS) to clipboard for Zebra Setup Utilities.'),
      });
    }
  };

  // Live Direct Thermal (^MTD) / Thermal Transfer (^MTT) Switcher:
  // Saves immediately (Firestore + branch/device printerProfile for Admin, local PC override for non-admin)
  // AND sends ~JA + ^MTD/^MTT + ^JUS immediately to Zebra GC420t hardware.
  const handleSwitchPrintMethod = async (nextMethod: ZebraPrintMethod) => {
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      const nextCfg: ZebraGC420tConfig = { ...activeConfig, printMethod: nextMethod };
      if (draftConfig) {
        setDraftConfig(nextCfg);
      }

      let savedCfg = nextCfg;
      if (isAdmin) {
        const saveResult = await saveConfig({ printMethod: nextMethod }, currentUser);
        savedCfg = { ...saveResult.config, printMethod: nextMethod };
        await printerProfileStore.savePrinterProfile(
          'barcode',
          { printMethod: nextMethod },
          { branchId: resolvedPrinterBranch, scope: 'both', currentUser }
        );
        if (resolvedPrinterBranch && resolvedPrinterBranch !== 'ALL') {
          const targetBranch = erpStore.branches.find((b) => b.id === resolvedPrinterBranch);
          if (targetBranch && currentUser) {
            try {
              await erpStore.saveBranchPrinterConfig(
                targetBranch.id,
                {
                  printerConfig: targetBranch.printerConfig,
                  barcodePrinterConfig: {
                    ...(targetBranch.barcodePrinterConfig || {}),
                    printMethod: nextMethod,
                  },
                },
                currentUser.name,
                currentUser.role
              );
            } catch {
              // Non-fatal: global Zebra config & printerProfile already saved
            }
          }
        }
      } else {
        zebraConfigStore.saveDeviceMedia({ printMethod: nextMethod });
        savedCfg = zebraConfigStore.getSnapshot();
        await printerProfileStore.savePrinterProfile(
          'barcode',
          { printMethod: nextMethod },
          { branchId: resolvedPrinterBranch, scope: 'device', currentUser }
        );
      }

      const hwRes = await applyZebraPrintMethodToHardware(savedCfg);
      setLastGeneratedZpl(hwRes.zpl);
      setFeedback({
        type: 'ok',
        text: hwRes.sent
          ? t('Switched Zebra GC420t to {mode} and saved to printer NVRAM (^JUS).', {
              mode: hwRes.methodLabel,
            })
          : isAdmin
          ? t('Saved {mode} globally & synced across branches. Connect Zebra Browser Print or download .ZPL to lock in printer NVRAM.', {
              mode: hwRes.methodLabel,
            })
          : t('Saved {mode} on this PC.', { mode: hwRes.methodLabel }),
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || t('Failed to switch Zebra GC420t print mode.'),
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Step C: Save to Firestore (system_settings/zebra_gc420t_config) + Save to Printer NVRAM (^JUS)
  const handleSaveToFirestoreAndPrinter = async () => {
    if (!canEditBarcodeSettings) {
      setFeedback({ type: 'err', text: t('Only Admin can modify global Zebra GC420t settings.') });
      return;
    }
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      const saveResult = isAdmin
        ? await saveConfig(
            {
              ...activeConfig,
              fontPresetVersion: 4,
              fontSizeLockedByUser: true,
              darknessPresetVersion: 2,
              darknessLockedByUser: true,
            },
            currentUser
          )
        : await zebraConfigStore.saveBarcodeLayoutSettings(
            {
              ...activeConfig,
              fontPresetVersion: 4,
              fontSizeLockedByUser: true,
              darknessPresetVersion: 2,
              darknessLockedByUser: true,
            },
            currentUser
          );
      const mappedConnectionMode =
        saveResult.config.connectionType === 'network_bridge'
          ? 'local_bridge'
          : saveResult.config.connectionType === 'browser_direct'
          ? 'browser_driver'
          : saveResult.config.connectionType;
      await printerProfileStore.savePrinterProfile(
        'barcode',
        {
          connectionMode: mappedConnectionMode,
          bridgeUrl: saveResult.config.bridgeUrl,
          ipAddress: saveResult.config.ipAddress,
          port: saveResult.config.port,
          silentPrint: saveResult.config.silentPrint,
          printMethod: saveResult.config.printMethod,
          mediaType: saveResult.config.mediaType,
          tearDivisionMode: saveResult.config.tearDivisionMode,
          gapMarkHeight: saveResult.config.gapMarkHeight,
          cutterMode: saveResult.config.cutterMode,
        },
        { branchId: resolvedPrinterBranch, scope: isAdmin ? 'both' : 'device', currentUser }
      );
      if (isAdmin && resolvedPrinterBranch && resolvedPrinterBranch !== 'ALL' && currentUser) {
        const targetBranch = erpStore.branches.find((b) => b.id === resolvedPrinterBranch);
        if (targetBranch) {
          try {
            await erpStore.saveBranchPrinterConfig(
              targetBranch.id,
              {
                printerConfig: targetBranch.printerConfig,
                barcodePrinterConfig: {
                  ...(targetBranch.barcodePrinterConfig || {}),
                  printMethod: saveResult.config.printMethod,
                  mediaType: saveResult.config.mediaType,
                  tearDivisionMode: saveResult.config.tearDivisionMode,
                  gapMarkHeight: saveResult.config.gapMarkHeight,
                  cutterMode: saveResult.config.cutterMode,
                  ipAddress: saveResult.config.ipAddress,
                  port: saveResult.config.port,
                  silentPrint: saveResult.config.silentPrint,
                },
              },
              currentUser.name,
              currentUser.role
            );
          } catch {
            // Non-fatal: global Zebra config & printerProfile already saved
          }
        }
      }
      setDraftConfig(null);

      const hwRes = await applyZebraPrintMethodToHardware(saveResult.config);
      setLastGeneratedZpl(hwRes.zpl);

      setFeedback({
        type: isAdmin ? (saveResult.savedToCloud ? 'ok' : 'warn') : 'ok',
        text: isAdmin
          ? saveResult.savedToCloud
            ? hwRes.sent
              ? t('Saved to Firestore ({mode}, all branches synced) & written to Zebra GC420t NVRAM (^JUS).', {
                  mode: hwRes.methodLabel,
                })
              : t('Saved to Firestore ({mode}, all branches synced live via onSnapshot). Connect Zebra Browser Print or download .ZPL to write ^JUS to printer.', {
                  mode: hwRes.methodLabel,
                })
            : ('warning' in saveResult && typeof saveResult.warning === 'string' ? saveResult.warning : undefined) || t('Saved locally.')
          : hwRes.sent
          ? t('Saved permanently on this PC ({mode}) & written to Zebra GC420t NVRAM (^JUS).', {
              mode: hwRes.methodLabel,
            })
          : t('Saved permanently on this PC ({mode}). Connect Zebra Browser Print to write ^JUS to printer.', {
              mode: hwRes.methodLabel,
            }),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to save Zebra GC420t settings.') });
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Step C: Test Print (Sample 52x25mm Unified Label)
  const handleTestPrint = async () => {
    const sample = buildTestBarcodeItem();
    const sticker = buildUnifiedStickerItem(
      {
        branchId: resolvedPrinterBranch,
        nameEn: sample.nameEn,
        localName: sample.arabicName,
        ram: sample.ram,
        storage: sample.storage,
        priceCode: sample.priceCode,
        sellingPrice: 3650,
        preferProvidedPrice: true,
        barcode: sample.barcode,
        itemCode: sample.itemCode,
        currency,
      },
      priceMap,
      currency
    );
    await executeLabelPrint([{ sticker, copies: 1 }], 'Zebra-GC420t-Test-52x25');
  };

  // Step C: Test Barcode Verification Label
  const handleTestBarcode = async () => {
    const verifySticker = buildUnifiedStickerItem(
      {
        branchId: resolvedPrinterBranch,
        nameEn: 'ZEBRA GC420t TEST BARCODE',
        localName: 'اختبار باركود زيبرا',
        ram: '203DPI',
        storage: `${activeConfig.widthMm}x${activeConfig.heightMm}mm`,
        priceCode: 'TEST',
        sellingPrice: 100,
        preferProvidedPrice: true,
        barcode: 'GC420T522501',
        itemCode: 'GC420T',
        currency,
      },
      priceMap,
      currency
    );
    await executeLabelPrint([{ sticker: verifySticker, copies: 1 }], 'Zebra-GC420t-Test-Barcode');
  };

  // Step C: Restore Printer Defaults (^JUF) & Reset 52x25mm Config (Admin Only)
  const handleRestoreDefaults = async () => {
    if (!isAdmin) {
      setFeedback({ type: 'err', text: t('Only Admin can restore global defaults.') });
      return;
    }
    setIsSavingConfig(true);
    try {
      const defaults = { ...DEFAULT_ZEBRA_GC420T_CONFIG };
      await saveConfig(defaults, currentUser);
      setDraftConfig(null);
      const restoreZpl = buildZebraRestoreDefaultsZpl(defaults);
      setLastGeneratedZpl(restoreZpl);
      const res = await zebraPrinterTransport.sendRawZpl(restoreZpl, defaults);
      if (!res.sent) {
        await copyZplToClipboard(restoreZpl);
      }
      setFeedback({
        type: 'ok',
        text: res.sent
          ? t('Restored factory defaults (^JUF), recalibrated (~JC), saved 52×25mm config to Firestore & printer (^JUS).')
          : t('Reset 52×25mm config in Firestore & copied ^JUF restore ZPL command to clipboard for Zebra Setup Utilities.'),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to restore defaults.') });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const editInitialSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const barcodeTableScrollRef = useRef<HTMLDivElement>(null);

  const visibleBarcodeRows = useMemo(() => filtered.slice(0, 100), [filtered]);
  const {
    captureItemPosition: captureBarcodeRowPosition,
    handleContainerScroll: handleBarcodeTableScroll,
    handleListKeyDown: handleBarcodeTableKeyDown,
  } = useListFocusScrollRestore<DeduplicatedCatalogItem>({
    viewKey: buildBranchViewKey(erpStore.activeBranchId || 'ALL', 'barcode_manager_catalog'),
    items: visibleBarcodeRows,
    getItemKey: (row) => row.key,
    containerRef: barcodeTableScrollRef,
    controlledSelectedKey: selectedItemKey || null,
    onSelectedKeyChange: (key) => {
      if (key) setSelectedItemKey(key);
    },
    isOverlayOpen: Boolean(editTarget || readOnlyDetailsTarget || pendingEditRow),
    onActivateItem: (row) => {
      setReadOnlyDetailsTarget({
        itemId: row.id,
        module: row.itemType === 'watch' ? 'watch' : row.itemType === 'mobile' ? 'mobile' : 'accessory',
      });
    },
  });

  const isEditTargetDirty = useMemo(() => {
    if (!editTarget || !editInitialSnapshotRef.current) return false;
    return hasFormSnapshotChanged(
      editTarget as unknown as Record<string, unknown>,
      editInitialSnapshotRef.current
    );
  }, [editTarget]);

  const { requestClose: requestCloseBarcodeEdit } = useDirtyCloseGuard({
    isOpen: Boolean(editTarget),
    isDirty: isEditTargetDirty,
    onClose: () => {
      editInitialSnapshotRef.current = null;
      setEditTarget(null);
    },
  });

  useEffect(() => {
    onDirtyChange?.(isEditTargetDirty);
    return () => onDirtyChange?.(false);
  }, [isEditTargetDirty, onDirtyChange]);

  // Actually open Product editor modal (called only after employee password verification)
  const proceedOpenProductEditor = (row: DeduplicatedCatalogItem) => {
    setFeedback(null);
    if (isReadOnly) {
      setFeedback({ type: 'err', text: t('Supervisor is Read-Only and cannot modify barcode product data.') });
      return;
    }
    captureBarcodeRowPosition(row.key);
    const snapshot = {
      id: row.id,
      branchId: row.branchId,
      itemType: row.itemType,
      nameEn: row.nameEn,
      localName: row.nameSecondary || '',
      itemCode: row.itemCode,
      barcode: row.barcode,
      brand: row.brand,
      model: row.model,
      ram: row.ram || '',
      storage: row.storage || '',
      sellingPrice: String(row.sellingPrice || 0),
      purchasePrice: String(row.purchasePrice || 0),
      mrp: row.mrp !== undefined ? String(row.mrp) : '',
      warrantyPeriod: row.warrantyPeriod || '1 Year',
    };
    editInitialSnapshotRef.current = { ...snapshot };
    setEditTarget(snapshot);
  };

  // Product editor request — requires logged-in employee password verification first
  const openProductEditor = (row: DeduplicatedCatalogItem) => {
    setFeedback(null);
    if (isReadOnly) {
      setFeedback({ type: 'err', text: t('Supervisor is Read-Only and cannot modify barcode product data.') });
      return;
    }
    if (currentUser) {
      setPendingEditRow(row);
      return;
    }
    proceedOpenProductEditor(row);
  };

  // F2 keyboard shortcut to open product editor for currently selected row
  // (Never fires behind ProductStockDetailsModal or Password Modal)
  useEffect(() => {
    const handleF2Edit = (e: KeyboardEvent) => {
      if (e.key !== 'F2' || isReadOnly || editTarget || readOnlyDetailsTarget || pendingEditRow) return;
      if (!selectedItem) return;
      e.preventDefault();
      openProductEditor(selectedItem);
    };
    window.addEventListener('keydown', handleF2Edit);
    return () => window.removeEventListener('keydown', handleF2Edit);
  }, [isReadOnly, editTarget, readOnlyDetailsTarget, pendingEditRow, selectedItem]);

  const handleSaveBarcodeEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setFeedback(null);
    if (!editTarget.nameEn.trim() || !editTarget.itemCode.trim() || !editTarget.barcode.trim()) {
      setFeedback({ type: 'err', text: t('Product Name, Item Code, and Barcode are required.') });
      return;
    }
    const excludeIds: string[] = [editTarget.id];
    if (editTarget.itemType === 'mobile') {
      const currentMob = erpStore.mobilePhones.find((m) => m.id === editTarget.id);
      if (currentMob) {
        const curBc = (currentMob.barcode || '').trim().toLowerCase();
        const curNameKey = erpStore.normalizeProductNameIdentity(
          currentMob.nameEn || `${currentMob.brand} ${currentMob.model}`,
          currentMob.brand,
          currentMob.model
        );
        for (const m of erpStore.mobilePhones) {
          if (m.id === currentMob.id || m.isDeleted) continue;
          if (!erpStore.isSameBranch(m.branchId, currentMob.branchId)) continue;
          const sameBc = Boolean(curBc && (m.barcode || '').trim().toLowerCase() === curBc);
          const mNameKey = erpStore.normalizeProductNameIdentity(
            m.nameEn || `${m.brand} ${m.model}`,
            m.brand,
            m.model
          );
          if (sameBc || (curNameKey && mNameKey === curNameKey)) {
            excludeIds.push(m.id);
          }
        }
      }
    }
    if (!erpStore.isItemCodeUnique(editTarget.itemCode, excludeIds, editTarget.branchId)) {
      setFeedback({
        type: 'err',
        text: t('Duplicate Item Code "{code}" is already used by another product. Item Codes must be unique.', {
          code: editTarget.itemCode,
        }),
      });
      return;
    }
    const sameProductIdentity = erpStore.normalizeProductNameIdentity(
      editTarget.nameEn,
      editTarget.brand,
      editTarget.model
    );
    const sameModule: 'mobile' | 'watch' | 'accessory' =
      editTarget.itemType === 'mobile'
        ? 'mobile'
        : editTarget.itemType === 'watch'
        ? 'watch'
        : 'accessory';
    const bcConflict = erpStore.findBranchBarcodeConflict(
      editTarget.barcode,
      excludeIds,
      editTarget.branchId,
      {
        allowSameMobileIdentity: editTarget.itemType === 'mobile' ? editTarget.nameEn : undefined,
        allowSameMobileVariantKey: editTarget.itemType === 'mobile' ? sameProductIdentity : undefined,
        allowSameProductIdentity: sameProductIdentity || editTarget.nameEn,
        allowSameModule: sameModule,
      }
    );
    if (bcConflict) {
      setFeedback({
        type: 'err',
        text: t('Duplicate Barcode "{code}" is already assigned to "{name}" in this branch.', {
          code: editTarget.barcode,
          name: bcConflict.name,
        }),
      });
      return;
    }

    setIsSavingEdit(true);
    try {
      const nextSell = sanitizeNumericSellingPrice(editTarget.sellingPrice, [
        editTarget.barcode,
        editTarget.itemCode,
      ]);
      const nextCost =
        canViewCost && !isReadOnly ? Math.max(0, Number(editTarget.purchasePrice) || 0) : undefined;
      const nextBarcodePrice =
        editTarget.mrp.trim() === ''
          ? undefined
          : sanitizeNumericSellingPrice(editTarget.mrp, [editTarget.barcode, editTarget.itemCode]);

      await erpStore.updateProductFromBarcode(
        {
          id: editTarget.id,
          itemType: editTarget.itemType,
          nameEn: editTarget.nameEn.trim(),
          localName: editTarget.localName.trim() || undefined,
          itemCode: editTarget.itemCode.trim(),
          barcode: editTarget.barcode.trim(),
          brand: editTarget.brand.trim() || 'Generic',
          model: editTarget.model.trim() || editTarget.nameEn.trim(),
          ram: editTarget.ram.trim(),
          storage: editTarget.storage.trim(),
          sellingPrice: nextSell,
          purchasePrice: nextCost,
          barcodePrintPrice: nextBarcodePrice,
          mrp: nextBarcodePrice,
          warrantyPeriod: editTarget.warrantyPeriod.trim() || '1 Year',
        },
        currentUser?.name || 'Admin',
        currentUser?.role || 'branch_admin'
      );

      setEditTarget(null);
      setFeedback({
        type: 'ok',
        text: t('Product "{name}" ({code}) updated & synced.', {
          name: editTarget.nameEn.trim(),
          code: editTarget.itemCode.trim(),
        }),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to update product.') });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const toggleSelectAllVisible = (checked: boolean) => {
    const next: Record<string, boolean> = {};
    if (checked) {
      filtered.slice(0, 100).forEach((row) => {
        next[row.key] = true;
      });
    }
    setSelectedRowKeys(next);
  };

  const handleBatchPrintSelected = async (downloadZplOnly = false) => {
    if (selectedBatchRows.length === 0) return;
    const entries = selectedBatchRows.map((row) => ({
      sticker: buildStickerForRow(row),
      copies: Math.max(1, rowPrintQty[row.key] ?? Math.max(1, row.qty)),
    }));
    await executeLabelPrint(entries, `Zebra-GC420t-Batch-${entries.length}items`, downloadZplOnly);
  };

  // F7 keyboard shortcut: immediately trigger Barcode Print (batch if selected, else active item)
  const f7BarcodePrintRef = useRef<() => void>(() => {});
  f7BarcodePrintRef.current = () => {
    if (editTarget || isPrinting) return;
    if (selectedBatchRows.length > 0) {
      void handleBatchPrintSelected(false);
    } else if (selectedStickerItem) {
      void executeLabelPrint(
        [{ sticker: selectedStickerItem, copies: labelCopies }],
        `Barcode-${selectedStickerItem.barcode}`
      );
    }
  };
  useEffect(() => {
    const onF7Print = (e: KeyboardEvent) => {
      if (e.key !== 'F7') return;
      if (editTarget || isPrinting) return;
      e.preventDefault();
      e.stopPropagation();
      f7BarcodePrintRef.current();
    };
    window.addEventListener('keydown', onF7Print, true);
    return () => window.removeEventListener('keydown', onF7Print, true);
  }, [editTarget, isPrinting]);

  const widthDots = mmToZebraDots(activeConfig.widthMm);
  const heightDots = mmToZebraDots(activeConfig.heightMm);

  return (
    <div className="h-full min-h-0 flex flex-col gap-1.5 overflow-hidden" dir={dir}>
      {/* COMPACT TOP BAR */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 no-print">
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold border border-slate-300 dark:border-slate-700 transition whitespace-nowrap shrink-0"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
              <Barcode className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />
              <span className="truncate">{t('Zebra GC420t Barcode & Label Manager')}</span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums ltr-keep text-slate-700 dark:text-slate-300 font-medium">
              {activeConfig.widthMm}×{activeConfig.heightMm}mm ({widthDots}×{heightDots} dots · 203 DPI)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeConfig.printMethod === 'DIRECT_THERMAL'
                ? t('Direct Thermal (^MTD)')
                : t('Thermal Transfer (^MTT)')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeConfig.mediaType === 'GAP_NOTCH'
                ? t('Gap / Notch (^MNY)')
                : activeConfig.mediaType === 'BLACK_MARK'
                ? t('Black Mark (^MNM)')
                : t('Continuous (^MNN)')}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {syncedFromCloud ? t('Firestore Live Sync Active') : t('Local Cache Ready')}
            </span>
            {effectiveBranchScope !== 'ALL' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums ltr-keep text-pink-700 dark:text-pink-300 font-semibold">
                  {t('Branch Series')}: {erpStore.getBranchBarcodeSeriesLabel(effectiveBranchScope)}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* Segmented Workspace Tabs */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('labels')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap flex items-center gap-1 ${
                activeTab === 'labels'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {t('Labels & Batch Print')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap flex items-center gap-1 ${
                activeTab === 'setup'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              {t('Zebra GC420t Setup & Red LED Fix')}
            </button>
          </div>

          {isAdmin && (
            <button
              type="button"
              disabled={isAutoFixingBarcodes}
              onClick={handleRunAllBranchBarcodeAutoFix}
              title={t('Scan all branches, generate unique branch-prefixed barcodes, and consolidate duplicates without losing stock')}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 font-semibold text-[11px] rounded-lg transition whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-pink-600 dark:text-pink-400 ${isAutoFixingBarcodes ? 'animate-spin' : ''}`} />
              {isAutoFixingBarcodes ? t('Syncing Barcodes...') : t('Auto-Fix Branch Barcodes')}
            </button>
          )}

          {selectedBatchRows.length > 0 ? (
            <button
              type="button"
              disabled={isPrinting}
              onClick={() => handleBatchPrintSelected(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-semibold text-[11px] rounded-lg transition whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('Batch Print')} ({totalBatchLabels})
            </button>
          ) : selectedStickerItem ? (
            <button
              type="button"
              disabled={isPrinting}
              onClick={() =>
                executeLabelPrint(
                  [{ sticker: selectedStickerItem, copies: labelCopies }],
                  `Barcode-${selectedStickerItem.barcode}`
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-semibold text-[11px] rounded-lg transition whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('Print {count} Label(s)', { count: labelCopies })}
            </button>
          ) : null}
        </div>
      </div>

      {/* COMPACT UNIFIED PRINTER PROFILE + ZEBRA PRINT MODE BAR */}
      <div className="shrink-0 flex flex-wrap items-start gap-1.5 no-print">
        <div className="flex-1 min-w-[280px]">
          <PrinterProfileIndicatorBar
            kind="barcode"
            branchId={resolvedPrinterBranch}
            currentUser={currentUser}
            activePaperLabel={`${activeConfig.widthMm}×${activeConfig.heightMm}mm`}
            compact
            onProfileApplied={(prof) => {
              const bp = prof as BarcodePrinterProfile;
              if (canEditBarcodeSettings) {
                patchDraftConfig({
                  connectionType:
                    bp.connectionMode === 'local_bridge'
                      ? 'network_bridge'
                      : bp.connectionMode === 'browser_driver'
                      ? 'browser_direct'
                      : bp.connectionMode,
                  bridgeUrl: bp.bridgeUrl,
                  ipAddress: bp.ipAddress,
                  port: bp.port,
                  silentPrint: bp.silentPrint,
                  ...(bp.printMethod ? { printMethod: bp.printMethod } : {}),
                });
              }
            }}
          />
        </div>

        {/* Live Quick Switch Bar for Zebra Print Method (Direct Thermal ^MTD vs Thermal Transfer ^MTT) */}
        <div className="min-w-0 max-w-full flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {t('Zebra Print Mode')}:
            </span>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden">
              <button
                type="button"
                disabled={isSavingConfig}
                onClick={() => void handleSwitchPrintMethod('DIRECT_THERMAL')}
                className={`px-2 py-0.5 text-[10.5px] font-bold transition disabled:opacity-60 whitespace-nowrap ${
                  activeConfig.printMethod === 'DIRECT_THERMAL'
                    ? 'bg-pink-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Direct Thermal')} (^MTD · {t('No Ribbon')})
              </button>
              <button
                type="button"
                disabled={isSavingConfig}
                onClick={() => void handleSwitchPrintMethod('THERMAL_TRANSFER')}
                className={`px-2 py-0.5 text-[10.5px] font-bold transition disabled:opacity-60 whitespace-nowrap ${
                  activeConfig.printMethod === 'THERMAL_TRANSFER'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t('Thermal Transfer')} (^MTT · {t('With Ribbon')})
              </button>
            </div>
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 ltr-keep whitespace-nowrap">
              {activeConfig.printMethod === 'THERMAL_TRANSFER' ? '^MTT Active' : '^MTD Active'}
            </span>
          </div>
          {lastGeneratedZpl && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  await copyZplToClipboard(lastGeneratedZpl);
                  setFeedback({ type: 'ok', text: t('Copied Zebra ZPL commands to clipboard.') });
                }}
                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[10px] flex items-center gap-1 transition whitespace-nowrap"
              >
                <Copy className="w-3 h-3" /> {t('Copy ZPL')}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadZplFile(
                    lastGeneratedZpl,
                    activeConfig.printMethod === 'THERMAL_TRANSFER'
                      ? 'zebra-gc420t-thermal-transfer-mtt.zpl'
                      : 'zebra-gc420t-direct-thermal-mtd.zpl'
                  )
                }
                className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[10px] flex items-center gap-1 transition whitespace-nowrap"
              >
                <Download className="w-3 h-3" /> {t('Download .ZPL')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* FEEDBACK BANNER */}
      {feedback && (
        <div
          className={`shrink-0 no-print px-3 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
              : feedback.type === 'warn'
              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: MASTER CATALOG & UNIFIED 52x25MM LABEL PRINTING (Fits 100% in Single Screen Viewport) */}
      {activeTab === 'labels' && (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 overflow-y-auto lg:overflow-hidden no-print">
          {/* Deduplicated Master Catalog Table */}
          <div className="shrink-0 lg:shrink lg:flex-1 min-w-0 lg:min-h-0 flex flex-col gap-1.5 lg:overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    e.preventDefault();
                    const q = search.trim();
                    const res = erpStore.resolveBarcodeScan(q, effectiveBranchScope, 'all', { includeZeroStock: true });
                    if (res) {
                      const hit =
                        allItems.find((it) => res.matchedBatch && it.batchBarcode === res.matchedBatch.batchBarcode) ||
                        allItems.find((it) => it.barcode.toLowerCase() === q.toLowerCase() || it.itemCode.toLowerCase() === q.toLowerCase()) ||
                        allItems.find((it) => it.id === res.product.id);
                      if (hit) {
                        setSelectedItemKey(hit.key);
                        setFeedback({
                          type: 'ok',
                          text: `${hit.nameEn} · ${hit.barcode}${hit.priceCode ? ` · Code: ${hit.priceCode}` : ''}`,
                        });
                      }
                    }
                  }
                }}
                placeholder={t('Scan Barcode or Search English Name, Arabic Name, Product Code, RAM/Storage, Branch...')}
                className="bg-transparent flex-1 min-w-[160px] text-base md:text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
              />
              {isAdmin && (
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">{t('All Branches')}</option>
                  {erpStore.branches
                    .filter((b) => b.isActive !== false)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              )}
              <select
                value={printLang}
                onChange={(e) => {
                  const nextLang = e.target.value as PrintingLanguage;
                  setPrintLang(nextLang);
                  try {
                    window.localStorage.setItem(BARCODE_PRINT_LANG_KEY, nextLang);
                  } catch {
                    // ignore storage errors
                  }
                }}
                className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                title={t('Local Secondary Name Language')}
              >
                <option value="ar">{t('English + Arabic')}</option>
                <option value="ne">{t('English + Nepali')}</option>
                <option value="hi">{t('English + Hindi')}</option>
                <option value="none">{t('English Only')}</option>
              </select>
            </div>

            {/* Batch Queue Summary Strip */}
            {selectedBatchRows.length > 0 && (
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-pink-50 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800 text-[11px]">
                <span className="font-semibold text-pink-900 dark:text-pink-200 tabular-nums">
                  {t('Selected for Batch Print')}: {selectedBatchRows.length} {t('item(s)')} · {totalBatchLabels} {t('total label(s)')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedRowKeys({})}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-[10.5px]"
                  >
                    {t('Clear Selection')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPrintSelected(true)}
                    className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-pink-300 dark:border-pink-700 text-pink-700 dark:text-pink-300 font-semibold text-[10.5px] flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" /> {t('Copy ZPL')}
                  </button>
                  <button
                    type="button"
                    disabled={isPrinting}
                    onClick={() => handleBatchPrintSelected(false)}
                    className="px-2.5 py-0.5 rounded bg-pink-600 hover:bg-pink-500 text-white font-semibold text-[10.5px] flex items-center gap-1"
                  >
                    <Printer className="w-3 h-3" /> {t('Print Batch')} ({totalBatchLabels})
                  </button>
                </div>
              </div>
            )}

            <div
              ref={barcodeTableScrollRef}
              onScroll={handleBarcodeTableScroll}
              onKeyDown={handleBarcodeTableKeyDown}
              className="h-[260px] lg:h-auto lg:flex-1 lg:min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-auto"
            >
              <table className={`w-full border-collapse ${isRtl ? 'text-right' : 'text-left'} text-[10.5px]`}>
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300 uppercase">
                  <tr>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-center w-7">
                      <input
                        type="checkbox"
                        checked={
                          filtered.length > 0 &&
                          filtered.slice(0, 100).every((r) => Boolean(selectedRowKeys[r.key]))
                        }
                        onChange={(e) => toggleSelectAllVisible(e.target.checked)}
                        className="accent-pink-600"
                        title={t('Select all for batch print')}
                      />
                    </th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 whitespace-nowrap">{t('Branch')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 whitespace-nowrap">{t('Product Code')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 whitespace-nowrap">{t('Barcode')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80">{t('English & Secondary Name')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 whitespace-nowrap">{t('RAM / Storage')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-center whitespace-nowrap">{t('Stock Qty')}</th>
                    {canViewPricePoints && <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-center whitespace-nowrap">{t('Price Code')}</th>}
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-end whitespace-nowrap">{t('Purchase Price')}</th>
                    {canViewSelling && <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-end whitespace-nowrap">{t('Selling Price')}</th>}
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 text-center whitespace-nowrap">{t('Print Qty')}</th>
                    <th className="px-1.5 py-1 border border-slate-200 dark:border-slate-700/80 border-l-slate-300 dark:border-l-slate-600 text-center whitespace-nowrap sticky right-0 z-20 bg-slate-100 dark:bg-slate-950 shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)]">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBarcodeRows.map((item) => {
                    const isSelected = selectedItem?.key === item.key;
                    const isChecked = Boolean(selectedRowKeys[item.key]);
                    const printQty = rowPrintQty[item.key] ?? Math.max(1, item.qty);
                    return (
                      <tr
                        key={item.key}
                        tabIndex={isSelected ? 0 : -1}
                        data-erp-nav-row="true"
                        data-erp-row-key={item.key}
                        onFocus={() => setSelectedItemKey(item.key)}
                        onClick={() => captureBarcodeRowPosition(item.key)}
                        onDoubleClick={() => {
                          captureBarcodeRowPosition(item.key);
                          setReadOnlyDetailsTarget({
                            itemId: item.id,
                            module: item.itemType === 'watch' ? 'watch' : item.itemType === 'mobile' ? 'mobile' : 'accessory',
                          });
                        }}
                        title={t('Double-click row for Read-Only Stock & Purchase Details')}
                        className={`cursor-pointer transition hover:bg-pink-50/70 dark:hover:bg-pink-950/30 focus:bg-pink-100/70 dark:focus:bg-pink-900/40 focus:outline-none ${
                          isSelected ? 'bg-pink-50/70 dark:bg-pink-950/30 ring-1 ring-inset ring-pink-500/40' : ''
                        }`}
                      >
                        <td
                          className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) =>
                              setSelectedRowKeys((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="accent-pink-600"
                          />
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap max-w-[92px] truncate text-slate-600 dark:text-slate-300" title={item.branchName}>
                          {item.branchName}
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 font-mono text-pink-700 dark:text-pink-400 whitespace-nowrap max-w-[110px] truncate ltr-keep" title={item.itemCode}>
                          {item.itemCode}
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap">
                          <div className="flex items-center gap-1 font-mono text-slate-800 dark:text-slate-200 ltr-keep">
                            <span>{item.barcode}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyToClipboard(item.barcode);
                              }}
                              className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
                              title={t('Copy Barcode')}
                            >
                              {copiedCode === item.barcode ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 min-w-[145px] max-w-[235px]">
                          <div className="flex items-center gap-1 flex-wrap leading-tight">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {formatProductDisplayName(item.nameEn, item.ram, item.storage, undefined, ' / ', item.model)}
                            </span>
                            {item.nameSecondary && (
                              <span
                                className="text-[10px] text-slate-500 dark:text-slate-400"
                                dir={/[\u0600-\u06FF]/.test(item.nameSecondary) ? 'rtl' : 'ltr'}
                              >
                                · {item.nameSecondary}
                              </span>
                            )}
                          </div>
                          <div className="text-[9.5px] text-slate-400 leading-tight truncate">
                            {t(item.typeLabel)}
                            {item.color ? ` · ${item.color}` : ''}
                            {item.warrantyPeriod ? ` · ${item.warrantyPeriod}` : ''}
                            {item.batchNumber ? ` · ${item.batchNumber}` : ''}
                          </div>
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 whitespace-nowrap font-mono text-slate-700 dark:text-slate-300 ltr-keep">
                          {item.variantStr || '—'}
                        </td>
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 text-center font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                          {item.qty}
                        </td>
                        {canViewPricePoints && (
                          <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 text-center font-mono font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap ltr-keep">
                            {item.priceCode || '—'}
                          </td>
                        )}
                        <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums text-amber-800 dark:text-amber-300 whitespace-nowrap ltr-keep">
                          {canViewCost ? item.purchasePrice.toFixed(2) : MASKED_COST_TEXT}
                        </td>
                        {canViewSelling && (
                          <td className="px-1.5 py-1 border border-slate-200 dark:border-slate-800 text-end font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                            {item.sellingPrice > 0
                              ? formatStrictStickerPrice(item.sellingPrice, currency)
                              : '—'}
                          </td>
                        )}
                        <td
                          className="px-1 py-1 border border-slate-200 dark:border-slate-800 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={printQty}
                            onChange={(e) =>
                              setRowPrintQty((prev) => ({
                                ...prev,
                                [item.key]: Math.max(1, Math.min(200, Number(e.target.value) || 1)),
                              }))
                            }
                            className="w-11 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 text-center font-mono tabular-nums text-[10.5px] text-slate-900 dark:text-white ltr-keep"
                          />
                        </td>
                        <td
                          className={`px-1.5 py-1 border border-slate-200 dark:border-slate-800 border-l-slate-300 dark:border-l-slate-700 text-center sticky right-0 z-[5] shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.18)] ${
                            isSelected ? 'bg-pink-50 dark:bg-slate-900' : 'bg-white dark:bg-slate-900'
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => openProductEditor(item)}
                                title={t('Edit Product Details')}
                                className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-pink-700 dark:text-pink-300"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isPrinting}
                              onClick={() => {
                                setSelectedItemKey(item.key);
                                const sticker = buildStickerForRow(item);
                                void executeLabelPrint(
                                  [{ sticker, copies: printQty }],
                                  `Barcode-${sticker.barcode}`
                                );
                              }}
                              title={t('Print / Reprint Label')}
                              className="p-1 rounded bg-pink-50 dark:bg-pink-950/60 hover:bg-pink-100 border border-pink-300 dark:border-pink-800 text-pink-700 dark:text-pink-300"
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={12} className="p-6 text-center text-slate-500">
                        {t('No matching barcode products found.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="shrink-0 flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 px-1">
              <span className="tabular-nums">
                {t('Showing')} {Math.min(100, filtered.length)} / {filtered.length} {t('unique items (duplicates merged)')}
              </span>
              <span>{t('Exact Barcode-to-Number match active')}</span>
            </div>
          </div>

          {/* RIGHT SIDEBAR: LIVE 52x25MM PREVIEW, QUICK PRINT & ADMIN DECODER */}
          <div className="w-full lg:w-[276px] xl:w-[298px] shrink-0 min-h-0 flex flex-col gap-1.5 lg:overflow-y-auto">
            <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <h3 className="text-[11.5px] font-bold text-slate-900 dark:text-white">
                  {t('Live 52×25mm Unified Preview')}
                </h3>
                <span className="text-[10.5px] font-mono tabular-nums text-pink-700 dark:text-pink-400 ltr-keep">
                  {activeConfig.widthMm}×{activeConfig.heightMm}mm
                </span>
              </div>

              {selectedStickerItem ? (
                <div
                  onDoubleClick={() => {
                    if (selectedItem) {
                      setReadOnlyDetailsTarget({
                        itemId: selectedItem.id,
                        module:
                          selectedItem.itemType === 'watch'
                            ? 'watch'
                            : selectedItem.itemType === 'mobile'
                            ? 'mobile'
                            : 'accessory',
                      });
                    }
                  }}
                  title={t('Double-click for Read-Only Stock & Purchase Details')}
                  className="flex justify-center py-2 px-1.5 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto cursor-pointer"
                  dir="ltr"
                >
                  <UnifiedBarcodeStickerCard
                    item={selectedStickerItem}
                    cfg={activeStickerCfg}
                    canViewPricePoints={canViewPricePoints}
                  />
                </div>
              ) : (
                <div className="text-xs text-slate-500 text-center py-4">
                  {t('Select an item to preview label')}
                </div>
              )}

              {/* Exact Typography Spec Readout */}
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                <div className="flex justify-between">
                  <span>{t('Product Name')}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">Bold (700)</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('Barcode # & Price Code')}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">Semi-Bold (600)</span>
                </div>
                <div className="flex justify-between">
                  <span>{t('Storage / GB & Price')}</span>
                  <span className="font-normal text-slate-800 dark:text-slate-200">Regular (400)</span>
                </div>
              </div>

              {/* Global Selling Price Toggle (Admin Editable / Read-Only for Staff) */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditBarcodeSettings || isSavingConfig}
                    checked={activeConfig.showSellingPrice}
                    onChange={async (e) => {
                      if (!canEditBarcodeSettings) return;
                      const nextVal = e.target.checked;
                      if (isAdmin) {
                        await saveConfig({ ...activeConfig, showSellingPrice: nextVal }, currentUser);
                      } else {
                        await zebraConfigStore.saveBarcodeLayoutSettings(
                          { ...activeConfig, showSellingPrice: nextVal },
                          currentUser
                        );
                      }
                      setDraftConfig(null);
                    }}
                    className="accent-pink-600"
                  />
                  <span>{t('Show Selling Price Globally')}</span>
                </label>
                {!canEditBarcodeSettings && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </div>

              {/* Copies & Print Actions */}
              <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-600 dark:text-slate-300">
                    {t('Copies to Print')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={labelCopies}
                    onChange={(e) => setLabelCopies(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-16 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-0.5 text-center font-mono tabular-nums font-semibold text-slate-900 dark:text-white ltr-keep"
                  />
                </div>

                {selectedStickerItem && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isPrinting}
                      onClick={() =>
                        executeLabelPrint(
                          [{ sticker: selectedStickerItem, copies: 1 }],
                          `Reprint-${selectedStickerItem.barcode}`
                        )
                      }
                      className="py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold"
                    >
                      {t('Reprint 1')}
                    </button>
                    <button
                      type="button"
                      disabled={isPrinting}
                      onClick={() =>
                        executeLabelPrint(
                          [{ sticker: selectedStickerItem, copies: labelCopies }],
                          `Barcode-${selectedStickerItem.barcode}`
                        )
                      }
                      className="py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-white font-semibold"
                    >
                      {t('Print ({count})', { count: labelCopies })}
                    </button>
                  </div>
                )}

                {selectedStickerItem && (
                  <button
                    type="button"
                    disabled={isPrinting}
                    onClick={() =>
                      executeLabelPrint(
                        [{ sticker: selectedStickerItem, copies: labelCopies }],
                        `Zebra-GC420t-${selectedStickerItem.barcode}`,
                        true
                      )
                    }
                    className="w-full py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-pink-500 text-slate-700 dark:text-slate-300 font-medium flex items-center justify-center gap-1.5"
                  >
                    <Copy className="w-3 h-3" />
                    {t('Copy ZPL (^GFA Bitmap)')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('setup')}
                  className="w-full py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-semibold flex items-center justify-center gap-1.5"
                >
                  <Wrench className="w-3 h-3" />
                  {t('Printer Check & Red LED Fix')}
                </button>
              </div>
            </div>

            {isAdmin && canViewCost && (
              <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px] shrink-0">
                <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                  {t('Admin Price Code Decoder')}
                </h4>
                <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 ltr-keep leading-tight">
                  {Object.entries(priceMap)
                    .map(([d, l]) => `${d}=${l}`)
                    .join(' ')}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={cipherInput}
                  onChange={(e) => setCipherInput(e.target.value.toUpperCase())}
                  placeholder={t('Enter price code (e.g. ABCF)')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono uppercase"
                />
                {cipherInput && (
                  <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-400">{t('Decoded Purchase Cost')}:</span>
                    <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 ltr-keep">
                      QAR {decodeCostCode(cipherInput, priceMap).toLocaleString()}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FULL DEVICE CHECK -> SETTINGS SELECTION -> RED SIGNAL FIX -> SAVE & PRINT + LIVE PREVIEW */}
      {activeTab === 'setup' && (
        <div
          data-testid="barcode-setup-split-layout"
          className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2.5 overflow-y-auto lg:overflow-hidden no-print"
        >
          <div className="flex-1 min-w-0 lg:min-h-0 lg:overflow-y-auto space-y-3 pr-0.5">
            {!isAdmin && (
              <div className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                <span>
                  {canEditBarcodeSettings
                    ? t('Device settings mode: You have Barcode permission, so changes you save stay locked permanently on this PC (and Zebra printer NVRAM if connected). Global Firestore defaults remain Admin-only.')
                    : t('Read-only settings view: Only Admin can modify global Zebra GC420t settings. You can still check printer status (~HQES), run calibration (~JC), and test/print labels.')}
                </span>
              </div>
            )}

            {/* STEP A: DEVICE & SETTINGS SELECTION */}
            <section className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-pink-600" />
                  {t('Step A: Zebra GC420t Device & Settings Selection (203 DPI / 8 dpmm Monochrome)')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('Connect printer and lock Print Method (^MTD/^MTT), Media Type (^MNY/^MNM/^MNN), 52×25mm dimensions, and print quality.')}
                </p>
              </div>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 ltr-keep">
                {connStatus.deviceName}
              </span>
            </div>

            {/* Connection Row */}
            <div className="space-y-2">
              <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                {t('1. Connect Zebra GC420t Printer')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('webusb')}
                  className={`px-3 py-2 rounded-lg border font-semibold flex items-center gap-1.5 transition ${
                    connStatus.connected && connStatus.transport === 'webusb'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-500'
                  }`}
                >
                  <Usb className="w-3.5 h-3.5" /> {t('Connect USB (WebUSB)')}
                </button>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('webserial')}
                  className={`px-3 py-2 rounded-lg border font-semibold transition ${
                    connStatus.connected && connStatus.transport === 'webserial'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-500'
                  }`}
                >
                  {t('Connect Serial (COM)')}
                </button>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('lan_tcp')}
                  className={`px-3 py-2 rounded-lg border font-semibold flex items-center gap-1.5 transition ${
                    activeConfig.connectionType === 'lan_tcp'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-500'
                  }`}
                >
                  <Network className="w-3.5 h-3.5" /> {t('LAN Network (TCP 9100)')}
                </button>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('wifi_tcp')}
                  className={`px-3 py-2 rounded-lg border font-semibold flex items-center gap-1.5 transition ${
                    activeConfig.connectionType === 'wifi_tcp'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-500'
                  }`}
                >
                  <Wifi className="w-3.5 h-3.5" /> {t('Wi-Fi Network (TCP 9100)')}
                </button>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('network_bridge')}
                  className={`px-3 py-2 rounded-lg border font-semibold transition ${
                    connStatus.connected && connStatus.transport === 'network_bridge'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-500'
                  }`}
                >
                  {t('Test Local ZPL Bridge')}
                </button>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('browser_direct')}
                  className={`px-3 py-2 rounded-lg border font-semibold transition ${
                    activeConfig.connectionType === 'browser_direct' && !connStatus.connected
                      ? 'bg-pink-600 border-pink-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {t('System Direct Thermal Driver')}
                </button>
              </div>
              {(activeConfig.connectionType === 'lan_tcp' || activeConfig.connectionType === 'wifi_tcp') && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 max-w-xl">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                        {t('Zebra Printer IP Address (LAN / Wi-Fi)')}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        disabled={!canEditBarcodeSettings}
                        value={activeConfig.ipAddress || ''}
                        onChange={(e) => patchDraftConfig({ ipAddress: e.target.value })}
                        placeholder="192.168.1.100"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-white disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                        {t('TCP Port')}
                      </label>
                      <input
                        type="number"
                        dir="ltr"
                        disabled={!canEditBarcodeSettings}
                        min={515}
                        max={9199}
                        value={activeConfig.port || DEFAULT_NETWORK_PRINTER_PORT}
                        onChange={(e) =>
                          patchDraftConfig({
                            port: Math.max(1, Number(e.target.value) || DEFAULT_NETWORK_PRINTER_PORT),
                          })
                        }
                        placeholder="9100"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-white disabled:opacity-60"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleConnectPrinter(activeConfig.connectionType)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Activity className="w-3.5 h-3.5" /> {t('Test LAN / Wi-Fi Connection')}
                    </button>
                    <span className="text-[11px] text-slate-500">
                      {t('Direct ZPL II over TCP Port 9100. USB / System Driver remains ready as fallback.')}
                    </span>
                  </div>
                  {connStatus.lastError && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                      {connStatus.lastError}
                    </p>
                  )}
                </div>
              )}
              <div className="max-w-md">
                <label className="text-[11px] text-slate-500 block mb-1">
                  {t('Optional Local ZPL Bridge URL (e.g. Zebra Browser Print)')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  disabled={!canEditBarcodeSettings}
                  value={activeConfig.bridgeUrl}
                  onChange={(e) => patchDraftConfig({ bridgeUrl: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 font-mono text-xs text-slate-900 dark:text-white disabled:opacity-60"
                />
              </div>
            </div>

            {/* Print Method & Media Type */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                  {t('2. Print Method (Ribbon vs No Ribbon)')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSavingConfig}
                    onClick={() => void handleSwitchPrintMethod('DIRECT_THERMAL')}
                    className={`p-2.5 rounded-lg border text-left transition disabled:opacity-60 ${
                      activeConfig.printMethod === 'DIRECT_THERMAL'
                        ? 'bg-pink-600 border-pink-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-pink-400'
                    }`}
                  >
                    <div className="font-bold">Direct Thermal (^MTD)</div>
                    <div className="text-[10px] opacity-85 mt-0.5">{t('Without Ribbon (Thermal Stickers)')}</div>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingConfig}
                    onClick={() => void handleSwitchPrintMethod('THERMAL_TRANSFER')}
                    className={`p-2.5 rounded-lg border text-left transition disabled:opacity-60 ${
                      activeConfig.printMethod === 'THERMAL_TRANSFER'
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-rose-400'
                    }`}
                  >
                    <div className="font-bold">Thermal Transfer (^MTT)</div>
                    <div className="text-[10px] opacity-85 mt-0.5">{t('With Wax / Resin Ribbon')}</div>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                  {t('3. Media Tracking Sensor')}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'GAP_NOTCH', label: 'Label with Gaps', cmd: '^MNY' },
                      { id: 'BLACK_MARK', label: 'Black Mark', cmd: '^MNM' },
                      { id: 'CONTINUOUS', label: 'Continuous', cmd: '^MNN' },
                    ] as { id: ZebraMediaType; label: string; cmd: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!canEditBarcodeSettings}
                      onClick={() => patchDraftConfig({ mediaType: m.id })}
                      className={`p-2.5 rounded-lg border text-left transition disabled:opacity-60 ${
                        activeConfig.mediaType === m.id
                          ? 'bg-pink-600 border-pink-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="font-bold">{t(m.label)}</div>
                      <div className="font-mono text-[10px] opacity-85 mt-0.5 ltr-keep">{m.cmd}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Manual Media, Tear / Division Mode, Gap / Mark Height & Cutter */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  {t('3b. Tear / Division Mode, Gap / Mark Height & Cutter')}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        patchDraftConfig({
                          printMethod: 'DIRECT_THERMAL',
                          mediaType: 'GAP_NOTCH',
                          tearDivisionMode: 'NONE',
                          gapMarkHeight: 0.12,
                          cutterMode: 'NEVER',
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px] transition"
                    >
                      {t('Apply GC420t Defaults (Direct Thermal · Label with Gaps · 0.12 · Never)')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCalibrateOnly}
                    className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] flex items-center gap-1 transition"
                  >
                    <RefreshCw className="w-3 h-3" /> {t('Calibrate (~JC)')}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                    {t('Tear / Division Mode')}
                  </label>
                  <select
                    disabled={!canEditBarcodeSettings}
                    value={activeConfig.tearDivisionMode || 'NONE'}
                    onChange={(e) =>
                      patchDraftConfig({ tearDivisionMode: e.target.value as ZebraTearDivisionMode })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
                  >
                    <option value="NONE">{t('None')}</option>
                    <option value="TEAR_OFF">{t('Tear Off')}</option>
                    <option value="PEEL_OFF">{t('Peel Off')}</option>
                    <option value="CUTTER">{t('Cutter')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                    {t('Gap / Mark Height (in)')}
                  </label>
                  <input
                    type="number"
                    min={0.01}
                    max={1}
                    step={0.01}
                    disabled={!canEditBarcodeSettings}
                    value={activeConfig.gapMarkHeight ?? 0.12}
                    onChange={(e) =>
                      patchDraftConfig({
                        gapMarkHeight: Math.max(0.01, Math.min(1, Number(e.target.value) || 0.12)),
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                    {t('Cutter')}
                  </label>
                  <select
                    disabled={!canEditBarcodeSettings}
                    value={activeConfig.cutterMode || 'NEVER'}
                    onChange={(e) =>
                      patchDraftConfig({ cutterMode: e.target.value as ZebraCutterMode })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
                  >
                    <option value="NEVER">{t('Never')}</option>
                    <option value="AFTER_EACH_LABEL">{t('After Each Label')}</option>
                    <option value="AFTER_BATCH">{t('After Batch')}</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Dimensions, Offsets & Quality */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  {t('4. Dimensions (^PW, ^LL, Gap, ^LT, ^LS) & Print Quality (~SD, ^PR)')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {BARCODE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!canEditBarcodeSettings}
                      onClick={() =>
                        patchDraftConfig({ preset: p.id, widthMm: p.widthMm, heightMm: p.heightMm })
                      }
                      className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold disabled:opacity-60 ${
                        activeConfig.preset === p.id
                          ? 'bg-pink-600 border-pink-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Width (mm)')} (^PW{widthDots})
                    </label>
                    <input
                      type="number"
                      min={20}
                      max={120}
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.widthMm}
                      onChange={(e) =>
                        patchDraftConfig({
                          preset: 'custom',
                          widthMm: Math.max(20, Math.min(120, Number(e.target.value) || 52)),
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Height (mm)')} (^LL{heightDots})
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={100}
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.heightMm}
                      onChange={(e) =>
                        patchDraftConfig({
                          preset: 'custom',
                          heightMm: Math.max(15, Math.min(100, Number(e.target.value) || 25)),
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Gap (mm)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.gapMm}
                      onChange={(e) =>
                        patchDraftConfig({ gapMm: Math.max(0, Math.min(20, Number(e.target.value) || 0)) })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Label Top')} (^LT)
                    </label>
                    <input
                      type="number"
                      min={-120}
                      max={120}
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.labelTopDots}
                      onChange={(e) =>
                        patchDraftConfig({ labelTopDots: Math.max(-120, Math.min(120, Number(e.target.value) || 0)) })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    />
                  </div>
                  <div className="min-w-0 col-span-2 sm:col-span-1">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Left Shift')} (^LS)
                    </label>
                    <input
                      type="number"
                      min={-120}
                      max={120}
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.labelShiftDots}
                      onChange={(e) =>
                        patchDraftConfig({
                          labelShiftDots: Math.max(-120, Math.min(120, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-6 min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 flex items-center justify-between gap-2 mb-1">
                      <span>{t('Darkness')} (~SD 0–30)</span>
                      <span className="font-mono font-bold text-rose-700 dark:text-rose-300 ltr-keep">
                        {activeConfig.darkness}/30
                      </span>
                    </label>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        disabled={!canEditBarcodeSettings}
                        onClick={() => {
                          const nextVal = Math.max(0, activeConfig.darkness - 1);
                          patchDraftConfig({ darkness: nextVal });
                          void zebraConfigStore.saveDarkness(nextVal, currentUser);
                        }}
                        title={t('Decrease Darkness')}
                        className="w-7 h-7 shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-50"
                      >
                        −
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={30}
                        step={1}
                        disabled={!canEditBarcodeSettings}
                        aria-label={t('Darkness')}
                        value={activeConfig.darkness}
                        onChange={(e) => {
                          const nextVal = Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0)));
                          patchDraftConfig({ darkness: nextVal });
                        }}
                        onMouseUp={() => void zebraConfigStore.saveDarkness(activeConfig.darkness, currentUser)}
                        onTouchEnd={() => void zebraConfigStore.saveDarkness(activeConfig.darkness, currentUser)}
                        className="flex-1 min-w-[70px] w-full accent-rose-600 cursor-pointer"
                      />
                      <button
                        type="button"
                        disabled={!canEditBarcodeSettings}
                        onClick={() => {
                          const nextVal = Math.min(30, activeConfig.darkness + 1);
                          patchDraftConfig({ darkness: nextVal });
                          void zebraConfigStore.saveDarkness(nextVal, currentUser);
                        }}
                        title={t('Increase Darkness')}
                        className="w-7 h-7 shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-black text-xs flex items-center justify-center disabled:opacity-50"
                      >
                        +
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        disabled={!canEditBarcodeSettings}
                        value={activeConfig.darkness}
                        onChange={(e) => {
                          const nextVal = Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0)));
                          patchDraftConfig({ darkness: nextVal });
                          void zebraConfigStore.saveDarkness(nextVal, currentUser);
                        }}
                        className="w-14 shrink-0 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1.5 text-center font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-3 min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Speed')} (^PR 2–4 ips)
                    </label>
                    <select
                      disabled={!canEditBarcodeSettings}
                      value={activeConfig.printSpeed}
                      onChange={(e) => patchDraftConfig({ printSpeed: Number(e.target.value) || 3 })}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                    >
                      <option value={2}>2 ips (Sharpest)</option>
                      <option value={3}>3 ips (Balanced)</option>
                      <option value={4}>4 ips (Fast)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3 min-w-0">
                    <label className="text-[10px] font-semibold text-slate-500 block mb-1">
                      {t('Font / Bar (px)')}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        min={5}
                        max={14}
                        step={0.5}
                        disabled={!canEditBarcodeSettings}
                        value={activeConfig.fontSizePx}
                        onChange={(e) => {
                          const sz = Math.max(5, Math.min(14, Number(e.target.value) || 9));
                          patchDraftConfig({
                            fontSizePx: sz,
                            englishFontSizePx: sz,
                            arabicFontSizePx: sz,
                            priceFontSizePx: Number(Math.min(14, sz + 0.5).toFixed(1)),
                            distributorFontSizePx: Number(Math.max(4.5, sz - 0.5).toFixed(1)),
                            fontPresetVersion: 4,
                            fontSizeLockedByUser: true,
                          });
                        }}
                        className="w-full min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1.5 font-mono tabular-nums text-xs text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                        title={t('Font Size (px)')}
                      />
                      <input
                        type="number"
                        min={14}
                        max={42}
                        disabled={!canEditBarcodeSettings}
                        value={activeConfig.barcodeHeightPx}
                        onChange={(e) =>
                          patchDraftConfig({
                            barcodeHeightPx: Math.max(14, Math.min(42, Number(e.target.value) || 24)),
                          })
                        }
                        className="w-full min-w-0 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1.5 font-mono tabular-nums text-xs text-slate-900 dark:text-white disabled:opacity-60 ltr-keep"
                        title={t('Bar Height (px)')}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Barcode Font Size Tuner (5, 6, 7, 8, 9, 10) + Save Lock */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {t('Barcode Font Size (Default 9)')}:
                  </span>
                  {[5, 6, 7, 8, 9, 10].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      disabled={!canEditBarcodeSettings}
                      onClick={() =>
                        patchDraftConfig({
                          fontSizePx: sz,
                          englishFontSizePx: sz,
                          arabicFontSizePx: sz,
                          priceFontSizePx: Number(Math.min(14, sz + 0.5).toFixed(1)),
                          distributorFontSizePx: Number(Math.max(4.5, sz - 0.5).toFixed(1)),
                          fontPresetVersion: 4,
                          fontSizeLockedByUser: true,
                        })
                      }
                      className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold disabled:opacity-60 transition ${
                        Math.abs((activeConfig.fontSizePx ?? 9) - sz) < 0.25
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-500'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!canEditBarcodeSettings}
                  onClick={() => {
                    void zebraConfigStore
                      .saveFontSettings(
                        {
                          fontSizePx: activeConfig.fontSizePx,
                          englishFontFamily: activeConfig.englishFontFamily,
                          englishFontSizePx: activeConfig.englishFontSizePx,
                          arabicFontFamily: activeConfig.arabicFontFamily,
                          arabicFontSizePx: activeConfig.arabicFontSizePx,
                          productNameFontWeight: activeConfig.productNameFontWeight,
                          priceFontSizePx: activeConfig.priceFontSizePx,
                          distributorFontSizePx: activeConfig.distributorFontSizePx,
                        },
                        currentUser
                      )
                      .then((res) => {
                        setDraftConfig((prev) =>
                          prev
                            ? {
                                ...prev,
                                fontSizePx: res.config.fontSizePx,
                                englishFontFamily: res.config.englishFontFamily,
                                englishFontSizePx: res.config.englishFontSizePx,
                                arabicFontFamily: res.config.arabicFontFamily,
                                arabicFontSizePx: res.config.arabicFontSizePx,
                                productNameFontWeight: res.config.productNameFontWeight,
                                priceFontSizePx: res.config.priceFontSizePx,
                                distributorFontSizePx: res.config.distributorFontSizePx,
                                fontPresetVersion: 4,
                                fontSizeLockedByUser: true,
                              }
                            : null
                        );
                        setFeedback({
                          type: 'ok',
                          text: res.savedToCloud
                            ? t('Barcode font size ({size}) saved & locked permanently across all branches.', {
                                size: res.fontSizePx,
                              })
                            : t('Barcode font size ({size}) saved & locked on this PC.', {
                                size: res.fontSizePx,
                              }),
                        });
                      });
                  }}
                  className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1 transition"
                >
                  <Save className="w-3 h-3" /> {t('Save Font Size')}
                </button>
              </div>

              {/* Global Label Visibility Toggles */}
              <div className="flex flex-wrap gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditBarcodeSettings || isSavingConfig}
                    checked={activeConfig.showSellingPrice}
                    onChange={async (e) => {
                      if (!canEditBarcodeSettings) return;
                      const nextVal = e.target.checked;
                      patchDraftConfig({ showSellingPrice: nextVal });
                      if (isAdmin) {
                        await saveConfig({ ...activeConfig, showSellingPrice: nextVal }, currentUser);
                      } else {
                        await zebraConfigStore.saveBarcodeLayoutSettings({ ...activeConfig, showSellingPrice: nextVal }, currentUser);
                      }
                    }}
                    className="accent-pink-600"
                  />
                  {t('Show Selling Price Globally')}
                </label>
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditBarcodeSettings || isSavingConfig}
                    checked={activeConfig.showPriceCode}
                    onChange={async (e) => {
                      if (!canEditBarcodeSettings) return;
                      const nextVal = e.target.checked;
                      patchDraftConfig({ showPriceCode: nextVal });
                      if (isAdmin) {
                        await saveConfig({ ...activeConfig, showPriceCode: nextVal }, currentUser);
                      } else {
                        await zebraConfigStore.saveBarcodeLayoutSettings({ ...activeConfig, showPriceCode: nextVal }, currentUser);
                      }
                    }}
                    className="accent-pink-600"
                  />
                  {t('Show Price Code')}
                </label>
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditBarcodeSettings || isSavingConfig}
                    checked={activeConfig.showSecondaryName}
                    onChange={async (e) => {
                      if (!canEditBarcodeSettings) return;
                      const nextVal = e.target.checked;
                      patchDraftConfig({ showSecondaryName: nextVal });
                      if (isAdmin) {
                        await saveConfig({ ...activeConfig, showSecondaryName: nextVal }, currentUser);
                      } else {
                        await zebraConfigStore.saveBarcodeLayoutSettings({ ...activeConfig, showSecondaryName: nextVal }, currentUser);
                      }
                    }}
                    className="accent-pink-600"
                  />
                  {t('Show Secondary / Arabic Name')}
                </label>
                <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canEditBarcodeSettings || isSavingConfig}
                    checked={activeConfig.showItemCode}
                    onChange={async (e) => {
                      if (!canEditBarcodeSettings) return;
                      const nextVal = e.target.checked;
                      patchDraftConfig({ showItemCode: nextVal });
                      if (isAdmin) {
                        await saveConfig({ ...activeConfig, showItemCode: nextVal }, currentUser);
                      } else {
                        await zebraConfigStore.saveBarcodeLayoutSettings({ ...activeConfig, showItemCode: nextVal }, currentUser);
                      }
                    }}
                    className="accent-pink-600"
                  />
                  {t('Show Item Code Fallback')}
                </label>
              </div>
            </div>
          </section>

          {/* STEP B: CALIBRATION & RED SIGNAL RESOLUTION */}
          <section className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                  {t('Step B: Status Check (~HQES), Calibration (~JC) & Red Signal Resolution')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('Fixes red LED stopping after 1 label, Print Method vs Ribbon mismatch (^MTD vs ^MTT), gap sensor misalignment, printhead open, and media/ribbon faults.')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isCheckingStatus}
                  onClick={handleRunStatusCheck}
                  className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  {isCheckingStatus ? t('Checking ~HQES...') : t('Check Printer Status (~HQES)')}
                </button>
                <button
                  type="button"
                  onClick={handleCalibrateOnly}
                  className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('Calibrate Labels (~JC)')}
                </button>
                <button
                  type="button"
                  onClick={() => handleRunRedSignalFix()}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1.5"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  {t('Auto-Fix Red Signal (~JA + ~JC + ^JUS)')}
                </button>
              </div>
            </div>

            {/* Live ~HQES Diagnostic Output */}
            {diagnosticReport && (
              <div className="space-y-2">
                {diagnosticReport.issues.map((issue, i) => (
                  <div
                    key={issue.code + i}
                    className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      issue.severity === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : issue.severity === 'warning'
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold">{issue.title}</div>
                      <div className="opacity-90">{issue.detail}</div>
                      <div className="text-[11px] font-medium opacity-80">
                        {t('Action')}: {issue.recommendedAction}
                      </div>
                    </div>
                    {issue.autoFixable && (
                      <button
                        type="button"
                        onClick={() =>
                          handleRunRedSignalFix(
                            issue.code === 'RIBBON_OUT_OR_MODE_MISMATCH'
                              ? 'DIRECT_THERMAL'
                              : issue.code === 'RIBBON_IN_DIRECT_THERMAL'
                              ? 'THERMAL_TRANSFER'
                              : undefined,
                            issue.code === 'MEDIA_OUT_OR_GAP' ? 'GAP_NOTCH' : undefined
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-current font-semibold whitespace-nowrap shrink-0"
                      >
                        {t('Run Auto-Fix')}
                      </button>
                    )}
                  </div>
                ))}
                {diagnosticReport.rawResponse && (
                  <pre className="p-2.5 rounded-lg bg-slate-950 text-emerald-400 font-mono text-[10px] overflow-x-auto ltr-keep">
                    {diagnosticReport.rawResponse}
                  </pre>
                )}
              </div>
            )}

            {/* Guided Red LED Fix Matrix */}
            <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  1. {t('Red LED After 1 Label (Gap Sensor)')}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {t('Occurs when GC420t label length or gap sensor drifts from 52×25mm. Center green media guides, run ~JC below, or hold FEED until 2 flashes then release.')}
                </p>
                <button
                  type="button"
                  onClick={() => handleRunRedSignalFix(undefined, 'GAP_NOTCH')}
                  className="w-full py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 font-semibold text-slate-800 dark:text-slate-200"
                >
                  {t('Fix Gap Sensor (^MNY + ~JC)')}
                </button>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  2. {t('Ribbon vs Direct Thermal Mismatch')}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {t('If printing thermal stickers without ribbon, GC420t flashes red in ^MTT mode. Switch to ^MTD (or ^MTT if ribbon is loaded).')}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRunRedSignalFix('DIRECT_THERMAL')}
                    className="py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 font-semibold text-slate-800 dark:text-slate-200"
                  >
                    ^MTD (No Ribbon)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRunRedSignalFix('THERMAL_TRANSFER')}
                    className="py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 font-semibold text-slate-800 dark:text-slate-200"
                  >
                    ^MTT (Ribbon)
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  3. {t('Printhead Open / Cover Latch')}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {t('Press both sides of the top lid firmly until both latches click. Then press the green Feed button once or send Resume (~PS).')}
                </p>
                <button
                  type="button"
                  onClick={handleRunStatusCheck}
                  className="w-full py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 font-semibold text-slate-800 dark:text-slate-200"
                >
                  {t('Re-Verify Printhead (~HQES)')}
                </button>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  4. {t('Media Out / Oversized Driver Output')}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {t('Verify 52×25mm roll sits under guides, set Windows driver stock to 52×25mm (Scale 100%, Margins 0mm), or copy calibration ZPL (~JC).')}
                </p>
                <button
                  type="button"
                  onClick={() => handleConnectPrinter('webusb')}
                  className="w-full py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-pink-500 font-semibold text-slate-800 dark:text-slate-200"
                >
                  {t('Reconnect Printer')}
                </button>
              </div>
            </div>
          </section>

          {/* STEP C: SAVE TO FIRESTORE & PRINTER + TEST PRINT / RESTORE DEFAULTS */}
          <section className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Printer className="w-4 h-4 text-emerald-600" />
                  {t('Step C: Save Settings (^JUS + Firestore), Test Print & Restore Defaults (^JUF)')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('Persist unified 52×25mm config to Firestore (system_settings/zebra_gc420t_config) and printer memory (^JUS), then verify with Test Print.')}
                </p>
              </div>
              {activeConfig.updatedAt && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono ltr-keep">
                  {t('Last Saved')}: {activeConfig.updatedBy || 'Admin'} ·{' '}
                  {new Date(activeConfig.updatedAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canEditBarcodeSettings && (
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleSaveToFirestoreAndPrinter}
                  className="px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  {isSavingConfig
                    ? t('Saving...')
                    : isAdmin
                    ? t('Save to Firestore & Printer (^JUS)')
                    : t('Save Settings on This PC (^JUS)')}
                </button>
              )}

              <button
                type="button"
                disabled={isPrinting}
                onClick={handleTestPrint}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                {t('Test Print (52×25mm)')}
              </button>

              <button
                type="button"
                disabled={isPrinting}
                onClick={handleTestBarcode}
                className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold flex items-center gap-1.5"
              >
                <Barcode className="w-4 h-4" />
                {t('Test Barcode')}
              </button>

              {isAdmin && (
                <button
                  type="button"
                  disabled={isSavingConfig}
                  onClick={handleRestoreDefaults}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 border border-slate-300 dark:border-slate-700 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('Restore Defaults (^JUF)')}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!lastGeneratedZpl) {
                    setLastGeneratedZpl(buildZebraConfigZpl(activeConfig, true));
                  }
                  setShowZplInspector((v) => !v);
                }}
                className="ms-auto px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium"
              >
                {showZplInspector ? t('Hide ZPL Commands') : t('View ZPL Commands')}
              </button>
            </div>

            {showZplInspector && (
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {t('Generated Zebra GC420t ZPL II Payload')}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(lastGeneratedZpl || buildZebraConfigZpl(activeConfig, true))}
                      className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[11px] flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> {t('Copy ZPL')}
                    </button>
                  </div>
                </div>
                <pre className="p-3 rounded-lg bg-slate-950 text-pink-300 font-mono text-[10px] max-h-44 overflow-auto ltr-keep">
                  {(lastGeneratedZpl || buildZebraConfigZpl(activeConfig, true)).slice(0, 3500)}
                  {(lastGeneratedZpl || '').length > 3500 ? '\n... (^GFA bitmap payload truncated in preview)' : ''}
                </pre>
              </div>
            )}
          </section>
          </div>

          {/* RIGHT SIDEBAR: ALWAYS-VISIBLE LIVE BARCODE PREVIEW WHILE EDITING SETUP */}
          {(() => {
            const effectiveZoom = activeConfig.widthMm > 65 ? 1 : setupPreviewZoom;
            const offsetXmm = Number(((activeConfig.labelShiftDots || 0) / 8).toFixed(2));
            const offsetYmm = Number(((activeConfig.labelTopDots || 0) / 8).toFixed(2));
            const hasOffset = offsetXmm !== 0 || offsetYmm !== 0;
            const mediaBadge =
              activeConfig.mediaType === 'BLACK_MARK'
                ? '^MNM Black Mark'
                : activeConfig.mediaType === 'CONTINUOUS'
                ? '^MNN Continuous'
                : '^MNY Gap/Notch';
            return (
              <aside
                data-testid="barcode-setup-live-preview"
                className="order-first lg:order-none w-full lg:w-[312px] xl:w-[344px] shrink-0 lg:min-h-0 lg:overflow-y-auto flex flex-col gap-2"
              >
                <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs shadow-xs">
                  {/* Preview Header + Unsaved Indicator + Zoom Toggle */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <div className="min-w-0">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Barcode className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                        <span className="truncate">{t('Live Barcode Preview')}</span>
                      </h3>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[10px] font-mono tabular-nums text-pink-700 dark:text-pink-400 ltr-keep">
                          {activeConfig.widthMm}×{activeConfig.heightMm}mm · ^PW{widthDots} ^LL{heightDots}
                        </span>
                        {draftConfig ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[9.5px] font-bold">
                            {t('Live Draft')}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-bold">
                            {t('Saved')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setSetupPreviewZoom(1)}
                        className={`px-2 py-0.5 text-[10px] font-bold font-mono transition ${
                          effectiveZoom === 1
                            ? 'bg-pink-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title={t('Actual 100% Scale')}
                      >
                        1×
                      </button>
                      <button
                        type="button"
                        disabled={activeConfig.widthMm > 65}
                        onClick={() => setSetupPreviewZoom(1.3)}
                        className={`px-2 py-0.5 text-[10px] font-bold font-mono transition disabled:opacity-40 ${
                          effectiveZoom === 1.3
                            ? 'bg-pink-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                        title={t('Zoom 130% for easy inspection')}
                      >
                        1.3×
                      </button>
                    </div>
                  </div>

                  {/* Preview Item Picker (Selected Catalog Product or Sample Test Label) */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                      {t('Preview Product')}
                    </label>
                    <select
                      aria-label={t('Preview Product')}
                      value={setupPreviewSource === 'sample' ? '__sample__' : selectedItem?.key || '__sample__'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '__sample__') {
                          setSetupPreviewSource('sample');
                        } else {
                          setSetupPreviewSource('selected');
                          setSelectedItemKey(val);
                        }
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate"
                    >
                      <option value="__sample__">{t('Sample 52×25mm Test Label')}</option>
                      {selectedItem && !filtered.slice(0, 40).some((r) => r.key === selectedItem.key) && (
                        <option value={selectedItem.key}>
                          {selectedItem.barcode} — {selectedItem.nameEn}
                        </option>
                      )}
                      {filtered.slice(0, 40).map((row) => (
                        <option key={row.key} value={row.key}>
                          {row.barcode} — {row.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Live Scaled Sticker Stage with Physical Label Boundary & ^LT / ^LS Shift */}
                  <div
                    className="flex flex-col items-center justify-center py-3 px-2 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto"
                    dir="ltr"
                  >
                    <div
                      className="relative overflow-hidden rounded-sm border border-dashed border-pink-400/80 dark:border-pink-500/70 bg-white shadow-sm shrink-0"
                      style={{
                        width: `${Number((activeConfig.widthMm * effectiveZoom).toFixed(2))}mm`,
                        height: `${Number((activeConfig.heightMm * effectiveZoom).toFixed(2))}mm`,
                      }}
                    >
                      <div
                        style={{
                          width: `${activeConfig.widthMm}mm`,
                          height: `${activeConfig.heightMm}mm`,
                          transform: `scale(${effectiveZoom})`,
                          transformOrigin: 'top left',
                        }}
                      >
                        <div
                          style={{
                            transform: hasOffset ? `translate(${offsetXmm}mm, ${offsetYmm}mm)` : undefined,
                          }}
                        >
                          <UnifiedBarcodeStickerCard
                            item={setupPreviewStickerItem}
                            cfg={activeStickerCfg}
                            canViewPricePoints={canViewPricePoints}
                            showBorder={false}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 ltr-keep">
                      <span>{setupPreviewStickerItem.barcode}</span>
                      {hasOffset && (
                        <span className="text-pink-600 dark:text-pink-400 font-semibold">
                          ^LT{activeConfig.labelTopDots} · ^LS{activeConfig.labelShiftDots}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Live Spec Summary Chips */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                    <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                      <span className="text-slate-500">{t('Mode')}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                        {activeConfig.printMethod === 'THERMAL_TRANSFER' ? '^MTT' : '^MTD'}
                      </span>
                    </div>
                    <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                      <span className="text-slate-500">{t('Darkness')}</span>
                      <span className="font-mono font-bold text-rose-700 dark:text-rose-300 ltr-keep">
                        ~SD {activeConfig.darkness}/30
                      </span>
                    </div>
                    <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                      <span className="text-slate-500">{t('Font / Bar')}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                        {activeConfig.fontSizePx}px / {activeConfig.barcodeHeightPx}px
                      </span>
                    </div>
                    <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1">
                      <span className="text-slate-500">{t('Speed / Gap')}</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                        {activeConfig.printSpeed}ips · {activeConfig.gapMm}mm
                      </span>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-1.5">
                    <span>{t('Sensor')}</span>
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 ltr-keep">
                      {mediaBadge}
                    </span>
                  </div>

                  {/* Instant Save & Test Print Actions Right Under Live Preview */}
                  <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-2">
                    {canEditBarcodeSettings && (
                      <button
                        type="button"
                        disabled={isSavingConfig}
                        onClick={handleSaveToFirestoreAndPrinter}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {isSavingConfig
                          ? t('Saving...')
                          : isAdmin
                          ? t('Save Settings (^JUS + Cloud)')
                          : t('Save Settings on This PC')}
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isPrinting}
                        onClick={() =>
                          executeLabelPrint(
                            [{ sticker: setupPreviewStickerItem, copies: 1 }],
                            `Preview-${setupPreviewStickerItem.barcode}`
                          )
                        }
                        className="py-1.5 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-[11px] flex items-center justify-center gap-1 transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        {t('Print Preview')}
                      </button>
                      <button
                        type="button"
                        disabled={isPrinting}
                        onClick={handleTestPrint}
                        className="py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-200 font-semibold text-[11px] flex items-center justify-center gap-1 transition"
                      >
                        <Barcode className="w-3.5 h-3.5" />
                        {t('Test Print')}
                      </button>
                    </div>

                    {draftConfig && (
                      <button
                        type="button"
                        onClick={() => setDraftConfig(null)}
                        className="w-full py-1 px-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-rose-400 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 font-medium text-[10.5px] flex items-center justify-center gap-1 transition"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {t('Discard Unsaved Changes')}
                      </button>
                    )}
                  </div>
                </div>
              </aside>
            );
          })()}
        </div>
      )}

      {/* OFFSCREEN UNIFIED STICKER RENDER SOURCE FOR HIDDEN IFRAME PRINTING (1 LABEL PER PAGE, ZERO SKIPPED) */}
      {iframePrintQueue.length > 0 && (
        <div
          ref={printStackRef}
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 pointer-events-none opacity-0"
          dir="ltr"
        >
          {iframePrintQueue.map((entry) => (
            <UnifiedBarcodeStickerCard
              key={entry.key}
              item={entry.sticker}
              cfg={activeStickerCfg}
              canViewPricePoints={canViewPricePoints}
              showBorder={false}
            />
          ))}
        </div>
      )}

      {/* EDIT PRODUCT VIA BARCODE MODULE MODAL (Portaled in Foreground z-[130]) */}
      {editTarget && (() => {
        const barcodeEditModalNode = (
        <div
          data-modal-layer="barcode-edit"
          className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto no-print"
          dir={dir}
        >
          <form
            onSubmit={handleSaveBarcodeEdit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-xl w-full p-6 space-y-4 my-auto text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-pink-600" />
                {t('Edit Product Details (Barcode Module)')}
              </h3>
              <button
                type="button"
                onClick={requestCloseBarcodeEdit}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">
                  {t('Item Code / Module Code')} *
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={editTarget.itemCode}
                  onChange={(e) => setEditTarget({ ...editTarget, itemCode: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-semibold text-pink-700 dark:text-pink-300"
                />
                {editTarget.itemCode.trim() && !erpStore.isItemCodeUnique(editTarget.itemCode, editTarget.id, editTarget.branchId) && (
                  <p className="text-[10px] text-rose-600 font-semibold mt-1">
                    {t('Duplicate Item Code! Choose a unique code.')}
                  </p>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-slate-700 dark:text-slate-300 font-semibold">
                    {t('Barcode Number')} *
                  </label>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-pink-700 dark:text-pink-300">
                    <Lock className="w-3 h-3" /> {t('Auto · Read-Only')}
                  </span>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  readOnly
                  disabled
                  value={editTarget.barcode}
                  title={t('Auto-generated unique branch barcode (read-only)')}
                  className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 cursor-not-allowed select-all"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-700 dark:text-slate-300 block mb-1 font-semibold">
                  {t('Product Name (English)')} *
                </label>
                <input
                  type="text"
                  required
                  value={editTarget.nameEn}
                  onChange={(e) => setEditTarget({ ...editTarget, nameEn: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Secondary Language Name')} (
                  {printLang === 'ar'
                    ? t('Arabic')
                    : printLang === 'ne'
                    ? t('Nepali')
                    : printLang === 'hi'
                    ? t('Hindi')
                    : t('Optional')}
                  )
                </label>
                <input
                  type="text"
                  dir={printLang === 'ar' ? 'rtl' : 'ltr'}
                  value={editTarget.localName}
                  onChange={(e) => setEditTarget({ ...editTarget, localName: e.target.value })}
                  placeholder={t('Auto-translated if left blank')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Brand')}
                </label>
                <input
                  type="text"
                  value={editTarget.brand}
                  onChange={(e) => setEditTarget({ ...editTarget, brand: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Model')}
                </label>
                <input
                  type="text"
                  value={editTarget.model}
                  onChange={(e) => setEditTarget({ ...editTarget, model: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Warranty Period')}
                </label>
                <input
                  type="text"
                  value={editTarget.warrantyPeriod}
                  onChange={(e) => setEditTarget({ ...editTarget, warrantyPeriod: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {editTarget.itemType === 'mobile' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('RAM')} ({t('Optional: 2GB – 16GB / Custom')})
                </label>
                <div className="flex flex-wrap gap-1 mb-1.5" dir="ltr">
                  {['', '2GB', '3GB', '4GB', '6GB', '8GB', '12GB', '16GB'].map((r) => (
                    <button
                      key={r || 'none'}
                      type="button"
                      onClick={() => setEditTarget({ ...editTarget, ram: r })}
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold text-[10px] border ${
                        editTarget.ram === r
                          ? 'bg-pink-600 border-pink-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {r || t('None')}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={editTarget.ram}
                  onChange={(e) => setEditTarget({ ...editTarget, ram: e.target.value })}
                  placeholder="e.g. 4GB, 8GB, 12GB"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                  {t('Storage Capacity (Optional: 32GB – 1TB / Custom)')}
                </label>
                <div className="flex flex-wrap gap-1 mb-1.5" dir="ltr">
                  {['', '32GB', '64GB', '128GB', '256GB', '512GB', '1TB'].map((st) => (
                    <button
                      key={st || 'none'}
                      type="button"
                      onClick={() => setEditTarget({ ...editTarget, storage: st })}
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold text-[10px] border ${
                        editTarget.storage === st
                          ? 'bg-pink-600 border-pink-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {st || t('None')}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={editTarget.storage}
                  onChange={(e) => setEditTarget({ ...editTarget, storage: e.target.value })}
                  placeholder="e.g. 128GB, 256GB, 1TB"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {!isReadOnly && (
                <div>
                  <label className="text-amber-700 dark:text-amber-300 block mb-1 font-semibold">
                    {t('Purchase Cost (QAR)')}
                  </label>
                  {canViewCost ? (
                    <input
                      type="number"
                      dir="ltr"
                      min={0}
                      step="0.01"
                      value={editTarget.purchasePrice}
                      onChange={(e) => setEditTarget({ ...editTarget, purchasePrice: e.target.value })}
                      className="w-full bg-white dark:bg-slate-900 border border-amber-400 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-semibold text-slate-900 dark:text-white"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={showCost}
                      className="w-full bg-amber-50/70 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-800 dark:text-amber-200 text-left hover:bg-amber-100 dark:hover:bg-amber-950/70 transition"
                    >
                      {MASKED_COST_TEXT} · {t('Click or press F11 to show')}
                    </button>
                  )}
                </div>
              )}
              {canViewPricePoints && (
                <div>
                  <label className="text-pink-700 dark:text-pink-300 block mb-1 font-semibold">
                    {t('Auto Price Code')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    readOnly
                    value={
                      Number(editTarget.purchasePrice) > 0
                        ? erpStore.resolveAutoPriceCode(Number(editTarget.purchasePrice), { forceRegenerate: true }).priceCode
                        : '—'
                    }
                    className="w-full bg-pink-50/70 dark:bg-slate-900 border border-pink-400 dark:border-pink-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-bold uppercase tracking-wider text-pink-800 dark:text-pink-200 ltr-keep"
                  />
                </div>
              )}
              <div>
                <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-semibold">
                  {t('Selling Price (Optional)')} {!allowEditSelling ? `· ${t('Locked')}` : ''}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  disabled={!allowEditSelling}
                  value={editTarget.sellingPrice}
                  onChange={(e) => setEditTarget({ ...editTarget, sellingPrice: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-emerald-400 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-300 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="text-rose-700 dark:text-rose-300 block mb-1 font-semibold">
                  {t('Barcode Print Price (MRP)')}
                </label>
                <input
                  type="number"
                  dir="ltr"
                  min={0}
                  step="0.01"
                  disabled={!allowEditBarcodePrice}
                  placeholder={t('Optional label price')}
                  value={editTarget.mrp}
                  onChange={(e) => setEditTarget({ ...editTarget, mrp: e.target.value })}
                  className="w-full bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={requestCloseBarcodeEdit}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-5 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold disabled:opacity-50"
              >
                {isSavingEdit ? t('Saving...') : t('Save Changes')}
              </button>
            </div>
          </form>
        </div>
        );
        return typeof document !== 'undefined' && document.body
          ? createPortal(barcodeEditModalNode, document.body)
          : barcodeEditModalNode;
      })()}

      {pendingEditRow && currentUser && (
        <EmployeeEditPasswordModal
          isOpen={true}
          currentUser={currentUser}
          itemLabel={pendingEditRow.nameEn}
          onVerified={() => {
            const targetRow = pendingEditRow;
            setPendingEditRow(null);
            proceedOpenProductEditor(targetRow);
          }}
          onCancel={() => setPendingEditRow(null)}
        />
      )}

      {readOnlyDetailsTarget && currentUser && (
        <ProductStockDetailsModal
          itemId={readOnlyDetailsTarget.itemId}
          module={readOnlyDetailsTarget.module}
          currentUser={currentUser}
          branchFilter={branchFilter}
          initialTab="purchases"
          readOnly={true}
          onClose={() => setReadOnlyDetailsTarget(null)}
        />
      )}
    </div>
  );
};
