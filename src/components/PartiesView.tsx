import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  Building2,
  FileText,
  Plus,
  Search,
  DollarSign,
  Trash2,
  Lock,
  AlertTriangle,
  CheckCircle2,
  X,
  ArrowLeft,
  MessageSquare,
  Download,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import { EmployeeUser, Party, PartyType, PartyCategory, PaymentMethod } from '../types/erp';
import { isAdminRole, isReadOnlySupervisor } from '../services/security';
import { getQatarMonthKey, getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { DocumentActionBar } from './DocumentActionBar';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintFooter, UnifiedPrintHeader } from './UnifiedPrintHeader';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE, formatWhatsAppDigits } from '../utils/phoneCountryCode';
import { useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';

interface PartiesViewProps {
  mode: 'customers' | 'suppliers' | 'purchase_parties' | 'sales_parties' | 'customer_dues';
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

interface DuesReceipt {
  receiptNo: string;
  date: string;
  partyName: string;
  partyPhone: string;
  previousBalance: number;
  paidNow: number;
  remainingBalance: number;
  paymentMethod: PaymentMethod;
  reference: string;
  notes: string;
  receivedBy: string;
}

export const PartiesView: React.FC<PartiesViewProps> = ({ mode, currentUser, onBack, onDirtyChange }) => {
  const { t, dir, isRtl } = useLanguage();
  const isDriver = currentUser.role === 'driver';
  const isSalesman = currentUser.role === 'salesman';
  const isCustomerMode = mode === 'customers' || mode === 'sales_parties' || mode === 'customer_dues';
  const isSupplierMode = mode === 'suppliers' || mode === 'purchase_parties';
  const isSupplierReadOnlyForSalesman = isSalesman && isSupplierMode;
  const isReadOnly = isReadOnlySupervisor(currentUser.role) || isSupplierReadOnlyForSalesman;
  const isAdmin = isAdminRole(currentUser.role);
  const activeBranchId = erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId;

  const formatWaNumber = (raw: string) =>
    formatWhatsAppDigits(raw, erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [onlyDuesFilter, setOnlyDuesFilter] = useState<boolean>(mode === 'customer_dues');
  const [selectedParty, setSelectedParty] = useState<Party | null>(null);
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [statementMonth, setStatementMonth] = useState<string>('all');
  const [stmtBranchId, setStmtBranchId] = useState<string>(
    isAdminRole(currentUser.role) ? (erpStore.activeBranchId || 'ALL') : activeBranchId
  );
  const [stmtDateFrom, setStmtDateFrom] = useState<string>('');
  const [stmtDateTo, setStmtDateTo] = useState<string>('');
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [duesReceipt, setDuesReceipt] = useState<DuesReceipt | null>(null);
  const [duesPaperFormat, setDuesPaperFormat] = useState<'A5' | 'A4' | '76mm'>('A5');
  const statementPrintRef = useRef<HTMLDivElement>(null);
  const duesReceiptRef = useRef<HTMLDivElement>(null);

  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  // New Party Form State
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newType, setNewType] = useState<PartyType>(
    mode === 'suppliers' || mode === 'purchase_parties' ? 'supplier' : 'customer'
  );
  const [newCategory, setNewCategory] = useState<PartyCategory>('mobile');
  const [newOpeningBalance, setNewOpeningBalance] = useState<number>(0);
  const [newCreditLimit, setNewCreditLimit] = useState<number>(5000);
  const [newIsSharedSupplier, setNewIsSharedSupplier] = useState<boolean>(false);

  // Payment Recording State
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Archive / Soft Delete Modal State
  const [archiveParty, setArchiveParty] = useState<Party | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [payInitialAmount, setPayInitialAmount] = useState<number>(0);

  const partiesTableRef = useRef<HTMLDivElement>(null);

  const parties = isDriver
    ? []
    : isSupplierMode
    ? erpStore.getBranchSuppliers(erpStore.activeBranchId)
    : isCustomerMode
    ? erpStore.getBranchCustomers(erpStore.activeBranchId)
    : erpStore.filterByBranch(erpStore.parties);

  const getPartyBalance = (p: Party) =>
    isSupplierMode ? erpStore.getBranchPartyBalance(p.id, erpStore.activeBranchId) : p.currentBalance;

  const filteredParties = parties.filter((p) => {
    const bal = getPartyBalance(p);
    const matchSearch =
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.phone.includes(search) ||
      (p.email && p.email.toLowerCase().includes(search.toLowerCase()));
    const matchCat = categoryFilter === 'all' || p.category === categoryFilter;
    const matchDues = !onlyDuesFilter || bal > 0.01;
    return matchSearch && matchCat && matchDues;
  });

  const isAddPartyDirty =
    isAddOpen &&
    Boolean(
      newName.trim() ||
        newPhone.trim() ||
        newEmail.trim() ||
        newAddress.trim() ||
        newOpeningBalance !== 0 ||
        newCreditLimit !== 5000 ||
        newIsSharedSupplier
    );

  const isPaymentDirty =
    isPaymentModalOpen &&
    Boolean(
      payAmount !== payInitialAmount ||
        payMethod !== 'cash' ||
        payRef.trim() ||
        payNotes.trim()
    );

  const isArchiveDirty = Boolean(archiveParty && archiveReason.trim());

  const { requestClose: requestCloseAddModal } = useDirtyCloseGuard({
    isOpen: isAddOpen,
    isDirty: isAddPartyDirty,
    onClose: () => {
      setIsAddOpen(false);
      setNewName('');
      setNewPhone('');
      setNewEmail('');
      setNewAddress('');
      setNewOpeningBalance(0);
      setNewCreditLimit(5000);
      setNewIsSharedSupplier(false);
    },
  });

  const { requestClose: requestClosePaymentModal } = useDirtyCloseGuard({
    isOpen: isPaymentModalOpen,
    isDirty: isPaymentDirty,
    onClose: () => {
      setIsPaymentModalOpen(false);
      setPayAmount(0);
      setPayInitialAmount(0);
      setPayMethod('cash');
      setPayRef('');
      setPayNotes('');
    },
  });

  const { requestClose: requestCloseArchiveModal } = useDirtyCloseGuard({
    isOpen: Boolean(archiveParty),
    isDirty: isArchiveDirty,
    onClose: () => {
      setArchiveParty(null);
      setArchiveReason('');
    },
  });

  useEffect(() => {
    onDirtyChange?.(isAddPartyDirty || isPaymentDirty || isArchiveDirty);
    return () => onDirtyChange?.(false);
  }, [isAddPartyDirty, isPaymentDirty, isArchiveDirty, onDirtyChange]);

  const isPartiesOverlayOpen = Boolean(
    isStatementModalOpen || isPaymentModalOpen || archiveParty || isAddOpen || duesReceipt
  );

  const {
    selectedKey: selectedPartyRowId,
    captureItemPosition: capturePartyRowPosition,
    handleContainerScroll: handlePartiesTableScroll,
    handleListKeyDown: handlePartiesTableKeyDown,
  } = useListFocusScrollRestore<Party>({
    viewKey: buildBranchViewKey(activeBranchId, `parties_${mode}`),
    items: filteredParties,
    getItemKey: (p) => p.id,
    containerRef: partiesTableRef,
    isOverlayOpen: isPartiesOverlayOpen,
    onActivateItem: (p) => {
      setSelectedParty(p);
      setStatementMonth(getQatarMonthKey());
      setStmtBranchId(erpStore.activeBranchId || 'ALL');
      setStmtDateFrom('');
      setStmtDateTo('');
      setIsStatementModalOpen(true);
    },
  });

  if (isDriver) {
    return (
      <div dir={dir} className="p-8 max-w-lg mx-auto mt-10 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-3xl text-center space-y-3 shadow-lg">
        <Lock className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-lg font-black text-slate-900 dark:text-white">{t('Access Restricted')}</h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {t('Driver accounts are not permitted to access Supplier Party Credit Statements or Financial Party Ledgers.')}
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
          </button>
        )}
      </div>
    );
  }

  const totalReceivable = parties.filter((p) => getPartyBalance(p) > 0).reduce((s, p) => s + getPartyBalance(p), 0);
  const totalPayable = parties.filter((p) => getPartyBalance(p) < 0).reduce((s, p) => s + Math.abs(getPartyBalance(p)), 0);
  const overLimitCount = parties.filter((p) => (p.creditLimit || 0) > 0 && getPartyBalance(p) > (p.creditLimit || 0)).length;

  const handleCreateParty = (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setStatusSuccess(null);
    if (isReadOnly) {
      setStatusError(t('Supervisor role is strictly Read-Only. Creating parties is disabled.'));
      return;
    }
    if (!newName.trim() || !newPhone.trim()) {
      setStatusError(t('Party name and mobile phone number are required.'));
      return;
    }

    const party: Party = {
      id: 'party-' + Date.now(),
      branchId: activeBranchId,
      isSharedSupplier: isAdmin && (newType === 'supplier' || newType === 'both') ? newIsSharedSupplier : false,
      name: newName.trim(),
      phone: newPhone.trim(),
      email: newEmail.trim(),
      address: newAddress.trim(),
      type: newType,
      category: newCategory,
      openingBalance: newOpeningBalance,
      currentBalance: newOpeningBalance,
      creditLimit: newCreditLimit,
      createdAt: new Date().toISOString(),
    };

    erpStore.parties.unshift(party);
    erpStore.persistDoc('parties', party.id, party);
    erpStore.addAuditLog('CREATE_PARTY', 'parties', party.id, `Added ${party.type}: ${party.name} (${party.phone})`, currentUser.name, currentUser.role, activeBranchId);
    erpStore.notify();

    setIsAddOpen(false);
    setStatusSuccess(`${t('Party saved')}: "${party.name}" (${erpStore.getBranchName(activeBranchId)})`);
    setNewName('');
    setNewPhone('');
    setNewEmail('');
    setNewAddress('');
    setNewOpeningBalance(0);
    setNewIsSharedSupplier(false);
  };

  const handleConfirmArchiveParty = () => {
    if (!archiveParty) return;
    setStatusError(null);
    setStatusSuccess(null);
    if (!archiveReason.trim()) {
      setStatusError(t('Audit reason is required to archive a party account.'));
      return;
    }
    try {
      erpStore.deleteParty(archiveParty.id, currentUser.name, currentUser.role, archiveReason.trim());
      setStatusSuccess(`${t('Moved to Data Recovery')}: "${archiveParty.name}"`);
      setArchiveParty(null);
      setArchiveReason('');
    } catch (err: any) {
      setStatusError(err.message || t('Archive blocked by system integrity lock.'));
    }
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError(null);
    setStatusSuccess(null);
    if (isReadOnly) {
      setStatusError(t('Supervisor role is strictly Read-Only. Recording payments is disabled.'));
      return;
    }
    if (!selectedParty || payAmount <= 0) return;

    const prevBal = selectedParty.currentBalance;
    const paymentType = isCustomerMode ? 'received_from_customer' : 'paid_to_supplier';
    try {
      erpStore.recordPartyPayment(
        selectedParty.id,
        payAmount,
        paymentType,
        payMethod,
        payRef || `REC-${Date.now().toString().slice(-6)}`,
        payNotes,
        currentUser.name,
        currentUser.role
      );

      const updatedParty = erpStore.parties.find((p) => p.id === selectedParty.id);
      const nextBal = updatedParty ? updatedParty.currentBalance : isCustomerMode ? prevBal - payAmount : prevBal + payAmount;

      if (isCustomerMode) {
        setDuesReceipt({
          receiptNo: `CDUE-${Date.now().toString().slice(-6)}`,
          date: getQatarTodayYmd(),
          partyName: selectedParty.name,
          partyPhone: selectedParty.phone,
          previousBalance: prevBal,
          paidNow: payAmount,
          remainingBalance: nextBal,
          paymentMethod: payMethod,
          reference: payRef || '-',
          notes: payNotes || 'Customer dues settlement',
          receivedBy: currentUser.name,
        });
      }

      setStatusSuccess(`${t('Payment posted')}: ${erpStore.formatMoney(payAmount)} (${selectedParty.name})`);
      setIsPaymentModalOpen(false);
      setPayAmount(0);
      setPayRef('');
      setPayNotes('');
    } catch (err: any) {
      setStatusError(err.message || t('Failed to post payment.'));
    }
  };

  // Compile Ledger Transactions for Selected Party Monthly / Full Statement
  const getPartyTransactions = (party: Party) => {
    const txs: { date: string; type: string; reference: string; debit: number; credit: number; notes: string }[] = [];

    if (party.openingBalance !== 0) {
      txs.push({
        date: party.createdAt.split('T')[0],
        type: 'Opening Balance',
        reference: 'OPEN',
        debit: party.openingBalance > 0 ? party.openingBalance : 0,
        credit: party.openingBalance < 0 ? Math.abs(party.openingBalance) : 0,
        notes: 'Initial account balance',
      });
    }

    erpStore.filterByBranch(erpStore.purchases)
      .filter((p) => p.partyId === party.id && p.status === 'posted')
      .forEach((p) => {
        txs.push({
          date: p.purchaseDate,
          type: `${p.type.toUpperCase()} Purchase`,
          reference: p.invoiceNumber,
          debit: 0,
          credit: p.totalAmount,
          notes: `Purchase total: ${erpStore.formatMoney(p.totalAmount)}`,
        });
        if (p.paidAmount > 0) {
          txs.push({
            date: p.purchaseDate,
            type: 'Payment Made (at Purchase)',
            reference: p.invoiceNumber,
            debit: p.paidAmount,
            credit: 0,
            notes: `Paid via ${p.paymentMethod}`,
          });
        }
      });

    erpStore.filterByBranch(erpStore.sales)
      .filter((s) => s.customerId === party.id && s.status === 'posted')
      .forEach((s) => {
        txs.push({
          date: s.saleDate,
          type: `${s.type.toUpperCase()} Sale`,
          reference: s.invoiceNumber,
          debit: s.grandTotal,
          credit: 0,
          notes: `Sales invoice total: ${erpStore.formatMoney(s.grandTotal)}`,
        });
        if (s.paidAmount > 0) {
          txs.push({
            date: s.saleDate,
            type: 'Payment Received (at Sale)',
            reference: s.invoiceNumber,
            debit: 0,
            credit: s.paidAmount,
            notes: `Received via ${s.paymentMethod}`,
          });
        }
      });

    erpStore.filterByBranch(erpStore.salesReturns)
      .filter((r) => r.customerId === party.id)
      .forEach((r) => {
        txs.push({
          date: r.returnDate,
          type: 'Sales Return / Credit',
          reference: r.returnNumber,
          debit: 0,
          credit: r.totalRefund,
          notes: r.reason,
        });
      });

    erpStore.filterByBranch(erpStore.purchaseReturns)
      .filter((r) => r.supplierId === party.id && r.supplierBalanceAdjusted)
      .forEach((r) => {
        txs.push({
          date: r.returnDate,
          type: `Purchase Return (${r.status})`,
          reference: r.returnNumber,
          debit: r.returnAmount,
          credit: 0,
          notes: r.reason,
        });
      });

    erpStore.filterByBranch(erpStore.cashbook)
      .filter((c) => c.referenceId === party.id && c.referenceType === 'party_payment')
      .forEach((c) => {
        txs.push({
          date: c.date,
          type: c.type === 'cash_in' ? 'Customer Dues Receipt' : 'Supplier Payment Voucher',
          reference: c.voucherNumber || 'VOUCHER',
          debit: c.type === 'cash_out' ? c.amount : 0,
          credit: c.type === 'cash_in' ? c.amount : 0,
          notes: c.description,
        });
      });

    const sorted = txs.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    if (statementMonth === 'all') return sorted;
    return sorted.filter((tx) => tx.date.startsWith(statementMonth));
  };

  const titleLabel =
    mode === 'customer_dues'
      ? t('Customer Dues Collection & Receivables')
      : mode === 'customers' || mode === 'sales_parties'
      ? t('Customers & Sales Parties')
      : t('Suppliers & Purchase Parties');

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
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <span className="w-8 h-8 rounded-lg bg-sky-100 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center font-bold">
              {isCustomerMode ? <Users className="w-4 h-4" /> : <Building2 className="w-4 h-4" />}
            </span>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">{titleLabel}</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {t('Party-wise monthly statements, credit limit tracking, dues collection receipts & delete-protected records')}
          </p>
        </div>

        {!isSupplierReadOnlyForSalesman && (
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-lg transition"
          >
            <Plus className="w-4 h-4" />
            {isCustomerMode ? t('Add Customer') : t('Add Supplier')}
          </button>
        )}
      </div>

      {isReadOnly && (
        <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 rounded-2xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            {isSupplierReadOnlyForSalesman
              ? t('Salesman Read-Only Mode: Viewing, filtering, printing & exporting Supplier Statements is permitted; creating, paying, or deleting supplier records is restricted to Super Admin.')
              : t('Supervisor Read-Only Mode: Viewing statements & balances is allowed; creating, paying, or deleting parties is disabled.')}
          </span>
        </div>
      )}

      {statusError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/80 border border-rose-300 dark:border-rose-500 rounded-2xl text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between font-semibold">
          <span>{statusError}</span>
          <button type="button" onClick={() => setStatusError(null)} className="text-rose-500 hover:text-rose-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
        </div>
      )}

      {statusSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-500 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between font-semibold">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />{statusSuccess}</span>
          <button type="button" onClick={() => setStatusSuccess(null)} className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-white"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold block">{t('Total Parties Listed')}</span>
          <div className="text-xl font-black text-slate-900 dark:text-white mt-1"><span className="ltr-keep">{parties.length}</span> {t('Accounts')}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-amber-300 dark:border-amber-500/30 shadow-sm">
          <span className="text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold block">
            {isCustomerMode ? t('Total Customer Receivables (Dues)') : t('Total Supplier Payables')}
          </span>
          <div className={`text-xl font-black font-mono mt-1 ltr-keep ${isCustomerMode ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {erpStore.formatMoney(isCustomerMode ? totalReceivable : totalPayable)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="text-slate-500 dark:text-slate-400 uppercase text-[10px] font-bold block">{t('Credit Limit Alerts')}</span>
          <div className="text-xl font-black text-rose-600 dark:text-rose-300 mt-1"><span className="ltr-keep">{overLimitCount}</span> {t('Exceeded')}</div>
        </div>
      </div>

      {/* Filter and Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search Name, Phone, Email...')}
            className="bg-transparent text-base md:text-xs text-slate-900 dark:text-white focus:outline-none w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {isCustomerMode && (
            <label className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDuesFilter}
                onChange={(e) => setOnlyDuesFilter(e.target.checked)}
                className="rounded accent-amber-500"
              />
              <span>{t('Only Outstanding Dues')}</span>
            </label>
          )}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
          >
            <option value="all">{t('All Categories')}</option>
            <option value="mobile">{t('Mobile')}</option>
            <option value="watch">{t('Watch')}</option>
            <option value="service">{t('Service')}</option>
            <option value="general">{t('General')}</option>
          </select>
        </div>
      </div>

      {/* Parties Table */}
      <div
        ref={partiesTableRef}
        onScroll={handlePartiesTableScroll}
        onKeyDown={handlePartiesTableKeyDown}
        className="bg-white dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto shadow-sm"
      >
        <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
          <thead className="bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-2.5 py-2">{t('Party Name & Address')}</th>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Phone')}</th>
              <th className="px-2.5 py-2 whitespace-nowrap">{t('Category')}</th>
              <th className="px-2.5 py-2 text-right whitespace-nowrap">{t('Credit Limit')}</th>
              <th className="px-2.5 py-2 text-right whitespace-nowrap">{t('Current Balance')}</th>
              <th className="px-2.5 py-2 text-center whitespace-nowrap">{t('Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
            {filteredParties.map((p) => {
              const delCheck = erpStore.canDeleteParty(p.id);
              const bal = getPartyBalance(p);
              const overLimit = (p.creditLimit || 0) > 0 && bal > (p.creditLimit || 0);
              const isSelectedRow = selectedPartyRowId === p.id;
              return (
                <tr
                  key={p.id}
                  data-erp-row-key={p.id}
                  tabIndex={isSelectedRow ? 0 : -1}
                  onClick={() => capturePartyRowPosition(p.id)}
                  className={`outline-none transition cursor-pointer ${
                    isSelectedRow
                      ? 'bg-sky-50/90 dark:bg-sky-950/40 ring-1 ring-inset ring-sky-500/50'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-700/30'
                  }`}
                >
                  <td className="px-2.5 py-2">
                    <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5 leading-snug">
                      <span>{p.name}</span>
                      {p.isSharedSupplier && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold">
                          {t('Shared Supplier')}
                        </span>
                      )}
                      {overLimit && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40 text-[9px] font-bold flex items-center gap-0.5">
                          <AlertTriangle className="w-2.5 h-2.5" /> {t('Limit')}
                        </span>
                      )}
                    </div>
                    {p.address && <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">{p.address}</div>}
                    <div className="text-[10px] text-slate-400 leading-tight">{erpStore.getBranchName(p.branchId)}</div>
                  </td>
                  <td className="px-2.5 py-2 text-slate-700 dark:text-slate-300 font-mono whitespace-nowrap ltr-keep">{p.phone}</td>
                  <td className="px-2.5 py-2 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 uppercase">
                      {t(p.category)}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap ltr-keep">
                    {p.creditLimit ? erpStore.formatMoney(p.creditLimit) : '-'}
                  </td>
                  <td className="px-2.5 py-2 text-right font-black font-mono whitespace-nowrap">
                    {bal > 0.01 ? (
                      <span className="text-amber-600 dark:text-amber-400">
                        <span className="ltr-keep">+{erpStore.formatMoney(bal)}</span>
                        <span className="text-[10px] block text-slate-500 dark:text-slate-400 font-sans font-normal leading-tight">({t('Owes Shop')})</span>
                      </span>
                    ) : bal < -0.01 ? (
                      <span className="text-rose-600 dark:text-rose-400">
                        <span className="ltr-keep">-{erpStore.formatMoney(Math.abs(bal))}</span>
                        <span className="text-[10px] block text-slate-500 dark:text-slate-400 font-sans font-normal leading-tight">({t('Shop Owes')})</span>
                      </span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400">{t('Settled')} (<span className="ltr-keep">0.00</span>)</span>
                    )}
                  </td>
                  <td className="px-2.5 py-2 text-center whitespace-nowrap">
                    <div className="inline-flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          capturePartyRowPosition(p.id);
                          setSelectedParty(p);
                          setStatementMonth(getQatarMonthKey());
                          setStmtBranchId(erpStore.activeBranchId || 'ALL');
                          setStmtDateFrom('');
                          setStmtDateTo('');
                          setIsStatementModalOpen(true);
                        }}
                        className="px-2 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                        {t('Statement')}
                      </button>
                      {!isSupplierReadOnlyForSalesman && (
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={(e) => {
                            e.stopPropagation();
                            capturePartyRowPosition(p.id);
                            const initAmt = Math.abs(p.currentBalance) > 0 ? Math.abs(p.currentBalance) : 0;
                            setSelectedParty(p);
                            setPayInitialAmount(initAmt);
                            setPayAmount(initAmt);
                            setPayMethod('cash');
                            setPayRef('');
                            setPayNotes('');
                            setIsPaymentModalOpen(true);
                          }}
                          className="px-2 py-1 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          {isCustomerMode ? t('Collect Dues') : t('Pay Supplier')}
                        </button>
                      )}
                      {p.phone && (
                        <a
                          href={`https://wa.me/${formatWaNumber(p.phone)}?text=${encodeURIComponent(
                            `Hello ${p.name}, account balance with ${erpStore.settings.shopNameEn}: ${erpStore.formatMoney(p.currentBalance)}.`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t('Send WhatsApp Statement / Reminder')}
                          className="p-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 rounded-lg border border-emerald-200 dark:border-emerald-700"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={isReadOnly || !isAdmin || !delCheck.allowed}
                        title={!isAdmin ? t('Admin Only: Delete restricted to Administrators') : delCheck.allowed ? t('Archive Party (Soft Delete)') : delCheck.reason}
                        onClick={(e) => {
                          e.stopPropagation();
                          capturePartyRowPosition(p.id);
                          setArchiveParty(p);
                          setArchiveReason('');
                        }}
                        className="p-1.5 bg-rose-50 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-900/60 disabled:opacity-35 text-rose-600 dark:text-rose-400 rounded-lg transition border border-rose-200 dark:border-slate-700"
                      >
                        {isAdmin && delCheck.allowed ? <Trash2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredParties.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center p-8 text-slate-500">
                  {t('No party accounts match the current filter.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Party-Wise Account Statement Modal (Upgraded to MaxTrade 10-Column Ledger for Suppliers) */}
      {isStatementModalOpen && selectedParty && (() => {
        const isSupplierStmt = isSupplierMode || selectedParty.type === 'supplier' || selectedParty.type === 'both';
        const maxTradeData = isSupplierStmt
          ? erpStore.getSupplierMaxTradeStatement(selectedParty.id, {
              branchId: stmtBranchId,
              month: statementMonth !== 'all' ? statementMonth : undefined,
              dateFrom: stmtDateFrom || undefined,
              dateTo: stmtDateTo || undefined,
            })
          : null;

        // Zero file downloads: Party and supplier statements print directly via DocumentActionBar

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
            <div className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full ${isSupplierStmt ? 'max-w-6xl' : 'max-w-4xl'} max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto`}>
              <UnifiedPrintModalChrome
                documentTitle={`${isSupplierStmt ? t('Supplier Credit Statement') : t('Party Statement')} · ${selectedParty.name}`}
                branchTitle={stmtBranchId === 'ALL' ? t('All Branches') : erpStore.getBranchName(stmtBranchId)}
                branchId={stmtBranchId === 'ALL' ? undefined : stmtBranchId}
                currentUser={currentUser}
                activePaperLabel={maxTradeData ? 'A4 Landscape' : 'A4'}
                formatOptions={[
                  { id: 'a4', label: maxTradeData ? 'A4 Landscape' : 'A4 Sheet' },
                ]}
                activeFormatId="a4"
                onSelectFormat={() => {}}
                onTestPrint={() =>
                  printElementInHiddenIframe(statementPrintRef.current, {
                    title: `STMT-${selectedParty.name}`,
                    pageCss: maxTradeData ? 'size: A4 landscape; margin: 10mm;' : 'size: A4 portrait; margin: 10mm;',
                    dir: 'ltr',
                  })
                }
                onPrint={() =>
                  printElementInHiddenIframe(statementPrintRef.current, {
                    title: `STMT-${selectedParty.name}`,
                    pageCss: maxTradeData ? 'size: A4 landscape; margin: 10mm;' : 'size: A4 portrait; margin: 10mm;',
                    dir: 'ltr',
                  })
                }
                extraRightControls={
                  <DocumentActionBar
                    compact
                    getTargetElement={() => statementPrintRef.current}
                    documentNumber={`STMT-${selectedParty.name}`}
                    branchName={
                      stmtBranchId === 'ALL'
                        ? 'All-Branches'
                        : erpStore.getBranchName(stmtBranchId)
                    }
                    documentTitle={`${selectedParty.name} Account Statement`}
                    pdfFormat={maxTradeData ? 'a4-landscape' : 'a4'}
                    whatsappPhone={selectedParty.phone}
                    whatsappMessage={`${erpStore.settings.shopNameEn} — Account Statement for ${selectedParty.name}`}
                    onPrint={() =>
                      printElementInHiddenIframe(statementPrintRef.current, {
                        title: `STMT-${selectedParty.name}`,
                        pageCss: maxTradeData ? 'size: A4 landscape; margin: 10mm;' : 'size: A4 portrait; margin: 10mm;',
                        dir: 'ltr',
                      })
                    }
                  />
                }
                onClose={() => setIsStatementModalOpen(false)}
              />

              {/* Period & Branch Filters Strip */}
              <div className="no-print flex flex-wrap items-center gap-2 px-5 py-2 bg-slate-50/80 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs shrink-0">
                {isSupplierStmt && (
                  <>
                    <select
                      value={isAdminRole(currentUser.role) ? stmtBranchId : activeBranchId}
                      disabled={!isAdminRole(currentUser.role)}
                      onChange={(e) => {
                        if (!isAdminRole(currentUser.role)) return;
                        setStmtBranchId(e.target.value);
                      }}
                      className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white font-semibold disabled:opacity-85"
                    >
                      {isAdminRole(currentUser.role) && <option value="ALL">{t('All Branches')}</option>}
                      {(isAdminRole(currentUser.role)
                        ? erpStore.branches.filter((b) => !b.isDeleted)
                        : erpStore.getAuthorizedBranches(currentUser)
                      ).map((br) => (
                        <option key={br.id} value={br.id}>{br.name}</option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={stmtDateFrom}
                      onChange={(e) => { setStmtDateFrom(e.target.value); setStatementMonth('all'); }}
                      title={t('From Date')}
                      className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    />
                    <input
                      type="date"
                      value={stmtDateTo}
                      onChange={(e) => { setStmtDateTo(e.target.value); setStatementMonth('all'); }}
                      title={t('To Date')}
                      className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </>
                )}
                <input
                  type="month"
                  value={statementMonth === 'all' ? '' : statementMonth}
                  onChange={(e) => { setStatementMonth(e.target.value || 'all'); setStmtDateFrom(''); setStmtDateTo(''); }}
                  className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => { setStatementMonth('all'); setStmtDateFrom(''); setStmtDateTo(''); }}
                  className={`px-2.5 py-1 rounded-lg font-bold ${statementMonth === 'all' && !stmtDateFrom ? 'bg-cyan-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'}`}
                >
                  {t('All Time')}
                </button>
              </div>

              <div ref={statementPrintRef} dir="ltr" data-erp-print-surface="true" className="erp-common-print-doc p-6 sm:p-8 overflow-y-auto bg-white text-slate-900 space-y-5 text-xs print:m-0 print:p-4">
                <UnifiedPrintHeader
                  documentTitle={
                    stmtDateFrom || stmtDateTo
                      ? `Account Statement (${stmtDateFrom || 'Start'} to ${stmtDateTo || 'Today'})`
                      : statementMonth === 'all'
                        ? 'Full Account Statement'
                        : `Monthly Account Statement (${statementMonth})`
                  }
                  branchId={selectedParty.branchId || erpStore.activeBranchId}
                  subtitle={`${selectedParty.type === 'supplier' ? 'Supplier' : 'Customer'}: ${selectedParty.name}`}
                />

                {maxTradeData ? (
                  <>
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="col-span-2 sm:col-span-1">
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Supplier</div>
                        <div className="text-sm font-black text-slate-900">{selectedParty.name}</div>
                        <div className="text-slate-600 font-mono text-[11px]">{selectedParty.phone}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Opening Balance</div>
                        <div className="text-sm font-black font-mono text-slate-900">{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.openingBalance.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Total Credit (Purchases)</div>
                        <div className="text-sm font-black font-mono text-rose-700">+{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.totalCredit.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Total Debit (Paid/Ret)</div>
                        <div className="text-sm font-black font-mono text-emerald-700">-{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.totalDebit.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Closing Payable</div>
                        <div className="text-base font-black font-mono text-slate-900">{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.closingBalance.toFixed(2)}</div>
                      </div>
                    </div>

                    {maxTradeData.previousMonthComparison && (
                      <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-indigo-900">
                          Previous Month Comparison ({maxTradeData.previousMonthComparison.label}):
                        </span>
                        <div className="flex flex-wrap gap-4 font-mono">
                          <span>Purchases: <strong>{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.previousMonthComparison.totalCredit.toFixed(2)}</strong></span>
                          <span>Payments: <strong>{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.previousMonthComparison.totalDebit.toFixed(2)}</strong></span>
                          <span>Closing: <strong>{normalizeCurrencyCode(erpStore.settings?.currency)} {maxTradeData.previousMonthComparison.closingBalance.toFixed(2)}</strong></span>
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border border-slate-200 text-[11px]">
                        <thead className="bg-slate-100 text-slate-700 font-bold uppercase border-b border-slate-200">
                          <tr>
                            <th className="p-2">Branch</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Voucher Type</th>
                            <th className="p-2">Reference Number</th>
                            <th className="p-2">Account Name</th>
                            <th className="p-2">Particulars</th>
                            <th className="p-2">Job Number</th>
                            <th className="p-2 text-right">Debit</th>
                            <th className="p-2 text-right">Credit</th>
                            <th className="p-2 text-right">Running Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {maxTradeData.rows.map((r) => (
                            <tr key={r.id}>
                              <td className="p-2 text-slate-600">{r.branch}</td>
                              <td className="p-2 font-mono text-slate-700 whitespace-nowrap">{r.date}</td>
                              <td className="p-2 font-semibold text-slate-900">{r.voucherType}</td>
                              <td className="p-2 font-mono text-cyan-800 font-bold">{r.referenceNumber}</td>
                              <td className="p-2 text-slate-700">{r.accountName}</td>
                              <td className="p-2 text-slate-600 max-w-[220px]">{r.particulars}</td>
                              <td className="p-2 font-mono text-slate-500">{r.jobNumber}</td>
                              <td className="p-2 text-right font-mono text-emerald-700 font-bold">{r.debit > 0 ? r.debit.toFixed(2) : '-'}</td>
                              <td className="p-2 text-right font-mono text-rose-700 font-bold">{r.credit > 0 ? r.credit.toFixed(2) : '-'}</td>
                              <td className="p-2 text-right font-mono font-black text-slate-900">{r.runningBalance.toFixed(2)}</td>
                            </tr>
                          ))}
                          {maxTradeData.rows.length === 0 && (
                            <tr>
                              <td colSpan={10} className="p-6 text-center text-slate-400">
                                No supplier ledger entries found for the selected filter period.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-4">
                      <div>
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Party Details</div>
                        <div className="text-sm font-black text-slate-900">{selectedParty.name}</div>
                        <div className="text-slate-600">Tel: {selectedParty.phone}</div>
                        {selectedParty.address && <div className="text-slate-600">{selectedParty.address}</div>}
                      </div>
                      <div className="text-right">
                        <div className="text-slate-500 uppercase text-[10px] font-bold">Current Net Balance</div>
                        <div className="text-lg font-black text-slate-900 font-mono">
                          {normalizeCurrencyCode(erpStore.settings?.currency)} {selectedParty.currentBalance.toFixed(2)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {selectedParty.currentBalance > 0 ? 'Receivable (Customer owes shop)' : selectedParty.currentBalance < 0 ? 'Payable (Shop owes supplier)' : 'Settled'}
                        </div>
                      </div>
                    </div>

                    <table className="w-full text-left border border-slate-200 text-xs">
                      <thead className="bg-slate-100 text-slate-700 font-bold uppercase border-b border-slate-200">
                        <tr>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5">Transaction Type</th>
                          <th className="p-2.5">Reference #</th>
                          <th className="p-2.5 text-right">Debit ({normalizeCurrencyCode(erpStore.settings?.currency)})</th>
                          <th className="p-2.5 text-right">Credit ({normalizeCurrencyCode(erpStore.settings?.currency)})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {getPartyTransactions(selectedParty).map((tx, idx) => (
                          <tr key={idx}>
                            <td className="p-2.5 font-mono text-slate-600">{tx.date}</td>
                            <td className="p-2.5 font-semibold text-slate-900">{tx.type}</td>
                            <td className="p-2.5 font-mono text-slate-600">{tx.reference}</td>
                            <td className="p-2.5 text-right font-mono text-slate-900">{tx.debit > 0 ? tx.debit.toFixed(2) : '-'}</td>
                            <td className="p-2.5 text-right font-mono text-slate-900">{tx.credit > 0 ? tx.credit.toFixed(2) : '-'}</td>
                          </tr>
                        ))}
                        {getPartyTransactions(selectedParty).length === 0 && (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-slate-400">
                              No transactions found for this period.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </>
                )}

                <div className="border-t border-slate-200 pt-4 text-center text-slate-400 text-[10px]">
                  End of Statement • {erpStore.settings.shopNameEn}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Printable Customer Dues Collection Receipt */}
      {duesReceipt && (() => {
        const duesPageCss =
          duesPaperFormat === '76mm'
            ? 'size: 76mm auto; margin: 2mm;'
            : duesPaperFormat === 'A4'
            ? 'size: A4 portrait; margin: 10mm;'
            : 'size: A5 portrait; margin: 8mm;';
        const duesPreviewWidth =
          duesPaperFormat === '76mm'
            ? 'max-w-[300px]'
            : duesPaperFormat === 'A4'
            ? 'max-w-xl'
            : 'max-w-md';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
            <div className="bg-white text-slate-900 rounded-3xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
              <UnifiedPrintModalChrome
                documentTitle={`${t('Customer Dues Receipt')} · ${duesReceipt.receiptNo}`}
                branchTitle={erpStore.getBranchName(activeBranchId)}
                branchId={activeBranchId}
                currentUser={currentUser}
                activePaperLabel={duesPaperFormat}
                formatOptions={[
                  { id: 'A5', label: 'A5 / Half-A4' },
                  { id: 'A4', label: 'A4 Sheet' },
                  { id: '76mm', label: '76mm TM-U220' },
                ]}
                activeFormatId={duesPaperFormat}
                onSelectFormat={(id) => setDuesPaperFormat(id as 'A5' | 'A4' | '76mm')}
                onTestPrint={() =>
                  printElementInHiddenIframe(duesReceiptRef.current, {
                    title: duesReceipt.receiptNo,
                    pageCss: duesPageCss,
                    dir: 'ltr',
                  })
                }
                onPrint={() =>
                  printElementInHiddenIframe(duesReceiptRef.current, {
                    title: duesReceipt.receiptNo,
                    pageCss: duesPageCss,
                    dir: 'ltr',
                  })
                }
                extraRightControls={
                  <DocumentActionBar
                    compact
                    getTargetElement={() => duesReceiptRef.current}
                    documentNumber={duesReceipt.receiptNo}
                    branchName={erpStore.getBranchName(activeBranchId)}
                    documentTitle="Dues Collection Receipt"
                    pdfFormat={duesPaperFormat === 'A4' ? 'a4' : 'a5'}
                    whatsappPhone={duesReceipt.partyPhone}
                    whatsappMessage={`${erpStore.settings.shopNameEn} — Dues Collection Receipt ${duesReceipt.receiptNo} (Paid: ${normalizeCurrencyCode(erpStore.settings?.currency)} ${duesReceipt.paidNow.toFixed(2)}, Remaining: ${normalizeCurrencyCode(erpStore.settings?.currency)} ${duesReceipt.remainingBalance.toFixed(2)})`}
                    onPrint={() =>
                      printElementInHiddenIframe(duesReceiptRef.current, {
                        title: duesReceipt.receiptNo,
                        pageCss: duesPageCss,
                        dir: 'ltr',
                      })
                    }
                  />
                }
                onClose={() => setDuesReceipt(null)}
              />
              <div className="p-6 overflow-y-auto bg-slate-100 flex-1 min-h-0">
                <div ref={duesReceiptRef} dir="ltr" data-erp-print-surface="true" className={`erp-common-print-doc space-y-3 text-xs bg-white p-5 rounded-xl border border-slate-200 shadow-sm ${duesPreviewWidth} mx-auto`}>
                  <UnifiedPrintHeader
                    branchId={activeBranchId}
                    documentTitle="Dues Collection Receipt"
                    documentNumber={duesReceipt.receiptNo}
                    subtitle={`Date: ${duesReceipt.date}`}
                  />
                  <div>Customer: <strong>{duesReceipt.partyName}</strong> ({duesReceipt.partyPhone})</div>
                  <div className="erp-common-summary-box space-y-1.5 tabular-nums">
                    <div className="flex justify-between"><span>Previous Balance:</span><strong>{normalizeCurrencyCode(erpStore.settings?.currency)} {duesReceipt.previousBalance.toFixed(2)}</strong></div>
                    <div className="flex justify-between text-emerald-700"><span>Paid Now ({duesReceipt.paymentMethod}):</span><strong>- {normalizeCurrencyCode(erpStore.settings?.currency)} {duesReceipt.paidNow.toFixed(2)}</strong></div>
                    <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm"><span>Remaining Balance:</span><strong>{normalizeCurrencyCode(erpStore.settings?.currency)} {duesReceipt.remainingBalance.toFixed(2)}</strong></div>
                  </div>
                  <div className="text-[11px] text-slate-600">Ref: {duesReceipt.reference} • Received By: {duesReceipt.receivedBy}</div>
                  <UnifiedPrintFooter
                    branchId={activeBranchId}
                    signatures={['Customer Signature', 'Authorized Signature']}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Record Payment Modal */}
      {isPaymentModalOpen && selectedParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form onSubmit={handleRecordPayment} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">
                {isCustomerMode ? t('Receive Customer Dues Payment') : t('Record Supplier Payment')}
              </h3>
              <button type="button" onClick={requestClosePaymentModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="text-slate-600 dark:text-slate-400">{t('Party')}: <span className="text-slate-900 dark:text-white font-bold">{selectedParty.name}</span></div>
              <div className="text-slate-600 dark:text-slate-400">{t('Previous Balance')}: <span className="text-emerald-600 dark:text-emerald-400 font-bold font-mono ltr-keep">{erpStore.formatMoney(selectedParty.currentBalance)}</span></div>
              <div className="text-slate-600 dark:text-slate-400">
                {t('Remaining After Payment')}:{' '}
                <span className="text-cyan-700 dark:text-cyan-300 font-bold font-mono ltr-keep">
                  {erpStore.formatMoney(isCustomerMode ? selectedParty.currentBalance - payAmount : selectedParty.currentBalance + payAmount)}
                </span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{`${t('Amount')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payAmount || ''}
                  onChange={(e) => setPayAmount(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-sky-500 rounded-xl px-3 py-2 text-slate-900 dark:text-white font-bold text-base md:text-sm font-mono"
                  required
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Payment Method')}</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                >
                  <option value="cash">{t('Cash Drawer')}</option>
                  <option value="bank_transfer">{t('Bank Transfer / Check')}</option>
                  <option value="card">{t('Card Terminal')}</option>
                </select>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Reference #')}</label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="TXN-998811"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Notes')}</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder={t('Settlement remarks...')}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white font-bold text-xs rounded-xl shadow-lg transition"
            >
              {t('Post Payment & Generate Receipt')}
            </button>
          </form>
        </div>
      )}

      {/* Archive Party Confirmation Modal */}
      {archiveParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                {t('Archive Party Account (Soft Delete)')}
              </h3>
              <button type="button" onClick={requestCloseArchiveModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Archive account')}: <strong className="text-slate-900 dark:text-white">{archiveParty.name}</strong> (<span className="ltr-keep">{archiveParty.phone}</span>)? {t('You can restore this record anytime from Data Recovery.')}
            </p>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Audit Reason')} *</label>
              <input
                type="text"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder={t('e.g. Duplicate account / inactive party')}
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
                onClick={handleConfirmArchiveParty}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
              >
                {t('Confirm Archive')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Party Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <form onSubmit={handleCreateParty} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">{isCustomerMode ? t('Add Customer') : t('Add Supplier')}</h3>
              <button type="button" onClick={requestCloseAddModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Full Name / Company')} *</label>
                <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Al-Rayyan Mobile Trading" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" required />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Mobile Phone')} *</label>
                  <PhoneNumberInput
                    value={newPhone}
                    onChange={setNewPhone}
                    required
                    ariaLabel={t('Mobile Phone')}
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Account Type')}</label>
                  <select value={newType} onChange={(e) => setNewType(e.target.value as PartyType)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    <option value="customer">{t('Customer')}</option>
                    <option value="supplier">{t('Supplier')}</option>
                    <option value="both">{t('Both')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Email (Optional)')}</label>
                  <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="info@party.qa" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Address')}</label>
                  <input type="text" value={newAddress} onChange={(e) => setNewAddress(e.target.value)} placeholder="Al Sadd, Doha" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Category')}</label>
                  <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as PartyCategory)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-2 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    <option value="mobile">{t('Mobile')}</option>
                    <option value="watch">{t('Watch')}</option>
                    <option value="service">{t('Service')}</option>
                    <option value="general">{t('General')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{`${t('Opening')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}</label>
                  <input type="number" step="0.01" value={newOpeningBalance} onChange={(e) => setNewOpeningBalance(parseFloat(e.target.value) || 0)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-2 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Credit Limit')}</label>
                  <input type="number" step="100" value={newCreditLimit} onChange={(e) => setNewCreditLimit(parseFloat(e.target.value) || 0)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-2 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
              </div>
              {isAdmin && (newType === 'supplier' || newType === 'both') && (
                <label className="flex items-center gap-2 font-semibold text-indigo-700 dark:text-indigo-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={newIsSharedSupplier}
                    onChange={(e) => setNewIsSharedSupplier(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  {t('Shared Supplier Across Branches (Admin Option)')}
                </label>
              )}
            </div>

            <button type="submit" className="w-full py-3 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white font-bold text-xs rounded-xl shadow-lg transition">
              {t('Save Account')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
