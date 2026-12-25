import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowLeftRight,
  Barcode,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  Eye,
  FileBarChart2,
  FileCheck2,
  History,
  Info,
  KeyRound,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  PackageCheck,
  Phone,
  Plus,
  PlusCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Undo2,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  EmployeeUser,
  WarrantyDiaryContact,
  WarrantyDiaryEntry,
  WarrantyDiaryEntryType,
  WarrantyDiaryProductItem,
  WarrantyDiaryProductSuggestion,
  WarrantyDiaryPurchaseMatch,
  WarrantyDiaryStatus,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isSuperAdmin } from '../services/security';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import {
  WarrantyDiaryPrintModal,
  WarrantyPrintScopeMode,
} from './WarrantyDiaryPrintModal';
import {
  ERP_ENTRY_LOCK_NOTICE,
  getErpKeyBtnClass,
} from '../utils/erpToolbarTheme';

interface WarrantyDiaryViewProps {
  currentUser: EmployeeUser;
  onDirtyChange?: (dirty: boolean) => void;
  onBack?: () => void;
  onEntryLockChange?: (locked: boolean) => void;
}

type ActiveSection =
  | 'all'
  | 'new_entry'
  | 'sending'
  | 'pending'
  | 'received'
  | 'change_received'
  | 'return_received'
  | 'contacts'
  | 'reports';

type ReportTabType =
  | 'daily'
  | 'monthly'
  | 'sending'
  | 'pending'
  | 'received'
  | 'supplier_wise'
  | 'contact_wise'
  | 'status_history';

interface ProductRowDraft {
  id: string;
  itemCode: string;
  barcode: string;
  productName: string;
  companyName: string;
  ramGb: string;
  storageGb: string;
  isFromCatalog?: boolean;
  quantity: string;
  purchaseCost: string;
  supplierName: string;
  hasMultipleSuppliers?: boolean;
  distinctSuppliers?: string[];
  purchaseId?: string;
  purchaseNumber?: string;
  purchaseDate?: string;
  purchaseMatches?: WarrantyDiaryPurchaseMatch[];
  status: WarrantyDiaryStatus;
  description: string;
  isLocked: boolean;
  isPersisted: boolean;
  savedAt?: string;
  savedBy?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
}

interface SheetUndoSnapshot {
  activeDraftEntryId: string | null;
  entryType: WarrantyDiaryEntryType;
  entryDate: string;
  billNumber: string;
  headerSupplierName: string;
  originalProductName: string;
  replacementProductName: string;
  selectedContactId: string;
  contactName: string;
  contactMobile: string;
  carriedBy: string;
  notes: string;
  productRows: ProductRowDraft[];
}

type WarrantyDiaryUndoAction =
  | {
      kind: 'temp_sheet';
      label: string;
      snapshot: SheetUndoSnapshot;
    }
  | {
      kind: 'locked_save';
      label: string;
      entryId: string;
      itemId: string;
      itemName: string;
      previousItem: WarrantyDiaryProductItem | null;
      snapshotBeforeSave: SheetUndoSnapshot;
    };

interface FlattenedDiaryItemRow {
  entry: WarrantyDiaryEntry;
  item: WarrantyDiaryProductItem;
  itemStatus: WarrantyDiaryStatus;
  itemIndex: number;
}

type PasswordUnlockTarget =
  | { kind: 'sheet_unlock_all' }
  | { kind: 'sheet_unlock_row'; rowId: string }
  | { kind: 'open_entry_edit'; entry: WarrantyDiaryEntry; focusItemId?: string }
  | { kind: 'item_status_modal'; entry: WarrantyDiaryEntry; item: WarrantyDiaryProductItem }
  | { kind: 'undo_locked_save'; action: Extract<WarrantyDiaryUndoAction, { kind: 'locked_save' }> };

function computeRowTotalCost(qtyStr: string, purchaseCostStr: string): number {
  const qty = Math.max(0, Number(qtyStr) || 0);
  const unit = Math.max(0, Number(purchaseCostStr) || 0);
  return Number((qty * unit).toFixed(2));
}

function getItemPurchaseCost(item: WarrantyDiaryProductItem): number {
  if (item.purchaseCost !== undefined && Number.isFinite(Number(item.purchaseCost))) {
    return Number(Number(item.purchaseCost).toFixed(2));
  }
  const qty = Math.max(1, Number(item.quantity) || 1);
  const total = Number(item.totalCost ?? item.amount ?? 0);
  return Number((total / qty).toFixed(2));
}

function getItemTotalCost(item: WarrantyDiaryProductItem): number {
  if (item.totalCost !== undefined && Number.isFinite(Number(item.totalCost))) {
    return Number(Number(item.totalCost).toFixed(2));
  }
  if (item.purchaseCost !== undefined && Number.isFinite(Number(item.purchaseCost))) {
    return Number((Math.max(1, Number(item.quantity) || 1) * Number(item.purchaseCost)).toFixed(2));
  }
  return Number((Number(item.amount) || 0).toFixed(2));
}

