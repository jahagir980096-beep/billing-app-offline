import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Plus,
  Search,
  CheckCircle2,
  AlertCircle,
  Shield,
  Printer,
  RotateCcw,
  Trash2,
  X,
  ArrowLeft,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { resolveCommonPrintHeaderData } from '../utils/commonPrintHeader';
import {
  ServiceJob,
  ServiceStatus,
  ServiceAccessoriesChecklist,
  WarrantyTicket,
  WarrantyStatus,
  EmployeeUser,
} from '../types/erp';
import { isAdminRole, isReadOnlySupervisor } from '../services/security';
import { InvoiceModal } from './InvoiceModal';
import { getQatarTodayYmd, getQatarYear } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { DocumentActionBar } from './DocumentActionBar';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import type { BillPrinterProfile } from '../services/printerProfileService';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintFooter, UnifiedPrintHeader } from './UnifiedPrintHeader';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';

interface RepairServiceViewProps {
  currentUser: EmployeeUser;
  initialTab?: 'jobs' | 'warranty';
  onBack?: () => void;
}

export const RepairServiceView: React.FC<RepairServiceViewProps> = ({
  currentUser,
  initialTab = 'jobs',
  onBack,
}) => {
  const { t, dir, isRtl } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);

  const [activeTab, setActiveTab] = useState<'jobs' | 'warranty'>(initialTab);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [printingHandoverSlip, setPrintingHandoverSlip] = useState<ServiceJob | null>(null);
  const [handoverPrintFormat, setHandoverPrintFormat] = useState<'58mm' | '76mm' | 'a5'>('76mm');
  const handoverPrintRef = useRef<HTMLDivElement>(null);
  const [selectedJobWarrantyA4, setSelectedJobWarrantyA4] = useState<ServiceJob | null>(null);
  const [printingRmaWarrantyA4, setPrintingRmaWarrantyA4] = useState<WarrantyTicket | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Warranty Paper / Customer Handover Slip Form State (Strictly Non-Billing Receipt)
  const [jobNumber, setJobNumber] = useState(`WP-${getQatarYear()}-${Date.now().toString().slice(-4)}`);
  const [originalInvoiceNumber, setOriginalInvoiceNumber] = useState('');
  const [serviceDate, setServiceDate] = useState(getQatarTodayYmd());
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deviceType, setDeviceType] = useState('Mobile Phone');
  const [brand, setBrand] = useState('Apple');
  const [model, setModel] = useState('');
  const [imeiOrSerial, setImeiOrSerial] = useState('');
  const [imei2, setImei2] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [simTrayStatus, setSimTrayStatus] = useState<'Present' | 'Removed / Returned to Customer' | 'Missing / Damaged'>('Present');
  const [memoryCardStatus, setMemoryCardStatus] = useState<'Not Included' | 'Included with Device' | 'Returned to Customer'>('Not Included');
  const [checklist, setChecklist] = useState<ServiceAccessoriesChecklist>({
    simCard: false,
    battery: true,
    charger: false,
    antenna: false,
    memoryCard: false,
    backCover: true,
    other: '',
  });
  const [receivedByName, setReceivedByName] = useState(currentUser.name);
  const [status, setStatus] = useState<ServiceStatus>('Received');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [warrantyDetails, setWarrantyDetails] = useState('Customer must present this handover receipt slip when collecting the device.');
  const [authorizedSignature, setAuthorizedSignature] = useState(currentUser.name);
  const [customerSignature, setCustomerSignature] = useState('');
  const [notes, setNotes] = useState('');

  // Warranty RMA State
  const [isRmaFormOpen, setIsRmaFormOpen] = useState(false);
  const [rmaCustomerName, setRmaCustomerName] = useState('');
  const [rmaCustomerPhone, setRmaCustomerPhone] = useState('');
  const [rmaItemType, setRmaItemType] = useState<'mobile' | 'watch' | 'service' | 'electronics'>('mobile');
  const [rmaBrand, setRmaBrand] = useState('Apple');
  const [rmaModel, setRmaModel] = useState('');
  const [rmaImei, setRmaImei] = useState('');
  const [rmaProblem, setRmaProblem] = useState('');
  const [rmaServiceCenter, setRmaServiceCenter] = useState('Authorized Apple Service Center Doha');
  const [rmaExpectedReturn, setRmaExpectedReturn] = useState('');
  const [printingRma, setPrintingRma] = useState<WarrantyTicket | null>(null);
  const rmaPrintRef = useRef<HTMLDivElement>(null);

  // Soft Delete Archive Modal for Service Jobs
  const [archiveJob, setArchiveJob] = useState<ServiceJob | null>(null);
  const [archiveReason, setArchiveReason] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleConfirmArchiveJob = () => {
    if (!archiveJob) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!archiveReason.trim()) {
      setErrorMsg(t('Audit reason is required to archive a service job.'));
      return;
    }
    try {
      erpStore.softDeleteServiceJob(archiveJob.id, archiveReason.trim(), currentUser.name, currentUser.role);
      setSuccessMsg(`${t('Service Job')} ${archiveJob.jobNumber} ${t('moved to Data Recovery archive.')}`);
      setArchiveJob(null);
      setArchiveReason('');
    } catch (err: any) {
      setErrorMsg(err.message || t('Archive failed.'));
    }
  };

  const statuses: ServiceStatus[] = [
    'Received',
    'Under Inspection',
    'Waiting for Parts',
    'In Progress',
    'Completed',
    'Ready',
    'Delivered',
    'Cancelled',
  ];

  const formatChecklistSummary = (c: ServiceAccessoriesChecklist) => {
    const items: string[] = [];
    items.push(`SIM Tray: ${simTrayStatus}`);
    items.push(`Memory Card: ${memoryCardStatus}`);
    if (c.simCard) items.push('SIM Card Included');
    if (c.battery) items.push('Battery');
    if (c.charger) items.push('Charger');
    if (c.antenna) items.push('Stylus / Antenna');
    if (c.memoryCard) items.push('Memory Card Included');
    if (c.backCover) items.push('Back Cover');
    if (c.other.trim()) items.push(c.other.trim());
    return items.join(' | ');
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isReadOnly) return;
    if (!customerName.trim() || !customerPhone.trim()) {
      setErrorMsg(t('Customer Name and Phone Number are required on the handover slip.'));
      return;
    }
    if (!model.trim() || !problemDescription.trim()) {
      setErrorMsg(t('Device Model and Problem / Condition Description are required.'));
      return;
    }

    try {
      const job = await erpStore.saveServiceJob(
        {
          branchId:
            erpStore.activeBranchId === 'ALL'
              ? erpStore.getDefaultBranchId(currentUser.branchId)
              : erpStore.activeBranchId,
          jobNumber,
          originalInvoiceNumber: originalInvoiceNumber.trim() || undefined,
          serviceDate,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          deviceType,
          brand: brand.trim() || 'Mobile',
          model: model.trim(),
          imeiOrSerial: imeiOrSerial.trim() || 'N/A',
          imei2: imei2.trim() || undefined,
          problemDescription: problemDescription.trim(),
          accessoriesReceived: formatChecklistSummary(checklist),
          accessoriesChecklist: checklist,
          technicianName: receivedByName.trim() || currentUser.name,
          status,
          partsUsed: [],
          partsCost: 0,
          labourCharge: 0,
          totalAmount: 0,
          advancePaid: 0,
          balanceDue: 0,
          deliveryDate,
          warrantyDetails: warrantyDetails.trim(),
          customerSignature: customerSignature.trim() || undefined,
          technicianSignature: authorizedSignature.trim() || currentUser.name,
          notes: notes.trim(),
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );

      setPrintingHandoverSlip(job);
      setIsFormOpen(false);
      setJobNumber(`WP-${getQatarYear()}-${Date.now().toString().slice(-4)}`);
      setOriginalInvoiceNumber('');
      setCustomerName('');
      setCustomerPhone('');
      setModel('');
      setImeiOrSerial('');
      setImei2('');
      setProblemDescription('');
      setNotes('');
      setCustomerSignature('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Error saving handover receipt slip');
    }
  };

  const handleStatusChange = async (job: ServiceJob, newStatus: ServiceStatus) => {
    if (isReadOnly) return;
    try {
      await erpStore.saveServiceJob({ ...job, status: newStatus }, currentUser.name, currentUser.role);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleCreateWarrantyRma = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isReadOnly) return;
    if (!rmaCustomerPhone.trim()) {
      setErrorMsg(t('Customer Mobile Number is MANDATORY on Warranty Bills!'));
      return;
    }
    try {
      const ticket = erpStore.saveWarrantyTicket(
        {
          branchId: erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId,
          rmaNumber: `RMA-${getQatarYear()}-${Date.now().toString().slice(-4)}`,
          customerName: rmaCustomerName.trim() || 'Cash Customer',
          customerPhone: rmaCustomerPhone.trim(),
          itemType: rmaItemType,
          brand: rmaBrand.trim(),
          model: rmaModel.trim(),
          imeiOrSerial: rmaImei.trim(),
          problemDescription: rmaProblem.trim(),
          sentDate: getQatarTodayYmd(),
          serviceCenterName: rmaServiceCenter.trim(),
          expectedReturnDate: rmaExpectedReturn || undefined,
          status: 'sent_to_service_center',
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setIsRmaFormOpen(false);
      setRmaCustomerName('');
      setRmaCustomerPhone('');
      setRmaModel('');
      setRmaImei('');
      setRmaProblem('');
      setPrintingRma(ticket);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleReceiveWarrantyReturn = (ticket: WarrantyTicket, statusVal: WarrantyStatus) => {
    if (isReadOnly) return;
    try {
      erpStore.saveWarrantyTicket(
        {
          ...ticket,
          status: statusVal,
          receivedDate: getQatarTodayYmd(),
          receivedBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const scopedJobs = erpStore.filterByBranch(erpStore.serviceJobs);
  const scopedWarranty = erpStore.filterByBranch(erpStore.warrantyTickets);

  const slipBranch = printingHandoverSlip
    ? erpStore.branches.find((b) => b.id === (printingHandoverSlip.branchId || currentUser.branchId))
    : undefined;

  return (
    <div dir={dir} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <span className="w-8 h-8 rounded-lg bg-teal-100 dark:bg-teal-500/20 text-teal-700 dark:text-teal-400 flex items-center justify-center font-bold">
              <FileText className="w-4 h-4" />
            </span>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">
              {t('Warranty Paper Creator')}
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {t('Customer Device Handover Receipt Slips (non-billing submission proof) & Warranty RMA Send/Receive tracking')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className={`px-3.5 py-1.5 rounded-lg transition ${
                activeTab === 'jobs' ? 'bg-teal-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('Warranty Paper / Job Sheets')} ({scopedJobs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('warranty')}
              className={`px-3.5 py-1.5 rounded-lg transition flex items-center gap-1.5 ${
                activeTab === 'warranty' ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              {t('Warranty / RMA')} ({scopedWarranty.length})
            </button>
          </div>

          {!isReadOnly && activeTab === 'jobs' && (
            <button
              type="button"
              onClick={() => setIsFormOpen(!isFormOpen)}
              className="flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs rounded-xl transition shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{t('New Job Sheet')}</span>
            </button>
          )}

          {!isReadOnly && activeTab === 'warranty' && (
            <button
              type="button"
              onClick={() => setIsRmaFormOpen(!isRmaFormOpen)}
              className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white font-black text-xs rounded-xl transition shadow-sm"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{t('Send Item for Warranty')}</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* TAB 1: WARRANTY PAPER / CUSTOMER HANDOVER RECEIPT SLIPS */}
      {activeTab === 'jobs' && (
        <div className="space-y-5">
          {isFormOpen && !isReadOnly && (
            <form onSubmit={handleSaveJob} className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-teal-400 dark:border-teal-500/40 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-black text-slate-900 dark:text-white text-sm">
                    {t('Customer Device Handover Receipt Slip (Warranty / Service Proof)')}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('Strictly a customer submission proof receipt — no pricing, labor charges, or billing fields.')}
                  </p>
                </div>
                <span className="font-mono text-xs text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-slate-950 px-3 py-1 rounded-lg border border-teal-300 dark:border-slate-800 font-bold" dir="ltr">
                  {jobNumber}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Received Date *')}</label>
                  <input
                    type="date"
                    value={serviceDate}
                    onChange={(e) => setServiceDate(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Customer Name *')}</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={t('Full customer name')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Customer Phone Number *')}</label>
                  <PhoneNumberInput
                    value={customerPhone}
                    onChange={setCustomerPhone}
                    defaultCountryCode={erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                    placeholder="9800961009"
                    required
                    ariaLabel={t('Customer Phone Number *')}
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Original Invoice # (Optional)')}</label>
                  <input
                    type="text"
                    value={originalInvoiceNumber}
                    onChange={(e) => setOriginalInvoiceNumber(e.target.value)}
                    placeholder="INV-..."
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Device Type')}</label>
                  <select
                    value={deviceType}
                    onChange={(e) => setDeviceType(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Mobile Phone">{t('Mobile Phone')}</option>
                    <option value="Smart Watch">{t('Smart Watch')}</option>
                    <option value="Tablet / iPad">{t('Tablet / iPad')}</option>
                    <option value="Electronics">{t('Electronics')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Brand')}</label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Device Model *')}</label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="iPhone 15 Pro / Galaxy S24"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('IMEI 1 / Serial Number')}</label>
                  <input
                    type="text"
                    value={imeiOrSerial}
                    onChange={(e) => setImeiOrSerial(e.target.value)}
                    placeholder="15-digit IMEI"
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('IMEI 2 (Optional)')}</label>
                  <input
                    type="text"
                    value={imei2}
                    onChange={(e) => setImei2(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('SIM Tray Status')}</label>
                  <select
                    value={simTrayStatus}
                    onChange={(e) => setSimTrayStatus(e.target.value as any)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Present">{t('Present (In Device)')}</option>
                    <option value="Removed / Returned to Customer">{t('Removed / Returned to Customer')}</option>
                    <option value="Missing / Damaged">{t('Missing / Damaged')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Memory Card Status')}</label>
                  <select
                    value={memoryCardStatus}
                    onChange={(e) => setMemoryCardStatus(e.target.value as any)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Not Included">{t('Not Included')}</option>
                    <option value="Included with Device">{t('Included with Device')}</option>
                    <option value="Returned to Customer">{t('Returned to Customer')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Expected Return Date')}</label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
                    {t('Problem / Fault & Physical Condition Details *')}
                  </label>
                  <textarea
                    rows={2}
                    value={problemDescription}
                    onChange={(e) => setProblemDescription(e.target.value)}
                    placeholder={t('Describe device issue, screen cracks, scratches, liquid damage, dead/no power, etc...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
              </div>

              {/* SIM / Memory Card & Accessories Received Checklist */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <span className="font-bold text-teal-700 dark:text-teal-300 block uppercase text-[11px]">
                  {t('SIM / Memory Card & Accessories Submitted Checklist')}
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {[
                    { key: 'simCard', label: 'SIM Card' },
                    { key: 'memoryCard', label: 'Memory Card' },
                    { key: 'battery', label: 'Battery' },
                    { key: 'backCover', label: 'Back Cover' },
                    { key: 'charger', label: 'Charger' },
                    { key: 'antenna', label: 'Stylus / Box' },
                  ].map((item) => (
                    <label key={item.key} className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-300 dark:border-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={(checklist as any)[item.key]}
                        onChange={(e) => setChecklist({ ...checklist, [item.key]: e.target.checked })}
                        className="accent-teal-500"
                      />
                      <span className="text-slate-800 dark:text-slate-200">{t(item.label)}</span>
                    </label>
                  ))}
                  <input
                    type="text"
                    value={checklist.other}
                    onChange={(e) => setChecklist({ ...checklist, other: e.target.value })}
                    placeholder={t('Other item / case...')}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Handover Terms & Signatures (NO Pricing / Billing Fields) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Received By (Shop Staff)')}</label>
                  <input
                    type="text"
                    value={receivedByName}
                    onChange={(e) => setReceivedByName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Handover / Warranty Note')}</label>
                  <input
                    type="text"
                    value={warrantyDetails}
                    onChange={(e) => setWarrantyDetails(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Customer Signature / Name')}</label>
                  <input
                    type="text"
                    value={customerSignature}
                    onChange={(e) => setCustomerSignature(e.target.value)}
                    placeholder={t('Signed by customer on handover')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Authorized Shop Signature')}</label>
                  <input
                    type="text"
                    value={authorizedSignature}
                    onChange={(e) => setAuthorizedSignature(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  {t('Customer Handover Proof Only — Zero pricing or billing amounts printed on this slip.')}
                </span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setIsFormOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold">
                    {t('Cancel')}
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-black"
                  >
                    {t('Save & Print Handover Slip')}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Search & Status Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Search Slip #, Customer, Phone, Model, IMEI...')}
                className="bg-transparent text-base md:text-xs text-slate-900 dark:text-white focus:outline-none w-full"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs text-slate-900 dark:text-white"
            >
              <option value="all">{t('All Statuses')}</option>
              {statuses.map((s) => (
                <option key={s} value={s}>{t(s)}</option>
              ))}
            </select>
          </div>

          {/* Handover Slips Table (Strictly Non-Billing — No Total / Balance Columns) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-sm">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 text-start whitespace-nowrap">{t('Slip #')}</th>
                  <th className="px-2.5 py-2 text-start whitespace-nowrap">{t('Date')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Customer & Phone')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Device & IMEI')}</th>
                  <th className="px-2.5 py-2 text-start">{t('SIM / Card & Accessories')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Problem / Condition')}</th>
                  <th className="px-2.5 py-2 text-start whitespace-nowrap">{t('Status')}</th>
                  <th className="px-2.5 py-2 text-center whitespace-nowrap">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {scopedJobs
                  .filter((job) => {
                    const q = search.toLowerCase();
                    const m =
                      job.jobNumber.toLowerCase().includes(q) ||
                      job.customerName.toLowerCase().includes(q) ||
                      (job.customerPhone || '').toLowerCase().includes(q) ||
                      job.model.toLowerCase().includes(q) ||
                      job.imeiOrSerial.toLowerCase().includes(q);
                    const s = statusFilter === 'all' || job.status === statusFilter;
                    return m && s;
                  })
                  .map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                      <td className="px-2.5 py-2 font-mono font-bold text-teal-700 dark:text-teal-300 whitespace-nowrap" dir="ltr">{job.jobNumber}</td>
                      <td className="px-2.5 py-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap" dir="ltr">{job.serviceDate}</td>
                      <td className="px-2.5 py-2">
                        <div className="font-bold text-slate-900 dark:text-white leading-snug">{job.customerName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono leading-tight" dir="ltr">{job.customerPhone}</div>
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="text-slate-900 dark:text-white font-semibold leading-snug">{job.brand} {job.model}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono leading-tight" dir="ltr">
                          {job.imeiOrSerial}{job.imei2 ? ` / ${job.imei2}` : ''}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300 max-w-[165px] truncate" title={job.accessoriesReceived}>
                        {job.accessoriesReceived}
                      </td>
                      <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300 max-w-[185px] truncate" title={job.problemDescription}>
                        {job.problemDescription}
                      </td>
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        <select
                          value={job.status}
                          disabled={isReadOnly}
                          onChange={(e) => handleStatusChange(job, e.target.value as ServiceStatus)}
                          className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-[11px] font-bold text-slate-800 dark:text-slate-200"
                        >
                          {statuses.map((st) => (
                            <option key={st} value={st}>{t(st)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2.5 py-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPrintingHandoverSlip(job);
                            }}
                            title={t('Open Print Preview & Select Paper Size / Printer')}
                            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>{t('Print')}</span>
                          </button>
                          {!isReadOnly && isAdminRole(currentUser.role) && (
                            <button
                              type="button"
                              onClick={() => {
                                setArchiveJob(job);
                                setArchiveReason('');
                              }}
                              title={t('Archive Handover Slip (Soft Delete)')}
                              className="p-1.5 rounded-lg bg-rose-50 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-slate-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                {scopedJobs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-slate-500 dark:text-slate-400">
                      {t('No customer handover slips created yet. Click "New Job Sheet" to issue a warranty/service receipt.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: WARRANTY / RMA SEND & RECEIVE */}
      {activeTab === 'warranty' && (
        <div className="space-y-6">
          {isRmaFormOpen && !isReadOnly && (
            <form onSubmit={handleCreateWarrantyRma} className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-amber-400 dark:border-amber-500/40 space-y-4 shadow-sm">
              <h3 className="font-black text-slate-900 dark:text-white text-sm border-b border-slate-200 dark:border-slate-800 pb-2">
                {t('Send Customer Item for Warranty / Service Center')}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Customer Name *')}</label>
                  <input
                    type="text"
                    value={rmaCustomerName}
                    onChange={(e) => setRmaCustomerName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-amber-700 dark:text-amber-400 block mb-1 font-bold">{t('Customer Mobile Number (Mandatory) *')}</label>
                  <PhoneNumberInput
                    value={rmaCustomerPhone}
                    onChange={setRmaCustomerPhone}
                    defaultCountryCode={erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                    placeholder="9800961009"
                    borderClassName="border-amber-500"
                    required
                    ariaLabel={t('Customer Mobile Number (Mandatory) *')}
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Category')}</label>
                  <select
                    value={rmaItemType}
                    onChange={(e) => setRmaItemType(e.target.value as any)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  >
                    <option value="mobile">{t('Mobile Phone')}</option>
                    <option value="watch">{t('Watch')}</option>
                    <option value="service">{t('Service Part')}</option>
                    <option value="electronics">{t('Electronics')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Brand')}</label>
                  <input
                    type="text"
                    value={rmaBrand}
                    onChange={(e) => setRmaBrand(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Model *')}</label>
                  <input
                    type="text"
                    value={rmaModel}
                    onChange={(e) => setRmaModel(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('IMEI / Serial *')}</label>
                  <input
                    type="text"
                    value={rmaImei}
                    onChange={(e) => setRmaImei(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Service Center / Supplier')}</label>
                  <input
                    type="text"
                    value={rmaServiceCenter}
                    onChange={(e) => setRmaServiceCenter(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Expected Return Date')}</label>
                  <input
                    type="date"
                    value={rmaExpectedReturn}
                    onChange={(e) => setRmaExpectedReturn(e.target.value)}
                    dir="ltr"
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Warranty Issue Description *')}</label>
                  <input
                    type="text"
                    value={rmaProblem}
                    onChange={(e) => setRmaProblem(e.target.value)}
                    placeholder={t('Display vertical line / Face ID sensor fault...')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsRmaFormOpen(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold">
                  {t('Cancel')}
                </button>
                <button type="submit" className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-black">
                  {t('Issue Warranty Bill & Send')}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto shadow-sm">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 text-start whitespace-nowrap">{t('RMA #')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Customer & Mobile')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Device & IMEI')}</th>
                  <th className="px-2.5 py-2 text-start">{t('Service Center')}</th>
                  <th className="px-2.5 py-2 text-start whitespace-nowrap">{t('Status')}</th>
                  <th className="px-2.5 py-2 text-end whitespace-nowrap">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {scopedWarranty.map((tkt) => (
                  <tr key={tkt.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-2.5 py-2 font-mono font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap" dir="ltr">{tkt.rmaNumber}</td>
                    <td className="px-2.5 py-2">
                      <div className="font-bold text-slate-900 dark:text-white leading-snug">{tkt.customerName}</div>
                      <div className="font-mono text-emerald-600 dark:text-emerald-400 font-bold leading-tight" dir="ltr">{tkt.customerPhone}</div>
                    </td>
                    <td className="px-2.5 py-2">
                      <div className="text-slate-900 dark:text-white font-semibold leading-snug">{tkt.brand} {tkt.model}</div>
                      <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 leading-tight" dir="ltr">{tkt.imeiOrSerial}</div>
                    </td>
                    <td className="px-2.5 py-2 text-slate-700 dark:text-slate-300">{tkt.serviceCenterName}</td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold uppercase text-[10px]">
                        {t(tkt.status.replace(/_/g, ' '))}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-end whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {!isReadOnly && tkt.status === 'sent_to_service_center' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReceiveWarrantyReturn(tkt, 'received_fixed')}
                              className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold"
                            >
                              {t('Receive Fixed')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReceiveWarrantyReturn(tkt, 'received_replaced')}
                              className="px-2 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-[11px] font-bold"
                            >
                              {t('Replaced')}
                            </button>
                          </>
                        )}
                        {!isReadOnly && (tkt.status === 'received_fixed' || tkt.status === 'received_replaced') && (
                          <button
                            type="button"
                            onClick={() => handleReceiveWarrantyReturn(tkt, 'delivered_to_customer')}
                            className="px-2 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-bold"
                          >
                            {t('Deliver to Customer')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPrintingRma(tkt)}
                          title={t('Open Print Preview & Select Paper Size / Format')}
                          className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{t('Print')}</span>
                        </button>
                        {!isReadOnly && isAdminRole(currentUser.role) && (
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                erpStore.softDeleteWarrantyTicket(tkt.id, 'Archived by Admin', currentUser.name, currentUser.role);
                                setSuccessMsg(`${t('Warranty Ticket')} ${tkt.rmaNumber} ${t('moved to Data Recovery archive.')}`);
                              } catch (err: any) {
                                setErrorMsg(err?.message || t('Unable to archive warranty ticket.'));
                              }
                            }}
                            title={t('Admin Only: Archive Warranty RMA')}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-slate-700 inline-flex items-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Archive Service Job Confirmation Modal */}
      {archiveJob && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                {t('Archive Service Job (Soft Delete)')}
              </h3>
              <button type="button" onClick={() => setArchiveJob(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Archive Service Job')} <strong className="text-slate-900 dark:text-white font-mono" dir="ltr">{archiveJob.jobNumber}</strong> ({archiveJob.customerName})? {t('Recoverable anytime from Data Recovery.')}
            </p>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Audit Reason *')}</label>
              <input
                type="text"
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                placeholder={t('e.g. Cancelled duplicate job sheet')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setArchiveJob(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmArchiveJob}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black"
              >
                {t('Confirm Archive')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Warranty RMA Printable Receipt Modal */}
      {printingRma &&
        typeof document !== 'undefined' &&
        (() => {
          const rmaHeader = resolveCommonPrintHeaderData(
            printingRma.branchId || currentUser.branchId || erpStore.activeBranchId
          );
          return createPortal(
            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4">
              <div dir="ltr" className="bg-white text-slate-900 rounded-2xl w-full max-w-3xl h-[92vh] max-h-[92vh] flex flex-col overflow-hidden text-xs shadow-2xl">
                <UnifiedPrintModalChrome
                  documentTitle={`WARRANTY / RMA RECEIPT · ${printingRma.rmaNumber}`}
                  branchTitle={rmaHeader.branchTitle || rmaHeader.shopNameEn}
                  branchId={printingRma.branchId || currentUser.branchId || erpStore.activeBranchId}
                  currentUser={currentUser}
                  activePaperLabel="A5"
                  formatOptions={[{ id: 'a5', label: t('A5 Warranty Receipt') }]}
                  activeFormatId="a5"
                  onSelectFormat={() => {}}
                  extraLeftControls={
                    <button
                      type="button"
                      onClick={() => {
                        const target = printingRma;
                        setPrintingRma(null);
                        setPrintingRmaWarrantyA4(target);
                      }}
                      className="px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 inline-flex items-center gap-1 transition whitespace-nowrap"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      {t('Warranty A4 / Thermal / All Sizes')}
                    </button>
                  }
                  onTestPrint={() =>
                    printElementInHiddenIframe(rmaPrintRef.current, {
                      title: printingRma.rmaNumber,
                      pageCss: 'size: A5 portrait; margin: 8mm;',
                      dir: 'ltr',
                    })
                  }
                  onPrint={() =>
                    printElementInHiddenIframe(rmaPrintRef.current, {
                      title: printingRma.rmaNumber,
                      pageCss: 'size: A5 portrait; margin: 8mm;',
                      dir: 'ltr',
                    })
                  }
                  printLabel={t('Print Bill')}
                  onClose={() => setPrintingRma(null)}
                />
                <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-100">
                  <div ref={rmaPrintRef} data-erp-print-surface="true" className="erp-common-print-doc space-y-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm max-w-lg mx-auto">
                    <div className="text-center border-b border-slate-300 pb-3">
                      {rmaHeader.logoUrl && (
                        <img
                          src={rmaHeader.logoUrl}
                          alt={rmaHeader.shopNameEn}
                          className="max-h-10 max-w-[40mm] object-contain mx-auto mb-1 bg-white"
                        />
                      )}
                      <h3 className="text-base font-black uppercase">{rmaHeader.shopNameEn}</h3>
                      {rmaHeader.shopNameAr && (
                        <p className="text-xs font-bold text-slate-800 mt-0.5" dir="rtl">{rmaHeader.shopNameAr}</p>
                      )}
                      {rmaHeader.showBranchSubtitle && (
                        <p className="text-[11px] font-semibold text-slate-600">{rmaHeader.branchTitle}</p>
                      )}
                      {rmaHeader.address && (
                        <p className="text-[10px] text-slate-700 mt-0.5">{rmaHeader.address}</p>
                      )}
                      {rmaHeader.addressAr && (
                        <p className="text-[10px] text-slate-700 leading-snug" dir="rtl">{rmaHeader.addressAr}</p>
                      )}
                      {rmaHeader.phone && (
                        <p className="text-[10px] font-mono text-slate-600">Mob No: {rmaHeader.phone}</p>
                      )}
                      {rmaHeader.crNumber && (
                        <p className="text-[9.5px] font-mono text-slate-600">CR: {rmaHeader.crNumber}</p>
                      )}
                      <p className="text-slate-700 font-bold mt-1">OFFICIAL WARRANTY / RMA RECEIPT</p>
                      <p className="font-mono font-bold text-slate-900 mt-0.5">{printingRma.rmaNumber}</p>
                    </div>
                    <div className="space-y-1.5">
                      <div><strong>Customer:</strong> {printingRma.customerName}</div>
                      <div><strong>Mobile Number:</strong> <span className="font-mono font-bold">{printingRma.customerPhone}</span></div>
                      <div><strong>Device:</strong> {printingRma.brand} {printingRma.model}</div>
                      <div><strong>IMEI / Serial:</strong> <span className="font-mono">{printingRma.imeiOrSerial}</span></div>
                      <div><strong>Issue:</strong> {printingRma.problemDescription}</div>
                      <div><strong>Service Center:</strong> {printingRma.serviceCenterName}</div>
                      <div><strong>Sent Date:</strong> {printingRma.sentDate}</div>
                      <div><strong>Status:</strong> {printingRma.status.replace(/_/g, ' ').toUpperCase()}</div>
                    </div>
                  </div>
                </div>
                <div dir={dir} className="no-print px-5 py-3 flex flex-wrap justify-end items-center gap-2 border-t border-slate-200 shrink-0 bg-slate-50">
                  <DocumentActionBar
                    compact
                    getTargetElement={() => rmaPrintRef.current}
                    documentNumber={printingRma.rmaNumber}
                    branchName={rmaHeader.shopNameEn}
                    documentTitle="Warranty RMA Receipt"
                    pdfFormat="a5"
                    whatsappPhone={printingRma.customerPhone}
                    whatsappMessage={`${rmaHeader.shopNameEn} — Warranty RMA Receipt ${printingRma.rmaNumber} (${printingRma.brand} ${printingRma.model})`}
                    onPrint={() =>
                      printElementInHiddenIframe(rmaPrintRef.current, {
                        title: printingRma.rmaNumber,
                        pageCss: 'size: A5 portrait; margin: 8mm;',
                        dir: 'ltr',
                      })
                    }
                    printLabel={t('Print Bill')}
                    extraPrintActions={
                      <button
                        type="button"
                        onClick={() => {
                          const target = printingRma;
                          setPrintingRma(null);
                          setPrintingRmaWarrantyA4(target);
                        }}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-[11px] font-bold flex items-center gap-1"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        {t('Warranty A4 (2-Copy)')}
                      </button>
                    }
                  />
                  <button type="button" onClick={() => setPrintingRma(null)} className="px-3.5 py-1.5 bg-slate-200 hover:bg-slate-300 rounded-xl font-bold">{t('Close')}</button>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Customer Device Handover Receipt Slip Printable Modal (Pure White #FFFFFF, 58mm / 76mm Thermal, A5, & Warranty A4, ZERO Money/Price Fields) */}
      {printingHandoverSlip &&
        typeof document !== 'undefined' &&
        (() => {
          const slipHeader = resolveCommonPrintHeaderData(
            printingHandoverSlip.branchId || currentUser.branchId || erpStore.activeBranchId
          );
          return createPortal(
            <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4">
              <div dir="ltr" className={`bg-white text-slate-900 rounded-2xl w-full ${handoverPrintFormat === 'a5' ? 'max-w-4xl' : 'max-w-3xl'} h-[94vh] max-h-[94vh] flex flex-col overflow-hidden text-xs shadow-2xl`}>
                <UnifiedPrintModalChrome
                  documentTitle={`DEVICE HANDOVER SLIP · ${printingHandoverSlip.jobNumber}`}
                  branchTitle={slipHeader.branchTitle || slipHeader.shopNameEn}
                  branchId={printingHandoverSlip.branchId || currentUser.branchId || erpStore.activeBranchId}
                  currentUser={currentUser}
                  activePaperLabel={
                    handoverPrintFormat === '58mm'
                      ? '58mm'
                      : handoverPrintFormat === '76mm'
                      ? '76mm'
                      : 'A5'
                  }
                  formatOptions={[
                    { id: 'a5', label: t('A5 / A4 Slip') },
                    { id: '76mm', label: t('76mm TM-U220') },
                    { id: '58mm', label: t('58mm Thermal') },
                  ]}
                  activeFormatId={handoverPrintFormat}
                  onSelectFormat={(id) => setHandoverPrintFormat(id as '58mm' | '76mm' | 'a5')}
                  activeRollWidthMm={handoverPrintFormat === '58mm' ? 58 : 76}
                  onPrinterProfileApplied={(prof) => {
                    const billProf = prof as BillPrinterProfile;
                    if (billProf.paperSize === 'A4' || billProf.paperSize === 'HALF_A4') {
                      setHandoverPrintFormat('a5');
                    } else if (billProf.paperSize === '58mm') {
                      setHandoverPrintFormat('58mm');
                    } else {
                      setHandoverPrintFormat('76mm');
                    }
                  }}
                  extraLeftControls={
                    <button
                      type="button"
                      onClick={() => {
                        const targetJob = printingHandoverSlip;
                        setPrintingHandoverSlip(null);
                        setSelectedJobWarrantyA4(targetJob);
                      }}
                      className="px-2.5 py-1 rounded-xl text-xs font-bold border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 inline-flex items-center gap-1 transition whitespace-nowrap"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      {t('Warranty A4 (2-Copy)')}
                    </button>
                  }
                  onTestPrint={() =>
                    printElementInHiddenIframe(handoverPrintRef.current, {
                      title: printingHandoverSlip.jobNumber,
                      pageCss:
                        handoverPrintFormat === '58mm'
                          ? 'size: 58mm auto; margin: 1.5mm;'
                          : handoverPrintFormat === '76mm'
                          ? 'size: 76mm auto; margin: 2mm;'
                          : 'size: A5 portrait; margin: 8mm;',
                      dir: 'ltr',
                    })
                  }
                  onPrint={() =>
                    printElementInHiddenIframe(handoverPrintRef.current, {
                      title: printingHandoverSlip.jobNumber,
                      pageCss:
                        handoverPrintFormat === '58mm'
                          ? 'size: 58mm auto; margin: 1.5mm;'
                          : handoverPrintFormat === '76mm'
                          ? 'size: 76mm auto; margin: 2mm;'
                          : 'size: A5 portrait; margin: 8mm;',
                      dir: 'ltr',
                    })
                  }
                  printLabel={
                    handoverPrintFormat === '58mm'
                      ? t('Print 58mm Slip')
                      : handoverPrintFormat === '76mm'
                      ? t('Print 76mm Slip')
                      : t('Print A5 Slip')
                  }
                  onClose={() => setPrintingHandoverSlip(null)}
                />

                {/* Scrollable Preview Area (ONLY preview scrolls; Print button stays fixed below) */}
                <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-slate-100">
                {handoverPrintFormat === '58mm' || handoverPrintFormat === '76mm' ? (
                  /* 58mm / 76mm Thermal Job Sheet / Handover Receipt — Strictly Zero Money/Price Fields */
                  <div className="flex justify-center">
                    <div
                      ref={handoverPrintRef}
                      data-erp-print-surface="true"
                      className="erp-common-print-thermal bg-white text-black p-2.5 space-y-1.5 rounded-lg shadow border border-slate-200"
                      style={{
                        width: handoverPrintFormat === '58mm' ? '54mm' : '68mm',
                        maxWidth: handoverPrintFormat === '58mm' ? '54mm' : '68mm',
                        fontSize: handoverPrintFormat === '58mm' ? '10px' : '11px',
                        lineHeight: 1.35,
                        backgroundColor: '#FFFFFF',
                      }}
                    >
                      <UnifiedPrintHeader
                        layout="thermal"
                        branchId={printingHandoverSlip.branchId || erpStore.activeBranchId}
                        documentTitle="DEVICE HANDOVER SLIP / إيصال تسليم جهاز"
                        documentNumber={printingHandoverSlip.jobNumber}
                        subtitle="WARRANTY / SERVICE PROOF · إثبات ضمان / صيانة"
                      />
                      <div className="text-center text-[8px] font-bold uppercase">
                        NOT A SALES INVOICE · ليست فاتورة بيع
                      </div>
                      <div className="border-t border-black my-1" />

                  <div className="space-y-0.5 text-[9.5px]">
                    <div className="flex justify-between gap-1">
                      <span>Slip # / رقم:</span>
                      <span className="font-bold">{printingHandoverSlip.jobNumber}</span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span>Date / التاريخ:</span>
                      <span>{printingHandoverSlip.serviceDate}</span>
                    </div>
                    {printingHandoverSlip.deliveryDate && (
                      <div className="flex justify-between gap-1">
                        <span>Return / التسليم:</span>
                        <span>{printingHandoverSlip.deliveryDate}</span>
                      </div>
                    )}
                    {printingHandoverSlip.originalInvoiceNumber && (
                      <div className="flex justify-between gap-1">
                        <span>Ref Inv / الفاتورة:</span>
                        <span>{printingHandoverSlip.originalInvoiceNumber}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-1">
                      <span>Staff / الموظف:</span>
                      <span className="text-right break-words">{printingHandoverSlip.technicianName || printingHandoverSlip.createdBy}</span>
                    </div>
                  </div>

                  <div className="border-t border-dashed border-black my-1" />

                  <div className="space-y-0.5 text-[9.5px]">
                    <div><strong>Customer / العميل:</strong> {printingHandoverSlip.customerName}</div>
                    <div><strong>Phone / الهاتف:</strong> {printingHandoverSlip.customerPhone}</div>
                  </div>

                  <div className="border-t border-dashed border-black my-1" />

                  <div className="space-y-0.5 text-[9.5px]">
                    <div><strong>Device / الجهاز:</strong> {printingHandoverSlip.deviceType}</div>
                    <div><strong>Model / الموديل:</strong> {printingHandoverSlip.brand} {printingHandoverSlip.model}</div>
                    <div className="break-all"><strong>IMEI 1:</strong> {printingHandoverSlip.imeiOrSerial}</div>
                    {printingHandoverSlip.imei2 && (
                      <div className="break-all"><strong>IMEI 2:</strong> {printingHandoverSlip.imei2}</div>
                    )}
                    <div className="break-words">
                      <strong>SIM/Card &amp; Acc:</strong> {printingHandoverSlip.accessoriesReceived || 'Device Only'}
                    </div>
                    <div className="break-words">
                      <strong>Problem/Cond:</strong> {printingHandoverSlip.problemDescription}
                    </div>
                    <div><strong>Status:</strong> {printingHandoverSlip.status}</div>
                  </div>

                  {printingHandoverSlip.warrantyDetails && (
                    <>
                      <div className="border-t border-dashed border-black my-1" />
                      <div className="text-[8.5px] break-words">
                        <strong>Note:</strong> {printingHandoverSlip.warrantyDetails}
                      </div>
                    </>
                  )}

                  <div className="border-t border-black my-1.5" />

                  {/* Signatures Only — Zero Money/Price/Balance */}
                  <div className="space-y-3 pt-2 text-[9px]">
                    <div>
                      <div className="h-5 flex items-end justify-center text-[9px]">
                        {printingHandoverSlip.customerSignature || ''}
                      </div>
                      <div className="border-t border-dashed border-black pt-0.5 text-center font-bold uppercase">
                        Customer Signature
                      </div>
                    </div>
                    <div>
                      <div className="h-5 flex items-end justify-center text-[9px]">
                        {printingHandoverSlip.technicianSignature || printingHandoverSlip.technicianName || ''}
                      </div>
                      <div className="border-t border-dashed border-black pt-0.5 text-center font-bold uppercase">
                        Authorized Shop Signature
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* A5 / A4 Handover Slip — Pure White #FFFFFF, Zero Money/Price Fields */
              <div ref={handoverPrintRef} data-erp-print-surface="true" className="erp-common-print-doc bg-white text-black p-4 space-y-4 border border-slate-200" style={{ backgroundColor: '#FFFFFF' }}>
                <UnifiedPrintHeader
                  layout="a4"
                  branchId={printingHandoverSlip.branchId || erpStore.activeBranchId}
                  documentTitle="DEVICE HANDOVER RECEIPT"
                  documentNumber={printingHandoverSlip.jobNumber}
                  subtitle="WARRANTY / SERVICE SUBMISSION PROOF"
                />

                {/* Notice Banner */}
                <div className="border border-black px-3 py-1.5 text-center text-[11px] font-bold uppercase tracking-wide bg-white text-black">
                  CUSTOMER SUBMISSION RECEIPT ONLY — THIS IS NOT A SALES INVOICE OR BILL
                </div>

                {/* Customer & Receipt Details */}
                <div className="grid grid-cols-2 gap-3 border border-slate-400 p-3 text-[11px]">
                  <div className="space-y-1">
                    <div><strong>Customer Name:</strong> {printingHandoverSlip.customerName}</div>
                    <div><strong>Phone Number:</strong> <span className="font-mono font-bold">{printingHandoverSlip.customerPhone}</span></div>
                    {printingHandoverSlip.originalInvoiceNumber && (
                      <div><strong>Original Invoice #:</strong> <span className="font-mono">{printingHandoverSlip.originalInvoiceNumber}</span></div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div><strong>Date Received:</strong> <span className="font-mono">{printingHandoverSlip.serviceDate}</span></div>
                    {printingHandoverSlip.deliveryDate && (
                      <div><strong>Expected Return:</strong> <span className="font-mono">{printingHandoverSlip.deliveryDate}</span></div>
                    )}
                    <div><strong>Received By:</strong> {printingHandoverSlip.technicianName || printingHandoverSlip.createdBy}</div>
                    <div><strong>Current Status:</strong> {printingHandoverSlip.status}</div>
                  </div>
                </div>

                {/* Device & IMEI Details */}
                <div className="border border-slate-400 p-3 space-y-2 text-[11px]">
                  <div className="font-black uppercase text-[11px] border-b border-slate-300 pb-1">
                    Submitted Device Information
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><strong>Device Type:</strong> {printingHandoverSlip.deviceType}</div>
                    <div><strong>Brand & Model:</strong> {printingHandoverSlip.brand} {printingHandoverSlip.model}</div>
                    <div><strong>IMEI 1 / Serial:</strong> <span className="font-mono font-bold">{printingHandoverSlip.imeiOrSerial}</span></div>
                    {printingHandoverSlip.imei2 && (
                      <div><strong>IMEI 2:</strong> <span className="font-mono font-bold">{printingHandoverSlip.imei2}</span></div>
                    )}
                  </div>
                  <div className="pt-1 border-t border-slate-200">
                    <strong>SIM / Memory Card Tray & Accessories Received:</strong>{' '}
                    <span>{printingHandoverSlip.accessoriesReceived || 'Device Only'}</span>
                  </div>
                  <div className="pt-1 border-t border-slate-200">
                    <strong>Problem / Fault & Physical Condition:</strong>
                    <p className="mt-0.5 text-black whitespace-pre-wrap">{printingHandoverSlip.problemDescription}</p>
                  </div>
                  {printingHandoverSlip.warrantyDetails && (
                    <div className="pt-1 border-t border-slate-200 text-[10px] text-slate-700">
                      <strong>Handover Terms:</strong> {printingHandoverSlip.warrantyDetails}
                    </div>
                  )}
                </div>

                {/* Signatures Section */}
                <div className="grid grid-cols-2 gap-8 pt-6 text-[11px]">
                  <div className="text-center">
                    <div className="h-10 flex items-end justify-center font-semibold text-slate-800">
                      {printingHandoverSlip.customerSignature || ''}
                    </div>
                    <div className="border-t-2 border-black pt-1.5 font-black uppercase">
                      Customer Signature
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      I confirm handing over the above device & accessories
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="h-10 flex items-end justify-center font-semibold text-slate-800">
                      {printingHandoverSlip.technicianSignature || printingHandoverSlip.technicianName || ''}
                    </div>
                    <div className="border-t-2 border-black pt-1.5 font-black uppercase">
                      Authorized Shop Signature
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      {slipHeader.shopNameEn} — Official Stamp / Sign
                    </div>
                  </div>
                </div>
              </div>
            )}
                </div>

                {/* Fixed Non-Scrolling Bottom Print Bar */}
                <div dir={dir} className="no-print px-5 py-3 flex flex-wrap justify-end items-center gap-2 border-t border-slate-200 shrink-0 bg-slate-50">
                  <DocumentActionBar
                    compact
                    getTargetElement={() => handoverPrintRef.current}
                    documentNumber={printingHandoverSlip.jobNumber}
                    branchName={slipHeader.shopNameEn}
                    documentTitle="Customer Device Handover Receipt"
                    pdfFormat={
                      handoverPrintFormat === '58mm'
                        ? 'thermal58'
                        : handoverPrintFormat === '76mm'
                        ? 'thermal76'
                        : 'a5'
                    }
                    whatsappPhone={printingHandoverSlip.customerPhone}
                    whatsappMessage={`${slipHeader.shopNameEn} — Device Handover Receipt ${printingHandoverSlip.jobNumber} (${printingHandoverSlip.brand} ${printingHandoverSlip.model} / IMEI: ${printingHandoverSlip.imeiOrSerial})`}
                    onPrint={() =>
                      printElementInHiddenIframe(handoverPrintRef.current, {
                        title: printingHandoverSlip.jobNumber,
                        pageCss:
                          handoverPrintFormat === '58mm'
                            ? 'size: 58mm auto; margin: 1.5mm;'
                            : handoverPrintFormat === '76mm'
                            ? 'size: 76mm auto; margin: 2mm;'
                            : 'size: A5 portrait; margin: 8mm;',
                        dir: 'ltr',
                      })
                    }
                    printLabel={
                      handoverPrintFormat === '58mm'
                        ? t('Print 58mm Slip')
                        : handoverPrintFormat === '76mm'
                        ? t('Print 76mm Slip')
                        : t('Print A5 Slip')
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setPrintingHandoverSlip(null)}
                    className="px-3.5 py-1.5 bg-slate-200 hover:bg-slate-300 rounded-xl font-bold text-slate-900"
                  >
                    {t('Close')}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Optional Warranty A4 Certificate Modal for Handover Slip */}
      {selectedJobWarrantyA4 && (
        <InvoiceModal
          isOpen={!!selectedJobWarrantyA4}
          onClose={() => setSelectedJobWarrantyA4(null)}
          invoice={selectedJobWarrantyA4}
          type="service"
          initialPrintFormat="warranty_a4"
          currentUser={currentUser}
        />
      )}

      {/* Official 2-Copy Warranty A4 Certificate Modal for Warranty RMA */}
      {printingRmaWarrantyA4 && (
        <InvoiceModal
          isOpen={!!printingRmaWarrantyA4}
          onClose={() => setPrintingRmaWarrantyA4(null)}
          type="sale"
          initialPrintFormat="warranty_a4"
          currentUser={currentUser}
          invoice={{
            id: printingRmaWarrantyA4.id,
            branchId: erpStore.getDefaultBranchId(printingRmaWarrantyA4.branchId || erpStore.activeBranchId),
            type: printingRmaWarrantyA4.itemType === 'watch' ? 'watch' : printingRmaWarrantyA4.itemType === 'service' ? 'service' : 'mobile',
            invoiceFormat: 'warranty_a4',
            invoiceNumber: printingRmaWarrantyA4.rmaNumber,
            saleDate: printingRmaWarrantyA4.sentDate,
            customerId: 'WALKIN',
            customerName: printingRmaWarrantyA4.customerName,
            customerPhone: printingRmaWarrantyA4.customerPhone,
            items: [
              {
                itemId: printingRmaWarrantyA4.id,
                itemType: printingRmaWarrantyA4.itemType === 'watch' ? 'watch' : printingRmaWarrantyA4.itemType === 'service' ? 'service' : 'mobile',
                productCode: printingRmaWarrantyA4.rmaNumber,
                nameEn: `${printingRmaWarrantyA4.brand} ${printingRmaWarrantyA4.model} (${printingRmaWarrantyA4.problemDescription})`,
                brand: printingRmaWarrantyA4.brand,
                model: printingRmaWarrantyA4.model,
                imei1: printingRmaWarrantyA4.imeiOrSerial,
                barcode: printingRmaWarrantyA4.imeiOrSerial || printingRmaWarrantyA4.rmaNumber,
                warranty: erpStore.settings.defaultWarrantyPeriod || '1 Year',
                quantity: 1,
                unitPrice: 0,
                discount: 0,
                total: 0,
              },
            ],
            subtotal: 0,
            discount: 0,
            tax: 0,
            grandTotal: 0,
            paidAmount: 0,
            balance: 0,
            paymentMethod: 'cash',
            status: 'posted',
            isFinalized: true,
            createdBy: printingRmaWarrantyA4.createdBy,
            employeeName: printingRmaWarrantyA4.createdBy,
            createdAt: printingRmaWarrantyA4.createdAt,
          }}
        />
      )}
    </div>
  );
};
