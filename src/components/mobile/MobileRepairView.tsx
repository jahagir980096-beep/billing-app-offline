import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Phone,
  Plus,
  Search,
  Smartphone,
  Wrench,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, ServiceJob, ServiceStatus } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { isReadOnlySupervisor } from '../../services/security';
import { roundMoney, subMoney } from '../../utils/moneyMath';

export interface MobileRepairViewProps {
  currentUser: EmployeeUser;
}

export const MobileRepairView: React.FC<MobileRepairViewProps> = ({ currentUser }) => {
  const { t } = useLanguage();
  const todayStr = useShopTodayYmd();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ServiceStatus>('all');
  const [isNewOpen, setIsNewOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setRefreshTick((n) => n + 1)), []);

  // New Repair Entry fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [imeiOrSerial, setImeiOrSerial] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [technicianName, setTechnicianName] = useState(currentUser.name);
  const [serviceCharge, setServiceCharge] = useState('0');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [status, setStatus] = useState<ServiceStatus>('Received');

  const jobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return erpStore
      .filterByBranch(erpStore.serviceJobs, erpStore.activeBranchId)
      .filter((j) => {
        if (statusFilter !== 'all' && j.status !== statusFilter) return false;
        if (!q) return true;
        return (
          (j.jobNumber || '').toLowerCase().includes(q) ||
          (j.customerName || '').toLowerCase().includes(q) ||
          (j.customerPhone || '').toLowerCase().includes(q) ||
          (j.model || '').toLowerCase().includes(q) ||
          (j.imeiOrSerial || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 50);
  }, [query, statusFilter, refreshTick]);

  const handleSaveRepair = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !customerName.trim()) return;
    const chargeVal = Math.max(0, roundMoney(Number(serviceCharge || 0)));
    const advVal = Math.max(0, Math.min(chargeVal, roundMoney(Number(advancePaid || 0))));
    const balVal = Math.max(0, subMoney(chargeVal, advVal));
    const job: ServiceJob = {
      id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      branchId: activeBranchId,
      jobNumber: `JOB-${Date.now().toString().slice(-6)}`,
      serviceDate: todayStr,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || '—',
      deviceType: 'Mobile',
      brand: brand.trim() || 'Mobile',
      model: model.trim() || 'Device',
      imeiOrSerial: imeiOrSerial.trim() || '—',
      problemDescription: problemDescription.trim() || 'Repairing',
      accessoriesReceived: 'Device Only',
      technicianName: technicianName.trim() || currentUser.name,
      status,
      partsUsed: [],
      partsCost: 0,
      labourCharge: chargeVal,
      totalAmount: chargeVal,
      advancePaid: advVal,
      balanceDue: balVal,
      createdBy: currentUser.name,
      createdAt: new Date().toISOString(),
    };
    erpStore.serviceJobs.unshift(job);
    erpStore.persistDoc('service_jobs', job.id, job);
    erpStore.addAuditLog(
      'CREATE_SERVICE_JOB',
      'service_jobs',
      job.id,
      `Mobile Repair Job ${job.jobNumber} (${job.customerName})`,
      currentUser.name,
      currentUser.role,
      activeBranchId
    );
    erpStore.notify();

    setCustomerName('');
    setCustomerPhone('');
    setBrand('');
    setModel('');
    setImeiOrSerial('');
    setProblemDescription('');
    setServiceCharge('0');
    setAdvancePaid('0');
    setIsNewOpen(false);
    setRefreshTick((v) => v + 1);
  };

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-repair="true">
      {/* Search + New Repair Entry */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search Job#, customer, model, IMEI...')}
            className="erp-m-input pl-10 pr-3"
          />
        </div>
        {!isReadOnly && (
          <button
            type="button"
            onClick={() => setIsNewOpen(true)}
            className="shrink-0 min-h-[44px] px-3.5 rounded-2xl bg-[#7D1747] text-white text-xs font-bold flex items-center gap-1 shadow-sm erp-m-tap"
          >
            <Plus className="w-4 h-4" />
            {t('New Job')}
          </button>
        )}
      </div>

      {/* Status Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar pb-0.5">
        {(
          [
            { id: 'all', label: `${t('All')} (${jobs.length})` },
            { id: 'Received', label: t('Received') },
            { id: 'In Progress', label: t('In Progress') },
            { id: 'Ready', label: t('Ready') },
            { id: 'Delivered', label: t('Delivered') },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStatusFilter(s.id)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold erp-m-tap ${
              statusFilter === s.id ? 'bg-[#7D1747] text-white' : 'erp-m-card text-slate-700 dark:text-slate-200'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Repair Job Cards */}
      <div className="space-y-2.5">
        {jobs.length === 0 ? (
          <div className="erp-m-card p-6 text-center text-xs text-slate-500">
            {t('No repair jobs found for this branch.')}
          </div>
        ) : (
          jobs.map((job) => (
            <div key={job.id} className="erp-m-card p-3.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#7D1747] shrink-0" />
                    <span className="truncate">{job.brand} {job.model}</span>
                  </div>
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mt-0.5">
                    {job.customerName} · <span className="font-mono ltr-keep">{job.customerPhone}</span>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                  {String(job.status || 'received').replace(/_/g, ' ')}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-500 line-clamp-2">{job.problemDescription}</div>
              <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/70 dark:border-slate-700/60 text-[10.5px] font-mono ltr-keep">
                <span className="text-slate-500">{job.jobNumber} · {job.technicianName}</span>
                <span className="font-black text-emerald-700 dark:text-emerald-400">
                  {currency} {Number(job.totalAmount || 0).toFixed(2)}
                  {Number(job.balanceDue || 0) > 0 && (
                    <span className="text-rose-600 ml-1">({t('Due')} {Number(job.balanceDue).toFixed(2)})</span>
                  )}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* New Repair Entry Bottom Sheet */}
      {isNewOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setIsNewOpen(false)}>
            <form className="erp-m-sheet" onSubmit={handleSaveRepair} onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#7D1747]" />
                  {t('New Mobile Repair Entry')}
                </h3>
                <button type="button" onClick={() => setIsNewOpen(false)} className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Customer Name')} *</label>
                    <input type="text" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="erp-m-input" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 mb-1">
                      <Phone className="w-3 h-3" /> {t('Phone')}
                    </label>
                    <input type="tel" inputMode="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Device Brand')}</label>
                    <input type="text" placeholder="Apple / Samsung" value={brand} onChange={(e) => setBrand(e.target.value)} className="erp-m-input" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Device Model')}</label>
                    <input type="text" placeholder="iPhone 15 Pro" value={model} onChange={(e) => setModel(e.target.value)} className="erp-m-input" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">IMEI / Serial</label>
                    <input type="text" value={imeiOrSerial} onChange={(e) => setImeiOrSerial(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Technician')}</label>
                    <input type="text" value={technicianName} onChange={(e) => setTechnicianName(e.target.value)} className="erp-m-input" />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Problem Description')}</label>
                  <input type="text" placeholder={t('LCD broken, charging port, battery...')} value={problemDescription} onChange={(e) => setProblemDescription(e.target.value)} className="erp-m-input" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Charge')}</label>
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={serviceCharge} onChange={(e) => setServiceCharge(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Advance')}</label>
                    <input type="number" inputMode="decimal" min="0" step="0.01" value={advancePaid} onChange={(e) => setAdvancePaid(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Status')}</label>
                    <select value={status} onChange={(e) => setStatus(e.target.value as ServiceStatus)} className="erp-m-input text-xs px-2">
                      <option value="Received">{t('Received')}</option>
                      <option value="In Progress">{t('In Progress')}</option>
                      <option value="Ready">{t('Ready')}</option>
                      <option value="Delivered">{t('Delivered')}</option>
                    </select>
                  </div>
                </div>
              </div>
              <div className="px-4 pt-2 pb-1 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button type="button" onClick={() => setIsNewOpen(false)} className="min-h-[46px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold erp-m-tap">{t('Cancel')}</button>
                <button type="submit" className="flex-1 min-h-[46px] rounded-2xl bg-emerald-600 text-white text-sm font-black flex items-center justify-center gap-1.5 erp-m-tap">
                  <CheckCircle2 className="w-4 h-4" /> {t('Save Repair Job')}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
