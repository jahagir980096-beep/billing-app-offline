import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  X,
  Filter,
  Lock,
  Trash2,
  CheckCircle2,
  Edit3,
  FilePlus2,
  RefreshCw,
  Save,
  Undo2,
  Wand2,
  ShieldCheck,
  Calculator,
  Minus,
  Plus,
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  EmployeeUser,
  PaymentMethod,
  PaymentVoucher,
  PaymentVoucherClearedInvoice,
  VoucherPaymentType,
} from '../types/erp';
import { erpStore } from '../services/erpStore';
import { checkAdminConfirmLockout, isAdminRole, isReadOnlySupervisor } from '../services/security';
import { verifyAdminPasswordSecurely } from '../services/staffAuthService';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { amountToQarWords } from '../utils/numberToWords';
import { PaymentVoucherPrintModal } from './PaymentVoucherPrintModal';
import { DailyCashCalculatorPanel } from './DailyCashCalculatorPanel';
import { CancelConfirmDialog } from './CancelConfirmDialog';
import { hasFormSnapshotChanged, useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';
import {
  ERP_BACK_LOCKED_LIGHT_CLASS,
  ERP_ENTRY_LOCK_NOTICE,
  getErpKeyBtnClass,
} from '../utils/erpToolbarTheme';

interface PaymentVoucherViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onEntryLockChange?: (locked: boolean) => void;
}

interface InvoiceClearRow {
  purchaseId: string;
  refNo: string;
  supplierBillNumber?: string;
  date: string;
  salesPerson: string;
  type: string;
  storeId: string;
  particulars: string;
  lpoNo: string;
  invoiceAmount: number;
  paidBefore: number;
  balance: number; // Remaining due before this voucher (in new/edit) or remaining after (in view)
  discount: number;
  clearingAmt: number;
  remainingAfterView?: number;
  pay: boolean;
}

const CASH_BANK_ACCOUNTS: Record<VoucherPaymentType, string[]> = {
  cash: ['MAIN CASH', 'PETTY CASH', 'BRANCH CASH DRAWER'],
  bank: ['QNB Business Current Account', 'CBQ Business Account', 'QIB Corporate Account', 'MAIN BANK A/C'],
  card: ['CARD CLEARING A/C', 'CORPORATE POS CARD', 'QNB CORPORATE CARD'],
  cheque: ['QNB CHEQUE CLEARING A/C', 'CBQ CHEQUE A/C', 'PDC CLEARING A/C'],
  tt: ['QNB TT / WIRE TRANSFER A/C', 'CBQ INTERNATIONAL TT A/C', 'QIB WIRE TRANSFER A/C'],
};

const DISCOUNT_ACCOUNTS = [
  '',
  'Purchase Discount Received',
  'Supplier Settlement Discount',
  'Prompt Payment Discount',
  'Rebate & Trade Discount A/C',
];

const VOUCHER_CATEGORIES = ['', 'Supplier Payment', 'Stock Purchase Settlement', 'Advance Payment', 'Service Vendor'];
const VOUCHER_SUB_CATEGORIES = ['', 'Mobile Phones', 'Watches', 'Accessories & Spare Parts', 'General Trade'];

function mapVoucherPayTypeToMethod(payType: VoucherPaymentType): PaymentMethod {
  if (payType === 'cash') return 'cash';
  if (payType === 'card') return 'card';
  return 'bank_transfer';
}

function inferVoucherPayType(pv: PaymentVoucher): VoucherPaymentType {
  if (pv.voucherPaymentType) return pv.voucherPaymentType;
  if (pv.paymentMode === 'cash') return 'cash';
  if (pv.paymentMode === 'card') return 'card';
  const acc = (pv.cashOrBankAccount || '').toLowerCase();
  if (acc.includes('cheque') || acc.includes('chq')) return 'cheque';
  if (acc.includes('tt') || acc.includes('wire')) return 'tt';
  return 'bank';
}

function formatDmy(ymd: string): string {
  if (!ymd) return '';
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return ymd;
  return `${m[3]}/${m[2]}/${m[1].slice(-2)}`;
}

