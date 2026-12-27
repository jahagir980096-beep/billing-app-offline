import React, { useEffect, useState, useMemo } from 'react';
import {
  ShieldCheck,
  Plus,
  Truck,
  CheckCircle2,
  Building2,
  Printer,
  Search,
  ArrowLeft,
  AlertTriangle,
  X,
  ClipboardCheck,
  Clock,
  Send,
  Lock,
  DollarSign,
  Receipt,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { normalizeCurrencyCode } from '../utils/countryRules';
import { EmployeeUser, PaymentMethod, WarrantyCollectionStatus, WarrantyCollectionTask } from '../types/erp';
import { isAdminRole } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { InvoiceModal } from './InvoiceModal';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import { BranchSelectorBoxes, type BranchSelectorBoxItem } from './BranchSelectorBoxes';

interface WarrantyCollectionViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

type WarrantyTab =
  | 'create'
  | 'pending'
  | 'assign'
  | 'driver_history'
  | 'submitted_supervisor'
  | 'supervisor_verify'
  | 'sent_company'
  | 'completed';

const STATUS_BADGE: Record<WarrantyCollectionStatus, string> = {
  created_by_branch: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300',
  assigned_to_driver: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
  collected_by_driver: 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300',
  submitted_to_supervisor: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300',
  physically_verified: 'bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300',
  sent_to_company: 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300',
  completed: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
};

export const WarrantyCollectionView: React.FC<WarrantyCollectionViewProps> = ({ currentUser, onBack }) => {
  const isAdmin = isAdminRole(currentUser.role);
  const isSupervisor = currentUser.role === 'supervisor';
  const isDriver = currentUser.role === 'driver';
  const isSalesman = currentUser.role === 'salesman';
  const warrantyAccessRestricted = false;
  const { t, tr, dir, isRtl } = useLanguage();

  const defaultTab: WarrantyTab = isDriver
    ? 'pending'
    : isSupervisor
    ? 'submitted_supervisor'
    : 'create';

  const openedBranchId = erpStore.openedBranchId;
  const canSwitchBranches = isAdmin && !openedBranchId;
  const lockedBranchId = openedBranchId
    ? openedBranchId
    : isAdmin
    ? null
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);
  const [activeTab, setActiveTab] = useState<WarrantyTab>(defaultTab);
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>(
    canSwitchBranches ? erpStore.activeBranchId || 'ALL' : lockedBranchId || erpStore.getDefaultBranchId()
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [printTask, setPrintTask] = useState<WarrantyCollectionTask | null>(null);

  // Fee Collection & Printable Receipt Modal State
  const [feeModalTask, setFeeModalTask] = useState<WarrantyCollectionTask | null>(null);
  const [feeTotalInput, setFeeTotalInput] = useState<string>('');
  const [feePayingNowInput, setFeePayingNowInput] = useState<string>('');
  const [feeMethod, setFeeMethod] = useState<PaymentMethod>('cash');
  const [feeNotes, setFeeNotes] = useState<string>('');
  const [collectingFee, setCollectingFee] = useState(false);
  const [feeReceiptTask, setFeeReceiptTask] = useState<WarrantyCollectionTask | null>(null);

  // Create Warranty Paper state
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [branchId, setBranchId] = useState<string>(
    canSwitchBranches
      ? erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL'
        ? erpStore.activeBranchId
        : erpStore.getDefaultBranchId(currentUser.branchId)
      : lockedBranchId || erpStore.getDefaultBranchId()
  );
  const [itemType, setItemType] = useState<'mobile' | 'watch' | 'electronics' | 'other'>('mobile');
  const [brandName, setBrandName] = useState('');
  const [productName, setProductName] = useState('');
  const [productModel, setProductModel] = useState('');
  const [imeiOrSerial, setImeiOrSerial] = useState('');
  const [warrantyDetails, setWarrantyDetails] = useState('1 Year Official Warranty');
  const [problemDescription, setProblemDescription] = useState('');
  const [collectionDate, setCollectionDate] = useState(getQatarTodayYmd());
  const [notes, setNotes] = useState('');
  const [initialDriverId, setInitialDriverId] = useState('');
  const [saving, setSaving] = useState(false);

  // Assign Modal / inline selector
  const [assignModalTask, setAssignModalTask] = useState<WarrantyCollectionTask | null>(null);
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  // Company Dispatch Modal
  const [companyModalTask, setCompanyModalTask] = useState<WarrantyCollectionTask | null>(null);
  const [companyName, setCompanyName] = useState('');
  const [companyDispatchDate, setCompanyDispatchDate] = useState(getQatarTodayYmd());
  const [companyRefNumber, setCompanyRefNumber] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [actionNotes, setActionNotes] = useState('');

  const drivers = useMemo(
    () => erpStore.employees.filter((e) => !e.isDeleted && e.status === 'active' && e.role === 'driver'),
    [erpStore.employees]
  );

  // Consume deep-link from NotificationBell / ToastContainer (open exact Warranty Pickup task)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('warranty_collection');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const task = erpStore.warrantyCollectionTasks.find(
      (wt) => wt.id === rawId || String(wt.warrantyRefNumber || '').toLowerCase() === rawId.toLowerCase()
    );
    if (!task) return;
    if (canSwitchBranches && task.branchId) {
      setBranchFilter(task.branchId);
    }
    setSearch(task.warrantyRefNumber || task.customerName || '');
    const statusTabMap: Partial<Record<WarrantyCollectionStatus, WarrantyTab>> = {
      created_by_branch: 'pending',
      assigned_to_driver: 'assign',
      collected_by_driver: 'driver_history',
      submitted_to_supervisor: 'submitted_supervisor',
      physically_verified: 'supervisor_verify',
      sent_to_company: 'sent_company',
      completed: 'completed',
    };
    setActiveTab(statusTabMap[task.status] || 'pending');
  }, [canSwitchBranches, erpStore.pendingDeepLink]);

  const authorizedBranches = useMemo(() => {
    if (openedBranchId) {
      return erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false && erpStore.isSameBranch(b.id, openedBranchId));
    }
    if (isAdmin) {
      return erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false);
    }
    return erpStore.getAuthorizedBranches(currentUser).filter((b) => !b.isDeleted && b.isActive !== false);
  }, [currentUser, isAdmin, openedBranchId, erpStore.branches, erpStore.storeVersion]);

  React.useEffect(() => {
    if (!canSwitchBranches) {
      const ownBr = lockedBranchId || erpStore.getDefaultBranchId();
      setBranchFilter(ownBr);
      setBranchId(ownBr);
      return;
    }
    setBranchFilter(erpStore.activeBranchId || 'ALL');
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') {
      if (authorizedBranches.some((b) => b.id === erpStore.activeBranchId)) {
        setBranchId(erpStore.activeBranchId);
        return;
      }
    }
    if (authorizedBranches.length > 0 && !authorizedBranches.some((b) => b.id === branchId)) {
      setBranchId(authorizedBranches[0].id);
    }
  }, [erpStore.activeBranchId, authorizedBranches, canSwitchBranches, lockedBranchId]);

  const getBranchCode = (bId: string) =>
    erpStore.branches.find((b) => b.id === bId)?.branchCode || bId;

  const tasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return erpStore.warrantyCollectionTasks
      .filter((w) => {
        if (isDriver && w.assignedDriverId !== currentUser.id) return false;
        if (branchFilter !== 'ALL' && w.branchId !== branchFilter) return false;
        if (!q) return true;
        return (
          w.warrantyRefNumber.toLowerCase().includes(q) ||
          w.customerName.toLowerCase().includes(q) ||
          w.customerPhone.toLowerCase().includes(q) ||
          w.productName.toLowerCase().includes(q) ||
          w.brandName.toLowerCase().includes(q) ||
          (w.imeiOrSerial || '').toLowerCase().includes(q) ||
          (w.assignedDriverName || '').toLowerCase().includes(q) ||
          w.branchName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [erpStore.warrantyCollectionTasks, branchFilter, search, isDriver, currentUser.id]);

  const counts = useMemo(() => ({
    pending: tasks.filter((x) => x.status === 'created_by_branch').length,
    assigned: tasks.filter((x) => x.status === 'assigned_to_driver' || x.status === 'collected_by_driver').length,
    submitted: tasks.filter((x) => x.status === 'submitted_to_supervisor').length,
    verified: tasks.filter((x) => x.status === 'physically_verified').length,
    sentCompany: tasks.filter((x) => x.status === 'sent_to_company').length,
    completed: tasks.filter((x) => x.status === 'completed').length,
  }), [tasks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!customerName.trim() || !customerPhone.trim() || !productName.trim() || !problemDescription.trim()) {
      setFeedback({ type: 'err', text: t('Customer Name, Phone, Product Name, and Problem Description are required.') });
      return;
    }
    setSaving(true);
    try {
      const driver = drivers.find((d) => d.id === initialDriverId);
      const created = await erpStore.createWarrantyCollectionPaper(
        {
          branchId,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          itemType,
          brandName: brandName.trim() || 'Standard',
          productName: productName.trim(),
          productModel: productModel.trim() || productName.trim(),
          imeiOrSerial: itemType === 'mobile' ? imeiOrSerial.trim() || undefined : undefined,
          warrantyDetails: warrantyDetails.trim(),
          problemDescription: problemDescription.trim(),
          collectionDate,
          notes: notes.trim() || undefined,
          assignedDriverId: driver?.id,
        },
        currentUser.name,
        currentUser.role
      );
      setCustomerName('');
      setCustomerPhone('');
      setBrandName('');
      setProductName('');
      setProductModel('');
      setImeiOrSerial('');
      setProblemDescription('');
      setNotes('');
      setInitialDriverId('');
      setFeedback({
        type: 'ok',
        text: `${t('Warranty Paper')} ${created.warrantyRefNumber} ${t('created!')}`,
      });
      setPrintTask(created);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Failed to create warranty paper.') });
    } finally {
      setSaving(false);
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalTask) return;
    const drv = drivers.find((d) => d.id === assignDriverId);
    if (!drv) {
      setFeedback({ type: 'err', text: t('Please select a driver.') });
      return;
    }
    try {
      await erpStore.assignWarrantyToDriver(
        assignModalTask.id,
        drv.id,
        assignNotes,
        currentUser.name,
        currentUser.role
      );
      setAssignModalTask(null);
      setAssignDriverId('');
      setAssignNotes('');
      setFeedback({ type: 'ok', text: `${t('Assigned')} ${assignModalTask.warrantyRefNumber} → ${drv.name}` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Assignment failed.') });
    }
  };

  const handleDriverAction = async (task: WarrantyCollectionTask, action: 'collect' | 'submit') => {
    try {
      await erpStore.driverUpdateWarrantyTask(task.id, action, { notes: actionNotes }, currentUser);
      setActionNotes('');
      setFeedback({
        type: 'ok',
        text: action === 'collect'
          ? `${task.warrantyRefNumber}: ${t('Collected by Driver')}`
          : `${task.warrantyRefNumber}: ${t('Submitted to Supervisor')}`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Driver action failed.') });
    }
  };

  const handleSupervisorVerify = async (task: WarrantyCollectionTask) => {
    try {
      await erpStore.supervisorVerifyWarrantyTask(task.id, 'verify', { notes: actionNotes }, currentUser);
      setActionNotes('');
      setFeedback({ type: 'ok', text: `${task.warrantyRefNumber}: ${t('Physically Verified')}` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Verification failed.') });
    }
  };

  const handleSendToCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyModalTask) return;
    try {
      await erpStore.supervisorVerifyWarrantyTask(
        companyModalTask.id,
        'send_to_company',
        {
          companyName,
          companyDispatchDate,
          companyRefNumber,
          trackingNumber,
          notes: actionNotes,
        },
        currentUser
      );
      setCompanyModalTask(null);
      setCompanyName('');
      setCompanyRefNumber('');
      setTrackingNumber('');
      setActionNotes('');
      setFeedback({ type: 'ok', text: `${companyModalTask.warrantyRefNumber} dispatched to Company / Service Center.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Dispatch failed.' });
    }
  };

  const handleComplete = async (task: WarrantyCollectionTask) => {
    try {
      await erpStore.supervisorVerifyWarrantyTask(task.id, 'complete', { notes: actionNotes }, currentUser);
      setActionNotes('');
      setFeedback({ type: 'ok', text: `${task.warrantyRefNumber} marked Completed.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Completion update failed.' });
    }
  };

  const openFeeModal = (task: WarrantyCollectionTask) => {
    const existingFee = task.collectionFeeAmount || 0;
    const paidSoFar = task.collectedAmount || 0;
    const remaining = Math.max(0, existingFee - paidSoFar);
    setFeeModalTask(task);
    setFeeTotalInput(existingFee > 0 ? String(existingFee) : '');
    setFeePayingNowInput(remaining > 0 ? String(remaining) : '');
    setFeeMethod('cash');
    setFeeNotes('');
  };

  const handleCollectFeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feeModalTask) return;
    setFeedback(null);
    const totalFee = feeTotalInput.trim() !== '' ? Number(feeTotalInput) : undefined;
    const payingNow = Number(feePayingNowInput);
    if (!Number.isFinite(payingNow) || payingNow <= 0) {
      setFeedback({ type: 'err', text: 'Enter a valid fee payment amount greater than 0.' });
      return;
    }
    setCollectingFee(true);
    try {
      const updated = await erpStore.collectWarrantyFeePayment(
        feeModalTask.id,
        payingNow,
        feeMethod,
        feeNotes.trim(),
        currentUser,
        totalFee
      );
      setFeeModalTask(null);
      setFeeNotes('');
      setFeedback({
        type: 'ok',
        text: `Fee payment ${normalizeCurrencyCode(erpStore.settings?.currency)} ${payingNow.toFixed(2)} recorded for ${updated.warrantyRefNumber} (${updated.paymentReceiptNumber || 'Receipt'}).`,
      });
      setFeeReceiptTask(updated);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to collect warranty fee.' });
    } finally {
      setCollectingFee(false);
    }
  };

  const filteredByTab = useMemo(() => {
    switch (activeTab) {
      case 'pending':
        return tasks.filter((x) => x.status === 'created_by_branch');
      case 'assign':
        return tasks.filter((x) => x.status === 'created_by_branch' || x.status === 'assigned_to_driver');
      case 'driver_history':
        return tasks.filter((x) => x.status === 'assigned_to_driver' || x.status === 'collected_by_driver' || Boolean(x.assignedDriverId));
      case 'submitted_supervisor':
        return tasks.filter((x) => x.status === 'submitted_to_supervisor');
      case 'supervisor_verify':
        return tasks.filter((x) => x.status === 'submitted_to_supervisor' || x.status === 'physically_verified');
      case 'sent_company':
        return tasks.filter((x) => x.status === 'sent_to_company');
      case 'completed':
        return tasks.filter((x) => x.status === 'completed');
      default:
        return tasks;
    }
  }, [activeTab, tasks]);

  const tabItems: { id: WarrantyTab; label: string; count?: number; hideForDriver?: boolean }[] = [
    { id: 'create', label: t('Create Warranty Paper'), hideForDriver: true },
    { id: 'pending', label: t('Pending Warranty Items'), count: counts.pending },
    { id: 'assign', label: t('Assign to Driver'), hideForDriver: true },
    { id: 'driver_history', label: t('Driver Collection History'), count: counts.assigned },
    { id: 'submitted_supervisor', label: t('Submitted to Supervisor'), count: counts.submitted },
    { id: 'supervisor_verify', label: t('Supervisor Verification'), count: counts.verified },
    { id: 'sent_company', label: t('Sent to Company'), count: counts.sentCompany },
    { id: 'completed', label: t('Completed Warranty History'), count: counts.completed },
  ];

  if (warrantyAccessRestricted) {
    return (
      <div dir={dir} className="p-8 bg-white dark:bg-slate-900 rounded-2xl border border-rose-300 dark:border-rose-700/60 shadow-sm text-center space-y-3 max-w-xl mx-auto my-8">
        <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">{t('Access Restricted')}</h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {t('Warranty Collection access for the Salesman role is currently turned OFF by Super Admin Settings.')}
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700"
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back to Dashboard')}
          </button>
        )}
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm no-print">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-purple-600 dark:text-purple-400 shrink-0" />
              {tr.warrantyPortal.title}
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {t('Branch Warranty Paper → Driver Pickup → Submitted to Supervisor → Physical Verification → Sent to Company → Completed')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={canSwitchBranches ? branchFilter : lockedBranchId || erpStore.getDefaultBranchId()}
            disabled={!canSwitchBranches}
            onChange={(e) => {
              if (!canSwitchBranches) return;
              setBranchFilter(e.target.value);
            }}
            className="px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold disabled:opacity-85 disabled:cursor-default"
          >
            {canSwitchBranches && (
              <option value="ALL">{tr.allBranches}</option>
            )}
            {authorizedBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.branchCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      {canSwitchBranches && authorizedBranches.length > 1 && (() => {
        const allW = erpStore.warrantyCollectionTasks;
        let totAll = 0;
        let totPending = 0;
        let totCompleted = 0;
        const items: BranchSelectorBoxItem[] = authorizedBranches.map((b) => {
          const bw = allW.filter((w) => erpStore.isSameBranch(w.branchId, b.id));
          const pending = bw.filter((w) => w.status !== 'completed').length;
          const completed = bw.filter((w) => w.status === 'completed').length;
          totAll += bw.length;
          totPending += pending;
          totCompleted += completed;
          return {
            id: b.id,
            name: b.shopName || b.name,
            code: b.branchCode,
            metric1Label: t('Total'),
            metric1Value: bw.length,
            metric2Label: t('Pending'),
            metric2Value: pending,
            metric2Alert: pending > 0,
            amountLabel: t('Completed'),
            amountValue: String(completed),
          };
        });
        return (
          <BranchSelectorBoxes
            compact
            items={items}
            showAllBox
            allLabel={tr.allBranches}
            allItem={{
              metric1Label: t('Total'),
              metric1Value: totAll,
              metric2Label: t('Pending'),
              metric2Value: totPending,
              metric2Alert: totPending > 0,
              amountLabel: t('Completed'),
              amountValue: String(totCompleted),
            }}
            mode={branchFilter === 'ALL' ? 'ALL' : 'SINGLE'}
            selectedBranchId={branchFilter}
            onSelectAll={() => setBranchFilter('ALL')}
            onSelectSingle={(id) => setBranchFilter(id)}
          />
        );
      })()}

      {/* Stage KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 no-print">
        {[
          { label: t('Created (Pending)'), val: counts.pending, cls: 'text-slate-700 dark:text-slate-200' },
          { label: t('Driver Assigned / Picked'), val: counts.assigned, cls: 'text-amber-600 dark:text-amber-400' },
          { label: t('Submitted to Supervisor'), val: counts.submitted, cls: 'text-indigo-600 dark:text-indigo-400' },
          { label: t('Physically Verified'), val: counts.verified, cls: 'text-cyan-600 dark:text-cyan-400' },
          { label: t('Sent to Company'), val: counts.sentCompany, cls: 'text-purple-600 dark:text-purple-400' },
          { label: t('Completed'), val: counts.completed, cls: 'text-emerald-600 dark:text-emerald-400' },
        ].map((kpi) => (
          <div key={kpi.label} className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm min-w-0">
            <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 leading-snug">{kpi.label}</div>
            <div className={`text-xl font-black mt-1 ltr-keep ${kpi.cls}`}>{kpi.val}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 no-print">
        {tabItems
          .filter((tab) => !(isDriver && tab.hideForDriver))
          .map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ltr-keep ${activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
      </div>

      {feedback && (
        <div
          className={`no-print p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-400 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* TAB 1: Create Warranty Paper */}
      {activeTab === 'create' && !isDriver && (
        <form
          onSubmit={handleCreate}
          className="no-print bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs shadow-sm"
        >
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-purple-600" />
            {t('Create Branch Warranty Collection Paper')}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Branch')} *</label>
              <select
                value={canSwitchBranches ? branchId : lockedBranchId || erpStore.getDefaultBranchId()}
                disabled={!canSwitchBranches}
                onChange={(e) => {
                  if (!canSwitchBranches) return;
                  setBranchId(e.target.value);
                }}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold disabled:opacity-85 disabled:cursor-default"
              >
                {authorizedBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.branchCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Customer Name')} *</label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={t('Full customer name')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Customer Phone')} *</label>
              <PhoneNumberInput
                value={customerPhone}
                onChange={setCustomerPhone}
                required
                ariaLabel={t('Customer Phone')}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Item Category')} *</label>
              <select
                value={itemType}
                onChange={(e) => {
                  const val = e.target.value as any;
                  setItemType(val);
                  if (val !== 'mobile') setImeiOrSerial('');
                }}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
              >
                <option value="mobile">{t('Mobile Phone')}</option>
                <option value="watch">{t('Watch')}</option>
                <option value="electronics">{t('Electronics / Accessory')}</option>
                <option value="other">{t('Other')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Brand Name')} *</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Apple / Samsung / Casio..."
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Product Name')} *</label>
              <input
                type="text"
                required
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Samsung Galaxy S24"
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Product Model')}</label>
              <input
                type="text"
                value={productModel}
                onChange={(e) => setProductModel(e.target.value)}
                placeholder={t('Model / Storage / Color')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {itemType === 'mobile' && (
              <div>
                <label className="block font-bold text-cyan-700 dark:text-cyan-300 mb-1">
                  {t('Mobile IMEI (Optional)')}
                </label>
                <input
                  type="text"
                  value={imeiOrSerial}
                  onChange={(e) => setImeiOrSerial(e.target.value)}
                  placeholder={t('Enter or scan IMEI (optional)')}
                  className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-cyan-400 text-slate-900 dark:text-white font-mono"
                />
              </div>
            )}
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Warranty Details')}</label>
              <input
                type="text"
                value={warrantyDetails}
                onChange={(e) => setWarrantyDetails(e.target.value)}
                placeholder="e.g. 1 Year Company Warranty"
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Collection Date')} *</label>
              <input
                type="date"
                required
                value={collectionDate}
                onChange={(e) => setCollectionDate(e.target.value)}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('Assign Driver Immediately (Optional)')}
              </label>
              <select
                value={initialDriverId}
                onChange={(e) => setInitialDriverId(e.target.value)}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                <option value="">-- {t('Assign Later')} --</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.phone || t('Driver')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Problem Description')} *</label>
              <textarea
                rows={2}
                required
                value={problemDescription}
                onChange={(e) => setProblemDescription(e.target.value)}
                placeholder={t('Describe fault / warranty claim issue...')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Internal / Driver Notes')}</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('Accessories included (box/charger), pickup remarks...')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black shadow-sm disabled:opacity-50"
            >
              {saving ? t('Generating Warranty Paper...') : t('Save & Generate Warranty Paper')}
            </button>
          </div>
        </form>
      )}

      {/* Search & Queue List for workflow tabs */}
      {activeTab !== 'create' && (
        <div className="no-print space-y-4">
          <div className="flex flex-wrap items-center gap-3 p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="relative flex-1 min-w-[220px]">
              <Search className={`w-4 h-4 text-slate-400 absolute ${isRtl ? 'right-3' : 'left-3'} top-2.5`} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Search Warranty Ref#, Customer, Phone, Product, IMEI, Driver...')}
                className={`w-full ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white`}
              />
            </div>
            <input
              type="text"
              value={actionNotes}
              onChange={(e) => setActionNotes(e.target.value)}
              placeholder={t('Optional action remark / verification note...')}
              className="px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white min-w-[240px]"
            />
          </div>

          {filteredByTab.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
              {t('No warranty collection items in this stage.')}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredByTab.map((task) => (
                <div
                  key={task.id}
                  className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-purple-700 dark:text-purple-300">
                        {task.warrantyRefNumber}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${STATUS_BADGE[task.status]}`}>
                        {task.status.replace(/_/g, ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                        {task.branchName} ({getBranchCode(task.branchId)})
                      </span>
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {task.collectionDate}
                      </span>
                    </div>

                    <div className="font-bold text-slate-900 dark:text-white text-sm">
                      {task.brandName} · {task.productName} {task.productModel ? `(${task.productModel})` : ''}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">
                      Customer: <strong className="text-slate-900 dark:text-white">{task.customerName}</strong> ({task.customerPhone})
                      {task.imeiOrSerial && (
                        <> · IMEI: <span className="font-mono text-cyan-700 dark:text-cyan-300">{task.imeiOrSerial}</span></>
                      )}
                    </div>
                    <div className="text-slate-600 dark:text-slate-400">
                      Issue: {task.problemDescription} · Warranty: {task.warrantyDetails}
                    </div>
                    {task.assignedDriverName && (
                      <div className="text-amber-700 dark:text-amber-300 font-semibold flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5" /> Driver: {task.assignedDriverName}
                        {task.driverReceiptRef && <span className="font-mono">({task.driverReceiptRef})</span>}
                      </div>
                    )}
                    {task.companyName && (
                      <div className="text-purple-700 dark:text-purple-300 font-semibold flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5" /> Company: {task.companyName}
                        {task.companyRefNumber && <span>· Ref: {task.companyRefNumber}</span>}
                        {task.trackingNumber && <span>· Tracking: {task.trackingNumber}</span>}
                      </div>
                    )}
                    {((task.collectionFeeAmount || 0) > 0 ||
                      (task.collectedAmount || 0) > 0 ||
                      (task.paymentHistory && task.paymentHistory.length > 0)) && (
                      <div className="mt-1.5 p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                              task.paymentStatus === 'paid'
                                ? 'bg-emerald-600 text-white'
                                : task.paymentStatus === 'partial'
                                ? 'bg-amber-500 text-white'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            FEE {task.paymentStatus || 'UNPAID'}
                          </span>
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            Fee: {normalizeCurrencyCode(erpStore.settings?.currency)} {(task.collectionFeeAmount || 0).toFixed(2)}
                          </span>
                          <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                            Paid: {normalizeCurrencyCode(erpStore.settings?.currency)} {(task.collectedAmount || 0).toFixed(2)}
                          </span>
                          {Math.max(0, (task.collectionFeeAmount || 0) - (task.collectedAmount || 0)) > 0.01 && (
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              Balance: {normalizeCurrencyCode(erpStore.settings?.currency)} {Math.max(0, (task.collectionFeeAmount || 0) - (task.collectedAmount || 0)).toFixed(2)}
                            </span>
                          )}
                          {task.paymentReceiptNumber && (
                            <span className="font-mono text-[10px] text-slate-500">
                              Receipt: {task.paymentReceiptNumber}
                            </span>
                          )}
                        </div>
                        {task.paymentHistory && task.paymentHistory.length > 0 && (
                          <div className="text-[10px] text-slate-600 dark:text-slate-400 space-y-0.5 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/40">
                            {task.paymentHistory.map((ph) => (
                              <div key={ph.id} className="flex flex-wrap items-center gap-2 font-mono">
                                <span className="font-bold text-slate-700 dark:text-slate-300">{ph.receiptNumber}</span>
                                <span>· {new Date(ph.collectedAt).toLocaleDateString()}</span>
                                <span className="uppercase">· {ph.method}</span>
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">· {normalizeCurrencyCode(erpStore.settings?.currency)} {ph.amount.toFixed(2)}</span>
                                <span className="font-sans">· By {ph.collectedBy}</span>
                                {ph.notes && <span className="font-sans italic">({ph.notes})</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Stage Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPrintTask(task)}
                      className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {t('Warranty Paper')}
                    </button>

                    {!isDriver && !isSupervisor && (
                      <button
                        type="button"
                        onClick={() => openFeeModal(task)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        {t('Collect Fee')}
                      </button>
                    )}

                    {(task.collectedAmount || 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => setFeeReceiptTask(task)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        {t('Fee Receipt')}
                      </button>
                    )}

                    {!isDriver && (task.status === 'created_by_branch' || task.status === 'assigned_to_driver') && (
                      <button
                        type="button"
                        onClick={() => {
                          setAssignModalTask(task);
                          setAssignDriverId(task.assignedDriverId || drivers[0]?.id || '');
                        }}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        {t('Assign Driver')}
                      </button>
                    )}

                    {(isDriver || isAdmin) && task.status === 'assigned_to_driver' && (
                      <button
                        type="button"
                        onClick={() => handleDriverAction(task, 'collect')}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('Collect Item')}
                      </button>
                    )}

                    {(isDriver || isAdmin) && task.status === 'collected_by_driver' && (
                      <button
                        type="button"
                        onClick={() => handleDriverAction(task, 'submit')}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {t('Submit to Supervisor')}
                      </button>
                    )}

                    {(isSupervisor || isAdmin) && task.status === 'submitted_to_supervisor' && (
                      <button
                        type="button"
                        onClick={() => handleSupervisorVerify(task)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        {t('Physically Verify Receipt')}
                      </button>
                    )}

                    {(isSupervisor || isAdmin) && task.status === 'physically_verified' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCompanyModalTask(task);
                          setCompanyName(task.companyName || `${task.brandName} Official Service Center`);
                        }}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        {t('Send to Company')}
                      </button>
                    )}

                    {(isSupervisor || isAdmin) && task.status === 'sent_to_company' && (
                      <button
                        type="button"
                        onClick={() => handleComplete(task)}
                        className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('Mark Completed')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Assign Driver Modal */}
      {assignModalTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 no-print">
          <form
            onSubmit={handleAssignSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {t('Assign Driver')}: <span className="ltr-keep">{assignModalTask.warrantyRefNumber}</span>
              </h3>
              <button type="button" onClick={() => setAssignModalTask(null)}><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('Select Active Driver')} *</label>
              <select
                required
                value={assignDriverId}
                onChange={(e) => setAssignDriverId(e.target.value)}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
              >
                <option value="">-- {t('Select Driver')} --</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.phone || t('Driver')})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('Pickup Instructions')}</label>
              <textarea
                rows={2}
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                placeholder={t('Collect warranty slip + device from branch...')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAssignModalTask(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black">
                {t('Confirm Assignment')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Send to Company Modal */}
      {companyModalTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 no-print">
          <form
            onSubmit={handleSendToCompany}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {t('Send to Company')}: <span className="ltr-keep">{companyModalTask.warrantyRefNumber}</span>
              </h3>
              <button type="button" onClick={() => setCompanyModalTask(null)}><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('Company / Service Center Name')} *</label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">{t('Dispatch Date')}</label>
                <input
                  type="date"
                  value={companyDispatchDate}
                  onChange={(e) => setCompanyDispatchDate(e.target.value)}
                  className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">{t('Company Ref #')}</label>
                <input
                  type="text"
                  value={companyRefNumber}
                  onChange={(e) => setCompanyRefNumber(e.target.value)}
                  placeholder="RMA-..."
                  className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('Tracking Number / Receipt')}</label>
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder={t('Courier or center receipt #')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCompanyModalTask(null)} className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black">
                {t('Confirm Dispatch')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shared Global Print Modal for WARRANTY SHEET (Customer Copy + Warranty Copy & POS Receipt) */}
      {printTask && (
        <InvoiceModal
          invoice={printTask}
          type="warranty"
          initialPrintFormat="warranty_a4"
          currentUser={currentUser}
          onClose={() => setPrintTask(null)}
        />
      )}

      {/* Collect Warranty Fee Modal */}
      {feeModalTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 no-print">
          <form
            onSubmit={handleCollectFeeSubmit}
            className="bg-white dark:bg-slate-900 border border-emerald-400 dark:border-emerald-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-600" />
                {t('Collect Warranty Fee')}: <span className="ltr-keep">{feeModalTask.warrantyRefNumber}</span>
              </h3>
              <button type="button" onClick={() => setFeeModalTask(null)}><X className="w-4 h-4" /></button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="font-bold text-slate-900 dark:text-white">
                {feeModalTask.customerName} (<span className="ltr-keep">{feeModalTask.customerPhone}</span>)
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                {feeModalTask.brandName} · {feeModalTask.productName}
              </div>
              {(feeModalTask.collectedAmount || 0) > 0 && (
                <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  {t('Already Paid')}: <span className="ltr-keep">{normalizeCurrencyCode(erpStore.settings?.currency)} {(feeModalTask.collectedAmount || 0).toFixed(2)}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">{`${t('Total Fee')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={feeTotalInput}
                  onChange={(e) => setFeeTotalInput(e.target.value)}
                  placeholder={t('Optional total fee')}
                  className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">{`${t('Paying Now')} (${normalizeCurrencyCode(erpStore.settings?.currency)})`} *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={feePayingNowInput}
                  onChange={(e) => setFeePayingNowInput(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-emerald-400 text-slate-900 dark:text-white font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold mb-1">{t('Payment Method')} *</label>
              <select
                value={feeMethod}
                onChange={(e) => setFeeMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold"
              >
                <option value="cash">{t('Cash')}</option>
                <option value="card">{t('Card / POS')}</option>
                <option value="bank_transfer">{t('Bank Transfer')}</option>
              </select>
            </div>

            <div>
              <label className="block font-bold mb-1">{t('Payment Notes / Reference')}</label>
              <input
                type="text"
                value={feeNotes}
                onChange={(e) => setFeeNotes(e.target.value)}
                placeholder={t('Warranty inspection / courier / service fee...')}
                className="w-full px-3 py-2 text-base md:text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFeeModalTask(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={collectingFee}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black disabled:opacity-50"
              >
                {collectingFee ? t('Recording...') : t('Record Fee & View Receipt')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Warranty Fee Receipt Modal */}
      {feeReceiptTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white text-slate-950 rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-300 shadow-2xl my-auto text-xs">
            <div className="flex items-center justify-between border-b border-slate-300 pb-3 no-print">
              <h3 className="text-sm font-black flex items-center gap-2">
                <Receipt className="w-4 h-4 text-emerald-600" />
                {t('Warranty Fee Receipt Preview')}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const task = feeReceiptTask;
                    setFeeReceiptTask(null);
                    setPrintTask(task);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white font-black"
                >
                  <Printer className="w-4 h-4" /> {t('Print Fee Receipt / Warranty Sheet')}
                </button>
                <button
                  type="button"
                  onClick={() => setFeeReceiptTask(null)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div dir="ltr" className="border-2 border-slate-900 p-5 space-y-4">
              <div className="flex items-start justify-between border-b border-slate-400 pb-3">
                <div>
                  <div className="text-lg font-black">{erpStore.settings.shopNameEn}</div>
                  <div className="font-bold text-slate-700">
                    {feeReceiptTask.branchName} ({getBranchCode(feeReceiptTask.branchId)})
                  </div>
                  <div className="text-[11px] text-slate-600">{erpStore.settings.phone}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-bold uppercase text-slate-600">Warranty Fee Receipt</div>
                  <div className="text-sm font-mono font-black">
                    {feeReceiptTask.paymentReceiptNumber || feeReceiptTask.warrantyRefNumber}
                  </div>
                  <div className="text-[11px]">Warranty Ref: {feeReceiptTask.warrantyRefNumber}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-b border-slate-300 pb-3">
                <div>
                  <div><span className="font-bold">Customer:</span> {feeReceiptTask.customerName}</div>
                  <div><span className="font-bold">Phone:</span> {feeReceiptTask.customerPhone}</div>
                </div>
                <div>
                  <div><span className="font-bold">Product:</span> {feeReceiptTask.brandName} · {feeReceiptTask.productName}</div>
                  <div><span className="font-bold">Status:</span> {(feeReceiptTask.paymentStatus || 'paid').toUpperCase()}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-300 font-mono text-center">
                <div>
                  <div className="text-[10px] font-sans uppercase text-slate-500">Total Fee</div>
                  <div className="font-black text-sm">{normalizeCurrencyCode(erpStore.settings?.currency)} {(feeReceiptTask.collectionFeeAmount || feeReceiptTask.collectedAmount || 0).toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans uppercase text-slate-500">Total Paid</div>
                  <div className="font-black text-sm text-emerald-700">{normalizeCurrencyCode(erpStore.settings?.currency)} {(feeReceiptTask.collectedAmount || 0).toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-[10px] font-sans uppercase text-slate-500">Balance Due</div>
                  <div className="font-black text-sm text-rose-700">
                    {normalizeCurrencyCode(erpStore.settings?.currency)} {Math.max(0, (feeReceiptTask.collectionFeeAmount || 0) - (feeReceiptTask.collectedAmount || 0)).toFixed(2)}
                  </div>
                </div>
              </div>

              {feeReceiptTask.paymentHistory && feeReceiptTask.paymentHistory.length > 0 && (
                <table className="w-full text-left border-collapse border border-slate-300 text-[11px]">
                  <thead className="bg-slate-100 uppercase font-bold">
                    <tr>
                      <th className="p-1.5 border border-slate-300">Receipt #</th>
                      <th className="p-1.5 border border-slate-300">Date</th>
                      <th className="p-1.5 border border-slate-300">Method</th>
                      <th className="p-1.5 border border-slate-300 text-right">Amount</th>
                      <th className="p-1.5 border border-slate-300">Collected By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feeReceiptTask.paymentHistory.map((ph) => (
                      <tr key={ph.id}>
                        <td className="p-1.5 border border-slate-300 font-mono font-bold">{ph.receiptNumber}</td>
                        <td className="p-1.5 border border-slate-300">{new Date(ph.collectedAt).toLocaleDateString()}</td>
                        <td className="p-1.5 border border-slate-300 uppercase">{ph.method}</td>
                        <td className="p-1.5 border border-slate-300 text-right font-mono font-bold">{normalizeCurrencyCode(erpStore.settings?.currency)} {ph.amount.toFixed(2)}</td>
                        <td className="p-1.5 border border-slate-300">{ph.collectedBy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              <div className="flex justify-between pt-4 border-t border-slate-300 text-[11px]">
                <div>
                  <span className="font-bold">Customer Signature:</span> ___________________
                </div>
                <div>
                  <span className="font-bold">Authorized Stamp / Sign:</span> ___________________
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
