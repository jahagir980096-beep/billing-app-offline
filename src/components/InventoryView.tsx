import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExpenseProductPanel } from './ExpenseProductPanel';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  Package,
  Search,
  AlertTriangle,
  Smartphone,
  Watch,
  Wrench,
  Lock,
  ShieldCheck,
  Plus,
  Edit3,
  Printer,
  Eye,
  EyeOff,
  X,
  Sparkles,
  CheckCircle2,
  Trash2,
  ArrowLeft,
  Download,
  SlidersHorizontal,
  ArrowRightLeft,
  Barcode,
  Copy,
  Check,
  FileSpreadsheet,
  Layers,
  History,
  ShoppingCart,
  Receipt,
  Building2,
  RotateCcw,
  Table2,
  LayoutPanelLeft,
  Maximize2,
  Minimize2,
  ShoppingBag,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import { expenseProductAndAtmService } from '../services/expenseProductAndAtmService';
import { EmployeeUser, NoStockTargetCategory, NoStockWorkKind } from '../types/erp';
import { DEFAULT_PRICE_CODE_MAPPING, isAdminRole, isSuperAdmin, isReadOnlySupervisor, normalizeDisplayedPriceCode, canEditSellingPrice, canEditBarcodePrintPrice } from '../services/security';
import {
  buildAutoLocalProductName,
  combineProductAndModelName,
  extractNetworkTag,
  getEffectiveLocalLang,
  resolveTranslatedName,
  syncNetworkTagInLocalName,
} from '../services/autoTranslate';
import { NumericInput } from './NumericInput';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import { EmployeeEditPasswordModal } from './EmployeeEditPasswordModal';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { splitPiecesToBoxesAndLoose } from '../utils/boxPieceMath';
import { useLanguage } from '../i18n/LanguageContext';
import { hasFormSnapshotChanged, useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey, getViewState } from '../utils/viewStateRegistry';
import {
  QuickUnifiedBarcodeModal,
  UnifiedStickerItem,
  buildUnifiedStickerItem,
  formatRamStorageSpec,
} from './UnifiedBarcodeSticker';
import {
  CatalogCategoryKey,
  analyzeCatalogDuplicatesAndMatches,
  normalizeCatalogText,
} from '../utils/catalogDuplicatePreview';
import { CatalogLiveSidePreview } from './CatalogLiveSidePreview';
import { StockMasterBatchBarcodeModal, BatchBarcodeQueueItem } from './StockMasterBatchBarcodeModal';
import { WarrantyField } from './WarrantyField';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import {
  isGeneralAccessoryItem,
  isNoStockServiceCategory,
  normalizeGeneralAccessorySubCategoryLabel,
  resolveNoStockTargetCategory,
} from '../utils/categoryIsolation';
import {
  ConsolidatedStockProduct,
  buildConsolidatedStockMaster,
  matchesStockMasterSearch,
} from '../utils/stockMasterLedger';
import {
  cleanDisplayColor,
  formatRamStorage,
  hasWholeSpecToken,
} from '../utils/productSpecFormat';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton } from './CostVisibilityControls';

type InventoryItemType = 'mobile' | 'watch' | 'normal_stock' | 'service' | 'no_stock_service';

const WATCH_BRAND_PRESETS = ['Casio', 'Seiko', 'Citizen', 'Rolex', 'Tissot', 'Fossil', 'Apple', 'Samsung', 'Huawei', 'Garmin'];

const REPAIR_PART_CATEGORIES = [
  'LCD / Display',
  'Mic',
  'Charging Port / Flex',
  'Battery',
  'Speaker / Ringer',
  'Camera',
  'Back Glass / Housing',
  'IC / Motherboard',
  'Ear Speaker',
  'Touch / Glass',
  'No Stock Service',
  'Service / Repair Work',
  'Other Spare Part',
];

interface InventoryViewProps {
  currentUser: EmployeeUser;
  initialTab?: 'all' | 'mobiles' | 'watches' | 'general_accessories' | 'service';
  pendingRepairingAction?: { mode: 'add_repairing' } | { mode: 'edit_repairing'; itemId: string } | null;
  onConsumedPendingAction?: () => void;
  onReturnAfterRepairingModal?: () => void;
  onBack?: () => void;
  registerStepBack?: (handler: (() => boolean) | null) => void;
  onNavigateModule?: (mod: any) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  currentUser,
  initialTab = 'all',
  pendingRepairingAction,
  onConsumedPendingAction,
  onReturnAfterRepairingModal,
  onBack,
  registerStepBack,
  onNavigateModule,
  onDirtyChange,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const { isCostRevealed } = useCostVisibility();
  const canViewCost = isCostRevealed;
  const canViewPricePoints = erpStore.canViewPricePoints(currentUser);
  const canViewSelling = erpStore.canViewSellingPrice(currentUser);
  const isAdmin = isAdminRole(currentUser.role);
  const isSuper = isSuperAdmin(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const allowEditSelling = canEditSellingPrice(
    currentUser,
    erpStore.settings.allowManualSellingPrice !== false,
    erpStore.settings.fixedSellingPriceEnabled,
    'catalog'
  );
  const allowEditBarcodePrice = canEditBarcodePrintPrice(currentUser);
  const priceMap = erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING;
  const secondaryLang = erpStore.settings.secondaryPrintLang || 'none';
  const effectiveLocalLang = getEffectiveLocalLang(secondaryLang);
  const mobileColorEnabled = erpStore.settings.mobileColorEnabled !== false;

  const initialSavedViewKey = buildBranchViewKey(erpStore.activeBranchId || currentUser.branchId, `inventory:${initialTab}`);
  const initialSavedInventoryState = getViewState(initialSavedViewKey);

  const [activeTab, setActiveTab] = useState<'all' | 'mobiles' | 'watches' | 'general_accessories' | 'service' | 'low_stock' | 'zero_stock' | 'damaged' | 'imei_records'>(initialTab);
  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [search, setSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [branchFilter, setBranchFilter] = useState<string>('ACTIVE');
  const [stockFilter, setStockFilter] = useState<'all' | 'available' | 'low' | 'zero' | 'no_stock_work'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'category' | 'name_asc' | 'code_asc' | 'qty_asc' | 'qty_desc'>(
    (initialSavedInventoryState?.extra?.sortBy as any) || 'recent'
  );

  const [detailsTarget, setDetailsTarget] = useState<{ itemId: string; module: 'mobile' | 'watch' | 'accessory'; readOnly?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedUid, setSelectedUid] = useState<string | null>(initialSavedInventoryState?.selectedKey ?? null);
  const [selectedForBarcode, setSelectedForBarcode] = useState<Set<string>>(() => new Set());
  const [historyTab, setHistoryTab] = useState<'purchases' | 'sales' | 'movements' | 'imeis'>('purchases');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'split' | 'table'>(
    initialSavedInventoryState?.extra?.viewMode === 'table' ? 'table' : 'split'
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedBarcode, setCopiedBarcode] = useState(false);
  const [batchBarcodeQueue, setBatchBarcodeQueue] = useState<BatchBarcodeQueueItem[] | null>(null);
  const [singlePrintCopies, setSinglePrintCopies] = useState(1);
  const [expensePanelModalOpen, setExpensePanelModalOpen] = useState(false);
  const [expenseTick, setExpenseTick] = useState(0);
  const [showSidebarExpenseStock, setShowSidebarExpenseStock] = useState(true);

  useEffect(() => {
    return expenseProductAndAtmService.subscribe(() => setExpenseTick((v) => v + 1));
  }, []);

  // Add / Edit Product Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [pendingEditRequest, setPendingEditRequest] = useState<{
    type: InventoryItemType;
    item: any;
    sourceItemIds?: string[];
    branchId?: string;
  } | null>(null);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [editingDocId, setEditingDocId] = useState<string | undefined>(undefined);
  const [editingSourceIds, setEditingSourceIds] = useState<string[]>([]);
  const [editingBranchId, setEditingBranchId] = useState<string | undefined>(undefined);
  const [originalEditCode, setOriginalEditCode] = useState<string>('');
  const [originalEditBarcode, setOriginalEditBarcode] = useState<string>('');
  const [catType, setCatType] = useState<InventoryItemType>('mobile');
  const [deviceType, setDeviceType] = useState<'Android' | 'Keypad' | 'iPhone' | ''>('');
  const [prodNameEn, setProdNameEn] = useState('');
  const [prodLocalName, setProdLocalName] = useState('');
  const [localManuallyEdited, setLocalManuallyEdited] = useState(false);
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [brand, setBrand] = useState('Samsung');
  const [customBrand, setCustomBrand] = useState('');
  const [model, setModel] = useState('');
  const [productCode, setProductCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [imei1, setImei1] = useState('');
  const [ram, setRam] = useState('');
  const [customRam, setCustomRam] = useState('');
  const [storage, setStorage] = useState('');
  const [customStorage, setCustomStorage] = useState('');
  const [color, setColor] = useState('');
  const [customColor, setCustomColor] = useState('');
  const [subCategory, setSubCategory] = useState('LCD / Display');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [priceCodeInput, setPriceCodeInput] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [watchStockQty, setWatchStockQty] = useState('0');
  const [repairingStockQty, setRepairingStockQty] = useState('0');
  const [noStockServiceWork, setNoStockServiceWork] = useState(false);
  const [noStockWorkKind, setNoStockWorkKind] = useState<NoStockWorkKind>('no_stock_item');
  const [noStockTargetCategory, setNoStockTargetCategory] = useState<NoStockTargetCategory>('normal');
  const [minStockAlert, setMinStockAlert] = useState('2');
  const [supplierName, setSupplierName] = useState('');
  const [warrantyPeriod, setWarrantyPeriod] = useState(erpStore.settings.defaultWarrantyPeriod || '1 Year');
  const [description, setDescription] = useState('');
  const [histBarcodes, setHistBarcodes] = useState('');
  const [histNames, setHistNames] = useState('');
  const [showAdvancedMeta, setShowAdvancedMeta] = useState(false);
  const [showAddSubCat, setShowAddSubCat] = useState(false);
  const [newAccessorySubCat, setNewAccessorySubCat] = useState('');
  const [rowLimit, setRowLimit] = useState<number>(() => {
    const savedLimit = Number(initialSavedInventoryState?.extra?.rowLimit || 0);
    return savedLimit >= 100 ? savedLimit : 100;
  });
  const managedColors = erpStore.getMobileColors();
  const managedBrands = erpStore.getMobileBrands();
  const managedAccessorySubCategories = erpStore.getAccessorySubCategories();
  const supplierOptions = useMemo(
    () =>
      Array.from(
        new Set(
          erpStore.parties
            .filter((p) => !p.isDeleted && (p.type === 'supplier' || p.type === 'both') && p.name.trim())
            .map((p) => p.name.trim())
        )
      ),
    [erpStore.storeVersion, erpStore.parties]
  );

  // Quick Unified Barcode Print Modal State
  const stockMasterTableRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const modalInitialSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const prevModalOpenRef = useRef(false);
  const addFormBodyRef = useRef<HTMLDivElement>(null);
  const addNameInputRef = useRef<HTMLInputElement>(null);
  const addModelInputRef = useRef<HTMLInputElement>(null);
  const lastAutoFilledBrandRef = useRef<string>('');
  const [printLabelItem, setPrintLabelItem] = useState<UnifiedStickerItem | null>(null);

  // Soft Delete Confirmation Modal State
  const [archiveTarget, setArchiveTarget] = useState<{
    module: 'mobile' | 'watch' | 'accessory';
    id: string;
    label: string;
  } | null>(null);
  const [archiveReason, setArchiveReason] = useState('');

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else if (!next && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe fallback inside sandboxed iframes — fixed 100vw x 100dvh full-screen CSS mode still applies
    }
  };

  const currentModalFormSnapshot = useMemo(
    () => ({
      catType,
      deviceType,
      prodNameEn,
      prodLocalName,
      brand,
      customBrand,
      model,
      productCode,
      barcode,
      imei1,
      ram,
      customRam,
      storage,
      customStorage,
      color,
      customColor,
      subCategory,
      purchasePrice,
      priceCodeInput,
      sellingPrice,
      mrp,
      watchStockQty,
      repairingStockQty,
      noStockServiceWork,
      minStockAlert,
      supplierName,
      warrantyPeriod,
      description,
      histBarcodes,
      histNames,
    }),
    [
      catType,
      deviceType,
      prodNameEn,
      prodLocalName,
      brand,
      customBrand,
      model,
      productCode,
      barcode,
      imei1,
      ram,
      customRam,
      storage,
      customStorage,
      color,
      customColor,
      subCategory,
      purchasePrice,
      priceCodeInput,
      sellingPrice,
      mrp,
      watchStockQty,
      repairingStockQty,
      noStockServiceWork,
      minStockAlert,
      supplierName,
      warrantyPeriod,
      description,
      histBarcodes,
      histNames,
    ]
  );

  useEffect(() => {
    if (modalOpen && !prevModalOpenRef.current) {
      modalInitialSnapshotRef.current = { ...currentModalFormSnapshot };
    } else if (!modalOpen) {
      modalInitialSnapshotRef.current = null;
    }
    prevModalOpenRef.current = modalOpen;
  }, [modalOpen]);

  const isProductModalDirty = Boolean(
    modalOpen &&
      modalInitialSnapshotRef.current &&
      hasFormSnapshotChanged(currentModalFormSnapshot, modalInitialSnapshotRef.current)
  );

  const isArchiveModalDirty = Boolean(archiveTarget && archiveReason.trim().length > 0);

  const openedFromRepairingRef = useRef(false);

  const returnToRepairingCallerIfNeeded = () => {
    if (openedFromRepairingRef.current && onReturnAfterRepairingModal) {
      openedFromRepairingRef.current = false;
      onReturnAfterRepairingModal();
    }
  };

  const { requestClose: requestCloseProductModal } = useDirtyCloseGuard({
    isOpen: modalOpen,
    isDirty: isProductModalDirty,
    onClose: () => {
      setModalOpen(false);
      returnToRepairingCallerIfNeeded();
    },
    enableEscape: true,
  });

  const { requestClose: requestCloseArchiveModal } = useDirtyCloseGuard({
    isOpen: Boolean(archiveTarget),
    isDirty: isArchiveModalDirty,
    onClose: () => {
      setArchiveTarget(null);
      setArchiveReason('');
    },
    enableEscape: true,
  });

  // Step-by-step Back / Escape handler: unwind open modals, item details & fullscreen one step at a time
  const handleInternalStepBack = (): boolean => {
    if (pendingEditRequest) {
      setPendingEditRequest(null);
      returnToRepairingCallerIfNeeded();
      return true;
    }
    if (printLabelItem) {
      setPrintLabelItem(null);
      returnToRepairingCallerIfNeeded();
      return true;
    }
    if (batchBarcodeQueue) {
      setBatchBarcodeQueue(null);
      return true;
    }
    if (archiveTarget) {
      requestCloseArchiveModal();
      return true;
    }
    if (modalOpen) {
      requestCloseProductModal();
      return true;
    }
    if (detailsTarget) {
      setDetailsTarget(null);
      return true;
    }
    if (mobileDetailOpen) {
      setMobileDetailOpen(false);
      return true;
    }
    if (expensePanelModalOpen) {
      setExpensePanelModalOpen(false);
      return true;
    }
    if (isFullscreen) {
      void toggleFullscreen();
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!registerStepBack) return;
    registerStepBack(handleInternalStepBack);
    return () => registerStepBack(null);
  });

