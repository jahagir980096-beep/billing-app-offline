import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import { addMoney, mulMoney, roundMoney, subMoney } from '../utils/moneyMath';
import { calculateTotalPiecesFromBoxes, normalizePiecesPerBox } from '../utils/boxPieceMath';
import {
  Plus,
  Trash2,
  Lock,
  ShieldAlert,
  CheckCircle2,
  Printer,
  Upload,
  Search,
  X,
  UserPlus,
  Edit3,
  FilePlus2,
  ListChecks,
  Barcode as BarcodeIcon,
  Save,
  Maximize2,
  Minimize2,
  ArrowLeft,
  KeyRound,
  Sparkles,
  Eye,
  Ban,
  Clock,
} from 'lucide-react';
import {
  EmployeeUser,
  PurchaseInvoice,
  LineItem,
  TransactionType,
  PaymentMethod,
  Party,
  InvoiceStatus,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import {
  isAdminRole,
  isReadOnlySupervisor,
  isSuperAdmin,
  canEditSellingPrice,
  canEditBarcodePrintPrice,
  DEFAULT_PRICE_CODE_MAPPING,
  normalizeDisplayedPriceCode,
} from '../services/security';
import { autoTranslateText, getMultilingualNames, resolveTranslatedName, getEffectiveLocalLang } from '../services/autoTranslate';
import { InvoiceModal } from './InvoiceModal';
import { NumericInput } from './NumericInput';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import {
  getQatarTodayYmd,
  getQatarTimeString,
  getQatarYear,
  formatInvoiceTimestamp,
} from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { CancelConfirmDialog } from './CancelConfirmDialog';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';
import {
  useBarcodeStickerSettings,
  BarcodeDarknessControl,
  BarcodeSizeControlsBar,
  ZebraConnectionStatusStrip,
  ZebraMediaSettingsPanel,
  buildUnifiedStickerItem,
  UnifiedBarcodeStickerCard,
  printBarcodeBatchWithZebraFallback,
  QuickUnifiedBarcodeModal,
  UnifiedStickerItem,
  computeBarcodeDarknessVisuals,
  scheduleDebouncedBarcodeLayoutSave,
} from './UnifiedBarcodeSticker';
import { zebraPrinterTransport } from '../services/zebraPrinterEngine';
import { zebraConfigStore } from '../services/zebraConfigService';
import { usePrinterProfiles } from '../services/printerProfileService';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { WarrantyField } from './WarrantyField';
import { UnifiedAddProductModal, UnifiedCreatedProduct } from './UnifiedAddProductModal';
import { expenseProductAndAtmService } from '../services/expenseProductAndAtmService';
import { triggerSavedToast } from '../services/notifySave';
import {
  cleanDisplayColor,
  formatProductDisplayName,
  formatRamStorage,
  parseRamStorage,
} from '../utils/productSpecFormat';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton } from './CostVisibilityControls';
import { useErpShortcutListener } from '../utils/keyboardShortcuts';
import {
  ERP_BACK_LOCKED_LIGHT_CLASS,
  ERP_ENTRY_LOCK_NOTICE,
  getErpKeyBtnClass,
} from '../utils/erpToolbarTheme';
import { normalizeCurrencyCode } from '../utils/countryRules';

interface PurchaseManagementViewProps {
  currentUser: EmployeeUser;
  categoryScope?: 'all' | 'mobile' | 'watch' | 'repairing';
  onBack?: () => void;
  hideInlineBack?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onEntryLockChange?: (locked: boolean) => void;
  registerStepBack?: (handler: (() => boolean) | null) => void;
}

interface GridRow {
  rowId: string;
  itemId?: string;
  itemType?: TransactionType;
  isExpenseProduct?: boolean;
  linkedExpenseProductId?: string;
  itemCode: string;
  barcode: string;
  batchBarcode?: string;
  batchNumber?: string;
  description: string;
  localName?: string;
  brand: string;
  model: string;
  unit: string;
  piecesPerBox?: number;
  qty: number;
  supplierCost: number;
  discPct?: number;
  discount?: number;
  convertedQty: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  imei1: string;
  imei2: string;
  serialNumber: string;
  priceCode: string;
  priceCodeEdited?: boolean;
  color?: string;
  warranty?: string;
  distributorName?: string;
  storage?: string;
  ram?: string;
  availableStock?: number;
  isNoStockService?: boolean;
}

const ACCOUNT_CATEGORY_MAP: Record<TransactionType, { label: string; subCategories: string[] }> = {
  mobile: {
    label: 'Mobile Phones',
    subCategories: ['Smartphones', 'Feature Phones', 'Tablets', 'Refurbished Mobiles'],
  },
  watch: {
    label: 'Watches',
    subCategories: ['Smartwatches', 'Luxury Watches', 'Analog Watches', 'Sports Watches'],
  },
  service: {
    label: 'Service Spare Parts',
    subCategories: ['LCD / Display', 'Batteries', 'Charging Ports', 'IC & Board Parts', 'Back Glass', 'Service Tools'],
  },
  accessory: {
    label: 'Service Spare Parts',
    subCategories: ['LCD / Display', 'Batteries', 'Charging Ports', 'IC & Board Parts', 'Service Tools'],
  },
  no_stock_service: {
    label: 'No Stock Services',
    subCategories: ['Repair Service', 'Software Flashing', 'Installation'],
  },
};

const CURRENCY_RATE_DEFAULTS: Record<string, number> = {
  QR: 1,
  QAR: 1,
  USD: 3.64,
  AED: 0.991,
  SAR: 0.971,
  EUR: 3.95,
  NPR: 0.0274,
  INR: 0.0438,
};

function pickNonCashDistributor(...candidates: Array<string | undefined | null>): string {
  for (const raw of candidates) {
    const clean = erpStore.normalizeDistributorName(raw);
    if (clean && !/cash\s*supplier/i.test(clean)) return clean;
  }
  return '';
}

function createBlankRow(): GridRow {
  return {
    rowId: 'row-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
    itemCode: '',
    barcode: '',
    batchBarcode: '',
    batchNumber: '',
    description: '',
    localName: '',
    brand: '',
    model: '',
    unit: 'PCS',
    piecesPerBox: undefined,
    qty: 1,
    supplierCost: 0,
    discPct: 0,
    discount: 0,
    convertedQty: 1,
    sellingPrice: 0,
    barcodePrintPrice: undefined,
    imei1: '',
    imei2: '',
    serialNumber: '',
    priceCode: '',
    priceCodeEdited: false,
    color: '',
    warranty: erpStore.settings.defaultWarrantyPeriod || '1 Year',
    storage: '',
    ram: '',
    availableStock: undefined,
  };
}

