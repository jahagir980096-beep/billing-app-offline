import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Download,
  Edit3,
  Home,
  Info,
  KeyRound,
  Languages,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { EmployeeUser, Language, ShopMoneyAccessRecord } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isSuperAdmin } from '../services/security';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import {
  ShopMoneyExcessPrintModal,
  ShopMoneyPrintPayload,
} from './ShopMoneyExcessPrintModal';
import { getErpKeyBtnClass } from '../utils/erpToolbarTheme';

interface ShopMoneyAccessViewProps {
  currentUser: EmployeeUser;
  onDirtyChange?: (dirty: boolean) => void;
  onEntryLockChange?: (locked: boolean) => void;
  onBack?: () => void;
}

type EntryFormMode = 'VIEW' | 'NEW' | 'EDIT';

const PAGE_SIZE = 8;

function formatQar(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDisplayDate(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '-';
  const [y, m, d] = ymd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[(m - 1) % 12] || ''} ${y}`;
}

export const ShopMoneyAccessView: React.FC<ShopMoneyAccessViewProps> = ({
  currentUser,
  onDirtyChange,
  onEntryLockChange,
}) => {
  const { language, setLanguage, dir, isRtl, supportedLanguages, t } = useLanguage();
  const [, setStoreTick] = useState(0);

  // Subscribe to real-time erpStore updates (including Admin branch switcher changes)
  useEffect(() => {
    erpStore.ensureModuleCollectionsBound('shop_money_access');
    return erpStore.subscribe(() => setStoreTick((tick) => tick + 1));
  }, []);

  const canSwitchBranches = isSuperAdmin(currentUser.role) && !erpStore.openedBranchId;
  const perms = useMemo(
    () => erpStore.getShopMoneyAccessPermissionsForUser(currentUser),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, erpStore.storeVersion]
  );

  // Active branches for Admin single-branch switcher (automatically includes all future branches)
  const activeBranches = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.storeVersion]
  );

  // Resolve the active single concrete branch strictly (never merge multiple branches)
  const branchResolution = useMemo(() => {
    try {
      const resolved = erpStore.resolveShopMoneyAccessBranch(currentUser);
      return { ok: true as const, ...resolved };
    } catch (err: any) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : t('shopMoneyExcess.fbNoBranch'),
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, erpStore.activeBranchId, erpStore.openedBranchId, erpStore.storeVersion, language]);

  const activeBranchId = branchResolution.ok ? branchResolution.branchId : '';
  const activeBranchName = branchResolution.ok ? branchResolution.branchName : '';

  // Consistent ERP Language Selector Box (fixed location & identical design across ALL branches & viewports)
  const renderLanguageSelector = () => (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs shrink-0">
      <Languages className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
      <label htmlFor="shop-money-excess-lang-select" className="sr-only">
        {t('shopMoneyExcess.languageLabel')}
      </label>
      <select
        id="shop-money-excess-lang-select"
        value={language}
        onChange={(e) => {
          const nextLang = e.target.value as Language;
          setLanguage(nextLang, currentUser.id);
        }}
        aria-label={t('shopMoneyExcess.languageLabel')}
        className="bg-transparent text-slate-900 dark:text-slate-100 text-[11px] font-bold focus:outline-none cursor-pointer"
      >
        {supportedLanguages.map((lang) => (
          <option
            key={lang.id}
            value={lang.id}
            className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          >
            {lang.nativeLabel}
          </option>
        ))}
      </select>
    </div>
  );

  // Strict single-branch records & 3 summary totals
  const branchRecords = useMemo<ShopMoneyAccessRecord[]>(() => {
    if (!branchResolution.ok || !perms.view) return [];
    try {
      return erpStore.getShopMoneyAccessRecordsForBranch(currentUser, activeBranchId);
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchResolution.ok, perms.view, currentUser, activeBranchId, erpStore.storeVersion]);

  const summary = useMemo(() => {
    if (!branchResolution.ok || !perms.view) return null;
    try {
      return erpStore.getShopMoneyAccessSummaryForBranch(currentUser, activeBranchId);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchResolution.ok, perms.view, currentUser, activeBranchId, erpStore.storeVersion]);

  // Mode & Entry Form State (DEFAULT: VIEW ONLY — page reload NEVER creates a record)
  const [mode, setMode] = useState<EntryFormMode>('VIEW');
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [verifiedEditPassword, setVerifiedEditPassword] = useState<string>('');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [lastSavedRecord, setLastSavedRecord] = useState<ShopMoneyAccessRecord | null>(null);

  // Entry Form Fields (ONLY the 4 required fields: Auto Invoice No, Date, Locked Branch Name, Excess Amount QAR)
  const [formDate, setFormDate] = useState<string>(() => getQatarTodayYmd());
  const [formInvoiceNumber, setFormInvoiceNumber] = useState<string>('');
  const [formAmount, setFormAmount] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const savingLockRef = useRef(false);

  // Inline feedback banner (no window.alert)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Filters & Pagination
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'ADJUSTED'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Employee Password Verification Modal State (required before Edit / F2)
  const [passwordTarget, setPasswordTarget] = useState<ShopMoneyAccessRecord | null>(null);
  const [editPasswordInput, setEditPasswordInput] = useState<string>('');
  const [editPasswordError, setEditPasswordError] = useState<string | null>(null);

  // Simple Mark as Adjusted Confirmation Modal State (no extra fields required)
  const [adjustTarget, setAdjustTarget] = useState<ShopMoneyAccessRecord | null>(null);
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [isAdjusting, setIsAdjusting] = useState<boolean>(false);
  const adjustingLockRef = useRef<boolean>(false);

  // Full Print Options & Preview Modal State
  const [printPayload, setPrintPayload] = useState<ShopMoneyPrintPayload | null>(null);

  // Focus refs
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const editPasswordInputRef = useRef<HTMLInputElement | null>(null);

  // Notify parent App about dirty state when in NEW or EDIT mode
  useEffect(() => {
    onDirtyChange?.(mode === 'NEW' || mode === 'EDIT');
    return () => {
      onDirtyChange?.(false);
    };
  }, [mode, onDirtyChange]);

  // Whenever active branch changes (e.g. Admin switches branch in top switcher),
  // immediately reset to View Only & clear previous branch's state!
  const prevBranchRef = useRef<string>(activeBranchId);
  useEffect(() => {
    if (prevBranchRef.current !== activeBranchId) {
      prevBranchRef.current = activeBranchId;
      setMode('VIEW');
      setEditingRecordId(null);
      setVerifiedEditPassword('');
      setSelectedRecordId(null);
      setLastSavedRecord(null);
      setPasswordTarget(null);
      setEditPasswordInput('');
      setEditPasswordError(null);
      setAdjustTarget(null);
      setAdjustError(null);
      setPrintPayload(null);
      setFormDate(getQatarTodayYmd());
      setFormInvoiceNumber('');
      setFormAmount('');
      setCurrentPage(1);
      setFeedback(null);
    }
  }, [activeBranchId]);

  // Keep auto-generated invoice number fresh in NEW mode when date or branch records change
  useEffect(() => {
    if (mode === 'NEW' && activeBranchId) {
      const nextInv = erpStore.generateNextShopMoneyAccessInvoiceNumber(activeBranchId, formDate);
      setFormInvoiceNumber(nextInv);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeBranchId, formDate, branchRecords.length]);

  const selectedRecord = useMemo(
    () => branchRecords.find((r) => r.id === selectedRecordId) || null,
    [branchRecords, selectedRecordId]
  );

  // Filtered & paginated rows
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branchRecords.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.settlementStatus !== statusFilter) return false;
      if (dateFrom && rec.date < dateFrom) return false;
      if (dateTo && rec.date > dateTo) return false;
      if (q) {
        const hay = `${rec.invoiceNumber} ${rec.branchName} ${rec.date} ${rec.amount} ${rec.settlementStatus}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [branchRecords, statusFilter, dateFrom, dateTo, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRecords.slice(start, start + PAGE_SIZE);
  }, [filteredRecords, safePage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const resetToViewOnly = useCallback(() => {
    setMode('VIEW');
    setEditingRecordId(null);
    setVerifiedEditPassword('');
    setFormDate(getQatarTodayYmd());
    setFormInvoiceNumber('');
    setFormAmount('');
  }, []);

  // Activate New Entry Mode (F5 or "+ New Entry")
  const enterNewEntryMode = useCallback(() => {
    if (!branchResolution.ok) {
      setFeedback({ type: 'error', message: branchResolution.error });
      return;
    }
    if (!perms.create) {
      setFeedback({
        type: 'error',
        message: t('shopMoneyExcess.fbNoCreatePerm'),
      });
      return;
    }
    const today = getQatarTodayYmd();
    const nextInv = erpStore.generateNextShopMoneyAccessInvoiceNumber(activeBranchId, today);
    setMode('NEW');
    setEditingRecordId(null);
    setVerifiedEditPassword('');
    setLastSavedRecord(null);
    setFormDate(today);
    setFormInvoiceNumber(nextInv);
    setFormAmount('');
    setFeedback({
      type: 'info',
      message: t('shopMoneyExcess.fbNewModeActive', { branch: activeBranchName }),
    });
    window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 40);
  }, [branchResolution, perms.create, activeBranchId, activeBranchName, t]);

  // Step 1 of Edit (F2): Open password prompt for the logged-in employee
  const requestEditWithPassword = useCallback(
    (target?: ShopMoneyAccessRecord | null) => {
      const rec = target || selectedRecord;
      if (!branchResolution.ok) {
        setFeedback({ type: 'error', message: branchResolution.error });
        return;
      }
      if (!perms.edit) {
        setMode('VIEW');
        setEditingRecordId(null);
        setVerifiedEditPassword('');
        setFeedback({
          type: 'error',
          message: t('shopMoneyExcess.fbNoEditPerm'),
        });
        return;
      }
      if (!rec) {
        setFeedback({
          type: 'info',
          message: t('shopMoneyExcess.fbSelectPendingToEdit'),
        });
        return;
      }
      if (rec.settlementStatus === 'ADJUSTED') {
        setFeedback({
          type: 'error',
          message: t('shopMoneyExcess.fbAlreadyAdjustedEdit', { invoice: rec.invoiceNumber }),
        });
        return;
      }
      setSelectedRecordId(rec.id);
      setPasswordTarget(rec);
      setEditPasswordInput('');
      setEditPasswordError(null);
      window.setTimeout(() => {
        editPasswordInputRef.current?.focus();
      }, 40);
    },
    [branchResolution, perms.edit, selectedRecord, t]
  );

  // Step 2 of Edit (F2): Verify logged-in employee's own password before activating Edit Mode
  const handleVerifyEditPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;

    const cleanPwd = editPasswordInput.trim();
    if (!cleanPwd) {
      setEditPasswordError(t('shopMoneyExcess.pwdRequiredError'));
      editPasswordInputRef.current?.focus();
      return;
    }

    const ok = erpStore.verifyLoggedInEmployeePassword(currentUser, cleanPwd);
    if (!ok) {
      setEditPasswordError(t('shopMoneyExcess.pwdInvalidError'));
      setEditPasswordInput('');
      editPasswordInputRef.current?.focus();
      return;
    }

    const rec = passwordTarget;
    setPasswordTarget(null);
    setEditPasswordInput('');
    setEditPasswordError(null);
    setVerifiedEditPassword(cleanPwd);
    setSelectedRecordId(rec.id);
    setMode('EDIT');
    setEditingRecordId(rec.id);
    setLastSavedRecord(null);
    setFormDate(rec.date);
    setFormInvoiceNumber(rec.invoiceNumber);
    setFormAmount(String(rec.amount));
    setFeedback({
      type: 'info',
      message: t('shopMoneyExcess.fbEditModeActive', { invoice: rec.invoiceNumber }),
    });
    window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 40);
  };

  useEffect(() => {
    onEntryLockChange?.(mode === 'NEW' || mode === 'EDIT');
    return () => onEntryLockChange?.(false);
  }, [mode, onEntryLockChange]);

  // Keyboard shortcuts: F5 (New Entry), F2 (Edit — requires logged-in employee password), F3 / Escape (Cancel / Undo -> View-Only)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (printPayload) return;
      if (e.key === 'F5') {
        e.preventDefault();
        e.stopPropagation();
        if (adjustTarget || passwordTarget || mode !== 'VIEW') return;
        enterNewEntryMode();
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        e.stopPropagation();
        if (adjustTarget || passwordTarget || mode !== 'VIEW') return;
        requestEditWithPassword();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        e.stopPropagation();
        if (adjustTarget || passwordTarget) return;
        if (mode === 'NEW' || mode === 'EDIT') {
          resetToViewOnly();
          setFeedback({ type: 'info', message: t('shopMoneyExcess.fbBackToViewOnly') });
        }
        return;
      }
      if (e.key === 'Escape') {
        if (passwordTarget) {
          e.preventDefault();
          e.stopPropagation();
          setPasswordTarget(null);
          setEditPasswordInput('');
          setEditPasswordError(null);
          return;
        }
        if (adjustTarget) {
          e.preventDefault();
          e.stopPropagation();
          if (!isAdjusting) {
            setAdjustTarget(null);
            setAdjustError(null);
          }
          return;
        }
        if (mode === 'NEW' || mode === 'EDIT') {
          e.preventDefault();
          e.stopPropagation();
          resetToViewOnly();
          setFeedback({ type: 'info', message: t('shopMoneyExcess.fbBackToViewOnly') });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [printPayload, adjustTarget, isAdjusting, passwordTarget, enterNewEntryMode, requestEditWithPassword, mode, resetToViewOnly, t]);

  // Save (Create or Edit)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLockRef.current || isSaving) return;
    if (mode === 'VIEW') return;
    if (!branchResolution.ok) {
      setFeedback({ type: 'error', message: branchResolution.error });
      return;
    }

    const parsedAmount = Number(formAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFeedback({ type: 'error', message: t('shopMoneyExcess.fbInvalidAmount') });
      amountInputRef.current?.focus();
      return;
    }

    savingLockRef.current = true;
    setIsSaving(true);
    setFeedback(null);

    try {
      let saved: ShopMoneyAccessRecord;
      if (mode === 'EDIT' && editingRecordId) {
        saved = await erpStore.updateShopMoneyAccessRecord(
          editingRecordId,
          {
            date: formDate,
            amount: parsedAmount,
          },
          currentUser,
          verifiedEditPassword
        );
        setFeedback({
          type: 'success',
          message: t('shopMoneyExcess.fbUpdateSuccess', {
            invoice: saved.invoiceNumber,
            amount: formatQar(saved.amount),
          }),
        });
      } else {
        saved = await erpStore.createShopMoneyAccessRecord(
          {
            date: formDate,
            invoiceNumber: formInvoiceNumber,
            branchId: activeBranchId,
            amount: parsedAmount,
          },
          currentUser
        );
        setFeedback({
          type: 'success',
          message: t('shopMoneyExcess.fbSaveSuccess', {
            invoice: saved.invoiceNumber,
            amount: formatQar(saved.amount),
          }),
        });
      }

      setLastSavedRecord(saved);
      setSelectedRecordId(saved.id);
      setMode('VIEW');
      setEditingRecordId(null);
      setVerifiedEditPassword('');
      setFormDate(saved.date);
      setFormInvoiceNumber(saved.invoiceNumber);
      setFormAmount(String(saved.amount));
      setCurrentPage(1);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : t('shopMoneyExcess.fbSaveError'),
      });
    } finally {
      savingLockRef.current = false;
      setIsSaving(false);
    }
  };

  // Open Full Print Options & Preview modal for a single saved receipt
  const handlePrintRecord = useCallback(
    (recordId: string) => {
      const check = erpStore.canPrintShopMoneyAccessRecord(recordId, currentUser);
      if (!check.allowed || !check.record) {
        setFeedback({
          type: 'error',
          message: check.reason || t('shopMoneyExcess.fbNoPrintPerm'),
        });
        return;
      }
      const companyName = erpStore.settings.shopNameEn || 'MY ERP SHOP';
      setPrintPayload({
        mode: 'receipt',
        record: check.record,
        branchId: check.record.branchId,
        branchName: check.record.branchName,
        companyName,
      });
    },
    [currentUser, t]
  );

  // Open Full Print Options & Preview modal for the active single branch's filtered register statement
  const handlePrintRegister = useCallback(() => {
    if (!branchResolution.ok || !perms.print) {
      setFeedback({
        type: 'error',
        message: t('shopMoneyExcess.fbNoPrintPerm'),
      });
      return;
    }
    if (filteredRecords.length === 0) {
      setFeedback({ type: 'info', message: t('shopMoneyExcess.fbNoExportRecords') });
      return;
    }
    let totalExcess = 0;
    let pendingAmt = 0;
    let adjustedAmt = 0;
    for (const rec of filteredRecords) {
      const amt = Number(rec.amount) || 0;
      totalExcess += amt;
      if (rec.settlementStatus === 'ADJUSTED') adjustedAmt += amt;
      else pendingAmt += amt;
    }
    const filterParts: string[] = [];
    if (dateFrom || dateTo) {
      filterParts.push(`${dateFrom || '...'} → ${dateTo || '...'}`);
    }
    if (statusFilter !== 'ALL') {
      filterParts.push(
        statusFilter === 'ADJUSTED'
          ? t('shopMoneyExcess.adjustedBadge')
          : t('shopMoneyExcess.pendingBadge')
      );
    }
    setPrintPayload({
      mode: 'register',
      records: filteredRecords,
      summary: {
        totalShopMoneyAccess: Math.round(totalExcess * 100) / 100,
        pendingAmount: Math.round(pendingAmt * 100) / 100,
        adjustedAmount: Math.round(adjustedAmt * 100) / 100,
        totalRecords: filteredRecords.length,
      },
      branchId: activeBranchId,
      branchName: activeBranchName,
      companyName: erpStore.settings.shopNameEn || 'MY ERP SHOP',
      filterLabel: filterParts.length > 0 ? filterParts.join(' · ') : undefined,
    });
  }, [branchResolution.ok, perms.print, filteredRecords, dateFrom, dateTo, statusFilter, activeBranchId, activeBranchName, t]);

  // Open simple Mark as Adjusted confirmation modal
  const openAdjustModal = (rec: ShopMoneyAccessRecord) => {
    if (!perms.adjust) {
      setFeedback({
        type: 'error',
        message: t('shopMoneyExcess.fbNoAdjustPerm'),
      });
      return;
    }
    if (rec.settlementStatus === 'ADJUSTED') {
      setFeedback({
        type: 'error',
        message: t('shopMoneyExcess.fbAlreadyAdjusted', { invoice: rec.invoiceNumber }),
      });
      return;
    }
    setAdjustTarget(rec);
    setAdjustError(null);
  };

  // Execute one-time PENDING -> ADJUSTED transition (no extra required fields)
  const handleConfirmAdjustment = async () => {
    if (!adjustTarget || adjustingLockRef.current || isAdjusting) return;

    adjustingLockRef.current = true;
    setIsAdjusting(true);
    setAdjustError(null);

    try {
      const updated = await erpStore.adjustShopMoneyAccessRecord(
        adjustTarget.id,
        '',
        currentUser,
        getQatarTodayYmd()
      );
      setAdjustTarget(null);
      setSelectedRecordId(updated.id);
      if (lastSavedRecord?.id === updated.id) {
        setLastSavedRecord(updated);
      }
      setFeedback({
        type: 'success',
        message: t('shopMoneyExcess.fbAdjustSuccess', {
          invoice: updated.invoiceNumber,
          amount: formatQar(updated.amount),
        }),
      });
    } catch (err: any) {
      setAdjustError(err instanceof Error ? err.message : t('shopMoneyExcess.fbAdjustError'));
    } finally {
      adjustingLockRef.current = false;
      setIsAdjusting(false);
    }
  };

  // Dedicated branch-isolated CSV export
  const handleExportCsv = () => {
    if (!branchResolution.ok || filteredRecords.length === 0) {
      setFeedback({ type: 'info', message: t('shopMoneyExcess.fbNoExportRecords') });
      return;
    }
    const headers = [
      t('shopMoneyExcess.csvInvoiceNo'),
      t('shopMoneyExcess.csvDate'),
      t('shopMoneyExcess.csvBranchName'),
      t('shopMoneyExcess.csvExcessAmount'),
      t('shopMoneyExcess.csvStatus'),
      t('shopMoneyExcess.csvAdjustmentDate'),
    ];
    const escCsv = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredRecords.map((r) =>
      [
        r.invoiceNumber,
        r.date,
        r.branchName,
        r.amount.toFixed(2),
        r.settlementStatus,
        r.adjustmentDate,
      ]
        .map(escCsv)
        .join(',')
    );
    const csv = [headers.map(escCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shop-money-excess-${activeBranchId}-${getQatarTodayYmd()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const BreadcrumbArrow = isRtl ? ChevronLeft : ChevronRight;

  // Permission Denied screen
  if (!perms.view) {
    return (
      <div dir={dir} className="p-6 max-w-2xl mx-auto space-y-4">
        <div className="flex justify-end">{renderLanguageSelector()}</div>
        <div className="rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {t('shopMoneyExcess.accessRestrictedTitle')}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {t('shopMoneyExcess.accessRestrictedDesc')}
          </p>
        </div>
      </div>
    );
  }

  // Admin All-Branches Guard: Never merge branches; let Super Admin pick ONE branch (includes ALL current & future branches)
  if (!branchResolution.ok && canSwitchBranches) {
    return (
      <div dir={dir} className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Home className="w-3.5 h-3.5" />
            <span>{t('shopMoneyExcess.breadcrumbAccounts')}</span>
            <BreadcrumbArrow className="w-3.5 h-3.5" />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {t('shopMoneyExcess.title')}
            </span>
          </div>
          {renderLanguageSelector()}
        </div>

        <div className="rounded-2xl border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-teal-50 dark:bg-teal-900/40 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t('shopMoneyExcess.selectBranchTitle')}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                {t('shopMoneyExcess.selectBranchDesc')}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-5">
                {activeBranches.map((br) => (
                  <button
                    key={br.id}
                    type="button"
                    onClick={() => erpStore.openBranchWorkspace(br.id, currentUser.name, currentUser.role)}
                    className="flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 hover:border-teal-500 hover:bg-teal-50/60 dark:hover:bg-teal-900/30 transition-all text-start group"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                        {br.shopName || br.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('shopMoneyExcess.branchCodeLabel', { code: br.branchCode || br.id })}
                      </div>
                    </div>
                    <BreadcrumbArrow className="w-4 h-4 text-slate-400 group-hover:text-teal-600 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!branchResolution.ok) {
    return (
      <div dir={dir} className="p-6 max-w-2xl mx-auto space-y-4">
        <div className="flex justify-end">{renderLanguageSelector()}</div>
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-6 text-center">
          <AlertCircle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
          <div className="font-bold text-slate-900 dark:text-slate-100">
            {t('shopMoneyExcess.branchNotConfiguredTitle')}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{branchResolution.error}</p>
        </div>
      </div>
    );
  }

  const showingFrom = filteredRecords.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(safePage * PAGE_SIZE, filteredRecords.length);

  return (
    <div dir={dir} className="w-full max-w-[1760px] mx-auto flex-1 min-h-0 flex flex-col gap-2 p-1.5 sm:p-2.5 overflow-y-auto lg:overflow-hidden">
      {/* Compact Header Strip: Breadcrumb + Title + Separate Register Badge + Branch Switcher & ERP Language Selector */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-900/40 border border-teal-200/80 dark:border-teal-800 flex items-center justify-center text-teal-600 dark:text-teal-400 shrink-0">
            <Coins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                <Home className="w-3 h-3" />
                <span>{t('shopMoneyExcess.breadcrumbAccounts')}</span>
                <BreadcrumbArrow className="w-3 h-3" />
              </span>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100 leading-tight truncate">
                {t('shopMoneyExcess.title')}
              </h1>
              <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-[11px]">
                <Info className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span className="font-bold">{t('shopMoneyExcess.separateRegisterTitle')}</span>
                <span className="text-emerald-400 dark:text-emerald-700">|</span>
                <span className="text-emerald-800 dark:text-emerald-300">
                  {t('shopMoneyExcess.separateRegisterDesc')}
                </span>
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {t('shopMoneyExcess.subtitle', { branch: activeBranchName })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {canSwitchBranches && activeBranches.length > 0 ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 font-bold border border-teal-300 dark:border-teal-700">
              <Building2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <label htmlFor="sma-admin-branch-switcher" className="text-teal-700 dark:text-teal-300">
                {t('shopMoneyExcess.switchBranchLabel')}:
              </label>
              <select
                id="sma-admin-branch-switcher"
                value={activeBranchId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    erpStore.openBranchWorkspace(nextId, currentUser.name, currentUser.role);
                  }
                }}
                aria-label={t('shopMoneyExcess.switchBranchLabel')}
                className="bg-transparent text-slate-900 dark:text-slate-100 font-extrabold focus:outline-none cursor-pointer"
              >
                {activeBranches.map((br) => (
                  <option
                    key={br.id}
                    value={br.id}
                    className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                  >
                    {br.shopName || br.name} ({br.branchCode || br.id})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium border border-slate-200 dark:border-slate-700">
              <Lock className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              {t('shopMoneyExcess.branchLabel')}:{' '}
              <strong className="text-slate-900 dark:text-slate-100">{activeBranchName}</strong>
            </span>
          )}
          <span className="hidden 2xl:inline text-slate-400">{t('shopMoneyExcess.shortcutsHint')}</span>
          {renderLanguageSelector()}
        </div>
      </div>

      {/* ONLY the 3 Required Summary Totals (Branch-Isolated, Compact) */}
      <div className="shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-2">
        {/* 1. Total Excess Amount */}
        <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/60 bg-gradient-to-br from-teal-50/90 to-emerald-50/50 dark:from-slate-800/95 dark:to-teal-950/40 px-3 py-2 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
              <Coins className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="truncate">{t('shopMoneyExcess.totalExcessTitle')}</span>
            </div>
            <div className="text-[10px] font-bold text-teal-700 dark:text-teal-400">
              {t('shopMoneyExcess.totalExcessBadge')}
            </div>
          </div>
          <div className="flex items-baseline gap-1 shrink-0" dir="ltr">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">QAR</span>
            <span className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
              {formatQar(summary?.totalShopMoneyAccess || 0)}
            </span>
          </div>
        </div>

        {/* 2. Pending Excess Amount */}
        <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/50 bg-gradient-to-br from-amber-50/80 to-teal-50/30 dark:from-slate-800/95 dark:to-amber-950/30 px-3 py-2 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">{t('shopMoneyExcess.pendingExcessTitle')}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300">
                {t('shopMoneyExcess.pendingBadge')}
              </span>
            </div>
          </div>
          <div className="flex items-baseline gap-1 shrink-0" dir="ltr">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">QAR</span>
            <span className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
              {formatQar(summary?.pendingAmount || 0)}
            </span>
          </div>
        </div>

        {/* 3. Adjusted Amount */}
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-gradient-to-br from-emerald-50/80 to-white dark:from-slate-800/95 dark:to-emerald-950/30 px-3 py-2 shadow-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{t('shopMoneyExcess.adjustedAmountTitle')}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300">
                {t('shopMoneyExcess.adjustedBadge')}
              </span>
            </div>
          </div>
          <div className="flex items-baseline gap-1 shrink-0" dir="ltr">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">QAR</span>
            <span className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
              {formatQar(summary?.adjustedAmount || 0)}
            </span>
          </div>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`shrink-0 flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : feedback.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <Info className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
            aria-label={t('shopMoneyExcess.dismissMsg')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Grid: Left Register Table (8 cols) + Right Entry Form & Tracking Card (4 cols) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch lg:overflow-hidden">
        {/* LEFT PANEL: Toolbar, Filters, Register Table, Pagination */}
        <div className="lg:col-span-8 min-w-0 min-h-0 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          {/* Toolbar & Filters */}
          <div className="shrink-0 p-2.5 sm:px-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
            {(() => {
              const isEntryActive = mode === 'NEW' || mode === 'EDIT';
              const canF5New = perms.create && !isEntryActive;
              const canF2Edit =
                perms.edit &&
                !isEntryActive &&
                Boolean(selectedRecord) &&
                selectedRecord?.settlementStatus !== 'ADJUSTED';
              const canF3Undo = isEntryActive;
              const canPrintRegister = perms.print && filteredRecords.length > 0;
              return (
            <div className="flex flex-wrap items-center gap-1.5">
              {perms.create && (
                <button
                  type="button"
                  disabled={!canF5New}
                  onClick={enterNewEntryMode}
                  title={canF5New ? t('shopMoneyExcess.newEntryBtn') : 'Entry active — press F3 Cancel / Undo first'}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('f5New', canF5New)}`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('shopMoneyExcess.newEntryBtn')}</span>
                </button>
              )}

              {perms.edit && (
                <button
                  type="button"
                  onClick={() => requestEditWithPassword()}
                  disabled={!canF2Edit}
                  title={canF2Edit ? t('shopMoneyExcess.editBtn') : 'Select an unadjusted record in View-Only mode to Edit (F2)'}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('f2Edit', canF2Edit)}`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t('shopMoneyExcess.editBtn')}</span>
                </button>
              )}

              <button
                type="button"
                disabled={!canF3Undo}
                onClick={() => {
                  resetToViewOnly();
                  setLastSavedRecord(null);
                  setFeedback({ type: 'info', message: t('shopMoneyExcess.fbBackToViewOnly') });
                }}
                title={canF3Undo ? 'Cancel / Undo Entry & Unlock Back (F3)' : 'Active only during F5 New or F2 Edit'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('f3Undo', canF3Undo)}`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>F3 Cancel / Undo</span>
              </button>

              {perms.print && (
                <button
                  type="button"
                  onClick={handlePrintRegister}
                  disabled={!canPrintRegister}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('f8Print', canPrintRegister)}`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t('shopMoneyExcess.printRegisterBtn')}</span>
                </button>
              )}

              {/* Locked Active Branch Indicator */}
              <div className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200">
                <Building2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span className="text-slate-500 dark:text-slate-400">
                  {t('shopMoneyExcess.branchLabel')}:
                </span>
                <span className="font-bold">{activeBranchName}</span>
                <Lock className="w-3 h-3 text-slate-400" />
              </div>

              <div className="ms-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                <span
                  className={`w-2 h-2 rounded-full ${
                    mode === 'NEW'
                      ? 'bg-teal-500'
                      : mode === 'EDIT'
                      ? 'bg-amber-500'
                      : 'bg-slate-400'
                  }`}
                />
                {mode === 'NEW'
                  ? t('shopMoneyExcess.modeNew')
                  : mode === 'EDIT'
                  ? t('shopMoneyExcess.modeEdit')
                  : t('shopMoneyExcess.modeView')}
              </div>
            </div>
              );
            })()}

            {/* Filter Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-12 gap-1.5 items-center">
              <div className="lg:col-span-3 flex items-center gap-1.5 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/70">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {t('shopMoneyExcess.filterFrom')}
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label={t('shopMoneyExcess.filterFrom')}
                  className="w-full min-w-0 bg-transparent text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-3 flex items-center gap-1.5 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/70">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {t('shopMoneyExcess.filterTo')}
                </span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label={t('shopMoneyExcess.filterTo')}
                  className="w-full min-w-0 bg-transparent text-xs text-slate-800 dark:text-slate-100 focus:outline-none"
                />
              </div>

              <div className="lg:col-span-2">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as 'ALL' | 'PENDING' | 'ADJUSTED');
                    setCurrentPage(1);
                  }}
                  aria-label={t('shopMoneyExcess.colStatus')}
                  className="w-full px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                >
                  <option value="ALL">{t('shopMoneyExcess.filterAllStatus')}</option>
                  <option value="PENDING">{t('shopMoneyExcess.filterPending')}</option>
                  <option value="ADJUSTED">{t('shopMoneyExcess.filterAdjusted')}</option>
                </select>
              </div>

              <div className="lg:col-span-4 flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder={t('shopMoneyExcess.searchPlaceholder')}
                    className="w-full ps-8 pe-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>
                {(dateFrom || dateTo || statusFilter !== 'ALL' || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateFrom('');
                      setDateTo('');
                      setStatusFilter('ALL');
                      setSearchQuery('');
                      setCurrentPage(1);
                    }}
                    title={t('shopMoneyExcess.resetFilters')}
                    aria-label={t('shopMoneyExcess.resetFilters')}
                    className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Excess Register Table (ONLY Invoice No, Date, Branch Name, Excess Amount, Status, Actions) */}
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-start border-collapse text-[11px] sm:text-xs">
              <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800/95">
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold">
                  <th className="py-2 px-2.5 whitespace-nowrap text-start">
                    {t('shopMoneyExcess.colInvoiceNo')}
                  </th>
                  <th className="py-2 px-2.5 whitespace-nowrap text-start">
                    {t('shopMoneyExcess.colDate')}
                  </th>
                  <th className="py-2 px-2.5 whitespace-nowrap text-start">
                    {t('shopMoneyExcess.colBranchName')}
                  </th>
                  <th className="py-2 px-2.5 whitespace-nowrap text-end">
                    {t('shopMoneyExcess.colExcessAmount')}
                  </th>
                  <th className="py-2 px-2.5 whitespace-nowrap text-start">
                    {t('shopMoneyExcess.colStatus')}
                  </th>
                  <th className="sticky end-0 z-30 bg-slate-50 dark:bg-slate-800/95 border-s border-slate-200/80 dark:border-slate-700/80 py-2 px-2.5 whitespace-nowrap text-end">
                    {t('shopMoneyExcess.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedRecords.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center">
                      <div className="inline-flex flex-col items-center gap-1.5 text-slate-500 dark:text-slate-400">
                        <Coins className="w-7 h-7 text-slate-300 dark:text-slate-600" />
                        <div className="font-semibold text-sm text-slate-700 dark:text-slate-300">
                          {t('shopMoneyExcess.emptyTitle', { branch: activeBranchName })}
                        </div>
                        <p className="text-xs max-w-md">
                          {branchRecords.length === 0
                            ? t('shopMoneyExcess.emptyHintNew')
                            : t('shopMoneyExcess.emptyHintFiltered')}
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedRecords.map((rec) => {
                    const isSelected = rec.id === selectedRecordId;
                    const isAdjusted = rec.settlementStatus === 'ADJUSTED';
                    return (
                      <tr
                        key={rec.id}
                        onClick={() => setSelectedRecordId(rec.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-teal-50/70 dark:bg-teal-950/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-2 px-2.5 whitespace-nowrap font-mono font-bold text-teal-700 dark:text-teal-300">
                          <span dir="ltr">{rec.invoiceNumber}</span>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap font-medium text-slate-700 dark:text-slate-200">
                          <span dir="ltr">{formatDisplayDate(rec.date)}</span>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100 max-w-[140px] truncate" title={rec.branchName}>
                          {rec.branchName}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap text-end font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                          <span dir="ltr">{formatQar(rec.amount)}</span>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {isAdjusted ? (
                            <div className="inline-flex flex-col gap-0.5">
                              <span
                                title={
                                  rec.adjustmentDate
                                    ? t('shopMoneyExcess.adjustedTooltip', { date: rec.adjustmentDate })
                                    : t('shopMoneyExcess.adjustedBadge')
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 w-fit"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                {t('shopMoneyExcess.adjustedBadge')}
                              </span>
                              {rec.adjustmentDate && (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400" dir="ltr">
                                  {formatDisplayDate(rec.adjustmentDate)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span
                              title={t('shopMoneyExcess.pendingTooltip')}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
                            >
                              <Clock className="w-3 h-3" />
                              {t('shopMoneyExcess.pendingBadge')}
                            </span>
                          )}
                        </td>
                        <td
                          className={`sticky end-0 z-10 border-s border-slate-100 dark:border-slate-800 py-2 px-2.5 whitespace-nowrap text-end ${
                            isSelected ? 'bg-teal-50 dark:bg-teal-950' : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <div
                            className="inline-flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {perms.print && (
                              <button
                                type="button"
                                onClick={() => handlePrintRecord(rec.id)}
                                title={t('shopMoneyExcess.printTooltip')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 text-[11px] font-semibold transition-colors"
                              >
                                <Printer className="w-3 h-3" />
                                <span>{t('shopMoneyExcess.printBtn')}</span>
                              </button>
                            )}

                            {!isAdjusted && perms.edit && (
                              <button
                                type="button"
                                onClick={() => requestEditWithPassword(rec)}
                                title={t('shopMoneyExcess.editTooltip')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 text-[11px] font-semibold transition-colors"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{t('shopMoneyExcess.editShortBtn')}</span>
                              </button>
                            )}

                            {!isAdjusted && perms.adjust && (
                              <button
                                type="button"
                                onClick={() => openAdjustModal(rec)}
                                title={t('shopMoneyExcess.adjustTooltip')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{t('shopMoneyExcess.adjustBtn')}</span>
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

          {/* Pagination Footer */}
          <div className="shrink-0 px-3 py-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <div>
              {t('shopMoneyExcess.paginationShowing', {
                from: showingFrom,
                to: showingTo,
                total: filteredRecords.length,
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                aria-label={t('shopMoneyExcess.prevPage')}
              >
                {isRtl ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
              </button>
              <span className="px-2 py-0.5 rounded-lg bg-teal-600 text-white font-bold text-[11px]" dir="ltr">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                aria-label={t('shopMoneyExcess.nextPage')}
              >
                {isRtl ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Simple 4-Field Entry Form + Separate Register Info Card */}
        <div className="lg:col-span-4 min-w-0 min-h-0 flex flex-col gap-2 lg:overflow-y-auto">
          {/* Entry Form Card */}
          <div className="shrink-0 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-teal-50 dark:bg-teal-900/50 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                  {mode === 'EDIT' ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                </div>
                <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {mode === 'EDIT'
                    ? t('shopMoneyExcess.formTitleEdit')
                    : mode === 'NEW'
                    ? t('shopMoneyExcess.formTitleNew')
                    : t('shopMoneyExcess.formTitleView')}
                </h2>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                  mode === 'NEW'
                    ? 'bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-200'
                    : mode === 'EDIT'
                    ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {mode === 'NEW'
                  ? t('shopMoneyExcess.modeBadgeNew')
                  : mode === 'EDIT'
                  ? t('shopMoneyExcess.modeBadgeEdit')
                  : t('shopMoneyExcess.modeBadgeView')}
              </span>
            </div>

            {mode === 'VIEW' && (
              <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
                {lastSavedRecord ? (
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {t('shopMoneyExcess.savedBannerTitle', { invoice: lastSavedRecord.invoiceNumber })}
                    </span>
                    <span>
                      {t('shopMoneyExcess.savedBannerDetail', {
                        amount: formatQar(lastSavedRecord.amount),
                        status:
                          lastSavedRecord.settlementStatus === 'ADJUSTED'
                            ? t('shopMoneyExcess.adjustedBadge')
                            : t('shopMoneyExcess.pendingBadge'),
                      })}
                    </span>
                  </div>
                ) : (
                  <div>
                    {t('shopMoneyExcess.viewModePromptPrefix')}{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-mono text-[10px]">
                      F5
                    </kbd>{' '}
                    {t('shopMoneyExcess.viewModePromptSuffix')}
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSave} className="mt-2.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {/* 1. Auto Invoice Number */}
                <div className="min-w-0">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1 truncate" title={t('shopMoneyExcess.fieldInvoiceNo')}>
                    {t('shopMoneyExcess.fieldInvoiceNo')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={
                      formInvoiceNumber ||
                      (mode === 'VIEW' ? t('shopMoneyExcess.fieldInvoicePlaceholder') : '')
                    }
                    readOnly
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs font-mono font-bold text-teal-800 dark:text-teal-300 cursor-not-allowed"
                  />
                </div>

                {/* 2. Date */}
                <div className="min-w-0">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1 truncate" title={t('shopMoneyExcess.fieldDate')}>
                    {t('shopMoneyExcess.fieldDate')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={dateInputRef}
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    disabled={mode === 'VIEW' || isSaving}
                    required
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>

                {/* 3. Branch Name (Auto-detected & locked) */}
                <div className="min-w-0">
                  <label className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    <span className="truncate">
                      {t('shopMoneyExcess.fieldBranch')} <span className="text-rose-500">*</span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      {t('shopMoneyExcess.lockedTag')}
                    </span>
                  </label>
                  <input
                    type="text"
                    value={activeBranchName}
                    readOnly
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-not-allowed truncate"
                  />
                </div>

                {/* 4. Excess Amount (QAR) */}
                <div className="min-w-0">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1 truncate" title={t('shopMoneyExcess.fieldAmount')}>
                    {t('shopMoneyExcess.fieldAmount')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={amountInputRef}
                    type="number"
                    step="0.01"
                    min="0.01"
                    dir="ltr"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    disabled={mode === 'VIEW' || isSaving}
                    placeholder="0.00"
                    required
                    className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-extrabold text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>
              </div>

              {/* Buttons: Save + (Print shown ONLY after successful save) + Clear (F3) */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="submit"
                  disabled={mode === 'VIEW' || isSaving}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('savePost', mode !== 'VIEW' && !isSaving)}`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isSaving
                      ? t('shopMoneyExcess.savingBtn')
                      : mode === 'EDIT'
                      ? t('shopMoneyExcess.saveChangesBtn')
                      : t('shopMoneyExcess.saveBtn')}
                  </span>
                </button>

                {/* Print button appears ONLY after a successful save */}
                {lastSavedRecord && mode === 'VIEW' && perms.print && (
                  <button
                    type="button"
                    onClick={() => handlePrintRecord(lastSavedRecord.id)}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${getErpKeyBtnClass('f8Print', true)}`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t('shopMoneyExcess.printBtn')}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={mode === 'VIEW'}
                  onClick={() => {
                    resetToViewOnly();
                    setLastSavedRecord(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${getErpKeyBtnClass('f3Undo', mode !== 'VIEW')}`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('shopMoneyExcess.clearBtn')} (F3)</span>
                </button>
              </div>
            </form>
          </div>

          {/* Separate Register Info & Export Card */}
          <div className="shrink-0 rounded-2xl border border-emerald-200/90 dark:border-emerald-800/60 bg-gradient-to-br from-emerald-50/90 to-teal-50/70 dark:from-slate-800/95 dark:to-emerald-950/40 p-3 shadow-xs space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  {t('shopMoneyExcess.infoTitle')}
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {t('shopMoneyExcess.infoSubtitle')}
                </p>
              </div>
            </div>

            <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('shopMoneyExcess.infoBullet1')}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('shopMoneyExcess.infoBullet2')}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{t('shopMoneyExcess.infoBullet3')}</span>
              </li>
            </ul>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {perms.print && (
                <button
                  type="button"
                  onClick={handlePrintRegister}
                  disabled={filteredRecords.length === 0}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-bold transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t('shopMoneyExcess.printRegisterBtn')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredRecords.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900/80 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 disabled:opacity-45 disabled:cursor-not-allowed text-emerald-800 dark:text-emerald-300 text-[11px] font-bold transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('shopMoneyExcess.exportCsvBtn', { branch: activeBranchName })}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Logged-in Employee Password Verification Modal (Required for Edit / F2) */}
      {passwordTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-password-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-teal-50/70 dark:bg-teal-950/40">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                <h3 id="edit-password-modal-title" className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {t('shopMoneyExcess.pwdModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPasswordTarget(null);
                  setEditPasswordInput('');
                  setEditPasswordError(null);
                }}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-500"
                aria-label={t('shopMoneyExcess.pwdModalClose')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleVerifyEditPassword} className="p-5 space-y-3.5">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.colInvoiceNo')}:
                  </span>
                  <span className="font-mono font-bold text-teal-700 dark:text-teal-300" dir="ltr">
                    {passwordTarget.invoiceNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.colExcessAmount')}:
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-slate-100" dir="ltr">
                    QAR {formatQar(passwordTarget.amount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.pwdModalLoggedIn')}:
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {currentUser.name || currentUser.username}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('shopMoneyExcess.pwdModalLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  ref={editPasswordInputRef}
                  type="password"
                  value={editPasswordInput}
                  onChange={(e) => {
                    setEditPasswordInput(e.target.value);
                    if (editPasswordError) setEditPasswordError(null);
                  }}
                  autoComplete="current-password"
                  placeholder={t('shopMoneyExcess.pwdModalPlaceholder')}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                />
              </div>

              {editPasswordError && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editPasswordError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setPasswordTarget(null);
                    setEditPasswordInput('');
                    setEditPasswordError(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  {t('shopMoneyExcess.pwdModalCancel')}
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{t('shopMoneyExcess.pwdModalConfirm')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Simple Mark as Adjusted Confirmation Modal (NO extra fields) */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/70 dark:bg-emerald-950/40">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h3 id="adjust-modal-title" className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {t('shopMoneyExcess.adjustModalTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isAdjusting) {
                    setAdjustTarget(null);
                    setAdjustError(null);
                  }
                }}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-slate-500"
                aria-label={t('shopMoneyExcess.adjustModalClose')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.colInvoiceNo')}:
                  </span>
                  <span className="font-mono font-bold text-teal-700 dark:text-teal-300" dir="ltr">
                    {adjustTarget.invoiceNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.colDate')}:
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200" dir="ltr">
                    {formatDisplayDate(adjustTarget.date)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.branchLabel')}:
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {adjustTarget.branchName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">
                    {t('shopMoneyExcess.colExcessAmount')}:
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-slate-100" dir="ltr">
                    QAR {formatQar(adjustTarget.amount)}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('shopMoneyExcess.adjustModalDesc', { amount: formatQar(adjustTarget.amount) })}
              </p>

              {adjustError && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{adjustError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isAdjusting}
                  onClick={() => {
                    setAdjustTarget(null);
                    setAdjustError(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  {t('shopMoneyExcess.adjustModalCancel')}
                </button>
                <button
                  type="button"
                  disabled={isAdjusting}
                  onClick={handleConfirmAdjustment}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isAdjusting
                      ? t('shopMoneyExcess.adjustModalProcessing')
                      : t('shopMoneyExcess.adjustModalConfirm')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Full Print Options & Live Preview Modal */}
      {printPayload && (
        <ShopMoneyExcessPrintModal
          payload={printPayload}
          onClose={() => setPrintPayload(null)}
        />
      )}
    </div>
  );
};
