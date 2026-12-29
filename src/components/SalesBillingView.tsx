import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import { addMoney, calcInvoiceTotals, calcLineTotal, mulMoney, roundMoney, subMoney } from '../utils/moneyMath';
import { calculateTotalPiecesFromBoxes, normalizePiecesPerBox, splitPiecesToBoxesAndLoose } from '../utils/boxPieceMath';
import {
  Barcode,
  Search,
  Plus,
  Trash2,
  Printer,
  PauseCircle,
  PlayCircle,
  Ban,
  ShieldAlert,
  CheckCircle2,
  Power,
  X,
  UserCheck,
  ArrowLeft,
  Eye,
  EyeOff,
  FilePlus2,
  Edit3,
  Undo2,
  ListChecks,
  History,
  UserPlus,
  Lock,
  Truck,
  Camera,
  Wrench,
  Copy,
  Check,
  Smartphone,
  AlertTriangle,
  Save,
  Calendar,
  Clock,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  EmployeeUser,
  SalesInvoice,
  LineItem,
  TransactionType,
  InvoiceFormatType,
  PaymentMethod,
  CurrencyCode,
  CardTipRecipientType,
  Party,
  FastSearchProduct,
  StockBatch,
  RecordCategory,
  NoStockTargetCategory,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import {
  isAdminRole,
  isReadOnlySupervisor,
  isSuperAdmin,
  encodeCostCode,
  normalizeDisplayedPriceCode,
  canEditSellingPrice,
  canViewInvoiceProfitPolicy,
} from '../services/security';
import { resolveTranslatedName, getEffectiveLocalLang } from '../services/autoTranslate';
import { InvoiceCopyMode, InvoiceModal } from './InvoiceModal';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import { NumericInput } from './NumericInput';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { CostVisibilityToggleButton } from './CostVisibilityControls';
import { CancelConfirmDialog } from './CancelConfirmDialog';
import { useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';
import { WarrantyField } from './WarrantyField';
import {
  getQatarTodayYmd,
  getQatarTimeString,
  getQatarYear,
  shiftYmdDate,
  isSameQatarDate,
  getRecordQatarDateKey,
  formatInvoiceTimestamp,
  formatInvoiceTimeOnly,
} from '../utils/qatarDate';
import { useShopTodayYmd } from '../hooks/useShopToday';
import { useLanguage } from '../i18n/LanguageContext';
import {
  QuickUnifiedBarcodeModal,
  buildUnifiedStickerItem,
  UnifiedStickerItem,
} from './UnifiedBarcodeSticker';
import {
  isGeneralAccessoryItem,
  isNoStockServiceCategory,
  isStrictSaleInCategory,
  normalizeRecordCategory,
  resolveLineItemCategory,
  resolveNoStockTargetCategory,
} from '../utils/categoryIsolation';
import {
  cleanDisplayColor,
  formatProductDisplayName,
  formatRamStorage,
  parseRamStorage,
} from '../utils/productSpecFormat';
import { useErpShortcutListener } from '../utils/keyboardShortcuts';
import { getErpKeyBtnClass } from '../utils/erpToolbarTheme';
import { normalizeCurrencyCode } from '../utils/countryRules';

interface SalesBillingViewProps {
  currentUser: EmployeeUser;
  initialDepartment?: TransactionType;
  categoryScope?: 'all' | 'mobile' | 'watch' | 'service';
  onNavigateModule?: (mod: any) => void;
  onBack?: () => void;
  hideInlineBack?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onEntryLockChange?: (locked: boolean) => void;
}

export const SalesBillingView: React.FC<SalesBillingViewProps> = ({
  currentUser,
  initialDepartment = 'mobile',
  categoryScope = 'all',
  onNavigateModule,
  onBack,
  hideInlineBack = false,
  onDirtyChange,
  onEntryLockChange,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canToggleSales = isAdminRole(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);
  const effectiveLocalLang = getEffectiveLocalLang(erpStore.settings.secondaryPrintLang);
  const allowManualPrice = canEditSellingPrice(
    currentUser,
    erpStore.settings.allowManualSellingPrice !== false,
    erpStore.settings.fixedSellingPriceEnabled,
    'pos'
  );
  const canSeeItemWiseProfit = canViewInvoiceProfitPolicy(
    currentUser,
    erpStore.settings.hideProfitFromStaff,
    erpStore.customRoles
  );
  const canSeePricePoints = erpStore.canViewPricePoints(currentUser);
  const canSeeSellingPrice = erpStore.canViewSellingPrice(currentUser);
  const cardEnabled = erpStore.settings.cardPaymentEnabled !== false;
  const minProfitQar = erpStore.settings.minProfitQar ?? 1;
  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const lockedUserBranch = !isAdmin ? erpStore.getLockedBranchIdForUser(currentUser) : null;
  const effectiveBranch = lockedUserBranch || erpStore.openedBranchId || erpStore.activeBranchId;
  const historyBranchScope = lockedUserBranch
    ? lockedUserBranch
    : effectiveBranch === 'ALL'
    ? 'ALL'
    : erpStore.resolveCanonicalBranchId(effectiveBranch);
  const activeBranchId = lockedUserBranch
    ? lockedUserBranch
    : effectiveBranch === 'ALL'
    ? erpStore.getDefaultBranchId(currentUser.branchId)
    : erpStore.resolveCanonicalBranchId(effectiveBranch);
  const vatEnabled = erpStore.settings.vatEnabled !== false;
  const discountEnabled = erpStore.settings.discountEnabled !== false;
  const imeiTrackingEnabled = erpStore.settings.imeiTrackingEnabled !== false;
  const singleImeiMode = erpStore.settings.singleImeiMode !== false;
  const mobileColorEnabled = erpStore.settings.mobileColorEnabled !== false;

  const isLockedScope = categoryScope !== 'all';
  const resolvedInitialDept: TransactionType =
    categoryScope === 'watch'
      ? 'watch'
      : categoryScope === 'service'
      ? 'service'
      : categoryScope === 'mobile'
      ? 'mobile'
      : initialDepartment === 'accessory'
      ? 'service'
      : initialDepartment;

  const [tab, setTab] = useState<'pos' | 'held' | 'history'>('pos');
  const [department, setDepartment] = useState<TransactionType>(resolvedInitialDept);
  const [deptFilter, setDeptFilter] = useState<'all' | 'mobile' | 'watch' | 'general_accessories' | 'service' | 'no_stock_service'>(
    isLockedScope ? categoryScope : 'all'
  );
  const [historyCategoryFilter, setHistoryCategoryFilter] = useState<'all' | 'mobile' | 'watch' | 'service' | 'general_accessories'>(
    categoryScope
  );
  const effectiveCategoryScope: 'all' | 'mobile' | 'watch' | 'service' = isLockedScope
    ? categoryScope
    : deptFilter === 'no_stock_service' || deptFilter === 'general_accessories'
    ? 'all'
    : deptFilter;

  const itemMatchesScope = (
    itemType?: string,
    isNoStock?: boolean,
    scope = effectiveCategoryScope,
    recordCategory?: RecordCategory,
    noStockTargetCategory?: NoStockTargetCategory
  ): boolean => {
    if (scope === 'all') return true;
    if (isNoStock) {
      const target = resolveNoStockTargetCategory({
        noStockTargetCategory,
        recordCategory,
      });
      if (scope === 'mobile') return target === 'mobile' || target === 'normal';
      if (scope === 'watch') return target === 'watch' || target === 'normal';
      if (scope === 'service') return target === 'repairing';
      return true;
    }
    if (scope === 'mobile') return itemType === 'mobile';
    if (scope === 'watch') return itemType === 'watch';
    if (scope === 'service') {
      if (recordCategory === 'general_accessories' || itemType === 'accessory') return false;
      return itemType === 'service';
    }
    return true;
  };

  const invoiceMatchesScope = (inv: SalesInvoice, scope: 'all' | 'mobile' | 'watch' | 'service'): boolean => {
    return isStrictSaleInCategory(inv, scope, erpStore.buildCategoryCatalogLookup());
  };

  const [invoiceFormat, setInvoiceFormat] = useState<InvoiceFormatType>(
    resolvedInitialDept === 'mobile'
      ? 'mobile'
      : resolvedInitialDept === 'watch'
      ? 'watch'
      : resolvedInitialDept === 'service'
      ? 'service'
      : 'normal'
  );
  const currency: CurrencyCode = normalizeCurrencyCode(erpStore.settings?.currency);
  const [scanInput, setScanInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);

  const { isCostRevealed, requestToggleCost } = useCostVisibility();
  const canRevealCost = isCostRevealed;

  const [customerId, setCustomerId] = useState('party-cash');
  const [customerName, setCustomerName] = useState('Cash Sale');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');

  const [newCustomerModal, setNewCustomerModal] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');

  const [itemsModalOpen, setItemsModalOpen] = useState(false);
  const [itemsModalFilter, setItemsModalFilter] = useState('');

  const [cart, setCart] = useState<LineItem[]>([]);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(0);
  const [undoStack, setUndoStack] = useState<LineItem[][]>([]);
  const [globalDiscount, setGlobalDiscount] = useState(0);
  const [applyVat, setApplyVat] = useState(
    () => erpStore.settings.vatEnabled !== false && Number(erpStore.settings.taxRatePercent ?? 0) > 0
  );
  useEffect(() => {
    setApplyVat(
      erpStore.settings.vatEnabled !== false && Number(erpStore.settings.taxRatePercent ?? 0) > 0
    );
  }, [erpStore.settings.vatEnabled, erpStore.settings.taxRatePercent]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [splitCash, setSplitCash] = useState(0);
  const [splitCard, setSplitCard] = useState(0);
  const [splitBank, setSplitBank] = useState(0);
  const [notes, setNotes] = useState('');

  const [confirmPostModal, setConfirmPostModal] = useState<{ open: boolean; passwordOverride?: string; lossReason?: string }>({ open: false });
  const [printPromptInvoice, setPrintPromptInvoice] = useState<SalesInvoice | null>(null);
  const [isPosting, setIsPosting] = useState(false);

  const [historySearch, setHistorySearch] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState<SalesInvoice | null>(null);
  const [quickPrintInvoice, setQuickPrintInvoice] = useState<SalesInvoice | null>(null);
  const [quickPrintCopyMode, setQuickPrintCopyMode] = useState<InvoiceCopyMode | undefined>(undefined);
  const [previewFormatOverride, setPreviewFormatOverride] = useState<'a4' | 'half' | 'warranty_a4' | 'thermal80' | 'thermal58' | undefined>(undefined);
  const [lastPostedInvoice, setLastPostedInvoice] = useState<SalesInvoice | null>(null);
  const [justFinalizedInvoice, setJustFinalizedInvoice] = useState<SalesInvoice | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [authModal, setAuthModal] = useState<{
    open: boolean;
    mode: 'loss_sale' | 'cancel_invoice' | 'imei_override';
    targetSaleId?: string;
    message?: string;
  }>({ open: false, mode: 'loss_sale' });
  const cancelInvoiceInFlightRef = useRef(false);
  const [belowCostModal, setBelowCostModal] = useState<{
    rowIdx: number;
    itemName: string;
    unit: string;
    enteredPrice: number;
    costPrice: number;
    restorePrice: number;
    trigger: 'enter' | 'blur' | 'save';
  } | null>(null);
  const belowCostModalOpenRef = useRef(false);
  const belowCostNoBtnRef = useRef<HTMLButtonElement>(null);
  const belowCostYesBtnRef = useRef<HTMLButtonElement>(null);
  const priceBeforeFocusRef = useRef<Map<number, { itemId: string; price: number }>>(new Map());
  const adminBelowCostApprovedRef = useRef<Map<number, { itemId: string; price: number }>>(new Map());
  const [adminPassword, setAdminPassword] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [lineImeiScanIdx, setLineImeiScanIdx] = useState<number | null>(null);
  const [historyLimit, setHistoryLimit] = useState(40);

  // Assign Driver Collection Task modal state
  const [assignDriverInvoice, setAssignDriverInvoice] = useState<SalesInvoice | null>(null);
  const [driverTaskDriverId, setDriverTaskDriverId] = useState('');
  const [driverTaskAmount, setDriverTaskAmount] = useState('');
  const [driverTaskNotes, setDriverTaskNotes] = useState('');

  const [selectedNoStockServiceId, setSelectedNoStockServiceId] = useState('');
  const [detailsModalTarget, setDetailsModalTarget] = useState<{
    itemId: string;
    module: 'mobile' | 'watch' | 'accessory';
    initialTab?: 'overview' | 'purchases' | 'edit';
    readOnly?: boolean;
  } | null>(null);
  const [cardManualNetInput, setCardManualNetInput] = useState('');
  const [cardAdjustmentReason, setCardAdjustmentReason] = useState('');
  const [cardOverridePassword, setCardOverridePassword] = useState('');
  const [cardTipsRecipientType, setCardTipsRecipientType] = useState<CardTipRecipientType>('driver');
  const [cardTipsRecipientName, setCardTipsRecipientName] = useState('');
  const [cardTipsAmountInput, setCardTipsAmountInput] = useState('');
  const liveTodayYmd = useShopTodayYmd();
  const liveYesterdayYmd = shiftYmdDate(liveTodayYmd, -1);
  const prevLiveTodayRef = useRef(liveTodayYmd);
  const [historyDateMode, setHistoryDateMode] = useState<'today' | 'yesterday' | 'day' | 'all'>('today');
  const [historySelectedDate, setHistorySelectedDate] = useState<string>(liveTodayYmd);
  const [sideHistoryQuery, setSideHistoryQuery] = useState('');

  useEffect(() => {
    const prev = prevLiveTodayRef.current;
    if (prev !== liveTodayYmd) {
      prevLiveTodayRef.current = liveTodayYmd;
      if (historyDateMode === 'today' || historySelectedDate === prev) {
        setHistorySelectedDate(liveTodayYmd);
      }
    }
  }, [liveTodayYmd, historyDateMode, historySelectedDate]);

  const activeHistoryDateKey =
    historyDateMode === 'all'
      ? ''
      : historyDateMode === 'today'
      ? liveTodayYmd
      : historyDateMode === 'yesterday'
      ? liveYesterdayYmd
      : historySelectedDate || liveTodayYmd;

  const selectHistoryDay = (ymd: string) => {
    const clean = ymd || liveTodayYmd;
    setHistorySelectedDate(clean);
    setHistoryLimit(40);
    if (clean === liveTodayYmd) setHistoryDateMode('today');
    else if (clean === liveYesterdayYmd) setHistoryDateMode('yesterday');
    else setHistoryDateMode('day');
  };

  const stepHistoryDay = (delta: number) => {
    const base = activeHistoryDateKey || liveTodayYmd;
    selectHistoryDay(shiftYmdDate(base, delta));
  };
  const createLockedPlaceholderInvoice = (): SalesInvoice => ({
    id: 'view-only-initial',
    branchId: activeBranchId,
    type: initialDepartment,
    invoiceNumber: `${erpStore.settings.invoicePrefix || 'INV'}-${getQatarYear()}-0000`,
    saleDate: getQatarTodayYmd(),
    saleTime: '',
    customerId: 'party-cash',
    customerName: 'Select F5 New to Create Bill',
    items: [],
    subtotal: 0,
    discount: 0,
    tax: 0,
    grandTotal: 0,
    paidAmount: 0,
    balance: 0,
    paymentMethod: 'cash',
    currency,
    exchangeRate: 1,
    baseAmountQar: 0,
    status: 'posted',
    isFinalized: true,
    createdBy: currentUser.id,
    employeeName: currentUser.name,
    createdAt: new Date().toISOString(),
  });

  const [loadedInvoice, setLoadedInvoice] = useState<SalesInvoice | null>(() => createLockedPlaceholderInvoice());
  const [recheckInvoice, setRecheckInvoice] = useState<SalesInvoice | null>(null);
  const [verifiedEditPassword, setVerifiedEditPassword] = useState<string>('');
  const prevBranchScopeRef = useRef<string>(historyBranchScope);
  const isBranchScopeTransition = prevBranchScopeRef.current !== historyBranchScope;

  // Immediately clear any loaded, edited, held, or last-printed bill state when switching branches
  // so a previous branch's bill NEVER appears or leaks its branchId into another branch.
  useEffect(() => {
    if (prevBranchScopeRef.current === historyBranchScope) return;
    prevBranchScopeRef.current = historyBranchScope;
    setLoadedInvoice(createLockedPlaceholderInvoice());
    setRecheckInvoice(null);
    setVerifiedEditPassword('');
    setLastPostedInvoice(null);
    setJustFinalizedInvoice(null);
    setPreviewInvoice(null);
    setQuickPrintInvoice(null);
    setPrintPromptInvoice(null);
    setAssignDriverInvoice(null);
    setCart([]);
    setSelectedRowIdx(0);
    setUndoStack([]);
    setGlobalDiscount(0);
    setPaidAmountInput('');
    setSplitCash(0);
    setSplitCard(0);
    setSplitBank(0);
    setCardManualNetInput('');
    setCardAdjustmentReason('');
    setCardOverridePassword('');
    setNotes('');
    setCustomerId('party-cash');
    setCustomerName('Cash Sale');
    setCustomerPhone('');
    setCustomerAddress('');
    setImeiPopupState(null);
    setImeiScanForModal(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyBranchScope, activeBranchId]);

  const [editAuthModal, setEditAuthModal] = useState<{ open: boolean; targetInvoice: SalesInvoice | null }>({
    open: false,
    targetInvoice: null,
  });
  const [editAuthPassword, setEditAuthPassword] = useState('');
  const [editAuthError, setEditAuthError] = useState<string | null>(null);
  const isRealPostedLoaded = Boolean(loadedInvoice && loadedInvoice.id !== 'view-only-initial');
  const isLockedViewOnly = isReadOnly || Boolean(loadedInvoice);

  // Power-Failure Draft Auto-Save & Recovery (strictly isolated per branchId + department)
  // Protects active unsaved POS bills against sudden power cuts / browser crashes without
  // ever overwriting loaded historical invoices or Recheck edit sessions.
  const posPowerDraftKey = useMemo(
    () => `my_erp_pos_power_draft_v1_${activeBranchId || 'default'}_${department}`,
    [activeBranchId, department]
  );
  const restoredDraftKeyRef = useRef<string | null>(null);

  const clearPosPowerDraft = useCallback(
    (keyOverride?: string) => {
      try {
        window.localStorage.removeItem(keyOverride || posPowerDraftKey);
      } catch {
        // Ignore storage errors
      }
    },
    [posPowerDraftKey]
  );

  // Auto-recover unfinished POS draft on open / branch switch (never for read-only, loaded, or Recheck bills)
  useEffect(() => {
    if (isBranchScopeTransition) return;
    if (isReadOnly || !activeBranchId) return;
    if (isRealPostedLoaded || Boolean(recheckInvoice)) return;
    if (restoredDraftKeyRef.current === posPowerDraftKey) return;

    restoredDraftKeyRef.current = posPowerDraftKey;
    if (cart.length > 0) return;

    try {
      const raw = window.localStorage.getItem(posPowerDraftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (
        !parsed ||
        parsed.branchId !== activeBranchId ||
        parsed.department !== department ||
        !Array.isArray(parsed.cart) ||
        parsed.cart.length === 0
      ) {
        return;
      }

      const validPaymentMethods: PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'credit', 'split'];
      const validFormats: InvoiceFormatType[] = ['normal', 'vat', 'mobile', 'watch', 'service', 'warranty_a4'];
      const restoredPaymentMethod: PaymentMethod = validPaymentMethods.includes(parsed.paymentMethod)
        ? !cardEnabled && parsed.paymentMethod === 'card'
          ? 'cash'
          : parsed.paymentMethod
        : 'cash';

      setLoadedInvoice(null);
      setRecheckInvoice(null);
      setVerifiedEditPassword('');
      setJustFinalizedInvoice(null);
      setCart(parsed.cart as LineItem[]);
      setSelectedRowIdx(0);
      setCustomerId(typeof parsed.customerId === 'string' && parsed.customerId ? parsed.customerId : 'party-cash');
      setCustomerName(typeof parsed.customerName === 'string' && parsed.customerName ? parsed.customerName : 'Cash Sale');
      setCustomerPhone(typeof parsed.customerPhone === 'string' ? parsed.customerPhone : '');
      setCustomerAddress(typeof parsed.customerAddress === 'string' ? parsed.customerAddress : '');
      setGlobalDiscount(Number.isFinite(Number(parsed.globalDiscount)) ? Math.max(0, Number(parsed.globalDiscount)) : 0);
      if (typeof parsed.applyVat === 'boolean') setApplyVat(parsed.applyVat);
      if (validFormats.includes(parsed.invoiceFormat)) setInvoiceFormat(parsed.invoiceFormat);
      setPaymentMethod(restoredPaymentMethod);
      setPaidAmountInput(typeof parsed.paidAmountInput === 'string' ? parsed.paidAmountInput : '');
      setSplitCash(Number.isFinite(Number(parsed.splitCash)) ? Number(parsed.splitCash) : 0);
      setSplitCard(cardEnabled && Number.isFinite(Number(parsed.splitCard)) ? Number(parsed.splitCard) : 0);
      setSplitBank(Number.isFinite(Number(parsed.splitBank)) ? Number(parsed.splitBank) : 0);
      setCardManualNetInput(typeof parsed.cardManualNetInput === 'string' ? parsed.cardManualNetInput : '');
      setCardAdjustmentReason(typeof parsed.cardAdjustmentReason === 'string' ? parsed.cardAdjustmentReason : '');
      if (parsed.cardTipsRecipientType === 'driver' || parsed.cardTipsRecipientType === 'staff') {
        setCardTipsRecipientType(parsed.cardTipsRecipientType);
      }
      setCardTipsRecipientName(typeof parsed.cardTipsRecipientName === 'string' ? parsed.cardTipsRecipientName : '');
      setCardTipsAmountInput(typeof parsed.cardTipsAmountInput === 'string' ? parsed.cardTipsAmountInput : '');
      setNotes(typeof parsed.notes === 'string' ? parsed.notes : '');
      setTab('pos');
      setErrorMsg(null);
      setSuccessMsg(
        t('Power-failure draft recovered automatically ({count} item(s)) — review and complete or press F5 New to clear.', {
          count: parsed.cart.length,
        })
      );
    } catch {
      // Corrupt draft JSON — ignore safely without disrupting POS
    }
  }, [
    isBranchScopeTransition,
    isReadOnly,
    activeBranchId,
    department,
    posPowerDraftKey,
    isRealPostedLoaded,
    recheckInvoice,
    cart.length,
    cardEnabled,
    t,
  ]);

  // Continuously save active unsaved POS bill draft to localStorage on every change
  useEffect(() => {
    if (isBranchScopeTransition) return;
    if (isReadOnly || !activeBranchId) return;
    // Never save or overwrite draft when viewing a locked/loaded bill or editing a Recheck invoice
    if (loadedInvoice || recheckInvoice) return;
    if (restoredDraftKeyRef.current !== posPowerDraftKey) return;

    if (cart.length === 0) {
      clearPosPowerDraft(posPowerDraftKey);
      return;
    }

    try {
      const draftPayload = {
        version: 1,
        branchId: activeBranchId,
        department,
        invoiceFormat,
        savedAt: new Date().toISOString(),
        cart,
        customerId,
        customerName,
        customerPhone,
        customerAddress,
        globalDiscount,
        applyVat,
        paymentMethod,
        paidAmountInput,
        splitCash,
        splitCard,
        splitBank,
        cardManualNetInput,
        cardAdjustmentReason,
        cardTipsRecipientType,
        cardTipsRecipientName,
        cardTipsAmountInput,
        notes,
      };
      window.localStorage.setItem(posPowerDraftKey, JSON.stringify(draftPayload));
    } catch {
      // Ignore storage quota/availability errors so billing never stalls
    }
  }, [
    isBranchScopeTransition,
    isReadOnly,
    activeBranchId,
    department,
    posPowerDraftKey,
    loadedInvoice,
    recheckInvoice,
    invoiceFormat,
    cart,
    customerId,
    customerName,
    customerPhone,
    customerAddress,
    globalDiscount,
    applyVat,
    paymentMethod,
    paidAmountInput,
    splitCash,
    splitCard,
    splitBank,
    cardManualNetInput,
    cardAdjustmentReason,
    cardTipsRecipientType,
    cardTipsRecipientName,
    cardTipsAmountInput,
    notes,
    clearPosPowerDraft,
  ]);
  const loadedInvoiceReturnSummary =
    isRealPostedLoaded && loadedInvoice ? erpStore.getReturnedQtySummaryForSale(loadedInvoice) : null;
  const isLoadedInvoiceReturned = Boolean(
    loadedInvoiceReturnSummary && loadedInvoiceReturnSummary.totalReturnedQty > 0
  );
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [copiedBarcodeKey, setCopiedBarcodeKey] = useState<string | null>(null);
  const [quickBarcodeTarget, setQuickBarcodeTarget] = useState<{ item: UnifiedStickerItem; copies: number } | null>(null);
  const [batchPickerState, setBatchPickerState] = useState<{
    fp: FastSearchProduct;
    focusQtyAfterAdd: boolean;
    replaceRowIdx?: number;
  } | null>(null);

  // Mobile Warranty IMEI Pop-Up settings & state (strictly for mobile warranty, never barcode scan)
  const [imeiPopupEnabled, setImeiPopupEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('my_erp_pos_imei_popup_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [imeiPopupAutoClose, setImeiPopupAutoClose] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('my_erp_pos_imei_auto_close') !== 'false';
    } catch {
      return true;
    }
  });
  const [imeiPopupState, setImeiPopupState] = useState<{
    rowIdx: number;
    imei1: string;
    imei2: string;
  } | null>(null);
  const [imeiScanForModal, setImeiScanForModal] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem('my_erp_pos_imei_popup_enabled', imeiPopupEnabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, [imeiPopupEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem('my_erp_pos_imei_auto_close', imeiPopupAutoClose ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, [imeiPopupAutoClose]);

  useEffect(() => {
    if (!cardEnabled) {
      if (paymentMethod === 'card') setPaymentMethod('cash');
      if (splitCard !== 0) setSplitCard(0);
    }
  }, [cardEnabled, paymentMethod, splitCard]);

  const isDesktopPosLock = tab === 'pos';

  const scanRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileScanRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const imeiPopupInputRef = useRef<HTMLInputElement>(null);
  const lastEntryModeRef = useRef<'scan' | 'search'>('scan');
  const scanAutoLookupTimerRef = useRef<number | null>(null);
  const lastAutoScanHandledAtRef = useRef<number>(0);
  const imeiAutoReturnTimerRef = useRef<number | null>(null);
  const imeiBurstRef = useRef<{ rowIdx: number; startedAt: number; startLen: number }>({
    rowIdx: -1,
    startedAt: 0,
    startLen: 0,
  });

  useEffect(() => {
    return () => {
      if (scanAutoLookupTimerRef.current) window.clearTimeout(scanAutoLookupTimerRef.current);
      if (imeiAutoReturnTimerRef.current) window.clearTimeout(imeiAutoReturnTimerRef.current);
    };
  }, []);

  const getVisibleSearchInput = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return mobileSearchRef.current || searchRef.current;
    }
    return searchRef.current || mobileSearchRef.current;
  };

  const getVisibleScanInput = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return mobileScanRef.current || scanRef.current;
    }
    return scanRef.current || mobileScanRef.current;
  };

  const focusScanBarcodeInput = () => {
    lastEntryModeRef.current = 'scan';
    setTimeout(() => {
      const scanEl = getVisibleScanInput();
      if (!scanEl) return;
      scanEl.scrollIntoView({ block: 'nearest' });
      scanEl.focus();
      scanEl.select();
    }, 20);
  };

  const focusVisibleSearchInput = () => {
    const el = getVisibleSearchInput();
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus();
  };
  const posCellRefs = useRef<Record<string, HTMLInputElement | HTMLSelectElement | null>>({});

  const getVisibleRowCell = (field: 'warranty' | 'qty' | 'price' | 'imei1' | 'imei2', idx: number) => {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    if (isMobile) {
      return posCellRefs.current[`mob-${field}-${idx}`] || posCellRefs.current[`${field}-${idx}`] || null;
    }
    return posCellRefs.current[`${field}-${idx}`] || posCellRefs.current[`mob-${field}-${idx}`] || null;
  };
  const dropdownClickTimerRef = useRef<number | null>(null);
  const keydownHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const [dropdownCoords, setDropdownCoords] = useState<{
    top: number;
    left: number;
    width: number;
    placeAbove: boolean;
  } | null>(null);

  const updateDropdownPosition = useCallback(() => {
    const el = searchRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceBelow < 270 && rect.top > 220;
    const desiredWidth = Math.max(rect.width, Math.min(520, window.innerWidth - 24));
    const maxLeft = Math.max(12, window.innerWidth - desiredWidth - 12);
    setDropdownCoords({
      top: placeAbove ? Math.max(12, rect.top - 6) : Math.min(window.innerHeight - 12, rect.bottom + 4),
      left: Math.min(Math.max(12, rect.left), maxLeft),
      width: desiredWidth,
      placeAbove,
    });
  }, []);

  useEffect(() => {
    if (!searchDropdownOpen || !searchQuery.trim()) {
      setDropdownCoords(null);
      return;
    }
    updateDropdownPosition();
    const scrollEl = tableScrollRef.current;
    window.addEventListener('resize', updateDropdownPosition);
    window.addEventListener('scroll', updateDropdownPosition, true);
    scrollEl?.addEventListener('scroll', updateDropdownPosition);
    return () => {
      window.removeEventListener('resize', updateDropdownPosition);
      window.removeEventListener('scroll', updateDropdownPosition, true);
      scrollEl?.removeEventListener('scroll', updateDropdownPosition);
    };
  }, [searchDropdownOpen, searchQuery, updateDropdownPosition, cart.length]);

  const isTouchOrMobileViewport = () => {
    if (typeof window === 'undefined') return false;
    const isNarrow = window.innerWidth < 768;
    const isCoarseTouch =
      window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth < 1024);
    return isNarrow || isCoarseTouch;
  };

  useEffect(() => {
    if (!isLockedViewOnly && !isTouchOrMobileViewport()) {
      scanRef.current?.focus();
    }
  }, [tab, isLockedViewOnly]);

  const isSalesDirty =
    !loadedInvoice &&
    (cart.length > 0 ||
      Boolean(notes.trim()) ||
      Number(paidAmountInput || 0) > 0 ||
      Boolean(cardAdjustmentReason.trim()));

  const isQuickCustomerDirty =
    newCustomerModal &&
    Boolean(newCustName.trim() || newCustPhone.trim() || newCustAddress.trim());

  const { requestClose: requestCloseNewCustomerModal } = useDirtyCloseGuard({
    isOpen: newCustomerModal,
    isDirty: isQuickCustomerDirty,
    onClose: () => {
      setNewCustomerModal(false);
      setNewCustName('');
      setNewCustPhone('');
      setNewCustAddress('');
    },
  });

  useEffect(() => {
    onDirtyChange?.(isSalesDirty || isQuickCustomerDirty);
    return () => onDirtyChange?.(false);
  }, [isSalesDirty, isQuickCustomerDirty, onDirtyChange]);

  useEffect(() => {
    onEntryLockChange?.(!isLockedViewOnly);
    return () => onEntryLockChange?.(false);
  }, [isLockedViewOnly, onEntryLockChange]);

  const customers = erpStore.getBranchCustomers(activeBranchId);

  const qtyTotal = cart.reduce((s, item) => s + (item.quantity || 0), 0);
  const lineGrossTotal = cart.reduce(
    (s, item) => addMoney(s, mulMoney(item.quantity || 0, item.unitPrice || 0)),
    0
  );
  const lineDiscountsTotal = discountEnabled
    ? cart.reduce((s, item) => addMoney(s, Math.max(0, Number(item.discount || 0))), 0)
    : 0;
  const effectiveGlobalDiscount = discountEnabled && loadedInvoice
    ? roundMoney(Math.max(0, Number(globalDiscount) || 0))
    : 0;
  const vatRate =
    vatEnabled && (invoiceFormat === 'vat' || applyVat)
      ? Math.max(0, Number(erpStore.settings.taxRatePercent ?? 0))
      : 0;
  const canonicalCartTotals = calcInvoiceTotals({
    items: cart.map((item) => ({
      quantity: item.quantity || 0,
      unitPrice: item.unitPrice || 0,
      discount: discountEnabled ? Math.max(0, Number(item.discount || 0)) : 0,
    })),
    globalDiscount: effectiveGlobalDiscount,
    discountEnabled,
    vatEnabled,
    vatRate,
  });
  const subtotal = canonicalCartTotals.subtotal;
  const netDiscountTotal = addMoney(lineDiscountsTotal, canonicalCartTotals.discount);
  const taxable = canonicalCartTotals.taxable;
  const tax = canonicalCartTotals.tax;
  const grandTotal = canonicalCartTotals.grandTotal;
  const hasCashInput = paidAmountInput.trim() !== '';
  const receivedAmount =
    paymentMethod === 'credit'
      ? 0
      : paymentMethod === 'split'
      ? addMoney(splitCash, splitCard, splitBank)
      : paymentMethod === 'cash'
      ? hasCashInput
        ? roundMoney(Math.max(0, Number(paidAmountInput) || 0))
        : 0
      : paidAmountInput === ''
      ? grandTotal
      : roundMoney(Math.max(0, Number(paidAmountInput) || 0));
  const returnChange =
    paymentMethod === 'cash'
      ? Math.max(0, subMoney(receivedAmount, grandTotal))
      : 0;
  const paidAmount = roundMoney(Math.min(grandTotal, receivedAmount));
  const balance = Math.max(0, subMoney(grandTotal, paidAmount));

  const cardGrossPreview = paymentMethod === 'card'
    ? paidAmount
    : paymentMethod === 'split' && splitCard > 0
    ? splitCard
    : 0;
  const parsedCardTipsAmount =
    cardTipsAmountInput.trim() !== '' && !isNaN(Number(cardTipsAmountInput))
      ? Math.max(0, Number(cardTipsAmountInput))
      : 0;
  const parsedManualCardNet =
    cardManualNetInput.trim() !== '' && !isNaN(Number(cardManualNetInput))
      ? Number(cardManualNetInput)
      : undefined;
  const cardSettlementPreview = erpStore.calculateCardSettlement(
    cardGrossPreview,
    parsedManualCardNet,
    parsedCardTipsAmount
  );

  const openDetailsForProduct = (
    itemId: string,
    itemType?: string,
    isNoStockService?: boolean,
    initialTab: 'overview' | 'purchases' | 'edit' = 'purchases',
    readOnly = true
  ) => {
    if (isNoStockService || !itemId) return;
    const mod: 'mobile' | 'watch' | 'accessory' =
      itemType === 'mobile' ? 'mobile' : itemType === 'watch' ? 'watch' : 'accessory';
    const resolvedTab =
      readOnly || (initialTab === 'edit' && isReadOnlySupervisor(currentUser.role))
        ? initialTab === 'edit'
          ? 'purchases'
          : initialTab
        : initialTab;
    setDetailsModalTarget({ itemId, module: mod, initialTab: resolvedTab, readOnly });
  };

  const copyBarcodeValue = (code: string, key: string) => {
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedBarcodeKey(key);
    window.setTimeout(() => {
      setCopiedBarcodeKey((prev) => (prev === key ? null : prev));
    }, 1200);
  };

  const openBarcodeForCartItem = (item: LineItem) => {
    const targetBranch =
      loadedInvoice?.branchId && loadedInvoice.branchId !== 'ALL'
        ? loadedInvoice.branchId
        : activeBranchId;
    const liveResolved = erpStore.resolveLivePriceCodeForLineItem(item, targetBranch);
    const prod =
      liveResolved.matchedMaster ||
      erpStore.mobilePhones.find((m) => !m.isDeleted && erpStore.isSameBranch(m.branchId, targetBranch) && m.id === item.itemId) ||
      erpStore.watches.find((w) => !w.isDeleted && erpStore.isSameBranch(w.branchId, targetBranch) && w.id === item.itemId) ||
      erpStore.accessories.find((a) => !a.isDeleted && erpStore.isSameBranch(a.branchId, targetBranch) && a.id === item.itemId);
    const itemBcSet = new Set(
      [item.batchBarcode, item.barcode, (prod as any)?.barcode]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const matchingBatches = erpStore.stockBatches.filter(
      (b) =>
        !b.isDeleted &&
        erpStore.isSameBranch(b.branchId, targetBranch) &&
        ((prod && b.itemId === (prod as any).id) ||
          (item.itemId && b.itemId === item.itemId) ||
          (item.batchId && b.id === item.batchId) ||
          (b.barcode && itemBcSet.has(String(b.barcode).trim().toLowerCase())) ||
          (b.batchBarcode && itemBcSet.has(String(b.batchBarcode).trim().toLowerCase())))
    );
    const matchedBatch =
      (item.batchId ? matchingBatches.find((b) => b.id === item.batchId) : undefined) ||
      matchingBatches.filter((b) => (b.remainingQty || 0) > 0).slice(-1)[0] ||
      matchingBatches.slice(-1)[0];
    const masterBarcodePrintPrice =
      Number((prod as any)?.barcodePrintPrice ?? matchedBatch?.barcodePrintPrice ?? 0) > 0
        ? Number((prod as any)?.barcodePrintPrice ?? matchedBatch?.barcodePrintPrice)
        : undefined;
    const masterMrp =
      Number((prod as any)?.mrp ?? 0) > 0 ? Number((prod as any)?.mrp) : undefined;
    const masterSellingPrice =
      Number((prod as any)?.sellingPrice ?? matchedBatch?.sellingPrice ?? 0) > 0
        ? Number((prod as any)?.sellingPrice ?? matchedBatch?.sellingPrice)
        : undefined;
    const lineMasterFallback =
      !masterBarcodePrintPrice && !masterMrp && !masterSellingPrice
        ? item.barcodePrintPrice ?? item.mrp ?? item.sellingPrice ?? item.unitPrice
        : undefined;
    const sticker = buildUnifiedStickerItem(
      {
        id: (prod as any)?.id || item.itemId,
        branchId: (prod as any)?.branchId || targetBranch,
        nameEn: (prod as any)?.nameEn || (prod ? `${(prod as any).brand || ''} ${(prod as any).model || ''}`.trim() : item.nameEn),
        localName: (prod as any)?.localName || (prod as any)?.nameSecondary || item.localName || item.nameSecondary,
        ram: item.ram || (prod as any)?.ram,
        storage: item.storage || (prod as any)?.storage || (prod as any)?.storageRam,
        purchasePrice: (prod as any)?.purchasePrice ?? item.purchaseCost,
        priceCode: liveResolved.priceCode || (prod as any)?.priceCode || item.priceCode || item.costCode,
        barcodePrintPrice: masterBarcodePrintPrice ?? item.barcodePrintPrice,
        mrp: masterBarcodePrintPrice ?? masterMrp,
        sellingPrice: masterSellingPrice ?? lineMasterFallback,
        barcode: item.batchBarcode || item.barcode || (prod as any)?.barcode || item.productCode,
        imei1: item.imei1 || (prod as any)?.imei1,
        itemCode: item.productCode || (prod as any)?.productCode,
        color: cleanDisplayColor(item.color) || cleanDisplayColor((prod as any)?.color) || undefined,
        warrantyPeriod: item.warranty || (prod as any)?.warrantyPeriod,
        currency,
      },
      erpStore.settings.priceCodeMapping,
      currency
    );
    setQuickBarcodeTarget({ item: sticker, copies: Math.max(1, item.quantity || 1) });
  };

  const nextInvoiceNum = `${erpStore.settings.invoicePrefix || 'INV'}-${getQatarYear()}-${String(
    erpStore.sales.length + 1
  ).padStart(4, '0')}`;

  const totalCartCost = cart.reduce((s, item) => s + (item.purchaseCost || 0) * item.quantity, 0);
  const cartCardDeduction =
    isRealPostedLoaded && loadedInvoice && !recheckInvoice
      ? erpStore.getSaleCardDeduction(loadedInvoice)
      : cardGrossPreview > 0
      ? Number(Math.max(0, cardSettlementPreview.cardTotalDeduction || 0).toFixed(2))
      : 0;
  const cartLinesGrossSum = cart.reduce((sum, it) => {
    const q = Number(it.quantity) || 0;
    const lt = Number.isFinite(Number(it.total))
      ? Number(it.total)
      : Number(it.unitPrice || 0) * q - Number(it.discount || 0);
    return sum + Math.max(0, lt);
  }, 0);
  const totalCartProfit = Number((taxable - cartCardDeduction - totalCartCost).toFixed(2));

  const pushUndoState = (snapshot: LineItem[]) => {
    setUndoStack((prev) => [snapshot.map((x) => ({ ...x })), ...prev].slice(0, 15));
  };

  const handleResetNewInvoice = () => {
    clearPosPowerDraft();
    restoredDraftKeyRef.current = posPowerDraftKey;
    if (cart.length > 0 && !loadedInvoice) pushUndoState(cart);
    setLoadedInvoice(null);
    setRecheckInvoice(null);
    setVerifiedEditPassword('');
    setJustFinalizedInvoice(null);
    setCart([]);
    setSelectedRowIdx(0);
    setGlobalDiscount(0);
    setPaidAmountInput('');
    setSplitCash(0);
    setSplitCard(0);
    setSplitBank(0);
    setCardManualNetInput('');
    setCardAdjustmentReason('');
    setCardOverridePassword('');
    setNotes('');
    setCustomerId('party-cash');
    setCustomerName('Cash Sale');
    setCustomerPhone('');
    setCustomerAddress('');
    setErrorMsg(null);
    setSuccessMsg(null);
    setImeiPopupState(null);
    setImeiScanForModal(false);
    lastEntryModeRef.current = 'scan';
    setTab('pos');
    setTimeout(() => {
      if (!isTouchOrMobileViewport()) {
        scanRef.current?.focus();
      }
    }, 30);
  };

  const loadInvoiceIntoPos = (inv: SalesInvoice) => {
    if (!erpStore.isSameBranch(inv.branchId, historyBranchScope)) {
      setErrorMsg(t('Access Denied: This invoice belongs to another branch.'));
      return;
    }
    setJustFinalizedInvoice(null);
    setRecheckInvoice(null);
    setVerifiedEditPassword('');
    setLoadedInvoice(inv);
    setDepartment(inv.type === 'accessory' ? 'service' : inv.type);
    setInvoiceFormat(inv.invoiceFormat || 'normal');
    setCustomerId(inv.customerId || 'party-cash');
    setCustomerName(inv.customerName || 'Cash Sale');
    setCustomerPhone(inv.customerPhone || '');
    setCustomerAddress(inv.customerAddress || '');
    const invBranch = inv.branchId || historyBranchScope;
    setCart(
      inv.items.map((it) => {
        const live = erpStore.resolveLivePriceCodeForLineItem(it, invBranch);
        const resolvedCode = live.priceCode || it.priceCode || it.costCode || '';
        const resolvedBarcode = erpStore.resolveBarcodeForLineItem(it, invBranch);
        return {
          ...it,
          barcode: resolvedBarcode || it.barcode,
          priceCode: resolvedCode || it.priceCode,
          costCode: resolvedCode || it.costCode,
        };
      })
    );
    setSelectedRowIdx(0);
    setUndoStack([]);
    setGlobalDiscount(inv.discount || 0);
    setApplyVat((inv.tax || 0) > 0);
    setPaymentMethod(inv.paymentMethod || 'cash');
    setPaidAmountInput(
      typeof inv.receivedAmount === 'number' && inv.receivedAmount > 0
        ? String(inv.receivedAmount)
        : inv.paidAmount
        ? String(inv.paidAmount)
        : ''
    );
    setSplitCash(inv.splitPayment?.cash || 0);
    setSplitCard(inv.splitPayment?.card || 0);
    setSplitBank(inv.splitPayment?.bankTransfer || 0);
    const loadedHasCard =
      inv.paymentMethod === 'card' ||
      (inv.paymentMethod === 'split' && Number(inv.splitPayment?.card || 0) > 0);
    setCardManualNetInput(
      loadedHasCard && typeof inv.cardNetAmount === 'number' && inv.cardNetAmount > 0 && inv.cardManualAdjustment
        ? String(inv.cardNetAmount)
        : ''
    );
    setCardAdjustmentReason(inv.cardAdjustmentReason || '');
    setCardTipsRecipientType(inv.cardTipsRecipientType || 'driver');
    setCardTipsRecipientName(inv.cardTipsRecipientName || '');
    setCardTipsAmountInput(
      loadedHasCard && typeof inv.cardTipsAmount === 'number' && inv.cardTipsAmount > 0
        ? String(inv.cardTipsAmount)
        : ''
    );
    setNotes(inv.notes || '');
    setErrorMsg(null);
    setSuccessMsg(null);
    setImeiPopupState(null);
    setMobileHistoryOpen(false);
    setTab('pos');
  };

  const [pendingCancelTarget, setPendingCancelTarget] = useState<
    'undo' | 'back' | { type: 'tab'; tab: 'pos' | 'held' | 'history' } | { type: 'load_invoice'; inv: SalesInvoice } | null
  >(null);
  const [cancelConfirmModalOpen, setCancelConfirmModalOpen] = useState(false);

  const executeSalesCancelTarget = (
    target: 'undo' | 'back' | { type: 'tab'; tab: 'pos' | 'held' | 'history' } | { type: 'load_invoice'; inv: SalesInvoice } = 'undo'
  ) => {
    if (!recheckInvoice && !isRealPostedLoaded) {
      clearPosPowerDraft();
    }
    setCancelConfirmModalOpen(false);
    setPendingCancelTarget(null);
    setLoadedInvoice(createLockedPlaceholderInvoice());
    setRecheckInvoice(null);
    setVerifiedEditPassword('');
    setJustFinalizedInvoice(null);
    setCart([]);
    setUndoStack([]);
    setNotes('');
    setPaidAmountInput('');
    setCardAdjustmentReason('');
    setCardTipsRecipientType('driver');
    setCardTipsRecipientName('');
    setCardTipsAmountInput('');
    onEntryLockChange?.(false);
    onDirtyChange?.(false);
    if (target === 'back' && onBack) {
      onBack();
    } else if (typeof target === 'object' && target.type === 'tab') {
      setTab(target.tab);
    } else if (typeof target === 'object' && target.type === 'load_invoice') {
      loadInvoiceIntoPos(target.inv);
    }
  };

  const requestSalesCancel = (
    target: 'undo' | 'back' | { type: 'tab'; tab: 'pos' | 'held' | 'history' } | { type: 'load_invoice'; inv: SalesInvoice } = 'undo'
  ) => {
    if (cancelConfirmModalOpen) return;
    if (!isSalesDirty && undoStack.length === 0) {
      executeSalesCancelTarget(target);
      return;
    }
    setPendingCancelTarget(target);
    setCancelConfirmModalOpen(true);
  };

  const handleBack = () => {
    if (isSalesDirty) {
      requestSalesCancel('back');
      return;
    }
    onBack?.();
  };

  const handleConfirmCancelInvoice = () => {
    const target = pendingCancelTarget || 'undo';
    executeSalesCancelTarget(target);
    setSuccessMsg('Invoice canceled.');
  };

  const openAdminEditPromptForSale = (target: SalesInvoice) => {
    if (isReadOnly) {
      setErrorMsg(t('Supervisor is strictly Read-Only.'));
      return;
    }
    if (!erpStore.isSameBranch(target.branchId, historyBranchScope)) {
      setErrorMsg(t('Access Denied: You can only edit invoices for the active branch.'));
      return;
    }
    if (target.status === 'cancelled') {
      setErrorMsg(t('Cancelled invoices cannot be edited.'));
      return;
    }
    setErrorMsg(null);
    setEditAuthPassword('');
    setEditAuthError(null);
    setEditAuthModal({ open: true, targetInvoice: target });
  };

  const handleConfirmAdminEditUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const target = editAuthModal.targetInvoice;
    if (!target) return;
    const cleanPass = editAuthPassword.trim();
    if (!cleanPass) {
      setEditAuthError(t('Please enter the Admin password to edit this invoice.'));
      return;
    }
    const admin = erpStore.verifyAdminPassword(cleanPass);
    if (!admin) {
      setEditAuthError(t('Invalid Admin Password.'));
      return;
    }
    // Load target into POS fields if not already loaded, then unlock in place
    if (loadedInvoice?.id !== target.id) {
      loadInvoiceIntoPos(target);
    } else {
      setTab('pos');
      setMobileHistoryOpen(false);
    }
    if (target.paymentMethod === 'cash' && target.receivedAmount === undefined && !target.paidAmount) {
      setPaidAmountInput(String(target.grandTotal || 0));
    }
    setVerifiedEditPassword(cleanPass);
    setRecheckInvoice(target);
    setLoadedInvoice(null);
    setEditAuthModal({ open: false, targetInvoice: null });
    setEditAuthPassword('');
    setEditAuthError(null);
    setErrorMsg(null);
    setSuccessMsg(
      t('Editing invoice {inv} unlocked. Click Save when finished — status will be marked Recheck.', {
        inv: target.invoiceNumber,
      })
    );
    setTimeout(() => focusVisibleSearchInput(), 30);
  };

  const handleRejectCancelInvoice = () => {
    setCancelConfirmModalOpen(false);
    setPendingCancelTarget(null);
  };

  const handleDeleteSelectedRow = () => {
    if (loadedInvoice) {
      setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      return;
    }
    if (cart.length === 0) return;
    const idx = Math.min(selectedRowIdx, cart.length - 1);
    pushUndoState(cart);
    const next = cart.filter((_, i) => i !== idx);
    setCart(next);
    setSelectedRowIdx(Math.max(0, Math.min(idx, next.length - 1)));
  };

  const resolveFastProductSellPrice = (fp: FastSearchProduct): number =>
    Number(
      fp.sellingPrice ||
        fp.barcodePrintPrice ||
        fp.mrp ||
        (fp.raw as any)?.sellingPrice ||
        (fp.raw as any)?.barcodePrintPrice ||
        (fp.raw as any)?.mrp ||
        0
    );

  const addFastProductToCart = (
    fp: FastSearchProduct,
    focusQtyAfterAdd = false,
    explicitBatch?: StockBatch
  ): boolean => {
    const fpCategory = fp.category || (fp.raw as any)?.category;
    const isNoStockAllowed = isNoStockServiceCategory(fpCategory, Boolean(fp.isNoStockService), fp.itemType);
    if (!isNoStockAllowed && fp.availableStock <= 0) {
      setErrorMsg(
        `Out of Stock – Billing Not Allowed: "${fp.nameEn}" has 0 PCS available in ${erpStore.getBranchName(activeBranchId)}. Only "No Stock Service" items can be billed without stock.`
      );
      return false;
    }
    const fpBatches =
      fp.batches && fp.batches.length > 0
        ? fp.batches
        : !isNoStockAllowed
        ? erpStore.getActiveBatchesForProduct(activeBranchId, {
            itemId: fp.id,
            barcode: fp.barcode,
            productCode: fp.productCode,
            itemType: fp.itemType,
          })
        : [];
    const isManualBatchMode = erpStore.settings.stockValuationMode === 'manual';
    if (!explicitBatch && !fp.matchedBatch && !fp.imei1 && isManualBatchMode && fpBatches.length > 1) {
      setBatchPickerState({ fp: { ...fp, batches: fpBatches }, focusQtyAfterAdd });
      return false;
    }
    const selectedBatch = explicitBatch || fp.matchedBatch || fpBatches[0];
    const resolvedSellPrice = Number(selectedBatch?.sellingPrice || resolveFastProductSellPrice(fp) || 0);
    const resolvedPurchaseCost = Number(
      selectedBatch ? selectedBatch.purchasePrice : fp.purchasePrice || (fp.raw as any)?.purchasePrice || 0
    );
    const resolvedPriceCode =
      selectedBatch?.priceCode ||
      fp.priceCode ||
      fp.costCode ||
      encodeCostCode(resolvedPurchaseCost, erpStore.settings.priceCodeMapping);
    const localSec = resolveTranslatedName(fp.nameEn, effectiveLocalLang, undefined, fp.localName);
    const resolvedColor =
      fp.itemType === 'mobile' && !mobileColorEnabled
        ? undefined
        : cleanDisplayColor(fp.color) || cleanDisplayColor((fp.raw as any)?.color) || undefined;
    const rawRam = (fp.raw as any)?.ram || fp.ram;
    const rawStorage = (fp.raw as any)?.storage || fp.storage;
    const rawStorageRam = (fp.raw as any)?.storageRam;
    const parsedSpec = parseRamStorage(rawRam, rawStorage, rawStorageRam);
    const resolvedWarranty = isNoStockAllowed
      ? 'Service'
      : selectedBatch?.warrantyPeriod ||
        fp.warrantyPeriod ||
        (fp.raw as any)?.warrantyPeriod ||
        erpStore.settings.defaultWarrantyPeriod ||
        '1 Year';
    const isExplicitlyLockedBatch = Boolean(explicitBatch || fp.matchedBatch);
    const resolvedAvailableStock = isNoStockAllowed
      ? undefined
      : isExplicitlyLockedBatch && selectedBatch
      ? selectedBatch.remainingQty
      : fp.availableStock;

    const resolvedNoStockTarget = isNoStockAllowed ? fp.noStockTargetCategory : undefined;
    const resolvedLineRecordCategory: RecordCategory | undefined =
      isNoStockAllowed && resolvedNoStockTarget === 'normal'
        ? effectiveCategoryScope === 'watch'
          ? 'watch'
          : effectiveCategoryScope === 'mobile'
          ? 'mobile'
          : 'general_accessories'
        : fp.recordCategory;

    return addProductToCart(
      {
        itemId: fp.id,
        itemType: fp.itemType,
        category: fpCategory,
        recordCategory: resolvedLineRecordCategory,
        isNoStockService: isNoStockAllowed,
        noStockTargetCategory: resolvedNoStockTarget,
        productCode: fp.productCode,
        nameEn: formatProductDisplayName(fp.nameEn, parsedSpec.ram, parsedSpec.storage, rawStorageRam),
        localName: localSec,
        nameSecondary: localSec,
        brand: fp.brand,
        model: fp.model,
        ram: parsedSpec.ram || undefined,
        storage: parsedSpec.storage || undefined,
        color: resolvedColor,
        unit: fp.unit || 'PCS',
        unitMode: 'piece',
        piecesPerBox: normalizePiecesPerBox(fp.piecesPerBox) > 1 ? normalizePiecesPerBox(fp.piecesPerBox) : undefined,
        imei1: fp.itemType === 'mobile' ? fp.imei1 : undefined,
        imei2: fp.itemType === 'mobile' && !singleImeiMode ? fp.imei2 : undefined,
        serialNumber: fp.serialNumber,
        barcode: fp.barcode,
        batchId: selectedBatch?.id,
        batchNumber: selectedBatch?.batchNumber,
        batchBarcode: selectedBatch?.batchBarcode,
        warranty: resolvedWarranty,
        quantity: 1,
        unitPrice: resolvedSellPrice,
        mrp: fp.mrp ?? fp.barcodePrintPrice ?? resolvedSellPrice,
        purchaseCost: resolvedPurchaseCost,
        costCode: resolvedPriceCode,
        priceCode: resolvedPriceCode,
        availableStock: resolvedAvailableStock,
        minAllowedPrice: isNoStockAllowed ? 0 : Number((resolvedPurchaseCost + minProfitQar).toFixed(2)),
        discountPercent: 0,
        discount: 0,
        total: resolvedSellPrice,
      },
      focusQtyAfterAdd
    );
  };

  const isDuplicateSoldImei = (imei: string, excludeCartIdx?: number): string | null => {
    const clean = imei.trim();
    if (!clean) return null;
    if (cart.some((c, i) => i !== excludeCartIdx && (c.imei1 === clean || c.imei2 === clean))) {
      return `IMEI ${clean} is already entered in another row of this invoice.`;
    }
    const alreadySold = erpStore.mobilePhones.find(
      (m) =>
        m.status === 'sold' &&
        (!recheckInvoice || m.saleInvoiceId !== recheckInvoice.id) &&
        (m.imei1 === clean || m.imei2 === clean)
    );
    if (alreadySold) {
      return `Duplicate IMEI blocked: IMEI ${clean} (${alreadySold.brand} ${alreadySold.model}) has already been sold.`;
    }
    return null;
  };

  const addProductToCart = (item: LineItem, focusQtyAfterAdd = false): boolean => {
    setErrorMsg(null);
    if (isLockedViewOnly) {
      setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      return false;
    }
    const isNoStockAllowed = isNoStockServiceCategory(item.category, Boolean(item.isNoStockService), item.itemType);
    if (
      effectiveCategoryScope !== 'all' &&
      !itemMatchesScope(item.itemType, isNoStockAllowed, effectiveCategoryScope, item.recordCategory, item.noStockTargetCategory)
    ) {
      const sectionLabel =
        effectiveCategoryScope === 'mobile'
          ? t('Mobile')
          : effectiveCategoryScope === 'watch'
          ? t('Watch')
          : t('Mobile Repairing');
      setErrorMsg(t('Category Isolation: Only {cat} items are allowed in this section.', { cat: sectionLabel }));
      return false;
    }
    const liveBranchId = recheckInvoice?.branchId || activeBranchId;
    const liveInfo = isNoStockAllowed
      ? { isNoStockService: true, availableStock: 999999 }
      : erpStore.getLiveAvailableStockForLine(item, liveBranchId, recheckInvoice?.id);
    const effectiveIsNoStock = isNoStockAllowed || liveInfo.isNoStockService;
    const effectiveAvail = effectiveIsNoStock ? undefined : liveInfo.availableStock;
    const alreadyInCartQty = effectiveIsNoStock
      ? 0
      : cart
          .filter(
            (c) =>
              !isNoStockServiceCategory(c.category, Boolean(c.isNoStockService), c.itemType) &&
              (c.itemId === item.itemId || (item.barcode && c.barcode && c.barcode === item.barcode))
          )
          .reduce((s, c) => s + Math.max(0, Number(c.quantity || 0)), 0);
    if (!effectiveIsNoStock && typeof effectiveAvail === 'number') {
      if (effectiveAvail <= 0) {
        setErrorMsg(
          `Out of Stock – Billing Not Allowed: "${item.nameEn}" has 0 PCS available in ${erpStore.getBranchName(liveBranchId)}. Only "No Stock Service" items can be billed without stock.`
        );
        return false;
      }
      if (alreadyInCartQty + Math.max(1, item.quantity || 1) > effectiveAvail) {
        setErrorMsg(
          `Out of Stock – Billing Not Allowed: "${item.nameEn}" has only ${effectiveAvail} PCS available in ${erpStore.getBranchName(liveBranchId)} (${alreadyInCartQty} already in bill).`
        );
        return false;
      }
    }
    if (item.imei1) {
      const dupErr = isDuplicateSoldImei(item.imei1);
      if (dupErr) {
        setErrorMsg(dupErr);
        return false;
      }
    }
    pushUndoState(cart);
    const existingIdx = !item.imei1
      ? cart.findIndex(
          (c) =>
            c.itemId === item.itemId &&
            (c.batchId || '') === (item.batchId || '') &&
            Boolean(c.isNoStockService) === Boolean(isNoStockAllowed) &&
            !(c.imei1 && c.imei1.trim())
        )
      : -1;
    let targetIdx = existingIdx;
    if (existingIdx !== -1) {
      const next = [...cart];
      const maxAvail = typeof effectiveAvail === 'number' ? effectiveAvail : next[existingIdx].availableStock;
      if (!isNoStockAllowed && typeof maxAvail === 'number' && alreadyInCartQty + 1 > maxAvail) {
        setErrorMsg(`Out of Stock – Billing Not Allowed (${erpStore.getBranchName(liveBranchId)} Available Stock: ${maxAvail} PCS for ${next[existingIdx].nameEn}).`);
        return false;
      }
      if (typeof effectiveAvail === 'number') {
        next[existingIdx].availableStock = effectiveAvail;
      }
      next[existingIdx].quantity += 1;
      const gross = mulMoney(next[existingIdx].quantity, next[existingIdx].unitPrice);
      const pct = discountEnabled ? (next[existingIdx].discountPercent || 0) : 0;
      const discAmt = discountEnabled ? roundMoney(next[existingIdx].discount || 0) : 0;
      next[existingIdx].discount = pct > 0 ? roundMoney((gross * pct) / 100) : discAmt;
      next[existingIdx].total = calcLineTotal(next[existingIdx].quantity, next[existingIdx].unitPrice, next[existingIdx].discount);
      setCart(next);
      setSelectedRowIdx(existingIdx);
    } else {
      const normalizedItem: LineItem = {
        ...item,
        isNoStockService: isNoStockAllowed,
        availableStock: isNoStockAllowed ? undefined : effectiveAvail,
        ...(discountEnabled
          ? {}
          : { discountPercent: 0, discount: 0, total: calcLineTotal(item.quantity, item.unitPrice, 0) }),
      };
      const next = [...cart, normalizedItem];
      targetIdx = next.length - 1;
      setCart(next);
      setSelectedRowIdx(targetIdx);
    }
    if (focusQtyAfterAdd && targetIdx >= 0) {
      setTimeout(() => {
        const warrantyEl = getVisibleRowCell('warranty', targetIdx);
        if (warrantyEl && !warrantyEl.disabled) {
          warrantyEl.focus();
          return;
        }
        const qtyEl = getVisibleRowCell('qty', targetIdx);
        if (qtyEl && !qtyEl.disabled) {
          qtyEl.focus();
          if (qtyEl instanceof HTMLInputElement) qtyEl.select();
          return;
        }
        focusNextProductSearch();
      }, 30);
    }
    return true;
  };

  const isExactBarcodeHit = (
    codeLower: string,
    prod: FastSearchProduct,
    matchedBatch?: StockBatch,
    exactImeiUnit?: { imei1?: string; imei2?: string }
  ): boolean => {
    if (!codeLower) return false;
    if (
      exactImeiUnit &&
      ((exactImeiUnit.imei1 || '').trim().toLowerCase() === codeLower ||
        (exactImeiUnit.imei2 || '').trim().toLowerCase() === codeLower)
    ) {
      return true;
    }
    if (matchedBatch && (matchedBatch.batchBarcode || '').trim().toLowerCase() === codeLower) {
      return true;
    }
    if ((prod.barcode || '').trim().toLowerCase() === codeLower) return true;
    if ((prod.productCode || '').trim().toLowerCase() === codeLower) return true;
    if ((prod.serialNumber || '').trim().toLowerCase() === codeLower) return true;
    const hist = (prod.raw as any)?.historicalBarcodes;
    if (Array.isArray(hist) && hist.some((hb: string) => (hb || '').trim().toLowerCase() === codeLower)) {
      return true;
    }
    return false;
  };

  const findExactScannedProduct = (rawCode: string, exactOnly = false): FastSearchProduct | undefined => {
    const q = rawCode.trim().toLowerCase();
    if (!q) return undefined;
    const scanScope = isLockedScope ? categoryScope : deptFilter;
    const strictResults = erpStore.searchProductsFast(q, activeBranchId, scanScope, { barcodeOnly: true, limit: 25 });
    const exactStrict =
      strictResults.find(
        (r) =>
          r.barcode.trim().toLowerCase() === q ||
          r.productCode.trim().toLowerCase() === q ||
          (r.raw as any)?.historicalBarcodes?.some((hb: string) => (hb || '').trim().toLowerCase() === q)
      ) || (!exactOnly && strictResults.length === 1 ? strictResults[0] : undefined);
    if (exactStrict) return exactStrict;

    const broadResults = erpStore.searchProductsFast(q, activeBranchId, scanScope, { limit: 25 });
    return broadResults.find(
      (r) =>
        r.barcode.trim().toLowerCase() === q ||
        r.productCode.trim().toLowerCase() === q ||
        (r.serialNumber || '').trim().toLowerCase() === q ||
        (r.raw as any)?.historicalBarcodes?.some((hb: string) => (hb || '').trim().toLowerCase() === q)
    );
  };

  const processScannedBarcode = (rawCode: string, options?: { fromAutoLookup?: boolean }) => {
    if (scanAutoLookupTimerRef.current) {
      window.clearTimeout(scanAutoLookupTimerRef.current);
      scanAutoLookupTimerRef.current = null;
    }
    if (isLockedViewOnly) {
      if (!options?.fromAutoLookup) {
        setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      }
      return;
    }
    const trimmed = rawCode.trim();
    if (!trimmed) {
      // Absorb trailing Enter sent by hardware barcode scanners right after auto-lookup or IMEI return
      if (options?.fromAutoLookup || Date.now() - lastAutoScanHandledAtRef.current < 450) {
        return;
      }
      lastEntryModeRef.current = 'search';
      focusVisibleSearchInput();
      return;
    }

    const qLower = trimmed.toLowerCase();
    const rawScanScope = isLockedScope ? categoryScope : deptFilter;
    const scanScope = rawScanScope === 'general_accessories' ? 'accessory' : rawScanScope;
    const resolved = erpStore.resolveBarcodeScan(trimmed, activeBranchId, scanScope, { includeZeroStock: false });
    if (
      resolved &&
      (!options?.fromAutoLookup || isExactBarcodeHit(qLower, resolved.product, resolved.matchedBatch, resolved.exactImeiUnit))
    ) {
      lastEntryModeRef.current = 'scan';
      const scanProduct: FastSearchProduct = {
        ...resolved.product,
        batches: resolved.batches,
        matchedBatch: resolved.matchedBatch,
        imei1: resolved.exactImeiUnit ? resolved.exactImeiUnit.imei1 : undefined,
        imei2: resolved.exactImeiUnit ? resolved.exactImeiUnit.imei2 : undefined,
      };
      const added = addFastProductToCart(scanProduct, true, resolved.matchedBatch);
      setScanInput('');
      if (added) {
        lastAutoScanHandledAtRef.current = Date.now();
        const batchSuffix = resolved.matchedBatch ? ` · ${resolved.matchedBatch.batchNumber}` : '';
        setSuccessMsg(`${t('Added')}: ${resolved.product.nameEn} (${resolved.matchedBatch?.batchBarcode || resolved.product.barcode || resolved.product.productCode})${batchSuffix}`);
      }
      return;
    }

    const exact = findExactScannedProduct(trimmed, Boolean(options?.fromAutoLookup));
    if (exact) {
      lastEntryModeRef.current = 'scan';
      const added = addFastProductToCart({ ...exact, imei1: undefined, imei2: undefined }, true);
      setScanInput('');
      if (added) {
        lastAutoScanHandledAtRef.current = Date.now();
        setSuccessMsg(`${t('Added')}: ${exact.nameEn} (${exact.barcode || exact.productCode})`);
      }
      return;
    }

    // While auto-looking up during typing/scanning without Enter, do not clear input or throw error yet
    if (options?.fromAutoLookup) {
      return;
    }

    const zeroStockMatch = erpStore.resolveBarcodeScan(trimmed, activeBranchId, scanScope, { includeZeroStock: true });
    setScanInput('');
    if (zeroStockMatch && !isNoStockServiceCategory(zeroStockMatch.product.category, zeroStockMatch.product.isNoStockService, zeroStockMatch.product.itemType) && zeroStockMatch.product.availableStock <= 0) {
      setErrorMsg(
        `Out of Stock – Billing Not Allowed: "${zeroStockMatch.product.nameEn}" has 0 PCS available in ${erpStore.getBranchName(activeBranchId)}. Only "No Stock Service" items can be billed without stock.`
      );
    } else {
      setErrorMsg(t('No in-stock item matched Barcode "{code}".', { code: trimmed }));
    }
    setTimeout(() => {
      if (!isTouchOrMobileViewport()) {
        getVisibleScanInput()?.focus();
      }
    }, 15);
  };

  const handleScanInputChange = (nextVal: string) => {
    setScanInput(nextVal);
    if (scanAutoLookupTimerRef.current) {
      window.clearTimeout(scanAutoLookupTimerRef.current);
      scanAutoLookupTimerRef.current = null;
    }
    if (isLockedViewOnly) return;
    const trimmed = nextVal.trim();
    if (trimmed.length < 2) return;
    scanAutoLookupTimerRef.current = window.setTimeout(() => {
      scanAutoLookupTimerRef.current = null;
      processScannedBarcodeRef.current(trimmed, { fromAutoLookup: true });
    }, 90);
  };

  const handleBarcodeScan = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    processScannedBarcode(scanInput);
  };

  const validateCartStockBeforeBilling = (): string | null => {
    const liveBranchId = recheckInvoice?.branchId || activeBranchId;
    return erpStore.validateSaleLinesStock(
      cart,
      cart[0]?.itemType || 'mobile',
      liveBranchId,
      recheckInvoice?.id
    );
  };

  const requestPostSaleConfirmation = () => {
    if (belowCostModalOpenRef.current) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (loadedInvoice) {
      setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      return;
    }
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only and cannot create or modify sales invoices.');
      return;
    }
    if (cart.length === 0) {
      setErrorMsg('Cart is empty. Scan a barcode or add an item first.');
      return;
    }
    if (cart.some((c) => c.unitPrice <= 0 || c.quantity <= 0)) {
      setErrorMsg('Zero or negative item price/quantity is blocked. Enter a valid selling price (> 0).');
      return;
    }
    const belowCostRowIdx = cart.findIndex(
      (c) => Number(c.purchaseCost || 0) > 0 && c.unitPrice < Number(c.purchaseCost || 0) - 0.0001
    );
    if (belowCostRowIdx !== -1) {
      const badRow = cart[belowCostRowIdx];
      if (!isAdmin) {
        setErrorMsg(
          `Below Cost Price Blocked: "${badRow.nameEn}" Selling Price (${badRow.unitPrice.toFixed(2)}) cannot be below Cost under a Salesman account.`
        );
        openBelowCostWarning(belowCostRowIdx, badRow.unitPrice, 'save');
        return;
      }
      if (!isAdminApprovedBelowCost(belowCostRowIdx, badRow, badRow.unitPrice)) {
        openBelowCostWarning(belowCostRowIdx, badRow.unitPrice, 'save');
        return;
      }
    }
    const stockErr = validateCartStockBeforeBilling();
    if (stockErr) {
      setErrorMsg(stockErr);
      return;
    }
    for (let i = 0; i < cart.length; i++) {
      if (cart[i].imei1) {
        const dup = isDuplicateSoldImei(cart[i].imei1!, i);
        if (dup) {
          setErrorMsg(dup);
          return;
        }
      }
    }
    if (grandTotal <= 0) {
      setErrorMsg('Zero-value or negative invoice total is blocked.');
      return;
    }
    if (paymentMethod === 'cash' && paidAmountInput.trim() === '') {
      setErrorMsg('Please enter Customer Cash Received (or click "Exact" / switch to Credit if unpaid).');
      return;
    }
    setConfirmPostModal({ open: true });
  };

  const executeCheckout = async (status: 'posted' | 'held', passwordOverride?: string, lossReason?: string) => {
    if (belowCostModalOpenRef.current) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (isReadOnly) {
      setErrorMsg('Supervisor is strictly Read-Only and cannot create or modify sales invoices.');
      return;
    }
    if (cart.length === 0) {
      setErrorMsg('Cart is empty. Scan a barcode or add an item first.');
      return;
    }
    if (cart.some((c) => c.unitPrice <= 0 || c.quantity <= 0) || grandTotal <= 0) {
      setErrorMsg('Zero-value or negative invoice total is blocked.');
      return;
    }
    const belowCostRowIdx = cart.findIndex(
      (c) => Number(c.purchaseCost || 0) > 0 && c.unitPrice < Number(c.purchaseCost || 0) - 0.0001
    );
    if (belowCostRowIdx !== -1) {
      const badRow = cart[belowCostRowIdx];
      if (!isAdmin) {
        setConfirmPostModal({ open: false });
        setErrorMsg(
          `Below Cost Price Blocked: "${badRow.nameEn}" Selling Price (${badRow.unitPrice.toFixed(2)}) cannot be below Cost under a Salesman account.`
        );
        openBelowCostWarning(belowCostRowIdx, badRow.unitPrice, 'save');
        return;
      }
      if (!isAdminApprovedBelowCost(belowCostRowIdx, badRow, badRow.unitPrice)) {
        setConfirmPostModal({ open: false });
        openBelowCostWarning(belowCostRowIdx, badRow.unitPrice, 'save');
        return;
      }
    }
    if (status === 'posted') {
      const stockErr = validateCartStockBeforeBilling();
      if (stockErr) {
        setErrorMsg(stockErr);
        return;
      }
    }
    for (let i = 0; i < cart.length; i++) {
      if (cart[i].imei1) {
        const dup = isDuplicateSoldImei(cart[i].imei1!, i);
        if (dup) {
          setErrorMsg(dup);
          return;
        }
      }
    }
    const isSavingExistingEdit = Boolean(recheckInvoice && status === 'posted');
    if (status === 'posted' && paymentMethod === 'cash' && paidAmountInput.trim() === '' && !isSavingExistingEdit) {
      setErrorMsg('Please enter Customer Cash Received (or click "Exact" / switch to Credit if unpaid).');
      return;
    }

    const effectivePaidAmount =
      isSavingExistingEdit && paymentMethod === 'cash' && paidAmountInput.trim() === ''
        ? grandTotal
        : paidAmount;
    const effectiveReceivedAmount =
      isSavingExistingEdit && paymentMethod === 'cash' && paidAmountInput.trim() === ''
        ? grandTotal
        : receivedAmount;
    const effectiveReturnChange =
      isSavingExistingEdit && paymentMethod === 'cash' && paidAmountInput.trim() === ''
        ? 0
        : returnChange;
    const effectiveBalance =
      isSavingExistingEdit && paymentMethod === 'cash' && paidAmountInput.trim() === ''
        ? 0
        : balance;

    setIsPosting(true);
    try {
      const catalogLookup = erpStore.buildCategoryCatalogLookup();
      const lineCats = cart.map((c) => resolveLineItemCategory(c, undefined, catalogLookup));
      const hasMobileItems = lineCats.includes('mobile');
      const hasWatchItems = lineCats.includes('watch');
      const hasGeneralAccItems = lineCats.includes('general_accessories');
      const hasRepairingItems = lineCats.includes('repairing');

      let resolvedInvoiceType: TransactionType;
      if (isLockedScope) {
        resolvedInvoiceType = categoryScope as TransactionType;
      } else if (hasRepairingItems && !hasMobileItems && !hasWatchItems && !hasGeneralAccItems) {
        resolvedInvoiceType = 'service';
      } else if (hasWatchItems && !hasMobileItems && !hasRepairingItems && !hasGeneralAccItems) {
        resolvedInvoiceType = 'watch';
      } else if (hasGeneralAccItems && !hasMobileItems && !hasWatchItems && !hasRepairingItems) {
        resolvedInvoiceType = 'accessory';
      } else if (hasMobileItems) {
        resolvedInvoiceType = 'mobile';
      } else if (hasWatchItems) {
        resolvedInvoiceType = 'watch';
      } else if (hasGeneralAccItems) {
        resolvedInvoiceType = 'accessory';
      } else {
        resolvedInvoiceType = department;
      }

      const resolvedCategory =
        resolvedInvoiceType === 'accessory'
          ? 'general_accessories'
          : normalizeRecordCategory(resolvedInvoiceType) || 'mobile';

      // NEW bills MUST strictly take activeBranchId from the active session/selected branch;
      // ONLY an explicitly unlocked existing invoice edit keeps its original recheckInvoice.branchId.
      const targetBillBranchId =
        isSavingExistingEdit && recheckInvoice
          ? erpStore.resolveCanonicalBranchId(recheckInvoice.branchId)
          : activeBranchId;
      const invoicePayload = {
        branchId: targetBillBranchId,
        category: resolvedCategory,
        type: resolvedInvoiceType,
        invoiceFormat:
          resolvedCategory === 'watch'
            ? 'watch'
            : resolvedCategory === 'mobile' && (invoiceFormat === 'service' || invoiceFormat === 'watch')
            ? 'mobile'
            : resolvedCategory === 'general_accessories' && invoiceFormat === 'service'
            ? 'normal'
            : invoiceFormat,
        invoiceNumber: recheckInvoice ? recheckInvoice.invoiceNumber : nextInvoiceNum,
        saleDate: recheckInvoice?.saleDate || getQatarTodayYmd(),
        saleTime: recheckInvoice?.saleTime || getQatarTimeString(),
        invoiceTime: recheckInvoice?.invoiceTime || recheckInvoice?.saleTime || getQatarTimeString(),
        customerId: customerId || 'party-cash',
        customerName: customerName.trim() || 'Cash Sale',
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        items: cart,
        subtotal,
        discount: effectiveGlobalDiscount,
        tax,
        grandTotal,
        paidAmount: status === 'held' ? 0 : effectivePaidAmount,
        receivedAmount: status === 'held' ? 0 : effectiveReceivedAmount,
        returnChange: status === 'held' ? 0 : effectiveReturnChange,
        balance: status === 'held' ? grandTotal : effectiveBalance,
        paymentMethod,
        splitPayment:
          paymentMethod === 'split'
            ? { cash: splitCash, card: splitCard, bankTransfer: splitBank, credit: effectiveBalance }
            : undefined,
        cardTipsAmount: cardGrossPreview > 0 && parsedCardTipsAmount > 0 ? parsedCardTipsAmount : 0,
        cardTipsRecipientType: cardGrossPreview > 0 && parsedCardTipsAmount > 0 ? cardTipsRecipientType : undefined,
        cardTipsRecipientName:
          cardGrossPreview > 0 && parsedCardTipsAmount > 0
            ? cardTipsRecipientName.trim() || erpStore.getCardTipRecipientTypeLabel(cardTipsRecipientType)
            : undefined,
        cardTipsPaymentDate:
          cardGrossPreview > 0 && parsedCardTipsAmount > 0
            ? recheckInvoice?.saleDate || getQatarTodayYmd()
            : undefined,
        cardNetAmount: cardGrossPreview > 0 && parsedManualCardNet !== undefined ? parsedManualCardNet : undefined,
        cardAdjustmentReason:
          cardGrossPreview > 0 && parsedManualCardNet !== undefined
            ? (cardAdjustmentReason.trim() || 'Manual card net override')
            : undefined,
        currency,
        exchangeRate: erpStore.settings.exchangeRates?.[currency] || 1,
        baseAmountQar: grandTotal,
        lossApprovalReason:
          lossReason ||
          (isAdmin && belowCostRowIdx !== -1
            ? 'Admin confirmed below-cost selling price'
            : undefined),
        notes,
        status,
        createdBy: recheckInvoice?.createdBy || currentUser.id,
        employeeName: recheckInvoice?.employeeName || currentUser.name,
      };

      const inv = isSavingExistingEdit && recheckInvoice
        ? await erpStore.updateEditedSalesInvoice(
            recheckInvoice.id,
            invoicePayload,
            currentUser.name,
            currentUser.role,
            verifiedEditPassword || passwordOverride || ''
          )
        : await erpStore.postSalesInvoice(
            invoicePayload,
            currentUser.name,
            currentUser.role,
            passwordOverride || cardOverridePassword.trim() || undefined
          );

      setConfirmPostModal({ open: false });
      setAuthModal({ open: false, mode: 'loss_sale' });
      setAdminPassword('');
      setOverrideReason('');

      if (isSavingExistingEdit) {
        setLastPostedInvoice(inv);
        setJustFinalizedInvoice(inv);
        loadInvoiceIntoPos(inv);
        setSuccessMsg(
          t('Invoice {inv} saved. Marked as Recheck.', { inv: inv.invoiceNumber })
        );
      } else if (status === 'held') {
        clearPosPowerDraft();
        setSuccessMsg(`Invoice ${inv.invoiceNumber} held cleanly. You can resume it anytime from Held Invoices.`);
        setLoadedInvoice(createLockedPlaceholderInvoice());
        setRecheckInvoice(null);
        setVerifiedEditPassword('');
        setCart([]);
        setSelectedRowIdx(0);
        setUndoStack([]);
        setGlobalDiscount(0);
        setPaidAmountInput('');
        setSplitCash(0);
        setSplitCard(0);
        setSplitBank(0);
        setCardManualNetInput('');
        setCardAdjustmentReason('');
        setCardOverridePassword('');
        setCardTipsRecipientType('driver');
        setCardTipsRecipientName('');
        setCardTipsAmountInput('');
        setNotes('');
        setImeiPopupState(null);
        setImeiScanForModal(false);
      } else {
        clearPosPowerDraft();
        setLastPostedInvoice(inv);
        setJustFinalizedInvoice(inv);
        setSuccessMsg(`Invoice ${inv.invoiceNumber} posted & saved!`);
        setPrintPromptInvoice(inv);
        setLoadedInvoice(createLockedPlaceholderInvoice());
        setRecheckInvoice(null);
        setVerifiedEditPassword('');
        setCart([]);
        setSelectedRowIdx(0);
        setUndoStack([]);
        setGlobalDiscount(0);
        setPaidAmountInput('');
        setSplitCash(0);
        setSplitCard(0);
        setSplitBank(0);
        setCardManualNetInput('');
        setCardAdjustmentReason('');
        setCardOverridePassword('');
        setCardTipsRecipientType('driver');
        setCardTipsRecipientName('');
        setCardTipsAmountInput('');
        setNotes('');
        setImeiPopupState(null);
        setImeiScanForModal(false);
      }
    } catch (err: any) {
      setConfirmPostModal({ open: false });
      if (err.message?.includes('LOSS_AUTH_REQUIRED')) {
        setAuthModal({
          open: true,
          mode: 'loss_sale',
          message: err.message.replace('LOSS_AUTH_REQUIRED:', '').trim(),
        });
      } else if (err.message?.includes('IMEI_AUTH_REQUIRED')) {
        setAuthModal({
          open: true,
          mode: 'imei_override',
          message: err.message.replace('IMEI_AUTH_REQUIRED:', '').trim(),
        });
      } else {
        setErrorMsg(err.message);
      }
    } finally {
      setIsPosting(false);
    }
  };

  const handleResumeHeld = (held: SalesInvoice) => {
    if (!erpStore.isSameBranch(held.branchId, historyBranchScope)) {
      setErrorMsg(t('Access Denied: This held invoice belongs to another branch.'));
      return;
    }
    setLoadedInvoice(null);
    setRecheckInvoice(null);
    setVerifiedEditPassword('');
    setDepartment(held.type);
    setInvoiceFormat(held.invoiceFormat || 'normal');
    setCustomerId(held.customerId);
    setCustomerName(held.customerName);
    setCustomerPhone(held.customerPhone || '');
    const heldBranch = held.branchId || activeBranchId;
    setCart(
      held.items.map((it) => {
        const live = erpStore.resolveLivePriceCodeForLineItem(it, heldBranch);
        const resolvedCode = live.priceCode || it.priceCode || it.costCode || '';
        return {
          ...it,
          priceCode: resolvedCode || it.priceCode,
          costCode: resolvedCode || it.costCode,
        };
      })
    );
    setGlobalDiscount(held.discount);
    erpStore.removeHeldInvoice(held.id);
    setTab('pos');
    setSuccessMsg(`Resumed held invoice ${held.invoiceNumber}`);
  };

  const handleCancelInvoiceConfirm = () => {
    if (!authModal.targetSaleId || cancelInvoiceInFlightRef.current) return;
    cancelInvoiceInFlightRef.current = true;
    try {
      erpStore.cancelSalesInvoice(authModal.targetSaleId, overrideReason || 'Cancelled by Admin', currentUser.name, adminPassword, currentUser.role);
      setAuthModal({ open: false, mode: 'cancel_invoice' });
      setAdminPassword('');
      setOverrideReason('');
      setSuccessMsg('Invoice cancelled, stock restored, and cashbook refund recorded.');
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      cancelInvoiceInFlightRef.current = false;
    }
  };

  const handleCreateQuickCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;
    const newParty: Party = {
      id: 'party-' + Date.now(),
      branchId: activeBranchId,
      name: newCustName.trim(),
      phone: newCustPhone.trim() || '00000000',
      address: newCustAddress.trim() || undefined,
      type: 'customer',
      category: (department === 'accessory' || department === 'no_stock_service') ? 'service' : department,
      openingBalance: 0,
      currentBalance: 0,
      createdAt: new Date().toISOString(),
    };
    erpStore.parties.unshift(newParty);
    erpStore.persistDoc('parties', newParty.id, newParty);
    erpStore.notify();
    setCustomerId(newParty.id);
    setCustomerName(newParty.name);
    setCustomerPhone(newParty.phone);
    setCustomerAddress(newParty.address || '');
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustomerModal(false);
    setSuccessMsg(`Customer "${newParty.name}" created and selected.`);
  };

  const fastSearchVer = erpStore.fastSearchVersion;
  const storeVer = erpStore.storeVersion;

  const activeNoStockServices = useMemo(() => {
    const matchesCurrentPosScope = (target: 'normal' | 'mobile' | 'watch' | 'general_accessories' | 'repairing') => {
      if (!isLockedScope && deptFilter === 'general_accessories') {
        return target === 'general_accessories' || target === 'normal';
      }
      if (effectiveCategoryScope === 'all') return true;
      if (effectiveCategoryScope === 'service') return target === 'repairing';
      if (effectiveCategoryScope === 'watch') return target === 'watch' || target === 'normal';
      if (effectiveCategoryScope === 'mobile') return target === 'mobile' || target === 'normal';
      return true;
    };
    const dedicated = erpStore.noStockServices
      .filter((s) => s.isActive !== false && !s.isDeleted)
      .filter((s) => {
        if (!s.branchId || s.branchId === 'ALL') return true;
        return erpStore.isSameBranch(s.branchId, activeBranchId);
      })
      .map((s) => {
        const target = resolveNoStockTargetCategory({
          noStockTargetCategory: s.noStockTargetCategory,
          noStockWorkKind: s.noStockWorkKind,
          recordCategory: s.category,
        });
        return {
          id: s.id,
          itemType: 'no_stock_service' as const,
          serviceCode: s.serviceCode,
          serviceName: s.serviceName,
          localName: s.localName,
          barcode: s.serviceCode,
          purchasePrice: 0,
          sellingPrice: s.sellingPrice,
          noStockTargetCategory: target,
        };
      })
      .filter((s) => matchesCurrentPosScope(s.noStockTargetCategory));
    const catalogNoStock = erpStore.accessories
      .filter(
        (a) =>
          !a.isDeleted &&
          erpStore.isSameBranch(a.branchId, activeBranchId) &&
          isNoStockServiceCategory(a.category, a.noStockServiceWork)
      )
      .map((a) => {
        const target = resolveNoStockTargetCategory(a);
        return {
          id: a.id,
          itemType: (target === 'repairing' ? 'service' : 'no_stock_service') as 'service' | 'no_stock_service',
          serviceCode: a.itemCode || a.sku || a.barcode,
          serviceName: a.nameEn,
          localName: a.localName,
          barcode: a.barcode || a.itemCode || a.sku,
          purchasePrice: Number(a.purchasePrice || 0),
          sellingPrice: Number(a.sellingPrice || 0),
          noStockTargetCategory: target,
        };
      })
      .filter((a) => matchesCurrentPosScope(a.noStockTargetCategory));
    return [...catalogNoStock, ...dedicated];
  }, [erpStore.noStockServices, erpStore.accessories, activeBranchId, effectiveCategoryScope, isLockedScope, deptFilter, storeTick, storeVer, fastSearchVer]);

  const activeSearchFilter = isLockedScope ? categoryScope : deptFilter;

  const instantSearchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return erpStore.searchProductsFast(searchQuery, activeBranchId, activeSearchFilter, { limit: 60 });
  }, [searchQuery, activeBranchId, activeSearchFilter, storeTick, fastSearchVer, storeVer]);

  const modalCatalogList = useMemo(() => {
    return erpStore.searchProductsFast(itemsModalFilter, activeBranchId, activeSearchFilter, { limit: 500 });
  }, [itemsModalFilter, activeBranchId, activeSearchFilter, storeTick, fastSearchVer, storeVer]);

  const scopedHeldInvoices = useMemo(() => {
    return erpStore.getHeldInvoicesByCategory(effectiveCategoryScope, historyBranchScope);
  }, [erpStore.heldInvoices, historyBranchScope, effectiveCategoryScope, storeTick, storeVer]);

  const activeHistoryScope: 'all' | 'mobile' | 'watch' | 'service' = isLockedScope
    ? categoryScope
    : historyCategoryFilter === 'general_accessories'
    ? 'all'
    : historyCategoryFilter;

  const scopedSalesHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return erpStore.getSalesByCategory(activeHistoryScope, historyBranchScope).filter((s) => {
      if (activeHistoryDateKey && !isSameQatarDate(s.saleDate, activeHistoryDateKey, s.createdAt)) {
        return false;
      }
      if (!q) return true;
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerPhone || '').toLowerCase().includes(q) ||
        s.items.some((i) => (i.imei1 || '').toLowerCase().includes(q) || i.nameEn.toLowerCase().includes(q))
      );
    });
  }, [historySearch, activeHistoryDateKey, erpStore.sales, historyBranchScope, activeHistoryScope, storeTick, storeVer]);

  const historyTableScrollRef = useRef<HTMLDivElement>(null);
  const visibleSalesHistoryRows = useMemo(
    () => scopedSalesHistory.slice(0, historyLimit),
    [scopedSalesHistory, historyLimit]
  );
  const isSalesHistoryOverlayOpen = Boolean(
    previewInvoice || editAuthModal.open || assignDriverInvoice || authModal.open
  );
  const {
    selectedKey: selectedHistorySaleId,
    captureItemPosition: captureHistorySalePosition,
    handleContainerScroll: handleHistoryTableScroll,
    handleListKeyDown: handleHistoryListKeyDown,
  } = useListFocusScrollRestore<SalesInvoice>({
    viewKey: buildBranchViewKey(historyBranchScope, `sales_history_${effectiveCategoryScope}`),
    items: visibleSalesHistoryRows,
    getItemKey: (sale) => sale.id,
    containerRef: historyTableScrollRef,
    isOverlayOpen: tab !== 'history' || isSalesHistoryOverlayOpen,
    onActivateItem: (sale) => {
      setPreviewFormatOverride(undefined);
      setPreviewInvoice(sale);
    },
  });

  const generalAccessorySoldHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return erpStore.getGeneralAccessorySoldRows(historyBranchScope).filter((row) => {
      if (activeHistoryDateKey && !isSameQatarDate(row.saleDate, activeHistoryDateKey)) {
        return false;
      }
      if (!q) return true;
      return (
        row.invoiceNumber.toLowerCase().includes(q) ||
        row.subCategory.toLowerCase().includes(q) ||
        row.itemName.toLowerCase().includes(q) ||
        row.saleDate.toLowerCase().includes(q)
      );
    });
  }, [historySearch, activeHistoryDateKey, erpStore.sales, erpStore.accessories, historyBranchScope, storeTick, storeVer]);

  const sideHistoryGrouped = useMemo(() => {
    const todayYmd = liveTodayYmd;
    const yesterdayYmd = liveYesterdayYmd;
    const q = sideHistoryQuery.trim().toLowerCase();
    const allBranchSales = erpStore.getSalesByCategory(effectiveCategoryScope, historyBranchScope);

    // Compute stable chronological Customer #1, #2, #3... strictly per shop calendar date
    const byDateAsc = new Map<string, SalesInvoice[]>();
    allBranchSales.forEach((inv) => {
      const dk = getRecordQatarDateKey(inv.saleDate, inv.createdAt);
      if (!dk) return;
      const arr = byDateAsc.get(dk);
      if (arr) arr.push(inv);
      else byDateAsc.set(dk, [inv]);
    });

    const seqMap = new Map<string, number>();
    const dateCountMap = new Map<string, number>();
    byDateAsc.forEach((arr, dk) => {
      arr.sort((a, b) =>
        `${a.saleTime || ''}|${a.createdAt || ''}|${a.id}`.localeCompare(
          `${b.saleTime || ''}|${b.createdAt || ''}|${b.id}`
        )
      );
      dateCountMap.set(dk, arr.length);
      arr.forEach((inv, i) => seqMap.set(inv.id, i + 1));
    });

    const formatDateHeader = (dk: string): string => {
      if (dk === todayYmd) return t('Today');
      if (dk === yesterdayYmd) return t('Yesterday');
      const m = dk.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : dk;
    };

    const dateScopedSales = activeHistoryDateKey
      ? allBranchSales.filter((inv) => isSameQatarDate(inv.saleDate, activeHistoryDateKey, inv.createdAt))
      : allBranchSales;

    const filtered = !q
      ? dateScopedSales
      : dateScopedSales.filter((s) => {
          const seq = seqMap.get(s.id) || 0;
          return (
            s.invoiceNumber.toLowerCase().includes(q) ||
            s.customerName.toLowerCase().includes(q) ||
            (s.customerPhone || '').toLowerCase().includes(q) ||
            `customer #${seq}`.includes(q) ||
            `#${seq}` === q ||
            s.items.some((i) => i.nameEn.toLowerCase().includes(q) || (i.barcode || '').toLowerCase().includes(q))
          );
        });

    const limited = filtered.slice(0, 120);
    const groupMap = new Map<string, { dateKey: string; label: string; totalCount: number; items: { inv: SalesInvoice; customerSeq: number }[] }>();

    limited.forEach((inv) => {
      const dk = getRecordQatarDateKey(inv.saleDate, inv.createdAt);
      if (!dk) return;
      const existing = groupMap.get(dk);
      const entry = { inv, customerSeq: seqMap.get(inv.id) || 1 };
      if (existing) {
        existing.items.push(entry);
      } else {
        groupMap.set(dk, {
          dateKey: dk,
          label: formatDateHeader(dk),
          totalCount: dateCountMap.get(dk) || 1,
          items: [entry],
        });
      }
    });

    return Array.from(groupMap.values())
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
      .map((g) => ({
        ...g,
        items: g.items.sort((a, b) => b.customerSeq - a.customerSeq),
      }));
  }, [sideHistoryQuery, activeHistoryDateKey, liveTodayYmd, liveYesterdayYmd, erpStore.sales, historyBranchScope, effectiveCategoryScope, storeTick, storeVer, t]);

  const processScannedBarcodeRef = useRef<(code: string, options?: { fromAutoLookup?: boolean }) => void>(() => {});
  processScannedBarcodeRef.current = processScannedBarcode;

  keydownHandlerRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented) {
      return;
    }
    if (typeof document !== 'undefined' && document.querySelector('[data-erp-cancel-confirm-dialog="true"]')) {
      return;
    }
    if (authModal.open) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setAuthModal({ open: false, mode: 'loss_sale' });
      }
      return;
    }
    if (belowCostModalOpenRef.current) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleBelowCostNo();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (document.activeElement === belowCostNoBtnRef.current) {
          belowCostYesBtnRef.current?.focus();
        } else {
          belowCostNoBtnRef.current?.focus();
        }
      } else if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        e.stopPropagation();
        handleBelowCostYes();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        e.stopPropagation();
        handleBelowCostNo();
      }
      return;
    }
    if (cancelConfirmModalOpen) {
      return;
    }
    const noOtherModalOpen =
      !newCustomerModal &&
      !itemsModalOpen &&
      !confirmPostModal.open &&
      !printPromptInvoice &&
      !previewInvoice &&
      !authModal.open &&
      !cameraModalOpen &&
      !assignDriverInvoice &&
      !detailsModalTarget &&
      !quickBarcodeTarget &&
      !imeiPopupState &&
      !batchPickerState &&
      !belowCostModal;

    if (e.key === 'Escape' && noOtherModalOpen && isSalesDirty) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      requestSalesCancel('undo');
      return;
    }

    if (e.key === 'F5') {
      e.preventDefault();
      e.stopPropagation();
      if (!isReadOnly && isLockedViewOnly) {
        handleResetNewInvoice();
      }
    } else if (e.key === 'F2') {
      e.preventDefault();
      e.stopPropagation();
      if (isLockedViewOnly && isRealPostedLoaded && loadedInvoice && !isReadOnly) {
        openAdminEditPromptForSale(loadedInvoice);
      } else if (isLockedViewOnly) {
        setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      }
    } else if (e.key === 'F3') {
      e.preventDefault();
      e.stopPropagation();
      if (!isLockedViewOnly || undoStack.length > 0) {
        requestSalesCancel('undo');
      }
    } else if (e.key === 'F4' || e.key === 'F6') {
      e.preventDefault();
      e.stopPropagation();
      if (recheckInvoice) {
        executeCheckout('posted', verifiedEditPassword);
      } else {
        requestPostSaleConfirmation();
      }
    } else if (e.key === 'F7') {
      if (quickBarcodeTarget) {
        // Let QuickUnifiedBarcodeModal's own F7 handler trigger Zebra GC420t label print
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const targetLine = selectedLine || cart[0];
      if (targetLine) {
        openBarcodeForCartItem(targetLine);
      } else {
        setErrorMsg(t('Select or add an item to print barcode sticker.'));
      }
    } else if (e.key === 'F8') {
      if (previewInvoice) {
        // Let InvoiceModal's own F8 handler trigger receipt/invoice print
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const realLoaded =
        loadedInvoice &&
        loadedInvoice.id !== 'view-only-initial' &&
        erpStore.isSameBranch(loadedInvoice.branchId, historyBranchScope)
          ? loadedInvoice
          : null;
      const scopedLastPosted =
        lastPostedInvoice && erpStore.isSameBranch(lastPostedInvoice.branchId, historyBranchScope)
          ? lastPostedInvoice
          : null;
      const latest = realLoaded || scopedLastPosted || erpStore.filterByBranch(erpStore.sales, historyBranchScope)[0];
      if (latest) {
        setPreviewFormatOverride(undefined);
        setPreviewInvoice(latest);
      } else {
        setErrorMsg(t('No posted invoice available to re-print.'));
      }
    } else if (e.key === 'F9') {
      e.preventDefault();
      e.stopPropagation();
      if (isLockedViewOnly) {
        setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      } else {
        executeCheckout('held');
      }
    } else if (e.key === 'F12') {
      e.preventDefault();
      e.stopPropagation();
      const nextTab = tab === 'history' ? 'pos' : 'history';
      if (!loadedInvoice && cart.length > 0) {
        requestSalesCancel({ type: 'tab', tab: nextTab });
      } else {
        setTab(nextTab);
      }
    }
  };

  // Global Configurable ERP Keyboard Shortcuts (Alt+S Complete Sale POS-only, Ctrl+S, Ctrl+Shift+S, Ctrl+N, Ctrl+Alt+P, Ctrl+Alt+D)
  useErpShortcutListener({
    completeSale: () => {
      if (previewInvoice || cancelConfirmModalOpen) return false;
      if (tab !== 'pos') {
        setTab('pos');
        return true;
      }
      if (isReadOnly) return false;
      if (isLockedViewOnly) {
        setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
        return true;
      }
      if (cart.length === 0) {
        setErrorMsg(t('Add at least one item before completing a sale.'));
        return true;
      }
      if (recheckInvoice) {
        executeCheckout('posted', verifiedEditPassword);
      } else {
        requestPostSaleConfirmation();
      }
      return true;
    },
    save: () => {
      if (isReadOnly || tab !== 'pos' || previewInvoice) return false;
      if (isLockedViewOnly) {
        setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
        return true;
      }
      if (recheckInvoice) {
        executeCheckout('posted', verifiedEditPassword);
      } else if (cart.length > 0) {
        executeCheckout('held');
      } else {
        setErrorMsg(t('Add at least one item before saving.'));
      }
      return true;
    },
    saveAndNew: () => {
      if (isReadOnly || tab !== 'pos' || previewInvoice) return false;
      if (isLockedViewOnly) {
        handleResetNewInvoice();
        return true;
      }
      if (recheckInvoice) {
        executeCheckout('posted', verifiedEditPassword);
      } else if (cart.length > 0) {
        executeCheckout('held');
        handleResetNewInvoice();
      } else {
        handleResetNewInvoice();
      }
      return true;
    },
    newEntry: () => {
      if (isReadOnly) return false;
      handleResetNewInvoice();
      return true;
    },
    printCurrent: () => {
      if (previewInvoice) return false;
      const realLoaded =
        loadedInvoice &&
        loadedInvoice.id !== 'view-only-initial' &&
        erpStore.isSameBranch(loadedInvoice.branchId, historyBranchScope)
          ? loadedInvoice
          : null;
      const scopedLastPosted =
        lastPostedInvoice && erpStore.isSameBranch(lastPostedInvoice.branchId, historyBranchScope)
          ? lastPostedInvoice
          : null;
      const latest = realLoaded || scopedLastPosted || erpStore.filterByBranch(erpStore.sales, historyBranchScope)[0];
      if (latest) {
        setPreviewFormatOverride(undefined);
        setPreviewInvoice(latest);
        return true;
      }
      setErrorMsg(t('No posted invoice available to re-print.'));
      return true;
    },
    duplicateDraft: () => {
      if (isReadOnly || cart.length === 0) return false;
      // Duplicate strictly as an UNSAVED draft (never auto-posts or mutates original invoice)
      setLoadedInvoice(null);
      setRecheckInvoice(null);
      setVerifiedEditPassword('');
      setJustFinalizedInvoice(null);
      setCart((prev) =>
        prev.map((line, idx) => ({
          ...line,
          lineId: `dup-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        }))
      );
      setPaidAmountInput('');
      setCardTipsAmountInput('');
      setCardTipsRecipientName('');
      setErrorMsg(null);
      setSuccessMsg(t('Duplicated as an unsaved draft — review items and complete sale when ready.'));
      return true;
    },
  });

  useEffect(() => {
    let zebraBuf = '';
    let zebraTs = 0;
    const listener = (e: KeyboardEvent) => {
      keydownHandlerRef.current(e);
      if (belowCostModalOpenRef.current || tab !== 'pos' || isReadOnly || cameraModalOpen) return;
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (inEditable) return;
      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (zebraBuf.length >= 2 && now - zebraTs < 260) {
          e.preventDefault();
          e.stopPropagation();
          const scanned = zebraBuf.trim();
          zebraBuf = '';
          processScannedBarcodeRef.current(scanned);
        } else {
          zebraBuf = '';
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (now - zebraTs > 180) zebraBuf = e.key;
        else zebraBuf += e.key;
        zebraTs = now;
      }
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [tab, isReadOnly, cameraModalOpen]);

  const focusNextProductSearch = () => {
    setTimeout(() => {
      const targetInput =
        lastEntryModeRef.current === 'search'
          ? getVisibleSearchInput() || getVisibleScanInput()
          : getVisibleScanInput() || getVisibleSearchInput();
      targetInput?.focus();
      targetInput?.select();
    }, 20);
  };

  const isWatchCartRow = (row: (typeof cart)[number] | undefined): boolean => {
    if (!row) return false;
    return (
      department === 'watch' ||
      row.itemType === 'watch' ||
      (row as any).recordCategory === 'watch' ||
      /\bwatch\b/i.test(row.nameEn || '') ||
      /^(wat-|watch-)/i.test(row.itemId || '') ||
      /^(wat-|watch-)/i.test(row.productCode || '')
    );
  };

  const openImeiPopupForRow = (rowIdx: number, enableMode = true) => {
    const row = cart[rowIdx];
    if (!row) return;
    // STRICT RULE: IMEI popup is ONLY for Mobile devices — NEVER for Watch, Accessories, or Repairing
    if (isWatchCartRow(row) || (row.itemType && row.itemType !== 'mobile')) {
      setImeiPopupState(null);
      return;
    }
    if (enableMode) setImeiPopupEnabled(true);
    setSelectedRowIdx(rowIdx);
    setImeiPopupState({
      rowIdx,
      imei1: row.imei1 || '',
      imei2: row.imei2 || '',
    });
    setTimeout(() => {
      imeiPopupInputRef.current?.focus();
      imeiPopupInputRef.current?.select();
    }, 30);
  };

  const applyImeiPopupValues = (nextImei1: string, nextImei2: string, shouldClose = true) => {
    if (!imeiPopupState) return;
    const idx = imeiPopupState.rowIdx;
    const clean1 = nextImei1.trim();
    const clean2 = nextImei2.trim();
    if (clean1) {
      const dupErr = isDuplicateSoldImei(clean1, idx);
      if (dupErr) {
        setErrorMsg(dupErr);
        return;
      }
    }
    updateCartLine(idx, {
      imei1: clean1 || undefined,
      imei2: !singleImeiMode ? (clean2 || undefined) : undefined,
    });
    if (shouldClose) {
      setImeiPopupState(null);
      setImeiScanForModal(false);
      lastAutoScanHandledAtRef.current = Date.now();
      focusScanBarcodeInput();
    }
  };

  const handleInlineImeiChange = (idx: number, rawVal: string, prevVal: string) => {
    const clean = rawVal.trim();
    updateCartLine(idx, { imei1: clean });
    if (imeiAutoReturnTimerRef.current) {
      window.clearTimeout(imeiAutoReturnTimerRef.current);
      imeiAutoReturnTimerRef.current = null;
    }
    const now = Date.now();
    if (!prevVal || imeiBurstRef.current.rowIdx !== idx || now - imeiBurstRef.current.startedAt > 500) {
      imeiBurstRef.current = { rowIdx: idx, startedAt: now, startLen: prevVal.length };
    }
    // If a hardware barcode scanner injects a 15-digit IMEI burst rapidly without sending Enter,
    // automatically return focus to Scan Barcode once the burst finishes.
    const burst = imeiBurstRef.current;
    const looksLikeScannerBurst =
      clean.length === 15 &&
      /^\d{15}$/.test(clean) &&
      burst.rowIdx === idx &&
      burst.startLen <= 1 &&
      now - burst.startedAt < 300;
    if (looksLikeScannerBurst) {
      imeiAutoReturnTimerRef.current = window.setTimeout(() => {
        imeiAutoReturnTimerRef.current = null;
        lastAutoScanHandledAtRef.current = Date.now();
        advancePosRowFocus(idx, 'imei1');
      }, 95);
    }
  };

  const advancePosRowFocus = (idx: number, currentField: 'warranty' | 'qty' | 'price' | 'imei1' | 'imei2') => {
    // Ignore stray trailing Enter emitted by a barcode scanner immediately after auto-fill focused Warranty
    if (currentField === 'warranty' && Date.now() - lastAutoScanHandledAtRef.current < 150) {
      return;
    }
    if (currentField === 'imei1' || currentField === 'imei2') {
      if (imeiAutoReturnTimerRef.current) {
        window.clearTimeout(imeiAutoReturnTimerRef.current);
        imeiAutoReturnTimerRef.current = null;
      }
    }
    const row = cart[idx];
    const isMobileRow = row ? !isWatchCartRow(row) && (row.itemType || department) === 'mobile' : false;
    const needsImei = isMobileRow && imeiTrackingEnabled;

    if (currentField === 'warranty') {
      const qtyInput = getVisibleRowCell('qty', idx);
      if (qtyInput && !qtyInput.disabled) {
        qtyInput.focus();
        if (qtyInput instanceof HTMLInputElement) {
          setTimeout(() => qtyInput.select(), 0);
        }
        return;
      }
    }

    if (currentField === 'warranty' || currentField === 'qty') {
      if (allowManualPrice) {
        const priceInput = getVisibleRowCell('price', idx);
        if (priceInput && !priceInput.disabled) {
          priceInput.focus();
          if (priceInput instanceof HTMLInputElement) {
            setTimeout(() => priceInput.select(), 0);
          }
          return;
        }
      }
    }

    if (currentField !== 'imei1' && currentField !== 'imei2' && needsImei) {
      setSelectedRowIdx(idx);
      if (imeiPopupEnabled) {
        openImeiPopupForRow(idx, false);
        return;
      }
      setTimeout(() => {
        const imeiInput = getVisibleRowCell('imei1', idx);
        imeiInput?.focus();
        if (imeiInput instanceof HTMLInputElement) imeiInput.select();
      }, 20);
      return;
    }

    if (currentField === 'imei1' && needsImei && !singleImeiMode) {
      const imei2Input = getVisibleRowCell('imei2', idx);
      if (imei2Input) {
        imei2Input.focus();
        if (imei2Input instanceof HTMLInputElement) imei2Input.select();
        return;
      }
    }

    // After IMEI scan/entry, ALWAYS return focus directly to Scan Barcode (never Description/Search)
    if (currentField === 'imei1' || currentField === 'imei2') {
      lastAutoScanHandledAtRef.current = Date.now();
      focusScanBarcodeInput();
      return;
    }

    // Done with this product row — return directly to Scan Barcode (or Item Code/Search if added via Search)
    focusNextProductSearch();
  };

  useEffect(() => {
    if (cart.length === 0) {
      priceBeforeFocusRef.current.clear();
      adminBelowCostApprovedRef.current.clear();
    }
  }, [cart.length]);

  useEffect(() => {
    if (belowCostModal) {
      const timer = setTimeout(() => {
        belowCostNoBtnRef.current?.focus();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [belowCostModal]);

  const focusRowSellPrice = (idx: number) => {
    setTimeout(() => {
      const priceInput = getVisibleRowCell('price', idx);
      if (priceInput && !priceInput.disabled) {
        priceInput.focus();
        if (priceInput instanceof HTMLInputElement) {
          priceInput.select();
        }
      }
    }, 25);
  };

  const isAdminApprovedBelowCost = (idx: number, row: LineItem, price: number): boolean => {
    const approved = adminBelowCostApprovedRef.current.get(idx);
    return Boolean(
      approved &&
      approved.itemId === row.itemId &&
      Math.abs(approved.price - price) < 0.0001
    );
  };

  const resolveRestorePrice = (row: LineItem, idx: number): number => {
    const cost = Number(row.purchaseCost || 0);
    const prevEntry = priceBeforeFocusRef.current.get(idx);
    const prevPrice = prevEntry && prevEntry.itemId === row.itemId ? prevEntry.price : undefined;
    const fallbackCatalog = Number(row.mrp || 0);
    if (isAdmin) {
      if (typeof prevPrice === 'number' && Number.isFinite(prevPrice) && prevPrice > 0) {
        return prevPrice;
      }
      if (fallbackCatalog >= cost && fallbackCatalog > 0) return fallbackCatalog;
      return cost > 0 ? cost : Math.max(0, row.unitPrice);
    }
    // Salesman / non-Admin must always revert to a valid non-below-cost selling price
    if (typeof prevPrice === 'number' && Number.isFinite(prevPrice) && prevPrice >= cost && prevPrice > 0) {
      return prevPrice;
    }
    if (fallbackCatalog >= cost && fallbackCatalog > 0) return fallbackCatalog;
    return cost > 0 ? cost : Math.max(0, prevPrice ?? row.unitPrice);
  };

  const openBelowCostWarning = (idx: number, enteredPrice: number, trigger: 'enter' | 'blur' | 'save') => {
    const row = cart[idx];
    if (!row) return;
    const cost = Number(row.purchaseCost || 0);
    belowCostModalOpenRef.current = true;
    setBelowCostModal({
      rowIdx: idx,
      itemName: row.nameEn,
      unit: row.unit || 'PCS',
      enteredPrice,
      costPrice: cost,
      restorePrice: resolveRestorePrice(row, idx),
      trigger,
    });
  };

  const handleSellPriceFocus = (idx: number, row: LineItem) => {
    priceBeforeFocusRef.current.set(idx, { itemId: row.itemId, price: row.unitPrice });
  };

  const validateBelowCostOnCommit = (
    idx: number,
    rawTextValue: string,
    trigger: 'enter' | 'blur'
  ): boolean => {
    const row = cart[idx];
    if (!row || isLockedViewOnly || !allowManualPrice) return false;
    if (belowCostModalOpenRef.current) return true;

    const trimmed = rawTextValue.trim();
    const prevEntry = priceBeforeFocusRef.current.get(idx);
    const prevPrice = prevEntry && prevEntry.itemId === row.itemId ? prevEntry.price : row.unitPrice;
    const effectivePrice =
      trimmed === '' || trimmed === '.'
        ? prevPrice
        : Math.max(0, Number.isFinite(parseFloat(trimmed)) ? parseFloat(trimmed) : row.unitPrice);

    const cost = Number(row.purchaseCost || 0);
    if (cost > 0 && effectivePrice < cost - 0.0001) {
      // If Admin already explicitly approved this exact row & price via "Yes" and didn't change it, don't re-prompt on pass-through
      if (
        isAdmin &&
        isAdminApprovedBelowCost(idx, row, effectivePrice) &&
        Math.abs(prevPrice - effectivePrice) < 0.0001
      ) {
        return false;
      }
      openBelowCostWarning(idx, effectivePrice, trigger);
      return true;
    }

    adminBelowCostApprovedRef.current.delete(idx);
    return false;
  };

  const handleBelowCostYes = () => {
    const modal = belowCostModal;
    belowCostModalOpenRef.current = false;
    setBelowCostModal(null);
    if (!modal) return;
    const row = cart[modal.rowIdx];
    if (isAdmin) {
      updateCartLine(modal.rowIdx, { unitPrice: modal.enteredPrice });
      if (row) {
        adminBelowCostApprovedRef.current.set(modal.rowIdx, {
          itemId: row.itemId,
          price: modal.enteredPrice,
        });
        priceBeforeFocusRef.current.set(modal.rowIdx, {
          itemId: row.itemId,
          price: modal.enteredPrice,
        });
      }
      setTimeout(() => {
        advancePosRowFocus(modal.rowIdx, 'price');
      }, 25);
    } else {
      // Salesman / non-Admin: strictly do NOT allow below-cost selling price even when clicking "Yes"
      updateCartLine(modal.rowIdx, { unitPrice: modal.restorePrice });
      if (row) {
        adminBelowCostApprovedRef.current.delete(modal.rowIdx);
        priceBeforeFocusRef.current.set(modal.rowIdx, {
          itemId: row.itemId,
          price: modal.restorePrice,
        });
      }
      setErrorMsg(
        `Below Cost Price Blocked: "${modal.itemName}" cannot be sold below Cost under a Salesman account. Reverted to ${modal.restorePrice.toFixed(2)}.`
      );
      focusRowSellPrice(modal.rowIdx);
    }
  };

  const handleBelowCostNo = () => {
    const modal = belowCostModal;
    belowCostModalOpenRef.current = false;
    setBelowCostModal(null);
    if (!modal) return;
    const row = cart[modal.rowIdx];
    updateCartLine(modal.rowIdx, { unitPrice: modal.restorePrice });
    if (row) {
      const cost = Number(row.purchaseCost || 0);
      if (modal.restorePrice >= cost) {
        adminBelowCostApprovedRef.current.delete(modal.rowIdx);
      }
      priceBeforeFocusRef.current.set(modal.rowIdx, {
        itemId: row.itemId,
        price: modal.restorePrice,
      });
    }
    focusRowSellPrice(modal.rowIdx);
  };

  const updateCartLine = (idx: number, patch: Partial<LineItem>) => {
    if (loadedInvoice) {
      setErrorMsg(t('Invoice is in View-Only mode. Click F5 New to create a new sales bill.'));
      return;
    }
    if (patch.imei1 !== undefined) {
      const dupErr = isDuplicateSoldImei(patch.imei1, idx);
      if (dupErr) {
        setErrorMsg(dupErr);
      } else {
        setErrorMsg(null);
      }
    }
    setCart((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        const isNoStockAllowed = isNoStockServiceCategory(next.category, Boolean(next.isNoStockService), next.itemType);
        if (patch.quantity !== undefined && !isNoStockAllowed) {
          const liveBranchId = recheckInvoice?.branchId || activeBranchId;
          const liveInfo = erpStore.getLiveAvailableStockForLine(next, liveBranchId, recheckInvoice?.id);
          if (!liveInfo.isNoStockService) {
            const maxAvail = liveInfo.availableStock;
            const otherRowsQty = prev.reduce(
              (s, r, j) =>
                j !== idx &&
                !isNoStockServiceCategory(r.category, Boolean(r.isNoStockService), r.itemType) &&
                (r.itemId === next.itemId || (next.barcode && r.barcode && r.barcode === next.barcode))
                  ? s + Math.max(0, Number(r.quantity || 0))
                  : s,
              0
            );
            next.availableStock = maxAvail;
            const remainingForRow = Math.max(0, maxAvail - otherRowsQty);
            if (maxAvail <= 0 || next.quantity > remainingForRow) {
              setErrorMsg(
                `Out of Stock – Billing Not Allowed: "${next.nameEn}" has only ${maxAvail} PCS available in ${erpStore.getBranchName(liveBranchId)}.`
              );
              next.quantity = Math.max(1, remainingForRow);
            }
          }
        }
        if (!discountEnabled) {
          next.discountPercent = 0;
          next.discount = 0;
        }
        const gross = Math.max(0, mulMoney(next.quantity, next.unitPrice));
        if (discountEnabled && patch.discountPercent !== undefined) {
          const pct = Math.max(0, Math.min(100, Number(patch.discountPercent) || 0));
          next.discountPercent = pct;
          next.discount = roundMoney((gross * pct) / 100);
        } else if (discountEnabled && patch.discount !== undefined) {
          const d = roundMoney(Math.max(0, Number(patch.discount) || 0));
          next.discount = d;
          next.discountPercent = gross > 0 ? Number(((d / gross) * 100).toFixed(1)) : 0;
        } else if (discountEnabled && next.discountPercent && next.discountPercent > 0) {
          next.discount = roundMoney((gross * next.discountPercent) / 100);
        }
        next.total = calcLineTotal(next.quantity, next.unitPrice, next.discount);
        return next;
      })
    );
  };

  const selectedLine = cart[selectedRowIdx] || null;
  const realLoadedFinalized =
    loadedInvoice &&
    loadedInvoice.id !== 'view-only-initial' &&
    loadedInvoice.status !== 'cancelled' &&
    (loadedInvoice.isFinalized || loadedInvoice.status === 'posted')
      ? loadedInvoice
      : null;
  const finalizedQuickPrintInvoice: SalesInvoice | null = realLoadedFinalized || justFinalizedInvoice;

  const handleQuickPrintFinalized = () => {
    if (!finalizedQuickPrintInvoice) return;
    setPrintPromptInvoice(null);
    setQuickPrintCopyMode(undefined);
    setQuickPrintInvoice(finalizedQuickPrintInvoice);
  };

  return (
    <div dir={dir} className="sales-workspace flex-1 min-h-0 flex flex-col gap-1.5 md:overflow-hidden relative">
      {/* Compact Header & Controls */}
      <div className="shrink-0 flex flex-wrap items-center justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm px-2.5 py-1.5 gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {onBack && !hideInlineBack && (
            <button
              type="button"
              onClick={handleBack}
              className="min-h-[30px] md:min-h-[26px] px-2 py-0.5 rounded-lg erp-back-btn font-bold text-[11px] shrink-0"
            >
              <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              <span className="hidden sm:inline">{t('Back')}</span>
            </button>
          )}
          {tab === 'pos' && (
            <button
              type="button"
              onClick={() => setMobileHistoryOpen((v) => !v)}
              className="md:hidden min-h-[30px] px-2 py-0.5 rounded-lg bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-300 dark:border-cyan-700 text-cyan-800 dark:text-cyan-200 font-bold text-[11px] flex items-center gap-1 shrink-0"
            >
              <History className="w-3.5 h-3.5" />
              <span>{t('Bills')}</span>
            </button>
          )}
          <div className="min-w-0 flex items-center gap-2">
            <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white tracking-tight leading-tight truncate">
              {isLoadedInvoiceReturned
                ? t('Sales Return')
                : categoryScope === 'mobile'
                ? t('Mobile Sales & Billing')
                : categoryScope === 'watch'
                ? t('Watch Sales & Billing')
                : categoryScope === 'service'
                ? t('Mobile Repairing Billing')
                : t('Sales & POS Billing (All-in-One)')}
            </h2>
            {isLoadedInvoiceReturned && loadedInvoiceReturnSummary && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-[10px] font-bold shrink-0">
                {loadedInvoiceReturnSummary.isPartiallyReturned ? t('Partial Sales Return') : t('Sales Return')}
              </span>
            )}
            {isLockedScope && !isLoadedInvoiceReturned && (
              <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/70 border border-cyan-300 dark:border-cyan-700 text-cyan-800 dark:text-cyan-200 text-[10px] font-bold shrink-0">
                {categoryScope === 'mobile'
                  ? t('Mobile Only')
                  : categoryScope === 'watch'
                  ? t('Watch Only')
                  : t('Mobile Repairing Only')}
              </span>
            )}
            {loadedInvoice && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-700 dark:text-amber-300 truncate">
                · {t('Viewing')}: <span className="ltr-keep font-semibold">{loadedInvoice.invoiceNumber}</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {canToggleSales && (
            <button
              type="button"
              onClick={() => erpStore.toggleDepartmentSales('global', !erpStore.settings.globalSalesEnabled, currentUser.role, currentUser.name)}
              className={`min-h-[28px] md:min-h-[24px] flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                erpStore.settings.globalSalesEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
              }`}
            >
              <Power className="w-3 h-3" />
              <span>{t('POS Sales')}: {erpStore.settings.globalSalesEnabled ? t('ON') : t('OFF')}</span>
            </button>
          )}

          <div className="flex bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[10px]">
            <button
              type="button"
              onClick={() => setTab('pos')}
              className={`min-h-[26px] md:min-h-[22px] px-2 py-0.5 rounded-md font-bold transition ${
                tab === 'pos'
                  ? isLoadedInvoiceReturned
                    ? 'bg-rose-600 text-white'
                    : 'bg-cyan-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {isLoadedInvoiceReturned ? t('Sales Return') : t('POS Counter')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!loadedInvoice && cart.length > 0 && tab !== 'held') {
                  requestSalesCancel({ type: 'tab', tab: 'held' });
                  return;
                }
                setTab('held');
              }}
              className={`min-h-[26px] md:min-h-[22px] px-2 py-0.5 rounded-md font-bold transition ${tab === 'held' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-400'}`}
            >
              {t('Held')} ({scopedHeldInvoices.length})
            </button>
            <button
              type="button"
              onClick={() => {
                if (!loadedInvoice && cart.length > 0 && tab !== 'history') {
                  requestSalesCancel({ type: 'tab', tab: 'history' });
                  return;
                }
                setTab('history');
              }}
              className={`min-h-[26px] md:min-h-[22px] px-2 py-0.5 rounded-md font-bold transition ${tab === 'history' ? 'bg-slate-800 text-white' : 'text-slate-600 dark:text-slate-400'}`}
            >
              {t('History')} ({scopedSalesHistory.length})
            </button>
          </div>
        </div>
      </div>

      {/* COMPACT POS FUNCTION TOOLBAR (Single Save/Hold action lives cleanly in the bottom bar — zero duplicate Save buttons) */}
      {tab === 'pos' && (() => {
        const canF5New = !isReadOnly && isLockedViewOnly;
        const canF2Edit = isLockedViewOnly && Boolean(isRealPostedLoaded && loadedInvoice && !isReadOnly);
        const canF3Undo = !isLockedViewOnly || undoStack.length > 0;
        const canSaveEdit = Boolean(recheckInvoice) && !isPosting && cart.length > 0;
        const canDeleteRow = !isLockedViewOnly && cart.length > 0;
        const canNewCustomer = !isLockedViewOnly;
        const canItemsList = !isLockedViewOnly;
        const canF7Barcode = Boolean(selectedLine || cart[0]);
        const canF8Reprint = Boolean(
          (loadedInvoice && loadedInvoice.id !== 'view-only-initial') ||
            lastPostedInvoice ||
            scopedSalesHistory.length > 0
        );
        return (
        <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1 flex flex-wrap items-center gap-1.5 text-[11px] shadow-sm">
          <button
            type="button"
            disabled={!canF5New}
            onClick={handleResetNewInvoice}
            title={canF5New ? t('Create New Sales Invoice (F5)') : t('Entry already active — press F3 Cancel / Undo first')}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('f5New', canF5New)}`}
          >
            <FilePlus2 className="w-3 h-3" /> {t('F5 New')}
          </button>
          {recheckInvoice ? (
            <button
              type="button"
              disabled={!canSaveEdit}
              onClick={() => executeCheckout('posted', verifiedEditPassword)}
              className={`min-h-[26px] md:min-h-[24px] px-3 py-0.5 rounded-md border font-semibold text-[11px] flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('savePost', canSaveEdit)}`}
            >
              <Save className="w-3 h-3" /> {t('Save')}
            </button>
          ) : (
            <button
              type="button"
              disabled={!canF2Edit}
              title={canF2Edit ? t('Edit Loaded Invoice (F2)') : t('Select a posted invoice in View-Only mode to Edit (F2)')}
              onClick={() => {
                if (isRealPostedLoaded && loadedInvoice && !isReadOnly) {
                  openAdminEditPromptForSale(loadedInvoice);
                  return;
                }
              }}
              className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('f2Edit', canF2Edit)}`}
            >
              <Edit3 className="w-3 h-3" /> {t('F2 Edit/Find')}
            </button>
          )}
          <button
            type="button"
            disabled={!canF3Undo}
            onClick={() => requestSalesCancel('undo')}
            title={canF3Undo ? t('Cancel / Undo Entry & Unlock Back (F3)') : t('Active only during F5 New or F2 Edit')}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('f3Undo', canF3Undo)}`}
          >
            <Undo2 className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} /> {t('F3 Cancel / Undo')}
          </button>
          {recheckInvoice ? (
            <span
              className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md border border-amber-500 bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0"
              title={t('Editing invoice {inv} — click Save to finish and mark Recheck', { inv: recheckInvoice.invoiceNumber })}
            >
              <Edit3 className="w-3 h-3" /> {t('Editing')}: <span className="font-mono ltr-keep">{recheckInvoice.invoiceNumber}</span>
            </span>
          ) : isRealPostedLoaded && loadedInvoice ? (
            <div className="flex items-center gap-1 shrink-0">
              {isLoadedInvoiceReturned && loadedInvoiceReturnSummary ? (
                <span
                  className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md border border-rose-500 bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-200 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0"
                  title={`${t('Sales Return')}: ${loadedInvoiceReturnSummary.returns.map((r) => r.returnNumber).join(', ')}`}
                >
                  {t('Sales Return')} ({loadedInvoiceReturnSummary.totalReturnedQty}/{loadedInvoiceReturnSummary.totalSoldQty})
                </span>
              ) : (
                <span
                  className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0"
                  title={`${t('Posted Invoice')}: ${loadedInvoice.invoiceNumber}`}
                >
                  {t('Posted')}
                </span>
              )}
              {loadedInvoice.needsRecheck && (
                <span
                  className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md border border-rose-500 bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-200 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0"
                  title={t('This sales invoice was edited and needs rechecking')}
                >
                  <AlertTriangle className="w-3 h-3" /> {t('Recheck')}
                </span>
              )}
            </div>
          ) : null}
          <button
            type="button"
            disabled={!canDeleteRow}
            onClick={handleDeleteSelectedRow}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('delete', canDeleteRow)}`}
          >
            <Trash2 className="w-3 h-3" /> {t('Delete Row')}
          </button>
          <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 hidden sm:block" />
          <button
            type="button"
            disabled={!canNewCustomer}
            onClick={() => setNewCustomerModal(true)}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('utility', canNewCustomer)}`}
          >
            <UserPlus className="w-3 h-3" /> {t('New Customer')}
          </button>
          <button
            type="button"
            disabled={!canItemsList}
            onClick={() => setItemsModalOpen(true)}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('utility', canItemsList)}`}
          >
            <ListChecks className="w-3 h-3" /> {t('Items List')}
          </button>
          {imeiTrackingEnabled && effectiveCategoryScope !== 'watch' && (
            <>
              <button
                type="button"
                disabled={isLockedViewOnly}
                onClick={() => {
                  setImeiPopupEnabled(true);
                  const targetIdx =
                    selectedLine && (selectedLine.itemType || department) === 'mobile'
                      ? selectedRowIdx
                      : cart.findIndex((c) => (c.itemType || department) === 'mobile');
                  if (targetIdx !== -1) {
                    openImeiPopupForRow(targetIdx, true);
                  } else {
                    if (!isLockedScope) {
                      const hasBranchMobiles = erpStore.searchProductsFast('', activeBranchId, 'mobile', { limit: 1 }).length > 0;
                      if (hasBranchMobiles) {
                        setDeptFilter('mobile');
                      }
                    }
                    setItemsModalOpen(true);
                    setSuccessMsg(t('IMEI Pop-Up enabled. Select a mobile item to add to cart and enter Warranty IMEI.'));
                  }
                }}
                className={`min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 border transition ${
                  isLockedViewOnly
                    ? getErpKeyBtnClass('utility', false)
                    : imeiPopupEnabled
                    ? getErpKeyBtnClass('utility', true)
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer'
                }`}
                title={t('Mobile Warranty IMEI')}
              >
                <Smartphone className="w-3 h-3" /> {t('Open IMEI')}
              </button>
              <button
                type="button"
                disabled={isLockedViewOnly}
                onClick={() => {
                  setImeiPopupEnabled(false);
                  setImeiPopupState(null);
                  setImeiScanForModal(false);
                }}
                className={`min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 border transition ${
                  isLockedViewOnly
                    ? getErpKeyBtnClass('utility', false)
                    : !imeiPopupEnabled
                    ? 'bg-slate-700 border-slate-600 text-white cursor-pointer'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer'
                }`}
              >
                {t('Off IMEI')}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={!canF7Barcode}
            onClick={() => {
              const target = selectedLine || cart[0];
              if (target) openBarcodeForCartItem(target);
            }}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('f7Barcode', canF7Barcode)}`}
            title={t('Print Unified Barcode Sticker (F7)')}
          >
            <Barcode className="w-3 h-3" /> {t('F7 Barcode Sticker')}
          </button>
          <button
            type="button"
            disabled={!canF8Reprint}
            onClick={() => {
              const realLoaded =
                loadedInvoice &&
                loadedInvoice.id !== 'view-only-initial' &&
                erpStore.isSameBranch(loadedInvoice.branchId, historyBranchScope)
                  ? loadedInvoice
                  : null;
              const scopedLastPosted =
                lastPostedInvoice && erpStore.isSameBranch(lastPostedInvoice.branchId, historyBranchScope)
                  ? lastPostedInvoice
                  : null;
              const target = realLoaded || scopedLastPosted || scopedSalesHistory[0];
              if (target) {
                setPreviewFormatOverride(undefined);
                setPreviewInvoice(target);
              } else {
                setErrorMsg(t('No posted invoice available to re-print.'));
              }
            }}
            title={t('Print / Re-Print Sales Bill (F8)')}
            className={`min-h-[26px] md:min-h-[24px] px-2.5 py-0.5 rounded-md border font-semibold flex items-center gap-1 transition whitespace-nowrap shrink-0 ${getErpKeyBtnClass('f8Print', canF8Reprint)}`}
          >
            <Printer className="w-3 h-3" /> {t('F8 Re-Print')}
          </button>

          {/* Compact Bill Creation Timestamp (far right of POS toolbar) */}
          <div className="ms-auto flex items-center shrink-0">
            {isRealPostedLoaded && loadedInvoice ? (
              <span
                className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded bg-slate-900 dark:bg-slate-950 border border-slate-700 dark:border-cyan-500/40 text-white font-mono text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap tabular-nums ltr-keep"
                title={t('Invoice Creation Timestamp')}
              >
                <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="text-slate-300 font-semibold">{t('Bill Time')}:</span>
                <span>
                  {formatInvoiceTimestamp(
                    loadedInvoice.createdAt,
                    loadedInvoice.saleDate,
                    loadedInvoice.invoiceTime || loadedInvoice.saleTime
                  )}
                </span>
              </span>
            ) : (
              <span
                className="min-h-[26px] md:min-h-[24px] px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/70 text-emerald-800 dark:text-emerald-300 font-mono text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap ltr-keep"
                title={t('Exact timestamp will be recorded upon posting')}
              >
                <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t('New Bill (Live)')}</span>
              </span>
            )}
          </div>
        </div>
        );
      })()}

      {errorMsg && (
        <div className="shrink-0 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200 text-[11px] font-semibold flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
            <span className="truncate">{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-600 dark:text-rose-400 hover:text-rose-900 dark:hover:text-white shrink-0"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {successMsg && (
        <div className="shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">{successMsg}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {lastPostedInvoice && !isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  const activeDrivers = erpStore.employees.filter((e) => !e.isDeleted && e.role === 'driver' && e.status === 'active');
                  setAssignDriverInvoice(lastPostedInvoice);
                  setDriverTaskDriverId(activeDrivers[0]?.id || '');
                  setDriverTaskAmount(String(lastPostedInvoice.balance > 0 ? lastPostedInvoice.balance : lastPostedInvoice.grandTotal));
                  setDriverTaskNotes('');
                }}
                className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-bold inline-flex items-center gap-1"
              >
                <Truck className="w-3 h-3" /> {t('Assign Driver')}
              </button>
            )}
            <button type="button" onClick={() => setSuccessMsg(null)} className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-white"><X className="w-3.5 h-3.5" /></button>
          </div>
        </div>
      )}

      {tab === 'pos' && (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-1.5 md:overflow-hidden relative">
          {/* LEFT SIDEBAR: DATE-GROUPED & AUTO-NUMBERED INVOICE HISTORY LIST */}
          <aside
            className={`${
              mobileHistoryOpen
                ? 'fixed inset-y-0 start-0 z-40 w-64 flex shadow-2xl'
                : 'hidden md:flex md:w-52 lg:w-56 xl:w-60 shrink-0'
            } flex-col min-h-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-hidden`}
          >
            <div className="shrink-0 px-2 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1 bg-slate-50 dark:bg-slate-950">
              <div className="flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                <span className="text-[11px] font-black text-slate-900 dark:text-white truncate">{t('Recent Sales History')}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileHistoryOpen(false);
                    if (!loadedInvoice && cart.length > 0) {
                      requestSalesCancel({ type: 'tab', tab: 'history' });
                      return;
                    }
                    setTab('history');
                  }}
                  className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-cyan-600 hover:text-white text-[10px] font-bold text-slate-700 dark:text-slate-300 transition tabular-nums"
                >
                  {t('All')} ({scopedSalesHistory.length})
                </button>
                {mobileHistoryOpen && (
                  <button
                    type="button"
                    onClick={() => setMobileHistoryOpen(false)}
                    className="md:hidden p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            <div className="shrink-0 p-1.5 border-b border-slate-100 dark:border-slate-800 space-y-1">
              <input
                type="text"
                value={sideHistoryQuery}
                onChange={(e) => setSideHistoryQuery(e.target.value)}
                placeholder={t('Filter Bill# / Name...')}
                className="w-full h-6 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-md px-2 text-[11px] text-slate-900 dark:text-white outline-none focus:border-cyan-500"
              />
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => stepHistoryDay(-1)}
                    title={t('Previous Day')}
                    className="p-0.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    <ChevronLeft className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => selectHistoryDay(liveTodayYmd)}
                    className={`px-1.5 py-0.5 rounded font-bold border transition ${
                      historyDateMode === 'today'
                        ? 'bg-cyan-600 text-white border-cyan-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t('Today')}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectHistoryDay(liveYesterdayYmd)}
                    className={`px-1.5 py-0.5 rounded font-bold border transition ${
                      historyDateMode === 'yesterday'
                        ? 'bg-cyan-600 text-white border-cyan-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t('Yest.')}
                  </button>
                  <button
                    type="button"
                    onClick={() => stepHistoryDay(1)}
                    title={t('Next Day')}
                    className="p-0.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    <ChevronRight className={`w-3 h-3 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryDateMode(historyDateMode === 'all' ? 'today' : 'all')}
                  className={`px-1.5 py-0.5 rounded font-bold border transition ${
                    historyDateMode === 'all'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {t('All')}
                </button>
              </div>
              {historyDateMode === 'day' && (
                <div className="flex items-center justify-between gap-1 text-[10px]">
                  <input
                    type="date"
                    value={activeHistoryDateKey}
                    onChange={(e) => selectHistoryDay(e.target.value)}
                    className="w-full h-6 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded px-1.5 font-mono text-[10px] text-slate-900 dark:text-white ltr-keep"
                  />
                </div>
              )}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {sideHistoryGrouped.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-slate-500">
                  {activeHistoryDateKey ? `${t('No invoices on')} ${activeHistoryDateKey}` : t('No recent invoices.')}
                </div>
              ) : (
                sideHistoryGrouped.map((group) => (
                  <div key={group.dateKey}>
                    <div className="sticky top-0 z-10 px-2 py-1 bg-slate-100 dark:bg-slate-800/95 border-y border-slate-200 dark:border-slate-700 flex items-center justify-between text-[10px] font-black text-slate-700 dark:text-slate-200">
                      <span className="truncate">{group.label}</span>
                      <span className="font-mono text-cyan-700 dark:text-cyan-300 tabular-nums shrink-0 ltr-keep">
                        · {group.totalCount}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {group.items.map(({ inv, customerSeq }) => {
                        const isLoaded = loadedInvoice?.id === inv.id;
                        const slice =
                          effectiveCategoryScope === 'watch' || effectiveCategoryScope === 'mobile'
                            ? erpStore.getSaleCategorySlice(inv, effectiveCategoryScope)
                            : null;
                        const displaySidebarAmount = slice?.isCombined
                          ? slice.matchingTotal
                          : erpStore.getSaleNetRevenue(inv);
                        return (
                          <div
                            key={inv.id}
                            onClick={() => {
                              if (!loadedInvoice && cart.length > 0) {
                                requestSalesCancel({ type: 'load_invoice', inv });
                                return;
                              }
                              loadInvoiceIntoPos(inv);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (!loadedInvoice && cart.length > 0) {
                                  requestSalesCancel({ type: 'load_invoice', inv });
                                  return;
                                }
                                loadInvoiceIntoPos(inv);
                              }
                            }}
                            title={`${t('Customer')} #${customerSeq} · ${inv.invoiceNumber} · ${formatInvoiceTimestamp(inv.createdAt, inv.saleDate, inv.invoiceTime || inv.saleTime)} · ${inv.customerName} · ${slice?.isCombined ? `${effectiveCategoryScope === 'watch' ? t('Watch') : t('Mobile')}: ${erpStore.formatMoney(slice.matchingTotal, currency)} / ${t('Full Bill')}: ${erpStore.formatMoney(slice.fullTotal, currency)}` : erpStore.formatMoney(erpStore.getSaleNetRevenue(inv), currency)}`}
                            className={`group w-full flex items-center justify-between gap-1 px-2 py-1 text-[10px] cursor-pointer transition ${
                              isLoaded
                                ? 'bg-cyan-100/80 dark:bg-cyan-950/60 text-cyan-900 dark:text-cyan-100'
                                : 'hover:bg-cyan-50/70 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="font-mono font-black text-cyan-700 dark:text-cyan-300 shrink-0 tabular-nums ltr-keep">
                                  {t('Customer')} #{customerSeq}
                                </span>
                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                <span className="font-mono font-semibold text-slate-500 dark:text-slate-400 truncate ltr-keep">
                                  {inv.invoiceNumber}
                                </span>
                                {slice?.isCombined && (
                                  <span className="px-1 py-0 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700 font-semibold text-[8.5px] leading-[13px] shrink-0">
                                    {t('Combined')}
                                  </span>
                                )}
                                {inv.needsRecheck && (
                                  <span className="px-1 py-0 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 font-semibold text-[9px] shrink-0">
                                    {t('Recheck')}
                                  </span>
                                )}
                                {erpStore.getSalesReturnsForInvoice({ id: inv.id, invoiceNumber: inv.invoiceNumber, branchId: inv.branchId }).length > 0 && (
                                  <span className="px-1 py-0 rounded bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 font-semibold text-[8.5px] leading-[13px] shrink-0 whitespace-nowrap">
                                    {t('Return')}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1 min-w-0">
                                <div className="flex items-center gap-1 min-w-0">
                                  <span className={`truncate font-medium ${inv.status === 'cancelled' ? 'line-through text-rose-600' : 'text-slate-700 dark:text-slate-300'}`}>
                                    {inv.customerName || t('Cash Sale')}
                                  </span>
                                  {(() => {
                                    const pm = String(inv.paymentMethod || '').trim().toLowerCase();
                                    const splitCash = Number(inv.splitPayment?.cash || 0);
                                    const splitCard = Number(inv.splitPayment?.card || 0);
                                    const cardGross = Number(inv.cardGrossAmount || 0);
                                    let badgeText = 'Cash';
                                    if (splitCash > 0 && splitCard > 0) {
                                      badgeText = 'Cash+Card';
                                    } else if (pm === 'split') {
                                      badgeText = splitCard > 0 && splitCash <= 0 ? 'Card' : splitCash > 0 && splitCard <= 0 ? 'Cash' : 'Cash+Card';
                                    } else if (pm === 'card' || pm.includes('card') || pm.includes('atm')) {
                                      badgeText = 'Card';
                                    } else if (cardGross > 0) {
                                      badgeText = splitCash > 0 ? 'Cash+Card' : 'Card';
                                    }
                                    const badgeColorCls =
                                      badgeText === 'Card'
                                        ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-300/80 dark:border-emerald-700/80'
                                        : badgeText === 'Cash+Card'
                                        ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/80'
                                        : 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border-blue-300/80 dark:border-blue-700/80';
                                    return (
                                      <span className={`inline-flex items-center px-1 py-0 rounded border text-[8.5px] font-bold leading-[13px] shrink-0 whitespace-nowrap ltr-keep ${badgeColorCls}`}>
                                        {badgeText}
                                      </span>
                                    );
                                  })()}
                                </div>
                                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums ltr-keep">
                                  {displaySidebarAmount.toFixed(0)}
                                </span>
                              </div>
                              {(() => {
                                const timeLabel = formatInvoiceTimeOnly(inv.createdAt, inv.invoiceTime || inv.saleTime);
                                if (!timeLabel) return null;
                                return (
                                  <div className="text-[9px] font-mono text-slate-400 dark:text-slate-500 tabular-nums ltr-keep leading-tight">
                                    {timeLabel}
                                  </div>
                                );
                              })()}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewFormatOverride(undefined);
                                setPreviewInvoice(inv);
                              }}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-cyan-600 shrink-0"
                              title={t('Print Invoice')}
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>

          {mobileHistoryOpen && (
            <div
              onClick={() => setMobileHistoryOpen(false)}
              className="md:hidden fixed inset-0 z-30 bg-black/45"
            />
          )}

          {/* MAIN BILLING WORKSPACE COLUMN */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-1 md:overflow-hidden">
          {/* Compact Top Dept / Invoice / Customer Bar */}
          <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm px-2 py-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
              <div className="flex flex-wrap items-center gap-1 min-w-0">
                <span className="text-slate-500 font-bold uppercase me-0.5">{t('Category')}:</span>
                {isLockedScope ? (
                  <span className="px-2 py-0.5 rounded font-bold border bg-cyan-600 border-cyan-500 text-white">
                    {categoryScope === 'mobile'
                      ? t('Mobile Only (Isolated)')
                      : categoryScope === 'watch'
                      ? t('Watch Only (Isolated)')
                      : t('Mobile Repairing Only (Isolated)')}
                  </span>
                ) : (
                  <>
                    {(
                      [
                        { id: 'all', label: t('All-in-One') },
                        { id: 'mobile', label: t('Mobile') },
                        { id: 'watch', label: t('Watch') },
                        { id: 'service', label: t('Mobile Repairing') },
                      ] as const
                    ).map((opt) => (
                      <button
                        type="button"
                        key={opt.id}
                        disabled={isLockedViewOnly}
                        onClick={() => {
                          setDeptFilter(opt.id);
                          setHistoryCategoryFilter(opt.id);
                          if (opt.id === 'mobile' || opt.id === 'watch' || opt.id === 'service') {
                            setDepartment(opt.id);
                            setInvoiceFormat(opt.id);
                          } else {
                            setDepartment('mobile');
                            setInvoiceFormat('normal');
                          }
                        }}
                        className={`px-1.5 py-0.5 rounded font-bold border transition disabled:opacity-50 ${
                          effectiveCategoryScope === opt.id
                            ? 'bg-cyan-600 border-cyan-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1 min-w-0">
                {loadedInvoice ? (
                  <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-[10px]">
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-100 ltr-keep">
                      {isRealPostedLoaded ? loadedInvoice.invoiceNumber : t('Press F5 New')}
                    </span>
                    {isRealPostedLoaded && loadedInvoice.needsRecheck && (
                      <span className="px-1.5 py-0.2 rounded border border-rose-400 bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-200 font-semibold text-[10px]">
                        {t('Recheck')}
                      </span>
                    )}
                    {isRealPostedLoaded && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewFormatOverride(undefined);
                          setPreviewInvoice(loadedInvoice);
                        }}
                        className="px-1.5 py-0.2 rounded bg-cyan-600 text-white font-semibold"
                      >
                        {t('Reprint')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResetNewInvoice}
                      className="px-1.5 py-0.2 rounded bg-slate-700 text-white font-semibold"
                    >
                      {t('F5 New')}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300 ltr-keep tabular-nums">
                      {recheckInvoice ? recheckInvoice.invoiceNumber : nextInvoiceNum}
                    </span>
                    {recheckInvoice && (
                      <>
                        <span className="px-1.5 py-0.5 rounded border border-amber-400 bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-semibold text-[10px] ltr-keep">
                          {t('Editing')}
                        </span>
                        <button
                          type="button"
                          disabled={isPosting || cart.length === 0}
                          onClick={() => executeCheckout('posted', verifiedEditPassword)}
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[10px] flex items-center gap-1 disabled:opacity-40"
                        >
                          <Save className="w-3 h-3" /> {t('Save')}
                        </button>
                      </>
                    )}
                  </div>
                )}
                <select
                  disabled={isLockedViewOnly}
                  value={invoiceFormat}
                  onChange={(e) => setInvoiceFormat(e.target.value as InvoiceFormatType)}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-[10px] text-slate-900 dark:text-white font-semibold disabled:opacity-50"
                >
                  <option value="normal">{t('Normal Format')}</option>
                  <option value="vat">{t('VAT Format')}</option>
                  <option value="mobile">{t('Mobile Invoice')}</option>
                  <option value="watch">{t('Watch Invoice')}</option>
                  <option value="service">{t('Service Invoice')}</option>
                  <option value="warranty_a4">{t('A4 Warranty (2-Copy)')}</option>
                </select>
                <div
                  title={t('Currency is locked in Settings (only Admin can change from Settings).')}
                  className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold select-none"
                >
                  <Lock className="w-2.5 h-2.5 opacity-70" />
                  <span>{currency}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <div className="flex-1 min-w-[200px] grid grid-cols-3 gap-1">
                <select
                  disabled={isLockedViewOnly}
                  value={customerId}
                  onChange={(e) => {
                    const p = customers.find((c) => c.id === e.target.value);
                    setCustomerId(e.target.value);
                    if (p) {
                      setCustomerName(p.name);
                      setCustomerPhone(p.phone || '');
                      setCustomerAddress(p.address || '');
                    }
                  }}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 h-6 text-[11px] text-cyan-700 dark:text-cyan-300 font-semibold truncate min-w-0 disabled:opacity-60"
                  title={t('Customer (Optional)')}
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.currentBalance > 0 ? `(${t('Due')}: ${c.currentBalance})` : ''}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  disabled={isLockedViewOnly}
                  readOnly={isLockedViewOnly}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={t('Cash Sale')}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-1.5 h-6 text-[11px] text-slate-900 dark:text-white min-w-0 disabled:opacity-60"
                />
                <PhoneNumberInput
                  compact
                  disabled={isLockedViewOnly}
                  value={customerPhone}
                  onChange={setCustomerPhone}
                  placeholder={t('Phone / WhatsApp')}
                  ariaLabel={t('Phone / WhatsApp')}
                  className="min-w-0"
                />
              </div>

              {activeNoStockServices.length > 0 && (
                <div className="flex items-center gap-1 shrink-0">
                  <Wrench className="w-3 h-3 text-purple-600 shrink-0" />
                  <select
                    disabled={isLockedViewOnly}
                    value={selectedNoStockServiceId}
                    onChange={(e) => setSelectedNoStockServiceId(e.target.value)}
                    className="max-w-[165px] h-6 bg-slate-50 dark:bg-slate-950 border border-purple-300 dark:border-purple-800 rounded px-1.5 text-[10px] text-slate-900 dark:text-white font-semibold disabled:opacity-50"
                  >
                    <option value="">-- {t('No Stock Item / Service')} --</option>
                    {activeNoStockServices.map((srv) => (
                      <option key={srv.id} value={srv.id}>
                        {srv.serviceName} ({srv.serviceCode}) — {currency} {srv.sellingPrice.toFixed(2)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isLockedViewOnly || !selectedNoStockServiceId}
                    onClick={() => {
                      const srv = activeNoStockServices.find((s) => s.id === selectedNoStockServiceId);
                      if (!srv) return;
                      const translated = srv.localName || resolveTranslatedName(srv.serviceName, effectiveLocalLang);
                      const target = srv.noStockTargetCategory;
                      const lineRecCat: RecordCategory =
                        target === 'normal'
                          ? effectiveCategoryScope === 'watch'
                            ? 'watch'
                            : effectiveCategoryScope === 'mobile'
                            ? 'mobile'
                            : 'general_accessories'
                          : target;
                      addProductToCart({
                        itemId: srv.id,
                        itemType: srv.itemType,
                        category: target === 'repairing' ? 'No Stock Service' : 'No Stock Item',
                        recordCategory: lineRecCat,
                        isNoStockService: true,
                        noStockTargetCategory: target,
                        productCode: srv.serviceCode,
                        unit: target === 'repairing' ? 'SRV' : 'PCS',
                        nameEn: srv.serviceName,
                        localName: translated,
                        nameSecondary: translated,
                        barcode: srv.barcode || srv.serviceCode,
                        warranty: target === 'repairing' ? 'Service' : 'No Warranty',
                        quantity: 1,
                        unitPrice: srv.sellingPrice,
                        purchaseCost: srv.purchasePrice || 0,
                        discountPercent: 0,
                        discount: 0,
                        total: srv.sellingPrice,
                      });
                      setSelectedNoStockServiceId('');
                    }}
                    className="h-6 px-2 bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white rounded text-[10px] font-bold flex items-center gap-0.5"
                  >
                    <Plus className="w-3 h-3" /> {t('Add')}
                  </button>
                  {onNavigateModule && (
                    <button
                      type="button"
                      onClick={() => onNavigateModule('no_stock_service')}
                      className="hidden sm:inline-flex items-center h-6 px-1.5 rounded bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 text-[10px] font-bold"
                    >
                      {t('Manage Services')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* FIXED-HEIGHT, COMPACT & INTERNALLY SCROLLABLE 12-COLUMN PRODUCT ITEM TABLE */}
          <div className="flex-1 min-h-[240px] md:min-h-0 flex flex-col md:overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm">
            {(recheckInvoice || (isRealPostedLoaded && loadedInvoice?.needsRecheck) || isLoadedInvoiceReturned) && (
              <div className="shrink-0 px-2.5 py-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                {recheckInvoice ? (
                  <>
                    <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{t('Editing Sales Invoice')}:</span>
                      <span className="font-mono ltr-keep">{recheckInvoice.invoiceNumber}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isPosting || cart.length === 0}
                      onClick={() => executeCheckout('posted', verifiedEditPassword)}
                      className="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1 shadow-sm disabled:opacity-40 transition"
                    >
                      <Save className="w-3 h-3" /> {t('Save')}
                    </button>
                  </>
                ) : (
                  <div className="flex flex-col gap-0.5 w-full">
                    {isLoadedInvoiceReturned && loadedInvoiceReturnSummary && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-rose-700 dark:text-rose-300">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
                          <span className="uppercase tracking-wide font-bold">{t('Sales Return')}</span>
                          <span className="font-mono text-[10px] ltr-keep">
                            ({loadedInvoiceReturnSummary.returns.map((r) => r.returnNumber).join(', ')})
                          </span>
                          <span className="text-[10px] font-normal text-slate-700 dark:text-slate-300">
                            {loadedInvoiceReturnSummary.returnedItemSummary
                              .map((ri) => `${ri.nameEn} ×${ri.quantity}${ri.barcode ? ` [BC: ${ri.barcode}]` : ''}`)
                              .join(' • ')}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] font-bold ltr-keep shrink-0">
                          {t('Returned')}: {loadedInvoiceReturnSummary.totalReturnedQty}/{loadedInvoiceReturnSummary.totalSoldQty} · {currency} {loadedInvoiceReturnSummary.totalRefunded.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {isRealPostedLoaded && loadedInvoice?.needsRecheck && (
                      <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{t('Recheck')}</span>
                        <span className="text-[10px] font-normal text-slate-600 dark:text-slate-400">
                          — {t('This sales invoice was edited and requires rechecking.')}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div
              ref={tableScrollRef}
              className="hidden md:block flex-1 min-h-0 overflow-y-auto overflow-x-auto"
            >
              <table className="w-full border-collapse text-[11px]">
                <thead className="sticky top-0 z-10 bg-[#EFE0E5] dark:bg-slate-950 text-[#6F102D] dark:text-slate-300 uppercase font-bold border-b border-[#8A1538]/25 dark:border-slate-800 text-[10px]">
                  <tr>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1 py-1 text-center w-14">{t('Sr No')}</th>
                    <th className={`border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 ${isRtl ? 'text-right' : 'text-left'} w-20`}>{t('Item Code')}</th>
                    <th className={`border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 ${isRtl ? 'text-right' : 'text-left'} w-28`}>{t('Barcode')}</th>
                    <th className={`border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 ${isRtl ? 'text-right' : 'text-left'} min-w-[165px]`}>{t('Description')}</th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1 py-1 text-left w-24">{t('Warranty')}</th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1 py-1 text-center w-11">{t('Unit')}</th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1 py-1 text-right w-14">{t('Qty')}</th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right w-20">
                      <div className="flex items-center justify-end gap-1">
                        <span>{t('L/C')}</span>
                        <button
                          type="button"
                          onClick={requestToggleCost}
                          className="p-0.5 rounded hover:bg-white/60 dark:hover:bg-slate-800"
                          title={canRevealCost ? t('Hide Cost (F11)') : t('Show Cost (F11)')}
                        >
                          {canRevealCost ? <Eye className="w-2.5 h-2.5 text-emerald-600" /> : <EyeOff className="w-2.5 h-2.5 text-amber-600" />}
                        </button>
                      </div>
                    </th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right w-20">{t('Sell Price')}</th>
                    <th className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right w-20">{t('Total')}</th>
                    <th className={`px-1.5 py-1 ${isRtl ? 'text-right' : 'text-left'} min-w-[175px] w-44`}>{t('IMEI')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(() => {
                    const viewInv = loadedInvoice;
                    const loadedCombinedSlice =
                      viewInv &&
                      !recheckInvoice &&
                      (effectiveCategoryScope === 'watch' || effectiveCategoryScope === 'mobile')
                        ? erpStore.getSaleCategorySlice(viewInv, effectiveCategoryScope)
                        : null;
                    if (!viewInv || !loadedCombinedSlice?.isCombined) return null;
                    return (
                      <tr className="bg-indigo-50/90 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 text-[10.5px] font-bold">
                        <td colSpan={10} className="px-2.5 py-1.5">
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9.5px] font-black uppercase">
                              {t('Combined Invoice')}
                            </span>
                            <span>
                              {viewInv.invoiceNumber} · {effectiveCategoryScope === 'watch' ? t('Watch Items') : t('Mobile Items')} ({loadedCombinedSlice.matchingItems.length}/{loadedCombinedSlice.fullItemCount})
                            </span>
                            <span className="font-mono ltr-keep">
                              {effectiveCategoryScope === 'watch' ? t('Watch') : t('Mobile')}: {erpStore.formatMoney(loadedCombinedSlice.matchingTotal, currency)}
                            </span>
                            <span className="font-mono text-slate-600 dark:text-slate-300 ltr-keep">
                              ({t('Full Bill')}: {erpStore.formatMoney(loadedCombinedSlice.fullTotal, currency)})
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  })()}
                  {cart.map((item, idx) => {
                    if (
                      loadedInvoice &&
                      !recheckInvoice &&
                      (effectiveCategoryScope === 'watch' || effectiveCategoryScope === 'mobile')
                    ) {
                      const slice = erpStore.getSaleCategorySlice(loadedInvoice, effectiveCategoryScope);
                      if (
                        slice.isCombined &&
                        !slice.matchingItems.some(
                          (m) =>
                            m.itemId === item.itemId &&
                            m.nameEn === item.nameEn &&
                            (m.imei1 || '') === (item.imei1 || '') &&
                            Number(m.total || 0) === Number(item.total || 0)
                        )
                      ) {
                        return null;
                      }
                    }
                    const cost = Number(item.purchaseCost || 0);
                    const livePriceCode =
                      erpStore.resolveLivePriceCodeForLineItem(
                        item,
                        loadedInvoice?.branchId && loadedInvoice.branchId !== 'ALL'
                          ? loadedInvoice.branchId
                          : activeBranchId
                      ).priceCode ||
                      item.priceCode ||
                      item.costCode ||
                      '';
                    const qty = Number(item.quantity) || 0;
                    const lineTotal = Number.isFinite(Number(item.total))
                      ? Number(item.total)
                      : Number(item.unitPrice || 0) * qty - Number(item.discount || 0);
                    const itemGlobalDisc =
                      globalDiscount > 0 && cartLinesGrossSum > 0
                        ? (Math.max(0, lineTotal) / cartLinesGrossSum) * globalDiscount
                        : 0;
                    const itemCardDeduction =
                      cartCardDeduction > 0 && cartLinesGrossSum > 0
                        ? (Math.max(0, lineTotal) / cartLinesGrossSum) * cartCardDeduction
                        : 0;
                    const itemNetRevenue = Number(Math.max(0, lineTotal - itemGlobalDisc - itemCardDeduction).toFixed(2));
                    const itemProfit = Number((itemNetRevenue - cost * qty).toFixed(2));
                    const minAllowed = item.minAllowedPrice ?? cost + minProfitQar;
                    const isLoss = cost > 0 && item.unitPrice < cost;
                    const isBelowMin = cost > 0 && item.unitPrice < minAllowed;
                    const isSelected = selectedRowIdx === idx;
                    const isMobileRow = (item.itemType || department) === 'mobile';
                    const overBranchStock = typeof item.availableStock === 'number' && item.quantity > item.availableStock;
                    const rowBc = item.barcode || '';
                    return (
                      <tr
                        key={item.itemId + '-' + idx}
                        tabIndex={0}
                        data-erp-nav-row="true"
                        onFocus={() => setSelectedRowIdx(idx)}
                        onClick={() => setSelectedRowIdx(idx)}
                        onDoubleClick={() => openDetailsForProduct(item.itemId, item.itemType, item.isNoStockService, 'purchases', true)}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget) {
                            if (e.key === 'ArrowDown' && idx < cart.length - 1) {
                              e.preventDefault();
                              setSelectedRowIdx(idx + 1);
                            } else if (e.key === 'ArrowUp' && idx > 0) {
                              e.preventDefault();
                              setSelectedRowIdx(idx - 1);
                            }
                          }
                        }}
                        title={!item.isNoStockService ? t('Double-click row for Read-Only Stock & Purchase Details') : undefined}
                        className={`cursor-pointer transition ${
                          isLoss
                            ? 'bg-rose-50/70 dark:bg-rose-950/20 hover:bg-rose-100/70 dark:hover:bg-rose-950/40'
                            : isSelected
                            ? 'bg-cyan-50/80 dark:bg-cyan-950/35 hover:bg-cyan-100/70 dark:hover:bg-cyan-950/50'
                            : 'hover:bg-cyan-50/40 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1 py-0.5 text-center font-mono font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                          <div className="flex items-center justify-center gap-0.5">
                            <span className="ltr-keep">{idx + 1}</span>
                            {!item.isNoStockService && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openDetailsForProduct(item.itemId, item.itemType, item.isNoStockService, 'purchases');
                                  }}
                                  className="text-indigo-500 hover:text-indigo-700 p-0.5"
                                  title={t('Purchase Details')}
                                >
                                  <Eye className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openBarcodeForCartItem(item);
                                  }}
                                  className="text-cyan-600 hover:text-cyan-800 p-0.5"
                                  title={t('Print Unified Barcode Sticker')}
                                >
                                  <Barcode className="w-3 h-3" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              disabled={isLockedViewOnly}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isLockedViewOnly) return;
                                pushUndoState(cart);
                                setCart(cart.filter((_, i) => i !== idx));
                              }}
                              className="text-slate-400 hover:text-rose-600 disabled:opacity-30 p-0.5"
                              title={t('Remove Row')}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:text-slate-300 ltr-keep truncate max-w-[90px]">
                          {item.productCode || '-'}
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-700 dark:text-cyan-300 ltr-keep">
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <span className="truncate">{rowBc || '-'}</span>
                            {rowBc && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyBarcodeValue(rowBc, `row-${idx}`);
                                }}
                                className="text-slate-400 hover:text-cyan-600 shrink-0"
                                title={t('Copy Barcode')}
                              >
                                {copiedBarcodeKey === `row-${idx}` ? (
                                  <Check className="w-2.5 h-2.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-2.5 h-2.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-0.5 min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white leading-tight truncate">
                            {formatProductDisplayName(item.nameEn, item.ram, item.storage)}
                            {cleanDisplayColor(item.color) && !(item.itemType === 'mobile' && !mobileColorEnabled) && (
                              <span className="ms-1 text-[10px] text-slate-500 dark:text-slate-400">
                                ({cleanDisplayColor(item.color)})
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {isLoadedInvoiceReturned && loadedInvoiceReturnSummary && (loadedInvoiceReturnSummary.lineReturnedQty[idx] || 0) > 0 && (
                              <span className="text-[9px] font-mono font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/70 border border-rose-300 dark:border-rose-700 px-1 rounded ltr-keep shrink-0">
                                {t('Sales Return')}: {loadedInvoiceReturnSummary.lineReturnedQty[idx]}/{item.quantity}
                              </span>
                            )}
                            {item.localName && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate" dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}>{item.localName}</span>
                            )}
                            {item.batchNumber && (
                              <button
                                type="button"
                                disabled={isLockedViewOnly || item.isNoStockService}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isLockedViewOnly || item.isNoStockService) return;
                                  const batches = erpStore.getActiveBatchesForProduct(activeBranchId, {
                                    itemId: item.itemId,
                                    barcode: item.barcode,
                                    productCode: item.productCode,
                                    itemType: item.itemType,
                                  });
                                  if (batches.length > 0) {
                                    const fpMatch = erpStore.searchProductsFast(item.barcode || item.productCode || item.nameEn, activeBranchId, 'all', { limit: 10 }).find((x) => x.id === item.itemId);
                                    if (fpMatch) {
                                      setBatchPickerState({
                                        fp: { ...fpMatch, batches },
                                        focusQtyAfterAdd: false,
                                        replaceRowIdx: idx,
                                      });
                                    }
                                  }
                                }}
                                title={t('Click to switch stock batch')}
                                className="text-[9px] font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-1 rounded hover:bg-indigo-100 disabled:hover:bg-indigo-50 ltr-keep shrink-0"
                              >
                                {item.batchNumber}
                              </button>
                            )}
                          </div>
                          {overBranchStock && (
                            <div className="text-[10px] text-rose-700 dark:text-rose-300 font-bold">
                              {t('Out of Stock – Billing Not Allowed')} ({t('Avail')}: {item.availableStock} PCS)
                            </div>
                          )}
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 p-0.5" onClick={(e) => e.stopPropagation()}>
                          <WarrantyField
                            compact
                            selectRef={(el) => {
                              posCellRefs.current[`warranty-${idx}`] = el;
                            }}
                            disabled={isLockedViewOnly || Boolean(item.isNoStockService)}
                            value={item.warranty || ''}
                            onChange={(val) => updateCartLine(idx, { warranty: val })}
                            onEnter={() => advancePosRowFocus(idx, 'warranty')}
                          />
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1 py-0.5 text-center font-mono text-[10px] text-slate-600 dark:text-slate-300">
                          {item.piecesPerBox && item.piecesPerBox > 1 && !item.isNoStockService ? (
                            <div className="flex flex-col items-center gap-0.5">
                              <button
                                type="button"
                                disabled={isLockedViewOnly}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const ppb = normalizePiecesPerBox(item.piecesPerBox);
                                  if (item.unitMode === 'box') {
                                    updateCartLine(idx, { unitMode: 'piece', boxQty: undefined, unit: 'PCS' });
                                  } else {
                                    const maxBoxes = Math.max(
                                      1,
                                      Math.floor((typeof item.availableStock === 'number' ? item.availableStock : ppb) / ppb)
                                    );
                                    const nextBoxes = Math.min(maxBoxes, Math.max(1, Math.floor((item.quantity || 1) / ppb) || 1));
                                    updateCartLine(idx, {
                                      unitMode: 'box',
                                      boxQty: nextBoxes,
                                      unit: 'BOX',
                                      quantity: calculateTotalPiecesFromBoxes(nextBoxes, ppb),
                                    });
                                  }
                                }}
                                title={
                                  typeof item.availableStock === 'number'
                                    ? `Stock: ${splitPiecesToBoxesAndLoose(item.availableStock, item.piecesPerBox).formattedLabel} — Click to toggle PCS / BOX`
                                    : `1 Box = ${item.piecesPerBox} PCS`
                                }
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black border cursor-pointer transition ${
                                  item.unitMode === 'box'
                                    ? 'bg-cyan-600 text-white border-cyan-700'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-cyan-500'
                                }`}
                              >
                                {item.unitMode === 'box' ? `BOX (${item.piecesPerBox})` : 'PCS'}
                              </button>
                            </div>
                          ) : (
                            item.unit || 'PCS'
                          )}
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 p-0.5">
                          {item.unitMode === 'box' && item.piecesPerBox && item.piecesPerBox > 1 ? (
                            <div className="flex flex-col gap-0.5">
                              <NumericInput
                                inputRef={(el) => {
                                  posCellRefs.current[`qty-${idx}`] = el;
                                }}
                                mode="integer"
                                min={1}
                                defaultOnBlur={1}
                                preserveOnEmptyBlur={true}
                                max={
                                  !item.isNoStockService && typeof item.availableStock === 'number'
                                    ? Math.max(1, Math.floor(item.availableStock / item.piecesPerBox))
                                    : undefined
                                }
                                disabled={isLockedViewOnly}
                                value={item.boxQty || Math.max(1, Math.floor(item.quantity / item.piecesPerBox))}
                                onChangeValue={(boxes) => {
                                  const cleanBoxes = Math.max(1, Math.round(boxes));
                                  updateCartLine(idx, {
                                    unitMode: 'box',
                                    boxQty: cleanBoxes,
                                    quantity: calculateTotalPiecesFromBoxes(cleanBoxes, item.piecesPerBox!),
                                  });
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    advancePosRowFocus(idx, 'qty');
                                  }
                                }}
                                className={`w-full h-6 bg-cyan-50/70 dark:bg-cyan-950/40 focus:bg-white dark:focus:bg-slate-950 border rounded px-1 text-right font-mono text-[11px] font-bold tabular-nums text-cyan-900 dark:text-cyan-200 disabled:opacity-65 ${
                                  overBranchStock ? 'border-rose-500 text-rose-700 dark:text-rose-300' : 'border-cyan-400 dark:border-cyan-700'
                                }`}
                              />
                              <div className="text-[8.5px] font-mono text-right text-cyan-700 dark:text-cyan-400 font-bold leading-none">
                                = {item.quantity} PCS
                              </div>
                            </div>
                          ) : (
                            <NumericInput
                              inputRef={(el) => {
                                posCellRefs.current[`qty-${idx}`] = el;
                              }}
                              mode="integer"
                              min={1}
                              defaultOnBlur={1}
                              preserveOnEmptyBlur={true}
                              max={!item.isNoStockService && typeof item.availableStock === 'number' ? Math.max(1, item.availableStock) : undefined}
                              disabled={isLockedViewOnly}
                              value={item.quantity}
                              onChangeValue={(qty) => updateCartLine(idx, { quantity: qty, unitMode: 'piece', boxQty: undefined })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  advancePosRowFocus(idx, 'qty');
                                }
                              }}
                              className={`w-full h-6 bg-transparent focus:bg-white dark:focus:bg-slate-950 border rounded px-1 text-right font-mono text-[11px] font-bold tabular-nums text-slate-900 dark:text-white disabled:opacity-65 ${
                                overBranchStock ? 'border-rose-500 text-rose-700 dark:text-rose-300' : 'border-slate-300 dark:border-slate-700'
                              }`}
                            />
                          )}
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-0.5 text-right font-mono text-[10px] tabular-nums text-amber-700 dark:text-amber-300 font-semibold ltr-keep">
                          {canRevealCost ? (
                            <span>
                              {cost.toFixed(2)}
                              {canSeePricePoints && livePriceCode ? (
                                <span className="ms-0.5 text-[9px] opacity-80">({livePriceCode})</span>
                              ) : null}
                            </span>
                          ) : (
                            <span>
                              {MASKED_COST_TEXT}
                              {canSeePricePoints && livePriceCode ? (
                                <span className="ms-0.5 text-[9px] opacity-85">({livePriceCode})</span>
                              ) : null}
                            </span>
                          )}
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 p-0.5">
                          <NumericInput
                            inputRef={(el) => {
                              posCellRefs.current[`price-${idx}`] = el;
                            }}
                            mode="decimal"
                            min={0}
                            defaultOnBlur={0}
                            preserveOnEmptyBlur={true}
                            disabled={!allowManualPrice || isLockedViewOnly}
                            value={item.unitPrice}
                            onChangeValue={(val) => updateCartLine(idx, { unitPrice: Math.max(0, val) })}
                            onFocus={() => handleSellPriceFocus(idx, item)}
                            onBlur={(e) => {
                              validateBelowCostOnCommit(idx, e.currentTarget.value, 'blur');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                e.stopPropagation();
                                const blocked = validateBelowCostOnCommit(idx, e.currentTarget.value, 'enter');
                                if (!blocked) {
                                  advancePosRowFocus(idx, 'price');
                                }
                              }
                            }}
                            className={`w-full h-6 bg-transparent focus:bg-white dark:focus:bg-slate-950 border rounded px-1 text-right font-mono text-[11px] font-bold tabular-nums ${
                              isBelowMin
                                ? 'border-amber-500 text-amber-700 dark:text-amber-300'
                                : 'border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                            } disabled:opacity-60`}
                          />
                        </td>
                        <td className="border-r border-slate-200 dark:border-slate-800 px-1.5 py-0.5 text-right font-mono tabular-nums">
                          <div className="font-black text-[11px] text-emerald-700 dark:text-emerald-400 leading-tight ltr-keep">
                            {item.total.toFixed(2)}
                          </div>
                          {canSeeItemWiseProfit && (
                            <div
                              className={`text-[9.5px] font-bold leading-tight whitespace-nowrap ltr-keep ${
                                itemProfit < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                              title={
                                itemCardDeduction > 0
                                  ? `${t('Profit')}: ${t('Net Received')} ${itemNetRevenue.toFixed(2)} - ${canRevealCost ? (cost * qty).toFixed(2) : MASKED_COST_TEXT}`
                                  : `${t('Profit')}: (${Number(item.unitPrice || 0).toFixed(2)} - ${canRevealCost ? cost.toFixed(2) : MASKED_COST_TEXT}) × ${qty}`
                              }
                            >
                              {itemProfit < 0
                                ? `${t('Loss')}: -${currency} ${Math.abs(itemProfit).toFixed(2)}`
                                : `${t('Profit')}: ${currency} ${itemProfit.toFixed(2)}`}
                            </div>
                          )}
                        </td>
                        <td className="p-0.5" onClick={(e) => e.stopPropagation()}>
                          {isMobileRow && imeiTrackingEnabled ? (
                            <div className="flex items-center gap-0.5">
                              <input
                                ref={(el) => {
                                  posCellRefs.current[`imei1-${idx}`] = el;
                                }}
                                type="text"
                                disabled={isLockedViewOnly}
                                readOnly={isLockedViewOnly}
                                value={item.imei1 || ''}
                                onChange={(e) => handleInlineImeiChange(idx, e.target.value, item.imei1 || '')}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    advancePosRowFocus(idx, 'imei1');
                                  }
                                }}
                                placeholder={t('Warranty IMEI')}
                                className="w-full min-w-[96px] h-6 bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-700 focus:border-cyan-500 rounded px-1 font-mono text-[10px] text-slate-900 dark:text-white outline-none ltr-keep disabled:opacity-60"
                              />
                              <button
                                type="button"
                                disabled={isLockedViewOnly}
                                onClick={() => openImeiPopupForRow(idx, true)}
                                className="h-6 px-1.5 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-[9px] font-bold shrink-0"
                                title={t('Mobile Warranty IMEI')}
                              >
                                IMEI
                              </button>
                              <button
                                type="button"
                                disabled={isLockedViewOnly}
                                onClick={() => {
                                  setLineImeiScanIdx(idx);
                                  setCameraModalOpen(true);
                                }}
                                className="h-6 px-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white shrink-0 flex items-center"
                                title={t('Scan Mobile IMEI 1 Barcode')}
                              >
                                <Camera className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <span className="px-1.5 text-[10px] font-mono text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                {/* STICKY SCAN BARCODE & INSTANT NAME/CODE SEARCH ROW */}
                <tfoot className="sticky bottom-0 z-10 bg-cyan-50/95 dark:bg-slate-900/95 border-t-2 border-cyan-500/40 backdrop-blur-sm">
                  <tr>
                    <td className="border-r border-slate-200 dark:border-slate-800 px-1 py-1 text-center font-mono font-black text-cyan-700 dark:text-cyan-300">
                      <Plus className="w-3.5 h-3.5 mx-auto" />
                    </td>
                    <td colSpan={2} className="border-r border-slate-200 dark:border-slate-800 p-1">
                      <form onSubmit={handleBarcodeScan} className="flex items-center gap-1">
                        <div className="relative flex-1 min-w-[125px]">
                          <Barcode className={`w-3.5 h-3.5 text-cyan-600 absolute top-1.5 ${isRtl ? 'right-1.5' : 'left-1.5'}`} />
                          <input
                            ref={scanRef}
                            type="text"
                            disabled={isLockedViewOnly}
                            readOnly={isLockedViewOnly}
                            value={scanInput}
                            onChange={(e) => handleScanInputChange(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Tab') {
                                const val = (e.currentTarget.value ?? scanInput).trim();
                                if (val) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  processScannedBarcode(val);
                                  return;
                                }
                                if (e.key === 'Enter' && Date.now() - lastAutoScanHandledAtRef.current < 450) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  return;
                                }
                                if (e.key === 'Tab') return;
                              }
                              if (e.key === 'ArrowRight' && !scanInput) {
                                e.preventDefault();
                                searchRef.current?.focus();
                              }
                            }}
                            placeholder={isLockedViewOnly ? t('Click F5 New to scan...') : t('Scan Barcode + Enter')}
                            className={`w-full h-6 bg-white dark:bg-slate-950 border border-cyan-400 dark:border-cyan-700 focus:border-cyan-500 rounded py-0.5 text-[11px] text-slate-900 dark:text-white font-mono outline-none disabled:opacity-55 ${isRtl ? 'pr-6 pl-1.5' : 'pl-6 pr-1.5'}`}
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={isLockedViewOnly}
                          className="h-6 px-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded text-[10px] font-bold shrink-0"
                        >
                          {t('Scan')}
                        </button>
                        <button
                          type="button"
                          disabled={isLockedViewOnly}
                          onClick={() => {
                            setLineImeiScanIdx(null);
                            setImeiScanForModal(false);
                            setCameraModalOpen(true);
                          }}
                          className="h-6 px-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded text-[10px] font-bold shrink-0 flex items-center"
                          title={t('Open Device Camera Barcode Scanner')}
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    </td>
                    <td colSpan={8} className="p-1">
                      <div className="flex items-center gap-1.5">
                        <div className="relative flex-1 min-w-[200px]">
                          <Search className={`w-3.5 h-3.5 text-slate-400 absolute top-1.5 ${isRtl ? 'right-2' : 'left-2'}`} />
                          <input
                            ref={searchRef}
                            type="text"
                            disabled={isLockedViewOnly}
                            readOnly={isLockedViewOnly}
                            value={searchQuery}
                            onFocus={() => {
                              if (isLockedViewOnly) return;
                              setSearchDropdownOpen(true);
                              updateDropdownPosition();
                            }}
                            onBlur={() => setTimeout(() => setSearchDropdownOpen(false), 190)}
                            onChange={(e) => {
                              setSearchQuery(e.target.value);
                              setSearchDropdownOpen(true);
                              updateDropdownPosition();
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && searchQuery.trim()) {
                                e.preventDefault();
                                const rawVal = (e.currentTarget.value ?? searchQuery).trim();
                                const q = rawVal.toLowerCase();
                                const exact =
                                  instantSearchResults.find(
                                    (r) =>
                                      r.barcode.toLowerCase() === q ||
                                      r.productCode.toLowerCase() === q
                                  ) ||
                                  findExactScannedProduct(rawVal) ||
                                  instantSearchResults[0];
                                if (exact) {
                                  lastEntryModeRef.current = 'search';
                                  addFastProductToCart({ ...exact, imei1: undefined, imei2: undefined }, true);
                                  setSearchQuery('');
                                  setSearchDropdownOpen(false);
                                }
                              }
                            }}
                            placeholder={isLockedViewOnly ? t('Locked View-Only — Press F5 New...') : t('Search Item (Name / Item Code)...')}
                            className={`w-full h-6 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 rounded py-0.5 text-[11px] text-slate-900 dark:text-white outline-none disabled:opacity-55 ${isRtl ? 'pr-7 pl-2' : 'pl-7 pr-2'}`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setItemsModalOpen(true)}
                          className="h-6 px-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-slate-700 dark:text-slate-200 font-bold text-[10px] flex items-center gap-1 shrink-0"
                        >
                          <ListChecks className="w-3 h-3 text-emerald-600" /> {t('Items List')}
                        </button>
                        <span className="hidden xl:inline text-[10px] text-cyan-700 dark:text-cyan-400 font-semibold whitespace-nowrap shrink-0">
                          {t('Double-click row for Read-Only Stock & Purchase Details')}
                        </span>
                      </div>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* MOBILE RESPONSIVE SCAN/SEARCH + CART LIST (Always visible on mobile viewports) */}
            <div className="md:hidden flex-1 flex flex-col">
              {/* Mobile Scan Barcode + Search Item Bar (Pinned at top of items card so it is never hidden or collapsed) */}
              <div className="shrink-0 p-2 bg-cyan-50/80 dark:bg-slate-900 border-b border-cyan-500/30 space-y-1.5 rounded-t-xl">
                <form onSubmit={handleBarcodeScan} className="flex gap-1">
                  <div className="relative flex-1 min-w-0">
                    <Barcode className={`w-3.5 h-3.5 text-cyan-600 absolute top-2.5 ${isRtl ? 'right-2' : 'left-2'}`} />
                    <input
                      ref={mobileScanRef}
                      type="text"
                      disabled={isLockedViewOnly}
                      readOnly={isLockedViewOnly}
                      value={scanInput}
                      onChange={(e) => handleScanInputChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'Tab') {
                          const val = (e.currentTarget.value ?? scanInput).trim();
                          if (val) {
                            e.preventDefault();
                            e.stopPropagation();
                            processScannedBarcode(val);
                            return;
                          }
                          if (e.key === 'Enter' && Date.now() - lastAutoScanHandledAtRef.current < 450) {
                            e.preventDefault();
                            e.stopPropagation();
                            return;
                          }
                        }
                      }}
                      placeholder={isLockedViewOnly ? t('Click F5 New to scan...') : t('Scan Barcode + Enter')}
                      className={`w-full h-9 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 rounded-lg py-0.5 text-xs text-slate-900 dark:text-white font-mono outline-none disabled:opacity-55 ${isRtl ? 'pr-7 pl-2' : 'pl-7 pr-2'}`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLockedViewOnly}
                    className="h-9 px-3 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-lg text-[11px] font-bold shrink-0"
                  >
                    {t('Scan')}
                  </button>
                  <button
                    type="button"
                    disabled={isLockedViewOnly}
                    onClick={() => {
                      setLineImeiScanIdx(null);
                      setImeiScanForModal(false);
                      setCameraModalOpen(true);
                    }}
                    className="h-9 px-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold shrink-0 flex items-center"
                    title={t('Open Device Camera Barcode Scanner')}
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </form>

                <div className="flex gap-1 items-start">
                  <div className="relative flex-1 min-w-0">
                    <Search className={`w-3.5 h-3.5 text-slate-400 absolute top-2.5 ${isRtl ? 'right-2' : 'left-2'}`} />
                    <input
                      ref={mobileSearchRef}
                      type="text"
                      disabled={isLockedViewOnly}
                      readOnly={isLockedViewOnly}
                      value={searchQuery}
                      onFocus={() => {
                        if (!isLockedViewOnly) setSearchDropdownOpen(true);
                      }}
                      onBlur={() => setTimeout(() => setSearchDropdownOpen(false), 220)}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setSearchDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && searchQuery.trim()) {
                          e.preventDefault();
                          const rawVal = (e.currentTarget.value ?? searchQuery).trim();
                          const q = rawVal.toLowerCase();
                          const exact =
                            instantSearchResults.find(
                              (r) => r.barcode.toLowerCase() === q || r.productCode.toLowerCase() === q
                            ) ||
                            findExactScannedProduct(rawVal) ||
                            instantSearchResults[0];
                          if (exact) {
                            lastEntryModeRef.current = 'search';
                            addFastProductToCart({ ...exact, imei1: undefined, imei2: undefined }, true);
                            setSearchQuery('');
                            setSearchDropdownOpen(false);
                          }
                        }
                      }}
                      placeholder={isLockedViewOnly ? t('Locked View-Only — Tap F5 New...') : t('Search Item (Name / Item Code)...')}
                      className={`w-full h-9 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 rounded-lg py-0.5 text-xs text-slate-900 dark:text-white outline-none disabled:opacity-55 ${isRtl ? 'pr-7 pl-2' : 'pl-7 pr-2'}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setItemsModalOpen(true)}
                    className="h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] flex items-center gap-1 shrink-0"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    <span>{t('Items List')} ({modalCatalogList.length})</span>
                  </button>
                </div>

                {searchDropdownOpen && searchQuery.trim().length > 0 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {instantSearchResults.length === 0 ? (
                      <div className="p-2.5 text-xs text-slate-500 text-center">
                        {t('No matching products or services in')} {erpStore.getBranchName(activeBranchId)}.
                      </div>
                    ) : (
                      instantSearchResults.slice(0, 25).map((item) => {
                        const resolvedSell = resolveFastProductSellPrice(item);
                        const resolvedCost = Number(item.purchasePrice || (item.raw as any)?.purchasePrice || 0);
                        const resolvedCode = normalizeDisplayedPriceCode(
                          item.priceCode || item.costCode,
                          resolvedCost,
                          erpStore.settings.priceCodeMapping,
                          erpStore.settings.previousPriceCodeMappings
                        );
                        const isOut = !item.isNoStockService && item.availableStock <= 0;
                        const itemBc = item.barcode || item.productCode;
                        return (
                          <div
                            key={item.id}
                            role="button"
                            tabIndex={0}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              lastEntryModeRef.current = 'search';
                              addFastProductToCart({ ...item, imei1: undefined, imei2: undefined }, true);
                              setSearchQuery('');
                              setSearchDropdownOpen(false);
                            }}
                            onDoubleClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              openDetailsForProduct(item.id, item.itemType, item.isNoStockService, 'purchases', true);
                            }}
                            className={`w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-cyan-50 dark:hover:bg-slate-800 active:bg-cyan-100 ${isOut ? 'opacity-60' : ''}`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                                {formatProductDisplayName(
                                  item.nameEn,
                                  item.ram || (item.raw as any)?.ram,
                                  item.storage || (item.raw as any)?.storage,
                                  (item.raw as any)?.storageRam
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5 truncate ltr-keep">
                                <span>{item.productCode}</span>
                                <span>·</span>
                                <span className="text-cyan-700 dark:text-cyan-300">{itemBc}</span>
                                {itemBc && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      copyBarcodeValue(itemBc, `msearch-${item.id}`);
                                    }}
                                    className="text-slate-400 hover:text-cyan-600"
                                  >
                                    {copiedBarcodeKey === `msearch-${item.id}` ? <Check className="w-2.5 h-2.5 text-emerald-500" /> : <Copy className="w-2.5 h-2.5" />}
                                  </button>
                                )}
                                <span>· {item.isNoStockService ? t('Service') : isOut ? t('Out of Stock (0 PCS)') : `${item.availableStock} PCS`}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="text-right font-mono tabular-nums leading-tight ltr-keep">
                                {canSeeSellingPrice && (
                                  <div className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">
                                    {currency} {resolvedSell % 1 === 0 ? resolvedSell.toFixed(0) : resolvedSell.toFixed(2)}
                                  </div>
                                )}
                                <div className="text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                                  L/C: {canRevealCost ? resolvedCost.toFixed(2) : MASKED_COST_TEXT}
                                  {canSeePricePoints && resolvedCode ? ` (${resolvedCode})` : ''}
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded bg-cyan-600 text-white text-[10px] font-bold">
                                +{t('Add')}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-[110px] divide-y divide-slate-200 dark:divide-slate-800">
                {cart.length === 0 ? (
                  <div className="p-4 text-center space-y-2">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t('No items in cart yet. Scan a barcode, search an item above, or tap Items List.')}
                    </div>
                    <div className="text-[11px] font-mono text-cyan-700 dark:text-cyan-300">
                      {erpStore.getBranchName(activeBranchId)} · {modalCatalogList.length} {t('items available')}
                    </div>
                  </div>
                ) : (
                  cart.map((item, idx) => {
                    const cost = Number(item.purchaseCost || 0);
                    const qty = Number(item.quantity) || 0;
                    const lineTotal = Number.isFinite(Number(item.total))
                      ? Number(item.total)
                      : Number(item.unitPrice || 0) * qty - Number(item.discount || 0);
                    const itemGlobalDisc =
                      globalDiscount > 0 && cartLinesGrossSum > 0
                        ? (Math.max(0, lineTotal) / cartLinesGrossSum) * globalDiscount
                        : 0;
                    const itemCardDeduction =
                      cartCardDeduction > 0 && cartLinesGrossSum > 0
                        ? (Math.max(0, lineTotal) / cartLinesGrossSum) * cartCardDeduction
                        : 0;
                    const itemNetRevenue = Number(Math.max(0, lineTotal - itemGlobalDisc - itemCardDeduction).toFixed(2));
                    const itemProfit = Number((itemNetRevenue - cost * qty).toFixed(2));
                    const isMobileRow = (item.itemType || department) === 'mobile';
                    const overBranchStock = typeof item.availableStock === 'number' && item.quantity > item.availableStock;
                    const rowBc = item.barcode || '';
                    return (
                      <div
                        key={item.itemId + '-m-' + idx}
                        onClick={() => setSelectedRowIdx(idx)}
                        onDoubleClick={() => openDetailsForProduct(item.itemId, item.itemType, item.isNoStockService, 'purchases', true)}
                        className={`p-2 space-y-1.5 text-[11px] ${selectedRowIdx === idx ? 'bg-cyan-50/50 dark:bg-cyan-950/20' : ''}`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 dark:text-white truncate">
                              #{idx + 1} · {formatProductDisplayName(item.nameEn, item.ram, item.storage)}
                            </div>
                            <div className="text-[10px] font-mono text-cyan-700 dark:text-cyan-300 flex flex-wrap items-center gap-2 ltr-keep">
                              <span>{item.productCode || '-'} · {rowBc || '-'}</span>
                              {rowBc && (
                                <button
                                  type="button"
                                  onClick={() => copyBarcodeValue(rowBc, `mrow-${idx}`)}
                                  className="text-slate-400 hover:text-cyan-600"
                                  title={t('Copy Barcode')}
                                >
                                  {copiedBarcodeKey === `mrow-${idx}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                </button>
                              )}
                              {typeof item.availableStock === 'number' && !item.isNoStockService && (
                                <span className={overBranchStock ? 'text-rose-600 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-bold'}>
                                  {item.availableStock} PCS
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {!item.isNoStockService && (
                              <button
                                type="button"
                                onClick={() => openDetailsForProduct(item.itemId, item.itemType, item.isNoStockService, 'purchases')}
                                className="px-2 py-1 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold"
                              >
                                {t('Details')}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isLockedViewOnly}
                              onClick={() => {
                                if (isLockedViewOnly) return;
                                pushUndoState(cart);
                                setCart(cart.filter((_, i) => i !== idx));
                              }}
                              className="p-1.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 disabled:opacity-35"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <span className="text-[9px] text-slate-500 block">{t('Sell Price')}</span>
                            <NumericInput
                              inputRef={(el) => {
                                posCellRefs.current[`mob-price-${idx}`] = el;
                              }}
                              mode="decimal"
                              min={0}
                              defaultOnBlur={0}
                              preserveOnEmptyBlur={true}
                              disabled={!allowManualPrice || isLockedViewOnly}
                              value={item.unitPrice}
                              onChangeValue={(val) => updateCartLine(idx, { unitPrice: Math.max(0, val) })}
                              onFocus={() => handleSellPriceFocus(idx, item)}
                              onBlur={(e) => {
                                validateBelowCostOnCommit(idx, e.currentTarget.value, 'blur');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const blocked = validateBelowCostOnCommit(idx, e.currentTarget.value, 'enter');
                                  if (!blocked) {
                                    advancePosRowFocus(idx, 'price');
                                  }
                                }
                              }}
                              className="w-full h-7 bg-slate-50 dark:bg-slate-950 border border-emerald-400 rounded px-1.5 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums disabled:opacity-60"
                            />
                          </div>
                          <div>
                            <span className="text-[9px] text-slate-500 block">{t('Qty')}</span>
                            <NumericInput
                              inputRef={(el) => {
                                posCellRefs.current[`mob-qty-${idx}`] = el;
                              }}
                              mode="integer"
                              min={1}
                              defaultOnBlur={1}
                              preserveOnEmptyBlur={true}
                              max={!item.isNoStockService && typeof item.availableStock === 'number' ? Math.max(1, item.availableStock) : undefined}
                              disabled={isLockedViewOnly}
                              value={item.quantity}
                              onChangeValue={(qty) => updateCartLine(idx, { quantity: qty })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  advancePosRowFocus(idx, 'qty');
                                }
                              }}
                              className={`w-full h-7 bg-slate-50 dark:bg-slate-950 border rounded px-1.5 text-xs font-mono font-bold text-center tabular-nums disabled:opacity-60 ${
                                overBranchStock ? 'border-rose-500 text-rose-700' : 'border-slate-300 dark:border-slate-700'
                              }`}
                            />
                          </div>
                          <div>
                            <span className="text-[9px] text-slate-500 block">{t('Total')}</span>
                            <div className="min-h-[28px] flex flex-col items-end justify-center font-mono tabular-nums ltr-keep">
                              <span className="font-black text-emerald-700 dark:text-emerald-400 leading-tight">
                                {item.total.toFixed(2)}
                              </span>
                              {canSeeItemWiseProfit && (
                                <span
                                  className={`text-[9px] font-bold leading-tight whitespace-nowrap ${
                                    itemProfit < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {itemProfit < 0
                                    ? `${t('Loss')}: -${currency} ${Math.abs(itemProfit).toFixed(2)}`
                                    : `${t('Profit')}: ${currency} ${itemProfit.toFixed(2)}`}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {!item.isNoStockService && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <span className="text-[9px] font-bold text-slate-500 uppercase shrink-0">{t('Warranty')}:</span>
                            <div className="flex-1">
                              <WarrantyField
                                compact
                                selectRef={(el) => {
                                  posCellRefs.current[`mob-warranty-${idx}`] = el;
                                }}
                                disabled={isLockedViewOnly}
                                value={item.warranty || ''}
                                onChange={(val) => updateCartLine(idx, { warranty: val })}
                                onEnter={() => advancePosRowFocus(idx, 'warranty')}
                              />
                            </div>
                            {item.batchNumber && (
                              <span className="text-[9px] font-mono font-bold text-indigo-700 dark:text-indigo-300 ltr-keep shrink-0">
                                {item.batchNumber}
                              </span>
                            )}
                          </div>
                        )}
                        {isMobileRow && imeiTrackingEnabled && (
                          <div className="flex gap-1 pt-0.5">
                            <input
                              ref={(el) => {
                                posCellRefs.current[`mob-imei1-${idx}`] = el;
                              }}
                              type="text"
                              disabled={isLockedViewOnly}
                              readOnly={isLockedViewOnly}
                              value={item.imei1 || ''}
                              onChange={(e) => handleInlineImeiChange(idx, e.target.value, item.imei1 || '')}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  advancePosRowFocus(idx, 'imei1');
                                }
                              }}
                              placeholder={t('Warranty IMEI')}
                              className="flex-1 h-7 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 font-mono text-[11px] text-slate-900 dark:text-white outline-none ltr-keep disabled:opacity-60"
                            />
                            <button
                              type="button"
                              disabled={isLockedViewOnly}
                              onClick={() => openImeiPopupForRow(idx, true)}
                              className="h-7 px-2 rounded bg-cyan-600 disabled:opacity-40 text-white font-bold text-[10px] shrink-0"
                            >
                              {t('Open IMEI')}
                            </button>
                            <button
                              type="button"
                              disabled={isLockedViewOnly}
                              onClick={() => {
                                setLineImeiScanIdx(idx);
                                setCameraModalOpen(true);
                              }}
                              className="h-7 px-2 rounded bg-indigo-600 disabled:opacity-40 text-white shrink-0 flex items-center"
                            >
                              <Camera className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* CLEAN SINGLE-LEVEL BOTTOM TOTALS & FRESH SAVE STRIP (Zero duplicate Save buttons) */}
          <div className="shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm px-2.5 py-2 text-[11px] space-y-2">
            {/* Single-Level Aligned Totals & Price Row (No uneven wrapping or line drops) */}
            <div className="erp-totals-row px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-4 shrink-0">
                <div className="erp-totals-item">
                  <span className="erp-totals-label text-slate-500 dark:text-slate-400 uppercase">{t('Qty')}:</span>
                  <span className="erp-totals-value font-mono font-semibold text-slate-900 dark:text-white ltr-keep">{qtyTotal}</span>
                </div>
                <div className="erp-totals-item">
                  <span className="erp-totals-label text-slate-500 dark:text-slate-400 uppercase">{t('Line Total')}:</span>
                  <span className="erp-totals-value font-mono font-medium text-slate-900 dark:text-white ltr-keep">{lineGrossTotal.toFixed(2)}</span>
                </div>
                {discountEnabled && (
                  <>
                    <div className="erp-totals-item">
                      <span className="erp-totals-label text-slate-500 dark:text-slate-400 uppercase">{t('Line Disc')}:</span>
                      <span className="erp-totals-value font-mono text-amber-700 dark:text-amber-300 ltr-keep">{lineDiscountsTotal.toFixed(2)}</span>
                    </div>
                    <div className="erp-totals-item">
                      <span className="erp-totals-label text-slate-500 dark:text-slate-400 uppercase">{t('Net Disc')}:</span>
                      <span className="erp-totals-value font-mono text-rose-700 dark:text-rose-400 ltr-keep">{netDiscountTotal.toFixed(2)}</span>
                    </div>
                  </>
                )}
                {vatEnabled && (
                  <div className="erp-totals-item">
                    <label className="inline-flex items-center gap-1 cursor-pointer erp-totals-label text-slate-600 dark:text-slate-300">
                      <input
                        type="checkbox"
                        disabled={isLockedViewOnly}
                        checked={invoiceFormat === 'vat' || applyVat}
                        onChange={(e) => setApplyVat(e.target.checked)}
                        className="accent-cyan-600"
                      />
                      <span>{t('VAT')} ({Math.max(0, Number(erpStore.settings.taxRatePercent ?? 0))}%):</span>
                    </label>
                    <span className="erp-totals-value font-mono text-slate-900 dark:text-white ltr-keep">{tax.toFixed(2)}</span>
                  </div>
                )}
              </div>

              <div className="erp-totals-item ms-auto pl-3 border-s border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 uppercase whitespace-nowrap">{t('Grand Total')}:</span>
                <span className="text-sm sm:text-base font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap ltr-keep">
                  {erpStore.formatMoney(grandTotal, currency)}
                </span>
              </div>
            </div>

            {/* Fresh Uncluttered Settlement, Remarks & Unified Save Action Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
              {/* Remarks & Cost/Profit Snapshot */}
              <div className="lg:col-span-3 flex flex-col justify-center gap-1.5 min-w-0">
                <input
                  type="text"
                  disabled={isLockedViewOnly}
                  readOnly={isLockedViewOnly}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('Warranty notes, delivery info, or bill remarks...')}
                  className="w-full h-8 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-cyan-500 rounded-lg px-2.5 text-[11px] text-slate-900 dark:text-white outline-none disabled:opacity-55"
                />
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono text-[10px] tabular-nums px-0.5">
                  <span className="text-slate-500 dark:text-slate-400 truncate">
                    {t('Cost')}: <span className="ltr-keep">{canRevealCost ? `${currency} ${totalCartCost.toFixed(2)}` : MASKED_COST_TEXT}</span>
                  </span>
                  {canSeeItemWiseProfit && (
                    <span className="text-slate-700 dark:text-slate-200 font-medium truncate">
                      {t('Sale')}: <span className="ltr-keep">{currency} {Math.max(0, taxable - cartCardDeduction).toFixed(2)}</span>
                    </span>
                  )}
                  {canSeeItemWiseProfit && (
                    <span className={`font-medium truncate ${totalCartProfit < minProfitQar ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {totalCartProfit < 0
                        ? `${t('Loss')}: `
                        : `${t('Est. Profit')}: `}
                      <span className="ltr-keep">
                        {totalCartProfit < 0 ? `-${currency} ${Math.abs(totalCartProfit).toFixed(2)}` : `${currency} ${totalCartProfit.toFixed(2)}`}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Payment Mode & Received Amount */}
              <div className="lg:col-span-6 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {(['cash', ...(cardEnabled ? ['card'] : []), 'bank_transfer', 'credit', 'split'] as PaymentMethod[]).map((pm) => (
                      <button
                        type="button"
                        key={pm}
                        disabled={isLockedViewOnly}
                        onClick={() => setPaymentMethod(pm)}
                        className={`h-6.5 px-2.5 rounded-md text-[10.5px] font-medium uppercase border transition disabled:opacity-50 ${
                          paymentMethod === pm
                            ? 'bg-cyan-600 border-cyan-500 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {t(pm === 'bank_transfer' ? 'Bank' : pm === 'cash' ? 'Cash' : pm === 'card' ? 'Card' : pm === 'credit' ? 'Credit' : 'Split')}
                      </button>
                    ))}
                  </div>

                  {paymentMethod !== 'credit' && paymentMethod !== 'split' && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {paymentMethod === 'cash' ? t('Cash Received') : `${t('Paid')} (${currency})`}:
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={isLockedViewOnly}
                        readOnly={isLockedViewOnly}
                        value={paidAmountInput}
                        onChange={(e) => {
                          let val = e.target.value.replace(/[^\d.]/g, '');
                          const dot = val.indexOf('.');
                          if (dot !== -1) val = val.slice(0, dot + 1) + val.slice(dot + 1).replace(/\./g, '');
                          setPaidAmountInput(val);
                        }}
                        placeholder={paymentMethod === 'cash' ? t('Enter cash...') : grandTotal.toFixed(2)}
                        className="w-24 h-6.5 bg-white dark:bg-slate-900 border border-cyan-500 rounded-md px-2 text-right text-xs text-slate-900 dark:text-emerald-300 font-mono font-semibold tabular-nums outline-none disabled:opacity-55"
                      />
                    </div>
                  )}
                </div>

                {paymentMethod === 'split' ? (
                  <div className={`grid ${cardEnabled ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5`}>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-500 shrink-0">{t('Cash')}:</span>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        disabled={isLockedViewOnly}
                        value={splitCash}
                        onChangeValue={(v) => setSplitCash(Math.max(0, v))}
                        className="w-full h-6.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-1.5 text-[11px] font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-55"
                      />
                    </div>
                    {cardEnabled && (
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] text-slate-500 shrink-0">{t('Card')}:</span>
                        <NumericInput
                          mode="decimal"
                          min={0}
                          defaultOnBlur={0}
                          disabled={isLockedViewOnly}
                          value={splitCard}
                          onChangeValue={(v) => setSplitCard(Math.max(0, v))}
                          className="w-full h-6.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-1.5 text-[11px] font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-55"
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-500 shrink-0">{t('Bank')}:</span>
                      <NumericInput
                        mode="decimal"
                        min={0}
                        defaultOnBlur={0}
                        disabled={isLockedViewOnly}
                        value={splitBank}
                        onChangeValue={(v) => setSplitBank(Math.max(0, v))}
                        className="w-full h-6.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-1.5 text-[11px] font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-55"
                      />
                    </div>
                  </div>
                ) : paymentMethod === 'cash' ? (
                  <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto">
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isLockedViewOnly}
                        onClick={() => setPaidAmountInput(grandTotal.toFixed(2))}
                        className="px-2 py-0.5 rounded bg-cyan-100 dark:bg-slate-800 hover:bg-cyan-200 dark:hover:bg-slate-700 text-[10px] font-mono font-medium text-cyan-800 dark:text-cyan-300 disabled:opacity-45"
                      >
                        {t('Exact')}
                      </button>
                      {[50, 100, 200, 500, 1000].map((bill) => (
                        <button
                          key={bill}
                          type="button"
                          disabled={isLockedViewOnly}
                          onClick={() => setPaidAmountInput(String(bill))}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-[10px] font-mono text-slate-800 dark:text-slate-200 disabled:opacity-45"
                        >
                          {bill}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-3 text-[10.5px] font-mono tabular-nums whitespace-nowrap shrink-0">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {t('Change')}: <span className="ltr-keep">{erpStore.formatMoney(returnChange, currency)}</span>
                      </span>
                      <span className="text-amber-700 dark:text-amber-300">
                        {t('Balance')}: <span className="ltr-keep">{erpStore.formatMoney(balance, currency)}</span>
                      </span>
                    </div>
                  </div>
                ) : paymentMethod === 'credit' ? (
                  <div className="flex justify-between items-center text-[11px] text-amber-700 dark:text-amber-400">
                    <span>{t('Credit / Balance Due')}</span>
                    <span className="font-mono font-semibold tabular-nums ltr-keep">{currency} {balance.toFixed(2)}</span>
                  </div>
                ) : null}

                {(paymentMethod === 'card' || (paymentMethod === 'split' && splitCard > 0)) && cardGrossPreview > 0 && (
                  <div className="px-2 py-1.5 rounded bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-1.5 text-[10px] font-mono">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-300 ltr-keep">
                        {t('Bank Fee')} ({cardSettlementPreview.cardFeePercent}%): -{currency} {cardSettlementPreview.cardFeeAmount.toFixed(2)} · {t('Service')}: -{currency} {cardSettlementPreview.cardServiceChargeAmount.toFixed(2)}
                        {cardSettlementPreview.cardTipsAmount > 0 && (
                          <> · {t('Tips')}: -{currency} {cardSettlementPreview.cardTipsAmount.toFixed(2)}</>
                        )}
                      </span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300 ltr-keep tabular-nums">
                        {t('Net Received')}: {currency} {Number.isInteger(cardSettlementPreview.cardNetAmount) ? cardSettlementPreview.cardNetAmount.toFixed(0) : cardSettlementPreview.cardNetAmount.toFixed(2)}
                      </span>
                    </div>
                    {cardSettlementPreview.roundingValidationError && parsedManualCardNet === undefined && (
                      <div className="px-2 py-1 rounded bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-[10px] font-sans font-bold">
                        {cardSettlementPreview.roundingValidationError}
                      </div>
                    )}

                    {/* Optional ATM/Card Tips (Internal shop accounting only — never shown on Customer Copy) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/70">
                      <span className="text-[10px] font-sans font-bold text-indigo-800 dark:text-indigo-200 shrink-0">
                        {t('Card Tips (Optional)')}:
                      </span>
                      <select
                        disabled={isLockedViewOnly}
                        value={cardTipsRecipientType}
                        onChange={(e) => {
                          const nextType = e.target.value as CardTipRecipientType;
                          setCardTipsRecipientType(nextType);
                        }}
                        className="bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded px-1.5 py-0.5 text-[10px] font-sans text-slate-900 dark:text-white disabled:opacity-55"
                        aria-label={t('Tips Recipient Type')}
                      >
                        <option value="driver">{t('Driver')}</option>
                        <option value="staff">{t('Staff')}</option>
                        <option value="other_person">{t('Other Person')}</option>
                        <option value="custom">{t('Custom Name')}</option>
                      </select>
                      <input
                        type="text"
                        list="card-tips-recipient-suggestions"
                        disabled={isLockedViewOnly}
                        value={cardTipsRecipientName}
                        onChange={(e) => setCardTipsRecipientName(e.target.value)}
                        placeholder={t('Recipient Name')}
                        className="flex-1 min-w-[110px] bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded px-1.5 py-0.5 text-[10px] font-sans text-slate-900 dark:text-white disabled:opacity-55"
                      />
                      <datalist id="card-tips-recipient-suggestions">
                        {erpStore.employees
                          .filter(
                            (emp) =>
                              !emp.isDeleted &&
                              emp.status === 'active' &&
                              (cardTipsRecipientType === 'driver'
                                ? emp.role === 'driver'
                                : cardTipsRecipientType === 'staff'
                                ? emp.role !== 'driver'
                                : true) &&
                              (!emp.branchId || erpStore.isSameBranch(emp.branchId, activeBranchId))
                          )
                          .map((emp) => (
                            <option key={emp.id} value={emp.name} />
                          ))}
                      </datalist>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={isLockedViewOnly}
                        value={cardTipsAmountInput}
                        onChange={(e) => setCardTipsAmountInput(e.target.value)}
                        placeholder={`${t('Tips Amount')} (${currency})`}
                        className="w-28 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-900 dark:text-white disabled:opacity-55"
                      />
                    </div>

                    {isAdmin && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={isLockedViewOnly}
                          value={cardManualNetInput}
                          onChange={(e) => setCardManualNetInput(e.target.value)}
                          placeholder={`${t('Manual Net Override')} (${currency})`}
                          className="w-32 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-900 dark:text-white disabled:opacity-55"
                        />
                        <input
                          type="text"
                          disabled={isLockedViewOnly}
                          value={cardAdjustmentReason}
                          onChange={(e) => setCardAdjustmentReason(e.target.value)}
                          placeholder={t('Override Reason...')}
                          className="flex-1 min-w-[110px] bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded px-1.5 py-0.5 text-[10px] text-slate-900 dark:text-white disabled:opacity-55"
                        />
                      </div>
                    )}
                    {!isAdmin && parsedManualCardNet !== undefined && (
                      <input
                        type="password"
                        disabled={isLockedViewOnly}
                        value={cardOverridePassword}
                        onChange={(e) => setCardOverridePassword(e.target.value)}
                        placeholder={t('Admin Password for manual card net override')}
                        className="w-full bg-white dark:bg-slate-900 border border-amber-400 rounded px-1.5 py-0.5 text-[10px] font-mono disabled:opacity-55"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Single Clean Unified Save & Hold Action Strip */}
              <div className="lg:col-span-3 flex items-center gap-1.5">
                {!recheckInvoice && (
                  <button
                    type="button"
                    disabled={isLockedViewOnly || isPosting || cart.length === 0}
                    onClick={() => executeCheckout('held')}
                    className={`h-9 px-3 flex items-center justify-center gap-1.5 rounded-lg border font-semibold text-[11px] whitespace-nowrap transition ${getErpKeyBtnClass('saveDraft', !isLockedViewOnly && !isPosting && cart.length > 0)}`}
                  >
                    <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('Hold (F9)')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isLockedViewOnly || isPosting}
                  onClick={() => {
                    if (recheckInvoice) {
                      executeCheckout('posted', verifiedEditPassword);
                    } else {
                      requestPostSaleConfirmation();
                    }
                  }}
                  className={`flex-1 h-9 px-3 flex items-center justify-center gap-1.5 rounded-lg border font-semibold text-xs whitespace-nowrap transition ${getErpKeyBtnClass('savePost', !isLockedViewOnly && !isPosting)}`}
                >
                  {recheckInvoice ? <Save className="w-4 h-4 shrink-0" /> : <Printer className="w-4 h-4 shrink-0" />}
                  <span className="truncate">{recheckInvoice ? t('Save') : t('Save & Print (F4 / F6)')}</span>
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}

      {tab === 'held' && (
        <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Held / Parked POS Invoices')}</h3>
          {scopedHeldInvoices.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">{t('No held invoices in queue.')}</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {scopedHeldInvoices.map((h) => (
                <div key={h.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                    <span className="font-mono ltr-keep">{h.invoiceNumber}</span>
                    <span className="text-amber-700 dark:text-amber-400 font-mono ltr-keep">{currency} {h.grandTotal.toFixed(2)}</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">{t('Customer')}: {h.customerName}</div>
                  <div className="text-slate-500">{h.items.length} {t('item(s)')} · <span className="ltr-keep">{h.saleDate}</span></div>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => handleResumeHeld(h)}
                    className="w-full min-h-[40px] py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <PlayCircle className="w-4 h-4" />
                    {t('Resume to POS')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {categoryScope === 'mobile'
                  ? t('Mobile Sales Invoices')
                  : categoryScope === 'watch'
                  ? t('Watch Sales Invoices')
                  : categoryScope === 'service'
                  ? t('Mobile Repairing Invoices')
                  : historyCategoryFilter === 'general_accessories'
                  ? t('General Accessories Sales (Read-Only)')
                  : t('All Sales Invoices')}
              </h3>
              {!isLockedScope && (
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px]">
                  {(
                    [
                      { id: 'all', label: t('All Invoices') },
                      { id: 'mobile', label: t('Mobile Only') },
                      { id: 'watch', label: t('Watch Only') },
                      { id: 'service', label: t('Mobile Repairing') },
                      { id: 'general_accessories', label: t('General Accessories') },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setHistoryCategoryFilter(f.id)}
                      className={`px-2 py-1 rounded-md font-bold transition ${
                        historyCategoryFilter === f.id
                          ? f.id === 'general_accessories'
                            ? 'bg-teal-600 text-white'
                            : 'bg-cyan-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-1.5 py-1 text-xs">
                <button
                  type="button"
                  onClick={() => stepHistoryDay(-1)}
                  title={t('Previous Day')}
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                >
                  <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
                <Calendar className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <input
                  type="date"
                  value={activeHistoryDateKey || liveTodayYmd}
                  onChange={(e) => selectHistoryDay(e.target.value)}
                  className="bg-transparent text-slate-900 dark:text-white font-mono font-bold text-xs focus:outline-none ltr-keep"
                />
                <button
                  type="button"
                  onClick={() => stepHistoryDay(1)}
                  title={t('Next Day')}
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                >
                  <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => selectHistoryDay(liveTodayYmd)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                  historyDateMode === 'today'
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t('Today')}
              </button>
              <button
                type="button"
                onClick={() => selectHistoryDay(liveYesterdayYmd)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                  historyDateMode === 'yesterday'
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t('Yesterday')}
              </button>
              <button
                type="button"
                onClick={() => setHistoryDateMode('all')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                  historyDateMode === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {t('All Dates')}
              </button>
              <div className="relative w-full sm:w-64">
                <Search className={`w-4 h-4 text-slate-400 absolute top-2.5 ${isRtl ? 'right-3' : 'left-3'}`} />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={
                    !isLockedScope && historyCategoryFilter === 'general_accessories'
                      ? t('Search Invoice#, Sub-Category, Item Name, Date...')
                      : t('Search Invoice#, Customer, Phone, IMEI...')
                  }
                  className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 text-base md:text-xs text-slate-900 dark:text-white`}
                />
              </div>
            </div>
          </div>

          {!isLockedScope && historyCategoryFilter === 'general_accessories' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 text-[11px]">
                <span className="text-teal-800 dark:text-teal-200 font-semibold">
                  {t('Read-Only General Accessories Sold History · Billed via Main Sales Invoice')}
                </span>
                <div className="flex items-center gap-3 font-mono font-bold ltr-keep">
                  <span className="text-slate-700 dark:text-slate-200">
                    {t('Total Qty')}: {generalAccessorySoldHistory.reduce((s, r) => s + r.quantity, 0)}
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {t('Total Sales')}: {erpStore.formatMoney(generalAccessorySoldHistory.reduce((s, r) => s + r.total, 0))}
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className={`w-full text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
                  <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-2.5 whitespace-nowrap">{t('Date')}</th>
                      <th className="p-2.5 whitespace-nowrap">{t('Invoice No.')}</th>
                      <th className="p-2.5 whitespace-nowrap">{t('Sub-Category')}</th>
                      <th className="p-2.5">{t('Item Name')}</th>
                      <th className="p-2.5 text-center whitespace-nowrap">{t('Qty')}</th>
                      <th className="p-2.5 text-right whitespace-nowrap">{t('Total Price')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {generalAccessorySoldHistory.slice(0, historyLimit).map((row) => (
                      <tr key={row.rowKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-2.5 text-slate-600 dark:text-slate-400 font-mono whitespace-nowrap ltr-keep">
                          {(() => {
                            const parentSale = erpStore.sales.find((s) => s.invoiceNumber === row.invoiceNumber);
                            return formatInvoiceTimestamp(
                              parentSale?.createdAt,
                              row.saleDate,
                              parentSale?.invoiceTime || parentSale?.saleTime
                            );
                          })()}
                        </td>
                        <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap ltr-keep">
                          {row.invoiceNumber}
                        </td>
                        <td className="p-2.5 text-teal-700 dark:text-teal-300 font-semibold whitespace-nowrap">
                          {t(row.subCategory)}
                        </td>
                        <td className="p-2.5 text-slate-900 dark:text-white font-semibold">
                          {row.itemName}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">
                          {row.quantity}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                          {erpStore.formatMoney(row.total, currency)}
                        </td>
                      </tr>
                    ))}
                    {generalAccessorySoldHistory.length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-8 text-center text-slate-500">
                          {t('No General Accessories sales found for the current filter.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {generalAccessorySoldHistory.length > historyLimit && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setHistoryLimit((n) => n + 40)}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {t('Load More Items')} ({generalAccessorySoldHistory.length - historyLimit} {t('remaining')})
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
          <div
            ref={historyTableScrollRef}
            onScroll={handleHistoryTableScroll}
            onKeyDown={handleHistoryListKeyDown}
            className="overflow-x-auto"
          >
            <table className={`w-full text-xs ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="bg-slate-100 dark:bg-slate-950 text-[10px] text-slate-600 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Invoice #')}</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Date & Time')}</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Dept / Format')}</th>
                  <th className="px-2.5 py-2">{t('Customer')}</th>
                  <th className="px-2.5 py-2 text-right whitespace-nowrap">{t('Total')}</th>
                  <th className="px-2.5 py-2 text-right whitespace-nowrap">{t('Balance')}</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Status')}</th>
                  <th className="px-2.5 py-2 text-right whitespace-nowrap">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {visibleSalesHistoryRows.map((s) => {
                  const isRowSelected = selectedHistorySaleId === s.id;
                  return (
                  <tr
                    key={s.id}
                    data-erp-row-key={s.id}
                    tabIndex={isRowSelected ? 0 : -1}
                    onClick={() => captureHistorySalePosition(s.id)}
                    className={`outline-none transition-colors cursor-pointer ${
                      isRowSelected
                        ? 'bg-cyan-50/90 dark:bg-cyan-950/40 ring-1 ring-inset ring-cyan-500/60'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-2.5 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap ltr-keep">{s.invoiceNumber}</td>
                    <td className="px-2.5 py-2 text-slate-600 dark:text-slate-400 font-mono text-[11px] whitespace-nowrap tabular-nums ltr-keep">
                      {formatInvoiceTimestamp(s.createdAt, s.saleDate, s.invoiceTime || s.saleTime)}
                    </td>
                    <td className="px-2.5 py-2 uppercase text-[10px] text-cyan-700 dark:text-cyan-300 font-bold whitespace-nowrap">
                      {t(s.type)} / {t(s.invoiceFormat || 'normal')}
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="text-slate-900 dark:text-white font-semibold leading-snug">{s.customerName}</div>
                      {s.customerPhone && <div className="text-[10px] text-slate-500 font-mono leading-tight ltr-keep">{s.customerPhone}</div>}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                      {erpStore.formatMoney(erpStore.getSaleNetRevenue(s), currency)}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono text-amber-700 dark:text-amber-400 whitespace-nowrap ltr-keep">
                      {currency} {s.balance.toFixed(2)}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            s.status === 'posted'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                              : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {t(s.status)}
                        </span>
                        {s.needsRecheck && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-50 dark:bg-rose-950/80 text-rose-700 dark:text-rose-200 border border-rose-400">
                            {t('Recheck')}
                          </span>
                        )}
                        {(() => {
                          const retSum = erpStore.getReturnedQtySummaryForSale(s);
                          if (retSum.totalReturnedQty <= 0) return null;
                          return (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
                              {t('Sales Return')} ({retSum.totalReturnedQty}/{retSum.totalSoldQty})
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(() => {
                          const existingTask = erpStore.driverCollectionTasks.find((task) => task.invoiceId === s.id);
                          if (existingTask) {
                            return (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                  existingTask.status === 'received_confirmed' || existingTask.status === 'challan_approved'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : existingTask.status === 'submitted_to_supervisor' || existingTask.status === 'cash_collected'
                                    ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300'
                                    : existingTask.status === 'disputed'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                }`}
                                title={`${t('Driver')}: ${existingTask.driverName}`}
                              >
                                {existingTask.driverName}: {t(existingTask.status.replace(/_/g, ' '))}
                              </span>
                            );
                          }
                          if (s.status === 'posted' && !isReadOnly) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  captureHistorySalePosition(s.id);
                                  const activeDrivers = erpStore.employees.filter((emp) => !emp.isDeleted && emp.role === 'driver' && emp.status === 'active');
                                  setAssignDriverInvoice(s);
                                  setDriverTaskDriverId(activeDrivers[0]?.id || '');
                                  setDriverTaskAmount(String(s.balance > 0 ? s.balance : s.grandTotal));
                                  setDriverTaskNotes('');
                                }}
                                className="px-2 py-1 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <Truck className="w-3 h-3" /> {t('Assign Driver')}
                              </button>
                            );
                          }
                          return null;
                        })()}
                        {s.status === 'posted' && !isReadOnly && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              captureHistorySalePosition(s.id);
                              openAdminEditPromptForSale(s);
                            }}
                            className="px-2 py-1 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" /> {t('Edit')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            captureHistorySalePosition(s.id);
                            setPreviewFormatOverride(undefined);
                            setPreviewInvoice(s);
                          }}
                          title={t('Open Print Preview & Select Printer / Paper Size (Thermal, A5, A4, Warranty)')}
                          className="px-2.5 py-1 bg-slate-900 dark:bg-cyan-600 hover:bg-slate-800 dark:hover:bg-cyan-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                        >
                          <Printer className="w-3.5 h-3.5" /> {t('Print')}
                        </button>
                        {s.status === 'posted' && isAdmin && !isReadOnly ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              captureHistorySalePosition(s.id);
                              setAuthModal({
                                open: true,
                                mode: 'cancel_invoice',
                                targetSaleId: s.id,
                                message: t('Enter Admin Password to cancel & refund {inv}', { inv: s.invoiceNumber }),
                              });
                            }}
                            className="px-2 py-1 bg-rose-100 dark:bg-rose-950 hover:bg-rose-200 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-300 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Ban className="w-3 h-3" /> {t('Cancel')}
                          </button>
                        ) : s.status === 'posted' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-500" title={t('Admin Only')}>
                            <Lock className="w-3 h-3" /> {t('Locked')}
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {scopedSalesHistory.length > historyLimit && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setHistoryLimit((n) => n + 40)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {t('Load More Invoices')} ({scopedSalesHistory.length - historyLimit} {t('remaining')})
              </button>
            </div>
          )}
            </>
          )}
        </div>
      )}

      {confirmPostModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-cyan-700 dark:text-cyan-400 font-black text-base">
              <ShieldAlert className="w-5 h-5" />
              <span>{t('Save & Post Sales Invoice')}</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
              {t('Do you want to Post Invoice? Once you post, then only Super User/Admin can change Invoice. Continue Post')}
            </p>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
              <span className="text-slate-600 dark:text-slate-400">{t('Total Bill')}:</span>
              <span className="font-black text-emerald-700 dark:text-emerald-400 ltr-keep">{erpStore.formatMoney(grandTotal, currency)}</span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmPostModal({ open: false })}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold"
              >
                {t('No')}
              </button>
                <button
                type="button"
                disabled={isPosting}
                onClick={() => executeCheckout('posted', confirmPostModal.passwordOverride, confirmPostModal.lossReason)}
                className="min-h-[42px] px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black disabled:opacity-50"
              >
                {isPosting ? t('Posting...') : t('Yes')}
              </button>
            </div>
          </div>
        </div>
      )}

      {printPromptInvoice && (() => {
        const isCardPromptInv =
          printPromptInvoice.paymentMethod === 'card' ||
          (printPromptInvoice.paymentMethod === 'split' && (printPromptInvoice.splitPayment?.card || 0) > 0) ||
          (printPromptInvoice.cardGrossAmount || 0) > 0;
        const triggerPromptDirectCopy = (copyMode: InvoiceCopyMode) => {
          const inv = printPromptInvoice;
          setPrintPromptInvoice(null);
          setQuickPrintCopyMode(copyMode);
          setQuickPrintInvoice(inv);
        };
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-black text-base">
                <Printer className="w-5 h-5" />
                <span>{t('Print Invoice?')}</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {t('Invoice {inv} has been posted & saved cleanly. Print this Invoice?', { inv: printPromptInvoice.invoiceNumber })}
              </p>
              {isCardPromptInv && (
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 space-y-2">
                  <div className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-wide">
                    {t('ATM / POS Card Swipe — Direct Print')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerPromptDirectCopy('customer')}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-black flex items-center justify-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('Customer Copy')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerPromptDirectCopy('shop')}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-[11px] font-bold flex items-center justify-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{t('Shop Copy')}</span>
                    </button>
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrintPromptInvoice(null);
                    setTimeout(() => {
                      if (!isTouchOrMobileViewport()) {
                        scanRef.current?.focus();
                      }
                    }, 30);
                  }}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold"
                >
                  {t('No')}
                </button>
                {!isCardPromptInv && (
                  <button
                    type="button"
                    onClick={() => {
                      const inv = printPromptInvoice;
                      setPrintPromptInvoice(null);
                      setPreviewInvoice(inv);
                    }}
                    className="min-h-[42px] px-6 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-black flex items-center gap-1.5"
                  >
                    <Printer className="w-4 h-4" />
                    {t('Yes')}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {newCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form onSubmit={handleCreateQuickCustomer} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-cyan-600" /> {t('Quick Add Customer')}
              </h3>
              <button type="button" onClick={requestCloseNewCustomerModal}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Customer Name')} *</label>
              <input type="text" required value={newCustName} onChange={(e) => setNewCustName(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Phone / WhatsApp')}</label>
              <input type="text" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono ltr-keep" />
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Address')}</label>
              <input type="text" value={newCustAddress} onChange={(e) => setNewCustAddress(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={requestCloseNewCustomerModal} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold">{t('Cancel')}</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-cyan-600 text-white font-black">{t('Save Customer')}</button>
            </div>
          </form>
        </div>
      )}

      {itemsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden text-xs">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2 truncate">
                  <ListChecks className="w-4 h-4 text-cyan-600 shrink-0" />
                  <span className="truncate">{t('In-Stock Items Catalog')} ({modalCatalogList.length})</span>
                </h3>
                <div className="text-[11px] text-cyan-700 dark:text-cyan-300 font-semibold truncate">
                  {erpStore.getBranchName(activeBranchId)}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <CostVisibilityToggleButton compact />
                <button type="button" onClick={() => setItemsModalOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
            </div>
            <div className="p-2.5 sm:p-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                autoFocus={!isTouchOrMobileViewport()}
                value={itemsModalFilter}
                onChange={(e) => setItemsModalFilter(e.target.value)}
                placeholder={t('Search Product Name, Barcode, Code, IMEI...')}
                className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white outline-none focus:border-cyan-500"
              />
              {isLockedScope ? (
                <span className="inline-flex items-center px-3 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-300 dark:border-cyan-700 text-xs font-bold text-cyan-800 dark:text-cyan-200 shrink-0">
                  {categoryScope === 'mobile'
                    ? t('Mobile Only')
                    : categoryScope === 'watch'
                    ? t('Watch Only')
                    : t('Mobile Repairing Only')}
                </span>
              ) : (
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value as any)}
                  className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 dark:text-white shrink-0"
                >
                  <option value="all">{t('All Stock + Services')}</option>
                  <option value="mobile">{t('Mobiles')}</option>
                  <option value="watch">{t('Watches')}</option>
                  <option value="general_accessories">{t('General Accessories')}</option>
                  <option value="service">{t('Mobile Repairing')}</option>
                  <option value="no_stock_service">{t('No Stock Service')}</option>
                </select>
              )}
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-auto">
              {modalCatalogList.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    {t('No matching products or services in')} {erpStore.getBranchName(activeBranchId)}.
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {(!isLockedScope && deptFilter !== 'all') || itemsModalFilter.trim()
                      ? t('Try clearing the search text or adjusting the filter.')
                      : t('Add stock via Purchase Entry to this branch.')}
                  </div>
                  {((!isLockedScope && deptFilter !== 'all') || itemsModalFilter.trim().length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!isLockedScope) setDeptFilter('all');
                        setItemsModalFilter('');
                      }}
                      className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                    >
                      {isLockedScope ? t('Clear Search') : t('Show All Stock + Services')}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* MOBILE CARD LIST (Add button always visible & tappable on phones) */}
                  <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                    {modalCatalogList.slice(0, 250).map((it) => {
                      const displayColor = !(it.itemType === 'mobile' && !mobileColorEnabled) ? cleanDisplayColor(it.color) : '';
                      const isOut = !it.isNoStockService && it.availableStock <= 0;
                      const loc = resolveTranslatedName(it.nameEn, effectiveLocalLang, undefined, it.localName);
                      return (
                        <div key={it.id} className="p-3 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="font-bold text-slate-900 dark:text-white text-xs leading-snug">
                              {it.nameEn}
                              {displayColor && (
                                <span className="ms-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                                  {displayColor}
                                </span>
                              )}
                            </div>
                            {loc && loc !== it.nameEn && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400" dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}>{loc}</div>
                            )}
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                              <span className="text-cyan-700 dark:text-cyan-300 ltr-keep">{it.barcode || it.productCode}</span>
                              <span className={isOut ? 'text-rose-600 font-bold' : it.isNoStockService ? 'text-purple-700 dark:text-purple-300 font-bold' : 'text-emerald-700 dark:text-emerald-400 font-bold'}>
                                {it.isNoStockService ? t('No Stock Service') : `${it.availableStock} PCS`}
                              </span>
                              <span className="font-bold text-amber-700 dark:text-amber-300 ltr-keep">
                                {t('Cost')}: {canRevealCost ? Number(it.purchasePrice || (it.raw as any)?.purchasePrice || 0).toFixed(2) : MASKED_COST_TEXT}
                                {canSeePricePoints && (() => {
                                  const mc = normalizeDisplayedPriceCode(
                                    it.priceCode || it.costCode,
                                    Number(it.purchasePrice || (it.raw as any)?.purchasePrice || 0),
                                    erpStore.settings.priceCodeMapping,
                                    erpStore.settings.previousPriceCodeMappings
                                  );
                                  return mc ? ` (${mc})` : '';
                                })()}
                              </span>
                              <span className="font-black text-emerald-700 dark:text-emerald-400 ltr-keep">
                                {canSeeSellingPrice ? `${currency} ${resolveFastProductSellPrice(it).toFixed(2)}` : '***'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isOut || isLockedViewOnly}
                            onClick={() => {
                              lastEntryModeRef.current = it.barcode ? 'scan' : 'search';
                              addFastProductToCart(it, true);
                              setItemsModalOpen(false);
                            }}
                            className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded-xl font-black text-xs shrink-0"
                          >
                            {isOut ? t('Out') : t('Add')}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP TABLE — Compact 10-15 Row Box-Grid */}
                  <table className={`hidden md:table w-full border-collapse text-[11px] ${isRtl ? 'text-right' : 'text-left'}`}>
                    <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 uppercase text-[10px] font-medium">
                      <tr>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80">{t('Barcode / Code')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80">{t('Product Name')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-center">{t('Branch Stock')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-right">{t('Cost / Code')}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-right">{`${t('Sell')} (${currency})`}</th>
                        <th className="px-2 py-1.5 border border-slate-200 dark:border-slate-700/80 text-center w-32">{t('Add')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {modalCatalogList.slice(0, 250).map((it) => {
                        const displayColor = !(it.itemType === 'mobile' && !mobileColorEnabled) ? cleanDisplayColor(it.color) : '';
                        const isOut = !it.isNoStockService && it.availableStock <= 0;
                        const loc = resolveTranslatedName(it.nameEn, effectiveLocalLang, undefined, it.localName);
                        const itCost = Number(it.purchasePrice || (it.raw as any)?.purchasePrice || 0);
                        const itCode = normalizeDisplayedPriceCode(
                          it.priceCode || it.costCode,
                          itCost,
                          erpStore.settings.priceCodeMapping,
                          erpStore.settings.previousPriceCodeMappings
                        );
                        return (
                          <tr
                            key={it.id}
                            tabIndex={0}
                            data-erp-nav-row="true"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !isOut && !isLockedViewOnly) {
                                e.preventDefault();
                                lastEntryModeRef.current = it.barcode ? 'scan' : 'search';
                                addFastProductToCart(it, true);
                                setItemsModalOpen(false);
                              }
                            }}
                            onDoubleClick={() => openDetailsForProduct(it.id, it.itemType, it.isNoStockService, 'purchases', true)}
                            title={!it.isNoStockService ? t('Double-click row for Read-Only Stock & Purchase Details') : undefined}
                            className="hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none cursor-pointer"
                          >
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 font-mono text-cyan-700 dark:text-cyan-300 whitespace-nowrap ltr-keep">
                              {it.barcode || it.productCode}
                            </td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100">
                              <div className="flex items-center gap-1.5 truncate">
                                <span className="font-medium truncate">
                                  {formatProductDisplayName(
                                    it.nameEn,
                                    it.ram || (it.raw as any)?.ram,
                                    it.storage || (it.raw as any)?.storage,
                                    (it.raw as any)?.storageRam
                                  )}
                                </span>
                                {displayColor && (
                                  <span className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] shrink-0">
                                    {displayColor}
                                  </span>
                                )}
                                {loc && loc !== it.nameEn && (
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate" dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}>
                                    — {loc}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className={`px-2 py-1 border border-slate-200 dark:border-slate-800 text-center font-mono tabular-nums whitespace-nowrap ${isOut ? 'text-rose-600 dark:text-rose-400' : it.isNoStockService ? 'text-purple-700 dark:text-purple-300' : 'text-emerald-700 dark:text-emerald-400'}`}>
                              {it.isNoStockService ? t('Service') : `${it.availableStock} PCS`}
                            </td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-right font-mono tabular-nums font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap ltr-keep">
                              {canRevealCost ? itCost.toFixed(2) : MASKED_COST_TEXT}
                              {canSeePricePoints && itCode ? <span className="ms-1 text-[9.5px] opacity-85">({itCode})</span> : null}
                            </td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-right font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap ltr-keep">
                              {canSeeSellingPrice ? resolveFastProductSellPrice(it).toFixed(2) : '***'}
                            </td>
                            <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center whitespace-nowrap">
                              <div className="flex items-center justify-center gap-1">
                                {!it.isNoStockService && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openDetailsForProduct(it.id, it.itemType, it.isNoStockService);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-[10px] font-medium"
                                  >
                                    {t('Details')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isOut || isLockedViewOnly}
                                  onClick={() => {
                                    lastEntryModeRef.current = it.barcode ? 'scan' : 'search';
                                    addFastProductToCart(it, true);
                                    setItemsModalOpen(false);
                                  }}
                                  className="px-2 py-0.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white rounded text-[10px] font-medium"
                                >
                                  {isOut ? t('Out') : t('Add')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {editAuthModal.open && editAuthModal.targetInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmAdminEditUnlock}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-sm">
                <Lock className="w-4 h-4" />
                <span>
                  {t('Admin Password to Edit')} — <span className="ltr-keep">{editAuthModal.targetInvoice.invoiceNumber}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditAuthModal({ open: false, targetInvoice: null });
                  setEditAuthPassword('');
                  setEditAuthError(null);
                }}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {t('Enter the Admin Password to unlock this Sales Invoice for editing. After saving, it will be marked for Recheck.')}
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
                  setEditAuthModal({ open: false, targetInvoice: null });
                  setEditAuthPassword('');
                  setEditAuthError(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold"
              >
                {t('Unlock to Edit')}
              </button>
            </div>
          </form>
        </div>
      )}

      {authModal.open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir={dir}
            data-erp-invoice-auth-dialog="true"
            className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-950/60 liquid-glass-backdrop p-4 no-print"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                setAuthModal({ open: false, mode: 'loss_sale' });
              }
            }}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              className="liquid-glass-modal border border-slate-200/80 dark:border-slate-700/70 rounded-2xl w-fit min-w-[280px] max-w-[min(92vw,400px)] max-h-[85dvh] overflow-y-auto p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-sm">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <span>
                  {authModal.mode === 'loss_sale'
                    ? t('Loss / Minimum Profit Authorization Required')
                    : authModal.mode === 'imei_override'
                    ? t('IMEI Override Authorization Required')
                    : t('Admin Invoice Cancellation')}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{authModal.message}</p>
              <div className="space-y-2.5">
                <div>
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Admin Authorization Password')}</label>
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder={t('Enter Admin Password')}
                    className="w-full bg-slate-50/90 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Mandatory Audit Reason')}</label>
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder={t('Enter approval reason...')}
                    className="w-full bg-slate-50/90 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-1.5">
                <button
                  type="button"
                  onClick={() => setAuthModal({ open: false, mode: 'loss_sale' })}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 liquid-glass-control text-slate-700 dark:text-slate-200 text-xs font-bold liquid-glass-btn-press"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (authModal.mode === 'loss_sale' || authModal.mode === 'imei_override') {
                      const defaultReason =
                        authModal.mode === 'imei_override'
                          ? 'IMEI override approved by Admin'
                          : undefined;
                      executeCheckout('posted', adminPassword, overrideReason || defaultReason);
                    } else {
                      handleCancelInvoiceConfirm();
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-md shadow-amber-600/20 liquid-glass-btn-press"
                >
                  {t('Authorize & Proceed')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {assignDriverInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErrorMsg(null);
              try {
                const task = await erpStore.assignDriverCollectionTask(
                  {
                    invoiceId: assignDriverInvoice.id,
                    driverId: driverTaskDriverId,
                    collectionAmount: Math.max(0.01, Number(driverTaskAmount) || assignDriverInvoice.grandTotal),
                    instructions: driverTaskNotes.trim() || undefined,
                  },
                  currentUser
                );
                setSuccessMsg(t('Driver Collection Task {task} assigned to {driver}.', { task: task.taskNumber, driver: task.driverName }));
                setAssignDriverInvoice(null);
              } catch (err: any) {
                setErrorMsg(err?.message || t('Failed to assign driver collection task.'));
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-cyan-600" /> {t('Assign Driver Collection Task')}
              </h3>
              <button type="button" onClick={() => setAssignDriverInvoice(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="font-mono font-bold text-slate-900 dark:text-white ltr-keep">{assignDriverInvoice.invoiceNumber}</div>
              <div className="text-slate-600 dark:text-slate-300">{t('Customer')}: {assignDriverInvoice.customerName}</div>
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Select Active Driver')} *</label>
              <select
                required
                value={driverTaskDriverId}
                onChange={(e) => setDriverTaskDriverId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
              >
                <option value="">-- {t('Select Driver')} --</option>
                {erpStore.employees
                  .filter((e) => e.role === 'driver' && e.status === 'active')
                  .map((drv) => (
                    <option key={drv.id} value={drv.id}>
                      {drv.name} ({drv.phone || drv.username || drv.id})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Cash to Collect')} ({currency}) *</label>
              <NumericInput
                mode="decimal"
                min={0.01}
                defaultOnBlur={0.01}
                value={Number(driverTaskAmount) || 0}
                onChangeValue={(v) => setDriverTaskAmount(v === 0 ? '' : String(v))}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs font-mono font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 font-semibold block mb-1">{t('Delivery / Collection Instructions')}</label>
              <input
                type="text"
                value={driverTaskNotes}
                onChange={(e) => setDriverTaskNotes(e.target.value)}
                placeholder={t('Landmark, call before arrival, cash/COD notes...')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAssignDriverInvoice(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" disabled={!driverTaskDriverId} className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white font-black">
                {t('Assign Driver Task')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MOBILE WARRANTY IMEI POP-UP (Strictly for mobile warranty — never product barcode scanning) */}
      {imeiPopupState && cart[imeiPopupState.rowIdx] && (() => {
        const targetRow = cart[imeiPopupState.rowIdx];
        const matchingInStockDevices = erpStore.mobilePhones.filter((m) => {
          if (m.isDeleted || (m.status && String(m.status).toLowerCase() !== 'in_stock')) return false;
          const cleanImei1 = String(m.imei1 || '').trim();
          // Only list devices that actually have a recorded IMEI (never show blank-IMEI rows)
          if (!cleanImei1) return false;
          if (activeBranchId && activeBranchId !== 'ALL' && !erpStore.isSameBranch(m.branchId, activeBranchId)) return false;
          const cleanImei2 = String(m.imei2 || '').trim();
          const usedInOtherRow = cart.some(
            (c, i) =>
              i !== imeiPopupState.rowIdx &&
              ((String(c.imei1 || '').trim() !== '' && String(c.imei1 || '').trim() === cleanImei1) ||
                (cleanImei2 !== '' && String(c.imei2 || '').trim() === cleanImei2))
          );
          if (usedInOtherRow) return false;
          if (targetRow.barcode && m.barcode && m.barcode.toLowerCase() === targetRow.barcode.toLowerCase()) return true;
          if (targetRow.productCode && m.productCode && m.productCode.toLowerCase() === targetRow.productCode.toLowerCase()) return true;
          const mLabel = (m.nameEn || `${m.brand} ${m.model}`).toLowerCase();
          return targetRow.nameEn.toLowerCase().includes(mLabel);
        });
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-4 space-y-3 shadow-2xl text-xs">
              <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-cyan-700 dark:text-cyan-300 font-black text-sm">
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span>{t('Mobile Warranty IMEI')}</span>
                  </div>
                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate mt-0.5">
                    {targetRow.nameEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setImeiPopupState(null);
                    setImeiScanForModal(false);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {t('Warranty IMEI')} 1
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      ref={imeiPopupInputRef}
                      type="text"
                      autoFocus
                      value={imeiPopupState.imei1}
                      onChange={(e) => setImeiPopupState((prev) => (prev ? { ...prev, imei1: e.target.value.trim() } : prev))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || (singleImeiMode && e.key === 'Tab' && !e.shiftKey)) {
                          e.preventDefault();
                          e.stopPropagation();
                          applyImeiPopupValues(imeiPopupState.imei1, imeiPopupState.imei2, imeiPopupAutoClose);
                        }
                      }}
                      placeholder={t('Type or scan 15-digit IMEI + Enter...')}
                      className="flex-1 h-9 bg-slate-50 dark:bg-slate-950 border border-cyan-400 dark:border-cyan-700 focus:border-cyan-500 rounded-lg px-2.5 font-mono text-xs text-slate-900 dark:text-white outline-none ltr-keep"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setImeiScanForModal(true);
                        setLineImeiScanIdx(imeiPopupState.rowIdx);
                        setCameraModalOpen(true);
                      }}
                      className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] flex items-center gap-1 shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5" /> {t('Scan')}
                    </button>
                  </div>
                </div>

                {!singleImeiMode && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      {t('IMEI 2')}
                    </label>
                    <input
                      type="text"
                      value={imeiPopupState.imei2}
                      onChange={(e) => setImeiPopupState((prev) => (prev ? { ...prev, imei2: e.target.value.trim() } : prev))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                          e.preventDefault();
                          e.stopPropagation();
                          applyImeiPopupValues(imeiPopupState.imei1, imeiPopupState.imei2, imeiPopupAutoClose);
                        }
                      }}
                      placeholder={t('IMEI 2')}
                      className="w-full h-8 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 font-mono text-xs text-slate-900 dark:text-white outline-none ltr-keep"
                    />
                  </div>
                )}

                {matchingInStockDevices.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase text-slate-500 block">
                      {t('Select In-Stock IMEI')} ({matchingInStockDevices.length})
                    </span>
                    <div className="max-h-32 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-950">
                      {matchingInStockDevices.slice(0, 20).map((dev) => (
                        <button
                          key={dev.id}
                          type="button"
                          onClick={() => {
                            const next1 = dev.imei1;
                            const next2 = !singleImeiMode ? dev.imei2 || '' : '';
                            setImeiPopupState((prev) => (prev ? { ...prev, imei1: next1, imei2: next2 } : prev));
                            if (imeiPopupAutoClose) {
                              applyImeiPopupValues(next1, next2, true);
                            }
                          }}
                          className="w-full px-2.5 py-1.5 flex items-center justify-between text-left hover:bg-cyan-50 dark:hover:bg-slate-800 transition"
                        >
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200 ltr-keep">{dev.imei1}</span>
                          <span className="text-[10px] text-slate-500 truncate">
                            {[mobileColorEnabled ? cleanDisplayColor(dev.color) : '', formatRamStorage(dev.ram, dev.storage, dev.storageRam)].filter(Boolean).join(' · ')}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 pt-1 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={imeiPopupAutoClose}
                    onChange={(e) => setImeiPopupAutoClose(e.target.checked)}
                    className="accent-cyan-600"
                  />
                  <span>{t('Auto-close after entry / scan')}</span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setImeiPopupEnabled(false);
                    setImeiPopupState(null);
                    setImeiScanForModal(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
                >
                  {t('Off IMEI')}
                </button>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setImeiPopupState(null);
                      setImeiScanForModal(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]"
                  >
                    {t('Close')}
                  </button>
                  <button
                    type="button"
                    onClick={() => applyImeiPopupValues(imeiPopupState.imei1, imeiPopupState.imei2, true)}
                    className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black text-[11px]"
                  >
                    {t('OK')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <BarcodeScannerModal
        isOpen={cameraModalOpen}
        keepStreamAlive={tab === 'pos'}
        barcodeOnlyLookup={lineImeiScanIdx === null && !imeiScanForModal}
        onClose={() => {
          setCameraModalOpen(false);
          setLineImeiScanIdx(null);
          setImeiScanForModal(false);
        }}
        scanTitle={lineImeiScanIdx !== null || imeiScanForModal ? t('Scan Mobile IMEI 1 Barcode') : undefined}
        onRawCodeDetected={
          lineImeiScanIdx !== null
            ? (code) => {
                const targetIdx = lineImeiScanIdx;
                updateCartLine(targetIdx, { imei1: code });
                if (imeiScanForModal) {
                  setImeiPopupState((prev) => (prev ? { ...prev, imei1: code } : prev));
                  if (imeiPopupAutoClose) {
                    setImeiPopupState(null);
                    lastAutoScanHandledAtRef.current = Date.now();
                    focusScanBarcodeInput();
                  }
                } else {
                  lastAutoScanHandledAtRef.current = Date.now();
                  focusScanBarcodeInput();
                }
                setLineImeiScanIdx(null);
                setImeiScanForModal(false);
              }
            : undefined
        }
        onItemDetected={(detected) => {
          const allFast = erpStore.searchProductsFast(detected.code || detected.nameEn, activeBranchId, 'all', { barcodeOnly: true });
          const matchedFast =
            allFast.find((x) => x.id === detected.id || x.barcode === detected.code || x.productCode === detected.code) ||
            allFast[0];
          if (matchedFast) {
            lastEntryModeRef.current = matchedFast.barcode ? 'scan' : 'search';
            addFastProductToCart({ ...matchedFast, imei1: undefined, imei2: undefined }, true);
          } else {
            lastEntryModeRef.current = 'scan';
            const localSec = resolveTranslatedName(detected.nameEn, effectiveLocalLang);
            const accMatch =
              detected.type === 'accessory'
                ? erpStore.accessories.find((a) => a.id === detected.id || (detected.code && a.barcode === detected.code))
                : undefined;
            const isGenAcc = accMatch
              ? isGeneralAccessoryItem(accMatch, erpStore.getAccessorySubCategories())
              : false;
            const isNoStockAcc = accMatch
              ? isNoStockServiceCategory(accMatch.category, accMatch.noStockServiceWork)
              : false;
            addProductToCart({
              itemId: detected.id,
              itemType:
                detected.type === 'accessory'
                  ? isGenAcc
                    ? 'accessory'
                    : isNoStockAcc
                    ? 'no_stock_service'
                    : 'service'
                  : detected.type,
              category: accMatch?.category,
              recordCategory:
                detected.type === 'mobile'
                  ? 'mobile'
                  : detected.type === 'watch'
                  ? 'watch'
                  : isGenAcc
                  ? 'general_accessories'
                  : 'repairing',
              isNoStockService: isNoStockAcc,
              productCode: detected.code,
              nameEn: detected.nameEn,
              localName: localSec,
              nameSecondary: localSec,
              brand: detected.brand,
              model: detected.model,
              color: detected.color,
              unit: 'PCS',
              imei1: undefined,
              barcode: detected.code,
              quantity: 1,
              unitPrice: detected.price,
              purchaseCost: detected.purchaseCost || 0,
              availableStock: isNoStockAcc ? undefined : detected.stock,
              discountPercent: 0,
              discount: 0,
              total: detected.price,
            }, true);
          }
        }}
      />

      {detailsModalTarget && (
        <ProductStockDetailsModal
          itemId={detailsModalTarget.itemId}
          module={detailsModalTarget.module}
          currentUser={currentUser}
          branchFilter={activeBranchId}
          initialTab={detailsModalTarget.initialTab || 'purchases'}
          readOnly={detailsModalTarget.readOnly ?? true}
          onClose={() => setDetailsModalTarget(null)}
        />
      )}

      {previewInvoice && (
        <InvoiceModal
          isOpen={!!previewInvoice}
          onClose={() => {
            setPreviewInvoice(null);
            setPreviewFormatOverride(undefined);
          }}
          invoice={previewInvoice}
          type="sale"
          initialPrintFormat={previewFormatOverride || (previewInvoice.invoiceFormat === 'warranty_a4' ? 'warranty_a4' : undefined)}
        />
      )}

      {quickPrintInvoice && (
        <InvoiceModal
          isOpen={!!quickPrintInvoice}
          quickPrintDirect={true}
          initialCopyMode={quickPrintCopyMode}
          onClose={() => {
            setQuickPrintInvoice(null);
            setQuickPrintCopyMode(undefined);
          }}
          invoice={quickPrintInvoice}
          type="sale"
          currentUser={currentUser}
          initialPrintFormat={quickPrintInvoice.invoiceFormat === 'warranty_a4' ? 'warranty_a4' : undefined}
        />
      )}

      {tab === 'pos' && finalizedQuickPrintInvoice && (
        <button
          type="button"
          onClick={handleQuickPrintFinalized}
          title={t('Quick Print {inv}', { inv: finalizedQuickPrintInvoice.invoiceNumber })}
          className="fixed bottom-5 end-5 z-30 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 active:scale-[0.98] text-white shadow-xl shadow-cyan-950/30 border border-cyan-400/60 font-black text-xs transition-all"
        >
          <Printer className="w-4 h-4 shrink-0" />
          <span>{t('Quick Print')}</span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-cyan-700/80 border border-cyan-300/30 ltr-keep">
            {finalizedQuickPrintInvoice.invoiceNumber}
          </span>
        </button>
      )}

      <QuickUnifiedBarcodeModal
        item={quickBarcodeTarget?.item || null}
        defaultCopies={quickBarcodeTarget?.copies || 1}
        canViewPricePoints={canSeePricePoints}
        currentUser={currentUser}
        onClose={() => setQuickBarcodeTarget(null)}
      />

      {/* FLOATING PORTAL SEARCH DROPDOWN (Desktop — Item Code, Description, Copyable Barcode, Qty & Price; Double-click for Purchase Details) */}
      {typeof document !== 'undefined' &&
        searchDropdownOpen &&
        searchQuery.trim().length > 0 &&
        dropdownCoords &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              left: dropdownCoords.left,
              width: dropdownCoords.width,
              top: dropdownCoords.placeAbove ? undefined : dropdownCoords.top,
              bottom: dropdownCoords.placeAbove ? window.innerHeight - dropdownCoords.top : undefined,
              zIndex: 9999,
            }}
            className="hidden md:block bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800"
          >
            {instantSearchResults.length === 0 ? (
              <div className="p-2.5 text-[11px] text-slate-500 text-center">
                {t('No matching products or services in')} {erpStore.getBranchName(activeBranchId)}.
              </div>
            ) : (
              instantSearchResults.slice(0, 25).map((item) => {
                const displayColor = !(item.itemType === 'mobile' && !mobileColorEnabled) ? cleanDisplayColor(item.color) : '';
                const isOut = !item.isNoStockService && item.availableStock <= 0;
                const itemLocal = resolveTranslatedName(item.nameEn, effectiveLocalLang, undefined, item.localName);
                const resolvedSell = resolveFastProductSellPrice(item);
                const resolvedCost = Number(item.purchasePrice || (item.raw as any)?.purchasePrice || 0);
                const resolvedCode = normalizeDisplayedPriceCode(
                  item.priceCode || item.costCode,
                  resolvedCost,
                  erpStore.settings.priceCodeMapping,
                  erpStore.settings.previousPriceCodeMappings
                );
                const bcText = item.barcode || '';
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    data-erp-nav-row="true"
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        lastEntryModeRef.current = 'search';
                        addFastProductToCart({ ...item, imei1: undefined, imei2: undefined }, true);
                        setSearchQuery('');
                        setSearchDropdownOpen(false);
                      }
                    }}
                    onClick={() => {
                      if (dropdownClickTimerRef.current) window.clearTimeout(dropdownClickTimerRef.current);
                      dropdownClickTimerRef.current = window.setTimeout(() => {
                        lastEntryModeRef.current = 'search';
                        addFastProductToCart({ ...item, imei1: undefined, imei2: undefined }, true);
                        setSearchQuery('');
                        setSearchDropdownOpen(false);
                      }, 150);
                    }}
                    onDoubleClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (dropdownClickTimerRef.current) {
                        window.clearTimeout(dropdownClickTimerRef.current);
                        dropdownClickTimerRef.current = null;
                      }
                      openDetailsForProduct(item.id, item.itemType, item.isNoStockService, 'purchases', true);
                    }}
                    title={!item.isNoStockService ? t('Double-click row for Read-Only Stock & Purchase Details') : undefined}
                    className={`w-full px-2.5 py-1 ${isRtl ? 'text-right' : 'text-left'} hover:bg-cyan-50/80 dark:hover:bg-cyan-950/30 focus:bg-cyan-100/70 dark:focus:bg-cyan-900/40 focus:outline-none flex items-center justify-between gap-2 cursor-pointer ${isOut ? 'opacity-65' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.productCode && (
                          <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300 shrink-0 ltr-keep">
                            [{item.productCode}]
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-slate-900 dark:text-white truncate">
                          {formatProductDisplayName(
                            item.nameEn,
                            item.ram || (item.raw as any)?.ram,
                            item.storage || (item.raw as any)?.storage,
                            (item.raw as any)?.storageRam
                          )}
                        </span>
                        {displayColor && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                            ({displayColor})
                          </span>
                        )}
                        {itemLocal && itemLocal !== item.nameEn && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate" dir={effectiveLocalLang === 'ar' ? 'rtl' : 'ltr'}>
                            · {itemLocal}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-cyan-700 dark:text-cyan-300 ltr-keep">
                          <span>{bcText || item.productCode || '-'}</span>
                          {(bcText || item.productCode) && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                copyBarcodeValue(bcText || item.productCode, `dd-${item.id}`);
                              }}
                              className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-cyan-600"
                              title={t('Copy Barcode')}
                            >
                              {copiedBarcodeKey === `dd-${item.id}` ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">|</span>
                        {item.isNoStockService || item.availableStock >= 999999 ? (
                          <span className="text-purple-700 dark:text-purple-300 font-semibold">
                            {t('No Stock Item')}
                          </span>
                        ) : (
                          <span
                            className={`tabular-nums ${
                              isOut
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {isOut ? t('Out (0)') : `${t('Qty')}: ${item.availableStock}`}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono tabular-nums leading-tight">
                        {canSeeSellingPrice && (
                          <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 ltr-keep">
                            {currency} {resolvedSell % 1 === 0 ? resolvedSell.toFixed(0) : resolvedSell.toFixed(2)}
                          </div>
                        )}
                        <div className="text-[10px] text-amber-700 dark:text-amber-300 ltr-keep">
                          {canRevealCost
                            ? `L/C: ${resolvedCost.toFixed(2)}${resolvedCode ? ` (${resolvedCode})` : ''}`
                            : `L/C: ${MASKED_COST_TEXT}${canSeePricePoints && resolvedCode ? ` (${resolvedCode})` : ''}`}
                        </div>
                      </div>
                      {!item.isNoStockService && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (dropdownClickTimerRef.current) {
                              window.clearTimeout(dropdownClickTimerRef.current);
                              dropdownClickTimerRef.current = null;
                            }
                            openDetailsForProduct(item.id, item.itemType, item.isNoStockService, 'purchases');
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-slate-300 dark:border-slate-700 text-[10px] font-medium"
                          title={t('Purchase Details')}
                        >
                          {t('Details')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>,
          document.body
        )}

      {batchPickerState &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-2xl w-full p-5 space-y-3 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {t('Select Stock Batch')} — {batchPickerState.fp.nameEn}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('Multiple active batches found with different costs, price codes, or warranties. Select which batch to bill.')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchPickerState(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                {(batchPickerState.fp.batches || []).map((b) => {
                  const pCode = normalizeDisplayedPriceCode(
                    b.priceCode,
                    b.purchasePrice,
                    erpStore.settings.priceCodeMapping,
                    erpStore.settings.previousPriceCodeMappings
                  );
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        const state = batchPickerState;
                        setBatchPickerState(null);
                        if (typeof state.replaceRowIdx === 'number') {
                          const idx = state.replaceRowIdx;
                          updateCartLine(idx, {
                            batchId: b.id,
                            batchNumber: b.batchNumber,
                            batchBarcode: b.batchBarcode,
                            purchaseCost: b.purchasePrice,
                            priceCode: pCode,
                            costCode: pCode,
                            warranty: b.warrantyPeriod || cart[idx]?.warranty,
                            unitPrice: b.sellingPrice || cart[idx]?.unitPrice || 0,
                            availableStock: b.remainingQty,
                          });
                        } else {
                          const ok = addFastProductToCart(state.fp, state.focusQtyAfterAdd, b);
                          if (ok) {
                            setSuccessMsg(`${t('Added')}: ${state.fp.nameEn} (${b.batchNumber})`);
                          }
                        }
                      }}
                      className="w-full p-3 text-left hover:bg-cyan-50 dark:hover:bg-cyan-950/30 flex flex-wrap items-center justify-between gap-2 transition"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                          <span className="font-mono text-indigo-700 dark:text-indigo-300 ltr-keep">{b.batchNumber}</span>
                          <span className="text-[10px] font-mono text-slate-500 ltr-keep">{b.purchaseDate}</span>
                          {b.warrantyPeriod && (
                            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded">
                              {b.warrantyPeriod}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 ltr-keep">
                          <span>{t('Batch Barcode')}: {b.batchBarcode}</span>
                          {b.supplierName && <span>· {b.supplierName}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">{t('Avail Qty')}</div>
                          <div className="text-xs font-black text-emerald-700 dark:text-emerald-400">{b.remainingQty} PCS</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">{t('Cost / Code')}</div>
                          <div className="text-xs font-bold text-amber-700 dark:text-amber-300 ltr-keep">
                            {canRevealCost
                              ? `${b.purchasePrice.toFixed(2)}${pCode ? ` (${pCode})` : ''}`
                              : `${MASKED_COST_TEXT}${canSeePricePoints && pCode ? ` (${pCode})` : ''}`}
                          </div>
                        </div>
                        {canSeeSellingPrice && (
                          <div className="text-right">
                            <div className="text-[10px] text-slate-500">{t('Sell')}</div>
                            <div className="text-xs font-black text-slate-900 dark:text-white">
                              {currency} {Number(b.sellingPrice || resolveFastProductSellPrice(batchPickerState.fp)).toFixed(2)}
                            </div>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setBatchPickerState(null)}
                  className="px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold"
                >
                  {t('Cancel')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <CancelConfirmDialog
        isOpen={cancelConfirmModalOpen}
        onConfirmYes={handleConfirmCancelInvoice}
        onCancelNo={handleRejectCancelInvoice}
      />

      {belowCostModal &&
        createPortal(
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4">
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="below-cost-modal-title"
              className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl max-w-md w-full shadow-2xl overflow-hidden animate-in fade-in zoom-in-95"
            >
              <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                <h3
                  id="below-cost-modal-title"
                  className="text-sm font-bold text-slate-900 dark:text-white"
                >
                  Below Selling Cost!
                </h3>
                <button
                  type="button"
                  onClick={handleBelowCostNo}
                  aria-label="Close"
                  className="p-0.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-5 py-5 flex items-start gap-4">
                <div className="w-11 h-11 rounded-full bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                  <X className="w-6 h-6 stroke-[3]" />
                </div>
                <div className="min-w-0 flex-1 text-xs sm:text-[13px] text-slate-900 dark:text-slate-100 leading-relaxed space-y-2">
                  <p className="font-semibold break-words">
                    {`${belowCostModal.itemName} :: ${belowCostModal.unit} : Selling Price entered (${belowCostModal.enteredPrice.toFixed(2)}) should not be below Cost!!`}
                  </p>
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    Continue with below cost?
                  </p>
                </div>
              </div>
              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  ref={belowCostYesBtnRef}
                  type="button"
                  onClick={handleBelowCostYes}
                  className="min-w-[84px] px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-cyan-500"
                >
                  Yes
                </button>
                <button
                  ref={belowCostNoBtnRef}
                  type="button"
                  onClick={handleBelowCostNo}
                  className="min-w-[84px] px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900"
                >
                  No
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