export const PurchaseManagementView: React.FC<PurchaseManagementViewProps> = ({
  currentUser,
  categoryScope = 'all',
  onBack,
  hideInlineBack = false,
  onDirtyChange,
  onEntryLockChange,
  registerStepBack,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const { isCostRevealed, showCost } = useCostVisibility();
  const canViewCost = isCostRevealed;
  const canViewPricePoints = erpStore.canViewPricePoints(currentUser);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const isSuper = isSuperAdmin(currentUser.role);
  const canSwitchBranch = isAdmin;
  const allowEditSelling = canEditSellingPrice(
    currentUser,
    erpStore.settings.allowManualSellingPrice !== false,
    Boolean(erpStore.settings.fixedSellingPriceEnabled),
    'purchase'
  );
  const allowEditBarcodePrice = canEditBarcodePrintPrice(currentUser);
  const secPrintLang = erpStore.settings.secondaryPrintLang || 'none';
  const effectiveLocalLang = getEffectiveLocalLang(secPrintLang);
  const mobileColorEnabled = erpStore.settings.mobileColorEnabled !== false;

  const [isFullScreen, setIsFullScreen] = useState(false);

  const initialBranch = isAdmin
    ? erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);
  const [selectedBranchId, setSelectedBranchId] = useState(initialBranch);
  const { barcodeProfile, recordLastUsedPrinter } = usePrinterProfiles(selectedBranchId);

  // Active Document Mode ('new' | 'view' | 'edit')
  const [loadedPurchaseId, setLoadedPurchaseId] = useState<string | null>(null);
  const [loadedStatus, setLoadedStatus] = useState<InvoiceStatus>('unposted');
  const [isEditingLoaded, setIsEditingLoaded] = useState(false);

  // Header Fields (strictly locked when opened inside a category-isolated section)
  const lockedPurchaseType: TransactionType | null =
    categoryScope === 'mobile'
      ? 'mobile'
      : categoryScope === 'watch'
      ? 'watch'
      : categoryScope === 'repairing'
      ? 'service'
      : null;
  const initialPurchaseType: TransactionType = lockedPurchaseType || 'mobile';
  const [purchaseType, setPurchaseType] = useState<TransactionType>(initialPurchaseType);
  const [subCategory, setSubCategory] = useState(
    ACCOUNT_CATEGORY_MAP[initialPurchaseType]?.subCategories[0] || ACCOUNT_CATEGORY_MAP.mobile.subCategories[0]
  );
  const [invoiceNumber, setInvoiceNumber] = useState(
    `PUR-${getQatarYear()}-${String(erpStore.purchases.length + 1).padStart(4, '0')}`
  );
  const [purchaseDate, setPurchaseDate] = useState(getQatarTodayYmd());
  const [supplierBillNumber, setSupplierBillNumber] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [salesman, setSalesman] = useState(currentUser.name);
  const [notes, setNotes] = useState('');
  const [goodsReceiptOnly, setGoodsReceiptOnly] = useState(false);

  // Supplier State (Strictly branch-isolated unless shared by Super Admin, plus Cash Supplier)
  const suppliers = erpStore.getBranchSuppliers(selectedBranchId);
  const [partyId, setPartyId] = useState<string>(suppliers[0]?.id || 'CASH_SUPPLIER');
  const [supplierQuery, setSupplierQuery] = useState<string>(suppliers[0]?.name || 'Cash Supplier (Direct Walk-In)');
  const [supplierSuggestOpen, setSupplierSuggestOpen] = useState<boolean>(false);

  // Payment Mode & Method (default Credit across all dynamic branches; user can freely switch to Cash)
  const [paymentMode, setPaymentMode] = useState<'cash' | 'credit'>('credit');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');

  // Attachment
  const [attachmentDataUrl, setAttachmentDataUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');

  // Spreadsheet Grid Rows & Keyboard Navigation Refs
  const [rows, setRows] = useState<GridRow[]>([createBlankRow()]);
  const [activeRowIdx, setActiveRowIdx] = useState<number>(0);
  const [activeSuggestCell, setActiveSuggestCell] = useState<{ rowIdx: number; field: 'itemCode' | 'description' } | null>(null);
  const cellRefs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});

  // Footer Summary Financials
  const activeCurrency = normalizeCurrencyCode(erpStore.settings?.currency);
  const [advancePaid, setAdvancePaid] = useState<number>(0);
  const [purchaseCurrency, setPurchaseCurrency] = useState<string>(activeCurrency);
  const [currRate, setCurrRate] = useState<number>(1);
  const [additionalExpenses, setAdditionalExpenses] = useState<number>(0);
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [discountAmt, setDiscountAmt] = useState<number>(0);

  // Sidebar Purchase History Filter
  const [historySearch, setHistorySearch] = useState('');

  // Inline Modals & Feedback
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupAddress, setNewSupAddress] = useState('');
  const [newSupOpeningPayable, setNewSupOpeningPayable] = useState('0');

  const [showItemsListModal, setShowItemsListModal] = useState(false);
  const [itemsModalSearch, setItemsModalSearch] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [previewPurchase, setPreviewPurchase] = useState<PurchaseInvoice | null>(null);
  const [purchaseCancelModalOpen, setPurchaseCancelModalOpen] = useState(false);
  const [pendingCancelAction, setPendingCancelAction] = useState<
    'reset' | 'back' | 'exit_fullscreen' | { type: 'load_purchase'; purchase: PurchaseInvoice } | null
  >(null);

  const handleCancelPurchaseForm = () => {
    setLoadedPurchaseId(null);
    setLoadedStatus('unposted');
    setEditingExistingPurchaseId(null);
    setVerifiedEditPassword('');
    setIsEditingLoaded(false);
    setRows([createBlankRow()]);
    setNotes('');
    setSupplierBillNumber('');
    setPoNumber('');
    setAdditionalExpenses(0);
    setDiscountPercent(0);
    setDiscountAmt(0);
    setAdvancePaid(0);
    setSuccessMsg('Changes canceled. Form reset to read-only state.');
  };

  // Unified Barcode Label Modal & Viewport Lock
  const resolvedBarcodePrinter = erpStore.getResolvedBarcodePrinterConfig(selectedBranchId);
  const [stickerCfg, setStickerCfg] = useBarcodeStickerSettings(resolvedBarcodePrinter);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [barcodeTargetIdx, setBarcodeTargetIdx] = useState(0);
  const [barcodePrintMode, setBarcodePrintMode] = useState<'single' | 'selected' | 'all'>('all');
  const [selectedBarcodeRowIds, setSelectedBarcodeRowIds] = useState<string[]>([]);
  const [barcodeCopies, setBarcodeCopies] = useState(1);
  const [purchaseBarcodeSettingsOpen, setPurchaseBarcodeSettingsOpen] = useState(false);
  const [purchaseZebraPrinter, setPurchaseZebraPrinter] = useState<string | null>(null);
  const [purchaseCheckingZebra, setPurchaseCheckingZebra] = useState(false);
  const [purchaseBarcodePrinting, setPurchaseBarcodePrinting] = useState(false);
  const [purchaseBarcodeNotice, setPurchaseBarcodeNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const purchaseBarcodeStackRef = useRef<HTMLDivElement>(null);
  const purchaseBarcodePrintBtnRef = useRef<HTMLButtonElement>(null);
  const [rowQuickSticker, setRowQuickSticker] = useState<{ item: UnifiedStickerItem; copies: number } | null>(null);

  const probePurchaseZebra = async (forceRefresh: boolean) => {
    setPurchaseCheckingZebra(true);
    try {
      const det = await zebraPrinterTransport.detectBrowserPrint(forceRefresh);
      setPurchaseZebraPrinter(det.available && det.device ? det.device.name || 'Zebra GC420t' : null);
    } finally {
      setPurchaseCheckingZebra(false);
    }
  };

  useEffect(() => {
    if (!barcodeModalOpen) return;
    setPurchaseBarcodeSettingsOpen(false);
    setPurchaseBarcodeNotice(null);
    void probePurchaseZebra(false);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setBarcodeModalOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [barcodeModalOpen]);

  // Admin Correction Modal (F2 on Posted) & Soft-Delete Confirmation Modal (F8)
  const [lockModal, setLockModal] = useState<PurchaseInvoice | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionNotes, setCorrectionNotes] = useState('');
  const [correctionPaid, setCorrectionPaid] = useState(0);

  const [deleteModal, setDeleteModal] = useState<PurchaseInvoice | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deletePassword, setDeletePassword] = useState('');

  // Super Admin Posted Cost Override Modal
  const [costOverrideTarget, setCostOverrideTarget] = useState<{
    purchaseId: string;
    lineIndex: number;
    itemName: string;
    currentCost: number;
  } | null>(null);
  const [overrideNewCost, setOverrideNewCost] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [overridePassword, setOverridePassword] = useState('');
  const [editingExistingPurchaseId, setEditingExistingPurchaseId] = useState<string | null>(null);
  const [verifiedEditPassword, setVerifiedEditPassword] = useState('');
  const [editAuthModal, setEditAuthModal] = useState<{ open: boolean; targetPurchase: PurchaseInvoice | null }>({
    open: false,
    targetPurchase: null,
  });
  const [editAuthPassword, setEditAuthPassword] = useState('');
  const [editAuthError, setEditAuthError] = useState<string | null>(null);

  // Unified "+ Add New Product" Modal State (Master Catalog Creation, Stock = 0)
  const [showAddItemModal, setShowAddItemModal] = useState(false);
  const [gridColorModal, setGridColorModal] = useState<{ rowIdx: number; value: string } | null>(null);
  const [detailsModalTarget, setDetailsModalTarget] = useState<{ itemId: string; module: 'mobile' | 'watch' | 'accessory'; readOnly?: boolean } | null>(null);
  const suggestClickTimerRef = useRef<number | null>(null);
  const managedColors = erpStore.getMobileColors();
  const keydownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  const openProductDetails = (itemId: string, itemType?: string, isNoStockService?: boolean, readOnly = true) => {
    if (!itemId || isNoStockService) return;
    const mod: 'mobile' | 'watch' | 'accessory' =
      itemType === 'mobile' ? 'mobile' : itemType === 'watch' ? 'watch' : 'accessory';
    setDetailsModalTarget({ itemId, module: mod, readOnly });
  };

  const openRowProductDetails = (row: GridRow, readOnly = true) => {
    const query = row.barcode.trim() || row.itemCode.trim() || row.description.trim();
    if (!query) return;
    const match = erpStore.searchProductsFast(query, selectedBranchId, 'all').find((m) => !m.isNoStockService);
    if (match) {
      openProductDetails(match.id, match.itemType, match.isNoStockService, readOnly);
    }
  };

  const hasDirtyPurchaseItems =
    isEditingLoaded &&
    (rows.some(
      (r) =>
        r.description.trim() !== '' ||
        r.itemCode.trim() !== '' ||
        r.barcode.trim() !== '' ||
        r.imei1.trim() !== '' ||
        Number(r.supplierCost) > 0 ||
        Number(r.sellingPrice) > 0
    ) ||
      Boolean(supplierBillNumber.trim()) ||
      Boolean(poNumber.trim()) ||
      Boolean(notes.trim()) ||
      Number(additionalExpenses) > 0 ||
      Number(advancePaid) > 0);

  const executePurchaseCancelAction = (
    action: 'reset' | 'back' | 'exit_fullscreen' | { type: 'load_purchase'; purchase: PurchaseInvoice } = 'reset'
  ) => {
    setPurchaseCancelModalOpen(false);
    setPendingCancelAction(null);
    handleCancelPurchaseForm();
    onEntryLockChange?.(false);
    onDirtyChange?.(false);
    if (action === 'back') {
      onBack?.();
    } else if (action === 'exit_fullscreen') {
      setIsFullScreen(false);
    } else if (typeof action === 'object' && action.type === 'load_purchase') {
      handleLoadPurchase(action.purchase);
    }
  };

  const requestPurchaseCancel = (
    action: 'reset' | 'back' | 'exit_fullscreen' | { type: 'load_purchase'; purchase: PurchaseInvoice } = 'reset'
  ) => {
    if (purchaseCancelModalOpen) return;
    if (!hasDirtyPurchaseItems) {
      executePurchaseCancelAction(action);
      return;
    }
    setPendingCancelAction(action);
    setPurchaseCancelModalOpen(true);
  };

  const executeConfirmedPurchaseCancel = () => {
    const action = pendingCancelAction || 'reset';
    executePurchaseCancelAction(action);
  };

  useEffect(() => {
    const dirty = hasDirtyPurchaseItems || showAddItemModal;
    onDirtyChange?.(Boolean(dirty));
    return () => onDirtyChange?.(false);
  }, [hasDirtyPurchaseItems, showAddItemModal, onDirtyChange]);

  useEffect(() => {
    onEntryLockChange?.(Boolean(isEditingLoaded && !isReadOnly));
    return () => onEntryLockChange?.(false);
  }, [isEditingLoaded, isReadOnly, onEntryLockChange]);

  const selectedSupplier = useMemo(() => {
    if (partyId === 'CASH_SUPPLIER') return null;
    return suppliers.find((s) => s.id === partyId) || null;
  }, [partyId, suppliers]);

  const supplierSuggestions = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase();
    const cashOption = {
      id: 'CASH_SUPPLIER',
      name: 'Cash Supplier (Direct Walk-In)',
      phone: 'Walk-In Cash',
      currentBalance: 0,
    };
    const filteredSuppliers = suppliers.filter((s) => {
      if (!q || q === 'cash supplier (direct walk-in)') return true;
      return s.name.toLowerCase().includes(q) || (s.phone || '').toLowerCase().includes(q);
    });
    const includeCash = !q || q === 'cash supplier (direct walk-in)' || 'cash supplier walk-in'.includes(q);
    return includeCash ? [cashOption, ...filteredSuppliers] : filteredSuppliers;
  }, [supplierQuery, suppliers]);

  const selectedSupBalance = selectedSupplier ? erpStore.getBranchPartyBalance(selectedSupplier.id, selectedBranchId) : 0;
  const supplierOutstanding = selectedSupBalance < 0 ? Math.abs(selectedSupBalance) : 0;

  // Compute PV advance entered for selected supplier for reference
  const supplierPvTotal = useMemo(() => {
    if (!selectedSupplier) return 0;
    return erpStore.paymentVouchers
      .filter((pv) => pv.supplierId === selectedSupplier.id)
      .reduce((sum, pv) => sum + pv.amount, 0);
  }, [erpStore.storeVersion, selectedSupplier, erpStore.paymentVouchers]);

  // Keep selectedBranchId aligned with activeBranchId when not viewing a specific loaded bill
  useEffect(() => {
    if (loadedPurchaseId) return;
    if (!canSwitchBranch) {
      const ownBranch = erpStore.getDefaultBranchId(currentUser.branchId);
      if (selectedBranchId !== ownBranch) setSelectedBranchId(ownBranch);
      return;
    }
    if (erpStore.activeBranchId !== 'ALL' && selectedBranchId !== erpStore.activeBranchId) {
      setSelectedBranchId(erpStore.activeBranchId);
    }
  }, [erpStore.activeBranchId, canSwitchBranch, currentUser.branchId, loadedPurchaseId, selectedBranchId]);

  // Sync locked department when navigating between isolated purchase modules
  useEffect(() => {
    if (!lockedPurchaseType) return;
    setPurchaseType(lockedPurchaseType);
    setSubCategory(ACCOUNT_CATEGORY_MAP[lockedPurchaseType]?.subCategories[0] || 'General');
    setLoadedPurchaseId(null);
    setIsEditingLoaded(true);
    setRows([createBlankRow()]);
  }, [lockedPurchaseType]);

  const scopedPurchases = useMemo(() => {
    const toDayScore = (p: PurchaseInvoice): number => {
      const pd = (p.purchaseDate || '').trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(pd)) {
        const ms = Date.parse(`${pd.slice(0, 10)}T00:00:00Z`);
        if (Number.isFinite(ms)) return ms;
      }
      const cr = Date.parse(p.createdAt || '');
      if (Number.isFinite(cr)) {
        const d = new Date(cr);
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      }
      return 0;
    };
    const toCreatedScore = (p: PurchaseInvoice): number => {
      const cr = Date.parse(p.createdAt || '');
      return Number.isFinite(cr) ? cr : 0;
    };
    return erpStore
      .getPurchasesByCategory(categoryScope)
      .filter((p) => {
        if (!historySearch.trim()) return true;
        const q = historySearch.toLowerCase();
        return (
          p.invoiceNumber.toLowerCase().includes(q) ||
          (p.supplierBillNumber || '').toLowerCase().includes(q) ||
          p.partyName.toLowerCase().includes(q) ||
          p.purchaseDate.includes(q) ||
          (p.items || []).some(
            (it) =>
              (it.distributorName || '').toLowerCase().includes(q) ||
              (it.nameEn || '').toLowerCase().includes(q) ||
              (it.isExpenseProduct && 'expense'.includes(q))
          )
        );
      })
      .sort((a, b) => {
        const dayDiff = toDayScore(b) - toDayScore(a);
        if (dayDiff !== 0) return dayDiff;
        const createdDiff = toCreatedScore(b) - toCreatedScore(a);
        if (createdDiff !== 0) return createdDiff;
        const timeDiff = (b.purchaseTime || '').localeCompare(a.purchaseTime || '');
        if (timeDiff !== 0) return timeDiff;
        return (b.invoiceNumber || '').localeCompare(a.invoiceNumber || '');
      });
  }, [erpStore.storeVersion, erpStore.purchases, historySearch, erpStore.activeBranchId, categoryScope]);

  const formatPurchaseHistoryStamp = (p: PurchaseInvoice): string => {
    const pd = (p.purchaseDate || '').trim();
    const createdDay = p.createdAt ? String(p.createdAt).slice(0, 10) : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(pd) && pd !== createdDay) {
      return formatInvoiceTimestamp(undefined, pd, p.purchaseTime);
    }
    return formatInvoiceTimestamp(p.createdAt, p.purchaseDate, p.purchaseTime);
  };

  const purchaseHistoryScrollRef = useRef<HTMLDivElement>(null);
  const isPurchaseOverlayOpen = Boolean(
    showAddItemModal ||
      showItemsListModal ||
      lockModal ||
      deleteModal ||
      costOverrideTarget ||
      barcodeModalOpen ||
      previewPurchase ||
      detailsModalTarget ||
      rowQuickSticker
  );
  const {
    selectedKey: selectedPurchaseHistoryKey,
    captureItemPosition: capturePurchaseHistoryPosition,
    handleContainerScroll: handlePurchaseHistoryScroll,
    handleListKeyDown: handlePurchaseHistoryKeyDown,
  } = useListFocusScrollRestore<PurchaseInvoice>({
    viewKey: buildBranchViewKey(selectedBranchId, `purchase_history_${categoryScope || 'all'}`),
    items: scopedPurchases,
    getItemKey: (p) => p.id,
    containerRef: purchaseHistoryScrollRef,
    controlledSelectedKey: loadedPurchaseId,
    onSelectedKeyChange: (key) => {
      if (!key) return;
      const found = scopedPurchases.find((item) => item.id === key);
      if (found && found.id !== loadedPurchaseId && !hasDirtyPurchaseItems) {
        handleLoadPurchase(found);
      }
    },
    isOverlayOpen: isPurchaseOverlayOpen,
    onActivateItem: (p) => {
      if (hasDirtyPurchaseItems) {
        requestPurchaseCancel({ type: 'load_purchase', purchase: p });
        return;
      }
      handleLoadPurchase(p);
    },
  });

  const activeBranch = erpStore.branches.find((b) => b.id === selectedBranchId) || erpStore.branches[0];
  const isRowMobileForColor = (r: GridRow): boolean =>
    !r.isExpenseProduct && (r.itemType ? r.itemType === 'mobile' : purchaseType === 'mobile');
  const showColorCol =
    mobileColorEnabled &&
    (purchaseType === 'mobile'
      ? rows.some((r) => isRowMobileForColor(r)) ||
        rows.every((r) => !r.description.trim() && !r.barcode.trim())
      : rows.some((r) => r.itemType === 'mobile' && !r.isExpenseProduct));
  const imeiEnabledForDept =
    purchaseType === 'mobile' &&
    erpStore.settings.imeiTrackingEnabled !== false &&
    (erpStore.settings.enableImeiCategories || ['mobile']).includes('mobile');
  const priceMap = erpStore.settings.priceCodeMapping || DEFAULT_PRICE_CODE_MAPPING;

  // Derived Totals Calculations (Row-Level Discounts Only; discountAmt reserved strictly for legacy historical view)
  const totalQtyAllItems = rows.reduce((s, r) => s + (Math.max(0, Number(r.qty) || 0)), 0);
  const totalConvertedQty = rows.reduce((s, r) => s + (Math.max(0, Number(r.convertedQty) || 0)), 0);
  const effectiveCurrRate = currRate > 0 ? currRate : 1;
  const totalRowDiscountsForeign = rows.reduce((s, r) => {
    const gross = mulMoney(Math.max(0, Number(r.qty) || 0), Math.max(0, Number(r.supplierCost) || 0));
    const disc = Math.min(gross, roundMoney(Math.max(0, Number(r.discount) || 0)));
    return addMoney(s, disc);
  }, 0);
  const totalRowDiscountsQr = mulMoney(totalRowDiscountsForeign, effectiveCurrRate);
  const subtotalForeign = rows.reduce((s, r) => {
    const gross = mulMoney(Math.max(0, Number(r.qty) || 0), Math.max(0, Number(r.supplierCost) || 0));
    const disc = Math.min(gross, roundMoney(Math.max(0, Number(r.discount) || 0)));
    return addMoney(s, Math.max(0, subMoney(gross, disc)));
  }, 0);
  const supplierCostInQr = mulMoney(subtotalForeign, effectiveCurrRate);
  const grandTotalQr = Math.max(
    0,
    subMoney(addMoney(supplierCostInQr, Number(additionalExpenses) || 0), Number(discountAmt) || 0)
  );

  // Calculate per-row Unit Cost (QR) and New Cost (landed QR with expenses & row discount)
  const computeRowLanded = (row: GridRow) => {
    const qty = Math.max(0, Number(row.qty) || 0);
    const supCost = Math.max(0, Number(row.supplierCost) || 0);
    const rowGrossForeign = mulMoney(qty, supCost);
    const rowDiscForeign = Math.min(rowGrossForeign, roundMoney(Math.max(0, Number(row.discount) || 0)));
    const rowTotalForeign = Math.max(0, subMoney(rowGrossForeign, rowDiscForeign));
    const convQty = Math.max(1, Number(row.convertedQty) || qty || 1);
    const rate = effectiveCurrRate;
    const rowBaseQr = mulMoney(rowTotalForeign, rate);
    const unitCostQr = convQty > 0 ? roundMoney(rowBaseQr / convQty) : 0;
    const shareRatio = supplierCostInQr > 0 ? rowBaseQr / supplierCostInQr : totalQtyAllItems > 0 ? qty / totalQtyAllItems : 0;
    const netAdjustQr = subMoney(Number(additionalExpenses) || 0, Number(discountAmt) || 0) * shareRatio;
    const newCostQr = convQty > 0 ? Math.max(0, roundMoney((rowBaseQr + netAdjustQr) / convQty)) : 0;
    return {
      rowTotalForeign: roundMoney(rowTotalForeign),
      unitCostQr,
      newCostQr,
    };
  };

  const handleAccountCategoryChange = (dept: TransactionType) => {
    const resolvedDept = lockedPurchaseType || dept;
    setPurchaseType(resolvedDept);
    setSubCategory(ACCOUNT_CATEGORY_MAP[resolvedDept]?.subCategories[0] || 'General');
  };

  // F5 New Purchase Reset
  const handleNewPurchase = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoadedPurchaseId(null);
    setLoadedStatus('unposted');
    setEditingExistingPurchaseId(null);
    setVerifiedEditPassword('');
    setIsEditingLoaded(true);
    setInvoiceNumber(`PUR-${getQatarYear()}-${String(erpStore.purchases.length + 1).padStart(4, '0')}`);
    setPurchaseDate(getQatarTodayYmd());
    setSupplierBillNumber('');
    setPoNumber('');
    setNotes('');
    setGoodsReceiptOnly(false);
    setPaymentMode('credit');
    setPaymentMethod('cash');
    setPurchaseCurrency(activeCurrency);
    setCurrRate(1);
    setAdditionalExpenses(0);
    setDiscountPercent(0);
    setDiscountAmt(0);
    setAdvancePaid(0);
    setAttachmentDataUrl('');
    setAttachmentName('');
    setRows([createBlankRow()]);
    setActiveRowIdx(0);
  };

  // Load any historical purchase from left sidebar
  const handleLoadPurchase = (p: PurchaseInvoice) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoadedPurchaseId(p.id);
    setLoadedStatus(p.status);
    setEditingExistingPurchaseId(null);
    setVerifiedEditPassword('');
    setIsEditingLoaded(false);
    setSelectedBranchId(p.branchId || initialBranch);
    setPurchaseType(p.type);
    setSubCategory(p.subCategory || ACCOUNT_CATEGORY_MAP[p.type]?.subCategories[0] || 'General');
    setInvoiceNumber(p.invoiceNumber);
    setPurchaseDate(p.purchaseDate);
    setSupplierBillNumber(p.supplierBillNumber || '');
    setPoNumber(p.poNumber || '');
    setSalesman(p.salesman || p.employeeName || currentUser.name);
    setNotes(p.notes || '');
    setGoodsReceiptOnly(Boolean(p.goodsReceiptOnly));
    const resolvedSup = suppliers.find((s) => s.id === p.partyId);
    setPartyId(resolvedSup ? resolvedSup.id : 'CASH_SUPPLIER');
    setSupplierQuery(resolvedSup ? resolvedSup.name : 'Cash Supplier (Direct Walk-In)');
    setSupplierSuggestOpen(false);
    setPaymentMode(p.paymentType === 'credit' ? 'credit' : 'cash');
    setPaymentMethod(p.paymentMethod === 'credit' ? 'cash' : p.paymentMethod);
    setPurchaseCurrency(activeCurrency);
    setCurrRate(p.exchangeRate || 1);
    setAdditionalExpenses(p.additionalExpenses || 0);
    const loadedRate = p.exchangeRate || 1;
    const mappedRows: GridRow[] = p.items.map((it, idx) => {
      const grossForeign = Math.max(0, (it.quantity || 1) * (it.supplierCost ?? it.unitPrice ?? 0));
      const rowDiscForeign = loadedRate > 0 ? Number(((it.discount || 0) / loadedRate).toFixed(2)) : (it.discount || 0);
      const rowDiscPct = it.discountPercent ?? (grossForeign > 0 ? Number(((rowDiscForeign / grossForeign) * 100).toFixed(1)) : 0);
      return {
        rowId: it.itemId || `loaded-${idx}`,
        itemId: it.itemId,
        itemType: it.itemType,
        isExpenseProduct: Boolean(it.isExpenseProduct),
        linkedExpenseProductId: it.linkedExpenseProductId,
        itemCode: it.productCode || '',
        barcode: it.barcode || '',
        batchBarcode: it.batchBarcode || it.barcode || '',
        batchNumber: it.batchNumber || '',
        description: it.nameEn,
        localName: it.localName || it.nameSecondary || '',
        brand: it.brand || '',
        model: it.model || it.nameEn,
        unit: it.unit || 'PCS',
        qty: it.quantity || 1,
        supplierCost: it.supplierCost ?? it.unitPrice ?? 0,
        discPct: rowDiscPct,
        discount: rowDiscForeign,
        convertedQty: it.convertedQty ?? it.quantity ?? 1,
        sellingPrice: it.sellingPrice ?? 0,
        barcodePrintPrice: it.barcodePrintPrice ?? it.mrp,
        imei1: it.imei1 || '',
        imei2: it.imei2 || '',
        serialNumber: it.serialNumber || '',
        priceCode: (() => {
          const fallback = normalizeDisplayedPriceCode(
            it.priceCode || it.costCode,
            it.newCost || it.unitPrice,
            priceMap,
            erpStore.settings.previousPriceCodeMappings
          );
          if (it.priceCodeEdited) return fallback;
          const live = erpStore.resolveLivePriceCodeForLineItem(it, p.branchId || selectedBranchId);
          return live.priceCode || fallback;
        })(),
        priceCodeEdited: Boolean(it.priceCodeEdited),
        color: it.isExpenseProduct ? '' : cleanDisplayColor(it.color),
        warranty: it.warranty || erpStore.settings.defaultWarrantyPeriod || '1 Year',
        distributorName: it.distributorName || '',
        storage: it.storage || '',
        ram: it.ram || '',
      };
    });
    const sumRowDiscQr = p.items.reduce((s, it) => s + (Number(it.discount) || 0), 0);
    const legacyExtraDisc = Math.max(0, Number(((p.discount || 0) - sumRowDiscQr).toFixed(2)));
    setDiscountAmt(legacyExtraDisc);
    setDiscountPercent(0);
    setRows(mappedRows.length > 0 ? mappedRows : [createBlankRow()]);
    setActiveRowIdx(0);
  };

  // F2 Edit Action — Identical Admin Password prompt before editing any existing Purchase entry
  const handleEditAction = () => {
    setErrorMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    if (!loadedPurchaseId) {
      setIsEditingLoaded(true);
      return;
    }
    if (editingExistingPurchaseId === loadedPurchaseId && isEditingLoaded) {
      return;
    }
    const pur = erpStore.purchases.find((p) => p.id === loadedPurchaseId);
    if (!pur) return;
    setEditAuthPassword('');
    setEditAuthError(null);
    setEditAuthModal({ open: true, targetPurchase: pur });
  };

  const handleConfirmAdminEditUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const target = editAuthModal.targetPurchase;
    if (!target) return;
    const cleanPass = editAuthPassword.trim();
    if (!cleanPass) {
      setEditAuthError(t('Please enter the Admin password to edit this purchase.'));
      return;
    }
    const admin = erpStore.verifyAdminPassword(cleanPass);
    if (!admin) {
      setEditAuthError(t('Invalid Admin Password.'));
      return;
    }
    setVerifiedEditPassword(cleanPass);
    setEditingExistingPurchaseId(target.id);
    setIsEditingLoaded(true);
    setEditAuthModal({ open: false, targetPurchase: null });
    setEditAuthPassword('');
    setEditAuthError(null);
    setErrorMsg(null);
    setSuccessMsg(
      t('Editing purchase {inv} unlocked. Click Save when finished — status will be marked Recheck.', {
        inv: target.invoiceNumber,
      })
    );
  };

  // F8 Delete Action (Strict Admin Only)
  const handleDeleteAction = () => {
    setErrorMsg(null);
    if (isReadOnly || !isAdmin) {
      setErrorMsg('Admin Only: Only an authorized Administrator can delete or archive purchase bills.');
      return;
    }
    if (!loadedPurchaseId) {
      handleNewPurchase();
      return;
    }
    const pur = erpStore.purchases.find((p) => p.id === loadedPurchaseId);
    if (!pur) return;
    setDeleteModal(pur);
    setDeleteReason('');
  };

  // Keyboard shortcuts F5, F2, F3, F7, F8, Esc (capture phase so browser F3 Find never intercepts)
  keydownHandlerRef.current = (e: KeyboardEvent) => {
    if (typeof document !== 'undefined' && document.querySelector('[data-erp-cancel-confirm-dialog="true"]')) {
      return;
    }
    if (e.defaultPrevented || purchaseCancelModalOpen) {
      return;
    }
    const noOtherModalOpen =
      !showAddItemModal &&
      !showItemsListModal &&
      !lockModal &&
      !deleteModal &&
      !costOverrideTarget &&
      !barcodeModalOpen &&
      !previewPurchase &&
      !gridColorModal &&
      !detailsModalTarget &&
      !rowQuickSticker;

    if (e.key === 'Escape' && noOtherModalOpen) {
      if (hasDirtyPurchaseItems) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        requestPurchaseCancel(isFullScreen ? 'exit_fullscreen' : 'reset');
        return;
      }
      if (isFullScreen) {
        setIsFullScreen(false);
        return;
      }
    }
    if (e.key === 'F5') {
      e.preventDefault();
      e.stopPropagation();
      if (!isReadOnly && !isEditingLoaded) {
        handleNewPurchase();
      }
    } else if (e.key === 'F2') {
      e.preventDefault();
      e.stopPropagation();
      if (!isReadOnly && !isEditingLoaded && loadedPurchaseId) {
        handleEditAction();
      }
    } else if (e.key === 'F7') {
      if (rowQuickSticker) {
        // Let QuickUnifiedBarcodeModal's own F7 handler trigger Zebra GC420t label print
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (barcodeModalOpen) {
        purchaseBarcodePrintBtnRef.current?.click();
      } else {
        handleOpenPrintBarcodes();
      }
    } else if (e.key === 'F8') {
      if (previewPurchase) {
        // Let InvoiceModal's own F8 handler trigger print
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      handleOpenPrintInvoice();
    } else if (e.key === 'F3') {
      e.preventDefault();
      e.stopPropagation();
      if (isEditingLoaded && !isReadOnly) {
        requestPurchaseCancel('reset');
      }
    }
  };

  // Global Configurable ERP Keyboard Shortcuts (Ctrl+S Save, Ctrl+Shift+S Save & New, Ctrl+N New, Ctrl+Alt+P Print, Ctrl+Alt+D Duplicate as Unsaved Draft)
  useErpShortcutListener({
    save: () => {
      if (isReadOnly || !isEditingLoaded || previewPurchase) return false;
      void handleSavePurchase('unposted');
      return true;
    },
    saveAndNew: () => {
      if (isReadOnly || !isEditingLoaded || previewPurchase) return false;
      void Promise.resolve(handleSavePurchase('unposted')).then(() => {
        handleNewPurchase();
      });
      return true;
    },
    newEntry: () => {
      if (isReadOnly) return false;
      handleNewPurchase();
      return true;
    },
    printCurrent: () => {
      if (previewPurchase) return false;
      handleOpenPrintInvoice();
      return true;
    },
    duplicateDraft: () => {
      if (isReadOnly) return false;
      const populatedRows = rows.filter((r) => r.description.trim() || r.itemCode.trim() || r.barcode.trim());
      if (populatedRows.length === 0) return false;
      // Duplicate strictly as an UNSAVED draft (never auto-posts or mutates original purchase)
      setLoadedPurchaseId(null);
      setLoadedStatus('unposted');
      setEditingExistingPurchaseId(null);
      setVerifiedEditPassword('');
      setIsEditingLoaded(true);
      setInvoiceNumber(`PUR-${getQatarYear()}-${String(erpStore.purchases.length + 1).padStart(4, '0')}`);
      setPurchaseDate(getQatarTodayYmd());
      setSupplierBillNumber('');
      setRows(
        populatedRows.map((r, idx) => ({
          ...r,
          rowId: `dup-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        }))
      );
      setErrorMsg(null);
      setSuccessMsg(t('Duplicated purchase as an unsaved draft — review and save when ready.'));
      return true;
    },
  });

  useEffect(() => {
    let zebraBuffer = '';
    let zebraLastTs = 0;
    const listener = (e: KeyboardEvent) => {
      keydownHandlerRef.current(e);
      // Global Zebra USB / Bluetooth HID scanner burst capture when not typing inside a form control
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (inEditable || !isEditingLoaded || isReadOnly) return;
      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (zebraBuffer.length >= 2 && now - zebraLastTs < 260) {
          e.preventDefault();
          const code = zebraBuffer.trim();
          zebraBuffer = '';
          const scanHit = erpStore.resolveBarcodeScan(code, selectedBranchId, 'all', { includeZeroStock: true });
          const match = scanHit?.product;
          const mb = scanHit?.matchedBatch;
          const emptyIdx = rows.findIndex((r) => !r.description.trim() && !r.itemCode.trim());
          const targetIdx = emptyIdx !== -1 ? emptyIdx : rows.length;
          const nextCost = mb?.purchasePrice ?? match?.purchasePrice ?? 0;
          const nextSell = mb?.sellingPrice ?? match?.sellingPrice ?? 0;
          const nextPrintPrice = mb?.barcodePrintPrice ?? match?.barcodePrintPrice ?? match?.mrp;
          const nextPriceCode = mb?.priceCode || match?.priceCode || '';
          const nextRow: GridRow = match
            ? {
                rowId: 'row-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
                itemId: match.id,
                itemType: match.itemType === 'watch' ? 'watch' : match.itemType === 'mobile' ? 'mobile' : 'accessory',
                itemCode: match.productCode || match.barcode,
                barcode: match.barcode,
                batchBarcode: mb?.batchBarcode || match.barcode,
                description: match.nameEn,
                localName: resolveTranslatedName(match.nameEn, effectiveLocalLang, match.translations, match.localName),
                brand: match.brand,
                model: match.model,
                unit: match.unit || 'PCS',
                qty: 1,
                supplierCost: currRate > 0 ? Number((nextCost / currRate).toFixed(2)) : nextCost,
                discPct: 0,
                discount: 0,
                convertedQty: 1,
                sellingPrice: nextSell,
                barcodePrintPrice: nextPrintPrice,
                imei1: '',
                imei2: '',
                serialNumber: '',
                priceCode: nextPriceCode,
                priceCodeEdited: false,
                color: match.itemType === 'mobile' && mobileColorEnabled ? cleanDisplayColor(mb?.color || (match.raw as any)?.color) : '',
                warranty: mb?.warrantyPeriod || match.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
                storage: (match.raw as any)?.storage || match.storage || '',
                ram: (match.raw as any)?.ram || match.ram || '',
                availableStock: match.availableStock,
                distributorName: pickNonCashDistributor(
                  mb?.distributorName,
                  (match.raw as any)?.distributorName,
                  (match.raw as any)?.supplierName
                ),
              }
            : {
                ...createBlankRow(),
                barcode: code,
                itemCode: code,
              };
          if (emptyIdx !== -1) {
            setRows((prev) => prev.map((r, i) => (i === targetIdx ? nextRow : r)));
          } else {
            setRows((prev) => [...prev, nextRow]);
          }
          setActiveRowIdx(targetIdx);
        } else {
          zebraBuffer = '';
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (now - zebraLastTs > 180) zebraBuffer = e.key;
        else zebraBuffer += e.key;
        zebraLastTs = now;
      }
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [isEditingLoaded, isReadOnly, selectedBranchId, currRate, showColorCol, rows]);

  // Catalog Items List for Quick Picker Modal (Barcode-wise stock + Product Group Total, never merging distinct barcodes)
  const catalogItems = useMemo(() => {
    type CatalogEntry = {
      id: string;
      dept: TransactionType;
      itemCode: string;
      barcode: string;
      description: string;
      brand: string;
      model: string;
      ram: string;
      storage: string;
      cost: number;
      sell: number;
      barcodePrintPrice?: number;
      barcodeQty: number;
      distributorName?: string;
      groupKey: string;
      groupQty: number;
      groupBarcodeCount: number;
      stockLabel: string;
    };

    const byBarcodeMap = new Map<string, CatalogEntry>();
    const upsertCatalog = (key: string, entry: Omit<CatalogEntry, 'groupQty' | 'groupBarcodeCount' | 'stockLabel'>) => {
      const existing = byBarcodeMap.get(key);
      if (existing) {
        existing.barcodeQty += entry.barcodeQty;
        if (existing.cost <= 0 && entry.cost > 0) existing.cost = entry.cost;
        if (existing.sell <= 0 && entry.sell > 0) existing.sell = entry.sell;
        if (!existing.barcode && entry.barcode) existing.barcode = entry.barcode;
        if (!existing.itemCode && entry.itemCode) existing.itemCode = entry.itemCode;
        if (!existing.ram && entry.ram) existing.ram = entry.ram;
        if (!existing.storage && entry.storage) existing.storage = entry.storage;
        return;
      }
      byBarcodeMap.set(key, {
        ...entry,
        groupQty: entry.barcodeQty,
        groupBarcodeCount: 1,
        stockLabel: `Qty: ${entry.barcodeQty}`,
      });
    };

    erpStore
      .filterByBranch(erpStore.mobilePhones, selectedBranchId)
      .filter((m) => !m.isDeleted)
      .forEach((m) => {
        const spec = parseRamStorage(m.ram, m.storage, m.storageRam);
        const safeBarcode = (m.barcode && !erpStore.isLikelyImei(m.barcode, m.imei1, m.imei2, true) ? m.barcode.trim() : '');
        const itemCode = (m.productCode || '').trim();
        const desc = formatProductDisplayName(m.nameEn || `${m.brand} ${m.model}`, spec.ram, spec.storage, m.storageRam, ' / ', m.model);
        const canonName = erpStore.normalizeProductNameIdentity(m.nameEn, m.brand, m.model) || desc.toLowerCase();
        const bKey = safeBarcode
          ? `mobile::bc::${safeBarcode.toLowerCase()}`
          : itemCode
          ? `mobile::code::${itemCode.toLowerCase()}`
          : `mobile::name::${canonName}::${spec.ram}/${spec.storage}`;
        upsertCatalog(bKey, {
          id: m.id,
          dept: 'mobile',
          itemCode,
          barcode: safeBarcode,
          description: desc,
          brand: m.brand || '',
          model: m.model || '',
          ram: spec.ram,
          storage: spec.storage,
          cost: Number(m.purchasePrice) || 0,
          sell: Number(m.sellingPrice) || 0,
          barcodePrintPrice: m.barcodePrintPrice ?? m.mrp,
          barcodeQty:
            m.status === 'in_stock' && !(m.quantity !== undefined && Number(m.quantity) <= 0)
              ? 1
              : 0,
          distributorName: pickNonCashDistributor(m.distributorName, m.supplierName),
          groupKey: `mobile::${canonName}`,
        });
      });

    erpStore
      .filterByBranch(erpStore.watches, selectedBranchId)
      .filter((w) => !w.isDeleted)
      .forEach((w) => {
        const spec = parseRamStorage(w.ram, w.storage);
        const bc = (w.barcode || '').trim();
        const itemCode = (w.itemCode || '').trim();
        const desc = formatProductDisplayName(w.nameEn || `${w.brand} ${w.model}`, spec.ram, spec.storage);
        const canonName = erpStore.normalizeProductNameIdentity(w.nameEn, w.brand, w.model) || desc.toLowerCase();
        const bKey = bc
          ? `watch::bc::${bc.toLowerCase()}`
          : itemCode
          ? `watch::code::${itemCode.toLowerCase()}`
          : `watch::name::${canonName}`;
        upsertCatalog(bKey, {
          id: w.id,
          dept: 'watch',
          itemCode,
          barcode: bc,
          description: desc,
          brand: w.brand || '',
          model: w.model || '',
          ram: spec.ram,
          storage: spec.storage,
          cost: Number(w.purchasePrice) || 0,
          sell: Number(w.sellingPrice) || 0,
          barcodePrintPrice: w.barcodePrintPrice ?? w.mrp,
          barcodeQty: Math.max(0, Number(w.stock) || 0),
          distributorName: pickNonCashDistributor(w.distributorName, w.supplierName),
          groupKey: `watch::${canonName}`,
        });
      });

    erpStore
      .filterByBranch(erpStore.accessories, selectedBranchId)
      .filter((a) => !a.isDeleted)
      .forEach((a) => {
        const spec = parseRamStorage(a.ram, a.storage);
        const bc = (a.barcode || '').trim();
        const itemCode = (a.itemCode || a.sku || '').trim();
        const desc = formatProductDisplayName(a.nameEn, spec.ram, spec.storage);
        const canonName = erpStore.normalizeProductNameIdentity(a.nameEn, a.brand, '') || desc.toLowerCase();
        const bKey = bc
          ? `service::bc::${bc.toLowerCase()}`
          : itemCode
          ? `service::code::${itemCode.toLowerCase()}`
          : `service::name::${canonName}`;
        upsertCatalog(bKey, {
          id: a.id,
          dept: 'service',
          itemCode,
          barcode: bc,
          description: desc,
          brand: a.brand || '',
          model: a.nameEn || '',
          ram: spec.ram,
          storage: spec.storage,
          cost: Number(a.purchasePrice) || 0,
          sell: Number(a.sellingPrice) || 0,
          barcodePrintPrice: a.barcodePrintPrice ?? a.mrp,
          barcodeQty: a.noStockServiceWork ? 0 : Math.max(0, Number(a.stock) || 0),
          distributorName: pickNonCashDistributor(a.distributorName, a.supplierName),
          groupKey: `service::${canonName}`,
        });
      });

    // Compute per-product Group Total across distinct barcodes (without merging distinct barcodes)
    const groupTotals = new Map<string, { qty: number; count: number }>();
    for (const item of byBarcodeMap.values()) {
      const prev = groupTotals.get(item.groupKey);
      if (prev) {
        prev.qty += item.barcodeQty;
        prev.count += 1;
      } else {
        groupTotals.set(item.groupKey, { qty: item.barcodeQty, count: 1 });
      }
    }

    const list = Array.from(byBarcodeMap.values()).map((item) => {
      const grp = groupTotals.get(item.groupKey);
      const groupQty = grp ? grp.qty : item.barcodeQty;
      const groupBarcodeCount = grp ? grp.count : 1;
      return {
        ...item,
        groupQty,
        groupBarcodeCount,
        stockLabel:
          groupBarcodeCount > 1
            ? `BC Qty: ${item.barcodeQty} · Group: ${groupQty}`
            : `Qty: ${item.barcodeQty}`,
      };
    });

    return list.filter((x) => {
      if (!itemsModalSearch.trim()) return true;
      const q = itemsModalSearch.toLowerCase();
      return (
        x.description.toLowerCase().includes(q) ||
        x.itemCode.toLowerCase().includes(q) ||
        x.barcode.toLowerCase().includes(q) ||
        x.brand.toLowerCase().includes(q) ||
        x.ram.toLowerCase().includes(q) ||
        x.storage.toLowerCase().includes(q)
      );
    });
  }, [erpStore.storeVersion, erpStore.mobilePhones, erpStore.watches, erpStore.accessories, selectedBranchId, itemsModalSearch]);

  const handleInsertCatalogItem = (item: typeof catalogItems[0]) => {
    const targetIdx = rows.findIndex((r) => !r.description.trim() && !r.itemCode.trim());
    const { priceCode } = erpStore.generatePriceCodeForCost(item.cost);
    const newRow: GridRow = {
      rowId: 'row-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
      itemCode: item.itemCode || item.barcode,
      barcode: item.barcode,
      description: item.description,
      brand: item.brand,
      model: item.model,
      ram: item.ram || '',
      storage: item.storage || '',
      unit: 'PCS',
      qty: 1,
      supplierCost: currRate > 0 ? Number((item.cost / currRate).toFixed(2)) : item.cost,
      convertedQty: 1,
      sellingPrice: item.sell,
      barcodePrintPrice: item.barcodePrintPrice,
      imei1: '',
      imei2: '',
      serialNumber: '',
      priceCode,
      color: cleanDisplayColor((item as any).color),
      distributorName: pickNonCashDistributor(item.distributorName),
    };
    if (targetIdx !== -1) {
      const next = [...rows];
      next[targetIdx] = newRow;
      setRows(next);
      setActiveRowIdx(targetIdx);
    } else {
      setRows([...rows, newRow]);
      setActiveRowIdx(rows.length);
    }
    setShowItemsListModal(false);
  };

  const updateRowField = (idx: number, patch: Partial<GridRow>) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const updated = { ...r, ...patch };
        const isBoxUnit = String(updated.unit || 'PCS').toUpperCase() === 'BOX';
        const ppb = normalizePiecesPerBox(updated.piecesPerBox);
        if (isBoxUnit && ppb > 1) {
          if (
            patch.qty !== undefined ||
            patch.unit !== undefined ||
            patch.piecesPerBox !== undefined
          ) {
            updated.convertedQty = Math.max(1, calculateTotalPiecesFromBoxes(updated.qty, ppb));
          }
        } else if (patch.qty !== undefined && patch.convertedQty === undefined) {
          updated.convertedQty = Math.max(1, patch.qty);
        } else if (patch.unit !== undefined && !isBoxUnit && patch.convertedQty === undefined) {
          updated.convertedQty = Math.max(1, updated.qty);
        }
        const grossForeign = mulMoney(Math.max(0, Number(updated.qty) || 0), Math.max(0, Number(updated.supplierCost) || 0));
        if (patch.discPct !== undefined && patch.discount === undefined) {
          const pct = Math.max(0, Math.min(100, Number(patch.discPct) || 0));
          updated.discPct = pct;
          updated.discount = roundMoney((grossForeign * pct) / 100);
        } else if (patch.discount !== undefined && patch.discPct === undefined) {
          const disc = roundMoney(Math.max(0, Math.min(grossForeign, Number(patch.discount) || 0)));
          updated.discount = disc;
          updated.discPct = grossForeign > 0 ? Number(((disc / grossForeign) * 100).toFixed(1)) : 0;
        } else if ((patch.qty !== undefined || patch.supplierCost !== undefined) && (updated.discPct || 0) > 0) {
          updated.discount = roundMoney((grossForeign * (updated.discPct || 0)) / 100);
        }

        if (patch.priceCode !== undefined && patch.priceCodeEdited === undefined) {
          updated.priceCodeEdited = true;
        } else if (
          patch.supplierCost !== undefined ||
          patch.qty !== undefined ||
          patch.convertedQty !== undefined ||
          patch.discount !== undefined ||
          patch.discPct !== undefined
        ) {
          if (patch.priceCode === undefined) {
            updated.priceCodeEdited = false;
          }
        }

        const landed = computeRowLanded(updated);
        if (!updated.priceCodeEdited) {
          updated.priceCode = landed.newCostQr > 0 ? erpStore.generatePriceCodeForCost(landed.newCostQr).priceCode : '';
        }
        return updated;
      })
    );
  };

  const handleRowAutoLookup = (idx: number) => {
    const row = rows[idx];
    if (!row) return;
    const codeQuery = row.barcode.trim() || row.itemCode.trim();
    if (codeQuery) {
      const scanHit = erpStore.resolveBarcodeScan(codeQuery, selectedBranchId, 'all', { includeZeroStock: true });
      if (scanHit) {
        const p = scanHit.product;
        const mb = scanHit.matchedBatch;
        const unitCost = mb?.purchasePrice ?? p.purchasePrice ?? 0;
        const rate = currRate > 0 ? currRate : 1;
        updateRowField(idx, {
          itemCode: row.itemCode.trim() || p.productCode || p.barcode || '',
          itemId: p.id,
          itemType: p.itemType === 'watch' ? 'watch' : p.itemType === 'mobile' ? 'mobile' : 'accessory',
          barcode: p.barcode || row.barcode,
          batchBarcode: mb?.batchBarcode || p.barcode,
          description: p.nameEn || row.description || '',
          localName: resolveTranslatedName(p.nameEn, effectiveLocalLang, p.translations, p.localName),
          brand: p.brand || row.brand || '',
          model: p.model || row.model || '',
          unit: p.unit || row.unit || 'PCS',
          piecesPerBox: p.piecesPerBox || row.piecesPerBox,
          supplierCost: row.supplierCost > 0 ? row.supplierCost : Number((unitCost / rate).toFixed(2)),
          sellingPrice: row.sellingPrice > 0 ? row.sellingPrice : (mb?.sellingPrice ?? p.sellingPrice ?? 0),
          barcodePrintPrice: row.barcodePrintPrice ?? mb?.barcodePrintPrice ?? p.barcodePrintPrice ?? p.mrp,
          color: p.itemType === 'mobile' && mobileColorEnabled ? cleanDisplayColor(row.color || mb?.color || (p.raw as any)?.color) : '',
          warranty: row.warranty || mb?.warrantyPeriod || p.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
          storage: row.storage || p.storage || '',
          ram: row.ram || p.ram || '',
          availableStock: p.availableStock,
          priceCode: row.priceCodeEdited ? row.priceCode : (mb?.priceCode || p.priceCode || row.priceCode),
          distributorName:
            row.distributorName ||
            pickNonCashDistributor(mb?.distributorName, (p.raw as any)?.distributorName, (p.raw as any)?.supplierName) ||
            undefined,
        });
        return;
      }
    }
    const candidateTypes: TransactionType[] = row.itemType
      ? [row.itemType]
      : Array.from(new Set<TransactionType>(['watch', purchaseType, 'mobile', 'accessory']));
    let match: ReturnType<typeof erpStore.findExistingProductForPurchase> = null;
    let matchedType: TransactionType = row.itemType || purchaseType;
    for (const ct of candidateTypes) {
      const found = erpStore.findExistingProductForPurchase(selectedBranchId, ct, {
        barcode: row.barcode,
        itemCode: row.itemCode,
        brand: row.brand,
        model: row.model,
        nameEn: row.description,
      });
      if (found) {
        match = found;
        matchedType = ct;
        break;
      }
    }
    if (match) {
      updateRowField(idx, {
        itemId: row.itemId || match.id,
        itemType: row.itemType || matchedType,
        itemCode: row.itemCode || match.itemCode || '',
        barcode: row.barcode || match.barcode || '',
        description: row.description || match.nameEn || '',
        localName: row.localName || resolveTranslatedName(match.nameEn || '', effectiveLocalLang, match.translations, match.localName),
        brand: row.brand || match.brand || '',
        model: row.model || match.model || '',
        sellingPrice: row.sellingPrice || match.sellingPrice || 0,
        barcodePrintPrice: row.barcodePrintPrice ?? match.barcodePrintPrice ?? match.mrp,
        color: (row.itemType || matchedType) === 'mobile' && mobileColorEnabled ? cleanDisplayColor(row.color || match.color) : '',
        warranty: row.warranty || match.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
        availableStock: match.availableStock,
        distributorName:
          row.distributorName ||
          pickNonCashDistributor((match as any).distributorName, (match as any).supplierName) ||
          undefined,
      });
    }
  };

  const handleRemoveRow = (idx: number) => {
    if (!isEditingLoaded || isReadOnly) return;
    if (rows.length === 1) {
      setRows([createBlankRow()]);
      return;
    }
    setRows(rows.filter((_, i) => i !== idx));
    setActiveRowIdx((prev) => Math.max(0, Math.min(prev, rows.length - 2)));
  };

  // Fast Spreadsheet Enter / Tab Keyboard Navigation
  const editableCols = showColorCol
    ? ['itemCode', 'barcode', 'description', 'color', 'distributor', 'unit', 'qty', 'supplierCost', 'discPct', 'discount', 'convertedQty', 'sellingPrice', 'barcodePrintPrice']
    : ['itemCode', 'barcode', 'description', 'distributor', 'unit', 'qty', 'supplierCost', 'discPct', 'discount', 'convertedQty', 'sellingPrice', 'barcodePrintPrice'];
  const handleCellKeyDown = (e: React.KeyboardEvent, rowIdx: number, colName: string) => {
    if (e.key === 'ArrowDown') {
      if ((e.target as HTMLElement)?.tagName?.toLowerCase() === 'select') return;
      if (rowIdx < rows.length - 1) {
        e.preventDefault();
        setActiveRowIdx(rowIdx + 1);
        const nextEl = cellRefs.current[`${rowIdx + 1}-${colName}`];
        nextEl?.focus();
        if (nextEl instanceof HTMLInputElement) nextEl.select();
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if ((e.target as HTMLElement)?.tagName?.toLowerCase() === 'select') return;
      if (rowIdx > 0) {
        e.preventDefault();
        setActiveRowIdx(rowIdx - 1);
        const prevEl = cellRefs.current[`${rowIdx - 1}-${colName}`];
        prevEl?.focus();
        if (prevEl instanceof HTMLInputElement) prevEl.select();
      }
      return;
    }
    if (e.key === 'Tab') {
      if (colName === 'barcode' || colName === 'itemCode') {
        handleRowAutoLookup(rowIdx);
      }
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (colName === 'barcode' || colName === 'itemCode') {
      handleRowAutoLookup(rowIdx);
    }
    const colIdx = editableCols.indexOf(colName);
    // Find the next visible, mounted, non-disabled editable cell on this row
    for (let next = colIdx + 1; next < editableCols.length; next++) {
      const nextEl = cellRefs.current[`${rowIdx}-${editableCols[next]}`];
      if (nextEl && !(nextEl as HTMLInputElement).disabled) {
        nextEl.focus();
        if (nextEl instanceof HTMLInputElement) nextEl.select();
        return;
      }
    }
    // Last editable column on the row: open/advance to next row and focus DIRECTLY on Item Name (description)
    if (rowIdx === rows.length - 1) {
      const nextRow = createBlankRow();
      setRows((prev) => [...prev, nextRow]);
      setActiveRowIdx(rowIdx + 1);
      setTimeout(() => {
        const nameEl = cellRefs.current[`${rowIdx + 1}-description`] || cellRefs.current[`${rowIdx + 1}-itemCode`];
        nameEl?.focus();
      }, 25);
    } else {
      setActiveRowIdx(rowIdx + 1);
      const nameEl = cellRefs.current[`${rowIdx + 1}-description`] || cellRefs.current[`${rowIdx + 1}-itemCode`];
      nameEl?.focus();
    }
  };

  const handleCreateSupplierInline = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    if (!newSupName.trim() || !newSupPhone.trim()) {
      setErrorMsg('Supplier Name and Phone Number are required.');
      return;
    }
    const cleanSupName = newSupName.trim().toLowerCase();
    const cleanSupPhone = newSupPhone.trim();
    const duplicateSup = suppliers.find(
      (s) => s.name.trim().toLowerCase() === cleanSupName || (cleanSupPhone && s.phone.trim() === cleanSupPhone)
    );
    if (duplicateSup) {
      setErrorMsg(`Duplicate Supplier blocked: "${duplicateSup.name}" (${duplicateSup.phone}) already exists.`);
      return;
    }
    const openingPayable = Math.max(0, Number(newSupOpeningPayable) || 0);
    const signedOpening = openingPayable > 0 ? -openingPayable : 0;
    const newParty: Party = {
      id: 'party-' + Date.now(),
      branchId: selectedBranchId,
      name: newSupName.trim(),
      phone: newSupPhone.trim(),
      address: newSupAddress.trim(),
      type: 'supplier',
      category: purchaseType === 'no_stock_service' ? 'service' : purchaseType,
      openingBalance: signedOpening,
      currentBalance: signedOpening,
      createdAt: new Date().toISOString(),
    };
    erpStore.parties.unshift(newParty);
    erpStore.persistDoc('parties', newParty.id, newParty);
    erpStore.addAuditLog(
      'CREATE_SUPPLIER_INLINE',
      'purchase_management',
      newParty.id,
      `Added Supplier ${newParty.name} (${newParty.phone}) during purchase entry`,
      currentUser.name,
      currentUser.role,
      selectedBranchId
    );
    erpStore.notify();

    setPartyId(newParty.id);
    setSupplierQuery(newParty.name);
    setSupplierSuggestOpen(false);
    setShowNewSupplier(false);
    setNewSupName('');
    setNewSupPhone('');
    setNewSupAddress('');
    setNewSupOpeningPayable('0');
    setSuccessMsg(`Supplier "${newParty.name}" created and selected.`);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    if (
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|gif|webp|bmp|svg|heic|heif)$/.test(lowerName)
    ) {
      setErrorMsg('Photo/image uploads are disabled. Attach PDF, Excel, Word, or CSV files only.');
      e.target.value = '';
      return;
    }
    if (file.size > 900_000) {
      setErrorMsg('Attachment must be under 900 KB for cloud database storage.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachmentDataUrl(reader.result as string);
      setAttachmentName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const buildPurchasePayload = (targetStatus: 'posted' | 'unposted'): Omit<PurchaseInvoice, 'id' | 'createdAt' | 'isFinalized'> | null => {
    const supInput = supplierQuery.trim();
    if (!supInput) {
      setErrorMsg('Please select or enter a Supplier / Party Name before saving.');
      return null;
    }
    const isCashSupplierInput =
      supInput.toLowerCase() === 'cash supplier (direct walk-in)' ||
      supInput.toLowerCase() === 'cash supplier';
    const resolvedSup =
      selectedSupplier ||
      suppliers.find((s) => s.name.trim().toLowerCase() === supInput.toLowerCase()) ||
      null;
    if (!resolvedSup && !isCashSupplierInput) {
      setErrorMsg(`Supplier "${supInput}" not found. Select a saved supplier or click "+ Supplier" to create one.`);
      return null;
    }

    const validRows = rows.filter((r) => r.description.trim() || r.itemCode.trim() || r.barcode.trim());
    if (validRows.length === 0) {
      setErrorMsg('Enter at least one line item in the purchase grid.');
      return null;
    }
    for (const r of validRows) {
      if (!r.description.trim()) {
        setErrorMsg('Every line item must have a Description.');
        return null;
      }
      if (!r.qty || r.qty <= 0) {
        setErrorMsg(`Item "${r.description}" requires Quantity greater than 0.`);
        return null;
      }
      if (r.supplierCost === undefined || Number.isNaN(Number(r.supplierCost)) || r.supplierCost < 0) {
        setErrorMsg('Please enter a valid non-negative supplier purchase cost before saving.');
        return null;
      }
      if (!r.isExpenseProduct && imeiEnabledForDept && r.imei1.trim() && erpStore.checkImeiExistsInStock(r.imei1.trim())) {
        setErrorMsg(`Duplicate IMEI Blocked: IMEI ${r.imei1.trim()} is already active in stock.`);
        return null;
      }
    }

    if (
      targetStatus === 'posted' &&
      !goodsReceiptOnly &&
      erpStore.settings.requireSupplierBillNumber !== false &&
      !supplierBillNumber.trim()
    ) {
      setErrorMsg('Supp Inv. No. is required before posting (or check "Post as Goods Receipts").');
      return null;
    }

    const usedCodesInBill = new Set<string>(
      validRows.map((r) => r.barcode.trim()).filter(Boolean)
    );
    const lineItems: LineItem[] = validRows.map((r) => {
      const landed = computeRowLanded(r);
      const resolvedBarcode =
        r.barcode.trim() ||
        (imeiEnabledForDept && r.imei1.trim()) ||
        erpStore.generateUniqueBranchBarcode(selectedBranchId, usedCodesInBill);
      usedCodesInBill.add(resolvedBarcode);
      const cleanItemCode = r.itemCode.trim() || erpStore.generateCleanItemCodeFromName(r.description.trim(), undefined, selectedBranchId);
      const codes = erpStore.generatePriceCodeForCost(landed.newCostQr);
      const resolvedPriceCode = r.priceCodeEdited && r.priceCode.trim() ? r.priceCode.trim().toUpperCase() : codes.priceCode;
      const resolvedSell = Math.max(0, Number(r.sellingPrice) || 0);
      const resolvedBarcodePrice =
        r.barcodePrintPrice !== undefined && r.barcodePrintPrice > 0
          ? Math.max(0, Number(r.barcodePrintPrice) || 0)
          : undefined;
      const localTranslated = r.localName?.trim() || autoTranslateText(r.description.trim(), effectiveLocalLang) || undefined;
      const multiTranslations = getMultilingualNames(r.description.trim());
      const rowGrossForeign = mulMoney(Math.max(0, r.qty), Math.max(0, r.supplierCost));
      const rowDiscForeign = Math.min(rowGrossForeign, roundMoney(Math.max(0, Number(r.discount) || 0)));
      const rowDiscQr = mulMoney(rowDiscForeign, effectiveCurrRate);
      const resolvedRowType: TransactionType = r.itemType || purchaseType;
      return {
        itemId: r.itemId || ('item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5)),
        itemType: resolvedRowType,
        productCode: cleanItemCode,
        nameEn: r.description.trim(),
        nameSecondary: localTranslated,
        localName: localTranslated,
        translations: multiTranslations,
        category: subCategory,
        brand: r.brand.trim() || 'Generic',
        model: r.model.trim() || r.description.trim(),
        ram: r.ram?.trim() || undefined,
        storage: r.storage?.trim() || undefined,
        color: r.isExpenseProduct
          ? undefined
          : resolvedRowType === 'mobile' && !mobileColorEnabled
          ? undefined
          : resolvedRowType === 'mobile'
          ? (cleanDisplayColor(r.color) || undefined)
          : undefined,
        unit: r.unit || 'PCS',
        unitMode: String(r.unit || 'PCS').toUpperCase() === 'BOX' ? 'box' : 'piece',
        boxQty: String(r.unit || 'PCS').toUpperCase() === 'BOX' ? r.qty : undefined,
        piecesPerBox: normalizePiecesPerBox(r.piecesPerBox) > 1 ? normalizePiecesPerBox(r.piecesPerBox) : undefined,
        imei1: !r.isExpenseProduct && imeiEnabledForDept && r.imei1.trim() ? r.imei1.trim() : undefined,
        imei2: !r.isExpenseProduct && imeiEnabledForDept && r.imei2.trim() ? r.imei2.trim() : undefined,
        serialNumber: r.serialNumber.trim() || undefined,
        barcode: resolvedBarcode,
        warranty: r.warranty?.trim() || erpStore.settings.defaultWarrantyPeriod || '1 Year',
        distributorName: r.distributorName?.trim() || undefined,
        quantity: r.qty,
        unitPrice: landed.unitCostQr,
        supplierCost: r.supplierCost,
        convertedQty: Math.max(
          1,
          String(r.unit || 'PCS').toUpperCase() === 'BOX' && normalizePiecesPerBox(r.piecesPerBox) > 1
            ? calculateTotalPiecesFromBoxes(r.qty, normalizePiecesPerBox(r.piecesPerBox))
            : r.convertedQty || r.qty
        ),
        unitCost: landed.unitCostQr,
        sellingPrice: r.isExpenseProduct ? 0 : resolvedSell,
        newCost: landed.newCostQr,
        barcodePrintPrice: r.isExpenseProduct ? undefined : resolvedBarcodePrice,
        mrp: r.isExpenseProduct ? undefined : resolvedBarcodePrice,
        purchaseCost: landed.newCostQr,
        costCode: resolvedPriceCode,
        priceCode: resolvedPriceCode,
        priceCodeEdited: Boolean(r.priceCodeEdited),
        numericCostCode: codes.numericCostCode,
        discountPercent: r.discPct || 0,
        discount: rowDiscQr,
        total: landed.rowTotalForeign,
        ...(r.isExpenseProduct ? { isExpenseProduct: true } : {}),
        ...(r.linkedExpenseProductId ? { linkedExpenseProductId: r.linkedExpenseProductId } : {}),
      };
    });

    const netCashPaid = paymentMode === 'credit'
      ? roundMoney(Math.min(grandTotalQr, Math.max(0, advancePaid)))
      : grandTotalQr;
    const finalBalance = Math.max(0, subMoney(grandTotalQr, netCashPaid));
    const finalMethod: PaymentMethod = paymentMode === 'credit' ? 'credit' : paymentMethod === 'credit' ? 'cash' : paymentMethod;
    const supName = resolvedSup ? resolvedSup.name : 'Cash Supplier';
    const totalDiscountQr = addMoney(totalRowDiscountsQr, Number(discountAmt) || 0);

    const distinctItemTypes = Array.from(new Set(lineItems.map((it) => it.itemType).filter(Boolean))) as TransactionType[];
    const effectiveInvoiceType: TransactionType =
      distinctItemTypes.length === 1 ? distinctItemTypes[0] : purchaseType;
    const explicitCategory: 'mobile' | 'watch' | 'repairing' =
      effectiveInvoiceType === 'watch' ? 'watch' : effectiveInvoiceType === 'mobile' ? 'mobile' : 'repairing';

    return {
      branchId: selectedBranchId,
      type: effectiveInvoiceType,
      category: explicitCategory,
      invoiceNumber: invoiceNumber.trim() || `PUR-${Date.now().toString().slice(-6)}`,
      supplierBillNumber: supplierBillNumber.trim() || undefined,
      poNumber: poNumber.trim() || undefined,
      accountCategory: ACCOUNT_CATEGORY_MAP[purchaseType]?.label || purchaseType,
      subCategory,
      salesman: salesman.trim() || currentUser.name,
      goodsReceiptOnly,
      purchaseDate,
      partyId: resolvedSup ? resolvedSup.id : 'CASH_SUPPLIER',
      partyName: supName,
      partyPhone: resolvedSup?.phone,
      supplierPreviousOutstanding: supplierOutstanding,
      paymentType: paymentMode,
      advancePaid,
      items: lineItems,
      subtotal: subtotalForeign,
      supplierCostInQr,
      additionalExpenses,
      discountPercent: 0,
      discount: totalDiscountQr,
      tax: 0,
      totalAmount: grandTotalQr,
      paidAmount: netCashPaid,
      balance: finalBalance,
      paymentMethod: finalMethod,
      purchaseCurrency,
      currency: 'QAR',
      exchangeRate: currRate > 0 ? currRate : 1,
      baseAmountQar: grandTotalQr,
      notes: notes.trim() || undefined,
      attachmentUrl: attachmentDataUrl || undefined,
      status: targetStatus,
      purchaseTime:
        (loadedPurchaseId
          ? erpStore.purchases.find((p) => p.id === loadedPurchaseId)?.purchaseTime
          : undefined) || getQatarTimeString(),
      createdBy: currentUser.id,
      employeeName: currentUser.name,
    };
  };

  const resolveExpenseBranchId = (): string => {
    if (selectedBranchId && selectedBranchId !== 'ALL') return selectedBranchId;
    if (currentUser.branchId && currentUser.branchId !== 'ALL') return currentUser.branchId;
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') return erpStore.activeBranchId;
    return erpStore.getDefaultBranchId();
  };

  const syncRowToExpenseProductStock = (
    er: GridRow,
    overrideInvoiceRef?: string
  ): string | undefined => {
    const productName = er.description.trim() || er.itemCode.trim() || er.barcode.trim();
    const qty = Math.max(0, Number(er.qty) || 0);
    if (!productName || qty <= 0) return er.linkedExpenseProductId;
    const targetExpBranchId = resolveExpenseBranchId();
    const supLabel = selectedSupplier?.name || supplierQuery.trim() || 'Walk-in Supplier';
    const invRef =
      overrideInvoiceRef ||
      supplierBillNumber.trim() ||
      invoiceNumber.trim() ||
      `PUR-${Date.now().toString().slice(-6)}`;
    const landed = computeRowLanded(er);
    const unitPrice = Math.max(0, Number(landed.newCostQr || er.supplierCost || 0));

    if (er.linkedExpenseProductId) {
      const existing = expenseProductAndAtmService
        .listExpenseProducts(targetExpBranchId)
        .find((p) => p.id === er.linkedExpenseProductId);
      if (existing) {
        try {
          expenseProductAndAtmService.updateExpenseProduct(existing.id, {
            productName,
            itemCode: er.itemCode.trim(),
            barcode: er.barcode.trim(),
            purchaseQuantity: qty,
            purchasePrice: unitPrice,
            supplier: supLabel,
            invoiceReference: invRef,
            updatedBy: currentUser.name,
          });
        } catch {
          // Already partially/fully expensed — keep existing record without duplicating
        }
        return existing.id;
      }
    }

    const created = expenseProductAndAtmService.recordExpenseProductPurchase({
      branchId: targetExpBranchId,
      productName,
      itemCode: er.itemCode.trim(),
      barcode: er.barcode.trim(),
      purchaseQuantity: qty,
      purchasePrice: unitPrice,
      purchaseDate,
      supplier: supLabel,
      invoiceReference: invRef,
      createdBy: currentUser.name,
    });
    return created.id;
  };

  const handleToggleRowExpense = (idx: number) => {
    const row = rows[idx];
    if (!row || !isEditingLoaded || isReadOnly) return;
    if (!row.isExpenseProduct) {
      let linkedId = row.linkedExpenseProductId;
      const hasItemIdentity = Boolean(
        row.description.trim() || row.itemCode.trim() || row.barcode.trim()
      );
      if (hasItemIdentity && Number(row.qty || 0) > 0) {
        try {
          linkedId = syncRowToExpenseProductStock(row);
          const label =
            row.description.trim() ||
            row.itemCode.trim() ||
            row.barcode.trim();
          setSuccessMsg(
            t('"{item}" added automatically to EXPENSE PRODUCT Stock.', {
              item: label,
            })
          );
          triggerSavedToast(`Expense Product synced: ${label}`);
        } catch (err: any) {
          setErrorMsg(err?.message || 'Failed to sync Expense Product.');
        }
      }
      updateRowField(idx, {
        isExpenseProduct: true,
        linkedExpenseProductId: linkedId,
        color: '',
      });
    } else {
      if (row.linkedExpenseProductId) {
        try {
          const existing = expenseProductAndAtmService
            .listExpenseProducts(resolveExpenseBranchId())
            .find((p) => p.id === row.linkedExpenseProductId);
          if (
            existing &&
            existing.availableQuantity === existing.purchaseQuantity
          ) {
            expenseProductAndAtmService.deleteExpenseProduct(existing.id);
          }
        } catch {}
      }
      updateRowField(idx, {
        isExpenseProduct: false,
        linkedExpenseProductId: undefined,
      });
    }
  };

  const handleSavePurchase = async (targetStatus: 'posted' | 'unposted') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only.');
      return;
    }
    const expenseMarkedRows = rows.filter(
      (r) =>
        r.isExpenseProduct &&
        (r.description.trim() || r.itemCode.trim() || r.barcode.trim()) &&
        Number(r.qty || 0) > 0
    );

    const payload = buildPurchasePayload(targetStatus);
    if (!payload) return;

    try {
      // Sync expense-marked rows BEFORE saving invoice so linkedExpenseProductId is persisted directly on PurchaseInvoice.items
      if (expenseMarkedRows.length > 0) {
        const finalInvRef = payload.supplierBillNumber || payload.invoiceNumber;
        const linkedMap = new Map<string, string>();
        for (const er of expenseMarkedRows) {
          const syncedId = syncRowToExpenseProductStock(er, finalInvRef);
          if (syncedId) {
            linkedMap.set(er.rowId, syncedId);
          }
        }
        if (linkedMap.size > 0) {
          const rowIdByItemIdx = rows
            .filter((r) => r.description.trim() || r.itemCode.trim() || r.barcode.trim())
            .map((r) => r.rowId);
          payload.items = payload.items.map((it, idx) => {
            const rid = rowIdByItemIdx[idx];
            const syncedId = rid ? linkedMap.get(rid) : undefined;
            return syncedId ? { ...it, isExpenseProduct: true, linkedExpenseProductId: syncedId } : it;
          });
        }
      }

      if (attachmentDataUrl && attachmentName) {
        const docRec = erpStore.saveDocument(
          {
            name: attachmentName,
            category: 'Supplier Bills',
            branchId: selectedBranchId,
            relatedTransaction: payload.supplierBillNumber || payload.invoiceNumber,
            fileType: attachmentName.split('.').pop() || 'pdf',
            fileSizeBytes: attachmentDataUrl.length,
            dataUrl: attachmentDataUrl,
            allowedRoles: ['super_admin', 'owner', 'branch_admin', 'accountant', 'purchase_staff'],
            uploadDate: purchaseDate,
            uploadedBy: currentUser.name,
          },
          currentUser.name,
          currentUser.role
        );
        payload.attachmentDocId = docRec.id;
      }

      let saved: PurchaseInvoice;
      const isSavingExistingEdit = Boolean(loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId);
      if (isSavingExistingEdit && loadedPurchaseId) {
        saved = await erpStore.updateEditedPurchaseInvoice(
          loadedPurchaseId,
          payload,
          currentUser.name,
          currentUser.role,
          verifiedEditPassword
        );
      } else if (loadedPurchaseId && (loadedStatus === 'unposted' || loadedStatus === 'draft')) {
        saved = await erpStore.updatePurchaseInvoice(loadedPurchaseId, payload, currentUser.name, currentUser.role);
      } else {
        saved = await erpStore.postPurchaseInvoice(payload, currentUser.name, currentUser.role);
      }

      handleLoadPurchase(saved);
      const expenseSuffix =
        expenseMarkedRows.length > 0
          ? ` (+${expenseMarkedRows.length} Expense Product(s) synced to Expense Stock)`
          : '';
      setSuccessMsg(
        (isSavingExistingEdit
          ? t('Purchase {inv} saved. Marked as Recheck.', { inv: saved.invoiceNumber })
          : saved.status === 'posted'
          ? `${saved.goodsReceiptOnly ? 'Goods Receipt' : 'Purchase'} ${saved.invoiceNumber} POSTED cleanly (${totalQtyAllItems} units, Grand Total QAR ${saved.totalAmount.toFixed(2)}).`
          : `Purchase ${saved.invoiceNumber} saved as UNPOSTED draft. Click "Save & Post" when ready.`) +
          expenseSuffix
      );
      if (expenseMarkedRows.length > 0) {
        triggerSavedToast(`${expenseMarkedRows.length} Expense Product(s) synced to Expense Stock`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save purchase.');
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModal) return;
    try {
      await erpStore.softDeletePurchase(
        deleteModal.id,
        deleteReason || 'Deleted via Purchase Entry (F8)',
        currentUser.name,
        currentUser.role,
        deletePassword.trim() || undefined
      );
      setSuccessMsg(`Purchase ${deleteModal.invoiceNumber} archived cleanly (F8 Delete).`);
      setDeleteModal(null);
      handleNewPurchase();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to delete purchase.');
    }
  };

  const handleCorrectFinalized = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockModal) return;
    try {
      const updated = erpStore.correctFinalizedPurchase(
        lockModal.id,
        adminPassword,
        correctionReason,
        correctionNotes,
        correctionPaid,
        currentUser.role
      );
      setSuccessMsg(`Purchase ${lockModal.invoiceNumber} updated cleanly under Admin audit.`);
      setLockModal(null);
      handleLoadPurchase(updated);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleOpenPrintInvoice = () => {
    setErrorMsg(null);
    if (loadedPurchaseId) {
      const existing = erpStore.purchases.find((p) => p.id === loadedPurchaseId);
      if (existing) {
        setPreviewPurchase(existing);
        return;
      }
    }
    const validRows = rows.filter((r) => r.description.trim() || r.itemCode.trim());
    if (validRows.length === 0) {
      const latestBranchPurchase = scopedPurchases[0] || erpStore.filterByBranch(erpStore.purchases)[0];
      if (latestBranchPurchase) {
        setPreviewPurchase(latestBranchPurchase);
        return;
      }
      setErrorMsg(t('No posted or active purchase bill found to re-print.'));
      return;
    }
    const payload = buildPurchasePayload(loadedStatus === 'posted' ? 'posted' : 'unposted');
    if (!payload) return;
    setPreviewPurchase({
      ...payload,
      id: 'preview-' + Date.now(),
      isFinalized: loadedStatus === 'posted',
      createdAt: new Date().toISOString(),
    });
  };

  const handleOpenPrintBarcodes = () => {
    const validRows = rows.filter((r) => r.description.trim());
    if (validRows.length === 0) {
      setErrorMsg('Add at least one item row before printing barcode labels.');
      return;
    }
    setBarcodeTargetIdx(0);
    setBarcodeCopies(Math.max(1, validRows[0]?.qty || 1));
    setSelectedBarcodeRowIds(validRows.map((r) => r.rowId));
    setBarcodePrintMode(validRows.length > 1 ? 'all' : 'single');
    setBarcodeModalOpen(true);
  };

  const printableBarcodeRows = rows.filter((r) => r.description.trim());

  const openAddItemDialog = () => {
    setErrorMsg(null);
    setShowAddItemModal(true);
  };

  const handleUnifiedProductCreated = (created: UnifiedCreatedProduct) => {
    const hasFilledRows = rows.some((r) => r.description.trim() || r.itemCode.trim());
    if (!hasFilledRows && !lockedPurchaseType && created.purchaseDept && created.purchaseDept !== purchaseType) {
      setPurchaseType(created.purchaseDept);
    }
    const newGridRow: GridRow = {
      rowId: 'row-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
      itemId: created.id,
      itemType: created.purchaseDept,
      itemCode: created.productCode || created.barcode,
      barcode: created.barcode,
      batchBarcode: created.barcode,
      description: (created.nameEn || '').toUpperCase(),
      localName: created.localName || '',
      brand: created.brand,
      model: created.model || created.nameEn,
      unit: created.unit || 'PCS',
      qty: 1,
      supplierCost: currRate > 0 ? Number((created.purchasePrice / currRate).toFixed(2)) : created.purchasePrice,
      discPct: 0,
      discount: 0,
      convertedQty: 1,
      sellingPrice: created.sellingPrice,
      barcodePrintPrice: created.barcodePrintPrice,
      imei1: created.imei1 || '',
      imei2: '',
      serialNumber: '',
      priceCode: created.priceCode,
      priceCodeEdited: false,
      color: showColorCol ? cleanDisplayColor(created.color) : '',
      warranty: created.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
      storage: created.storage || '',
      ram: created.ram || '',
      availableStock: 0,
      distributorName: pickNonCashDistributor(created.supplierName),
    };

    const activeRow = rows[activeRowIdx];
    const isActiveEmpty = Boolean(activeRow && !activeRow.description.trim() && !activeRow.itemCode.trim());
    const firstEmptyIdx = rows.findIndex((r) => !r.description.trim() && !r.itemCode.trim());
    const targetIdx = isActiveEmpty ? activeRowIdx : firstEmptyIdx !== -1 ? firstEmptyIdx : rows.length;

    if (isActiveEmpty || firstEmptyIdx !== -1) {
      setRows((prev) => prev.map((r, i) => (i === targetIdx ? newGridRow : r)));
    } else {
      setRows((prev) => [...prev, newGridRow]);
    }
    setActiveRowIdx(targetIdx);

    // Immediately focus the Purchase Quantity input so staff can enter purchased quantity right away
    window.setTimeout(() => {
      const qtyEl = cellRefs.current[`${targetIdx}-qty`];
      if (qtyEl) {
        qtyEl.focus();
        if (qtyEl instanceof HTMLInputElement) {
          qtyEl.select();
        }
      }
    }, 60);
  };

  const handleConfirmCostOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!costOverrideTarget) return;
    setErrorMsg(null);
    const val = Number(overrideNewCost);
    if (!Number.isFinite(val) || val < 0) {
      setErrorMsg('Enter a valid non-negative cost.');
      return;
    }
    try {
      const updated = await erpStore.overridePostedPurchaseCost(
        costOverrideTarget.purchaseId,
        costOverrideTarget.lineIndex,
        val,
        overrideReason,
        overridePassword,
        currentUser.name,
        currentUser.role
      );
      setCostOverrideTarget(null);
      setOverridePassword('');
      setOverrideReason('');
      handleLoadPurchase(updated);
      setSuccessMsg(`Super Admin cost override applied cleanly to "${costOverrideTarget.itemName}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to override cost.');
    }
  };

  // Step-by-step Back unwind for Purchase Entry modals/overlays so pressing Back closes modal first
  const handleInternalStepBack = (): boolean => {
    if (purchaseCancelModalOpen) {
      setPurchaseCancelModalOpen(false);
      setPendingCancelAction(null);
      return true;
    }
    if (rowQuickSticker) {
      setRowQuickSticker(null);
      return true;
    }
    if (barcodeModalOpen) {
      setBarcodeModalOpen(false);
      return true;
    }
    if (previewPurchase) {
      setPreviewPurchase(null);
      return true;
    }
    if (detailsModalTarget) {
      setDetailsModalTarget(null);
      return true;
    }
    if (showAddItemModal) {
      setShowAddItemModal(false);
      return true;
    }
    if (showItemsListModal) {
      setShowItemsListModal(false);
      return true;
    }
    if (showNewSupplier) {
      setShowNewSupplier(false);
      return true;
    }
    if (editAuthModal.open) {
      setEditAuthModal({ open: false, targetPurchase: null });
      return true;
    }
    if (costOverrideTarget) {
      setCostOverrideTarget(null);
      return true;
    }
    if (deleteModal) {
      setDeleteModal(null);
      return true;
    }
    if (lockModal) {
      setLockModal(null);
      return true;
    }
    if (gridColorModal) {
      setGridColorModal(null);
      return true;
    }
    if (isFullScreen) {
      setIsFullScreen(false);
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (!registerStepBack) return;
    registerStepBack(handleInternalStepBack);
    return () => registerStepBack(null);
  });

  return (
    <div
      dir={dir}
      className={
        isFullScreen
          ? 'purchase-workspace purchase-workspace--fullscreen fixed inset-0 z-40 p-1.5 text-[12px]'
          : 'purchase-workspace flex-1 min-h-0 p-1 rounded-xl text-[12px]'
      }
    >
      {/* 1. COMPACT TOP ACTION TOOLBAR (Unified ERP Key Colors & Strict Mode-Aware ON/OFF States) */}
      <div className="purchase-toolbar bg-[#FBF6F1]/85 dark:bg-slate-900/95 backdrop-blur-md border border-[#C6DBF5]/80 dark:border-slate-800 rounded-xl flex flex-wrap items-center justify-between shadow-sm">
        {(() => {
          const canF5New = !isReadOnly && !isEditingLoaded;
          const canF2Edit = !isReadOnly && !isEditingLoaded && Boolean(loadedPurchaseId);
          const canF3Undo = isEditingLoaded && !isReadOnly;
          const canSaveNow = isEditingLoaded && !isReadOnly;
          const canDeleteRecord = !isReadOnly && isAdmin && !isEditingLoaded && Boolean(loadedPurchaseId);
          const canAddProduct = isEditingLoaded && !isReadOnly;
          const canAddSupplier = isEditingLoaded && !isReadOnly;
          const canItemsList = isEditingLoaded && !isReadOnly;
          const canPrintBarcode = printableBarcodeRows.length > 0;
          const canReprint = Boolean(loadedPurchaseId || printableBarcodeRows.length > 0 || scopedPurchases.length > 0);
          return (
        <div className="flex flex-wrap items-center gap-1">
          {onBack && !hideInlineBack && (
            <button
              type="button"
              disabled={isEditingLoaded}
              title={isEditingLoaded ? t(ERP_ENTRY_LOCK_NOTICE) : t('Back')}
              onClick={() => {
                if (isEditingLoaded) return;
                if (hasDirtyPurchaseItems) {
                  requestPurchaseCancel('back');
                  return;
                }
                onBack();
              }}
              className={`h-6 px-2 rounded-full border font-semibold text-[11px] leading-none whitespace-nowrap shrink-0 flex items-center gap-1 transition ${
                isEditingLoaded ? ERP_BACK_LOCKED_LIGHT_CLASS : 'erp-back-btn'
              }`}
            >
              {isEditingLoaded ? (
                <Lock className="w-3 h-3" />
              ) : (
                <ArrowLeft className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} />
              )}
              <span>{t('Back')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canF5New}
            onClick={handleNewPurchase}
            title={canF5New ? t('Start New Purchase (F5)') : t('Entry already active — press F3 Cancel / Undo first')}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('f5New', canF5New)}`}
          >
            <FilePlus2 className="w-3 h-3 shrink-0" />
            <span>{t('F5 New')}</span>
          </button>

          {loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId && isEditingLoaded && !isReadOnly ? (
            <button
              type="button"
              disabled={!canSaveNow}
              onClick={() => handleSavePurchase(loadedStatus === 'posted' ? 'posted' : 'unposted')}
              className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('savePost', canSaveNow)}`}
            >
              <Save className="w-3 h-3 shrink-0" />
              <span>{t('Save')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canF2Edit}
              onClick={handleEditAction}
              title={canF2Edit ? t('Edit Selected Purchase (F2)') : t('Select a saved purchase in View-Only mode to Edit (F2)')}
              className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('f2Edit', canF2Edit)}`}
            >
              <Edit3 className="w-3 h-3 shrink-0" />
              <span>{t('F2 Edit')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canF3Undo}
            onClick={() => requestPurchaseCancel('reset')}
            title={canF3Undo ? t('Cancel / Undo Entry & Unlock Back (F3)') : t('Active only during F5 New or F2 Edit')}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('f3Undo', canF3Undo)}`}
          >
            <Ban className="w-3 h-3 shrink-0" />
            <span>{t('F3 Cancel / Undo')}</span>
          </button>

          {(() => {
            const loadedPurRecord = loadedPurchaseId
              ? erpStore.purchases.find((p) => p.id === loadedPurchaseId)
              : undefined;
            const isEditingThisPurchase = Boolean(loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId && isEditingLoaded);
            const showRecheckBadge = !isEditingThisPurchase && (Boolean(lockModal) || Boolean(loadedPurRecord?.needsRecheck));
            return (
              <div className="flex items-center gap-1 shrink-0">
                {isEditingThisPurchase ? (
                  <span
                    className="h-6 px-2 rounded-full border border-amber-400 bg-[#FEF3C7] dark:bg-amber-950/70 text-[#78350F] dark:text-amber-200 font-semibold text-[10.5px] leading-none flex items-center gap-1 whitespace-nowrap"
                    title={t('Editing purchase — click Save to finish and mark Recheck')}
                  >
                    <Edit3 className="w-3 h-3 shrink-0" /> {t('Editing')}: <span className="font-mono ltr-keep">{invoiceNumber}</span>
                  </span>
                ) : loadedPurchaseId && loadedStatus === 'posted' ? (
                  <span
                    className="h-6 px-2 rounded-full border border-[#15803D]/35 dark:border-emerald-500 bg-[#DCFCE7] dark:bg-emerald-950/70 text-[#14532D] dark:text-emerald-300 font-semibold text-[10.5px] leading-none flex items-center gap-1 whitespace-nowrap"
                    title={t('Posted Purchase Bill')}
                  >
                    <Lock className="w-3 h-3 shrink-0" /> {t('Posted')}
                  </span>
                ) : (
                  <span
                    className="h-6 px-2 rounded-full border border-amber-400/70 bg-[#FEF3C7] dark:bg-amber-950/60 text-[#78350F] dark:text-amber-300 font-medium text-[10.5px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0"
                    title={t('Draft / Unposted Purchase Bill')}
                  >
                    <Edit3 className="w-3 h-3 shrink-0" /> {t('Unposted')}
                  </span>
                )}
                {showRecheckBadge && (
                  <span
                    className="h-6 px-2 rounded-full border border-[#BA1A1A]/40 dark:border-rose-500 bg-[#FFDAD6] dark:bg-rose-950/70 text-[#93000A] dark:text-rose-200 font-semibold text-[10.5px] leading-none flex items-center gap-1 whitespace-nowrap"
                    title={t('This purchase entry was edited and needs rechecking')}
                  >
                    <ShieldAlert className="w-3 h-3 shrink-0" /> {t('Recheck')}
                  </span>
                )}
              </div>
            );
          })()}

          {!isReadOnly && !(loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId && isEditingLoaded) && (
            <>
              <button
                type="button"
                disabled={!canSaveNow}
                onClick={() => handleSavePurchase('posted')}
                className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('savePost', canSaveNow)}`}
              >
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{goodsReceiptOnly ? t('Post Goods Receipt') : t('Save & Post')}</span>
              </button>
              <button
                type="button"
                disabled={!canSaveNow}
                onClick={() => handleSavePurchase('unposted')}
                className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('saveDraft', canSaveNow)}`}
              >
                <Save className="w-3 h-3 shrink-0" />
                <span>{t('Save Unposted')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={!canDeleteRecord}
            onClick={handleDeleteAction}
            title={!isAdmin ? t('Admin Only: Delete restricted to Administrators') : canDeleteRecord ? t('Archive / Delete Purchase') : t('Select a saved purchase in View-Only mode to Delete')}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('delete', canDeleteRecord)}`}
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span>{t('Delete')} {!isAdmin ? `(${t('Admin')})` : ''}</span>
          </button>

          <div className="h-4 w-px bg-[#C6DBF5] dark:bg-slate-700 mx-0.5 hidden sm:block" />

          {!isReadOnly && (
            <button
              type="button"
              disabled={!canAddProduct}
              onClick={openAddItemDialog}
              className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('utility', canAddProduct)}`}
            >
              <Plus className="w-3 h-3 stroke-[2.5] shrink-0" />
              <span>{t('Add New Product')}</span>
            </button>
          )}

          {erpStore.settings.allowInlineNewSupplier !== false && !isReadOnly && (
            <button
              type="button"
              disabled={!canAddSupplier}
              onClick={() => setShowNewSupplier(!showNewSupplier)}
              className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('utility', canAddSupplier)}`}
            >
              <UserPlus className="w-3 h-3 shrink-0" />
              <span>{t('Add New Supplier')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!canItemsList}
            onClick={() => setShowItemsListModal(true)}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('utility', canItemsList)}`}
          >
            <ListChecks className="w-3 h-3 shrink-0" />
            <span>{t('Items List')}</span>
          </button>

          <button
            type="button"
            disabled={!canReprint}
            onClick={handleOpenPrintInvoice}
            title={t('Print / Re-Print Purchase Invoice (F8)')}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('f8Print', canReprint)}`}
          >
            <Printer className="w-3 h-3 shrink-0" />
            <span>{t('F8 Re-Print')}</span>
          </button>

          <button
            type="button"
            disabled={!canPrintBarcode}
            onClick={handleOpenPrintBarcodes}
            title={t('Print Barcode Labels (F7)')}
            className={`h-6 px-2.5 rounded-full border font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition ${getErpKeyBtnClass('f7Barcode', canPrintBarcode)}`}
          >
            <BarcodeIcon className="w-3 h-3 shrink-0" />
            <span>{t('F7 Print Barcode')}</span>
          </button>
        </div>
          );
        })()}

        {/* Purchase Creation Timestamp + Full-Screen Toggle */}
        <div className="flex items-center gap-1 ms-auto shrink-0">
          {(() => {
            const loadedPurRecord = loadedPurchaseId
              ? erpStore.purchases.find((p) => p.id === loadedPurchaseId)
              : null;
            if (loadedPurRecord) {
              return (
                <span
                  className="h-6 px-2 rounded-full bg-[#4A2030] dark:bg-slate-950 border border-[#633043] dark:border-cyan-500/40 text-[#FFF8F9] font-mono text-[10px] leading-none font-semibold flex items-center gap-1 whitespace-nowrap tabular-nums ltr-keep shadow-2xs"
                  title={t('Purchase Entry Timestamp')}
                >
                  <Clock className="w-3 h-3 text-[#FFB1C5] dark:text-cyan-400 shrink-0" />
                  <span className="text-[#FFD9E1] dark:text-slate-300 font-medium hidden 2xl:inline">{t('Purchase Time')}:</span>
                  <span>
                    {formatInvoiceTimestamp(
                      loadedPurRecord.createdAt,
                      loadedPurRecord.purchaseDate,
                      loadedPurRecord.purchaseTime
                    )}
                  </span>
                </span>
              );
            }
            return (
              <span
                className="h-6 px-2 rounded-full bg-[#DCFCE7] dark:bg-emerald-950/60 border border-[#15803D]/35 dark:border-emerald-700/70 text-[#14532D] dark:text-emerald-300 font-mono text-[10px] leading-none font-semibold flex items-center gap-1 whitespace-nowrap ltr-keep"
                title={t('Exact timestamp will be recorded upon saving')}
              >
                <Clock className="w-3 h-3 text-[#15803D] dark:text-emerald-400 shrink-0" />
                <span>{t('New Purchase (Live)')}</span>
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => setIsFullScreen((fs) => !fs)}
            title={isFullScreen ? t('Exit Full Screen (Esc)') : t('Open Full Screen Workspace')}
            className="h-6 px-2 rounded-lg bg-white dark:bg-slate-800 hover:bg-[#EEF4FC] dark:hover:bg-slate-700 border border-[#C6DBF5] dark:border-slate-700 text-[#1A2638] dark:text-slate-200 font-semibold text-[11px] leading-none flex items-center gap-1 whitespace-nowrap shrink-0 transition"
          >
            {isFullScreen ? <Minimize2 className="w-3 h-3 text-[#2563EB] dark:text-slate-300 shrink-0" /> : <Maximize2 className="w-3 h-3 text-[#2563EB] dark:text-slate-300 shrink-0" />}
            <span>{isFullScreen ? t('Exit Full') : t('Full Screen')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 flex justify-between items-center text-[11.5px] font-semibold">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {successMsg && (
        <div className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 flex flex-wrap justify-between items-center gap-2 text-[11.5px] font-semibold">
          <span>{successMsg}</span>
          <div className="flex items-center gap-2">
            {printableBarcodeRows.length > 0 && (
              <button
                type="button"
                onClick={handleOpenPrintBarcodes}
                className="px-2.5 py-0.5 rounded-md bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1"
              >
                <BarcodeIcon className="w-3.5 h-3.5" /> {t('Print Barcodes Now')}
              </button>
            )}
            <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      )}

      {/* Quick Inline Add New Supplier Drawer */}
      {showNewSupplier && (
        <form
          onSubmit={handleCreateSupplierInline}
          className="shrink-0 p-2 rounded-xl bg-[#FBF6F1]/90 dark:bg-slate-900 backdrop-blur-md border border-[#2563EB]/45 dark:border-cyan-500/40 grid grid-cols-1 sm:grid-cols-5 gap-2 shadow-sm"
        >
          <div>
            <label className="text-[11px] text-[#334966] dark:text-slate-400 block mb-0.5 font-semibold">{t('Supplier Name')} *</label>
            <input
              type="text"
              value={newSupName}
              onChange={(e) => setNewSupName(e.target.value)}
              placeholder={t('e.g. MAGIC PHONE TRADING')}
              className="w-full h-[26px] bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md px-2 py-0.5 text-base md:text-[12px] text-[#1A2638] dark:text-white outline-none"
              required
            />
          </div>
          <div>
            <label className="text-[11px] text-[#334966] dark:text-slate-400 block mb-0.5 font-semibold">{t('Phone')} *</label>
            <PhoneNumberInput
              value={newSupPhone}
              onChange={setNewSupPhone}
              required
              ariaLabel={t('Phone')}
              className="rounded-md"
            />
          </div>
          <div>
            <label className="text-[11px] text-[#334966] dark:text-slate-400 block mb-0.5 font-semibold">{t('Address')}</label>
            <input
              type="text"
              value={newSupAddress}
              onChange={(e) => setNewSupAddress(e.target.value)}
              placeholder={t('City / Market')}
              className="w-full h-[26px] bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md px-2 py-0.5 text-base md:text-[12px] text-[#1A2638] dark:text-white outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-[#334966] dark:text-slate-400 block mb-0.5 font-semibold">{`${t('Opening Payable')} (${activeCurrency})`}</label>
            <NumericInput
              mode="decimal"
              min={0}
              defaultOnBlur={0}
              value={Number(newSupOpeningPayable) || 0}
              onChangeValue={(v) => setNewSupOpeningPayable(String(v))}
              className="w-full h-[26px] bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md px-2 py-0.5 text-base md:text-[12px] text-[#1A2638] dark:text-white font-mono outline-none"
            />
          </div>
          <div className="flex items-end gap-1.5">
            <button type="submit" className="flex-1 h-[26px] bg-[#2563EB] hover:bg-[#8E294E] dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white rounded-md font-semibold text-[11px] transition">
              {t('Save & Select')}
            </button>
            <button type="button" onClick={() => setShowNewSupplier(false)} className="h-[26px] px-2.5 bg-white dark:bg-slate-800 border border-[#C6DBF5] dark:border-slate-700 rounded-md text-[#334966] dark:text-slate-300 font-semibold text-[11px]">
              {t('Close')}
            </button>
          </div>
        </form>
      )}

      {/* MAIN DESKTOP ERP SPLIT WORKSPACE: LEFT HISTORY SIDEBAR (224px Stitch width) + RIGHT DOCUMENT GRID */}
      <div className="flex flex-col lg:flex-row gap-1.5 items-stretch flex-1 min-h-0 overflow-hidden">
        {/* 2. LEFT SIDEBAR: PURCHASE HISTORY LIST (Stitch 224px Compact Blush Liquid Glass) */}
        <aside className="w-full lg:w-[224px] xl:w-[232px] shrink-0 bg-[#FBF6F1]/85 dark:bg-slate-900 backdrop-blur-md border border-[#C6DBF5]/80 dark:border-slate-800 rounded-xl flex flex-col shadow-sm overflow-hidden max-h-24 lg:max-h-none lg:h-full min-h-0">
          <div className="shrink-0 px-2 py-1.5 border-b border-[#C6DBF5]/70 dark:border-slate-800 bg-[#FDE9EC]/85 dark:bg-slate-950/60 space-y-1">
            <div className="flex items-center justify-between font-semibold text-[#1A2638] dark:text-white text-[12px] leading-tight">
              <span>{t('Purchase History')} (<span className="ltr-keep">{scopedPurchases.length}</span>)</span>
            </div>
            <div className="relative">
              <Search className={`w-3 h-3 text-[#887176] dark:text-slate-400 absolute top-1.5 pointer-events-none ${isRtl ? 'right-2' : 'left-2'}`} />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder={t('Doc. No / Date / Supplier...')}
                className={`purchase-top-input w-full bg-white dark:bg-slate-900 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] focus:ring-1 focus:ring-[#2563EB]/40 rounded-md text-base md:text-[11.5px] text-[#1A2638] dark:text-white outline-none ${isRtl ? 'pr-6.5 pl-2' : 'pl-6.5 pr-2'}`}
              />
            </div>
          </div>

          <div
            ref={purchaseHistoryScrollRef}
            onScroll={handlePurchaseHistoryScroll}
            onKeyDown={handlePurchaseHistoryKeyDown}
            className="purchase-history-scroll flex-1 min-h-0 overflow-y-auto p-1 space-y-1"
          >
            {scopedPurchases.length === 0 ? (
              <div className="p-4 text-center text-[#887176] dark:text-slate-500 text-[11.5px]">
                {t('No purchase records yet.')}
              </div>
            ) : (
              scopedPurchases.map((p) => {
                const isSelected = (selectedPurchaseHistoryKey ?? loadedPurchaseId) === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-erp-nav-row="true"
                    data-erp-row-key={p.id}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => {
                      capturePurchaseHistoryPosition(p.id);
                      if (hasDirtyPurchaseItems) {
                        requestPurchaseCancel({ type: 'load_purchase', purchase: p });
                        return;
                      }
                      handleLoadPurchase(p);
                    }}
                    className={`w-full outline-none rounded-md border ${isRtl ? 'text-right' : 'text-left'} px-2 py-1.5 transition ${
                      isSelected
                        ? 'bg-[#FFD9E1]/85 dark:bg-cyan-950/40 border-[#2563EB] dark:border-cyan-500/60 shadow-2xs'
                        : 'bg-white/95 dark:bg-slate-900/60 border-[#C6DBF5]/75 dark:border-slate-800 hover:bg-[#EEF4FC]/85 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono font-semibold text-[11.5px] leading-4 text-[#2563EB] dark:text-cyan-300 truncate ltr-keep">{p.invoiceNumber}</span>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {(() => {
                          const expCount = (p.items || []).filter((it) => it.isExpenseProduct).length;
                          if (expCount === 0) return null;
                          return (
                            <span className="text-[9px] leading-none font-bold uppercase px-1 py-0.5 rounded-[4px] bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700">
                              {expCount > 1 ? `${t('EXP')}×${expCount}` : t('EXP')}
                            </span>
                          );
                        })()}
                        {p.needsRecheck && (
                          <span className="text-[9.5px] leading-none font-semibold uppercase px-1 py-0.5 rounded-[4px] bg-[#FFDAD6] dark:bg-rose-950 text-[#93000A] dark:text-rose-200 border border-[#BA1A1A]/35 dark:border-rose-700">
                            {t('Recheck')}
                          </span>
                        )}
                        <span
                          className={`text-[9.5px] leading-none font-semibold uppercase px-1 py-0.5 rounded-[4px] ${
                            p.status === 'posted'
                              ? 'bg-[#DCFCE7] dark:bg-emerald-950 text-[#14532D] dark:text-emerald-300'
                              : 'bg-[#FEF3C7] dark:bg-amber-950 text-[#78350F] dark:text-amber-300'
                          }`}
                        >
                          {t(p.status)}
                        </span>
                      </div>
                    </div>
                    {(() => {
                      const dists = Array.from(
                        new Set(
                          (p.items || [])
                            .map((it) => (it.distributorName || '').trim())
                            .filter(Boolean)
                        )
                      );
                      if (dists.length === 0) return null;
                      return (
                        <div className="mt-0.5 text-[10px] leading-tight font-semibold text-[#1D4ED8] dark:text-[#F4B6D0] truncate">
                          {t('Dist')}: {dists.join(', ')}
                        </div>
                      );
                    })()}
                    <div className="text-[11.5px] leading-4 font-medium text-[#1A2638] dark:text-slate-200 truncate mt-0.5">
                      {p.partyName}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10.5px] leading-tight font-mono text-[#334966] dark:text-slate-400 mt-0.5 tabular-nums ltr-keep">
                      <span className="truncate" title={formatPurchaseHistoryStamp(p)}>
                        {formatPurchaseHistoryStamp(p)}
                      </span>
                      <span className="font-semibold text-[#1A2638] dark:text-slate-200 shrink-0">{activeCurrency} {p.totalAmount.toFixed(2)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT WORKSPACE: COMPACT HEADER + TALL SPREADSHEET GRID + PINNED BOTTOM FOOTER */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-1.5 overflow-hidden">
          {/* 3. ULTRA-COMPACT TOP HEADER FIELDS SECTION (Light Pink Liquid Glass) */}
          <div className="purchase-top-card bg-[#FBF6F1]/85 dark:bg-slate-900 backdrop-blur-md border border-[#C6DBF5]/80 dark:border-slate-800 rounded-xl flex flex-col shadow-sm">
            {/* Row 1: Supplier Autocomplete, Branch Selector & Payment Mode */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-1.5 items-end">
              {/* Supplier Name (Autocomplete Only) */}
              <div className="lg:col-span-5">
                <div className="flex items-center justify-between gap-1">
                  <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 truncate">
                    {t('Supplier Name *')}
                  </label>
                  <span className="text-[10.5px] font-mono truncate text-[#334966] dark:text-slate-400">
                    {t('Outstanding')}:{' '}
                    <strong className={`tabular-nums ltr-keep ${supplierOutstanding > 0 ? 'text-[#BA1A1A] dark:text-rose-400' : 'text-[#15803D] dark:text-emerald-400'}`}>
                      {activeCurrency} {supplierOutstanding.toFixed(2)}
                    </strong>
                  </span>
                </div>
                <div className="relative">
                  <Search className={`w-3.5 h-3.5 text-[#887176] dark:text-slate-400 absolute top-1/2 -translate-y-1/2 pointer-events-none ${isRtl ? 'right-2' : 'left-2'}`} />
                  <input
                    type="text"
                    disabled={!isEditingLoaded || isReadOnly}
                    value={supplierQuery}
                    onFocus={() => setSupplierSuggestOpen(true)}
                    onBlur={() => setTimeout(() => setSupplierSuggestOpen(false), 180)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSupplierQuery(val);
                      setSupplierSuggestOpen(true);
                      const exact = suppliers.find((s) => s.name.trim().toLowerCase() === val.trim().toLowerCase());
                      if (exact) {
                        setPartyId(exact.id);
                      } else if (val.trim().toLowerCase().startsWith('cash supplier')) {
                        setPartyId('CASH_SUPPLIER');
                      }
                    }}
                    placeholder={t('Type supplier name or mobile...')}
                    style={{ paddingLeft: isRtl ? '8px' : '26px', paddingRight: isRtl ? '26px' : '8px' }}
                    className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-md text-[12px] text-[#1A2638] dark:text-white font-semibold outline-none disabled:opacity-60"
                  />
                  {supplierSuggestOpen && isEditingLoaded && !isReadOnly && supplierSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white dark:bg-slate-900 border border-[#C6DBF5] dark:border-slate-700 rounded-xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-[#EEF4FC] dark:divide-slate-800">
                      {supplierSuggestions.map((sup) => {
                        const supBal = sup.id === 'CASH_SUPPLIER' ? 0 : erpStore.getBranchPartyBalance(sup.id, selectedBranchId);
                        const payable = supBal < 0 ? Math.abs(supBal) : 0;
                        const isSel = partyId === sup.id;
                        return (
                          <button
                            key={sup.id}
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              setPartyId(sup.id);
                              setSupplierQuery(sup.name);
                              setSupplierSuggestOpen(false);
                            }}
                            className={`w-full ${isRtl ? 'text-right' : 'text-left'} px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[#FBF6F1] dark:hover:bg-cyan-950/50 transition ${
                              isSel ? 'bg-[#FFD9E1]/60 dark:bg-cyan-950/40' : ''
                            }`}
                          >
                            <div>
                              <div className="font-semibold text-[12px] text-[#1A2638] dark:text-white">{sup.name}</div>
                              {sup.phone && <div className="text-[10.5px] font-mono text-[#334966] dark:text-slate-400 ltr-keep">{sup.phone}</div>}
                            </div>
                            {sup.id !== 'CASH_SUPPLIER' && (
                              <span className={`text-[10.5px] font-mono font-semibold tabular-nums ltr-keep ${payable > 0 ? 'text-[#BA1A1A] dark:text-rose-400' : 'text-[#15803D] dark:text-emerald-400'}`}>
                                {t('Payable')}: {activeCurrency} {payable.toFixed(2)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Branch Selector */}
              <div className="lg:col-span-3">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">
                  {t('Branch')}
                </label>
                <select
                  disabled={!canSwitchBranch || !isEditingLoaded || isReadOnly}
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-semibold text-[#1A2638] dark:text-white outline-none disabled:opacity-60"
                >
                  {erpStore.getAuthorizedBranches(currentUser).filter((b) => b.isActive).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.branchCode})
                    </option>
                  ))}
                </select>
              </div>

              {/* Payment Mode & Goods Receipt */}
              <div className="lg:col-span-4 flex flex-col justify-end gap-0.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 mb-0">{t('Payment Mode')}</span>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 font-semibold text-[#1A2638] dark:text-white cursor-pointer text-[11px]">
                      <input
                        type="radio"
                        name="purchasePaymentMode"
                        checked={paymentMode === 'cash'}
                        disabled={!isEditingLoaded || isReadOnly}
                        onChange={() => setPaymentMode('cash')}
                        className="accent-[#2563EB] dark:accent-cyan-500"
                      />
                      <span>{t('CASH')}</span>
                    </label>
                    <label className="inline-flex items-center gap-1 font-semibold text-[#1A2638] dark:text-white cursor-pointer text-[11px]">
                      <input
                        type="radio"
                        name="purchasePaymentMode"
                        checked={paymentMode === 'credit'}
                        disabled={!isEditingLoaded || isReadOnly}
                        onChange={() => setPaymentMode('credit')}
                        className="accent-[#2563EB] dark:accent-cyan-500"
                      />
                      <span>{t('CREDIT')}</span>
                    </label>
                    {paymentMode === 'cash' && (
                      <select
                        disabled={!isEditingLoaded || isReadOnly}
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="purchase-top-input bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 rounded-md text-base md:text-[11px] font-semibold text-[#1A2638] dark:text-slate-200"
                      >
                        <option value="cash">{t('Cash')}</option>
                        <option value="bank_transfer">{t('Bank Transfer')}</option>
                        <option value="card">{t('Card')}</option>
                      </select>
                    )}
                  </div>
                </div>
                <label className="h-[26px] px-2 rounded-md border border-[#C6DBF5]/80 dark:border-slate-700 bg-white/80 dark:bg-slate-950/60 flex items-center gap-1.5 text-[11px] font-medium text-[#854E5D] dark:text-amber-300 cursor-pointer leading-tight">
                  <input
                    type="checkbox"
                    checked={goodsReceiptOnly}
                    disabled={!isEditingLoaded || isReadOnly}
                    onChange={(e) => setGoodsReceiptOnly(e.target.checked)}
                    className="accent-[#2563EB] dark:accent-amber-600 rounded shrink-0"
                  />
                  <span className="truncate">{t('Post as Goods Receipts (Stock only No Accounts Entry)')}</span>
                </label>
              </div>
            </div>

            {/* Row 2: Document Details & Categories */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 gap-1.5 pt-1 border-t border-[#C8D8EE] dark:border-slate-800">
              <div className="lg:col-span-2">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('Doc. No.')}</label>
                <input
                  type="text"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono font-semibold text-[#2563EB] dark:text-cyan-300 outline-none ltr-keep"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('Date')}</label>
                <input
                  type="date"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono text-[#1A2638] dark:text-white outline-none ltr-keep"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('Supp Inv. No.')}</label>
                <input
                  type="text"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={supplierBillNumber}
                  onChange={(e) => setSupplierBillNumber(e.target.value)}
                  placeholder={t('Supplier Ref #')}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#2563EB]/60 dark:border-cyan-500/40 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono text-[#1A2638] dark:text-white outline-none"
                />
              </div>
              <div className="lg:col-span-1">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('PO No')}</label>
                <input
                  type="text"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  placeholder="PO-001"
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono text-[#1A2638] dark:text-white outline-none"
                />
              </div>
              <div className="lg:col-span-3">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('Account Category')}</label>
                <select
                  disabled={!isEditingLoaded || isReadOnly || Boolean(lockedPurchaseType)}
                  value={purchaseType}
                  onChange={(e) => handleAccountCategoryChange(e.target.value as TransactionType)}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-semibold text-[#1A2638] dark:text-white outline-none"
                >
                  {(!lockedPurchaseType || lockedPurchaseType === 'mobile') && (
                    <option value="mobile">{t('Mobile Phones')}</option>
                  )}
                  {(!lockedPurchaseType || lockedPurchaseType === 'watch') && (
                    <option value="watch">{t('Watches')}</option>
                  )}
                  {(!lockedPurchaseType || lockedPurchaseType === 'service') && (
                    <option value="service">{t('Service Spare Parts')}</option>
                  )}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 block truncate">{t('Sub Category')}</label>
                <select
                  disabled={!isEditingLoaded || isReadOnly}
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="purchase-top-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] text-[#1A2638] dark:text-white outline-none"
                >
                  {(ACCOUNT_CATEGORY_MAP[purchaseType]?.subCategories || ['General']).map((sc) => (
                    <option key={sc} value={sc}>{t(sc)}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 3: Compact Inline Strip for Salesman, Notes & Attach Bill */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center pt-1 border-t border-[#C8D8EE] dark:border-slate-800">
              <div className="sm:col-span-3 flex items-center gap-1.5">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 shrink-0 mb-0">{t('Salesman')}</label>
                <input
                  type="text"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={salesman}
                  onChange={(e) => setSalesman(e.target.value)}
                  className="purchase-top-input flex-1 min-w-0 bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] text-[#1A2638] dark:text-white outline-none"
                />
              </div>
              <div className="sm:col-span-7 flex items-center gap-1.5">
                <label className="purchase-top-label font-semibold text-[#334966] dark:text-slate-400 shrink-0 mb-0">{t('Notes')}</label>
                <input
                  type="text"
                  disabled={!isEditingLoaded || isReadOnly}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('Invoice / batch remarks...')}
                  className="purchase-top-input flex-1 min-w-0 bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] text-[#1A2638] dark:text-white outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="purchase-top-input w-full flex items-center justify-center gap-1 rounded-md bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 hover:bg-[#EEF4FC] hover:border-[#2563EB] dark:hover:border-cyan-500 cursor-pointer text-[#1A2638] dark:text-slate-300 text-[11px] font-semibold truncate transition">
                  <Upload className="w-3 h-3 text-[#2563EB] dark:text-cyan-400 shrink-0" />
                  <span className="truncate">{attachmentName || t('Attach Bill')}</span>
                  <input type="file" accept=".pdf,.csv,.xlsx,.xls,.txt,.doc,.docx" disabled={!isEditingLoaded || isReadOnly} onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
            </div>
          </div>

          {/* 4. MAIN ITEM ENTRY TABLE (Light Pink Liquid Glass Translucent Sheet) */}
          <div className="purchase-grid-card bg-white/85 dark:bg-slate-900 backdrop-blur-md border border-[#C6DBF5]/80 dark:border-slate-800 rounded-xl shadow-sm">
            <div className="shrink-0 px-2.5 py-1 border-b border-[#C6DBF5]/75 dark:border-slate-800 bg-[#FBF6F1]/90 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-1.5">
              <div className="font-semibold text-[#1A2638] dark:text-white flex items-center gap-2 text-[12px] leading-tight">
                <span>{t('Purchase Line Items Grid')}</span>
                {loadedPurchaseId && !(editingExistingPurchaseId === loadedPurchaseId && isEditingLoaded) && erpStore.purchases.find((p) => p.id === loadedPurchaseId)?.needsRecheck ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#BA1A1A]/40 dark:border-rose-500 bg-[#FFDAD6] dark:bg-rose-950/70 text-[#93000A] dark:text-rose-200 font-semibold text-[10px]">
                    <ShieldAlert className="w-3 h-3" /> {t('Recheck')}
                  </span>
                ) : (
                  <span className="text-[11px] font-normal text-[#334966] dark:text-slate-400 hidden sm:inline">
                    {t('Press Enter or Tab across cells to add rows rapidly')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {isEditingLoaded && !isReadOnly && (
                  <>
                    {loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId && (
                      <>
                        <span className="px-2 py-0.5 rounded-full border border-amber-400 bg-[#FEF3C7] dark:bg-amber-950/70 text-[#78350F] dark:text-amber-200 font-semibold text-[10px]">
                          {t('Editing')}: <span className="font-mono ltr-keep">{invoiceNumber}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSavePurchase(loadedStatus === 'posted' ? 'posted' : 'unposted')}
                          className="h-6 px-2.5 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-[11px] leading-none flex items-center gap-1 shadow-sm transition"
                        >
                          <Save className="w-3 h-3" /> {t('Save')}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = rows.length;
                        setRows([...rows, createBlankRow()]);
                        setActiveRowIdx(nextIdx);
                        setTimeout(() => cellRefs.current[`${nextIdx}-itemCode`]?.focus(), 20);
                      }}
                      className="h-6 px-2.5 rounded-full bg-white hover:bg-[#FFD9E1] border border-[#C6DBF5] text-[#2563EB] dark:bg-black dark:hover:bg-neutral-800 dark:text-white dark:border-neutral-600 font-semibold text-[11px] leading-none flex items-center gap-1 shadow-2xs transition"
                    >
                      <Plus className="w-3 h-3 stroke-[2.5]" /> {t('Add Item')} ({rows.length})
                    </button>
                  </>
                )}
              </div>
            </div>

            <div
              className={`purchase-grid-scroll ${activeSuggestCell ? 'pb-72' : ''}`}
            >
              <table className="w-full border-collapse text-[11px] leading-tight">
                <thead className="sticky top-0 z-10 bg-[#EEF4FC] dark:bg-slate-950 text-[#5F002B] dark:text-slate-300 uppercase font-semibold text-[9.5px] leading-tight tracking-[0.01em] border-b border-[#C6DBF5] dark:border-slate-800">
                  <tr>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-0.5 py-1 text-center w-[50px] whitespace-nowrap">{t('Del')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-0.5 py-1 text-center w-[26px] whitespace-nowrap">#</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[92px] whitespace-nowrap">{t('Item Code')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[66px] whitespace-nowrap">{t('BarCode')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[240px] whitespace-nowrap">{t('Description')}</th>
                    {showColorCol && (
                      <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[66px] w-[70px] text-center whitespace-nowrap">{t('Color')}</th>
                    )}
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[74px] w-[80px] text-center whitespace-nowrap">{t('Warranty')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[52px] w-[56px] text-center whitespace-nowrap">{t('Unit')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[40px] w-[44px] text-right whitespace-nowrap">{t('Qty')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[56px] w-[62px] text-right whitespace-nowrap">{t('Supplier Cost')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[40px] w-[44px] text-right whitespace-nowrap">{t('Disc %')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[44px] w-[48px] text-right whitespace-nowrap">{t('Disc')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[54px] w-[58px] text-right whitespace-nowrap">{t('Total')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[50px] w-[54px] text-right whitespace-nowrap">{t('Conv. Qty')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[52px] w-[56px] text-right whitespace-nowrap">{t('Unit Cost')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[56px] w-[60px] text-right whitespace-nowrap">{t('Selling Price')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[58px] w-[64px] text-right whitespace-nowrap">{t('MRP')}</th>
                    <th className="border-r border-[#C6DBF5]/80 dark:border-slate-800 px-1 py-1 min-w-[60px] w-[66px] text-right whitespace-nowrap">{t('New Cost')}</th>
                    <th className="px-1 py-1 min-w-[48px] w-[52px] text-center whitespace-nowrap">{t('Exp')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C8D8EE] dark:divide-slate-800">
                  {rows.map((row, idx) => {
                    const landed = computeRowLanded(row);
                    const rowPriceCode = (() => {
                      if (loadedPurchaseId && !isEditingLoaded) {
                        const live = erpStore.resolveLivePriceCodeForLineItem(
                          {
                            itemId: row.rowId,
                            itemType: purchaseType,
                            barcode: row.barcode,
                            batchBarcode: row.batchBarcode,
                            productCode: row.itemCode,
                            nameEn: row.description || row.model,
                            newCost: landed.newCostQr,
                            priceCode: row.priceCode,
                          },
                          selectedBranchId
                        );
                        if (live.priceCode) return live.priceCode;
                      }
                      if (row.priceCodeEdited && row.priceCode.trim()) {
                        return row.priceCode.trim().toUpperCase();
                      }
                      return landed.newCostQr > 0
                        ? normalizeDisplayedPriceCode(
                            row.priceCode,
                            landed.newCostQr,
                            priceMap,
                            erpStore.settings.previousPriceCodeMappings
                          )
                        : '—';
                    })();
                    const disabled = !isEditingLoaded || isReadOnly;
                    return (
                      <tr
                        key={row.rowId}
                        onClick={() => setActiveRowIdx(idx)}
                        onDoubleClick={() => openRowProductDetails(row, true)}
                        title={t('Double-click row for Read-Only Stock & Purchase Details')}
                        className={`transition ${
                          row.isExpenseProduct
                            ? 'bg-amber-50/75 dark:bg-amber-950/25'
                            : activeRowIdx === idx
                            ? 'bg-[#FFD9E1]/35 dark:bg-cyan-950/20'
                            : 'hover:bg-[#FBF6F1]/80 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        {/* 1. Del / Details / Barcode */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 text-center">
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRowQuickSticker({
                                  item: buildUnifiedStickerItem(
                                    {
                                      id: row.itemId,
                                      branchId: selectedBranchId,
                                      nameEn: row.description || row.model || row.itemCode || 'Product',
                                      localName: row.localName,
                                      ram: row.ram,
                                      storage: row.storage,
                                      priceCode: rowPriceCode !== '—' ? rowPriceCode : row.priceCode,
                                      purchasePrice: landed.newCostQr,
                                      sellingPrice: row.sellingPrice,
                                      barcodePrintPrice: row.barcodePrintPrice,
                                      preferProvidedPrice: true,
                                      barcode: row.batchBarcode || row.barcode || row.itemCode || '000001',
                                      imei1: row.imei1,
                                      itemCode: row.itemCode,
                                      color: row.color,
                                      warrantyPeriod: row.warranty,
                                    },
                                    priceMap
                                  ),
                                  copies: Math.max(1, Number(row.qty) || 1),
                                });
                              }}
                              className="p-0.5 text-amber-600 hover:text-amber-500"
                              title={t('Print Barcode Sticker (Matches Row Qty)')}
                            >
                              <BarcodeIcon className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openRowProductDetails(row);
                              }}
                              className="p-0.5 text-indigo-500 hover:text-indigo-700 dark:hover:text-indigo-300"
                              title={t('View Product Stock Details')}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => handleRemoveRow(idx)}
                              className="p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-30"
                              title={t('Delete Row')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>

                        {/* 2. Sr No */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 px-1 py-1 text-center font-mono font-semibold text-[11px] text-slate-500 ltr-keep">
                          {idx + 1}
                        </td>

                        {/* 3. Item Code (Live Autocomplete with Image Thumbnail) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 relative">
                          <input
                            ref={(el) => { cellRefs.current[`${idx}-itemCode`] = el; }}
                            type="text"
                            disabled={disabled}
                            value={row.itemCode}
                            onFocus={() => setActiveSuggestCell({ rowIdx: idx, field: 'itemCode' })}
                            onChange={(e) => {
                              updateRowField(idx, { itemCode: e.target.value });
                              setActiveSuggestCell({ rowIdx: idx, field: 'itemCode' });
                            }}
                            onBlur={() => {
                              setTimeout(() => setActiveSuggestCell((c) => (c?.rowIdx === idx && c.field === 'itemCode' ? null : c)), 180);
                              handleRowAutoLookup(idx);
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'itemCode')}
                            placeholder={t('SKU / Code')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-base md:text-[11.5px] font-mono text-slate-900 dark:text-white outline-none ltr-keep"
                          />
                          {!disabled && activeSuggestCell?.rowIdx === idx && activeSuggestCell.field === 'itemCode' && row.itemCode.trim().length > 0 && (() => {
                            const matches = erpStore.searchProductsFast(row.itemCode, selectedBranchId, 'all', { includeZeroStock: true, limit: 15 });
                            if (matches.length === 0) return null;
                            return (
                              <div className={`absolute ${isRtl ? 'right-0' : 'left-0'} top-full mt-0.5 w-[min(560px,85vw)] z-50 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800`}>
                                {matches.map((m) => {
                                  const mCost = Number(m.purchasePrice || 0);
                                  const mPriceCode =
                                    m.priceCode ||
                                    (mCost > 0 ? normalizeDisplayedPriceCode('', mCost, priceMap) : '');
                                  const isNoStockMatch = Boolean(m.isNoStockService) || m.availableStock >= 999999;
                                  return (
                                  <div
                                    key={m.id}
                                    role="button"
                                    tabIndex={0}
                                    data-erp-nav-row="true"
                                    onMouseDown={(ev) => ev.preventDefault()}
                                    onClick={() => {
                                      if (suggestClickTimerRef.current) window.clearTimeout(suggestClickTimerRef.current);
                                      suggestClickTimerRef.current = window.setTimeout(() => {
                                        updateRowField(idx, {
                                          itemId: m.id,
                                          itemType: m.itemType === 'watch' ? 'watch' : m.itemType === 'mobile' ? 'mobile' : 'accessory',
                                          itemCode: m.productCode || m.barcode,
                                          barcode: m.barcode,
                                          batchBarcode: m.barcode,
                                          description: m.nameEn,
                                          localName: resolveTranslatedName(m.nameEn, effectiveLocalLang, m.translations, m.localName),
                                          brand: m.brand,
                                          model: m.model,
                                          unit: m.unit || 'PCS',
                                          supplierCost: currRate > 0 ? Number((m.purchasePrice / currRate).toFixed(2)) : m.purchasePrice,
                                          sellingPrice: m.sellingPrice || 0,
                                          barcodePrintPrice: m.barcodePrintPrice ?? m.mrp,
                                          priceCode: m.priceCode,
                                          priceCodeEdited: false,
                                          color: m.itemType === 'mobile' && mobileColorEnabled ? cleanDisplayColor((m.raw as any)?.color) : '',
                                          warranty: m.warrantyPeriod || (m.raw as any)?.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
                                          storage: (m.raw as any)?.storage || m.storage || '',
                                          ram: (m.raw as any)?.ram || m.ram || '',
                                          availableStock: isNoStockMatch ? undefined : m.availableStock,
                                          isNoStockService: isNoStockMatch,
                                          distributorName:
                                            row.distributorName ||
                                            pickNonCashDistributor((m.raw as any)?.distributorName, (m.raw as any)?.supplierName) ||
                                            undefined,
                                        });
                                        setActiveSuggestCell(null);
                                      }, 180);
                                    }}
                                    onDoubleClick={(ev) => {
                                      ev.preventDefault();
                                      ev.stopPropagation();
                                      if (suggestClickTimerRef.current) {
                                        window.clearTimeout(suggestClickTimerRef.current);
                                        suggestClickTimerRef.current = null;
                                      }
                                      openProductDetails(m.id, m.itemType, m.isNoStockService, true);
                                    }}
                                    className={`w-full ${isRtl ? 'text-right' : 'text-left'} px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-cyan-50/80 dark:hover:bg-cyan-950/40 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none cursor-pointer text-[11px]`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="font-medium text-slate-900 dark:text-white whitespace-normal break-words leading-snug">
                                        {formatProductDisplayName(
                                          m.nameEn,
                                          m.ram || (m.raw as any)?.ram,
                                          m.storage || (m.raw as any)?.storage,
                                          (m.raw as any)?.storageRam,
                                          m.model
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-500 flex flex-wrap items-center gap-1">
                                        <span className="ltr-keep">{m.productCode || m.barcode}</span>
                                        <span>·</span>
                                        {isNoStockMatch ? (
                                          <span className="text-purple-700 dark:text-purple-300 font-semibold">{t('No Stock Item')}</span>
                                        ) : (
                                          <span>{t('Stock')}: <span className="ltr-keep">{m.availableStock}</span></span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <div className="text-right font-mono tabular-nums leading-tight ltr-keep">
                                        <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                          {t('Cost')}: {canViewCost ? `${activeCurrency} ${mCost.toFixed(2)}` : MASKED_COST_TEXT}
                                          {canViewPricePoints && mPriceCode ? ` (${mPriceCode})` : ''}
                                        </div>
                                        <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                          {t('Sell')}: {m.sellingPrice > 0 ? `${activeCurrency} ${m.sellingPrice.toFixed(0)}` : '—'}
                                        </div>
                                      </div>
                                      {!m.isNoStockService && (
                                        <button
                                          type="button"
                                          onMouseDown={(ev) => {
                                            ev.preventDefault();
                                            ev.stopPropagation();
                                          }}
                                          onClick={(ev) => {
                                            ev.preventDefault();
                                            ev.stopPropagation();
                                            openProductDetails(m.id, m.itemType, m.isNoStockService);
                                          }}
                                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-medium text-[10px] shrink-0"
                                        >
                                          {t('Details')}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </td>

                        {/* 4. BarCode (Editable — Scan/Type Lookup or Leave Blank for Auto-Generate on Save) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          <input
                            ref={(el) => { cellRefs.current[`${idx}-barcode`] = el; }}
                            type="text"
                            disabled={disabled}
                            value={row.barcode}
                            onChange={(e) => updateRowField(idx, { barcode: e.target.value })}
                            onBlur={() => {
                              if (row.barcode.trim()) handleRowAutoLookup(idx);
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'barcode')}
                            placeholder={t('Scan / Auto (Branch)')}
                            title={t('Type or scan barcode to look up product; leave blank to auto-generate on save')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-[#C6DBF5]/80 dark:border-slate-700/70 focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-base md:text-[11.5px] font-mono text-[#2563EB] dark:text-cyan-300 outline-none disabled:opacity-60 disabled:cursor-not-allowed ltr-keep"
                          />
                        </td>

                        {/* 5. Description (Live Autocomplete & Secondary Language + Always-Visible Expense Toggle) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 relative">
                          <div className="flex items-center gap-1">
                            <input
                              ref={(el) => { cellRefs.current[`${idx}-description`] = el; }}
                              type="text"
                              disabled={disabled}
                              value={row.description}
                              title={row.description}
                              onFocus={() => setActiveSuggestCell({ rowIdx: idx, field: 'description' })}
                              onChange={(e) => {
                                updateRowField(idx, { description: e.target.value.toUpperCase() });
                                setActiveSuggestCell({ rowIdx: idx, field: 'description' });
                              }}
                              onBlur={() => setTimeout(() => setActiveSuggestCell((c) => (c?.rowIdx === idx && c.field === 'description' ? null : c)), 180)}
                              onKeyDown={(e) => handleCellKeyDown(e, idx, 'description')}
                              placeholder={t('Type product name...')}
                              className="flex-1 min-w-[160px] bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-base md:text-[11.5px] font-semibold uppercase text-slate-900 dark:text-white outline-none leading-tight"
                            />
                            {(row.description.trim() || row.itemCode.trim() || row.barcode.trim() || row.isExpenseProduct) && (
                              <button
                                type="button"
                                disabled={disabled}
                                data-erp-inline-expense-btn="true"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleRowExpense(idx);
                                }}
                                title={
                                  row.isExpenseProduct
                                    ? t('Marked as EXPENSE PRODUCT (saved in this bill & synced to Expense Stock)')
                                    : t('Click to mark this item as EXPENSE PRODUCT (Bags, Price Rolls, Consumables)')
                                }
                                className={`shrink-0 px-1.5 py-0.5 rounded-[4px] text-[9px] font-bold uppercase transition whitespace-nowrap ${
                                  row.isExpenseProduct
                                    ? 'bg-amber-600 text-white shadow-2xs ring-1 ring-amber-400'
                                    : 'bg-[#FDE9EC] dark:bg-slate-800 text-[#1D4ED8] dark:text-slate-300 border border-[#C6DBF5] dark:border-slate-700 hover:bg-amber-100 hover:text-amber-800 hover:border-amber-400'
                                } disabled:opacity-60`}
                              >
                                {row.isExpenseProduct ? `✓ ${t('EXPENSE')}` : t('EXPENSE')}
                              </button>
                            )}
                          </div>
                          {row.description.trim() && (
                            <div className="px-1 text-[10px] leading-tight text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1" dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}>
                              {formatRamStorage(row.ram, row.storage) && (
                                <span className="px-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[9px] font-bold ltr-keep">
                                  {formatRamStorage(row.ram, row.storage)}
                                </span>
                              )}
                              <span className="break-words">{row.localName || autoTranslateText(row.description.trim(), effectiveLocalLang)}</span>
                              {!row.isExpenseProduct && (row.isNoStockService || (row.availableStock !== undefined && row.availableStock >= 999999)) ? (
                                <span className="px-1 rounded bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 font-mono text-[9px] font-bold ltr-keep">
                                  {t('No Stock Item')}
                                </span>
                              ) : row.availableStock !== undefined && !row.isExpenseProduct ? (
                                <span className="px-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono text-[9px] font-semibold ltr-keep">
                                  {t('Stk')}:{row.availableStock}
                                </span>
                              ) : null}
                              {row.isExpenseProduct && (
                                <span className="px-1 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-mono text-[9px] font-bold ltr-keep">
                                  {t('Expense Stock')}
                                </span>
                              )}
                              {row.batchNumber && (
                                <span className="px-1 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-mono text-[9px] font-semibold ltr-keep">
                                  {row.batchNumber}
                                </span>
                              )}
                            </div>
                          )}
                          {!disabled && activeSuggestCell?.rowIdx === idx && activeSuggestCell.field === 'description' && row.description.trim().length > 0 && (() => {
                            const qDesc = row.description.trim().toLowerCase();
                            const matches = erpStore.searchProductsFast(row.description, selectedBranchId, 'all', { includeZeroStock: true, limit: 15 });
                            const existingBcs = new Set(matches.map((m) => (m.barcode || '').trim().toLowerCase()).filter(Boolean));
                            const expMatches = expenseProductAndAtmService
                              .listExpenseProducts(resolveExpenseBranchId())
                              .filter((ep) => {
                                const hit =
                                  (ep.productName || '').toLowerCase().includes(qDesc) ||
                                  (ep.barcode || '').toLowerCase().includes(qDesc) ||
                                  (ep.itemCode || '').toLowerCase().includes(qDesc);
                                if (!hit) return false;
                                const bc = (ep.barcode || '').trim().toLowerCase();
                                return !bc || !existingBcs.has(bc);
                              })
                              .reduce<typeof expenseProductAndAtmService extends never ? never : ReturnType<typeof expenseProductAndAtmService.listExpenseProducts>>((acc, ep) => {
                                const key = (ep.barcode || ep.itemCode || ep.productName).trim().toLowerCase();
                                if (!acc.some((x) => (x.barcode || x.itemCode || x.productName).trim().toLowerCase() === key)) {
                                  acc.push(ep);
                                }
                                return acc;
                              }, [])
                              .slice(0, 8);
                            if (matches.length === 0 && expMatches.length === 0) return null;
                            return (
                              <div className={`absolute ${isRtl ? 'right-0' : 'left-0'} top-full mt-0.5 w-[min(560px,85vw)] z-50 bg-[#FFFFFF] dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800`}>
                                {expMatches.map((ep) => (
                                  <div
                                    key={`exp-${ep.id}`}
                                    role="button"
                                    tabIndex={0}
                                    data-erp-nav-row="true"
                                    onMouseDown={(ev) => ev.preventDefault()}
                                    onClick={() => {
                                      updateRowField(idx, {
                                        itemType: 'accessory',
                                        isExpenseProduct: true,
                                        itemCode: ep.itemCode || ep.barcode || '',
                                        barcode: ep.barcode || '',
                                        batchBarcode: ep.barcode || '',
                                        description: ep.productName,
                                        localName: autoTranslateText(ep.productName, effectiveLocalLang),
                                        brand: 'Shop Expense',
                                        model: ep.productName,
                                        unit: 'PCS',
                                        supplierCost: currRate > 0 ? Number((ep.purchasePrice / currRate).toFixed(2)) : ep.purchasePrice,
                                        sellingPrice: 0,
                                        barcodePrintPrice: undefined,
                                        color: '',
                                        warranty: 'No Warranty',
                                        availableStock: ep.availableQuantity,
                                        isNoStockService: false,
                                      });
                                      setActiveSuggestCell(null);
                                    }}
                                    className={`w-full ${isRtl ? 'text-right' : 'text-left'} px-2.5 py-1.5 flex items-center justify-between gap-2 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 cursor-pointer text-[11px]`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-slate-900 dark:text-white whitespace-normal break-words leading-snug">{ep.productName}</span>
                                        <span className="px-1 py-0.5 rounded bg-amber-600 text-white text-[9px] font-bold uppercase shrink-0">
                                          {t('EXPENSE')}
                                        </span>
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-600 dark:text-slate-400">
                                        {ep.barcode || ep.itemCode || '—'} · {t('Expense Stock')}: {ep.availableQuantity}
                                      </div>
                                    </div>
                                    <div className="text-right font-mono text-[10px] font-bold text-amber-800 dark:text-amber-300 shrink-0 ltr-keep">
                                      {activeCurrency} {Number(ep.purchasePrice || 0).toFixed(2)}
                                    </div>
                                  </div>
                                ))}
                                {matches.map((m) => {
                                  const secTitle = resolveTranslatedName(m.nameEn, effectiveLocalLang, m.translations, m.localName);
                                  const mCost = Number(m.purchasePrice || 0);
                                  const mPriceCode =
                                    m.priceCode ||
                                    (mCost > 0 ? normalizeDisplayedPriceCode('', mCost, priceMap) : '');
                                  const isNoStockMatch = Boolean(m.isNoStockService) || m.availableStock >= 999999;
                                  return (
                                    <div
                                      key={m.id}
                                      role="button"
                                      tabIndex={0}
                                      data-erp-nav-row="true"
                                      onMouseDown={(ev) => ev.preventDefault()}
                                      onClick={() => {
                                        if (suggestClickTimerRef.current) window.clearTimeout(suggestClickTimerRef.current);
                                        suggestClickTimerRef.current = window.setTimeout(() => {
                                          updateRowField(idx, {
                                            itemId: m.id,
                                            itemType: m.itemType === 'watch' ? 'watch' : m.itemType === 'mobile' ? 'mobile' : 'accessory',
                                            itemCode: m.productCode || m.barcode,
                                            barcode: m.barcode,
                                            batchBarcode: m.barcode,
                                            description: m.nameEn,
                                            localName: secTitle,
                                            brand: m.brand,
                                            model: m.model,
                                            unit: m.unit || 'PCS',
                                            supplierCost: currRate > 0 ? Number((m.purchasePrice / currRate).toFixed(2)) : m.purchasePrice,
                                            sellingPrice: m.sellingPrice || 0,
                                            barcodePrintPrice: m.barcodePrintPrice ?? m.mrp,
                                            priceCode: m.priceCode,
                                            priceCodeEdited: false,
                                            color: m.itemType === 'mobile' && mobileColorEnabled ? cleanDisplayColor((m.raw as any)?.color) : '',
                                            warranty: m.warrantyPeriod || (m.raw as any)?.warrantyPeriod || erpStore.settings.defaultWarrantyPeriod || '1 Year',
                                            storage: (m.raw as any)?.storage || m.storage || '',
                                            ram: (m.raw as any)?.ram || m.ram || '',
                                            availableStock: isNoStockMatch ? undefined : m.availableStock,
                                            isNoStockService: isNoStockMatch,
                                            distributorName:
                                              row.distributorName ||
                                              pickNonCashDistributor((m.raw as any)?.distributorName, (m.raw as any)?.supplierName) ||
                                              undefined,
                                          });
                                          setActiveSuggestCell(null);
                                        }, 180);
                                      }}
                                      onDoubleClick={(ev) => {
                                        ev.preventDefault();
                                        ev.stopPropagation();
                                        if (suggestClickTimerRef.current) {
                                          window.clearTimeout(suggestClickTimerRef.current);
                                          suggestClickTimerRef.current = null;
                                        }
                                        openProductDetails(m.id, m.itemType, m.isNoStockService, true);
                                      }}
                                      className={`w-full ${isRtl ? 'text-right' : 'text-left'} px-2.5 py-1.5 flex items-center gap-2 hover:bg-cyan-50/80 dark:hover:bg-cyan-950/40 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none cursor-pointer text-[11px]`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                                          <span className="font-medium text-slate-900 dark:text-white whitespace-normal break-words leading-snug">
                                            {formatProductDisplayName(
                                              m.nameEn,
                                              m.ram || (m.raw as any)?.ram,
                                              m.storage || (m.raw as any)?.storage,
                                              (m.raw as any)?.storageRam,
                                              m.model
                                            )}
                                          </span>
                                          {secTitle && secTitle !== m.nameEn && (
                                            <span className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-normal break-words" dir={secPrintLang === 'ar' ? 'rtl' : 'ltr'}>
                                              · {secTitle}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-500 flex flex-wrap items-center gap-1.5">
                                          <span className="ltr-keep">{m.productCode || m.barcode}</span>
                                          {!(m.itemType === 'mobile' && !mobileColorEnabled) && cleanDisplayColor((m.raw as any)?.color) && <span>· {cleanDisplayColor((m.raw as any).color)}</span>}
                                          {isNoStockMatch ? (
                                            <span className="text-purple-700 dark:text-purple-300 font-semibold">· {t('No Stock Item')}</span>
                                          ) : (
                                            <span>· {t('Stock')}: <span className="ltr-keep">{m.availableStock}</span></span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <div className="text-right font-mono tabular-nums leading-tight ltr-keep">
                                          <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                            {t('Cost')}: {canViewCost ? `${activeCurrency} ${mCost.toFixed(2)}` : MASKED_COST_TEXT}
                                            {canViewPricePoints && mPriceCode ? ` (${mPriceCode})` : ''}
                                          </div>
                                          <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                            {t('Sell')}: {m.sellingPrice > 0 ? `${activeCurrency} ${m.sellingPrice.toFixed(0)}` : '—'}
                                          </div>
                                        </div>
                                        {!m.isNoStockService && (
                                          <button
                                            type="button"
                                            onMouseDown={(ev) => {
                                              ev.preventDefault();
                                              ev.stopPropagation();
                                            }}
                                            onClick={(ev) => {
                                              ev.preventDefault();
                                              ev.stopPropagation();
                                              openProductDetails(m.id, m.itemType, m.isNoStockService);
                                            }}
                                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-medium text-[10px] shrink-0"
                                          >
                                            {t('Details')}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Color — shown ONLY for Mobile Phone rows (hidden for Plastic Bags, Accessories, Watches & Expense items) */}
                        {showColorCol && (
                          <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 min-w-[88px]">
                            {isRowMobileForColor(row) ? (
                              <select
                                ref={(el) => { cellRefs.current[`${idx}-color`] = el; }}
                                disabled={disabled}
                                value={row.color || ''}
                                onChange={(e) => {
                                  if (e.target.value === '__ADD_NEW_COLOR__') {
                                    setGridColorModal({ rowIdx: idx, value: '' });
                                    return;
                                  }
                                  updateRowField(idx, { color: e.target.value });
                                }}
                                onKeyDown={(e) => handleCellKeyDown(e, idx, 'color')}
                                className="w-full min-w-[80px] bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-center text-base md:text-[11.5px] font-semibold text-slate-800 dark:text-slate-200 outline-none"
                              >
                                <option value="">{t('Color')}</option>
                                {managedColors.map((col) => (
                                  <option key={col} value={col}>{col}</option>
                                ))}
                                {row.color && !managedColors.includes(row.color) && (
                                  <option value={row.color}>{row.color}</option>
                                )}
                                <option value="__ADD_NEW_COLOR__">{t('+ Add New Color / Name')}</option>
                              </select>
                            ) : (
                              <span className="block text-center text-[11px] text-slate-400 dark:text-slate-600 select-none">
                                —
                              </span>
                            )}
                          </td>
                        )}

                        {/* Warranty + Compact Searchable Distributor Name (no layout/spacing change) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 min-w-[104px] space-y-0.5">
                          <WarrantyField
                            compact
                            disabled={disabled}
                            value={row.warranty || ''}
                            onChange={(val) => updateRowField(idx, { warranty: val })}
                          />
                          <input
                            ref={(el) => { cellRefs.current[`${idx}-distributor`] = el; }}
                            type="text"
                            list="erp-known-distributors-list"
                            data-erp-purchase-distributor-input="true"
                            disabled={disabled}
                            value={row.distributorName || ''}
                            onChange={(e) => updateRowField(idx, { distributorName: e.target.value })}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'distributor')}
                            onBlur={(e) => {
                              const cleaned = erpStore.normalizeDistributorName(e.target.value);
                              if (cleaned) erpStore.registerDistributorName(cleaned);
                              if (cleaned !== (row.distributorName || '')) {
                                updateRowField(idx, { distributorName: cleaned });
                              }
                            }}
                            placeholder={t('Dist (RP, Al Rashid...)')}
                            title={t('Distributor Name (searchable — type existing or add new)')}
                            className="w-full bg-slate-50/80 dark:bg-slate-900/70 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-[10px] leading-tight font-semibold text-slate-800 dark:text-slate-200 placeholder:text-slate-400 outline-none"
                          />
                          {idx === 0 && (
                            <datalist id="erp-known-distributors-list">
                              {erpStore.getKnownDistributorNames(selectedBranchId).map((dist) => (
                                <option key={dist} value={dist} />
                              ))}
                            </datalist>
                          )}
                        </td>

                        {/* 6. Unit (+ Pieces / Box when BOX selected) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5 min-w-[66px]">
                          <select
                            ref={(el) => { cellRefs.current[`${idx}-unit`] = el; }}
                            disabled={disabled}
                            value={row.unit}
                            onChange={(e) => {
                              const nextUnit = e.target.value;
                              const nextPpb = nextUnit === 'BOX' ? (normalizePiecesPerBox(row.piecesPerBox) > 1 ? normalizePiecesPerBox(row.piecesPerBox) : 12) : row.piecesPerBox;
                              updateRowField(idx, {
                                unit: nextUnit,
                                piecesPerBox: nextPpb,
                              });
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'unit')}
                            className="w-full min-w-[56px] bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-center text-base md:text-[11.5px] font-mono font-bold text-slate-800 dark:text-slate-200 outline-none"
                          >
                            <option value="PCS">PCS</option>
                            <option value="BOX">BOX</option>
                            <option value="SET">SET</option>
                            <option value="PACK">PACK</option>
                            <option value="PAIR">PAIR</option>
                            <option value="DOZEN">DOZEN</option>
                          </select>
                          {String(row.unit || '').toUpperCase() === 'BOX' && (
                            <div className="mt-0.5 flex items-center gap-0.5 bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-300 dark:border-cyan-700 rounded px-1 py-0.5">
                              <span className="text-[9px] font-bold text-cyan-800 dark:text-cyan-300 shrink-0">×</span>
                              <NumericInput
                                mode="integer"
                                min={1}
                                defaultOnBlur={1}
                                disabled={disabled}
                                value={normalizePiecesPerBox(row.piecesPerBox) || 1}
                                onChangeValue={(ppb) => updateRowField(idx, { piecesPerBox: Math.max(1, Math.round(ppb)) })}
                                title={t('Pieces per Box')}
                                className="w-full bg-transparent text-right text-[10px] font-mono font-bold text-cyan-900 dark:text-cyan-200 outline-none"
                              />
                              <span className="text-[8.5px] font-bold text-cyan-700 dark:text-cyan-400 shrink-0">P/B</span>
                            </div>
                          )}
                        </td>

                        {/* 7. Qty */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          <NumericInput
                            inputRef={(el) => { cellRefs.current[`${idx}-qty`] = el; }}
                            mode="integer"
                            min={1}
                            defaultOnBlur={1}
                            disabled={disabled}
                            value={row.qty}
                            onChangeValue={(nextQty) => {
                              updateRowField(idx, { qty: nextQty });
                            }}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'qty')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                          />
                        </td>

                        {/* 8. Supplier Cost */}
                        <td
                          className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5"
                          onClick={() => {
                            if (!canViewCost && !disabled) showCost();
                          }}
                        >
                          {canViewCost ? (
                            <NumericInput
                              inputRef={(el) => { cellRefs.current[`${idx}-supplierCost`] = el; }}
                              mode="decimal"
                              min={0}
                              defaultOnBlur={0}
                              preserveOnEmptyBlur={true}
                              emptyWhenZero={true}
                              disabled={disabled}
                              value={row.supplierCost}
                              placeholder="0.00"
                              onChangeValue={(val) => updateRowField(idx, { supplierCost: Math.max(0, val) })}
                              onKeyDown={(e) => handleCellKeyDown(e, idx, 'supplierCost')}
                              className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-amber-500 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono font-bold tabular-nums text-amber-700 dark:text-amber-300 outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                showCost();
                              }}
                              title={t('Cost hidden — Click or press F11 to show')}
                              className="w-full px-1 py-0.5 rounded-[4px] text-right font-mono font-bold text-[11px] text-amber-700/80 dark:text-amber-300/80 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer ltr-keep"
                            >
                              {MASKED_COST_TEXT}
                            </button>
                          )}
                        </td>

                        {/* Row Disc % */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          {canViewCost ? (
                            <NumericInput
                              inputRef={(el) => { cellRefs.current[`${idx}-discPct`] = el; }}
                              mode="decimal"
                              min={0}
                              max={100}
                              defaultOnBlur={0}
                              emptyWhenZero={true}
                              disabled={disabled}
                              value={row.discPct || 0}
                              placeholder="%"
                              onChangeValue={(val) => updateRowField(idx, { discPct: val })}
                              onKeyDown={(e) => handleCellKeyDown(e, idx, 'discPct')}
                              className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-rose-400 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono tabular-nums text-rose-700 dark:text-rose-300 outline-none"
                            />
                          ) : (
                            <div className="px-1 py-0.5 text-right font-mono text-[11px] text-slate-400 ltr-keep">
                              {MASKED_COST_TEXT}
                            </div>
                          )}
                        </td>

                        {/* Row Disc Amt */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          {canViewCost ? (
                            <NumericInput
                              inputRef={(el) => { cellRefs.current[`${idx}-discount`] = el; }}
                              mode="decimal"
                              min={0}
                              defaultOnBlur={0}
                              emptyWhenZero={true}
                              disabled={disabled}
                              value={row.discount || 0}
                              placeholder="0.00"
                              onChangeValue={(val) => updateRowField(idx, { discount: val })}
                              onKeyDown={(e) => handleCellKeyDown(e, idx, 'discount')}
                              className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-rose-400 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono tabular-nums text-rose-700 dark:text-rose-300 outline-none"
                            />
                          ) : (
                            <div className="px-1 py-0.5 text-right font-mono text-[11px] text-slate-400 ltr-keep">
                              {MASKED_COST_TEXT}
                            </div>
                          )}
                        </td>

                        {/* 9. Total */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 px-1.5 py-1 text-right font-mono font-semibold text-[11.5px] tabular-nums text-slate-900 dark:text-white bg-slate-50/70 dark:bg-slate-950/40 ltr-keep">
                          {canViewCost ? landed.rowTotalForeign.toFixed(2) : MASKED_COST_TEXT}
                        </td>

                        {/* 10. Converted Qty (Total Base Pieces) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          <NumericInput
                            inputRef={(el) => { cellRefs.current[`${idx}-convertedQty`] = el; }}
                            mode="integer"
                            min={1}
                            defaultOnBlur={1}
                            preserveOnEmptyBlur={true}
                            disabled={disabled}
                            value={row.convertedQty}
                            onChangeValue={(val) => updateRowField(idx, { convertedQty: Math.max(1, val) })}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'convertedQty')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-[#2563EB] dark:focus:border-cyan-500 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono tabular-nums text-slate-700 dark:text-slate-300 outline-none"
                          />
                          {String(row.unit || '').toUpperCase() === 'BOX' && normalizePiecesPerBox(row.piecesPerBox) > 1 && (
                            <div className="text-[9px] font-mono text-center text-cyan-700 dark:text-cyan-400 font-bold leading-tight">
                              {row.qty}B × {normalizePiecesPerBox(row.piecesPerBox)} = {row.convertedQty} PCS
                            </div>
                          )}
                        </td>

                        {/* 11. Unit Cost (in QR) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 px-1.5 py-1 text-right font-mono text-[11.5px] tabular-nums text-slate-700 dark:text-slate-300 bg-slate-50/70 dark:bg-slate-950/40 ltr-keep">
                          {canViewCost ? landed.unitCostQr.toFixed(2) : MASKED_COST_TEXT}
                        </td>

                        {/* 12. Selling Price (Optional + Independent from Barcode Print Price) */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          <NumericInput
                            inputRef={(el) => { cellRefs.current[`${idx}-sellingPrice`] = el; }}
                            mode="decimal"
                            min={0}
                            defaultOnBlur={0}
                            preserveOnEmptyBlur={true}
                            emptyWhenZero={true}
                            disabled={disabled || !allowEditSelling}
                            title={!allowEditSelling ? t('Selling price edit restricted for your account') : t('Optional selling price')}
                            value={row.sellingPrice}
                            placeholder={t('Optional')}
                            onChangeValue={(val) => updateRowField(idx, { sellingPrice: Math.max(0, val) })}
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'sellingPrice')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-emerald-500 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 outline-none disabled:opacity-50"
                          />
                        </td>

                        {/* 13. Barcode Print Price (MRP / Shelf Price) — Completely Independent */}
                        <td className="border-r border-[#C8D8EE] dark:border-slate-800 p-0.5">
                          <NumericInput
                            inputRef={(el) => { cellRefs.current[`${idx}-barcodePrintPrice`] = el; }}
                            mode="decimal"
                            min={0}
                            defaultOnBlur={0}
                            emptyWhenZero={true}
                            disabled={disabled || !allowEditBarcodePrice}
                            title={t('Independent Barcode Print Price (MRP / Shelf Price) printed on labels')}
                            value={row.barcodePrintPrice || 0}
                            placeholder={t('Label Price')}
                            onChangeValue={(val) =>
                              updateRowField(idx, { barcodePrintPrice: val > 0 ? Math.max(0, val) : undefined })
                            }
                            onKeyDown={(e) => handleCellKeyDown(e, idx, 'barcodePrintPrice')}
                            className="w-full bg-transparent focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-indigo-500 rounded-[4px] px-1 py-0.5 text-right text-base md:text-[11.5px] font-mono font-bold tabular-nums text-indigo-700 dark:text-indigo-300 outline-none disabled:opacity-50"
                          />
                        </td>

                        {/* 13. New Cost (Landed QR + Price Code, Permanent Cost Lock + Super Admin Override on POSTED) */}
                        <td className="px-1.5 py-1 text-right font-mono text-[11.5px] tabular-nums bg-slate-50/70 dark:bg-slate-950/40">
                          <div className="font-semibold text-slate-900 dark:text-white ltr-keep">
                            {canViewCost ? landed.newCostQr.toFixed(2) : MASKED_COST_TEXT}
                          </div>
                          {canViewPricePoints && (landed.newCostQr > 0 || row.priceCode) && (
                            <div className="flex items-center justify-end gap-1 mt-0.5">
                              <span className="text-[9px] text-amber-700 dark:text-amber-300 font-bold">{t('Code')}:</span>
                              {!disabled ? (
                                <input
                                  type="text"
                                  value={row.priceCode}
                                  onChange={(e) => updateRowField(idx, { priceCode: e.target.value.toUpperCase(), priceCodeEdited: true })}
                                  placeholder={rowPriceCode}
                                  title={t('Editable batch Price Code')}
                                  className="w-12 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-300/70 dark:border-amber-700/70 rounded px-1 py-0 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-200 text-right uppercase outline-none focus:border-amber-500 ltr-keep"
                                />
                              ) : (
                                <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold tracking-wider ltr-keep">{rowPriceCode}</span>
                              )}
                            </div>
                          )}
                          {loadedPurchaseId && loadedStatus === 'posted' && isSuper && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCostOverrideTarget({
                                  purchaseId: loadedPurchaseId,
                                  lineIndex: idx,
                                  itemName: row.description,
                                  currentCost: landed.newCostQr,
                                });
                                setOverrideNewCost(String(landed.newCostQr));
                                setOverrideReason('');
                                setOverridePassword('');
                              }}
                              className="mt-0.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[9px] font-bold hover:bg-amber-200"
                              title={t('Super Admin Only: Unlock & Override Locked Cost Price')}
                            >
                              <KeyRound className="w-2.5 h-2.5" /> {t('Override')}
                            </button>
                          )}
                        </td>

                        {/* 14. EXPENSE PRODUCT Inline Toggle Button (at end of each Purchase Line Item row) */}
                        <td className="px-1 py-1 text-center border-l border-slate-200 dark:border-slate-800">
                          <button
                            type="button"
                            disabled={disabled}
                            data-erp-row-expense-btn="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleRowExpense(idx);
                            }}
                            title={
                              row.isExpenseProduct
                                ? t('Synced to EXPENSE PRODUCT Stock (updates on Save / Save & Post)')
                                : t('Click to send this item automatically to EXPENSE PRODUCT Stock (Bags, Price Rolls, Consumables)')
                            }
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold uppercase transition whitespace-nowrap ${
                              row.isExpenseProduct
                                ? 'bg-amber-600 text-white shadow-sm ring-1 ring-amber-400'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-100 hover:text-amber-800 dark:hover:bg-amber-950/60 dark:hover:text-amber-300'
                            } disabled:opacity-50`}
                          >
                            {row.isExpenseProduct ? `✓ ${t('EXPENSE')}` : t('EXPENSE')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

          </div>

          {/* 5. PINNED BOTTOM SUMMARY FOOTER (Light Pink Liquid Glass + Compact Shortcut Strip) */}
          <div className="purchase-bottom-bar bg-[#FDE9EC]/90 dark:bg-slate-900 backdrop-blur-md border border-[#C6DBF5]/80 dark:border-slate-800 rounded-xl shadow-sm space-y-1">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 items-end">
              <div className="min-w-0">
                <label className="purchase-bottom-label font-semibold uppercase text-[#334966] dark:text-slate-400 block truncate">
                  {t('Advance (PV)')}
                </label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  defaultOnBlur={0}
                  emptyWhenZero={true}
                  disabled={!isEditingLoaded || isReadOnly}
                  value={advancePaid}
                  placeholder={supplierPvTotal > 0 ? `PV: ${supplierPvTotal.toFixed(0)}` : '0.00'}
                  onChangeValue={(v) => setAdvancePaid(Math.max(0, v))}
                  className="purchase-bottom-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono tabular-nums text-right text-[#1A2638] dark:text-white outline-none"
                />
              </div>

              <div className="min-w-0">
                <label className="purchase-bottom-label font-semibold uppercase text-[#334966] dark:text-slate-400 block truncate">
                  {t('Total Qty')}
                </label>
                <div className="purchase-bottom-input flex items-center justify-end bg-[#EEF4FC]/80 dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-800 rounded-md font-mono font-semibold text-[12px] tabular-nums whitespace-nowrap text-[#1A2638] dark:text-white ltr-keep">
                  {totalQtyAllItems} <span className="text-[10.5px] text-[#334966] dark:text-slate-400 ml-1">({totalConvertedQty})</span>
                </div>
              </div>

              <div className="min-w-0">
                <label className="purchase-bottom-label font-semibold uppercase text-[#334966] dark:text-slate-400 block truncate">
                  {t('Currency & Rate')}
                </label>
                <div className="flex items-center gap-1">
                  <div
                    title={t('Currency is locked in Settings (only Admin can change from Settings).')}
                    className="purchase-bottom-input w-14 flex items-center justify-center gap-0.5 bg-[#EEF4FC]/80 dark:bg-slate-900 border border-[#C6DBF5] dark:border-slate-700 rounded-md px-1 text-[11px] font-mono font-bold text-[#1A2638] dark:text-white shrink-0 select-none"
                  >
                    <Lock className="w-2.5 h-2.5 opacity-60 shrink-0" />
                    <span>{activeCurrency}</span>
                  </div>
                  <NumericInput
                    mode="decimal"
                    min={0.0001}
                    defaultOnBlur={1}
                    disabled={!isEditingLoaded || isReadOnly}
                    value={currRate}
                    onChangeValue={(v) => setCurrRate(Math.max(0.0001, v || 1))}
                    title={`${t('Curr. Rate to')} ${activeCurrency}`}
                    className="purchase-bottom-input flex-1 min-w-0 bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono tabular-nums text-right text-[#1A2638] dark:text-white outline-none"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="purchase-bottom-label font-semibold uppercase text-[#334966] dark:text-slate-400 block truncate">
                  {`${t('Supplier Cost')} (${activeCurrency})`}
                </label>
                <div className="purchase-bottom-input flex items-center justify-end bg-[#EEF4FC]/80 dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-800 rounded-md font-mono font-semibold text-[12px] tabular-nums whitespace-nowrap text-[#1A2638] dark:text-white ltr-keep">
                  {canViewCost ? `${activeCurrency} ${supplierCostInQr.toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>

              <div className="min-w-0">
                <label className="purchase-bottom-label font-semibold uppercase text-[#334966] dark:text-slate-400 block truncate">
                  {t('Add. Expenses')}
                </label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  defaultOnBlur={0}
                  emptyWhenZero={true}
                  disabled={!isEditingLoaded || isReadOnly}
                  value={additionalExpenses}
                  placeholder="0.00"
                  onChangeValue={(v) => setAdditionalExpenses(Math.max(0, v))}
                  className="purchase-bottom-input w-full bg-white dark:bg-slate-950 border border-[#C6DBF5] dark:border-slate-700 focus:border-[#2563EB] rounded-md text-base md:text-[12px] font-mono tabular-nums text-right text-[#1A2638] dark:text-white outline-none"
                />
              </div>

              <div className="min-w-0">
                <label className="purchase-bottom-label font-bold uppercase text-[#2563EB] dark:text-emerald-400 block truncate">
                  {t('Grand Total')}
                </label>
                <div className="purchase-bottom-input flex items-center justify-end bg-white dark:bg-emerald-950/60 border border-[#2563EB]/60 dark:border-emerald-500 rounded-md font-mono font-bold text-[13px] tabular-nums whitespace-nowrap text-[#5F002B] dark:text-emerald-300 ltr-keep shadow-2xs">
                  {canViewCost ? `${activeCurrency} ${grandTotalQr.toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>
            </div>

            {/* Footer Action Bar + Keyboard Shortcut Strip */}
            <div className="shrink-0 border-t border-[#C6DBF5]/70 dark:border-slate-800 pt-1 flex flex-nowrap items-center justify-between gap-2 overflow-x-auto">
              <div className="text-[11px] leading-tight text-[#334966] dark:text-slate-400 flex items-center gap-3 whitespace-nowrap shrink-0">
                <span>{t('Branch')}: <span className="font-semibold text-[#1A2638] dark:text-slate-200">{activeBranch?.name}</span></span>
                {supplierPvTotal > 0 && (
                  <span>{t('Supplier PVs')}: <span className="font-mono font-semibold text-[#2563EB] dark:text-cyan-300 ltr-keep">{activeCurrency} {supplierPvTotal.toFixed(2)}</span></span>
                )}
                {(totalRowDiscountsQr > 0 || discountAmt > 0) && (
                  <span>{t('Discounts')}: <span className="font-mono text-[#BA1A1A] dark:text-rose-400 ltr-keep">{canViewCost ? `${activeCurrency} ${(totalRowDiscountsQr + discountAmt).toFixed(2)}` : MASKED_COST_TEXT}</span></span>
                )}
              </div>

              <div className="hidden xl:flex items-center text-[10.5px] font-medium text-[#334966] dark:text-slate-400 whitespace-nowrap shrink-0">
                {t('F5 New · F2 Edit · F11 Show Cost · Enter/Tab Next Cell')}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isEditingLoaded && !isReadOnly && (
                  loadedPurchaseId && editingExistingPurchaseId === loadedPurchaseId ? (
                    <button
                      type="button"
                      onClick={() => handleSavePurchase(loadedStatus === 'posted' ? 'posted' : 'unposted')}
                      className="h-6 px-3.5 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-semibold flex items-center gap-1 whitespace-nowrap shadow-sm transition text-[11px] leading-none"
                    >
                      <Save className="w-3 h-3" />
                      {t('Save')}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSavePurchase('unposted')}
                        className="h-6 px-3 rounded-full bg-[#FEF3C7] dark:bg-amber-950/70 hover:bg-[#FDE68A] dark:hover:bg-amber-900 border border-[#C6DBF5] dark:border-amber-600 text-[#78350F] dark:text-amber-200 font-semibold flex items-center gap-1 whitespace-nowrap transition text-[11px] leading-none"
                      >
                        <Save className="w-3 h-3" />
                        {t('Save Unposted')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSavePurchase('posted')}
                        className="h-6 px-3 rounded-full bg-[#2563EB] hover:bg-[#8E294E] dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white font-semibold uppercase tracking-wide flex items-center gap-1 whitespace-nowrap shadow-sm transition text-[11px] leading-none"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {goodsReceiptOnly ? t('Post Goods Receipt') : t('Save & Post Purchase')}
                      </button>
                    </>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ITEMS LIST QUICK PICKER MODAL */}
      {showItemsListModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-3xl max-h-[82vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                {t('Catalog Items List')} ({catalogItems.length})
              </h3>
              <div className="flex items-center gap-2">
                <CostVisibilityToggleButton compact />
                <button type="button" onClick={() => setShowItemsListModal(false)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800">
              <div className="relative">
                <Search className={`w-3.5 h-3.5 text-slate-400 absolute top-2 ${isRtl ? 'right-2.5' : 'left-2.5'}`} />
                <input
                  type="text"
                  autoFocus={typeof window === 'undefined' || window.innerWidth >= 768}
                  value={itemsModalSearch}
                  onChange={(e) => setItemsModalSearch(e.target.value)}
                  placeholder={t('Filter by Item Code, Barcode, Brand, Description...')}
                  className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1.5 text-base md:text-[11px] text-slate-900 dark:text-white`}
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              <table className={`w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase text-[10px] font-medium">
                  <tr>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80">{t('Code / Barcode')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80">{t('Description')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80">{t('Stock')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-right">{t('Last Cost / Code')}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-right">{`${t('Sell')} (${activeCurrency})`}</th>
                    <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-center w-32">{t('Add')}</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogItems.slice(0, 120).map((it) => {
                    const itPriceCode =
                      (it as any).priceCode ||
                      (it.cost > 0 ? normalizeDisplayedPriceCode('', it.cost, priceMap) : '');
                    return (
                    <tr
                      key={it.id}
                      tabIndex={0}
                      data-erp-nav-row="true"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleInsertCatalogItem(it);
                        }
                      }}
                      onDoubleClick={() => openProductDetails(it.id, it.dept, it.dept === 'no_stock_service', true)}
                      title={t('Double-click for Read-Only Stock & Purchase Details')}
                      className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none cursor-pointer"
                    >
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono text-cyan-700 dark:text-cyan-300 whitespace-nowrap ltr-keep">
                        {it.itemCode || it.barcode}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-medium text-slate-900 dark:text-white truncate max-w-[260px]">
                        {it.description}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {it.stockLabel}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-right font-mono tabular-nums whitespace-nowrap text-amber-800 dark:text-amber-300 ltr-keep">
                        {canViewCost ? it.cost.toFixed(2) : MASKED_COST_TEXT}
                        {canViewPricePoints && itPriceCode ? (
                          <span className="ms-1 text-[9.5px] font-bold opacity-85">({itPriceCode})</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-right font-mono font-medium tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                        {it.sell.toFixed(2)}
                      </td>
                      <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openProductDetails(it.id, it.dept, it.dept === 'no_stock_service');
                            }}
                            className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 rounded font-medium text-[10px]"
                          >
                            {t('Details')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleInsertCatalogItem(it)}
                            className="px-2 py-0.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-medium text-[10px]"
                          >
                            {t('Select')}
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                  {catalogItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        {t('No matching catalog items found. Enter new items directly in the spreadsheet grid.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN PASSWORD PROMPT TO UNLOCK PURCHASE FOR EDITING */}
      {editAuthModal.open && editAuthModal.targetPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmAdminEditUnlock}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-sm">
                <Lock className="w-4 h-4" />
                <span>
                  {t('Admin Password to Edit')} — <span className="ltr-keep">{editAuthModal.targetPurchase.invoiceNumber}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditAuthModal({ open: false, targetPurchase: null });
                  setEditAuthPassword('');
                  setEditAuthError(null);
                }}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Enter the Admin Password to unlock this Purchase entry for editing. After saving, it will be marked for Recheck.')}
            </p>
            <div>
              <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                {t('Admin Password')} *
              </label>
              <input
                type="password"
                autoFocus
                required
                value={editAuthPassword}
                onChange={(e) => {
                  setEditAuthPassword(e.target.value);
                  setEditAuthError(null);
                }}
                placeholder={t('Enter Admin Password')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm text-slate-900 dark:text-white font-mono"
              />
              {editAuthError && (
                <p className="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{editAuthError}</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setEditAuthModal({ open: false, targetPurchase: null });
                  setEditAuthPassword('');
                  setEditAuthError(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold"
              >
                {t('Unlock to Edit')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADMIN CORRECTION PASSWORD MODAL (F2 FOR POSTED PURCHASE) */}
      {lockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form onSubmit={handleCorrectFinalized} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-sm">
                <ShieldAlert className="w-5 h-5" />
                {t('Admin Unlock (F2)')} — <span className="ltr-keep">{lockModal.invoiceNumber}</span>
              </div>
              <span className="px-2 py-0.5 rounded border border-rose-500 bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-200 font-semibold text-[11px] uppercase">
                {t('Recheck')}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              {t('Posted financial purchases require an authorized Admin Password and audit reason to adjust payment or remarks. Please recheck all amounts carefully.')}
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Admin Password')} *</label>
                <input
                  type="password"
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{`${t('Adjusted Paid Amount')} (${activeCurrency})`}</label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  defaultOnBlur={0}
                  value={correctionPaid}
                  onChangeValue={(v) => setCorrectionPaid(v)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Updated Notes')}</label>
                <input
                  type="text"
                  value={correctionNotes}
                  onChange={(e) => setCorrectionNotes(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Mandatory Audit Reason')} *</label>
                <input
                  type="text"
                  required
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder={t('Why is this posted purchase being adjusted?')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setLockModal(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-300 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold">
                {t('Verify & Update')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SOFT-DELETE CONFIRMATION MODAL (F8 DELETE) */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmDelete} className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-sm">
              <Trash2 className="w-5 h-5" />
              {t('Archive Purchase (F8)')} — <span className="ltr-keep">{deleteModal.invoiceNumber}</span>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              {t('Soft-deleted purchase documents move to the Data Recovery Archive and remain recoverable by Admin.')}
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Reason for Deleting')} *</label>
                <input
                  type="text"
                  required
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder={t('e.g. Duplicate draft or supplier cancelled')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              {deleteModal.status === 'posted' && !isAdminRole(currentUser.role) && (
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Admin Password')} *</label>
                  <input
                    type="password"
                    required
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteModal(null)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-300 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold">
                {t('Confirm Archive')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* INVOICE PRINT MODAL (ENGLISH LTR + OPTIONAL NEPALI/HINDI) */}
      {previewPurchase && (
        <InvoiceModal
          isOpen={!!previewPurchase}
          onClose={() => setPreviewPurchase(null)}
          invoice={previewPurchase}
          type="purchase"
        />
      )}

      {/* UNIFIED ADD NEW PRODUCT MODAL (Master Catalog Creation Only, Stock = 0) */}
      <UnifiedAddProductModal
        isOpen={showAddItemModal}
        onClose={() => setShowAddItemModal(false)}
        currentUser={currentUser}
        branchId={selectedBranchId}
        mode="purchase"
        initialCategoryHint={purchaseType}
        onProductCreated={handleUnifiedProductCreated}
      />

      {/* SUPER ADMIN COST OVERRIDE MODAL ON POSTED PURCHASE */}
      {costOverrideTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmCostOverride}
            className="bg-white dark:bg-slate-900 border border-amber-400 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-black text-sm">
              <KeyRound className="w-5 h-5" />
              {t('Super Admin Cost Override')}
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Item')}: <strong className="text-slate-900 dark:text-white">{costOverrideTarget.itemName}</strong> ({t('Locked Cost')}: <span className="ltr-keep">{activeCurrency} {costOverrideTarget.currentCost.toFixed(2)}</span>)
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{`${t('New Landed Unit Cost')} (${activeCurrency})`} *</label>
                <NumericInput
                  mode="decimal"
                  min={0}
                  defaultOnBlur={0}
                  value={Number(overrideNewCost) || 0}
                  onChangeValue={(v) => setOverrideNewCost(String(v))}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-amber-400 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Super Admin Password')} *</label>
                <input
                  type="password"
                  required
                  value={overridePassword}
                  onChange={(e) => setOverridePassword(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Mandatory Audit Reason')} *</label>
                <input
                  type="text"
                  required
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder={t('Supplier credit note / customs duty correction...')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCostOverrideTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black"
              >
                {t('Unlock & Override Cost')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* POST-PURCHASE MULTI-ITEM UNIFIED BARCODE LABEL PRINT MODAL */}
      {barcodeModalOpen && printableBarcodeRows.length > 0 && (() => {
        const activeRow = printableBarcodeRows[barcodeTargetIdx] || printableBarcodeRows[0];
        const rowsForQueue =
          barcodePrintMode === 'single'
            ? [{ row: activeRow, copies: Math.max(1, barcodeCopies) }]
            : barcodePrintMode === 'selected'
            ? printableBarcodeRows
                .filter((r) => selectedBarcodeRowIds.includes(r.rowId))
                .map((r) => ({ row: r, copies: Math.max(1, r.qty || 1) }))
            : printableBarcodeRows.map((r) => ({ row: r, copies: Math.max(1, r.qty || 1) }));

        const flatStickers: { key: string; sticker: UnifiedStickerItem }[] = [];
        const zebraBatchEntries: { item: UnifiedStickerItem; copies: number }[] = [];
        rowsForQueue.forEach(({ row: targetRow, copies }) => {
          const landed = computeRowLanded(targetRow);
          const resolvedModalPriceCode =
            loadedPurchaseId && !isEditingLoaded
              ? erpStore.resolveLivePriceCodeForLineItem(
                  {
                    itemId: targetRow.rowId,
                    itemType: purchaseType,
                    barcode: targetRow.barcode,
                    batchBarcode: targetRow.batchBarcode,
                    productCode: targetRow.itemCode,
                    nameEn: targetRow.description || targetRow.model,
                    newCost: landed.newCostQr,
                    priceCode: targetRow.priceCode,
                  },
                  selectedBranchId
                ).priceCode || targetRow.priceCode
              : targetRow.priceCode;
          const sticker = buildUnifiedStickerItem(
            {
              id: targetRow.itemId,
              branchId: selectedBranchId,
              nameEn: targetRow.description || targetRow.model || targetRow.itemCode || 'Product',
              localName: targetRow.localName,
              ram: targetRow.ram,
              storage: targetRow.storage,
              priceCode: resolvedModalPriceCode,
              purchasePrice: landed.newCostQr,
              sellingPrice: targetRow.sellingPrice,
              barcodePrintPrice: targetRow.barcodePrintPrice,
              preferProvidedPrice: true,
              barcode: targetRow.batchBarcode || targetRow.barcode || targetRow.itemCode || '000001',
              imei1: targetRow.imei1,
              itemCode: targetRow.itemCode,
              color: targetRow.color,
              warrantyPeriod: targetRow.warranty,
            },
            priceMap
          );
          zebraBatchEntries.push({ item: sticker, copies });
          for (let c = 0; c < copies; c++) {
            flatStickers.push({ key: `${targetRow.rowId}-${c}`, sticker });
          }
        });

        const totalLabelCount = flatStickers.length;

        return (
          <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-4 overflow-hidden no-print">
            <div className="bg-white dark:bg-slate-900 border border-pink-200 dark:border-slate-700 rounded-2xl w-full max-w-5xl h-[92vh] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-xs">
              <UnifiedPrintModalChrome
                documentTitle={`${t('Print Purchase Barcode Labels')} · ${invoiceNumber}`}
                branchTitle={erpStore.getBranchName(selectedBranchId)}
                branchId={selectedBranchId}
                currentUser={currentUser}
                printerKind="barcode"
                activePaperLabel={`${stickerCfg.widthMm}×${stickerCfg.heightMm}mm`}
                formatOptions={[
                  { id: '52x25', label: '52×25mm Zebra' },
                  { id: '50x25', label: '50×25mm' },
                  { id: '40x30', label: '40×30mm' },
                  { id: '38x25', label: '38×25mm' },
                ]}
                activeFormatId={`${stickerCfg.widthMm}x${stickerCfg.heightMm}`}
                onSelectFormat={(id) => {
                  const [w, h] = id.split('x').map(Number);
                  if (w && h) {
                    setStickerCfg({ ...stickerCfg, widthMm: w, heightMm: h });
                    void zebraConfigStore.saveBarcodeLayoutSettings({ widthMm: w, heightMm: h }, currentUser);
                  }
                }}
                onTestPrint={() => purchaseBarcodePrintBtnRef.current?.click()}
                onPrint={() => purchaseBarcodePrintBtnRef.current?.click()}
                printDisabled={totalLabelCount === 0 || purchaseBarcodePrinting}
                printLabel={`${t('Print')} (${totalLabelCount})`}
                extraMeta={`${totalLabelCount} ${totalLabelCount === 1 ? t('Label') : t('Labels')}`}
                onClose={() => setBarcodeModalOpen(false)}
              />

              {/* Two-Column Responsive Body: Scrollable Controls & Settings (Left) + Always-Visible Live Label Preview (Right) */}
              <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
                <div className="lg:col-span-7 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-2.5 min-h-0 bg-white dark:bg-slate-900">
                  <ZebraConnectionStatusStrip
                    connectedPrinter={purchaseZebraPrinter}
                    checking={purchaseCheckingZebra}
                    onRefresh={() => void probePurchaseZebra(true)}
                    showSettings={purchaseBarcodeSettingsOpen}
                    onToggleSettings={() => setPurchaseBarcodeSettingsOpen((v) => !v)}
                    sizeSummary={`${stickerCfg.widthMm}×${stickerCfg.heightMm}mm`}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-900/60 text-[11px]">
                    <span className="font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {t('Barcode Darkness')}:
                    </span>
                    <BarcodeDarknessControl
                      value={stickerCfg.darkness ?? 15}
                      printDensity={stickerCfg.printDensity ?? 3}
                      currentUser={currentUser}
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {[
                      { id: 'all', label: `${t('All Purchased Items')} (${printableBarcodeRows.length})` },
                      { id: 'selected', label: t('Select Multiple Items') },
                      { id: 'single', label: t('Single Item Custom Qty') },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setBarcodePrintMode(m.id as any)}
                        className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                          barcodePrintMode === m.id
                            ? 'bg-pink-600 text-white border-pink-600 shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-pink-200 dark:border-slate-700 hover:bg-pink-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {barcodePrintMode === 'selected' && (
                    <div className="max-h-28 overflow-y-auto overscroll-contain p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-pink-200 dark:border-slate-800 space-y-1 text-[11px]">
                      {printableBarcodeRows.map((it) => {
                        const checked = selectedBarcodeRowIds.includes(it.rowId);
                        return (
                          <label key={it.rowId} className="flex items-center justify-between gap-2 cursor-pointer">
                            <span className="flex items-center gap-2 font-semibold truncate">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedBarcodeRowIds((prev) =>
                                    e.target.checked ? [...prev, it.rowId] : prev.filter((id) => id !== it.rowId)
                                  )
                                }
                                className="accent-pink-600"
                              />
                              <span className="truncate">{it.description}</span> (<span className="ltr-keep font-mono">{it.barcode || it.itemCode}</span>)
                            </span>
                            <span className="font-mono text-slate-500 shrink-0">{t('Qty')}: <span className="ltr-keep">{it.qty}</span></span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {barcodePrintMode === 'single' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5 font-semibold">{t('Select Product')}</label>
                        <select
                          value={barcodeTargetIdx}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            setBarcodeTargetIdx(idx);
                            setBarcodeCopies(Math.max(1, printableBarcodeRows[idx]?.qty || 1));
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        >
                          {printableBarcodeRows.map((it, i) => (
                            <option key={it.rowId + i} value={i}>
                              {it.description} ({it.qty} {t('Qty')})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10.5px] text-slate-600 dark:text-slate-400 block mb-0.5 font-semibold">{t('Label Quantity')}</label>
                        <NumericInput
                          mode="integer"
                          min={1}
                          max={200}
                          defaultOnBlur={1}
                          value={barcodeCopies}
                          onChangeValue={(v) => setBarcodeCopies(v)}
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white font-mono font-bold"
                        />
                      </div>
                    </div>
                  )}

                  {purchaseBarcodeSettingsOpen && (
                    <div className="space-y-2.5 rounded-xl border border-pink-200 dark:border-slate-800 p-2.5 bg-pink-50/40 dark:bg-slate-950/90">
                      <BarcodeSizeControlsBar
                        cfg={stickerCfg}
                        onChange={(next) => {
                          setStickerCfg(next);
                          scheduleDebouncedBarcodeLayoutSave(next, currentUser);
                        }}
                        canViewPricePoints={canViewPricePoints}
                        readOnly={!isAdmin}
                        currentUser={currentUser}
                      />
                      <ZebraMediaSettingsPanel compact branchId={selectedBranchId} currentUser={currentUser} />
                    </div>
                  )}

                  {purchaseBarcodeNotice && (
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${
                        purchaseBarcodeNotice.type === 'ok'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                          : purchaseBarcodeNotice.type === 'warn'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
                          : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {purchaseBarcodeNotice.text}
                    </div>
                  )}
                </div>

                {/* Right Column: Live Barcode Label Preview Stack (Never Hidden or Crushed) */}
                <div className="lg:col-span-5 p-3.5 flex-1 min-h-[200px] lg:min-h-0 flex flex-col bg-slate-50/70 dark:bg-slate-950/70 border-t lg:border-t-0 lg:border-s border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5 shrink-0">
                    <span>{t('Queued Labels Preview (Scroll to Inspect)')}</span>
                    <span className="font-mono font-bold text-pink-700 dark:text-pink-300 tabular-nums ltr-keep">
                      {totalLabelCount} × {stickerCfg.widthMm}×{stickerCfg.heightMm}mm
                    </span>
                  </div>
                  <div
                    ref={purchaseBarcodeStackRef}
                    dir="ltr"
                    className="flex-1 min-h-[160px] overflow-y-auto overscroll-contain bg-slate-100 dark:bg-slate-950 p-3 rounded-xl border border-pink-100 dark:border-slate-800 flex flex-col items-center gap-2.5 ltr-keep"
                  >
                    {flatStickers.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6">{t('Select at least one item above to print barcode stickers.')}</p>
                    ) : (
                      flatStickers.map((entry, idx) => (
                        <div key={entry.key} className="flex flex-col items-center gap-1 shrink-0">
                          {flatStickers.length > 1 && (
                            <span className="text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                              #{idx + 1} / {flatStickers.length}
                            </span>
                          )}
                          <UnifiedBarcodeStickerCard
                            item={entry.sticker}
                            cfg={stickerCfg}
                            canViewPricePoints={canViewPricePoints}
                          />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Compact Fixed Footer */}
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setBarcodeModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold"
                >
                  {t('Cancel')}
                </button>
                <button
                  ref={purchaseBarcodePrintBtnRef}
                  type="button"
                  disabled={totalLabelCount === 0 || purchaseBarcodePrinting}
                  onClick={async () => {
                    setPurchaseBarcodePrinting(true);
                    setPurchaseBarcodeNotice(null);
                    try {
                      recordLastUsedPrinter('barcode', {
                        printerName: purchaseZebraPrinter || barcodeProfile.printerName,
                        connectionMode: barcodeProfile.connectionMode,
                      });
                      const res = await printBarcodeBatchWithZebraFallback({
                        entries: zebraBatchEntries,
                        canViewPricePoints,
                        fallbackContainerEl: purchaseBarcodeStackRef.current,
                        jobTitle: `PurchaseBarcodes-${invoiceNumber}`,
                        printerName: purchaseZebraPrinter || barcodeProfile.printerName,
                      });
                      if (res.mode === 'zebra_zpl') {
                        const dev = res.deviceName || 'Zebra GC420t';
                        setPurchaseZebraPrinter(dev);
                        const msg = `${t('Printed')} ${res.totalLabels} ${t('label(s) via')} ${dev}.`;
                        setPurchaseBarcodeNotice({ type: 'ok', text: msg });
                        setSuccessMsg(msg);
                      } else if (res.mode === 'network_error') {
                        setPurchaseZebraPrinter(null);
                        setPurchaseBarcodeNotice({
                          type: 'err',
                          text: t(
                            res.error || 'Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.'
                          ),
                        });
                      } else {
                        setPurchaseZebraPrinter(null);
                        const dev = res.deviceName || barcodeProfile.printerName || 'Zebra GC420t';
                        const msg = `${t('Opened print for')} ${res.totalLabels} ${t('label(s) on')} ${dev}.`;
                        setPurchaseBarcodeNotice({ type: 'ok', text: msg });
                        setSuccessMsg(msg);
                      }
                    } catch (err: any) {
                      setPurchaseBarcodeNotice({
                        type: 'err',
                        text: err?.message || t('Failed to print barcode labels. Check Zebra Browser Print connection.'),
                      });
                    } finally {
                      setPurchaseBarcodePrinting(false);
                    }
                  }}
                  className="px-4 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                >
                  <Printer className="w-3.5 h-3.5" /> {purchaseBarcodePrinting ? t('Printing...') : `${t('Print Labels')} (${totalLabelCount})`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {rowQuickSticker && (
        <QuickUnifiedBarcodeModal
          item={rowQuickSticker.item}
          defaultCopies={rowQuickSticker.copies}
          canViewPricePoints={canViewPricePoints}
          currentUser={currentUser}
          onClose={() => setRowQuickSticker(null)}
        />
      )}

      {/* GRID ROW ADD NEW COLOR MODAL */}
      {gridColorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = gridColorModal.value.trim();
              if (!clean) return;
              erpStore.addMobileColor(clean, currentUser.name, currentUser.role);
              updateRowField(gridColorModal.rowIdx, { color: clean });
              setGridColorModal(null);
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-3 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('+ Add New Color / Name')}</h3>
              <button type="button" onClick={() => setGridColorModal(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Color Name')} *</label>
              <input
                type="text"
                autoFocus={typeof window === 'undefined' || window.innerWidth >= 768}
                required
                value={gridColorModal.value}
                onChange={(e) => setGridColorModal({ ...gridColorModal, value: e.target.value })}
                placeholder={t('e.g. Desert Titanium, Mint Green...')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-400 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setGridColorModal(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black">
                {t('Save Color')}
              </button>
            </div>
          </form>
        </div>
      )}
      {detailsModalTarget && (
        <ProductStockDetailsModal
          itemId={detailsModalTarget.itemId}
          module={detailsModalTarget.module}
          currentUser={currentUser}
          branchFilter={selectedBranchId}
          initialTab="purchases"
          readOnly={detailsModalTarget.readOnly ?? true}
          onClose={() => setDetailsModalTarget(null)}
        />
      )}

      <CancelConfirmDialog
        isOpen={purchaseCancelModalOpen}
        onConfirmYes={executeConfirmedPurchaseCancel}
        onCancelNo={() => {
          setPurchaseCancelModalOpen(false);
          setPendingCancelAction(null);
        }}
      />
    </div>
  );
};