  const handleConfirmArchive = () => {
    if (!archiveTarget) return;
    setFeedback(null);
    if (!archiveReason.trim()) {
      setFeedback({ type: 'err', text: 'Please enter a reason to archive this product.' });
      return;
    }
    try {
      erpStore.softDeleteProduct(
        archiveTarget.module,
        archiveTarget.id,
        archiveReason.trim(),
        currentUser.name,
        currentUser.role
      );
      setFeedback({
        type: 'ok',
        text: `"${archiveTarget.label}" moved to Data Recovery archive cleanly.`,
      });
      setArchiveTarget(null);
      setArchiveReason('');
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message || 'Archive failed.' });
    }
  };

  // Enforce branch-wise RBAC strictly
  const lockedBranchId = erpStore.getLockedBranchIdForUser(currentUser);
  const authorizedBranches = useMemo(
    () => erpStore.getAuthorizedBranches(currentUser),
    [erpStore.storeVersion, erpStore.branches, currentUser]
  );
  const authorizedBranchIds = useMemo(
    () => authorizedBranches.map((b) => b.id),
    [authorizedBranches]
  );
  const canSwitchBranches = isAdmin || (!lockedBranchId && authorizedBranches.length > 1);

  const prevGlobalBranchIdRef = useRef(erpStore.activeBranchId);
  useEffect(() => {
    if (lockedBranchId) {
      if (branchFilter !== lockedBranchId) {
        setBranchFilter(lockedBranchId);
      }
      prevGlobalBranchIdRef.current = erpStore.activeBranchId;
      return;
    }
    if (prevGlobalBranchIdRef.current !== erpStore.activeBranchId) {
      prevGlobalBranchIdRef.current = erpStore.activeBranchId;
      setBranchFilter('ACTIVE');
      return;
    }
    if (
      branchFilter !== 'ACTIVE' &&
      branchFilter !== 'ALL' &&
      !authorizedBranchIds.includes(branchFilter)
    ) {
      setBranchFilter('ACTIVE');
    }
  }, [erpStore.activeBranchId, lockedBranchId, branchFilter, authorizedBranchIds]);

  const effectiveSelectedBranchId = useMemo(() => {
    if (lockedBranchId) return lockedBranchId;
    if (branchFilter === 'ALL') return isAdmin ? 'ALL' : authorizedBranchIds[0] || erpStore.getDefaultBranchId(currentUser.branchId);
    if (branchFilter !== 'ACTIVE') {
      if (isAdmin || authorizedBranchIds.includes(branchFilter)) return branchFilter;
      return authorizedBranchIds[0] || erpStore.getDefaultBranchId(currentUser.branchId);
    }
    if (erpStore.activeBranchId === 'ALL') {
      return isAdmin ? 'ALL' : authorizedBranchIds[0] || erpStore.getDefaultBranchId(currentUser.branchId);
    }
    return erpStore.activeBranchId || authorizedBranchIds[0] || erpStore.getDefaultBranchId(currentUser.branchId);
  }, [lockedBranchId, branchFilter, isAdmin, authorizedBranchIds, erpStore.activeBranchId, currentUser.branchId]);

  useEffect(() => {
    const dirty = isProductModalDirty || isArchiveModalDirty;
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [isProductModalDirty, isArchiveModalDirty, onDirtyChange]);

  // Consolidated One-Product-One-Row Stock Master with automatic ledger calculation (read-only, zero DB mutation)
  const allConsolidatedProducts = useMemo(() => {
    return buildConsolidatedStockMaster({
      mobiles: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      purchases: erpStore.purchases,
      sales: erpStore.sales,
      salesReturns: erpStore.salesReturns,
      purchaseReturns: erpStore.purchaseReturns,
      stockAdjustments: erpStore.stockAdjustments,
      stockBatches: erpStore.stockBatches,
      branches: erpStore.branches,
      customAccessorySubCategories: managedAccessorySubCategories,
      priceCodeMapping: priceMap,
      allowedBranchIds: authorizedBranchIds,
      selectedBranchId: effectiveSelectedBranchId,
      defaultBranchId:
        erpStore.branches.find((b) => !b.isDeleted)?.id || erpStore.branches[0]?.id || '',
    });
  }, [
    erpStore.storeVersion,
    erpStore.mobilePhones,
    erpStore.watches,
    erpStore.accessories,
    erpStore.purchases,
    erpStore.sales,
    erpStore.salesReturns,
    erpStore.purchaseReturns,
    erpStore.stockAdjustments,
    erpStore.stockBatches,
    erpStore.branches,
    managedAccessorySubCategories,
    priceMap,
    authorizedBranchIds,
    effectiveSelectedBranchId,
    currentUser.branchId,
  ]);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    allConsolidatedProducts.forEach((p) => {
      if (p.brand && p.brand !== '-') set.add(p.brand);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allConsolidatedProducts]);

  const kpiSummary = useMemo(() => {
    let totalProducts = 0;
    let totalAvailableQty = 0;
    let totalPurchasedQty = 0;
    let totalSoldQty = 0;
    let lowStockCount = 0;
    let zeroStockCount = 0;
    let damagedCount = 0;
    let mobileUnits = 0;
    let watchUnits = 0;
    let generalAccUnits = 0;
    let serviceUnits = 0;
    let totalStockValue = 0;

    for (const p of allConsolidatedProducts) {
      totalProducts += 1;
      totalPurchasedQty += p.totalPurchasedQty;
      totalSoldQty += p.totalSoldQty;
      if (!p.noStockServiceWork) {
        totalAvailableQty += p.availableStockQty;
        totalStockValue += canViewCost ? p.totalStockCostValue : p.totalStockRetailValue;
        if (p.statusLabel === 'Low Stock') lowStockCount += 1;
        if (p.availableStockQty <= 0) zeroStockCount += 1;
      }
      if (p.hasDamagedUnits) damagedCount += p.damagedCount;
      if (p.kind === 'mobile') mobileUnits += p.availableStockQty;
      else if (p.kind === 'watch') watchUnits += p.availableStockQty;
      else if (p.kind === 'normal_stock') generalAccUnits += p.availableStockQty;
      else if (p.kind === 'service' && !p.noStockServiceWork) serviceUnits += p.availableStockQty;
    }

    return {
      totalProducts,
      totalAvailableQty,
      totalPurchasedQty,
      totalSoldQty,
      lowStockCount,
      zeroStockCount,
      damagedCount,
      mobileUnits,
      watchUnits,
      generalAccUnits,
      serviceUnits,
      totalStockValue: Number(totalStockValue.toFixed(2)),
    };
  }, [allConsolidatedProducts, canViewCost]);

  const filteredProducts = useMemo(() => {
    const list = allConsolidatedProducts.filter((p) => {
      // Category / tab filter
      const isNormalNoStock = Boolean(p.noStockServiceWork && p.noStockTargetCategory === 'normal');
      if (activeTab === 'mobiles' && p.kind !== 'mobile' && !isNormalNoStock) return false;
      if (activeTab === 'watches' && p.kind !== 'watch' && !isNormalNoStock) return false;
      if (activeTab === 'general_accessories' && p.kind !== 'normal_stock' && !isNormalNoStock) return false;
      if (activeTab === 'service' && p.kind !== 'service') return false;
      if (activeTab === 'low_stock' && (p.noStockServiceWork || p.statusLabel !== 'Low Stock')) return false;
      if (activeTab === 'zero_stock' && (p.noStockServiceWork || p.availableStockQty > 0)) return false;
      if (activeTab === 'damaged' && !p.hasDamagedUnits) return false;
      if (activeTab === 'imei_records' && p.kind !== 'mobile') return false;

      // Brand filter
      if (brandFilter !== 'ALL' && p.brand.toLowerCase() !== brandFilter.toLowerCase()) return false;

      // Stock status filter
      if (stockFilter === 'no_stock_work' && !p.noStockServiceWork) return false;
      if (stockFilter === 'available' && (p.noStockServiceWork || p.availableStockQty <= 0)) return false;
      if (stockFilter === 'low' && (p.noStockServiceWork || p.statusLabel !== 'Low Stock')) return false;
      if (stockFilter === 'zero' && (p.noStockServiceWork || p.availableStockQty > 0)) return false;

      // Fast multi-field search
      return matchesStockMasterSearch(p, search);
    });

    list.sort((a, b) => {
      if (sortBy === 'recent') {
        const tA = a.latestCreatedAt || '';
        const tB = b.latestCreatedAt || '';
        if (tA !== tB) return tB.localeCompare(tA);
        return b.uid.localeCompare(a.uid);
      }
      if (sortBy === 'name_asc') return a.productName.localeCompare(b.productName);
      if (sortBy === 'code_asc') return a.itemCode.localeCompare(b.itemCode);
      if (sortBy === 'qty_asc') return a.availableStockQty - b.availableStockQty;
      if (sortBy === 'qty_desc') return b.availableStockQty - a.availableStockQty;
      const catCmp = a.category.localeCompare(b.category);
      return catCmp !== 0 ? catCmp : a.productName.localeCompare(b.productName);
    });

    return list;
  }, [allConsolidatedProducts, activeTab, brandFilter, stockFilter, search, sortBy]);

  const totalFilteredRows = filteredProducts.length;
  const visibleProducts = useMemo(() => filteredProducts.slice(0, rowLimit), [filteredProducts, rowLimit]);

  // Keep selected product synchronized cleanly
  const selectedProduct: ConsolidatedStockProduct | null = useMemo(() => {
    if (filteredProducts.length === 0) return null;
    if (selectedUid) {
      const exact = filteredProducts.find((p) => p.uid === selectedUid);
      if (exact) return exact;
    }
    return filteredProducts[0];
  }, [filteredProducts, selectedUid]);

  useEffect(() => {
    if (selectedProduct && selectedProduct.uid !== selectedUid) {
      setSelectedUid(selectedProduct.uid);
    }
  }, [selectedProduct?.uid]);

  useEffect(() => {
    if (selectedProduct && historyTab === 'imeis' && selectedProduct.imeiUnits.length === 0) {
      setHistoryTab('purchases');
    }
  }, [selectedProduct?.uid, selectedProduct?.imeiUnits.length, historyTab]);

  // Build UnifiedStickerItem preserving EXISTING barcode + BOTH English and Arabic names
  const buildProductSticker = (p: ConsolidatedStockProduct): UnifiedStickerItem => {
    const targetBranchId =
      p.branchId && p.branchId !== 'ALL'
        ? p.branchId
        : effectiveSelectedBranchId !== 'ALL'
        ? effectiveSelectedBranchId
        : erpStore.getDefaultBranchId(currentUser.branchId);
    return buildUnifiedStickerItem(
      {
        id: p.primaryItemId,
        branchId: targetBranchId,
        branchName: p.branchId && p.branchId !== 'ALL' ? p.branchName : undefined,
        nameEn: p.englishName,
        localName: p.arabicName,
        ram: p.ram,
        storage: p.storage,
        itemCode: p.itemCode !== '-' ? p.itemCode : undefined,
        barcode: p.barcode !== '-' ? p.barcode : p.itemCode,
        purchasePrice: p.purchaseCost,
        priceCode: p.costCode,
        sellingPrice: p.sellingPrice,
        barcodePrintPrice: p.barcodePrintPrice,
        color: p.color,
        warrantyPeriod: p.warrantyPeriod,
      },
      priceMap
    );
  };

  const handleOpenSingleBarcodePrint = (p: ConsolidatedStockProduct, copies = 1) => {
    setSinglePrintCopies(Math.max(1, copies));
    setPrintLabelItem(buildProductSticker(p));
  };

  const handleOpenBatchBarcodePrint = (targets: ConsolidatedStockProduct[]) => {
    if (targets.length === 0) {
      setFeedback({ type: 'err', text: t('Select at least one product to print barcodes.') });
      return;
    }
    const queue: BatchBarcodeQueueItem[] = targets.map((p) => ({
      uid: p.uid,
      sticker: buildProductSticker(p),
      availableStock: p.availableStockQty,
      copies: 1,
    }));
    setBatchBarcodeQueue(queue);
  };

  const toggleBarcodeCheckbox = (uid: string) => {
    setSelectedForBarcode((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const allChecked =
      visibleProducts.length > 0 && visibleProducts.every((p) => selectedForBarcode.has(p.uid));
    setSelectedForBarcode((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        visibleProducts.forEach((p) => next.delete(p.uid));
      } else {
        visibleProducts.forEach((p) => next.add(p.uid));
      }
      return next;
    });
  };

  const checkedProducts = useMemo(
    () => filteredProducts.filter((p) => selectedForBarcode.has(p.uid)),
    [filteredProducts, selectedForBarcode]
  );

  // Real Excel (.xlsx) Export respecting role permissions (never leaks cost when !canViewCost)
  const handleExportExcel = () => {
    if (filteredProducts.length === 0) {
      setFeedback({ type: 'err', text: t('No products available to export.') });
      return;
    }
    try {
      const rows = filteredProducts.map((p, idx) => {
        const base: Record<string, string | number> = {
          '#': idx + 1,
          'Product Name': p.productName,
          'English Name': p.englishName,
          'Arabic Name': p.arabicName,
          'Item Code': p.itemCode,
          'Barcode': p.barcode,
          'Brand': p.brand,
          'Category': p.category,
          'Branch': p.branchName,
          'Opening Stock': p.openingStockQty,
          'Total Purchased': p.totalPurchasedQty,
          'Total Sold': p.totalSoldQty,
          'Sales Return': p.salesReturnQty,
          'Purchase Return': p.purchaseReturnQty,
          'Available Stock': p.availableStockQty,
          'Status': p.statusLabel,
        };
        if (canViewCost) {
          base[`Purchase Cost (${normalizeCurrencyCode(erpStore.settings?.currency)})`]  = p.purchaseCost;
          base[`Avg Purchase Cost (${normalizeCurrencyCode(erpStore.settings?.currency)})`]  = p.averagePurchaseCost;
        }
        if (canViewSelling) {
          base[`Selling Price (${normalizeCurrencyCode(erpStore.settings?.currency)})`]  = p.sellingPrice;
        }
        base[canViewCost ? 'Stock Value (Cost QAR)' : 'Stock Value (Retail QAR)'] = canViewCost
          ? p.totalStockCostValue
          : p.totalStockRetailValue;
        return base;
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Stock Master');
      const branchSlug =
        effectiveSelectedBranchId === 'ALL'
          ? 'All-Branches'
          : erpStore.getBranchName(effectiveSelectedBranchId).replace(/[^a-zA-Z0-9_-]+/g, '-');
      XLSX.writeFile(wb, `Stock-Master-${branchSlug}-${getQatarTodayYmd()}.xlsx`);
      setFeedback({
        type: 'ok',
        text: t('Exported {count} consolidated products to Excel (.xlsx).', { count: filteredProducts.length }),
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Excel export failed.') });
    }
  };

  const filteredPrintTotals = useMemo(() => {
    let opening = 0;
    let purchased = 0;
    let sold = 0;
    let returned = 0;
    let available = 0;
    let totalValue = 0;
    for (const p of filteredProducts) {
      opening += p.openingStockQty;
      purchased += p.totalPurchasedQty;
      sold += p.totalSoldQty;
      returned += p.returnedQty;
      if (!p.noStockServiceWork) {
        available += p.availableStockQty;
        totalValue += canViewCost ? p.totalStockCostValue : p.totalStockRetailValue;
      }
    }
    return {
      opening,
      purchased,
      sold,
      returned,
      available,
      totalValue: Number(totalValue.toFixed(2)),
    };
  }, [filteredProducts, canViewCost]);

  const handlePrintStockReport = () => {
    if (!stockMasterTableRef.current) return;
    const branchSlug =
      effectiveSelectedBranchId === 'ALL'
        ? 'All-Branches'
        : erpStore.getBranchName(effectiveSelectedBranchId).replace(/[^a-zA-Z0-9_-]+/g, '-');
    printElementInHiddenIframe(stockMasterTableRef.current, {
      title: `Stock-Master-${branchSlug}-${getQatarTodayYmd()}`,
      pageCss: 'size: A4 landscape; margin: 8mm;',
      dir,
    });
  };

  const handleCopyBarcode = async (code: string) => {
    if (!code || code === '-') return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedBarcode(true);
      window.setTimeout(() => setCopiedBarcode(false), 1600);
    } catch {
      // ignore clipboard denial
    }
  };

  const inventoryViewKey = buildBranchViewKey(effectiveSelectedBranchId, `inventory:${initialTab}`);
  const isAnyInventoryOverlayOpen = Boolean(
    modalOpen || detailsTarget || printLabelItem || batchBarcodeQueue || archiveTarget
  );

  const {
    captureItemPosition: captureInventoryRowPosition,
    handleContainerScroll: handleInventoryScroll,
    handleListKeyDown: handleRestoredListKeyDown,
  } = useListFocusScrollRestore({
    viewKey: inventoryViewKey,
    items: visibleProducts,
    getItemKey: (p) => p.uid,
    containerRef: listScrollRef,
    controlledSelectedKey: selectedProduct?.uid ?? selectedUid,
    onSelectedKeyChange: (nextKey) => setSelectedUid(nextKey),
    onActivateItem: (p) => {
      setDetailsTarget({ itemId: p.primaryItemId, module: p.detailModule, readOnly: true });
    },
    isOverlayOpen: isAnyInventoryOverlayOpen,
  });

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    handleRestoredListKeyDown(e);
  };

  const openAddModal = (overrideCat?: InventoryItemType) => {
    const activeBrId = erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId;
    const defaultCat: InventoryItemType =
      overrideCat ||
      (activeTab === 'watches'
        ? 'watch'
        : activeTab === 'mobiles'
        ? 'mobile'
        : activeTab === 'general_accessories'
        ? 'normal_stock'
        : activeTab === 'service'
        ? 'service'
        : 'mobile');
    setEditingId(undefined);
    setEditingDocId(undefined);
    setEditingSourceIds([]);
    setEditingBranchId(undefined);
    setOriginalEditCode('');
    setOriginalEditBarcode('');
    setCatType(defaultCat);
    setDeviceType('');
    setProdNameEn('');
    setProdLocalName('');
    setLocalManuallyEdited(false);
    setCodeManuallyEdited(false);
    lastAutoFilledBrandRef.current = '';
    setBrand(
      defaultCat === 'watch'
        ? WATCH_BRAND_PRESETS[0]
        : defaultCat === 'normal_stock' || defaultCat === 'no_stock_service'
        ? ''
        : managedBrands[0] || 'Samsung'
    );
    setCustomBrand('');
    setModel('');
    setProductCode('');
    setBarcode(erpStore.generateUniqueBranchBarcode(activeBrId));
    setImei1('');
    setRam('');
    setCustomRam('');
    setStorage('');
    setCustomStorage('');
    setColor('');
    setCustomColor('');
    setShowAddSubCat(false);
    setNewAccessorySubCat('');
    setSubCategory(
      defaultCat === 'service'
        ? 'LCD / Display'
        : defaultCat === 'normal_stock'
        ? managedAccessorySubCategories[0] || 'Mobile Cover'
        : defaultCat === 'no_stock_service'
        ? 'No Stock Item'
        : 'Spare Parts'
    );
    setPurchasePrice('');
    setPriceCodeInput('');
    setSellingPrice('');
    setMrp('');
    setWatchStockQty('0');
    setRepairingStockQty('0');
    setNoStockServiceWork(defaultCat === 'no_stock_service');
    setNoStockWorkKind(defaultCat === 'service' ? 'service_work' : 'no_stock_item');
    setNoStockTargetCategory(defaultCat === 'service' ? 'repairing' : 'normal');
    setMinStockAlert(
      defaultCat === 'no_stock_service'
        ? '0'
        : String(erpStore.settings.lowStockThresholdDefault || (defaultCat === 'service' ? 3 : 2))
    );
    setSupplierName('');
    setWarrantyPeriod(
      defaultCat === 'service' || defaultCat === 'no_stock_service'
        ? '30 Days'
        : defaultCat === 'normal_stock'
        ? 'No Warranty'
        : erpStore.settings.defaultWarrantyPeriod || '1 Year'
    );
    setDescription('');
    setHistBarcodes('');
    setHistNames('');
    setFeedback(null);
    setModalOpen(true);
  };

  // Mandatory password-verified request before entering Edit Mode (F2 or Edit button)
  const requestEditModalWithPassword = (
    type: InventoryItemType,
    item: any,
    sourceItemIds?: string[],
    branchId?: string
  ) => {
    if (!item || isReadOnly) return;
    setPendingEditRequest({ type, item, sourceItemIds, branchId });
  };

  // Opening Edit MUST NEVER run duplicate validation checks — populate all existing fields cleanly & open immediately
  const openEditModal = (
    type: InventoryItemType,
    item: any,
    sourceItemIds?: string[],
    branchId?: string
  ) => {
    if (!item) return;
    const resolvedExcludeIds = Array.from(
      new Set([item.id, item.docId, ...(sourceItemIds || [])].filter(Boolean) as string[])
    );
    const existingCode = (item.productCode || item.itemCode || item.sku || '').trim();
    const existingBar = (item.barcode || '').trim();
    setEditingId(item.id);
    setEditingDocId(item.docId || undefined);
    setEditingSourceIds(resolvedExcludeIds);
    setEditingBranchId(branchId || item.branchId || undefined);
    setOriginalEditCode(existingCode);
    setOriginalEditBarcode(existingBar);
    const itemCatLow = (item.category || '').trim().toLowerCase();
    const isDedicatedNoStock =
      type === 'no_stock_service' ||
      (Boolean(item.noStockServiceWork) &&
        (itemCatLow === 'no stock service' ||
          itemCatLow === 'no stock item' ||
          itemCatLow === 'no stock service work' ||
          Boolean(item.noStockTargetCategory)));
    const isLegacyOrGeneralAcc =
      !isDedicatedNoStock &&
      (type === 'normal_stock' ||
        (type === 'service' && isGeneralAccessoryItem(item, managedAccessorySubCategories)));
    const normalizedCat: InventoryItemType = isDedicatedNoStock
      ? 'no_stock_service'
      : isLegacyOrGeneralAcc
      ? 'normal_stock'
      : type;
    setCatType(normalizedCat);
    setDeviceType(
      normalizedCat === 'watch' || normalizedCat === 'normal_stock' || normalizedCat === 'no_stock_service'
        ? ''
        : item.deviceType === 'Android' || item.deviceType === 'Keypad' || item.deviceType === 'iPhone'
        ? item.deviceType
        : ''
    );
    const baseName = item.nameEn || `${item.brand || ''} ${item.model || ''}`.trim();
    setProdNameEn(baseName);
    const localAuto = resolveTranslatedName(baseName, effectiveLocalLang, item.translations, item.localName || item.nameSecondary);
    setProdLocalName(localAuto);
    setLocalManuallyEdited(false);
    lastAutoFilledBrandRef.current = '';
    if (normalizedCat === 'no_stock_service') {
      setBrand('');
      setCustomBrand('');
    } else if (normalizedCat === 'normal_stock') {
      const existingBrand = String(item.brand || '').trim();
      if (existingBrand) {
        const matchedBrand = managedBrands.find((b) => b.toLowerCase() === existingBrand.toLowerCase());
        if (matchedBrand) {
          setBrand(matchedBrand);
          setCustomBrand('');
        } else {
          setBrand('__OTHER__');
          setCustomBrand(existingBrand);
        }
      } else {
        setBrand('');
        setCustomBrand('');
      }
    } else {
      const brandPool = normalizedCat === 'watch' ? WATCH_BRAND_PRESETS : managedBrands;
      const matchedBrand = item.brand
        ? brandPool.find((b) => b.toLowerCase() === String(item.brand).toLowerCase())
        : undefined;
      if (matchedBrand) {
        setBrand(matchedBrand);
        setCustomBrand('');
      } else if (item.brand) {
        setBrand('__OTHER__');
        setCustomBrand(item.brand);
      } else {
        setBrand(brandPool[0] || 'Samsung');
        setCustomBrand('');
      }
    }
    setModel(item.model || '');
    setProductCode(item.productCode || item.itemCode || item.sku || '');
    setCodeManuallyEdited(Boolean(item.productCode || item.itemCode || item.sku));
    const safeExistingBar =
      existingBar && !erpStore.isLikelyImei(existingBar, item.imei1, item.imei2, type === 'mobile')
        ? existingBar
        : erpStore.generateUniqueBranchBarcode(branchId || item.branchId || editingTargetBranchId);
    setBarcode(safeExistingBar);
    setImei1(type === 'mobile' ? item.imei1 || '' : '');
    const ramPresets = ['2GB', '3GB', '4GB', '6GB', '8GB', '12GB', '16GB'];
    const storagePresets = ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'];
    const rVal = (item.ram || '').trim();
    const rawStorage = (item.storage || '').trim();
    const sVal = rawStorage && rawStorage.toLowerCase() !== 'standard' ? rawStorage : '';
    if (!rVal || rVal.toLowerCase() === 'none') {
      setRam('');
      setCustomRam('');
    } else if (ramPresets.includes(rVal)) {
      setRam(rVal);
      setCustomRam('');
    } else {
      setRam('__MANUAL__');
      setCustomRam(rVal);
    }
    if (!sVal || sVal.toLowerCase() === 'none') {
      setStorage('');
      setCustomStorage('');
    } else if (storagePresets.includes(sVal)) {
      setStorage(sVal);
      setCustomStorage('');
    } else {
      setStorage('__MANUAL__');
      setCustomStorage(sVal);
    }
    const itemColor = cleanDisplayColor(item.color);
    if (itemColor && !managedColors.some((c) => c.toLowerCase() === itemColor.toLowerCase())) {
      setColor('__CUSTOM__');
      setCustomColor(itemColor);
    } else {
      setColor(itemColor);
      setCustomColor('');
    }
    setShowAddSubCat(false);
    setNewAccessorySubCat('');
    setSubCategory(
      normalizedCat === 'normal_stock'
        ? normalizeGeneralAccessorySubCategoryLabel(item.category)
        : normalizedCat === 'no_stock_service'
        ? 'No Stock Service'
        : item.category || (normalizedCat === 'service' ? 'LCD / Display' : 'Spare Parts')
    );
    const purVal = Number(item.purchasePrice) || 0;
    setPurchasePrice(purVal > 0 ? String(purVal) : '');
    setPriceCodeInput(
      item.priceCode ||
        item.costCode ||
        (purVal > 0 ? erpStore.generatePriceCodeForCost(purVal).priceCode : '')
    );
    setSellingPrice(String(item.sellingPrice || 0));
    const independentBarcodePrice = item.barcodePrintPrice ?? item.mrp;
    setMrp(independentBarcodePrice !== undefined ? String(independentBarcodePrice) : '');
    setWatchStockQty(normalizedCat === 'watch' ? String(Math.max(0, Number(item.stock) || 0)) : '0');
    setRepairingStockQty(normalizedCat === 'service' || normalizedCat === 'normal_stock' ? String(Math.max(0, Number(item.stock) || 0)) : '0');
    setNoStockServiceWork(
      normalizedCat === 'normal_stock'
        ? false
        : normalizedCat === 'no_stock_service'
        ? true
        : isNoStockServiceCategory(item.category, item.noStockServiceWork)
    );
    const resolvedEditTarget: NoStockTargetCategory =
      normalizedCat === 'no_stock_service' || isNoStockServiceCategory(item.category, item.noStockServiceWork)
        ? resolveNoStockTargetCategory(item)
        : 'normal';
    setNoStockTargetCategory(resolvedEditTarget);
    setNoStockWorkKind(
      item.noStockWorkKind || (resolvedEditTarget === 'repairing' ? 'service_work' : 'no_stock_item')
    );
    setMinStockAlert(String(item.minStockAlert ?? 2));
    setSupplierName(item.supplierName || '');
    setWarrantyPeriod(item.warrantyPeriod || (normalizedCat === 'service' || normalizedCat === 'no_stock_service' ? '30 Days' : normalizedCat === 'normal_stock' ? 'No Warranty' : '1 Year'));
    setDescription(item.description || '');
    setHistBarcodes(Array.isArray(item.historicalBarcodes) ? item.historicalBarcodes.join(', ') : '');
    setHistNames(Array.isArray(item.historicalNames) ? item.historicalNames.join(', ') : '');
    setFeedback(null);
    setModalOpen(true);
  };

  useEffect(() => {
    if (!pendingRepairingAction || isReadOnly) return;
    if (pendingRepairingAction.mode === 'add_repairing') {
      openedFromRepairingRef.current = true;
      setActiveTab('service');
      openAddModal('service');
      onConsumedPendingAction?.();
    } else if (pendingRepairingAction.mode === 'edit_repairing') {
      const target = erpStore.accessories.find((a) => !a.isDeleted && a.id === pendingRepairingAction.itemId);
      setActiveTab('service');
      if (target) {
        openedFromRepairingRef.current = true;
        requestEditModalWithPassword('service', target, [target.id], target.branchId);
      } else {
        openedFromRepairingRef.current = false;
        onReturnAfterRepairingModal?.();
      }
      onConsumedPendingAction?.();
    }
  }, [pendingRepairingAction, isReadOnly]);

  // Keyboard shortcuts: F2 Edit, F7 Barcode Print, F8 Print Stock Report
  useEffect(() => {
    const handleInventoryHotkeys = (e: KeyboardEvent) => {
      if (modalOpen || printLabelItem || batchBarcodeQueue || archiveTarget || detailsTarget || pendingEditRequest) return;
      if (e.key === 'F2') {
        if (isReadOnly) return;
        const targetProd = selectedProduct || visibleProducts[0];
        if (!targetProd) return;
        e.preventDefault();
        requestEditModalWithPassword(targetProd.kind, targetProd.primaryRaw, targetProd.sourceItemIds, targetProd.branchId);
      } else if (e.key === 'F7') {
        const targetProd = selectedProduct || visibleProducts[0];
        if (!targetProd) return;
        e.preventDefault();
        e.stopPropagation();
        setPrintLabelItem(buildProductSticker(targetProd));
      } else if (e.key === 'F8') {
        e.preventDefault();
        e.stopPropagation();
        handlePrintStockReport();
      }
    };
    window.addEventListener('keydown', handleInventoryHotkeys);
    return () => window.removeEventListener('keydown', handleInventoryHotkeys);
  }, [
    isReadOnly,
    modalOpen,
    printLabelItem,
    batchBarcodeQueue,
    archiveTarget,
    detailsTarget,
    pendingEditRequest,
    selectedProduct,
    visibleProducts,
  ]);

  const editingExcludeIds = useMemo(() => {
    if (!editingId) return undefined;
    return Array.from(
      new Set([editingId, ...(editingDocId ? [editingDocId] : []), ...editingSourceIds].filter(Boolean))
    );
  }, [editingId, editingDocId, editingSourceIds]);

  const editingTargetBranchId = useMemo(() => {
    if (editingBranchId && editingBranchId !== 'ALL' && editingBranchId !== 'ACTIVE') {
      return editingBranchId;
    }
    if (effectiveSelectedBranchId && effectiveSelectedBranchId !== 'ALL') {
      return effectiveSelectedBranchId;
    }
    return erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : undefined;
  }, [editingBranchId, effectiveSelectedBranchId]);

  // Strictly suppress false duplicate warnings while opening/editing an existing product with its own unchanged code
  const isDuplicateItemCodeWarning = useMemo(() => {
    const trimmed = productCode.trim();
    if (!trimmed) return false;
    if (editingId && originalEditCode && trimmed.toLowerCase() === originalEditCode.toLowerCase()) {
      return false;
    }
    return !erpStore.isItemCodeUnique(trimmed, editingExcludeIds, editingTargetBranchId);
  }, [productCode, editingId, originalEditCode, editingExcludeIds, editingTargetBranchId, erpStore.storeVersion]);

  const activeModalRamStorageSpec = useMemo(() => {
    const rVal = (ram === '__MANUAL__' ? customRam : ram).trim();
    const sVal = (storage === '__MANUAL__' ? customStorage : storage).trim();
    return formatRamStorageSpec(rVal, sVal);
  }, [ram, customRam, storage, customStorage]);

  const computeModalAutoItemCode = (
    nextName: string,
    opts?: { nextModel?: string; nextRam?: string; nextStorage?: string }
  ) => {
    const mVal = (opts?.nextModel ?? model).trim();
    const combined =
      catType === 'mobile' || catType === 'watch' || catType === 'service'
        ? combineProductAndModelName(nextName.trim(), mVal)
        : nextName.trim();
    if (!combined) return '';
    const rVal = catType === 'mobile' ? (opts?.nextRam ?? (ram === '__MANUAL__' ? customRam : ram)).trim() : '';
    const sVal =
      catType === 'mobile' ? (opts?.nextStorage ?? (storage === '__MANUAL__' ? customStorage : storage)).trim() : '';
    const variantFallback = [rVal, sVal].filter(Boolean).join(' ') || undefined;
    return erpStore.generateCleanItemCodeFromName(combined, editingId, editingTargetBranchId, variantFallback);
  };

  const syncModalLocalName = (nextName: string, nextModel?: string) => {
    const mVal = nextModel !== undefined ? nextModel : model;
    const combined = combineProductAndModelName(nextName, mVal);
    if (!localManuallyEdited) {
      setProdLocalName(buildAutoLocalProductName(nextName, mVal, effectiveLocalLang));
    } else if (extractNetworkTag(combined)) {
      setProdLocalName((prev) => syncNetworkTagInLocalName(prev, combined));
    }
  };

  const populateModalProductNameFromBrand = (selectedBrand: string, focusNameField = false) => {
    const cleanBrand = selectedBrand.trim();
    if (!cleanBrand || cleanBrand === '__OTHER__') return;
    const currentTrimmed = prodNameEn.trim();
    const canAutoFill =
      !currentTrimmed ||
      (Boolean(lastAutoFilledBrandRef.current) &&
        currentTrimmed.toLowerCase() === lastAutoFilledBrandRef.current.toLowerCase()) ||
      managedBrands.some((mb) => mb.toLowerCase() === currentTrimmed.toLowerCase());

    if (canAutoFill) {
      lastAutoFilledBrandRef.current = cleanBrand;
      setProdNameEn(cleanBrand);
      syncModalLocalName(cleanBrand, model);
      if (!codeManuallyEdited) {
        setProductCode(computeModalAutoItemCode(cleanBrand));
      }
    }
    if (focusNameField) {
      window.setTimeout(() => {
        const el = addNameInputRef.current;
        if (el) {
          el.focus();
          const len = el.value.length;
          try {
            el.setSelectionRange(len, len);
          } catch {
            // ignore
          }
        }
      }, 0);
    }
  };

  const handleModalToggleModelNetwork = (net: '4G' | '5G') => {
    const opposite = net === '5G' ? '4G' : '5G';
    const sameRegex = new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'i');
    const oppRegex = new RegExp(`(^|\\s)${opposite}(?=$|\\s)`, 'gi');
    let nextModel = model;
    if (sameRegex.test(model)) {
      nextModel = model.replace(new RegExp(`(^|\\s)${net}(?=$|\\s)`, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim();
    } else if (oppRegex.test(model)) {
      nextModel = model.replace(oppRegex, `$1${net}`).replace(/\s{2,}/g, ' ').trim();
    } else {
      nextModel = model.trim() ? `${model.trim()} ${net}` : net;
    }
    setModel(nextModel);
    if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
      setProductCode(computeModalAutoItemCode(prodNameEn, { nextModel }));
    }
    syncModalLocalName(prodNameEn, nextModel);
    addModelInputRef.current?.focus();
  };

  const modalCatalogCategory: CatalogCategoryKey =
    catType === 'mobile'
      ? 'mobile'
      : catType === 'watch'
      ? 'watch'
      : catType === 'normal_stock'
      ? 'general_accessories'
      : catType === 'no_stock_service'
      ? 'no_stock_service'
      : 'service';

  const modalPreviewBranchId =
    editingTargetBranchId ||
    (erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : erpStore.getDefaultBranchId());

  const modalLiveBrand =
    modalCatalogCategory === 'no_stock_service'
      ? ''
      : (brand === '__OTHER__' ? customBrand : brand).trim();
  const modalLiveRam =
    modalCatalogCategory === 'watch' ||
    modalCatalogCategory === 'general_accessories' ||
    modalCatalogCategory === 'no_stock_service'
      ? ''
      : (ram === '__MANUAL__' ? customRam : ram).trim();
  const modalLiveStorage =
    modalCatalogCategory === 'watch' ||
    modalCatalogCategory === 'general_accessories' ||
    modalCatalogCategory === 'no_stock_service'
      ? ''
      : (storage === '__MANUAL__' ? customStorage : storage).trim();

  const modalDuplicateAnalysis = useMemo(
    () =>
      analyzeCatalogDuplicatesAndMatches({
        branchId: modalPreviewBranchId,
        categoryType: modalCatalogCategory,
        nameEn: prodNameEn,
        brand: modalLiveBrand,
        model,
        ram: modalLiveRam,
        storage: modalLiveStorage,
        excludeIds: editingId ? editingExcludeIds : undefined,
      }),
    [
      modalPreviewBranchId,
      modalCatalogCategory,
      prodNameEn,
      modalLiveBrand,
      model,
      modalLiveRam,
      modalLiveStorage,
      editingId,
      editingExcludeIds,
      erpStore.storeVersion,
    ]
  );

  const handleSaveProduct = async (openBarcodeAfter = false) => {
    setFeedback(null);
    const mappedCategoryType: 'mobile' | 'watch' | 'general_accessories' | 'service' | 'no_stock_service' =
      catType === 'mobile'
        ? 'mobile'
        : catType === 'watch'
        ? 'watch'
        : catType === 'normal_stock'
        ? 'general_accessories'
        : catType === 'no_stock_service'
        ? 'no_stock_service'
        : 'service';
    const isWatch = mappedCategoryType === 'watch';
    const isGeneralAcc = mappedCategoryType === 'general_accessories';
    const isNoStockCat = mappedCategoryType === 'no_stock_service';
    const isServiceNoStock = isNoStockCat || (mappedCategoryType === 'service' && isNoStockServiceCategory(subCategory, noStockServiceWork));
    const resolvedBrand = isNoStockCat
      ? ''
      : isGeneralAcc
      ? (brand === '__OTHER__' ? customBrand : brand).trim()
      : (brand === '__OTHER__' ? customBrand : brand).trim() || 'Generic';
    const resolvedRam = isWatch || isGeneralAcc || isNoStockCat ? '' : (ram === '__MANUAL__' ? customRam : ram).trim();
    const resolvedStorage = isWatch || isGeneralAcc || isNoStockCat ? '' : (storage === '__MANUAL__' ? customStorage : storage).trim();
    const resolvedColor = isNoStockCat
      ? ''
      : mappedCategoryType === 'mobile' && !mobileColorEnabled
      ? ''
      : cleanDisplayColor(color === '__CUSTOM__' ? customColor : color);
    const purVal = Math.max(0, Number(purchasePrice) || 0);
    const resolvedPriceCode = priceCodeInput.trim()
      ? priceCodeInput.trim().toUpperCase()
      : purVal > 0
      ? erpStore.generatePriceCodeForCost(purVal).priceCode
      : '';
    try {
      if (!isWatch && !isGeneralAcc && !isNoStockCat && brand === '__OTHER__' && customBrand.trim()) {
        erpStore.addCustomBrand(customBrand.trim(), currentUser.name, currentUser.role);
      }
      if (!isWatch && !isGeneralAcc && !isNoStockCat && color === '__CUSTOM__' && resolvedColor && resolvedColor !== 'No Color') {
        erpStore.addMobileColor(resolvedColor, currentUser.name, currentUser.role);
      }
      const rawTitle = prodNameEn.trim() || `${resolvedBrand} ${model.trim()}`.trim();
      const savedTitle =
        mappedCategoryType === 'mobile' || mappedCategoryType === 'watch'
          ? combineProductAndModelName(rawTitle, model.trim()) || rawTitle
          : rawTitle;
      if (!savedTitle) {
        setFeedback({ type: 'err', text: isWatch ? t('Watch Name is required.') : t('Product Name is required.') });
        return;
      }
      const saveBranchId = editingTargetBranchId || (erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : undefined);
      const duplicateCheck = analyzeCatalogDuplicatesAndMatches({
        branchId: saveBranchId || erpStore.getDefaultBranchId(),
        categoryType: mappedCategoryType,
        nameEn: savedTitle,
        brand: resolvedBrand,
        model: isGeneralAcc || isNoStockCat ? savedTitle : model.trim() || savedTitle,
        ram: resolvedRam,
        storage: resolvedStorage,
        excludeIds: editingId ? editingExcludeIds : undefined,
      });
      if (duplicateCheck.exactMatch) {
        const dup = duplicateCheck.exactMatch;
        const dupSpec = dup.specLabel ? ` (${dup.specLabel})` : '';
        setFeedback({
          type: 'err',
          text: `${t('Already entered')}: "${dup.nameEn}"${dupSpec} — ${t('This Name, Model and GB/RAM already exists in this branch and department.')}`,
        });
        return;
      }
      const variantFallback = [resolvedRam, resolvedStorage].filter(Boolean).join(' ') || undefined;
      const autoCode =
        productCode.trim() ||
        (savedTitle
          ? erpStore.generateCleanItemCodeFromName(savedTitle, editingId, saveBranchId, variantFallback)
          : '');
      if (autoCode && !erpStore.isItemCodeUnique(autoCode, editingExcludeIds, saveBranchId)) {
        setFeedback({
          type: 'err',
          text: `Duplicate Item Code "${autoCode}" is already assigned to another product.`,
        });
        return;
      }
      const cleanBarcodeInput = barcode.trim();
      const sameProductIdentity =
        erpStore.normalizeProductNameIdentity(savedTitle, resolvedBrand, model.trim()) || savedTitle;
      const sameModule: 'mobile' | 'watch' | 'accessory' =
        mappedCategoryType === 'mobile'
          ? 'mobile'
          : mappedCategoryType === 'watch'
          ? 'watch'
          : 'accessory';
      if (
        cleanBarcodeInput &&
        !(editingId && originalEditBarcode && cleanBarcodeInput.toLowerCase() === originalEditBarcode.toLowerCase())
      ) {
        const bcConflict = erpStore.findBranchBarcodeConflict(
          cleanBarcodeInput,
          editingExcludeIds,
          saveBranchId,
          {
            allowSameMobileIdentity: mappedCategoryType === 'mobile' ? savedTitle : undefined,
            allowSameMobileVariantKey: mappedCategoryType === 'mobile' ? sameProductIdentity : undefined,
            allowSameProductIdentity: sameProductIdentity,
            allowSameModule: sameModule,
          }
        );
        if (bcConflict) {
          setFeedback({
            type: 'err',
            text: `Duplicate Barcode "${cleanBarcodeInput}" is already assigned to "${bcConflict.name}" in this branch.`,
          });
          return;
        }
      }
      const resolvedLocal =
        (prodLocalName.trim()
          ? syncNetworkTagInLocalName(prodLocalName.trim(), savedTitle)
          : isWatch
          ? ''
          : buildAutoLocalProductName(savedTitle, model.trim(), effectiveLocalLang)) || undefined;
      const res = erpStore.saveCatalogProduct(
        {
          id: editingId,
          docId: editingDocId,
          sourceItemIds: editingExcludeIds,
          branchId: saveBranchId,
          categoryType: mappedCategoryType,
          deviceType: isWatch || isGeneralAcc || isNoStockCat ? '' : deviceType || '',
          nameEn: savedTitle,
          localName: resolvedLocal,
          brand: resolvedBrand,
          model: isGeneralAcc || isNoStockCat ? savedTitle : model.trim() || savedTitle,
          productCode: autoCode || undefined,
          barcode: cleanBarcodeInput || undefined,
          imei1: mappedCategoryType === 'mobile' ? imei1.trim() : undefined,
          ram: resolvedRam,
          storage: resolvedStorage,
          storageRam: isWatch || isGeneralAcc || isNoStockCat ? undefined : [resolvedStorage, resolvedRam].filter(Boolean).join(' / ') || undefined,
          color: resolvedColor || undefined,
          subCategory: isGeneralAcc
            ? subCategory || managedAccessorySubCategories[0] || 'Other Accessories'
            : isNoStockCat
            ? noStockTargetCategory === 'repairing'
              ? 'No Stock Service'
              : 'No Stock Item'
            : mappedCategoryType === 'service'
            ? subCategory || (isServiceNoStock ? 'No Stock Service' : 'LCD / Display')
            : undefined,
          purchasePrice: purVal,
          priceCode: resolvedPriceCode,
          sellingPrice: Math.max(0, Number(sellingPrice) || 0),
          barcodePrintPrice: mrp.trim() !== '' ? Math.max(0, Number(mrp) || 0) : undefined,
          mrp: mrp.trim() !== '' ? Math.max(0, Number(mrp) || 0) : undefined,
          noStockServiceWork: isGeneralAcc ? false : isServiceNoStock ? true : undefined,
          noStockWorkKind: isGeneralAcc
            ? undefined
            : isNoStockCat
            ? noStockWorkKind
            : isServiceNoStock
            ? 'service_work'
            : undefined,
          noStockTargetCategory: isGeneralAcc
            ? undefined
            : isNoStockCat
            ? noStockTargetCategory
            : isServiceNoStock
            ? 'repairing'
            : undefined,
          stock: !editingId
            ? 0
            : isWatch
            ? Math.max(0, Number(watchStockQty) || 0)
            : isGeneralAcc
            ? Math.max(0, Number(repairingStockQty) || 0)
            : isNoStockCat
            ? 0
            : mappedCategoryType === 'service'
            ? isServiceNoStock
              ? 0
              : Math.max(0, Number(repairingStockQty) || 0)
            : undefined,
          minStockAlert: isServiceNoStock ? 0 : Math.max(0, Number(minStockAlert) || 0),
          supplierName: supplierName.trim() || undefined,
          warrantyPeriod: warrantyPeriod.trim() || undefined,
          description: description.trim() || undefined,
          historicalBarcodes: histBarcodes.split(',').map((s) => s.trim()).filter(Boolean),
          historicalNames: histNames.split(',').map((s) => s.trim()).filter(Boolean),
        },
        currentUser.name,
        currentUser.role
      );

      setFeedback({ type: 'ok', text: `${editingId ? 'Updated' : 'Added'} product "${savedTitle}" cleanly.` });
      setModalOpen(false);
      if (!openBarcodeAfter) {
        returnToRepairingCallerIfNeeded();
      }
      if (openBarcodeAfter) {
        const activeTargetBranch =
          branchFilter !== 'ACTIVE' && branchFilter !== 'ALL' ? branchFilter : erpStore.activeBranchId;
        setPrintLabelItem(
          buildUnifiedStickerItem(
            {
              branchId: activeTargetBranch,
              nameEn: savedTitle,
              localName: resolvedLocal || '',
              itemCode: autoCode,
              ram: resolvedRam || undefined,
              storage: resolvedStorage || undefined,
              barcode: res.barcode,
              sellingPrice: Math.max(0, Number(sellingPrice) || 0),
              barcodePrintPrice: !isWatch && mrp.trim() !== '' ? Math.max(0, Number(mrp) || 0) : undefined,
              preferProvidedPrice: true,
              priceCode: res.priceCode,
            },
            priceMap
          )
        );
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err.message });
    }
  };

  const selectedDelCheck = selectedProduct
    ? erpStore.canDeleteProduct(selectedProduct.detailModule, selectedProduct.primaryItemId)
    : { allowed: false, reason: '' };

  const selectedActiveBranchLabel =
    effectiveSelectedBranchId === 'ALL'
      ? t('All Branches')
      : erpStore.getBranchName(effectiveSelectedBranchId);

  // Live branch-isolated Expense Product Stock items (shown automatically in Stock Master sidebar & top badge)
  const branchExpenseStockItems = useMemo(() => {
    void expenseTick;
    return expenseProductAndAtmService.listExpenseProducts(effectiveSelectedBranchId);
  }, [effectiveSelectedBranchId, expenseTick]);

  const branchPendingExpenseStockItems = useMemo(
    () => branchExpenseStockItems.filter((it) => Number(it.availableQuantity || 0) > 0 && it.expenseStatus !== 'consumed'),
    [branchExpenseStockItems]
  );

  const branchPendingExpenseQty = useMemo(
    () => branchPendingExpenseStockItems.reduce((sum, it) => sum + Math.max(0, Number(it.availableQuantity || 0)), 0),
    [branchPendingExpenseStockItems]
  );

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 w-screen h-[100dvh] bg-gradient-to-br from-[#FFF0F2] via-[#FFF8F8] to-[#FFD9E2]/55 dark:bg-none dark:bg-[#090c11] p-2 flex flex-col gap-1.5 text-[12px] overflow-hidden'
          : 'flex flex-col flex-1 min-h-0 h-full gap-1.5 p-1.5 rounded-xl bg-gradient-to-br from-[#FFF0F2] via-[#FFF8F8] to-[#FFD9E2]/55 dark:bg-none dark:bg-[#090c11] text-[12px] overflow-hidden'
      }
      dir={dir}
    >

      {/* Ultra-Compact Top Command Header (Pink Lite Liquid Glass — Stitch Compact Proportions) */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-white/80 dark:bg-[#10151f] backdrop-blur-md rounded-lg border border-[#E2C9CF]/75 dark:border-zinc-800 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={() => {
                if (!handleInternalStepBack()) {
                  onBack();
                }
              }}
              className="px-2 py-1 rounded bg-[#FFF0F2] dark:bg-[#182030] hover:bg-[#FCE9ED] dark:hover:bg-[#222d42] border border-[#E2C9CF] dark:border-zinc-700 text-[#3C2F32] dark:text-zinc-100 text-[11px] font-semibold flex items-center gap-1 shrink-0 transition"
            >
              <ArrowLeft className={`w-3.5 h-3.5 text-[#884D61] dark:text-zinc-200 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <div className="w-6 h-6 rounded bg-[#FFD9E2] dark:bg-cyan-950/70 border border-[#E2C9CF] dark:border-cyan-800/70 flex items-center justify-center shrink-0">
            <Layers className="w-3.5 h-3.5 text-[#884D61] dark:text-cyan-400" />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
            <h2 className="text-[15px] leading-[20px] font-bold tracking-[-0.01em] text-[#3C2F32] dark:text-zinc-100 truncate">
              {t('Advanced Stock Master')}
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF0F2] dark:bg-[#182030] border border-[#E2C9CF]/75 dark:border-zinc-700 text-[10px] font-semibold text-[#6B5B5F] dark:text-zinc-300">
              <Building2 className="w-3 h-3 text-[#884D61] dark:text-cyan-400" />
              {selectedActiveBranchLabel}
            </span>
            <div className="hidden xl:flex items-center gap-1 text-[11.5px]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF0F2] dark:bg-[#182030] border border-[#E2C9CF]/70 dark:border-zinc-800 text-[#6B5B5F] dark:text-zinc-400">
                {t('Items')}: <strong className="font-mono text-[11px] tabular-nums text-[#3C2F32] dark:text-zinc-100">{kpiSummary.totalProducts}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DCFCE7] dark:bg-emerald-950/50 border border-[#0D7A4E]/25 dark:border-emerald-800 text-[#064E3B] dark:text-emerald-300">
                {t('Avail')}: <strong className="font-mono text-[11px] tabular-nums">{kpiSummary.totalAvailableQty}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEF3C7] dark:bg-amber-950/50 border border-[#B45309]/25 dark:border-amber-800 text-[#78350F] dark:text-amber-300">
                {t('Low')}: <strong className="font-mono text-[11px] tabular-nums">{kpiSummary.lowStockCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFDADC] dark:bg-rose-950/50 border border-[#A8364B]/25 dark:border-rose-800 text-[#6E0523] dark:text-rose-300">
                {t('Out')}: <strong className="font-mono text-[11px] tabular-nums">{kpiSummary.zeroStockCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FED2FD]/70 dark:bg-purple-950/40 border border-[#765377]/25 dark:border-purple-800 text-[#654568] dark:text-purple-200">
                {canViewCost ? t('Value') : t('Retail')}:{' '}
                <strong className="font-mono text-[11px] tabular-nums ltr-keep">
                  {erpStore.formatMoney(kpiSummary.totalStockValue)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Compact Action Toolbar */}
        <div className="flex flex-wrap items-center gap-1">
          {/* Split-Pane (Default) vs Table View Switcher */}
          <div className="inline-flex rounded border border-[#E2C9CF] dark:border-zinc-700 overflow-hidden bg-[#FCE9ED] dark:bg-[#0b0f17] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`px-2 py-1 rounded-sm text-[11px] font-semibold flex items-center gap-1 transition ${
                viewMode === 'split'
                  ? 'bg-white dark:bg-[#1c2536] text-[#884D61] dark:text-cyan-300 border border-[#E2C9CF]/80 dark:border-zinc-700 shadow-2xs'
                  : 'text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-100'
              }`}
              title={t('Split-Pane Stock Master View')}
            >
              <LayoutPanelLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Split')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2 py-1 rounded-sm text-[11px] font-semibold flex items-center gap-1 transition ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-[#1c2536] text-[#884D61] dark:text-cyan-300 border border-[#E2C9CF]/80 dark:border-zinc-700 shadow-2xs'
                  : 'text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-100'
              }`}
              title={t('Compact Single-Row Table View')}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Table')}</span>
            </button>
          </div>

          {isFullscreen && <CostVisibilityToggleButton compact />}

          {onNavigateModule && (
            <button
              type="button"
              onClick={() => onNavigateModule('no_stock_service')}
              className="px-2 py-1 rounded bg-white/90 dark:bg-[#182030] hover:bg-[#FFF0F2] dark:hover:bg-[#222d42] border border-[#E2C9CF] dark:border-zinc-700 text-[#3C2F32] dark:text-zinc-200 text-[11.5px] font-semibold flex items-center gap-1 transition"
              title={t('No Stock Services')}
            >
              <Wrench className="w-3.5 h-3.5 text-[#765377] dark:text-indigo-400" />
              <span className="hidden 2xl:inline">{t('Services')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-2 py-1 rounded bg-[#DCFCE7]/85 dark:bg-emerald-950/50 hover:bg-[#DCFCE7] dark:hover:bg-emerald-900/50 border border-[#0D7A4E]/35 dark:border-emerald-700 text-[#064E3B] dark:text-emerald-200 text-[11.5px] font-semibold flex items-center gap-1 transition"
            title={t('Export Consolidated Stock Master to Excel (.xlsx)')}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#0D7A4E] dark:text-emerald-300" />
            <span className="hidden lg:inline">{t('Excel')}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintStockReport}
            className="px-2 py-1 rounded bg-white/90 dark:bg-cyan-950/70 hover:bg-[#FFF0F2] dark:hover:bg-cyan-900/70 border border-[#E2C9CF] dark:border-cyan-700/80 text-[#3C2F32] dark:text-cyan-200 text-[11.5px] font-semibold flex items-center gap-1 transition shrink-0"
            title={t('Print Stock List')}
          >
            <Printer className="w-3.5 h-3.5 text-[#884D61] dark:text-cyan-300" />
            <span>{t('Print')}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpensePanelModalOpen((v) => !v)}
            className={`px-2.5 py-1 rounded text-[11.5px] font-bold flex items-center gap-1.5 transition shadow-xs ${
              expensePanelModalOpen
                ? 'bg-[#873B1E] text-white ring-2 ring-[#873B1E]/35'
                : 'bg-[#B45309] hover:bg-[#92400E] dark:bg-amber-700 dark:hover:bg-amber-600 text-white'
            }`}
            title={t('Expense Product Stock & Consumables')}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{t('Expense Stock')}</span>
            <span className="px-1.5 py-0.2 rounded-full bg-white/25 text-white font-mono text-[10px] font-bold tabular-nums">
              {branchPendingExpenseStockItems.length}
            </span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              onClick={() => openAddModal()}
              className="px-2.5 py-1 rounded bg-[#884D61] hover:bg-[#754052] dark:bg-cyan-700 dark:hover:bg-cyan-600 text-white text-[11.5px] font-bold flex items-center gap-1 transition shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" /> {t('Add Product')}
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`shrink-0 px-3 py-1 rounded-lg border text-[11.5px] font-semibold flex items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-[#DCFCE7]/90 dark:bg-emerald-950/50 border-[#0D7A4E]/40 dark:border-emerald-700 text-[#064E3B] dark:text-emerald-200'
              : 'bg-[#FFDADC]/90 dark:bg-rose-950/50 border-[#A8364B]/40 dark:border-rose-700 text-[#6E0523] dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-1.5">
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {expensePanelModalOpen ? (
        <ExpenseProductPanel
          currentUser={currentUser}
          branchId={effectiveSelectedBranchId}
          isFullDisplay={true}
          onCloseModal={() => setExpensePanelModalOpen(false)}
        />
      ) : (
      <>
      {/* Compact Single-Row Search & Filter Strip (Pink Lite Liquid Glass) */}
      <div className="shrink-0 bg-[#FFF0F2]/80 dark:bg-[#10151f] backdrop-blur-md rounded-lg border border-[#E2C9CF]/75 dark:border-zinc-800 px-2.5 py-1.5 flex flex-wrap items-center gap-1.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#6B5B5F] dark:text-zinc-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setRowLimit(100);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && search.trim()) {
                const hit = erpStore.resolveBarcodeScan(
                  search.trim(),
                  effectiveSelectedBranchId,
                  'all',
                  { includeZeroStock: true }
                );
                if (hit) {
                  if (
                    hit.matchedBatch &&
                    hit.matchedBatch.batchBarcode &&
                    hit.matchedBatch.batchBarcode.toLowerCase() === search.trim().toLowerCase()
                  ) {
                    setSearch(hit.product.barcode);
                  }
                  const matchedProd = allConsolidatedProducts.find(
                    (p) =>
                      p.sourceItemIds.includes(hit.product.id) ||
                      p.allBarcodes.some((b) => b.toLowerCase() === (hit.product.barcode || '').toLowerCase())
                  );
                  if (matchedProd) {
                    setSelectedUid(matchedProd.uid);
                    setMobileDetailOpen(true);
                  }
                  setFeedback({
                    type: 'ok',
                    text: `${hit.product.nameEn} • ${t('Available Stock')}: ${matchedProd ? matchedProd.availableStockQty : hit.product.availableStock}`,
                  });
                } else if (filteredProducts.length > 0) {
                  setSelectedUid(filteredProducts[0].uid);
                  setMobileDetailOpen(true);
                }
              }
            }}
            placeholder={t('Scan Barcode + Enter or search Name, Code, Barcode, Brand, IMEI... (F2 = Edit)')}
            className="w-full h-[30px] ps-8 pe-6 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 text-base md:text-[12px] text-[#3C2F32] dark:text-zinc-100 placeholder:text-[#6B5B5F] dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[#884D61]/40 focus:border-[#884D61] dark:focus:border-cyan-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute end-2 top-1/2 -translate-y-1/2 text-[#6B5B5F] hover:text-[#3C2F32] dark:text-zinc-400 dark:hover:text-zinc-200"
              aria-label={t('Clear search')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Filter */}
        <select
          value={activeTab}
          onChange={(e) => {
            if (e.target.value === 'expense_stock') {
              setExpensePanelModalOpen(true);
              return;
            }
            setActiveTab(e.target.value as any);
            setRowLimit(100);
          }}
          className="h-[30px] px-2 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 focus:border-[#884D61] text-base md:text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-200 outline-none"
          aria-label={t('Category')}
        >
          <option value="all">{t('All Categories')} ({kpiSummary.totalProducts})</option>
          <option value="mobiles">{t('Mobile Phones')} ({kpiSummary.mobileUnits})</option>
          <option value="watches">{t('Watches')} ({kpiSummary.watchUnits})</option>
          <option value="general_accessories">{t('General Accessories')} ({kpiSummary.generalAccUnits})</option>
          <option value="service">{t('Repairing Parts')} ({kpiSummary.serviceUnits})</option>
          <option value="damaged">{t('Damaged')} ({kpiSummary.damagedCount})</option>
          <option value="imei_records">{t('IMEI Records')}</option>
          <option value="expense_stock">
            {t('Expense Stock')} ({branchPendingExpenseStockItems.length}/{branchExpenseStockItems.length})
          </option>
        </select>

        {/* Brand Filter */}
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value)}
          className="h-[30px] px-2 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 focus:border-[#884D61] text-base md:text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-200 max-w-[140px] outline-none"
          aria-label={t('Brand')}
        >
          <option value="ALL">{t('All Brands')}</option>
          {availableBrands.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        {/* Branch Selector */}
        {canSwitchBranches ? (
          <select
            value={effectiveSelectedBranchId}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="h-[30px] px-2 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 focus:border-[#884D61] text-base md:text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-200 max-w-[165px] outline-none"
            aria-label={t('Branch')}
          >
            {isAdmin && <option value="ALL">{t('All Branches')}</option>}
            {authorizedBranches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name}
              </option>
            ))}
          </select>
        ) : (
          <div
            className="h-[30px] px-2 py-1 rounded bg-[#FFD9E2]/80 dark:bg-[#182030] border border-[#E2C9CF] dark:border-zinc-700 text-[11px] font-semibold text-[#664A52] dark:text-zinc-200 flex items-center gap-1"
            title={t('Branch locked to your assigned branch')}
          >
            <Lock className="w-3 h-3 text-[#884D61] dark:text-amber-400 shrink-0" />
            <span className="truncate max-w-[130px]">{selectedActiveBranchLabel}</span>
          </div>
        )}

        {/* Stock Status Filter */}
        <select
          value={stockFilter}
          onChange={(e) => setStockFilter(e.target.value as any)}
          className="h-[30px] px-2 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 focus:border-[#884D61] text-base md:text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-200 outline-none"
          aria-label={t('Stock Status')}
        >
          <option value="all">{t('All Stock')}</option>
          <option value="available">{t('Available')}</option>
          <option value="low">{t('Low Stock')}</option>
          <option value="zero">{t('Out of Stock')}</option>
          <option value="no_stock_work">{t('No Stock Service')}</option>
        </select>

        {/* Sort Order */}
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as any)}
          className="h-[30px] px-2 py-1 rounded bg-white/90 dark:bg-[#0b0f17] border border-[#E2C9CF] dark:border-zinc-700 focus:border-[#884D61] text-base md:text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-200 outline-none"
          aria-label={t('Sort By')}
        >
          <option value="recent">{t('Recently Added')}</option>
          <option value="name_asc">{t('Name A–Z')}</option>
          <option value="qty_desc">{t('Stock High → Low')}</option>
          <option value="qty_asc">{t('Stock Low → High')}</option>
          <option value="code_asc">{t('Item Code')}</option>
          <option value="category">{t('Category')}</option>
        </select>

        {checkedProducts.length > 0 && (
          <div className="flex items-center gap-1 ms-auto">
            <button
              type="button"
              onClick={() => handleOpenBatchBarcodePrint(checkedProducts)}
              className="h-[30px] px-2.5 py-1 rounded bg-[#884D61] hover:bg-[#754052] dark:bg-cyan-700 dark:hover:bg-cyan-600 text-white text-[11px] font-bold flex items-center gap-1"
            >
              <Barcode className="w-3.5 h-3.5" />
              {t('Print Labels')} ({checkedProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedForBarcode(new Set())}
              className="h-[30px] px-2 rounded border border-[#E2C9CF] dark:border-zinc-700 text-[#6B5B5F] dark:text-zinc-300 hover:bg-[#FCE9ED] dark:hover:bg-[#1f293b]"
              title={t('Clear Selection')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* COMPACT NO-SCROLL SINGLE-SCREEN TABLE VIEW — Pink Lite Liquid Glass / Crisp Dark */}
      {viewMode === 'table' ? (
        <div
          tabIndex={0}
          onKeyDown={handleListKeyDown}
          className="flex-1 min-h-0 flex flex-col bg-white/80 dark:bg-[#0c1017] backdrop-blur-md rounded-lg border border-[#E2C9CF]/80 dark:border-zinc-800 shadow-[0_6px_24px_-8px_rgba(136,77,97,0.12)] overflow-hidden focus:outline-none"
        >
          <div
            ref={listScrollRef}
            onScroll={handleInventoryScroll}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white/40 dark:bg-[#0c1017]"
          >
            <table className="w-full min-w-[1040px] table-fixed border-collapse text-[#3C2F32] dark:text-zinc-100 text-[12px] leading-[16px]">
              <colgroup>
                {/* Exact proportional widths summing to 100% — comfortable readable single-row table */}
                <col className="w-[2.4%]" />
                <col className="w-[6.6%]" />
                <col className="w-[8.8%]" />
                <col className="w-[23.6%]" />
                <col className="w-[6.5%]" />
                <col className="w-[7.2%]" />
                <col className="w-[3.4%]" />
                <col className="w-[3.4%]" />
                <col className="w-[3.4%]" />
                <col className="w-[3.1%]" />
                <col className="w-[4.1%]" />
                <col className="w-[9.5%]" />
                <col className="w-[6.4%]" />
                <col className="w-[6.8%]" />
                <col className="w-[4.8%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-[#FCE9ED] dark:bg-[#151b28] text-[11px] leading-[14px] uppercase tracking-tight text-[#622D40] dark:text-zinc-200 border-b border-[#E2C9CF] dark:border-zinc-700">
                <tr className="h-[30px]">
                  <th className="px-1 py-1.5 text-center border-r border-[#EAD5D9]/80 dark:border-zinc-700/80">
                    <input
                      type="checkbox"
                      checked={visibleProducts.length > 0 && visibleProducts.every((p) => selectedForBarcode.has(p.uid))}
                      onChange={toggleSelectAllVisible}
                      className="rounded border-[#884D61]/50 dark:border-zinc-500 accent-[#884D61] dark:accent-cyan-400 align-middle"
                      aria-label={t('Select all visible products')}
                    />
                  </th>
                  <th className="px-1.5 py-1.5 text-start font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Item Code')}>
                    {t('Code')}
                  </th>
                  <th className="px-1.5 py-1.5 text-start font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Barcode')}>
                    {t('Barcode')}
                  </th>
                  <th className="px-1.5 py-1.5 text-start font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Product Name + Spec')}>
                    {t('Product Name + Spec')}
                  </th>
                  <th className="px-1.5 py-1.5 text-start font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Brand')}>
                    {t('Brand')}
                  </th>
                  <th className="px-1.5 py-1.5 text-start font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Category')}>
                    {t('Category')}
                  </th>
                  <th className="px-1 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Opening Stock')}>
                    {t('Open')}
                  </th>
                  <th className="px-1 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Purchased Qty')}>
                    {t('Pur')}
                  </th>
                  <th className="px-1 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Sold Qty')}>
                    {t('Sold')}
                  </th>
                  <th className="px-1 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80" title={t('Returned Qty')}>
                    {t('Ret')}
                  </th>
                  <th className="px-1 py-1.5 text-right font-bold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80 text-[#3C2F32] dark:text-white" title={t('Available Qty')}>
                    {t('Avail')}
                  </th>
                  <th
                    className="px-1.5 py-1.5 text-right font-bold truncate border-r border-[#765377]/35 dark:border-amber-700/80 bg-[#FED2FD]/55 dark:bg-amber-950/75 text-[#654568] dark:text-amber-200"
                    title={t('Purchase Cost + Price Code')}
                  >
                    {t('Cost+Code')}
                  </th>
                  <th className="px-1.5 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80 text-[#0D7A4E] dark:text-emerald-300" title={t('Sell Price')}>
                    {t('Sell')}
                  </th>
                  <th className="px-1.5 py-1.5 text-right font-semibold truncate border-r border-[#EAD5D9]/80 dark:border-zinc-700/80 text-[#3C2F32] dark:text-zinc-100" title={t('Total Stock Value')}>
                    {t('Total')}
                  </th>
                  <th className="px-1 py-1.5 text-center font-semibold truncate" title={t('Actions: Edit + Print')}>
                    {t('Act')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAD5D9]/70 dark:divide-zinc-800/90">
                {visibleProducts.map((p) => {
                  const isSelected = selectedProduct?.uid === p.uid;
                  const isChecked = selectedForBarcode.has(p.uid);
                  const qtyTone = p.noStockServiceWork
                    ? 'text-[#664A52] dark:text-indigo-300'
                    : p.availableStockQty <= 0
                    ? 'text-[#A8364B] dark:text-rose-400'
                    : p.statusLabel === 'Low Stock'
                    ? 'text-[#B45309] dark:text-amber-300'
                    : 'text-[#0D7A4E] dark:text-emerald-400';
                  const displayCostCode =
                    p.costCode || (p.purchaseCost > 0 ? erpStore.generatePriceCodeForCost(p.purchaseCost).priceCode : '');
                  const formattedRamStorage = formatRamStorage(p.ram, p.storage);
                  const missingRam = p.ram && !hasWholeSpecToken(p.productName, p.ram) ? p.ram : '';
                  const missingStorage = p.storage && !hasWholeSpecToken(p.productName, p.storage) ? p.storage : '';
                  const missingSpec = formatRamStorage(missingRam, missingStorage);
                  const missingColor =
                    p.color &&
                    p.color !== 'No Color' &&
                    p.color !== 'Standard' &&
                    !hasWholeSpecToken(p.productName, p.color)
                      ? p.color
                      : '';
                  const inlineSpec = [missingSpec, missingColor].filter(Boolean).join(' · ');
                  const fullTitleTooltip = [
                    p.productName,
                    formattedRamStorage && !hasWholeSpecToken(p.productName, formattedRamStorage) ? `(${formattedRamStorage})` : '',
                    missingColor ? `(${missingColor})` : '',
                    p.arabicName,
                  ]
                    .filter(Boolean)
                    .join(' • ');
                  const totalValueNum = canViewCost ? p.totalStockCostValue : p.totalStockRetailValue;
                  const costLabel = erpStore.formatMoney(p.purchaseCost);
                  const costTooltip = canViewCost
                    ? `${t('Purchase Cost')}: ${costLabel}${displayCostCode ? ` • ${t('Code')}: ${displayCostCode}` : ''}`
                    : canViewPricePoints && displayCostCode
                    ? `${t('Price Code')}: ${displayCostCode}`
                    : t('Hidden');

                  return (
                    <tr
                      key={p.uid}
                      data-erp-row-key={p.uid}
                      tabIndex={isSelected ? 0 : -1}
                      onClick={() => captureInventoryRowPosition(p.uid, { rowLimit, viewMode })}
                      onDoubleClick={() => {
                        captureInventoryRowPosition(p.uid, { rowLimit, viewMode });
                        setDetailsTarget({ itemId: p.primaryItemId, module: p.detailModule, readOnly: true });
                      }}
                      title={t('Double-click row for Read-Only Stock & Purchase Details')}
                      className={`h-[30px] cursor-pointer transition focus:outline-none ${
                        isSelected
                          ? 'bg-[#F9AFC5]/40 dark:bg-cyan-950/85 ring-1 ring-inset ring-[#884D61]/60 dark:ring-cyan-400/70'
                          : 'odd:bg-white/90 even:bg-[#FFF8F8]/90 hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]'
                      }`}
                    >
                      <td
                        className="px-1 py-1 text-center border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleBarcodeCheckbox(p.uid)}
                          className="rounded border-[#884D61]/50 dark:border-zinc-500 accent-[#884D61] dark:accent-cyan-400 align-middle"
                          aria-label={`Select ${p.productName} for barcode printing`}
                        />
                      </td>
                      <td
                        className="px-1.5 py-1 font-mono text-[11px] font-semibold text-[#884D61] dark:text-cyan-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80 ltr-keep"
                        title={p.itemCode}
                      >
                        {p.itemCode}
                      </td>
                      <td
                        className="px-1.5 py-1 font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80 ltr-keep"
                        title={p.barcode}
                      >
                        {p.barcode}
                      </td>
                      <td
                        className="px-1.5 py-1 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={fullTitleTooltip}
                      >
                        <span className="font-semibold text-[#3C2F32] dark:text-zinc-100">{p.productName}</span>
                        {inlineSpec && (
                          <span className="ms-1 text-[10.5px] font-normal text-[#6B5B5F] dark:text-zinc-400">
                            {inlineSpec}
                          </span>
                        )}
                      </td>
                      <td
                        className="px-1.5 py-1 text-[#3C2F32] dark:text-zinc-200 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={p.brand || '-'}
                      >
                        {p.brand || '-'}
                      </td>
                      <td
                        className="px-1.5 py-1 text-[#6B5B5F] dark:text-zinc-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={p.category}
                      >
                        {p.category}
                      </td>
                      <td
                        className="px-1 py-1 text-right font-mono text-[11px] tabular-nums text-[#6B5B5F] dark:text-zinc-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={`${t('Opening Stock')}: ${p.openingStockQty}`}
                      >
                        {p.openingStockQty}
                      </td>
                      <td
                        className="px-1 py-1 text-right font-mono text-[11px] tabular-nums text-[#3C2F32] dark:text-zinc-200 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={`${t('Purchased Qty')}: ${p.totalPurchasedQty}`}
                      >
                        {p.totalPurchasedQty}
                      </td>
                      <td
                        className="px-1 py-1 text-right font-mono text-[11px] tabular-nums text-[#3C2F32] dark:text-zinc-200 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={`${t('Sold Qty')}: ${p.totalSoldQty}`}
                      >
                        {p.totalSoldQty}
                      </td>
                      <td
                        className="px-1 py-1 text-right font-mono text-[11px] tabular-nums text-[#6B5B5F] dark:text-zinc-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80"
                        title={`${t('Sales Return')}: ${p.salesReturnQty} • ${t('Purchase Return')}: ${p.purchaseReturnQty}`}
                      >
                        {p.returnedQty}
                      </td>
                      <td
                        className={`px-1 py-1 text-right font-mono text-[11.5px] font-bold tabular-nums truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80 ${qtyTone}`}
                        title={
                          p.noStockServiceWork
                            ? `${t('Available Qty')}: ${t('No Stock Service')}`
                            : p.piecesPerBox && p.piecesPerBox > 1
                            ? `${t('Available Qty')}: ${splitPiecesToBoxesAndLoose(p.availableStockQty, p.piecesPerBox).formattedLabel}`
                            : `${t('Available Qty')}: ${p.availableStockQty}`
                        }
                      >
                        {p.noStockServiceWork ? (
                          'SVC'
                        ) : p.piecesPerBox && p.piecesPerBox > 1 ? (
                          <span className="inline-flex flex-col items-end leading-none">
                            <span>{p.availableStockQty}</span>
                            <span className="text-[9.5px] font-semibold text-[#884D61] dark:text-cyan-400">
                              {splitPiecesToBoxesAndLoose(p.availableStockQty, p.piecesPerBox).fullBoxes}B+
                              {splitPiecesToBoxesAndLoose(p.availableStockQty, p.piecesPerBox).loosePieces}P
                            </span>
                          </span>
                        ) : (
                          p.availableStockQty
                        )}
                      </td>
                      <td
                        className="px-1.5 py-1 text-right font-mono text-[11px] tabular-nums truncate bg-[#FED2FD]/35 dark:bg-amber-950/35 border-r border-[#765377]/25 dark:border-amber-800/70 ltr-keep"
                        title={costTooltip}
                      >
                        {canViewCost ? (
                          <span className="font-bold text-[#654568] dark:text-amber-200">
                            {costLabel}
                            {displayCostCode && (
                              <span className="ms-1 text-[10px] font-bold text-[#765377] dark:text-amber-300">
                                {displayCostCode}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="font-semibold text-[#654568] dark:text-amber-300">
                            {MASKED_COST_TEXT}
                            {canViewPricePoints && displayCostCode && (
                              <span className="ms-1 text-[10px] font-bold text-[#765377] dark:text-amber-300">
                                {displayCostCode}
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td
                        className="px-1.5 py-1 text-right font-mono text-[11px] font-bold tabular-nums text-[#0D7A4E] dark:text-emerald-300 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80 ltr-keep"
                        title={canViewSelling ? erpStore.formatMoney(p.sellingPrice) : t('Hidden')}
                      >
                        {canViewSelling ? erpStore.formatMoney(p.sellingPrice) : '—'}
                      </td>
                      <td
                        className="px-1.5 py-1 text-right font-mono text-[11px] font-semibold tabular-nums text-[#3C2F32] dark:text-zinc-100 truncate border-r border-[#EAD5D9]/65 dark:border-zinc-800/80 ltr-keep"
                        title={canViewCost || canViewSelling ? erpStore.formatMoney(totalValueNum) : '—'}
                      >
                        {canViewCost || canViewSelling ? erpStore.formatMoney(totalValueNum) : '—'}
                      </td>
                      <td
                        className="px-1 py-1 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-center gap-1">
                          {!isReadOnly && (
                            <button
                              type="button"
                              onClick={() => requestEditModalWithPassword(p.kind, p.primaryRaw, p.sourceItemIds, p.branchId)}
                              className="p-1 rounded bg-[#FFF0F2] dark:bg-[#1a2232] hover:bg-[#FED2FD]/70 dark:hover:bg-amber-900/70 text-[#654568] dark:text-amber-200 border border-[#E2C9CF] dark:border-zinc-700 transition"
                              title={t('Edit Product (F2)')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenSingleBarcodePrint(p, 1)}
                            className="p-1 rounded bg-[#FFF0F2] dark:bg-[#1a2232] hover:bg-[#FFD9E2] dark:hover:bg-cyan-900/70 text-[#884D61] dark:text-cyan-300 border border-[#E2C9CF] dark:border-zinc-700 transition"
                            title={t('Print Barcode')}
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visibleProducts.length === 0 && (
              <div className="p-6 text-center text-[12px] text-[#6B5B5F] dark:text-zinc-400">
                {t('No products match the current search or filter criteria.')}
              </div>
            )}
          </div>
          {/* Compact Theme-Synced Footer Status Bar */}
          <div className="shrink-0 px-3 py-1.5 bg-[#FCE9ED] dark:bg-[#151b28] border-t border-[#E2C9CF] dark:border-zinc-700 flex items-center justify-between gap-2 text-[11.5px] text-[#6B5B5F] dark:text-zinc-300">
            <div className="flex items-center gap-2.5 truncate">
              <span>
                {t('Showing')} <strong className="font-mono text-[#3C2F32] dark:text-white">{visibleProducts.length}</strong> / <strong className="font-mono text-[#622D40] dark:text-zinc-200">{totalFilteredRows}</strong> {t('products')}
              </span>
              <span className="hidden sm:inline text-[#E2C9CF] dark:text-zinc-600">•</span>
              <span className="hidden sm:inline text-[#6B5B5F] dark:text-zinc-400">{t('Double-click row for Read-Only Stock & Purchase Details • Click Edit or F2 to Edit')}</span>
            </div>
            {totalFilteredRows > rowLimit && (
              <button
                type="button"
                onClick={() => setRowLimit((n) => n + 100)}
                className="px-2.5 py-0.5 rounded bg-white dark:bg-[#1c2536] hover:bg-[#FFF0F2] dark:hover:bg-[#253147] border border-[#E2C9CF] dark:border-zinc-700 text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-100 shrink-0"
              >
                {t('Load More')} (+{Math.min(100, totalFilteredRows - rowLimit)})
              </button>
            )}
          </div>
        </div>
      ) : (
      /* COMPACT SPLIT-PANE MASTER-DETAIL WORKSPACE (Stitch 336px Sidebar + Clean Right Detail Cards) */
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 overflow-hidden">
        {/* LEFT PANE: Compact Consolidated Product Master List (336px Width) */}
        <div
          className={`w-full lg:w-[320px] xl:w-[336px] shrink-0 flex flex-col min-h-0 bg-white/75 dark:bg-[#0c1017] backdrop-blur-md rounded-lg border border-[#E2C9CF]/80 dark:border-zinc-800 shadow-[0_6px_24px_-8px_rgba(136,77,97,0.12)] overflow-hidden ${
            mobileDetailOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Left Panel Header + Barcode Multi-Select Actions */}
          <div className="shrink-0 px-3 py-2 bg-[#FFF0F2] dark:bg-[#151b28] border-b border-[#E2C9CF] dark:border-zinc-700 flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer select-none text-[13px] min-w-0">
              <input
                type="checkbox"
                checked={
                  visibleProducts.length > 0 &&
                  visibleProducts.every((p) => selectedForBarcode.has(p.uid))
                }
                onChange={toggleSelectAllVisible}
                className="rounded border-[#884D61]/50 dark:border-zinc-500 accent-[#884D61] dark:accent-cyan-400 shrink-0"
              />
              <span className="font-semibold text-[#3C2F32] dark:text-zinc-100 truncate">
                {t('Products')} ({visibleProducts.length}/{totalFilteredRows})
              </span>
            </label>

            <div className="flex items-center gap-1 shrink-0">
              {checkedProducts.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleOpenBatchBarcodePrint(checkedProducts)}
                    className="px-2 py-0.5 rounded bg-[#884D61] hover:bg-[#754052] text-white text-[10.5px] font-bold flex items-center gap-1"
                    title={t('Print Multiple Barcodes')}
                  >
                    <Barcode className="w-3 h-3" />
                    ({checkedProducts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedForBarcode(new Set())}
                    className="px-1.5 py-0.5 rounded border border-[#E2C9CF] dark:border-zinc-700 text-[#6B5B5F] dark:text-zinc-300 hover:bg-[#FCE9ED] dark:hover:bg-[#1f293b] text-[10.5px]"
                    title={t('Clear Selection')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                selectedProduct && (
                  <button
                    type="button"
                    onClick={() => handleOpenSingleBarcodePrint(selectedProduct, 1)}
                    className="px-2 py-0.5 rounded bg-white dark:bg-[#182030] hover:bg-[#FFD9E2]/60 dark:hover:bg-cyan-950/60 border border-[#E2C9CF] dark:border-zinc-700 text-[#884D61] dark:text-cyan-300 text-[10.5px] font-semibold flex items-center gap-1"
                    title={t('Print Selected Barcode')}
                  >
                    <Printer className="w-3 h-3" />
                    {t('Label')}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Scrollable Compact Consolidated Product Rows */}
          <div
            ref={listScrollRef}
            tabIndex={0}
            onScroll={handleInventoryScroll}
            onKeyDown={handleListKeyDown}
            className="flex-1 overflow-y-auto divide-y divide-[#EAD5D9]/70 dark:divide-zinc-800/80 focus:outline-none"
          >
            {visibleProducts.map((p) => {
              const isSelected = selectedProduct?.uid === p.uid;
              const isChecked = selectedForBarcode.has(p.uid);
              const qtyBadgeTone = p.noStockServiceWork
                ? 'bg-[#FFD9E2] dark:bg-indigo-950/70 text-[#664A52] dark:text-indigo-300'
                : p.availableStockQty <= 0
                ? 'bg-[#FFDADC] dark:bg-rose-950/70 text-[#6E0523] dark:text-rose-400'
                : p.statusLabel === 'Low Stock'
                ? 'bg-[#FEF3C7] dark:bg-amber-950/70 text-[#78350F] dark:text-amber-300'
                : 'bg-[#DCFCE7] dark:bg-emerald-950/70 text-[#064E3B] dark:text-emerald-400';
              const displayCostCode =
                p.costCode || (p.purchaseCost > 0 ? erpStore.generatePriceCodeForCost(p.purchaseCost).priceCode : '');

              return (
                <div
                  key={p.uid}
                  data-erp-row-key={p.uid}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => {
                    captureInventoryRowPosition(p.uid, { rowLimit, viewMode });
                    setMobileDetailOpen(true);
                  }}
                  onDoubleClick={() => {
                    captureInventoryRowPosition(p.uid, { rowLimit, viewMode });
                    setDetailsTarget({ itemId: p.primaryItemId, module: p.detailModule, readOnly: true });
                  }}
                  title={t('Double-click for Read-Only Stock & Purchase Details')}
                  className={`px-3 py-2 cursor-pointer transition flex items-start gap-2 border-s-4 focus:outline-none ${
                    isSelected
                      ? 'bg-[#F9AFC5]/45 dark:bg-cyan-950/75 border-s-[#884D61] dark:border-s-cyan-400 ring-1 ring-inset ring-[#884D61]/25 dark:ring-cyan-500/40'
                      : 'border-s-transparent odd:bg-white/90 even:bg-[#FFF8F8]/80 hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleBarcodeCheckbox(p.uid)}
                    className="mt-1 rounded border-[#884D61]/50 dark:border-zinc-500 accent-[#884D61] dark:accent-cyan-400 shrink-0"
                    aria-label={`Select ${p.productName} for barcode printing`}
                  />

                  <div className="min-w-0 flex-1">
                    {/* Compact Line 1: Product Name + Available Stock */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`font-semibold text-[12.5px] leading-[17px] truncate ${
                            isSelected ? 'text-[#884D61] dark:text-cyan-300' : 'text-[#3C2F32] dark:text-zinc-100'
                          }`}
                          title={p.productName}
                        >
                          {p.productName}
                        </div>
                        {p.arabicName && (
                          <div
                            dir="rtl"
                            className="text-[11.5px] leading-[15px] text-[#6B5B5F] dark:text-zinc-400 truncate"
                          >
                            {p.arabicName}
                          </div>
                        )}
                      </div>
                      <div className="text-end shrink-0 flex flex-col items-end">
                        <span
                          className={`inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded-full font-mono font-bold text-[11px] leading-[14px] tabular-nums ${qtyBadgeTone}`}
                          title={`${t('Barcode Available Qty')}: ${p.noStockServiceWork ? t('No Stock Service') : p.availableStockQty}${
                            !p.noStockServiceWork && p.productGroupBarcodeCount > 1
                              ? ` · ${t('Product Group Total')}: ${p.productGroupTotalQty} (${p.productGroupBarcodeCount} ${t('Barcodes')})`
                              : ''
                          }`}
                        >
                          {p.noStockServiceWork ? 'SVC' : p.availableStockQty}
                        </span>
                        {!p.noStockServiceWork && p.productGroupBarcodeCount > 1 && (
                          <span
                            className="mt-0.5 px-1 rounded bg-[#FFD9E2]/70 dark:bg-cyan-950/70 text-[9.5px] font-mono font-bold text-[#622D40] dark:text-cyan-300 leading-tight tabular-nums"
                            title={`${t('Product Group Total')}: ${p.productGroupTotalQty} (${p.productGroupBarcodeCount} ${t('Barcodes')})`}
                          >
                            Grp:{p.productGroupTotalQty}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Compact Line 2: Barcode · P/S · Cost/Sell */}
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] leading-[14px] font-mono tabular-nums text-[#6B5B5F] dark:text-zinc-400">
                      <span className="truncate ltr-keep" title={`${p.itemCode} · ${p.barcode}`}>
                        {p.barcode !== '-' ? p.barcode : p.itemCode}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[#6B5B5F] dark:text-zinc-300" title={`${t('Pur')}: ${p.totalPurchasedQty} · ${t('Sold')}: ${p.totalSoldQty}`}>
                          P:{p.totalPurchasedQty}/S:{p.totalSoldQty}
                        </span>
                        {canViewCost ? (
                          <span
                            className="px-1 rounded bg-[#FED2FD]/55 dark:bg-amber-950/65 text-[#654568] dark:text-amber-200 font-semibold ltr-keep"
                            title={`${t('Purchase Cost')}: ${erpStore.formatMoney(p.purchaseCost)}${displayCostCode ? ` (${displayCostCode})` : ''}`}
                          >
                            {erpStore.formatMoney(p.purchaseCost)}
                            {displayCostCode ? ` · ${displayCostCode}` : ''}
                          </span>
                        ) : (
                          <span
                            className="px-1 rounded bg-[#FCE9ED] dark:bg-[#1a2232] text-[#654568] dark:text-amber-300 font-semibold ltr-keep"
                            title={t('Purchase Cost hidden — Press F11 to show')}
                          >
                            {MASKED_COST_TEXT}
                            {canViewPricePoints && displayCostCode ? ` · ${displayCostCode}` : ''}
                          </span>
                        )}
                        {canViewSelling && p.sellingPrice > 0 && (
                          <span className="text-[#884D61] dark:text-emerald-300 font-semibold ltr-keep" title={t('Selling Price')}>
                            {p.sellingPrice.toFixed(0)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {visibleProducts.length === 0 && (
              <div className="p-4 text-center text-[12px] text-[#6B5B5F] dark:text-zinc-400">
                {t('No products match the current search or filter criteria.')}
              </div>
            )}

            {totalFilteredRows > rowLimit && (
              <div className="p-2 flex justify-center bg-[#FCE9ED] dark:bg-[#151b28]">
                <button
                  type="button"
                  onClick={() => setRowLimit((n) => n + 100)}
                  className="px-3 py-1 rounded bg-white dark:bg-[#1c2536] hover:bg-[#FFF0F2] dark:hover:bg-[#253147] border border-[#E2C9CF] dark:border-zinc-700 text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-100"
                >
                  {t('Show More Products')} ({totalFilteredRows - rowLimit})
                </button>
              </div>
            )}
          </div>

          {/* Automatic Live Expense Stock Section in Stock Master Side Panel */}
          <div className="shrink-0 border-t-2 border-[#DBC1B9] dark:border-amber-900/60 bg-[#FFF8F6] dark:bg-[#151210]">
            <div className="px-3 py-1.5 bg-[#FFF1EC] dark:bg-[#231916] border-b border-[#DBC1B9]/70 dark:border-amber-900/40 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowSidebarExpenseStock((v) => !v)}
                className="flex items-center gap-1.5 text-left min-w-0"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#873B1E] dark:text-amber-400 shrink-0" />
                <span className="text-[11.5px] font-bold text-[#873B1E] dark:text-amber-300 truncate">
                  {t('Expense Stock')} ({branchPendingExpenseStockItems.length})
                </span>
                {branchPendingExpenseQty > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#873B1E]/15 dark:bg-amber-900/50 text-[#873B1E] dark:text-amber-200 font-mono text-[10px] font-bold tabular-nums">
                    Qty: {branchPendingExpenseQty}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setExpensePanelModalOpen(true)}
                className="px-2 py-0.5 rounded bg-[#873B1E] hover:bg-[#A65233] text-white text-[10px] font-bold shrink-0 transition"
              >
                {t('Open')}
              </button>
            </div>
            {showSidebarExpenseStock && (
              <div className="max-h-40 overflow-y-auto divide-y divide-[#DBC1B9]/55 dark:divide-zinc-800">
                {branchExpenseStockItems.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-[#6B5B5F] dark:text-zinc-400">
                    {t('No expense items in stock for this branch.')}
                  </div>
                ) : (
                  branchExpenseStockItems.map((expItem) => {
                    const isPending = Number(expItem.availableQuantity || 0) > 0 && expItem.expenseStatus !== 'consumed';
                    return (
                      <button
                        key={expItem.id}
                        type="button"
                        onClick={() => setExpensePanelModalOpen(true)}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#FFF1EC] dark:hover:bg-[#231916] transition flex items-center justify-between gap-2"
                        title={t('Click to open Expense Stock list')}
                      >
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-semibold text-[#231916] dark:text-zinc-100 truncate">
                            {expItem.productName}
                          </div>
                          <div className="text-[10px] font-mono text-[#6B5B5F] dark:text-zinc-400 truncate">
                            {expItem.barcode || expItem.itemCode || expItem.invoiceReference || '—'}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-block px-1.5 py-0.2 rounded-full font-mono text-[10px] font-bold tabular-nums ${
                              isPending
                                ? 'bg-[#FFF0D6] dark:bg-amber-950/70 text-[#78350F] dark:text-amber-300'
                                : 'bg-[#DCFCE7] dark:bg-emerald-950/70 text-[#064E3B] dark:text-emerald-300'
                            }`}
                          >
                            {isPending ? `Qty ${expItem.availableQuantity}` : t('Expensed')}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT PANE: Clean 4-Card Stack (Header + 5 Tiles + [1fr_270px] Spec/Branch + Bottom Ledger) */}
        <div
          className={`flex-1 min-w-0 flex flex-col min-h-0 gap-2 overflow-y-auto lg:overflow-hidden ${
            mobileDetailOpen ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {selectedProduct ? (
            <>
              {/* Mobile Back-to-List Bar */}
              <div className="lg:hidden shrink-0 flex items-center justify-between px-3 py-1.5 bg-white/85 dark:bg-[#10151f] backdrop-blur-md rounded-md border border-[#E2C9CF]/80 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="text-[#884D61] dark:text-cyan-300 font-bold flex items-center gap-1 text-[12px]"
                >
                  <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                  {t('Back to Product List')}
                </button>
                <span className="font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-400 ltr-keep">{selectedProduct.itemCode}</span>
              </div>

              {/* 1. Selected Product Header Card */}
              <div className="shrink-0 bg-white/85 dark:bg-[#10151f] backdrop-blur-md border border-[#E2C9CF]/80 dark:border-zinc-800 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-[0_4px_16px_-8px_rgba(136,77,97,0.1)]">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] leading-[20px] font-bold text-[#3C2F32] dark:text-zinc-100 truncate">
                      {selectedProduct.productName}
                    </h3>
                    <span
                      className={`text-[10px] leading-[12px] font-semibold px-2 py-0.5 rounded-full border ${
                        selectedProduct.statusLabel === 'Available'
                          ? 'bg-[#DCFCE7] dark:bg-emerald-950/60 border-[#0D7A4E]/30 dark:border-emerald-800 text-[#064E3B] dark:text-emerald-300'
                          : selectedProduct.statusLabel === 'Low Stock'
                          ? 'bg-[#FEF3C7] dark:bg-amber-950/60 border-[#B45309]/30 dark:border-amber-800 text-[#78350F] dark:text-amber-300'
                          : selectedProduct.statusLabel === 'Service Work'
                          ? 'bg-[#FFD9E2] dark:bg-indigo-950/60 border-[#884D61]/30 dark:border-indigo-800 text-[#664A52] dark:text-indigo-300'
                          : 'bg-[#FFDADC] dark:bg-rose-950/60 border-[#A8364B]/30 dark:border-rose-800 text-[#6E0523] dark:text-rose-300'
                      }`}
                    >
                      {t(selectedProduct.statusLabel)}
                    </span>
                    {selectedProduct.arabicName && (
                      <span dir="rtl" className="text-[12.5px] font-medium text-[#6B5B5F] dark:text-zinc-300 truncate">
                        {selectedProduct.arabicName}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0 text-[11.5px] leading-[16px] text-[#6B5B5F] dark:text-zinc-400">
                    <span>{selectedProduct.category}</span>
                    {selectedProduct.brand && selectedProduct.brand !== '-' && (
                      <span>· {t('Brand')}: <strong className="font-semibold text-[#3C2F32] dark:text-zinc-200">{selectedProduct.brand}</strong></span>
                    )}
                    <span>· {t('Branch')}: <strong className="font-semibold text-[#3C2F32] dark:text-zinc-200">{selectedProduct.branchName}</strong></span>
                    {!selectedProduct.noStockServiceWork && selectedProduct.productGroupBarcodeCount > 1 && (
                      <span className="px-2 py-0 rounded-full bg-[#FFD9E2]/80 dark:bg-cyan-950/75 border border-[#884D61]/30 dark:border-cyan-800 text-[#622D40] dark:text-cyan-200 text-[10.5px] font-semibold font-mono tabular-nums">
                        {t('Group Total')}: {selectedProduct.productGroupTotalQty} ({selectedProduct.productGroupBarcodeCount} {t('Barcodes')})
                      </span>
                    )}
                  </div>
                </div>

                {/* Compact Action Buttons (Print Barcode, Reprint Barcode, Edit, Full Card, Archive) */}
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleOpenSingleBarcodePrint(
                        selectedProduct,
                        Math.max(1, Math.min(20, selectedProduct.availableStockQty || 1))
                      )
                    }
                    className="px-2.5 py-1.5 rounded bg-[#884D61] hover:bg-[#754052] text-white text-[11.5px] leading-[15px] font-semibold flex items-center gap-1 shadow-xs transition"
                    title={t('Print existing barcode with English + Arabic name on Zebra GC420t')}
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    {t('Print Barcode')}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenSingleBarcodePrint(selectedProduct, 1)}
                    className="px-2.5 py-1.5 rounded bg-white dark:bg-[#1c2536] hover:bg-[#FFF0F2] dark:hover:bg-[#253147] border border-[#E2C9CF] dark:border-zinc-700 text-[#3C2F32] dark:text-zinc-100 text-[11.5px] leading-[15px] font-semibold flex items-center gap-1 transition"
                    title={t('Reprint 1 label using exact existing barcode')}
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#884D61] dark:text-cyan-400" />
                    {t('Reprint')}
                  </button>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        requestEditModalWithPassword(
                          selectedProduct.kind,
                          selectedProduct.primaryRaw,
                          selectedProduct.sourceItemIds,
                          selectedProduct.branchId
                        )
                      }
                      className="px-2.5 py-1.5 rounded bg-white dark:bg-[#1c2536] hover:bg-[#FFF0F2] dark:hover:bg-[#253147] border border-[#E2C9CF] dark:border-zinc-700 text-[#3C2F32] dark:text-zinc-100 text-[11.5px] leading-[15px] font-semibold flex items-center gap-1 transition"
                      title={t('Edit Product (F2)')}
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#6B5B5F] dark:text-amber-300" />
                      {t('Edit')}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setDetailsTarget({
                        itemId: selectedProduct.primaryItemId,
                        module: selectedProduct.detailModule,
                      })
                    }
                    className="px-2.5 py-1.5 rounded bg-white dark:bg-[#1c2536] hover:bg-[#FFF0F2] dark:hover:bg-[#253147] border border-[#E2C9CF] dark:border-zinc-700 text-[#3C2F32] dark:text-zinc-200 text-[11.5px] leading-[15px] font-semibold flex items-center gap-1 transition"
                    title={t('Open Full Stock Card, Batches & IMEIs')}
                  >
                    <Eye className="w-3.5 h-3.5 text-[#6B5B5F] dark:text-zinc-300" />
                    <span className="hidden sm:inline">{t('Stock Card')}</span>
                  </button>

                  {isAdmin && selectedDelCheck.allowed && (
                    <button
                      type="button"
                      onClick={() => {
                        setArchiveTarget({
                          module: selectedProduct.detailModule,
                          id: selectedProduct.primaryItemId,
                          label: selectedProduct.productName,
                        });
                        setArchiveReason('');
                      }}
                      className="p-1.5 rounded bg-[#FFDADC]/80 dark:bg-rose-950/60 hover:bg-[#FFDADC] dark:hover:bg-rose-900/60 border border-[#A8364B]/30 dark:border-rose-800 text-[#6E0523] dark:text-rose-300 transition"
                      title={t('Admin Archive / Soft Delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 2. Standalone 5 Stock Counter Tiles */}
              <div className="shrink-0 grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="bg-white/85 dark:bg-[#141b28] border border-[#E2C9CF]/85 dark:border-zinc-800 rounded px-2.5 py-1.5 text-center">
                  <div className="text-[10px] leading-[12px] uppercase tracking-wider font-semibold text-[#6B5B5F] dark:text-zinc-400">
                    {t('Opening')}
                  </div>
                  <div className="font-mono font-bold text-[14px] leading-[20px] tabular-nums text-[#3C2F32] dark:text-zinc-200 mt-0.5">
                    {selectedProduct.openingStockQty}
                  </div>
                </div>

                <div className="bg-white/85 dark:bg-[#141b28] border border-[#E2C9CF]/85 dark:border-zinc-800 rounded px-2.5 py-1.5 text-center">
                  <div className="text-[10px] leading-[12px] uppercase tracking-wider font-semibold text-[#6B5B5F] dark:text-zinc-400">
                    {t('Purchased')}
                  </div>
                  <div className="font-mono font-bold text-[14px] leading-[20px] tabular-nums text-[#0D7A4E] dark:text-blue-400 mt-0.5">
                    +{selectedProduct.totalPurchasedQty}
                  </div>
                </div>

                <div className="bg-white/85 dark:bg-[#141b28] border border-[#E2C9CF]/85 dark:border-zinc-800 rounded px-2.5 py-1.5 text-center">
                  <div className="text-[10px] leading-[12px] uppercase tracking-wider font-semibold text-[#6B5B5F] dark:text-zinc-400">
                    {t('Sold')}
                  </div>
                  <div className="font-mono font-bold text-[14px] leading-[20px] tabular-nums text-[#A8364B] dark:text-rose-400 mt-0.5">
                    -{selectedProduct.totalSoldQty}
                  </div>
                </div>

                <div className="bg-white/85 dark:bg-[#141b28] border border-[#E2C9CF]/85 dark:border-zinc-800 rounded px-2.5 py-1.5 text-center">
                  <div className="text-[10px] leading-[12px] uppercase tracking-wider font-semibold text-[#6B5B5F] dark:text-zinc-400">
                    {t('Returned')}
                  </div>
                  <div
                    className="font-mono font-bold text-[14px] leading-[20px] tabular-nums text-[#B45309] dark:text-amber-400 mt-0.5"
                    title={`Sales Return: +${selectedProduct.salesReturnQty} | Purchase Return: -${selectedProduct.purchaseReturnQty}`}
                  >
                    {selectedProduct.returnedQty}
                    <span className="text-[11px] font-medium text-[#6B5B5F] dark:text-zinc-400 ms-1">
                      ({selectedProduct.salesReturnQty}/{selectedProduct.purchaseReturnQty})
                    </span>
                  </div>
                </div>

                <div
                  className="col-span-2 sm:col-span-1 bg-[#DCFCE7]/70 dark:bg-emerald-950/60 border border-[#0D7A4E]/60 dark:border-emerald-700 rounded px-2.5 py-1.5 text-center"
                  title={
                    !selectedProduct.noStockServiceWork && selectedProduct.productGroupBarcodeCount > 1
                      ? `${t('Barcode Stock')}: ${selectedProduct.availableStockQty} | ${t('Group Total')}: ${selectedProduct.productGroupTotalQty} (${selectedProduct.productGroupBarcodeCount} ${t('Barcodes')})`
                      : `${t('Available Qty')}: ${selectedProduct.availableStockQty}`
                  }
                >
                  <div className="text-[10px] leading-[12px] uppercase tracking-wider font-semibold text-[#064E3B] dark:text-emerald-300">
                    {!selectedProduct.noStockServiceWork && selectedProduct.productGroupBarcodeCount > 1
                      ? t('Available (BC)')
                      : t('Available')}
                  </div>
                  <div className="font-mono font-bold text-[14px] leading-[20px] tabular-nums text-[#064E3B] dark:text-emerald-200 mt-0.5">
                    {selectedProduct.noStockServiceWork
                      ? 'SVC'
                      : selectedProduct.piecesPerBox && selectedProduct.piecesPerBox > 1
                      ? splitPiecesToBoxesAndLoose(selectedProduct.availableStockQty, selectedProduct.piecesPerBox).formattedLabel
                      : selectedProduct.availableStockQty}
                  </div>
                </div>
              </div>

              {/* 3. Product Metadata Card + 270px Branch-Wise Stock Mini Table */}
              <div className="shrink-0 grid grid-cols-1 xl:grid-cols-[1fr_270px] gap-2 items-start">
                {/* Left: Clean 4-Column Specification Grid */}
                <div className="bg-white/85 dark:bg-[#10151f] backdrop-blur-md border border-[#E2C9CF]/85 dark:border-zinc-800 rounded-md p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('English Product Name')}
                    </div>
                    <div className="text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate mt-0.5" title={selectedProduct.englishName}>
                      {selectedProduct.englishName}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Arabic / Secondary Name')}
                    </div>
                    <div dir="rtl" className="text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate mt-0.5" title={selectedProduct.arabicName}>
                      {selectedProduct.arabicName || '-'}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Item Code')}
                    </div>
                    <div className="font-mono text-[12px] leading-[16px] font-medium text-[#3C2F32] dark:text-zinc-100 ltr-keep truncate mt-0.5">
                      {selectedProduct.itemCode}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Barcode Number')}
                    </div>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className="font-mono text-[12px] leading-[16px] font-semibold text-[#884D61] dark:text-cyan-300 ltr-keep truncate">
                        {selectedProduct.barcode}
                      </span>
                      {selectedProduct.barcode !== '-' && (
                        <button
                          type="button"
                          onClick={() => handleCopyBarcode(selectedProduct.barcode)}
                          className="text-[#6B5B5F] hover:text-[#884D61] dark:text-zinc-400 dark:hover:text-cyan-300 shrink-0"
                          title={t('Copy Barcode')}
                        >
                          {copiedBarcode ? <Check className="w-3 h-3 text-[#0D7A4E] dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Brand')}
                    </div>
                    <div className="text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate mt-0.5">
                      {selectedProduct.brand}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Category')}
                    </div>
                    <div className="text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate mt-0.5" title={selectedProduct.category}>
                      {selectedProduct.category}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Branch Name')}
                    </div>
                    <div className="text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate mt-0.5">
                      {selectedProduct.branchName}
                    </div>
                  </div>

                  <div className="rounded bg-[#FED2FD]/75 dark:bg-amber-950/45 border border-[#765377]/30 dark:border-amber-800/70 px-2 py-1">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#654568] dark:text-amber-300 flex items-center justify-between gap-1">
                      <span className="truncate">{t('Purchase Cost')}</span>
                      {(canViewCost || canViewPricePoints) && (selectedProduct.costCode || selectedProduct.purchaseCost > 0) && (
                        <span className="font-mono text-[10px] font-bold px-1 rounded bg-[#765377]/15 dark:bg-amber-900 text-[#654568] dark:text-amber-100 ltr-keep">
                          {selectedProduct.costCode || erpStore.generatePriceCodeForCost(selectedProduct.purchaseCost).priceCode}
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[12px] leading-[16px] font-bold text-right tabular-nums text-[#654568] dark:text-amber-100 ltr-keep mt-0.5">
                      {canViewCost ? (
                        erpStore.formatMoney(selectedProduct.purchaseCost)
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#654568] dark:text-amber-300/90">
                          <Lock className="w-3 h-3" /> {MASKED_COST_TEXT}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Average Purchase Cost')}
                    </div>
                    <div className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-[#3C2F32] dark:text-zinc-100 ltr-keep mt-0.5">
                      {canViewCost ? (
                        erpStore.formatMoney(selectedProduct.averagePurchaseCost)
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#6B5B5F] dark:text-zinc-400">
                          <Lock className="w-3 h-3" /> {MASKED_COST_TEXT}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {t('Selling Price')}
                    </div>
                    <div className="font-mono text-[12px] leading-[16px] font-semibold tabular-nums text-[#884D61] dark:text-emerald-300 ltr-keep mt-0.5">
                      {canViewSelling ? erpStore.formatMoney(selectedProduct.sellingPrice) : '—'}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {canViewCost ? t('Total Stock Value (Cost)') : t('Total Stock Value (Retail)')}
                    </div>
                    <div className="font-mono text-[12px] leading-[16px] font-medium tabular-nums text-[#3C2F32] dark:text-zinc-100 ltr-keep mt-0.5">
                      {erpStore.formatMoney(canViewCost ? selectedProduct.totalStockCostValue : selectedProduct.totalStockRetailValue)}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div className="text-[10px] leading-[12px] font-semibold text-[#6B5B5F] dark:text-zinc-400">
                      {canViewPricePoints ? t('Price Code / Spec') : t('Variant Spec')}
                    </div>
                    <div className="text-[11.5px] leading-[16px] font-medium text-[#3C2F32] dark:text-zinc-300 truncate mt-0.5">
                      {[
                        canViewPricePoints && selectedProduct.costCode ? selectedProduct.costCode : '',
                        formatRamStorage(selectedProduct.ram, selectedProduct.storage),
                        selectedProduct.kind === 'mobile' && !mobileColorEnabled
                          ? ''
                          : cleanDisplayColor(selectedProduct.color),
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </div>
                  </div>
                </div>

                {/* Right: Compact 270px Branch-Wise Stock Mini Table */}
                <div className="border border-[#E2C9CF]/85 dark:border-zinc-800 rounded-md overflow-hidden flex flex-col bg-white/85 dark:bg-[#0d121b] backdrop-blur-md">
                  <div className="px-3 py-1.5 bg-[#FFF0F2] dark:bg-[#151b28] border-b border-[#E2C9CF] dark:border-zinc-700 flex items-center justify-between text-[12.5px] leading-[17px] font-semibold text-[#3C2F32] dark:text-zinc-200">
                    <span>{t('Branch-Wise Stock')}</span>
                  </div>
                  <div className="max-h-[126px] overflow-y-auto">
                    <table className="w-full table-fixed text-[11.5px]">
                      <thead className="bg-[#FFF0F2]/60 dark:bg-[#151b28]/90 text-[10px] leading-[12px] text-[#6B5B5F] dark:text-zinc-300 border-b border-[#EAD5D9] dark:border-zinc-800">
                        <tr>
                          <th className="w-[48%] text-start px-2 py-1.5 font-semibold truncate">{t('Branch')}</th>
                          <th className="w-[17%] text-end px-1.5 py-1.5 font-semibold">{t('Pur')}</th>
                          <th className="w-[17%] text-end px-1.5 py-1.5 font-semibold">{t('Sold')}</th>
                          <th className="w-[18%] text-end px-2 py-1.5 font-semibold">{t('Avail')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAD5D9]/65 dark:divide-zinc-800/70 font-mono text-[11px] tabular-nums">
                        {selectedProduct.branchBreakdown.map((br) => (
                          <tr key={br.branchId} className="odd:bg-white even:bg-[#FFF8F8] hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]">
                            <td className="px-2 py-1.5 font-sans text-[11.5px] font-medium text-[#3C2F32] dark:text-zinc-200 truncate">
                              {br.branchName}
                            </td>
                            <td className="px-1.5 py-1.5 text-end text-[#3C2F32] dark:text-zinc-300">
                              {br.purchasedQty}
                            </td>
                            <td className="px-1.5 py-1.5 text-end text-[#3C2F32] dark:text-zinc-300">
                              {br.soldQty}
                            </td>
                            <td className="px-2 py-1.5 text-end font-semibold text-[#0D7A4E] dark:text-emerald-400">
                              {br.availableQty}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* 4. Bottom Tabbed Transaction Ledger Card */}
              <div className="flex-1 min-h-[190px] bg-white/85 dark:bg-[#0c1017] backdrop-blur-md rounded-md border border-[#E2C9CF]/85 dark:border-zinc-800 shadow-[0_4px_16px_-8px_rgba(136,77,97,0.1)] flex flex-col overflow-hidden">
                {/* History Section Tabs */}
                <div className="shrink-0 px-3 bg-[#FFF0F2]/90 dark:bg-[#151b28] border-b border-[#E2C9CF] dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setHistoryTab('purchases')}
                      className={`px-2.5 py-2 text-[12px] leading-[16px] font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                        historyTab === 'purchases'
                          ? 'border-[#884D61] dark:border-cyan-400 text-[#884D61] dark:text-cyan-300'
                          : 'border-transparent text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-200'
                      }`}
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      {t('Purchase History')} ({selectedProduct.purchaseHistory.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryTab('sales')}
                      className={`px-2.5 py-2 text-[12px] leading-[16px] font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                        historyTab === 'sales'
                          ? 'border-[#0D7A4E] dark:border-emerald-400 text-[#0D7A4E] dark:text-emerald-300'
                          : 'border-transparent text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-200'
                      }`}
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      {t('Sales History')} ({selectedProduct.salesHistory.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setHistoryTab('movements')}
                      className={`px-2.5 py-2 text-[12px] leading-[16px] font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                        historyTab === 'movements'
                          ? 'border-[#765377] dark:border-indigo-400 text-[#654568] dark:text-indigo-300'
                          : 'border-transparent text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-200'
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      {t('Returns & Adjustments')} ({selectedProduct.movementHistory.length})
                    </button>

                    {selectedProduct.imeiUnits.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHistoryTab('imeis')}
                        className={`px-2.5 py-2 text-[12px] leading-[16px] font-semibold border-b-2 transition flex items-center gap-1.5 whitespace-nowrap ${
                          historyTab === 'imeis'
                            ? 'border-[#B45309] dark:border-amber-400 text-[#B45309] dark:text-amber-300'
                            : 'border-transparent text-[#6B5B5F] dark:text-zinc-400 hover:text-[#3C2F32] dark:hover:text-zinc-200'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        {t('IMEI Units')} ({selectedProduct.imeiUnits.length})
                      </button>
                    )}
                  </div>

                  {/* Live Ledger Formula Verification Caption */}
                  <div className="hidden xl:block text-[11px] font-mono text-[#6B5B5F] dark:text-zinc-400 tabular-nums ltr-keep">
                    {selectedProduct.openingStockQty} + {selectedProduct.totalPurchasedQty} + {selectedProduct.salesReturnQty} − {selectedProduct.totalSoldQty} − {selectedProduct.purchaseReturnQty} = <strong className="text-[#0D7A4E] dark:text-emerald-400">{selectedProduct.availableStockQty}</strong>
                  </div>
                </div>

                {/* History Table Content */}
                <div className="flex-1 overflow-y-auto overflow-x-auto">
                  {historyTab === 'purchases' && (
                    <table className="w-full min-w-[680px] table-fixed text-[12px] border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#FFF0F2]/80 dark:bg-[#151b28] text-[11px] leading-[14px] text-[#6B5B5F] dark:text-zinc-300 border-b border-[#E2C9CF] dark:border-zinc-700">
                        <tr>
                          <th className="w-[12%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Date')}</th>
                          <th className="w-[19%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Supplier / Party')}</th>
                          <th className="w-[14%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Invoice #')}</th>
                          <th className="w-[21%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Item Name')}</th>
                          <th className="w-[7%] text-end px-2 py-1.5 font-semibold truncate">{t('Qty')}</th>
                          <th className="w-[9%] text-end px-2 py-1.5 font-semibold truncate">{t('Rate')}</th>
                          <th className="w-[10%] text-end px-2 py-1.5 font-semibold truncate">{t('Total')}</th>
                          <th className="w-[8%] text-start px-2 py-1.5 font-semibold truncate">{t('Branch')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAD5D9]/65 dark:divide-zinc-800/80">
                        {selectedProduct.purchaseHistory.map((ph) => (
                          <tr key={ph.id} className="odd:bg-white even:bg-[#FFF8F8] hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-[#3C2F32] dark:text-zinc-300 truncate ltr-keep">
                              {ph.purchaseDate}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-100 truncate" title={ph.supplierName}>
                              {ph.supplierName}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#884D61] dark:text-cyan-300 truncate ltr-keep" title={ph.invoiceNumber}>
                              {ph.invoiceNumber}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-300 truncate" title={ph.itemName}>
                              {ph.itemName}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] font-semibold tabular-nums text-[#0D7A4E] dark:text-blue-400">
                              {ph.qty}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#6B5B5F] dark:text-zinc-300 truncate ltr-keep">
                              {canViewCost ? erpStore.formatMoney(ph.purchaseRate) : MASKED_COST_TEXT}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] font-semibold tabular-nums text-[#3C2F32] dark:text-zinc-100 truncate ltr-keep">
                              {canViewCost ? erpStore.formatMoney(ph.totalAmount) : MASKED_COST_TEXT}
                            </td>
                            <td className="px-2 py-1.5 text-[12px] text-[#6B5B5F] dark:text-zinc-400 truncate" title={ph.branchName}>
                              {ph.branchName}
                            </td>
                          </tr>
                        ))}
                        {selectedProduct.purchaseHistory.length === 0 && (
                          <tr>
                            <td colSpan={8} className="px-3 py-6 text-center text-[12px] text-[#6B5B5F] dark:text-zinc-400">
                              {t('No purchase invoice records found for this product in the selected branch scope.')}
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {selectedProduct.purchaseHistory.length > 0 && (
                        <tfoot className="sticky bottom-0 bg-[#FFF0F2]/90 dark:bg-[#151b28] border-t border-[#E2C9CF] dark:border-zinc-700 font-semibold text-[#3C2F32] dark:text-zinc-100">
                          <tr>
                            <td colSpan={4} className="px-2.5 py-1.5 text-end text-[11px]">
                              {t('Total Purchased')}:
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#0D7A4E] dark:text-blue-400">
                              {selectedProduct.totalPurchasedQty}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#6B5B5F] dark:text-zinc-300 truncate ltr-keep">
                              {canViewCost ? `${t('Avg')} ${erpStore.formatMoney(selectedProduct.averagePurchaseCost)}` : MASKED_COST_TEXT}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums truncate ltr-keep">
                              {canViewCost ? erpStore.formatMoney(selectedProduct.totalPurchaseAmount) : MASKED_COST_TEXT}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  )}

                  {historyTab === 'sales' && (
                    <table className="w-full min-w-[680px] table-fixed text-[12px] border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#FFF0F2]/80 dark:bg-[#151b28] text-[11px] leading-[14px] text-[#6B5B5F] dark:text-zinc-300 border-b border-[#E2C9CF] dark:border-zinc-700">
                        <tr>
                          <th className="w-[12%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Date')}</th>
                          <th className="w-[19%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Customer')}</th>
                          <th className="w-[14%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Invoice #')}</th>
                          <th className="w-[21%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Product Name')}</th>
                          <th className="w-[7%] text-end px-2 py-1.5 font-semibold truncate">{t('Qty')}</th>
                          <th className="w-[9%] text-end px-2 py-1.5 font-semibold truncate">{t('Rate')}</th>
                          <th className="w-[10%] text-end px-2 py-1.5 font-semibold truncate">{t('Total')}</th>
                          <th className="w-[8%] text-start px-2 py-1.5 font-semibold truncate">{t('Branch')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAD5D9]/65 dark:divide-zinc-800/80">
                        {selectedProduct.salesHistory.map((sh) => (
                          <tr key={sh.id} className="odd:bg-white even:bg-[#FFF8F8] hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-[#3C2F32] dark:text-zinc-300 truncate ltr-keep">
                              {sh.saleDate}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-100 truncate" title={sh.customerName}>
                              {sh.customerName}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#0D7A4E] dark:text-emerald-400 truncate ltr-keep" title={sh.invoiceNumber}>
                              {sh.invoiceNumber}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-300 truncate" title={sh.productName}>
                              {sh.productName}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] font-semibold tabular-nums text-[#A8364B] dark:text-rose-400">
                              {sh.soldQty}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#3C2F32] dark:text-zinc-300 truncate ltr-keep">
                              {canViewSelling ? erpStore.formatMoney(sh.sellingRate) : '—'}
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] font-semibold tabular-nums text-[#3C2F32] dark:text-zinc-100 truncate ltr-keep">
                              {canViewSelling ? erpStore.formatMoney(sh.totalAmount) : '—'}
                            </td>
                            <td className="px-2 py-1.5 text-[12px] text-[#6B5B5F] dark:text-zinc-400 truncate" title={sh.branchName}>
                              {sh.branchName}
                            </td>
                          </tr>
                        ))}
                        {selectedProduct.salesHistory.length === 0 && (
                          <tr>
                            <td colSpan={8} className="px-3 py-6 text-center text-[12px] text-[#6B5B5F] dark:text-zinc-400">
                              {t('No posted sales invoice records found for this product in the selected branch scope.')}
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {selectedProduct.salesHistory.length > 0 && (
                        <tfoot className="sticky bottom-0 bg-[#FFF0F2]/90 dark:bg-[#151b28] border-t border-[#E2C9CF] dark:border-zinc-700 font-semibold text-[#3C2F32] dark:text-zinc-100">
                          <tr>
                            <td colSpan={4} className="px-2.5 py-1.5 text-end text-[11px]">
                              {t('Total Sold Quantity & Sales Amount')}:
                            </td>
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#A8364B] dark:text-rose-400">
                              {selectedProduct.totalSoldQty}
                            </td>
                            <td />
                            <td className="px-2 py-1.5 text-end font-mono text-[11px] tabular-nums text-[#0D7A4E] dark:text-emerald-400 truncate ltr-keep">
                              {canViewSelling ? erpStore.formatMoney(selectedProduct.totalSalesAmount) : '—'}
                            </td>
                            <td />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  )}

                  {historyTab === 'movements' && (
                    <table className="w-full min-w-[680px] table-fixed text-[12px] border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#FFF0F2]/80 dark:bg-[#151b28] text-[11px] leading-[14px] text-[#6B5B5F] dark:text-zinc-300 border-b border-[#E2C9CF] dark:border-zinc-700">
                        <tr>
                          <th className="w-[12%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Date')}</th>
                          <th className="w-[15%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Type')}</th>
                          <th className="w-[14%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Ref #')}</th>
                          <th className="w-[29%] text-start px-2.5 py-1.5 font-semibold truncate">{t('Party / Branch Route')}</th>
                          <th className="w-[8%] text-end px-2 py-1.5 font-semibold truncate">{t('Qty')}</th>
                          <th className="w-[11%] text-start px-2 py-1.5 font-semibold truncate">{t('Status')}</th>
                          <th className="w-[11%] text-start px-2 py-1.5 font-semibold truncate">{t('Branch')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAD5D9]/65 dark:divide-zinc-800/80">
                        {selectedProduct.movementHistory.map((mv) => (
                          <tr key={mv.id} className="odd:bg-white even:bg-[#FFF8F8] hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-300 truncate ltr-keep">
                              {mv.date}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate">
                              {t(mv.type)}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-[#884D61] dark:text-cyan-300 truncate ltr-keep" title={mv.referenceNumber}>
                              {mv.referenceNumber}
                            </td>
                            <td className="px-2.5 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-300 truncate" title={[mv.partyOrRoute, mv.notes].filter(Boolean).join(' — ')}>
                              <div className="truncate">{mv.partyOrRoute}</div>
                              {mv.notes && <div className="text-[10.5px] text-[#6B5B5F] dark:text-zinc-400 truncate">{mv.notes}</div>}
                            </td>
                            <td
                              className={`px-2 py-1.5 text-end font-mono text-[11px] font-bold tabular-nums ${
                                mv.signedQty > 0
                                  ? 'text-[#0D7A4E] dark:text-emerald-400'
                                  : mv.signedQty < 0
                                  ? 'text-[#A8364B] dark:text-rose-400'
                                  : 'text-[#B45309] dark:text-amber-400'
                              }`}
                            >
                              {mv.signedQty > 0 ? `+${mv.signedQty}` : mv.signedQty < 0 ? mv.signedQty : mv.qty}
                            </td>
                            <td className="px-2 py-1.5 text-[12px] text-[#6B5B5F] dark:text-zinc-300 truncate">
                              {mv.status}
                            </td>
                            <td className="px-2 py-1.5 text-[12px] text-[#6B5B5F] dark:text-zinc-400 truncate" title={mv.branchName}>
                              {mv.branchName}
                            </td>
                          </tr>
                        ))}
                        {selectedProduct.movementHistory.length === 0 && (
                          <tr>
                            <td colSpan={7} className="px-3 py-6 text-center text-[12px] text-[#6B5B5F] dark:text-zinc-400">
                              {t('No returns or manual stock adjustments recorded for this product.')}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}

                  {historyTab === 'imeis' && selectedProduct.imeiUnits.length > 0 && (
                    <table className="w-full min-w-[680px] table-fixed text-[12px] border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#FFF0F2]/80 dark:bg-[#151b28] text-[11px] leading-[14px] text-[#6B5B5F] dark:text-zinc-300 border-b border-[#E2C9CF] dark:border-zinc-700">
                        <tr>
                          <th className="w-[6%] text-start px-2.5 py-1.5 font-semibold">#</th>
                          <th className="w-[34%] text-start px-2.5 py-1.5 font-semibold truncate">{t('IMEI 1 / IMEI 2')}</th>
                          <th className="w-[12%] text-start px-2 py-1.5 font-semibold truncate">{t('Status')}</th>
                          <th className="w-[14%] text-start px-2 py-1.5 font-semibold truncate">{t('Branch')}</th>
                          <th className="w-[17%] text-start px-2 py-1.5 font-semibold truncate">{t('Purchase Ref')}</th>
                          <th className="w-[17%] text-start px-2 py-1.5 font-semibold truncate">{t('Sale Ref')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EAD5D9]/65 dark:divide-zinc-800/80">
                        {selectedProduct.imeiUnits.map((u, idx) => (
                          <tr key={u.id} className="odd:bg-white even:bg-[#FFF8F8] hover:bg-[#FFF0F2] dark:odd:bg-[#0c1017] dark:even:bg-[#111722] dark:hover:bg-[#1a2334]">
                            <td className="px-2.5 py-1.5 font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-400">{idx + 1}</td>
                            <td className="px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#3C2F32] dark:text-zinc-100 truncate ltr-keep">
                              {u.imei1 || '-'}
                              {u.imei2 ? ` / ${u.imei2}` : ''}
                            </td>
                            <td className="px-2 py-1.5 truncate">
                              <span
                                className={`font-semibold uppercase text-[10.5px] ${
                                  u.status === 'in_stock'
                                    ? 'text-[#0D7A4E] dark:text-emerald-400'
                                    : u.status === 'damaged'
                                    ? 'text-[#B45309] dark:text-amber-400'
                                    : 'text-[#6B5B5F] dark:text-zinc-400'
                                }`}
                              >
                                {u.status}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-[12px] text-[#3C2F32] dark:text-zinc-300 truncate">{u.branchName}</td>
                            <td className="px-2 py-1.5 font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-300 truncate ltr-keep">
                              {u.purchaseInvoiceNumber || u.supplierName || '—'}
                            </td>
                            <td className="px-2 py-1.5 font-mono text-[11px] text-[#6B5B5F] dark:text-zinc-300 truncate ltr-keep">
                              {u.saleInvoiceNumber || u.customerName || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 bg-white/80 dark:bg-[#10151f] backdrop-blur-md rounded-md border border-[#E2C9CF]/80 dark:border-zinc-800 flex flex-col items-center justify-center p-6 text-center text-[#6B5B5F] dark:text-zinc-400">
              <Package className="w-8 h-8 text-[#884D61]/50 dark:text-zinc-600 mb-1.5" />
              <div className="font-bold text-[#3C2F32] dark:text-zinc-200 text-[13px]">{t('No Product Selected')}</div>
              <p className="text-[12px] mt-1 max-w-xs">
                {t('Select any product from the left panel to view its consolidated stock ledger, branch breakdown, and purchase/sales history.')}
              </p>
            </div>
          )}
        </div>
      </div>
      )}
      </>
      )}

      {/* HIDDEN PRINTABLE CONSOLIDATED STOCK REPORT (Used strictly by "Print") */}
      <div className="hidden" aria-hidden="true">
        <div ref={stockMasterTableRef} className="p-3 text-slate-900 bg-white">
          <UnifiedPrintHeader
            documentTitle={
              effectiveSelectedBranchId === 'ALL'
                ? 'All Branches — Advanced Stock Master'
                : 'Advanced Stock Master'
            }
            branchId={effectiveSelectedBranchId}
            subtitle={`Consolidated Items: ${filteredProducts.length}`}
            rightMeta={
              <>
                <div>Total Available Qty: <strong>{filteredPrintTotals.available}</strong></div>
                <div>
                  {canViewCost ? 'Total Stock Value (Cost)' : 'Total Stock Value (Retail)'}:{' '}
                  <strong>{erpStore.formatMoney(filteredPrintTotals.totalValue)}</strong>
                </div>
              </>
            }
          />
          <table className="w-full text-[9.5px] border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-1 py-0.5 text-left">#</th>
                <th className="border border-slate-300 px-1 py-0.5 text-left">Code</th>
                <th className="border border-slate-300 px-1 py-0.5 text-left">Barcode</th>
                <th className="border border-slate-300 px-1 py-0.5 text-left">Product Name (EN / AR)</th>
                <th className="border border-slate-300 px-1 py-0.5 text-left">Brand</th>
                <th className="border border-slate-300 px-1 py-0.5 text-left">Category</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Open</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Pur</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Sold</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Ret</th>
                <th className="border border-slate-300 px-1 py-0.5 text-right">Avail</th>
                {(canViewCost || canViewPricePoints) && (
                  <th className="border border-slate-300 px-1 py-0.5 text-right">Cost+Code</th>
                )}
                {canViewSelling && <th className="border border-slate-300 px-1 py-0.5 text-right">Sell</th>}
                <th className="border border-slate-300 px-1 py-0.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map((p, idx) => {
                const displayCostCode =
                  p.costCode || (p.purchaseCost > 0 ? erpStore.generatePriceCodeForCost(p.purchaseCost).priceCode : '');
                return (
                  <tr key={p.uid}>
                    <td className="border border-slate-300 px-1 py-0.5 font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 px-1 py-0.5 font-mono">{p.itemCode}</td>
                    <td className="border border-slate-300 px-1 py-0.5 font-mono">{p.barcode}</td>
                    <td className="border border-slate-300 px-1 py-0.5">
                      <div className="font-semibold">{p.productName}</div>
                      {p.arabicName && <div dir="rtl" className="text-[8.5px] text-slate-600">{p.arabicName}</div>}
                    </td>
                    <td className="border border-slate-300 px-1 py-0.5">{p.brand || '-'}</td>
                    <td className="border border-slate-300 px-1 py-0.5">{p.category}</td>
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">{p.openingStockQty}</td>
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">{p.totalPurchasedQty}</td>
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">{p.totalSoldQty}</td>
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">{p.returnedQty}</td>
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono font-bold">
                      {p.noStockServiceWork ? 'SVC' : p.availableStockQty}
                    </td>
                    {(canViewCost || canViewPricePoints) && (
                      <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                        {canViewCost
                          ? `${p.purchaseCost.toFixed(2)}${displayCostCode ? ` ${displayCostCode}` : ''}`
                          : `${MASKED_COST_TEXT}${displayCostCode ? ` ${displayCostCode}` : ''}`}
                      </td>
                    )}
                    {canViewSelling && (
                      <td className="border border-slate-300 px-1 py-0.5 text-right font-mono">
                        {p.sellingPrice.toFixed(2)}
                      </td>
                    )}
                    <td className="border border-slate-300 px-1 py-0.5 text-right font-mono font-semibold">
                      {(canViewCost ? p.totalStockCostValue : p.totalStockRetailValue).toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td colSpan={6} className="border border-slate-300 px-1.5 py-1 text-right">
                  Totals ({filteredProducts.length} items)
                </td>
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">{filteredPrintTotals.opening}</td>
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">{filteredPrintTotals.purchased}</td>
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">{filteredPrintTotals.sold}</td>
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">{filteredPrintTotals.returned}</td>
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">{filteredPrintTotals.available}</td>
                {(canViewCost || canViewPricePoints) && <td className="border border-slate-300 px-1 py-1" />}
                {canViewSelling && <td className="border border-slate-300 px-1 py-1" />}
                <td className="border border-slate-300 px-1 py-1 text-right font-mono">
                  {filteredPrintTotals.totalValue.toFixed(2)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {detailsTarget && (
        <ProductStockDetailsModal
          itemId={detailsTarget.itemId}
          module={detailsTarget.module}
          currentUser={currentUser}
          branchFilter={effectiveSelectedBranchId}
          initialTab="purchases"
          readOnly={detailsTarget.readOnly}
          onClose={() => setDetailsTarget(null)}
          onPrintBarcode={(p) => {
            const fullProd =
              erpStore.mobilePhones.find((m) => m.id === detailsTarget.itemId) ||
              erpStore.watches.find((w) => w.id === detailsTarget.itemId) ||
              erpStore.accessories.find((a) => a.id === detailsTarget.itemId);
            setSinglePrintCopies(1);
            setPrintLabelItem(
              buildUnifiedStickerItem(
                {
                  id: detailsTarget.itemId,
                  branchId:
                    (fullProd as any)?.branchId ||
                    p.branchId ||
                    (effectiveSelectedBranchId !== 'ALL' ? effectiveSelectedBranchId : erpStore.activeBranchId),
                  nameEn: p.nameEn,
                  localName: p.localName || '',
                  ram: (fullProd as any)?.ram,
                  storage: (fullProd as any)?.storage || (fullProd as any)?.storageRam,
                  itemCode: p.itemCode,
                  barcode: p.barcode,
                  sellingPrice: p.price,
                  barcodePrintPrice: p.barcodePrintPrice,
                  priceCode: p.priceCode || '',
                },
                priceMap
              )
            );
          }}
        />
      )}

      {/* FULL-SCREEN ADD / EDIT ITEM WORKSPACE (Portaled cleanly to document.body) */}
      {modalOpen && (() => {
        const inventoryModalNode = (
        <div
          dir={dir}
          data-modal-layer={editingId ? 'product-edit' : 'add-product'}
          className={`fixed inset-0 ${editingId ? 'z-[130]' : 'z-[110]'} bg-slate-50 dark:bg-slate-950 flex flex-col overflow-hidden text-xs`}
        >
          {/* Top Sticky Action Bar — Balanced Compact */}
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3.5 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shadow-sm shrink-0">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={requestCloseProductModal}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold flex items-center gap-1.5 text-xs"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Cancel')}
              </button>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                  {editingId ? t('Edit Item / Product') : t('+ Add New Item (Full-Screen Entry)')}
                </h3>
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {t('Branch')}: <strong className="text-cyan-700 dark:text-cyan-300">{erpStore.getBranchName(modalPreviewBranchId)}</strong> · {t('Separated Mobile, Watch & Stock Categories')}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveProduct(false)}
                className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black shadow-sm text-xs"
              >
                {editingId ? t('Save Changes') : t('Save Item')}
              </button>
              <button
                type="button"
                onClick={() => handleSaveProduct(true)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-cyan-400 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-black flex items-center gap-1.5 text-xs"
              >
                <Printer className="w-3.5 h-3.5" /> {t('Save & Print Label')}
              </button>
            </div>
          </div>

          {/* Scrollable Balanced Compact Form Body + Live Side Preview */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            <div className="max-w-7xl mx-auto flex flex-col lg:flex-row gap-3.5 items-start">
            <div
              ref={addFormBodyRef}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
                const target = e.target as HTMLElement | null;
                if (!target) return;
                const tag = target.tagName;
                if (tag === 'BUTTON' || tag === 'TEXTAREA' || target.dataset.enterCustom === 'true') return;
                if (tag !== 'INPUT' && tag !== 'SELECT') return;
                if (tag === 'INPUT' && ((target as HTMLInputElement).type === 'checkbox' || (target as HTMLInputElement).type === 'radio')) {
                  return;
                }
                e.preventDefault();
                if (target === addNameInputRef.current && addModelInputRef.current && !addModelInputRef.current.disabled) {
                  addModelInputRef.current.focus();
                  return;
                }
                const container = addFormBodyRef.current;
                if (!container) return;
                const focusables = Array.from(
                  container.querySelectorAll<HTMLElement>(
                    'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]), select:not([disabled])'
                  )
                ).filter((el) => el.offsetParent !== null && el.tabIndex !== -1);
                const idx = focusables.indexOf(target);
                if (idx !== -1 && idx + 1 < focusables.length) {
                  focusables[idx + 1].focus();
                }
              }}
              className="add-category-compact flex-1 min-w-0 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-sm"
            >
              {feedback?.type === 'err' && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-400 dark:border-rose-600 text-rose-800 dark:text-rose-200 font-bold text-xs">
                  {feedback.text}
                </div>
              )}
              {!feedback?.text && modalDuplicateAnalysis.exactMatch && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-400 dark:border-rose-700 text-rose-800 dark:text-rose-200 font-bold text-xs">
                  {t('Already entered')}: &ldquo;{modalDuplicateAnalysis.exactMatch.nameEn}&rdquo;
                  {modalDuplicateAnalysis.exactMatch.specLabel ? ` (${modalDuplicateAnalysis.exactMatch.specLabel})` : ''} —{' '}
                  {t('This Name, Model and GB/RAM already exists in this branch and department.')}
                </div>
              )}

              {/* Separate Product Category Selector */}
              <div className="space-y-1.5">
                <label className="text-slate-700 dark:text-slate-300 font-black uppercase text-[10.5px] block">
                  {t('1. Select Category *')}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {[
                    { id: 'mobile', label: t('Mobile'), sub: t('Phone / Tablet') },
                    { id: 'watch', label: t('Watch'), sub: t('Smart / Analog Watch') },
                    { id: 'normal_stock', label: t('General Accessories'), sub: t('Covers, Routers, Cables...') },
                    { id: 'service', label: t('Mobile Repairing'), sub: t('Repair Parts & Service') },
                    { id: 'no_stock_service', label: t('No Stock Item / Service'), sub: t('Billable at 0 Stock') },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!!editingId}
                      onClick={() => {
                        const nextCat = opt.id as InventoryItemType;
                        setCatType(nextCat);
                        setShowAddSubCat(false);
                        setNewAccessorySubCat('');
                        if (nextCat === 'normal_stock') {
                          setSubCategory(managedAccessorySubCategories[0] || 'Mobile Cover');
                          setNoStockServiceWork(false);
                          setDeviceType('');
                          setBrand('');
                          setCustomBrand('');
                          setRam('');
                          setStorage('');
                          setImei1('');
                          setWarrantyPeriod('No Warranty');
                        } else if (nextCat === 'no_stock_service') {
                          setSubCategory('No Stock Item');
                          setNoStockServiceWork(true);
                          setNoStockWorkKind('no_stock_item');
                          setNoStockTargetCategory('normal');
                          setRepairingStockQty('0');
                          setMinStockAlert('0');
                          setDeviceType('');
                          setBrand('');
                          setCustomBrand('');
                          setRam('');
                          setStorage('');
                          setImei1('');
                          setWarrantyPeriod('No Warranty');
                        } else if (nextCat === 'service') {
                          setSubCategory('LCD / Display');
                          setNoStockServiceWork(false);
                          setNoStockWorkKind('service_work');
                          setNoStockTargetCategory('repairing');
                          setWarrantyPeriod('30 Days');
                          if (!brand || WATCH_BRAND_PRESETS.includes(brand)) {
                            setBrand(managedBrands[0] || 'Samsung');
                          }
                        } else if (nextCat === 'watch') {
                          setNoStockServiceWork(false);
                          setDeviceType('');
                          setRam('');
                          setStorage('');
                          setImei1('');
                          if (!WATCH_BRAND_PRESETS.includes(brand) && brand !== '__OTHER__') {
                            setBrand(WATCH_BRAND_PRESETS[0]);
                          }
                        } else {
                          setNoStockServiceWork(false);
                          if (!brand || (WATCH_BRAND_PRESETS.includes(brand) && !managedBrands.includes(brand))) {
                            setBrand(managedBrands[0] || 'Samsung');
                          }
                        }
                      }}
                      className={`px-2.5 py-2 rounded-xl border text-start transition disabled:opacity-60 ${
                        catType === opt.id
                          ? 'bg-cyan-600 border-cyan-600 text-white shadow'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      <div className="font-black text-[11px] leading-tight">{opt.label}</div>
                      <div className={`text-[9.5px] mt-0.5 leading-tight ${catType === opt.id ? 'text-cyan-100' : 'text-slate-500'}`}>
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {catType === 'watch' ? (
                <div className="space-y-4">
                  {/* Watch Company / Brand */}
                  <div>
                    <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                      {t('Company / Brand *')}
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {WATCH_BRAND_PRESETS.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setBrand(b);
                            setCustomBrand('');
                          }}
                          className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                            brand === b
                              ? 'bg-cyan-600 border-cyan-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setBrand('__OTHER__')}
                        className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                          brand === '__OTHER__'
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                        }`}
                      >
                        {t('+ Other Brand')}
                      </button>
                    </div>
                    {brand === '__OTHER__' && (
                      <input
                        type="text"
                        value={customBrand}
                        onChange={(e) => setCustomBrand(e.target.value)}
                        placeholder={t('Enter watch company / brand name...')}
                        className="w-full max-w-md bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    )}
                  </div>

                  {/* Watch Name, Model Number & Supplier Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Watch Name *')}
                      </label>
                      <input
                        ref={addNameInputRef}
                        type="text"
                        value={prodNameEn}
                        onChange={(e) => {
                          const v = e.target.value;
                          lastAutoFilledBrandRef.current = '';
                          setProdNameEn(v);
                          syncModalLocalName(v, model);
                          if (!codeManuallyEdited) {
                            setProductCode(computeModalAutoItemCode(v));
                          }
                        }}
                        placeholder={t('e.g. Casio G-Shock Classic...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Model Number')}
                      </label>
                      <input
                        ref={addModelInputRef}
                        type="text"
                        value={model}
                        onChange={(e) => {
                          const nextModel = e.target.value;
                          setModel(nextModel);
                          if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
                            setProductCode(computeModalAutoItemCode(prodNameEn, { nextModel }));
                          }
                          syncModalLocalName(prodNameEn, nextModel);
                        }}
                        placeholder={t('e.g. GA-2100-1A1 / EFV-100D')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Supplier Name (Purchased From)')}
                      </label>
                      <input
                        type="text"
                        list="watch-supplier-options"
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder={t('Select or type supplier name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                      <datalist id="watch-supplier-options">
                        {supplierOptions.map((sup) => (
                          <option key={sup} value={sup} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  {/* Purchase Price, Selling Price & Auto-Generated Price Code */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                        {`${t('Purchase Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        emptyWhenZero={true}
                        disabled={isReadOnly}
                        value={Number(purchasePrice) || 0}
                        onChangeValue={(v) => {
                          const nextRate = v > 0 ? v : 0;
                          setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                          setPriceCodeInput(
                            nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                          );
                        }}
                        className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                        {`${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        emptyWhenZero={true}
                        disabled={!allowEditSelling}
                        value={Number(sellingPrice) || 0}
                        onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                        placeholder="0.00"
                        className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                        {t('Auto-Generated Price Code')}
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={priceCodeInput}
                        onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                        placeholder={t('Auto-fills from Purchase Price')}
                        className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                      />
                    </div>
                  </div>

                  {/* Barcode + Local Name */}
                  <div className={`grid grid-cols-1 ${editingId ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 p-3.5 rounded-xl bg-cyan-50/40 dark:bg-slate-950/60 border border-cyan-200 dark:border-slate-800`}>
                    {editingId && (
                      <div>
                        <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                          {t('Quantity (Stock)')}
                        </label>
                        <NumericInput
                          mode="integer"
                          min={0}
                          defaultOnBlur={0}
                          disabled={isReadOnly}
                          value={Number(watchStockQty) || 0}
                          onChangeValue={(v) => setWatchStockQty(String(Math.max(0, Math.floor(v))))}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                        />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-bold">
                          {t('Barcode *')}
                        </label>
                        <span className="font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 ltr-keep">
                          {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(editingTargetBranchId, false)}xxxxxx)
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={barcode}
                        title={t('Auto-generated unique branch barcode (read-only)')}
                        className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Local Name')} ({effectiveLocalLang === 'ar' ? t('Arabic') : effectiveLocalLang === 'hi' ? t('Hindi') : t('Nepali')})
                      </label>
                      <input
                        type="text"
                        dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                        value={prodLocalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalManuallyEdited(val.trim().length > 0);
                          setProdLocalName(val);
                        }}
                        placeholder={t('Auto-translates live from English Name...')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              ) : catType === 'service' ? (
                <div className="space-y-4">
                  {/* Dedicated Add Repairing Stock & No Stock Service Work Section (Moved from Mobile Repairing into Add Product) */}
                  <div className="p-3.5 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/70 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Wrench className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-black text-purple-900 dark:text-purple-200">
                          {t('Add Repairing Stock / Service Work')}
                        </div>
                        <div className="text-[10.5px] text-purple-700 dark:text-purple-300">
                          {t('Manage Mobile Repairing spare part stock or non-stock repair service work items from Add Product.')}
                        </div>
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 cursor-pointer select-none shadow-sm">
                      <input
                        type="checkbox"
                        checked={noStockServiceWork}
                        disabled={isReadOnly}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setNoStockServiceWork(checked);
                          if (checked) {
                            setRepairingStockQty('0');
                            setMinStockAlert('0');
                            if (!subCategory || subCategory === 'LCD / Display' || subCategory === 'Spare Parts') {
                              setSubCategory('Service / Repair Work');
                            }
                          } else if (subCategory === 'Service / Repair Work') {
                            setSubCategory('LCD / Display');
                          }
                        }}
                        className="w-4 h-4 accent-indigo-600 rounded"
                      />
                      <div>
                        <div className="text-[11px] font-black text-indigo-800 dark:text-indigo-200 leading-tight">
                          {t('No Stock Service Work')}
                        </div>
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-tight">
                          {t('No physical stock required · Always selectable at 0 qty')}
                        </div>
                      </div>
                    </label>
                  </div>

                  {/* Compatible Brand Quick-Select */}
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Compatible Brand')}
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {managedBrands.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setBrand(b);
                            setCustomBrand('');
                          }}
                          className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                            brand === b
                              ? 'bg-purple-600 border-purple-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setBrand('__OTHER__')}
                        className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                          brand === '__OTHER__'
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                        }`}
                      >
                        {t('+ Other Brand')}
                      </button>
                    </div>
                    {brand === '__OTHER__' && (
                      <div className="flex gap-1.5 max-w-md">
                        <input
                          type="text"
                          value={customBrand}
                          onChange={(e) => setCustomBrand(e.target.value)}
                          placeholder={t('Enter compatible brand...')}
                          className="flex-1 bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = customBrand.trim();
                            if (!clean) return;
                            erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                            setBrand(clean);
                            setCustomBrand('');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                        >
                          {t('Save Brand')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Part / Service Name, Part Type & Item Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {noStockServiceWork ? t('2. Service Work Name (English) *') : t('2. Repairing Part Name (English) *')}
                      </label>
                      <input
                        type="text"
                        value={prodNameEn}
                        onChange={(e) => {
                          const v = e.target.value;
                          setProdNameEn(v);
                          if (!localManuallyEdited) {
                            setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                          }
                          if (!codeManuallyEdited) {
                            setProductCode(
                              v.trim()
                                ? erpStore.generateCleanItemCodeFromName(v.trim(), editingId, editingTargetBranchId)
                                : ''
                            );
                          }
                        }}
                        placeholder={noStockServiceWork ? t('e.g. Software Flash / Water Damage Cleaning / IC Reballing') : t('e.g. iPhone 14 Pro OLED LCD Display')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Part Type / Sub-Category *')}
                      </label>
                      <select
                        value={REPAIR_PART_CATEGORIES.includes(subCategory) ? subCategory : 'Other Spare Part'}
                        onChange={(e) => {
                          const nextSub = e.target.value;
                          setSubCategory(nextSub);
                          if (nextSub === 'No Stock Service') {
                            setNoStockServiceWork(true);
                            setRepairingStockQty('0');
                            setMinStockAlert('0');
                          }
                        }}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      >
                        {REPAIR_PART_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                      </label>
                      <input
                        type="text"
                        readOnly={!isAdmin}
                        value={productCode}
                        onChange={(e) => {
                          if (!isAdmin) return;
                          setCodeManuallyEdited(true);
                          setProductCode(e.target.value);
                        }}
                        placeholder={t('Auto-generated from Name')}
                        className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${!isAdmin ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                      {isDuplicateItemCodeWarning && (
                        <p className="text-[10px] text-rose-600 font-bold mt-1">
                          {t('Duplicate Item Code — must be unique!')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Barcode + Local Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-purple-50/40 dark:bg-slate-950/60 border border-purple-200 dark:border-slate-800">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-bold">
                          {t('3. Barcode (Auto Branch-Unique) *')}
                        </label>
                        <span className="font-mono text-[10px] font-semibold text-purple-700 dark:text-purple-300 ltr-keep">
                          {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(editingTargetBranchId, false)}xxxxxx)
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={barcode}
                        title={t('Auto-generated unique branch barcode (read-only)')}
                        className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Local Name')} ({effectiveLocalLang === 'ar' ? t('Arabic') : effectiveLocalLang === 'hi' ? t('Hindi') : t('Nepali')})
                      </label>
                      <input
                        type="text"
                        dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                        value={prodLocalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalManuallyEdited(val.trim().length > 0);
                          setProdLocalName(val);
                        }}
                        placeholder={t('Auto-translates live from English Name...')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Pricing & Auto Price Code */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                          {`${t('4. Purchase Rate / Cost Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={isReadOnly}
                          value={Number(purchasePrice) || 0}
                          onChangeValue={(v) => {
                            const nextRate = v > 0 ? v : 0;
                            setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                            setPriceCodeInput(
                              nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                            );
                          }}
                          className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                          {t('Price Code (Auto-Generated)')}
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={priceCodeInput}
                          onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                          placeholder={t('Auto-fills from Purchase Rate')}
                          className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                          {`${t('5. Selling Rate')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditSelling}
                          value={Number(sellingPrice) || 0}
                          onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                          placeholder={`${t('Selling / Service charge')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                          className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                          {`${t('Barcode Print Price (MRP / Shelf Price)')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditBarcodePrice}
                          value={Number(mrp) || 0}
                          onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                          placeholder={t('Independent label price (Optional)')}
                          className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Alert & Metadata (Repairing Stock Qty hidden on new item creation — stock enters via Purchase Entry) */}
                  <div className={`grid grid-cols-1 ${editingId ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3`}>
                    {editingId && (
                      <div>
                        <label className="text-purple-700 dark:text-purple-300 block mb-1 font-bold">
                          {t('Repairing Stock Qty')}
                        </label>
                        {noStockServiceWork ? (
                          <div className="w-full bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl px-3 py-2 text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold">
                            {t('Not Required (No Stock)')}
                          </div>
                        ) : (
                          <NumericInput
                            mode="integer"
                            min={0}
                            defaultOnBlur={0}
                            disabled={isReadOnly}
                            value={Number(repairingStockQty) || 0}
                            onChangeValue={(v) => setRepairingStockQty(String(Math.max(0, Math.round(v))))}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-purple-300 dark:border-purple-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                          />
                        )}
                      </div>
                    )}
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Low Stock Alert')}
                      </label>
                      {noStockServiceWork ? (
                        <div className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-[11px] text-slate-500">
                          {t('Untracked')}
                        </div>
                      ) : (
                        <NumericInput
                          mode="integer"
                          min={0}
                          defaultOnBlur={0}
                          disabled={isReadOnly}
                          value={Number(minStockAlert) || 0}
                          onChangeValue={(v) => setMinStockAlert(String(Math.max(0, Math.round(v))))}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                        />
                      )}
                    </div>
                    <WarrantyField
                      value={warrantyPeriod}
                      onChange={setWarrantyPeriod}
                      disabled={isReadOnly}
                    />
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Supplier Name')}
                      </label>
                      <input
                        type="text"
                        list="repairing-supplier-options"
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder={t('Supplier name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                      <datalist id="repairing-supplier-options">
                        {supplierOptions.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Notes / Description')}
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={t('Compatibility notes or service work details...')}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              ) : catType === 'normal_stock' ? (
                <div className="space-y-4">
                  {/* Dedicated General Accessories Form — NO Device Type, NO Mobile/Watch Brand Selectors */}
                  <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-teal-900 dark:text-teal-200 font-black uppercase text-[11px]">
                        {t('2. Accessory Sub-Category *')}
                      </label>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => setShowAddSubCat((prev) => !prev)}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-teal-400 dark:border-teal-700 text-teal-700 dark:text-teal-300 font-bold text-[11px] hover:bg-teal-50 dark:hover:bg-teal-950/50 transition"
                        >
                          {t('+ Add New Sub-Category')}
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {managedAccessorySubCategories.map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => setSubCategory(sub)}
                          className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] transition ${
                            subCategory === sub
                              ? 'bg-teal-600 border-teal-600 text-white shadow-sm'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-teal-400'
                          }`}
                        >
                          {t(sub)}
                        </button>
                      ))}
                    </div>
                    {showAddSubCat && (
                      <div className="flex flex-wrap gap-1.5 pt-1 max-w-md">
                        <input
                          type="text"
                          data-enter-custom="true"
                          value={newAccessorySubCat}
                          onChange={(e) => setNewAccessorySubCat(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = newAccessorySubCat.trim().replace(/\s+/g, ' ');
                              if (!clean) return;
                              const dupSub = managedAccessorySubCategories.find(
                                (s) => normalizeCatalogText(s) === normalizeCatalogText(clean)
                              );
                              if (dupSub) {
                                setFeedback({
                                  type: 'err',
                                  text: `${t('Already entered')}: "${dupSub}" ${t('sub-category already exists.')}`,
                                });
                                return;
                              }
                              setFeedback(null);
                              erpStore.addAccessorySubCategory(clean, currentUser.name, currentUser.role);
                              setSubCategory(clean);
                              setNewAccessorySubCat('');
                              setShowAddSubCat(false);
                            }
                          }}
                          placeholder={t('Enter new sub-category (e.g. Car Mount, Smart Ring)...')}
                          className="flex-1 bg-white dark:bg-slate-950 border border-teal-400 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = newAccessorySubCat.trim().replace(/\s+/g, ' ');
                            if (!clean) return;
                            const dupSub = managedAccessorySubCategories.find(
                              (s) => normalizeCatalogText(s) === normalizeCatalogText(clean)
                            );
                            if (dupSub) {
                              setFeedback({
                                type: 'err',
                                text: `${t('Already entered')}: "${dupSub}" ${t('sub-category already exists.')}`,
                              });
                              return;
                            }
                            setFeedback(null);
                            erpStore.addAccessorySubCategory(clean, currentUser.name, currentUser.role);
                            setSubCategory(clean);
                            setNewAccessorySubCat('');
                            setShowAddSubCat(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold text-[11px]"
                        >
                          {t('Save Sub-Category')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Product Name (English) + Local Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Product Name (English) *')}
                      </label>
                      <input
                        type="text"
                        value={prodNameEn}
                        onChange={(e) => {
                          const v = e.target.value;
                          setProdNameEn(v);
                          if (!localManuallyEdited) {
                            setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                          }
                          if (!codeManuallyEdited) {
                            setProductCode(
                              v.trim()
                                ? erpStore.generateCleanItemCodeFromName(v.trim(), editingId, editingTargetBranchId)
                                : ''
                            );
                          }
                        }}
                        placeholder={t('e.g. Fast Type-C Charger 65W / Silicone Mobile Cover / TP-Link Router')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Local Name')} ({effectiveLocalLang === 'ar' ? t('Arabic') : effectiveLocalLang === 'hi' ? t('Hindi') : t('Nepali')})
                      </label>
                      <input
                        type="text"
                        dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                        value={prodLocalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalManuallyEdited(val.trim().length > 0);
                          setProdLocalName(val);
                        }}
                        placeholder={t('Auto-translates live from English Name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Purchase Price, Selling Price, Price Code & Barcode Print Price */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                          {`${t('Purchase Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={isReadOnly}
                          value={Number(purchasePrice) || 0}
                          onChangeValue={(v) => {
                            const nextRate = v > 0 ? v : 0;
                            setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                            setPriceCodeInput(
                              nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                            );
                          }}
                          className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                          {`${t('Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditSelling}
                          value={Number(sellingPrice) || 0}
                          onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                          placeholder={`${t('Selling price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                          className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                          {t('Price Code')}
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={priceCodeInput}
                          onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                          placeholder={t('Auto-fills from Purchase Price')}
                          className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                        />
                      </div>
                    </div>

                    <div className={`grid grid-cols-1 ${editingId ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 pt-2 border-t border-slate-200 dark:border-slate-800`}>
                      {editingId && (
                        <div>
                          <label className="text-teal-700 dark:text-teal-300 block mb-1 font-bold">
                            {t('Quantity (Stock) *')}
                          </label>
                          <NumericInput
                            mode="integer"
                            min={0}
                            defaultOnBlur={0}
                            disabled={isReadOnly}
                            value={Number(repairingStockQty) || 0}
                            onChangeValue={(v) => setRepairingStockQty(String(Math.max(0, Math.round(v))))}
                            className="w-full bg-white dark:bg-slate-950 border border-teal-400 dark:border-teal-600 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                          />
                        </div>
                      )}
                      <div>
                        <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                          {t('Low Stock Alert')}
                        </label>
                        <NumericInput
                          mode="integer"
                          min={0}
                          defaultOnBlur={0}
                          disabled={isReadOnly}
                          value={Number(minStockAlert) || 0}
                          onChangeValue={(v) => setMinStockAlert(String(Math.max(0, Math.round(v))))}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-semibold">
                          {t('Barcode Print Price (Optional)')}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditBarcodePrice}
                          value={Number(mrp) || 0}
                          onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                          placeholder={t('Label MRP (Optional)')}
                          className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Barcode & Item Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-teal-50/40 dark:bg-slate-950/60 border border-teal-200 dark:border-slate-800">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-bold">
                          {t('Barcode (Auto Branch-Unique) *')}
                        </label>
                        <span className="font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-300 ltr-keep">
                          {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(editingTargetBranchId, false)}xxxxxx)
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={barcode}
                        title={t('Auto-generated unique branch barcode (read-only)')}
                        className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                      </label>
                      <input
                        type="text"
                        readOnly={!isAdmin}
                        value={productCode}
                        onChange={(e) => {
                          if (!isAdmin) return;
                          setCodeManuallyEdited(true);
                          setProductCode(e.target.value);
                        }}
                        placeholder={t('Auto-generated from Name')}
                        className={`w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${!isAdmin ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                      {isDuplicateItemCodeWarning && (
                        <p className="text-[10px] text-rose-600 font-bold mt-1">
                          {t('Duplicate Item Code — must be unique!')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Supplier, Warranty & Notes */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Supplier Name')}
                      </label>
                      <input
                        type="text"
                        list="general-acc-supplier-options"
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder={t('Supplier name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                      <datalist id="general-acc-supplier-options">
                        {supplierOptions.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </div>
                    <WarrantyField
                      value={warrantyPeriod}
                      onChange={setWarrantyPeriod}
                      disabled={isReadOnly}
                    />
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Notes / Description')}
                      </label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={t('Optional notes...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              ) : catType === 'no_stock_service' ? (
                <div className="space-y-4">
                  {/* Dedicated No Stock Item / Service Work Form — Billable Freely at 0 Stock */}
                  <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <Wrench className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <div>
                        <div className="text-xs font-black text-indigo-900 dark:text-indigo-200">
                          {t('No Stock Item / Service Work (Always Billable at 0 Stock)')}
                        </div>
                        <div className="text-[10.5px] text-indigo-700 dark:text-indigo-300">
                          {t('Choose whether this is a regular No Stock Item or Service Work, and pick its target category. Only Service Work appears in Mobile Repairing.')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-300 block mb-1">
                          {t('No Stock Type *')}
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setNoStockWorkKind('no_stock_item');
                              if (noStockTargetCategory === 'repairing') {
                                setNoStockTargetCategory('normal');
                              }
                              setSubCategory('No Stock Item');
                            }}
                            className={`px-2.5 py-2 rounded-lg border text-left transition text-[11px] font-bold ${
                              noStockWorkKind === 'no_stock_item'
                                ? 'bg-blue-700 border-blue-700 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-400'
                            }`}
                          >
                            <div>{t('Normal')}</div>
                            <div className={`text-[9.5px] font-medium ${noStockWorkKind === 'no_stock_item' ? 'text-blue-100' : 'text-slate-500'}`}>
                              {t('Mobile · Watch · General (All 3)')}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNoStockWorkKind('service_work');
                              setNoStockTargetCategory('repairing');
                              setSubCategory('No Stock Service');
                            }}
                            className={`px-2.5 py-2 rounded-lg border text-left transition text-[11px] font-bold ${
                              noStockWorkKind === 'service_work'
                                ? 'bg-violet-700 border-violet-700 text-white shadow-sm'
                                : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-violet-400'
                            }`}
                          >
                            <div>{t('Service')}</div>
                            <div className={`text-[9.5px] font-medium ${noStockWorkKind === 'service_work' ? 'text-violet-100' : 'text-slate-500'}`}>
                              {t('Mobile Repairing / Service')}
                            </div>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-300 block mb-1">
                          {t('Target Category / Department *')}
                        </label>
                        <select
                          value={noStockTargetCategory}
                          onChange={(e) => {
                            const nextTarget = e.target.value as NoStockTargetCategory;
                            setNoStockTargetCategory(nextTarget);
                            if (nextTarget === 'repairing') {
                              setNoStockWorkKind('service_work');
                              setSubCategory('No Stock Service');
                            } else {
                              setNoStockWorkKind('no_stock_item');
                              setSubCategory('No Stock Item');
                            }
                          }}
                          className="w-full h-[46px] bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-lg px-3 text-xs font-bold text-slate-900 dark:text-white"
                        >
                          <option value="normal">{t('Normal (Mobile + Watch + General Accessories)')}</option>
                          <option value="repairing">{t('Service (Mobile Repairing)')}</option>
                          <option value="mobile">{t('Mobile Category Only')}</option>
                          <option value="watch">{t('Watch Category Only')}</option>
                          <option value="general_accessories">{t('General Accessories Only')}</option>
                        </select>
                      </div>
                    </div>

                    <div className="text-[10.5px] font-semibold px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-indigo-200/80 dark:border-indigo-800/60 text-slate-700 dark:text-slate-300">
                      {noStockTargetCategory === 'repairing'
                        ? t('Shows in Mobile Repairing -> Repairing Items & POS Bill (Service / Repairing).')
                        : noStockTargetCategory === 'watch'
                        ? t('Shows in Watch POS & Stock Master (NOT in Mobile Repairing). Counts in Watch Sales & Watch Cash.')
                        : noStockTargetCategory === 'mobile'
                        ? t('Shows in Mobile POS & Stock Master (NOT in Mobile Repairing). Counts in Mobile Sales & Mobile Cash.')
                        : noStockTargetCategory === 'general_accessories'
                        ? t('Shows in General / Unified POS & Stock Master (NOT in Mobile Repairing). Counts in Normal Cash.')
                        : t('Shows in Mobile, Watch & General Accessories (all 3) and bills in all 3 + POS Bill (NOT in Mobile Repairing).')}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {noStockTargetCategory === 'repairing'
                          ? t('Service Name (English) *')
                          : t('No Stock Item Name (English) *')}
                      </label>
                      <input
                        type="text"
                        value={prodNameEn}
                        onChange={(e) => {
                          const v = e.target.value;
                          setProdNameEn(v);
                          if (!localManuallyEdited) {
                            setProdLocalName(resolveTranslatedName(v, effectiveLocalLang));
                          }
                          if (!codeManuallyEdited) {
                            setProductCode(
                              v.trim()
                                ? erpStore.generateCleanItemCodeFromName(v.trim(), editingId, editingTargetBranchId)
                                : ''
                            );
                          }
                        }}
                        placeholder={t('e.g. Software Flash / Screen Installation / Water Damage Cleaning')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Local Name')} ({effectiveLocalLang === 'ar' ? t('Arabic') : effectiveLocalLang === 'hi' ? t('Hindi') : t('Nepali')})
                      </label>
                      <input
                        type="text"
                        dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                        value={prodLocalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalManuallyEdited(val.trim().length > 0);
                          setProdLocalName(val);
                        }}
                        placeholder={t('Auto-translates live from English Name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                        {t('Service Cost (Optional, QAR)')}
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        emptyWhenZero={true}
                        disabled={isReadOnly}
                        value={Number(purchasePrice) || 0}
                        onChangeValue={(v) => {
                          const nextRate = v > 0 ? v : 0;
                          setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                          setPriceCodeInput(
                            nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                          );
                        }}
                        className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                        {`${t('Service Charge / Selling Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                      </label>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        emptyWhenZero={true}
                        disabled={!allowEditSelling}
                        value={Number(sellingPrice) || 0}
                        onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                        placeholder={`${t('Service charge')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                        {t('Stock Status')}
                      </label>
                      <div className="w-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-xl px-3 py-2 text-[11px] text-indigo-700 dark:text-indigo-300 font-bold">
                        {t('No Stock Required · Always Available')}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-bold">
                          {t('Barcode *')}
                        </label>
                        <span className="font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 ltr-keep">
                          {t('Auto · Read-Only')}
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={barcode}
                        title={t('Auto-generated unique branch barcode (read-only)')}
                        className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Item Code')}
                      </label>
                      <input
                        type="text"
                        readOnly={!isAdmin}
                        value={productCode}
                        onChange={(e) => {
                          if (!isAdmin) return;
                          setCodeManuallyEdited(true);
                          setProductCode(e.target.value);
                        }}
                        placeholder={t('Auto-generated from Name')}
                        className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${!isAdmin ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                    </div>
                    <WarrantyField
                      value={warrantyPeriod}
                      onChange={setWarrantyPeriod}
                      disabled={isReadOnly}
                    />
                  </div>

                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                      {t('Notes / Description')}
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={t('Service details or terms...')}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Device Type Selector (Android / Keypad / iPhone) — Identical for Admin & Staff */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <label className="text-slate-700 dark:text-slate-300 block mb-1.5 font-bold">
                      {t('Device Type')}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(['Android', 'Keypad', 'iPhone'] as const).map((dt) => (
                        <button
                          key={dt}
                          type="button"
                          onClick={() => {
                            const nextDt = deviceType === dt ? '' : dt;
                            setDeviceType(nextDt);
                            if (catType === 'mobile' && nextDt === 'Android' && brand && brand !== '__OTHER__') {
                              populateModalProductNameFromBrand(brand, false);
                            }
                          }}
                          className={`px-3.5 py-1.5 rounded-lg font-bold text-xs border transition ${
                            deviceType === dt
                              ? 'bg-cyan-600 border-cyan-600 text-white shadow-sm'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-cyan-400'
                          }`}
                        >
                          {dt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Brand Quick-Select */}
                  <div>
                    <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Brand Quick-Select *')}</label>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      {managedBrands.map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setBrand(b);
                            if (catType === 'mobile') {
                              populateModalProductNameFromBrand(b, true);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                            brand === b
                              ? 'bg-cyan-600 border-cyan-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {b}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setBrand('__OTHER__')}
                        className={`px-2.5 py-1 rounded-lg font-bold border text-[11px] ${
                          brand === '__OTHER__'
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                        }`}
                      >
                        {t('+ Add New Brand')}
                      </button>
                    </div>
                    {brand === '__OTHER__' && (
                      <div className="flex gap-1.5 max-w-md">
                        <input
                          type="text"
                          data-enter-custom="true"
                          value={customBrand}
                          onChange={(e) => setCustomBrand(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = customBrand.trim();
                              if (!clean) return;
                              erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                              setBrand(clean);
                              setCustomBrand('');
                              if (catType === 'mobile') {
                                populateModalProductNameFromBrand(clean, true);
                              }
                            }
                          }}
                          placeholder={t('Enter custom brand or name...')}
                          className="flex-1 bg-slate-50 dark:bg-slate-950 border border-indigo-400 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = customBrand.trim();
                            if (!clean) return;
                            erpStore.addCustomBrand(clean, currentUser.name, currentUser.role);
                            setBrand(clean);
                            setCustomBrand('');
                            if (catType === 'mobile') {
                              populateModalProductNameFromBrand(clean, true);
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px]"
                        >
                          {t('Save Brand')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 2. Product Name (English), Model & Item Code */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('2. Product Name (English) *')}
                      </label>
                      <input
                        ref={addNameInputRef}
                        type="text"
                        value={prodNameEn}
                        onChange={(e) => {
                          const v = e.target.value;
                          lastAutoFilledBrandRef.current = '';
                          setProdNameEn(v);
                          syncModalLocalName(v, model);
                          if (!codeManuallyEdited) {
                            setProductCode(computeModalAutoItemCode(v));
                          }
                        }}
                        placeholder={t('Full English product name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className="text-slate-600 dark:text-slate-400 font-semibold">{t('Model')}</label>
                        {catType === 'mobile' && (
                          <div className="flex items-center gap-1">
                            {(['4G', '5G'] as const).map((net) => {
                              const isActive = extractNetworkTag(model) === net;
                              return (
                                <button
                                  key={net}
                                  type="button"
                                  tabIndex={-1}
                                  onClick={() => handleModalToggleModelNetwork(net)}
                                  className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] border leading-none transition ${
                                    isActive
                                      ? 'bg-cyan-600 border-cyan-600 text-white'
                                      : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-cyan-400'
                                  }`}
                                >
                                  {net}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <input
                        ref={addModelInputRef}
                        type="text"
                        value={model}
                        onChange={(e) => {
                          const nextModel = e.target.value;
                          setModel(nextModel);
                          if (!codeManuallyEdited && (prodNameEn.trim() || nextModel.trim())) {
                            setProductCode(computeModalAutoItemCode(prodNameEn, { nextModel }));
                          }
                          syncModalLocalName(prodNameEn, nextModel);
                        }}
                        placeholder="e.g. A35 5G / A15 4G..."
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                        {t('Item Code')} {isAdmin ? t('(Admin Editable)') : t('(Auto from Name)')}
                      </label>
                      <input
                        type="text"
                        readOnly={!isAdmin}
                        value={productCode}
                        onChange={(e) => {
                          if (!isAdmin) return;
                          setCodeManuallyEdited(true);
                          setProductCode(e.target.value);
                        }}
                        placeholder={t('Auto-generated from English Name')}
                        className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ${!isAdmin ? 'opacity-75 cursor-not-allowed' : ''}`}
                      />
                      {isDuplicateItemCodeWarning && (
                        <p className="text-[10px] text-rose-600 font-bold mt-1">
                          {t('Duplicate Item Code — must be unique!')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* 3. Barcode (6-8 Digit Numeric Auto) DIRECTLY BESIDE Local / Arabic Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-cyan-50/40 dark:bg-slate-950/60 border border-cyan-200 dark:border-slate-800">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-slate-700 dark:text-slate-300 font-bold">
                          {t('3. Barcode (Auto Branch-Unique) *')}
                        </label>
                        <span className="font-mono text-[10px] font-bold text-cyan-700 dark:text-cyan-300 ltr-keep">
                          {catType === 'mobile' && activeModalRamStorageSpec
                            ? `${t('Label')}: ${activeModalRamStorageSpec} · `
                            : ''}
                          {t('Auto · Read-Only')} ({erpStore.getOrAssignBranchBarcodePrefix(editingTargetBranchId, false)}xxxxxx)
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={barcode}
                        title={t('Auto-generated unique branch barcode (read-only)')}
                        className="w-full bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-700 dark:text-slate-200 font-mono font-bold cursor-not-allowed select-all ltr-keep"
                      />
                    </div>
                    <div>
                      <label className="text-slate-700 dark:text-slate-300 block mb-1 font-bold">
                        {t('Local Name')} ({effectiveLocalLang === 'ar' ? t('Arabic') : effectiveLocalLang === 'hi' ? t('Hindi') : t('Nepali')})
                      </label>
                      <input
                        type="text"
                        dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}
                        value={prodLocalName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalManuallyEdited(val.trim().length > 0);
                          setProdLocalName(val);
                        }}
                        placeholder={t('Auto-translates live from English Name...')}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  {catType === 'mobile' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">{t('RAM Quick-Select')}</label>
                          <div className="flex flex-wrap gap-1 mb-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setRam('');
                                setCustomRam('');
                              }}
                              className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                                ram === '' ? 'bg-slate-700 border-slate-700 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {t('None')}
                            </button>
                            {['2GB', '3GB', '4GB', '6GB', '8GB', '12GB', '16GB'].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => setRam(r)}
                                className={`px-2 py-1 rounded-md font-mono font-bold text-[10px] border ${
                                  ram === r ? 'bg-cyan-600 border-cyan-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {r}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setRam('__MANUAL__')}
                              className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                                ram === '__MANUAL__' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {t('Manual')}
                            </button>
                          </div>
                          {ram === '__MANUAL__' && (
                            <input
                              type="text"
                              value={customRam}
                              onChange={(e) => setCustomRam(e.target.value)}
                              placeholder={t('Custom RAM (e.g. 16GB)')}
                              className="w-full bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                            />
                          )}
                        </div>
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">{t('Storage Quick-Select')}</label>
                          <div className="flex flex-wrap gap-1 mb-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setStorage('');
                                setCustomStorage('');
                              }}
                              className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                                storage === '' ? 'bg-slate-700 border-slate-700 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {t('None')}
                            </button>
                            {['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setStorage(st)}
                                className={`px-2 py-1 rounded-md font-mono font-bold text-[10px] border ${
                                  storage === st ? 'bg-cyan-600 border-cyan-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {st}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => setStorage('__MANUAL__')}
                              className={`px-2 py-1 rounded-md font-bold text-[10px] border ${
                                storage === '__MANUAL__' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {t('Manual')}
                            </button>
                          </div>
                          {storage === '__MANUAL__' && (
                            <input
                              type="text"
                              value={customStorage}
                              onChange={(e) => setCustomStorage(e.target.value)}
                              placeholder={t('Custom Storage (e.g. 2TB)')}
                              className="w-full bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                            />
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-semibold">{t('IMEI 1 (Optional — Mobile Only)')}</label>
                          <input
                            type="text"
                            value={imei1}
                            onChange={(e) => setImei1(e.target.value)}
                            placeholder={t('Optional 15-digit IMEI')}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-400 dark:border-cyan-500/30 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                          />
                        </div>
                        {mobileColorEnabled ? (
                          <div>
                            <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Color')}</label>
                            <select
                              value={color}
                              onChange={(e) => setColor(e.target.value)}
                              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                            >
                              <option value="">{t('-- Select Color --')}</option>
                              {managedColors.map((col) => (
                                <option key={col} value={col}>{col}</option>
                              ))}
                              <option value="__CUSTOM__">{t('+ Add New Color / Name')}</option>
                            </select>
                            {color === '__CUSTOM__' && (
                              <div className="flex gap-1.5 mt-1.5">
                                <input
                                  type="text"
                                  value={customColor}
                                  onChange={(e) => setCustomColor(e.target.value)}
                                  placeholder={t('Enter custom color...')}
                                  className="flex-1 bg-slate-50 dark:bg-slate-950 border border-cyan-400 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const clean = customColor.trim();
                                    if (!clean) return;
                                    erpStore.addMobileColor(clean, currentUser.name, currentUser.role);
                                    setColor(clean);
                                    setCustomColor('');
                                  }}
                                  className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[10px]"
                                >
                                  {t('Save Color')}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-end">
                            <div className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-semibold">
                              {t('Color Selection Disabled in Admin Settings')}
                            </div>
                          </div>
                        )}
                        <WarrantyField
                          value={warrantyPeriod}
                          onChange={setWarrantyPeriod}
                          disabled={isReadOnly}
                        />
                      </div>
                    </div>
                  )}

                  {/* Pricing & Auto Price Code Generator — Identical for Admin & Staff */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-amber-700 dark:text-amber-300 block mb-1 font-bold">
                          {`${t('4. Purchase Rate / Cost Price')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={isReadOnly}
                          value={Number(purchasePrice) || 0}
                          onChangeValue={(v) => {
                            const nextRate = v > 0 ? v : 0;
                            setPurchasePrice(nextRate === 0 ? '' : String(nextRate));
                            setPriceCodeInput(
                              nextRate > 0 ? erpStore.generatePriceCodeForCost(nextRate).priceCode : ''
                            );
                          }}
                          className="w-full bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-cyan-700 dark:text-cyan-300 block mb-1 font-bold">
                          {t('Price Code (Auto-Generated)')}
                        </label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={priceCodeInput}
                          onChange={(e) => setPriceCodeInput(e.target.value.toUpperCase())}
                          placeholder={t('Auto-fills from Purchase Rate')}
                          className="w-full bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-600 rounded-xl px-3 py-2 text-base md:text-xs text-cyan-800 dark:text-cyan-200 font-mono font-bold uppercase tracking-wider disabled:opacity-60 ltr-keep"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <label className="text-emerald-700 dark:text-emerald-300 block mb-1 font-bold">
                          {t('5. Selling Rate (QAR — Optional)')} {!allowEditSelling ? `• ${t('Locked')}` : ''}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditSelling}
                          value={Number(sellingPrice) || 0}
                          onChangeValue={(v) => setSellingPrice(v === 0 ? '' : String(v))}
                          placeholder={t('Optional (0 allowed)')}
                          className="w-full bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-500/40 rounded-xl px-3 py-2 text-base md:text-xs text-emerald-700 dark:text-emerald-300 font-mono font-bold disabled:opacity-60"
                        />
                      </div>
                      <div>
                        <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-bold">
                          {`${t('Barcode Print Price (MRP / Shelf Price)')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}
                        </label>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          emptyWhenZero={true}
                          disabled={!allowEditBarcodePrice}
                          value={Number(mrp) || 0}
                          onChangeValue={(v) => setMrp(v === 0 ? '' : String(v))}
                          placeholder={t('Independent label price (Optional)')}
                          className="w-full bg-white dark:bg-slate-950 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono disabled:opacity-60"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Meta (Quantity removed from Add/Update Product — enter purchased qty manually in Purchase) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Min Stock Alert')}</label>
                      <NumericInput
                        mode="integer"
                        min={0}
                        defaultOnBlur={0}
                        value={Number(minStockAlert) || 0}
                        onChangeValue={(v) => setMinStockAlert(String(v))}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Supplier Name (Optional)')}</label>
                      <input
                        type="text"
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder={t('Supplier name...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Description / Specs')}</label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={t('Product notes / compatibility...')}
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedMeta((v) => !v)}
                      className="text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 underline"
                    >
                      {showAdvancedMeta ? t('Hide Advanced Aliases (Historical Barcodes / Names)') : t('+ Advanced Aliases (Historical Barcodes / Names)')}
                    </button>
                    {showAdvancedMeta && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Historical Barcodes (comma)')}</label>
                          <input
                            type="text"
                            value={histBarcodes}
                            onChange={(e) => setHistBarcodes(e.target.value)}
                            placeholder={t('Old supplier barcodes...')}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 font-mono text-base md:text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Historical Names (comma)')}</label>
                          <input
                            type="text"
                            value={histNames}
                            onChange={(e) => setHistNames(e.target.value)}
                            placeholder={t('Old item titles...')}
                            className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={requestCloseProductModal}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveProduct(false)}
                  className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs"
                >
                  {editingId ? t('Save Changes') : t('Save Item')}
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveProduct(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-cyan-400 dark:border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-black flex items-center gap-1.5 text-xs"
                >
                  <Printer className="w-3.5 h-3.5" /> {t('Save & Print Label')}
                </button>
              </div>
            </div>
            <CatalogLiveSidePreview
              analysis={modalDuplicateAnalysis}
              branchName={erpStore.getBranchName(modalPreviewBranchId)}
              categoryType={modalCatalogCategory}
              isEditMode={Boolean(editingId)}
            />
            </div>
          </div>
        </div>
        );
        return typeof document !== 'undefined' && document.body
          ? createPortal(inventoryModalNode, document.body)
          : inventoryModalNode;
      })()}

      {pendingEditRequest && (
        <EmployeeEditPasswordModal
          isOpen={true}
          currentUser={currentUser}
          itemLabel={pendingEditRequest.item?.nameEn || pendingEditRequest.item?.model || pendingEditRequest.item?.brand}
          onVerified={() => {
            const req = pendingEditRequest;
            setPendingEditRequest(null);
            openEditModal(req.type, req.item, req.sourceItemIds, req.branchId);
          }}
          onCancel={() => {
            setPendingEditRequest(null);
            returnToRepairingCallerIfNeeded();
          }}
        />
      )}

      {/* SOFT DELETE / ARCHIVE CONFIRMATION MODAL */}
      {archiveTarget && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                {t('Archive Product (Soft Delete)')}
              </h3>
              <button type="button" onClick={requestCloseArchiveModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Archive')} <strong className="text-slate-900 dark:text-white">{archiveTarget.label}</strong>? {t('Hidden from active billing and recoverable from Data Recovery.')}
            </p>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Audit Reason *')}</label>
              <input
                type="text"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder={t('e.g. Discontinued SKU / duplicate draft item')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseArchiveModal}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmArchive}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
              >
                {t('Confirm Archive')}
              </button>
            </div>
          </div>
        </div>
      )}

      <QuickUnifiedBarcodeModal
        item={printLabelItem}
        onClose={() => {
          setPrintLabelItem(null);
          returnToRepairingCallerIfNeeded();
        }}
        canViewPricePoints={canViewPricePoints}
        currentUser={currentUser}
        defaultCopies={singlePrintCopies}
      />

      {batchBarcodeQueue && (
        <StockMasterBatchBarcodeModal
          items={batchBarcodeQueue}
          onClose={() => setBatchBarcodeQueue(null)}
          canViewPricePoints={canViewPricePoints}
          currentUser={currentUser}
        />
      )}

    </div>
  );
};

