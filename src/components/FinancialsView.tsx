import React, { useEffect, useRef, useState } from 'react';
import {
  Wallet,
  Plus,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CreditCard,
  Banknote,
  Lock,
  FileText,
  X,
  CheckCircle2,
  Trash2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Users,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser, ExpenseCategory, PaymentMethod, CashbookType, CashbookEntry } from '../types/erp';
import { isAdminRole, isReadOnlySupervisor } from '../services/security';
import { isDateInQatarRange, shiftMonthKey, shiftYmdDate } from '../utils/qatarDate';
import { useShopTodayYmd } from '../hooks/useShopToday';
import { useLanguage } from '../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';
import { DocumentActionBar } from './DocumentActionBar';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { ReportPrintPreviewModal } from './ReportPrintPreviewModal';
import { useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';

interface FinancialsViewProps {
  mode: 'cashbook' | 'payments_receivables' | 'expenses';
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export const FinancialsView: React.FC<FinancialsViewProps> = ({ mode, currentUser, onBack, onDirtyChange }) => {
  const { t, dir, isRtl } = useLanguage();
  const { isTotalSaleProfitVisible } = useCostVisibility();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canShowProfit = erpStore.canViewProfit(currentUser.role, currentUser) && isTotalSaleProfitVisible;
  const activeBranchId = erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId;
  const expenseSummaryBranchScope = erpStore.getLockedSessionBranchId() || erpStore.activeBranchId || activeBranchId;

  const todayStr = useShopTodayYmd();
  const yesterdayStr = shiftYmdDate(todayStr, -1);
  const prevTodayRef = useRef(todayStr);

  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const [typeFilter, setTypeFilter] = useState<'all' | 'cash_in' | 'cash_out'>(mode === 'expenses' ? 'cash_out' : 'all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(todayStr);
  const [dateTo, setDateTo] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayStr.slice(0, 7));

  // New Transaction Form State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [entryType, setEntryType] = useState<CashbookType>(mode === 'expenses' ? 'cash_out' : 'cash_out');
  const [category, setCategory] = useState<ExpenseCategory>('rent');
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [partyName, setPartyName] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayStr);
  const [attachmentDocId, setAttachmentDocId] = useState('');

  useEffect(() => {
    const prev = prevTodayRef.current;
    if (prev !== todayStr) {
      prevTodayRef.current = todayStr;
      if (dateFrom === prev) setDateFrom(todayStr);
      if (dateTo === prev) setDateTo(todayStr);
      if (date === prev) setDate(todayStr);
    }
  }, [todayStr, dateFrom, dateTo, date]);

  const shiftDateRange = (delta: number) => {
    const base = dateFrom || todayStr;
    const next = shiftYmdDate(base, delta);
    setDateFrom(next);
    setDateTo(next);
  };

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const ledgerPrintRef = useRef<HTMLDivElement>(null);

  // Soft Delete Archive Modal State
  const [archiveEntry, setArchiveEntry] = useState<CashbookEntry | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const transactionsTableRef = useRef<HTMLDivElement>(null);

  const isAddEntryDirty =
    isAddOpen &&
    Boolean(
      amount > 0 ||
        partyName.trim() ||
        description.trim() ||
        attachmentDocId.trim() ||
        customCategoryName.trim()
    );

  const isArchiveEntryDirty = Boolean(archiveEntry && archiveReason.trim());

  const { requestClose: requestCloseAddEntry } = useDirtyCloseGuard({
    isOpen: isAddOpen,
    isDirty: isAddEntryDirty,
    onClose: () => {
      setIsAddOpen(false);
      setAmount(0);
      setPartyName('');
      setDescription('');
      setAttachmentDocId('');
      setCustomCategoryName('');
    },
  });

  const { requestClose: requestCloseArchiveEntry } = useDirtyCloseGuard({
    isOpen: Boolean(archiveEntry),
    isDirty: isArchiveEntryDirty,
    onClose: () => {
      setArchiveEntry(null);
      setArchiveReason('');
    },
  });

  useEffect(() => {
    onDirtyChange?.(isAddEntryDirty || isArchiveEntryDirty);
    return () => onDirtyChange?.(false);
  }, [isAddEntryDirty, isArchiveEntryDirty, onDirtyChange]);

  const handleConfirmArchiveEntry = () => {
    if (!archiveEntry) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!archiveReason.trim()) {
      setErrorMsg('Audit reason is required to archive a cashbook entry.');
      return;
    }
    try {
      erpStore.softDeleteCashbookEntry(archiveEntry.id, archiveReason.trim(), currentUser.name, currentUser.role);
      setSuccessMsg(`Cashbook entry "${archiveEntry.description}" moved to Data Recovery archive.`);
      setArchiveEntry(null);
      setArchiveReason('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Archive failed.');
    }
  };

  const builtInCategories: { id: ExpenseCategory; label: string }[] = [
    { id: 'rent', label: 'Rent (Showroom / Office)' },
    { id: 'salary', label: 'Staff Salary & Payroll' },
    { id: 'staff_advance', label: 'Staff Advance' },
    { id: 'electricity', label: 'Electricity (Kahramaa)' },
    { id: 'water', label: 'Water & Utilities' },
    { id: 'internet', label: 'Internet & Telecom' },
    { id: 'transport', label: 'Transport & Delivery' },
    { id: 'maintenance', label: 'Showroom Maintenance' },
    { id: 'shop_supplies', label: 'Shop Supplies & Packaging' },
    { id: 'tea_expense', label: 'Tea Expense (Tea / Chai)' },
    { id: 'marketing', label: 'Marketing & Ads' },
    { id: 'other_expense', label: 'Other Operating Expense' },
    { id: 'capital_investment', label: 'Capital Deposit (In)' },
    { id: 'other_income', label: 'Other Income (In)' },
  ];

  const customCats = (erpStore.settings.customExpenseCategories || []).map((c) => ({
    id: c.toLowerCase().replace(/\s+/g, '_'),
    label: c,
  }));

  const categories = [...builtInCategories, ...customCats];

  const rawScopedCashbook = erpStore.filterByBranch(erpStore.cashbook);
  const branchSalesList = erpStore.filterByBranch(erpStore.sales);
  const scopedCashbook = rawScopedCashbook.map((entry) => {
    if (entry.paymentMethod !== 'card' || entry.category !== 'sale') return entry;
    let linkedSale = entry.referenceId
      ? branchSalesList.find((s) => s.id === entry.referenceId)
      : undefined;
    if (!linkedSale && entry.description) {
      const invMatch = entry.description.match(/\bINV-[A-Z0-9-]+\b/i);
      if (invMatch) {
        const invKey = invMatch[0].toUpperCase();
        linkedSale = branchSalesList.find((s) => (s.invoiceNumber || '').toUpperCase() === invKey);
      }
    }
    if (!linkedSale) return entry;
    const bd = erpStore.getSaleCardBreakdown(linkedSale);
    if (!bd.isCardSale) return entry;
    let nextDesc = entry.description;
    if (nextDesc && Math.abs(entry.amount - bd.cardNetAmount) > 0.001) {
      nextDesc = nextDesc
        .replace(/Shop Net\s+[\d.]+/i, `Shop Net ${bd.cardNetAmount.toFixed(2)}`)
        .replace(/(Fee\s+[\d.]+%\s*=\s*)[\d.]+/i, `$1${bd.cardFeeAmount.toFixed(2)}`);
    }
    return { ...entry, amount: bd.cardNetAmount, description: nextDesc };
  });
  const dateScopedCashbook =
    dateFrom || dateTo
      ? scopedCashbook.filter((entry) =>
          isDateInQatarRange(entry.date, dateFrom || undefined, dateTo || undefined, entry.createdAt)
        )
      : scopedCashbook;
  const docs = erpStore.filterByBranch(erpStore.documents);

  const totalCashIn = dateScopedCashbook.filter((c) => c.type === 'cash_in').reduce((sum, c) => sum + c.amount, 0);
  const totalCashOut = dateScopedCashbook.filter((c) => c.type === 'cash_out').reduce((sum, c) => sum + c.amount, 0);
  const netBalance = totalCashIn - totalCashOut;

  const cashOnHand = dateScopedCashbook
    .filter((c) => c.paymentMethod === 'cash')
    .reduce((sum, c) => sum + (c.type === 'cash_in' ? c.amount : -c.amount), 0);
  const bankBalance = dateScopedCashbook
    .filter((c) => c.paymentMethod === 'bank_transfer')
    .reduce((sum, c) => sum + (c.type === 'cash_in' ? c.amount : -c.amount), 0);
  const cardSettlements = Number(
    dateScopedCashbook
      .filter((c) => c.paymentMethod === 'card')
      .reduce((sum, c) => sum + (c.type === 'cash_in' ? c.amount : -c.amount), 0)
      .toFixed(2)
  );

  // Live Monthly Expense, Assigned Branch Staff Salaries & Profit/Loss summary
  // Re-evaluates automatically whenever storeTick changes (staff transferred, salary edited, expense or sale posted)
  void storeTick;
  const monthlyExpenseSummary =
    mode === 'expenses'
      ? erpStore.getMonthlyFinancialSummary(selectedMonth, expenseSummaryBranchScope)
      : null;

  const handleAddCustomCategory = () => {
    if (isReadOnly || !customCategoryName.trim()) return;
    const clean = customCategoryName.trim();
    const current = erpStore.settings.customExpenseCategories || [];
    if (!current.includes(clean)) {
      erpStore.updateSettings({ customExpenseCategories: [...current, clean] }, currentUser.name, currentUser.role);
    }
    setCategory(clean.toLowerCase().replace(/\s+/g, '_'));
    setCustomCategoryName('');
  };

  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (isReadOnly) {
      setErrorMsg('Supervisor role is strictly Read-Only. Adding entries is disabled.');
      return;
    }
    if (amount <= 0 || !description.trim()) {
      setErrorMsg('Please enter a valid amount greater than 0 and a description.');
      return;
    }

    try {
      erpStore.addCashbookEntry(
        {
          branchId: activeBranchId,
          type: entryType,
          category,
          amount,
          paymentMethod,
          partyName: partyName.trim(),
          description: description.trim(),
          attachmentDocId: attachmentDocId || undefined,
          date,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      setIsAddOpen(false);
      setAmount(0);
      setDescription('');
      setPartyName('');
      setAttachmentDocId('');
      setSuccessMsg('Transaction posted to Cash Book & Daily Cash Register.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record entry.');
    }
  };

  const filteredEntries = dateScopedCashbook.filter((entry) => {
    const matchType = typeFilter === 'all' || entry.type === typeFilter;
    const matchCat = categoryFilter === 'all' || entry.category === categoryFilter;
    const matchSearch =
      entry.description.toLowerCase().includes(search.toLowerCase()) ||
      (entry.partyName && entry.partyName.toLowerCase().includes(search.toLowerCase())) ||
      entry.category.toLowerCase().includes(search.toLowerCase());
    return matchType && matchCat && matchSearch;
  });

  const {
    selectedKey: selectedEntryId,
    captureItemPosition: captureEntryRowPosition,
    handleContainerScroll: handleEntriesTableScroll,
    handleListKeyDown: handleEntriesTableKeyDown,
  } = useListFocusScrollRestore<CashbookEntry>({
    viewKey: buildBranchViewKey(activeBranchId, `financials_${mode}`),
    items: filteredEntries,
    getItemKey: (entry) => entry.id,
    containerRef: transactionsTableRef,
    isOverlayOpen: isAddOpen || Boolean(archiveEntry),
  });

  const title =
    mode === 'expenses'
      ? t('Expenses & Operating Outflows')
      : mode === 'payments_receivables'
      ? t('Payments & Receivables Ledger')
      : t('Cash Book (Cash, Bank & Card Flows)');

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-white dark:bg-slate-800/60 rounded-3xl border border-slate-200 dark:border-slate-700/60 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="no-print flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 transition"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <span className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <Wallet className="w-4 h-4" />
            </span>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">{title}</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {t('Daily cashflow, rent, utilities, custom expense categories & receipt attachment tracking')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DocumentActionBar
            compact
            getTargetElement={() => ledgerPrintRef.current}
            documentNumber={`${mode === 'expenses' ? 'Expenses' : mode === 'payments_receivables' ? 'Receivables' : 'Cashbook'}-${dateFrom || todayStr}`}
            branchName={erpStore.getBranchName(activeBranchId)}
            documentTitle={title}
            pdfFormat="a4-landscape"
            whatsappMessage={`${erpStore.settings.shopNameEn} — ${title}`}
            printLabel={t('Print Ledger')}
            onPrint={() => setPrintPreviewOpen(true)}
          />
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => setIsAddOpen(true)}
            className="no-print flex items-center gap-2 px-5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-lg transition"
          >
            <Plus className="w-4 h-4" />
            {mode === 'expenses' ? t('Record Expense') : t('Add Cash Entry')}
          </button>
        </div>
      </div>

      {isReadOnly && (
        <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 rounded-2xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{t('Supervisor Read-Only Mode: Adding expenses or cash transactions is locked.')}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-500 rounded-2xl text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between font-semibold">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-500 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between font-semibold">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div ref={ledgerPrintRef} data-erp-print-surface="true" className="space-y-6">
        <UnifiedPrintHeader
          printOnly
          documentTitle={title}
          branchId={activeBranchId}
          subtitle={
            dateFrom && dateTo
              ? dateFrom === dateTo
                ? `Period: ${dateFrom}`
                : `Period: ${dateFrom} → ${dateTo}`
              : `Period: ${todayStr}`
          }
        />
      {/* Balance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">{t('Total Net Balance')}</span>
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-xl font-black text-slate-900 dark:text-white font-mono" dir="ltr">{erpStore.formatMoney(netBalance)}</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-mono" dir="ltr">{t('In')}: +{totalCashIn.toFixed(0)} | {t('Out')}: -{totalCashOut.toFixed(0)}</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">{t('Cash in Drawer')}</span>
            <Banknote className="w-4 h-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-xl font-black text-teal-600 dark:text-teal-400 font-mono" dir="ltr">{erpStore.formatMoney(cashOnHand)}</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{t('Physical Cash Register')}</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">{t('Bank Account Balance')}</span>
            <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="text-xl font-black text-sky-600 dark:text-sky-400 font-mono" dir="ltr">{erpStore.formatMoney(bankBalance)}</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{t('Transfers & Checks')}</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-semibold">{t('Card POS Settlements')}</span>
            <CreditCard className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="text-xl font-black text-purple-600 dark:text-purple-400 font-mono" dir="ltr">{`${erpStore.settings.currency || 'QAR'} ${Math.round(erpStore.convertFromBaseQar(cardSettlements)).toLocaleString('en-US')}`}</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">{t('Card Terminal Totals')}</div>
        </div>
      </div>

      {/* Monthly Shop Expenses, Auto Assigned Branch Staff Salaries & Profit/Loss */}
      {mode === 'expenses' && monthlyExpenseSummary && (
        <div
          data-erp-assigned-staff-salary-panel="true"
          className="rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm p-4 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </span>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {t('Monthly Branch Expenses, Assigned Staff Salaries & Profit / Loss')}
                </h3>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700">
                  {expenseSummaryBranchScope === 'ALL'
                    ? t('All Branches')
                    : erpStore.getBranchName(expenseSummaryBranchScope)}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {t('Salaries of active salesmen/staff assigned to this branch are auto-included below. Reassigning a staff member to another branch automatically moves their salary to the new branch with zero double-counting.')}
              </p>
            </div>

            <div className="no-print flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                title={t('Previous Month')}
                className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </button>
              <input
                type="month"
                dir="ltr"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value.slice(0, 7));
                }}
                className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                title={t('Next Month')}
                className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setSelectedMonth(todayStr.slice(0, 7))}
                className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold"
              >
                {t('This Month')}
              </button>
            </div>
          </div>

          {/* 6 KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">{t('Gross Profit')}</div>
              <div className="text-sm font-black font-mono text-slate-900 dark:text-white mt-0.5" dir="ltr">
                {canShowProfit ? erpStore.formatMoney(monthlyExpenseSummary.grossProfit) : MASKED_COST_TEXT}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono" dir="ltr">
                {t('Income')}: {erpStore.formatMoney(monthlyExpenseSummary.monthlyIncome)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">{t('Shop Bills & Rent')}</div>
              <div className="text-sm font-black font-mono text-amber-700 dark:text-amber-400 mt-0.5" dir="ltr">
                {erpStore.formatMoney(monthlyExpenseSummary.nonSalaryExpenses)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('Rent, Electricity, Water, etc.')}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">{t('Paid Salaries')}</div>
              <div className="text-sm font-black font-mono text-sky-700 dark:text-sky-400 mt-0.5" dir="ltr">
                {erpStore.formatMoney(monthlyExpenseSummary.paidSalaryExpenses)}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('Posted in Cashbook')}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-700/60">
              <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 uppercase">
                {t('Assigned Staff')} ({monthlyExpenseSummary.assignedStaffCount})
              </div>
              <div className="text-sm font-black font-mono text-indigo-700 dark:text-indigo-300 mt-0.5" dir="ltr">
                {erpStore.formatMoney(monthlyExpenseSummary.assignedStaffSalaryTotal)}
              </div>
              <div className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-0.5 font-mono" dir="ltr">
                {t('Pending')}: {erpStore.formatMoney(monthlyExpenseSummary.pendingAssignedSalaryTotal)}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-700/60">
              <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300 uppercase">{t('Total Expenses')}</div>
              <div className="text-sm font-black font-mono text-rose-700 dark:text-rose-400 mt-0.5" dir="ltr">
                {erpStore.formatMoney(monthlyExpenseSummary.totalExpensesWithSalaries)}
              </div>
              <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5">
                {t('Bills + Paid + Pending Salary')}
              </div>
            </div>

            <div
              className={`p-3 rounded-xl border ${
                !canShowProfit
                  ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700'
                  : monthlyExpenseSummary.isLossAfterSalaries
                  ? 'bg-rose-100/80 dark:bg-rose-950/50 border-rose-400 dark:border-rose-600'
                  : 'bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-600'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-black uppercase text-slate-700 dark:text-slate-200">
                  {t('Net After Salaries')}
                </span>
                {canShowProfit &&
                  (monthlyExpenseSummary.isLossAfterSalaries ? (
                    <TrendingDown className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ))}
              </div>
              <div
                className={`text-sm font-black font-mono mt-0.5 ${
                  !canShowProfit
                    ? 'text-slate-700 dark:text-slate-300'
                    : monthlyExpenseSummary.isLossAfterSalaries
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
                dir="ltr"
              >
                {canShowProfit
                  ? `${monthlyExpenseSummary.netProfitAfterAllSalaries > 0 ? '+' : ''}${erpStore.formatMoney(
                      monthlyExpenseSummary.netProfitAfterAllSalaries
                    )}`
                  : MASKED_COST_TEXT}
              </div>
              <div
                className={`text-[10px] font-black uppercase mt-0.5 ${
                  !canShowProfit
                    ? 'text-slate-500'
                    : monthlyExpenseSummary.isLossAfterSalaries
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {!canShowProfit
                  ? t('Hidden')
                  : monthlyExpenseSummary.isLossAfterSalaries
                  ? t('SHOP IN LOSS')
                  : t('SHOP IN PROFIT')}
              </div>
            </div>
          </div>

          {/* Per-branch quick breakdown when viewing ALL branches */}
          {expenseSummaryBranchScope === 'ALL' && monthlyExpenseSummary.assignedStaffByBranch.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {monthlyExpenseSummary.assignedStaffByBranch.map((br) => (
                <div
                  key={br.branchId}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-slate-900 dark:text-white">
                    <span className="truncate">{br.branchName}</span>
                    <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                      {br.staffCount} {t('Staff')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1 font-mono text-[10px] text-slate-600 dark:text-slate-400" dir="ltr">
                    <span>{t('Total')}: {erpStore.formatMoney(br.totalSalary)}</span>
                    <span className={br.pendingSalary > 0 ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>
                      {br.pendingSalary > 0 ? `${t('Pending')}: ${erpStore.formatMoney(br.pendingSalary)}` : t('Paid')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Detailed Assigned Staff Salaries Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Employee')}</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Role')}</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">{t('Assigned Branch')}</th>
                  <th className="px-2.5 py-2 text-end whitespace-nowrap">{t('Monthly Salary')}</th>
                  <th className="px-2.5 py-2 text-center whitespace-nowrap">{t('Status')}</th>
                  <th className="px-2.5 py-2 text-end whitespace-nowrap">{t('Added to Expense (Unpaid)')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
                {monthlyExpenseSummary.assignedStaffSalaries.map((row) => (
                  <tr key={row.employeeId} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                    <td className="px-2.5 py-2 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      <div>{row.name}</div>
                      {row.employeeCode && (
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400" dir="ltr">
                          {row.employeeCode}
                        </div>
                      )}
                    </td>
                    <td className="px-2.5 py-2 uppercase text-[10px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {t(row.role.replace(/_/g, ' '))}
                    </td>
                    <td className="px-2.5 py-2 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {row.branchName}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap" dir="ltr">
                      {erpStore.formatMoney(row.monthlySalary)}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      {row.status === 'paid' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                          {row.paidInOtherBranch && row.paidBranchName
                            ? `${t('PAID IN')} ${row.paidBranchName}`
                            : `${t('PAID')} ${row.voucherNumber || ''}`.trim()}
                        </span>
                      ) : row.status === 'pending' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                          {t('AUTO / PENDING')}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                          {t('NO SALARY SET')}
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono font-bold whitespace-nowrap text-rose-600 dark:text-rose-400" dir="ltr">
                      {row.pendingAmount > 0 ? erpStore.formatMoney(row.pendingAmount) : erpStore.formatMoney(0)}
                    </td>
                  </tr>
                ))}
                {monthlyExpenseSummary.assignedStaffSalaries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-slate-500 dark:text-slate-400">
                      {t('No active salesmen or staff assigned to this branch yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
              {monthlyExpenseSummary.assignedStaffSalaries.length > 0 && (
                <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t-2 border-slate-300 dark:border-slate-600 font-black text-xs">
                  <tr>
                    <td colSpan={3} className="px-2.5 py-2 text-slate-900 dark:text-white">
                      {t('TOTAL ASSIGNED STAFF SALARY')} ({monthlyExpenseSummary.assignedStaffCount})
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono text-indigo-700 dark:text-indigo-300 whitespace-nowrap" dir="ltr">
                      {erpStore.formatMoney(monthlyExpenseSummary.assignedStaffSalaryTotal)}
                    </td>
                    <td className="px-2.5 py-2 text-center font-mono text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap" dir="ltr">
                      {t('Paid')}: {erpStore.formatMoney(monthlyExpenseSummary.paidAssignedSalaryTotal)}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono text-rose-700 dark:text-rose-300 whitespace-nowrap" dir="ltr">
                      {erpStore.formatMoney(monthlyExpenseSummary.pendingAssignedSalaryTotal)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs shadow-sm">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search description, party, category...')}
            className="bg-transparent text-base md:text-xs text-slate-900 dark:text-white focus:outline-none w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftDateRange(-1)}
              title={t('Previous Day')}
              className="p-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => { setDateFrom(todayStr); setDateTo(todayStr); }}
              className={`px-2 py-1 rounded-lg font-bold border transition ${
                dateFrom === todayStr && dateTo === todayStr
                  ? 'bg-cyan-600 text-white border-cyan-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
              }`}
            >
              {t('Today')}
            </button>
            <button
              type="button"
              onClick={() => { setDateFrom(yesterdayStr); setDateTo(yesterdayStr); }}
              className={`px-2 py-1 rounded-lg font-bold border transition ${
                dateFrom === yesterdayStr && dateTo === yesterdayStr
                  ? 'bg-cyan-600 text-white border-cyan-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
              }`}
            >
              {t('Yesterday')}
            </button>
            <button
              type="button"
              onClick={() => shiftDateRange(1)}
              title={t('Next Day')}
              className="p-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => { setDateFrom(''); setDateTo(''); }}
              className={`px-2 py-1 rounded-lg font-bold border transition ${
                !dateFrom && !dateTo
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
              }`}
            >
              {t('All')}
            </button>
          </div>
          <input type="date" dir="ltr" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); if (dateTo && e.target.value > dateTo) setDateTo(e.target.value); }} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white" />
          <span className="text-slate-500">{t('to')}</span>
          <input type="date" dir="ltr" value={dateTo} onChange={(e) => { setDateTo(e.target.value); if (dateFrom && e.target.value < dateFrom) setDateFrom(e.target.value); }} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white" />

          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white">
            <option value="all">{t('All Types')}</option>
            <option value="cash_in">{t('Cash In (+)')}</option>
            <option value="cash_out">{t('Expenses / Out (-)')}</option>
          </select>

          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white">
            <option value="all">{t('All Categories')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{t(c.label)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Transactions Table */}
      <div
        ref={transactionsTableRef}
        onScroll={handleEntriesTableScroll}
        onKeyDown={handleEntriesTableKeyDown}
        className="bg-white dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto shadow-sm"
      >
        <table className="w-full text-start text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Date & Branch')}</th>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Flow')}</th>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Category')}</th>
              <th className="px-2.5 py-2">{t('Description & Party')}</th>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Mode')}</th>
              <th className="px-2.5 py-2 text-end whitespace-nowrap">{t('Amount')}</th>
              {!isReadOnly && isAdminRole(currentUser.role) && (
                <th className="no-print px-2.5 py-2 text-center whitespace-nowrap">{t('Action')}</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
            {filteredEntries.map((entry) => {
              const isSelectedRow = selectedEntryId === entry.id;
              return (
              <tr
                key={entry.id}
                data-erp-row-key={entry.id}
                tabIndex={isSelectedRow ? 0 : -1}
                onClick={() => captureEntryRowPosition(entry.id)}
                className={`outline-none transition cursor-pointer ${
                  isSelectedRow
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/35 ring-1 ring-inset ring-emerald-500/50'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-700/30'
                }`}
              >
                <td className="px-2.5 py-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  <div className="leading-snug" dir="ltr">{entry.date}</div>
                  <div className="text-[10px] font-sans text-slate-500 leading-tight">{erpStore.getBranchName(entry.branchId)}</div>
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap">
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${entry.type === 'cash_in' ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30' : 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/30'}`}>
                    {entry.type === 'cash_in' ? <><ArrowDownLeft className="w-3 h-3" /> {t('In')}</> : <><ArrowUpRight className="w-3 h-3" /> {t('Out')}</>}
                  </span>
                </td>
                <td className="px-2.5 py-2 whitespace-nowrap">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 uppercase">
                    {t(entry.category.replace(/_/g, ' '))}
                  </span>
                </td>
                <td className="px-2.5 py-2 text-slate-700 dark:text-slate-200">
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 leading-snug">
                    <span>{entry.description}</span>
                    {entry.attachmentDocId && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 text-[9px] font-mono">
                        <FileText className="w-2.5 h-2.5" /> {t('Receipt')}
                      </span>
                    )}
                  </div>
                  {entry.partyName && <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">{t('Party')}: {entry.partyName} • {t('By')} {entry.createdBy}</div>}
                </td>
                <td className="px-2.5 py-2 uppercase text-slate-600 dark:text-slate-400 font-mono text-[10px] whitespace-nowrap">{t(entry.paymentMethod)}</td>
                <td className={`px-2.5 py-2 text-end font-black font-mono text-[13px] whitespace-nowrap ${entry.type === 'cash_in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`} dir="ltr">
                  {entry.type === 'cash_in' ? '+' : '-'} {erpStore.formatMoney(entry.amount)}
                </td>
                {!isReadOnly && isAdminRole(currentUser.role) && (
                  <td className="no-print px-2.5 py-2 text-center whitespace-nowrap">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        captureEntryRowPosition(entry.id);
                        setArchiveEntry(entry);
                        setArchiveReason('');
                      }}
                      title={t('Archive Entry (Soft Delete)')}
                      className="p-1.5 rounded-lg bg-rose-50 dark:bg-slate-900 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-slate-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                )}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>

      {/* Archive Cashbook Entry Confirmation Modal */}
      {archiveEntry && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                {t('Archive Cashbook Entry (Soft Delete)')}
              </h3>
              <button type="button" onClick={requestCloseArchiveEntry} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Archive entry')} <strong className="text-slate-900 dark:text-white">{archiveEntry.description}</strong> (<span dir="ltr">{erpStore.formatMoney(archiveEntry.amount)}</span>)? {t('Recoverable anytime from Data Recovery.')}
            </p>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Audit Reason *')}</label>
              <input
                type="text"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder={t('e.g. Duplicate expense entry / wrong amount')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseArchiveEntry}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmArchiveEntry}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
              >
                {t('Confirm Archive')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Cashbook / Expense Modal */}
      {isAddOpen && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <form onSubmit={handleAddEntry} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 my-auto">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">{t('New Cashbook / Expense Entry')}</h3>
              <button type="button" onClick={requestCloseAddEntry} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEntryType('cash_in')} className={`py-2 rounded-xl font-bold border transition ${entryType === 'cash_in' ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'}`}>
                  {t('+ Cash In')}
                </button>
                <button type="button" onClick={() => setEntryType('cash_out')} className={`py-2 rounded-xl font-bold border transition ${entryType === 'cash_out' ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-700 dark:text-rose-300' : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'}`}>
                  {t('- Expense / Cash Out')}
                </button>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Category')}</label>
                <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{t(c.label)}</option>
                  ))}
                </select>
                <div className="flex gap-1.5 mt-1.5">
                  <input
                    type="text"
                    value={customCategoryName}
                    onChange={(e) => setCustomCategoryName(e.target.value)}
                    placeholder={t('Add custom category...')}
                    className="flex-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                  <button type="button" onClick={handleAddCustomCategory} className="px-2.5 py-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-lg font-bold">
                    {t('+ Add')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Amount (QAR) *')}</label>
                  <input type="number" step="0.01" min="0.01" dir="ltr" value={amount || ''} onChange={(e) => setAmount(parseFloat(e.target.value) || 0)} className="w-full bg-slate-50 dark:bg-slate-950 border border-emerald-500 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold font-mono" required />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Date')}</label>
                  <input type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" required />
                </div>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Payment Method')}</label>
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  <option value="cash">{t('Cash Drawer')}</option>
                  <option value="bank_transfer">{t('Bank Transfer')}</option>
                  <option value="card">{t('Card Terminal')}</option>
                </select>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Party / Recipient')}</label>
                <input type="text" value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder={t('e.g. Kahramaa, Landlord, Courier')} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Attach Vault Receipt (Optional)')}</label>
                <select value={attachmentDocId} onChange={(e) => setAttachmentDocId(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  <option value="">{t('-- No Attached Receipt --')}</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>{d.docNumber} - {d.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Description *')}</label>
                <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('Monthly showroom rent, electricity bill...')} rows={2} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" required />
              </div>
            </div>

            <button type="submit" className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs rounded-xl shadow-lg transition">
              {t('Save & Post Entry')}
            </button>
          </form>
        </div>
      )}

      <ReportPrintPreviewModal
        isOpen={printPreviewOpen}
        documentTitle={title}
        branchTitle={erpStore.getBranchName(activeBranchId)}
        branchId={activeBranchId === 'ALL' ? undefined : activeBranchId}
        currentUser={currentUser}
        sourceRef={ledgerPrintRef}
        defaultOrientation="landscape"
        dir={dir}
        onClose={() => setPrintPreviewOpen(false)}
      />
    </div>
  );
};
