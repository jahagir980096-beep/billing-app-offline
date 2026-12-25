import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  History,
  Info,
  KeyRound,
  Lock,
  Play,
  Plus,
  Radio,
  ReceiptText,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  Table2,
  Unlock,
  UserCheck,
  X,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { CancelConfirmDialog } from './CancelConfirmDialog';
import {
  RechargeAuditLog,
  RechargeDailyOperatorRolloverSummary,
  RechargeDayClosing,
  RechargeMonthClosing,
  RechargeRegisterEntry,
  RechargeRegisterLineConfig,
  RechargeRegisterOperatorKey,
  RechargeRegisterParentOperator,
} from '../types/recharge';
import { erpStore } from '../services/erpStore';
import { isAdminRole, isReadOnlySupervisor, verifySecret } from '../services/security';
import {
  buildEffectiveBranchRegisterLines,
  closeRechargeDay,
  closeRechargeRegisterMonth,
  formatAmountPlain,
  formatMonthLabel,
  formatQar,
  getNextMonthKey,
  getPrevMonthKey,
  getRegisterOperatorLabel,
  inferParentOperatorFromKey,
  postRechargeMonthInvoiceToCashClosing,
  reopenRechargeDay,
  round2,
  saveRechargeRegisterEntry,
  shiftYmdDate,
  subscribeRechargeAuditLogs,
  subscribeRechargeDayClosings,
  subscribeRechargeMonthClosings,
  subscribeRechargeRegisterBranchHistory,
  subscribeRechargeRegisterEntries,
  subscribeRechargeRegisterLines,
  unlockRechargeMonth,
} from '../services/rechargeService';
import { AdminRechargeLinesPanel } from './AdminRechargeLinesPanel';
import {
  formatQatarDateTime,
  getQatarMonthKey,
  getQatarTodayYmd,
} from '../utils/qatarDate';
import { useCostVisibility } from '../contexts/CostVisibilityContext';
import {
  ERP_BACK_LOCKED_DARK_CLASS,
  ERP_ENTRY_LOCK_NOTICE,
  getErpKeyBtnClass,
} from '../utils/erpToolbarTheme';

interface RechargeManagementViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
  onEntryLockChange?: (locked: boolean) => void;
  onNavigateModule?: (mod: any) => void;
}

type RegisterMode = 'VIEW_ONLY' | 'NEW_ENTRY' | 'EDIT_UNLOCKED';
type SubTab = 'register' | 'invoice' | 'closings' | 'logs';

interface OperatorDraft {
  machineBalance: string;
  cashBalance: string;
  profit: string;
  profitManuallyEdited: boolean;
  includeInSave: boolean;
}

interface RowBaseline {
  date: string;
  operatorKey: RechargeRegisterOperatorKey;
  prevMachineBalance: number;
  prevCashBalance: number;
  machineBalance: number;
  cashBalance: number;
  profit: number;
  finalBalance: number;
}

interface LineVisualTheme {
  headerBg: string;
  headerBorder: string;
  iconText: string;
  badgeBg: string;
  borderAccent: string;
  textAccent: string;
}

function getLineVisualTheme(
  parentOperator: RechargeRegisterParentOperator,
  isExtraSubLine = false
): LineVisualTheme {
  if (parentOperator === 'ooredoo') {
    return isExtraSubLine
      ? {
          headerBg: 'bg-[#BE123C]',
          headerBorder: 'border-rose-900/40',
          iconText: 'text-[#BE123C]',
          badgeBg: 'bg-[#BE123C] text-white',
          borderAccent: 'border-l-[#BE123C]',
          textAccent: 'text-[#BE123C]',
        }
      : {
          headerBg: 'bg-[#D91B24]',
          headerBorder: 'border-red-800/40',
          iconText: 'text-[#D91B24]',
          badgeBg: 'bg-[#D91B24] text-white',
          borderAccent: 'border-l-[#D91B24]',
          textAccent: 'text-[#C8102E]',
        };
  }
  if (parentOperator === 'vodafone') {
    return isExtraSubLine
      ? {
          headerBg: 'bg-[#991B1B]',
          headerBorder: 'border-red-950/40',
          iconText: 'text-[#991B1B]',
          badgeBg: 'bg-[#991B1B] text-white',
          borderAccent: 'border-l-[#991B1B]',
          textAccent: 'text-[#991B1B]',
        }
      : {
          headerBg: 'bg-[#B91C1C]',
          headerBorder: 'border-red-900/40',
          iconText: 'text-[#B91C1C]',
          badgeBg: 'bg-[#E60000] text-white',
          borderAccent: 'border-l-[#E60000]',
          textAccent: 'text-[#B91C1C]',
        };
  }
  if (parentOperator === 'paythem') {
    return isExtraSubLine
      ? {
          headerBg: 'bg-[#1D4ED8]',
          headerBorder: 'border-blue-950/40',
          iconText: 'text-[#1D4ED8]',
          badgeBg: 'bg-[#1D4ED8] text-white',
          borderAccent: 'border-l-[#1D4ED8]',
          textAccent: 'text-[#1D4ED8]',
        }
      : {
          headerBg: 'bg-[#0052CC]',
          headerBorder: 'border-blue-900/40',
          iconText: 'text-[#0052CC]',
          badgeBg: 'bg-[#0052CC] text-white',
          borderAccent: 'border-l-[#0052CC]',
          textAccent: 'text-[#0052CC]',
        };
  }
  return {
    headerBg: 'bg-[#0F766E]',
    headerBorder: 'border-teal-900/40',
    iconText: 'text-[#0F766E]',
    badgeBg: 'bg-[#0F766E] text-white',
    borderAccent: 'border-l-[#0F766E]',
    textAccent: 'text-[#0F766E]',
  };
}

function getLineVisualByKey(
  key: string,
  lines?: RechargeRegisterLineConfig[]
): LineVisualTheme {
  const found = lines?.find((l) => l.operatorKey === key);
  const parent = found?.parentOperator || inferParentOperatorFromKey(key);
  const isExtra = found ? !found.isDefault : !['ooredoo', 'vodafone', 'paythem'].includes(key);
  return getLineVisualTheme(parent, isExtra);
}

function makeEmptyOperatorDraft(include = false): OperatorDraft {
  return {
    machineBalance: '',
    cashBalance: '',
    profit: '',
    profitManuallyEdited: false,
    includeInSave: include,
  };
}

function makeEmptyDraftMap(keys?: RechargeRegisterOperatorKey[]): Record<RechargeRegisterOperatorKey, OperatorDraft> {
  const map: Record<RechargeRegisterOperatorKey, OperatorDraft> = {};
  (keys && keys.length > 0 ? keys : ['ooredoo', 'vodafone', 'paythem']).forEach((k) => {
    map[k] = makeEmptyOperatorDraft(false);
  });
  return map;
}

function makeDateOpKey(date: string, op: RechargeRegisterOperatorKey): string {
  return `${date}__${op}`;
}