function formatNum(val: number): string {
  return Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getBillAgeDays(billYmd: string, refYmd: string): number {
  if (!billYmd || !refYmd) return 0;
  const b = new Date(`${billYmd.slice(0, 10)}T00:00:00Z`).getTime();
  const r = new Date(`${refYmd.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(b) || Number.isNaN(r)) return 0;
  return Math.max(0, Math.floor((r - b) / 86400000));
}

export const PaymentVoucherView: React.FC<PaymentVoucherViewProps> = ({
  currentUser,
  onBack,
  onDirtyChange,
  onEntryLockChange,
}) => {
  const { dir } = useLanguage();
  const isReadOnlyRole = isReadOnlySupervisor(currentUser.role);
  const isAdmin = isAdminRole(currentUser.role);

  // Broad operational access for regular staff (create, select bills, view, print); Admin-only for editing/deleting saved vouchers
  const canCreateVoucher = !isReadOnlyRole;
  const canEditSavedVoucher = isAdmin && !isReadOnlyRole;

  const lockedBranchId = isAdmin
    ? null
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);

  const resolveActiveBranch = (): string => {
    if (lockedBranchId) return lockedBranchId;
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') {
      return erpStore.resolveCanonicalBranchId(erpStore.activeBranchId);
    }
    return erpStore.getDefaultBranchId(currentUser.branchId);
  };

  const defaultBranchId = resolveActiveBranch();

  // Left-Side Payment Voucher History & Filters (open by default matching original design)
  const [showFilters, setShowFilters] = useState(true);
  const [filterSuppId, setFilterSuppId] = useState<string>('ALL');
  const [filterBranchId, setFilterBranchId] = useState<string>(
    isAdmin ? (erpStore.activeBranchId === 'ALL' ? 'ALL' : defaultBranchId) : defaultBranchId
  );
  const [findPvNo, setFindPvNo] = useState('');
  const [findMpvNo, setFindMpvNo] = useState('');
  const [payTypeFilter, setPayTypeFilter] = useState<Record<VoucherPaymentType, boolean>>({
    cash: true,
    bank: true,
    card: true,
    cheque: true,
    tt: true,
  });

  // Active Voucher & Workflow State
  const [branchId, setBranchId] = useState<string>(defaultBranchId);

  const allVouchers = useMemo(
    () =>
      erpStore.paymentVouchers
        .filter((v) => !v.isDeleted && (isAdmin || erpStore.isSameBranch(v.branchId, defaultBranchId)))
        .sort((a, b) => {
          const dtCmp = (b.date || '').localeCompare(a.date || '');
          if (dtCmp !== 0) return dtCmp;
          const seqDiff = (b.sequenceNo || 0) - (a.sequenceNo || 0);
          if (seqDiff !== 0) return seqDiff;
          return (b.createdAt || '').localeCompare(a.createdAt || '');
        }),
    [erpStore.paymentVouchers, erpStore.storeVersion, isAdmin, defaultBranchId]
  );

  // Suppliers strictly scoped to the active/selected branch (plus shared suppliers authorized for this branch)
  const branchSuppliers = useMemo(
    () => erpStore.getBranchSuppliers(branchId),
    [erpStore.parties, erpStore.storeVersion, branchId]
  );

  // Sidebar supplier filter options (scoped to filterBranchId)
  const sidebarSuppliers = useMemo(
    () =>
      filterBranchId === 'ALL' && isAdmin
        ? erpStore.parties.filter((p) => !p.isDeleted && (p.type === 'supplier' || p.type === 'both'))
        : erpStore.getBranchSuppliers(filterBranchId === 'ALL' ? defaultBranchId : filterBranchId),
    [erpStore.parties, erpStore.storeVersion, filterBranchId, isAdmin, defaultBranchId]
  );

  const [selectedVoucherId, setSelectedVoucherId] = useState<string | null>(() => {
    const branchFirst = allVouchers.find((v) => erpStore.isSameBranch(v.branchId, defaultBranchId));
    return branchFirst?.id || (isAdmin && erpStore.activeBranchId === 'ALL' ? allVouchers[0]?.id || null : null);
  });
  // Strictly Read-Only / View-Only by default until user explicitly presses F5 (or Admin unlocks with F2)
  const [mode, setMode] = useState<'view' | 'new' | 'edit'>('view');

  useEffect(() => {
    onEntryLockChange?.(mode !== 'view');
    return () => onEntryLockChange?.(false);
  }, [mode, onEntryLockChange]);

  // Form Fields
  const [supplierId, setSupplierId] = useState<string>(branchSuppliers[0]?.id || '');
  const [voucherPayType, setVoucherPayType] = useState<VoucherPaymentType>('cash');
  const [cashBankAccount, setCashBankAccount] = useState<string>('MAIN CASH');
  const [pvRefNo, setPvRefNo] = useState<string>(() => erpStore.generateBranchPaymentVoucherNumber(defaultBranchId).pvNumber);
  const [sequenceNo, setSequenceNo] = useState<number>(() => erpStore.generateBranchPaymentVoucherNumber(defaultBranchId).sequenceNo);
  const [pvIdNo, setPvIdNo] = useState<string>(() => String(erpStore.generateBranchPaymentVoucherNumber(defaultBranchId).sequenceNo));
  const [mpvNo, setMpvNo] = useState<string>('');
  const [pvDate, setPvDate] = useState<string>(getQatarTodayYmd());
  const [beingFor, setBeingFor] = useState<string>('SUPPLIER BILL SETTLEMENT');
  const [discountAccount, setDiscountAccount] = useState<string>('');
  const [discountDetails, setDiscountDetails] = useState<string>('');
  const [preparedBy, setPreparedBy] = useState<string>(currentUser.name);
  const [jobNo, setJobNo] = useState<string>('');
  const [costCenter, setCostCenter] = useState<string>('');
  const [category, setCategory] = useState<string>('Supplier Payment');
  const [subCategory, setSubCategory] = useState<string>('');
  const [isAdvancePv, setIsAdvancePv] = useState<boolean>(false);
  const [voucherStatus, setVoucherStatus] = useState<'posted' | 'unposted'>('unposted');
  const [manualAmount, setManualAmount] = useState<string>('0.00');
  const [autoAllocateInput, setAutoAllocateInput] = useState<string>('');
  const [editAuditReason, setEditAuditReason] = useState<string>('');
  const [invoiceRows, setInvoiceRows] = useState<InvoiceClearRow[]>([]);

  // Feedback, Delete Confirm, Undo Confirm, Admin F2 Password Auth, Navigation Switch Guard, F10 Side Calculator & Print Modal
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [undoConfirmOpen, setUndoConfirmOpen] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [pendingVoucherSwitch, setPendingVoucherSwitch] = useState<PaymentVoucher | null>(null);
  const [adminEditAuthOpen, setAdminEditAuthOpen] = useState(false);
  const [adminEditPassword, setAdminEditPassword] = useState('');
  const [adminEditShowPassword, setAdminEditShowPassword] = useState(false);
  const [adminEditReasonInput, setAdminEditReasonInput] = useState('');
  const [adminEditError, setAdminEditError] = useState<string | null>(null);
  const [adminEditBusy, setAdminEditBusy] = useState(false);
  const [adminEditLockSeconds, setAdminEditLockSeconds] = useState(0);
  const [printModalVoucher, setPrintModalVoucher] = useState<PaymentVoucher | null>(null);

  const supplierSelectRef = useRef<HTMLSelectElement>(null);
  const prevActiveBranchRef = useRef<string>(erpStore.activeBranchId);
  const workspaceScrollRef = useRef<HTMLDivElement>(null);
  const historyScrollRef = useRef<HTMLDivElement>(null);
  const calcContainerRef = useRef<HTMLDivElement>(null);
  const initialVoucherSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const pendingInitialCaptureRef = useRef<boolean>(false);

  const isLocked =
    mode === 'view' ||
    isReadOnlyRole ||
    (mode === 'edit' && !canEditSavedVoucher);

  // Build pending purchase bill rows for a given supplier + concrete branch
  const buildPendingRowsForSupplier = (
    suppId: string,
    brId: string,
    existingCleared?: PaymentVoucherClearedInvoice[]
  ): InvoiceClearRow[] => {
    if (!suppId) return [];
    const targetBr = brId && brId !== 'ALL' ? brId : resolveActiveBranch();
    const pending = erpStore.getSupplierPendingPurchases(suppId, targetBr);
    const mapById = new Map<string, InvoiceClearRow>();

    for (const p of pending) {
      const origAmt = Number(p.totalAmount || 0);
      const paidAmt = Number(p.paidAmount || 0);
      const dueAmt =
        p.balance !== undefined && p.balance !== null
          ? Number(p.balance)
          : Math.max(0, Number((origAmt - paidAmt).toFixed(2)));
      mapById.set(p.id, {
        purchaseId: p.id,
        refNo: p.invoiceNumber,
        supplierBillNumber: p.supplierBillNumber || undefined,
        date: p.purchaseDate,
        salesPerson: p.salesman || p.employeeName || p.createdBy || 'SALES',
        type: 'PR',
        storeId: p.branchName || erpStore.getBranchName(p.branchId),
        particulars: p.supplierBillNumber
          ? `Purchase Bill :: Supp Inv: ${p.supplierBillNumber}`
          : `Purchase Bill :: Inv: ${p.invoiceNumber}`,
        lpoNo: p.poNumber || '',
        invoiceAmount: origAmt,
        paidBefore: paidAmt,
        balance: dueAmt,
        discount: 0,
        clearingAmt: 0,
        pay: false,
      });
    }

    // When Admin edits a saved voucher, restore previously cleared amounts into their original pending balances
    if (Array.isArray(existingCleared) && existingCleared.length > 0) {
      for (const line of existingCleared) {
        const cur = mapById.get(line.purchaseId);
        const lineSettled = Number(((line.clearingAmt || 0) + (line.discount || 0)).toFixed(2));
        const livePur = erpStore.purchases.find(
          (x) => x.id === line.purchaseId && !x.isDeleted && erpStore.isSameBranch(x.branchId, targetBr)
        );
        const baseBalance = cur
          ? cur.balance
          : livePur
          ? Number(livePur.balance || 0)
          : Number(line.remainingAfter || 0);
        const basePaid = cur
          ? cur.paidBefore
          : livePur
          ? Number(livePur.paidAmount || 0)
          : Number(line.paidBefore || 0) + lineSettled;

        const restoredBalance = Number((baseBalance + lineSettled).toFixed(2));
        const restoredPaid = Math.max(0, Number((basePaid - lineSettled).toFixed(2)));

        mapById.set(line.purchaseId, {
          purchaseId: line.purchaseId,
          refNo: line.refNo,
          supplierBillNumber: line.supplierBillNumber || livePur?.supplierBillNumber || undefined,
          date: line.date,
          salesPerson: line.salesPerson || 'SALES',
          type: line.type || 'PR',
          storeId: line.storeId || erpStore.getBranchName(targetBr),
          particulars: line.particulars,
          lpoNo: line.lpoNo || '',
          invoiceAmount: line.invoiceAmount,
          paidBefore: restoredPaid,
          balance: restoredBalance,
          discount: Number(line.discount || 0),
          clearingAmt: Number(line.clearingAmt || 0),
          pay: Number(line.clearingAmt || 0) > 0 || Number(line.discount || 0) > 0,
        });
      }
    }

    return Array.from(mapById.values()).sort((a, b) => {
      const d = (a.date || '').localeCompare(b.date || '');
      if (d !== 0) return d;
      return (a.refNo || '').localeCompare(b.refNo || '');
    });
  };

  const loadVoucherIntoForm = (pv: PaymentVoucher, targetMode: 'view' | 'edit' = 'view') => {
    setSelectedVoucherId(pv.id);
    setMode(targetMode);
    setBranchId(pv.branchId || defaultBranchId);
    setSupplierId(pv.supplierId);
    const pType = inferVoucherPayType(pv);
    setVoucherPayType(pType);
    setCashBankAccount(pv.cashOrBankAccount || CASH_BANK_ACCOUNTS[pType][0]);
    const seq = pv.sequenceNo || 0;
    setSequenceNo(seq);
    setPvRefNo(pv.pvRefNo || pv.pvNumber);
    setPvIdNo(pv.pvIdNo || String(seq || pv.pvNumber));
    setMpvNo(pv.mpvNo || pv.transactionReference || '');
    setPvDate(pv.date || getQatarTodayYmd());
    setBeingFor(pv.beingFor || pv.remarks || 'SUPPLIER BILL SETTLEMENT');
    setDiscountAccount(pv.discountAccount || '');
    setDiscountDetails(pv.discountDetails || '');
    setPreparedBy(pv.preparedBy || pv.createdBy || currentUser.name);
    setJobNo(pv.jobNo || '');
    setCostCenter(pv.costCenter || '');
    setCategory(pv.category || 'Supplier Payment');
    setSubCategory(pv.subCategory || '');
    setIsAdvancePv(Boolean(pv.isAdvancePv));
    setVoucherStatus(pv.status || 'posted');
    setManualAmount(String(Number(pv.amount || 0).toFixed(2)));
    setAutoAllocateInput('');
    setEditAuditReason('');

    if (targetMode === 'view') {
      const savedRows: InvoiceClearRow[] = (pv.clearedInvoices || []).map((c) => {
        const remAfter = Number(
          c.remainingAfter ?? Math.max(0, Number(c.balanceBefore || 0) - Number(c.clearingAmt || 0) - Number(c.discount || 0))
        );
        return {
          purchaseId: c.purchaseId,
          refNo: c.refNo,
          supplierBillNumber: c.supplierBillNumber,
          date: c.date,
          salesPerson: c.salesPerson || 'SALES',
          type: c.type || 'PR',
          storeId: c.storeId || pv.branchName || erpStore.getBranchName(pv.branchId),
          particulars: c.particulars,
          lpoNo: c.lpoNo || '',
          invoiceAmount: Number(c.invoiceAmount || 0),
          paidBefore: Number(c.paidBefore || 0),
          balance: Number(c.balanceBefore || 0),
          discount: Number(c.discount || 0),
          clearingAmt: Number(c.clearingAmt || 0),
          remainingAfterView: remAfter,
          pay: Number(c.clearingAmt || 0) > 0,
        };
      });
      setInvoiceRows(savedRows);
    } else {
      setInvoiceRows(
        buildPendingRowsForSupplier(pv.supplierId, pv.branchId || defaultBranchId, pv.clearedInvoices)
      );
    }
    if (targetMode === 'edit') {
      pendingInitialCaptureRef.current = true;
    } else {
      initialVoucherSnapshotRef.current = null;
      pendingInitialCaptureRef.current = false;
    }
    setFeedback(null);
  };

  const handleStartNew = (overrideBranchId?: string) => {
    if (!canCreateVoucher) {
      setFeedback({ type: 'err', text: 'Supervisor is Read-Only and cannot create payment vouchers.' });
      return;
    }
    const br = lockedBranchId || overrideBranchId || resolveActiveBranch();
    const generated = erpStore.generateBranchPaymentVoucherNumber(br);
    const scopedSupps = erpStore.getBranchSuppliers(br);
    // Pick first supplier with pending bills in this branch if available, otherwise first branch supplier
    const supplierWithPending = scopedSupps.find(
      (s) => erpStore.getSupplierPendingPurchases(s.id, br).length > 0
    );
    const firstSuppId = supplierWithPending?.id || scopedSupps[0]?.id || '';

    setSelectedVoucherId(null);
    setMode('new');
    setBranchId(br);
    setSupplierId(firstSuppId);
    setVoucherPayType('cash');
    setCashBankAccount('MAIN CASH');
    setSequenceNo(generated.sequenceNo);
    setPvRefNo(generated.pvNumber);
    setPvIdNo(String(generated.sequenceNo));
    setMpvNo('');
    setPvDate(getQatarTodayYmd());
    setBeingFor('SUPPLIER BILL SETTLEMENT');
    setDiscountAccount('');
    setDiscountDetails('');
    setPreparedBy(currentUser.name);
    setJobNo('');
    setCostCenter('');
    setCategory('Supplier Payment');
    setSubCategory('');
    setIsAdvancePv(false);
    setVoucherStatus('unposted');
    setManualAmount('0.00');
    setAutoAllocateInput('');
    setEditAuditReason('');
    setInvoiceRows(firstSuppId ? buildPendingRowsForSupplier(firstSuppId, br) : []);
    pendingInitialCaptureRef.current = true;
    setFeedback(null);
    setTimeout(() => supplierSelectRef.current?.focus(), 40);
  };

  // Load initial voucher in strict Read-Only / View-Only mode on mount (never auto-enter edit/new)
  useEffect(() => {
    if (allVouchers.length > 0 && selectedVoucherId) {
      const found = allVouchers.find((v) => v.id === selectedVoucherId);
      if (found) {
        loadVoucherIntoForm(found, 'view');
        return;
      }
    }
    setMode('view');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dynamically react when the user switches the active ERP branch in the top header (all current & future branches)
  useEffect(() => {
    if (prevActiveBranchRef.current === erpStore.activeBranchId) return;
    prevActiveBranchRef.current = erpStore.activeBranchId;

    const nextBr = resolveActiveBranch();
    setFilterBranchId(isAdmin ? (erpStore.activeBranchId === 'ALL' ? 'ALL' : nextBr) : nextBr);
    setFilterSuppId('ALL');

    if (mode === 'new') {
      handleStartNew(nextBr);
    } else if (mode === 'view') {
      const branchVouchers = allVouchers.filter((v) =>
        erpStore.activeBranchId === 'ALL' && isAdmin ? true : erpStore.isSameBranch(v.branchId, nextBr)
      );
      if (branchVouchers.length > 0) {
        loadVoucherIntoForm(branchVouchers[0], 'view');
      } else {
        // Stay strictly in Read-Only / View-Only mode until user presses F5
        const generated = erpStore.generateBranchPaymentVoucherNumber(nextBr);
        setBranchId(nextBr);
        setSelectedVoucherId(null);
        setSupplierId('');
        setSequenceNo(generated.sequenceNo);
        setPvRefNo(generated.pvNumber);
        setPvIdNo(String(generated.sequenceNo));
        setMpvNo('');
        setManualAmount('0.00');
        setInvoiceRows([]);
        setVoucherStatus('unposted');
        setMode('view');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [erpStore.activeBranchId]);

  // Filtered Sidebar Vouchers
  const filteredVouchers = useMemo(() => {
    const pvQ = findPvNo.trim().toLowerCase();
    const mpvQ = findMpvNo.trim().toLowerCase();
    return allVouchers.filter((v) => {
      if (filterSuppId !== 'ALL' && v.supplierId !== filterSuppId) return false;
      if (filterBranchId !== 'ALL' && !erpStore.isSameBranch(v.branchId, filterBranchId)) return false;
      const pType = inferVoucherPayType(v);
      if (!payTypeFilter[pType]) return false;
      if (pvQ) {
        const hay = `${v.pvNumber} ${v.pvRefNo || ''} ${v.sequenceNo || ''} ${v.pvIdNo || ''}`.toLowerCase();
        if (!hay.includes(pvQ)) return false;
      }
      if (mpvQ) {
        const hay = `${v.mpvNo || ''} ${v.transactionReference || ''}`.toLowerCase();
        if (!hay.includes(mpvQ)) return false;
      }
      return true;
    });
  }, [allVouchers, filterSuppId, filterBranchId, payTypeFilter, findPvNo, findMpvNo]);

  const currentVoucherSnapshot = useMemo(
    () => ({
      branchId,
      supplierId,
      voucherPayType,
      cashBankAccount,
      pvRefNo: pvRefNo.trim(),
      sequenceNo,
      pvIdNo: pvIdNo.trim(),
      mpvNo: mpvNo.trim(),
      pvDate,
      beingFor: beingFor.trim(),
      discountAccount,
      discountDetails: discountDetails.trim(),
      preparedBy: preparedBy.trim(),
      jobNo: jobNo.trim(),
      costCenter: costCenter.trim(),
      category,
      subCategory,
      isAdvancePv,
      manualAmount: Number(manualAmount) || 0,
      autoAllocateInput: autoAllocateInput.trim(),
      editAuditReason: editAuditReason.trim(),
      allocations: invoiceRows.map((r) => `${r.purchaseId}:${r.pay ? 1 : 0}:${r.clearingAmt}:${r.discount}`).join('|'),
    }),
    [
      branchId,
      supplierId,
      voucherPayType,
      cashBankAccount,
      pvRefNo,
      sequenceNo,
      pvIdNo,
      mpvNo,
      pvDate,
      beingFor,
      discountAccount,
      discountDetails,
      preparedBy,
      jobNo,
      costCenter,
      category,
      subCategory,
      isAdvancePv,
      manualAmount,
      autoAllocateInput,
      editAuditReason,
      invoiceRows,
    ]
  );

  useEffect(() => {
    if (mode !== 'view' && pendingInitialCaptureRef.current) {
      initialVoucherSnapshotRef.current = currentVoucherSnapshot;
      pendingInitialCaptureRef.current = false;
    }
  }, [mode, currentVoucherSnapshot]);

  const isVoucherDirty = useMemo(() => {
    if (mode === 'view') return false;
    if (!initialVoucherSnapshotRef.current) return false;
    return hasFormSnapshotChanged(currentVoucherSnapshot, initialVoucherSnapshotRef.current);
  }, [mode, currentVoucherSnapshot]);

  const isAdminEditModalDirty = adminEditAuthOpen && Boolean(adminEditPassword.trim() || adminEditReasonInput.trim());
  const isDeleteModalDirty = deleteConfirmOpen && Boolean(deleteReason.trim());

  const { requestClose: requestCloseAdminEditAuth } = useDirtyCloseGuard({
    isOpen: adminEditAuthOpen && canEditSavedVoucher,
    isDirty: isAdminEditModalDirty,
    onClose: () => {
      if (!adminEditBusy) setAdminEditAuthOpen(false);
    },
  });

  const { requestClose: requestCloseDeleteConfirm } = useDirtyCloseGuard({
    isOpen: deleteConfirmOpen && canEditSavedVoucher,
    isDirty: isDeleteModalDirty,
    onClose: () => setDeleteConfirmOpen(false),
  });

  // Report true dirty state to App.tsx so clean Back/Close exits immediately and dirty prompts "Do you want to cancel?"
  useEffect(() => {
    onDirtyChange?.(isVoucherDirty || isAdminEditModalDirty || isDeleteModalDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isVoucherDirty, isAdminEditModalDirty, isDeleteModalDirty, onDirtyChange]);

  // Countdown lockout timer while Admin F2 Edit password modal is open
  useEffect(() => {
    if (!adminEditAuthOpen) return;
    const tick = () => {
      const st = checkAdminConfirmLockout();
      setAdminEditLockSeconds(st.locked ? st.remainingSeconds : 0);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [adminEditAuthOpen]);

  // Guard selecting another voucher from Left History ONLY when active session has unsaved changes
  const handleSelectHistoryVoucher = (v: PaymentVoucher) => {
    if (mode !== 'view' && isVoucherDirty) {
      setPendingVoucherSwitch(v);
      return;
    }
    loadVoucherIntoForm(v, 'view');
  };

  // Preserve exact scroll position and clicked row focus in Left Payment Voucher History
  const historyListRestore = useListFocusScrollRestore({
    viewKey: buildBranchViewKey(filterBranchId || branchId, 'payment_voucher_history'),
    items: filteredVouchers,
    getItemKey: (v) => v.id,
    containerRef: historyScrollRef,
    controlledSelectedKey: selectedVoucherId,
    onSelectedKeyChange: (key) => {
      if (!key) return;
      const v = filteredVouchers.find((item) => item.id === key);
      if (v && v.id !== selectedVoucherId) handleSelectHistoryVoucher(v);
    },
    onActivateItem: (v) => handleSelectHistoryVoucher(v),
    isOverlayOpen: Boolean(printModalVoucher || adminEditAuthOpen || deleteConfirmOpen),
  });

  // Derived Totals from Invoice Clearing Grid
  const gridTotals = useMemo(() => {
    let totalInvoice = 0;
    let totalPaid = 0;
    let totalBalance = 0;
    let totalDiscount = 0;
    let totalClearing = 0;
    let totalRemainingAfter = 0;
    let selectedBillCount = 0;
    let clearedFullCount = 0;
    let partialCount = 0;

    for (const r of invoiceRows) {
      const orig = Number(r.invoiceAmount || 0);
      const paidBefore = Number(r.paidBefore || 0);
      const bal = Number(r.balance || 0);
      const disc = Number(r.discount || 0);
      const clr = Number(r.clearingAmt || 0);
      const remAfter =
        mode === 'view' && r.remainingAfterView !== undefined
          ? Number(r.remainingAfterView)
          : Math.max(0, Number((bal - clr - disc).toFixed(2)));

      totalInvoice += orig;
      totalPaid += paidBefore;
      totalBalance += bal;
      totalDiscount += disc;
      totalClearing += clr;
      totalRemainingAfter += remAfter;

      if (clr > 0 || disc > 0) {
        selectedBillCount += 1;
        if (remAfter <= 0.005) clearedFullCount += 1;
        else partialCount += 1;
      }
    }

    return {
      totalInvoice: Number(totalInvoice.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalBalance: Number(totalBalance.toFixed(2)),
      totalDiscount: Number(totalDiscount.toFixed(2)),
      totalClearing: Number(totalClearing.toFixed(2)),
      totalRemainingAfter: Number(totalRemainingAfter.toFixed(2)),
      selectedBillCount,
      clearedFullCount,
      partialCount,
    };
  }, [invoiceRows, mode]);

  const effectiveAmount = useMemo(() => {
    if (mode === 'view') {
      return Number(manualAmount) || gridTotals.totalClearing || 0;
    }
    if (isAdvancePv || invoiceRows.length === 0) {
      return Math.max(0, Number(manualAmount) || 0);
    }
    const manualNum = Math.max(0, Number(manualAmount) || 0);
    if (manualNum > 0) {
      return Number(Math.max(gridTotals.totalClearing, manualNum).toFixed(2));
    }
    return gridTotals.totalClearing;
  }, [mode, isAdvancePv, invoiceRows.length, gridTotals.totalClearing, manualAmount]);

  const manualExcessAmount = useMemo(() => {
    if (mode === 'view' || isAdvancePv || invoiceRows.length === 0) return 0;
    const diff = Number((effectiveAmount - gridTotals.totalClearing).toFixed(2));
    return diff > 0.005 ? diff : 0;
  }, [mode, isAdvancePv, invoiceRows.length, effectiveAmount, gridTotals.totalClearing]);

  const unallocatedAmountDiff = useMemo(() => {
    if (isAdvancePv || mode === 'view') return 0;
    const typed = Number(autoAllocateInput) || 0;
    if (typed <= 0) return 0;
    return Number((typed - gridTotals.totalClearing).toFixed(2));
  }, [isAdvancePv, mode, autoAllocateInput, gridTotals.totalClearing]);

  const selectedSupplier = useMemo(
    () =>
      branchSuppliers.find((s) => s.id === supplierId) ||
      erpStore.parties.find((s) => s.id === supplierId),
    [branchSuppliers, supplierId]
  );

  const liveSupplierBalance = useMemo(() => {
    if (!supplierId) return 0;
    return erpStore.getBranchPartyBalance(supplierId, branchId);
  }, [supplierId, branchId, allVouchers, erpStore.storeVersion]);

  const liveCashBankBalance = useMemo(() => {
    return erpStore.getCashBankAccountBalance(cashBankAccount, branchId);
  }, [cashBankAccount, branchId, allVouchers, erpStore.storeVersion]);

  const activeBranchInfo = useMemo(() => erpStore.getBranchSnapshot(branchId), [branchId, erpStore.branches]);

  const handleSupplierChange = (newSuppId: string) => {
    setSupplierId(newSuppId);
    if (mode !== 'view') {
      const rows = buildPendingRowsForSupplier(newSuppId, branchId);
      setInvoiceRows(rows);
      setAutoAllocateInput('');
      if (!isAdvancePv) {
        setManualAmount('0.00');
      }
    }
  };

  const handleBranchChange = (newBranchId: string) => {
    if (!isAdmin || mode === 'edit') return;
    setBranchId(newBranchId);
    if (mode === 'new') {
      const generated = erpStore.generateBranchPaymentVoucherNumber(newBranchId);
      setSequenceNo(generated.sequenceNo);
      setPvRefNo(generated.pvNumber);
      setPvIdNo(String(generated.sequenceNo));
      const nextSupps = erpStore.getBranchSuppliers(newBranchId);
      const stillValid = nextSupps.some((s) => s.id === supplierId);
      const nextSuppId = stillValid
        ? supplierId
        : nextSupps.find((s) => erpStore.getSupplierPendingPurchases(s.id, newBranchId).length > 0)?.id ||
          nextSupps[0]?.id ||
          '';
      setSupplierId(nextSuppId);
      setInvoiceRows(nextSuppId ? buildPendingRowsForSupplier(nextSuppId, newBranchId) : []);
      setAutoAllocateInput('');
      if (!isAdvancePv) setManualAmount('0.00');
    }
  };

  const handlePayTypeChange = (nextType: VoucherPaymentType) => {
    setVoucherPayType(nextType);
    const presets = CASH_BANK_ACCOUNTS[nextType];
    if (presets && presets.length > 0) {
      setCashBankAccount(presets[0]);
    }
  };

  const toggleRowPay = (purchaseId: string, checked: boolean) => {
    if (isLocked || isAdvancePv) return;
    setInvoiceRows((prev) => {
      const next = prev.map((r) => {
        if (r.purchaseId !== purchaseId) return r;
        const clearing = checked ? Math.max(0, Number((r.balance - r.discount).toFixed(2))) : 0;
        return { ...r, pay: checked, clearingAmt: clearing };
      });
      const sum = next.reduce((acc, x) => acc + Number(x.clearingAmt || 0), 0);
      setManualAmount(sum.toFixed(2));
      return next;
    });
  };

  const updateRowDiscount = (purchaseId: string, rawVal: string) => {
    if (isLocked || isAdvancePv) return;
    const disc = Math.max(0, Number(rawVal) || 0);
    setInvoiceRows((prev) => {
      const next = prev.map((r) => {
        if (r.purchaseId !== purchaseId) return r;
        const clampedDisc = Math.min(r.balance, disc);
        const maxClearing = Math.max(0, Number((r.balance - clampedDisc).toFixed(2)));
        const clearing = r.pay ? maxClearing : Math.min(r.clearingAmt, maxClearing);
        return { ...r, discount: clampedDisc, clearingAmt: clearing, pay: clearing > 0 || clampedDisc > 0 };
      });
      const sum = next.reduce((acc, x) => acc + Number(x.clearingAmt || 0), 0);
      setManualAmount(sum.toFixed(2));
      return next;
    });
  };

  const updateRowClearing = (purchaseId: string, rawVal: string) => {
    if (isLocked || isAdvancePv) return;
    const val = Math.max(0, Number(rawVal) || 0);
    setInvoiceRows((prev) => {
      const next = prev.map((r) => {
        if (r.purchaseId !== purchaseId) return r;
        const maxClear = Math.max(0, Number((r.balance - r.discount).toFixed(2)));
        const clamped = Math.min(maxClear, Number(val.toFixed(2)));
        return { ...r, clearingAmt: clamped, pay: clamped > 0 };
      });
      const sum = next.reduce((acc, x) => acc + Number(x.clearingAmt || 0), 0);
      setManualAmount(sum.toFixed(2));
      return next;
    });
  };

  // Manual per-bill up/down nudge when partial/manual matching is required
  const nudgeRowClearing = (purchaseId: string, delta: number) => {
    if (isLocked || isAdvancePv) return;
    setInvoiceRows((prev) => {
      const next = prev.map((r) => {
        if (r.purchaseId !== purchaseId) return r;
        const maxClear = Math.max(0, Number((r.balance - r.discount).toFixed(2)));
        const target = Math.max(0, Math.min(maxClear, Number((Number(r.clearingAmt || 0) + delta).toFixed(2))));
        return { ...r, clearingAmt: target, pay: target > 0 };
      });
      const sum = next.reduce((acc, x) => acc + Number(x.clearingAmt || 0), 0);
      setManualAmount(sum.toFixed(2));
      return next;
    });
  };

  // Manual Total Paid adjustment (up or down): distributes cleanly across pending bills in Bill-Wise mode
  const applyManualTotalAmount = (targetAmt: number, rawInputText?: string) => {
    if (isLocked) return;
    const cleanAmt = Math.max(0, Number(Number(targetAmt || 0).toFixed(2)));
    setManualAmount(rawInputText !== undefined ? rawInputText : cleanAmt.toFixed(2));

    if (isAdvancePv || invoiceRows.length === 0) return;

    const checkedRows = invoiceRows.filter((r) => r.pay);
    const checkedCapacity = checkedRows.reduce(
      (sum, r) => sum + Math.max(0, Number((r.balance - r.discount).toFixed(2))),
      0
    );
    // Keep within checked bills when adjusting down/within them; expand across all pending bills if adjusting upward
    const restrictToChecked = checkedRows.length > 0 && cleanAmt <= checkedCapacity + 0.005;

    let remainingPool = cleanAmt;
    const next = invoiceRows.map((r) => {
      const eligible = !restrictToChecked || r.pay;
      if (!eligible || remainingPool <= 0.005) {
        return { ...r, clearingAmt: 0, pay: false };
      }
      const maxForBill = Math.max(0, Number((r.balance - r.discount).toFixed(2)));
      const payNow = Math.min(maxForBill, Number(remainingPool.toFixed(2)));
      remainingPool = Math.max(0, Number((remainingPool - payNow).toFixed(2)));
      return { ...r, clearingAmt: payNow, pay: payNow > 0 };
    });
    setInvoiceRows(next);
  };

  const handleManualTotalInputChange = (rawVal: string) => {
    if (isLocked) return;
    const parsed = Math.max(0, Number(rawVal) || 0);
    applyManualTotalAmount(parsed, rawVal);
  };

  const nudgeManualTotal = (delta: number) => {
    if (isLocked) return;
    const nextAmt = Math.max(0, Number((effectiveAmount + delta).toFixed(2)));
    applyManualTotalAmount(nextAmt);
  };

  // Auto-allocate entered payment amount bill-by-bill (oldest first across checked bills, or across all pending bills if none checked)
  const handleAutoAllocateAmount = () => {
    if (isLocked || isAdvancePv) return;
    const targetAmt = Math.max(0, Number(autoAllocateInput) || 0);
    if (targetAmt <= 0) {
      setFeedback({ type: 'err', text: 'Enter a payment amount greater than 0 to auto-allocate across pending bills.' });
      return;
    }
    if (invoiceRows.length === 0) {
      setFeedback({ type: 'err', text: 'No pending bills available for auto-allocation.' });
      return;
    }

    const hasExplicitSelection = invoiceRows.some((r) => r.pay);
    let remainingPool = targetAmt;
    let allocatedCount = 0;

    const next = invoiceRows.map((r) => {
      const eligible = !hasExplicitSelection || r.pay;
      if (!eligible || remainingPool <= 0.005) {
        return { ...r, clearingAmt: 0, pay: false };
      }
      const maxForBill = Math.max(0, Number((r.balance - r.discount).toFixed(2)));
      const payNow = Math.min(maxForBill, Number(remainingPool.toFixed(2)));
      remainingPool = Math.max(0, Number((remainingPool - payNow).toFixed(2)));
      if (payNow > 0) allocatedCount += 1;
      return { ...r, clearingAmt: payNow, pay: payNow > 0 };
    });

    const totalAllocated = next.reduce((acc, x) => acc + Number(x.clearingAmt || 0), 0);
    setInvoiceRows(next);
    setManualAmount(totalAllocated.toFixed(2));

    if (remainingPool > 0.005) {
      setFeedback({
        type: 'ok',
        text: `Allocated QAR ${totalAllocated.toFixed(2)} across ${allocatedCount} bill(s). QAR ${remainingPool.toFixed(2)} exceeded total pending due of selected bills.`,
      });
    } else {
      setFeedback({
        type: 'ok',
        text: `Auto-allocated QAR ${totalAllocated.toFixed(2)} across ${allocatedCount} bill(s) (oldest bill first).`,
      });
    }
  };

  const handleToggleAdvanceMode = () => {
    if (isLocked) return;
    const nextAdvance = !isAdvancePv;
    setIsAdvancePv(nextAdvance);
    setAutoAllocateInput('');
    if (nextAdvance) {
      setInvoiceRows((prev) => prev.map((r) => ({ ...r, pay: false, clearingAmt: 0, discount: 0 })));
    } else if (supplierId) {
      const rows = buildPendingRowsForSupplier(supplierId, branchId);
      setInvoiceRows(rows);
      setManualAmount('0.00');
    }
  };

  // F3 Undo: if clean, return immediately without popup; if dirty, show "Do you want to cancel?"
  const requestUndoCancel = () => {
    if (mode === 'view') {
      setFeedback(null);
      return;
    }
    if (!isVoucherDirty) {
      executeUndoCancel();
      return;
    }
    setUndoConfirmOpen(true);
  };

  const executeUndoCancel = () => {
    setUndoConfirmOpen(false);
    if (mode === 'view') {
      setFeedback(null);
      return;
    }
    if (selectedVoucherId) {
      const found = allVouchers.find((v) => v.id === selectedVoucherId);
      if (found) {
        loadVoucherIntoForm(found, 'view');
        setFeedback({ type: 'ok', text: `Undo confirmed (F3) — restored ${found.pvNumber} in Read-Only mode.` });
        return;
      }
    }
    const brFirst =
      allVouchers.find((v) => erpStore.isSameBranch(v.branchId, branchId)) ||
      (isAdmin && filterBranchId === 'ALL' ? allVouchers[0] : undefined);
    if (brFirst) {
      loadVoucherIntoForm(brFirst, 'view');
      setFeedback({ type: 'ok', text: `Undo confirmed (F3) — returned to ${brFirst.pvNumber} in Read-Only mode.` });
    } else {
      const generated = erpStore.generateBranchPaymentVoucherNumber(branchId);
      setSelectedVoucherId(null);
      setMode('view');
      setSupplierId('');
      setSequenceNo(generated.sequenceNo);
      setPvRefNo(generated.pvNumber);
      setPvIdNo(String(generated.sequenceNo));
      setMpvNo('');
      setManualAmount('0.00');
      setAutoAllocateInput('');
      setInvoiceRows([]);
      setVoucherStatus('unposted');
      setFeedback({ type: 'ok', text: 'Undo confirmed (F3) — changes discarded and returned to Read-Only mode.' });
    }
  };

  const handleSaveOrPost = (targetStatus: 'posted' | 'unposted') => {
    setFeedback(null);
    if (!canCreateVoucher) {
      setFeedback({ type: 'err', text: 'Supervisor is strictly Read-Only.' });
      return;
    }
    if (mode === 'view') {
      setFeedback({
        type: 'err',
        text: 'Voucher is in Read-Only / View-Only mode. Press F5 to unlock a new working voucher (or Admin F2 Edit to modify a saved voucher).',
      });
      return;
    }
    if (mode === 'edit' && !canEditSavedVoucher) {
      setFeedback({
        type: 'err',
        text: 'Admin Only: Editing or modifying saved payment vouchers is restricted to Administrators.',
      });
      return;
    }
    const supplier = selectedSupplier;
    if (!supplier) {
      setFeedback({ type: 'err', text: 'Select a Supplier (Debit A/C) for this branch first.' });
      return;
    }

    // Enforce bill-wise settlement whenever pending bills exist and not in Advance PV mode
    if (!isAdvancePv && invoiceRows.length > 0 && gridTotals.totalClearing <= 0 && gridTotals.totalDiscount <= 0) {
      setFeedback({
        type: 'err',
        text: 'Bill-wise settlement required: Select 1 or more pending bills (or adjust Total Paid / use Auto-Allocate) to deduct against specific bills, or switch to Advance PV for on-account payment.',
      });
      return;
    }

    const finalAmt = Number(effectiveAmount.toFixed(2));
    if (finalAmt <= 0) {
      setFeedback({
        type: 'err',
        text: isAdvancePv
          ? 'Enter a valid Advance Payment Amount greater than 0.'
          : 'Select at least one pending purchase bill and enter Pay Now (Clearing AMT) greater than 0.',
      });
      return;
    }

    const clearedInvoices: PaymentVoucherClearedInvoice[] = isAdvancePv
      ? []
      : invoiceRows
          .filter((r) => r.clearingAmt > 0 || r.discount > 0)
          .map((r) => {
            const remAfter = Math.max(0, Number((r.balance - r.clearingAmt - r.discount).toFixed(2)));
            return {
              purchaseId: r.purchaseId,
              refNo: r.refNo,
              supplierBillNumber: r.supplierBillNumber,
              date: r.date,
              salesPerson: r.salesPerson,
              type: r.type,
              storeId: r.storeId,
              particulars: r.particulars,
              lpoNo: r.lpoNo || undefined,
              invoiceAmount: r.invoiceAmount,
              paidBefore: r.paidBefore,
              balanceBefore: r.balance,
              discount: Number(r.discount || 0),
              clearingAmt: Number(r.clearingAmt || 0),
              remainingAfter: remAfter,
              statusAfter: remAfter <= 0.005 ? 'paid' : 'partially_paid',
            };
          });

    const fallbackGenerated = erpStore.generateBranchPaymentVoucherNumber(branchId, sequenceNo);
    const resolvedPvRef = pvRefNo.trim() || fallbackGenerated.pvNumber;

    const payload = {
      branchId,
      date: pvDate,
      supplierId: supplier.id,
      supplierName: supplier.name,
      pvRefNo: resolvedPvRef,
      sequenceNo: sequenceNo || fallbackGenerated.sequenceNo,
      pvIdNo: pvIdNo.trim() || String(sequenceNo || fallbackGenerated.sequenceNo),
      mpvNo: mpvNo.trim() || undefined,
      purchaseReference: clearedInvoices.map((c) => c.refNo).join(', '),
      amount: finalAmt,
      totalDiscount: isAdvancePv ? 0 : gridTotals.totalDiscount,
      paymentMode: mapVoucherPayTypeToMethod(voucherPayType),
      voucherPaymentType: voucherPayType,
      cashOrBankAccount: cashBankAccount.trim() || CASH_BANK_ACCOUNTS[voucherPayType][0],
      transactionReference: mpvNo.trim() || undefined,
      beingFor: beingFor.trim() || 'SUPPLIER BILL SETTLEMENT',
      discountAccount: discountAccount || undefined,
      discountDetails: discountDetails.trim() || undefined,
      preparedBy: preparedBy.trim() || currentUser.name,
      jobNo: jobNo.trim() || undefined,
      costCenter: costCenter.trim() || undefined,
      category: category || undefined,
      subCategory: subCategory || undefined,
      isAdvancePv,
      status: targetStatus,
      clearedInvoices,
      remarks: beingFor.trim() || 'SUPPLIER BILL SETTLEMENT',
      createdBy: preparedBy.trim() || currentUser.name,
    };

    try {
      let saved: PaymentVoucher;
      if (mode === 'edit' && selectedVoucherId) {
        saved = erpStore.updatePaymentVoucher(
          selectedVoucherId,
          payload,
          currentUser.name,
          currentUser.role,
          editAuditReason.trim() || 'Edited by Admin via F2 Edit',
          currentUser.id
        );
      } else {
        saved = erpStore.createPaymentVoucher(
          {
            ...payload,
            pvNumber: resolvedPvRef,
          },
          currentUser.name,
          currentUser.role
        );
      }
      loadVoucherIntoForm(saved, 'view');
      const billCount = saved.clearedInvoices?.length || 0;
      const clearedCount = (saved.clearedInvoices || []).filter((b) => Number(b.remainingAfter || 0) <= 0.005).length;
      const partialCount = billCount - clearedCount;
      setFeedback({
        type: 'ok',
        text: `${saved.pvNumber} ${targetStatus === 'posted' ? 'POSTED' : 'SAVED AS DRAFT'} — QAR ${saved.amount.toFixed(2)} (${saved.supplierName})${
          billCount > 0 ? ` · ${billCount} Bill(s): ${clearedCount} Cleared, ${partialCount} Partial` : ''
        }.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save payment voucher.' });
    }
  };

  const handleEditCurrent = () => {
    if (isReadOnlyRole) {
      setFeedback({ type: 'err', text: 'Supervisor is Read-Only and cannot edit payment vouchers.' });
      return;
    }
    if (!canEditSavedVoucher) {
      setFeedback({
        type: 'err',
        text: 'Admin Only: Editing or modifying saved/posted payment vouchers requires Administrator role and password verification.',
      });
      return;
    }
    if (!selectedVoucherId) {
      setFeedback({
        type: 'err',
        text: 'Select an existing saved payment voucher from the left Payment Voucher History first, or press F5 New to create a new voucher.',
      });
      return;
    }
    const pv = allVouchers.find((v) => v.id === selectedVoucherId);
    if (!pv) return;
    // Always require Admin password verification before unlocking an existing voucher with F2
    setAdminEditPassword('');
    setAdminEditShowPassword(false);
    setAdminEditReasonInput('');
    setAdminEditError(null);
    setAdminEditBusy(false);
    setAdminEditAuthOpen(true);
  };

  const handleVerifyAdminEditPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminEditBusy || adminEditLockSeconds > 0 || !selectedVoucherId) return;
    setAdminEditError(null);
    setAdminEditBusy(true);
    try {
      const verification = await verifyAdminPasswordSecurely({
        currentUser,
        password: adminEditPassword,
        requireSuperAdmin: false,
        resolveLatestAdminRecord: (uid) => erpStore.employees.find((emp) => emp.id === uid),
      });
      if (!verification.verified) {
        setAdminEditError(verification.error || 'Admin password verification failed.');
        if (verification.locked && verification.remainingSeconds) {
          setAdminEditLockSeconds(verification.remainingSeconds);
        }
        return;
      }
      const pv = allVouchers.find((v) => v.id === selectedVoucherId);
      if (pv) {
        loadVoucherIntoForm(pv, 'edit');
        setEditAuditReason(adminEditReasonInput.trim());
        setAdminEditAuthOpen(false);
        setAdminEditPassword('');
        setFeedback({
          type: 'ok',
          text: `Admin password verified — unlocked ${pv.pvNumber} for editing. Adjust bills/amounts and press F9 Post to commit, or F3 Undo to cancel.`,
        });
      } else {
        setAdminEditAuthOpen(false);
      }
    } catch (err: any) {
      setAdminEditError(err?.message || 'Unable to verify Admin password.');
    } finally {
      setAdminEditBusy(false);
    }
  };

  const handleConfirmDelete = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVoucherId || !canEditSavedVoucher) return;
    try {
      erpStore.softDeletePaymentVoucher(
        selectedVoucherId,
        deleteReason.trim() || 'Deleted via F8 Delete',
        currentUser.name,
        currentUser.role,
        currentUser.id
      );
      setDeleteConfirmOpen(false);
      setDeleteReason('');
      const nextList = erpStore.paymentVouchers.filter(
        (v) => !v.isDeleted && (isAdmin || erpStore.isSameBranch(v.branchId, defaultBranchId))
      );
      if (nextList.length > 0) {
        loadVoucherIntoForm(nextList[0], 'view');
      } else {
        handleStartNew();
      }
      setFeedback({ type: 'ok', text: 'Payment voucher deleted by Admin and all settled bill balances restored.' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Delete failed.' });
    }
  };

  const handleOpenPrintReceipt = () => {
    if (selectedVoucherId && mode === 'view') {
      const pv = allVouchers.find((v) => v.id === selectedVoucherId);
      if (pv) {
        setPrintModalVoucher(pv);
        return;
      }
    }
    const supp = selectedSupplier;
    if (!supp || effectiveAmount <= 0) {
      setFeedback({ type: 'err', text: 'Select a saved voucher or allocate bills/amount before printing.' });
      return;
    }
    const previewCleared: PaymentVoucherClearedInvoice[] = isAdvancePv
      ? []
      : invoiceRows
          .filter((r) => r.clearingAmt > 0 || r.discount > 0)
          .map((r) => {
            const remAfter = Math.max(0, Number((r.balance - r.clearingAmt - r.discount).toFixed(2)));
            return {
              purchaseId: r.purchaseId,
              refNo: r.refNo,
              supplierBillNumber: r.supplierBillNumber,
              date: r.date,
              salesPerson: r.salesPerson,
              type: r.type,
              storeId: r.storeId,
              particulars: r.particulars,
              lpoNo: r.lpoNo,
              invoiceAmount: r.invoiceAmount,
              paidBefore: r.paidBefore,
              balanceBefore: r.balance,
              discount: r.discount,
              clearingAmt: r.clearingAmt,
              remainingAfter: remAfter,
              statusAfter: remAfter <= 0.005 ? 'paid' : 'partially_paid',
            };
          });

    const prevBal = liveSupplierBalance;
    const remBal = Number((prevBal + effectiveAmount + (isAdvancePv ? 0 : gridTotals.totalDiscount)).toFixed(2));
    const snap = erpStore.getBranchSnapshot(branchId);
    const brCode = snap.branchCode || erpStore.getBranchVoucherCode(branchId);

    setPrintModalVoucher({
      id: selectedVoucherId || 'preview',
      pvNumber: pvRefNo || erpStore.generateBranchPaymentVoucherNumber(branchId, sequenceNo).pvNumber,
      pvRefNo,
      sequenceNo,
      pvIdNo,
      mpvNo,
      branchId,
      branchCode: brCode,
      branchShopName: snap.branchShopName,
      branchName: snap.branchName,
      branchAddress: snap.branchAddress,
      branchAddressAr: snap.branchAddressAr || undefined,
      branchPhone: snap.branchPhone,
      branchTaxInfo: snap.branchTaxInfo,
      branchSnapshot: {
        branchId,
        branchCode: brCode,
        branchName: snap.branchName,
        shopName: snap.branchShopName,
        shopNameAr: snap.branchShopNameAr || undefined,
        address: snap.branchAddress,
        addressAr: snap.branchAddressAr || undefined,
        phone: snap.branchPhone,
        taxInfo: snap.branchTaxInfo || undefined,
        capturedAt: new Date().toISOString(),
      },
      date: pvDate,
      supplierId: supp.id,
      supplierName: supp.name,
      amount: effectiveAmount,
      totalDiscount: isAdvancePv ? 0 : gridTotals.totalDiscount,
      paymentMode: mapVoucherPayTypeToMethod(voucherPayType),
      voucherPaymentType: voucherPayType,
      cashOrBankAccount: cashBankAccount,
      beingFor,
      preparedBy,
      isAdvancePv,
      status: voucherStatus,
      clearedInvoices: previewCleared,
      previousSupplierBalance: prevBal,
      remainingSupplierBalance: remBal,
      createdBy: preparedBy || currentUser.name,
      createdAt: new Date().toISOString(),
    });
  };

  // Capture-phase Keyboard Shortcuts: F5 New, F2 Edit (Admin Password Verified), F3 Undo (Confirm), F8 Delete (Admin), F9 Post, F10 Calculator ON/OFF
  // Strictly NO Escape binding to close the view or calculator
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        undoConfirmOpen ||
        deleteConfirmOpen ||
        adminEditAuthOpen ||
        Boolean(pendingVoucherSwitch) ||
        Boolean(printModalVoucher)
      ) {
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        if (mode === 'view' && canCreateVoucher) {
          handleStartNew();
        }
      } else if (e.key === 'F2') {
        e.preventDefault();
        if (mode === 'view' && canEditSavedVoucher && selectedVoucherId) {
          handleEditCurrent();
        }
      } else if (e.key === 'F3') {
        e.preventDefault();
        if (mode !== 'view') {
          requestUndoCancel();
        }
      } else if (e.key === 'F8') {
        e.preventDefault();
        e.stopPropagation();
        handleOpenPrintReceipt();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (mode !== 'view') {
          handleSaveOrPost('posted');
        } else {
          setFeedback({
            type: 'err',
            text: 'Read-Only / View-Only Mode: Press F5 New to start a voucher (or Admin F2 Edit with password) before posting with F9.',
          });
        }
      } else if (e.key === 'F10') {
        e.preventDefault();
        setShowCalculator((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const amountWordsText = useMemo(() => amountToQarWords(effectiveAmount), [effectiveAmount]);

  const currentVoucherStatusLabel =
    mode === 'new'
      ? 'NEW (F5)'
      : mode === 'edit'
      ? 'ADMIN EDIT'
      : !selectedVoucherId
      ? 'READ-ONLY'
      : voucherStatus === 'posted'
      ? 'POSTED'
      : 'SAVE DRAFT';

  const accountPresetOptions = useMemo(() => {
    const base = CASH_BANK_ACCOUNTS[voucherPayType] || ['MAIN CASH'];
    return base.includes(cashBankAccount) ? base : [cashBankAccount, ...base].filter(Boolean);
  }, [voucherPayType, cashBankAccount]);

  const currentLoadedVoucher = useMemo(
    () => (selectedVoucherId ? allVouchers.find((v) => v.id === selectedVoucherId) || null : null),
    [allVouchers, selectedVoucherId]
  );

  return (
    <div
      dir={dir}
      className="box-border flex flex-col w-full max-w-full h-full flex-1 min-h-0 bg-slate-100 dark:bg-slate-950 overflow-hidden text-[11px] select-none"
    >
      {/* TOP ACTION BAR (Unified ERP Key Colors & Strict Mode-Aware ON/OFF States) */}
      {(() => {
        const isEntryActive = mode !== 'view';
        const canF5New = canCreateVoucher && !isEntryActive;
        const canF2Edit = canEditSavedVoucher && !isEntryActive && Boolean(selectedVoucherId);
        const canF9Post = canCreateVoucher && isEntryActive && !(mode === 'edit' && !canEditSavedVoucher);
        const canF3Undo = isEntryActive;
        const canSaveDraft = canCreateVoucher && isEntryActive && !(mode === 'edit' && !canEditSavedVoucher);
        const canDeletePv = canEditSavedVoucher && !isEntryActive && Boolean(selectedVoucherId);
        const canPrintPv = Boolean(selectedVoucherId || isEntryActive);
        return (
      <div className="shrink-0 bg-slate-200 dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
            <span className="text-[10px] text-slate-500 dark:text-slate-400">Find PV:</span>
            <input
              type="text"
              value={findPvNo}
              onChange={(e) => setFindPvNo(e.target.value)}
              placeholder="PV-#"
              className="w-16 bg-transparent font-mono text-[11px] text-slate-900 dark:text-white outline-none ltr-keep"
            />
          </div>
          <div className="flex items-center gap-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
            <span className="text-[10px] text-slate-500 dark:text-slate-400">MPV:</span>
            <input
              type="text"
              value={findMpvNo}
              onChange={(e) => setFindMpvNo(e.target.value)}
              placeholder="Ref"
              className="w-16 bg-transparent font-mono text-[11px] text-slate-900 dark:text-white outline-none ltr-keep"
            />
          </div>

          <button
            type="button"
            disabled={!canF5New}
            onClick={() => handleStartNew()}
            title={canF5New ? 'Start & unlock a new Payment Voucher (F5)' : 'Entry already active — press F3 Undo first'}
            className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('f5New', canF5New)}`}
          >
            <FilePlus2 className="w-3.5 h-3.5" /> F5 New
          </button>

          {canEditSavedVoucher && (
            <button
              type="button"
              disabled={!canF2Edit}
              onClick={handleEditCurrent}
              title={canF2Edit ? 'Unlock existing payment voucher for Admin editing — requires Admin password (F2)' : 'Select a saved voucher in View-Only mode to Edit (F2)'}
              className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('f2Edit', canF2Edit)}`}
            >
              <Edit3 className="w-3.5 h-3.5" /> F2 Edit
            </button>
          )}

          {/* CORE ACTION CLUSTER: F9 Post | F3 Undo (Confirm) | F10 Calculator ON/OFF */}
          <div className="flex items-center gap-1 bg-slate-300/60 dark:bg-slate-800/80 p-0.5 rounded border border-slate-300 dark:border-slate-700">
            <button
              type="button"
              disabled={!canF9Post}
              onClick={() => handleSaveOrPost('posted')}
              title="Post & commit payment voucher (F9)"
              className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('savePost', canF9Post)}`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> F9 Post
            </button>

            <button
              type="button"
              disabled={!canF3Undo}
              onClick={requestUndoCancel}
              title={canF3Undo ? 'Undo / Cancel entry & unlock Back (F3)' : 'Active only during F5 New or F2 Edit'}
              className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('f3Undo', canF3Undo)}`}
            >
              <Undo2 className="w-3.5 h-3.5" /> F3 Undo
            </button>

            <button
              type="button"
              onClick={() => setShowCalculator((prev) => !prev)}
              title={showCalculator ? 'Turn Calculator OFF (F10)' : 'Turn Calculator ON on the right side (F10)'}
              className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition ${
                showCalculator
                  ? getErpKeyBtnClass('utility', true)
                  : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 cursor-pointer'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>F10 Calc</span>
              <span
                className={`px-1 py-0.2 rounded text-[9px] font-black uppercase ${
                  showCalculator
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {showCalculator ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={!canSaveDraft}
            onClick={() => handleSaveOrPost('unposted')}
            className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('saveDraft', canSaveDraft)}`}
            title="Save as Unposted Draft (locks back into Read-Only view)"
          >
            <Save className="w-3.5 h-3.5" /> Save Draft
          </button>

          {/* Status & View-Only Lock Indicator */}
          <div
            className={`px-2.5 py-0.5 rounded border font-semibold text-[11px] tracking-wide uppercase whitespace-nowrap shrink-0 flex items-center gap-1 ${
              currentVoucherStatusLabel === 'POSTED'
                ? 'bg-emerald-900 text-white border-emerald-700 dark:bg-emerald-800 dark:border-emerald-600'
                : currentVoucherStatusLabel === 'SAVE DRAFT'
                ? 'bg-amber-600 text-white border-amber-700'
                : currentVoucherStatusLabel === 'NEW (F5)'
                ? 'bg-blue-700 text-white border-blue-800'
                : currentVoucherStatusLabel === 'ADMIN EDIT'
                ? 'bg-rose-700 text-white border-rose-800'
                : 'bg-slate-700 text-white border-slate-800'
            }`}
          >
            {mode === 'view' && <Lock className="w-3 h-3" />}
            {currentVoucherStatusLabel}
            {mode === 'view' && ' · VIEW-ONLY'}
          </div>

          {canEditSavedVoucher && (
            <button
              type="button"
              disabled={!canDeletePv}
              onClick={() => {
                setDeleteReason('');
                setDeleteConfirmOpen(true);
              }}
              title={canDeletePv ? 'Delete saved voucher and restore bill balances' : 'Select a saved voucher in View-Only mode to Delete'}
              className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('delete', canDeletePv)}`}
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}

          <button
            type="button"
            disabled={isLocked}
            onClick={handleToggleAdvanceMode}
            className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${
              isLocked
                ? getErpKeyBtnClass('utility', false)
                : isAdvancePv
                ? 'bg-amber-600 text-white border-amber-700 cursor-pointer'
                : getErpKeyBtnClass('utility', true)
            }`}
          >
            <RefreshCw className="w-3 h-3" />
            {isAdvancePv ? 'Switch To Bill-Wise' : 'Advance PV'}
          </button>

          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${
              showFilters
                ? getErpKeyBtnClass('utility', true)
                : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 cursor-pointer'
            }`}
          >
            <Filter className="w-3 h-3" /> Filter
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canPrintPv}
            onClick={handleOpenPrintReceipt}
            title="Print Payment Voucher (F8)"
            className={`px-2.5 py-1 rounded border font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 transition ${getErpKeyBtnClass('f8Print', canPrintPv)}`}
          >
            <Printer className="w-3.5 h-3.5" /> F8 Print (A4 / Epson)
          </button>

          {onBack && (
            <button
              type="button"
              disabled={isEntryActive}
              title={isEntryActive ? ERP_ENTRY_LOCK_NOTICE : 'Close'}
              onClick={() => {
                if (isEntryActive) return;
                onBack();
              }}
              className={`px-3 py-1 rounded border font-bold whitespace-nowrap shrink-0 transition ${
                isEntryActive
                  ? ERP_BACK_LOCKED_LIGHT_CLASS
                  : 'bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 border-slate-300 dark:border-slate-600 text-rose-700 dark:text-rose-400 cursor-pointer'
              }`}
            >
              Close
            </button>
          )}
        </div>
      </div>
        );
      })()}

      {/* Feedback / Role Status Strip */}
      {(feedback || mode === 'view' || mode === 'edit' || mode === 'new') && (
        <div
          className={`shrink-0 px-3 py-1 border-b text-[11px] flex flex-wrap items-center justify-between gap-2 ${
            feedback?.type === 'err'
              ? 'bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : feedback?.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : mode === 'edit'
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : mode === 'new'
              ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-300 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200'
              : 'bg-slate-50 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <span className="flex items-start gap-1.5 min-w-0 whitespace-normal break-words leading-snug">
            {mode === 'view' && !feedback && <Lock className="w-3 h-3 text-amber-600 shrink-0 mt-0.5" />}
            {mode === 'edit' && !feedback && <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />}
            {feedback
              ? feedback.text
              : mode === 'edit'
              ? 'Admin Edit Mode (Verified): Adjust bills or manual amount, then press F9 Post (or F3 Undo with confirmation).'
              : mode === 'new'
              ? `New Voucher Active (${activeBranchInfo.branchName}) — Select pending bills or adjust amount, then press F9 Post (or F3 Undo).`
              : !selectedVoucherId
              ? `Read-Only / View-Only Mode (${activeBranchInfo.branchName}) — Press F5 New to create a Payment Voucher · F10 Calculator.`
              : voucherStatus === 'unposted'
              ? canEditSavedVoucher
                ? `Save Draft (View-Only · ${activeBranchInfo.branchName}) — Press F5 New, or F2 Edit (Admin password required) · F10 Calculator.`
                : `Save Draft (View-Only · ${activeBranchInfo.branchName}) — Press F5 New to create a new Payment Voucher · F10 Calculator.`
              : canEditSavedVoucher
              ? `Posted Voucher (View-Only · ${activeBranchInfo.branchName}) — Press F5 New, or F2 Edit (Admin password required) · F10 Calculator.`
              : `Posted Voucher (View-Only · ${activeBranchInfo.branchName}) — Press F5 New to create a payment or Print · F10 Calculator.`}
          </span>

          {mode === 'edit' && canEditSavedVoucher && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10.5px] font-semibold">Edit Audit Reason:</span>
              <input
                type="text"
                value={editAuditReason}
                onChange={(e) => setEditAuditReason(e.target.value)}
                placeholder="Reason for modifying saved voucher..."
                className="w-56 bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-700 rounded px-2 py-0.5 text-[11px] text-slate-900 dark:text-white outline-none"
              />
            </div>
          )}

          {mode === 'view' && currentLoadedVoucher?.lastEditedBy && !feedback && (
            <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
              Last Admin Edit: {currentLoadedVoucher.lastEditedBy}
              {currentLoadedVoucher.lastEditReason ? ` (${currentLoadedVoucher.lastEditReason})` : ''}
            </span>
          )}

          {feedback && (
            <button type="button" onClick={() => setFeedback(null)} className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* MAIN RESPONSIVE BODY: LEFT SIDEBAR (VOUCHER HISTORY) + SCROLLABLE CENTER WORKSPACE + RIGHT CALCULATOR DOCK */}
      <div className="flex-1 min-h-0 w-full flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {/* LEFT SIDEBAR: PAYMENT VOUCHER HISTORY */}
        {showFilters && (
          <aside
            className={`w-full shrink-0 bg-slate-50 dark:bg-slate-900 border-b lg:border-b-0 lg:border-e border-slate-300 dark:border-slate-800 flex flex-col max-h-[260px] lg:max-h-none lg:h-full lg:min-h-0 transition-[width] duration-150 ${
              showCalculator
                ? 'lg:w-[270px] xl:w-[300px] 2xl:w-[340px]'
                : 'lg:w-[300px] xl:w-[340px] 2xl:w-[380px]'
            }`}
          >
            <div className="shrink-0 px-2.5 py-1.5 border-b border-slate-300 dark:border-slate-800 bg-slate-200/80 dark:bg-slate-800/80 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                Payment Voucher History
              </span>
              <span className="font-mono text-[10.5px] font-semibold text-blue-700 dark:text-cyan-300 shrink-0">
                ({filteredVouchers.length})
              </span>
            </div>
            <div className="shrink-0 p-2 space-y-1.5 border-b border-slate-300 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900">
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-slate-700 dark:text-slate-300 w-14 shrink-0">Branch:</span>
                <select
                  value={isAdmin ? filterBranchId : defaultBranchId}
                  disabled={!isAdmin}
                  onChange={(e) => {
                    if (!isAdmin) return;
                    setFilterBranchId(e.target.value);
                    setFilterSuppId('ALL');
                  }}
                  title="Filter payment voucher history by branch"
                  className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] text-rose-800 dark:text-cyan-300 font-semibold disabled:opacity-85"
                >
                  {isAdmin && <option value="ALL">ALL BRANCHES</option>}
                  {(isAdmin
                    ? erpStore.branches.filter((b) => !b.isDeleted)
                    : erpStore.getAuthorizedBranches(currentUser)
                  ).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-semibold text-slate-700 dark:text-slate-300 w-14 shrink-0">Party:</span>
                <select
                  value={filterSuppId}
                  onChange={(e) => setFilterSuppId(e.target.value)}
                  title="Filter payment voucher history by supplier / party"
                  className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] font-medium text-slate-900 dark:text-white"
                >
                  <option value="ALL">All Parties / Suppliers</option>
                  {sidebarSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setFilterSuppId('ALL');
                  setFilterBranchId(isAdmin ? (erpStore.activeBranchId === 'ALL' ? 'ALL' : defaultBranchId) : defaultBranchId);
                  setFindPvNo('');
                  setFindMpvNo('');
                  setPayTypeFilter({ cash: true, bank: true, card: true, cheque: true, tt: true });
                }}
                className="w-full py-1 rounded bg-white dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-[10.5px] font-semibold text-slate-800 dark:text-slate-200"
              >
                Show All ({allVouchers.length})
              </button>

              {/* Payment Type Filter Checkboxes: Cs Bn Cd Cq Tt */}
              <div className="flex items-center justify-between gap-1 pt-0.5 px-0.5 text-[10.5px]">
                {(
                  [
                    { key: 'cash', label: 'Cs' },
                    { key: 'bank', label: 'Bn' },
                    { key: 'card', label: 'Cd' },
                    { key: 'cheque', label: 'Cq' },
                    { key: 'tt', label: 'Tt' },
                  ] as { key: VoucherPaymentType; label: string }[]
                ).map((item) => (
                  <label
                    key={item.key}
                    className="inline-flex items-center gap-1 cursor-pointer text-slate-800 dark:text-slate-200 font-medium"
                  >
                    <input
                      type="checkbox"
                      checked={payTypeFilter[item.key]}
                      onChange={(e) =>
                        setPayTypeFilter((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                      className="w-3 h-3 accent-blue-700"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Scrollable Left Payment Voucher History Table — Full Readable Names & Remarks */}
            <div
              ref={historyScrollRef}
              onScroll={historyListRestore.handleContainerScroll}
              onKeyDown={historyListRestore.handleListKeyDown}
              className="flex-1 min-h-0 overflow-y-auto overflow-x-auto bg-white dark:bg-slate-950"
            >
              <div className="md:hidden p-2 space-y-1.5" data-erp-mobile-pv-history="true">
                {filteredVouchers.map((v) => {
                  const isSelected = selectedVoucherId === v.id;
                  const isUnposted = (v.status || 'posted') === 'unposted';
                  const payModeLabel = inferVoucherPayType(v).toUpperCase();
                  return (
                    <div
                      key={v.id}
                      onClick={() => {
                        historyListRestore.captureItemPosition(v.id);
                        handleSelectHistoryVoucher(v);
                      }}
                      className={`p-2.5 rounded-xl border text-xs cursor-pointer ${
                        isSelected
                          ? 'bg-pink-700 text-white border-pink-700'
                          : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-pink-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold ltr-keep">{v.pvNumber}</div>
                          <div className="text-[11px] font-semibold break-words">{v.supplierName}</div>
                          <div className={`text-[10px] font-mono ${isSelected ? 'text-pink-100' : 'text-slate-500'}`}>
                            {formatDmy(v.date)} · {payModeLabel}
                          </div>
                        </div>
                        <div className="text-end shrink-0">
                          <div className="font-mono font-black ltr-keep">{formatNum(v.amount)}</div>
                          <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                            isUnposted ? 'bg-amber-100 text-amber-800' : isSelected ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {isUnposted ? 'Draft' : 'Posted'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <table className="hidden md:table w-full border-collapse text-[10.5px]">
                <thead className="sticky top-0 z-10 bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100">
                  <tr>
                    <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-left font-semibold min-w-[140px]">
                      Voucher / Supplier &amp; Remarks
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-left font-semibold whitespace-nowrap">
                      Date / Mode
                    </th>
                    <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-right font-semibold whitespace-nowrap">
                      QAR / Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVouchers.map((v) => {
                    const isSelected = selectedVoucherId === v.id;
                    const isUnposted = (v.status || 'posted') === 'unposted';
                    const billCnt = v.clearedInvoices?.length || 0;
                    const payModeLabel = inferVoucherPayType(v).toUpperCase();
                    const remarkPreview = (v.beingFor || '').trim();
                    return (
                      <tr
                        key={v.id}
                        tabIndex={0}
                        data-erp-row-key={v.id}
                        data-erp-nav-row="true"
                        onClick={() => {
                          historyListRestore.captureItemPosition(v.id);
                          handleSelectHistoryVoucher(v);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === ' ') {
                            e.preventDefault();
                            historyListRestore.captureItemPosition(v.id);
                            handleSelectHistoryVoucher(v);
                          }
                        }}
                        className={`cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                          isSelected
                            ? 'bg-slate-800 text-white dark:bg-cyan-700 dark:text-white'
                            : 'odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-950 dark:even:bg-slate-900/50 text-slate-900 dark:text-slate-100 hover:bg-sky-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 align-top">
                          <div className="font-mono font-bold leading-tight whitespace-nowrap ltr-keep">
                            {v.pvNumber}
                          </div>
                          <div
                            className={`text-[10.5px] font-semibold font-sans whitespace-normal break-words leading-snug mt-0.5 ${
                              isSelected ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {v.supplierName}
                            {billCnt > 0 ? ` (${billCnt}B)` : ''}
                          </div>
                          {remarkPreview && (
                            <div
                              className={`text-[9.5px] font-sans whitespace-normal break-words leading-tight mt-0.5 ${
                                isSelected ? 'text-slate-200' : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {remarkPreview}
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 font-mono tabular-nums whitespace-nowrap ltr-keep align-top">
                          <div>{formatDmy(v.date)}</div>
                          <div
                            className={`text-[9.5px] font-sans font-semibold mt-0.5 ${
                              isSelected ? 'text-cyan-200' : 'text-blue-700 dark:text-cyan-400'
                            }`}
                          >
                            {payModeLabel}
                          </div>
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 font-mono tabular-nums text-right whitespace-nowrap ltr-keep align-top">
                          <div className="font-bold leading-tight">{formatNum(v.amount)}</div>
                          <div className="mt-0.5">
                            <span
                              className={`inline-block px-1 py-0.5 rounded text-[8.5px] font-sans font-bold uppercase ${
                                isUnposted
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/80 dark:text-amber-200'
                                  : isSelected
                                  ? 'bg-emerald-500/30 text-emerald-100'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200'
                              }`}
                            >
                              {isUnposted ? 'Draft' : 'Posted'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredVouchers.length === 0 && (
                    <tr>
                      <td colSpan={3} className="p-4 text-center text-slate-400">
                        No vouchers found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </aside>
        )}

        {/* CENTER WORKSPACE: SMOOTH VERTICALLY SCROLLABLE FORM + BILL-BY-BILL GRID + BOTTOM TOTALS */}
        <div
          ref={workspaceScrollRef}
          className="flex-1 min-w-0 lg:min-h-0 lg:overflow-y-auto overflow-x-hidden scroll-smooth bg-slate-50 dark:bg-slate-900"
        >
          <div
            className={`min-h-full flex flex-col box-border ${
              showCalculator ? 'pb-16 lg:pb-12' : 'pb-0'
            }`}
          >
          {/* HEADER ENTRY FORM (ULTRA-COMPACT, ZERO TRUNCATION, PROPORTIONAL SCALING) */}
          <div className="shrink-0 p-2.5 border-b border-slate-300 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 space-y-2">
            <div
              className={`grid grid-cols-1 gap-2.5 ${
                showCalculator ? '2xl:grid-cols-12' : 'xl:grid-cols-12'
              }`}
            >
              {/* LEFT + CENTER HEADER FIELDS (8 cols on wide screens) */}
              <div className={`${showCalculator ? '2xl:col-span-8' : 'xl:col-span-8'} min-w-0 space-y-1.5`}>
                {/* Row 1: Debit A/C (Supplier scoped to selected branch) */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                  <label className="w-24 shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                    Debit A/C:
                  </label>
                  <select
                    ref={supplierSelectRef}
                    disabled={isLocked}
                    value={supplierId}
                    onChange={(e) => handleSupplierChange(e.target.value)}
                    title={selectedSupplier?.name || 'Select Supplier'}
                    className="flex-1 min-w-[220px] w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11.5px] font-semibold text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:opacity-95"
                  >
                    <option value="">-- Select Supplier ({activeBranchInfo.branchName}) --</option>
                    {branchSuppliers.map((s) => {
                      const pendingCount = erpStore.getSupplierPendingPurchases(s.id, branchId).length;
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name}
                          {pendingCount > 0 ? ` — (${pendingCount} pending bill${pendingCount > 1 ? 's' : ''})` : ''}
                        </option>
                      );
                    })}
                    {/* Ensure historically loaded supplier remains visible in view mode even if archived */}
                    {supplierId && !branchSuppliers.some((s) => s.id === supplierId) && selectedSupplier && (
                      <option value={selectedSupplier.id}>{selectedSupplier.name}</option>
                    )}
                  </select>
                </div>

                {/* Row 2: Payment By Radios + Cash/Bank A/C */}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="w-24 shrink-0 text-slate-700 dark:text-slate-300 font-semibold">
                    Payment by:
                  </label>
                  <div className="flex items-center gap-2.5 px-1.5 py-0.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">
                    {(
                      [
                        { id: 'cash', label: 'Cash' },
                        { id: 'bank', label: 'Bank' },
                        { id: 'card', label: 'Card' },
                        { id: 'cheque', label: 'Cheque' },
                        { id: 'tt', label: 'TT' },
                      ] as { id: VoucherPaymentType; label: string }[]
                    ).map((opt) => (
                      <label
                        key={opt.id}
                        className={`inline-flex items-center gap-1 cursor-pointer ${
                          isLocked ? 'opacity-75 cursor-default' : ''
                        }`}
                      >
                        <input
                          type="radio"
                          name="pv_payment_by"
                          disabled={isLocked}
                          checked={voucherPayType === opt.id}
                          onChange={() => handlePayTypeChange(opt.id)}
                          className="w-3 h-3 accent-blue-700"
                        />
                        <span className="text-slate-800 dark:text-slate-200">{opt.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
                    <label className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      Cash/Bank A/C:
                    </label>
                    <select
                      disabled={isLocked}
                      value={cashBankAccount}
                      onChange={(e) => setCashBankAccount(e.target.value)}
                      title={cashBankAccount}
                      className="flex-1 min-w-[160px] w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11.5px] font-semibold text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:opacity-95"
                    >
                      {accountPresetOptions.map((acc) => (
                        <option key={acc} value={acc}>
                          {acc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Row 3: PV Ref. No. | Sequence No. | PV ID No. | MPV No. | PV Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-1.5 items-center">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      PV No.:
                    </span>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={pvRefNo}
                      onChange={(e) => setPvRefNo(e.target.value)}
                      title={pvRefNo}
                      className="w-full min-w-[95px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] font-semibold text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 ltr-keep"
                    />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      Seq No.:
                    </span>
                    <input
                      type="number"
                      disabled={isLocked}
                      value={sequenceNo}
                      onChange={(e) => setSequenceNo(Number(e.target.value) || 0)}
                      className="w-full min-w-[68px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 ltr-keep"
                    />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      PV ID:
                    </span>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={pvIdNo}
                      onChange={(e) => setPvIdNo(e.target.value)}
                      className="w-full min-w-[68px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 ltr-keep"
                    />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      MPV/Ref:
                    </span>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={mpvNo}
                      onChange={(e) => setMpvNo(e.target.value)}
                      placeholder="Cheque / Ref"
                      title={mpvNo}
                      className="w-full min-w-[95px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 ltr-keep"
                    />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                      Pay Date:
                    </span>
                    <input
                      type="date"
                      disabled={isLocked}
                      value={pvDate}
                      onChange={(e) => setPvDate(e.target.value)}
                      className="w-full min-w-[112px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 font-mono text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 ltr-keep"
                    />
                  </div>
                </div>

                {/* Row 4: Being For (Narration / Remarks — full clear readability) */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                  <label className="w-24 shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                    Being For:
                  </label>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={beingFor}
                    onChange={(e) => setBeingFor(e.target.value)}
                    placeholder="Supplier bill settlement narration / remarks..."
                    title={beingFor}
                    className="flex-1 min-w-[220px] w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11.5px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900 disabled:opacity-95"
                  />
                </div>

                {/* Row 5: Discount A/C + Discount Details */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <label className="w-24 shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                      Discount A/C:
                    </label>
                    <select
                      disabled={isLocked}
                      value={discountAccount}
                      onChange={(e) => setDiscountAccount(e.target.value)}
                      className="flex-1 min-w-[140px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    >
                      {DISCOUNT_ACCOUNTS.map((d) => (
                        <option key={d || 'none'} value={d}>
                          {d || '-- None --'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <label className="shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                      Discount Details:
                    </label>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={discountDetails}
                      onChange={(e) => setDiscountDetails(e.target.value)}
                      placeholder="Optional discount remarks"
                      title={discountDetails}
                      className="flex-1 min-w-[140px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    />
                  </div>
                </div>

                {/* Live Branch-Isolated Account Balance Display — Zero Truncation */}
                <div className="bg-slate-200/75 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-slate-800 dark:text-slate-200 whitespace-normal break-words leading-snug">
                      Branch Supplier Balance —{' '}
                      <span className="font-bold text-slate-950 dark:text-white">
                        {selectedSupplier?.name || 'Supplier'}
                      </span>{' '}
                      <span className="text-[10.5px] font-medium text-slate-600 dark:text-slate-300">
                        ({activeBranchInfo.branchName})
                      </span>
                    </span>
                    <span
                      dir="ltr"
                      className={`font-mono tabular-nums font-bold whitespace-nowrap shrink-0 ${
                        liveSupplierBalance < 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      QAR {formatNum(liveSupplierBalance)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                    <span className="text-slate-800 dark:text-slate-200 whitespace-normal break-words leading-snug">
                      Branch Account Balance —{' '}
                      <span className="font-bold text-slate-950 dark:text-white">
                        {cashBankAccount || 'MAIN CASH'}
                      </span>
                    </span>
                    <span
                      dir="ltr"
                      className="font-mono tabular-nums font-bold whitespace-nowrap shrink-0 text-slate-900 dark:text-cyan-300"
                    >
                      QAR {formatNum(liveCashBankBalance)}
                    </span>
                  </div>
                </div>
              </div>

              {/* RIGHT METADATA COLUMN (4 cols on wide screens) */}
              <div className={`${showCalculator ? '2xl:col-span-4' : 'xl:col-span-4'} min-w-0 space-y-1.5`}>
                <div className="flex items-center gap-1.5">
                  <label className="w-20 shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                    Branch:
                  </label>
                  <select
                    disabled={isLocked || !isAdmin || mode === 'edit'}
                    value={isAdmin ? branchId : defaultBranchId}
                    onChange={(e) => handleBranchChange(e.target.value)}
                    title={
                      mode === 'edit'
                        ? 'Branch cannot be changed on an already-saved voucher'
                        : isAdmin
                        ? 'Select dynamic branch'
                        : 'Locked to your assigned branch'
                    }
                    className="flex-1 min-w-[180px] bg-lime-100 dark:bg-emerald-950/60 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11.5px] font-bold text-slate-950 dark:text-emerald-200 disabled:opacity-95"
                  >
                    {(isAdmin
                      ? erpStore.branches.filter((b) => !b.isDeleted)
                      : erpStore.getAuthorizedBranches(currentUser)
                    ).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.branchCode ? `(${b.branchCode})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <label className="w-20 shrink-0 text-slate-800 dark:text-slate-200 font-semibold whitespace-nowrap">
                    Prepared by:
                  </label>
                  <input
                    type="text"
                    disabled={isLocked}
                    value={preparedBy}
                    onChange={(e) => setPreparedBy(e.target.value)}
                    className="flex-1 min-w-[140px] bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] font-medium text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <label className="w-16 shrink-0 text-slate-800 dark:text-slate-200 whitespace-nowrap">Job No.:</label>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={jobNo}
                      onChange={(e) => setJobNo(e.target.value)}
                      className="w-full min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    />
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <label className="shrink-0 text-slate-800 dark:text-slate-200 whitespace-nowrap">Cost Ctr:</label>
                    <input
                      type="text"
                      disabled={isLocked}
                      value={costCenter}
                      onChange={(e) => setCostCenter(e.target.value)}
                      className="w-full min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex items-center gap-1 min-w-0">
                    <label className="w-16 shrink-0 text-slate-800 dark:text-slate-200 whitespace-nowrap">Catg:</label>
                    <select
                      disabled={isLocked}
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    >
                      {VOUCHER_CATEGORIES.map((c) => (
                        <option key={c || 'none'} value={c}>
                          {c || '--'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1 min-w-0">
                    <label className="shrink-0 text-slate-800 dark:text-slate-200 whitespace-nowrap">Sub Catg:</label>
                    <select
                      disabled={isLocked}
                      value={subCategory}
                      onChange={(e) => setSubCategory(e.target.value)}
                      className="w-full min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-900 dark:text-white disabled:bg-slate-100 dark:disabled:bg-slate-900"
                    >
                      {VOUCHER_SUB_CATEGORIES.map((c) => (
                        <option key={c || 'none'} value={c}>
                          {c || '--'}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Advance PV Toggle Strip */}
                <label className="flex items-center justify-between px-2.5 py-1.5 rounded bg-amber-300/90 dark:bg-amber-500/25 border border-amber-400 dark:border-amber-600 cursor-pointer">
                  <span className="font-semibold text-rose-800 dark:text-amber-300">
                    Advance PV (On-Account):
                  </span>
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={isAdvancePv}
                    onChange={handleToggleAdvanceMode}
                    className="w-3.5 h-3.5 accent-amber-700"
                  />
                </label>
              </div>
            </div>

            {/* PROMINENT AMOUNT IN WORDS + MANUAL ADJUSTABLE TOTAL PAID ROW */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-300 dark:border-slate-700">
              <div className="flex-1 min-w-[220px] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] text-slate-700 dark:text-slate-300">
                  Supplier Bill Settlement — separate from today&apos;s Shop Expenses
                </span>
                <span className="font-semibold text-[12px] text-emerald-900 dark:text-emerald-300 whitespace-normal break-words leading-snug">
                  ( {amountWordsText} )
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {!isLocked && (
                  <div className="flex items-center gap-1 bg-slate-200/80 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5">
                    <span className="text-[9.5px] font-semibold text-slate-600 dark:text-slate-400 px-0.5">
                      Adjust:
                    </span>
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(-100)}
                      title="Decrease payment by QAR 100"
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300"
                    >
                      -100
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(-10)}
                      title="Decrease payment by QAR 10"
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-bold text-rose-700 dark:text-rose-300"
                    >
                      -10
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(10)}
                      title="Increase payment by QAR 10"
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      +10
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(100)}
                      title="Increase payment by QAR 100"
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      +100
                    </button>
                  </div>
                )}

                <span className="font-bold text-xs text-slate-900 dark:text-white">Total Paid:</span>
                {isLocked ? (
                  <div
                    dir="ltr"
                    className="w-36 px-2.5 py-0.5 bg-white dark:bg-slate-950 border-2 border-slate-400 dark:border-slate-600 rounded text-right font-mono tabular-nums font-bold text-base text-emerald-800 dark:text-emerald-400"
                  >
                    {formatNum(effectiveAmount)}
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(-1)}
                      title="Manual adjust down (-1 QAR)"
                      className="w-6 h-7 rounded bg-white dark:bg-slate-950 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-rose-700 dark:text-rose-300"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={manualAmount}
                      onChange={(e) => handleManualTotalInputChange(e.target.value)}
                      title="Manually enter or adjust payment total (auto-matches pending bills)"
                      className="w-32 px-2 py-0.5 bg-white dark:bg-slate-950 border-2 border-cyan-600 rounded text-right font-mono tabular-nums font-bold text-base text-emerald-800 dark:text-emerald-400 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => nudgeManualTotal(1)}
                      title="Manual adjust up (+1 QAR)"
                      className="w-6 h-7 rounded bg-white dark:bg-slate-950 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-emerald-700 dark:text-emerald-300"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                )}
                {manualExcessAmount > 0.005 && (
                  <span
                    className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 border border-amber-400 dark:border-amber-700 text-[10px] font-semibold text-amber-800 dark:text-amber-200 whitespace-nowrap"
                    title="Amount above pending bills is posted as On-Account supplier balance credit"
                  >
                    +QAR {formatNum(manualExcessAmount)} On-Account Adj
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* BLUE SECTION DIVIDER BAR WITH BILL-WISE AUTO-ALLOCATION CONTROLS */}
          <div className="shrink-0 bg-blue-700 dark:bg-blue-900 text-white px-2.5 py-1.5 text-[11px] font-semibold flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="whitespace-normal break-words leading-snug">
                {isAdvancePv
                  ? 'Advance Payment Mode (On-Account — No Bill Allocation)'
                  : mode === 'view'
                  ? `Settled Purchase Bills (${invoiceRows.length}) — ${gridTotals.clearedFullCount} Cleared, ${gridTotals.partialCount} Partial`
                  : `Pending Purchase Bills — ${selectedSupplier?.name || 'Select Supplier'} (${activeBranchInfo.branchName})`}
              </span>
              {!isAdvancePv && mode !== 'view' && gridTotals.selectedBillCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold whitespace-nowrap">
                  {gridTotals.selectedBillCount} Selected ({gridTotals.clearedFullCount} Cleared · {gridTotals.partialCount} Partial)
                </span>
              )}
            </div>

            {!isLocked && !isAdvancePv && invoiceRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 bg-white/15 rounded px-1.5 py-0.5">
                  <span className="text-[10px] text-blue-100 whitespace-nowrap">Amount:</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={autoAllocateInput}
                    onChange={(e) => setAutoAllocateInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAutoAllocateAmount();
                      }
                    }}
                    placeholder="e.g. 1500"
                    className="w-20 bg-white text-slate-900 rounded px-1.5 py-0.2 font-mono text-[10.5px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAutoAllocateAmount}
                    className="px-2 py-0.5 bg-amber-400 hover:bg-amber-300 text-slate-950 rounded text-[10px] font-bold flex items-center gap-1 whitespace-nowrap"
                    title="Auto-allocate entered amount oldest bill first (across checked bills, or all pending bills if none checked)"
                  >
                    <Wand2 className="w-3 h-3" /> Auto-Allocate
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const next = invoiceRows.map((r) => ({
                      ...r,
                      pay: true,
                      clearingAmt: Math.max(0, Number((r.balance - r.discount).toFixed(2))),
                    }));
                    setInvoiceRows(next);
                    setManualAmount(next.reduce((s, x) => s + x.clearingAmt, 0).toFixed(2));
                  }}
                  className="px-2 py-0.5 bg-white/15 hover:bg-white/25 rounded text-[10px] whitespace-nowrap"
                >
                  Pay All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceRows((prev) => prev.map((r) => ({ ...r, pay: false, clearingAmt: 0, discount: 0 })));
                    setManualAmount('0.00');
                    setAutoAllocateInput('');
                  }}
                  className="px-2 py-0.5 bg-white/15 hover:bg-white/25 rounded text-[10px] whitespace-nowrap"
                >
                  Clear All
                </button>
              </div>
            )}
          </div>

          {/* MIDDLE PENDING / SETTLED PURCHASE BILLS GRID (RESPONSIVE AUTO-FITTING COLUMNS) */}
          <div className="flex-1 min-h-[210px] overflow-x-auto bg-white dark:bg-slate-950">
            {/* Mobile Card View */}
            <div className="md:hidden p-2 space-y-2" data-erp-mobile-pv-bills="true">
              {isAdvancePv ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  Advance PV is active. Enter the on-account advance amount above.
                </div>
              ) : invoiceRows.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No pending purchase bills found.
                </div>
              ) : (
                invoiceRows.map((row) => {
                  const dueAfter =
                    mode === 'view' && row.remainingAfterView !== undefined
                      ? row.remainingAfterView
                      : Math.max(0, Number((row.balance - row.clearingAmt - row.discount).toFixed(2)));
                  return (
                    <div
                      key={row.purchaseId}
                      className={`p-2.5 rounded-xl border text-xs space-y-1.5 ${
                        row.pay ? 'bg-pink-50 dark:bg-pink-950/30 border-pink-400' : 'bg-white dark:bg-slate-900 border-pink-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-pink-700 dark:text-pink-300">{row.refNo}</div>
                          <div className="text-[10.5px] text-slate-600 dark:text-slate-300 break-words">{row.particulars}</div>
                        </div>
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={row.pay}
                          onChange={(e) => toggleRowPay(row.purchaseId, e.target.checked)}
                          className="w-4 h-4 accent-pink-600 shrink-0 mt-0.5"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono bg-pink-50/40 dark:bg-slate-950 p-1.5 rounded-lg">
                        <div><span className="font-sans text-slate-500 block">Due</span><strong>{formatNum(row.balance)}</strong></div>
                        <div><span className="font-sans text-slate-500 block">Pay Now</span><strong className="text-rose-700 dark:text-rose-400">{formatNum(row.clearingAmt)}</strong></div>
                        <div><span className="font-sans text-slate-500 block">After</span><strong className="text-emerald-700 dark:text-emerald-400">{formatNum(dueAfter)}</strong></div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {/* PC Table View */}
            <table className="hidden md:table w-full table-auto border-collapse text-[10px] xl:text-[11px]">
              <thead className="sticky top-0 z-10 bg-sky-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                <tr>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-left font-semibold whitespace-nowrap">
                    Bill No.
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-left font-semibold whitespace-nowrap">
                    Bill Date
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-left font-semibold">
                    Branch
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-left font-semibold">
                    Particulars / Remarks
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Original (QAR)
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Already Paid
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Remaining Due
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Discount
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Pay Now (QAR)
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right font-semibold whitespace-nowrap">
                    Due After
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-center font-semibold whitespace-nowrap">
                    Status
                  </th>
                  <th className="border border-slate-300 dark:border-slate-700 px-1 py-1.5 text-center font-semibold whitespace-nowrap w-9">
                    Pay
                  </th>
                </tr>
              </thead>
              <tbody>
                {isAdvancePv ? (
                  <tr>
                    <td colSpan={12} className="border border-slate-200 dark:border-slate-800 p-6 text-center text-slate-500">
                      Advance PV is active. Enter the on-account advance amount above, or click &quot;Switch To Bill-Wise&quot; to settle pending supplier bills.
                    </td>
                  </tr>
                ) : invoiceRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="border border-slate-200 dark:border-slate-800 p-6 text-center text-slate-500">
                      {mode === 'view'
                        ? 'No linked purchase bills on this voucher (On-Account / Advance Payment).'
                        : `No unpaid or partially paid purchase bills found for ${selectedSupplier?.name || 'this supplier'} in ${activeBranchInfo.branchName}. You may enter an On-Account amount above or enable Advance PV.`}
                    </td>
                  </tr>
                ) : (
                  invoiceRows.map((row) => {
                    const dueAfter =
                      mode === 'view' && row.remainingAfterView !== undefined
                        ? row.remainingAfterView
                        : Math.max(0, Number((row.balance - row.clearingAmt - row.discount).toFixed(2)));
                    const isClearedAfter = dueAfter <= 0.005;
                    const isPartialAfter =
                      !isClearedAfter && (row.paidBefore > 0.005 || row.clearingAmt > 0.005 || row.discount > 0.005);
                    const ageDays = getBillAgeDays(row.date, pvDate);

                    return (
                      <tr
                        key={row.purchaseId}
                        tabIndex={0}
                        data-erp-nav-row="true"
                        className={`odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-950 dark:even:bg-slate-900/50 ${
                          row.pay ? 'bg-amber-50/70 dark:bg-cyan-950/25' : ''
                        }`}
                      >
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap ltr-keep">
                          <div className="font-semibold leading-tight">{row.refNo}</div>
                          {row.supplierBillNumber && row.supplierBillNumber !== row.refNo && (
                            <div className="text-[9.5px] text-slate-500 dark:text-slate-400">
                              Bill: {row.supplierBillNumber}
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap ltr-keep">
                          <div>{formatDmy(row.date)}</div>
                          {ageDays > 0 && (
                            <div className="text-[9px] text-amber-700 dark:text-amber-400">
                              {ageDays}d old
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-800 dark:text-slate-200 whitespace-normal break-words leading-snug">
                          {row.storeId}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-2 py-1 text-slate-900 dark:text-white whitespace-normal break-words leading-snug">
                          {row.particulars}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap ltr-keep">
                          {formatNum(row.invoiceAmount)}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap ltr-keep">
                          {formatNum(row.paidBefore)}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap ltr-keep">
                          {formatNum(row.balance)}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1 py-1 text-right bg-emerald-50/40 dark:bg-emerald-950/20">
                          {isLocked ? (
                            <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 ltr-keep">
                              {formatNum(row.discount)}
                            </span>
                          ) : (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              dir="ltr"
                              value={row.discount === 0 ? '' : row.discount}
                              placeholder="0.00"
                              onChange={(e) => updateRowDiscount(row.purchaseId, e.target.value)}
                              className="w-16 bg-transparent text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-300 outline-none focus:bg-white dark:focus:bg-slate-900 px-1 rounded"
                            />
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1 py-1 text-right bg-cyan-50/40 dark:bg-cyan-950/20">
                          {isLocked ? (
                            <span className="font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400 ltr-keep">
                              {formatNum(row.clearingAmt)}
                            </span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-0.5">
                              <button
                                type="button"
                                onClick={() => nudgeRowClearing(row.purchaseId, row.clearingAmt >= 10 ? -10 : -1)}
                                title="Adjust bill payment down"
                                className="w-4 h-5 rounded bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-rose-700 dark:text-rose-300 shrink-0"
                              >
                                <Minus className="w-2.5 h-2.5" />
                              </button>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                dir="ltr"
                                value={row.clearingAmt === 0 ? '' : row.clearingAmt}
                                placeholder="0.00"
                                onChange={(e) => updateRowClearing(row.purchaseId, e.target.value)}
                                className="w-20 bg-transparent text-right font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400 outline-none focus:bg-white dark:focus:bg-slate-900 px-1 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => nudgeRowClearing(row.purchaseId, 10)}
                                title="Adjust bill payment up (+10)"
                                className="w-4 h-5 rounded bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0"
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-right font-mono tabular-nums font-semibold whitespace-nowrap ltr-keep">
                          <span
                            className={
                              isClearedAfter
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }
                          >
                            {formatNum(dueAfter)}
                          </span>
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-center whitespace-nowrap">
                          {isClearedAfter ? (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-bold text-[9.5px] uppercase">
                              Cleared / Paid
                            </span>
                          ) : isPartialAfter ? (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-bold text-[9.5px] uppercase">
                              Partially Paid
                            </span>
                          ) : (
                            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[9.5px] uppercase">
                              Unpaid
                            </span>
                          )}
                        </td>
                        <td className="border border-slate-200 dark:border-slate-800 px-1.5 py-1 text-center bg-amber-600/80 dark:bg-amber-700/70">
                          <input
                            type="checkbox"
                            disabled={isLocked}
                            checked={row.pay}
                            onChange={(e) => toggleRowPay(row.purchaseId, e.target.checked)}
                            className="w-3.5 h-3.5 accent-white cursor-pointer disabled:cursor-default"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* BOTTOM SINGLE-LEVEL ALIGNED TOTAL SUMMARY BAR */}
          <div className="shrink-0 bg-slate-200 dark:bg-slate-900 border-t border-slate-300 dark:border-slate-700 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 erp-totals-row">
            <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] text-slate-800 dark:text-slate-200">
              <span className="font-mono tabular-nums whitespace-nowrap">
                Bills: <span className="font-semibold text-slate-950 dark:text-white">{invoiceRows.length}</span>
                {gridTotals.selectedBillCount > 0 && (
                  <>
                    {' '}
                    (Selected:{' '}
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {gridTotals.selectedBillCount}
                    </span>
                    )
                  </>
                )}
              </span>
              {unallocatedAmountDiff > 0.005 && (
                <>
                  <span className="text-slate-400">|</span>
                  <span className="whitespace-nowrap text-amber-700 dark:text-amber-400 font-semibold">
                    Excess Unallocated: QAR {formatNum(unallocatedAmountDiff)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-900 dark:text-slate-100 text-[11px] whitespace-nowrap">
                TOTAL (QAR):
              </span>
              <div className="erp-totals-item bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
                <span className="erp-totals-label text-slate-500">Orig Amt</span>
                <span dir="ltr" className="erp-totals-value font-mono font-semibold text-slate-900 dark:text-white">
                  {formatNum(gridTotals.totalInvoice)}
                </span>
              </div>
              <div className="erp-totals-item bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
                <span className="erp-totals-label text-slate-500">Rem Due</span>
                <span dir="ltr" className="erp-totals-value font-mono font-semibold text-slate-900 dark:text-white">
                  {formatNum(gridTotals.totalBalance)}
                </span>
              </div>
              <div className="erp-totals-item bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
                <span className="erp-totals-label text-slate-500">Discount</span>
                <span dir="ltr" className="erp-totals-value font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatNum(gridTotals.totalDiscount)}
                </span>
              </div>
              <div className="erp-totals-item bg-white dark:bg-slate-950 border-2 border-slate-400 dark:border-cyan-600 rounded px-2.5 py-0.5">
                <span className="erp-totals-label text-slate-500">Pay Now</span>
                <span dir="ltr" className="erp-totals-value font-mono font-bold text-emerald-800 dark:text-emerald-400">
                  {formatNum(effectiveAmount)}
                </span>
              </div>
              <div className="erp-totals-item bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5">
                <span className="erp-totals-label text-slate-500">Due After</span>
                <span dir="ltr" className="erp-totals-value font-mono font-semibold text-amber-700 dark:text-amber-400">
                  {formatNum(gridTotals.totalRemainingAfter)}
                </span>
              </div>
            </div>
          </div>
          </div>
        </div>

        {/* RIGHT-SIDE DOCKED CALCULATOR PANEL (TOGGLED ON/OFF VIA F10 OR BUTTON) */}
        {showCalculator && (
          <div
            ref={calcContainerRef}
            className="shrink-0 w-full lg:w-[284px] lg:h-full lg:overflow-y-auto flex justify-center lg:block border-t lg:border-t-0 lg:border-s border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900"
          >
            <DailyCashCalculatorPanel
              branchLabel={activeBranchInfo.branchName}
              titleLabel="Voucher Calculator"
              shortcutHint="F10"
              dockedInsideFlex
              onClose={() => setShowCalculator(false)}
              disabledHotkeys={
                deleteConfirmOpen ||
                undoConfirmOpen ||
                adminEditAuthOpen ||
                Boolean(pendingVoucherSwitch) ||
                Boolean(printModalVoucher)
              }
              onApplyAmount={
                !isLocked
                  ? (amt) => {
                      applyManualTotalAmount(amt);
                      setFeedback({
                        type: 'ok',
                        text: `Applied QAR ${formatNum(amt)} from Calculator to Payment Voucher.`,
                      });
                    }
                  : undefined
              }
            />
          </div>
        )}
      </div>

      {/* F2 ADMIN PASSWORD VERIFICATION MODAL (REQUIRED BEFORE UNLOCKING EXISTING VOUCHER FOR EDIT) */}
      {adminEditAuthOpen && canEditSavedVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleVerifyAdminEditPassword}
            className="bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-xl max-w-md w-full p-5 space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                    Admin Authorization Required (F2 Edit)
                  </h3>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    Verify your Admin password to unlock {pvRefNo} for editing
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={adminEditBusy}
                onClick={requestCloseAdminEditAuth}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                  Voucher Record
                </div>
                <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                  {pvRefNo} · {selectedSupplier?.name || 'Supplier'}
                </div>
              </div>
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                QAR {formatNum(effectiveAmount)}
              </span>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Edit Audit Reason (Optional)
              </label>
              <input
                type="text"
                value={adminEditReasonInput}
                onChange={(e) => setAdminEditReasonInput(e.target.value)}
                placeholder="e.g. Correct bill settlement amount"
                maxLength={180}
                className="w-full rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-amber-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-amber-600" />
                Confirm Admin Password ({currentUser.name}) *
              </label>
              <div className="relative">
                <input
                  type={adminEditShowPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  autoComplete="current-password"
                  disabled={adminEditBusy || adminEditLockSeconds > 0}
                  value={adminEditPassword}
                  onChange={(e) => setAdminEditPassword(e.target.value)}
                  placeholder="Enter Admin password to authorize F2 Edit"
                  className="w-full rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-amber-500 pl-3 pr-9 py-2 text-slate-900 dark:text-white font-mono outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setAdminEditShowPassword((s) => !s)}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  aria-label={adminEditShowPassword ? 'Hide password' : 'Show password'}
                >
                  {adminEditShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {adminEditLockSeconds > 0 && (
              <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-semibold">
                Security lockout active: please wait {adminEditLockSeconds}s before retrying.
              </div>
            )}

            {adminEditError && (
              <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-semibold">
                {adminEditError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={adminEditBusy}
                onClick={requestCloseAdminEditAuth}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adminEditBusy || adminEditLockSeconds > 0 || !adminEditPassword.trim()}
                className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-45 text-white font-bold flex items-center gap-1.5"
              >
                {adminEditBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Edit3 className="w-3.5 h-3.5" />}
                <span>{adminEditBusy ? 'Verifying...' : 'Verify & Unlock Edit'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* UNIFIED DIRTY-ONLY CANCEL CONFIRMATION FOR VOUCHER SWITCH & F3 UNDO */}
      <CancelConfirmDialog
        isOpen={Boolean(pendingVoucherSwitch)}
        onConfirmYes={() => {
          const target = pendingVoucherSwitch;
          setPendingVoucherSwitch(null);
          if (target) loadVoucherIntoForm(target, 'view');
        }}
        onCancelNo={() => setPendingVoucherSwitch(null)}
      />

      <CancelConfirmDialog
        isOpen={undoConfirmOpen}
        onConfirmYes={executeUndoCancel}
        onCancelNo={() => setUndoConfirmOpen(false)}
      />

      {/* F8 ADMIN DELETE CONFIRMATION MODAL */}
      {deleteConfirmOpen && canEditSavedVoucher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleConfirmDelete}
            className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-xl max-w-md w-full p-5 space-y-3 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="font-bold text-rose-700 dark:text-rose-400 text-sm flex items-center gap-1.5">
                <Trash2 className="w-4 h-4" /> Admin Delete Payment Voucher (F8) — {pvRefNo}
              </h3>
              <button type="button" onClick={requestCloseDeleteConfirm}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              Deleting this voucher will automatically reverse the supplier ledger entry, restore every settled purchase bill&apos;s balance and status, and archive the linked cashbook entry.
            </p>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Audit Reason *</label>
              <input
                type="text"
                required
                autoFocus
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="Reason for deleting this payment voucher..."
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={requestCloseDeleteConfirm}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Confirm Delete
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DYNAMIC BRANCH PAYMENT VOUCHER PRINT MODAL (A4 + EPSON TM-U220 76mm + A5) */}
      {printModalVoucher && (
        <PaymentVoucherPrintModal
          voucher={printModalVoucher}
          currentUser={currentUser}
          onClose={() => setPrintModalVoucher(null)}
        />
      )}
    </div>
  );
};
