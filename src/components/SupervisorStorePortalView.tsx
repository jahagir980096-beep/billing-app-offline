import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  LayoutDashboard,
  Building2,
  TrendingUp,
  Banknote,
  Truck,
  ArrowLeftRight,
  HandCoins,
  Receipt,
  Store,
  CreditCard,
  ShoppingBag,
  BookOpen,
  CalendarRange,
  CalendarDays,
  Boxes,
  CheckSquare,
  Bell,
  History,
  FileBarChart2,
  Settings,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Lock,
  Unlock,
  Printer,
  FileSpreadsheet,
  PlusCircle,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Edit3,
  Ban,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  Search,
  ChevronDown,
  ChevronRight,
  FileText,
  ClipboardCheck,
  Users,
  Upload,
  Trash2,
  Save,
  Image as ImageIcon,
  Undo2,
  User,
} from 'lucide-react';
import type {
  BranchCashCollection,
  DailyCashRecord,
  DailyCashVoucher,
  EmployeeUser,
  Language,
  StorePaymentEntry,
  StorePurchaseBill,
  ThemeMode,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import {
  findAuthorizedCashVoucherForNotification,
  isBranchAuthorizedForUser,
  isCashReceivedNotification,
  isCashVoucherNotification,
  isClosingNotification,
  isDriverCollectedNotification,
  isHandoverPendingNotification,
  resolveBranchCashCollectionById,
} from '../utils/notificationRouting';
import {
  buildBranchStockCheckRows,
  buildBranchWiseCashReceiveLedgers,
  buildFallbackDailyCashRecordFromCollection,
  computeStoreLedger,
  computeStoreSettlementPreview,
  filterRecordsBySelectedBranches,
  getQatarDateTimeParts,
  resolveClosingPaymentBreakdown,
  resolveSupervisorStoreHeader,
  resolveUserBranchScope,
  resolveVoucherSerialNumber,
  roundMoney,
} from '../services/supervisorDriverStoreService';
import { OfficialCashVoucherModal, type VoucherTemplateStyle } from './OfficialCashVoucherModal';
import { BranchSelectorBoxes, type BranchSelectorBoxItem } from './BranchSelectorBoxes';
import {
  buildCashClosingPayloadFromContext,
  CashClosingPrintModal,
  type CashClosingPrintPayload,
} from './CashClosingPrintModal';
import { StrictCancelRecordModal } from './StrictCancelRecordModal';
import { formatNotificationText, formatNotificationTitle } from '../utils/notificationFormatter';
import { compressShopLogoFile } from '../utils/shopLogoUpload';
import { autoTranslateText } from '../services/autoTranslate';
import { translatePortal, translatePortalText, type PortalTranslationKey } from '../i18n/portalTranslations';
import { normalizeLanguage, useLanguage } from '../i18n/LanguageContext';
import {
  ERP_BACK_LOCKED_LIGHT_CLASS,
  ERP_ENTRY_LOCK_NOTICE,
  getErpKeyBtnClass,
} from '../utils/erpToolbarTheme';
import { DailyExcelBackupPanel } from './DailyExcelBackupPanel';
import { LanSyncQuickButton, LanSyncSettingsPanel } from './LanSyncSettingsPanel';
import { DesktopUpdatesPanel } from './DesktopUpdatesPanel';
import { AboutMeView } from './AboutMeView';

export interface SupervisorStorePortalViewProps {
  currentUser: EmployeeUser;
  inspectedSupervisor?: EmployeeUser | null;
  onLogout: () => void;
  onReturnToErp?: () => void;
  lang: Language;
  onLangChange: (lang: Language) => void;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
}

type SupModuleId =
  | 'dashboard'
  | 'branches'
  | 'sales_monitoring'
  | 'daily_cash_closing'
  | 'driver_collection'
  | 'cash_handover'
  | 'supervisor_receiving'
  | 'branch_voucher_closing'
  | 'daily_vouchers'
  | 'store_accounts'
  | 'store_payment'
  | 'purchase_bills'
  | 'store_ledger'
  | 'weekly_settlement'
  | 'monthly_settlement'
  | 'stock_checking'
  | 'approvals'
  | 'notifications'
  | 'transaction_history'
  | 'reports'
  | 'settings'
  | 'software_updates'
  | 'about_me';

type DashTableTab = 'branch_status' | 'driver_collection' | 'handover' | 'store_settlement';

export const SupervisorStorePortalView: React.FC<SupervisorStorePortalViewProps> = ({
  currentUser,
  inspectedSupervisor,
  onLogout,
  onReturnToErp,
  lang,
  onLangChange,
  themeMode,
  onToggleTheme,
}) => {
  const { language: ctxLang, setLanguage: ctxSetLanguage } = useLanguage();
  const activeLang: Language = normalizeLanguage(lang || ctxLang);
  const handleSelectLanguage = useCallback(
    (nextLang: Language) => {
      const normalized = normalizeLanguage(nextLang);
      ctxSetLanguage(normalized, currentUser.id);
      onLangChange(normalized);
    },
    [ctxSetLanguage, currentUser.id, onLangChange],
  );
  const [storeTick, setTick] = useState(0);
  const [activeModule, setActiveModuleState] = useState<SupModuleId>('dashboard');
  const [navHistory, setNavHistory] = useState<SupModuleId[]>(['dashboard']);
  const [navIndex, setNavIndex] = useState(0);
  const pt = useCallback((key: PortalTranslationKey) => translatePortal(activeLang, key), [activeLang]);
  const t = useCallback((text: string) => translatePortalText(activeLang, text), [activeLang]);
  const newEntryModeRef = useRef(false);
  const showToastRef = useRef<(type: 'ok' | 'err', text: string) => void>(() => {});
  const setActiveModule = useCallback(
    (next: SupModuleId) => {
      if (newEntryModeRef.current && next !== activeModule) {
        showToastRef.current('err', ERP_ENTRY_LOCK_NOTICE);
        return;
      }
      setActiveModuleState(next);
      setNavHistory((prev) => {
        const sliced = prev.slice(0, navIndex + 1);
        if (sliced[sliced.length - 1] === next) return sliced;
        const updated = [...sliced, next].slice(-30);
        setNavIndex(updated.length - 1);
        return updated;
      });
    },
    [navIndex, activeModule],
  );
  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navHistory.length - 1;
  const handleNavBack = useCallback(() => {
    if (newEntryModeRef.current) {
      showToastRef.current('err', ERP_ENTRY_LOCK_NOTICE);
      return;
    }
    if (navIndex <= 0) return;
    const nextIdx = navIndex - 1;
    setNavIndex(nextIdx);
    setActiveModuleState(navHistory[nextIdx]);
  }, [navHistory, navIndex]);
  const handleNavForward = useCallback(() => {
    if (newEntryModeRef.current) {
      showToastRef.current('err', ERP_ENTRY_LOCK_NOTICE);
      return;
    }
    if (navIndex >= navHistory.length - 1) return;
    const nextIdx = navIndex + 1;
    setNavIndex(nextIdx);
    setActiveModuleState(navHistory[nextIdx]);
  }, [navHistory, navIndex]);
  const [dashTab, setDashTab] = useState<DashTableTab>('branch_status');
  const [handoverFilterTab, setHandoverFilterTab] = useState<'all' | 'pending' | 'received'>('all');
  const [mobileOpen, setMobileOpen] = useState(false);

  // Zero-lag background scroll lock when mobile drawer is open (avoids position:fixed full-DOM reflow on iOS Safari)
  useEffect(() => {
    if (!mobileOpen || typeof document === 'undefined' || typeof window === 'undefined') return;
    if (window.innerWidth >= 1024) return;
    const htmlEl = document.documentElement;
    const bodyEl = document.body;
    const prevHtmlOverflow = htmlEl.style.overflow;
    const prevBodyOverflow = bodyEl.style.overflow;
    const prevBodyOverscroll = bodyEl.style.overscrollBehavior;

    htmlEl.style.overflow = 'hidden';
    bodyEl.style.overflow = 'hidden';
    bodyEl.style.overscrollBehavior = 'none';

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setMobileOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', onResize);
      htmlEl.style.overflow = prevHtmlOverflow;
      bodyEl.style.overflow = prevBodyOverflow;
      bodyEl.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, [mobileOpen]);

  // Default VIEW ONLY Mode — F5 unlocks New Entry Mode
  const [newEntryMode, setNewEntryMode] = useState(false);
  newEntryModeRef.current = newEntryMode;
  const [selectedDate, setSelectedDate] = useState(() => getQatarDateTimeParts().date);
  const [searchTerm, setSearchTerm] = useState('');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // 3-Mode Admin Branch Permission Scope (supports Admin inspecting a specific Supervisor)
  const scopeUser = inspectedSupervisor || currentUser;
  const branchScope = useMemo(
    () => resolveUserBranchScope(scopeUser, erpStore.branches),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopeUser, erpStore.branches.length],
  );
  const [branchFilterMode, setBranchFilterMode] = useState<'ALL' | 'SINGLE' | 'MULTIPLE'>(
    branchScope.canSelectAll ? 'ALL' : 'SINGLE',
  );
  const [selectedSingleBranchId, setSelectedSingleBranchId] = useState<string>(
    branchScope.allowedBranchIds[0] || '',
  );
  const [selectedMultiBranchIds, setSelectedMultiBranchIds] = useState<string[]>(
    branchScope.allowedBranchIds,
  );
  const [multiBranchDropdownOpen, setMultiBranchDropdownOpen] = useState(false);

  // Selected Voucher / Closing Slip Modals
  const [previewVoucher, setPreviewVoucher] = useState<DailyCashVoucher | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<VoucherTemplateStyle>('official_bilingual');
  const [detailVoucher, setDetailVoucher] = useState<DailyCashVoucher | null>(null);
  const [voucherViewTab, setVoucherViewTab] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [closingSlipPayload, setClosingSlipPayload] = useState<CashClosingPrintPayload | null>(null);

  // Password-verified Edit Modal state (Part 5)
  const [editTarget, setEditTarget] = useState<
    | { kind: 'voucher'; record: DailyCashVoucher }
    | { kind: 'store_payment'; record: StorePaymentEntry }
    | null
  >(null);
  const [editPassword, setEditPassword] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editReceiptNo, setEditReceiptNo] = useState('');
  const [editError, setEditError] = useState('');

  // Strict Cancel Modal state (Part 6)
  const [cancelTarget, setCancelTarget] = useState<{
    kind: 'voucher' | 'store_payment' | 'store_purchase';
    id: string;
    ref: string;
    summary: string;
  } | null>(null);

  // Supervisor Physical Cash Confirmation Form state
  const [receivingColId, setReceivingColId] = useState<string>('');
  const [receivingAmount, setReceivingAmount] = useState<string>('');
  const [receivingDiffReason, setReceivingDiffReason] = useState<string>('');
  const [receivingPayMode, setReceivingPayMode] = useState<'cash' | 'cheque' | 'bank_transfer'>('cash');
  const [receivingChequeNo, setReceivingChequeNo] = useState<string>('');
  const [receivingRemarks, setReceivingRemarks] = useState<string>('');

  // Branch-Wise Cash Receive & Manual Voucher Closing state
  const [closingVoucherBranchId, setClosingVoucherBranchId] = useState<string>('');
  const [excludedReceiveEntryIds, setExcludedReceiveEntryIds] = useState<Record<string, boolean>>({});
  const [closeVoucherDate, setCloseVoucherDate] = useState<string>(() => getQatarDateTimeParts().date);
  const [closeVoucherPayMode, setCloseVoucherPayMode] = useState<'cash' | 'cheque' | 'bank_transfer'>('cash');
  const [closeVoucherChequeNo, setCloseVoucherChequeNo] = useState<string>('');
  const [closeVoucherRemarks, setCloseVoucherRemarks] = useState<string>('');

  // Store Account / Store Payment / Purchase Bill / Settlement Forms
  const [selectedStoreId, setSelectedStoreId] = useState<string>('');
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreNameAr, setNewStoreNameAr] = useState('');
  const [newStoreNameArManual, setNewStoreNameArManual] = useState(false);
  const [newStoreOpening, setNewStoreOpening] = useState('0');
  const [newStorePhone, setNewStorePhone] = useState('');
  const [newStoreAddress, setNewStoreAddress] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => getQatarDateTimeParts().date);
  const [payMethod, setPayMethod] = useState<'cash' | 'bank_transfer' | 'cheque' | 'card'>('cash');
  const [payRefNo, setPayRefNo] = useState('');
  const [payReceiptNo, setPayReceiptNo] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payBranchId, setPayBranchId] = useState('ALL');

  const [purInvoiceNo, setPurInvoiceNo] = useState('');
  const [purDate, setPurDate] = useState(() => getQatarDateTimeParts().date);
  const [purProductName, setPurProductName] = useState('');
  const [purQty, setPurQty] = useState('1');
  const [purUnitPrice, setPurUnitPrice] = useState('');
  const [purPaidNow, setPurPaidNow] = useState('0');
  const [purNotes, setPurNotes] = useState('');
  const [purBranchId, setPurBranchId] = useState('ALL');

  const [settleStart, setSettleStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return getQatarDateTimeParts(d.toISOString()).date;
  });
  const [settleEnd, setSettleEnd] = useState(() => getQatarDateTimeParts().date);
  const [settleReceiptNo, setSettleReceiptNo] = useState('');
  const [settleReceiptAmt, setSettleReceiptAmt] = useState('');
  const [settleDiffRemarks, setSettleDiffRemarks] = useState('');

  // Stock Checking filter (defaults to a single selected branch so stock is never mixed across branches)
  const [stockSearch, setStockSearch] = useState('');
  const [stockOnlyLow, setStockOnlyLow] = useState(false);
  const [stockSelectedBranchId, setStockSelectedBranchId] = useState<string>('');
  const [notifFilter, setNotifFilter] = useState<'all' | 'action' | 'voucher' | 'closing'>('all');
  const [notifPanelOpen, setNotifPanelOpen] = useState(false);

  const isRtl = activeLang === 'ar';
  const isAdmin = branchScope.isAdmin;
  const supPerms = currentUser.supervisorPermissions;
  const canReceiveCash = isAdmin || supPerms?.receiveDriverCash !== false;
  const canManageStore = isAdmin || supPerms?.manageStoreAccounts !== false;
  const canRecordStorePay = isAdmin || supPerms?.recordStorePayments !== false;
  const canRecordStorePurchase = isAdmin || supPerms?.recordStorePurchases !== false;
  const canViewStock = isAdmin || supPerms?.viewBranchStock !== false;
  const canEditStock = isAdmin || Boolean(supPerms?.editBranchStock);

  // Store & Supervisor Portal Profile Branding Form (Settings Module)
  const [storeProfileForm, setStoreProfileForm] = useState(() => ({
    supervisorStoreNameEn: erpStore.settings.supervisorStoreNameEn ?? '',
    supervisorStoreNameAr:
      erpStore.settings.supervisorStoreNameAr ??
      (erpStore.settings.supervisorStoreNameEn
        ? autoTranslateText(erpStore.settings.supervisorStoreNameEn, 'ar')
        : ''),
    supervisorStoreSubtitleEn: erpStore.settings.supervisorStoreSubtitleEn ?? '',
    supervisorStoreSubtitleAr:
      erpStore.settings.supervisorStoreSubtitleAr ??
      (erpStore.settings.supervisorStoreSubtitleEn
        ? autoTranslateText(erpStore.settings.supervisorStoreSubtitleEn, 'ar')
        : ''),
    supervisorStoreDivisionEn: erpStore.settings.supervisorStoreDivisionEn ?? '',
    supervisorStoreDivisionAr:
      erpStore.settings.supervisorStoreDivisionAr ??
      (erpStore.settings.supervisorStoreDivisionEn
        ? autoTranslateText(erpStore.settings.supervisorStoreDivisionEn, 'ar')
        : ''),
    supervisorStorePhone: erpStore.settings.supervisorStorePhone ?? '',
    supervisorBillAddress: erpStore.settings.supervisorBillAddress ?? '',
    supervisorStoreCrNumber: erpStore.settings.supervisorStoreCrNumber ?? '',
    supervisorStoreLogoUrl: erpStore.settings.supervisorStoreLogoUrl ?? '',
    supervisorDefaultName: erpStore.settings.supervisorDefaultName ?? '',
  }));
  const [storeNameArManual, setStoreNameArManual] = useState(() =>
    Boolean(erpStore.settings.supervisorStoreNameAr?.trim()),
  );
  const [storeSubtitleArManual, setStoreSubtitleArManual] = useState(() =>
    Boolean(erpStore.settings.supervisorStoreSubtitleAr?.trim()),
  );
  const [storeDivisionArManual, setStoreDivisionArManual] = useState(() =>
    Boolean(erpStore.settings.supervisorStoreDivisionAr?.trim()),
  );
  const [showOptionalVoucherLabels, setShowOptionalVoucherLabels] = useState(() =>
    Boolean(
      erpStore.settings.supervisorStoreSubtitleEn?.trim() ||
        erpStore.settings.supervisorStoreSubtitleAr?.trim() ||
        erpStore.settings.supervisorStoreDivisionEn?.trim() ||
        erpStore.settings.supervisorStoreDivisionAr?.trim(),
    ),
  );
  const [storeProfileDirty, setStoreProfileDirty] = useState(false);
  const [storeLogoUploading, setStoreLogoUploading] = useState(false);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4200);
  }, []);
  showToastRef.current = showToast;

  useEffect(() => {
    if (storeProfileDirty) return;
    setStoreProfileForm({
      supervisorStoreNameEn: erpStore.settings.supervisorStoreNameEn ?? '',
      supervisorStoreNameAr:
        erpStore.settings.supervisorStoreNameAr ??
        (erpStore.settings.supervisorStoreNameEn
          ? autoTranslateText(erpStore.settings.supervisorStoreNameEn, 'ar')
          : ''),
      supervisorStoreSubtitleEn: erpStore.settings.supervisorStoreSubtitleEn ?? '',
      supervisorStoreSubtitleAr:
        erpStore.settings.supervisorStoreSubtitleAr ??
        (erpStore.settings.supervisorStoreSubtitleEn
          ? autoTranslateText(erpStore.settings.supervisorStoreSubtitleEn, 'ar')
          : ''),
      supervisorStoreDivisionEn: erpStore.settings.supervisorStoreDivisionEn ?? '',
      supervisorStoreDivisionAr:
        erpStore.settings.supervisorStoreDivisionAr ??
        (erpStore.settings.supervisorStoreDivisionEn
          ? autoTranslateText(erpStore.settings.supervisorStoreDivisionEn, 'ar')
          : ''),
      supervisorStorePhone: erpStore.settings.supervisorStorePhone ?? '',
      supervisorBillAddress: erpStore.settings.supervisorBillAddress ?? '',
      supervisorStoreCrNumber: erpStore.settings.supervisorStoreCrNumber ?? '',
      supervisorStoreLogoUrl: erpStore.settings.supervisorStoreLogoUrl ?? '',
      supervisorDefaultName: erpStore.settings.supervisorDefaultName ?? '',
    });
    setStoreNameArManual(Boolean(erpStore.settings.supervisorStoreNameAr?.trim()));
    setStoreSubtitleArManual(Boolean(erpStore.settings.supervisorStoreSubtitleAr?.trim()));
    setStoreDivisionArManual(Boolean(erpStore.settings.supervisorStoreDivisionAr?.trim()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erpStore.storeVersion, storeProfileDirty]);

  const handleStoreLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStoreLogoUploading(true);
    try {
      const compactUrl = await compressShopLogoFile(file);
      setStoreProfileForm((prev) => ({ ...prev, supervisorStoreLogoUrl: compactUrl }));
      setStoreProfileDirty(true);
      showToast('ok', t('Store logo loaded — click Save Store Profile to apply on all vouchers.'));
    } catch (err: any) {
      showToast('err', err?.message || t('Failed to process logo image.'));
    } finally {
      setStoreLogoUploading(false);
    }
  };

  const handleSaveStoreProfile = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      erpStore.updateSupervisorStoreProfile(storeProfileForm, currentUser.name, currentUser.role);
      setStoreProfileDirty(false);
      showToast('ok', t('Store Profile & Voucher Branding saved successfully.'));
    } catch (err: any) {
      showToast('err', err?.message || t('Failed to save Store Profile settings.'));
    }
  };

  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('supervisor_portal');
    erpStore.ensureModuleCollectionsBound('driver_collection');
    erpStore.ensureModuleCollectionsBound('stock_checking');
    const unsub = erpStore.subscribe(() => setTick((v) => v + 1));
    return () => unsub();
  }, []);

  const closedDailyCashSig = useMemo(
    () =>
      erpStore.dailyCashRecords
        .filter((r) => r.status !== 'pending')
        .map((r) => `${r.id}:${r.closedAt || ''}:${r.actualCountedCash || 0}:${r.status}`)
        .sort()
        .join('|'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.dailyCashRecords, erpStore.storeVersion],
  );

  useEffect(() => {
    erpStore.reconcileClosedDailyCashCollections(branchScope.allowedBranchIds, branchScope.mode === 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closedDailyCashSig, branchScope.mode, branchScope.allowedBranchIds.join(',')]);

  const authorizedBranches = useMemo(() => {
    const active = erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false);
    if (branchScope.mode === 'all') return active;
    const set = new Set(branchScope.allowedBranchIds);
    return active.filter((b) => set.has(b.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchScope, erpStore.branches, erpStore.storeVersion]);

  useEffect(() => {
    if (!branchScope.canSelectAll && branchFilterMode !== 'SINGLE') {
      setBranchFilterMode('SINGLE');
      setSelectedSingleBranchId(branchScope.allowedBranchIds[0] || '');
    }
    if (!selectedSingleBranchId && authorizedBranches[0]) {
      setSelectedSingleBranchId(authorizedBranches[0].id);
    }
    if (authorizedBranches.length > 0) {
      const isAllSelected = stockSelectedBranchId === 'ALL' && branchScope.canSelectAll;
      const stillValid = isAllSelected || authorizedBranches.some((b) => b.id === stockSelectedBranchId);
      if (!stockSelectedBranchId || !stillValid) {
        const preferred =
          branchFilterMode === 'SINGLE' && selectedSingleBranchId && authorizedBranches.some((b) => b.id === selectedSingleBranchId)
            ? selectedSingleBranchId
            : branchScope.canSelectAll && branchFilterMode === 'ALL'
            ? 'ALL'
            : authorizedBranches[0].id;
        setStockSelectedBranchId(preferred);
      }
    } else if (stockSelectedBranchId) {
      setStockSelectedBranchId('');
    }
  }, [branchScope, branchFilterMode, selectedSingleBranchId, authorizedBranches, stockSelectedBranchId]);

  const effectiveBranchFilter: 'ALL' | string | string[] = useMemo(() => {
    if (branchFilterMode === 'ALL' && branchScope.canSelectAll) return 'ALL';
    if (branchFilterMode === 'MULTIPLE' && branchScope.canSelectMultiple && selectedMultiBranchIds.length > 0) {
      return selectedMultiBranchIds;
    }
    return selectedSingleBranchId || branchScope.allowedBranchIds[0] || 'ALL';
  }, [branchFilterMode, branchScope, selectedMultiBranchIds, selectedSingleBranchId]);

  const resolveCanonBranch = useCallback(
    (bId?: string) => erpStore.resolveCanonicalBranchId(bId),
    [],
  );

  // Scoped datasets (canonically branch-matched so legacy/alias branch IDs never disappear)
  const scopedSales = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.sales.filter((s) => s.status !== 'cancelled'),
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.sales, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedClosings = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.dailyCashRecords,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.dailyCashRecords, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedCollections = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.branchCashCollections,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.branchCashCollections, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedVouchers = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.dailyCashVouchers,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.dailyCashVouchers, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedStoreAccounts = useMemo(() => {
    const allowedCanon = new Set(branchScope.allowedBranchIds.map((id) => resolveCanonBranch(id)));
    return erpStore.storeAccounts.filter(
      (s) =>
        s.branchId === 'ALL' ||
        branchScope.mode === 'all' ||
        allowedCanon.has(resolveCanonBranch(s.branchId)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erpStore.storeAccounts, erpStore.storeVersion, branchScope, resolveCanonBranch]);

  useEffect(() => {
    if (!selectedStoreId && scopedStoreAccounts[0]) {
      setSelectedStoreId(scopedStoreAccounts[0].id);
    }
  }, [selectedStoreId, scopedStoreAccounts]);

  const activeStoreAccount = useMemo(
    () => scopedStoreAccounts.find((s) => s.id === selectedStoreId) || scopedStoreAccounts[0] || null,
    [scopedStoreAccounts, selectedStoreId],
  );

  const scopedStorePayments = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.storePayments,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.storePayments, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedStoreBills = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.storePurchaseBills,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.storePurchaseBills, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedBranchPurchases = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.purchases.filter((p) => p.status !== 'cancelled'),
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ).sort((a, b) => (b.purchaseDate || b.createdAt || '').localeCompare(a.purchaseDate || a.createdAt || '')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.purchases, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const [purchaseBillTab, setPurchaseBillTab] = useState<'branch' | 'store'>('branch');

  const scopedSettlements = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.storeSettlements,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.storeSettlements, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const scopedActivities = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.portalActivityLogs,
        effectiveBranchFilter,
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ).slice(0, 60),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.portalActivityLogs, erpStore.storeVersion, effectiveBranchFilter, branchScope, resolveCanonBranch],
  );

  const myNotifications = useMemo(() => {
    const rawBase = erpStore.getNotificationsForUser(scopeUser);
    const base =
      scopeUser.role === 'supervisor'
        ? rawBase
        : rawBase.filter((n) => Boolean(n.targetRoles?.includes('supervisor')));
    const allowedSet = new Set(branchScope.allowedBranchIds.map((b) => erpStore.resolveCanonicalBranchId(b)));
    const selectedSet = Array.isArray(effectiveBranchFilter)
      ? new Set(effectiveBranchFilter.map((b) => erpStore.resolveCanonicalBranchId(b)))
      : null;
    return base.filter((n) => {
      if (effectiveBranchFilter === 'ALL') {
        if (branchScope.mode === 'all') return true;
        if (!n.branchId || n.branchId === 'ALL') {
          return (
            !n.targetBranchIds?.length ||
            n.targetBranchIds.some((b) => b !== 'ALL' && allowedSet.has(erpStore.resolveCanonicalBranchId(b)))
          );
        }
        return allowedSet.has(erpStore.resolveCanonicalBranchId(n.branchId));
      }
      if (Array.isArray(effectiveBranchFilter)) {
        if (!selectedSet) return false;
        if (n.branchId && n.branchId !== 'ALL' && selectedSet.has(erpStore.resolveCanonicalBranchId(n.branchId))) {
          return true;
        }
        if (n.targetBranchIds?.some((b) => b !== 'ALL' && selectedSet.has(erpStore.resolveCanonicalBranchId(b)))) {
          return true;
        }
        return false;
      }
      return erpStore.notificationMatchesBranch(n, effectiveBranchFilter);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeUser, effectiveBranchFilter, branchScope, erpStore.staffNotifications, erpStore.storeVersion]);
  const isNotifRead = useCallback(
    (n: { read: boolean; readByUserIds?: string[] }) =>
      erpStore.isNotificationReadByUser(n as any, currentUser),
    [currentUser],
  );
  const unreadCount = myNotifications.filter((n) => !isNotifRead(n)).length;

  // Store Ledger & Totals across all scoped stores
  const storeLedgers = useMemo(
    () =>
      scopedStoreAccounts.map((acc) =>
        computeStoreLedger(acc, erpStore.storePurchaseBills, erpStore.storePayments),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopedStoreAccounts, erpStore.storePurchaseBills, erpStore.storePayments, erpStore.storeVersion],
  );

  const activeStoreLedger = useMemo(
    () => (activeStoreAccount ? computeStoreLedger(activeStoreAccount, erpStore.storePurchaseBills, erpStore.storePayments) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeStoreAccount, erpStore.storePurchaseBills, erpStore.storePayments, erpStore.storeVersion],
  );

  const settlementPreview = useMemo(() => {
    if (!activeStoreAccount) return null;
    const receiptNum = settleReceiptAmt.trim() === '' ? null : parseFloat(settleReceiptAmt);
    return computeStoreSettlementPreview({
      storeAccount: activeStoreAccount,
      branchCollections: scopedCollections,
      vouchers: scopedVouchers,
      purchaseBills: erpStore.storePurchaseBills,
      storePayments: erpStore.storePayments,
      periodStart: settleStart,
      periodEnd: settleEnd,
      storeReceiptAmount: receiptNum,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStoreAccount, scopedCollections, scopedVouchers, erpStore.storePurchaseBills, erpStore.storePayments, settleStart, settleEnd, settleReceiptAmt, erpStore.storeVersion]);

  const effectiveStockBranchId = useMemo(() => {
    if (stockSelectedBranchId === 'ALL' && branchScope.canSelectAll) {
      return 'ALL';
    }
    if (stockSelectedBranchId && authorizedBranches.some((b) => b.id === stockSelectedBranchId)) {
      return stockSelectedBranchId;
    }
    if (branchFilterMode === 'SINGLE' && selectedSingleBranchId && authorizedBranches.some((b) => b.id === selectedSingleBranchId)) {
      return selectedSingleBranchId;
    }
    if (branchScope.canSelectAll && branchFilterMode === 'ALL') {
      return 'ALL';
    }
    return authorizedBranches[0]?.id || '';
  }, [stockSelectedBranchId, authorizedBranches, branchFilterMode, selectedSingleBranchId, branchScope.canSelectAll]);

  const activeStockBranch = useMemo(
    () =>
      effectiveStockBranchId === 'ALL'
        ? null
        : authorizedBranches.find((b) => b.id === effectiveStockBranchId) || null,
    [authorizedBranches, effectiveStockBranchId],
  );

  // Stock Checking rows (strictly permission gated & canonically branch-matched)
  const stockRows = useMemo(() => {
    if (!canViewStock || !effectiveStockBranchId) return [];
    const raw = buildBranchStockCheckRows({
      branches: authorizedBranches,
      allowedBranchIds: authorizedBranches.map((b) => b.id),
      isAllMode: effectiveStockBranchId === 'ALL' && branchScope.canSelectAll,
      selectedBranchFilter: effectiveStockBranchId,
      mobiles: erpStore.mobilePhones,
      watches: erpStore.watches,
      accessories: erpStore.accessories,
      sales: erpStore.sales,
      stockCheckSessions: erpStore.stockCheckSessions,
      resolveBranchId: resolveCanonBranch,
    });
    return raw.filter((r) => {
      if (stockOnlyLow && !r.isLowStock) return false;
      if (!stockSearch.trim()) return true;
      const q = stockSearch.toLowerCase();
      return (
        r.productName.toLowerCase().includes(q) ||
        r.barcode.toLowerCase().includes(q) ||
        r.itemCode.toLowerCase().includes(q) ||
        r.branchName.toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewStock, authorizedBranches, effectiveStockBranchId, branchScope.canSelectAll, erpStore.mobilePhones, erpStore.watches, erpStore.accessories, erpStore.sales, erpStore.stockCheckSessions, erpStore.storeVersion, stockSearch, stockOnlyLow, resolveCanonBranch]);

  // Dashboard KPI Calculations
  const kpis = useMemo(() => {
    const todaySales = scopedSales.filter((s) => (s.saleDate || '').slice(0, 10) === selectedDate);
    const totalSalesToday = roundMoney(todaySales.reduce((s, x) => s + Number(x.grandTotal || 0), 0));

    const activeCols = scopedCollections.filter((c) => c.status !== 'cancelled');
    const todayCols = activeCols.filter((c) => c.closingDate === selectedDate);
    const cashClosingToday = roundMoney(todayCols.reduce((s, c) => s + c.closingAmount, 0));
    const driverCollectedToday = roundMoney(todayCols.reduce((s, c) => s + c.driverReceivedAmount, 0));
    const supervisorReceivedToday = roundMoney(todayCols.reduce((s, c) => s + c.supervisorReceivedAmount, 0));

    // Store Payment (last 7 days) & Total Store Payable
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 6);
    const weekStartYmd = getQatarDateTimeParts(weekAgo.toISOString()).date;
    const weeklyStorePayment = roundMoney(
      scopedStorePayments
        .filter((p) => p.status !== 'cancelled' && p.paymentDate >= weekStartYmd)
        .reduce((s, p) => s + p.amount, 0),
    );
    const totalStorePayable = roundMoney(storeLedgers.reduce((s, l) => s + l.remainingPayable, 0));

    const driverPendingAmt = roundMoney(
      activeCols
        .filter((c) => c.status === 'pending_collection' || c.status === 'partial_collected')
        .reduce((s, c) => s + c.remainingPendingAmount, 0),
    );
    const handoverPendingAmt = roundMoney(
      activeCols
        .filter((c) => c.status === 'handover_pending' || c.status === 'driver_received')
        .reduce((s, c) => s + Math.max(0, roundMoney(c.driverReceivedAmount - c.supervisorReceivedAmount)), 0),
    );
    const receivedAmt = roundMoney(
      activeCols
        .filter((c) => c.supervisorReceivedAmount > 0.009)
        .reduce((s, c) => s + c.supervisorReceivedAmount, 0),
    );

    return {
      totalSalesToday,
      todaySalesCount: todaySales.length,
      cashClosingToday,
      cashClosingCount: todayCols.length,
      driverCollectedToday,
      supervisorReceivedToday,
      weeklyStorePayment,
      totalStorePayable,
      driverPendingAmt,
      handoverPendingAmt,
      receivedAmt,
    };
  }, [scopedSales, scopedCollections, scopedStorePayments, storeLedgers, selectedDate]);

  // Last 7 days bar chart data
  const last7DaysData = useMemo(() => {
    const out: Array<{ ymd: string; label: string; amount: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const ymd = getQatarDateTimeParts(d.toISOString()).date;
      const amt = roundMoney(
        scopedCollections
          .filter((c) => c.status !== 'cancelled' && c.closingDate === ymd)
          .reduce((s, c) => s + (c.supervisorReceivedAmount || c.driverReceivedAmount || c.closingAmount), 0),
      );
      out.push({ ymd, label: ymd.slice(5), amount: amt });
    }
    return out;
  }, [scopedCollections]);

  const pendingHandovers = useMemo(
    () =>
      scopedCollections.filter(
        (c) =>
          c.status === 'handover_pending' ||
          c.status === 'driver_received' ||
          (c.status === 'partial_collected' && c.driverReceivedAmount - c.supervisorReceivedAmount > 0.009)
      ),
    [scopedCollections],
  );
  const receivedHandovers = useMemo(
    () =>
      scopedCollections.filter(
        (c) =>
          c.status !== 'cancelled' &&
          (c.status === 'supervisor_received' ||
            c.status === 'completed' ||
            c.supervisorReceivedAmount > 0.009)
      ),
    [scopedCollections],
  );
  const allHandoverRecords = useMemo(
    () =>
      scopedCollections.filter(
        (c) =>
          c.status !== 'cancelled' &&
          (c.status === 'handover_pending' ||
            c.status === 'driver_received' ||
            c.status === 'supervisor_received' ||
            c.status === 'completed' ||
            c.driverReceivedAmount > 0.009 ||
            c.supervisorReceivedAmount > 0.009 ||
            Boolean(c.handoverRequestedAt))
      ),
    [scopedCollections],
  );
  const pendingClosingApprovals = useMemo(
    () =>
      scopedClosings.filter((r) => {
        if (r.status === 'pending') return false;
        if (r.ownerApprovalStatus === 'approved' || r.ownerApprovalStatus === 'rejected') return false;
        const linkedCol = erpStore.branchCashCollections.find(
          (c) => c.status !== 'cancelled' && (c.id === r.driverCollectionId || c.closingRecordId === r.id),
        );
        return !(linkedCol && (linkedCol.status === 'supervisor_received' || linkedCol.status === 'completed'));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scopedClosings, erpStore.branchCashCollections, erpStore.storeVersion],
  );

  const recentApprovedClosings = useMemo(
    () =>
      scopedClosings
        .filter((r) => r.ownerApprovalStatus === 'approved')
        .slice(0, 15),
    [scopedClosings],
  );

  const selectedReceivingCol = useMemo(
    () => scopedCollections.find((c) => c.id === receivingColId) || pendingHandovers[0] || null,
    [scopedCollections, receivingColId, pendingHandovers],
  );

  // Branch-Wise Cash Receive & Voucher Closing Ledgers (strictly honoring branch scope & active filter)
  const visibleBranchesForClosing = useMemo(() => {
    if (effectiveBranchFilter === 'ALL') return authorizedBranches;
    if (Array.isArray(effectiveBranchFilter)) {
      const idSet = new Set(effectiveBranchFilter.map((id) => resolveCanonBranch(id)));
      return authorizedBranches.filter((b) => idSet.has(resolveCanonBranch(b.id)));
    }
    const target = resolveCanonBranch(effectiveBranchFilter);
    return authorizedBranches.filter((b) => resolveCanonBranch(b.id) === target);
  }, [authorizedBranches, effectiveBranchFilter, resolveCanonBranch]);

  const branchCashLedgers = useMemo(
    () => buildBranchWiseCashReceiveLedgers(visibleBranchesForClosing, scopedCollections, scopedVouchers, resolveCanonBranch),
    [visibleBranchesForClosing, scopedCollections, scopedVouchers, resolveCanonBranch],
  );

  // All-authorized branch boxes data (stays visible & live even when SINGLE or MULTIPLE filter is active)
  const allAuthorizedCollections = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.branchCashCollections,
        'ALL',
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.branchCashCollections, erpStore.storeVersion, branchScope, resolveCanonBranch],
  );

  const allAuthorizedVouchers = useMemo(
    () =>
      filterRecordsBySelectedBranches(
        erpStore.dailyCashVouchers,
        'ALL',
        branchScope.allowedBranchIds,
        branchScope.mode === 'all',
        resolveCanonBranch,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.dailyCashVouchers, erpStore.storeVersion, branchScope, resolveCanonBranch],
  );

  const allBranchBoxData = useMemo(() => {
    const ledgers = buildBranchWiseCashReceiveLedgers(
      authorizedBranches,
      allAuthorizedCollections,
      allAuthorizedVouchers,
      resolveCanonBranch,
    );

    const colVoucherSum = new Map<string, number>();
    const refVoucherSum = new Map<string, number>();
    const coveredColIds = new Set<string>();
    const coveredClosingRefs = new Set<string>();
    for (const v of allAuthorizedVouchers) {
      if (v.approvalStatus === 'cancelled') continue;
      const canonBr = resolveCanonBranch(v.branchId);
      const addCol = (colId: string | undefined, amt: number) => {
        if (!colId) return;
        coveredColIds.add(colId);
        colVoucherSum.set(colId, roundMoney((colVoucherSum.get(colId) || 0) + amt));
      };
      const addRef = (ref: string | undefined, amt: number) => {
        if (!ref) return;
        const key = `${canonBr}::${ref.trim().toUpperCase()}`;
        coveredClosingRefs.add(key);
        refVoucherSum.set(key, roundMoney((refVoucherSum.get(key) || 0) + amt));
      };
      if (v.includedReceiveDetails && v.includedReceiveDetails.length > 0) {
        for (const d of v.includedReceiveDetails) addRef(d.closingRefNumber, roundMoney(d.amount || 0));
      }
      if (v.includedCollectionIds && v.includedCollectionIds.length > 0) {
        for (const cid of v.includedCollectionIds) {
          coveredColIds.add(cid);
          if (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0) {
            addCol(cid, roundMoney(v.supervisorReceivedAmount || 0));
          }
        }
      }
      if (v.collectionId) {
        coveredColIds.add(v.collectionId);
        if (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0) {
          addCol(v.collectionId, roundMoney(v.supervisorReceivedAmount || 0));
        }
      }
      if (v.closingRefNumber && (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0)) {
        addRef(v.closingRefNumber, roundMoney(v.supervisorReceivedAmount || 0));
      }
    }

    let totalVouchers = 0;
    let totalPendingCount = 0;
    let totalPendingAmt = 0;

    const items: BranchSelectorBoxItem[] = ledgers.map((br) => {
      const targetCanon = resolveCanonBranch(br.branchId);
      const openColIds = new Set(br.openEntries.map((e) => e.collectionId));
      let extraPendingCount = 0;
      let extraPendingAmt = 0;

      for (const c of allAuthorizedCollections) {
        if (resolveCanonBranch(c.branchId) !== targetCanon || c.status === 'cancelled') continue;
        if (openColIds.has(c.id)) continue;
        const refKey = `${targetCanon}::${(c.closingRefNumber || '').trim().toUpperCase()}`;
        const hasDirectLink = Boolean(c.voucherId || (c.voucherIds && c.voucherIds.length > 0));
        const vouchedAmt = roundMoney(Math.max(refVoucherSum.get(refKey) || 0, colVoucherSum.get(c.id) || 0));
        const closingAmt = roundMoney(c.closingAmount || 0);
        if (hasDirectLink && roundMoney(c.remainingPendingAmount || 0) <= 0.009) continue;
        if (
          (coveredColIds.has(c.id) || coveredClosingRefs.has(refKey)) &&
          (vouchedAmt >= closingAmt - 0.01 || closingAmt <= 0.009)
        ) {
          continue;
        }
        const unconfirmedDriver = roundMoney(Math.max(0, c.driverReceivedAmount - c.supervisorReceivedAmount));
        // Only show driver-collected / supervisor-received cash waiting for voucher — NEVER uncollected pending_collection closings
        if (unconfirmedDriver <= 0.009) continue;
        extraPendingCount += 1;
        extraPendingAmt = roundMoney(extraPendingAmt + unconfirmedDriver);
      }

      const brPendingCount = br.openEntriesCount + extraPendingCount;
      const brPendingAmt = roundMoney(br.openTotalReceived + extraPendingAmt);
      totalVouchers += br.voucheredCount;
      totalPendingCount += brPendingCount;
      totalPendingAmt = roundMoney(totalPendingAmt + brPendingAmt);

      return {
        id: br.branchId,
        name: br.branchName,
        code: br.branchCode,
        metric1Label: t('Vouchers'),
        metric1Value: br.voucheredCount,
        metric2Label: t('Pending'),
        metric2Value: brPendingCount,
        metric2Alert: brPendingCount > 0,
        amountLabel: t('Amount'),
        amountValue: `QAR ${brPendingAmt.toFixed(2)}`,
      };
    });

    return {
      items,
      allItem: {
        metric1Label: t('Vouchers'),
        metric1Value: totalVouchers,
        metric2Label: t('Pending'),
        metric2Value: totalPendingCount,
        metric2Alert: totalPendingCount > 0,
        amountLabel: t('Amount'),
        amountValue: `QAR ${totalPendingAmt.toFixed(2)}`,
      },
    };
  }, [authorizedBranches, allAuthorizedCollections, allAuthorizedVouchers, resolveCanonBranch, t]);

  const totalOpenCashEntriesCount = useMemo(
    () => branchCashLedgers.reduce((sum, b) => sum + b.openEntriesCount, 0),
    [branchCashLedgers],
  );

  const totalOpenCashAmount = useMemo(
    () => roundMoney(branchCashLedgers.reduce((sum, b) => sum + b.openTotalReceived, 0)),
    [branchCashLedgers],
  );

  const selectedBranchLedger = useMemo(() => {
    if (closingVoucherBranchId) {
      const targetCanon = resolveCanonBranch(closingVoucherBranchId);
      const exact = branchCashLedgers.find(
        (b) => b.branchId === closingVoucherBranchId || resolveCanonBranch(b.branchId) === targetCanon,
      );
      if (exact) return exact;
    }
    return branchCashLedgers.find((b) => b.openEntriesCount > 0) || branchCashLedgers[0] || null;
  }, [branchCashLedgers, closingVoucherBranchId, resolveCanonBranch]);

  const selectedBranchCheckedEntries = useMemo(() => {
    if (!selectedBranchLedger) return [];
    return selectedBranchLedger.openEntries.filter((e) => !excludedReceiveEntryIds[e.id]);
  }, [selectedBranchLedger, excludedReceiveEntryIds]);

  const selectedBranchCheckedTotal = useMemo(
    () => roundMoney(selectedBranchCheckedEntries.reduce((s, e) => s + roundMoney(e.receivedAmount), 0)),
    [selectedBranchCheckedEntries],
  );

  // Strictly branch-isolated vouchers & remaining un-received closing balances for the selected branch card
  const selectedBranchAllVouchers = useMemo(() => {
    if (!selectedBranchLedger) return [];
    const targetCanon = resolveCanonBranch(selectedBranchLedger.branchId);
    return scopedVouchers
      .filter((v) => resolveCanonBranch(v.branchId) === targetCanon)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [selectedBranchLedger, scopedVouchers, resolveCanonBranch]);

  const selectedBranchCompletedCount = useMemo(
    () => selectedBranchAllVouchers.filter((v) => v.approvalStatus !== 'cancelled').length,
    [selectedBranchAllVouchers],
  );

  // Compute active-voucher coverage per branch so already-vouchered bills NEVER falsely appear as PENDING
  const activeVoucherCoverage = useMemo(() => {
    const colVoucherSum = new Map<string, number>();
    const refVoucherSum = new Map<string, number>();
    const coveredColIds = new Set<string>();
    const coveredClosingRefs = new Set<string>();

    for (const v of scopedVouchers) {
      if (v.approvalStatus === 'cancelled') continue;
      const canonBr = resolveCanonBranch(v.branchId);
      const addCol = (colId: string | undefined, amt: number) => {
        if (!colId) return;
        coveredColIds.add(colId);
        colVoucherSum.set(colId, roundMoney((colVoucherSum.get(colId) || 0) + amt));
      };
      const addRef = (ref: string | undefined, amt: number) => {
        if (!ref) return;
        const key = `${canonBr}::${ref.trim().toUpperCase()}`;
        coveredClosingRefs.add(key);
        refVoucherSum.set(key, roundMoney((refVoucherSum.get(key) || 0) + amt));
      };

      if (v.includedReceiveDetails && v.includedReceiveDetails.length > 0) {
        for (const d of v.includedReceiveDetails) {
          addRef(d.closingRefNumber, roundMoney(d.amount || 0));
        }
      }
      if (v.includedCollectionIds && v.includedCollectionIds.length > 0) {
        for (const cid of v.includedCollectionIds) {
          coveredColIds.add(cid);
          if (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0) {
            addCol(cid, roundMoney(v.supervisorReceivedAmount || 0));
          }
        }
      }
      if (v.collectionId) {
        coveredColIds.add(v.collectionId);
        if (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0) {
          addCol(v.collectionId, roundMoney(v.supervisorReceivedAmount || 0));
        }
      }
      if (v.closingRefNumber && (!v.includedReceiveDetails || v.includedReceiveDetails.length === 0)) {
        addRef(v.closingRefNumber, roundMoney(v.supervisorReceivedAmount || 0));
      }
    }
    return { colVoucherSum, refVoucherSum, coveredColIds, coveredClosingRefs };
  }, [scopedVouchers, resolveCanonBranch]);

  // Helper returning unified selectable Pending Voucher rows for any branch:
  // 1) Open received entries waiting for voucher (kind: 'entry')
  // 2) Un-vouchered pending branch collections NOT already covered by an active voucher (kind: 'collection')
  const pendingRowsByBranch = useMemo(() => {
    type UnifiedPendingRow = {
      rowId: string;
      kind: 'entry' | 'collection';
      branchId: string;
      collectionId: string;
      entryId?: string;
      closingRefNumber: string;
      receiveRefNumber?: string;
      date: string;
      time: string;
      description: string;
      subLabel: string;
      amount: number;
      billRemaining: number;
      paymentMode: string;
      linkedCol?: BranchCashCollection;
      sortKey: string;
    };

    const map = new Map<string, UnifiedPendingRow[]>();
    for (const ledger of branchCashLedgers) {
      const targetCanon = resolveCanonBranch(ledger.branchId);
      const rows: UnifiedPendingRow[] = [];
      const colIdsWithOpenEntry = new Set<string>();

      for (const entry of ledger.openEntries) {
        colIdsWithOpenEntry.add(entry.collectionId);
        const linkedCol = scopedCollections.find((c) => c.id === entry.collectionId);
        rows.push({
          rowId: entry.id,
          kind: 'entry',
          branchId: ledger.branchId,
          collectionId: entry.collectionId,
          entryId: entry.id,
          closingRefNumber: entry.closingRefNumber || entry.receiveRefNumber,
          receiveRefNumber: entry.receiveRefNumber,
          date: entry.receivedDate,
          time: entry.receivedTime,
          description: entry.remarks?.trim() || 'Cash Collection',
          subLabel:
            entry.driverName && entry.driverName !== 'Direct Branch Handover'
              ? `Driver: ${entry.driverName}`
              : `Staff: ${entry.salesmanName || 'Branch Staff'}`,
          amount: roundMoney(entry.receivedAmount),
          billRemaining: linkedCol ? roundMoney(Math.max(0, linkedCol.remainingPendingAmount || 0)) : 0,
          paymentMode: entry.paymentMode || 'cash',
          linkedCol,
          sortKey: entry.receivedAt || `${entry.receivedDate} ${entry.receivedTime}`,
        });
      }

      for (const c of scopedCollections) {
        if (resolveCanonBranch(c.branchId) !== targetCanon || c.status === 'cancelled') continue;
        if (colIdsWithOpenEntry.has(c.id)) continue;

        const refKey = `${targetCanon}::${(c.closingRefNumber || '').trim().toUpperCase()}`;
        const hasDirectVoucherLink = Boolean(c.voucherId || (c.voucherIds && c.voucherIds.length > 0));
        const vouchedByRef = activeVoucherCoverage.refVoucherSum.get(refKey) || 0;
        const vouchedByCol = activeVoucherCoverage.colVoucherSum.get(c.id) || 0;
        const vouchedAmt = roundMoney(Math.max(vouchedByRef, vouchedByCol));
        const closingAmt = roundMoney(c.closingAmount || 0);

        // Skip bills already fully covered by an active (non-cancelled) voucher!
        if (hasDirectVoucherLink && roundMoney(c.remainingPendingAmount || 0) <= 0.009) continue;
        if (
          (activeVoucherCoverage.coveredColIds.has(c.id) || activeVoucherCoverage.coveredClosingRefs.has(refKey)) &&
          (vouchedAmt >= closingAmt - 0.01 || closingAmt <= 0.009)
        ) {
          continue;
        }

        const unconfirmedDriver = roundMoney(Math.max(0, c.driverReceivedAmount - c.supervisorReceivedAmount));
        // Do NOT flood Create Voucher Bill with uncollected daily cash closings (zero driver/supervisor cash received)
        if (unconfirmedDriver <= 0.009) continue;
        const remainingBill = roundMoney(Math.max(0, c.remainingPendingAmount || 0));
        const netPendingAfterVoucher = unconfirmedDriver;

        rows.push({
          rowId: `col_${c.id}`,
          kind: 'collection',
          branchId: ledger.branchId,
          collectionId: c.id,
          closingRefNumber: c.closingRefNumber,
          receiveRefNumber: c.collectionRefNumber,
          date: c.closingDate,
          time: c.closingTime,
          description: c.remarks?.trim() || 'Branch Cash Closing',
          subLabel:
            c.driverName && c.driverName !== 'Direct Branch Handover'
              ? `Driver: ${c.driverName}`
              : `Staff: ${c.salesmanName || 'Branch Staff'}`,
          amount: netPendingAfterVoucher,
          billRemaining: remainingBill,
          paymentMode: 'cash',
          linkedCol: c,
          sortKey: c.createdAt || `${c.closingDate} ${c.closingTime}`,
        });
      }

      rows.sort((a, b) => (b.sortKey || '').localeCompare(a.sortKey || ''));
      map.set(ledger.branchId, rows);
    }
    return map;
  }, [branchCashLedgers, scopedCollections, activeVoucherCoverage, resolveCanonBranch]);

  const selectedBranchPendingRows = useMemo(() => {
    if (!selectedBranchLedger) return [];
    return pendingRowsByBranch.get(selectedBranchLedger.branchId) || [];
  }, [selectedBranchLedger, pendingRowsByBranch]);

  const selectedBranchCheckedPendingRows = useMemo(
    () => selectedBranchPendingRows.filter((r) => !excludedReceiveEntryIds[r.rowId]),
    [selectedBranchPendingRows, excludedReceiveEntryIds],
  );

  const selectedBranchCheckedPendingTotal = useMemo(
    () => roundMoney(selectedBranchCheckedPendingRows.reduce((s, r) => s + roundMoney(r.amount), 0)),
    [selectedBranchCheckedPendingRows],
  );

  const activeDetailVoucher = useMemo(() => {
    if (!detailVoucher) return null;
    return scopedVouchers.find((v) => v.id === detailVoucher.id) || detailVoucher;
  }, [detailVoucher, scopedVouchers]);

  useEffect(() => {
    if (selectedReceivingCol) {
      const unconfirmed = roundMoney(
        Math.max(0, selectedReceivingCol.driverReceivedAmount - selectedReceivingCol.supervisorReceivedAmount),
      );
      setReceivingAmount(
        String(unconfirmed > 0.009 ? unconfirmed : selectedReceivingCol.closingAmount),
      );
    }
  }, [selectedReceivingCol?.id, selectedReceivingCol?.driverReceivedAmount, selectedReceivingCol?.supervisorReceivedAmount]);

  // Consume deep-link from NotificationBell / ToastContainer (Super Admin or Supervisor opening a target record directly)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('supervisor_portal');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const rawLower = rawId.toLowerCase();

    // 1. Branch Cash Voucher (ID or CV-YYYY-XXXX)
    const matchedVoucher =
      erpStore.dailyCashVouchers.find((v) => v.id === rawId) ||
      erpStore.dailyCashVouchers.find((v) => String(v.voucherNumber || '').toLowerCase() === rawLower);
    if (
      matchedVoucher &&
      isBranchAuthorizedForUser(matchedVoucher.branchId, scopeUser, [
        matchedVoucher.driverId,
        matchedVoucher.supervisorId,
      ])
    ) {
      setPreviewTemplate('official_bilingual');
      setPreviewVoucher(matchedVoucher);
      setActiveModule('daily_vouchers');
      return;
    }

    // 2. Branch Cash Collection (Handover Pending / SRV-... / DCR-...)
    const matchedCol = resolveBranchCashCollectionById(rawId);
    if (
      matchedCol &&
      isBranchAuthorizedForUser(matchedCol.branchId, scopeUser, [
        matchedCol.driverId,
        matchedCol.supervisorId,
      ])
    ) {
      if (rawLower.startsWith('srv-')) {
        setClosingVoucherBranchId(resolveCanonBranch(matchedCol.branchId));
        setActiveModule('branch_voucher_closing');
        return;
      }
      if (
        matchedCol.status === 'supervisor_received' ||
        matchedCol.status === 'completed'
      ) {
        setClosingVoucherBranchId(resolveCanonBranch(matchedCol.branchId));
        setActiveModule(
          matchedCol.status === 'supervisor_received'
            ? 'branch_voucher_closing'
            : 'daily_vouchers',
        );
        return;
      }
      setReceivingColId(matchedCol.id);
      setActiveModule('supervisor_receiving');
      return;
    }

    // 3. Daily Cash Closing record
    const matchedClosing =
      erpStore.dailyCashRecords.find((r) => r.id === rawId) ||
      erpStore.dailyCashRecords.find((r) => String(r.closingRefNumber || '').toLowerCase() === rawLower);
    if (matchedClosing && isBranchAuthorizedForUser(matchedClosing.branchId, scopeUser)) {
      setActiveModule(
        matchedClosing.ownerApprovalStatus === 'approved' ? 'daily_cash_closing' : 'approvals',
      );
      return;
    }

    // 4. Branch ID fallback (e.g., voucher creation for a specific branch)
    const matchedBranch = authorizedBranches.find(
      (b) => b.id === rawId || resolveCanonBranch(b.id) === resolveCanonBranch(rawId),
    );
    if (matchedBranch) {
      setClosingVoucherBranchId(matchedBranch.id);
      setActiveModule('branch_voucher_closing');
      return;
    }

    setActiveModule('notifications');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeTick, erpStore.pendingDeepLink]);

  const openClosingSlipForRecord = useCallback((record: DailyCashRecord) => {
    const payload = buildCashClosingPayloadFromContext({ record });
    setClosingSlipPayload(payload);
  }, []);

  const openClosingSlipForCollection = useCallback((col: BranchCashCollection) => {
    const breakdown = resolveClosingPaymentBreakdown(col, erpStore.dailyCashRecords);
    const record = breakdown.record || buildFallbackDailyCashRecordFromCollection(col, breakdown);
    const payload = buildCashClosingPayloadFromContext({ record });
    setClosingSlipPayload(payload);
  }, []);

  // Keyboard shortcuts (Part 4: F2, F3, F5, F7, F8, F9, F10, F11, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5') {
        e.preventDefault();
        if (newEntryMode) return;
        setNewEntryMode(true);
        showToast('ok', 'New Entry Mode Unlocked (F5) — You can now create new entries.');
      } else if (e.key === 'F8') {
        e.preventDefault();
        const v = scopedVouchers.find((x) => x.approvalStatus !== 'cancelled');
        if (v) {
          setPreviewTemplate('official_bilingual');
          setPreviewVoucher(v);
        } else {
          showToast('err', t('No Cash Voucher available for printing.'));
        }
      } else if (e.key === 'F2') {
        e.preventDefault();
        if (newEntryMode) return;
        const v = scopedVouchers.find((x) => x.approvalStatus !== 'cancelled');
        if (v) {
          openEditVoucherModal(v);
        }
      } else if (e.key === 'Escape' || e.key === 'F3') {
        if (document.querySelector('[data-erp-cancel-confirm-dialog="true"]')) {
          return;
        }
        if (notifPanelOpen) {
          e.preventDefault();
          setNotifPanelOpen(false);
        } else if (previewVoucher) {
          e.preventDefault();
          setPreviewVoucher(null);
        } else if (detailVoucher) {
          e.preventDefault();
          setDetailVoucher(null);
        } else if (editTarget) {
          e.preventDefault();
          setEditTarget(null);
        } else if (cancelTarget) {
          e.preventDefault();
          setCancelTarget(null);
        } else if (newEntryMode) {
          e.preventDefault();
          setNewEntryMode(false);
          showToast('ok', 'Returned to VIEW ONLY Mode');
        } else if (e.key === 'Escape') {
          const activeEl = document.activeElement as HTMLElement | null;
          const tag = activeEl?.tagName?.toLowerCase();
          const isEditingField =
            tag === 'input' ||
            tag === 'textarea' ||
            tag === 'select' ||
            Boolean(activeEl?.isContentEditable);
          if (isEditingField) return;
          if (activeModule !== 'dashboard') {
            e.preventDefault();
            if (canGoBack) handleNavBack();
            else setActiveModule('dashboard');
          } else if (onReturnToErp) {
            e.preventDefault();
            onReturnToErp();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    notifPanelOpen,
    newEntryMode,
    previewVoucher,
    detailVoucher,
    editTarget,
    cancelTarget,
    scopedVouchers,
    showToast,
    activeModule,
    canGoBack,
    handleNavBack,
    onReturnToErp,
  ]);

  const openEditVoucherModal = (v: DailyCashVoucher) => {
    setEditTarget({ kind: 'voucher', record: v });
    setEditPassword('');
    setEditReason('');
    setEditRemarks(v.remarks || v.inSettlementOf || '');
    setEditAmount(String(v.supervisorReceivedAmount));
    setEditReceiptNo(v.chequeNumber || '');
    setEditError('');
  };

  const openEditPaymentModal = (p: StorePaymentEntry) => {
    setEditTarget({ kind: 'store_payment', record: p });
    setEditPassword('');
    setEditReason('');
    setEditRemarks(p.notes || '');
    setEditAmount(String(p.amount));
    setEditReceiptNo(p.receiptNumber || '');
    setEditError('');
  };

  const handleConfirmPasswordEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError('');
    try {
      if (editTarget.kind === 'voucher') {
        erpStore.editDailyCashVoucherWithPassword({
          voucherId: editTarget.record.id,
          password: editPassword,
          actorUser: currentUser,
          reason: editReason,
          updates: {
            remarks: editRemarks,
            inSettlementOf: editRemarks,
            chequeNumber: editReceiptNo || undefined,
          },
        });
        showToast('ok', `Voucher ${editTarget.record.voucherNumber} edited & audit history saved!`);
      } else {
        erpStore.editStorePaymentWithPassword({
          paymentId: editTarget.record.id,
          password: editPassword,
          actorUser: currentUser,
          reason: editReason,
          updates: {
            amount: roundMoney(parseFloat(editAmount)),
            receiptNumber: editReceiptNo || undefined,
            notes: editRemarks || undefined,
          },
        });
        showToast('ok', `Store Payment ${editTarget.record.paymentNumber} edited & audit history saved!`);
      }
      setEditTarget(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Password verification failed');
    }
  };

  const handleConfirmSupervisorCash = (col: BranchCashCollection) => {
    if (!canReceiveCash) {
      showToast('err', 'Supervisor Cash Receiving permission not enabled.');
      return;
    }
    const amt = roundMoney(parseFloat(receivingAmount));
    if (!Number.isFinite(amt) || amt < 0) {
      showToast('err', t('Please enter a valid received cash amount.'));
      return;
    }
    try {
      // Cash Receive ONLY — NO automatic voucher is created here.
      // Saved to Branch Cash Closing so Supervisor can review branch-wise totals and manually click "Close & Create Voucher".
      const { receiveEntry } = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: col.id,
        actualCashReceived: amt,
        differenceReason: receivingDiffReason,
        paymentMode: receivingPayMode,
        chequeNumber: receivingChequeNo,
        remarks: receivingRemarks,
        supervisorUser: currentUser,
      });
      setReceivingDiffReason('');
      setReceivingChequeNo('');
      setReceivingRemarks('');
      setClosingVoucherBranchId(col.branchId);
      showToast(
        'ok',
        `Cash Received (${receiveEntry.receiveRefNumber} • QAR ${receiveEntry.receivedAmount.toFixed(2)}) — Saved to Branch Cash Closing (No Auto Voucher).`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Confirmation failed');
    }
  };

  const handleCreateBranchClosingVoucher = (branchId: string, options?: { openDetailAfter?: boolean }) => {
    if (!canReceiveCash) {
      showToast('err', 'Supervisor Cash Receiving permission not enabled.');
      return;
    }
    const ledger = branchCashLedgers.find((b) => b.branchId === branchId);
    const branchRows = options?.openDetailAfter ? pendingRowsByBranch.get(branchId) || [] : [];
    const chosenRows = options?.openDetailAfter
      ? branchRows.filter((r) => !excludedReceiveEntryIds[r.rowId])
      : [];

    if (options?.openDetailAfter) {
      if (chosenRows.length === 0) {
        showToast('err', t('Select at least one pending bill/entry to create a voucher.'));
        return;
      }
      try {
        const receiveEntryIds: string[] = [];
        for (const row of chosenRows) {
          if (row.kind === 'entry' && row.entryId) {
            receiveEntryIds.push(row.entryId);
          } else if (row.kind === 'collection') {
            const receivedRes = erpStore.supervisorReceiveBranchCashOnly({
              collectionId: row.collectionId,
              actualCashReceived: row.amount,
              paymentMode: closeVoucherPayMode,
              chequeNumber: closeVoucherChequeNo,
              remarks: closeVoucherRemarks || row.description,
              supervisorUser: currentUser,
            });
            receiveEntryIds.push(receivedRes.receiveEntry.id);
          }
        }
        const uniqueEntryIds = Array.from(new Set(receiveEntryIds));
        if (uniqueEntryIds.length === 0) {
          showToast('err', t('No open cash receipts to close for this branch.'));
          return;
        }
        const { voucher } = erpStore.createBranchClosingCashVoucher({
          branchId,
          receiveEntryIds: uniqueEntryIds,
          voucherDate: closeVoucherDate,
          paymentMode: closeVoucherPayMode,
          chequeNumber: closeVoucherChequeNo,
          remarks: closeVoucherRemarks,
          supervisorUser: currentUser,
        });
        setCloseVoucherChequeNo('');
        setCloseVoucherRemarks('');
        setExcludedReceiveEntryIds((prev) => {
          const next = { ...prev };
          for (const r of chosenRows) delete next[r.rowId];
          return next;
        });
        setDetailVoucher(voucher);
        showToast(
          'ok',
          `Voucher ${voucher.voucherNumber} created for ${voucher.branchName} (${uniqueEntryIds.length} bills • QAR ${voucher.supervisorReceivedAmount.toFixed(2)})!`,
        );
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'Failed to create combined voucher');
      }
      return;
    }

    if (!ledger || ledger.openEntries.length === 0) {
      showToast('err', t('No open cash receipts to close for this branch.'));
      return;
    }
    const chosenEntries = ledger.openEntries.filter((e) => !excludedReceiveEntryIds[e.id]);
    if (chosenEntries.length === 0) {
      showToast('err', t('Select at least one received cash entry to create a voucher.'));
      return;
    }
    try {
      const { voucher } = erpStore.createBranchClosingCashVoucher({
        branchId,
        receiveEntryIds: chosenEntries.map((e) => e.id),
        voucherDate: closeVoucherDate,
        paymentMode: closeVoucherPayMode,
        chequeNumber: closeVoucherChequeNo,
        remarks: closeVoucherRemarks,
        supervisorUser: currentUser,
      });
      setCloseVoucherChequeNo('');
      setCloseVoucherRemarks('');
      setExcludedReceiveEntryIds((prev) => {
        const next = { ...prev };
        for (const e of chosenEntries) delete next[e.id];
        return next;
      });
      setPreviewTemplate('official_bilingual');
      setPreviewVoucher(voucher);
      showToast(
        'ok',
        `Voucher ${voucher.voucherNumber} created for ${voucher.branchName} (${chosenEntries.length} receipts • QAR ${voucher.supervisorReceivedAmount.toFixed(2)})!`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create branch closing voucher');
    }
  };

  const handleConfirmSupervisorCashWithVoucher = (col: BranchCashCollection) => {
    if (!canReceiveCash) {
      showToast('err', 'Supervisor Cash Receiving permission not enabled.');
      return;
    }
    const amt = roundMoney(parseFloat(receivingAmount));
    if (!Number.isFinite(amt) || amt < 0) {
      showToast('err', t('Please enter a valid received cash amount.'));
      return;
    }
    try {
      const { voucher } = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: amt,
        differenceReason: receivingDiffReason,
        paymentMode: receivingPayMode,
        chequeNumber: receivingChequeNo,
        remarks: receivingRemarks,
        supervisorUser: currentUser,
      });
      setReceivingDiffReason('');
      setReceivingChequeNo('');
      setReceivingRemarks('');
      setClosingVoucherBranchId(col.branchId);
      setPreviewTemplate('official_bilingual');
      setPreviewVoucher(voucher);
      showToast(
        'ok',
        `Cash Confirmed & Voucher ${voucher.voucherNumber} created (QAR ${voucher.supervisorReceivedAmount.toFixed(2)})!`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Confirmation failed');
    }
  };

  const handleQuickCreateMainStore = () => {
    if (!canManageStore) {
      showToast('err', 'Store Account Management permission not enabled.');
      return;
    }
    try {
      const defaultName =
        erpStore.settings.supervisorStoreNameEn?.trim() ||
        erpStore.settings.shopNameEn?.trim() ||
        'Main Store Account';
      const defaultNameAr =
        erpStore.settings.supervisorStoreNameAr?.trim() ||
        autoTranslateText(defaultName, 'ar');
      const created = erpStore.createStoreAccount({
        storeName: defaultName,
        storeNameAr: defaultNameAr,
        branchId: branchFilterMode === 'SINGLE' && selectedSingleBranchId ? selectedSingleBranchId : 'ALL',
        phone: erpStore.settings.supervisorStorePhone || erpStore.settings.phone || '',
        address: erpStore.settings.supervisorBillAddress || erpStore.settings.addressEn || '',
        openingBalance: 0,
        isMainStore: erpStore.storeAccounts.length === 0,
        actorUser: currentUser,
      });
      setSelectedStoreId(created.id);
      showToast('ok', `Store Account "${created.storeName}" created & selected!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create store account');
    }
  };

  const handleCreateStoreAccount = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageStore) {
      showToast('err', 'Store Account Management permission not enabled.');
      return;
    }
    try {
      const created = erpStore.createStoreAccount({
        storeName: newStoreName,
        storeNameAr: newStoreNameAr,
        branchId: branchFilterMode === 'SINGLE' ? selectedSingleBranchId : 'ALL',
        phone: newStorePhone,
        address: newStoreAddress,
        openingBalance: roundMoney(parseFloat(newStoreOpening || '0')),
        isMainStore: erpStore.storeAccounts.length === 0,
        actorUser: currentUser,
      });
      setSelectedStoreId(created.id);
      setNewStoreName('');
      setNewStoreNameAr('');
      setNewStoreNameArManual(false);
      setNewStoreOpening('0');
      setNewStorePhone('');
      setNewStoreAddress('');
      setNewEntryMode(false);
      showToast('ok', `Store Account "${created.storeName}" created!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to create store account');
    }
  };

  const handleSaveStorePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecordStorePay) {
      showToast('err', 'Store Payment permission not enabled.');
      return;
    }
    if (!activeStoreAccount) {
      showToast('err', t('Please create or select a Store Account first.'));
      return;
    }
    try {
      const entry = erpStore.recordStorePaymentEntry({
        storeAccountId: activeStoreAccount.id,
        branchId: payBranchId,
        paymentDate: payDate,
        amount: roundMoney(parseFloat(payAmount)),
        paymentMethod: payMethod,
        referenceNumber: payRefNo,
        receiptNumber: payReceiptNo,
        notes: payNotes,
        actorUser: currentUser,
      });
      setPayAmount('');
      setPayRefNo('');
      setPayReceiptNo('');
      setPayNotes('');
      setNewEntryMode(false);
      showToast('ok', `Store Payment ${entry.paymentNumber} (QAR ${entry.amount.toFixed(2)}) saved!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Store payment failed');
    }
  };

  const handleSaveStorePurchase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecordStorePurchase) {
      showToast('err', 'Store Purchase Bill permission not enabled.');
      return;
    }
    if (!activeStoreAccount) {
      showToast('err', t('Please select a Store Account first.'));
      return;
    }
    try {
      const bill = erpStore.recordStorePurchaseBill({
        storeAccountId: activeStoreAccount.id,
        branchId: purBranchId,
        invoiceNumber: purInvoiceNo,
        purchaseDate: purDate,
        items: [
          {
            productName: purProductName,
            quantity: Math.max(1, Number(purQty) || 1),
            unitPrice: roundMoney(parseFloat(purUnitPrice || '0')),
          },
        ],
        paidAmount: roundMoney(parseFloat(purPaidNow || '0')),
        notes: purNotes,
        actorUser: currentUser,
      });
      setPurInvoiceNo('');
      setPurProductName('');
      setPurQty('1');
      setPurUnitPrice('');
      setPurPaidNow('0');
      setPurNotes('');
      setNewEntryMode(false);
      setPurchaseBillTab('store');
      showToast('ok', `Purchase Bill ${bill.invoiceNumber} (QAR ${bill.billAmount.toFixed(2)}) added to Store Ledger!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Purchase bill failed');
    }
  };

  const handleSaveSettlement = (periodType: 'weekly' | 'monthly') => {
    if (!activeStoreAccount || !settlementPreview) return;
    try {
      const rec = erpStore.saveStoreSettlementRecord({
        periodType,
        storeAccountId: activeStoreAccount.id,
        branchId: activeStoreAccount.branchId,
        periodStart: settleStart,
        periodEnd: settleEnd,
        openingBalance: settlementPreview.openingBalance,
        periodCashCollection: settlementPreview.periodCashCollection,
        supervisorReceivedCash: settlementPreview.supervisorReceivedCash,
        actualStorePayments: settlementPreview.actualStorePayments,
        periodPurchaseBills: settlementPreview.periodPurchaseBills,
        previousOutstanding: settlementPreview.previousOutstanding,
        currentOutstanding: settlementPreview.currentOutstanding,
        storeReceiptNumber: settleReceiptNo,
        storeReceiptAmount: settleReceiptAmt.trim() === '' ? undefined : roundMoney(parseFloat(settleReceiptAmt)),
        receiptDifference: settlementPreview.receiptDifference,
        differenceRemarks: settleDiffRemarks,
        voucherNumbers: settlementPreview.voucherNumbers,
        actorUser: currentUser,
      });
      setSettleReceiptNo('');
      setSettleReceiptAmt('');
      setSettleDiffRemarks('');
      showToast('ok', `${periodType === 'weekly' ? 'Weekly' : 'Monthly'} Settlement ${rec.settlementNumber} saved!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Settlement save failed');
    }
  };

  const handleExportMasterExcel = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        scopedCollections.map((c) => ({
          Ref: c.closingRefNumber,
          Date: c.closingDate,
          Branch: c.branchName,
          Salesman: c.salesmanName,
          Driver: c.driverName || '—',
          Supervisor: c.supervisorName || '—',
          'Closing (QAR)': c.closingAmount,
          'Driver Recv (QAR)': c.driverReceivedAmount,
          'Sup. Recv (QAR)': c.supervisorReceivedAmount,
          'Remaining (QAR)': c.remainingPendingAmount,
          'Voucher No': c.voucherNumber || '—',
          Status: c.status.toUpperCase(),
        })),
      ),
      'Branch Cash Flow',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        scopedStorePayments.map((p) => ({
          PaymentNo: p.paymentNumber,
          Date: p.paymentDate,
          Store: p.storeName,
          Branch: p.branchName,
          Amount: p.amount,
          Method: p.paymentMethod,
          ReceiptNo: p.receiptNumber || '',
          Status: p.status,
          By: p.createdByName,
        })),
      ),
      'Store Payments',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        scopedStoreBills.map((b) => ({
          Ref: b.billRefNumber,
          Invoice: b.invoiceNumber,
          Date: b.purchaseDate,
          Store: b.storeName,
          Qty: b.totalQuantity,
          BillAmt: b.billAmount,
          Paid: b.paidAmount,
          Remaining: b.remainingBalance,
          Status: b.status,
        })),
      ),
      'Store Purchases',
    );
    XLSX.writeFile(wb, `Supervisor_Store_Report_${selectedDate}.xlsx`);
  };

  // All 20 Modules structured cleanly in Sidebar (4-language translated: EN / AR / HI / NE)
  const sidebarItems: Array<{ id: SupModuleId; label: string; icon: React.ReactNode; badge?: number; group?: string }> = [
    { id: 'dashboard', label: pt('sup_mod_dashboard'), icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'branches', label: pt('sup_mod_branches'), icon: <Building2 className="w-4 h-4" />, badge: authorizedBranches.length },
    { id: 'sales_monitoring', label: pt('sup_mod_sales_monitoring'), icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'daily_cash_closing', label: pt('sup_mod_daily_cash_closing'), icon: <Banknote className="w-4 h-4" />, badge: pendingClosingApprovals.length },
    { id: 'driver_collection', label: pt('sup_mod_driver_collection'), icon: <Truck className="w-4 h-4" /> },
    { id: 'cash_handover', label: pt('sup_mod_cash_handover'), icon: <ArrowLeftRight className="w-4 h-4" />, badge: pendingHandovers.length },
    { id: 'supervisor_receiving', label: pt('sup_mod_supervisor_receiving'), icon: <HandCoins className="w-4 h-4" />, badge: pendingHandovers.length },
    { id: 'branch_voucher_closing', label: pt('sup_mod_branch_voucher_closing'), icon: <ClipboardCheck className="w-4 h-4" />, badge: totalOpenCashEntriesCount },
    { id: 'daily_vouchers', label: pt('sup_mod_daily_vouchers'), icon: <Receipt className="w-4 h-4" />, badge: scopedVouchers.filter((v) => v.approvalStatus !== 'cancelled').length },
    { id: 'store_accounts', label: pt('sup_mod_store_accounts'), icon: <Store className="w-4 h-4" /> },
    { id: 'store_payment', label: pt('sup_mod_store_payment'), icon: <CreditCard className="w-4 h-4" /> },
    { id: 'purchase_bills', label: pt('sup_mod_purchase_bills'), icon: <ShoppingBag className="w-4 h-4" /> },
    { id: 'store_ledger', label: pt('sup_mod_store_ledger'), icon: <BookOpen className="w-4 h-4" /> },
    { id: 'weekly_settlement', label: pt('sup_mod_weekly_settlement'), icon: <CalendarRange className="w-4 h-4" /> },
    { id: 'monthly_settlement', label: pt('sup_mod_monthly_settlement'), icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'stock_checking', label: pt('sup_mod_stock_checking'), icon: <Boxes className="w-4 h-4" /> },
    { id: 'approvals', label: pt('sup_mod_approvals'), icon: <CheckSquare className="w-4 h-4" />, badge: pendingClosingApprovals.length + pendingHandovers.length },
    { id: 'notifications', label: pt('sup_mod_notifications'), icon: <Bell className="w-4 h-4" />, badge: unreadCount },
    { id: 'transaction_history', label: pt('sup_mod_transaction_history'), icon: <History className="w-4 h-4" /> },
    { id: 'reports', label: pt('sup_mod_reports'), icon: <FileBarChart2 className="w-4 h-4" /> },
    { id: 'settings', label: pt('sup_mod_settings'), icon: <Settings className="w-4 h-4" /> },
    { id: 'software_updates', label: pt('sup_mod_software_updates'), icon: <RefreshCw className="w-4 h-4" /> },
    { id: 'about_me', label: pt('sup_mod_about_me'), icon: <User className="w-4 h-4" /> },
  ];

  const latestActiveVoucher = scopedVouchers.find((v) => v.approvalStatus !== 'cancelled') || null;
  const max7Day = Math.max(1, ...last7DaysData.map((d) => d.amount));
  const portalStoreHeader = resolveSupervisorStoreHeader(erpStore.settings, latestActiveVoucher);
  const liveSettingsPreviewHeader = resolveSupervisorStoreHeader({
    ...erpStore.settings,
    ...storeProfileForm,
  });

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="h-full flex flex-col overflow-hidden bg-gradient-to-br from-[#FFFBFD] via-[#FDF5F8] to-[#F8EEF3] dark:bg-none dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Pink-White Header Bar — crisp contrast on mobile & desktop */}
      <header className="shrink-0 z-40 h-14 bg-gradient-to-r from-white via-[#FFF7FA] to-[#FDF0F5] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 text-slate-900 dark:text-slate-100 border-b border-[#99F6E4]/80 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-1.5 sm:gap-3 px-2.5 sm:px-4">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="lg:hidden w-8 h-8 shrink-0 rounded-lg bg-white/90 hover:bg-[#FDF0F5] active:scale-95 text-[#5E1D3C] border border-[#E6B8C8]/90 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 flex items-center justify-center touch-manipulation transition-transform"
            aria-label="Toggle Sidebar"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-2 min-w-0">
            {portalStoreHeader.logoUrl ? (
              <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-white border border-[#E6B8C8]/80 dark:border-slate-700 p-0.5 flex items-center justify-center shadow-2xs overflow-hidden">
                <img
                  src={portalStoreHeader.logoUrl}
                  alt={portalStoreHeader.shopEn}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-[#FCE7EF] dark:bg-rose-950/60 text-[#0F766E] dark:text-rose-200 border border-[#E2AFC3] dark:border-rose-800/70 flex items-center justify-center font-black shadow-2xs">
                <Store className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
            )}
            <div className="leading-tight min-w-0">
              <div className="text-xs sm:text-sm font-black tracking-wide text-slate-900 dark:text-white truncate max-w-[140px] sm:max-w-[200px]">
                <span className="sm:hidden">{erpStore.settings.supervisorStoreNameEn?.trim() || t('STORE')}</span>
                <span className="hidden sm:inline">{erpStore.settings.supervisorStoreNameEn?.trim() || 'Billing App'}</span>
              </div>
              <div className="text-[9.5px] sm:text-[10px] font-semibold text-[#0F766E] dark:text-rose-300 truncate max-w-[140px] sm:max-w-[200px]">
                <span className="sm:hidden">{portalStoreHeader.supervisorName || 'Billing App'}</span>
                <span className="hidden sm:inline">
                  {portalStoreHeader.supervisorName
                    ? `${t('Supervisor')}: ${portalStoreHeader.supervisorName}`
                    : portalStoreHeader.divisionEn || pt('erp_management_system')}
                </span>
              </div>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-1 ml-1 shrink-0">
            <button
              type="button"
              onClick={handleNavBack}
              disabled={!canGoBack || newEntryMode}
              className={
                newEntryMode
                  ? `p-1.5 rounded-lg border ${ERP_BACK_LOCKED_LIGHT_CLASS}`
                  : 'p-1.5 rounded-lg bg-white/90 hover:bg-[#FDF0F5] text-[#5E1D3C] border border-[#E6B8C8]/90 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 disabled:opacity-35 disabled:pointer-events-none'
              }
              title={newEntryMode ? ERP_ENTRY_LOCK_NOTICE : pt('back')}
              aria-label={pt('back')}
            >
              {newEntryMode ? <Lock className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleNavForward}
              disabled={!canGoForward || newEntryMode}
              className={
                newEntryMode
                  ? `p-1.5 rounded-lg border ${ERP_BACK_LOCKED_LIGHT_CLASS}`
                  : 'p-1.5 rounded-lg bg-white/90 hover:bg-[#FDF0F5] text-[#5E1D3C] border border-[#E6B8C8]/90 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 disabled:opacity-35 disabled:pointer-events-none'
              }
              title={newEntryMode ? ERP_ENTRY_LOCK_NOTICE : pt('forward')}
              aria-label={pt('forward')}
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {onReturnToErp && (
            <button
              type="button"
              disabled={newEntryMode}
              onClick={() => {
                if (newEntryMode) {
                  showToast('err', ERP_ENTRY_LOCK_NOTICE);
                  return;
                }
                onReturnToErp();
              }}
              title={newEntryMode ? ERP_ENTRY_LOCK_NOTICE : pt('main_erp')}
              className={`inline-flex shrink-0 ml-1 items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                newEntryMode
                  ? ERP_BACK_LOCKED_LIGHT_CLASS
                  : 'bg-[#FCE7EF] hover:bg-[#F9D8E5] text-[#0F766E] border-[#E2AFC3] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-rose-200 dark:border-slate-700'
              }`}
            >
              {newEntryMode ? <Lock className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />} {pt('main_erp')}
            </button>
          )}
        </div>

        {/* Center Portal Banner — soft Pink-White pill */}
        <div className="hidden lg:flex items-center gap-2 px-4 py-1.5 rounded-xl bg-[#FDF2F6] dark:bg-slate-800/90 text-[#0F766E] dark:text-rose-200 border border-[#E6B8C8] dark:border-rose-800/60 shadow-2xs shrink-0">
          <Store className="w-4 h-4 text-[#8E335C] dark:text-rose-300" />
          <h1 className="text-xs xl:text-sm font-extrabold tracking-wide uppercase whitespace-nowrap">
            {pt('sup_portal_title')}
          </h1>
          {inspectedSupervisor && (
            <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-700 text-[#6B1D42] dark:text-rose-100 border border-[#E2AFC3] dark:border-slate-600 text-[10.5px] font-black tracking-normal normal-case">
              {inspectedSupervisor.name}
            </span>
          )}
        </div>

        {/* Right Controls — strictly single-row, compact on mobile */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            disabled={newEntryMode}
            onClick={() => setActiveModule('dashboard')}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-bold touch-manipulation transition-colors ${
              newEntryMode
                ? ERP_BACK_LOCKED_LIGHT_CLASS
                : activeModule === 'dashboard'
                ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700'
                : 'bg-white/90 text-[#5E1D3C] border-[#E6B8C8] hover:bg-[#FDF0F5] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-700'
            }`}
            title={newEntryMode ? ERP_ENTRY_LOCK_NOTICE : pt('sup_mod_dashboard')}
            aria-label={pt('sup_mod_dashboard')}
          >
            <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">{pt('sup_mod_dashboard')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeModule === 'notifications' && !notifPanelOpen) {
                if (canGoBack) handleNavBack();
                else setActiveModule('dashboard');
                return;
              }
              setNotifPanelOpen((v) => !v);
            }}
            aria-expanded={notifPanelOpen}
            aria-label={pt('notifications')}
            className={`relative w-8 h-8 rounded-lg border flex items-center justify-center touch-manipulation transition-colors ${
              notifPanelOpen
                ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] ring-2 ring-[#99F6E4] dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700'
                : 'bg-white/90 hover:bg-[#FDF0F5] text-[#5E1D3C] border-[#E6B8C8]/90 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700'
            }`}
            title={pt('notifications')}
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-red-500 text-white text-[9.5px] font-black flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          <LanSyncQuickButton currentUser={currentUser} variant="supervisor" />

          <select
            value={activeLang}
            onChange={(e) => handleSelectLanguage(e.target.value as Language)}
            className="h-8 rounded-lg bg-white dark:bg-slate-800 border border-[#E6B8C8] dark:border-slate-700 text-[11px] sm:text-xs font-bold px-1.5 sm:px-2 text-slate-900 dark:text-slate-100 max-w-[106px] sm:max-w-none focus:outline-none"
            aria-label={t('Select Language')}
          >
            <option value="en" className="text-slate-900">English (EN)</option>
            <option value="ar" className="text-slate-900">العربية (AR)</option>
            <option value="ne" className="text-slate-900">नेपाली (NE)</option>
            <option value="hi" className="text-slate-900">हिन्दी (HI)</option>
          </select>

          <button
            type="button"
            onClick={onToggleTheme}
            title={pt('toggle_theme')}
            className="w-8 h-8 rounded-lg bg-white/90 hover:bg-[#FDF0F5] text-[#5E1D3C] border border-[#E6B8C8]/90 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700 flex items-center justify-center touch-manipulation"
          >
            {themeMode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 pl-1 sm:pl-2 border-l border-[#E6B8C8]/80 dark:border-slate-700">
            <div className="hidden md:block text-right leading-tight">
              <div className="text-xs font-bold text-slate-900 dark:text-white">{currentUser.name}</div>
              <div className="text-[10px] text-[#0F766E] dark:text-rose-300 uppercase">
                {currentUser.role} • {branchScope.mode}
              </div>
            </div>
            <button
              type="button"
              data-erp-exit-backup-btn="true"
              onClick={onLogout}
              className="h-8 inline-flex items-center gap-1.5 px-2 sm:px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-sm transition-colors touch-manipulation"
              title={t('Exit & Backup Confirmation')}
              aria-label={t('Exit & Backup')}
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden md:inline">{t('Exit & Backup')}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Zero-lag Mobile Sidebar Backdrop (no backdrop-blur GPU stall) */}
        {mobileOpen && (
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed top-14 inset-x-0 bottom-0 z-40 bg-slate-950/50 touch-none lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* GPU-Composited Zero-Lag Pink-White Sidebar — crisp dark text readability */}
        <aside
          className={`fixed top-14 bottom-0 ${isRtl ? 'right-0' : 'left-0'} z-50 flex w-64 shrink-0 flex-col bg-gradient-to-b from-white via-[#FFF8FA] to-[#FDF1F5] dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 text-slate-800 dark:text-slate-100 border-r border-[#99F6E4]/80 dark:border-slate-800 overflow-y-auto overscroll-contain touch-pan-y shadow-2xl lg:shadow-none transform-gpu will-change-transform transition-transform duration-150 ease-out lg:static lg:h-full lg:translate-x-0 ${
            mobileOpen ? 'translate-x-0 pointer-events-auto' : isRtl ? 'translate-x-full pointer-events-none lg:pointer-events-auto' : '-translate-x-full pointer-events-none lg:pointer-events-auto'
          }`}
        >
          <div className="lg:hidden px-3 py-2.5 border-b border-[#99F6E4]/70 dark:border-slate-800 bg-[#FFF5F9] dark:bg-slate-900/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-black uppercase tracking-wide text-slate-900 dark:text-white truncate">{pt('sup_portal_title')}</div>
              <div className="text-[10px] text-[#0F766E] dark:text-rose-300 truncate">{currentUser.name} • {branchScope.mode}</div>
            </div>
            {onReturnToErp && (
              <button
                type="button"
                disabled={newEntryMode}
                onClick={() => {
                  if (newEntryMode) {
                    showToast('err', ERP_ENTRY_LOCK_NOTICE);
                    return;
                  }
                  setMobileOpen(false);
                  onReturnToErp();
                }}
                title={newEntryMode ? ERP_ENTRY_LOCK_NOTICE : pt('main_erp')}
                className={`shrink-0 px-2 py-1 rounded-lg border text-[10px] font-bold ${
                  newEntryMode ? ERP_BACK_LOCKED_LIGHT_CLASS : 'bg-[#FCE7EF] hover:bg-[#F9D8E5] text-[#0F766E] border-[#E2AFC3] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-rose-200 dark:border-slate-700'
                }`}
              >
                {pt('main_erp')}
              </button>
            )}
          </div>
          <div className="p-2.5 space-y-0.5 flex-1">
            {sidebarItems.map((item) => {
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveModule(item.id);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors touch-manipulation ${
                    active
                      ? 'bg-[#FCE7EF] dark:bg-rose-950/60 text-[#0F766E] dark:text-rose-100 border-[#E2AFC3] dark:border-rose-700/70 font-extrabold shadow-2xs'
                      : 'text-slate-700 dark:text-slate-300 border-transparent hover:bg-[#FDF1F5] dark:hover:bg-slate-800/80 hover:text-[#0F766E] dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-red-500 text-white tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="p-3 border-t border-[#99F6E4]/70 dark:border-slate-800 bg-white/75 dark:bg-slate-950/40 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5">
            <div className="flex justify-between">
              <span>{t('Scope:')}</span>
              <strong className="uppercase text-[#0F766E] dark:text-white">{branchScope.mode}</strong>
            </div>
            <div className="flex justify-between">
              <span>{t('Authorized:')}</span>
              <strong className="text-[#0F766E] dark:text-white tabular-nums">{authorizedBranches.length} {t('Branches')}</strong>
            </div>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onLogout();
              }}
              className="w-full mt-2 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" /> {t('Exit & Backup')}
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 min-h-0 p-3 sm:p-4 overflow-y-auto overscroll-y-contain space-y-4">
          {toast && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-bold flex items-center justify-between border shadow-sm ${
                toast.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200'
              }`}
            >
              <span>{toast.text}</span>
              <button type="button" onClick={() => setToast(null)}><X className="w-4 h-4" /></button>
            </div>
          )}

          {/* Top Branch Scope Bar + Unified Clickable Branch Boxes (Applies across ALL 20 Modules) */}
          <div className="space-y-2.5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 shadow-sm flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Building2 className="w-4 h-4 text-[#8E335C] dark:text-rose-300" /> {t('Branch View:')}
                </span>

                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-bold">
                  {branchScope.canSelectAll && (
                    <button
                      type="button"
                      onClick={() => setBranchFilterMode('ALL')}
                      className={`px-2.5 py-1 rounded-md border transition-colors ${
                        branchFilterMode === 'ALL'
                          ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                          : 'border-transparent text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('All Branches')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBranchFilterMode('SINGLE')}
                    className={`px-2.5 py-1 rounded-md border transition-colors ${
                      branchFilterMode === 'SINGLE'
                        ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                        : 'border-transparent text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('Individual')}
                  </button>
                  {branchScope.canSelectMultiple && authorizedBranches.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setBranchFilterMode('MULTIPLE');
                        setMultiBranchDropdownOpen(true);
                      }}
                      className={`px-2.5 py-1 rounded-md border inline-flex items-center gap-1 transition-colors ${
                        branchFilterMode === 'MULTIPLE'
                          ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                          : 'border-transparent text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('Multiple')} ({selectedMultiBranchIds.length})
                    </button>
                  )}
                </div>

                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs font-bold"
                />

                <button
                  type="button"
                  onClick={() => {
                    erpStore.reconcileClosedDailyCashCollections(branchScope.allowedBranchIds, branchScope.mode === 'all');
                    setTick((v) => v + 1);
                  }}
                  className="p-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white"
                  title={t('Refresh Live Data')}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t('Search branch / voucher...')}
                    className="pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs w-full sm:w-52 focus:outline-none focus:ring-2 focus:ring-[#C06C92]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportMasterExcel}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                </button>
              </div>
            </div>

            {authorizedBranches.length > 0 && (
              <BranchSelectorBoxes
                compact
                items={allBranchBoxData.items}
                showAllBox={branchScope.canSelectAll && authorizedBranches.length > 1}
                allLabel={t('All Branches')}
                allItem={allBranchBoxData.allItem}
                mode={
                  branchFilterMode === 'ALL' && branchScope.canSelectAll
                    ? 'ALL'
                    : branchFilterMode === 'MULTIPLE' && branchScope.canSelectMultiple
                    ? 'MULTIPLE'
                    : 'SINGLE'
                }
                selectedBranchId={selectedSingleBranchId || closingVoucherBranchId}
                selectedBranchIds={selectedMultiBranchIds}
                onSelectAll={() => {
                  setBranchFilterMode('ALL');
                  setVoucherViewTab('ALL');
                }}
                onSelectSingle={(id) => {
                  setBranchFilterMode('SINGLE');
                  setSelectedSingleBranchId(id);
                  setClosingVoucherBranchId(id);
                  setVoucherViewTab('ALL');
                }}
                onToggleMultiple={(id) => {
                  setBranchFilterMode('MULTIPLE');
                  setSelectedMultiBranchIds((prev) =>
                    prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
                  );
                }}
              />
            )}
          </div>

          {/* ============================================================== */}
          {/* MODULE 1: SUPERVISOR DASHBOARD */}
          {/* ============================================================== */}
          {activeModule === 'dashboard' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
              {/* Left 9 Columns */}
              <div className="xl:col-span-9 space-y-3 min-w-0">
                {/* 6 Colorful Pastel KPI Cards (Balanced & Vibrant — matching Driver Portal) */}
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
                  <div className="rounded-2xl p-3 bg-gradient-to-br from-sky-50 to-blue-100/80 dark:from-sky-950/40 dark:to-blue-950/30 border border-blue-200 dark:border-blue-800/60">
                    <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">{t('Total Sales')}</div>
                    <div className="mt-1.5 text-base font-black text-blue-950 dark:text-white tabular-nums">
                      QAR {kpis.totalSalesToday.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-blue-600">{kpis.todaySalesCount} {t('Bills')} ({selectedDate})</div>
                  </div>

                  <div className="rounded-2xl p-3 bg-gradient-to-br from-emerald-50 to-green-100/80 dark:from-emerald-950/40 dark:to-green-950/30 border border-emerald-200 dark:border-emerald-800/60">
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{t('Cash Closing')}</div>
                    <div className="mt-1.5 text-base font-black text-emerald-950 dark:text-white tabular-nums">
                      QAR {kpis.cashClosingToday.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-700">{kpis.cashClosingCount} {t('Closings')}</div>
                  </div>

                  <div className="rounded-2xl p-3 bg-gradient-to-br from-violet-50 to-purple-100/80 dark:from-violet-950/40 dark:to-purple-950/30 border border-purple-200 dark:border-purple-800/60">
                    <div className="text-[11px] font-bold text-purple-700 dark:text-purple-300">{t('Driver Collected')}</div>
                    <div className="mt-1.5 text-base font-black text-purple-950 dark:text-white tabular-nums">
                      QAR {kpis.driverCollectedToday.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-purple-700">{t("Today's Pickups")}</div>
                  </div>

                  <div className="rounded-2xl p-3 bg-gradient-to-br from-amber-50 to-orange-100/80 dark:from-amber-950/40 dark:to-orange-950/30 border border-amber-200 dark:border-amber-800/60">
                    <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">{t('Supervisor Recv.')}</div>
                    <div className="mt-1.5 text-base font-black text-amber-950 dark:text-white tabular-nums">
                      QAR {kpis.supervisorReceivedToday.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-amber-700">{t('Confirmed Cash')}</div>
                  </div>

                  <div className="rounded-2xl p-3 bg-gradient-to-br from-cyan-50 to-sky-100/80 dark:from-cyan-950/40 dark:to-sky-950/30 border border-cyan-200 dark:border-cyan-800/60">
                    <div className="text-[11px] font-bold text-cyan-800 dark:text-cyan-300">{t('Store Payment (7d)')}</div>
                    <div className="mt-1.5 text-base font-black text-cyan-950 dark:text-white tabular-nums">
                      QAR {kpis.weeklyStorePayment.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-cyan-700">{t('Actual Store Paid')}</div>
                  </div>

                  <div className="rounded-2xl p-3 bg-gradient-to-br from-[#FFF9FB] to-[#FCEFF4] dark:from-rose-950/40 dark:to-rose-950/30 border border-[#E6B8C8] dark:border-rose-800/60">
                    <div className="text-[11px] font-bold text-[#0F766E] dark:text-rose-300">{t('Store Balance')}</div>
                    <div className="mt-1.5 text-base font-black text-[#5E1D3C] dark:text-rose-200 tabular-nums">
                      QAR {kpis.totalStorePayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] font-semibold text-[#8E335C] dark:text-rose-300/80">{t('Net Payable')}</div>
                  </div>
                </div>

                {/* Simple 3-Step Cash to Voucher Quick Guide */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <ClipboardCheck className="w-4 h-4 text-[#8E335C] dark:text-rose-300" />
                      {t('Easy 3-Step Cash & Voucher Flow')}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">{t('Tap any step to open')}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveModule('supervisor_receiving')}
                      className={`text-left rounded-xl border p-2.5 transition-colors flex items-center justify-between gap-2 ${
                        pendingHandovers.length > 0
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 hover:bg-amber-100/80'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase text-amber-700 dark:text-amber-300">
                          {t('Step 1')} • {t('Receive Cash')}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {pendingHandovers.length > 0
                            ? `${pendingHandovers.length} ${t('Pending Confirm')}`
                            : t('All Handovers Confirmed')}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-amber-600 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModule('branch_voucher_closing')}
                      className={`text-left rounded-xl border p-2.5 transition-colors flex items-center justify-between gap-2 ${
                        totalOpenCashEntriesCount > 0
                          ? 'bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-700 hover:bg-purple-100/80'
                          : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase text-purple-700 dark:text-purple-300">
                          {t('Step 2')} • {t('Close & Create Voucher')}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white truncate tabular-nums">
                          {totalOpenCashEntriesCount > 0
                            ? `${totalOpenCashEntriesCount} ${t('Ready')} • QAR ${totalOpenCashAmount.toFixed(2)}`
                            : t('No Open Cash Waiting')}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-purple-600 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveModule('daily_vouchers')}
                      className="text-left rounded-xl border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100/70 p-2.5 transition-colors flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300">
                          {t('Step 3')} • {t('Print / View Vouchers')}
                        </div>
                        <div className="font-bold text-slate-900 dark:text-white truncate tabular-nums">
                          {scopedVouchers.length} {t('Saved Vouchers')}
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-emerald-600 shrink-0" />
                    </button>
                  </div>
                </div>

                {(pendingClosingApprovals.length > 0 || pendingHandovers.length > 0) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {pendingClosingApprovals.length > 0 && (
                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-300 dark:border-amber-800/70 p-3 shadow-sm space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-amber-600" />
                            {t('Pending Daily Cash Closing Approvals')} ({pendingClosingApprovals.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveModule('approvals')}
                            className="text-[10.5px] font-bold text-[#0F766E] dark:text-rose-300 hover:underline"
                          >
                            {t('View All')}
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {pendingClosingApprovals.slice(0, 4).map((r) => {
                            const linkedCol = erpStore.branchCashCollections.find(
                              (c) => c.status !== 'cancelled' && (c.id === r.driverCollectionId || c.closingRecordId === r.id)
                            );
                            const colStatus = linkedCol?.status || r.driverCollectionStatus;
                            const stageText =
                              colStatus === 'handover_pending'
                                ? t('Handover Pending')
                                : colStatus === 'driver_received'
                                ? t('Collected')
                                : colStatus === 'partial_collected'
                                ? t('Partial Collected')
                                : t('Pending Collection');
                            return (
                              <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50/40 dark:bg-amber-950/20">
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 dark:text-white truncate">
                                    {r.branchName || erpStore.getBranchName(r.branchId)} • {r.date}
                                  </div>
                                  <div className="text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
                                    QAR {Number(r.actualCountedCash ?? 0).toFixed(2)} • <span className="font-bold">{stageText}</span> • {r.closedBy}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openClosingSlipForRecord(r)}
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10.5px] font-bold"
                                  >
                                    {t('Slip')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      try {
                                        erpStore.approveDailyCash(r.id, currentUser.name, currentUser.role);
                                        showToast('ok', `Closing ${r.date} approved!`);
                                      } catch (err) {
                                        showToast('err', err instanceof Error ? err.message : 'Approve failed');
                                      }
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-extrabold"
                                  >
                                    {t('Approve')}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {pendingHandovers.length > 0 && (
                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-sky-300 dark:border-sky-800/70 p-3 shadow-sm space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                            <Truck className="w-4 h-4 text-sky-600" />
                            {t('Pending Driver Cash Handovers')} ({pendingHandovers.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveModule('supervisor_receiving')}
                            className="text-[10.5px] font-bold text-sky-700 dark:text-sky-300 hover:underline"
                          >
                            {t('Receive Cash')}
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {pendingHandovers.slice(0, 4).map((c) => (
                            <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-sky-50/40 dark:bg-sky-950/20">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                  {c.branchName} • {c.closingRefNumber}
                                </div>
                                <div className="text-[10.5px] text-slate-600 dark:text-slate-300 tabular-nums">
                                  {t('Driver:')} {c.driverName || t('Driver')} • QAR {Math.max(0, roundMoney(c.driverReceivedAmount - c.supervisorReceivedAmount)).toFixed(2)}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openClosingSlipForCollection(c)}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10.5px] font-bold"
                                >
                                  {t('Slip')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReceivingColId(c.id);
                                    setActiveModule('supervisor_receiving');
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-extrabold"
                                >
                                  {t('Verify & Confirm')}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Full-Width Compact Tabbed Branch Cash Status Table (fits cleanly in one desktop display without clipping) */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                  <div className="flex flex-wrap gap-1 px-2.5 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                    {(
                      [
                        { id: 'branch_status', label: t('Branch Cash Status') },
                        { id: 'driver_collection', label: t('Driver Collection') },
                        { id: 'handover', label: `${t('Handover')} (${pendingHandovers.length})` },
                        { id: 'store_settlement', label: t('Store Settlement') },
                      ] as Array<{ id: DashTableTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDashTab(tab.id)}
                        className={`px-2.5 py-1 rounded-lg border text-[11.5px] font-bold transition-colors ${
                          dashTab === tab.id
                            ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                            : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    {dashTab === 'store_settlement' ? (
                      <table className="w-full min-w-[480px] md:min-w-0 text-[11px]">
                        <thead className="bg-slate-50 dark:bg-slate-800">
                          <tr>
                            <th className="px-2.5 py-1.5 text-left whitespace-nowrap">{t('Store Name')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Opening')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Purchases')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Actual Paid')}</th>
                            <th className="px-2.5 py-1.5 text-right whitespace-nowrap">{t('Remaining Payable')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {storeLedgers.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                                {t('No Store Account created yet.')}
                              </td>
                            </tr>
                          ) : (
                            storeLedgers.map((sl) => (
                              <tr key={sl.storeAccountId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-2.5 py-2 font-bold whitespace-nowrap">{sl.storeName}</td>
                                <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">QAR {sl.openingBalance.toFixed(2)}</td>
                                <td className="px-2 py-2 text-right tabular-nums text-purple-700 dark:text-purple-400 font-semibold whitespace-nowrap">QAR {sl.totalPurchaseBills.toFixed(2)}</td>
                                <td className="px-2 py-2 text-right font-bold text-emerald-600 tabular-nums whitespace-nowrap">QAR {sl.totalActualStorePayments.toFixed(2)}</td>
                                <td className="px-2.5 py-2 text-right font-black text-rose-600 tabular-nums whitespace-nowrap">QAR {sl.remainingPayable.toFixed(2)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full min-w-[560px] md:min-w-0 text-[11px]">
                        <thead className="bg-slate-50 dark:bg-slate-800">
                          <tr>
                            <th className="px-2 py-1.5 text-left whitespace-nowrap">{t('Branch & Ref')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Cash Closing')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Driver Recv')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Handover Sup.')}</th>
                            <th className="px-1.5 py-1.5 text-center whitespace-nowrap">{t('Status')}</th>
                            <th className="px-2 py-1.5 text-right whitespace-nowrap">{t('Action')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {(() => {
                            const list =
                              dashTab === 'handover'
                                ? pendingHandovers
                                : scopedCollections.filter((c) => c.status !== 'cancelled').slice(0, 12);
                            if (list.length === 0) {
                              return (
                                <tr>
                                  <td colSpan={6} className="px-4 py-7 text-center text-slate-400">
                                    {t('No branch cash record available.')}
                                  </td>
                                </tr>
                              );
                            }
                            const statusPillClass = (status: string) => {
                              if (status === 'completed' || status === 'supervisor_received') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
                              if (status === 'handover_pending') return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                              if (status === 'driver_received') return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
                              if (status === 'partial_collected') return 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300';
                              if (status === 'pending_collection') return 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
                              return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
                            };
                            const statusLabel = (status: string) => {
                              if (status === 'completed' || status === 'supervisor_received') return t('Approved');
                              if (status === 'driver_received') return t('Collected');
                              if (status === 'partial_collected') return t('Partial Collected');
                              if (status === 'handover_pending') return t('Handover Pending');
                              if (status === 'pending_collection') return t('Pending Collection');
                              return t(status);
                            };
                            return list.map((c) => {
                              const bd = resolveClosingPaymentBreakdown(c, erpStore.dailyCashRecords);
                              return (
                                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="px-2 py-1.5 max-w-[165px]">
                                    <div className="font-bold text-slate-900 dark:text-white truncate leading-tight" title={c.branchName}>
                                      {c.branchName}
                                    </div>
                                    <div className="text-[9.5px] text-slate-400 font-mono truncate">
                                      {c.closingRefNumber} • {c.closingDate}
                                    </div>
                                  </td>
                                  <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap leading-tight">
                                    <div className="font-bold text-slate-900 dark:text-white">QAR {c.closingAmount.toFixed(2)}</div>
                                    <div className="text-[9.5px] font-semibold text-cyan-700 dark:text-cyan-400">
                                      ATM {bd.atmNet.toFixed(0)} • DP {bd.dpTotal.toFixed(0)}
                                    </div>
                                    {bd.totalSales > 0 && (
                                      <div className="text-[9.5px] text-blue-600 dark:text-blue-400 font-semibold">
                                        {t('Sales')}: {bd.totalSales.toFixed(0)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-bold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">
                                    QAR {c.driverReceivedAmount.toFixed(2)}
                                  </td>
                                  <td className="px-2 py-1.5 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                    QAR {c.supervisorReceivedAmount.toFixed(2)}
                                  </td>
                                  <td className="px-1.5 py-1.5 text-center whitespace-nowrap">
                                    <span className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase ${statusPillClass(c.status)}`}>
                                      {statusLabel(c.status)}
                                    </span>
                                  </td>
                                  <td className="px-2 py-1.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openClosingSlipForCollection(c)}
                                        className="px-1.5 py-1 rounded-md bg-slate-700 hover:bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-0.5"
                                        title={t('View Closing Slip')}
                                      >
                                        <FileText className="w-3 h-3" /> {t('Slip')}
                                      </button>
                                      {c.status === 'handover_pending' || c.status === 'driver_received' ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setReceivingColId(c.id);
                                            setActiveModule('supervisor_receiving');
                                          }}
                                          className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                                        >
                                          {t('Confirm')}
                                        </button>
                                      ) : c.voucherId ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const v = erpStore.dailyCashVouchers.find((x) => x.id === c.voucherId);
                                            if (v) {
                                              setPreviewTemplate('official_bilingual');
                                              setPreviewVoucher(v);
                                            }
                                          }}
                                          className="px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold inline-flex items-center gap-0.5"
                                        >
                                          <Eye className="w-3 h-3" /> {t('Voucher')}
                                        </button>
                                      ) : c.supervisorReceivedAmount > 0.009 ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setClosingVoucherBranchId(c.branchId);
                                            setActiveModule('branch_voucher_closing');
                                          }}
                                          className="px-2 py-1 rounded-md bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-bold inline-flex items-center gap-0.5"
                                          title={t('Create a Voucher')}
                                        >
                                          <ClipboardCheck className="w-3 h-3" /> {t('Voucher')}
                                        </button>
                                      ) : (
                                        <span className="text-[9.5px] text-slate-400">{t('Waiting Driver')}</span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Bottom Analytics + Recent Activities */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Pending Breakdown */}
                  <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3 text-xs">
                    <h3 className="text-sm font-extrabold">{t('Branch Wise Pending Overview')}</h3>
                    <div className="space-y-2">
                      <div className="flex justify-between p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30">
                        <span className="font-bold text-rose-700 dark:text-rose-300">{t('Driver Pending Collection')}</span>
                        <span className="font-black tabular-nums">QAR {kpis.driverPendingAmt.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30">
                        <span className="font-bold text-amber-800 dark:text-amber-300">{t('Handover Pending Confirm')}</span>
                        <span className="font-black tabular-nums">QAR {kpis.handoverPendingAmt.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30">
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">{t('Supervisor Confirmed')}</span>
                        <span className="font-black tabular-nums">QAR {kpis.receivedAmt.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Last 7 Days Bar Chart */}
                  <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
                    <h3 className="text-sm font-extrabold mb-3">{t('Last 7 Days Cash Collection (QAR)')}</h3>
                    <div className="grid grid-cols-7 gap-2 items-end h-36 pt-3">
                      {last7DaysData.map((d) => {
                        const pct = Math.max(8, Math.round((d.amount / max7Day) * 100));
                        return (
                          <div key={d.ymd} className="flex flex-col items-center gap-1 h-full justify-end">
                            <span className="text-[10px] font-bold tabular-nums text-slate-600 dark:text-slate-300">
                              {d.amount >= 1000 ? `${(d.amount / 1000).toFixed(1)}K` : d.amount.toFixed(0)}
                            </span>
                            <div className="w-full max-w-[34px] h-24 bg-slate-100 dark:bg-slate-800 rounded-t-lg flex items-end overflow-hidden">
                              <div className="w-full bg-gradient-to-t from-[#8E335C] to-[#C86D96] rounded-t-lg transition-all" style={{ height: `${pct}%` }} />
                            </div>
                            <span className="text-[10px] font-semibold text-slate-500">{d.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Recent Activities Timeline */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5">
                  <h3 className="text-sm font-extrabold flex items-center gap-2">
                    <History className="w-4 h-4 text-[#8E335C] dark:text-rose-300" /> {t('Recent Real-Time Activities')}
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {scopedActivities.length === 0 ? (
                      <p className="text-slate-400 py-3">{t('No live activity recorded yet.')}</p>
                    ) : (
                      scopedActivities.slice(0, 6).map((act) => (
                        <div key={act.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b last:border-0 border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                              {new Date(act.timestamp).toLocaleString()}
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">{act.title}</span>
                          </div>
                          <span className="text-[11px] text-slate-500">{act.actorName}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Right 3 Columns: CASH RECEIPT VOUCHER Card + Today's Cash Flow + Quick Actions below it */}
              <div className="xl:col-span-3 space-y-3 min-w-0">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E6B8C8] dark:border-rose-900/50 shadow-sm overflow-hidden">
                  <div className="bg-gradient-to-r from-[#FDF1F5] to-[#F8E2EB] dark:from-slate-800 dark:to-slate-900 text-[#0F766E] dark:text-rose-200 border-b border-[#E6B8C8] dark:border-slate-700 px-3.5 py-2.5 text-center">
                    <div className="text-xs font-extrabold tracking-wider">{t('CASH RECEIPT VOUCHER')}</div>
                    <div className="text-[10px] text-[#8E335C] dark:text-rose-300/90">{t('(Driver Collection & Supervisor Receipt)')}</div>
                  </div>
                  {!latestActiveVoucher ? (
                    <div className="p-4 text-center text-xs text-slate-400 space-y-2.5">
                      <Receipt className="w-7 h-7 mx-auto opacity-40" />
                      <p>{t('Cash Receipt Voucher will appear here after Branch Voucher Closing.')}</p>
                      <button
                        type="button"
                        onClick={() => setActiveModule('branch_voucher_closing')}
                        className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> {t('Close & Create Voucher')}
                        {totalOpenCashEntriesCount > 0 ? ` (${totalOpenCashEntriesCount})` : ''}
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 space-y-2.5 text-xs">
                      <div className="text-center border-b border-slate-100 dark:border-slate-800 pb-1.5">
                        {portalStoreHeader.logoUrl && (
                          <img
                            src={portalStoreHeader.logoUrl}
                            alt={portalStoreHeader.shopEn}
                            className="h-8 max-w-[96px] object-contain mx-auto mb-1"
                          />
                        )}
                        <div className="font-black text-xs text-[#0F766E] dark:text-rose-200">
                          {portalStoreHeader.shopEn}
                        </div>
                        {portalStoreHeader.shopAr && (
                          <div className="text-[11px] font-bold text-[#8E335C] dark:text-rose-300" dir="rtl">
                            {portalStoreHeader.shopAr}
                          </div>
                        )}
                      </div>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Serial No:')}</span><strong className="font-black text-red-600 tabular-nums">No. {resolveVoucherSerialNumber(latestActiveVoucher)}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Voucher No:')}</span><strong className="font-mono">{latestActiveVoucher.voucherNumber}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Date:')}</span><strong>{latestActiveVoucher.voucherDate}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Branch:')}</span><strong className="truncate">{latestActiveVoucher.branchName}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Salesman:')}</span><strong className="truncate">{latestActiveVoucher.salesmanName}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Driver:')}</span><strong className="truncate">{latestActiveVoucher.driverName}</strong></div>
                        <div className="flex justify-between gap-2"><span className="text-slate-500">{t('Supervisor:')}</span><strong className="truncate">{latestActiveVoucher.supervisorName}</strong></div>
                      </div>
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800 p-2 space-y-1 text-[11px]">
                        <div className="flex justify-between"><span>{t('Closing Amt')}</span><strong className="tabular-nums">QAR {latestActiveVoucher.cashClosingAmount.toFixed(2)}</strong></div>
                        <div className="flex justify-between"><span>{t('Driver Recv')}</span><strong className="tabular-nums text-blue-600 dark:text-blue-400">QAR {latestActiveVoucher.driverReceivedAmount.toFixed(2)}</strong></div>
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400"><span>{t('Sup. Recv')}</span><strong className="tabular-nums">QAR {latestActiveVoucher.supervisorReceivedAmount.toFixed(2)}</strong></div>
                        <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-1"><span>{t('Remaining')}</span><strong className="tabular-nums text-rose-600 dark:text-rose-400">QAR {latestActiveVoucher.remainingAmount.toFixed(2)}</strong></div>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {totalOpenCashEntriesCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveModule('branch_voucher_closing')}
                            className="w-full py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-[11px] flex items-center justify-center gap-1.5 shadow-sm"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" /> {t('Create New Voucher')} ({totalOpenCashEntriesCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewTemplate('official_bilingual');
                            setPreviewVoucher(latestActiveVoucher);
                          }}
                          className="w-full py-1.5 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold text-[11px] flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          <Printer className="w-3.5 h-3.5" /> {t('Official Bilingual Voucher')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewTemplate('detailed_accounting');
                            setPreviewVoucher(latestActiveVoucher);
                          }}
                          className="w-full py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-[11px] flex items-center justify-center gap-1.5"
                        >
                          <Receipt className="w-3.5 h-3.5" /> {t('Accounting Voucher / Barcode')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Today's Cash Flow — compact card placed directly under Cash Receipt Voucher */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 shadow-sm space-y-2 text-[11px]">
                  <h3 className="text-xs font-extrabold text-[#0F766E] dark:text-rose-200">{t("Today's Cash Flow")}</h3>
                  {[
                    { label: t('1. Branch Cash Closing'), value: kpis.cashClosingToday, done: kpis.cashClosingToday > 0 },
                    { label: t('2. Driver Collected'), value: kpis.driverCollectedToday, done: kpis.driverCollectedToday > 0 },
                    { label: t('3. Supervisor Confirmed'), value: kpis.supervisorReceivedToday, done: kpis.supervisorReceivedToday > 0 },
                    { label: t('4. Actual Store Payment (7d)'), value: kpis.weeklyStorePayment, done: kpis.weeklyStorePayment > 0 },
                  ].map((step) => (
                    <div key={step.label} className="flex items-center justify-between gap-2 py-1 border-b last:border-0 border-slate-100 dark:border-slate-800">
                      <span className="flex items-center gap-1.5 font-semibold min-w-0 truncate">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${step.done ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        <span className="truncate">{step.label}</span>
                      </span>
                      <span className="font-black tabular-nums whitespace-nowrap">QAR {step.value.toFixed(2)}</span>
                    </div>
                  ))}
                </div>

                {/* Quick Actions — compact card placed directly below Today's Cash Flow */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 shadow-sm space-y-1.5">
                  <h3 className="text-xs font-extrabold text-[#0F766E] dark:text-rose-200">{t('Quick Actions')}</h3>
                  <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setActiveModule('branch_voucher_closing')}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <ClipboardCheck className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                        <span className="truncate">
                          {t('Branch Cash & Voucher Close')}
                          {totalOpenCashEntriesCount > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 rounded bg-purple-600 text-white text-[9.5px] font-black tabular-nums">
                              {totalOpenCashEntriesCount} • QAR {totalOpenCashAmount.toFixed(0)}
                            </span>
                          )}
                        </span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNewEntryMode(true);
                        setActiveModule('store_payment');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-900 dark:text-emerald-200 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 truncate"><PlusCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> {t('F5 New Store Payment')}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (latestActiveVoucher) {
                          setPreviewTemplate('official_bilingual');
                          setPreviewVoucher(latestActiveVoucher);
                        } else {
                          setActiveModule('daily_vouchers');
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 truncate"><Printer className="w-3.5 h-3.5 text-blue-600 shrink-0" /> {t('Cash Voucher (F8 Print)')}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNewEntryMode(true);
                        setActiveModule('purchase_bills');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 truncate"><ShoppingBag className="w-3.5 h-3.5 text-purple-600 shrink-0" /> {t('Purchase Bill Entry')}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModule('stock_checking')}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 truncate"><Boxes className="w-3.5 h-3.5 text-amber-600 shrink-0" /> {t('Branch Stock Checking')}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModule('weekly_settlement')}
                      className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 font-bold flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1.5 truncate"><CalendarRange className="w-3.5 h-3.5 text-rose-600 shrink-0" /> {t('Weekly Settlement')}</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 2: ALL BRANCHES / INDIVIDUAL BRANCH */}
          {/* ============================================================== */}
          {activeModule === 'branches' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold">{t('Authorized Branches Overview')} ({authorizedBranches.length})</h2>
                  <p className="text-xs text-slate-500">
                    {t('Branch Access Mode:')} <strong className="uppercase text-[#0F766E] dark:text-rose-300">{branchScope.mode}</strong>
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {authorizedBranches.map((br) => {
                  const brSales = erpStore.sales.filter((s) => s.branchId === br.id && s.status !== 'cancelled' && (s.saleDate || '').slice(0, 10) === selectedDate);
                  const brCols = erpStore.branchCashCollections.filter((c) => c.branchId === br.id && c.status !== 'cancelled');
                  const brSalesAmt = roundMoney(brSales.reduce((s, x) => s + Number(x.grandTotal || 0), 0));
                  const brPending = roundMoney(brCols.reduce((s, c) => s + c.remainingPendingAmount, 0));
                  const brConfirmed = roundMoney(brCols.reduce((s, c) => s + c.supervisorReceivedAmount, 0));
                  return (
                    <div key={br.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-extrabold text-sm">{br.shopName || br.name}</div>
                          <div className="text-[11px] text-slate-500">{br.branchCode} • {br.phone}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setBranchFilterMode('SINGLE');
                            setSelectedSingleBranchId(br.id);
                            setActiveModule('dashboard');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white text-[11px] font-bold"
                        >
                          {t('Inspect')}
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <div><div className="text-[10px] text-slate-500">{t('Total Sales')} ({selectedDate})</div><div className="font-black tabular-nums">QAR {brSalesAmt.toFixed(0)}</div></div>
                        <div><div className="text-[10px] text-slate-500">{t('Pending Cash')}</div><div className="font-black text-rose-600 tabular-nums">QAR {brPending.toFixed(0)}</div></div>
                        <div><div className="text-[10px] text-slate-500">{t('Confirmed')}</div><div className="font-black text-emerald-600 tabular-nums">QAR {brConfirmed.toFixed(0)}</div></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 3: SALES MONITORING */}
          {/* ============================================================== */}
          {activeModule === 'sales_monitoring' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-extrabold">{t('Live Sales Monitoring')} ({scopedSales.length})</h2>
                <span className="text-xs font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  QAR {roundMoney(scopedSales.reduce((s, x) => s + Number(x.grandTotal || 0), 0)).toFixed(2)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left">{t('Invoice #')}</th>
                      <th className="px-3 py-2 text-left">{t('Date')}</th>
                      <th className="px-3 py-2 text-left">{t('Branch')}</th>
                      <th className="px-3 py-2 text-left">{t('Customer')}</th>
                      <th className="px-3 py-2 text-left">{t('Method')}</th>
                      <th className="px-3 py-2 text-right">{t('Grand Total')}</th>
                      <th className="px-3 py-2 text-left">{t('Salesman')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scopedSales.slice(0, 50).map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-mono font-bold">{s.invoiceNumber}</td>
                        <td className="px-3 py-2 tabular-nums">{(s.saleDate || '').slice(0, 10)}</td>
                        <td className="px-3 py-2 font-semibold">{s.branchName || erpStore.getBranchName(s.branchId || '')}</td>
                        <td className="px-3 py-2">{s.customerName || t('Walk-in')}</td>
                        <td className="px-3 py-2 uppercase font-bold">{s.paymentMethod}</td>
                        <td className="px-3 py-2 text-right font-extrabold tabular-nums">QAR {Number(s.grandTotal || 0).toFixed(2)}</td>
                        <td className="px-3 py-2">{s.employeeName || s.createdBy || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 4: DAILY CASH CLOSING */}
          {/* ============================================================== */}
          {activeModule === 'daily_cash_closing' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-extrabold text-sm">
                {t('Daily Cash Closings')} ({scopedClosings.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Date / Ref')}</th>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Branch')}</th>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Closed By')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Cash')} ({t('Counted')})</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('ATM / Card')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('DP / Bank & Dues')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Total Sales')}</th>
                      <th className="px-3 py-2 text-center whitespace-nowrap">{t('Approval')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {scopedClosings.slice(0, 40).map((r) => {
                      const atmNet = roundMoney(Number(r.cardSalesNet ?? r.cardSalesTotal ?? 0));
                      const dpTotal = roundMoney(Number(r.bankSalesTotal ?? 0) + Number(r.customerPayments ?? 0));
                      const creditTotal = roundMoney(Number(r.creditSalesTotal ?? 0));
                      const totalSales = roundMoney(
                        Number(r.grossSalesTotal ?? 0) ||
                          (Number(r.actualCountedCash ?? r.expectedClosingCash ?? 0) + atmNet + dpTotal + creditTotal),
                      );
                      const linkedCol = erpStore.branchCashCollections.find(
                        (c) => c.status !== 'cancelled' && (c.id === r.driverCollectionId || c.closingRecordId === r.id),
                      );
                      const colStatus = linkedCol?.status || r.driverCollectionStatus;
                      const isApproved =
                        r.ownerApprovalStatus === 'approved' ||
                        colStatus === 'supervisor_received' ||
                        colStatus === 'completed';
                      const isRejected = r.ownerApprovalStatus === 'rejected';
                      const stageLabel = isRejected
                        ? t('Rejected')
                        : isApproved
                        ? t('Approved')
                        : colStatus === 'handover_pending'
                        ? t('Handover Pending')
                        : colStatus === 'driver_received'
                        ? t('Collected')
                        : colStatus === 'partial_collected'
                        ? t('Partial Collected')
                        : r.status === 'pending'
                        ? t('Open')
                        : t('Pending Collection');
                      const stageBadgeCls = isRejected
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : isApproved
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : colStatus === 'driver_received'
                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                        : colStatus === 'partial_collected'
                        ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                      return (
                        <tr key={r.id}>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="font-bold tabular-nums">{r.date}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{r.closingRefNumber || r.id.slice(0, 8)}</div>
                          </td>
                          <td className="px-3 py-2 font-bold whitespace-nowrap">{r.branchName || erpStore.getBranchName(r.branchId)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.closedBy || r.openedBy}</td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            <div className="font-bold text-emerald-700 dark:text-emerald-400">
                              QAR {Number(r.actualCountedCash ?? 0).toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {t('Expected')}: {Number(r.expectedClosingCash || 0).toFixed(2)} • {t('Diff')}:{' '}
                              <span className={Number(r.cashDifference ?? 0) !== 0 ? 'text-rose-600 font-bold' : ''}>
                                {Number(r.cashDifference ?? 0).toFixed(2)}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            <div className="font-bold text-cyan-700 dark:text-cyan-400">QAR {atmNet.toFixed(2)}</div>
                            {Number(r.cardFeeTotal ?? 0) > 0 && (
                              <div className="text-[10px] text-slate-400">
                                {t('ATM Deduction')}: -{Number(r.cardFeeTotal).toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            <div className="font-bold text-indigo-600 dark:text-indigo-400">QAR {dpTotal.toFixed(2)}</div>
                            {creditTotal > 0 && (
                              <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                {t('Credit / Udhar')}: {creditTotal.toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-extrabold tabular-nums whitespace-nowrap">QAR {totalSales.toFixed(2)}</td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded uppercase font-bold text-[10px] ${stageBadgeCls}`}>
                              {stageLabel}
                            </span>
                            {isApproved && (r.approvedBy || linkedCol?.supervisorName) && (
                              <div className="text-[9.5px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                                {r.approvedBy || linkedCol?.supervisorName}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openClosingSlipForRecord(r)}
                                className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" /> {t('Closing Slip')}
                              </button>
                              {r.status !== 'pending' &&
                                !isApproved &&
                                !isRejected && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    try {
                                      erpStore.approveDailyCash(r.id, currentUser.name, currentUser.role);
                                      showToast('ok', `Closing ${r.date} approved!`);
                                    } catch (err) {
                                      showToast('err', err instanceof Error ? err.message : 'Approve failed');
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[11px] font-bold"
                                >
                                  {t('Approve')}
                                </button>
                              )}
                              {r.status !== 'pending' && !r.driverCollectionId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    erpStore.ensureBranchCashCollectionForClosing(r.id);
                                    showToast('ok', 'Synced to Driver Collection Queue!');
                                  }}
                                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold"
                                >
                                  {t('Send to Driver')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 5 & 6: DRIVER CASH COLLECTION & CASH HANDOVER */}
          {/* ============================================================== */}
          {(activeModule === 'driver_collection' || activeModule === 'cash_handover') && (() => {
            const visibleRows =
              activeModule === 'cash_handover'
                ? handoverFilterTab === 'pending'
                  ? pendingHandovers
                  : handoverFilterTab === 'received'
                  ? receivedHandovers
                  : allHandoverRecords
                : scopedCollections;
            return (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-sm">
                  {activeModule === 'cash_handover' ? t('Cash Handover Queue & History') : t('All Driver Cash Collections')}
                </span>
                {activeModule === 'cash_handover' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {(
                      [
                        { id: 'all', label: `${t('All Handovers')} (${allHandoverRecords.length})` },
                        { id: 'pending', label: `${t('Pending Confirm')} (${pendingHandovers.length})` },
                        { id: 'received', label: `${t('Received / Completed')} (${receivedHandovers.length})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setHandoverFilterTab(tab.id)}
                        className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                          handoverFilterTab === tab.id
                            ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-2xs'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#E2AFC3]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Ref / Date')}</th>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Branch')}</th>
                      <th className="px-3 py-2 text-left whitespace-nowrap">{t('Salesman / Driver')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Closing')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Driver Recv')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Sup. Recv')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Remaining')}</th>
                      <th className="px-3 py-2 text-center whitespace-nowrap">{t('Status')}</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">{t('Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                          {activeModule === 'cash_handover' && handoverFilterTab === 'pending'
                            ? t('No pending driver cash handovers awaiting confirmation.')
                            : t('No cash handover records found for the selected branches.')}
                        </td>
                      </tr>
                    ) : (
                      visibleRows.map((c) => {
                      const bd = resolveClosingPaymentBreakdown(c, erpStore.dailyCashRecords);
                      const statusCls =
                        c.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : c.status === 'supervisor_received'
                          ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                          : c.status === 'handover_pending'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : c.status === 'driver_received'
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
                      const canReceiveNow =
                        c.status !== 'completed' &&
                        c.status !== 'cancelled' &&
                        (c.status === 'handover_pending' ||
                          c.status === 'driver_received' ||
                          c.driverReceivedAmount - c.supervisorReceivedAmount > 0.009);
                      return (
                        <tr key={c.id}>
                          <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                            <div>{c.closingRefNumber}</div>
                            <div className="text-[10px] text-slate-400">{c.closingDate}</div>
                          </td>
                          <td className="px-3 py-2 font-bold whitespace-nowrap">{c.branchName}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <div>{t('Salesman:')} {c.salesmanName}</div>
                            <div className="text-[10px] text-slate-500">{t('Driver:')} {c.driverName || '—'}</div>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                            <div className="font-bold">QAR {c.closingAmount.toFixed(2)}</div>
                            <div className="text-[10px] font-semibold text-cyan-700 dark:text-cyan-400">
                              {t('ATM / Card')}: {bd.atmNet.toFixed(2)} • {t('DP / Bank')}: {bd.dpTotal.toFixed(2)}
                            </div>
                            {bd.totalSales > 0 && (
                              <div className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold">
                                {t('Total Sales')}: {bd.totalSales.toFixed(2)}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-blue-600 dark:text-blue-400 tabular-nums whitespace-nowrap">QAR {c.driverReceivedAmount.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">QAR {c.supervisorReceivedAmount.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-bold text-rose-600 tabular-nums whitespace-nowrap">QAR {c.remainingPendingAmount.toFixed(2)}</td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full uppercase text-[10px] font-bold ${statusCls}`}>
                              {t(c.status)}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openClosingSlipForCollection(c)}
                                className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" /> {t('Closing Slip')}
                              </button>
                              {c.voucherId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const v = erpStore.dailyCashVouchers.find((x) => x.id === c.voucherId);
                                    if (v) setPreviewVoucher(v);
                                  }}
                                  className="px-2 py-1 rounded bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-bold inline-flex items-center gap-1"
                                >
                                  <Receipt className="w-3 h-3" /> {t('Voucher')}
                                </button>
                              )}
                              {canReceiveNow && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReceivingColId(c.id);
                                    setActiveModule('supervisor_receiving');
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                                >
                                  {t('Receive Cash')}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {/* ============================================================== */}
          {/* MODULE 7: SUPERVISOR CASH RECEIVING -> AUTO VOUCHER */}
          {/* ============================================================== */}
          {activeModule === 'supervisor_receiving' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                <h2 className="text-sm font-extrabold">{t('Select Handover to Verify & Receive')}</h2>
                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {pendingHandovers.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">{t('No Driver Handover pending right now.')}</p>
                  ) : (
                    pendingHandovers.map((c) => {
                      const bd = resolveClosingPaymentBreakdown(c, erpStore.dailyCashRecords);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setReceivingColId(c.id)}
                          className={`w-full text-left rounded-xl border p-3 text-xs transition-all ${
                            selectedReceivingCol?.id === c.id
                              ? 'border-[#DFACC0] bg-[#FDF2F6] dark:border-rose-700 dark:bg-rose-950/30'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex justify-between font-bold">
                            <span>{c.branchName} ({c.closingRefNumber})</span>
                            <span className="text-emerald-700 tabular-nums">QAR {c.driverReceivedAmount.toFixed(2)}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {t('Driver:')} {c.driverName || '—'} • {t('Salesman:')} {c.salesmanName} • {c.closingDate}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums">
                            <span>{t('Cash')}: <strong>{bd.cashAmount.toFixed(2)}</strong></span>
                            <span>{t('ATM / Card')}: <strong className="text-cyan-700 dark:text-cyan-400">{bd.atmNet.toFixed(2)}</strong></span>
                            <span>{t('DP / Bank')}: <strong className="text-indigo-600 dark:text-indigo-400">{bd.dpTotal.toFixed(2)}</strong></span>
                            {bd.creditUdhar > 0 && (
                              <span>{t('Credit / Udhar')}: <strong className="text-amber-600">{bd.creditUdhar.toFixed(2)}</strong></span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="text-sm font-extrabold flex items-center gap-2">
                    <HandCoins className="w-4 h-4 text-emerald-600" /> {t('Physical Cash Count & Receive Entry')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveModule('branch_voucher_closing')}
                    className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" /> {t('Branch Cash & Voucher Close')}
                    {totalOpenCashEntriesCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded bg-white/20 text-[10px] tabular-nums">{totalOpenCashEntriesCount}</span>
                    )}
                  </button>
                </div>

                <div className="rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 px-3 py-2 text-[11px] text-purple-900 dark:text-purple-200 flex items-start gap-2">
                  <ClipboardCheck className="w-4 h-4 shrink-0 mt-0.5 text-purple-600" />
                  <span>
                    {t('No automatic voucher will be created now. Received cash is added to Branch Cash Closing where you can manually click Close & Create Voucher.')}
                  </span>
                </div>

                {!selectedReceivingCol ? (
                  <div className="space-y-2">
                    <p className="text-xs text-slate-400">{t('Select a Pending Handover from the left.')}</p>
                    {totalOpenCashEntriesCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveModule('branch_voucher_closing')}
                        className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                        {t('Go to Branch Cash & Voucher Close')} ({totalOpenCashEntriesCount} • QAR {totalOpenCashAmount.toFixed(2)})
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    {(() => {
                      const bd = resolveClosingPaymentBreakdown(selectedReceivingCol, erpStore.dailyCashRecords);
                      return (
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-700">
                            <span className="font-extrabold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5" /> {t('Closing Slip Breakdown')}
                            </span>
                            <button
                              type="button"
                              onClick={() => openClosingSlipForCollection(selectedReceivingCol)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <FileText className="w-3 h-3" /> {t('View Closing Slip')}
                            </button>
                          </div>
                          <div className="space-y-1">
                            <div className="flex justify-between"><span>{t('Branch:')}</span><strong>{selectedReceivingCol.branchName}</strong></div>
                            <div className="flex justify-between"><span>{t('Driver:')}</span><strong>{selectedReceivingCol.driverName || '—'}</strong></div>
                            <div className="flex justify-between"><span>{t('Driver Handover Amount:')}</span><strong className="text-blue-600 dark:text-blue-400 tabular-nums">QAR {selectedReceivingCol.driverReceivedAmount.toFixed(2)}</strong></div>
                            {selectedReceivingCol.supervisorReceivedAmount > 0.009 && (
                              <div className="flex justify-between">
                                <span>{t('Already Confirmed Earlier:')}</span>
                                <strong className="text-emerald-600 tabular-nums">QAR {selectedReceivingCol.supervisorReceivedAmount.toFixed(2)}</strong>
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] tabular-nums">
                            <div className="rounded-lg bg-white dark:bg-slate-900 px-2.5 py-1.5 border border-slate-200 dark:border-slate-700">
                              <div className="text-[10px] text-slate-500">{t('Total Sales')}</div>
                              <div className="font-black text-slate-900 dark:text-white">QAR {bd.totalSales.toFixed(2)}</div>
                            </div>
                            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 border border-emerald-200 dark:border-emerald-800">
                              <div className="text-[10px] text-emerald-700 dark:text-emerald-300">{t('Cash (To Collect)')}</div>
                              <div className="font-black text-emerald-800 dark:text-emerald-200">QAR {bd.cashAmount.toFixed(2)}</div>
                            </div>
                            <div className="rounded-lg bg-cyan-50 dark:bg-cyan-950/40 px-2.5 py-1.5 border border-cyan-200 dark:border-cyan-800">
                              <div className="text-[10px] text-cyan-700 dark:text-cyan-300">{t('ATM / Card')}</div>
                              <div className="font-black text-cyan-800 dark:text-cyan-200">QAR {bd.atmNet.toFixed(2)}</div>
                              {bd.atmFee > 0 && (
                                <div className="text-[9px] text-cyan-600 dark:text-cyan-300">
                                  {t('ATM Gross')}: {bd.atmGross.toFixed(2)} (-{bd.atmFee.toFixed(2)})
                                </div>
                              )}
                            </div>
                            <div className="rounded-lg bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1.5 border border-indigo-200 dark:border-indigo-800">
                              <div className="text-[10px] text-indigo-700 dark:text-indigo-300">{t('DP / Bank & Dues')}</div>
                              <div className="font-black text-indigo-800 dark:text-indigo-200">QAR {bd.dpTotal.toFixed(2)}</div>
                              {(bd.bankTransfer > 0 || bd.customerDues > 0) && (
                                <div className="text-[9px] text-indigo-600 dark:text-indigo-300">
                                  {t('DP / Bank')}: {bd.bankTransfer.toFixed(2)} • {t('Customer Dues')}: {bd.customerDues.toFixed(2)}
                                </div>
                              )}
                            </div>
                            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 border border-amber-200 dark:border-amber-800">
                              <div className="text-[10px] text-amber-700 dark:text-amber-300">{t('Credit / Udhar')}</div>
                              <div className="font-black text-amber-800 dark:text-amber-200">QAR {bd.creditUdhar.toFixed(2)}</div>
                            </div>
                            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 border border-blue-200 dark:border-blue-800">
                              <div className="text-[10px] text-blue-700 dark:text-blue-300">{t('Total (Cash + ATM + DP)')}</div>
                              <div className="font-black text-blue-800 dark:text-blue-200">QAR {bd.combinedCashAtmDp.toFixed(2)}</div>
                            </div>
                          </div>
                          {(bd.cashReturn > 0 || bd.totalExpenses > 0 || bd.teaExpenses > 0) && (
                            <div className="flex flex-wrap gap-3 text-[10px] text-rose-600 dark:text-rose-400 pt-1 tabular-nums">
                              {bd.cashReturn > 0 && <span>{t('Cash Return')}: -QAR {bd.cashReturn.toFixed(2)}</span>}
                              {bd.totalExpenses > 0 && <span>{t('Cash Expenses')}: -QAR {bd.totalExpenses.toFixed(2)}</span>}
                              {bd.teaExpenses > 0 && <span>{t('Tea / Tip')}: -QAR {bd.teaExpenses.toFixed(2)}</span>}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold mb-1">{t('Actual Physical Cash Received (QAR) *')}</label>
                        <input
                          type="number"
                          step="0.01"
                          value={receivingAmount}
                          onChange={(e) => setReceivingAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-black tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-bold mb-1">{t('Payment Mode')}</label>
                        <select
                          value={receivingPayMode}
                          onChange={(e) => setReceivingPayMode(e.target.value as 'cash' | 'cheque' | 'bank_transfer')}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold"
                        >
                          <option value="cash">{t('Cash')}</option>
                          <option value="cheque">{t('Cheque')}</option>
                          <option value="bank_transfer">{t('Bank Transfer')}</option>
                        </select>
                      </div>
                    </div>

                    {receivingPayMode === 'cheque' && (
                      <div>
                        <label className="block font-bold mb-1">{t('Cheque Number')}</label>
                        <input
                          type="text"
                          value={receivingChequeNo}
                          onChange={(e) => setReceivingChequeNo(e.target.value)}
                          placeholder={t('Cheque Number')}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                        />
                      </div>
                    )}

                    {(() => {
                      const unconfirmedExpected = roundMoney(
                        Math.max(0, selectedReceivingCol.driverReceivedAmount - selectedReceivingCol.supervisorReceivedAmount),
                      );
                      const expectedForBatch =
                        unconfirmedExpected > 0.009 ? unconfirmedExpected : roundMoney(selectedReceivingCol.closingAmount);
                      const diffVal = roundMoney(parseFloat(receivingAmount || '0') - expectedForBatch);
                      if (Math.abs(diffVal) <= 0.009) return null;
                      return (
                        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 p-3 space-y-2">
                          <div className="font-bold text-rose-700 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4" />
                            {t('Difference')}: QAR {diffVal.toFixed(2)}
                          </div>
                          <input
                            type="text"
                            value={receivingDiffReason}
                            onChange={(e) => setReceivingDiffReason(e.target.value)}
                            placeholder={t('Remarks')}
                            className="w-full rounded-lg border border-rose-300 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                          />
                        </div>
                      );
                    })()}

                    <div>
                      <label className="block font-bold mb-1">{t('Settlement / Remarks')}</label>
                      <input
                        type="text"
                        value={receivingRemarks}
                        onChange={(e) => setReceivingRemarks(e.target.value)}
                        placeholder={`Daily Cash Collection — ${selectedReceivingCol.branchName}`}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleConfirmSupervisorCashWithVoucher(selectedReceivingCol)}
                        className="w-full py-2.5 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow"
                      >
                        <Receipt className="w-4 h-4" /> {t('Confirm Cash & Create Voucher')}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleConfirmSupervisorCash(selectedReceivingCol)}
                        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow"
                      >
                        <CheckCircle2 className="w-4 h-4" /> {t('Save Entry Only (Close Later)')}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setClosingVoucherBranchId(selectedReceivingCol.branchId);
                        setActiveModule('branch_voucher_closing');
                      }}
                      className="w-full py-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 border border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200 font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <ClipboardCheck className="w-4 h-4" /> {t('Go to Branch Cash & Voucher Close')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 8: BRANCH-WISE CASH RECEIVE & MANUAL VOUCHER CLOSING */}
          {/* ============================================================== */}
          {activeModule === 'branch_voucher_closing' && (
            <div className="space-y-4">
              {/* Top Summary Bar + Simple 3-Step Visual Guide */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-extrabold flex items-center gap-2 text-purple-900 dark:text-purple-200">
                      <ClipboardCheck className="w-5 h-5 text-purple-600" />
                      {t('Branch-Wise Cash Receive & Voucher Closing')}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t('1) Select branch card below  →  2) Check received cash entries  →  3) Click Close & Create Voucher')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <div className="px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800">
                      <span className="text-slate-500">{t('Open Cash Waiting for Voucher')}:</span>{' '}
                      <strong className="text-purple-800 dark:text-purple-200 font-black tabular-nums">
                        QAR {totalOpenCashAmount.toFixed(2)} ({totalOpenCashEntriesCount})
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModule('supervisor_receiving')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1"
                    >
                      <HandCoins className="w-3.5 h-3.5" /> {t('Receive Cash Entry')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Branch-Wise Cards Grid (Branch 1, Branch 2, Branch 3, Branch 4...) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {branchCashLedgers.map((br) => {
                  const isSelected = selectedBranchLedger?.branchId === br.branchId;
                  return (
                    <button
                      key={br.branchId}
                      type="button"
                      onClick={() => setClosingVoucherBranchId(br.branchId)}
                      className={`text-left rounded-2xl border p-3.5 transition-all shadow-sm ${
                        isSelected
                          ? 'bg-purple-50/90 dark:bg-purple-950/40 border-purple-500 ring-2 ring-purple-500/25'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-purple-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-extrabold text-sm truncate flex items-center gap-1.5">
                            <Building2 className="w-4 h-4 text-purple-600 shrink-0" />
                            <span className="truncate">{br.branchName}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">{br.branchCode}</div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 ${
                            br.openEntriesCount > 0
                              ? 'bg-purple-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {br.openEntriesCount} {t('Open')}
                        </span>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                        <div className="text-[10px] uppercase font-bold text-slate-500">{t('Open Received Cash')}</div>
                        <div className="text-lg font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                          QAR {br.openTotalReceived.toFixed(2)}
                        </div>
                      </div>

                      {br.personBreakdown.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {br.personBreakdown.slice(0, 3).map((p) => (
                            <span
                              key={p.personName}
                              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
                            >
                              {p.personName}: <strong>{p.totalAmount.toFixed(0)}</strong>
                            </span>
                          ))}
                          {br.personBreakdown.length > 3 && (
                            <span className="text-[10px] text-slate-400 font-bold">+{br.personBreakdown.length - 3}</span>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 text-[10px] text-slate-400">{t('No open un-vouchered cash')}</div>
                      )}

                      <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                        <span>
                          {t('Vouchered')}: <strong>QAR {br.voucheredTotal.toFixed(0)}</strong> ({br.voucheredCount})
                        </span>
                        {br.pendingHandoverCount > 0 && (
                          <span className="text-amber-600 font-bold">
                            {br.pendingHandoverCount} {t('Pending Recv')}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Branch Detailed Cash Ledger & Manual Close-to-Voucher Panel */}
              {selectedBranchLedger && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Left 8 cols: Person-wise Totals + Open Receive Entries Checklist */}
                  <div className="lg:col-span-8 space-y-4">
                    {/* Person-Wise Cash Summary ("किसने कितना पैसा दिया") */}
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <h3 className="text-sm font-extrabold flex items-center gap-2">
                          <Users className="w-4 h-4 text-purple-600" />
                          {selectedBranchLedger.branchName} — {t('Person-Wise Cash Received')}
                        </h3>
                        <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {t('Total Open')}: QAR {selectedBranchLedger.openTotalReceived.toFixed(2)}
                        </span>
                      </div>

                      {selectedBranchLedger.personBreakdown.length === 0 ? (
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 text-center text-xs text-slate-400">
                          {t('No open received cash entries for this branch right now.')}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                          {selectedBranchLedger.personBreakdown.map((person) => (
                            <div
                              key={person.personName}
                              className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-extrabold text-xs text-slate-900 dark:text-white truncate">
                                  {person.personName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-900/50 text-purple-800 dark:text-purple-200 text-[10px] font-bold">
                                  {person.entriesCount}x
                                </span>
                              </div>
                              <div className="text-base font-black text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                                QAR {person.totalAmount.toFixed(2)}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono truncate mt-1" title={person.receiveRefs.join(', ')}>
                                {person.receiveRefs.join(', ')}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Open Cash Receive Entries Table with Checkboxes */}
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
                        <h3 className="text-sm font-extrabold">
                          {t('Open Cash Receive Entries')} ({selectedBranchLedger.openEntriesCount})
                        </h3>
                        {selectedBranchLedger.openEntriesCount > 0 && (
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setExcludedReceiveEntryIds((prev) => {
                                  const next = { ...prev };
                                  for (const e of selectedBranchLedger.openEntries) delete next[e.id];
                                  return next;
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-bold"
                            >
                              {t('Select All')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setExcludedReceiveEntryIds((prev) => {
                                  const next = { ...prev };
                                  for (const e of selectedBranchLedger.openEntries) next[e.id] = true;
                                  return next;
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-bold"
                            >
                              {t('Clear')}
                            </button>
                          </div>
                        )}
                      </div>

                      {selectedBranchLedger.openEntries.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          {t('All received cash for this branch has already been closed into vouchers.')}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[660px] text-xs">
                            <thead className="bg-slate-50 dark:bg-slate-800">
                              <tr>
                                <th className="px-3 py-2 text-center w-9">✓</th>
                                <th className="px-3 py-2 text-left whitespace-nowrap">{t('Receive Ref / Closing Ref')}</th>
                                <th className="px-3 py-2 text-left whitespace-nowrap">{t('Date / Time')}</th>
                                <th className="px-3 py-2 text-left whitespace-nowrap">{t('Given By (Driver / Staff)')}</th>
                                <th className="px-3 py-2 text-left whitespace-nowrap">{t('Mode')}</th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">{t('Received (QAR)')}</th>
                                <th className="px-3 py-2 text-right whitespace-nowrap">{t('Slip')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {selectedBranchLedger.openEntries.map((entry) => {
                                const isChecked = !excludedReceiveEntryIds[entry.id];
                                const linkedCol = scopedCollections.find((c) => c.id === entry.collectionId);
                                return (
                                  <tr
                                    key={entry.id}
                                    className={isChecked ? 'bg-purple-50/40 dark:bg-purple-950/20' : 'opacity-60'}
                                  >
                                    <td className="px-3 py-2 text-center">
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() =>
                                          setExcludedReceiveEntryIds((prev) => ({
                                            ...prev,
                                            [entry.id]: isChecked,
                                          }))
                                        }
                                        className="w-4 h-4 accent-purple-600 rounded cursor-pointer"
                                      />
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <div className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">
                                        {entry.receiveRefNumber}
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-mono">{entry.closingRefNumber}</div>
                                    </td>
                                    <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                                      <div className="font-semibold">{entry.receivedDate}</div>
                                      <div className="text-[10px] text-slate-400">{entry.receivedTime}</div>
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      <div className="font-bold">
                                        {entry.driverName && entry.driverName !== 'Direct Branch Handover'
                                          ? entry.driverName
                                          : entry.salesmanName}
                                      </div>
                                      {entry.salesmanName && entry.salesmanName !== entry.driverName && (
                                        <div className="text-[10px] text-slate-500">
                                          {t('Salesman:')} {entry.salesmanName}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 uppercase text-[10px] font-bold whitespace-nowrap">{entry.paymentMode}</td>
                                    <td className="px-3 py-2 text-right font-black text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                      QAR {entry.receivedAmount.toFixed(2)}
                                    </td>
                                    <td className="px-3 py-2 text-right whitespace-nowrap">
                                      {linkedCol && (
                                        <button
                                          type="button"
                                          onClick={() => openClosingSlipForCollection(linkedCol)}
                                          className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-800 text-white text-[10px] font-bold inline-flex items-center gap-1"
                                        >
                                          <FileText className="w-3 h-3" /> {t('Closing Slip')}
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="bg-purple-50 dark:bg-purple-950/40 font-black">
                              <tr>
                                <td colSpan={5} className="px-3 py-2.5 text-right text-purple-900 dark:text-purple-200">
                                  {t('Selected Total for Voucher')} ({selectedBranchCheckedEntries.length} {t('Receipts')})
                                </td>
                                <td className="px-3 py-2.5 text-right text-base text-emerald-700 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                                  QAR {selectedBranchCheckedTotal.toFixed(2)}
                                </td>
                                <td />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right 4 cols: Close & Create Voucher Form + Recent Vouchers for Branch */}
                  <div className="lg:col-span-4 space-y-4">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-purple-200 dark:border-purple-800 p-4 shadow-sm space-y-3 text-xs">
                      <h3 className="text-sm font-extrabold text-purple-900 dark:text-purple-200 flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-purple-600" />
                        {t('Close & Create Voucher')}
                      </h3>

                      <div className="rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 p-3 space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-600 dark:text-slate-300">{t('Branch:')}</span>
                          <strong className="text-slate-900 dark:text-white">{selectedBranchLedger.branchName}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600 dark:text-slate-300">{t('Selected Receipts')}:</span>
                          <strong className="tabular-nums">{selectedBranchCheckedEntries.length}</strong>
                        </div>
                        <div className="flex justify-between items-baseline pt-1 border-t border-purple-200 dark:border-purple-800">
                          <span className="font-bold text-purple-900 dark:text-purple-200">{t('Total Voucher Amount')}:</span>
                          <strong className="text-lg font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                            QAR {selectedBranchCheckedTotal.toFixed(2)}
                          </strong>
                        </div>
                        {selectedBranchCheckedEntries.length > 0 && (
                          <div className="text-[10px] font-mono text-indigo-800 dark:text-indigo-300 break-words pt-1">
                            {t('Receipt Numbers')}: {selectedBranchCheckedEntries.map((e) => e.receiveRefNumber).join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-bold mb-1">{t('Voucher Date')}</label>
                          <input
                            type="date"
                            value={closeVoucherDate}
                            onChange={(e) => setCloseVoucherDate(e.target.value)}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block font-bold mb-1">{t('Payment Mode')}</label>
                          <select
                            value={closeVoucherPayMode}
                            onChange={(e) => setCloseVoucherPayMode(e.target.value as 'cash' | 'cheque' | 'bank_transfer')}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-bold"
                          >
                            <option value="cash">{t('Cash')}</option>
                            <option value="cheque">{t('Cheque')}</option>
                            <option value="bank_transfer">{t('Bank Transfer')}</option>
                          </select>
                        </div>
                      </div>

                      {closeVoucherPayMode === 'cheque' && (
                        <div>
                          <label className="block font-bold mb-1">{t('Cheque Number')}</label>
                          <input
                            type="text"
                            value={closeVoucherChequeNo}
                            onChange={(e) => setCloseVoucherChequeNo(e.target.value)}
                            placeholder={t('Cheque Number')}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block font-bold mb-1">{t('Voucher Remarks / Note')}</label>
                        <input
                          type="text"
                          value={closeVoucherRemarks}
                          onChange={(e) => setCloseVoucherRemarks(e.target.value)}
                          placeholder={`Branch Cash Closing — ${selectedBranchLedger.branchName}`}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={selectedBranchCheckedEntries.length === 0 || !canReceiveCash}
                        onClick={() => handleCreateBranchClosingVoucher(selectedBranchLedger.branchId)}
                        className="w-full py-2.5 rounded-xl bg-[#8E335C] hover:bg-[#78284C] disabled:opacity-45 disabled:pointer-events-none text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md"
                      >
                        <Receipt className="w-4 h-4" />
                        {t('Close & Create Voucher')} (QAR {selectedBranchCheckedTotal.toFixed(2)})
                      </button>
                    </div>

                    {/* Recent Vouchers Created for This Branch */}
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5 text-xs">
                      <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                        {t('Recent Vouchers')} — {selectedBranchLedger.branchName} ({selectedBranchLedger.recentVouchers.length})
                      </h3>
                      {selectedBranchLedger.recentVouchers.length === 0 ? (
                        <p className="text-[11px] text-slate-400">{t('No vouchers created for this branch yet.')}</p>
                      ) : (
                        <div className="space-y-1.5 max-h-60 overflow-y-auto">
                          {selectedBranchLedger.recentVouchers.map((v) => (
                            <div
                              key={v.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono font-extrabold text-blue-700 dark:text-blue-400 text-[11px] truncate">
                                  {v.voucherNumber}
                                </div>
                                <div className="text-[10px] text-slate-500 tabular-nums">
                                  {v.voucherDate} • QAR {v.supervisorReceivedAmount.toFixed(2)}
                                  {v.includedReceiveDetails && v.includedReceiveDetails.length > 1
                                    ? ` (${v.includedReceiveDetails.length} receipts)`
                                    : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewTemplate('official_bilingual');
                                  setPreviewVoucher(v);
                                }}
                                className="px-2 py-1 rounded bg-[#8E335C] hover:bg-[#78284C] text-white text-[10px] font-bold shrink-0"
                              >
                                {t('Print')}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 9: BRANCH CASH VOUCHERS */}
          {/* ============================================================== */}
          {activeModule === 'daily_vouchers' && (() => {
            const activePendingRows = selectedBranchPendingRows;
            const allPendingChecked =
              activePendingRows.length > 0 &&
              activePendingRows.every((r) => !excludedReceiveEntryIds[r.rowId]);
            const selectedTimeNumbers = activePendingRows
              .map((r, idx) => (!excludedReceiveEntryIds[r.rowId] ? idx + 1 : null))
              .filter((n): n is number => n !== null);
            const selectedTimesLabel = selectedTimeNumbers.length > 0 ? selectedTimeNumbers.join(', ') : '—';
            const selectedBranchPendingTotal = roundMoney(
              activePendingRows.reduce((sum, r) => sum + roundMoney(r.amount), 0),
            );
            const totalBranchVouchersDisplay =
              selectedBranchCompletedCount + activePendingRows.length;

            const resolveVoucherBillCount = (v: DailyCashVoucher): number => {
              if (v.includedReceiveDetails && v.includedReceiveDetails.length > 0) {
                return v.includedReceiveDetails.length;
              }
              if (v.includedCollectionIds && v.includedCollectionIds.length > 0) {
                return v.includedCollectionIds.length;
              }
              return 1;
            };

            return (
              <div className="space-y-3">
                {/* 1. Selected Branch Workspace (Branch switching uses the unified Branch Boxes strip at the top!) */}
                {branchCashLedgers.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-500">
                    {t('No authorized branches found for Branch Cash Voucher.')}
                  </div>
                ) : null}

                {/* 2. Selected Branch Detail Workspace + Right Summary Sidebar */}
                {selectedBranchLedger && (
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start">
                    {/* LEFT (9 cols): Selected Branch Pending + Completed Lists */}
                    <div className="xl:col-span-9 space-y-3.5 min-w-0">
                      {/* Active Branch Header & Pending Vouchers Card */}
                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{t('Branch')}: {selectedBranchLedger.branchName}</span>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-200">
                                {selectedBranchLedger.branchCode}
                              </span>
                            </h2>
                            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" /> {t('Branch Isolation: ON')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between flex-wrap gap-2">
                            {/* Tab Toggle Pills */}
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setVoucherViewTab(voucherViewTab === 'PENDING' ? 'ALL' : 'PENDING')}
                                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors border ${
                                  voucherViewTab === 'PENDING' || voucherViewTab === 'ALL'
                                    ? 'bg-[#8E335C] text-white border-[#8E335C] shadow-sm'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-[#8E335C]/60'
                                }`}
                              >
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                {t('Pending Vouchers')} ({activePendingRows.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setVoucherViewTab(voucherViewTab === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
                                className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors border ${
                                  voucherViewTab === 'COMPLETED'
                                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-emerald-600/60'
                                }`}
                              >
                                <CheckCircle2
                                  className="w-3.5 h-3.5 text-emerald-600"
                                  style={voucherViewTab === 'COMPLETED' ? { color: '#ffffff' } : undefined}
                                />
                                {t('Completed Vouchers')} ({selectedBranchCompletedCount})
                              </button>
                            </div>

                            {/* Quick Voucher Time Checkboxes (1, 2, 3, 4, 5...) */}
                            {activePendingRows.length > 0 && (voucherViewTab === 'ALL' || voucherViewTab === 'PENDING') && (
                              <div className="flex items-center gap-2 flex-wrap text-xs">
                                <span className="font-bold text-slate-600 dark:text-slate-300">{t('Voucher Time:')}</span>
                                {activePendingRows.slice(0, 8).map((row, idx) => {
                                  const isChecked = !excludedReceiveEntryIds[row.rowId];
                                  return (
                                    <label
                                      key={row.rowId}
                                      className="inline-flex items-center gap-1 cursor-pointer select-none font-bold text-slate-700 dark:text-slate-200"
                                      title={`${row.closingRefNumber} • QAR ${row.amount.toFixed(2)}`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() =>
                                          setExcludedReceiveEntryIds((prev) => {
                                            const next = { ...prev };
                                            if (isChecked) next[row.rowId] = true;
                                            else delete next[row.rowId];
                                            return next;
                                          })
                                        }
                                        className="w-3.5 h-3.5 accent-[#8E335C] rounded"
                                      />
                                      <span className="tabular-nums">{idx + 1}</span>
                                    </label>
                                  );
                                })}
                                {activePendingRows.length > 8 && (
                                  <span className="text-[10px] text-slate-400 font-bold">
                                    +{activePendingRows.length - 8}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Unified Pending Vouchers Table & CREATE ALL VOUCHER Bar */}
                        {(voucherViewTab === 'ALL' || voucherViewTab === 'PENDING') && (
                          <div>
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[700px] text-xs">
                                <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                                  <tr>
                                    <th className="px-3 py-2 text-center w-10">
                                      <input
                                        type="checkbox"
                                        checked={allPendingChecked}
                                        disabled={activePendingRows.length === 0}
                                        onChange={() => {
                                          setExcludedReceiveEntryIds((prev) => {
                                            const next = { ...prev };
                                            if (allPendingChecked) {
                                              for (const r of activePendingRows) next[r.rowId] = true;
                                            } else {
                                              for (const r of activePendingRows) delete next[r.rowId];
                                            }
                                            return next;
                                          });
                                        }}
                                        aria-label="Select all pending vouchers"
                                        className="w-4 h-4 accent-[#8E335C] rounded cursor-pointer"
                                      />
                                    </th>
                                    <th className="px-2 py-2 text-left w-10">#</th>
                                    <th className="px-3 py-2 text-left whitespace-nowrap">{t('Voucher / Bill No.')}</th>
                                    <th className="px-3 py-2 text-left whitespace-nowrap">{t('Voucher Time')}</th>
                                    <th className="px-3 py-2 text-left whitespace-nowrap">{t('Description')}</th>
                                    <th className="px-3 py-2 text-right whitespace-nowrap">{t('Amount (QAR)')}</th>
                                    <th className="px-3 py-2 text-center whitespace-nowrap">{t('Status')}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                  {activePendingRows.length === 0 ? (
                                    <tr>
                                      <td colSpan={7} className="px-4 py-7 text-center text-slate-500 dark:text-slate-400">
                                        {t('All bills for this branch are already vouchered!')}
                                      </td>
                                    </tr>
                                  ) : (
                                    activePendingRows.map((row, idx) => {
                                      const isChecked = !excludedReceiveEntryIds[row.rowId];
                                      const toggleRow = () =>
                                        setExcludedReceiveEntryIds((prev) => {
                                          const next = { ...prev };
                                          if (isChecked) next[row.rowId] = true;
                                          else delete next[row.rowId];
                                          return next;
                                        });

                                      return (
                                        <tr
                                          key={row.rowId}
                                          onClick={toggleRow}
                                          className={`cursor-pointer transition-colors ${
                                            isChecked
                                              ? 'bg-[#8E335C]/[0.04] dark:bg-[#8E335C]/10 hover:bg-[#8E335C]/[0.08]'
                                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                          }`}
                                        >
                                          <td className="px-3 py-2.5 text-center" onClick={(ev) => ev.stopPropagation()}>
                                            <input
                                              type="checkbox"
                                              checked={isChecked}
                                              onChange={toggleRow}
                                              aria-label={`Select ${row.closingRefNumber}`}
                                              className="w-4 h-4 accent-[#8E335C] rounded cursor-pointer"
                                            />
                                          </td>
                                          <td className="px-2 py-2.5 font-semibold text-slate-500 tabular-nums">{idx + 1}</td>
                                          <td className="px-3 py-2.5 whitespace-nowrap">
                                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                                              {row.closingRefNumber}
                                            </div>
                                            <div className="text-[10px] font-mono text-slate-500">
                                              {row.receiveRefNumber || ''}
                                              {row.linkedCol && (
                                                <button
                                                  type="button"
                                                  onClick={(ev) => {
                                                    ev.stopPropagation();
                                                    openClosingSlipForCollection(row.linkedCol!);
                                                  }}
                                                  className={`${row.receiveRefNumber ? 'ml-2' : ''} text-[#8E335C] hover:underline font-sans font-semibold`}
                                                >
                                                  {t('Bill Slip')}
                                                </button>
                                              )}
                                            </div>
                                          </td>
                                          <td className="px-3 py-2.5 whitespace-nowrap">
                                            <div className="text-slate-800 dark:text-slate-200 font-medium">
                                              {t('Time')} {idx + 1}
                                            </div>
                                            <div className="text-[10px] text-slate-500 tabular-nums">
                                              {row.date} • {row.time}
                                            </div>
                                          </td>
                                          <td className="px-3 py-2.5">
                                            <div className="text-slate-800 dark:text-slate-200">
                                              {row.description}
                                            </div>
                                            <div className="text-[10px] text-slate-500">
                                              {row.subLabel} • {row.paymentMode.toUpperCase()}
                                              {row.kind === 'collection' && ` • ${t('Direct Receive & Voucher')}`}
                                            </div>
                                          </td>
                                          <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                                            <div className="font-bold text-slate-900 dark:text-white">
                                              {row.amount.toFixed(2)}
                                            </div>
                                            {row.kind === 'entry' && row.billRemaining > 0.009 && (
                                              <div className="text-[10px] text-rose-600">
                                                {t('Remaining:')} {row.billRemaining.toFixed(2)}
                                              </div>
                                            )}
                                          </td>
                                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                              {t('PENDING')}
                                            </span>
                                          </td>
                                        </tr>
                                      );
                                    })
                                  )}
                                </tbody>
                              </table>
                            </div>

                            {/* Selected Bar + CREATE ALL VOUCHER Button */}
                            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                  <span className="px-3 py-1 rounded-full bg-[#8E335C]/10 dark:bg-[#8E335C]/25 text-[#78284C] dark:text-rose-200 text-xs font-extrabold tabular-nums">
                                    {t('Selected:')} {selectedBranchCheckedPendingRows.length}
                                  </span>
                                  {activePendingRows.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExcludedReceiveEntryIds((prev) => {
                                          const next = { ...prev };
                                          for (const r of activePendingRows) next[r.rowId] = true;
                                          return next;
                                        })
                                      }
                                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                                    >
                                      {t('Clear')}
                                    </button>
                                  )}
                                </div>

                                <div className="text-sm font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                                  {t('Total Amount (Selected):')}{' '}
                                  <span className="text-[#78284C] dark:text-rose-200 font-extrabold">
                                    QAR {selectedBranchCheckedPendingTotal.toFixed(2)}
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  disabled={!canReceiveCash || selectedBranchCheckedPendingRows.length === 0}
                                  onClick={() =>
                                    handleCreateBranchClosingVoucher(selectedBranchLedger.branchId, {
                                      openDetailAfter: true,
                                    })
                                  }
                                  className="px-5 py-2 rounded-xl bg-[#8E335C] hover:bg-[#78284C] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-extrabold tracking-wide shadow-sm inline-flex items-center gap-2 transition-colors"
                                >
                                  <Receipt className="w-4 h-4" />
                                  {t('CREATE ALL VOUCHER')}
                                </button>
                              </div>

                              {/* Optional compact voucher metadata inputs */}
                              {activePendingRows.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                                  <input
                                    type="date"
                                    value={closeVoucherDate}
                                    onChange={(e) => setCloseVoucherDate(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                    aria-label="Voucher date"
                                  />
                                  <select
                                    value={closeVoucherPayMode}
                                    onChange={(e) =>
                                      setCloseVoucherPayMode(e.target.value as 'cash' | 'cheque' | 'bank_transfer')
                                    }
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                    aria-label="Voucher payment mode"
                                  >
                                    <option value="cash">Cash</option>
                                    <option value="bank_transfer">Bank Transfer</option>
                                    <option value="cheque">Cheque</option>
                                  </select>
                                  {closeVoucherPayMode === 'cheque' ? (
                                    <input
                                      type="text"
                                      value={closeVoucherChequeNo}
                                      onChange={(e) => setCloseVoucherChequeNo(e.target.value)}
                                      placeholder="Cheque #"
                                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                    />
                                  ) : (
                                    <div className="hidden md:block" />
                                  )}
                                  <input
                                    type="text"
                                    value={closeVoucherRemarks}
                                    onChange={(e) => setCloseVoucherRemarks(e.target.value)}
                                    placeholder={`Remarks for ${selectedBranchLedger.branchName}`}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Completed Vouchers Card */}
                      {(voucherViewTab === 'ALL' || voucherViewTab === 'COMPLETED') && (
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
                            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              {t('Completed Vouchers')} ({selectedBranchCompletedCount})
                            </h3>
                            <span className="text-[11px] text-slate-500">
                              {t('Click any row or View to open full Voucher & Bills')}
                            </span>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[700px] text-xs">
                              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                                <tr>
                                  <th className="px-3 py-2 text-left w-10">#</th>
                                  <th className="px-3 py-2 text-left whitespace-nowrap">{t('Voucher No.')}</th>
                                  <th className="px-3 py-2 text-left whitespace-nowrap">{t('Date & Time')}</th>
                                  <th className="px-3 py-2 text-center whitespace-nowrap">{t('Bills (Count)')}</th>
                                  <th className="px-3 py-2 text-right whitespace-nowrap">{t('Amount (QAR)')}</th>
                                  <th className="px-3 py-2 text-center whitespace-nowrap">{t('Status')}</th>
                                  <th className="px-3 py-2 text-right whitespace-nowrap">{t('Action')}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {selectedBranchAllVouchers.length === 0 ? (
                                  <tr>
                                    <td colSpan={7} className="px-4 py-7 text-center text-slate-500 dark:text-slate-400">
                                      {t('No completed vouchers yet for')} {selectedBranchLedger.branchName}.
                                    </td>
                                  </tr>
                                ) : (
                                  selectedBranchAllVouchers.map((v, idx) => {
                                    const isCancelled = v.approvalStatus === 'cancelled';
                                    const billCount = resolveVoucherBillCount(v);
                                    return (
                                      <tr
                                        key={v.id}
                                        onClick={() => setDetailVoucher(v)}
                                        className={`cursor-pointer transition-colors ${
                                          isCancelled
                                            ? 'opacity-65 bg-rose-50/30 dark:bg-rose-950/20 hover:bg-rose-50/60'
                                            : 'hover:bg-[#8E335C]/[0.04] dark:hover:bg-slate-800/50'
                                        }`}
                                      >
                                        <td className="px-3 py-2.5 text-slate-500 tabular-nums">{idx + 1}</td>
                                        <td className="px-3 py-2.5 whitespace-nowrap">
                                          <div className="font-mono font-bold text-[#78284C] dark:text-rose-200">
                                            {v.voucherNumber}
                                          </div>
                                          <div className="text-[10px] text-slate-400">
                                            No. {resolveVoucherSerialNumber(v)}
                                            {v.isBranchClosingVoucher && (
                                              <span className="ml-1.5 text-[#8E335C]">{t('Combined')}</span>
                                            )}
                                          </div>
                                        </td>
                                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
                                          {v.voucherDate} {v.voucherTime}
                                        </td>
                                        <td className="px-3 py-2.5 text-center tabular-nums text-slate-900 dark:text-white">
                                          {billCount}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                          {roundMoney(v.supervisorReceivedAmount).toFixed(2)}
                                        </td>
                                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                          <span
                                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                              isCancelled
                                                ? 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                                                : 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                            }`}
                                          >
                                            {isCancelled ? t('CANCELLED') : t('COMPLETED')}
                                          </span>
                                        </td>
                                        <td
                                          className="px-3 py-2.5 text-right whitespace-nowrap space-x-1"
                                          onClick={(ev) => ev.stopPropagation()}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => setDetailVoucher(v)}
                                            className="px-2.5 py-1 rounded-lg border border-[#8E335C]/40 text-[#78284C] dark:text-rose-200 hover:bg-[#8E335C]/10 text-[11px] font-semibold inline-flex items-center gap-1"
                                          >
                                            <Eye className="w-3.5 h-3.5" /> {t('View')}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setPreviewTemplate('official_bilingual');
                                              setPreviewVoucher(v);
                                            }}
                                            className="px-2 py-1 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                            title={t('Print Voucher')}
                                          >
                                            <Printer className="w-3 h-3" />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* RIGHT (3 cols): Branch Summary & Selected Voucher Preview Sidebar */}
                    <div className="xl:col-span-3 space-y-3.5">
                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-3">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                          <FileBarChart2 className="w-4 h-4 text-[#8E335C]" />
                          {t('Branch Summary')}
                        </h3>
                        <div className="space-y-2 text-xs tabular-nums">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Total Voucher')}</span>
                            <span className="font-bold text-slate-900 dark:text-white">{totalBranchVouchersDisplay}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Completed')}</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">{selectedBranchCompletedCount}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Pending')}</span>
                            <span className="font-bold text-rose-700 dark:text-rose-400">{activePendingRows.length}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                            <span className="text-slate-600 dark:text-slate-300">{t('Pending Amount')}</span>
                            <span className="px-2 py-0.5 rounded-lg bg-[#8E335C]/10 dark:bg-[#8E335C]/25 text-[#78284C] dark:text-rose-200 font-bold">
                              QAR {selectedBranchPendingTotal.toFixed(2)}
                            </span>
                          </div>
                          {activePendingRows.length === 0 && (
                            <div className="pt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> {t('All branch cash vouchered')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-3">
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                          <FileText className="w-4 h-4 text-[#8E335C]" />
                          {t('Selected Voucher Preview')}
                        </h3>
                        <div className="space-y-2 text-xs tabular-nums">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Total Bills')}</span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {selectedBranchCheckedPendingRows.length}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Total Amount')}</span>
                            <span className="font-bold text-[#78284C] dark:text-rose-200">
                              QAR {selectedBranchCheckedPendingTotal.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Voucher Type')}</span>
                            <span className="text-slate-900 dark:text-white font-medium">
                              {selectedBranchCheckedPendingRows.length > 1
                                ? t('Combined Voucher')
                                : selectedBranchCheckedPendingRows.length === 1
                                  ? t('Single Voucher')
                                  : '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">{t('Voucher Time')}</span>
                            <span className="text-slate-900 dark:text-white truncate max-w-[140px]">
                              {selectedTimesLabel}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ============================================================== */}
          {/* MODULE 9: STORE ACCOUNT MANAGEMENT */}
          {/* ============================================================== */}
          {activeModule === 'store_accounts' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold">{t('Add Store Account')}</h2>
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-lg">
                    {t('Ready')}
                  </span>
                </div>
                <form onSubmit={handleCreateStoreAccount} className="space-y-2.5 text-xs">
                  <input
                    type="text"
                    required
                    value={newStoreName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setNewStoreName(v);
                      if (!newStoreNameArManual) {
                        setNewStoreNameAr(v.trim() ? autoTranslateText(v, 'ar') : '');
                      }
                    }}
                    placeholder={`${t('Store Name')} *`}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                  <input
                    type="text"
                    value={newStoreNameAr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewStoreNameArManual(val.trim().length > 0);
                      setNewStoreNameAr(val);
                    }}
                    placeholder="Store Name (Arabic — Auto from English)"
                    dir="rtl"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={newStoreOpening}
                      onChange={(e) => setNewStoreOpening(e.target.value)}
                      placeholder={t('Opening Balance')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold"
                    />
                    <input
                      type="text"
                      value={newStorePhone}
                      onChange={(e) => setNewStorePhone(e.target.value)}
                      placeholder="Phone"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                    />
                  </div>
                  <input
                    type="text"
                    value={newStoreAddress}
                    onChange={(e) => setNewStoreAddress(e.target.value)}
                    placeholder="Address"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={!canManageStore}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold transition ${getErpKeyBtnClass('savePost', canManageStore)}`}
                  >
                    {t('Save Store Account')}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                <h2 className="text-sm font-extrabold">{t('Registered Store Accounts')} ({storeLedgers.length})</h2>
                {storeLedgers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2.5 text-xs text-slate-500">
                    <p>{t('No Store Accounts created yet. Fill the form on the left or click below to create your Main Store Account.')}</p>
                    <button
                      type="button"
                      disabled={!canManageStore}
                      onClick={handleQuickCreateMainStore}
                      className="px-3.5 py-2 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold inline-flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-4 h-4" /> {t('Quick Create Main Store Account')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {storeLedgers.map((sl) => (
                      <div key={sl.storeAccountId} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-extrabold text-sm">{sl.storeName}</div>
                          <div className="text-slate-500">{t('Opening')}: QAR {sl.openingBalance.toFixed(2)} • {t('Bills')}: QAR {sl.totalPurchaseBills.toFixed(2)} • {t('Paid')}: QAR {sl.totalActualStorePayments.toFixed(2)}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <div className="text-[10px] text-slate-500">{t('Payable')}</div>
                            <div className="font-black text-rose-600 tabular-nums">QAR {sl.remainingPayable.toFixed(2)}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStoreId(sl.storeAccountId);
                              setActiveModule('store_ledger');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold"
                          >
                            {t('Ledger')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 10: STORE PAYMENT (STRICTLY SEPARATED FROM CASH COLLECTION) */}
          {/* ============================================================== */}
          {activeModule === 'store_payment' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200 font-semibold">
                {t('Accounting Rule: Driver Cash Collection and Supervisor Cash Receiving are never counted as Store Payment. Store Payable decreases only through Actual Store Payment recorded here.')}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold">{t('Record Store Payment')}</h2>
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-lg">
                      {t('Ready')}
                    </span>
                  </div>
                  {scopedStoreAccounts.length === 0 ? (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3.5 text-xs space-y-2.5">
                      <p className="font-bold text-amber-900 dark:text-amber-200">{t('Create a Store Account first to record Store Payments.')}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!canManageStore}
                          onClick={handleQuickCreateMainStore}
                          className="px-3 py-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold inline-flex items-center gap-1"
                        >
                          <PlusCircle className="w-3.5 h-3.5" /> {t('Create Main Store Account')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveModule('store_accounts')}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold"
                        >
                          {t('Open Store Account Mgmt')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSaveStorePayment} className="space-y-2.5 text-xs">
                      <select
                        value={selectedStoreId || activeStoreAccount?.id || ''}
                        onChange={(e) => setSelectedStoreId(e.target.value)}
                        required
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold"
                      >
                        <option value="">{t('Select Store Account *')}</option>
                        {scopedStoreAccounts.map((s) => (
                          <option key={s.id} value={s.id}>{s.storeName}</option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} required className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                        <input type="number" step="0.01" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={`${t('Amount (QAR)')} *`} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-bold" />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as any)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-bold">
                          <option value="cash">{t('Cash')}</option>
                          <option value="bank_transfer">{t('Bank Transfer')}</option>
                          <option value="cheque">{t('Cheque')}</option>
                          <option value="card">{t('Card')}</option>
                        </select>
                        <select value={payBranchId} onChange={(e) => setPayBranchId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2">
                          <option value="ALL">{t('All Branches')}</option>
                          {authorizedBranches.map((b) => <option key={b.id} value={b.id}>{b.shopName || b.name}</option>)}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input type="text" value={payRefNo} onChange={(e) => setPayRefNo(e.target.value)} placeholder={t('Ref #')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                        <input type="text" value={payReceiptNo} onChange={(e) => setPayReceiptNo(e.target.value)} placeholder="Store Receipt #" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                      </div>
                      <textarea rows={2} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder={t('Remarks / Notes')} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                      <button
                        type="submit"
                        disabled={!canRecordStorePay}
                        className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold transition ${getErpKeyBtnClass('savePost', canRecordStorePay)}`}
                      >
                        {t('Save Actual Store Payment')}
                      </button>
                    </form>
                  )}
                </div>

                <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-extrabold text-sm">
                    {t('Store Payment History')} ({scopedStorePayments.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[660px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('Payment # / Date')}</th>
                          <th className="px-3 py-2 text-left">{t('Store')}</th>
                          <th className="px-3 py-2 text-left">{t('Method / Receipt')}</th>
                          <th className="px-3 py-2 text-right">{t('Amount')}</th>
                          <th className="px-3 py-2 text-center">{t('Status')}</th>
                          <th className="px-3 py-2 text-right">{t('Actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {scopedStorePayments.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                              {t('No store payments recorded yet.')}
                            </td>
                          </tr>
                        ) : (
                          scopedStorePayments.map((p) => (
                            <tr key={p.id} className={p.status === 'cancelled' ? 'opacity-60' : ''}>
                              <td className="px-3 py-2"><div className="font-mono font-bold">{p.paymentNumber}</div><div className="text-[10px] text-slate-400">{p.paymentDate}</div></td>
                              <td className="px-3 py-2 font-bold">{p.storeName}</td>
                              <td className="px-3 py-2 uppercase">{p.paymentMethod} {p.receiptNumber ? `• #${p.receiptNumber}` : ''}</td>
                              <td className="px-3 py-2 text-right font-black text-emerald-700 tabular-nums">QAR {p.amount.toFixed(2)}</td>
                              <td className="px-3 py-2 text-center uppercase text-[10px] font-bold">{t(p.status)}</td>
                              <td className="px-3 py-2 text-right space-x-1">
                                {p.status !== 'cancelled' && (
                                  <>
                                    <button type="button" onClick={() => openEditPaymentModal(p)} className="px-2 py-1 rounded bg-amber-500 text-white text-[10px] font-bold">{t('Edit')}</button>
                                    <button
                                      type="button"
                                      onClick={() => setCancelTarget({ kind: 'store_payment', id: p.id, ref: p.paymentNumber, summary: `${p.storeName} • QAR ${p.amount.toFixed(2)}` })}
                                      className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                                    >
                                      {t('Cancel')}
                                    </button>
                                  </>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 11: PURCHASE BILLS */}
          {/* ============================================================== */}
          {activeModule === 'purchase_bills' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold">{t('Add Store Purchase Bill')}</h2>
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-lg">
                    {t('Ready')}
                  </span>
                </div>
                {scopedStoreAccounts.length === 0 ? (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3.5 text-xs space-y-2.5">
                    <p className="font-bold text-amber-900 dark:text-amber-200">{t('Create a Store Account first to add Store Ledger Purchase Bills.')}</p>
                    <button
                      type="button"
                      disabled={!canManageStore}
                      onClick={handleQuickCreateMainStore}
                      className="px-3 py-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold inline-flex items-center gap-1"
                    >
                      <PlusCircle className="w-3.5 h-3.5" /> {t('Create Main Store Account')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSaveStorePurchase} className="space-y-2.5 text-xs">
                    <select value={selectedStoreId || activeStoreAccount?.id || ''} onChange={(e) => setSelectedStoreId(e.target.value)} required className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold">
                      <option value="">{t('Select Store Account *')}</option>
                      {scopedStoreAccounts.map((s) => <option key={s.id} value={s.id}>{s.storeName}</option>)}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <input type="text" required value={purInvoiceNo} onChange={(e) => setPurInvoiceNo(e.target.value)} placeholder={`${t('Invoice #')} *`} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                      <input type="date" required value={purDate} onChange={(e) => setPurDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                    </div>
                    <input type="text" required value={purProductName} onChange={(e) => setPurProductName(e.target.value)} placeholder={`${t('Product Name')} *`} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                    <div className="grid grid-cols-3 gap-2">
                      <input type="number" min="1" required value={purQty} onChange={(e) => setPurQty(e.target.value)} placeholder={t('Qty')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-2 font-bold" />
                      <input type="number" step="0.01" min="0.01" required value={purUnitPrice} onChange={(e) => setPurUnitPrice(e.target.value)} placeholder={t('Amount')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-2 font-bold" />
                      <input type="number" step="0.01" min="0" value={purPaidNow} onChange={(e) => setPurPaidNow(e.target.value)} placeholder={t('Paid')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-2" />
                    </div>
                    <select value={purBranchId} onChange={(e) => setPurBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2">
                      <option value="ALL">{t('All Branches')}</option>
                      {authorizedBranches.map((b) => <option key={b.id} value={b.id}>{b.shopName || b.name}</option>)}
                    </select>
                    <textarea rows={2} value={purNotes} onChange={(e) => setPurNotes(e.target.value)} placeholder={t('Remarks / Notes')} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2" />
                    <button
                      type="submit"
                      disabled={!canRecordStorePurchase}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold transition ${getErpKeyBtnClass('savePost', canRecordStorePurchase)}`}
                    >
                      {t('Save Store Purchase Bill')}
                    </button>
                  </form>
                )}
              </div>

              <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-sm">
                    {purchaseBillTab === 'branch'
                      ? `${t('Branch Purchase Bills')} (${scopedBranchPurchases.length})`
                      : `${t('Store Ledger Purchase Bills')} (${scopedStoreBills.length})`}
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPurchaseBillTab('branch')}
                      className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                        purchaseBillTab === 'branch'
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t('Branch Purchases')} ({scopedBranchPurchases.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPurchaseBillTab('store')}
                      className={`px-2.5 py-1 rounded-lg font-bold border transition ${
                        purchaseBillTab === 'store'
                          ? 'bg-[#0F766E] border-[#0F766E] text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {t('Store Ledger Bills')} ({scopedStoreBills.length})
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto max-h-[60vh]">
                  {purchaseBillTab === 'branch' ? (
                    <table className="w-full min-w-[680px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('Invoice / Date')}</th>
                          <th className="px-3 py-2 text-left">{t('Branch')}</th>
                          <th className="px-3 py-2 text-left">{t('Supplier')}</th>
                          <th className="px-3 py-2 text-right">{t('Items')}</th>
                          <th className="px-3 py-2 text-right">{t('Total Amt')}</th>
                          <th className="px-3 py-2 text-right">{t('Paid')}</th>
                          <th className="px-3 py-2 text-right">{t('Balance')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {scopedBranchPurchases.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                              {t('No branch purchase bills found for the selected branches.')}
                            </td>
                          </tr>
                        ) : (
                          scopedBranchPurchases.slice(0, 150).map((p) => {
                            const totalAmt = roundMoney(Number(p.totalAmount ?? p.subtotal ?? 0));
                            const paidAmt = roundMoney(Number(p.paidAmount ?? 0));
                            const balAmt = roundMoney(Math.max(0, totalAmt - paidAmt));
                            const qtyCount = (p.items || []).reduce((sum, it) => sum + Number(it.quantity || 1), 0);
                            return (
                              <tr key={p.id}>
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{p.invoiceNumber || p.supplierBillNumber || p.id.slice(-8)}</div>
                                  <div className="text-[10px] text-slate-400">{(p.purchaseDate || p.createdAt || '').slice(0, 10)}</div>
                                </td>
                                <td className="px-3 py-2 font-semibold whitespace-nowrap">{erpStore.getBranchName(p.branchId)}</td>
                                <td className="px-3 py-2 font-bold">{p.partyName || '—'}</td>
                                <td className="px-3 py-2 text-right tabular-nums">{qtyCount}</td>
                                <td className="px-3 py-2 text-right font-bold tabular-nums">QAR {totalAmt.toFixed(2)}</td>
                                <td className="px-3 py-2 text-right text-emerald-600 tabular-nums">QAR {paidAmt.toFixed(2)}</td>
                                <td className="px-3 py-2 text-right font-black text-rose-600 tabular-nums">QAR {balAmt.toFixed(2)}</td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full min-w-[660px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('Invoice / Date')}</th>
                          <th className="px-3 py-2 text-left">{t('Store')}</th>
                          <th className="px-3 py-2 text-right">{t('Qty')}</th>
                          <th className="px-3 py-2 text-right">{t('Bill Amt')}</th>
                          <th className="px-3 py-2 text-right">{t('Paid')}</th>
                          <th className="px-3 py-2 text-right">{t('Remaining')}</th>
                          <th className="px-3 py-2 text-right">{t('Action')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {scopedStoreBills.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                              {t('No store ledger purchase bills added yet.')}
                            </td>
                          </tr>
                        ) : (
                          scopedStoreBills.map((b: StorePurchaseBill) => (
                            <tr key={b.id} className={b.status === 'cancelled' ? 'opacity-60' : ''}>
                              <td className="px-3 py-2"><div className="font-mono font-bold">{b.invoiceNumber}</div><div className="text-[10px] text-slate-400">{b.purchaseDate}</div></td>
                              <td className="px-3 py-2 font-bold">{b.storeName}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{b.totalQuantity}</td>
                              <td className="px-3 py-2 text-right font-bold tabular-nums">QAR {b.billAmount.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right text-emerald-600 tabular-nums">QAR {b.paidAmount.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right font-black text-rose-600 tabular-nums">QAR {b.remainingBalance.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right">
                                {b.status !== 'cancelled' && (
                                  <button
                                    type="button"
                                    onClick={() => setCancelTarget({ kind: 'store_purchase', id: b.id, ref: b.invoiceNumber, summary: `${b.storeName} • QAR ${b.billAmount.toFixed(2)}` })}
                                    className="px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold"
                                  >
                                    {t('Cancel')}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 12: STORE LEDGER */}
          {/* ============================================================== */}
          {activeModule === 'store_ledger' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold">{t('Store Accounting Ledger')}</h2>
                  <p className="text-xs text-slate-500">{t('Opening Balance')} + {t('Total Purchase Bills')} − {t('Actual Store Payments')} = {t('Remaining Payable')}</p>
                </div>
                {scopedStoreAccounts.length > 0 && (
                  <select value={selectedStoreId || activeStoreAccount?.id || ''} onChange={(e) => setSelectedStoreId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold">
                    {scopedStoreAccounts.map((s) => <option key={s.id} value={s.id}>{s.storeName}</option>)}
                  </select>
                )}
              </div>
              {activeStoreLedger ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Opening Balance')}</div><div className="text-base font-black tabular-nums">QAR {activeStoreLedger.openingBalance.toFixed(2)}</div></div>
                    <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30"><div>{t('Total Purchase Bills')}</div><div className="text-base font-black text-purple-700 dark:text-purple-400 tabular-nums">QAR {activeStoreLedger.totalPurchaseBills.toFixed(2)}</div></div>
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30"><div>{t('Actual Store Payments')}</div><div className="text-base font-black text-emerald-700 tabular-nums">QAR {activeStoreLedger.totalActualStorePayments.toFixed(2)}</div></div>
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30"><div>{t('Remaining Payable')}</div><div className="text-base font-black text-rose-700 tabular-nums">QAR {activeStoreLedger.remainingPayable.toFixed(2)}</div></div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[660px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800">
                        <tr>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Date')}</th>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Ref #')}</th>
                          <th className="px-3 py-2 text-left">{t('Description')}</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">{t('Purchase (+)')}</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">{t('Payment (−)')}</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">{t('Running Payable')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeStoreLedger.rows.map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 tabular-nums whitespace-nowrap">{r.date}</td>
                            <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">{r.refNumber}</td>
                            <td className="px-3 py-2">{r.description}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-purple-700 dark:text-purple-400 font-bold whitespace-nowrap">{r.purchaseDebit > 0 ? `QAR ${r.purchaseDebit.toFixed(2)}` : '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-emerald-700 font-bold whitespace-nowrap">{r.paymentCredit > 0 ? `QAR ${r.paymentCredit.toFixed(2)}` : '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums font-black whitespace-nowrap">QAR {r.runningBalance.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-3 text-xs">
                  <p className="text-slate-600 dark:text-slate-300 font-semibold">{t('No Store Account found yet. Create a Store Account to view your Store Ledger.')}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={!canManageStore}
                      onClick={handleQuickCreateMainStore}
                      className="px-4 py-2 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold inline-flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-4 h-4" /> {t('Quick Create Main Store Account')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveModule('store_accounts')}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold"
                    >
                      {t('Open Store Account Mgmt')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 13 & 14: WEEKLY & MONTHLY SETTLEMENT */}
          {/* ============================================================== */}
          {(activeModule === 'weekly_settlement' || activeModule === 'monthly_settlement') && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold">
                      {activeModule === 'weekly_settlement' ? t('Weekly Store Settlement & Receipt Reconciliation') : t('Monthly Store Settlement Summary')}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {t('Reconcile Store Receipt with Store Ledger. Differences are never auto-adjusted.')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {scopedStoreAccounts.length > 0 && (
                      <select value={selectedStoreId || activeStoreAccount?.id || ''} onChange={(e) => setSelectedStoreId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 font-bold">
                        {scopedStoreAccounts.map((s) => <option key={s.id} value={s.id}>{s.storeName}</option>)}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        const start = new Date();
                        start.setDate(now.getDate() - 6);
                        setSettleStart(getQatarDateTimeParts(start.toISOString()).date);
                        setSettleEnd(getQatarDateTimeParts(now.toISOString()).date);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold text-[11px]"
                    >
                      {t('7 Days')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const today = getQatarDateTimeParts().date;
                        setSettleStart(`${today.slice(0, 7)}-01`);
                        setSettleEnd(today);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold text-[11px]"
                    >
                      {t('This Month')}
                    </button>
                    <input type="date" value={settleStart} onChange={(e) => setSettleStart(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1" />
                    <span>→</span>
                    <input type="date" value={settleEnd} onChange={(e) => setSettleEnd(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1" />
                  </div>
                </div>

                {settlementPreview && activeStoreAccount ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Previous Outstanding')}</div><div className="text-base font-black tabular-nums">QAR {settlementPreview.previousOutstanding.toFixed(2)}</div></div>
                      <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30"><div>{t('Period Purchase Bills')}</div><div className="text-base font-black text-purple-700 dark:text-purple-400 tabular-nums">QAR {settlementPreview.periodPurchaseBills.toFixed(2)}</div></div>
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30"><div>{t('Actual Store Payments')}</div><div className="text-base font-black text-emerald-700 tabular-nums">QAR {settlementPreview.actualStorePayments.toFixed(2)}</div></div>
                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30"><div>{t('Current Outstanding')}</div><div className="text-base font-black text-rose-700 tabular-nums">QAR {settlementPreview.currentOutstanding.toFixed(2)}</div></div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                        <div className="font-bold text-slate-600 dark:text-slate-300">{t('Branch Cash Reference (Informational — Not Deducted)')}</div>
                        <div className="flex justify-between"><span>{t('Driver Collected')} ({settleStart}–{settleEnd}):</span><strong className="tabular-nums">QAR {settlementPreview.periodCashCollection.toFixed(2)}</strong></div>
                        <div className="flex justify-between"><span>{t('Supervisor Confirmed Cash:')}</span><strong className="tabular-nums">QAR {settlementPreview.supervisorReceivedCash.toFixed(2)}</strong></div>
                        <div className="flex justify-between"><span>{t('Daily Vouchers Issued:')}</span><strong>{settlementPreview.voucherNumbers.length}</strong></div>
                      </div>

                      <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                        <div className="font-bold">{t('Store Receipt Matching (Zero Auto-Adjustment)')}</div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" value={settleReceiptNo} onChange={(e) => setSettleReceiptNo(e.target.value)} placeholder="Store Receipt #" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5" />
                          <input type="number" step="0.01" value={settleReceiptAmt} onChange={(e) => setSettleReceiptAmt(e.target.value)} placeholder={t('Amount (QAR)')} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-bold" />
                        </div>
                        {settlementPreview.hasDiscrepancy && (
                          <div className="rounded-lg bg-rose-50 border border-rose-300 p-2 text-rose-800 space-y-1.5">
                            <div className="font-bold flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" /> {t('Receipt Diff')}: QAR {settlementPreview.receiptDifference.toFixed(2)}
                            </div>
                            <input
                              type="text"
                              value={settleDiffRemarks}
                              onChange={(e) => setSettleDiffRemarks(e.target.value)}
                              placeholder={t('Remarks')}
                              className="w-full rounded border border-rose-300 bg-white px-2 py-1 text-slate-900"
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSaveSettlement(activeModule === 'weekly_settlement' ? 'weekly' : 'monthly')}
                          className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                        >
                          {t('Confirm')} — {activeModule === 'weekly_settlement' ? pt('sup_mod_weekly_settlement') : pt('sup_mod_monthly_settlement')}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-3 text-xs">
                    <p className="text-slate-600 dark:text-slate-300 font-semibold">
                      {t('No Store Account created yet. Create a Store Account to run Weekly & Monthly Settlement reconciliation.')}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={!canManageStore}
                        onClick={handleQuickCreateMainStore}
                        className="px-4 py-2 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold inline-flex items-center gap-1.5"
                      >
                        <PlusCircle className="w-4 h-4" /> {t('Quick Create Main Store Account')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveModule('store_accounts')}
                        className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-bold"
                      >
                        {t('Open Store Account Mgmt')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {scopedSettlements.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-extrabold text-sm">{t('Saved Settlements')} ({scopedSettlements.length})</div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('Ref # / Type')}</th>
                          <th className="px-3 py-2 text-left">{t('Period')}</th>
                          <th className="px-3 py-2 text-left">{t('Store')}</th>
                          <th className="px-3 py-2 text-right">{t('Purchases')}</th>
                          <th className="px-3 py-2 text-right">{t('Actual Paid')}</th>
                          <th className="px-3 py-2 text-right">{t('Outstanding')}</th>
                          <th className="px-3 py-2 text-right">{t('Receipt Diff')}</th>
                          <th className="px-3 py-2 text-center">{t('Status')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {scopedSettlements.map((st) => (
                          <tr key={st.id}>
                            <td className="px-3 py-2 font-mono font-bold">{st.settlementNumber} ({st.periodType})</td>
                            <td className="px-3 py-2 tabular-nums">{st.periodStart} → {st.periodEnd}</td>
                            <td className="px-3 py-2 font-bold">{st.storeName}</td>
                            <td className="px-3 py-2 text-right tabular-nums">QAR {st.periodPurchaseBills.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right text-emerald-600 font-bold tabular-nums">QAR {st.actualStorePayments.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right font-black tabular-nums">QAR {st.currentOutstanding.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right font-bold text-rose-600 tabular-nums">QAR {st.receiptDifference.toFixed(2)}</td>
                            <td className="px-3 py-2 text-center uppercase text-[10px] font-bold">{t(st.status)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 15: BRANCH STOCK CHECKING (PERMISSION GATED) */}
          {/* ============================================================== */}
          {activeModule === 'stock_checking' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
              {!canViewStock ? (
                <div className="rounded-xl bg-rose-50 border border-rose-300 p-4 text-xs text-rose-800 font-bold flex items-center gap-2">
                  <Lock className="w-5 h-5" /> {t('Access Denied: Admin has not enabled Branch Stock Checking permission for your account.')}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-extrabold">{t('Branch Stock Checking')} ({stockRows.length})</h2>
                        <span className="px-2 py-0.5 rounded-md bg-[#FCE7EF] dark:bg-rose-900/40 text-[#0F766E] dark:text-rose-200 border border-[#E2AFC3] dark:border-rose-700/60 text-[11px] font-extrabold">
                          {effectiveStockBranchId === 'ALL'
                            ? t('All Authorized Branches')
                            : activeStockBranch?.shopName || activeStockBranch?.name || t('Selected Branch')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        <strong>{canEditStock ? t('Stock Edit Allowed') : t('Read-Only Stock View')}</strong>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <div className="inline-flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#8E335C] dark:text-rose-300 shrink-0" />
                        <select
                          value={effectiveStockBranchId}
                          onChange={(e) => setStockSelectedBranchId(e.target.value)}
                          aria-label={t('Select Branch')}
                          className="rounded-lg border border-[#E6B8C8] dark:border-rose-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#C06C92]"
                        >
                          {branchScope.canSelectAll && (
                            <option value="ALL">{t('All Authorized Branches')}</option>
                          )}
                          {authorizedBranches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.shopName || b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={stockSearch}
                        onChange={(e) => setStockSearch(e.target.value)}
                        placeholder={t('Search product / barcode...')}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5"
                      />
                      <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                        <input type="checkbox" checked={stockOnlyLow} onChange={(e) => setStockOnlyLow(e.target.checked)} />
                        {t('Low Stock Only')}
                      </label>
                    </div>
                  </div>
                  <div className="overflow-auto max-h-[62vh]">
                    <table className="w-full min-w-[700px] text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('Branch')}</th>
                          <th className="px-3 py-2 text-left">{t('Product Name')}</th>
                          <th className="px-3 py-2 text-left">{t('Code / Barcode')}</th>
                          <th className="px-3 py-2 text-right">{t('Available')}</th>
                          <th className="px-3 py-2 text-right">{t('Sold')}</th>
                          <th className="px-3 py-2 text-right">{t('Current')}</th>
                          <th className="px-3 py-2 text-right">{t('Difference')}</th>
                          <th className="px-3 py-2 text-center">{t('Alert')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {stockRows.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                              {t('No stock items found for this branch filter.')}
                            </td>
                          </tr>
                        ) : (
                          stockRows.slice(0, 200).map((r) => (
                            <tr key={r.id}>
                              <td className="px-3 py-2 font-semibold">{r.branchName}</td>
                              <td className="px-3 py-2 font-bold">{r.productName}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{r.barcode || r.itemCode}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{r.availableStock}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{r.soldQuantity}</td>
                              <td className="px-3 py-2 text-right font-extrabold tabular-nums">{r.currentStock}</td>
                              <td className={`px-3 py-2 text-right font-bold tabular-nums ${r.stockDifference < 0 ? 'text-rose-600' : r.stockDifference > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                {r.lastPhysicalCount !== null ? r.stockDifference : '—'}
                              </td>
                              <td className="px-3 py-2 text-center">
                                {r.isLowStock ? (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">LOW</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">OK</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 16: APPROVAL MANAGEMENT */}
          {/* ============================================================== */}
          {activeModule === 'approvals' && (
            <div className="space-y-4">
              {totalOpenCashEntriesCount > 0 && (
                <div className="rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-purple-900 dark:text-purple-200">
                    <ClipboardCheck className="w-4 h-4 text-purple-600 shrink-0" />
                    <span>
                      <strong>{totalOpenCashEntriesCount}</strong> {t('received cash entries')} (
                      <strong className="tabular-nums">QAR {totalOpenCashAmount.toFixed(2)}</strong>){' '}
                      {t('are ready to close into Official Cash Vouchers.')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModule('branch_voucher_closing')}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-extrabold inline-flex items-center gap-1"
                  >
                    <Receipt className="w-3.5 h-3.5" /> {t('Open Voucher Closing')}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                  <h2 className="text-sm font-extrabold">{t('Pending Daily Cash Closing Approvals')} ({pendingClosingApprovals.length})</h2>
                  {pendingClosingApprovals.length === 0 ? (
                    <p className="text-xs text-slate-400">{t('No Pending Cash Closing right now.')}</p>
                  ) : (
                    pendingClosingApprovals.map((r) => {
                      const atmNet = roundMoney(Number(r.cardSalesNet ?? r.cardSalesTotal ?? 0));
                      const dpTotal = roundMoney(Number(r.bankSalesTotal ?? 0) + Number(r.customerPayments ?? 0));
                      return (
                        <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-bold">{r.branchName || erpStore.getBranchName(r.branchId)} • {r.date}</div>
                            <div className="text-slate-500">
                              {t('Cash')}: QAR {Number(r.actualCountedCash ?? 0).toFixed(2)} • {t('ATM / Card')}: {atmNet.toFixed(2)} • {t('DP / Bank')}: {dpTotal.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">{r.closedBy}</div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openClosingSlipForRecord(r)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5" /> {t('Closing Slip')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  erpStore.approveDailyCash(r.id, currentUser.name, currentUser.role);
                                  showToast('ok', `Approved ${r.date} closing`);
                                } catch (err) {
                                  showToast('err', err instanceof Error ? err.message : 'Approval failed');
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                            >
                              {t('Approve')}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
                  <h2 className="text-sm font-extrabold">{t('Pending Driver Cash Handovers')} ({pendingHandovers.length})</h2>
                  {pendingHandovers.length === 0 ? (
                    <p className="text-xs text-slate-400">{t('No Pending Handover right now.')}</p>
                  ) : (
                    pendingHandovers.map((c) => {
                      const bd = resolveClosingPaymentBreakdown(c, erpStore.dailyCashRecords);
                      return (
                        <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-bold">{c.branchName} • {c.closingRefNumber}</div>
                            <div className="text-slate-500">
                              {t('Driver:')} {c.driverName} • {t('Cash')}: QAR {c.driverReceivedAmount.toFixed(2)} • {t('ATM / Card')}: {bd.atmNet.toFixed(2)} • {t('DP / Bank')}: {bd.dpTotal.toFixed(2)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openClosingSlipForCollection(c)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold inline-flex items-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5" /> {t('Closing Slip')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReceivingColId(c.id);
                                setActiveModule('supervisor_receiving');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold"
                            >
                              {t('Verify & Confirm')}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {recentApprovedClosings.length > 0 && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5">
                  <h2 className="text-sm font-extrabold">{t('Recent Approved Closings')} ({recentApprovedClosings.length})</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    {recentApprovedClosings.map((r) => (
                      <div key={r.id} className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold truncate">{r.branchName || erpStore.getBranchName(r.branchId)} • {r.date}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {t('Cash')}: QAR {Number(r.actualCountedCash ?? 0).toFixed(2)} • {t('Approved by')} {r.approvedBy || 'Admin'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openClosingSlipForRecord(r)}
                          className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-800 text-white text-[10px] font-bold shrink-0"
                        >
                          {t('Slip')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 17: NOTIFICATIONS (CLEAR STEP BADGES & 1-TAP ACTIONS) */}
          {/* ============================================================== */}
          {activeModule === 'notifications' && (() => {
            const classifyNotif = (n: (typeof myNotifications)[number]) => {
              const titleLower = String(n.title || '').toLowerCase();
              const rawAmt = Number(n.amount || 0);

              if (isCashVoucherNotification(n)) {
                const matchedVoucher = findAuthorizedCashVoucherForNotification(n, scopeUser);
                return {
                  group: 'voucher' as const,
                  isActionable: false,
                  badge: t('Step 5 • Voucher Ready'),
                  badgeCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
                  borderCls: 'border-l-4 border-l-emerald-500',
                  actionLabel: matchedVoucher ? t('Open / Print Voucher') : t('View Vouchers'),
                  actionCls: 'bg-emerald-600 hover:bg-emerald-700 text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    if (matchedVoucher) {
                      setPreviewTemplate('official_bilingual');
                      setPreviewVoucher(matchedVoucher);
                    } else {
                      setActiveModule('daily_vouchers');
                    }
                  },
                };
              }

              if (isCashReceivedNotification(n)) {
                const matchedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
                return {
                  group: 'voucher' as const,
                  isActionable: true,
                  badge: t('Step 4 • Ready for Voucher'),
                  badgeCls: 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200',
                  borderCls: 'border-l-4 border-l-purple-500',
                  actionLabel: t('Create Voucher Now'),
                  actionCls: 'bg-purple-600 hover:bg-purple-700 text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    const targetBr = matchedCol?.branchId || n.branchId;
                    if (targetBr) setClosingVoucherBranchId(resolveCanonBranch(targetBr));
                    setActiveModule('branch_voucher_closing');
                  },
                };
              }

              if (isHandoverPendingNotification(n)) {
                const matchedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
                return {
                  group: 'action' as const,
                  isActionable: true,
                  badge: t('Step 3 • Confirm Cash'),
                  badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
                  borderCls: 'border-l-4 border-l-amber-500',
                  actionLabel: t('Receive Cash Now'),
                  actionCls: 'bg-amber-600 hover:bg-amber-700 text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    if (matchedCol) setReceivingColId(matchedCol.id);
                    else if (n.targetRecordId) setReceivingColId(n.targetRecordId);
                    setActiveModule('supervisor_receiving');
                  },
                };
              }

              if (isDriverCollectedNotification(n)) {
                return {
                  group: 'closing' as const,
                  isActionable: false,
                  badge: t('Step 2 • Driver Collected'),
                  badgeCls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
                  borderCls: 'border-l-4 border-l-blue-500',
                  actionLabel: t('View Collection'),
                  actionCls: 'bg-blue-600 hover:bg-blue-700 text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    setActiveModule('driver_collection');
                  },
                };
              }

              if (isClosingNotification(n)) {
                const linkedClosing = erpStore.dailyCashRecords.find(
                  (r) => r.id === n.targetRecordId || (n.relatedRequestId && r.driverCollectionId === n.relatedRequestId),
                );
                const linkedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
                const isClosingApproved =
                  titleLower.includes('approved') ||
                  n.actionStatus === 'accepted' ||
                  n.actionStatus === 'confirmed' ||
                  n.currentStatus === 'APPROVED' ||
                  linkedClosing?.ownerApprovalStatus === 'approved' ||
                  linkedCol?.status === 'supervisor_received' ||
                  linkedCol?.status === 'completed';
                const canDirectApprove = !isClosingApproved && Boolean(linkedClosing && linkedClosing.status !== 'pending');
                return {
                  group: 'closing' as const,
                  isActionable: !isClosingApproved,
                  badge: isClosingApproved ? t('Closing Approved') : t('Step 1 • Cash Closing'),
                  badgeCls: isClosingApproved
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                    : 'bg-[#FCE7EF] text-[#0F766E] dark:bg-rose-900/50 dark:text-rose-200',
                  borderCls: isClosingApproved ? 'border-l-4 border-l-emerald-500' : 'border-l-4 border-l-[#8E335C]',
                  actionLabel: isClosingApproved ? t('View Closings') : canDirectApprove ? t('Approve') : t('Review / Approve'),
                  actionCls: isClosingApproved
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-[#8E335C] hover:bg-[#78284C] text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    if (canDirectApprove && linkedClosing) {
                      try {
                        erpStore.approveDailyCash(linkedClosing.id, currentUser.name, currentUser.role);
                        showToast('ok', `Closing ${linkedClosing.date} approved!`);
                      } catch (err) {
                        showToast('err', err instanceof Error ? err.message : 'Approve failed');
                        setActiveModule('approvals');
                      }
                      return;
                    }
                    setActiveModule(isClosingApproved ? 'daily_cash_closing' : 'approvals');
                  },
                };
              }

              if (n.targetModule === 'stock_checking') {
                return {
                  group: 'all' as const,
                  isActionable: !isNotifRead(n),
                  badge: t('Stock Check'),
                  badgeCls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200',
                  borderCls: 'border-l-4 border-l-orange-500',
                  actionLabel: t('Open Stock Check'),
                  actionCls: 'bg-orange-600 hover:bg-orange-700 text-white',
                  amount: rawAmt,
                  onAction: () => {
                    void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                    setActiveModule('stock_checking');
                  },
                };
              }

              return {
                group: 'all' as const,
                isActionable: !isNotifRead(n),
                badge: t('Update'),
                badgeCls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                borderCls: 'border-l-4 border-l-slate-400',
                actionLabel: t('Mark Read'),
                actionCls: 'bg-slate-600 hover:bg-slate-700 text-white',
                amount: rawAmt,
                onAction: () => void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id),
              };
            };

            const enriched = myNotifications.slice(0, 50).map((n) => ({ n, meta: classifyNotif(n) }));
            const filtered = enriched.filter(({ n, meta }) => {
              if (notifFilter === 'action') return !isNotifRead(n) || meta.isActionable;
              if (notifFilter === 'voucher') return meta.group === 'voucher';
              if (notifFilter === 'closing') return meta.group === 'closing';
              return true;
            });

            return (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[#8E335C] dark:text-rose-300" />
                      {t('Real-Time Notifications')} ({myNotifications.length})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {t('Tap any button below to directly receive cash, create a voucher, or open a slip.')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {totalOpenCashEntriesCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveModule('branch_voucher_closing')}
                        className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> {t('Create Voucher')} ({totalOpenCashEntriesCount})
                      </button>
                    )}
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void erpStore.markAllNotificationsReadForUser(currentUser)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white text-xs font-bold"
                      >
                        {t('Mark All Read')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (canGoBack ? handleNavBack() : setActiveModule('dashboard'))}
                      aria-label={t('Close')}
                      title={t('Close')}
                      className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-rose-950/60 flex items-center justify-center border border-slate-200 dark:border-slate-700 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Simple Filter Bar */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2.5 text-xs">
                  {([
                    { id: 'all', label: `${t('All')} (${enriched.length})` },
                    { id: 'action', label: `${t('Action Needed')} (${enriched.filter((x) => !isNotifRead(x.n) || x.meta.isActionable).length})` },
                    { id: 'voucher', label: `${t('Cash & Vouchers')} (${enriched.filter((x) => x.meta.group === 'voucher').length})` },
                    { id: 'closing', label: `${t('Closings')} (${enriched.filter((x) => x.meta.group === 'closing').length})` },
                  ] as const).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNotifFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-lg border font-bold transition-colors ${
                        notifFilter === tab.id
                          ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                          : 'border-transparent bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  {filtered.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">{t('No notifications in this filter.')}</p>
                  ) : (
                    filtered.map(({ n, meta }) => (
                      <div
                        key={n.id}
                        className={`rounded-xl border p-3 text-xs transition-colors ${meta.borderCls} ${
                          isNotifRead(n)
                            ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                            : 'border-[#E6B8C8] dark:border-rose-800 bg-[#FFF9FB] dark:bg-rose-950/25'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${meta.badgeCls}`}>
                              {meta.badge}
                            </span>
                            {!isNotifRead(n) && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-black uppercase">
                                {t('NEW')}
                              </span>
                            )}
                            {meta.amount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[10.5px] font-black tabular-nums">
                                QAR {meta.amount.toFixed(2)}
                              </span>
                            )}
                          </div>
                          <span className="text-[10.5px] text-slate-400 whitespace-nowrap tabular-nums">
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="font-extrabold text-slate-900 dark:text-white leading-snug">
                          {formatNotificationTitle(n.title, activeLang)}
                        </div>
                        <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                          {formatNotificationText(n.message, activeLang)}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                          {!isNotifRead(n) && (
                            <button
                              type="button"
                              onClick={() => void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                            >
                              {t('Mark Read')}
                            </button>
                          )}
                          {meta.actionLabel && (
                            <button
                              type="button"
                              onClick={meta.onAction}
                              className={`px-3 py-1 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 shadow-sm ${meta.actionCls}`}
                            >
                              {meta.actionLabel} <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()}

          {/* ============================================================== */}
          {/* MODULE 18: TRANSACTION HISTORY & AUDIT TRAIL */}
          {/* ============================================================== */}
          {activeModule === 'transaction_history' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
              <h2 className="text-sm font-extrabold">{t('Complete Portal Activity & Edit/Cancel Audit History')} ({scopedActivities.length})</h2>
              <div className="space-y-2 text-xs">
                {scopedActivities.length === 0 ? (
                  <p className="text-slate-400 py-6 text-center">{t('No live activity recorded yet.')}</p>
                ) : (
                  scopedActivities.map((act) => (
                    <div key={act.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{formatNotificationTitle(act.title, activeLang)}</div>
                        <div className="text-slate-500">{formatNotificationText(act.description, activeLang)}</div>
                      </div>
                      <div className="text-right text-[11px] text-slate-500">
                        <div className="font-bold text-slate-700 dark:text-slate-300">{act.actorName} ({act.actorRole})</div>
                        <div className="tabular-nums">{new Date(act.timestamp).toLocaleString()}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 19: REPORTS */}
          {/* ============================================================== */}
          {activeModule === 'reports' && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold">{t('Supervisor & Store Management Reports')}</h2>
                  <p className="text-xs text-slate-500">{t('Export full daily/branch collection & voucher history to Excel or print.')}</p>
                </div>
                <button type="button" onClick={handleExportMasterExcel} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
                  <FileSpreadsheet className="w-4 h-4" /> {t('Export Full Excel Workbook')}
                </button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Total Closings')}</div><div className="text-lg font-black tabular-nums">{scopedCollections.length}</div></div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Vouchers Issued')}</div><div className="text-lg font-black text-blue-600 tabular-nums">{scopedVouchers.length}</div></div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Store Payments')}</div><div className="text-lg font-black text-emerald-600 tabular-nums">{scopedStorePayments.length}</div></div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800"><div>{t('Purchase Bills')}</div><div className="text-lg font-black text-purple-600 tabular-nums">{scopedStoreBills.length}</div></div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 20: SETTINGS */}
          {/* ============================================================== */}
          {activeModule === 'settings' && (
            <div className="space-y-4">
              {/* Store Profile & Voucher Branding Settings */}
              <form
                onSubmit={handleSaveStoreProfile}
                data-store-profile-settings="true"
                className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E6B8C8] dark:border-rose-900/50 p-4 shadow-sm space-y-4 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="text-sm font-extrabold flex items-center gap-2 text-[#0F766E] dark:text-rose-200">
                      <Store className="w-4 h-4 text-[#8E335C] dark:text-rose-300" /> {t('Store Profile & Voucher Branding')}
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('Configure your Store Name, Arabic Name, Logo, Mobile Number, Address, CR No., and Supervisor Name for all Cash Receipt Vouchers and prints.')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {storeProfileDirty && (
                      <span className="px-2 py-1 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-[10.5px] font-bold">
                        {t('Unsaved changes')}
                      </span>
                    )}
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8E335C] hover:bg-[#78284C] text-white font-extrabold text-xs shadow-sm transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" /> {t('Save Store Profile')}
                    </button>
                  </div>
                </div>

                {/* Live Bilingual Voucher Header Preview */}
                <div className="rounded-xl border-2 border-[#9E0B57]/40 bg-pink-50/40 dark:bg-slate-950/60 p-3">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#9E0B57] dark:text-pink-300 mb-2">
                    {t('Live Cash Voucher Header Preview')}
                  </div>
                  <div className="bg-white rounded-lg border border-[#9E0B57] p-3 text-[#9E0B57] grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                    <div>
                      <div className="text-sm font-extrabold uppercase leading-tight">
                        {liveSettingsPreviewHeader.shopEn}
                      </div>
                      {liveSettingsPreviewHeader.subtitleEn && (
                        <div className="text-[10px] font-semibold">{liveSettingsPreviewHeader.subtitleEn}</div>
                      )}
                      <div className="mt-1 text-[10px] leading-snug space-y-0.5">
                        {liveSettingsPreviewHeader.phone && <div>Mob.: {liveSettingsPreviewHeader.phone}</div>}
                        {liveSettingsPreviewHeader.address && <div>{liveSettingsPreviewHeader.address}</div>}
                        {liveSettingsPreviewHeader.crNumber && <div>CR No.: {liveSettingsPreviewHeader.crNumber}</div>}
                        {liveSettingsPreviewHeader.supervisorName && (
                          <div>Supervisor: <strong className="text-slate-900">{liveSettingsPreviewHeader.supervisorName}</strong></div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-center text-center">
                      {liveSettingsPreviewHeader.logoUrl ? (
                        <img
                          src={liveSettingsPreviewHeader.logoUrl}
                          alt={liveSettingsPreviewHeader.shopEn}
                          className="max-h-12 max-w-[100px] object-contain"
                        />
                      ) : (
                        <div className="bg-[#9E0B57] text-white font-black text-base px-3 py-1.5 rounded tracking-wide">
                          {liveSettingsPreviewHeader.fallbackMonogram}
                        </div>
                      )}
                      {liveSettingsPreviewHeader.divisionAr && (
                        <div className="mt-1 text-xs font-extrabold" dir="rtl">{liveSettingsPreviewHeader.divisionAr}</div>
                      )}
                      {liveSettingsPreviewHeader.divisionEn && (
                        <div className="text-[10.5px] font-extrabold italic">{liveSettingsPreviewHeader.divisionEn}</div>
                      )}
                    </div>
                    <div className="text-right" dir="rtl">
                      <div className="text-sm font-extrabold leading-tight">
                        {liveSettingsPreviewHeader.shopAr || liveSettingsPreviewHeader.shopEn}
                      </div>
                      {liveSettingsPreviewHeader.subtitleAr && (
                        <div className="text-[10px] font-semibold">{liveSettingsPreviewHeader.subtitleAr}</div>
                      )}
                      <div className="mt-1 text-[10px] leading-snug space-y-0.5">
                        {liveSettingsPreviewHeader.phone && <div>جوال : {liveSettingsPreviewHeader.phone}</div>}
                        {liveSettingsPreviewHeader.address && <div>{liveSettingsPreviewHeader.address}</div>}
                        {liveSettingsPreviewHeader.crNumber && <div>س.ت رقم : {liveSettingsPreviewHeader.crNumber}</div>}
                        {liveSettingsPreviewHeader.supervisorName && (
                          <div>المشرف : <strong className="text-slate-900">{liveSettingsPreviewHeader.supervisorName}</strong></div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Store Logo Upload Row */}
                <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="w-20 h-16 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden p-1.5 shrink-0">
                    {storeProfileForm.supervisorStoreLogoUrl ? (
                      <img
                        src={storeProfileForm.supervisorStoreLogoUrl}
                        alt="Store Logo"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-[200px] space-y-1.5">
                    <div className="font-extrabold text-slate-800 dark:text-slate-100">
                      {t('Store Logo (Header & Cash Receipt Vouchers)')}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('Upload your PNG / JPG / WebP Store Logo. Replaces the default text badge on vouchers and portal header.')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white font-bold text-[11px] cursor-pointer shadow-sm">
                        <Upload className="w-3.5 h-3.5" />
                        {storeLogoUploading ? t('Processing...') : t('Upload Store Logo')}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          onChange={handleStoreLogoUpload}
                          className="hidden"
                        />
                      </label>
                      {storeProfileForm.supervisorStoreLogoUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setStoreProfileForm((prev) => ({ ...prev, supervisorStoreLogoUrl: '' }));
                            setStoreProfileDirty(true);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-[11px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> {t('Remove Logo')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Store Identity Form Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('Store Name (English)')}
                    </label>
                    <input
                      type="text"
                      value={storeProfileForm.supervisorStoreNameEn}
                      onChange={(e) => {
                        const v = e.target.value;
                        setStoreProfileForm((p) => ({
                          ...p,
                          supervisorStoreNameEn: v,
                          supervisorStoreNameAr: storeNameArManual
                            ? p.supervisorStoreNameAr
                            : v.trim()
                            ? autoTranslateText(v, 'ar')
                            : '',
                        }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder="e.g. MAGIC PHONE"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-semibold"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block font-bold text-slate-700 dark:text-slate-200">
                        {t('Store Name (Arabic)')}
                      </label>
                      {storeProfileForm.supervisorStoreNameEn.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            setStoreNameArManual(false);
                            setStoreProfileForm((p) => ({
                              ...p,
                              supervisorStoreNameAr: autoTranslateText(p.supervisorStoreNameEn, 'ar'),
                            }));
                            setStoreProfileDirty(true);
                          }}
                          className="text-[10px] font-bold text-[#0F766E] dark:text-rose-300 hover:underline"
                        >
                          {t('Auto Arabic')}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      dir="rtl"
                      value={storeProfileForm.supervisorStoreNameAr}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStoreNameArManual(val.trim().length > 0);
                        setStoreProfileForm((p) => ({ ...p, supervisorStoreNameAr: val }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder={t('Auto-fills Arabic from Store Name...')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('Supervisor Name')} <span className="font-normal text-slate-400">({t('Optional')})</span>
                    </label>
                    <input
                      type="text"
                      value={storeProfileForm.supervisorDefaultName}
                      onChange={(e) => {
                        setStoreProfileForm((p) => ({ ...p, supervisorDefaultName: e.target.value }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder={t('e.g. Store Supervisor Name')}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('Store Mobile / Phone Number')}
                    </label>
                    <input
                      type="text"
                      value={storeProfileForm.supervisorStorePhone}
                      onChange={(e) => {
                        setStoreProfileForm((p) => ({ ...p, supervisorStorePhone: e.target.value }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder="+974XXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('Store CR / Registration No.')}
                    </label>
                    <input
                      type="text"
                      value={storeProfileForm.supervisorStoreCrNumber}
                      onChange={(e) => {
                        setStoreProfileForm((p) => ({ ...p, supervisorStoreCrNumber: e.target.value }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder="e.g. 10984523/QAR"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('Store Address (Voucher Header)')}
                    </label>
                    <input
                      type="text"
                      value={storeProfileForm.supervisorBillAddress}
                      onChange={(e) => {
                        setStoreProfileForm((p) => ({ ...p, supervisorBillAddress: e.target.value }));
                        setStoreProfileDirty(true);
                      }}
                      placeholder="e.g. Doha, Main Store Building"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                    />
                  </div>
                </div>

                {/* Collapsible Optional Voucher Tagline & Logo Sub-text */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowOptionalVoucherLabels((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-[11.5px]">
                      {showOptionalVoucherLabels ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#8E335C] dark:text-rose-300" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#8E335C] dark:text-rose-300" />
                      )}
                      {t('Optional: Voucher Tagline & Text Below Logo')}
                    </span>
                    <span className="text-[10.5px] font-normal text-slate-500 dark:text-slate-400">
                      {t('Leave empty for a clean Store Name + Logo header')}
                    </span>
                  </button>
                  {showOptionalVoucherLabels && (
                    <div className="p-3.5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('Tagline prints right under Store Name; Logo Sub-text prints below your center logo on A4 Vouchers. Leave blank if not needed.')}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                            {t('Voucher Tagline (Under Store Name — English)')}
                          </label>
                          <input
                            type="text"
                            value={storeProfileForm.supervisorStoreSubtitleEn}
                            onChange={(e) => {
                              const v = e.target.value;
                              setStoreProfileForm((p) => ({
                                ...p,
                                supervisorStoreSubtitleEn: v,
                                supervisorStoreSubtitleAr: storeSubtitleArManual
                                  ? p.supervisorStoreSubtitleAr
                                  : v.trim()
                                  ? autoTranslateText(v, 'ar')
                                  : '',
                              }));
                              setStoreProfileDirty(true);
                            }}
                            placeholder="e.g. Mobiles, Accessories & Electronics"
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="block font-bold text-slate-700 dark:text-slate-200">
                              {t('Voucher Tagline (Arabic)')}
                            </label>
                            {storeProfileForm.supervisorStoreSubtitleEn.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStoreSubtitleArManual(false);
                                  setStoreProfileForm((p) => ({
                                    ...p,
                                    supervisorStoreSubtitleAr: autoTranslateText(p.supervisorStoreSubtitleEn, 'ar'),
                                  }));
                                  setStoreProfileDirty(true);
                                }}
                                className="text-[10px] font-bold text-[#0F766E] dark:text-rose-300 hover:underline"
                              >
                                {t('Auto Arabic')}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            dir="rtl"
                            value={storeProfileForm.supervisorStoreSubtitleAr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStoreSubtitleArManual(val.trim().length > 0);
                              setStoreProfileForm((p) => ({ ...p, supervisorStoreSubtitleAr: val }));
                              setStoreProfileDirty(true);
                            }}
                            placeholder={t('Auto-fills Arabic from Tagline...')}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1">
                            {t('Text Below Center Logo (English)')}
                          </label>
                          <input
                            type="text"
                            value={storeProfileForm.supervisorStoreDivisionEn}
                            onChange={(e) => {
                              const v = e.target.value;
                              setStoreProfileForm((p) => ({
                                ...p,
                                supervisorStoreDivisionEn: v,
                                supervisorStoreDivisionAr: storeDivisionArManual
                                  ? p.supervisorStoreDivisionAr
                                  : v.trim()
                                  ? autoTranslateText(v, 'ar')
                                  : '',
                              }));
                              setStoreProfileDirty(true);
                            }}
                            placeholder="e.g. Main Store / Cash Division"
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="block font-bold text-slate-700 dark:text-slate-200">
                              {t('Text Below Center Logo (Arabic)')}
                            </label>
                            {storeProfileForm.supervisorStoreDivisionEn.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  setStoreDivisionArManual(false);
                                  setStoreProfileForm((p) => ({
                                    ...p,
                                    supervisorStoreDivisionAr: autoTranslateText(p.supervisorStoreDivisionEn, 'ar'),
                                  }));
                                  setStoreProfileDirty(true);
                                }}
                                className="text-[10px] font-bold text-[#0F766E] dark:text-rose-300 hover:underline"
                              >
                                {t('Auto Arabic')}
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            dir="rtl"
                            value={storeProfileForm.supervisorStoreDivisionAr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStoreDivisionArManual(val.trim().length > 0);
                              setStoreProfileForm((p) => ({ ...p, supervisorStoreDivisionAr: val }));
                              setStoreProfileDirty(true);
                            }}
                            placeholder={t('Auto-fills Arabic from Logo Text...')}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5 text-xs">
                  <h2 className="text-sm font-extrabold flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-emerald-600" /> {t('Access & Security Policy')}</h2>
                  <div className="flex justify-between"><span>{t('Logged-in User:')}</span><strong>{currentUser.name} ({currentUser.role})</strong></div>
                  <div className="flex justify-between"><span>{t('Branch Access Mode:')}</span><strong className="uppercase text-[#0F766E] dark:text-rose-300">{branchScope.mode}</strong></div>
                  <div className="flex justify-between"><span>{t('Authorized Branches:')}</span><strong>{authorizedBranches.map((b) => b.name).join(', ')}</strong></div>
                  <div className="flex justify-between"><span>{t('Default Mode:')}</span><strong>{t('VIEW ONLY (Press F5 to Create)')}</strong></div>
                  <div className="flex justify-between"><span>{t('Edit Protection:')}</span><strong>{t('Logged-in User Password Required')}</strong></div>
                  <div className="flex justify-between"><span>{t('Cancel Protection:')}</span><strong>{t('Type CANCEL + Reason + Password')}</strong></div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="font-bold text-slate-700 dark:text-slate-200">{t('Display Language')}</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { code: 'en', label: 'English' },
                          { code: 'ar', label: 'العربية' },
                          { code: 'ne', label: 'नेपाली' },
                          { code: 'hi', label: 'हिन्दी' },
                        ] as Array<{ code: Language; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => handleSelectLanguage(opt.code)}
                          className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                            activeLang === opt.code
                              ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-2.5 text-xs">
                  <h2 className="text-sm font-extrabold flex items-center gap-2"><Printer className="w-4 h-4 text-blue-600" /> {t('Supported Printers & Shortcuts')}</h2>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                    <li>• <strong>Epson TM-U220</strong> — Direct Text-Only Cash Receipt Voucher (40-Col)</li>
                    <li>• <strong>Thermal POS</strong> — 58mm / 76mm / 80mm Bilingual Cash Receipts</li>
                    <li>• <strong>A4 / PDF</strong> — Official Bilingual Store Receipt (#9E0B57) &amp; Detailed Accounting Voucher</li>
                  </ul>
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-800"><strong>F5</strong> — {t('F5 New Entry')}</div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-800"><strong>F2</strong> — {t('Edit')}</div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-800"><strong>F8</strong> — {t('Print')}</div>
                    <div className="p-2 rounded bg-slate-50 dark:bg-slate-800"><strong>F3 / Esc</strong> — {pt('view_only_f5')}</div>
                  </div>
                </div>
              </div>

              <LanSyncSettingsPanel currentUser={currentUser} />
              <DailyExcelBackupPanel currentUser={currentUser} defaultTab="backup" />
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 21: SOFTWARE UPDATES */}
          {/* ============================================================== */}
          {activeModule === 'software_updates' && (
            <div className="max-w-5xl mx-auto">
              <DesktopUpdatesPanel currentUser={currentUser} />
            </div>
          )}

          {/* ============================================================== */}
          {/* MODULE 22: ABOUT SOFTWARE */}
          {/* ============================================================== */}
          {activeModule === 'about_me' && (
            <AboutMeView
              currentUser={currentUser}
              onBack={() => setActiveModule('dashboard')}
              activeBranchId={
                branchFilterMode === 'SINGLE'
                  ? selectedSingleBranchId || branchScope.allowedBranchIds[0] || ''
                  : branchFilterMode === 'MULTIPLE' && selectedMultiBranchIds.length === 1
                    ? selectedMultiBranchIds[0]
                    : 'ALL'
              }
              portalContext="supervisor"
            />
          )}
        </main>
      </div>

      {/* Password-Protected Edit Modal (Part 5) */}
      {editTarget && (
        <div className="fixed inset-0 z-[1180] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-amber-400/50 shadow-2xl overflow-hidden">
            <div className="bg-amber-600 text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold">{t('Password-Protected Record Edit')}</h3>
                <p className="text-[11px] text-amber-100">
                  {editTarget.kind === 'voucher' ? editTarget.record.voucherNumber : editTarget.record.paymentNumber}
                </p>
              </div>
              <button type="button" onClick={() => setEditTarget(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleConfirmPasswordEdit} className="p-5 space-y-3 text-xs">
              {editTarget.kind === 'store_payment' && (
                <div>
                  <label className="block font-bold mb-1">{t('Amount (QAR)')}</label>
                  <input type="number" step="0.01" required value={editAmount} onChange={(e) => setEditAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold" />
                </div>
              )}
              <div>
                <label className="block font-bold mb-1">{editTarget.kind === 'voucher' ? t('Cheque Number') : t('Ref #')}</label>
                <input type="text" value={editReceiptNo} onChange={(e) => setEditReceiptNo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">{t('Remarks / Settlement Note')}</label>
                <input type="text" value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">{t('Edit Reason *')}</label>
                <input type="text" required value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder={t('Edit Reason *')} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2" />
              </div>
              <div>
                <label className="block font-bold mb-1">{t('Logged-in User Password Required')} ({currentUser.name}) *</label>
                <input type="password" required value={editPassword} onChange={(e) => setEditPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2" />
              </div>
              {editError && <div className="p-2 rounded-lg bg-rose-50 text-rose-700 font-bold">{editError}</div>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 font-bold">{t('Cancel')}</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold">{t('Verify & Save Edit')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Strict CANCEL Confirmation Modal (Part 6) */}
      <StrictCancelRecordModal
        isOpen={Boolean(cancelTarget)}
        recordTypeLabel={
          cancelTarget?.kind === 'voucher'
            ? 'Daily Cash Voucher'
            : cancelTarget?.kind === 'store_payment'
            ? 'Store Payment'
            : 'Store Purchase Bill'
        }
        recordReference={cancelTarget?.ref || ''}
        recordSummary={cancelTarget?.summary}
        currentUser={currentUser}
        onCancelClose={() => setCancelTarget(null)}
        onConfirmedCancel={({ reason, password }) => {
          if (!cancelTarget) return;
          try {
            if (cancelTarget.kind === 'voucher') {
              const res = erpStore.cancelDailyCashVoucherStrict({
                voucherId: cancelTarget.id,
                confirmationWord: 'CANCEL',
                reason,
                password,
                actorUser: currentUser,
              });
              showToast('ok', `Voucher ${res.voucherNumber} marked CANCELLED (Audit & reversal preserved).`);
            } else if (cancelTarget.kind === 'store_payment') {
              const res = erpStore.cancelStorePaymentStrict({
                paymentId: cancelTarget.id,
                confirmationWord: 'CANCEL',
                reason,
                password,
                actorUser: currentUser,
              });
              showToast('ok', `Store Payment ${res.paymentNumber} marked CANCELLED.`);
            } else if (cancelTarget.kind === 'store_purchase') {
              const res = erpStore.cancelStorePurchaseBillStrict({
                billId: cancelTarget.id,
                confirmationWord: 'CANCEL',
                reason,
                password,
                actorUser: currentUser,
              });
              showToast('ok', `Purchase Bill ${res.invoiceNumber} marked CANCELLED.`);
            }
          } catch (err) {
            showToast('err', err instanceof Error ? err.message : 'Unable to cancel record.');
          }
        }}
      />

      {/* Full Daily Cash Closing Slip Modal (Cash, ATM/Card, DP/Bank, Credit/Udhar, Expenses, A4/Thermal Print) */}
      {closingSlipPayload && (
        <CashClosingPrintModal
          data={closingSlipPayload}
          currentUser={currentUser}
          onClose={() => setClosingSlipPayload(null)}
        />
      )}

      {/* Compact Toggleable Notification Popup Panel (Click Bell / X / Outside / Esc / Action to Close) */}
      {notifPanelOpen && (() => {
        const classifyPopupNotif = (n: (typeof myNotifications)[number]) => {
          const titleLower = String(n.title || '').toLowerCase();
          const rawAmt = Number(n.amount || 0);

          if (isCashVoucherNotification(n)) {
            const matchedVoucher = findAuthorizedCashVoucherForNotification(n, scopeUser);
            return {
              group: 'voucher' as const,
              isActionable: false,
              badge: t('Step 5 • Voucher Ready'),
              badgeCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
              borderCls: 'border-l-4 border-l-emerald-500',
              actionLabel: matchedVoucher ? t('Open / Print Voucher') : t('View Vouchers'),
              actionCls: 'bg-emerald-600 hover:bg-emerald-700 text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                if (matchedVoucher) {
                  setPreviewTemplate('official_bilingual');
                  setPreviewVoucher(matchedVoucher);
                } else {
                  setActiveModule('daily_vouchers');
                }
              },
            };
          }
          if (isCashReceivedNotification(n)) {
            const matchedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
            return {
              group: 'voucher' as const,
              isActionable: true,
              badge: t('Step 4 • Ready for Voucher'),
              badgeCls: 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200',
              borderCls: 'border-l-4 border-l-purple-500',
              actionLabel: t('Create Voucher Now'),
              actionCls: 'bg-purple-600 hover:bg-purple-700 text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                const targetBr = matchedCol?.branchId || n.branchId;
                if (targetBr) setClosingVoucherBranchId(resolveCanonBranch(targetBr));
                setActiveModule('branch_voucher_closing');
              },
            };
          }
          if (isHandoverPendingNotification(n)) {
            const matchedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
            return {
              group: 'action' as const,
              isActionable: true,
              badge: t('Step 3 • Confirm Cash'),
              badgeCls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200',
              borderCls: 'border-l-4 border-l-amber-500',
              actionLabel: t('Receive Cash Now'),
              actionCls: 'bg-amber-600 hover:bg-amber-700 text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                if (matchedCol) setReceivingColId(matchedCol.id);
                else if (n.targetRecordId) setReceivingColId(n.targetRecordId);
                setActiveModule('supervisor_receiving');
              },
            };
          }
          if (isDriverCollectedNotification(n)) {
            return {
              group: 'closing' as const,
              isActionable: false,
              badge: t('Step 2 • Driver Collected'),
              badgeCls: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200',
              borderCls: 'border-l-4 border-l-blue-500',
              actionLabel: t('View Collection'),
              actionCls: 'bg-blue-600 hover:bg-blue-700 text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                setActiveModule('driver_collection');
              },
            };
          }
          if (isClosingNotification(n)) {
            const linkedClosing = erpStore.dailyCashRecords.find(
              (r) => r.id === n.targetRecordId || (n.relatedRequestId && r.driverCollectionId === n.relatedRequestId),
            );
            const linkedCol = resolveBranchCashCollectionById(n.targetRecordId, n.relatedRequestId);
            const isClosingApproved =
              titleLower.includes('approved') ||
              n.actionStatus === 'accepted' ||
              n.actionStatus === 'confirmed' ||
              n.currentStatus === 'APPROVED' ||
              linkedClosing?.ownerApprovalStatus === 'approved' ||
              linkedCol?.status === 'supervisor_received' ||
              linkedCol?.status === 'completed';
            const canDirectApprove = !isClosingApproved && Boolean(linkedClosing && linkedClosing.status !== 'pending');
            return {
              group: 'closing' as const,
              isActionable: !isClosingApproved,
              badge: isClosingApproved ? t('Closing Approved') : t('Step 1 • Cash Closing'),
              badgeCls: isClosingApproved
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                : 'bg-[#FCE7EF] text-[#0F766E] dark:bg-rose-900/50 dark:text-rose-200',
              borderCls: isClosingApproved ? 'border-l-4 border-l-emerald-500' : 'border-l-4 border-l-[#8E335C]',
              actionLabel: isClosingApproved ? t('View Closings') : canDirectApprove ? t('Approve') : t('Review / Approve'),
              actionCls: isClosingApproved
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-[#8E335C] hover:bg-[#78284C] text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                if (canDirectApprove && linkedClosing) {
                  try {
                    erpStore.approveDailyCash(linkedClosing.id, currentUser.name, currentUser.role);
                    showToast('ok', `Closing ${linkedClosing.date} approved!`);
                  } catch (err) {
                    showToast('err', err instanceof Error ? err.message : 'Approve failed');
                    setActiveModule('approvals');
                  }
                  return;
                }
                setActiveModule(isClosingApproved ? 'daily_cash_closing' : 'approvals');
              },
            };
          }
          if (n.targetModule === 'stock_checking') {
            return {
              group: 'all' as const,
              isActionable: !isNotifRead(n),
              badge: t('Stock Check'),
              badgeCls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-200',
              borderCls: 'border-l-4 border-l-orange-500',
              actionLabel: t('Open Stock Check'),
              actionCls: 'bg-orange-600 hover:bg-orange-700 text-white',
              amount: rawAmt,
              onAction: () => {
                void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
                setNotifPanelOpen(false);
                setActiveModule('stock_checking');
              },
            };
          }
          return {
            group: 'all' as const,
            isActionable: !isNotifRead(n),
            badge: t('Update'),
            badgeCls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
            borderCls: 'border-l-4 border-l-slate-400',
            actionLabel: t('View Details'),
            actionCls: 'bg-slate-600 hover:bg-slate-700 text-white',
            amount: rawAmt,
            onAction: () => {
              void erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id);
              setNotifPanelOpen(false);
              setActiveModule('notifications');
            },
          };
        };

        const popupEnriched = myNotifications.slice(0, 30).map((n) => ({ n, meta: classifyPopupNotif(n) }));
        const popupFiltered = popupEnriched.filter(({ n, meta }) => {
          if (notifFilter === 'action') return !isNotifRead(n) || meta.isActionable;
          if (notifFilter === 'voucher') return meta.group === 'voucher';
          if (notifFilter === 'closing') return meta.group === 'closing';
          return true;
        });

        return (
          <>
            <div
              className="fixed inset-0 z-[54] bg-slate-950/25"
              onClick={() => setNotifPanelOpen(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-label={t('Real-Time Notifications')}
              className="fixed top-14 right-2 sm:right-4 z-[55] w-[calc(100vw-1rem)] max-w-md max-h-[78vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
            >
              {/* Popup Header with prominent X Close Button */}
              <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#FDF1F5] to-[#F8E2EB] dark:from-slate-800 dark:to-slate-900 text-[#0F766E] dark:text-rose-200 border-b border-[#E6B8C8] dark:border-slate-700 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className="w-4 h-4 text-[#8E335C] dark:text-rose-300 shrink-0" />
                  <span className="text-xs font-extrabold truncate">
                    {t('Real-Time Notifications')} ({myNotifications.length})
                  </span>
                  {unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void erpStore.markAllNotificationsReadForUser(currentUser)}
                      className="px-2 py-1 rounded-md bg-white/90 hover:bg-white text-[#0F766E] border border-[#E2AFC3] dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-100 dark:border-slate-600 text-[10.5px] font-bold"
                    >
                      {t('Mark All Read')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setNotifPanelOpen(false)}
                    aria-label={t('Close')}
                    title={t('Close')}
                    className="w-7 h-7 rounded-lg bg-white/90 hover:bg-rose-100 text-[#0F766E] hover:text-rose-700 border border-[#E2AFC3] dark:bg-slate-700 dark:hover:bg-rose-900/60 dark:text-slate-100 dark:border-slate-600 flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1 text-[11px] shrink-0">
                {([
                  { id: 'all', label: `${t('All')} (${popupEnriched.length})` },
                  { id: 'action', label: `${t('Action Needed')} (${popupEnriched.filter((x) => !isNotifRead(x.n) || x.meta.isActionable).length})` },
                  { id: 'voucher', label: `${t('Cash & Vouchers')} (${popupEnriched.filter((x) => x.meta.group === 'voucher').length})` },
                  { id: 'closing', label: `${t('Closings')} (${popupEnriched.filter((x) => x.meta.group === 'closing').length})` },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotifFilter(tab.id)}
                    className={`px-2 py-0.5 rounded-md border font-bold transition-colors ${
                      notifFilter === tab.id
                        ? 'bg-[#FCE7EF] text-[#0F766E] border-[#DFACC0] shadow-2xs dark:bg-rose-950/60 dark:text-rose-100 dark:border-rose-700'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Scrollable Notification List */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-2">
                {popupFiltered.length === 0 ? (
                  <p className="text-xs text-slate-400 py-8 text-center">{t('No notifications in this filter.')}</p>
                ) : (
                  popupFiltered.map(({ n, meta }) => (
                    <div
                      key={n.id}
                      onClick={meta.onAction}
                      className={`cursor-pointer rounded-xl border p-2.5 text-xs transition-colors hover:border-[#DFACC0] ${meta.borderCls} ${
                        isNotifRead(n)
                          ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                          : 'border-[#E6B8C8] dark:border-rose-800 bg-[#FFF9FB] dark:bg-rose-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${meta.badgeCls}`}>
                            {meta.badge}
                          </span>
                          {!isNotifRead(n) && (
                            <span className="px-1 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase">
                              {t('NEW')}
                            </span>
                          )}
                          {meta.amount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-black tabular-nums">
                              QAR {meta.amount.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <span className="text-[9.5px] text-slate-400 whitespace-nowrap tabular-nums">
                          {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="font-bold text-[11.5px] text-slate-900 dark:text-white leading-snug">
                        {formatNotificationTitle(n.title, activeLang)}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 leading-snug">
                        {formatNotificationText(n.message, activeLang)}
                      </p>
                      {meta.actionLabel && (
                        <div className="mt-2 flex justify-end">
                          <span className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold inline-flex items-center gap-1 shadow-sm ${meta.actionCls}`}>
                            {meta.actionLabel} <ArrowRight className="w-3 h-3" />
                          </span>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Footer */}
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setNotifPanelOpen(false);
                    setActiveModule('notifications');
                  }}
                  className="text-[#0F766E] dark:text-rose-300 font-bold hover:underline"
                >
                  {t('View All')} ({myNotifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotifPanelOpen(false)}
                  className="px-3 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 font-bold text-[11px] inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> {t('Close')}
                </button>
              </div>
            </div>
          </>
        );
      })()}

      {/* Full Completed / Combined Voucher & Linked Bills Detail Modal */}
      {activeDetailVoucher && (() => {
        const dv = activeDetailVoucher;
        const isCancelled = dv.approvalStatus === 'cancelled';
        const hasIncludedDetails = Boolean(dv.includedReceiveDetails && dv.includedReceiveDetails.length > 0);
        const linkedColsFallback = !hasIncludedDetails
          ? scopedCollections.filter(
              (c) =>
                c.id === dv.collectionId ||
                (dv.includedCollectionIds && dv.includedCollectionIds.includes(c.id)),
            )
          : [];
        const detailsTotal = hasIncludedDetails
          ? roundMoney(dv.includedReceiveDetails!.reduce((s, d) => s + roundMoney(d.amount), 0))
          : roundMoney(dv.supervisorReceivedAmount);

        return (
          <div
            className="fixed inset-0 z-[90] bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
            onClick={() => setDetailVoucher(null)}
          >
            <div
              className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
              onClick={(ev) => ev.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-5 py-3.5 bg-[#8E335C] text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Receipt className="w-4 h-4 shrink-0" />
                    <h3 className="text-sm sm:text-base font-black tracking-tight">
                      {dv.voucherNumber}
                    </h3>
                    <span className="text-[11px] font-mono bg-white/20 px-2 py-0.5 rounded">
                      No. {resolveVoucherSerialNumber(dv)}
                    </span>
                    <span
                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                        isCancelled ? 'bg-rose-200 text-rose-900' : 'bg-emerald-200 text-emerald-950'
                      }`}
                    >
                      {isCancelled ? t('CANCELLED') : t('COMPLETED')}
                    </span>
                  </div>
                  <div className="text-[11px] text-rose-100 mt-0.5">
                    {dv.branchName} • {dv.voucherDate} • {dv.voucherTime}
                    {(dv.includedReceiveDetails?.length || 0) > 1 && ` • ${t('Combined Voucher')}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailVoucher(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
                  aria-label="Close voucher details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
                {/* Summary Info Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">{t('Grand Total')}</div>
                    <div className="text-base font-black text-[#78284C] dark:text-rose-200 tabular-nums mt-0.5">
                      QAR {roundMoney(dv.supervisorReceivedAmount).toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">{t('Payment Mode')}</div>
                    <div className="text-sm font-extrabold uppercase text-slate-900 dark:text-white mt-0.5">
                      {dv.paymentMode.replace('_', ' ')}
                    </div>
                    {dv.chequeNumber && (
                      <div className="text-[10px] text-slate-500 font-mono">Chq: {dv.chequeNumber}</div>
                    )}
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">{t('Driver / Staff')}</div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
                      {dv.driverName || dv.salesmanName || '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
                    <div className="text-[10px] font-bold uppercase text-slate-500">{t('Supervisor')}</div>
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
                      {dv.supervisorName || '—'}
                    </div>
                  </div>
                </div>

                {/* Remarks / Settlement */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 bg-slate-50/70 dark:bg-slate-800/30">
                  <span className="font-bold text-slate-500 mr-2">{t('Remarks / Settlement:')}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {dv.remarks || dv.inSettlementOf || '—'}
                  </span>
                </div>

                {/* All Included Bills & Receipts Table */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                    <h4 className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-[#8E335C]" />
                      {t('Included Bills & Receipts')} (
                      {hasIncludedDetails ? dv.includedReceiveDetails!.length : linkedColsFallback.length || 1})
                    </h4>
                    <span className="text-[11px] font-bold text-[#78284C] dark:text-rose-200 tabular-nums">
                      {t('Sum:')} QAR {detailsTotal.toFixed(2)}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[660px] text-xs">
                      <thead className="bg-slate-50/60 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 text-left w-8">#</th>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Bill / Closing Ref')}</th>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Receipt Ref')}</th>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Date')}</th>
                          <th className="px-3 py-2 text-left whitespace-nowrap">{t('Driver / Salesman')}</th>
                          <th className="px-3 py-2 text-center whitespace-nowrap">{t('Mode')}</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">{t('Amount (QAR)')}</th>
                          <th className="px-3 py-2 text-right whitespace-nowrap">{t('Slip')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {hasIncludedDetails ? (
                          dv.includedReceiveDetails!.map((d, idx) => {
                            const matchedCol = scopedCollections.find(
                              (c) =>
                                c.closingRefNumber === d.closingRefNumber &&
                                resolveCanonBranch(c.branchId) === resolveCanonBranch(dv.branchId),
                            );
                            return (
                              <tr key={`${d.receiveRefNumber}_${idx}`}>
                                <td className="px-3 py-2 font-bold text-slate-500 tabular-nums">{idx + 1}</td>
                                <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                  {d.closingRefNumber}
                                </td>
                                <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                  {d.receiveRefNumber}
                                </td>
                                <td className="px-3 py-2 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                                  {d.receivedDate || d.closingDate}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                                    {d.driverName || d.salesmanName || '—'}
                                  </div>
                                  {d.remarks && (
                                    <div className="text-[10px] text-slate-500 truncate max-w-[180px]">{d.remarks}</div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-center uppercase text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                  {d.paymentMode}
                                </td>
                                <td className="px-3 py-2 text-right font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                                  {roundMoney(d.amount).toFixed(2)}
                                </td>
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  {matchedCol ? (
                                    <button
                                      type="button"
                                      onClick={() => openClosingSlipForCollection(matchedCol)}
                                      className="px-2 py-0.5 rounded border border-[#8E335C]/40 text-[#78284C] dark:text-rose-200 hover:bg-[#8E335C]/10 text-[10px] font-bold"
                                    >
                                      Closing Slip
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        ) : linkedColsFallback.length > 0 ? (
                          linkedColsFallback.map((c, idx) => (
                            <tr key={c.id}>
                              <td className="px-3 py-2 font-bold text-slate-500 tabular-nums">{idx + 1}</td>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {c.closingRefNumber}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {c.collectionRefNumber || dv.collectionRefNumber || '—'}
                              </td>
                              <td className="px-3 py-2 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                                {c.closingDate}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {c.driverName || c.salesmanName || '—'}
                                </div>
                                {c.remainingPendingAmount > 0.009 && (
                                  <div className="text-[10px] text-rose-600 font-bold">
                                    Remaining: QAR {roundMoney(c.remainingPendingAmount).toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center uppercase text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                {dv.paymentMode}
                              </td>
                              <td className="px-3 py-2 text-right font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                                {roundMoney(dv.supervisorReceivedAmount).toFixed(2)}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openClosingSlipForCollection(c)}
                                  className="px-2 py-0.5 rounded border border-[#8E335C]/40 text-[#78284C] dark:text-rose-200 hover:bg-[#8E335C]/10 text-[10px] font-bold"
                                >
                                  Closing Slip
                                </button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td className="px-3 py-2 font-bold text-slate-500">1</td>
                            <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-white">
                              {dv.closingRefNumber || '—'}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                              {dv.collectionRefNumber || '—'}
                            </td>
                            <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
                              {dv.voucherDate}
                            </td>
                            <td className="px-3 py-2">{dv.driverName || dv.salesmanName || '—'}</td>
                            <td className="px-3 py-2 text-center uppercase text-[10px] font-bold">{dv.paymentMode}</td>
                            <td className="px-3 py-2 text-right font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                              {roundMoney(dv.supervisorReceivedAmount).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right text-slate-400">—</td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 font-black">
                        <tr>
                          <td colSpan={6} className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">
                            Total Combined Voucher Amount
                          </td>
                          <td className="px-3 py-2 text-right text-[#78284C] dark:text-rose-200 tabular-nums">
                            QAR {detailsTotal.toFixed(2)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>

              {/* Modal Footer Actions */}
              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTemplate('official_bilingual');
                      setPreviewVoucher(dv);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#8E335C] hover:bg-[#78284C] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print Voucher
                  </button>
                  {!isCancelled && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailVoucher(null);
                          openEditVoucherModal(dv);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCancelTarget({
                            kind: 'voucher',
                            id: dv.id,
                            ref: dv.voucherNumber,
                            summary: `${dv.branchName} • QAR ${roundMoney(dv.supervisorReceivedAmount).toFixed(2)}`,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Ban className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDetailVoucher(null)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-100 text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Official Bilingual & Accounting Cash Receipt Voucher Print/PDF/Excel Modal */}
      <OfficialCashVoucherModal
        voucher={previewVoucher}
        settings={erpStore.settings}
        branch={previewVoucher ? erpStore.branches.find((b) => b.id === previewVoucher.branchId) || null : null}
        currentUser={currentUser}
        initialTemplate={previewTemplate}
        onClose={() => setPreviewVoucher(null)}
      />
    </div>
  );
};