function formatYmdToDmy(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${d}-${m}-${y}`;
}

function getAllMonthDates(monthKey: string): string[] {
  const match = (monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dates: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    dates.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return dates;
}

function parseNum(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) ? round2(n) : 0;
}

export const RechargeManagementView: React.FC<RechargeManagementViewProps> = ({
  currentUser,
  onBack,
  onDirtyChange,
  onEntryLockChange,
  onNavigateModule,
}) => {
  const isAdmin = isAdminRole(currentUser.role);
  const isSupervisor = isReadOnlySupervisor(currentUser.role);
  const { isTotalSaleProfitVisible } = useCostVisibility();
  const currentUsername = currentUser.username || currentUser.email || currentUser.id;

  // Dynamic branch resolution (strictly concrete branchId — never 'ALL')
  const authorizedBranches = useMemo(
    () => erpStore.getAuthorizedBranches(currentUser).filter((b) => !b.isDeleted && b.isActive !== false),
    [currentUser, erpStore.branches.length, erpStore.storeVersion]
  );

  const initialBranchId = useMemo(() => {
    if (!isAdmin) {
      return erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);
    }
    const active = erpStore.activeBranchId;
    if (active && active !== 'ALL' && authorizedBranches.some((b) => erpStore.isSameBranch(b.id, active))) {
      return active;
    }
    return authorizedBranches[0]?.id || erpStore.getDefaultBranchId(currentUser.branchId);
  }, [isAdmin, currentUser, authorizedBranches]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>(initialBranchId);
  const [liveTodayYmd, setLiveTodayYmd] = useState<string>(() => getQatarTodayYmd());
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => getQatarMonthKey());
  const [activeDateYmd, setActiveDateYmd] = useState<string>(() => getQatarTodayYmd());
  const [selectedOperatorKey, setSelectedOperatorKey] = useState<RechargeRegisterOperatorKey>('ooredoo');
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('register');

  // Keep selectedBranchId valid if branch list updates
  useEffect(() => {
    if (!selectedBranchId || selectedBranchId === 'ALL') {
      if (initialBranchId && initialBranchId !== 'ALL') {
        setSelectedBranchId(initialBranchId);
      }
      return;
    }
    if (authorizedBranches.length > 0 && !authorizedBranches.some((b) => erpStore.isSameBranch(b.id, selectedBranchId))) {
      setSelectedBranchId(authorizedBranches[0].id);
    }
  }, [authorizedBranches, initialBranchId, selectedBranchId]);

  const isAuthorizedForSelectedBranch = useMemo(() => {
    if (isSupervisor) return false;
    if (!selectedBranchId || selectedBranchId === 'ALL') return false;
    return authorizedBranches.some((b) => erpStore.isSameBranch(b.id, selectedBranchId));
  }, [isSupervisor, selectedBranchId, authorizedBranches]);

  // Automatic midnight date rollover detector (Qatar timezone)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentYmd = getQatarTodayYmd();
      setLiveTodayYmd((prev) => {
        if (prev === currentYmd) return prev;
        setActiveDateYmd((curActive) => (curActive === prev ? currentYmd : curActive));
        if (prev.slice(0, 7) !== currentYmd.slice(0, 7)) {
          setSelectedMonthKey((curMonth) => (curMonth === prev.slice(0, 7) ? currentYmd.slice(0, 7) : curMonth));
        }
        return currentYmd;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Firestore Real-Time State (strictly isolated by selectedBranchId & selectedMonthKey)
  const [customRegisterLines, setCustomRegisterLines] = useState<RechargeRegisterLineConfig[]>([]);
  const [monthEntries, setMonthEntries] = useState<RechargeRegisterEntry[]>([]);
  const [branchHistoryEntries, setBranchHistoryEntries] = useState<RechargeRegisterEntry[]>([]);
  const [dayClosings, setDayClosings] = useState<RechargeDayClosing[]>([]);
  const [monthClosings, setMonthClosings] = useState<RechargeMonthClosing[]>([]);
  const [auditLogs, setAuditLogs] = useState<RechargeAuditLog[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Strict Register Lock / Multi-Operator New Entry / Single-Line Edit State (Default: VIEW_ONLY locked)
  const [registerMode, setRegisterMode] = useState<RegisterMode>('VIEW_ONLY');
  const [editableNewOps, setEditableNewOps] = useState<RechargeRegisterOperatorKey[]>([]);
  const [newDraftByOp, setNewDraftByOp] = useState<Record<RechargeRegisterOperatorKey, OperatorDraft>>(() => makeEmptyDraftMap());
  const [editingTarget, setEditingTarget] = useState<{ date: string; operatorKey: RechargeRegisterOperatorKey } | null>(null);
  const [editDraft, setEditDraft] = useState<OperatorDraft>(() => makeEmptyOperatorDraft(true));
  const [editBaseline, setEditBaseline] = useState<RowBaseline | null>(null);
  const [editReasonInput, setEditReasonInput] = useState<string>('');
  const [savingRow, setSavingRow] = useState<boolean>(false);

  // Active Invoice Screen State (auto-opened after Month Closing)
  const [activeInvoiceMonthKey, setActiveInvoiceMonthKey] = useState<string>('');
  const [invoiceNotesInput, setInvoiceNotesInput] = useState<string>('');
  const [postingInvoice, setPostingInvoice] = useState<boolean>(false);

  // Toast / Feedback Banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const showFeedback = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setFeedback({ type, message });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 6500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  // Refs
  const [showMonthMenu, setShowMonthMenu] = useState(false);
  const monthMenuRef = useRef<HTMLDivElement | null>(null);
  const activeRowRef = useRef<HTMLTableRowElement | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const datePickerRef = useRef<HTMLInputElement | null>(null);

  // Modals
  // 1. Authorized Branch Employee Password/PIN Verification Modal (Double-Click Edit — ALL Authorized Branch Staff)
  const [editAuthModal, setEditAuthModal] = useState<{
    open: boolean;
    targetDate: string;
    operatorKey: RechargeRegisterOperatorKey;
  }>({
    open: false,
    targetDate: '',
    operatorKey: 'ooredoo',
  });
  const [editAuthPassword, setEditAuthPassword] = useState('');
  const [editAuthShowPw, setEditAuthShowPw] = useState(false);
  const [editAuthError, setEditAuthError] = useState('');
  const [editAuthVerifying, setEditAuthVerifying] = useState(false);

  // 1b. Double-Click Edit Confirmation Modal ("Do you want to edit?")
  const [confirmDoubleClickEdit, setConfirmDoubleClickEdit] = useState<{
    date: string;
    operatorKey: RechargeRegisterOperatorKey;
    action: 'edit' | 'new';
    lineLabel: string;
  } | null>(null);

  // 2. Cancel Unsaved Changes Modal
  const [showCancelModal, setShowCancelModal] = useState(false);

  // 3. Close Day Modal
  const [showDayCloseModal, setShowDayCloseModal] = useState(false);
  const [dayClosePassword, setDayClosePassword] = useState('');
  const [dayCloseShowPw, setDayCloseShowPw] = useState(false);
  const [dayCloseError, setDayCloseError] = useState('');
  const [dayCloseSaving, setDayCloseSaving] = useState(false);

  // 4. Admin Reopen Day Modal
  const [reopenDayModal, setReopenDayModal] = useState<{ open: boolean; date: string }>({
    open: false,
    date: '',
  });
  const [reopenDayPassword, setReopenDayPassword] = useState('');
  const [reopenDayShowPw, setReopenDayShowPw] = useState(false);
  const [reopenDayReason, setReopenDayReason] = useState('');
  const [reopenDayError, setReopenDayError] = useState('');
  const [reopenDaySaving, setReopenDaySaving] = useState(false);

  // 5. Close Month Modal (Password/PIN verified -> Auto-Opens Invoice Screen!)
  const [showMonthCloseModal, setShowMonthCloseModal] = useState(false);
  const [monthClosePassword, setMonthClosePassword] = useState('');
  const [monthCloseShowPw, setMonthCloseShowPw] = useState(false);
  const [monthCloseError, setMonthCloseError] = useState('');
  const [monthCloseSaving, setMonthCloseSaving] = useState(false);

  // 6. Admin Reopen Closed Month Modal
  const [unlockMonthModal, setUnlockMonthModal] = useState<{ open: boolean; monthKey: string }>({
    open: false,
    monthKey: '',
  });
  const [unlockMonthPassword, setUnlockMonthPassword] = useState('');
  const [unlockMonthShowPw, setUnlockMonthShowPw] = useState(false);
  const [unlockMonthReason, setUnlockMonthReason] = useState('');
  const [unlockMonthError, setUnlockMonthError] = useState('');
  const [unlockMonthSaving, setUnlockMonthSaving] = useState(false);

  // 7. Admin Dynamic Operator Lines Modal & Explicit Close Register Confirmation Modal
  const [showManageLinesModal, setShowManageLinesModal] = useState(false);
  const [showCloseRegisterConfirm, setShowCloseRegisterConfirm] = useState(false);

  // History view filter
  const [historyFilter, setHistoryFilter] = useState<'edits_only' | 'all_events'>('edits_only');

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (monthMenuRef.current && !monthMenuRef.current.contains(e.target as Node)) {
        setShowMonthMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Real-Time Firestore Subscriptions (strictly branch-isolated)
  useEffect(() => {
    if (!selectedBranchId || selectedBranchId === 'ALL') return;
    setSyncError(null);
    const onErr = (msg: string) => setSyncError(msg);
    const unsubs = [
      subscribeRechargeRegisterLines(selectedBranchId, setCustomRegisterLines, onErr),
      subscribeRechargeRegisterEntries(selectedBranchId, selectedMonthKey, setMonthEntries, onErr),
      subscribeRechargeRegisterBranchHistory(selectedBranchId, setBranchHistoryEntries, onErr),
      subscribeRechargeDayClosings(selectedBranchId, selectedMonthKey, setDayClosings, onErr),
      subscribeRechargeMonthClosings(selectedBranchId, setMonthClosings, onErr),
      subscribeRechargeAuditLogs(selectedBranchId, setAuditLogs, onErr),
    ];
    return () => {
      unsubs.forEach((u) => {
        try {
          u();
        } catch {
          // ignore cleanup
        }
      });
    };
  }, [selectedBranchId, selectedMonthKey]);

  const activeBranch = useMemo(
    () => authorizedBranches.find((b) => erpStore.isSameBranch(b.id, selectedBranchId)) || null,
    [authorizedBranches, selectedBranchId]
  );

  // Effective Dynamic Operator Lines for the Active Branch (Default 3 + Admin-Added Extra Lines)
  const effectiveRegisterLines = useMemo(
    () => buildEffectiveBranchRegisterLines(selectedBranchId || 'default', customRegisterLines, monthEntries),
    [selectedBranchId, customRegisterLines, monthEntries]
  );

  // Active lines eligible for new daily entries (excludes deactivated historical-only lines)
  const activeInputLines = useMemo(
    () => effectiveRegisterLines.filter((l) => l.isDefault || l.isActive),
    [effectiveRegisterLines]
  );

  // Keep selectedOperatorKey valid when switching branches or deactivating lines
  useEffect(() => {
    if (
      effectiveRegisterLines.length > 0 &&
      !effectiveRegisterLines.some((l) => l.operatorKey === selectedOperatorKey)
    ) {
      setSelectedOperatorKey(effectiveRegisterLines[0].operatorKey);
    }
  }, [effectiveRegisterLines, selectedOperatorKey]);

  const resolveLineLabel = useCallback(
    (key: RechargeRegisterOperatorKey): string => getRegisterOperatorLabel(key, effectiveRegisterLines),
    [effectiveRegisterLines]
  );

  // Entry map indexed by `${date}__${operatorKey}` (supports all default + dynamic operator keys)
  const entriesByDateOp = useMemo(() => {
    const map = new Map<string, RechargeRegisterEntry>();
    monthEntries.forEach((e) => {
      if (typeof e.operatorKey === 'string' && e.operatorKey.trim().length >= 2) {
        map.set(makeDateOpKey(e.date, e.operatorKey), e);
      }
    });
    return map;
  }, [monthEntries]);

  // Day closing map by YYYY-MM-DD
  const dayClosingMap = useMemo(() => {
    const map = new Map<string, RechargeDayClosing>();
    dayClosings.forEach((dc) => map.set(dc.date, dc));
    return map;
  }, [dayClosings]);

  // Active month closing record
  const activeMonthClosing = useMemo(
    () => monthClosings.find((c) => c.monthKey === selectedMonthKey) || null,
    [monthClosings, selectedMonthKey]
  );
  const isMonthLocked = Boolean(activeMonthClosing?.isLocked);

  // Active invoice record for the Invoice tab
  const viewingInvoiceClosing = useMemo(() => {
    const key = activeInvoiceMonthKey || selectedMonthKey;
    return monthClosings.find((c) => c.monthKey === key) || activeMonthClosing || null;
  }, [monthClosings, activeInvoiceMonthKey, selectedMonthKey, activeMonthClosing]);

  const activeDayClosing = dayClosingMap.get(activeDateYmd) || null;
  const isActiveDayLocked = Boolean(activeDayClosing?.isLocked);
  const isSelectedDateWriteLocked = isMonthLocked || isActiveDayLocked;

  const isSelectedLineSaved = entriesByDateOp.has(makeDateOpKey(activeDateYmd, selectedOperatorKey));
  const unsavedOpsOnActiveDate = useMemo(
    () =>
      activeInputLines
        .map((l) => l.operatorKey)
        .filter((opKey) => !entriesByDateOp.has(makeDateOpKey(activeDateYmd, opKey))),
    [activeInputLines, entriesByDateOp, activeDateYmd]
  );

  // Helper: Resolve previous saved day's Machine Balance & Cash Balance for a SPECIFIC operator before targetYmd
  // Works cleanly across month boundaries without erasing or mutating any saved entries!
  const getPreviousCarryForward = useCallback(
    (
      targetYmd: string,
      operatorKey: RechargeRegisterOperatorKey
    ): { prevDate: string | null; prevMachine: number; prevCash: number; hasPrior: boolean } => {
      const prior = branchHistoryEntries
        .filter((e) => e.operatorKey === operatorKey && e.date < targetYmd)
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      if (!prior) {
        return { prevDate: null, prevMachine: 0, prevCash: 0, hasPrior: false };
      }
      return {
        prevDate: prior.date,
        prevMachine: round2(prior.machineBalance),
        prevCash: round2(prior.cashBalance),
        hasPrior: true,
      };
    },
    [branchHistoryEntries]
  );

  // Build Day 1 .. End-of-Month grouped rows (each date has 3 fixed-order operator lines: Ooredoo, Vodafone, Paythem)
  const allMonthDates = useMemo(() => getAllMonthDates(selectedMonthKey), [selectedMonthKey]);

  const tableRows = useMemo(() => {
    const rows: Array<{
      rowKey: string;
      serialNo: number;
      date: string;
      operatorKey: RechargeRegisterOperatorKey;
      operatorIndex: number; // 0 = Ooredoo, 1 = Vodafone, 2 = Paythem
      saved: RechargeRegisterEntry | null;
      hasSaved: boolean;
      isRowClosed: boolean;
      isEditingThisLine: boolean;
      isNewEntryLine: boolean;
      includeInSave: boolean;
      prevDate: string | null;
      prevMachineBalance: number;
      prevCashBalance: number;
      hasPrior: boolean;
      machineBalance: number;
      cashBalance: number;
      profit: number;
      finalBalance: number;
      draft: OperatorDraft | null;
    }> = [];

    allMonthDates.forEach((ymd, dateIndex) => {
      const serialNo = dateIndex + 1;
      const isRowClosed = Boolean(dayClosingMap.get(ymd)?.isLocked);

      effectiveRegisterLines.forEach((line, opIdx) => {
        const operatorKey = line.operatorKey;
        const rowKey = makeDateOpKey(ymd, operatorKey);
        const saved = entriesByDateOp.get(rowKey) || null;
        const priorRef = getPreviousCarryForward(ymd, operatorKey);

        const isNewLine =
          registerMode === 'NEW_ENTRY' &&
          ymd === activeDateYmd &&
          editableNewOps.includes(operatorKey);

        const isEditLine =
          registerMode === 'EDIT_UNLOCKED' &&
          editingTarget?.date === ymd &&
          editingTarget?.operatorKey === operatorKey;

        if (isNewLine) {
          const d = newDraftByOp[operatorKey] || makeEmptyOperatorDraft(false);
          const machineBalance = parseNum(d.machineBalance);
          const cashBalance = parseNum(d.cashBalance);
          const profit = parseNum(d.profit);
          // STRICT RULE: FINAL BALANCE = Machine Balance + Cash Balance (NEVER adds PROFIT again)
          const finalBalance = round2(machineBalance + cashBalance);
          rows.push({
            rowKey,
            serialNo,
            date: ymd,
            operatorKey,
            operatorIndex: opIdx,
            saved: null,
            hasSaved: false,
            isRowClosed,
            isEditingThisLine: true,
            isNewEntryLine: true,
            includeInSave: d.includeInSave,
            prevDate: priorRef.prevDate,
            prevMachineBalance: priorRef.prevMachine,
            prevCashBalance: priorRef.prevCash,
            hasPrior: priorRef.hasPrior,
            machineBalance,
            cashBalance,
            profit,
            finalBalance,
            draft: d,
          });
          return;
        }

        if (isEditLine) {
          const machineBalance = parseNum(editDraft.machineBalance);
          const cashBalance = parseNum(editDraft.cashBalance);
          const profit = parseNum(editDraft.profit);
          const finalBalance = round2(machineBalance + cashBalance);
          rows.push({
            rowKey,
            serialNo,
            date: ymd,
            operatorKey,
            operatorIndex: opIdx,
            saved,
            hasSaved: Boolean(saved),
            isRowClosed,
            isEditingThisLine: true,
            isNewEntryLine: false,
            includeInSave: true,
            prevDate: priorRef.prevDate,
            prevMachineBalance: saved ? round2(saved.prevMachineBalance) : priorRef.prevMachine,
            prevCashBalance: saved ? round2(saved.prevCashBalance) : priorRef.prevCash,
            hasPrior: priorRef.hasPrior,
            machineBalance,
            cashBalance,
            profit,
            finalBalance,
            draft: editDraft,
          });
          return;
        }

        if (saved) {
          rows.push({
            rowKey,
            serialNo,
            date: ymd,
            operatorKey,
            operatorIndex: opIdx,
            saved,
            hasSaved: true,
            isRowClosed,
            isEditingThisLine: false,
            isNewEntryLine: false,
            includeInSave: false,
            prevDate: priorRef.prevDate,
            prevMachineBalance: round2(saved.prevMachineBalance),
            prevCashBalance: round2(saved.prevCashBalance),
            hasPrior: priorRef.hasPrior,
            machineBalance: round2(saved.machineBalance),
            cashBalance: round2(saved.cashBalance),
            profit: round2(saved.profit),
            finalBalance: round2(saved.machineBalance + saved.cashBalance),
            draft: null,
          });
          return;
        }

        rows.push({
          rowKey,
          serialNo,
          date: ymd,
          operatorKey,
          operatorIndex: opIdx,
          saved: null,
          hasSaved: false,
          isRowClosed,
          isEditingThisLine: false,
          isNewEntryLine: false,
          includeInSave: false,
          prevDate: priorRef.prevDate,
          prevMachineBalance: priorRef.prevMachine,
          prevCashBalance: priorRef.prevCash,
          hasPrior: priorRef.hasPrior,
          machineBalance: priorRef.prevMachine,
          cashBalance: priorRef.prevCash,
          profit: 0,
          finalBalance: round2(priorRef.prevMachine + priorRef.prevCash),
          draft: null,
        });
      });
    });

    return rows;
  }, [
    allMonthDates,
    effectiveRegisterLines,
    dayClosingMap,
    entriesByDateOp,
    getPreviousCarryForward,
    registerMode,
    activeDateYmd,
    editableNewOps,
    editingTarget,
    newDraftByOp,
    editDraft,
  ]);

  // Group tableRows into ONE single horizontal row per date with all configured operator lines side-by-side
  const horizontalDateRows = useMemo(() => {
    const byDate = new Map<
      string,
      {
        serialNo: number;
        date: string;
        isRowClosed: boolean;
        operators: Record<RechargeRegisterOperatorKey, (typeof tableRows)[number]>;
      }
    >();

    tableRows.forEach((cell) => {
      let existing = byDate.get(cell.date);
      if (!existing) {
        existing = {
          serialNo: cell.serialNo,
          date: cell.date,
          isRowClosed: cell.isRowClosed,
          operators: {} as Record<RechargeRegisterOperatorKey, (typeof tableRows)[number]>,
        };
        byDate.set(cell.date, existing);
      }
      existing.operators[cell.operatorKey] = cell;
    });

    return allMonthDates
      .map((ymd) => byDate.get(ymd))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [tableRows, allMonthDates]);

  // Monthly Profit Breakdown per Dynamic Operator Line (NO summed "Total Balance"!)
  const monthlyProfitBreakdown = useMemo(() => {
    const byKey: Record<string, number> = {};
    effectiveRegisterLines.forEach((l) => {
      byKey[l.operatorKey] = 0;
    });
    let total = 0;
    tableRows.forEach((r) => {
      if (r.hasSaved || (r.isEditingThisLine && r.includeInSave)) {
        byKey[r.operatorKey] = round2((byKey[r.operatorKey] || 0) + r.profit);
        total = round2(total + r.profit);
      }
    });
    return {
      byKey,
      total,
    };
  }, [tableRows, effectiveRegisterLines]);

  // Distinct saved dates count in active month
  const savedDatesCount = useMemo(() => {
    const s = new Set<string>();
    monthEntries.forEach((e) => s.add(e.date));
    return s.size;
  }, [monthEntries]);

  // Point-in-time snapshot per operator line for activeDateYmd (for Fixed Bottom Summary — NO summed Total Balance!)
  const activeDateOperatorSnapshots = useMemo(() => {
    return effectiveRegisterLines.map((line) => {
      const opKey = line.operatorKey;
      const row = tableRows.find((r) => r.date === activeDateYmd && r.operatorKey === opKey);
      if (row && (row.hasSaved || (row.isEditingThisLine && row.includeInSave))) {
        return {
          operatorKey: opKey,
          line,
          label: line.label,
          shortCode: line.shortCode,
          machineBalance: row.machineBalance,
          cashBalance: row.cashBalance,
          profit: row.profit,
          finalBalance: row.finalBalance,
          status: row.isEditingThisLine ? ('EDITING' as const) : ('SAVED' as const),
          sourceDate: row.date,
        };
      }
      const prior = getPreviousCarryForward(activeDateYmd, opKey);
      return {
        operatorKey: opKey,
        line,
        label: line.label,
        shortCode: line.shortCode,
        machineBalance: prior.prevMachine,
        cashBalance: prior.prevCash,
        profit: 0,
        finalBalance: round2(prior.prevMachine + prior.prevCash),
        status: prior.hasPrior ? ('CARRY_FWD' as const) : ('EMPTY' as const),
        sourceDate: prior.prevDate || activeDateYmd,
      };
    });
  }, [effectiveRegisterLines, tableRows, activeDateYmd, getPreviousCarryForward]);

  // Which lines are ready to save in NEW_ENTRY mode
  const newLinesReadyToSave = useMemo(() => {
    if (registerMode !== 'NEW_ENTRY') return [];
    return editableNewOps.filter((opKey) => {
      const d = newDraftByOp[opKey];
      if (!d || !d.includeInSave) return false;
      return (
        d.machineBalance.trim() !== '' ||
        d.cashBalance.trim() !== '' ||
        d.profit.trim() !== ''
      );
    });
  }, [registerMode, editableNewOps, newDraftByOp]);

  // Detect unsaved changes strictly
  const hasUnsavedChanges = useMemo(() => {
    if (registerMode === 'VIEW_ONLY') return false;
    if (registerMode === 'NEW_ENTRY') {
      return newLinesReadyToSave.length > 0;
    }
    if (!editBaseline) return false;
    return (
      parseNum(editDraft.machineBalance) !== round2(editBaseline.machineBalance) ||
      parseNum(editDraft.cashBalance) !== round2(editBaseline.cashBalance) ||
      parseNum(editDraft.profit) !== round2(editBaseline.profit)
    );
  }, [registerMode, newLinesReadyToSave, editDraft, editBaseline]);

  useEffect(() => {
    onDirtyChange?.(registerMode !== 'VIEW_ONLY' && hasUnsavedChanges);
  }, [registerMode, hasUnsavedChanges, onDirtyChange]);

  useEffect(() => {
    onEntryLockChange?.(registerMode !== 'VIEW_ONLY');
    return () => onEntryLockChange?.(false);
  }, [registerMode, onEntryLockChange]);

  // Smoothly scroll active row into view when activeDateYmd changes
  useEffect(() => {
    if (activeSubTab !== 'register') return;
    activeRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeDateYmd, activeSubTab, registerMode]);

  const focusOperatorInput = useCallback((opKey: RechargeRegisterOperatorKey, field: 'machine' | 'cash' | 'profit' = 'machine') => {
    window.setTimeout(() => {
      const el = inputRefs.current[`${opKey}_${field}`];
      if (el) {
        el.focus();
        el.select();
      }
    }, 60);
  }, []);

  const resetToViewOnly = useCallback(() => {
    setRegisterMode('VIEW_ONLY');
    setEditableNewOps([]);
    setNewDraftByOp(makeEmptyDraftMap());
    setEditingTarget(null);
    setEditDraft(makeEmptyOperatorDraft(true));
    setEditBaseline(null);
    setEditReasonInput('');
    setShowCancelModal(false);
  }, []);

  const handleSelectActiveDate = useCallback(
    (nextYmd: string, nextOp?: RechargeRegisterOperatorKey) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextYmd)) return;
      if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges && nextYmd !== activeDateYmd) {
        showFeedback('info', 'Please Save or Cancel your current changes before selecting another date.');
        return;
      }
      if (registerMode !== 'VIEW_ONLY' && nextYmd !== activeDateYmd) {
        resetToViewOnly();
      }
      setActiveDateYmd(nextYmd);
      if (nextOp) setSelectedOperatorKey(nextOp);
      const nextMonth = nextYmd.slice(0, 7);
      setSelectedMonthKey((prev) => (prev === nextMonth ? prev : nextMonth));
    },
    [registerMode, hasUnsavedChanges, activeDateYmd, resetToViewOnly, showFeedback]
  );

  const handleShiftMonth = useCallback(
    (delta: -1 | 1) => {
      if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
        showFeedback('info', 'Please Save or Cancel your current changes before switching months.');
        return;
      }
      resetToViewOnly();
      const nextMonth = delta > 0 ? getNextMonthKey(selectedMonthKey) : getPrevMonthKey(selectedMonthKey);
      setSelectedMonthKey(nextMonth);
      if (liveTodayYmd.slice(0, 7) === nextMonth) {
        setActiveDateYmd(liveTodayYmd);
      } else {
        setActiveDateYmd(`${nextMonth}-01`);
      }
    },
    [registerMode, hasUnsavedChanges, resetToViewOnly, selectedMonthKey, liveTodayYmd, showFeedback]
  );

  // ============================================================================
  // F5 (NEW ENTRY / OPEN DAY) — 3 OPERATOR LINES (OOREDOO, VODAFONE, PAYTHEM)
  // ============================================================================
  const handleF5NewEntry = useCallback(
    (overrideDate?: string, focusOp?: RechargeRegisterOperatorKey) => {
      const targetYmd = overrideDate || activeDateYmd;
      if (!isAuthorizedForSelectedBranch) {
        showFeedback('error', 'Your account is not authorized to add Recharge entries in this branch.');
        return;
      }
      if (activeSubTab !== 'register') {
        setActiveSubTab('register');
      }
      if (targetYmd !== activeDateYmd) {
        setActiveDateYmd(targetYmd);
        const targetMonth = targetYmd.slice(0, 7);
        if (targetMonth !== selectedMonthKey) setSelectedMonthKey(targetMonth);
      }
      if (isMonthLocked) {
        showFeedback('error', `Month ${formatMonthLabel(selectedMonthKey)} is CLOSED and locked. Switch to an open month or request Admin reopen.`);
        return;
      }
      if (dayClosingMap.get(targetYmd)?.isLocked) {
        showFeedback('error', `Date ${formatYmdToDmy(targetYmd)} is CLOSED and locked. Ask Admin to reopen the day.`);
        return;
      }

      // Check which active operator lines are NOT yet saved on targetYmd
      const unsavedOps = activeInputLines
        .map((l) => l.operatorKey)
        .filter((opKey) => !entriesByDateOp.has(makeDateOpKey(targetYmd, opKey)));

      // If ALL active operator lines are ALREADY saved -> open in VIEW ONLY · LOCKED mode (zero duplicates!)
      if (unsavedOps.length === 0) {
        resetToViewOnly();
        activeRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        showFeedback(
          'info',
          `${formatYmdToDmy(targetYmd)} (all active operator lines) is already saved in Firestore (VIEW ONLY · LOCKED). Select any operator line and click Edit (F2) to verify your Password/PIN and edit it.`
        );
        return;
      }

      // Unlock ONLY unsaved active operator lines, carrying forward EACH line's previous Machine & Cash Balance!
      const nextDrafts = makeEmptyDraftMap(activeInputLines.map((l) => l.operatorKey));
      let carriedCount = 0;
      unsavedOps.forEach((opKey) => {
        const prior = getPreviousCarryForward(targetYmd, opKey);
        if (prior.hasPrior) carriedCount += 1;
        nextDrafts[opKey] = {
          machineBalance: prior.hasPrior ? String(prior.prevMachine) : '',
          cashBalance: prior.hasPrior ? String(prior.prevCash) : '',
          profit: prior.hasPrior ? '0' : '',
          profitManuallyEdited: false,
          includeInSave: prior.hasPrior, // auto-included if carried forward; otherwise auto-checked as soon as user types!
        };
      });

      setEditBaseline(null);
      setEditingTarget(null);
      setEditReasonInput('');
      setEditableNewOps(unsavedOps);
      setNewDraftByOp(nextDrafts);
      setRegisterMode('NEW_ENTRY');

      const firstFocusOp = focusOp && unsavedOps.includes(focusOp) ? focusOp : unsavedOps[0];
      setSelectedOperatorKey(firstFocusOp);
      focusOperatorInput(firstFocusOp, 'machine');

      const labels = unsavedOps.map((k) => resolveLineLabel(k)).join(', ');
      showFeedback(
        'success',
        carriedCount > 0
          ? `New Entry opened for ${formatYmdToDmy(targetYmd)} (${labels}) — previous operator balances carried forward as opening reference.`
          : `New Entry opened for ${formatYmdToDmy(targetYmd)} (${labels}) — enter Machine Balance, Cash Balance, and Profit, then click Save Entry.`
      );
    },
    [
      activeDateYmd,
      isAuthorizedForSelectedBranch,
      activeSubTab,
      selectedMonthKey,
      isMonthLocked,
      dayClosingMap,
      activeInputLines,
      entriesByDateOp,
      resetToViewOnly,
      getPreviousCarryForward,
      focusOperatorInput,
      resolveLineLabel,
      showFeedback,
    ]
  );

  // ============================================================================
  // DOUBLE-CLICK / F2 AUTHORIZED BRANCH EMPLOYEE PASSWORD EDIT (PER OPERATOR LINE)
  // ============================================================================
  const handleRequestEditLine = useCallback(
    (targetDate?: string, targetOp?: RechargeRegisterOperatorKey) => {
      const ymd = targetDate || activeDateYmd;
      const opKey = targetOp || selectedOperatorKey;

      // Check branch authorization for currently logged-in employee (Salesman, Manager, Admin — NOT Admin-only!)
      if (isSupervisor || !isAuthorizedForSelectedBranch) {
        showFeedback('error', 'You are not authorized to edit Recharge Register entries in this branch.');
        return;
      }
      if (isMonthLocked) {
        showFeedback('error', `Month ${formatMonthLabel(selectedMonthKey)} is CLOSED and locked. Reopen via Admin first.`);
        return;
      }
      if (dayClosingMap.get(ymd)?.isLocked) {
        showFeedback('error', `Date ${formatYmdToDmy(ymd)} is CLOSED and locked. Reopen via Admin before editing.`);
        return;
      }

      // If this operator line is not yet saved -> open F5 New Entry focused on this operator line
      if (!entriesByDateOp.has(makeDateOpKey(ymd, opKey))) {
        handleF5NewEntry(ymd, opKey);
        return;
      }

      if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
        showFeedback('info', 'Save or Cancel your current changes before editing another line.');
        return;
      }

      setActiveDateYmd(ymd);
      setSelectedOperatorKey(opKey);

      // Prompt for the currently logged-in employee's OWN password/PIN (locked read-only — NO user switching!)
      setEditAuthPassword('');
      setEditAuthShowPw(false);
      setEditAuthError('');
      setEditAuthModal({ open: true, targetDate: ymd, operatorKey: opKey });
    },
    [
      activeDateYmd,
      selectedOperatorKey,
      isSupervisor,
      isAuthorizedForSelectedBranch,
      isMonthLocked,
      selectedMonthKey,
      dayClosingMap,
      entriesByDateOp,
      handleF5NewEntry,
      registerMode,
      hasUnsavedChanges,
      showFeedback,
    ]
  );

  const handleConfirmAuthorizedEditPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditAuthError('');
    if (!isAuthorizedForSelectedBranch) {
      setEditAuthError('Your account is not authorized to edit entries in this branch.');
      return;
    }
    if (!editAuthPassword.trim()) {
      setEditAuthError('Please enter your Password or PIN to unlock editing.');
      return;
    }
    setEditAuthVerifying(true);
    try {
      const ok = await verifySecret(editAuthPassword.trim(), currentUser.passwordHash, currentUser.pin);
      if (!ok) {
        setEditAuthError('Incorrect Password or PIN for your logged-in account.');
        setEditAuthVerifying(false);
        return;
      }

      const targetDate = editAuthModal.targetDate || activeDateYmd;
      const targetOp = editAuthModal.operatorKey;
      const existing = entriesByDateOp.get(makeDateOpKey(targetDate, targetOp));
      if (!existing) {
        setEditAuthError(`Saved ${resolveLineLabel(targetOp)} record not found for ${formatYmdToDmy(targetDate)}.`);
        setEditAuthVerifying(false);
        return;
      }

      setEditBaseline({
        date: targetDate,
        operatorKey: targetOp,
        prevMachineBalance: round2(existing.prevMachineBalance),
        prevCashBalance: round2(existing.prevCashBalance),
        machineBalance: round2(existing.machineBalance),
        cashBalance: round2(existing.cashBalance),
        profit: round2(existing.profit),
        finalBalance: round2(existing.machineBalance + existing.cashBalance),
      });
      setEditingTarget({ date: targetDate, operatorKey: targetOp });
      setEditDraft({
        machineBalance: String(round2(existing.machineBalance)),
        cashBalance: String(round2(existing.cashBalance)),
        profit: String(round2(existing.profit)),
        profitManuallyEdited: true,
        includeInSave: true,
      });
      setEditReasonInput('');
      setEditAuthModal({ open: false, targetDate: '', operatorKey: 'ooredoo' });
      setEditAuthPassword('');
      setRegisterMode('EDIT_UNLOCKED');
      focusOperatorInput(targetOp, 'machine');

      showFeedback(
        'success',
        `Edit unlocked for ${formatYmdToDmy(targetDate)} · ${resolveLineLabel(targetOp)} by ${currentUser.name} (@${currentUsername}). Update figures and click Save Changes.`
      );
    } catch (err) {
      setEditAuthError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setEditAuthVerifying(false);
    }
  };

  // ============================================================================
  // DIRECT INPUT HANDLERS (IMMEDIATE PER-OPERATOR PROFIT & FINAL BALANCE CALCULATION)
  // ============================================================================
  const handleNewDraftFieldChange = useCallback(
    (opKey: RechargeRegisterOperatorKey, field: 'machineBalance' | 'cashBalance' | 'profit', rawValue: string) => {
      const prior = getPreviousCarryForward(activeDateYmd, opKey);
      setNewDraftByOp((prevMap) => {
        const prev = prevMap[opKey] || makeEmptyOperatorDraft(false);
        if (field === 'profit') {
          return {
            ...prevMap,
            [opKey]: {
              ...prev,
              profit: rawValue,
              profitManuallyEdited: true,
              includeInSave: true,
            },
          };
        }
        const nextMachineStr = field === 'machineBalance' ? rawValue : prev.machineBalance;
        const nextCashStr = field === 'cashBalance' ? rawValue : prev.cashBalance;
        const nextMachine = parseNum(nextMachineStr);
        const nextCash = parseNum(nextCashStr);

        let nextProfit = prev.profit;
        if (!prev.profitManuallyEdited && prior.hasPrior) {
          const prevFinal = round2(prior.prevMachine + prior.prevCash);
          const nextFinal = round2(nextMachine + nextCash);
          nextProfit = String(round2(nextFinal - prevFinal));
        }

        const hasAnyInput =
          nextMachineStr.trim() !== '' || nextCashStr.trim() !== '' || nextProfit.trim() !== '';

        return {
          ...prevMap,
          [opKey]: {
            ...prev,
            machineBalance: nextMachineStr,
            cashBalance: nextCashStr,
            profit: nextProfit,
            includeInSave: hasAnyInput,
          },
        };
      });
    },
    [activeDateYmd, getPreviousCarryForward]
  );

  const handleToggleIncludeNewOp = useCallback((opKey: RechargeRegisterOperatorKey) => {
    setNewDraftByOp((prevMap) => {
      const prev = prevMap[opKey] || makeEmptyOperatorDraft(false);
      return {
        ...prevMap,
        [opKey]: {
          ...prev,
          includeInSave: !prev.includeInSave,
        },
      };
    });
  }, []);

  const handleEditDraftFieldChange = useCallback(
    (field: 'machineBalance' | 'cashBalance' | 'profit', rawValue: string) => {
      if (!editingTarget) return;
      const prior = getPreviousCarryForward(editingTarget.date, editingTarget.operatorKey);
      const refPrevMachine = editBaseline ? editBaseline.prevMachineBalance : prior.prevMachine;
      const refPrevCash = editBaseline ? editBaseline.prevCashBalance : prior.prevCash;
      const hasPrevRef = editBaseline
        ? editBaseline.prevMachineBalance !== 0 || editBaseline.prevCashBalance !== 0
        : prior.hasPrior;

      setEditDraft((prev) => {
        if (field === 'profit') {
          return { ...prev, profit: rawValue, profitManuallyEdited: true };
        }
        const nextMachineStr = field === 'machineBalance' ? rawValue : prev.machineBalance;
        const nextCashStr = field === 'cashBalance' ? rawValue : prev.cashBalance;
        const nextMachine = parseNum(nextMachineStr);
        const nextCash = parseNum(nextCashStr);

        let nextProfit = prev.profit;
        if (!prev.profitManuallyEdited && hasPrevRef) {
          const prevFinal = round2(refPrevMachine + refPrevCash);
          const nextFinal = round2(nextMachine + nextCash);
          nextProfit = String(round2(nextFinal - prevFinal));
        }
        return {
          ...prev,
          machineBalance: nextMachineStr,
          cashBalance: nextCashStr,
          profit: nextProfit,
        };
      });
    },
    [editingTarget, editBaseline, getPreviousCarryForward]
  );

  // ============================================================================
  // SAVE ENTRY / SAVE CHANGES TO FIRESTORE & AUTO-LOCK
  // ============================================================================
  const handleSaveActiveRows = useCallback(async () => {
    if (registerMode === 'VIEW_ONLY' || !hasUnsavedChanges || savingRow) return;
    if (!isAuthorizedForSelectedBranch) {
      showFeedback('error', 'You are not authorized to save Recharge Register entries for this branch.');
      return;
    }

    setSavingRow(true);
    try {
      if (registerMode === 'NEW_ENTRY') {
        const opsToSave = [...newLinesReadyToSave];
        if (opsToSave.length === 0) {
          showFeedback('info', 'Enter values on at least one operator line before saving.');
          setSavingRow(false);
          return;
        }
        for (const opKey of opsToSave) {
          const draft = newDraftByOp[opKey];
          if (!draft) continue;
          const prior = getPreviousCarryForward(activeDateYmd, opKey);
          await saveRechargeRegisterEntry({
            branchId: selectedBranchId,
            date: activeDateYmd,
            operatorKey: opKey,
            operatorName: resolveLineLabel(opKey),
            mode: 'NEW',
            prevMachineBalance: prior.prevMachine,
            prevCashBalance: prior.prevCash,
            machineBalance: parseNum(draft.machineBalance),
            cashBalance: parseNum(draft.cashBalance),
            profit: parseNum(draft.profit),
            actor: currentUser,
          });
        }
        const savedLabels = opsToSave.map((k) => resolveLineLabel(k)).join(', ');
        resetToViewOnly();
        showFeedback(
          'success',
          `Saved ${formatYmdToDmy(activeDateYmd)} (${savedLabels}) to Recharge Register & locked in VIEW ONLY mode (kept separate from Invoice & Daily Cash until closing).`
        );
      } else if (registerMode === 'EDIT_UNLOCKED' && editingTarget) {
        const prior = getPreviousCarryForward(editingTarget.date, editingTarget.operatorKey);
        const opLabel = resolveLineLabel(editingTarget.operatorKey);
        await saveRechargeRegisterEntry({
          branchId: selectedBranchId,
          date: editingTarget.date,
          operatorKey: editingTarget.operatorKey,
          operatorName: opLabel,
          mode: 'EDIT',
          prevMachineBalance: editBaseline ? editBaseline.prevMachineBalance : prior.prevMachine,
          prevCashBalance: editBaseline ? editBaseline.prevCashBalance : prior.prevCash,
          machineBalance: parseNum(editDraft.machineBalance),
          cashBalance: parseNum(editDraft.cashBalance),
          profit: parseNum(editDraft.profit),
          editReason:
            editReasonInput.trim() ||
            `Edited ${opLabel} by ${currentUser.name} (@${currentUsername})`,
          actor: currentUser,
        });

        const dateLabel = formatYmdToDmy(editingTarget.date);
        resetToViewOnly();
        showFeedback(
          'success',
          `Saved changes for ${dateLabel} · ${opLabel}, recorded permanently in Edit History, & locked in VIEW ONLY mode.`
        );
      }
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSavingRow(false);
    }
  }, [
    registerMode,
    hasUnsavedChanges,
    savingRow,
    isAuthorizedForSelectedBranch,
    newLinesReadyToSave,
    newDraftByOp,
    getPreviousCarryForward,
    activeDateYmd,
    selectedBranchId,
    currentUser,
    resetToViewOnly,
    resolveLineLabel,
    showFeedback,
    editingTarget,
    editBaseline,
    editDraft,
    editReasonInput,
    currentUsername,
  ]);

  const handleRequestCancel = useCallback(() => {
    if (registerMode === 'VIEW_ONLY') return;
    if (hasUnsavedChanges) {
      setShowCancelModal(true);
    } else {
      resetToViewOnly();
      showFeedback('info', 'Returned to VIEW ONLY · LOCKED mode.');
    }
  }, [registerMode, hasUnsavedChanges, resetToViewOnly, showFeedback]);

  // Helper to navigate smoothly across configured operator lines on Enter key
  const handleEnterFromProfit = useCallback(
    (opKey: RechargeRegisterOperatorKey) => {
      if (registerMode === 'NEW_ENTRY') {
        const idx = editableNewOps.indexOf(opKey);
        if (idx >= 0 && idx < editableNewOps.length - 1) {
          focusOperatorInput(editableNewOps[idx + 1], 'machine');
          return;
        }
      }
      if (hasUnsavedChanges) {
        void handleSaveActiveRows();
      }
    },
    [registerMode, editableNewOps, focusOperatorInput, hasUnsavedChanges, handleSaveActiveRows]
  );

  // ============================================================================
  // GLOBAL KEYBOARD SHORTCUTS (F5 = New Entry, F2 = Edit, F3 = Cancel, Ctrl+S = Save)
  // ============================================================================
  const anyModalOpen =
    editAuthModal.open ||
    showCancelModal ||
    showDayCloseModal ||
    reopenDayModal.open ||
    showMonthCloseModal ||
    unlockMonthModal.open ||
    showManageLinesModal ||
    showCloseRegisterConfirm;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) return;
      if (typeof document !== 'undefined' && document.querySelector('[data-erp-cancel-confirm-dialog="true"]')) {
        return;
      }

      if (e.key === 'Escape' && registerMode !== 'VIEW_ONLY') {
        e.preventDefault();
        e.stopPropagation();
        handleRequestCancel();
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        if (registerMode === 'VIEW_ONLY') {
          handleF5NewEntry();
        }
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (registerMode === 'VIEW_ONLY' && activeSubTab === 'register') {
          handleRequestEditLine(activeDateYmd, selectedOperatorKey);
        }
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        if (registerMode !== 'VIEW_ONLY') {
          handleRequestCancel();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
          void handleSaveActiveRows();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    anyModalOpen,
    handleF5NewEntry,
    handleRequestEditLine,
    handleRequestCancel,
    handleSaveActiveRows,
    registerMode,
    activeSubTab,
    activeDateYmd,
    selectedOperatorKey,
    hasUnsavedChanges,
  ]);

  // ============================================================================
  // CLOSE DAY & ADMIN REOPEN DAY (OOREDOO + VODAFONE + PAYTHEM)
  // ============================================================================
  const handleOpenDayCloseModal = () => {
    if (!isAuthorizedForSelectedBranch) {
      showFeedback('error', 'You are not authorized to close a Recharge day in this branch.');
      return;
    }
    if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
      showFeedback('info', 'Please Save or Cancel unsaved changes before closing the day.');
      return;
    }
    if (isMonthLocked) {
      showFeedback('error', `Month ${formatMonthLabel(selectedMonthKey)} is already closed.`);
      return;
    }
    if (isActiveDayLocked) {
      showFeedback('info', `Date ${formatYmdToDmy(activeDateYmd)} is already closed.`);
      return;
    }
    setDayClosePassword('');
    setDayCloseShowPw(false);
    setDayCloseError('');
    setShowDayCloseModal(true);
  };

  const handleConfirmCloseDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setDayCloseError('');
    if (!dayClosePassword.trim()) {
      setDayCloseError('Enter your Password or PIN to confirm Day Closing.');
      return;
    }
    setDayCloseSaving(true);
    try {
      const ok = await verifySecret(dayClosePassword.trim(), currentUser.passwordHash, currentUser.pin);
      if (!ok) {
        setDayCloseError('Incorrect Password or PIN for your logged-in account.');
        setDayCloseSaving(false);
        return;
      }

      const operatorSummaries: RechargeDailyOperatorRolloverSummary[] = effectiveRegisterLines.map(
        (line) => {
          const opKey = line.operatorKey;
          const dayEntry = entriesByDateOp.get(makeDateOpKey(activeDateYmd, opKey));
          const prior = getPreviousCarryForward(activeDateYmd, opKey);
          const machineBal = dayEntry ? round2(dayEntry.machineBalance) : prior.prevMachine;
          const cashBal = dayEntry ? round2(dayEntry.cashBalance) : prior.prevCash;
          const dayProfit = dayEntry ? round2(dayEntry.profit) : 0;
          const finalBal = round2(machineBal + cashBal);
          return {
            operatorId: opKey,
            operatorName: line.label,
            targetDate: activeDateYmd,
            priorDate: prior.prevDate || undefined,
            priorClosingBalance: round2(prior.prevMachine + prior.prevCash),
            openingBalance: round2(prior.prevMachine + prior.prevCash),
            moneyAdded: machineBal,
            totalRecharge: cashBal,
            totalCollected: cashBal,
            cashShouldHave: cashBal,
            nonCashCollected: 0,
            totalProfit: dayProfit,
            closingBalance: finalBal,
            transactionCount: dayEntry ? 1 : 0,
          };
        }
      );

      await closeRechargeDay({
        branchId: selectedBranchId,
        date: activeDateYmd,
        closedByUser: currentUser,
        closedByRole: isAdmin ? 'Admin' : 'Salesman',
        operatorSummaries,
      });

      setShowDayCloseModal(false);
      setDayClosePassword('');
      resetToViewOnly();
      showFeedback(
        'success',
        `Closed & locked Recharge Day ${formatYmdToDmy(activeDateYmd)} (${effectiveRegisterLines.map((l) => l.label).join(', ')}).`
      );
    } catch (err) {
      setDayCloseError(err instanceof Error ? err.message : 'Failed to close day.');
    } finally {
      setDayCloseSaving(false);
    }
  };

  const handleConfirmReopenDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setReopenDayError('');
    if (!isAdmin) {
      setReopenDayError('Only Admin can reopen a closed day.');
      return;
    }
    if (!reopenDayReason.trim()) {
      setReopenDayError('Reason for reopening is required.');
      return;
    }
    if (!reopenDayPassword.trim()) {
      setReopenDayError('Enter your Admin Password or PIN.');
      return;
    }
    setReopenDaySaving(true);
    try {
      const ok = await verifySecret(reopenDayPassword.trim(), currentUser.passwordHash, currentUser.pin);
      if (!ok) {
        setReopenDayError('Incorrect Admin Password or PIN.');
        setReopenDaySaving(false);
        return;
      }
      await reopenRechargeDay({
        branchId: selectedBranchId,
        date: reopenDayModal.date,
        adminUser: currentUser,
        unlockReason: reopenDayReason.trim(),
      });
      setReopenDayModal({ open: false, date: '' });
      setReopenDayPassword('');
      setReopenDayReason('');
      showFeedback('success', `Reopened Recharge Day ${formatYmdToDmy(reopenDayModal.date)}.`);
    } catch (err) {
      setReopenDayError(err instanceof Error ? err.message : 'Failed to reopen day.');
    } finally {
      setReopenDaySaving(false);
    }
  };

  // ============================================================================
  // MONTH CLOSING -> AUTO-OPEN INVOICE -> SAVE BILL -> CASH CLOSING FLOW
  // ============================================================================
  const handleOpenCloseMonthModal = () => {
    setShowMonthMenu(false);
    if (!isAuthorizedForSelectedBranch) {
      showFeedback('error', 'You are not authorized to close a Recharge month in this branch.');
      return;
    }
    if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
      showFeedback('info', 'Save or Cancel unsaved row changes before closing the month.');
      return;
    }
    if (isMonthLocked && activeMonthClosing) {
      setActiveInvoiceMonthKey(activeMonthClosing.monthKey);
      setInvoiceNotesInput(activeMonthClosing.invoiceNotes || '');
      setActiveSubTab('invoice');
      return;
    }
    if (monthEntries.length === 0) {
      showFeedback('error', `No saved daily entries found in ${formatMonthLabel(selectedMonthKey)}. Save at least one operator line before closing the month.`);
      return;
    }
    setMonthClosePassword('');
    setMonthCloseShowPw(false);
    setMonthCloseError('');
    setShowMonthCloseModal(true);
  };

  const handleConfirmCloseMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    setMonthCloseError('');
    if (!monthClosePassword.trim()) {
      setMonthCloseError('Enter your Password or PIN to confirm Month Closing.');
      return;
    }
    setMonthCloseSaving(true);
    try {
      const ok = await verifySecret(monthClosePassword.trim(), currentUser.passwordHash, currentUser.pin);
      if (!ok) {
        setMonthCloseError('Incorrect Password or PIN for your logged-in account.');
        setMonthCloseSaving(false);
        return;
      }

      // Step 1: Close & lock month in Firestore (status = CLOSED)
      const closedRecord = await closeRechargeRegisterMonth({
        branchId: selectedBranchId,
        monthKey: selectedMonthKey,
        entries: monthEntries,
        lines: effectiveRegisterLines,
        closedByUser: currentUser,
        closedByRole: isAdmin ? 'Admin' : 'Salesman',
      });

      // Step 2: Automatically create Non-Stock Profit Items, Automatic Profit Invoice & single Daily Cash Profit entry
      let finalRecord = closedRecord;
      let autoPosted = false;
      try {
        finalRecord = await postRechargeMonthInvoiceToCashClosing({
          branchId: selectedBranchId,
          monthKey: closedRecord.monthKey,
          actor: currentUser,
        });
        autoPosted = true;
      } catch {
        // If auto-post encounters a transient issue, user can still save from the Invoice screen without losing the closed record
      }

      setShowMonthCloseModal(false);
      setMonthClosePassword('');
      resetToViewOnly();

      // Step 3: AUTOMATICALLY open the Monthly Invoice screen showing every Recharge Type Profit Item
      setActiveInvoiceMonthKey(finalRecord.monthKey);
      setInvoiceNotesInput('');
      setActiveSubTab('invoice');
      showFeedback(
        'success',
        autoPosted
          ? `Month ${formatMonthLabel(selectedMonthKey)} closed (${finalRecord.invoiceNumber}). Automatic Profit Invoice created & ${formatQar(finalRecord.totalMonthlyProfit)} added to Daily Cash.`
          : `Month ${formatMonthLabel(selectedMonthKey)} closed (${finalRecord.invoiceNumber}). Review operator profits below and click "Create & Save Bill (Post to Cash Closing)".`
      );
    } catch (err) {
      setMonthCloseError(err instanceof Error ? err.message : 'Failed to close month.');
    } finally {
      setMonthCloseSaving(false);
    }
  };

  // Step 3: Create & Save Bill on Invoice -> Posts to Cash Closing preserving original dates & preventing duplicate posting
  const handleSaveInvoiceBillToCashClosing = async () => {
    if (!viewingInvoiceClosing || postingInvoice) return;
    if (viewingInvoiceClosing.postedToDailyCash || viewingInvoiceClosing.transferStatus === 'TRANSFERRED') {
      showFeedback('info', `Bill ${viewingInvoiceClosing.invoiceNumber} is already saved and posted to Cash Closing.`);
      return;
    }
    setPostingInvoice(true);
    try {
      const posted = await postRechargeMonthInvoiceToCashClosing({
        branchId: selectedBranchId,
        monthKey: viewingInvoiceClosing.monthKey,
        invoiceNotes: invoiceNotesInput.trim() || undefined,
        actor: currentUser,
      });
      showFeedback(
        'success',
        `Saved Bill ${posted.invoiceNumber} & posted ${formatQar(posted.totalMonthlyProfit)} to Daily Cash Closing across ${posted.postedDailyEntryIds?.length || 0} original date(s) (strictly separated from shop sales).`
      );
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Failed to save Recharge bill to Cash Closing.');
    } finally {
      setPostingInvoice(false);
    }
  };

  const handleConfirmUnlockMonth = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockMonthError('');
    if (!isAdmin) {
      setUnlockMonthError('Only Admin can reopen a closed month.');
      return;
    }
    if (!unlockMonthReason.trim()) {
      setUnlockMonthReason('');
      setUnlockMonthError('Reason for reopening is required.');
      return;
    }
    if (!unlockMonthPassword.trim()) {
      setUnlockMonthError('Enter your Admin Password or PIN.');
      return;
    }
    setUnlockMonthSaving(true);
    try {
      const ok = await verifySecret(unlockMonthPassword.trim(), currentUser.passwordHash, currentUser.pin);
      if (!ok) {
        setUnlockMonthError('Incorrect Admin Password or PIN.');
        setUnlockMonthSaving(false);
        return;
      }
      await unlockRechargeMonth({
        branchId: selectedBranchId,
        monthKey: unlockMonthModal.monthKey,
        adminUser: currentUser,
        unlockReason: unlockMonthReason.trim(),
      });
      setUnlockMonthModal({ open: false, monthKey: '' });
      setUnlockMonthPassword('');
      setUnlockMonthReason('');
      showFeedback('success', `Reopened Recharge Month ${formatMonthLabel(unlockMonthModal.monthKey)}.`);
    } catch (err) {
      setUnlockMonthError(err instanceof Error ? err.message : 'Failed to reopen month.');
    } finally {
      setUnlockMonthSaving(false);
    }
  };

  const filteredAuditLogs = useMemo(() => {
    if (historyFilter === 'edits_only') {
      return auditLogs.filter((l) => l.actionType === 'TX_EDITED');
    }
    return auditLogs;
  }, [auditLogs, historyFilter]);

  const editLogsCount = useMemo(
    () => auditLogs.filter((l) => l.actionType === 'TX_EDITED').length,
    [auditLogs]
  );

  const pendingInvoiceCount = useMemo(
    () =>
      monthClosings.filter(
        (c) => c.status === 'CLOSED' && c.isLocked && !c.postedToDailyCash && c.transferStatus !== 'TRANSFERRED'
      ).length,
    [monthClosings]
  );

  // Resolve Shop Name & Branch Name for header/invoice
  const displayShopName = activeBranch?.shopName || erpStore.settings.shopNameEn || 'MY SHOP ERP';
  const displayBranchName = activeBranch?.name || selectedBranchId;

  return (
    <div className="h-full w-full flex flex-col bg-[#EDF2F7] text-[#0F172A] overflow-hidden select-none">
      {/* ==================================================================== */}
      {/* FIXED TOP HEADER (BLUE ERP BRAND BAR + ACTION TOOLBAR)               */}
      {/* ==================================================================== */}
      <header className="shrink-0 z-30 shadow-md">
        {/* Top Executive Brand Bar */}
        <div className="bg-gradient-to-r from-[#4A102D] via-[#6E1740] to-[#1E293B] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-white/15">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                disabled={registerMode !== 'VIEW_ONLY'}
                onClick={() => {
                  if (registerMode !== 'VIEW_ONLY') return;
                  resetToViewOnly();
                  onBack();
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition ${
                  registerMode !== 'VIEW_ONLY'
                    ? ERP_BACK_LOCKED_DARK_CLASS
                    : 'bg-white/15 hover:bg-white/25 border-white/25 text-white cursor-pointer'
                }`}
                title={registerMode !== 'VIEW_ONLY' ? ERP_ENTRY_LOCK_NOTICE : 'Back'}
              >
                {registerMode !== 'VIEW_ONLY' ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <ArrowLeft className="w-3.5 h-3.5" />
                )}
                Back
              </button>
            )}

            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 shadow-sm">
                <Radio className="w-4 h-4 text-rose-200" />
              </div>
              <div className="leading-tight min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm md:text-base font-black tracking-wide uppercase">
                    RECHARGE MANAGEMENT
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-bold tracking-wide">
                    {displayShopName}
                  </span>
                </div>
                <div className="text-[10.5px] text-rose-100/90 font-medium truncate mt-0.5">
                  {effectiveRegisterLines.map((l) => l.label).join(' · ')} · Separate Daily Ledger → Monthly Closing Profit
                </div>
              </div>
            </div>
          </div>

          {/* Right Controls: Branch Switcher (strict isolation) + Active Date Picker */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Branch Selector */}
            <div className="flex items-center gap-1.5 bg-white/12 border border-white/25 rounded-lg px-2.5 py-1.5">
              <Building2 className="w-3.5 h-3.5 text-sky-200 shrink-0" />
              {isAdmin && authorizedBranches.length > 1 ? (
                <select
                  value={selectedBranchId}
                  onChange={(e) => {
                    if (registerMode !== 'VIEW_ONLY' && hasUnsavedChanges) {
                      showFeedback('info', 'Save or Cancel your current changes before switching branch.');
                      return;
                    }
                    resetToViewOnly();
                    setSelectedBranchId(e.target.value);
                  }}
                  className="bg-transparent text-white text-xs font-bold focus:outline-none cursor-pointer pr-1"
                  aria-label="Select Active Branch"
                >
                  {authorizedBranches.map((b) => (
                    <option key={b.id} value={b.id} className="text-slate-900 bg-white">
                      {b.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs font-bold text-white truncate max-w-[170px]">{displayBranchName}</span>
              )}
            </div>

            {/* Active Date Selector */}
            <div className="flex items-center bg-white text-[#0F172A] rounded-lg border border-blue-200 shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => handleSelectActiveDate(shiftYmdDate(activeDateYmd, -1))}
                className="px-2 py-1.5 hover:bg-blue-50 text-[#0E3F96] border-r border-slate-200 transition"
                title="Previous Date"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const el = datePickerRef.current;
                  if (el) {
                    if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === 'function') {
                      (el as HTMLInputElement & { showPicker: () => void }).showPicker();
                    } else {
                      el.focus();
                      el.click();
                    }
                  }
                }}
                className="relative flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-blue-50/70 transition cursor-pointer"
                title="Pick Register Date"
              >
                <Calendar className="w-3.5 h-3.5 text-[#0E3F96]" />
                <span className="text-xs font-extrabold tabular-nums tracking-tight">
                  {formatYmdToDmy(activeDateYmd)}
                </span>
                <input
                  ref={datePickerRef}
                  type="date"
                  value={activeDateYmd}
                  onChange={(e) => e.target.value && handleSelectActiveDate(e.target.value)}
                  className="sr-only"
                  aria-label="Active Register Date"
                />
              </button>
              <button
                type="button"
                onClick={() => handleSelectActiveDate(shiftYmdDate(activeDateYmd, 1))}
                className="px-2 py-1.5 hover:bg-blue-50 text-[#0E3F96] border-l border-slate-200 transition"
                title="Next Date"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Action Toolbar (Fixed under Top Header) */}
        <div className="bg-white border-b border-slate-300 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
          {/* Left Action Buttons (Unified ERP Key Colors & Strict Mode-Aware ON/OFF States) */}
          {(() => {
            const isEntryActive = registerMode !== 'VIEW_ONLY';
            const canF5New = isAuthorizedForSelectedBranch && !isSelectedDateWriteLocked && !isEntryActive;
            const canF2Edit =
              !isEntryActive &&
              activeSubTab === 'register' &&
              isAuthorizedForSelectedBranch &&
              !isSelectedDateWriteLocked &&
              isSelectedLineSaved;
            const canF3Undo = isEntryActive;
            const canSaveEntry = isEntryActive && hasUnsavedChanges && !savingRow;
            return (
          <div className="flex flex-wrap items-center gap-2">
            {/* F5 Open Day / New Entry */}
            <button
              type="button"
              onClick={() => handleF5NewEntry()}
              disabled={!canF5New}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-extrabold transition ${getErpKeyBtnClass('f5New', canF5New)}`}
              title={
                canF5New
                  ? 'Open Day / F5 (New) — Unlocks Ooredoo, Vodafone & Paythem lines for entry'
                  : isEntryActive
                  ? 'Entry already active — press F3 Cancel / Undo first'
                  : 'Not available for this date/branch'
              }
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Open Day / F5 (New)
            </button>

            {/* F2 / Edit Button — Authorized Branch Employee Password/PIN Edit */}
            <button
              type="button"
              onClick={() => handleRequestEditLine(activeDateYmd, selectedOperatorKey)}
              disabled={!canF2Edit}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-extrabold transition ${getErpKeyBtnClass('f2Edit', canF2Edit)}`}
              title={
                canF2Edit
                  ? 'F2 or click Edit for the selected saved operator line — Verify your Password/PIN to edit'
                  : 'Select a saved operator line in View-Only mode to Edit (F2)'
              }
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit {resolveLineLabel(selectedOperatorKey)} (F2)
            </button>

            {/* F3 Cancel / Undo */}
            <button
              type="button"
              disabled={!canF3Undo}
              onClick={handleRequestCancel}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-extrabold transition ${getErpKeyBtnClass('f3Undo', canF3Undo)}`}
              title={canF3Undo ? 'F3 — Cancel / Undo & return to VIEW ONLY (unlocks Back)' : 'Active only during F5 New or F2 Edit'}
            >
              <X className="w-3.5 h-3.5" />
              Cancel (F3)
            </button>

            {/* Save Entry / Save Changes */}
            <button
              type="button"
              onClick={() => void handleSaveActiveRows()}
              disabled={!canSaveEntry}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-extrabold transition ${getErpKeyBtnClass('savePost', canSaveEntry)}`}
              title="Ctrl+S — Save to Firestore and auto-lock"
            >
              <Save className="w-3.5 h-3.5" />
              {savingRow
                ? 'Saving...'
                : registerMode === 'EDIT_UNLOCKED'
                ? 'Save Changes'
                : `Save Entry (${newLinesReadyToSave.length})`}
            </button>

            {/* Close Day / Reopen Day */}
            {isActiveDayLocked ? (
              isAdmin ? (
                <button
                  type="button"
                  onClick={() => {
                    setReopenDayPassword('');
                    setReopenDayReason('');
                    setReopenDayError('');
                    setReopenDayModal({ open: true, date: activeDateYmd });
                  }}
                  disabled={isMonthLocked}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Reopen Day
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" />
                  Day Closed
                </span>
              )
            ) : (
              <button
                type="button"
                onClick={handleOpenDayCloseModal}
                disabled={!isAuthorizedForSelectedBranch || isMonthLocked}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C81E3A] hover:bg-[#A61730] disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Close Day
              </button>
            )}

            {/* Month Switcher */}
            <div className="flex items-center bg-slate-100 border border-slate-300 rounded-lg overflow-hidden ml-1">
              <button
                type="button"
                onClick={() => handleShiftMonth(-1)}
                className="px-2 py-1.5 hover:bg-slate-200 text-slate-700 transition"
                title="Previous Month"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 text-xs font-extrabold text-slate-800 whitespace-nowrap">
                {formatMonthLabel(selectedMonthKey)}
              </span>
              <button
                type="button"
                onClick={() => handleShiftMonth(1)}
                className="px-2 py-1.5 hover:bg-slate-200 text-slate-700 transition"
                title="Next Month"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
            );
          })()}

          {/* Right Sub-Tabs & Month Closing Dropdown (STRICTLY NO PRINT OR PDF BUTTONS!) */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-300">
              <button
                type="button"
                onClick={() => setActiveSubTab('register')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  activeSubTab === 'register'
                    ? 'bg-[#0E3F96] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                Register
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeMonthClosing && !activeInvoiceMonthKey) {
                    setActiveInvoiceMonthKey(activeMonthClosing.monthKey);
                    setInvoiceNotesInput(activeMonthClosing.invoiceNotes || '');
                  }
                  setActiveSubTab('invoice');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  activeSubTab === 'invoice'
                    ? 'bg-[#0E3F96] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <ReceiptText className="w-3.5 h-3.5" />
                Invoice
                {pendingInvoiceCount > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-black">
                    {pendingInvoiceCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('closings')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  activeSubTab === 'closings'
                    ? 'bg-[#0E3F96] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Closings ({monthClosings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('logs')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  activeSubTab === 'logs'
                    ? 'bg-[#0E3F96] text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Edit History ({editLogsCount})
              </button>
            </div>

            {/* Admin-Only Dynamic Operator / Extra Line Manager Button */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowManageLinesModal(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
                title="Admin: Add or manage extra recharge lines (e.g. Vodafone 2, Ooredoo 2, Custom) for this branch"
              >
                <Plus className="w-3.5 h-3.5" />
                Lines ({effectiveRegisterLines.length})
              </button>
            )}

            {/* Month Closing Action Dropdown */}
            <div className="relative" ref={monthMenuRef}>
              <button
                type="button"
                onClick={() => setShowMonthMenu((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" />
                Month Closing
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {showMonthMenu && (
                <div className="absolute right-0 mt-1.5 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50">
                  {!isMonthLocked ? (
                    <button
                      type="button"
                      onClick={handleOpenCloseMonthModal}
                      className="w-full text-left px-3.5 py-2 hover:bg-purple-50 flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <Lock className="w-4 h-4 text-purple-700 shrink-0" />
                      <div>
                        <div>Close {formatMonthLabel(selectedMonthKey)}</div>
                        <div className="text-[10px] font-medium text-slate-500">
                          Verify Password/PIN & auto-open Invoice
                        </div>
                      </div>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMonthMenu(false);
                          if (activeMonthClosing) {
                            setActiveInvoiceMonthKey(activeMonthClosing.monthKey);
                            setInvoiceNotesInput(activeMonthClosing.invoiceNotes || '');
                            setActiveSubTab('invoice');
                          }
                        }}
                        className="w-full text-left px-3.5 py-2 hover:bg-blue-50 flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        <ReceiptText className="w-4 h-4 text-blue-700 shrink-0" />
                        <div>
                          <div>Open Closed Month Invoice</div>
                          <div className="text-[10px] font-medium text-slate-500">
                            {activeMonthClosing?.postedToDailyCash
                              ? 'Posted to Cash Closing'
                              : 'Pending Bill Save -> Cash Closing'}
                          </div>
                        </div>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowMonthMenu(false);
                            setUnlockMonthPassword('');
                            setUnlockMonthReason('');
                            setUnlockMonthError('');
                            setUnlockMonthModal({ open: true, monthKey: selectedMonthKey });
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-amber-50 flex items-center gap-2 text-xs font-bold text-amber-800 cursor-pointer border-t border-slate-100"
                        >
                          <RotateCcw className="w-4 h-4 text-amber-700 shrink-0" />
                          <div>
                            <div>Reopen {formatMonthLabel(selectedMonthKey)}</div>
                            <div className="text-[10px] font-medium text-amber-600">
                              Admin Password/PIN required
                            </div>
                          </div>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Inline Feedback / Sync Error Ribbon */}
        {(feedback || syncError) && (
          <div
            className={`px-4 py-1.5 text-xs font-semibold flex items-center justify-between gap-2 border-b ${
              syncError || feedback?.type === 'error'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : feedback?.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-blue-50 text-blue-800 border-blue-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {syncError || feedback?.type === 'error' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : feedback?.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Info className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{syncError || feedback?.message}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSyncError(null);
              }}
              className="p-0.5 rounded hover:bg-black/5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </header>

      {/* ==================================================================== */}
      {/* SCROLLABLE MIDDLE WORKSPACE                                          */}
      {/* ==================================================================== */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* ------------------------------------------------------------------ */}
        {/* TAB 1: SINGLE HORIZONTAL ROW PER DATE (DYNAMIC OPERATOR COLUMNS)   */}
        {/* ------------------------------------------------------------------ */}
        {activeSubTab === 'register' && (
          <div className="flex-1 min-h-0 overflow-auto bg-white">
            <table
              className="w-full border-collapse table-fixed"
              style={{ minWidth: `${160 + effectiveRegisterLines.length * 362}px` }}
            >
              <colgroup>
                {/* Sticky Date Column */}
                <col className="w-[160px]" />
                {/* Dynamic Operator Columns: Machine | Cash | Profit | Final per line */}
                {effectiveRegisterLines.map((line) => (
                  <React.Fragment key={line.operatorKey}>
                    <col className="w-[92px]" />
                    <col className="w-[92px]" />
                    <col className="w-[82px]" />
                    <col className="w-[96px]" />
                  </React.Fragment>
                ))}
              </colgroup>

              <thead className="sticky top-0 z-20 shadow-sm">
                {/* Row 1: Grouped Horizontal Operator Headers */}
                <tr className="text-white text-xs font-black tracking-wide">
                  <th
                    rowSpan={2}
                    className="py-2.5 px-3 text-left sticky left-0 z-30 bg-[#0E3F96] border-r-2 border-blue-900 border-b-2 border-b-[#94A3B8] align-middle"
                  >
                    <div className="uppercase tracking-wider text-xs font-black">DATE</div>
                    <div className="text-[10px] font-semibold text-blue-100/90 mt-0.5">
                      DD-MM-YYYY (QAR)
                    </div>
                  </th>

                  {effectiveRegisterLines.map((line, idx) => {
                    const theme = getLineVisualTheme(line.parentOperator, !line.isDefault);
                    const isLastOp = idx === effectiveRegisterLines.length - 1;
                    return (
                      <th
                        key={line.operatorKey}
                        colSpan={4}
                        className={`py-2 px-3 text-center ${theme.headerBg} ${theme.headerBorder} border-b ${
                          isLastOp ? '' : 'border-r-2 border-white/80'
                        }`}
                      >
                        <div className="inline-flex items-center justify-center gap-2 max-w-full">
                          <span
                            className={`inline-flex items-center justify-center px-1.5 min-w-[20px] h-5 rounded-full bg-white ${theme.iconText} text-[10px] font-black shadow-xs shrink-0`}
                          >
                            {line.shortCode.slice(0, 4)}
                          </span>
                          <span className="text-sm font-black tracking-wider uppercase truncate">
                            {line.label}
                          </span>
                          {!line.isDefault && !line.isActive && (
                            <span className="px-1.5 py-0.2 rounded bg-black/25 text-[9px] font-bold uppercase shrink-0">
                              Inactive
                            </span>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>

                {/* Row 2: Operator Sub-Columns (Machine | Cash | Profit | Final) */}
                <tr className="bg-[#EAF1FB] text-[#0F172A] text-[11px] font-extrabold border-b-2 border-[#94A3B8]">
                  {effectiveRegisterLines.map((line, idx) => {
                    const isLastOp = idx === effectiveRegisterLines.length - 1;
                    return (
                      <React.Fragment key={line.operatorKey}>
                        <th className="py-1.5 px-2 text-right border-r border-slate-300">
                          Machine
                        </th>
                        <th className="py-1.5 px-2 text-right border-r border-slate-300">
                          Cash
                        </th>
                        <th className="py-1.5 px-2 text-right border-r border-slate-300 bg-emerald-50/90 text-emerald-900">
                          Profit
                        </th>
                        <th
                          className={`py-1.5 px-2 text-right bg-blue-50/90 text-[#0A2F73] ${
                            isLastOp ? '' : 'border-r-2 border-[#94A3B8]'
                          }`}
                        >
                          Final
                        </th>
                      </React.Fragment>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 text-xs">
                {horizontalDateRows.map((dayRow, rowIdx) => {
                  const isToday = dayRow.date === liveTodayYmd;
                  const isDateSelected = dayRow.date === activeDateYmd;
                  const isAnyEditingOnRow = effectiveRegisterLines.some(
                    (l) => dayRow.operators[l.operatorKey]?.isEditingThisLine
                  );

                  const baseRowBg = isAnyEditingOnRow
                    ? 'bg-blue-50/70'
                    : isDateSelected
                    ? 'bg-sky-50/60'
                    : dayRow.isRowClosed
                    ? 'bg-slate-50/90'
                    : rowIdx % 2 === 1
                    ? 'bg-[#F8FAFC]'
                    : 'bg-white';

                  return (
                    <tr
                      key={dayRow.date}
                      ref={isDateSelected ? activeRowRef : null}
                      className={`transition-colors ${baseRowBg} hover:bg-blue-50/45`}
                    >
                      {/* STICKY LEFT COLUMN: DATE + SERIAL + OPERATOR SAVE INDICATORS */}
                      <td
                        onClick={() => handleSelectActiveDate(dayRow.date)}
                        onDoubleClick={() => {
                          if (isAnyEditingOnRow) return;
                          const unsaved = activeInputLines.find(
                            (l) => !dayRow.operators[l.operatorKey]?.hasSaved
                          );
                          if (unsaved && !dayRow.isRowClosed && !isMonthLocked) {
                            setConfirmDoubleClickEdit({
                              date: dayRow.date,
                              operatorKey: unsaved.operatorKey,
                              action: 'new',
                              lineLabel: unsaved.label,
                            });
                          } else {
                            setConfirmDoubleClickEdit({
                              date: dayRow.date,
                              operatorKey: selectedOperatorKey,
                              action: 'edit',
                              lineLabel: resolveLineLabel(selectedOperatorKey),
                            });
                          }
                        }}
                        className={`py-1.5 px-2.5 sticky left-0 z-10 border-r-2 border-[#94A3B8] cursor-pointer ${
                          isAnyEditingOnRow
                            ? 'bg-blue-100/90'
                            : isDateSelected
                            ? 'bg-sky-100/90'
                            : dayRow.isRowClosed
                            ? 'bg-slate-100'
                            : rowIdx % 2 === 1
                            ? 'bg-[#F8FAFC]'
                            : 'bg-white'
                        }`}
                        title={`${formatYmdToDmy(dayRow.date)} — Click to select date; double-click to confirm edit or press F2 / F5`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-black tabular-nums shrink-0 ${
                                isToday
                                  ? 'bg-[#0E3F96] text-white'
                                  : isDateSelected
                                  ? 'bg-sky-600 text-white'
                                  : 'bg-slate-200/90 text-slate-700'
                              }`}
                            >
                              {String(dayRow.serialNo).padStart(2, '0')}
                            </span>
                            <span className="font-extrabold text-[#0F172A] tabular-nums whitespace-nowrap text-[11px]">
                              {formatYmdToDmy(dayRow.date)}
                            </span>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {isToday && (
                              <span className="px-1 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[8px] font-black uppercase">
                                T
                              </span>
                            )}
                            {dayRow.isRowClosed && (
                              <span
                                className="inline-flex items-center text-rose-700"
                                title="Day Closed"
                              >
                                <Lock className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Compact dynamic operator saved/edited status indicators */}
                        <div className="flex items-center flex-wrap gap-1 mt-1">
                          {effectiveRegisterLines.map((line) => {
                            const opKey = line.operatorKey;
                            const cell = dayRow.operators[opKey];
                            const isOpFocused = isDateSelected && selectedOperatorKey === opKey;
                            return (
                              <button
                                key={opKey}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectActiveDate(dayRow.date, opKey);
                                }}
                                className={`px-1 py-0.2 rounded text-[9px] font-black transition border cursor-pointer ${
                                  cell?.isEditingThisLine
                                    ? 'bg-blue-600 text-white border-blue-700'
                                    : cell?.saved?.isEdited
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : cell?.hasSaved
                                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                    : 'bg-slate-100 text-slate-400 border-slate-200'
                                } ${isOpFocused ? 'ring-1 ring-[#0E3F96]' : ''}`}
                                title={`${line.label}: ${
                                  cell?.isEditingThisLine
                                    ? 'Editing'
                                    : cell?.saved?.isEdited
                                    ? `Edited (${cell.saved.editCount || 1}x)`
                                    : cell?.hasSaved
                                    ? 'Saved & Locked'
                                    : 'Not entered yet'
                                }`}
                              >
                                {line.shortCode}
                              </button>
                            );
                          })}
                        </div>
                      </td>

                      {/* HORIZONTAL OPERATOR SECTIONS SIDE-BY-SIDE (DEFAULT + ADMIN DYNAMIC LINES) */}
                      {effectiveRegisterLines.map((line, opIdx) => {
                        const opKey = line.operatorKey;
                        const cell = dayRow.operators[opKey];
                        if (!cell) return null;
                        const isLastOp = opIdx === effectiveRegisterLines.length - 1;
                        const isSelectedBlock = isDateSelected && selectedOperatorKey === opKey;
                        const groupDividerClass = isLastOp ? '' : 'border-r-2 border-[#94A3B8]';

                        const blockHighlightBg = cell.isEditingThisLine
                          ? 'bg-blue-50/95'
                          : isSelectedBlock
                          ? 'bg-sky-100/55'
                          : '';

                        const onCellClick = () => handleSelectActiveDate(dayRow.date, opKey);
                        const onCellDoubleClick = () => {
                          if (cell.isEditingThisLine) return;
                          if (cell.hasSaved) {
                            setConfirmDoubleClickEdit({
                              date: dayRow.date,
                              operatorKey: opKey,
                              action: 'edit',
                              lineLabel: line.label,
                            });
                          } else if (!cell.isRowClosed && !isMonthLocked && (line.isDefault || line.isActive)) {
                            setConfirmDoubleClickEdit({
                              date: dayRow.date,
                              operatorKey: opKey,
                              action: 'new',
                              lineLabel: line.label,
                            });
                          }
                        };

                        const cellTooltip = cell.hasSaved
                          ? `${formatYmdToDmy(dayRow.date)} · ${line.label} — Saved & Locked (Double-click to confirm edit, or click Edit / F2)`
                          : line.isDefault || line.isActive
                          ? `${formatYmdToDmy(dayRow.date)} · ${line.label} — Empty (Press F5 or double-click to confirm entry)`
                          : `${formatYmdToDmy(dayRow.date)} · ${line.label} — Deactivated historical line`;

                        return (
                          <React.Fragment key={opKey}>
                            {/* 1) MACHINE BALANCE */}
                            <td
                              onClick={onCellClick}
                              onDoubleClick={onCellDoubleClick}
                              title={cellTooltip}
                              className={`py-1.5 px-1.5 border-r border-slate-200 text-right tabular-nums cursor-pointer align-middle ${blockHighlightBg}`}
                            >
                              {cell.isEditingThisLine && cell.draft ? (
                                <div className="flex flex-col items-end">
                                  <input
                                    ref={(el) => {
                                      inputRefs.current[`${opKey}_machine`] = el;
                                    }}
                                    type="number"
                                    step="0.01"
                                    value={cell.draft.machineBalance}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      cell.isNewEntryLine
                                        ? handleNewDraftFieldChange(opKey, 'machineBalance', e.target.value)
                                        : handleEditDraftFieldChange('machineBalance', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        focusOperatorInput(opKey, 'cash');
                                      }
                                    }}
                                    placeholder={
                                      cell.hasPrior ? formatAmountPlain(cell.prevMachineBalance) : '0.00'
                                    }
                                    className="w-full text-right font-extrabold text-[11px] text-slate-900 bg-white border-2 border-[#0B5ED7] rounded px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-blue-300 tabular-nums"
                                  />
                                  {cell.hasPrior && (
                                    <span className="text-[9px] text-slate-500 font-medium mt-0.5 leading-none">
                                      P:{formatAmountPlain(cell.prevMachineBalance)}
                                    </span>
                                  )}
                                </div>
                              ) : cell.hasSaved ? (
                                <span className="font-bold text-slate-900 text-[11px]">
                                  {formatAmountPlain(cell.machineBalance)}
                                </span>
                              ) : cell.hasPrior && isDateSelected ? (
                                <span
                                  className="text-slate-400 italic text-[10px]"
                                  title={`Carried-forward reference from ${formatYmdToDmy(cell.prevDate!)}`}
                                >
                                  {formatAmountPlain(cell.prevMachineBalance)}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>

                            {/* 2) CASH BALANCE */}
                            <td
                              onClick={onCellClick}
                              onDoubleClick={onCellDoubleClick}
                              title={cellTooltip}
                              className={`py-1.5 px-1.5 border-r border-slate-200 text-right tabular-nums cursor-pointer align-middle ${blockHighlightBg}`}
                            >
                              {cell.isEditingThisLine && cell.draft ? (
                                <div className="flex flex-col items-end">
                                  <input
                                    ref={(el) => {
                                      inputRefs.current[`${opKey}_cash`] = el;
                                    }}
                                    type="number"
                                    step="0.01"
                                    value={cell.draft.cashBalance}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      cell.isNewEntryLine
                                        ? handleNewDraftFieldChange(opKey, 'cashBalance', e.target.value)
                                        : handleEditDraftFieldChange('cashBalance', e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        focusOperatorInput(opKey, 'profit');
                                      }
                                    }}
                                    placeholder={
                                      cell.hasPrior ? formatAmountPlain(cell.prevCashBalance) : '0.00'
                                    }
                                    className="w-full text-right font-extrabold text-[11px] text-slate-900 bg-white border-2 border-[#0B5ED7] rounded px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-blue-300 tabular-nums"
                                  />
                                  {cell.hasPrior && (
                                    <span className="text-[9px] text-slate-500 font-medium mt-0.5 leading-none">
                                      P:{formatAmountPlain(cell.prevCashBalance)}
                                    </span>
                                  )}
                                </div>
                              ) : cell.hasSaved ? (
                                <span className="font-bold text-slate-900 text-[11px]">
                                  {formatAmountPlain(cell.cashBalance)}
                                </span>
                              ) : cell.hasPrior && isDateSelected ? (
                                <span
                                  className="text-slate-400 italic text-[10px]"
                                  title={`Carried-forward reference from ${formatYmdToDmy(cell.prevDate!)}`}
                                >
                                  {formatAmountPlain(cell.prevCashBalance)}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>

                            {/* 3) PROFIT */}
                            <td
                              onClick={onCellClick}
                              onDoubleClick={onCellDoubleClick}
                              title={cellTooltip}
                              className={`py-1.5 px-1.5 border-r border-slate-200 text-right tabular-nums cursor-pointer align-middle ${
                                cell.isEditingThisLine
                                  ? 'bg-emerald-50/90'
                                  : isSelectedBlock
                                  ? 'bg-emerald-50/75'
                                  : 'bg-emerald-50/30'
                              }`}
                            >
                              {cell.isEditingThisLine && cell.draft ? (
                                <input
                                  ref={(el) => {
                                    inputRefs.current[`${opKey}_profit`] = el;
                                  }}
                                  type="number"
                                  step="0.01"
                                  value={cell.draft.profit}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    cell.isNewEntryLine
                                      ? handleNewDraftFieldChange(opKey, 'profit', e.target.value)
                                      : handleEditDraftFieldChange('profit', e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleEnterFromProfit(opKey);
                                    }
                                  }}
                                  placeholder="0.00"
                                  className="w-full text-right font-extrabold text-[11px] text-emerald-800 bg-white border-2 border-emerald-600 rounded px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-emerald-300 tabular-nums"
                                />
                              ) : cell.hasSaved ? (
                                <span
                                  className={`font-extrabold text-[11px] ${
                                    cell.profit < 0 ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {formatAmountPlain(cell.profit)}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>

                            {/* 4) FINAL BALANCE = MACHINE BALANCE + CASH BALANCE (NEVER ADDS PROFIT AGAIN) */}
                            <td
                              onClick={onCellClick}
                              onDoubleClick={onCellDoubleClick}
                              title={cellTooltip}
                              className={`py-1.5 px-2 text-right tabular-nums cursor-pointer align-middle ${groupDividerClass} ${
                                cell.isEditingThisLine
                                  ? 'bg-blue-100/70'
                                  : isSelectedBlock
                                  ? 'bg-sky-100/80'
                                  : 'bg-slate-50/70'
                              }`}
                            >
                              {cell.isEditingThisLine ? (
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className="font-black text-[#0A2F73] text-[11px]">
                                    {formatAmountPlain(cell.finalBalance)}
                                  </span>
                                  {cell.isNewEntryLine ? (
                                    <label
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 px-1 py-0.2 rounded bg-blue-100 text-blue-900 border border-blue-300 text-[9px] font-bold cursor-pointer"
                                      title={`Include ${line.label} when saving`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={cell.includeInSave}
                                        onChange={() => handleToggleIncludeNewOp(opKey)}
                                        className="w-2.5 h-2.5 accent-[#0E3F96]"
                                      />
                                      Save
                                    </label>
                                  ) : (
                                    <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[8px] font-black uppercase">
                                      Edit
                                    </span>
                                  )}
                                </div>
                              ) : cell.hasSaved ? (
                                <div className="flex items-center justify-end gap-1">
                                  <span className="font-black text-[#0A2F73] text-[11px]">
                                    {formatAmountPlain(cell.finalBalance)}
                                  </span>
                                  {cell.saved?.isEdited ? (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                                      title={`Edited ${cell.saved.editCount || 1} time(s) by ${cell.saved.updatedByName}`}
                                    />
                                  ) : (
                                    <span
                                      className="inline-flex text-slate-400 shrink-0"
                                      title="Saved & Locked (Select & click Edit or press F2 to verify Password/PIN)"
                                    >
                                      <Lock className="w-2.5 h-2.5" />
                                    </span>
                                  )}
                                </div>
                              ) : cell.hasPrior && isDateSelected ? (
                                <span className="text-slate-400 italic text-[10px]">
                                  {formatAmountPlain(cell.finalBalance)}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                          </React.Fragment>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              {/* STRICT REQUIREMENT: NO "TOTAL BALANCE" FOOTER ROW AT THE END! */}
            </table>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* TAB 2: AUTO-OPENED MONTHLY INVOICE -> SAVE BILL -> CASH CLOSING    */}
        {/* (STRICTLY NO PRINT OR PDF BUTTONS!)                                */}
        {/* ------------------------------------------------------------------ */}
        {activeSubTab === 'invoice' && (
          <div className="flex-1 min-h-0 overflow-auto p-4 md:p-6 bg-[#EDF2F7]">
            {!viewingInvoiceClosing ? (
              <div className="max-w-2xl mx-auto bg-white rounded-xl border border-slate-200 shadow-sm p-8 text-center">
                <ReceiptText className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-lg font-black text-slate-800">
                  No Closed Month Invoice Selected
                </h2>
                <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
                  When you click <strong>Month Closing</strong> and verify your Password/PIN, the closed month&apos;s
                  Recharge Invoice (Ooredoo, Vodafone &amp; Paythem) opens here automatically so you can save the bill to
                  Daily Cash Closing.
                </p>
                <div className="mt-5 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('register')}
                    className="px-4 py-2 rounded-lg bg-[#0E3F96] hover:bg-[#0A2F73] text-white text-xs font-bold cursor-pointer"
                  >
                    Return to Register
                  </button>
                  {!isMonthLocked && monthEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={handleOpenCloseMonthModal}
                      className="px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-bold cursor-pointer"
                    >
                      Close {formatMonthLabel(selectedMonthKey)} Now
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="max-w-4xl mx-auto bg-white rounded-xl border border-slate-300 shadow-sm overflow-hidden">
                {/* Invoice Header Banner */}
                <div className="bg-gradient-to-r from-[#0A2F73] to-[#0E3F96] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase tracking-widest text-sky-200">
                      Monthly Recharge Closing Invoice · QAR
                    </div>
                    <h2 className="text-xl font-black tracking-tight mt-0.5">{displayShopName}</h2>
                    <div className="text-xs text-blue-100 font-medium mt-0.5">
                      Branch: <strong>{viewingInvoiceClosing.branchName}</strong> · Month:{' '}
                      <strong>{formatMonthLabel(viewingInvoiceClosing.monthKey)}</strong>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase text-sky-200">Invoice Number</div>
                    <div className="text-base font-black tracking-wide tabular-nums">
                      {viewingInvoiceClosing.invoiceNumber}
                    </div>
                    <div className="mt-1">
                      {viewingInvoiceClosing.postedToDailyCash ||
                      viewingInvoiceClosing.transferStatus === 'TRANSFERRED' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[11px] font-black">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          SAVED &amp; POSTED TO CASH CLOSING
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[11px] font-black">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          READY TO SAVE BILL TO CASH CLOSING
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Invoice Metadata Strip */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-6 py-3 bg-slate-50 border-b border-slate-200 text-xs">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Closed By</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {viewingInvoiceClosing.closedByUserName} ({viewingInvoiceClosing.closedByRole})
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Closed At</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {formatQatarDateTime(viewingInvoiceClosing.closedAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Original Dates</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {viewingInvoiceClosing.dailyBreakdown?.length || 0} Day(s) ·{' '}
                      {viewingInvoiceClosing.totalTransactions} Line(s)
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Monthly Recharge Profit</div>
                    <div className="font-black text-emerald-700 text-sm mt-0.5 tabular-nums">
                      {formatQar(viewingInvoiceClosing.totalMonthlyProfit)}
                    </div>
                  </div>
                </div>

                <div className="p-6 space-y-6">
                  {/* Table 1: Dynamic Operator Line Breakdown */}
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
                      1. Operator Summary ({(viewingInvoiceClosing.operatorSummaries || []).map((o) => o.operatorName).join(' · ')})
                    </h3>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700 text-[11px] font-black uppercase">
                            <th className="py-2 px-3 text-left border-b border-slate-200">Operator</th>
                            <th className="py-2 px-3 text-center border-b border-slate-200">Saved Days</th>
                            <th className="py-2 px-3 text-right border-b border-slate-200">Ending Machine (QAR)</th>
                            <th className="py-2 px-3 text-right border-b border-slate-200">Ending Cash (QAR)</th>
                            <th className="py-2 px-3 text-right border-b border-slate-200 bg-emerald-50 text-emerald-900">
                              Monthly Profit (QAR)
                            </th>
                            <th className="py-2 px-3 text-right border-b border-slate-200">
                              Ending Final (M+C)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {(viewingInvoiceClosing.operatorSummaries || []).map((op) => {
                            const theme = getLineVisualByKey(op.operatorId, effectiveRegisterLines);
                            return (
                              <tr key={op.operatorId} className="hover:bg-slate-50">
                                <td className="py-2 px-3 font-extrabold text-slate-900">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-black ${theme.badgeBg}`}
                                  >
                                    {op.operatorName} Profit
                                  </span>
                                  <div className="text-[10px] font-semibold text-slate-500 mt-0.5">
                                    Non-Stock Item (Zero Stock Deduction)
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-center font-bold text-slate-700 tabular-nums">
                                  {op.transactionCount}
                                </td>
                                <td className="py-2 px-3 text-right font-semibold text-slate-800 tabular-nums">
                                  {formatAmountPlain(op.moneyAdded)}
                                </td>
                                <td className="py-2 px-3 text-right font-semibold text-slate-800 tabular-nums">
                                  {formatAmountPlain(op.totalRecharge)}
                                </td>
                                <td className="py-2 px-3 text-right font-black text-emerald-700 bg-emerald-50/40 tabular-nums">
                                  {isTotalSaleProfitVisible ? formatAmountPlain(op.totalProfit) : 'Hidden (OFF)'}
                                </td>
                                <td className="py-2 px-3 text-right font-black text-[#0A2F73] tabular-nums">
                                  {formatAmountPlain(op.closingBalance)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-emerald-50 font-black text-xs border-t-2 border-emerald-200">
                            <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-emerald-900">
                              Total Monthly Recharge Profit (Posted to Cash Closing)
                            </td>
                            <td className="py-2.5 px-3 text-right text-emerald-800 text-sm tabular-nums">
                              {isTotalSaleProfitVisible ? formatQar(viewingInvoiceClosing.totalMonthlyProfit) : 'Hidden (OFF)'}
                            </td>
                            <td className="py-2.5 px-3 text-right text-[10px] font-semibold text-slate-500">
                              Separate from shop sales
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>

                  {/* Table 2: Original-Date Daily Breakdown (Dynamic Columns for All Lines) */}
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-2">
                      2. Original-Date Daily Profit Breakdown (Preserved in Cash Closing)
                    </h3>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-72 overflow-y-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="sticky top-0 bg-slate-100 text-slate-700 text-[11px] font-black uppercase">
                          <tr>
                            <th className="py-2 px-3 text-left border-b border-slate-200 whitespace-nowrap">Original Date</th>
                            {(viewingInvoiceClosing.operatorSummaries || []).map((op) => (
                              <th key={op.operatorId} className="py-2 px-3 text-right border-b border-slate-200 whitespace-nowrap">
                                {op.operatorName}
                              </th>
                            ))}
                            <th className="py-2 px-3 text-right border-b border-slate-200 bg-emerald-50 text-emerald-900 whitespace-nowrap">
                              Daily Recharge Profit (QAR)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {(viewingInvoiceClosing.dailyBreakdown || []).map((day) => (
                            <tr key={day.date} className="hover:bg-slate-50">
                              <td className="py-2 px-3 font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatYmdToDmy(day.date)}
                              </td>
                              {(viewingInvoiceClosing.operatorSummaries || []).map((op) => {
                                const val =
                                  day.operatorProfits && op.operatorId in day.operatorProfits
                                    ? day.operatorProfits[op.operatorId]
                                    : op.operatorId === 'ooredoo'
                                    ? day.ooredooProfit ?? 0
                                    : op.operatorId === 'vodafone'
                                    ? day.vodafoneProfit ?? 0
                                    : op.operatorId === 'paythem'
                                    ? day.paythemProfit ?? 0
                                    : 0;
                                return (
                                  <td
                                    key={op.operatorId}
                                    className="py-2 px-3 text-right font-semibold text-slate-700 tabular-nums whitespace-nowrap"
                                  >
                                    {formatAmountPlain(val)}
                                  </td>
                                );
                              })}
                              <td className="py-2 px-3 text-right font-black text-emerald-700 bg-emerald-50/30 tabular-nums whitespace-nowrap">
                                {formatQar(day.totalRechargeProfit)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Save Bill -> Cash Closing Section */}
                  {viewingInvoiceClosing.postedToDailyCash ||
                  viewingInvoiceClosing.transferStatus === 'TRANSFERRED' ? (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="text-xs text-emerald-900">
                          <div className="font-black">
                            Bill Saved &amp; Posted to Cash Closing (Duplicate Posting Locked)
                          </div>
                          <div className="text-emerald-800 mt-0.5">
                            Saved by <strong>{viewingInvoiceClosing.invoiceSavedByUserName || viewingInvoiceClosing.closedByUserName}</strong>
                            {viewingInvoiceClosing.invoiceSavedAt
                              ? ` on ${formatQatarDateTime(viewingInvoiceClosing.invoiceSavedAt)}`
                              : ''}
                            . Recharge profit is recorded under separate category{' '}
                            <code className="px-1 py-0.5 bg-white rounded border border-emerald-200 text-[11px]">
                              RECHARGE PROFIT
                            </code>{' '}
                            on each original date without mixing into normal shop sales.
                          </div>
                          {viewingInvoiceClosing.invoiceNotes && (
                            <div className="mt-1 text-[11px] italic text-emerald-800">
                              Remarks: {viewingInvoiceClosing.invoiceNotes}
                            </div>
                          )}
                        </div>
                      </div>
                      {onNavigateModule && (
                        <button
                          type="button"
                          onClick={() => onNavigateModule('daily_cash')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold shadow-sm cursor-pointer"
                        >
                          Open Daily Cash Closing
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-4 space-y-3">
                      <div className="flex items-start gap-2 text-xs text-amber-950">
                        <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <strong>Final Step — Save Bill to Cash Closing:</strong> Clicking{' '}
                          <strong>Create &amp; Save Bill</strong> posts each original date&apos;s combined Ooredoo,
                          Vodafone &amp; Paythem recharge profit into Daily Cash Closing (strictly separated from normal
                          shop sales) and permanently blocks duplicate posting.
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="text"
                          value={invoiceNotesInput}
                          onChange={(e) => setInvoiceNotesInput(e.target.value)}
                          placeholder="Optional bill notes / remarks for Cash Closing..."
                          className="flex-1 min-w-[240px] px-3 py-2 rounded-lg bg-white border border-amber-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveInvoiceBillToCashClosing()}
                          disabled={postingInvoice || !isAuthorizedForSelectedBranch}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:bg-slate-400 text-white text-xs font-black shadow-sm transition cursor-pointer"
                        >
                          <Save className="w-4 h-4" />
                          {postingInvoice
                            ? 'Saving Bill...'
                            : 'Create & Save Bill (Post to Cash Closing)'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* TAB 3: CLOSED MONTHS & INVOICE LEDGER                              */}
        {/* ------------------------------------------------------------------ */}
        {activeSubTab === 'closings' && (
          <div className="flex-1 min-h-0 overflow-auto p-4 md:p-6 bg-[#EDF2F7]">
            <div className="max-w-5xl mx-auto bg-white rounded-xl border border-slate-300 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-black text-slate-900">
                    Closed Months Ledger — {displayBranchName}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Branch-isolated monthly closing records &amp; Cash Closing transfer status
                  </p>
                </div>
                {!isMonthLocked && monthEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenCloseMonthModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Close {formatMonthLabel(selectedMonthKey)}
                  </button>
                )}
              </div>

              {monthClosings.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No closed months recorded yet for <strong>{displayBranchName}</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 text-[11px] font-black uppercase">
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Month</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Invoice #</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Status</th>
                        <th className="py-2.5 px-3 text-right border-b border-slate-200">Monthly Profit</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Closed By</th>
                        <th className="py-2.5 px-3 text-right border-b border-slate-200">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {monthClosings.map((mc) => {
                        const isPosted = mc.postedToDailyCash || mc.transferStatus === 'TRANSFERRED';
                        return (
                          <tr key={mc.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-extrabold text-slate-900">
                              {formatMonthLabel(mc.monthKey)}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-[#0E3F96] tabular-nums">
                              {mc.invoiceNumber}
                            </td>
                            <td className="py-2.5 px-3">
                              {!mc.isLocked ? (
                                <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                                  REOPENED
                                </span>
                              ) : isPosted ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                  POSTED TO CASH CLOSING
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-black">
                                  PENDING BILL SAVE
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-emerald-700 tabular-nums">
                              {isTotalSaleProfitVisible ? formatQar(mc.totalMonthlyProfit) : 'Hidden (OFF)'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">
                              <div className="font-bold">{mc.closedByUserName}</div>
                              <div className="text-[10px] text-slate-400">
                                {formatQatarDateTime(mc.closedAt)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveInvoiceMonthKey(mc.monthKey);
                                    setInvoiceNotesInput(mc.invoiceNotes || '');
                                    setActiveSubTab('invoice');
                                  }}
                                  className="px-2.5 py-1 rounded-md bg-[#0E3F96] hover:bg-[#0A2F73] text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {isPosted ? 'View Invoice' : 'Open & Save Bill'}
                                </button>
                                {isAdmin && mc.isLocked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUnlockMonthPassword('');
                                      setUnlockMonthReason('');
                                      setUnlockMonthError('');
                                      setUnlockMonthModal({ open: true, monthKey: mc.monthKey });
                                    }}
                                    className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-[11px] font-bold cursor-pointer"
                                  >
                                    Reopen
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
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {/* TAB 4: PERMANENT EDIT HISTORY (DATE, OPERATOR, BEFORE/AFTER, USER) */}
        {/* ------------------------------------------------------------------ */}
        {activeSubTab === 'logs' && (
          <div className="flex-1 min-h-0 overflow-auto p-4 md:p-6 bg-[#EDF2F7]">
            <div className="max-w-6xl mx-auto bg-white rounded-xl border border-slate-300 shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900">
                    Permanent Edit History — {displayBranchName}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Immutable Firestore audit trail preserving date, operator (Ooredoo / Vodafone / Paythem), previous
                    values, new values, employee username, employee name, and edit date/time.
                  </p>
                </div>
                <div className="inline-flex bg-slate-200/80 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('edits_only')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      historyFilter === 'edits_only'
                        ? 'bg-[#0E3F96] text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    Edits Only ({editLogsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('all_events')}
                    className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                      historyFilter === 'all_events'
                        ? 'bg-[#0E3F96] text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    All Events ({auditLogs.length})
                  </button>
                </div>
              </div>

              {filteredAuditLogs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No {historyFilter === 'edits_only' ? 'edit history records' : 'audit logs'} recorded yet for{' '}
                  <strong>{displayBranchName}</strong>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 text-[11px] font-black uppercase">
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Edit Date &amp; Time</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Employee (Name &amp; @User)</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Record Date &amp; Operator</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Previous Values</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">New Values</th>
                        <th className="py-2.5 px-3 text-left border-b border-slate-200">Reason / Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredAuditLogs.map((log) => {
                        const beforeObj = (log.before || {}) as Record<string, any>;
                        const afterObj = (log.after || {}) as Record<string, any>;
                        const recDate = String(afterObj.date || beforeObj.date || '');
                        const opKey = (afterObj.operatorKey || beforeObj.operatorKey) as
                          | RechargeRegisterOperatorKey
                          | undefined;
                        const opName =
                          String(afterObj.operatorName || beforeObj.operatorName || '') ||
                          (opKey ? resolveLineLabel(opKey) : '');
                        const opTheme = opKey ? getLineVisualByKey(opKey, effectiveRegisterLines) : null;
                        const hasNumericBefore =
                          beforeObj.machineBalance !== undefined || beforeObj.cashBalance !== undefined;
                        const hasNumericAfter =
                          afterObj.machineBalance !== undefined || afterObj.cashBalance !== undefined;

                        return (
                          <tr key={log.id} className="hover:bg-slate-50 align-top">
                            <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-slate-700 tabular-nums">
                              {formatQatarDateTime(log.timestamp)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="font-extrabold text-slate-900">{log.performedByName}</div>
                              <div className="text-[11px] text-slate-500">
                                @{log.performedByUsername || log.performedById} · {log.performedByRole}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {recDate ? (
                                  <span className="font-extrabold text-slate-900 tabular-nums">
                                    {formatYmdToDmy(recDate)}
                                  </span>
                                ) : (
                                  <span className="font-bold text-slate-600">{log.actionType}</span>
                                )}
                                {opName && (
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-black ${
                                      opTheme ? opTheme.badgeBg : 'bg-slate-700 text-white'
                                    }`}
                                  >
                                    {opName}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-bold uppercase text-slate-400 mt-0.5">
                                {log.actionType}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              {hasNumericBefore ? (
                                <div className="space-y-0.5 text-[11px] text-rose-800 bg-rose-50/80 border border-rose-200 rounded px-2 py-1 tabular-nums">
                                  <div>Machine: {formatAmountPlain(beforeObj.machineBalance)}</div>
                                  <div>Cash: {formatAmountPlain(beforeObj.cashBalance)}</div>
                                  <div>Profit: {formatAmountPlain(beforeObj.profit)}</div>
                                  <div className="font-bold">Final: {formatAmountPlain(beforeObj.finalBalance)}</div>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {hasNumericAfter ? (
                                <div className="space-y-0.5 text-[11px] text-emerald-900 bg-emerald-50/80 border border-emerald-200 rounded px-2 py-1 tabular-nums">
                                  <div>Machine: {formatAmountPlain(afterObj.machineBalance)}</div>
                                  <div>Cash: {formatAmountPlain(afterObj.cashBalance)}</div>
                                  <div>Profit: {formatAmountPlain(afterObj.profit)}</div>
                                  <div className="font-bold">Final: {formatAmountPlain(afterObj.finalBalance)}</div>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 max-w-xs">
                              {log.reason && (
                                <div className="font-bold text-slate-900 mb-0.5">{log.reason}</div>
                              )}
                              <div className="text-[11px] text-slate-600">{log.summary}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ==================================================================== */}
      {/* FIXED BOTTOM SUMMARY BAR (PER-OPERATOR SNAPSHOTS + MONTHLY PROFIT)   */}
      {/* STRICTLY NO SUMMED "TOTAL BALANCE" & NO PRINT / PDF BUTTONS!         */}
      {/* ==================================================================== */}
      <footer className="shrink-0 z-30 bg-[#F8FAFC] border-t-2 border-[#CBD5E1] shadow-[0_-4px_12px_rgba(15,23,42,0.06)]">
        {/* Row 1: Dynamic Operator Snapshot Cards for Selected Date + Monthly Profit Card */}
        <div
          className={`px-4 py-2 gap-2 ${
            activeDateOperatorSnapshots.length <= 3
              ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
              : 'flex items-stretch overflow-x-auto'
          }`}
        >
          {activeDateOperatorSnapshots.map((snap) => {
            const theme = getLineVisualTheme(snap.line.parentOperator, !snap.line.isDefault);
            const isSelectedOp = selectedOperatorKey === snap.operatorKey;
            return (
              <div
                key={snap.operatorKey}
                onClick={() => setSelectedOperatorKey(snap.operatorKey)}
                className={`rounded-lg bg-white border px-2.5 py-1.5 cursor-pointer transition border-l-4 ${
                  activeDateOperatorSnapshots.length > 3 ? 'min-w-[220px] shrink-0' : ''
                } ${theme.borderAccent} ${
                  isSelectedOp ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-black truncate max-w-[120px] ${theme.badgeBg}`}>
                      {snap.label}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 tabular-nums shrink-0">
                      {formatYmdToDmy(activeDateYmd)}
                    </span>
                  </div>
                  <span
                    className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${
                      snap.status === 'EDITING'
                        ? 'bg-blue-100 text-blue-800'
                        : snap.status === 'SAVED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : snap.status === 'CARRY_FWD'
                        ? 'bg-slate-100 text-slate-600'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {snap.status === 'CARRY_FWD' ? 'Ref' : snap.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Machine</span>
                    <span className="font-bold text-slate-900">{formatAmountPlain(snap.machineBalance)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Cash</span>
                    <span className="font-bold text-slate-900">{formatAmountPlain(snap.cashBalance)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Profit</span>
                    <span className="font-extrabold text-emerald-700">{formatAmountPlain(snap.profit)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-semibold">Final</span>
                    <span className="font-black text-[#0A2F73]">{formatAmountPlain(snap.finalBalance)}</span>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Monthly Profit Summary Card (Hidden when Total Monthly Profit is OFF) */}
          {isTotalSaleProfitVisible && (
            <div
              className={`rounded-lg bg-emerald-50 border border-emerald-300 px-3 py-1.5 flex flex-col justify-between ${
                activeDateOperatorSnapshots.length > 3 ? 'min-w-[260px] shrink-0' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-900">
                  Monthly Profit ({formatMonthLabel(selectedMonthKey)})
                </span>
                <span className="text-[10px] font-bold text-emerald-700">
                  {savedDatesCount} Day(s)
                </span>
              </div>
              <div className="text-lg font-black text-emerald-800 tabular-nums leading-tight my-0.5">
                {formatQar(monthlyProfitBreakdown.total)}
              </div>
              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] font-bold text-emerald-900/90 tabular-nums">
                {effectiveRegisterLines.map((line) => (
                  <span key={line.operatorKey}>
                    {line.shortCode}: {formatAmountPlain(monthlyProfitBreakdown.byKey[line.operatorKey] || 0)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Row 2: Fixed Bottom Status & Conditional Save / Edit Reason Bar */}
        <div className="px-4 py-1.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {registerMode === 'VIEW_ONLY' ? (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-black">
                  <Lock className="w-3 h-3" />
                  VIEW ONLY · LOCKED
                </span>
                <span className="text-[11px] text-slate-600 truncate">
                  Press <strong>F5</strong> for new entry ({unsavedOpsOnActiveDate.length} unsaved line
                  {unsavedOpsOnActiveDate.length === 1 ? '' : 's'} on {formatYmdToDmy(activeDateYmd)}), click <strong>Edit (F2)</strong>, or double-click any cell (with confirmation) to edit via Password/PIN. Kept separate from Invoice &amp; Daily Cash until closing.
                </span>
              </>
            ) : registerMode === 'NEW_ENTRY' ? (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-100 border border-blue-300 text-blue-900 text-[11px] font-black">
                  <Unlock className="w-3 h-3" />
                  NEW ENTRY · {formatYmdToDmy(activeDateYmd)}
                </span>
                <span className="text-[11px] text-slate-600 truncate">
                  Press <strong>Enter</strong> across Machine → Cash → Profit → Next Operator, then{' '}
                  <strong>Ctrl+S</strong> or <strong>Save Entry</strong>.
                </span>
              </>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-black">
                  <Edit3 className="w-3 h-3" />
                  EDITING {editingTarget ? `${formatYmdToDmy(editingTarget.date)} · ${resolveLineLabel(editingTarget.operatorKey)}` : ''}
                </span>
                <input
                  type="text"
                  value={editReasonInput}
                  onChange={(e) => setEditReasonInput(e.target.value)}
                  placeholder="Optional edit reason (saved permanently in Edit History)..."
                  className="w-64 sm:w-80 px-2.5 py-1 rounded border border-amber-300 bg-amber-50/50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {registerMode !== 'VIEW_ONLY' ? (
              <>
                <button
                  type="button"
                  onClick={handleRequestCancel}
                  className="px-3 py-1 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveActiveRows()}
                  disabled={!hasUnsavedChanges || savingRow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-md bg-[#0B5ED7] hover:bg-[#094DB2] disabled:bg-blue-300 text-white text-xs font-extrabold shadow-sm cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingRow
                    ? 'Saving...'
                    : registerMode === 'EDIT_UNLOCKED'
                    ? 'Save Changes'
                    : `Save Entry (${newLinesReadyToSave.length})`}
                </button>
              </>
            ) : (
              <span className="text-[11px] font-semibold text-slate-500">
                User: <strong className="text-slate-800">{currentUser.name}</strong> (@{currentUsername}) ·{' '}
                <strong className="text-slate-800">{displayBranchName}</strong>
              </span>
            )}
          </div>
        </div>
      </footer>

      {/* ==================================================================== */}
      {/* MODAL 1: AUTHORIZED BRANCH EMPLOYEE PASSWORD/PIN VERIFICATION (EDIT) */}
      {/* ==================================================================== */}
      {editAuthModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-[#0E3F96] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-sky-200" />
                <div>
                  <h3 className="text-sm font-black">Authorized Edit Verification</h3>
                  <p className="text-[11px] text-blue-100">
                    {formatYmdToDmy(editAuthModal.targetDate)} ·{' '}
                    {resolveLineLabel(editAuthModal.operatorKey)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditAuthModal({ open: false, targetDate: '', operatorKey: 'ooredoo' })}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmAuthorizedEditPassword} className="p-5 space-y-4">
              {/* Locked Read-Only Logged-In Employee Identity (NO user switching) */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-blue-100 text-[#0E3F96] flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">{currentUser.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      @{currentUsername} · {currentUser.role} · {displayBranchName}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 ${
                    getLineVisualByKey(editAuthModal.operatorKey, effectiveRegisterLines).badgeBg
                  }`}
                >
                  {resolveLineLabel(editAuthModal.operatorKey)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Enter Your Own Password or PIN
                </label>
                <div className="relative">
                  <input
                    type={editAuthShowPw ? 'text' : 'password'}
                    value={editAuthPassword}
                    onChange={(e) => setEditAuthPassword(e.target.value)}
                    autoFocus
                    placeholder="Password or PIN..."
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E3F96]"
                  />
                  <button
                    type="button"
                    onClick={() => setEditAuthShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    tabIndex={-1}
                  >
                    {editAuthShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  All edits are permanently recorded in Edit History with your username, name, operator, previous
                  values, new values, and date/time.
                </p>
              </div>

              {editAuthError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {editAuthError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditAuthModal({ open: false, targetDate: '', operatorKey: 'ooredoo' })}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editAuthVerifying}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E3F96] hover:bg-[#0A2F73] disabled:bg-blue-300 text-white text-xs font-extrabold cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  {editAuthVerifying ? 'Verifying...' : 'Verify & Unlock Line'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 2: CANCEL UNSAVED CHANGES CONFIRMATION                         */}
      {/* ==================================================================== */}
      <CancelConfirmDialog
        isOpen={showCancelModal}
        onConfirmYes={() => {
          setShowCancelModal(false);
          resetToViewOnly();
          showFeedback('info', 'Discarded unsaved changes and locked in VIEW ONLY mode.');
        }}
        onCancelNo={() => setShowCancelModal(false)}
      />

      {/* ==================================================================== */}
      {/* MODAL 3: CLOSE DAY CONFIRMATION (OOREDOO + VODAFONE + PAYTHEM)       */}
      {/* ==================================================================== */}
      {showDayCloseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-[#C81E3A] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-black">Close Recharge Day</h3>
                  <p className="text-[11px] text-rose-100">
                    {formatYmdToDmy(activeDateYmd)} · {displayBranchName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDayCloseModal(false)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCloseDay} className="p-5 space-y-4">
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {activeDateOperatorSnapshots.map((snap) => (
                  <div
                    key={snap.operatorKey}
                    className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between text-xs tabular-nums"
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        getLineVisualTheme(snap.line.parentOperator, !snap.line.isDefault).badgeBg
                      }`}
                    >
                      {snap.label}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-600">
                        M: <strong className="text-slate-900">{formatAmountPlain(snap.machineBalance)}</strong>
                      </span>
                      <span className="text-slate-600">
                        C: <strong className="text-slate-900">{formatAmountPlain(snap.cashBalance)}</strong>
                      </span>
                      <span className="text-emerald-700 font-extrabold">
                        P: {formatAmountPlain(snap.profit)}
                      </span>
                      <span className="text-[#0A2F73] font-black">
                        F: {formatAmountPlain(snap.finalBalance)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Confirm with Your Password / PIN ({currentUser.name})
                </label>
                <div className="relative">
                  <input
                    type={dayCloseShowPw ? 'text' : 'password'}
                    value={dayClosePassword}
                    onChange={(e) => setDayClosePassword(e.target.value)}
                    autoFocus
                    placeholder="Password or PIN..."
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => setDayCloseShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    tabIndex={-1}
                  >
                    {dayCloseShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {dayCloseError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
                  {dayCloseError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDayCloseModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={dayCloseSaving}
                  className="px-4 py-2 rounded-lg bg-[#C81E3A] hover:bg-[#A61730] disabled:bg-rose-300 text-white text-xs font-extrabold cursor-pointer"
                >
                  {dayCloseSaving ? 'Closing...' : 'Confirm Close Day'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 4: ADMIN REOPEN DAY                                            */}
      {/* ==================================================================== */}
      {reopenDayModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-amber-600 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Unlock className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-black">Admin Reopen Closed Day</h3>
                  <p className="text-[11px] text-amber-100">{formatYmdToDmy(reopenDayModal.date)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReopenDayModal({ open: false, date: '' })}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReopenDay} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Reason for Reopening *</label>
                <input
                  type="text"
                  value={reopenDayReason}
                  onChange={(e) => setReopenDayReason(e.target.value)}
                  autoFocus
                  placeholder="e.g. Correcting Paythem balance..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Admin Password / PIN *</label>
                <div className="relative">
                  <input
                    type={reopenDayShowPw ? 'text' : 'password'}
                    value={reopenDayPassword}
                    onChange={(e) => setReopenDayPassword(e.target.value)}
                    placeholder="Admin Password or PIN..."
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setReopenDayShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    tabIndex={-1}
                  >
                    {reopenDayShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {reopenDayError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
                  {reopenDayError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReopenDayModal({ open: false, date: '' })}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reopenDaySaving}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-amber-300 text-white text-xs font-extrabold cursor-pointer"
                >
                  {reopenDaySaving ? 'Reopening...' : 'Reopen Day'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 5: CLOSE MONTH -> AUTO-OPEN INVOICE                            */}
      {/* ==================================================================== */}
      {showMonthCloseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-[#6D28D9] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-black">Close Recharge Month</h3>
                  <p className="text-[11px] text-purple-100">
                    {formatMonthLabel(selectedMonthKey)} · {displayBranchName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMonthCloseModal(false)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCloseMonth} className="p-5 space-y-4">
              <div className="rounded-xl bg-purple-50 border border-purple-200 p-3.5 space-y-2 text-xs max-h-56 overflow-y-auto">
                <div className="text-[10px] font-black uppercase tracking-wider text-purple-800 pb-1 border-b border-purple-200">
                  Automatic Non-Stock Profit Invoice Items
                </div>
                {effectiveRegisterLines.map((line) => (
                  <div key={line.operatorKey} className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">
                      {line.label} Profit{' '}
                      <span className="text-[10px] font-semibold text-purple-600">(Non-Stock)</span>
                    </span>
                    <span className="font-black text-slate-900 tabular-nums">
                      {formatQar(monthlyProfitBreakdown.byKey[line.operatorKey] || 0)}
                    </span>
                  </div>
                ))}
                <div className="border-t border-purple-200 pt-2 flex items-center justify-between">
                  <span className="font-black text-emerald-900 uppercase">Total Monthly Profit (→ Daily Cash)</span>
                  <span className="font-black text-emerald-700 text-sm tabular-nums">
                    {formatQar(monthlyProfitBreakdown.total)}
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-slate-600 bg-blue-50 border border-blue-200 rounded-lg p-2.5">
                Confirming will automatically create the <strong>Non-Stock Profit Invoice</strong> (one line per Recharge
                Type, zero stock deduction) and add the total monthly profit to <strong>Daily Cash Closing</strong> once
                (duplicate-protected).
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Your Password / PIN ({currentUser.name} · @{currentUsername})
                </label>
                <div className="relative">
                  <input
                    type={monthCloseShowPw ? 'text' : 'password'}
                    value={monthClosePassword}
                    onChange={(e) => setMonthClosePassword(e.target.value)}
                    autoFocus
                    placeholder="Password or PIN..."
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-600"
                  />
                  <button
                    type="button"
                    onClick={() => setMonthCloseShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    tabIndex={-1}
                  >
                    {monthCloseShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {monthCloseError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
                  {monthCloseError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowMonthCloseModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={monthCloseSaving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6D28D9] hover:bg-[#5B21B6] disabled:bg-purple-300 text-white text-xs font-extrabold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {monthCloseSaving ? 'Closing...' : 'Close Month & Open Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 6: ADMIN REOPEN CLOSED MONTH                                   */}
      {/* ==================================================================== */}
      {unlockMonthModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-amber-600 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-black">Admin Reopen Closed Month</h3>
                  <p className="text-[11px] text-amber-100">{formatMonthLabel(unlockMonthModal.monthKey)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnlockMonthModal({ open: false, monthKey: '' })}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmUnlockMonth} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Reason for Reopening *</label>
                <input
                  type="text"
                  value={unlockMonthReason}
                  onChange={(e) => setUnlockMonthReason(e.target.value)}
                  autoFocus
                  placeholder="e.g. Adjusting Vodafone closing balance..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Admin Password / PIN *</label>
                <div className="relative">
                  <input
                    type={unlockMonthShowPw ? 'text' : 'password'}
                    value={unlockMonthPassword}
                    onChange={(e) => setUnlockMonthPassword(e.target.value)}
                    placeholder="Admin Password or PIN..."
                    className="w-full px-3 py-2 pr-10 rounded-lg border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setUnlockMonthShowPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    tabIndex={-1}
                  >
                    {unlockMonthShowPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {unlockMonthError && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700">
                  {unlockMonthError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setUnlockMonthModal({ open: false, monthKey: '' })}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlockMonthSaving}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-amber-300 text-white text-xs font-extrabold cursor-pointer"
                >
                  {unlockMonthSaving ? 'Reopening...' : 'Reopen Month'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 7: ADMIN MANAGE DYNAMIC OPERATOR LINES FOR ACTIVE BRANCH       */}
      {/* ==================================================================== */}
      {showManageLinesModal && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="bg-[#0A2F73] text-white px-5 py-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-sky-200" />
                <div>
                  <h3 className="text-sm font-black">Admin — Manage Recharge Register Lines</h3>
                  <p className="text-[11px] text-blue-100">
                    Branch: {displayBranchName} · Changes apply live to this branch&apos;s horizontal register
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManageLinesModal(false)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              <AdminRechargeLinesPanel
                currentUser={currentUser}
                initialBranchId={selectedBranchId}
                lockBranchSelection
                compact
              />
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowManageLinesModal(false)}
                className="px-4 py-2 rounded-lg bg-[#0E3F96] hover:bg-[#0A2F73] text-white text-xs font-extrabold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 8: DIRTY-ONLY BACK CONFIRMATION PROMPT                         */}
      {/* ==================================================================== */}
      <CancelConfirmDialog
        isOpen={showCloseRegisterConfirm}
        onConfirmYes={() => {
          setShowCloseRegisterConfirm(false);
          resetToViewOnly();
          onBack?.();
        }}
        onCancelNo={() => setShowCloseRegisterConfirm(false)}
      />
      {/* DOUBLE-CLICK EDIT CONFIRMATION MODAL ("Do you want to edit?") */}
      {confirmDoubleClickEdit && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setConfirmDoubleClickEdit(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setConfirmDoubleClickEdit(null);
              }
            }}
          >
            <div className="bg-[#0A2F73] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-300" />
                <h3 className="text-sm font-black">Confirm Edit</h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDoubleClickEdit(null)}
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-sm font-bold text-slate-900">
                Do you want to edit?
              </p>
              <p className="text-xs text-slate-600">
                Date: <strong className="text-slate-800">{formatYmdToDmy(confirmDoubleClickEdit.date)}</strong> · Line:{' '}
                <strong className="text-slate-800">{confirmDoubleClickEdit.lineLabel}</strong>
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setConfirmDoubleClickEdit(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = confirmDoubleClickEdit;
                    setConfirmDoubleClickEdit(null);
                    if (target.action === 'new') {
                      handleF5NewEntry(target.date, target.operatorKey);
                    } else {
                      handleRequestEditLine(target.date, target.operatorKey);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-[#0A2F73] hover:bg-[#0E3F96] text-white text-xs font-extrabold shadow-sm cursor-pointer"
                >
                  Yes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