function createBlankProductRow(seed?: Partial<ProductRowDraft>): ProductRowDraft {
  return {
    id:
      seed?.id ||
      `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    itemCode: seed?.itemCode ?? '',
    barcode: seed?.barcode ?? '',
    productName: seed?.productName ?? '',
    companyName: seed?.companyName ?? '',
    ramGb: seed?.ramGb ?? '',
    storageGb: seed?.storageGb ?? '',
    isFromCatalog: seed?.isFromCatalog ?? false,
    quantity: seed?.quantity ?? '1',
    purchaseCost: seed?.purchaseCost ?? '0',
    supplierName: seed?.supplierName ?? '',
    hasMultipleSuppliers: seed?.hasMultipleSuppliers ?? false,
    distinctSuppliers: seed?.distinctSuppliers,
    purchaseId: seed?.purchaseId,
    purchaseNumber: seed?.purchaseNumber,
    purchaseDate: seed?.purchaseDate,
    purchaseMatches: seed?.purchaseMatches,
    status: seed?.status ?? 'SENDING_PRODUCT',
    description: seed?.description ?? '',
    isLocked: seed?.isLocked ?? false,
    isPersisted: seed?.isPersisted ?? false,
    savedAt: seed?.savedAt,
    savedBy: seed?.savedBy,
    lastEditedBy: seed?.lastEditedBy,
    lastEditedAt: seed?.lastEditedAt,
  };
}

function formatDisplayDate(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '-';
  const [y, m, d] = ymd.split('-');
  return `${d}-${m}-${y}`;
}

function formatDisplayDateTime(iso?: string): string {
  if (!iso) return '-';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString();
  } catch {
    return iso;
  }
}

function formatAmount(val?: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

function getEntryItems(entry: WarrantyDiaryEntry): WarrantyDiaryProductItem[] {
  if (Array.isArray(entry.items) && entry.items.length > 0) {
    return entry.items;
  }
  return [
    {
      id: `${entry.id}_legacy_1`,
      itemCode: '',
      productName: entry.productName || '-',
      companyName: '',
      quantity: Number(entry.quantity) || 1,
      amount: Number(entry.totalAmount) || 0,
      supplierName: entry.supplierName || '',
      status: entry.status || 'SENDING_PRODUCT',
      isLocked: entry.isLocked !== false,
      barcode: entry.barcode || '',
      originalProductName: entry.originalProductName,
      replacementProductName: entry.replacementProductName,
      savedAt: entry.createdAt,
      savedBy: entry.createdBy,
      lastEditedBy: entry.lastEditedBy || entry.editedBy,
      lastEditedAt: entry.lastEditedAt || entry.updatedAt,
    },
  ];
}

function resolveItemStatus(
  item: WarrantyDiaryProductItem,
  entry: WarrantyDiaryEntry
): WarrantyDiaryStatus {
  const raw = item.status || entry.status;
  if (raw === 'RECORDED') {
    if (entry.entryType === 'bill_return_received') return 'RETURN_BILL_RECEIVED';
    if (entry.entryType === 'change_receipt_product') return 'CHANGE_PRODUCT_RECEIVED';
    return 'PRODUCT_RECEIVED';
  }
  return raw || 'SENDING_PRODUCT';
}

function defaultStatusForNewRow(type: WarrantyDiaryEntryType): WarrantyDiaryStatus {
  if (type === 'bill_return_received') return 'RETURN_BILL_RECEIVED';
  return 'SENDING_PRODUCT';
}

export const WarrantyDiaryView: React.FC<WarrantyDiaryViewProps> = ({
  currentUser,
  onDirtyChange,
  onEntryLockChange,
}) => {
  // Strictly uses global language state — NO local language switcher inside this module.
  const { tr, dir, isRtl } = useLanguage();
  const wd = tr.warrantyDiary;
  const [, setStoreTick] = useState(0);

  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('warranty_diary');
    return erpStore.subscribe(() => setStoreTick((tick) => tick + 1));
  }, []);

  const openedBranchId = erpStore.openedBranchId;
  const canSwitchBranches = isSuperAdmin(currentUser.role) && !openedBranchId;
  const perms = useMemo(
    () => erpStore.getWarrantyDiaryPermissionsForUser(currentUser),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, erpStore.storeVersion]
  );

  const activeBranches = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.storeVersion]
  );

  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    if (openedBranchId) return openedBranchId;
    if (!canSwitchBranches && currentUser.branchId) return currentUser.branchId;
    return currentUser.branchId || activeBranches[0]?.id || '';
  });

  useEffect(() => {
    if (openedBranchId) {
      if (selectedBranchId !== openedBranchId) setSelectedBranchId(openedBranchId);
      return;
    }
    if (!canSwitchBranches && currentUser.branchId && selectedBranchId !== currentUser.branchId) {
      setSelectedBranchId(currentUser.branchId);
      return;
    }
    if (canSwitchBranches && !selectedBranchId && activeBranches.length > 0) {
      setSelectedBranchId(activeBranches[0].id);
    }
  }, [openedBranchId, canSwitchBranches, currentUser.branchId, selectedBranchId, activeBranches]);

  const effectiveBranchId = openedBranchId
    ? openedBranchId
    : canSwitchBranches
    ? selectedBranchId
    : currentUser.branchId || selectedBranchId;

  const activeBranch = useMemo(
    () => activeBranches.find((b) => b.id === effectiveBranchId) || null,
    [activeBranches, effectiveBranchId]
  );

  const todayYmd = useMemo(() => getQatarTodayYmd(), []);
  const currentMonthYm = todayYmd.slice(0, 7);

  // DEFAULT VIEW-ONLY MODE: opens on 'all' (no editable inputs exposed by default)
  const [activeSection, setActiveSection] = useState<ActiveSection>('all');
  const isEntryActive = activeSection === 'new_entry';
  useEffect(() => {
    onEntryLockChange?.(isEntryActive);
    return () => onEntryLockChange?.(false);
  }, [isEntryActive, onEntryLockChange]);
  const [inspectedEntryId, setInspectedEntryId] = useState<string | null>(null);
  const [selectedPrintIds, setSelectedPrintIds] = useState<string[]>([]);

  // Password-Protected Edit Unlock Modal state
  const [passwordUnlockTarget, setPasswordUnlockTarget] =
    useState<PasswordUnlockTarget | null>(null);
  const [editPasswordInput, setEditPasswordInput] = useState<string>('');
  const [editPasswordError, setEditPasswordError] = useState<string | null>(null);
  const passwordFieldRef = useRef<HTMLInputElement | null>(null);

  // Sales-Invoice-Style Entry Sheet state
  const [activeDraftEntryId, setActiveDraftEntryId] = useState<string | null>(null);
  const [entryType, setEntryType] = useState<WarrantyDiaryEntryType>('receipt_product');
  const [entryDate, setEntryDate] = useState<string>(todayYmd);
  const [headerSupplierName, setHeaderSupplierName] = useState<string>('');
  const [originalProductName, setOriginalProductName] = useState<string>('');
  const [replacementProductName, setReplacementProductName] = useState<string>('');
  const [productRows, setProductRows] = useState<ProductRowDraft[]>(() => [
    createBlankProductRow({ status: 'SENDING_PRODUCT' }),
  ]);
  const [billNumber, setBillNumber] = useState<string>('');
  const [selectedContactId, setSelectedContactId] = useState<string>('');
  const [contactName, setContactName] = useState<string>('');
  const [contactMobile, setContactMobile] = useState<string>('');
  const [carriedBy, setCarriedBy] = useState<string>(currentUser.name || '');
  const [notes, setNotes] = useState<string>('');
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  // Barcode & Product Name input refs for instant auto-next-row cursor focus & non-clipping dropdown
  const barcodeInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const productNameInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const gridScrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Full-Screen / Auto-Fit display mode (auto full-width on open; toggle Full Screen overlay anytime)
  const [isFullScreen, setIsFullScreen] = useState(false);

  // Live inline Product Name search state (anchored directly beneath the active row's Product Name cell!)
  const [activeProductSearchRowId, setActiveProductSearchRowId] = useState<string | null>(null);
  const [activeProductSearchIdx, setActiveProductSearchIdx] = useState<number>(0);
  const [searchDropdownAnchor, setSearchDropdownAnchor] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const [duplicateAlert, setDuplicateAlert] = useState<string | null>(null);

  // Scoped F3 Undo stack (temporary unsaved edits + password-guarded locked save reverts)
  const [undoStack, setUndoStack] = useState<WarrantyDiaryUndoAction[]>([]);
  const [pendingTempUndoConfirm, setPendingTempUndoConfirm] = useState<
    Extract<WarrantyDiaryUndoAction, { kind: 'temp_sheet' }> | null
  >(null);
  const lastEditUndoBurstRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });

  // Inline Quick Add Supplier Contact modal
  const [showQuickSupplierModal, setShowQuickSupplierModal] = useState(false);
  const [quickSupplierName, setQuickSupplierName] = useState('');
  const [quickSupplierMobile, setQuickSupplierMobile] = useState('');
  const [quickSupplierCompany, setQuickSupplierCompany] = useState('');
  const [quickSupplierNotes, setQuickSupplierNotes] = useState('');

  // Per-Item Status Update modal (unlocked via Password!)
  const [statusModalTarget, setStatusModalTarget] = useState<{
    entry: WarrantyDiaryEntry;
    item: WarrantyDiaryProductItem;
  } | null>(null);
  const [statusModalNextStatus, setStatusModalNextStatus] =
    useState<WarrantyDiaryStatus>('PRODUCT_RECEIVED');
  const [statusModalDate, setStatusModalDate] = useState<string>(todayYmd);
  const [statusModalUpdatedBy, setStatusModalUpdatedBy] = useState<string>('');
  const [statusModalNote, setStatusModalNote] = useState<string>('');

  // Contacts tab state
  const [contactSearch, setContactSearch] = useState('');
  const [showContactForm, setShowContactForm] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactFormName, setContactFormName] = useState('');
  const [contactFormMobile, setContactFormMobile] = useState('');
  const [contactFormCompany, setContactFormCompany] = useState('');
  const [contactFormIsSupplier, setContactFormIsSupplier] = useState(true);
  const [contactFormNotes, setContactFormNotes] = useState('');
  const [pendingDeleteContactId, setPendingDeleteContactId] = useState<string | null>(null);

  // List filter state
  const [filterType, setFilterType] = useState<'all' | WarrantyDiaryEntryType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Reports tab state
  const [reportTab, setReportTab] = useState<ReportTabType>('daily');
  const [reportDailyDate, setReportDailyDate] = useState(todayYmd);
  const [reportMonth, setReportMonth] = useState(currentMonthYm);
  const [reportSupplierFilter, setReportSupplierFilter] = useState('all');
  const [reportContactFilter, setReportContactFilter] = useState('all');

  // Print modal state
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printModalEntries, setPrintModalEntries] = useState<WarrantyDiaryEntry[]>([]);
  const [printModalSelectedIds, setPrintModalSelectedIds] = useState<string[]>([]);
  const [printModalScopeMode, setPrintModalScopeMode] =
    useState<WarrantyPrintScopeMode>('complete');
  const [printModalTitle, setPrintModalTitle] = useState<string>('');

  // Feedback toast & form error
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  const focusRowBarcode = (rowId: string) => {
    window.setTimeout(() => {
      const el = barcodeInputRefs.current[rowId];
      if (el) {
        el.focus();
        el.select();
      }
    }, 35);
  };

  // Track dirty unsaved rows for App navigation protection
  const isFormDirty = useMemo(() => {
    if (activeSection !== 'new_entry') return false;
    return productRows.some(
      (r) =>
        !r.isLocked &&
        Boolean(r.productName.trim() || r.barcode.trim() || r.itemCode.trim() || r.companyName.trim())
    );
  }, [activeSection, productRows]);

  useEffect(() => {
    onDirtyChange?.(isFormDirty);
    return () => onDirtyChange?.(false);
  }, [isFormDirty, onDirtyChange]);

  // Reset branch-specific UI selections whenever branch switches (Strict Branch Isolation)
  useEffect(() => {
    setActiveSection('all');
    setActiveDraftEntryId(null);
    setInspectedEntryId(null);
    setSelectedPrintIds([]);
    setPasswordUnlockTarget(null);
    setEditPasswordInput('');
    setEditPasswordError(null);
    setPendingDeleteId(null);
    setStatusModalTarget(null);
    setShowContactForm(false);
    setEditingContactId(null);
    setUndoStack([]);
    setPendingTempUndoConfirm(null);
    setReportSupplierFilter('all');
    setReportContactFilter('all');
  }, [effectiveBranchId]);

  useEffect(() => {
    if (passwordUnlockTarget) {
      window.setTimeout(() => passwordFieldRef.current?.focus(), 40);
    }
  }, [passwordUnlockTarget]);

  // Branch-isolated data from store
  const allBranchEntries = useMemo(() => {
    if (!effectiveBranchId || !perms.view) return [];
    try {
      return erpStore.getWarrantyDiaryEntriesForBranch(currentUser, effectiveBranchId);
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, effectiveBranchId, perms.view, erpStore.storeVersion]);

  const branchContacts = useMemo(() => {
    if (!effectiveBranchId || !perms.view) return [];
    try {
      return erpStore.getWarrantyDiaryContactsForBranch(currentUser, effectiveBranchId);
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, effectiveBranchId, perms.view, erpStore.storeVersion]);

  const branchSuppliers = useMemo(() => {
    if (!effectiveBranchId) return [];
    const fromStore = erpStore.getBranchSuppliersForWarrantyDiary(currentUser, effectiveBranchId);
    const names = new Set<string>(fromStore);
    branchContacts.forEach((c) => {
      if (c.isSupplier || c.companyName) {
        names.add(c.companyName || c.contactName);
      }
    });
    allBranchEntries.forEach((e) => {
      if (e.supplierName && e.supplierName.trim()) {
        names.add(e.supplierName.trim());
      }
      getEntryItems(e).forEach((it) => {
        if (it.supplierName && it.supplierName.trim()) {
          names.add(it.supplierName.trim());
        }
      });
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, effectiveBranchId, branchContacts, allBranchEntries, erpStore.storeVersion]);

  const branchContactNames = useMemo(() => {
    const names = new Set<string>();
    branchContacts.forEach((c) => names.add(c.contactName));
    allBranchEntries.forEach((e) => {
      if (e.contactName && e.contactName.trim()) names.add(e.contactName.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [branchContacts, allBranchEntries]);

  const overallSummary = useMemo(
    () => erpStore.getWarrantyDiarySummary(allBranchEntries),
    [allBranchEntries]
  );

  const nextEntryNumberPreview = useMemo(() => {
    if (!effectiveBranchId) return 'WR-00001';
    return erpStore.generateNextWarrantyDiaryEntryNumber(effectiveBranchId, entryDate || todayYmd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveBranchId, entryDate, todayYmd, erpStore.storeVersion]);

  const activeDraftEntry = useMemo(
    () =>
      activeDraftEntryId
        ? allBranchEntries.find((e) => e.id === activeDraftEntryId) || null
        : null,
    [allBranchEntries, activeDraftEntryId]
  );

  // Live inline Product Name search suggestions (works directly inside ANY unlocked row's Product Name cell!)
  const activeSearchRow = useMemo(
    () =>
      activeProductSearchRowId
        ? productRows.find(
            (r) => r.id === activeProductSearchRowId && !r.isLocked && !r.isFromCatalog
          ) || null
        : null,
    [activeProductSearchRowId, productRows]
  );

  const inlineProductSuggestions: WarrantyDiaryProductSuggestion[] = useMemo(() => {
    const q = (activeSearchRow?.productName || '').trim();
    if (!effectiveBranchId || !q) return [];
    return erpStore
      .searchBranchProductsForWarrantyDiary(currentUser, q, effectiveBranchId)
      .slice(0, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, effectiveBranchId, activeSearchRow?.productName, erpStore.storeVersion]);

  // Keep the floating Product Name search dropdown anchored to the active cell across resize & scroll
  const updateSearchDropdownPosition = (rowId: string | null) => {
    if (!rowId) {
      setSearchDropdownAnchor(null);
      return;
    }
    const inputEl = productNameInputRefs.current[rowId];
    if (!inputEl) {
      setSearchDropdownAnchor(null);
      return;
    }
    const rect = inputEl.getBoundingClientRect();
    const viewportWidth = window.innerWidth || 1280;
    const dropdownWidth = Math.min(Math.max(rect.width + 220, 420), viewportWidth - 24);
    const clampedLeft = Math.max(12, Math.min(rect.left, viewportWidth - dropdownWidth - 12));
    setSearchDropdownAnchor({
      top: Math.min(rect.bottom + 3, Math.max(80, (window.innerHeight || 768) - 210)),
      left: clampedLeft,
      width: dropdownWidth,
    });
  };

  useEffect(() => {
    if (!activeProductSearchRowId) {
      setSearchDropdownAnchor(null);
      return;
    }
    updateSearchDropdownPosition(activeProductSearchRowId);
    const onViewportChange = () => updateSearchDropdownPosition(activeProductSearchRowId);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [activeProductSearchRowId, inlineProductSuggestions.length, isFullScreen]);

  // Capture a clean deep snapshot of the current Entry Sheet for F3 Undo
  const captureSheetSnapshot = (): SheetUndoSnapshot => ({
    activeDraftEntryId,
    entryType,
    entryDate,
    billNumber,
    headerSupplierName,
    originalProductName,
    replacementProductName,
    selectedContactId,
    contactName,
    contactMobile,
    carriedBy,
    notes,
    productRows: productRows.map((r) => ({
      ...r,
      distinctSuppliers: r.distinctSuppliers ? [...r.distinctSuppliers] : undefined,
      purchaseMatches: r.purchaseMatches ? r.purchaseMatches.map((pm) => ({ ...pm })) : undefined,
    })),
  });

  const pushTempUndoSnapshot = (label: string, burstKey?: string) => {
    if (burstKey) {
      const now = Date.now();
      if (
        lastEditUndoBurstRef.current.key === burstKey &&
        now - lastEditUndoBurstRef.current.ts < 1200
      ) {
        lastEditUndoBurstRef.current.ts = now;
        return;
      }
      lastEditUndoBurstRef.current = { key: burstKey, ts: now };
    } else {
      lastEditUndoBurstRef.current = { key: '', ts: 0 };
    }
    const snapshot = captureSheetSnapshot();
    setUndoStack((prev) => [...prev.slice(-24), { kind: 'temp_sheet', label, snapshot }]);
  };

  const restoreSheetSnapshot = (snap: SheetUndoSnapshot) => {
    setActiveDraftEntryId(snap.activeDraftEntryId);
    setEntryType(snap.entryType);
    setEntryDate(snap.entryDate);
    setBillNumber(snap.billNumber);
    setHeaderSupplierName(snap.headerSupplierName);
    setOriginalProductName(snap.originalProductName);
    setReplacementProductName(snap.replacementProductName);
    setSelectedContactId(snap.selectedContactId);
    setContactName(snap.contactName);
    setContactMobile(snap.contactMobile);
    setCarriedBy(snap.carriedBy);
    setNotes(snap.notes);
    setProductRows(snap.productRows);
    setDuplicateAlert(null);
    setFormError(null);
    setActiveProductSearchRowId(null);
    setActiveProductSearchIdx(0);
    lastEditUndoBurstRef.current = { key: '', ts: 0 };
  };

  // Unified F3 Undo & On-Screen Undo Button handler:
  // - Temporary unsaved actions -> Confirmation Modal -> Instant restore
  // - Saved & Locked records -> Password Verification Modal + Confirmation -> Audited revert
  const requestUndo = () => {
    if (activeSection !== 'new_entry') return;
    if (undoStack.length === 0) {
      setActiveSection('all');
      setActiveDraftEntryId(null);
      setFormError(null);
      setDuplicateAlert(null);
      setActiveProductSearchRowId(null);
      showToast('success', wd.viewOnlyBadge || 'Returned to View-Only Mode');
      return;
    }
    const topAction = undoStack[undoStack.length - 1];
    if (topAction.kind === 'temp_sheet') {
      setPendingTempUndoConfirm(topAction);
    } else if (topAction.kind === 'locked_save') {
      if (!perms.edit) {
        showToast('error', wd.readOnlySupervisorNotice);
        return;
      }
      requestPasswordToEdit({ kind: 'undo_locked_save', action: topAction });
    }
  };

  const handleConfirmTempUndo = () => {
    if (!pendingTempUndoConfirm) return;
    restoreSheetSnapshot(pendingTempUndoConfirm.snapshot);
    setUndoStack((prev) => prev.slice(0, -1));
    setPendingTempUndoConfirm(null);
    showToast('success', wd.toastUndoSuccess || 'Last action undone.');
  };

  // Live totals for the Sales-Invoice-style sheet (using Purchase Cost * Quantity = Total Cost)
  const sheetTotals = useMemo(() => {
    let filledCount = 0;
    let totalQty = 0;
    let totalCost = 0;
    let lockedCount = 0;
    let unlockedFilledCount = 0;
    for (const r of productRows) {
      const hasContent = Boolean(r.productName.trim() || r.barcode.trim() || r.itemCode.trim());
      if (r.isLocked) lockedCount += 1;
      if (hasContent) {
        filledCount += 1;
        totalQty += Math.max(0, Number(r.quantity) || 0);
        totalCost += computeRowTotalCost(r.quantity, r.purchaseCost);
        if (!r.isLocked) unlockedFilledCount += 1;
      }
    }
    return {
      filledCount,
      totalQty,
      totalCost: Number(totalCost.toFixed(2)),
      lockedCount,
      unlockedFilledCount,
    };
  }, [productRows]);

  // Helper to reset and open fresh NEW ENTRY Sales-Invoice grid (F5 shortcut target)
  const openFreshNewEntryForm = (prefill?: {
    contact?: WarrantyDiaryContact;
    type?: WarrantyDiaryEntryType;
    preserveUndo?: boolean;
  }) => {
    if (!perms.create) return;
    if (prefill?.preserveUndo && activeSection === 'new_entry') {
      pushTempUndoSnapshot(wd.btnClearForm || 'Clear Form');
    } else if (!prefill?.preserveUndo) {
      setUndoStack([]);
      setPendingTempUndoConfirm(null);
      lastEditUndoBurstRef.current = { key: '', ts: 0 };
    }
    const nextType = prefill?.type || 'receipt_product';
    const autoDate = getQatarTodayYmd();
    const autoBillNo = effectiveBranchId
      ? erpStore.generateNextWarrantyDiaryEntryNumber(effectiveBranchId, autoDate)
      : 'WR-00001';
    const defaultSup = prefill?.contact
      ? prefill.contact.companyName || (prefill.contact.isSupplier ? prefill.contact.contactName : '')
      : '';
    const firstRow = createBlankProductRow({
      supplierName: defaultSup,
      status: defaultStatusForNewRow(nextType),
      isLocked: false,
      isPersisted: false,
    });
    setActiveDraftEntryId(null);
    setEntryType(nextType);
    setEntryDate(autoDate);
    setHeaderSupplierName(defaultSup);
    setOriginalProductName('');
    setReplacementProductName('');
    setProductRows([firstRow]);
    setBillNumber(nextType === 'bill_return_received' ? '' : autoBillNo);
    setSelectedContactId(prefill?.contact?.id || '');
    setContactName(prefill?.contact?.contactName || '');
    setContactMobile(prefill?.contact?.mobileNumber || '');
    setCarriedBy(currentUser.name || '');
    setNotes('');
    setFormError(null);
    setDuplicateAlert(null);
    setActiveProductSearchRowId(null);
    setActiveProductSearchIdx(0);
    setActiveSection('new_entry');
    focusRowBarcode(firstRow.id);
  };

  // SCOPED F5 (New Entry) & F3 (Undo) SHORTCUTS:
  // Strictly active ONLY while Warranty Diary is mounted (cleaned up on unmount — zero impact on other ERP modules!).
  // F5 opens ONLY fresh New Entry form (never Edit mode).
  // F3 triggers the exact same Undo handler as the on-screen Undo button (with Confirmation + Password guard for locked records).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        printModalOpen ||
        passwordUnlockTarget ||
        statusModalTarget ||
        showQuickSupplierModal ||
        pendingTempUndoConfirm
      ) {
        return;
      }
      if (e.key === 'Escape' && isFullScreen && !activeProductSearchRowId) {
        e.preventDefault();
        setIsFullScreen(false);
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        e.stopPropagation();
        if (activeSection === 'new_entry') return;
        if (perms.create && effectiveBranchId) {
          openFreshNewEntryForm();
        }
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        if (activeSection === 'new_entry') {
          requestUndo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    perms.create,
    perms.edit,
    effectiveBranchId,
    activeSection,
    undoStack,
    isFullScreen,
    activeProductSearchRowId,
    printModalOpen,
    passwordUnlockTarget,
    statusModalTarget,
    showQuickSupplierModal,
    pendingTempUndoConfirm,
  ]);

  // Open Entry into Sales-Invoice Sheet ONLY after Password Verification succeeds
  const loadEntryIntoSheetUnlocked = (entry: WarrantyDiaryEntry, unlockItemId?: string) => {
    if (!perms.edit || entry.branchId !== effectiveBranchId) return;
    const items = getEntryItems(entry);
    const mappedRows: ProductRowDraft[] = items.map((it) => {
      const shouldUnlock = unlockItemId ? it.id === unlockItemId : true;
      return createBlankProductRow({
        id: it.id,
        itemCode: it.itemCode || '',
        barcode: it.barcode || '',
        productName: it.productName || '',
        companyName: it.companyName || '',
        ramGb: it.ramGb || '',
        storageGb: it.storageGb || '',
        isFromCatalog: Boolean(it.isFromCatalog),
        quantity: String(it.quantity ?? 1),
        purchaseCost: String(getItemPurchaseCost(it)),
        supplierName: it.supplierName || entry.supplierName || '',
        purchaseId: it.purchaseId,
        purchaseNumber: it.purchaseNumber,
        purchaseDate: it.purchaseDate,
        status: resolveItemStatus(it, entry),
        description: it.description || '',
        isLocked: !shouldUnlock,
        isPersisted: true,
        savedAt: it.savedAt || entry.createdAt,
        savedBy: it.savedBy || entry.createdBy,
        lastEditedBy: it.lastEditedBy,
        lastEditedAt: it.lastEditedAt,
      });
    });

    // Also append a blank unlocked row at bottom so staff can scan/add additional items right away
    const blankNext = createBlankProductRow({
      supplierName: entry.supplierName || '',
      status: defaultStatusForNewRow(entry.entryType),
      isLocked: false,
      isPersisted: false,
    });

    setActiveDraftEntryId(entry.id);
    setEntryType(entry.entryType);
    setEntryDate(entry.entryDate);
    setHeaderSupplierName(entry.supplierName || '');
    setOriginalProductName(entry.originalProductName || '');
    setReplacementProductName(entry.replacementProductName || '');
    setProductRows([...mappedRows, blankNext]);
    setBillNumber(entry.billNumber || entry.entryNumber || '');
    setSelectedContactId(entry.contactId || '');
    setContactName(entry.contactName || '');
    setContactMobile(entry.contactMobile || '');
    setCarriedBy(entry.carriedBy || currentUser.name || '');
    setNotes(entry.notes || '');
    setFormError(null);
    setDuplicateAlert(null);
    setActiveProductSearchRowId(null);
    setUndoStack([]);
    setPendingTempUndoConfirm(null);
    setActiveSection('new_entry');
    showToast('success', wd.toastEditUnlocked);
    focusRowBarcode(unlockItemId || mappedRows[0]?.id || blankNext.id);
  };

  // Trigger Password Modal before allowing ANY edit or locked-record Undo
  const requestPasswordToEdit = (target: PasswordUnlockTarget) => {
    if (!perms.edit) return;
    setEditPasswordInput('');
    setEditPasswordError(null);
    setPasswordUnlockTarget(target);
  };

  const handleConfirmPasswordUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordUnlockTarget || !effectiveBranchId) return;
    const verification = erpStore.verifyWarrantyDiaryEditPassword(
      currentUser,
      editPasswordInput,
      effectiveBranchId
    );
    if (!verification.ok) {
      setEditPasswordError(wd.errInvalidEditPassword);
      return;
    }

    const target = passwordUnlockTarget;
    setPasswordUnlockTarget(null);
    setEditPasswordInput('');
    setEditPasswordError(null);

    if (target.kind === 'sheet_unlock_all') {
      setProductRows((prev) => prev.map((r) => ({ ...r, isLocked: false })));
      showToast('success', wd.toastEditUnlocked);
    } else if (target.kind === 'sheet_unlock_row') {
      setProductRows((prev) =>
        prev.map((r) => (r.id === target.rowId ? { ...r, isLocked: false } : r))
      );
      showToast('success', wd.toastEditUnlocked);
      focusRowBarcode(target.rowId);
    } else if (target.kind === 'open_entry_edit') {
      loadEntryIntoSheetUnlocked(target.entry, target.focusItemId);
    } else if (target.kind === 'item_status_modal') {
      const currentItemStatus = resolveItemStatus(target.item, target.entry);
      setStatusModalTarget({ entry: target.entry, item: target.item });
      setStatusModalNextStatus(
        currentItemStatus === 'SENDING_PRODUCT'
          ? 'PRODUCT_RECEIVED'
          : currentItemStatus === 'PENDING_PRODUCT'
          ? 'PRODUCT_RECEIVED'
          : currentItemStatus
      );
      setStatusModalDate(getQatarTodayYmd());
      setStatusModalUpdatedBy(currentUser.name || '');
      setStatusModalNote('');
    } else if (target.kind === 'undo_locked_save') {
      try {
        const res = await erpStore.undoWarrantyDiaryLockedItemRow(
          target.action.entryId,
          target.action.itemId,
          target.action.previousItem,
          currentUser,
          verification.verifiedBy
        );
        restoreSheetSnapshot({
          ...target.action.snapshotBeforeSave,
          activeDraftEntryId: res.deletedEntry ? null : res.entry?.id ?? null,
        });
        setUndoStack((prev) => prev.slice(0, -1));
        if (res.deletedEntry && inspectedEntryId === target.action.entryId) {
          setInspectedEntryId(null);
        }
        showToast('success', wd.toastUndoSuccess || 'Saved record reverted via Password-Verified Undo.');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleEntryTypeSwitch = (nextType: WarrantyDiaryEntryType) => {
    pushTempUndoSnapshot(`${wd.colEntryType}: ${nextType}`);
    setEntryType(nextType);
    if (nextType === 'bill_return_received') {
      setProductRows((prev) =>
        prev.map((r) => (!r.isLocked ? { ...r, status: 'RETURN_BILL_RECEIVED' } : r))
      );
    }
    setFormError(null);
  };

  const handleContactPickerChange = (contactId: string) => {
    setSelectedContactId(contactId);
    if (!contactId) return;
    const found = branchContacts.find((c) => c.id === contactId);
    if (!found) return;
    setContactName(found.contactName);
    setContactMobile(found.mobileNumber);
    const sup = found.companyName || (found.isSupplier ? found.contactName : '');
    if (sup && !headerSupplierName.trim()) {
      setHeaderSupplierName(sup);
      setProductRows((prev) =>
        prev.map((r) => (!r.isLocked && !r.supplierName.trim() ? { ...r, supplierName: sup } : r))
      );
    }
  };

  // Manual "+ Add Item" button below the Item List table
  const handleAddProductRow = () => {
    pushTempUndoSnapshot(wd.btnAddItem || 'Add Item');
    const lastSupplier =
      [...productRows].reverse().find((r) => r.supplierName.trim())?.supplierName ||
      headerSupplierName;
    const nextRow = createBlankProductRow({
      supplierName: lastSupplier,
      status: defaultStatusForNewRow(entryType),
      isLocked: false,
      isPersisted: false,
    });
    setProductRows((prev) => [...prev, nextRow]);
    focusRowBarcode(nextRow.id);
  };

  const handleRemoveProductRow = (rowId: string) => {
    const target = productRows.find((r) => r.id === rowId);
    if (!target || target.isLocked) return;
    pushTempUndoSnapshot(
      `${wd.btnRemoveProductRow || 'Remove Row'}: ${target.productName || target.barcode || '#'}`
    );
    setProductRows((prev) => {
      const curr = prev.find((r) => r.id === rowId);
      if (curr?.isLocked) return prev;
      const remaining = prev.filter((r) => r.id !== rowId);
      return remaining.length > 0
        ? remaining
        : [
            createBlankProductRow({
              supplierName: headerSupplierName,
              status: defaultStatusForNewRow(entryType),
            }),
          ];
    });
  };

  const handleUpdateProductRow = (
    rowId: string,
    field:
      | 'itemCode'
      | 'barcode'
      | 'productName'
      | 'companyName'
      | 'quantity'
      | 'purchaseCost'
      | 'supplierName'
      | 'status'
      | 'description',
    value: string
  ) => {
    const existingRow = productRows.find((r) => r.id === rowId);
    if (!existingRow || existingRow.isLocked) return;
    // Catalog-matched rows keep Name, Description (RAM/Storage), Company, and Item Code strictly Read-Only
    if (
      existingRow.isFromCatalog &&
      (field === 'productName' ||
        field === 'description' ||
        field === 'companyName' ||
        field === 'itemCode' ||
        (field === 'barcode' && Boolean(existingRow.barcode)))
    ) {
      return;
    }

    pushTempUndoSnapshot(`Edit ${field}`, `${rowId}:${field}`);
    setDuplicateAlert(null);
    setProductRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId || row.isLocked) return row;
        return { ...row, [field]: value };
      })
    );
    if (field === 'productName') {
      setActiveProductSearchRowId(rowId);
      setActiveProductSearchIdx(0);
      updateSearchDropdownPosition(rowId);
    }
  };

  // Selecting a specific Purchase History entry OR an Existing Branch Supplier for this item row
  // Strictly diary-only: NEVER modifies any Purchase or Supplier master record
  const handleSelectPurchaseMatchForRow = (rowId: string, matchKey: string) => {
    if (!matchKey) return;
    pushTempUndoSnapshot(`${wd.colSupplier}`);
    setProductRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId || row.isLocked) return row;
        if (matchKey.startsWith('existing:')) {
          const existingSupplier = matchKey.slice('existing:'.length).trim();
          if (!existingSupplier) return row;
          return {
            ...row,
            supplierName: existingSupplier,
          };
        }
        const found = (row.purchaseMatches || []).find(
          (m) => `${m.purchaseId}|${m.supplierName}|${m.purchaseCost}` === matchKey
        );
        if (!found) return row;
        return {
          ...row,
          supplierName: found.supplierName || row.supplierName,
          purchaseCost: found.purchaseCost > 0 ? String(found.purchaseCost) : row.purchaseCost,
          purchaseId: found.purchaseId,
          purchaseNumber: found.purchaseNumber,
          purchaseDate: found.purchaseDate,
        };
      })
    );
  };

  // Duplicate Item Guard: prevents accidentally adding the exact same product + same supplier twice in one entry,
  // while allowing the same product to be recorded under two DIFFERENT suppliers!
  const findDuplicateRowIndex = (
    rows: ProductRowDraft[],
    excludeRowId: string | null,
    candidate: {
      barcode?: string;
      itemCode?: string;
      productName?: string;
      supplierName?: string;
      hasMultipleSuppliers?: boolean;
    }
  ): number => {
    const cBarcode = String(candidate.barcode || '').trim().toLowerCase();
    const cCode = String(candidate.itemCode || '').trim().toLowerCase();
    const cName = String(candidate.productName || '').trim().toLowerCase();
    const cSupplier = String(candidate.supplierName || '').trim().toLowerCase();
    return rows.findIndex((r) => {
      if (excludeRowId && r.id === excludeRowId) return false;
      const rBarcode = r.barcode.trim().toLowerCase();
      const rCode = r.itemCode.trim().toLowerCase();
      const rName = r.productName.trim().toLowerCase();
      const sameProduct =
        (Boolean(cBarcode) && Boolean(rBarcode) && cBarcode === rBarcode) ||
        (Boolean(cCode) && Boolean(rCode) && cCode === rCode) ||
        (Boolean(cName) && Boolean(rName) && cName === rName);
      if (!sameProduct) return false;

      const rSupplier = r.supplierName.trim().toLowerCase();
      if (cSupplier && rSupplier && cSupplier !== rSupplier) {
        return false;
      }
      if (candidate.hasMultipleSuppliers && rSupplier) {
        return false;
      }
      return true;
    });
  };

  const scrollGridToBottom = () => {
    window.setTimeout(() => {
      if (gridScrollContainerRef.current) {
        gridScrollContainerRef.current.scrollTop = gridScrollContainerRef.current.scrollHeight;
      }
    }, 35);
  };

  // Shared helper: applies a matched product (from Barcode Scan OR Product Name Search) into a row,
  // auto-fills Name, Description (with RAM & Storage GB combined), Company, Item Code as READ-ONLY,
  // auto-fills Purchase Cost & Supplier (ONLY when unambiguous!), opens next blank row, and focuses next Barcode!
  const applySuggestionToRow = (
    targetRowId: string,
    suggestion: WarrantyDiaryProductSuggestion
  ) => {
    const isMultiSupplier = Boolean(suggestion.hasMultipleSuppliers);
    const autoSupplier = isMultiSupplier ? '' : (suggestion.supplierName || '').trim();

    const dupIdx = findDuplicateRowIndex(productRows, targetRowId, {
      barcode: suggestion.barcode,
      itemCode: suggestion.itemCode,
      productName: suggestion.name,
      supplierName: autoSupplier,
      hasMultipleSuppliers: isMultiSupplier,
    });
    if (dupIdx >= 0) {
      const msg = (
        wd.duplicateItemBlocked ||
        'Duplicate item prevented: "{product}" is already in row #{row}. Update its quantity instead.'
      )
        .replace('{product}', suggestion.name)
        .replace('{row}', String(dupIdx + 1));
      setDuplicateAlert(msg);
      showToast('error', msg);
      setActiveProductSearchRowId(null);
      return;
    }

    const rowIndex = productRows.findIndex((r) => r.id === targetRowId);
    const currentRow = rowIndex >= 0 ? productRows[rowIndex] : null;
    if (!currentRow || currentRow.isLocked) return;

    pushTempUndoSnapshot(`${wd.colProductName}: ${suggestion.name}`);

    // CRITICAL: When multiple distinct suppliers exist for this product, NEVER auto-pick a potentially wrong supplier!
    const resolvedSupplier = isMultiSupplier
      ? ''
      : autoSupplier ||
        currentRow.supplierName.trim() ||
        headerSupplierName.trim() ||
        [...productRows]
          .slice(0, Math.max(0, rowIndex))
          .reverse()
          .find((r) => r.supplierName.trim())?.supplierName ||
        '';

    if (!isMultiSupplier && autoSupplier && !headerSupplierName.trim()) {
      setHeaderSupplierName(autoSupplier);
    }
    if (!isMultiSupplier && suggestion.supplierPhone && !contactMobile.trim()) {
      setContactMobile(suggestion.supplierPhone);
    }

    const primaryPurchase = isMultiSupplier ? undefined : suggestion.purchaseMatches?.[0];
    const existingNextEmpty = productRows.find(
      (r, idx) =>
        idx > rowIndex &&
        !r.isLocked &&
        !r.barcode.trim() &&
        !r.productName.trim() &&
        !r.itemCode.trim()
    );
    const createdNextRow = existingNextEmpty
      ? null
      : createBlankProductRow({
          supplierName: headerSupplierName.trim() || autoSupplier,
          status: defaultStatusForNewRow(entryType),
          isLocked: false,
          isPersisted: false,
        });

    const combinedDesc = erpStore.composeWarrantyDiaryDescription({
      baseDescription: suggestion.description || currentRow.description,
      ramGb: suggestion.ramGb,
      storageGb: suggestion.storageGb,
    });

    setProductRows((prev) => {
      const updated = prev.map((r) => {
        if (r.id !== targetRowId) return r;
        return {
          ...r,
          itemCode: suggestion.itemCode || r.itemCode,
          barcode: suggestion.barcode || r.barcode,
          productName: suggestion.name,
          description: combinedDesc,
          companyName: suggestion.companyName || r.companyName,
          ramGb: suggestion.ramGb || r.ramGb,
          storageGb: suggestion.storageGb || r.storageGb,
          isFromCatalog: true,
          quantity: r.quantity && Number(r.quantity) > 0 ? r.quantity : '1',
          purchaseCost:
            suggestion.purchaseCost > 0
              ? String(suggestion.purchaseCost)
              : Number(r.purchaseCost) > 0
              ? r.purchaseCost
              : '0',
          supplierName: resolvedSupplier,
          hasMultipleSuppliers: isMultiSupplier,
          distinctSuppliers: suggestion.distinctSuppliers,
          purchaseId: primaryPurchase?.purchaseId,
          purchaseNumber: primaryPurchase?.purchaseNumber,
          purchaseDate: primaryPurchase?.purchaseDate,
          purchaseMatches: suggestion.purchaseMatches,
          status: r.status || defaultStatusForNewRow(entryType),
        };
      });
      return createdNextRow ? [...updated, createdNextRow] : updated;
    });

    setDuplicateAlert(null);
    setActiveProductSearchRowId(null);
    setActiveProductSearchIdx(0);

    const nextFocusId = existingNextEmpty ? existingNextEmpty.id : createdNextRow!.id;
    focusRowBarcode(nextFocusId);
    scrollGridToBottom();
  };

  // =========================================================================
  // SALES-INVOICE-STYLE BARCODE SCAN + ENTER -> AUTO POPULATE + AUTO NEXT ROW
  // =========================================================================
  const handleBarcodeKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowId: string,
    rowIndex: number
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (!effectiveBranchId) return;

    const currentRow = productRows[rowIndex];
    if (!currentRow || currentRow.isLocked) return;

    const scannedCode = currentRow.barcode.trim();
    if (!scannedCode) return;

    // Duplicate check before adding
    const dupIdx = findDuplicateRowIndex(productRows, rowId, { barcode: scannedCode });
    if (dupIdx >= 0) {
      const msg = (
        wd.duplicateItemBlocked ||
        'Duplicate item prevented: "{product}" is already in row #{row}. Update its quantity instead.'
      )
        .replace('{product}', scannedCode)
        .replace('{row}', String(dupIdx + 1));
      setDuplicateAlert(msg);
      showToast('error', msg);
      setProductRows((prev) =>
        prev.map((r) => (r.id === rowId ? { ...r, barcode: '' } : r))
      );
      return;
    }

    // Strictly READ-ONLY lookup from active branch Stock Master + Purchase History (zero stock/purchase mutation)
    const matched = erpStore.lookupBranchProductByBarcodeForWarrantyDiary(
      currentUser,
      scannedCode,
      effectiveBranchId
    );

    if (matched) {
      applySuggestionToRow(rowId, matched);
      return;
    }

    pushTempUndoSnapshot(`${wd.colBarcode}: ${scannedCode}`);

    // Not in branch catalog — keep scanned barcode & allow manual product entry seamlessly + open next row
    const inheritedSupplier =
      currentRow.supplierName.trim() ||
      headerSupplierName.trim() ||
      [...productRows]
        .slice(0, rowIndex)
        .reverse()
        .find((r) => r.supplierName.trim())?.supplierName ||
      '';

    const existingNextEmpty = productRows.find(
      (r, idx) =>
        idx > rowIndex &&
        !r.isLocked &&
        !r.barcode.trim() &&
        !r.productName.trim() &&
        !r.itemCode.trim()
    );
    const createdNextRow = existingNextEmpty
      ? null
      : createBlankProductRow({
          supplierName: inheritedSupplier,
          status: defaultStatusForNewRow(entryType),
          isLocked: false,
          isPersisted: false,
        });

    setProductRows((prev) => {
      const updated = prev.map((r) =>
        r.id === rowId
          ? {
              ...r,
              barcode: scannedCode,
              productName: r.productName.trim() || scannedCode,
              quantity: r.quantity && Number(r.quantity) > 0 ? r.quantity : '1',
              supplierName: r.supplierName.trim() || inheritedSupplier,
              status: r.status || defaultStatusForNewRow(entryType),
            }
          : r
      );
      return createdNextRow ? [...updated, createdNextRow] : updated;
    });

    const nextFocusId = existingNextEmpty ? existingNextEmpty.id : createdNextRow!.id;
    focusRowBarcode(nextFocusId);
    scrollGridToBottom();
  };

  // Keyboard navigation inside the Product Name cell for instant Product Name search!
  const handleProductNameKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowId: string
  ) => {
    if (activeProductSearchRowId !== rowId || inlineProductSuggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveProductSearchIdx((prev) => (prev + 1) % inlineProductSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveProductSearchIdx(
        (prev) => (prev - 1 + inlineProductSuggestions.length) % inlineProductSuggestions.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const chosen =
        inlineProductSuggestions[activeProductSearchIdx] || inlineProductSuggestions[0];
      if (chosen) {
        applySuggestionToRow(rowId, chosen);
      }
    } else if (e.key === 'Escape') {
      setActiveProductSearchRowId(null);
    }
  };

  // =========================================================================
  // PER-ROW SAVE & IMMEDIATE LOCK (Independent Per-Item Save!)
  // =========================================================================
  const handleSaveSingleRow = async (row: ProductRowDraft) => {
    if (!effectiveBranchId || row.isLocked) return;
    setFormError(null);

    const name = row.productName.trim();
    if (!name) {
      setFormError(wd.errAtLeastOneProduct);
      return;
    }
    const qty = Number(row.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormError(wd.errQuantityInvalid);
      return;
    }
    const unitCost = Number(row.purchaseCost || 0);
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      setFormError(wd.errQuantityInvalid);
      return;
    }
    const totalCost = computeRowTotalCost(row.quantity, row.purchaseCost);
    if (!entryDate || !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
      setFormError(wd.errDateInvalid);
      return;
    }
    if (entryType === 'bill_return_received' && !billNumber.trim()) {
      setFormError(wd.errReturnBillRequired);
      return;
    }

    const effectiveSupplier = row.hasMultipleSuppliers
      ? row.supplierName.trim()
      : row.supplierName.trim() || headerSupplierName.trim();
    const effectiveCarriedBy = carriedBy.trim() || currentUser.name || 'Staff';
    const snapshotBeforeSave = captureSheetSnapshot();
    const previousPersistedItem =
      row.isPersisted && activeDraftEntry
        ? (activeDraftEntry.items || []).find((it) => it.id === row.id) || null
        : null;

    setSavingRowId(row.id);
    try {
      const result = await erpStore.saveWarrantyDiaryItemRow(
        activeDraftEntryId,
        {
          branchId: effectiveBranchId,
          entryType,
          entryDate,
          billNumber: billNumber.trim(),
          supplierName: effectiveSupplier,
          originalProductName:
            entryType === 'change_receipt_product' ? originalProductName.trim() : '',
          replacementProductName:
            entryType === 'change_receipt_product' ? replacementProductName.trim() : '',
          contactId: selectedContactId || undefined,
          contactName: contactName.trim(),
          contactMobile: contactMobile.trim(),
          carriedBy: effectiveCarriedBy,
          notes: notes.trim(),
          wasUnlockedEdit: row.isPersisted,
          item: {
            id: row.id,
            itemCode: row.itemCode.trim() || undefined,
            barcode: row.barcode.trim() || undefined,
            productName: name,
            companyName: row.companyName.trim() || undefined,
            ramGb: row.ramGb.trim() || undefined,
            storageGb: row.storageGb.trim() || undefined,
            isFromCatalog: Boolean(row.isFromCatalog),
            quantity: qty,
            purchaseCost: Number(unitCost.toFixed(2)),
            totalCost,
            amount: totalCost,
            supplierName: effectiveSupplier || undefined,
            purchaseId: row.purchaseId,
            purchaseNumber: row.purchaseNumber,
            purchaseDate: row.purchaseDate,
            status:
              entryType === 'bill_return_received'
                ? 'RETURN_BILL_RECEIVED'
                : row.status || 'SENDING_PRODUCT',
            description: row.description.trim() || undefined,
          },
        },
        currentUser
      );

      setActiveDraftEntryId(result.entry.id);
      setInspectedEntryId(result.entry.id);
      if (!billNumber.trim() && result.entry.billNumber) {
        setBillNumber(result.entry.billNumber);
      }
      if (effectiveSupplier && !headerSupplierName.trim()) {
        setHeaderSupplierName(effectiveSupplier);
      }

      // Record locked save in Undo stack (requires Password Verification to revert!)
      setUndoStack((prev) => [
        ...prev.slice(-24),
        {
          kind: 'locked_save',
          label: `${wd.badgeLocked}: ${result.savedItem.productName}`,
          entryId: result.entry.id,
          itemId: result.savedItem.id,
          itemName: result.savedItem.productName,
          previousItem: previousPersistedItem ? { ...previousPersistedItem } : null,
          snapshotBeforeSave,
        },
      ]);

      // Immediately lock this saved row in UI & ensure a clean empty next row is ready below
      let nextFocusRowId: string | null = null;
      setProductRows((prev) => {
        const lockedList = prev.map((r) =>
          r.id === row.id
            ? {
                ...r,
                id: result.savedItem.id,
                itemCode: result.savedItem.itemCode || '',
                barcode: result.savedItem.barcode || '',
                productName: result.savedItem.productName,
                description: result.savedItem.description || '',
                companyName: result.savedItem.companyName || '',
                ramGb: result.savedItem.ramGb || '',
                storageGb: result.savedItem.storageGb || '',
                isFromCatalog: Boolean(result.savedItem.isFromCatalog || r.isFromCatalog),
                quantity: String(result.savedItem.quantity),
                purchaseCost: String(getItemPurchaseCost(result.savedItem)),
                supplierName: result.savedItem.supplierName || effectiveSupplier,
                hasMultipleSuppliers: false,
                status: result.savedItem.status || row.status,
                isLocked: true,
                isPersisted: true,
                savedAt: result.savedItem.savedAt,
                savedBy: result.savedItem.savedBy,
                lastEditedBy: result.savedItem.lastEditedBy,
                lastEditedAt: result.savedItem.lastEditedAt,
              }
            : r
        );
        const existingBlank = lockedList.find(
          (r) => !r.isLocked && !r.productName.trim() && !r.barcode.trim()
        );
        if (existingBlank) {
          nextFocusRowId = existingBlank.id;
          return lockedList;
        }
        const freshBlank = createBlankProductRow({
          supplierName: effectiveSupplier,
          status: defaultStatusForNewRow(entryType),
          isLocked: false,
          isPersisted: false,
        });
        nextFocusRowId = freshBlank.id;
        return [...lockedList, freshBlank];
      });

      showToast('success', wd.toastRowSavedLocked);
      if (nextFocusRowId) {
        focusRowBarcode(nextFocusRowId);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingRowId(null);
    }
  };

  // Save ALL unlocked filled rows in one click & lock each one
  const handleSaveAllUnlockedRows = async () => {
    if (!effectiveBranchId) return;
    setFormError(null);
    const unlockedFilled = productRows.filter((r) => !r.isLocked && r.productName.trim());
    if (unlockedFilled.length === 0) {
      setFormError(wd.errAtLeastOneProduct);
      return;
    }

    let currentEntryId = activeDraftEntryId;
    const effectiveCarriedBy = carriedBy.trim() || currentUser.name || 'Staff';

    try {
      let lastEntry: WarrantyDiaryEntry | null = null;
      const savedMap = new Map<string, WarrantyDiaryProductItem>();

      for (const row of unlockedFilled) {
        const qty = Number(row.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          setFormError(wd.errQuantityInvalid);
          return;
        }
        const unitCost = Number(row.purchaseCost || 0);
        if (!Number.isFinite(unitCost) || unitCost < 0) {
          setFormError(wd.errQuantityInvalid);
          return;
        }
        const totalCost = computeRowTotalCost(row.quantity, row.purchaseCost);
        if (entryType === 'bill_return_received' && !billNumber.trim()) {
          setFormError(wd.errReturnBillRequired);
          return;
        }
        const effectiveSupplier = row.hasMultipleSuppliers
          ? row.supplierName.trim()
          : row.supplierName.trim() || headerSupplierName.trim();
        const res = await erpStore.saveWarrantyDiaryItemRow(
          currentEntryId,
          {
            branchId: effectiveBranchId,
            entryType,
            entryDate,
            billNumber: billNumber.trim(),
            supplierName: effectiveSupplier,
            originalProductName:
              entryType === 'change_receipt_product' ? originalProductName.trim() : '',
            replacementProductName:
              entryType === 'change_receipt_product' ? replacementProductName.trim() : '',
            contactId: selectedContactId || undefined,
            contactName: contactName.trim(),
            contactMobile: contactMobile.trim(),
            carriedBy: effectiveCarriedBy,
            notes: notes.trim(),
            wasUnlockedEdit: row.isPersisted,
            item: {
              id: row.id,
              itemCode: row.itemCode.trim() || undefined,
              barcode: row.barcode.trim() || undefined,
              productName: row.productName.trim(),
              companyName: row.companyName.trim() || undefined,
              ramGb: row.ramGb.trim() || undefined,
              storageGb: row.storageGb.trim() || undefined,
              isFromCatalog: Boolean(row.isFromCatalog),
              quantity: qty,
              purchaseCost: Number(unitCost.toFixed(2)),
              totalCost,
              amount: totalCost,
              supplierName: effectiveSupplier || undefined,
              purchaseId: row.purchaseId,
              purchaseNumber: row.purchaseNumber,
              purchaseDate: row.purchaseDate,
              status:
                entryType === 'bill_return_received'
                  ? 'RETURN_BILL_RECEIVED'
                  : row.status || 'SENDING_PRODUCT',
              description: row.description.trim() || undefined,
            },
          },
          currentUser
        );
        currentEntryId = res.entry.id;
        lastEntry = res.entry;
        savedMap.set(row.id, res.savedItem);
      }

      if (lastEntry) {
        const snapshotBeforeSave = captureSheetSnapshot();
        const lastSavedRow = unlockedFilled[unlockedFilled.length - 1];
        const lastSavedItem = lastSavedRow ? savedMap.get(lastSavedRow.id) : null;
        if (lastSavedItem) {
          setUndoStack((prev) => [
            ...prev.slice(-24),
            {
              kind: 'locked_save',
              label: `${wd.badgeLocked}: ${lastSavedItem.productName}`,
              entryId: lastEntry!.id,
              itemId: lastSavedItem.id,
              itemName: lastSavedItem.productName,
              previousItem: null,
              snapshotBeforeSave,
            },
          ]);
        }
        setActiveDraftEntryId(lastEntry.id);
        setInspectedEntryId(lastEntry.id);
        if (!billNumber.trim() && lastEntry.billNumber) {
          setBillNumber(lastEntry.billNumber);
        }
        setProductRows((prev) => {
          const updated = prev.map((r) => {
            const saved = savedMap.get(r.id);
            if (!saved) return r;
            return {
              ...r,
              id: saved.id,
              description: saved.description || r.description,
              ramGb: saved.ramGb || r.ramGb,
              storageGb: saved.storageGb || r.storageGb,
              isFromCatalog: Boolean(saved.isFromCatalog || r.isFromCatalog),
              quantity: String(saved.quantity),
              purchaseCost: String(getItemPurchaseCost(saved)),
              supplierName: saved.supplierName || r.supplierName,
              hasMultipleSuppliers: false,
              status: saved.status || r.status,
              isLocked: true,
              isPersisted: true,
              savedAt: saved.savedAt,
              savedBy: saved.savedBy,
              lastEditedBy: saved.lastEditedBy,
              lastEditedAt: saved.lastEditedAt,
            };
          });
          const hasBlank = updated.some(
            (r) => !r.isLocked && !r.productName.trim() && !r.barcode.trim()
          );
          return hasBlank
            ? updated
            : [
                ...updated,
                createBlankProductRow({
                  supplierName: headerSupplierName,
                  status: defaultStatusForNewRow(entryType),
                }),
              ];
        });
        showToast('success', wd.toastSaved);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    }
  };

  // Inline Add New Supplier Contact from Entry Form
  const handleSaveQuickSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveBranchId) return;
    if (!quickSupplierName.trim()) {
      showToast('error', wd.errContactNameRequired);
      return;
    }
    if (!quickSupplierMobile.trim()) {
      showToast('error', wd.errContactMobileRequired);
      return;
    }
    try {
      const created = await erpStore.createWarrantyDiaryContact(
        {
          branchId: effectiveBranchId,
          contactName: quickSupplierName.trim(),
          mobileNumber: quickSupplierMobile.trim(),
          companyName: quickSupplierCompany.trim() || quickSupplierName.trim(),
          isSupplier: true,
          notes: quickSupplierNotes.trim(),
        },
        currentUser
      );
      const supName = created.companyName || created.contactName;
      setHeaderSupplierName(supName);
      setSelectedContactId(created.id);
      setContactName(created.contactName);
      setContactMobile(created.mobileNumber);
      setProductRows((prev) =>
        prev.map((r) => (!r.isLocked && !r.supplierName.trim() ? { ...r, supplierName: supName } : r))
      );
      setShowQuickSupplierModal(false);
      setQuickSupplierName('');
      setQuickSupplierMobile('');
      setQuickSupplierCompany('');
      setQuickSupplierNotes('');
      showToast('success', wd.toastContactSaved);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  // Per-Item Independent Status Update (NEVER alters any other item in the same entry!)
  const handleSaveItemStatusUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModalTarget) return;
    if (!statusModalUpdatedBy.trim()) {
      showToast('error', wd.errStatusUpdatedByRequired);
      return;
    }
    try {
      const updated = await erpStore.updateWarrantyDiaryItemStatus(
        statusModalTarget.entry.id,
        statusModalTarget.item.id,
        {
          status: statusModalNextStatus,
          date: statusModalDate || getQatarTodayYmd(),
          updatedBy: statusModalUpdatedBy.trim(),
          note: statusModalNote.trim(),
        },
        currentUser
      );
      setInspectedEntryId(updated.entry.id);
      setStatusModalTarget(null);
      showToast('success', wd.toastStatusUpdated);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmDelete = async (entryId: string) => {
    try {
      await erpStore.deleteWarrantyDiaryEntry(entryId, currentUser);
      setPendingDeleteId(null);
      if (inspectedEntryId === entryId) setInspectedEntryId(null);
      if (activeDraftEntryId === entryId) setActiveDraftEntryId(null);
      setSelectedPrintIds((prev) => prev.filter((id) => id !== entryId));
      showToast('success', wd.toastDeleted);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  // Contacts Tab CRUD
  const openContactFormForAdd = () => {
    setEditingContactId(null);
    setContactFormName('');
    setContactFormMobile('');
    setContactFormCompany('');
    setContactFormIsSupplier(true);
    setContactFormNotes('');
    setShowContactForm(true);
  };

  const openContactFormForEdit = (c: WarrantyDiaryContact) => {
    setEditingContactId(c.id);
    setContactFormName(c.contactName);
    setContactFormMobile(c.mobileNumber);
    setContactFormCompany(c.companyName || '');
    setContactFormIsSupplier(Boolean(c.isSupplier));
    setContactFormNotes(c.notes || '');
    setShowContactForm(true);
  };

  const handleSaveContactForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveBranchId) return;
    if (!contactFormName.trim()) {
      showToast('error', wd.errContactNameRequired);
      return;
    }
    if (!contactFormMobile.trim()) {
      showToast('error', wd.errContactMobileRequired);
      return;
    }
    try {
      if (editingContactId) {
        await erpStore.updateWarrantyDiaryContact(
          editingContactId,
          {
            contactName: contactFormName.trim(),
            mobileNumber: contactFormMobile.trim(),
            companyName: contactFormCompany.trim(),
            isSupplier: contactFormIsSupplier,
            notes: contactFormNotes.trim(),
          },
          currentUser
        );
        showToast('success', wd.toastContactUpdated);
      } else {
        await erpStore.createWarrantyDiaryContact(
          {
            branchId: effectiveBranchId,
            contactName: contactFormName.trim(),
            mobileNumber: contactFormMobile.trim(),
            companyName: contactFormCompany.trim(),
            isSupplier: contactFormIsSupplier,
            notes: contactFormNotes.trim(),
          },
          currentUser
        );
        showToast('success', wd.toastContactSaved);
      }
      setShowContactForm(false);
      setEditingContactId(null);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    try {
      await erpStore.deleteWarrantyDiaryContact(contactId, currentUser);
      setPendingDeleteContactId(null);
      showToast('success', wd.toastContactDeleted);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  // =========================================================================
  // ITEM-LEVEL FILTERED ROWS (Independent Per-Item Status Tabs!)
  // =========================================================================
  const visibleItemRows: FlattenedDiaryItemRow[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const out: FlattenedDiaryItemRow[] = [];

    for (const entry of allBranchEntries) {
      if (filterType !== 'all' && entry.entryType !== filterType) continue;
      if (dateFrom && entry.entryDate < dateFrom) continue;
      if (dateTo && entry.entryDate > dateTo) continue;

      const items = getEntryItems(entry);
      items.forEach((item, idx) => {
        const itemStatus = resolveItemStatus(item, entry);

        if (activeSection === 'sending' && itemStatus !== 'SENDING_PRODUCT') return;
        if (activeSection === 'pending' && itemStatus !== 'PENDING_PRODUCT') return;
        if (activeSection === 'received' && itemStatus !== 'PRODUCT_RECEIVED') return;
        if (activeSection === 'change_received' && itemStatus !== 'CHANGE_PRODUCT_RECEIVED') return;
        if (activeSection === 'return_received' && itemStatus !== 'RETURN_BILL_RECEIVED') return;

        if (q) {
          const haystack = [
            entry.entryNumber,
            entry.entryDate,
            entry.billNumber,
            entry.supplierName,
            entry.contactName,
            entry.contactMobile,
            entry.carriedBy,
            entry.notes,
            item.itemCode,
            item.barcode,
            item.productName,
            item.companyName,
            item.ramGb,
            item.storageGb,
            item.supplierName,
            item.description,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return;
        }

        out.push({ entry, item, itemStatus, itemIndex: idx });
      });
    }

    return out;
  }, [allBranchEntries, activeSection, filterType, dateFrom, dateTo, searchQuery]);

  // Unique entries represented in visibleItemRows (for Print & Excel)
  const visibleTableEntries: WarrantyDiaryEntry[] = useMemo(() => {
    const seen = new Set<string>();
    const list: WarrantyDiaryEntry[] = [];
    for (const row of visibleItemRows) {
      if (!seen.has(row.entry.id)) {
        seen.add(row.entry.id);
        list.push(row.entry);
      }
    }
    return list;
  }, [visibleItemRows]);

  const inspectedEntry = useMemo(
    () => allBranchEntries.find((e) => e.id === inspectedEntryId) || null,
    [allBranchEntries, inspectedEntryId]
  );

  // Filtered contacts
  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return branchContacts;
    return branchContacts.filter((c) =>
      `${c.contactName} ${c.mobileNumber} ${c.companyName} ${c.notes}`.toLowerCase().includes(q)
    );
  }, [branchContacts, contactSearch]);

  // Filtered entries for the 8 Reports (item-status aware for sending/pending/received!)
  const reportEntries = useMemo(() => {
    switch (reportTab) {
      case 'daily':
        return allBranchEntries.filter((e) => e.entryDate === reportDailyDate);
      case 'monthly':
        return allBranchEntries.filter((e) => e.entryDate.startsWith(reportMonth));
      case 'sending':
        return allBranchEntries.filter((e) =>
          getEntryItems(e).some((it) => resolveItemStatus(it, e) === 'SENDING_PRODUCT')
        );
      case 'pending':
        return allBranchEntries.filter((e) =>
          getEntryItems(e).some((it) => resolveItemStatus(it, e) === 'PENDING_PRODUCT')
        );
      case 'received':
        return allBranchEntries.filter((e) =>
          getEntryItems(e).some((it) => {
            const st = resolveItemStatus(it, e);
            return (
              st === 'PRODUCT_RECEIVED' ||
              st === 'CHANGE_PRODUCT_RECEIVED' ||
              st === 'RETURN_BILL_RECEIVED'
            );
          })
        );
      case 'supplier_wise':
        return reportSupplierFilter === 'all'
          ? allBranchEntries
          : allBranchEntries.filter(
              (e) =>
                (e.supplierName || '').trim() === reportSupplierFilter ||
                getEntryItems(e).some(
                  (it) => (it.supplierName || '').trim() === reportSupplierFilter
                )
            );
      case 'contact_wise':
        return reportContactFilter === 'all'
          ? allBranchEntries
          : allBranchEntries.filter(
              (e) => (e.contactName || '').trim() === reportContactFilter
            );
      case 'status_history':
      default:
        return allBranchEntries;
    }
  }, [
    allBranchEntries,
    reportTab,
    reportDailyDate,
    reportMonth,
    reportSupplierFilter,
    reportContactFilter,
  ]);

  const statusHistoryReportRows = useMemo(() => {
    const rows: Array<{
      entryNumber: string;
      entryDate: string;
      supplierName: string;
      productName: string;
      status: WarrantyDiaryStatus;
      changeDate: string;
      updatedBy: string;
      note: string;
      timestamp: string;
    }> = [];
    allBranchEntries.forEach((e) => {
      const history =
        Array.isArray(e.statusHistory) && e.statusHistory.length > 0
          ? e.statusHistory
          : [
              {
                status: e.status,
                date: e.entryDate,
                updatedBy: e.createdBy || e.carriedBy || '-',
                note: e.notes || '',
                timestamp: e.createdAt,
              },
            ];
      history.forEach((h) => {
        rows.push({
          entryNumber: e.entryNumber || e.id.slice(0, 10),
          entryDate: e.entryDate,
          supplierName: e.supplierName || '-',
          productName: e.productName,
          status: h.status,
          changeDate: h.date,
          updatedBy: h.updatedBy,
          note: h.note || '',
          timestamp: h.timestamp,
        });
      });
    });
    return rows.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [allBranchEntries]);

  const getStatusLabel = (status: WarrantyDiaryStatus): string => {
    switch (status) {
      case 'SENDING_PRODUCT':
        return wd.statusSendingItem || wd.statusSendingProduct;
      case 'PENDING_PRODUCT':
        return wd.statusPendingItem || wd.statusPendingProduct;
      case 'PRODUCT_RECEIVED':
        return wd.statusReceivingItem || wd.statusProductReceived;
      case 'CHANGE_PRODUCT_RECEIVED':
        return wd.statusChangeItemReceived || wd.statusChangeProductReceived;
      case 'RETURN_BILL_RECEIVED':
        return wd.statusReturnBillReceived;
      default:
        return wd.statusRecorded;
    }
  };

  const getStatusBadgeClasses = (status: WarrantyDiaryStatus): string => {
    switch (status) {
      case 'SENDING_PRODUCT':
        return 'border-blue-300 bg-blue-50 text-blue-800';
      case 'PENDING_PRODUCT':
        return 'border-amber-300 bg-amber-50 text-amber-900';
      case 'PRODUCT_RECEIVED':
        return 'border-teal-300 bg-teal-50 text-teal-800';
      case 'CHANGE_PRODUCT_RECEIVED':
        return 'border-emerald-300 bg-emerald-50 text-emerald-800';
      case 'RETURN_BILL_RECEIVED':
        return 'border-violet-300 bg-violet-50 text-violet-800';
      default:
        return 'border-slate-300 bg-slate-100 text-slate-700';
    }
  };

  const getEntryTypeLabel = (type: WarrantyDiaryEntryType): string => {
    if (type === 'receipt_product') return wd.badgeReceipt;
    if (type === 'change_receipt_product') return wd.badgeChange;
    return wd.badgeReturn;
  };

  // Excel export (per-item rows with Item Code, Barcode, Description/Product, Company, Qty, Amount, Supplier, Status, Audit)
  const handleExportExcel = (entriesToExport: WarrantyDiaryEntry[], fileSuffix: string) => {
    if (reportTab === 'status_history' && fileSuffix === 'status_history') {
      if (statusHistoryReportRows.length === 0) {
        showToast('error', wd.toastNoExportRows);
        return;
      }
      const rows = statusHistoryReportRows.map((r, idx) => ({
        [wd.colIndex]: idx + 1,
        [wd.excelColBranch]: activeBranch?.shopName || activeBranch?.name || '',
        [wd.colEntryNumber]: r.entryNumber,
        [wd.colDate]: r.changeDate,
        [wd.colSupplier]: r.supplierName,
        [wd.colProductName]: r.productName,
        [wd.colStatus]: getStatusLabel(r.status),
        [wd.labelStatusUpdatedBy]: r.updatedBy,
        [wd.colNotes]: r.note,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, wd.excelSheetName.slice(0, 31));
      const safeBranch = (activeBranch?.branchCode || activeBranch?.id || 'branch').replace(
        /[^a-zA-Z0-9_-]/g,
        '_'
      );
      XLSX.writeFile(wb, `Warranty_Diary_${safeBranch}_${fileSuffix}_${todayYmd}.xlsx`);
      showToast('success', wd.toastExported.replace('{count}', String(rows.length)));
      return;
    }

    const safeEntries = entriesToExport.filter((e) => e.branchId === effectiveBranchId);
    if (safeEntries.length === 0) {
      showToast('error', wd.toastNoExportRows);
      return;
    }

    const rows: Record<string, string | number>[] = [];
    let rowNum = 0;
    safeEntries.forEach((entry) => {
      getEntryItems(entry).forEach((it) => {
        rowNum += 1;
        rows.push({
          [wd.colIndex]: rowNum,
          [wd.excelColBranch]: activeBranch?.shopName || activeBranch?.name || entry.branchName,
          [wd.colEntryNumber]: entry.entryNumber || entry.id.slice(0, 10),
          [wd.colDate]: entry.entryDate,
          [wd.colEntryType]: getEntryTypeLabel(entry.entryType),
          [wd.colItemCode]: it.itemCode || '-',
          [wd.colBarcode]: it.barcode || '-',
          [wd.colProductName]: it.productName,
          [wd.colDescription || 'Description']: it.description || '-',
          [wd.colCompanyName]: it.companyName || '-',
          [wd.colQuantity]: it.quantity,
          [wd.colPurchaseCost || 'Purchase Cost']: getItemPurchaseCost(it),
          [wd.colTotalCost || 'Total Cost']: getItemTotalCost(it),
          [wd.colSupplier]: it.supplierName || entry.supplierName || '-',
          [wd.colStatus]: getStatusLabel(resolveItemStatus(it, entry)),
          [wd.colBillNumber]: entry.billNumber || '-',
          [wd.colContact]: entry.contactName || '-',
          [wd.labelContactMobile]: entry.contactMobile || '-',
          [wd.colCarriedBy]: entry.carriedBy || '-',
          [wd.colNotes]: entry.notes || '-',
          [wd.excelColCreatedBy]: entry.createdBy,
        });
      });
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, wd.excelSheetName.slice(0, 31));
    const safeBranch = (activeBranch?.branchCode || activeBranch?.id || 'branch').replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    XLSX.writeFile(wb, `Warranty_Diary_${safeBranch}_${fileSuffix}_${todayYmd}.xlsx`);
    showToast('success', wd.toastExported.replace('{count}', String(rows.length)));
  };

  // Print launcher
  const openPrintModalWith = (
    entriesPool: WarrantyDiaryEntry[],
    initialIds: string[],
    scopeMode: WarrantyPrintScopeMode,
    title?: string
  ) => {
    const branchSafePool = entriesPool.filter((e) => e.branchId === effectiveBranchId);
    setPrintModalEntries(branchSafePool);
    setPrintModalSelectedIds(initialIds);
    setPrintModalScopeMode(scopeMode);
    setPrintModalTitle(title || wd.moduleTitle);
    setPrintModalOpen(true);
  };

  const togglePrintCheckbox = (entryId: string) => {
    setSelectedPrintIds((prev) =>
      prev.includes(entryId) ? prev.filter((id) => id !== entryId) : [...prev, entryId]
    );
  };

  const isSpaciousStatusSection = activeSection === 'sending' || activeSection === 'pending';
  const isRecordsSection =
    activeSection === 'all' ||
    activeSection === 'sending' ||
    activeSection === 'pending' ||
    activeSection === 'received' ||
    activeSection === 'change_received' ||
    activeSection === 'return_received';

  if (!effectiveBranchId || !activeBranch) {
    return (
      <div className="p-6" dir={dir}>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
          <AlertCircle className="mx-auto mb-2 h-8 w-8 text-amber-600" />
          <p className="text-sm font-semibold text-amber-900">{wd.selectBranchPrompt}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-40 flex h-screen w-screen min-w-0 flex-col gap-1.5 overflow-y-auto bg-slate-100 p-2'
          : 'flex min-h-[calc(100vh-3.5rem)] w-full min-w-0 flex-1 flex-col gap-1.5 p-1 sm:p-1.5'
      }
      dir={dir}
    >
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 ${
            isRtl ? 'left-4' : 'right-4'
          } z-50 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold shadow-lg ${
            toast.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-600" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Compact Top Module Header Bar (Auto Full-Width & Full-Screen Optimized) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm">
            <ClipboardList className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-sm font-extrabold text-slate-900 sm:text-base">
                {wd.moduleTitle}
              </h1>
              {activeSection !== 'new_entry' && (
                <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                  <Lock className="h-3 w-3 text-indigo-600" />
                  {wd.viewOnlyBadge}
                </span>
              )}
              {perms.create && (
                <button
                  type="button"
                  disabled={isEntryActive}
                  onClick={() => openFreshNewEntryForm()}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${getErpKeyBtnClass('f5New', !isEntryActive)}`}
                  title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.f5NewEntryShortcut}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>{wd.f5NewEntryShortcut}</span>
                </button>
              )}
              <button
                type="button"
                onClick={requestUndo}
                disabled={!isEntryActive}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${getErpKeyBtnClass('f3Undo', isEntryActive)}`}
                title={wd.btnUndoF3 || 'Undo (F3)'}
              >
                <Undo2 className="h-3.5 w-3.5 shrink-0" />
                <span>{wd.btnUndoF3 || 'Undo (F3)'}</span>
                {isEntryActive && undoStack.length > 0 && (
                  <span className="rounded bg-black/20 px-1 text-[9px] font-black">
                    {undoStack.length}
                  </span>
                )}
              </button>
            </div>
            <p className="truncate text-[10px] text-slate-500">{wd.moduleSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Zero Stock Impact Notice */}
          <div className="hidden items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] text-sky-900 2xl:flex">
            <Info className="h-3.5 w-3.5 shrink-0 text-sky-600" />
            <span className="font-bold">{wd.zeroStockNoticeTitle}:</span>
            <span>{wd.zeroStockNoticeBody}</span>
          </div>

          {/* Branch Indicator / Switcher (Super Admin only) */}
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
            <Building2 className="h-3.5 w-3.5 text-indigo-600" />
            <span className="font-semibold text-slate-600">{wd.branchLabel}:</span>
            {canSwitchBranches ? (
              <select
                value={effectiveBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-bold text-slate-900"
              >
                {activeBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.shopName || b.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-bold text-slate-900">
                {activeBranch.shopName || activeBranch.name}
              </span>
            )}
          </div>

          {/* Full Screen / Normal Screen Toggle */}
          <button
            type="button"
            onClick={() => setIsFullScreen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
            title={
              isFullScreen
                ? wd.btnNormalScreen || wd.btnExitFullScreen || 'Normal Screen'
                : wd.btnFullScreen || 'Full Screen'
            }
          >
            {isFullScreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5 text-indigo-600" />
                <span>{wd.btnNormalScreen || wd.btnExitFullScreen || 'Normal Screen'}</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5 text-indigo-600" />
                <span>{wd.btnFullScreen || 'Full Screen'}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Supervisor Read-Only Notice */}
      {!perms.create && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
          <Eye className="h-4 w-4 text-amber-600" />
          <span>{wd.readOnlySupervisorNotice}</span>
        </div>
      )}

      {/* 10-Section Navigation Strip (Item-Level Counts for Sending / Pending / Receiving) */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('all')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navAllRecords}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'all'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          <span>{wd.navAllRecords}</span>
          <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">
            {overallSummary.totalRecords}
          </span>
        </button>

        {perms.create && (
          <button
            type="button"
            disabled={isEntryActive}
            onClick={() => openFreshNewEntryForm()}
            title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navNewEntry}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${getErpKeyBtnClass('f5New', !isEntryActive)}`}
          >
            <PlusCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{activeDraftEntryId ? wd.formHeadingEdit : wd.navNewEntry}</span>
          </button>
        )}

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('sending')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.statusSendingItem}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'sending'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
          }`}
        >
          <Send className="h-3.5 w-3.5" />
          <span>{wd.statusSendingItem}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {overallSummary.sendingCount}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('pending')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.statusPendingItem}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'pending'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{wd.statusPendingItem}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {overallSummary.pendingCount}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('received')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.statusReceivingItem}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'received'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
          }`}
        >
          <PackageCheck className="h-3.5 w-3.5" />
          <span>{wd.statusReceivingItem}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {overallSummary.productReceivedCount}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('change_received')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.statusChangeItemReceived}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'change_received'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span>{wd.statusChangeItemReceived}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {overallSummary.changeReceivedCount}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('return_received')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.statusReturnBillReceived}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'return_received'
              ? 'bg-violet-600 text-white shadow-sm'
              : 'border border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'
          }`}
        >
          <FileCheck2 className="h-3.5 w-3.5" />
          <span>{wd.statusReturnBillReceived}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {overallSummary.returnBillReceivedCount}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('contacts')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navContacts}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'contacts'
              ? 'bg-slate-800 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>{wd.navContacts}</span>
          <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px]">
            {branchContacts.length}
          </span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() => setActiveSection('reports')}
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navReports}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            activeSection === 'reports'
              ? 'bg-slate-800 text-white shadow-sm'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <FileBarChart2 className="h-3.5 w-3.5" />
          <span>{wd.navReports}</span>
        </button>

        <button
          type="button"
          disabled={isEntryActive}
          onClick={() =>
            openPrintModalWith(
              visibleTableEntries.length > 0 ? visibleTableEntries : allBranchEntries,
              selectedPrintIds,
              selectedPrintIds.length > 0 ? 'selected' : 'complete',
              wd.moduleTitle
            )
          }
          title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navPrint}
          className={`ms-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${getErpKeyBtnClass('f8Print', !isEntryActive)}`}
        >
          <Printer className="h-3.5 w-3.5 shrink-0" />
          <span>{wd.navPrint}</span>
        </button>
      </div>

      {/* =====================================================================
          SECTION 1: SALES-INVOICE-STYLE ENTRY SHEET
          - Auto Date (Qatar) + Auto Unique Bill Number (WR-00001)
          - Rapid Barcode Scanning + Live Product Name Search -> Auto Supplier & Purchase Cost
          - Exact 9-Column Grid (Wider Code, Barcode, Description + Purchase Cost + Total Cost)
          - Internal Grid Scroll (4–5 visible rows — page never stretches!)
          - Per-Row Save & Instant Lock + Password-Protected Edit Below Table
         ===================================================================== */}
      {activeSection === 'new_entry' && (perms.create || (activeDraftEntryId && perms.edit)) && (
        <div className="flex flex-col rounded-xl border border-indigo-200 bg-white shadow-sm">
          {/* Sales Invoice Style Top Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-0.5 font-mono text-xs font-extrabold text-white">
                <Barcode className="h-3.5 w-3.5" />
                {activeDraftEntry?.entryNumber || nextEntryNumberPreview}
              </span>
              <span className="text-xs font-extrabold text-slate-900">
                {activeDraftEntryId ? wd.formHeadingEdit : wd.formHeadingNew}
              </span>
              {activeDraftEntry?.lastEditedBy && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  <ShieldCheck className="h-3 w-3 text-amber-600" />
                  {wd.lastEditedMeta
                    .replace('{user}', activeDraftEntry.lastEditedBy)
                    .replace('{time}', formatDisplayDateTime(activeDraftEntry.lastEditedAt))}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                <span>
                  {wd.printTotalQty}: <strong className="text-slate-900">{sheetTotals.totalQty}</strong>
                </span>
                <span className="text-slate-300">|</span>
                <span>
                  {wd.totalCostLabel || 'Total Cost'}:{' '}
                  <strong className="text-emerald-700">{formatAmount(sheetTotals.totalCost)}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={requestUndo}
                disabled={!isEntryActive}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${getErpKeyBtnClass('f3Undo', isEntryActive)}`}
                title={wd.btnUndoF3 || 'Undo (F3)'}
              >
                <Undo2 className="h-3 w-3 shrink-0" />
                <span>{wd.btnUndoF3 || 'Undo (F3)'}</span>
              </button>
              <button
                type="button"
                onClick={() => openFreshNewEntryForm({ type: entryType, preserveUndo: true })}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${getErpKeyBtnClass('utility', isEntryActive)}`}
              >
                <RotateCcw className="h-3 w-3 shrink-0" />
                <span>{wd.btnClearForm}</span>
              </button>
              <button
                type="button"
                disabled={isEntryActive}
                onClick={() => setActiveSection('all')}
                title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : wd.navAllRecords}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-400 cursor-not-allowed opacity-55"
              >
                <Lock className="h-3 w-3" />
                {wd.navAllRecords}
              </button>
            </div>
          </div>

          <div className="space-y-1.5 p-2">
            {/* Compact Sales-Invoice Style Metadata Strip (Fixed above Product Grid) */}
            <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2 md:grid-cols-12">
              <div className="md:col-span-3">
                <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {wd.colEntryType}
                </label>
                <select
                  value={entryType}
                  onChange={(e) => handleEntryTypeSwitch(e.target.value as WarrantyDiaryEntryType)}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900"
                >
                  <option value="receipt_product">{wd.tabReceiptTitle}</option>
                  <option value="change_receipt_product">{wd.tabChangeTitle}</option>
                  <option value="bill_return_received">{wd.tabReturnTitle}</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {wd.colDate} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {entryType === 'bill_return_received'
                    ? wd.labelReturnBillRequired
                    : wd.colBillNumber}
                  {entryType === 'bill_return_received' && <span className="text-rose-600"> *</span>}
                </label>
                <input
                  type="text"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  placeholder={nextEntryNumberPreview}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-indigo-800"
                />
              </div>

              <div className="md:col-span-3">
                <div className="mb-0.5 flex items-center justify-between">
                  <label className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                    {wd.colSupplier}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSupplierCompany(headerSupplierName.trim());
                      setShowQuickSupplierModal(true);
                    }}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-700 hover:underline"
                  >
                    <UserPlus className="h-3 w-3" />
                    {wd.btnAddSupplierContact}
                  </button>
                </div>
                <input
                  type="text"
                  list="wd-branch-suppliers-list"
                  value={headerSupplierName}
                  onChange={(e) => setHeaderSupplierName(e.target.value)}
                  placeholder={wd.placeholderSupplierName}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900"
                />
                <datalist id="wd-branch-suppliers-list">
                  {branchSuppliers.map((sup) => (
                    <option key={sup} value={sup} />
                  ))}
                </datalist>
              </div>

              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-slate-600">
                  {wd.colCarriedBy}
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute start-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={carriedBy}
                    onChange={(e) => setCarriedBy(e.target.value)}
                    placeholder={wd.placeholderCarriedBy}
                    className="h-7 w-full rounded border border-slate-300 bg-white pe-2 ps-7 text-xs font-medium text-slate-900"
                  />
                </div>
              </div>

              {/* Second compact row: Contact picker, Contact Name, Mobile, Notes */}
              <div className="md:col-span-3">
                <select
                  value={selectedContactId}
                  onChange={(e) => handleContactPickerChange(e.target.value)}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                >
                  <option value="">{wd.optionManualContact}</option>
                  {branchContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.contactName} ({c.mobileNumber})
                      {c.companyName ? ` — ${c.companyName}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder={wd.placeholderContactName}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                />
              </div>
              <div className="md:col-span-2">
                <input
                  type="text"
                  value={contactMobile}
                  onChange={(e) => setContactMobile(e.target.value)}
                  placeholder={wd.placeholderContactMobile}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                />
              </div>
              <div className="md:col-span-5">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={wd.placeholderNotes}
                  className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                />
              </div>
            </div>

            {/* Optional Change Product Original / Replacement banner */}
            {entryType === 'change_receipt_product' && (
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-1.5 md:grid-cols-2">
                <input
                  type="text"
                  value={originalProductName}
                  onChange={(e) => setOriginalProductName(e.target.value)}
                  placeholder={wd.placeholderOriginalProductName}
                  className="h-7 w-full rounded border border-emerald-300 bg-white px-2 text-xs text-slate-900"
                />
                <input
                  type="text"
                  value={replacementProductName}
                  onChange={(e) => setReplacementProductName(e.target.value)}
                  placeholder={wd.labelReplacementProductName}
                  className="h-7 w-full rounded border border-emerald-300 bg-white px-2 text-xs text-slate-900"
                />
              </div>
            )}

            {duplicateAlert && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>{duplicateAlert}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDuplicateAlert(null)}
                  className="text-amber-700 hover:text-amber-950"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {formError && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>{formError}</span>
              </div>
            )}

            {/* ===============================================================
                PRIMARY PRODUCT ENTRY GRID (Sales-Invoice Style)
                - Separate top search bar REMOVED — this Product Grid IS the primary entry system!
                - Display Size column REMOVED — RAM & Storage GB combined inside Description!
                - Catalog-selected products (via Barcode Scan or Product Name Search):
                  Name, Description (RAM/Storage), Company, Item Code are auto-filled & READ-ONLY!
                - Internal vertical scroll (4–5 visible rows — page never stretches!)
               =============================================================== */}
            <div
              ref={gridScrollContainerRef}
              className={`${
                isFullScreen ? 'max-h-[340px]' : 'max-h-[230px]'
              } overflow-x-auto overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-inner`}
            >
              <table className="min-w-[1440px] w-full border-collapse text-start text-xs">
                <thead className="sticky top-0 z-10 bg-slate-800 text-[11px] font-bold uppercase tracking-wide text-white">
                  <tr>
                    <th className="w-8 border-r border-slate-700 px-1.5 py-2 text-center">#</th>
                    <th className="w-28 border-r border-slate-700 px-2 py-2">{wd.colItemCode}</th>
                    <th className="w-40 border-r border-slate-700 bg-cyan-900/60 px-2 py-2">
                      {wd.colBarcode}
                    </th>
                    <th className="min-w-[220px] border-r border-slate-700 px-2 py-2">
                      {wd.colProductName}
                    </th>
                    <th className="min-w-[230px] border-r border-slate-700 px-2 py-2">
                      {wd.colDescription || 'Description (RAM / Storage)'}
                    </th>
                    <th className="w-28 border-r border-slate-700 px-2 py-2">{wd.colCompanyName}</th>
                    <th className="w-16 border-r border-slate-700 px-2 py-2 text-center">
                      {wd.colQuantity}
                    </th>
                    <th className="w-24 border-r border-slate-700 px-2 py-2 text-end">
                      {wd.colPurchaseCost || 'Purchase Cost'}
                    </th>
                    <th className="w-24 border-r border-slate-700 bg-emerald-900/40 px-2 py-2 text-end">
                      {wd.colTotalCost || 'Total Cost'}
                    </th>
                    <th className="w-56 border-r border-slate-700 px-2 py-2">{wd.colSupplier}</th>
                    <th className="w-36 border-r border-slate-700 px-2 py-2">{wd.colStatus}</th>
                    <th className="w-24 px-2 py-2 text-center">{wd.colSave}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {productRows.map((row, idx) => {
                    const isRowSaving = savingRowId === row.id;
                    const rowTotalCost = computeRowTotalCost(row.quantity, row.purchaseCost);
                    const isCatalogReadOnly = Boolean(row.isFromCatalog) && !row.isLocked;
                    const hasPurchaseMatches =
                      !row.isLocked &&
                      Array.isArray(row.purchaseMatches) &&
                      row.purchaseMatches.length > 0;
                    const needsSupplierChoice =
                      !row.isLocked &&
                      Boolean(row.hasMultipleSuppliers) &&
                      !row.supplierName.trim();
                    const showSupplierDropdown =
                      !row.isLocked &&
                      (Boolean(row.hasMultipleSuppliers) ||
                        (Array.isArray(row.purchaseMatches) && row.purchaseMatches.length > 1) ||
                        branchSuppliers.length > 0);
                    const matchedPurchaseKey = hasPurchaseMatches
                      ? row.purchaseMatches!.find(
                          (m) =>
                            m.purchaseId === row.purchaseId &&
                            m.supplierName === row.supplierName &&
                            m.purchaseCost === (Number(row.purchaseCost) || 0)
                        )
                        ? `${row.purchaseId || ''}|${row.supplierName}|${Number(row.purchaseCost) || 0}`
                        : ''
                      : '';
                    const supplierSelectValue =
                      matchedPurchaseKey ||
                      (row.supplierName.trim() &&
                      branchSuppliers.includes(row.supplierName.trim())
                        ? `existing:${row.supplierName.trim()}`
                        : '');

                    return (
                      <tr
                        key={row.id}
                        className={
                          row.isLocked
                            ? 'bg-emerald-50/40'
                            : 'bg-white hover:bg-slate-50/80'
                        }
                      >
                        <td className="border-r border-slate-200 px-1.5 py-1 text-center font-mono text-[11px] font-bold text-slate-500">
                          {idx + 1}
                        </td>

                        {/* 1. Item Code (Read-Only when populated from Barcode/Catalog) */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            type="text"
                            value={row.itemCode}
                            disabled={row.isLocked}
                            readOnly={Boolean(row.isFromCatalog)}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'itemCode', e.target.value)
                            }
                            placeholder="ITEM CODE"
                            title={
                              isCatalogReadOnly
                                ? wd.badgeCatalogReadOnly || 'Auto-filled from Catalog (Read-Only)'
                                : undefined
                            }
                            className={`h-7 w-full rounded border px-2 font-mono text-xs text-slate-900 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent disabled:font-semibold ${
                              isCatalogReadOnly
                                ? 'cursor-default border-slate-200 bg-slate-100 font-semibold text-slate-700'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                        </td>

                        {/* 2. Barcode (Scan + Enter -> Auto Populate + Auto Next Row & Focus) */}
                        <td className="border-r border-slate-200 bg-cyan-50/30 p-1">
                          <input
                            ref={(el) => {
                              barcodeInputRefs.current[row.id] = el;
                            }}
                            type="text"
                            value={row.barcode}
                            disabled={row.isLocked}
                            readOnly={Boolean(row.isFromCatalog && row.barcode)}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'barcode', e.target.value)
                            }
                            onKeyDown={(e) => handleBarcodeKeyDown(e, row.id, idx)}
                            placeholder="Scan Barcode + Enter"
                            className={`h-7 w-full rounded border px-2 font-mono text-xs font-semibold text-slate-900 focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-200 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent ${
                              isCatalogReadOnly && row.barcode
                                ? 'cursor-default border-cyan-200 bg-slate-100 text-slate-700'
                                : 'border-cyan-400 bg-white'
                            }`}
                          />
                        </td>

                        {/* 3. Product Name (Live Search inside grid cell; Read-Only when catalog-selected!) */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            ref={(el) => {
                              productNameInputRefs.current[row.id] = el;
                            }}
                            type="text"
                            value={row.productName}
                            disabled={row.isLocked}
                            readOnly={Boolean(row.isFromCatalog)}
                            onFocus={() => {
                              if (!row.isLocked && !row.isFromCatalog) {
                                setActiveProductSearchRowId(row.id);
                                setActiveProductSearchIdx(0);
                                updateSearchDropdownPosition(row.id);
                              }
                            }}
                            onBlur={() => {
                              window.setTimeout(() => {
                                setActiveProductSearchRowId((curr) =>
                                  curr === row.id ? null : curr
                                );
                              }, 180);
                            }}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'productName', e.target.value)
                            }
                            onKeyDown={(e) => handleProductNameKeyDown(e, row.id)}
                            placeholder={wd.placeholderProductName}
                            title={
                              isCatalogReadOnly
                                ? wd.badgeCatalogReadOnly || 'Auto-filled from Catalog (Read-Only)'
                                : undefined
                            }
                            className={`h-7 w-full rounded border px-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent ${
                              isCatalogReadOnly
                                ? 'cursor-default border-slate-200 bg-slate-100 text-slate-800'
                                : 'border-slate-300 bg-white'
                            }`}
                          />
                        </td>

                        {/* 4. Description (Combined RAM & Storage GB + Description; Read-Only when catalog-selected!) */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            type="text"
                            value={row.description}
                            disabled={row.isLocked}
                            readOnly={Boolean(row.isFromCatalog)}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'description', e.target.value)
                            }
                            placeholder={wd.colDescription || 'RAM / Storage & Description'}
                            title={
                              isCatalogReadOnly
                                ? wd.badgeCatalogReadOnly || 'Auto-filled from Catalog (Read-Only)'
                                : row.description
                            }
                            className={`h-7 w-full rounded border px-1.5 text-xs disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent ${
                              isCatalogReadOnly
                                ? 'cursor-default border-slate-200 bg-slate-100 font-semibold text-slate-700'
                                : 'border-slate-300 bg-white text-slate-800'
                            }`}
                          />
                        </td>

                        {/* 5. Company / Brand (Read-Only when catalog-selected!) */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            type="text"
                            value={row.companyName}
                            disabled={row.isLocked}
                            readOnly={Boolean(row.isFromCatalog)}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'companyName', e.target.value)
                            }
                            placeholder={wd.colCompanyName}
                            title={
                              isCatalogReadOnly
                                ? wd.badgeCatalogReadOnly || 'Auto-filled from Catalog (Read-Only)'
                                : undefined
                            }
                            className={`h-7 w-full rounded border px-1.5 text-xs disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent ${
                              isCatalogReadOnly
                                ? 'cursor-default border-slate-200 bg-slate-100 font-medium text-slate-700'
                                : 'border-slate-300 bg-white text-slate-900'
                            }`}
                          />
                        </td>

                        {/* 6. Quantity */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            type="number"
                            min={1}
                            step="1"
                            value={row.quantity}
                            disabled={row.isLocked}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'quantity', e.target.value)
                            }
                            className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-center font-mono text-xs font-bold text-slate-900 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent"
                          />
                        </td>

                        {/* 7. Purchase Cost (Actual Purchase Cost — NEVER Selling Price) */}
                        <td className="border-r border-slate-200 p-1">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.purchaseCost}
                            disabled={row.isLocked}
                            onChange={(e) =>
                              handleUpdateProductRow(row.id, 'purchaseCost', e.target.value)
                            }
                            className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-end font-mono text-xs font-bold text-indigo-800 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent"
                          />
                        </td>

                        {/* 8. Total Cost (Auto-Calculated: Quantity × Purchase Cost) */}
                        <td className="border-r border-slate-200 bg-emerald-50/40 px-2 py-1 text-end font-mono text-xs font-extrabold text-emerald-800">
                          {formatAmount(rowTotalCost)}
                        </td>

                        {/* 9. Supplier Name (Per-Item — Auto ONLY if 1 Supplier; Pick from Purchase History, Existing List, OR Type Manually) */}
                        <td className="border-r border-slate-200 p-1">
                          <div className="space-y-0.5">
                            <input
                              type="text"
                              list="wd-branch-suppliers-list"
                              value={row.supplierName}
                              disabled={row.isLocked}
                              onChange={(e) =>
                                handleUpdateProductRow(row.id, 'supplierName', e.target.value)
                              }
                              placeholder={
                                needsSupplierChoice
                                  ? wd.selectSupplierRequiredHint || 'Select or type Supplier...'
                                  : wd.colSupplier
                              }
                              className={`h-7 w-full rounded border px-1.5 text-xs font-medium text-slate-900 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent ${
                                needsSupplierChoice
                                  ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-300'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            {showSupplierDropdown && (
                              <select
                                value={supplierSelectValue}
                                onChange={(e) =>
                                  handleSelectPurchaseMatchForRow(row.id, e.target.value)
                                }
                                className={`h-6 w-full rounded border px-1 text-[10px] font-bold ${
                                  needsSupplierChoice
                                    ? 'border-amber-500 bg-amber-100 text-amber-950'
                                    : 'border-indigo-200 bg-indigo-50/70 text-indigo-900'
                                }`}
                                title={
                                  wd.selectPurchaseSupplierHint ||
                                  'Select Supplier from Purchase History or Existing Supplier List'
                                }
                              >
                                <option value="">
                                  {needsSupplierChoice
                                    ? `— ${wd.multipleSuppliersSelectOption || 'Select Supplier'} (${row.distinctSuppliers?.length || row.purchaseMatches?.length || 2}) —`
                                    : `— ${wd.multipleSuppliersSelectOption || 'Select Supplier'} —`}
                                </option>
                                {hasPurchaseMatches && (
                                  <optgroup label={wd.selectPurchaseSupplierHint || 'Purchase History'}>
                                    {row.purchaseMatches!.map((pm, pmIdx) => (
                                      <option
                                        key={`${pm.purchaseId}_${pmIdx}`}
                                        value={`${pm.purchaseId}|${pm.supplierName}|${pm.purchaseCost}`}
                                      >
                                        {pm.supplierName} — {formatAmount(pm.purchaseCost)}
                                        {pm.purchaseDate ? ` (${pm.purchaseDate})` : ''}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                                {branchSuppliers.length > 0 && (
                                  <optgroup label={wd.colSupplier}>
                                    {branchSuppliers.map((sup) => (
                                      <option key={`ex_${sup}`} value={`existing:${sup}`}>
                                        {sup}
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </select>
                            )}
                          </div>
                        </td>

                        {/* 10. Product Status (Independent Per Item; Default = Sending Item) */}
                        <td className="border-r border-slate-200 p-1">
                          <select
                            value={row.status}
                            disabled={row.isLocked || entryType === 'bill_return_received'}
                            onChange={(e) =>
                              handleUpdateProductRow(
                                row.id,
                                'status',
                                e.target.value as WarrantyDiaryStatus
                              )
                            }
                            className={`h-7 w-full rounded border px-1.5 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-90 ${getStatusBadgeClasses(
                              row.status
                            )}`}
                          >
                            <option value="SENDING_PRODUCT">{wd.statusSendingItem}</option>
                            <option value="PENDING_PRODUCT">{wd.statusPendingItem}</option>
                            <option value="PRODUCT_RECEIVED">{wd.statusReceivingItem}</option>
                            <option value="CHANGE_PRODUCT_RECEIVED">
                              {wd.statusChangeItemReceived}
                            </option>
                            <option value="RETURN_BILL_RECEIVED">
                              {wd.statusReturnBillReceived}
                            </option>
                          </select>
                        </td>

                        {/* Per-Row Save Button (Locks row immediately on Save!) */}
                        <td className="p-1 text-center">
                          {row.isLocked ? (
                            <span className="inline-flex items-center justify-center gap-1 rounded border border-emerald-300 bg-emerald-100 px-2 py-1 text-[10px] font-extrabold text-emerald-900">
                              <Lock className="h-3 w-3" />
                              {wd.badgeLocked}
                            </span>
                          ) : (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                disabled={isRowSaving || !row.productName.trim()}
                                onClick={() => void handleSaveSingleRow(row)}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                <Save className="h-3 w-3" />
                                {wd.btnSaveRow}
                              </button>
                              {productRows.length > 1 && !row.isPersisted && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveProductRow(row.id)}
                                  className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                                  title={wd.btnRemoveProductRow}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Anchored Non-Clipping Floating Product Name Search Dropdown (never clipped by grid scroll!) */}
            {activeSearchRow && inlineProductSuggestions.length > 0 && searchDropdownAnchor && (
              <div
                style={{
                  top: `${searchDropdownAnchor.top}px`,
                  left: `${searchDropdownAnchor.left}px`,
                  width: `${searchDropdownAnchor.width}px`,
                }}
                className="fixed z-50 max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-indigo-300 bg-white shadow-2xl"
              >
                {inlineProductSuggestions.map((item, sIdx) => {
                  const isHighlighted = sIdx === activeProductSearchIdx;
                  return (
                    <button
                      key={`${item.id}_${item.barcode}_${sIdx}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySuggestionToRow(activeSearchRow.id, item);
                      }}
                      className={`flex w-full flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-start text-xs transition ${
                        isHighlighted ? 'bg-indigo-100' : 'hover:bg-indigo-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900">{item.name}</span>
                          {item.companyName && (
                            <span className="text-[11px] text-slate-500">
                              ({item.companyName})
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <div className="mt-0.5 text-[11px] font-semibold text-indigo-800">
                            {item.description}
                          </div>
                        )}
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-600">
                          {item.itemCode && (
                            <span className="font-mono font-semibold text-slate-700">
                              {wd.colItemCode}: {item.itemCode}
                            </span>
                          )}
                          {item.barcode && (
                            <span className="font-mono text-cyan-800">
                              {wd.colBarcode}: {item.barcode}
                            </span>
                          )}
                          {item.hasMultipleSuppliers ? (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
                              {wd.multipleSuppliersSelectOption || 'Select Supplier'} (
                              {item.distinctSuppliers?.length || item.purchaseMatches?.length || 2})
                            </span>
                          ) : item.supplierName ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800">
                              {wd.colSupplier}: {item.supplierName}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="shrink-0 text-end font-mono text-[11px] font-extrabold text-indigo-800">
                        {wd.colPurchaseCost || 'Purchase Cost'}: {formatAmount(item.purchaseCost)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Footer Action Bar Pinned Below Product Grid: + Add Item | Save All Unlocked | Undo (F3) | Edit (Password Required) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleAddProductRow();
                    scrollGridToBottom();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {wd.btnAddItem}
                </button>

                {sheetTotals.unlockedFilledCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleSaveAllUnlockedRows()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {wd.btnSaveAllRows} ({sheetTotals.unlockedFilledCount})
                  </button>
                )}

                <button
                  type="button"
                  onClick={requestUndo}
                  disabled={undoStack.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-950 shadow-sm hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Undo2 className="h-3.5 w-3.5 text-amber-700" />
                  <span>{wd.btnUndoF3 || 'Undo (F3)'}</span>
                </button>

                {sheetTotals.lockedCount > 0 && perms.edit && (
                  <button
                    type="button"
                    onClick={() => requestPasswordToEdit({ kind: 'sheet_unlock_all' })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-sm hover:bg-amber-100"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                    {wd.btnEditWithPassword}
                  </button>
                )}
              </div>

              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                <Barcode className="h-3.5 w-3.5 text-cyan-700" />
                {wd.scanBarcodeEnterHint}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 2: VIEW-ONLY ITEM-LEVEL RECORDS TABLE
          (All / Sending Item / Pending Item / Receiving Item / Change / Return)
          - Every row is strictly View-Only & Locked
          - Edit (Password Required) button below list + on inspector panel
         ===================================================================== */}
      {isRecordsSection && (
        <div className="space-y-3">
          {/* View-Only Protection Info & Filters Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <Lock className="h-4 w-4 text-indigo-600" />
                <span className="font-semibold text-slate-800">{wd.itemLevelViewNotice}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedPrintIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      openPrintModalWith(
                        visibleTableEntries,
                        selectedPrintIds,
                        selectedPrintIds.length === 1
                          ? 'single'
                          : selectedPrintIds.length === 2
                          ? 'two'
                          : 'selected',
                        wd.moduleTitle
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {wd.btnPrintSelected} ({selectedPrintIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleExportExcel(visibleTableEntries, activeSection)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  {wd.btnExportExcel}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="relative sm:col-span-4">
                <Search className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={wd.searchPlaceholder}
                  className="w-full rounded-lg border border-slate-300 py-1.5 pe-3 ps-8 text-xs text-slate-900"
                />
              </div>
              <div className="sm:col-span-3">
                <select
                  value={filterType}
                  onChange={(e) =>
                    setFilterType(e.target.value as 'all' | WarrantyDiaryEntryType)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="all">{wd.filterAllTypes}</option>
                  <option value="receipt_product">{wd.badgeReceipt}</option>
                  <option value="change_receipt_product">{wd.badgeChange}</option>
                  <option value="bill_return_received">{wd.badgeReturn}</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5 sm:col-span-5">
                <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                  {wd.dateFromLabel}
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                  {wd.dateToLabel}
                </span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                {(searchQuery || filterType !== 'all' || dateFrom || dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFilterType('all');
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
                    title={wd.btnClearForm}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Spacious Vertically Scrollable Item-Level Table */}
          <div
            className={`overflow-hidden rounded-xl border bg-white shadow-sm ${
              activeSection === 'pending'
                ? 'border-amber-300'
                : activeSection === 'sending'
                ? 'border-blue-300'
                : 'border-slate-200'
            }`}
          >
            {isSpaciousStatusSection && (
              <div
                className={`flex items-center justify-between border-b px-4 py-2 text-xs font-extrabold ${
                  activeSection === 'pending'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-blue-200 bg-blue-50 text-blue-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  {activeSection === 'pending' ? (
                    <Clock className="h-4 w-4 text-amber-600" />
                  ) : (
                    <Send className="h-4 w-4 text-blue-600" />
                  )}
                  <span>
                    {activeSection === 'pending' ? wd.statusPendingItem : wd.statusSendingItem} (
                    {visibleItemRows.length})
                  </span>
                </div>
                <span className="font-semibold opacity-80">{wd.btnEditWithPassword}</span>
              </div>
            )}

            <div
              className={`overflow-auto ${
                isSpaciousStatusSection ? 'max-h-[580px]' : 'max-h-[460px]'
              }`}
            >
              {visibleItemRows.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <ClipboardList className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  <p className="text-sm font-bold text-slate-700">{wd.emptyStateTitle}</p>
                  <p className="mt-1 text-xs text-slate-500">{wd.emptyStateHint}</p>
                </div>
              ) : (
                <table className="min-w-[1320px] w-full border-collapse text-start text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-bold uppercase tracking-wide text-slate-700">
                    <tr>
                      <th className="w-8 border-b border-slate-200 px-2 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            visibleTableEntries.length > 0 &&
                            visibleTableEntries.every((e) => selectedPrintIds.includes(e.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPrintIds(visibleTableEntries.map((r) => r.id));
                            } else {
                              setSelectedPrintIds([]);
                            }
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                      </th>
                      <th className="border-b border-slate-200 px-2.5 py-2.5">
                        {wd.colEntryNumber} / {wd.colDate}
                      </th>
                      <th className="border-b border-slate-200 px-2.5 py-2.5">{wd.colItemCode}</th>
                      <th className="border-b border-slate-200 px-2.5 py-2.5">{wd.colBarcode}</th>
                      <th className="min-w-[260px] border-b border-slate-200 px-2.5 py-2.5">
                        {wd.colDescriptionProduct}
                      </th>
                      <th className="border-b border-slate-200 px-2.5 py-2.5">{wd.colCompanyName}</th>
                      <th className="w-14 border-b border-slate-200 px-2 py-2.5 text-center">
                        {wd.colQuantity}
                      </th>
                      <th className="w-24 border-b border-slate-200 px-2.5 py-2.5 text-end">
                        {wd.colPurchaseCost || 'Purchase Cost'}
                      </th>
                      <th className="w-24 border-b border-slate-200 px-2.5 py-2.5 text-end">
                        {wd.colTotalCost || 'Total Cost'}
                      </th>
                      <th className="min-w-[140px] border-b border-slate-200 px-2.5 py-2.5">
                        {wd.colSupplier}
                      </th>
                      <th className="border-b border-slate-200 px-2.5 py-2.5">{wd.colStatus}</th>
                      <th className="min-w-[140px] border-b border-slate-200 px-2.5 py-2.5 text-end">
                        {wd.colActions}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {visibleItemRows.map(({ entry, item, itemStatus }) => {
                      const isInspected = inspectedEntryId === entry.id;
                      const isChecked = selectedPrintIds.includes(entry.id);
                      const cellPad = isSpaciousStatusSection ? 'px-2.5 py-3' : 'px-2.5 py-2';

                      return (
                        <tr
                          key={`${entry.id}_${item.id}`}
                          onClick={() => setInspectedEntryId(entry.id)}
                          onDoubleClick={() => {
                            if (perms.edit) {
                              requestPasswordToEdit({
                                kind: 'open_entry_edit',
                                entry,
                                focusItemId: item.id,
                              });
                            }
                          }}
                          className={`cursor-pointer select-none transition ${
                            isInspected ? 'bg-indigo-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            className="px-2 py-2 text-center align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => togglePrintCheckbox(entry.id)}
                              className="mt-1 h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                            />
                          </td>

                          <td className={`${cellPad} align-top`}>
                            <div className="font-mono text-xs font-extrabold text-slate-900">
                              {entry.entryNumber || entry.id.slice(0, 10)}
                            </div>
                            <div className="text-[10px] font-medium text-slate-500">
                              {formatDisplayDate(entry.entryDate)}
                            </div>
                          </td>

                          <td className={`${cellPad} align-top font-mono text-xs text-slate-700`}>
                            {item.itemCode || '-'}
                          </td>

                          <td className={`${cellPad} align-top font-mono text-xs text-slate-800`}>
                            {item.barcode || '-'}
                          </td>

                          <td className={`${cellPad} align-top`}>
                            <div className="font-bold text-slate-900">{item.productName}</div>
                            {item.description && (
                              <div className="text-[11px] font-medium text-indigo-800">
                                {item.description}
                              </div>
                            )}
                            {entry.billNumber && (
                              <div className="text-[10px] text-slate-500">
                                {wd.colBillNumber}: {entry.billNumber}
                              </div>
                            )}
                          </td>

                          <td className={`${cellPad} align-top text-slate-700`}>
                            {item.companyName || '-'}
                          </td>

                          <td
                            className={`${cellPad} text-center align-top font-mono font-extrabold text-slate-900`}
                          >
                            {item.quantity}
                          </td>

                          <td
                            className={`${cellPad} text-end align-top font-mono font-semibold text-indigo-800`}
                          >
                            {formatAmount(getItemPurchaseCost(item))}
                          </td>

                          <td
                            className={`${cellPad} text-end align-top font-mono font-extrabold text-emerald-800`}
                          >
                            {formatAmount(getItemTotalCost(item))}
                          </td>

                          <td className={`${cellPad} align-top font-semibold text-slate-800`}>
                            {item.supplierName || entry.supplierName || '-'}
                          </td>

                          <td className={`${cellPad} align-top`}>
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                                itemStatus
                              )}`}
                            >
                              <Lock className="h-2.5 w-2.5 opacity-70" />
                              {getStatusLabel(itemStatus)}
                            </span>
                            {(item.lastEditedBy || entry.lastEditedBy) && (
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                {item.lastEditedBy || entry.lastEditedBy}
                              </div>
                            )}
                          </td>

                          <td
                            className={`${cellPad} text-end align-top`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {perms.edit && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    requestPasswordToEdit({
                                      kind: 'item_status_modal',
                                      entry,
                                      item,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-800 hover:bg-indigo-100"
                                  title={wd.btnUpdateStatus}
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  {wd.btnUpdateStatus}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  openPrintModalWith(
                                    visibleTableEntries,
                                    [entry.id],
                                    'single',
                                    `${wd.moduleTitle} — ${entry.entryNumber || entry.id.slice(0, 8)}`
                                  )
                                }
                                className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100"
                                title={wd.btnPrintOne}
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              {perms.delete &&
                                (pendingDeleteId === entry.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleConfirmDelete(entry.id)}
                                      className="rounded bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                                    >
                                      {wd.confirmDeleteBtn}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setPendingDeleteId(null)}
                                      className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] font-bold text-slate-600"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteId(entry.id)}
                                    className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                                    title={wd.actionDelete}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Bottom Action Strip Below Item List: Password-Protected Edit Button */}
            {visibleItemRows.length > 0 && perms.edit && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3.5 py-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <Lock className="h-3.5 w-3.5 text-emerald-700" />
                  {wd.viewOnlyHint}
                </span>
                <button
                  type="button"
                  disabled={!inspectedEntry}
                  onClick={() => {
                    if (inspectedEntry) {
                      requestPasswordToEdit({
                        kind: 'open_entry_edit',
                        entry: inspectedEntry,
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-sm hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <KeyRound className="h-3.5 w-3.5 text-amber-700" />
                  {wd.btnEditWithPassword}
                </button>
              </div>
            )}
          </div>

          {/* Read-Only Inspector, Per-Item List, Status History & Edit Audit Trail */}
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-indigo-600" />
                <h3 className="text-xs font-extrabold text-slate-900">
                  {wd.recordDetailsHeading}
                </h3>
              </div>
              {inspectedEntry && perms.edit && (
                <button
                  type="button"
                  onClick={() =>
                    requestPasswordToEdit({
                      kind: 'open_entry_edit',
                      entry: inspectedEntry,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-950 hover:bg-amber-100"
                >
                  <KeyRound className="h-3 w-3 text-amber-700" />
                  {wd.btnEditWithPassword}
                </button>
              )}
            </div>

            {!inspectedEntry ? (
              <p className="text-xs text-slate-500">{wd.selectRecordToInspect}</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="space-y-2 text-xs lg:col-span-7">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono font-bold text-white">
                      {inspectedEntry.entryNumber || inspectedEntry.id.slice(0, 10)}
                    </span>
                    <span className="font-semibold text-slate-700">
                      {formatDisplayDate(inspectedEntry.entryDate)}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                      <Lock className="h-3 w-3" />
                      {wd.badgeLocked}
                    </span>
                    {inspectedEntry.lastEditedBy && (
                      <span className="text-[11px] font-semibold text-amber-800">
                        {wd.lastEditedMeta
                          .replace('{user}', inspectedEntry.lastEditedBy)
                          .replace('{time}', formatDisplayDateTime(inspectedEntry.lastEditedAt))}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-4">
                    <div>
                      <span className="block text-[10px] font-semibold text-slate-500">
                        {wd.colSupplier}
                      </span>
                      <span className="font-bold text-slate-900">
                        {inspectedEntry.supplierName || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold text-slate-500">
                        {wd.colContact}
                      </span>
                      <span className="font-bold text-slate-900">
                        {inspectedEntry.contactName || '-'}{' '}
                        {inspectedEntry.contactMobile ? `(${inspectedEntry.contactMobile})` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold text-slate-500">
                        {wd.colCarriedBy}
                      </span>
                      <span className="font-bold text-slate-900">{inspectedEntry.carriedBy}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold text-slate-500">
                        {wd.totalCostLabel || 'Total Cost'}
                      </span>
                      <span className="font-mono font-extrabold text-emerald-800">
                        {formatAmount(inspectedEntry.totalCost ?? inspectedEntry.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 p-2.5">
                    <div className="mb-1.5 text-[11px] font-bold text-slate-700">
                      {wd.colProductName} ({wd.colQuantity}: {inspectedEntry.quantity})
                    </div>
                    <ul className="space-y-1.5">
                      {getEntryItems(inspectedEntry).map((it, idx) => {
                        const st = resolveItemStatus(it, inspectedEntry);
                        return (
                          <li
                            key={it.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50 px-2 py-1 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-900">
                                {idx + 1}. {it.itemCode ? `[${it.itemCode}] ` : ''}
                                {it.productName}
                              </span>
                              {it.companyName && (
                                <span className="ms-1 text-slate-600">({it.companyName})</span>
                              )}
                              <span className="ms-1.5 font-mono font-bold text-slate-700">
                                x{it.quantity}
                              </span>
                              <span className="ms-1.5 font-mono text-[11px] font-semibold text-indigo-700">
                                @ {formatAmount(getItemPurchaseCost(it))}
                              </span>
                              <span className="ms-1.5 font-mono font-bold text-emerald-700">
                                = {formatAmount(getItemTotalCost(it))}
                              </span>
                              {(it.supplierName || inspectedEntry.supplierName) && (
                                <span className="ms-1.5 font-semibold text-slate-700">
                                  • {it.supplierName || inspectedEntry.supplierName}
                                </span>
                              )}
                              {it.barcode && (
                                <span className="ms-1.5 font-mono text-[10px] text-slate-500">
                                  [{it.barcode}]
                                </span>
                              )}
                              {it.description && (
                                <div className="mt-0.5 text-[11px] text-slate-600">
                                  {it.description}
                                </div>
                              )}
                            </div>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                                st
                              )}`}
                            >
                              {getStatusLabel(st)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                {/* Status History & Edit Audit Trail (Who Edited, When, Old -> New Details) */}
                <div className="space-y-2.5 lg:col-span-5">
                  <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
                    <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-extrabold text-amber-950">
                      <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
                      {wd.editAuditHeading}
                    </h4>
                    {!inspectedEntry.editAuditLog || inspectedEntry.editAuditLog.length === 0 ? (
                      <p className="text-[11px] text-slate-500">
                        {wd.excelColCreatedBy}: {inspectedEntry.createdBy} (
                        {formatDisplayDateTime(inspectedEntry.createdAt)})
                      </p>
                    ) : (
                      <div className="max-h-40 space-y-1.5 overflow-y-auto">
                        {[...inspectedEntry.editAuditLog].reverse().map((log, i) => (
                          <div
                            key={`${log.editedAt}_${i}`}
                            className="rounded border border-amber-200/70 bg-white px-2 py-1.5 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {log.editedBy}{' '}
                                <span className="font-normal text-slate-500">
                                  ({log.editedByRole})
                                </span>
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {formatDisplayDateTime(log.editedAt)}
                              </span>
                            </div>
                            <div className="text-slate-700">{log.summary}</div>
                            {log.previousValue && (
                              <div className="mt-0.5 rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] text-rose-800">
                                <strong>{wd.oldValueLabel || 'Old'}:</strong> {log.previousValue}
                              </div>
                            )}
                            {log.newValue && (
                              <div className="mt-0.5 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-800">
                                <strong>{wd.newValueLabel || 'New'}:</strong> {log.newValue}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                    <h4 className="mb-1.5 text-xs font-extrabold text-slate-800">
                      {wd.statusHistoryHeading}
                    </h4>
                    {!inspectedEntry.statusHistory || inspectedEntry.statusHistory.length === 0 ? (
                      <p className="text-xs text-slate-500">{wd.statusHistoryEmpty}</p>
                    ) : (
                      <div className="max-h-32 space-y-1.5 overflow-y-auto">
                        {inspectedEntry.statusHistory.map((h, i) => (
                          <div
                            key={`${h.timestamp}_${i}`}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                                  h.status
                                )}`}
                              >
                                {getStatusLabel(h.status)}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {formatDisplayDate(h.date)}
                              </span>
                            </div>
                            <div className="mt-0.5 text-slate-700">
                              <span className="font-semibold">{h.updatedBy}</span>
                              {h.note ? ` — ${h.note}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 3: BRANCH-SPECIFIC CONTACTS & SUPPLIERS (ADD CONTACT)
         ===================================================================== */}
      {activeSection === 'contacts' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">{wd.contactsHeading}</h2>
              <p className="text-xs text-slate-500">{wd.contactsSubtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute start-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder={wd.contactsSearchPlaceholder}
                  className="rounded-lg border border-slate-300 py-1.5 pe-3 ps-8 text-xs"
                />
              </div>
              {perms.create && (
                <button
                  type="button"
                  onClick={openContactFormForAdd}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-indigo-700"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {wd.btnAddContact}
                </button>
              )}
            </div>
          </div>

          {showContactForm && perms.create && (
            <form
              onSubmit={handleSaveContactForm}
              className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5"
            >
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-extrabold text-indigo-900">
                  {editingContactId ? wd.btnEditContact : wd.btnAddContact}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowContactForm(false);
                    setEditingContactId(null);
                  }}
                  className="text-slate-500 hover:text-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    {wd.labelContactName} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={contactFormName}
                    onChange={(e) => setContactFormName(e.target.value)}
                    placeholder={wd.placeholderContactName}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    {wd.labelContactMobile} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={contactFormMobile}
                    onChange={(e) => setContactFormMobile(e.target.value)}
                    placeholder={wd.placeholderContactMobile}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    {wd.labelCompanySupplier}
                  </label>
                  <input
                    type="text"
                    value={contactFormCompany}
                    onChange={(e) => setContactFormCompany(e.target.value)}
                    placeholder={wd.placeholderCompanySupplier}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-bold text-slate-700">
                    {wd.colNotes}
                  </label>
                  <input
                    type="text"
                    value={contactFormNotes}
                    onChange={(e) => setContactFormNotes(e.target.value)}
                    placeholder={wd.placeholderNotes}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={contactFormIsSupplier}
                    onChange={(e) => setContactFormIsSupplier(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  {wd.labelMarkAsSupplier}
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowContactForm(false);
                      setEditingContactId(null);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    {wd.btnCancelEdit}
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {wd.btnSaveContact}
                  </button>
                </div>
              </div>
            </form>
          )}

          {filteredContacts.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-6 py-10 text-center">
              <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">{wd.contactsEmptyTitle}</p>
              <p className="mt-1 text-xs text-slate-500">{wd.contactsEmptyHint}</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-start text-xs">
                <thead className="bg-slate-100 text-[11px] font-bold text-slate-700">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2.5">{wd.labelContactName}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5">
                      {wd.labelContactMobile}
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2.5">{wd.colSupplier}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5">{wd.colNotes}</th>
                    <th className="border-b border-slate-200 px-3 py-2.5 text-end">
                      {wd.colActions}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredContacts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-bold text-slate-900">
                        {c.contactName}
                        <span
                          className={`ms-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            c.isSupplier
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {c.isSupplier ? wd.badgeSupplier : wd.badgeContact}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700">{c.mobileNumber}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800">
                        {c.companyName || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{c.notes || '-'}</td>
                      <td className="px-3 py-2.5 text-end">
                        <div className="flex items-center justify-end gap-1.5">
                          {perms.create && (
                            <button
                              type="button"
                              onClick={() => openFreshNewEntryForm({ contact: c })}
                              className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                            >
                              {wd.btnUseInNewEntry}
                            </button>
                          )}
                          {perms.edit && (
                            <button
                              type="button"
                              onClick={() => openContactFormForEdit(c)}
                              className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100"
                              title={wd.btnEditContact}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {perms.delete &&
                            (pendingDeleteContactId === c.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteContact(c.id)}
                                  className="rounded bg-rose-600 px-2 py-1 text-[10px] font-bold text-white"
                                >
                                  {wd.confirmDeleteBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteContactId(null)}
                                  className="rounded border border-slate-300 px-1.5 py-1 text-[10px]"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteContactId(c.id)}
                                className="rounded-md border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                                title={wd.actionDelete}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SECTION 4: DAILY / MONTHLY & SPECIALIZED REPORTS (8 Reports + Excel + Print)
         ===================================================================== */}
      {activeSection === 'reports' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="text-sm font-extrabold text-slate-900">{wd.reportsHeading}</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportExcel(reportEntries, reportTab)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <Download className="h-3.5 w-3.5" />
                {wd.btnExportExcel}
              </button>
              <button
                type="button"
                onClick={() =>
                  openPrintModalWith(
                    reportEntries,
                    [],
                    'complete',
                    `${wd.reportsHeading} — ${activeBranch.shopName || activeBranch.name}`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Printer className="h-3.5 w-3.5" />
                {wd.navPrint}
              </button>
            </div>
          </div>

          {/* 8 Report Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['daily', wd.reportDaily],
                ['monthly', wd.reportMonthly],
                ['sending', wd.reportSending],
                ['pending', wd.reportPending],
                ['received', wd.reportReceived],
                ['supplier_wise', wd.reportSupplierWise],
                ['contact_wise', wd.reportContactWise],
                ['status_history', wd.reportStatusHistory],
              ] as [ReportTabType, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setReportTab(key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  reportTab === key
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-2.5 text-xs">
            {reportTab === 'daily' && (
              <label className="flex items-center gap-2 font-bold text-slate-700">
                <Calendar className="h-4 w-4 text-indigo-600" />
                <span>{wd.dailyDateLabel}:</span>
                <input
                  type="date"
                  value={reportDailyDate}
                  onChange={(e) => setReportDailyDate(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
              </label>
            )}
            {reportTab === 'monthly' && (
              <label className="flex items-center gap-2 font-bold text-slate-700">
                <Calendar className="h-4 w-4 text-indigo-600" />
                <span>{wd.monthlyPeriodLabel}:</span>
                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
              </label>
            )}
            {reportTab === 'supplier_wise' && (
              <label className="flex items-center gap-2 font-bold text-slate-700">
                <span>{wd.filterBySupplier}:</span>
                <select
                  value={reportSupplierFilter}
                  onChange={(e) => setReportSupplierFilter(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  <option value="all">{wd.allSuppliers}</option>
                  {branchSuppliers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {reportTab === 'contact_wise' && (
              <label className="flex items-center gap-2 font-bold text-slate-700">
                <span>{wd.filterByContact}:</span>
                <select
                  value={reportContactFilter}
                  onChange={(e) => setReportContactFilter(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                >
                  <option value="all">{wd.allContacts}</option>
                  {branchContactNames.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <span className="ms-auto font-bold text-indigo-700">
              {wd.summaryTotalRecords}:{' '}
              {reportTab === 'status_history'
                ? statusHistoryReportRows.length
                : reportEntries.length}
            </span>
          </div>

          <div className="max-h-[480px] overflow-auto rounded-lg border border-slate-200">
            {reportTab === 'status_history' ? (
              <table className="w-full border-collapse text-start text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold text-slate-700">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colEntryNumber}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.labelStatusDate}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colSupplier}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colProductName}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colStatus}</th>
                    <th className="border-b border-slate-200 px-3 py-2">
                      {wd.labelStatusUpdatedBy}
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colNotes}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {statusHistoryReportRows.map((row, idx) => (
                    <tr key={`${row.entryNumber}_${row.timestamp}_${idx}`}>
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">
                        {row.entryNumber}
                      </td>
                      <td className="px-3 py-2">{formatDisplayDate(row.changeDate)}</td>
                      <td className="px-3 py-2 font-semibold">{row.supplierName}</td>
                      <td className="px-3 py-2">{row.productName}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                            row.status
                          )}`}
                        >
                          {getStatusLabel(row.status)}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold">{row.updatedBy}</td>
                      <td className="px-3 py-2 text-slate-600">{row.note || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse text-start text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold text-slate-700">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colEntryNumber}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colDate}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colSupplier}</th>
                    <th className="border-b border-slate-200 px-3 py-2">
                      {wd.colDescriptionProduct}
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2 text-center">
                      {wd.colQuantity}
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2 text-end">
                      {wd.colTotalCost || wd.colAmount}
                    </th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colContact}</th>
                    <th className="border-b border-slate-200 px-3 py-2">{wd.colStatus}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {reportEntries.map((e) => {
                    const rowItems = getEntryItems(e);
                    const distinctRowSuppliers = Array.from(
                      new Set(
                        rowItems
                          .map((it) => (it.supplierName || e.supplierName || '').trim())
                          .filter(Boolean)
                      )
                    );
                    return (
                      <tr key={e.id}>
                        <td className="px-3 py-2 font-mono font-bold text-slate-900">
                          {e.entryNumber || e.id.slice(0, 10)}
                        </td>
                        <td className="px-3 py-2">{formatDisplayDate(e.entryDate)}</td>
                        <td className="px-3 py-2 font-semibold">
                          {distinctRowSuppliers.length > 0
                            ? distinctRowSuppliers.join(', ')
                            : e.supplierName || '-'}
                        </td>
                        <td className="px-3 py-2">
                          {rowItems
                            .map((it) => {
                              const descTag = it.description ? ` [${it.description}]` : '';
                              const supTag =
                                it.supplierName && distinctRowSuppliers.length > 1
                                  ? `, ${it.supplierName}`
                                  : '';
                              return `${it.productName}${descTag} (x${it.quantity}${supTag}, ${getStatusLabel(
                                resolveItemStatus(it, e)
                              )})`;
                            })
                            .join(' | ')}
                        </td>
                        <td className="px-3 py-2 text-center font-bold">{e.quantity}</td>
                        <td className="px-3 py-2 text-end font-mono font-bold text-emerald-800">
                          {formatAmount(e.totalCost ?? e.totalAmount)}
                        </td>
                        <td className="px-3 py-2">
                          {e.contactName || '-'} {e.contactMobile ? `(${e.contactMobile})` : ''}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                              e.status
                            )}`}
                          >
                            {getStatusLabel(e.status)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 0: TEMPORARY UNDO CONFIRMATION MODAL (F3 Undo & Undo Button)
          - Never uses window.confirm
          - Requires explicit confirmation before undoing previous unsaved action
         ===================================================================== */}
      {pendingTempUndoConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-amber-300 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <Undo2 className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-extrabold text-slate-900">
                  {wd.undoConfirmTitle || 'Confirm Undo (F3)'}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {wd.undoConfirmMessage || 'Do you want to undo the previous unsaved action?'}
                </p>
                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800">
                  {pendingTempUndoConfirm.label}
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingTempUndoConfirm(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                {wd.confirmEditNo}
              </button>
              <button
                type="button"
                onClick={handleConfirmTempUndo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700"
              >
                <Undo2 className="h-3.5 w-3.5" />
                {wd.btnConfirmUndo || 'Yes, Undo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: PASSWORD-PROTECTED EDIT / LOCKED-UNDO MODAL
          - Saved rows are ALWAYS locked in View-Only mode
          - Unlocks Edit OR reverts Saved/Locked Undo ONLY after valid password verification
         ===================================================================== */}
      {passwordUnlockTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmPasswordUnlock(e)}
            className="w-full max-w-md rounded-xl border border-amber-300 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-extrabold text-slate-900">
                  {passwordUnlockTarget.kind === 'undo_locked_save'
                    ? wd.undoConfirmTitle || 'Password Required to Undo Saved Record'
                    : wd.passwordModalTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {passwordUnlockTarget.kind === 'undo_locked_save'
                    ? wd.undoLockedPasswordNotice ||
                      'This record is Saved & Locked. Enter password to confirm Undo.'
                    : wd.passwordModalSubtitle}
                </p>
                {passwordUnlockTarget.kind === 'undo_locked_save' && (
                  <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-950">
                    {passwordUnlockTarget.action.label}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                {wd.labelEditPassword} <span className="text-rose-600">*</span>
              </label>
              <input
                ref={passwordFieldRef}
                type="password"
                value={editPasswordInput}
                onChange={(e) => {
                  setEditPasswordInput(e.target.value);
                  setEditPasswordError(null);
                }}
                placeholder={wd.placeholderEditPassword}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-100"
                autoComplete="current-password"
                required
              />
              {editPasswordError && (
                <p className="mt-1.5 flex items-center gap-1 text-xs font-bold text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5" />
                  {editPasswordError}
                </p>
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPasswordUnlockTarget(null);
                  setEditPasswordInput('');
                  setEditPasswordError(null);
                }}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                {wd.confirmEditNo}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700"
              >
                {passwordUnlockTarget.kind === 'undo_locked_save' ? (
                  <>
                    <Undo2 className="h-3.5 w-3.5" />
                    {wd.btnConfirmUndo || 'Verify & Undo'}
                  </>
                ) : (
                  <>
                    <LockOpen className="h-3.5 w-3.5" />
                    {wd.btnUnlockEdit}
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: PER-ITEM INDEPENDENT STATUS UPDATE (Unlocked via Password)
          - Updates ONLY the selected item — NEVER touches other items in same entry!
         ===================================================================== */}
      {statusModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveItemStatusUpdate}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-extrabold text-slate-900">{wd.statusModalTitle}</h3>
              <button
                type="button"
                onClick={() => setStatusModalTarget(null)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 rounded-lg bg-slate-50 p-2.5 text-xs">
              <div className="font-mono font-bold text-slate-900">
                {statusModalTarget.entry.entryNumber || statusModalTarget.entry.id.slice(0, 10)}
              </div>
              <div className="font-semibold text-slate-800">
                {statusModalTarget.item.productName} (x{statusModalTarget.item.quantity})
              </div>
              <div className="mt-0.5 text-[10px] text-indigo-700">{wd.itemLevelViewNotice}</div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.labelStatus}
                </label>
                <select
                  value={statusModalNextStatus}
                  onChange={(e) =>
                    setStatusModalNextStatus(e.target.value as WarrantyDiaryStatus)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="SENDING_PRODUCT">{wd.statusSendingItem}</option>
                  <option value="PENDING_PRODUCT">{wd.statusPendingItem}</option>
                  <option value="PRODUCT_RECEIVED">{wd.statusReceivingItem}</option>
                  <option value="CHANGE_PRODUCT_RECEIVED">{wd.statusChangeItemReceived}</option>
                  <option value="RETURN_BILL_RECEIVED">{wd.statusReturnBillReceived}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    {wd.labelStatusDate} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    value={statusModalDate}
                    onChange={(e) => setStatusModalDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">
                    {wd.labelStatusUpdatedBy} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={statusModalUpdatedBy}
                    onChange={(e) => setStatusModalUpdatedBy(e.target.value)}
                    placeholder={wd.placeholderStatusUpdatedBy}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.labelStatusNote}
                </label>
                <input
                  type="text"
                  value={statusModalNote}
                  onChange={(e) => setStatusModalNote(e.target.value)}
                  placeholder={wd.placeholderStatusNote}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700"
              >
                {wd.btnCancelEdit}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700"
              >
                {wd.btnSaveStatus}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: INLINE ADD NEW SUPPLIER CONTACT (Branch-Isolated)
         ===================================================================== */}
      {showQuickSupplierModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveQuickSupplier}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                {wd.btnAddSupplierContact}
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickSupplierModal(false)}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.labelContactName} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={quickSupplierName}
                  onChange={(e) => setQuickSupplierName(e.target.value)}
                  placeholder={wd.placeholderContactName}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.labelContactMobile} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={quickSupplierMobile}
                  onChange={(e) => setQuickSupplierMobile(e.target.value)}
                  placeholder={wd.placeholderContactMobile}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.labelCompanySupplier}
                </label>
                <input
                  type="text"
                  value={quickSupplierCompany}
                  onChange={(e) => setQuickSupplierCompany(e.target.value)}
                  placeholder={wd.placeholderCompanySupplier}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {wd.colNotes}
                </label>
                <input
                  type="text"
                  value={quickSupplierNotes}
                  onChange={(e) => setQuickSupplierNotes(e.target.value)}
                  placeholder={wd.placeholderNotes}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowQuickSupplierModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700"
              >
                {wd.btnCancelEdit}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700"
              >
                {wd.btnSaveContact}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: ADVANCED MULTI-PRINTER & LIVE PREVIEW MODAL
         ===================================================================== */}
      <WarrantyDiaryPrintModal
        isOpen={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        branch={activeBranch}
        entries={printModalEntries}
        initialSelectedIds={printModalSelectedIds}
        initialScopeMode={printModalScopeMode}
        reportTitle={printModalTitle}
        printedBy={currentUser.name}
      />
    </div>
  );
};
