import React, { useEffect, useRef, useState } from 'react';
import {
  GitBranch,
  Plus,
  Power,
  CheckCircle2,
  X,
  Trash2,
  Printer,
  ArrowLeft,
  Wifi,
  WifiOff,
  Edit3,
  KeyRound,
  Eye,
  EyeOff,
  FolderOpen,
  BarChart3,
  RefreshCw,
  Search,
  MapPin,
  Receipt,
  Archive,
  Upload,
  Coins,
  Barcode,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { Branch, BranchBarcodePrinterConfig, BranchPrinterConfig, EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isAdminRole, isSuperAdmin, isReadOnlySupervisor, canViewProfitAndCost } from '../services/security';
import { useLanguage } from '../i18n/LanguageContext';
import { autoTranslateText } from '../services/autoTranslate';
import { UnifiedBarcodeStickerCard, printBarcodeBatchWithZebraFallback, buildUnifiedStickerItem, BarcodeStickerSettings } from './UnifiedBarcodeSticker';
import {
  useZebraGC420tConfig,
  zebraConfigStore,
  ZebraCutterMode,
  ZebraMediaType,
  ZebraPrintMethod,
  ZebraTearDivisionMode,
} from '../services/zebraConfigService';
import { applyZebraPrintMethodToHardware, executeZebraCalibrate } from '../services/zebraPrinterEngine';
import { printerProfileStore } from '../services/printerProfileService';
import { AdminPasswordConfirmModal } from './AdminPasswordConfirmModal';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import { MASKED_COST_TEXT, useCostVisibility } from '../contexts/CostVisibilityContext';
import { compressShopLogoFile } from '../utils/shopLogoUpload';
import { SINGLE_BRANCH_MODE, MAX_ACTIVE_BRANCHES } from '../config/offlineAppConfig';

interface BranchManagementViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  onOpenBranch?: (branchId: string) => void;
  onOpenBranchReports?: (branchId: string) => void;
  onOpenBranchBarcode?: (branchId: string) => void;
  onOpenShopMoneyExcess?: (branchId: string) => void;
  onOpenSupervisorPortal?: (supervisorId?: string | null) => void;
  onOpenDriverPortal?: (driverId?: string | null) => void;
}

export const BranchManagementView: React.FC<BranchManagementViewProps> = ({
  currentUser,
  onBack,
  onOpenBranch,
  onOpenBranchReports,
  onOpenBranchBarcode,
  onOpenShopMoneyExcess,
  onOpenSupervisorPortal,
  onOpenDriverPortal,
}) => {
  const { t, tr, dir, isRtl } = useLanguage();
  const canManage = isAdminRole(currentUser.role);
  const isSuper = isSuperAdmin(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const { isCostRevealed, isTotalSaleProfitVisible } = useCostVisibility();
  const canSeeProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const { config: globalZebraCfg } = useZebraGC420tConfig();
  const [calibrateNotice, setCalibrateNotice] = useState<string | null>(null);

  const branchStickerTestRef = useRef<HTMLDivElement>(null);
  const [branchCode, setBranchCode] = useState(`BR-${String(erpStore.branches.length + 1).padStart(3, '0')}`);
  const [shopName, setShopName] = useState('');
  const [shopNameAr, setShopNameAr] = useState('');
  const [shopNameSecLang, setShopNameSecLang] = useState<'ar' | 'hi' | 'ne'>('ar');
  const [shopNameArManual, setShopNameArManual] = useState(false);
  const [editShopNameSecLang, setEditShopNameSecLang] = useState<'ar' | 'hi' | 'ne'>('ar');
  const [branchLogoUrl, setBranchLogoUrl] = useState('');
  const [name, setName] = useState('');
  const [warehouseLocation, setWarehouseLocation] = useState('');
  const [taxGstNumber, setTaxGstNumber] = useState('');
  const [newBranchStatus, setNewBranchStatus] = useState<'active' | 'inactive'>('active');
  const [address, setAddress] = useState('');
  const [addressAr, setAddressAr] = useState('');
  const [addressArManual, setAddressArManual] = useState(false);
  const [editAddressArManual, setEditAddressArManual] = useState(false);
  const [barcodeStartNumber, setBarcodeStartNumber] = useState(() =>
    erpStore.getNextSuggestedBranchBarcodeStart()
  );
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [passwordPlain, setPasswordPlain] = useState('');
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [showSecCurrentPwd, setShowSecCurrentPwd] = useState(false);
  const [showSecNewPwd, setShowSecNewPwd] = useState(false);
  const [showSecConfirmPwd, setShowSecConfirmPwd] = useState(false);

  // Branch Search & Filters (default to active so archived/deleted branches disappear immediately)
  const [branchSearch, setBranchSearch] = useState('');
  const [branchStatusFilter, setBranchStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('active');
  const [deleteBranchTarget, setDeleteBranchTarget] = useState<Branch | null>(null);
  const [rejectBranchTarget, setRejectBranchTarget] = useState<Branch | null>(null);
  const [rejectBranchReason, setRejectBranchReason] = useState('');

  // Edit Branch Modal State (preserves immutable branch.id)
  const [editBranchTarget, setEditBranchTarget] = useState<{
    id: string;
    branchCode: string;
    barcodeStartNumber: string;
    shopName: string;
    shopNameAr: string;
    logoUrl: string;
    name: string;
    warehouseLocation: string;
    taxGstNumber: string;
    status: 'active' | 'inactive';
    username: string;
    phone: string;
    address: string;
    addressAr: string;
  } | null>(null);
  const [savingBranchEdit, setSavingBranchEdit] = useState(false);

  // Change Branch Password Modal State
  const [secBranchTarget, setSecBranchTarget] = useState<{
    id: string;
    branchCode: string;
    name: string;
  } | null>(null);
  const [secCurrentPwd, setSecCurrentPwd] = useState('');
  const [secNewPwd, setSecNewPwd] = useState('');
  const [secConfirmPwd, setSecConfirmPwd] = useState('');
  const [secOverrideSuper, setSecOverrideSuper] = useState(true);
  const [savingBranchSec, setSavingBranchSec] = useState(false);

  // Per-Branch Printer Settings Modal State (Section 32, 33, 34)
  const [printerBranchTarget, setPrinterBranchTarget] = useState<{
    id: string;
    branchCode: string;
    name: string;
    printerConfig: BranchPrinterConfig;
    barcodePrinterConfig: BranchBarcodePrinterConfig;
  } | null>(null);
  const [savingPrinters, setSavingPrinters] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Consume deep-link from NotificationBell / ToastContainer (open exact Branch approval/record)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('branch_management');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const matched = erpStore.branches.find(
      (b) => b.id === rawId || String(b.branchCode || '').toLowerCase() === rawId.toLowerCase()
    );
    if (!matched) return;
    if (matched.isDeleted || matched.approvalStatus === 'pending_approval' || matched.status === 'inactive') {
      setBranchStatusFilter('all');
    }
    setBranchSearch(matched.branchCode || matched.name || '');
  }, [erpStore.pendingDeepLink]);

  const handleSaveEditBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBranchTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!editBranchTarget.name.trim() || !editBranchTarget.branchCode.trim() || !editBranchTarget.username.trim()) {
      setErrorMsg('Branch ID, Branch Name, and Username cannot be empty.');
      return;
    }
    setSavingBranchEdit(true);
    try {
      const updated = await erpStore.updateBranch(
        editBranchTarget.id,
        {
          branchCode: editBranchTarget.branchCode.trim(),
          barcodeStartNumber: editBranchTarget.barcodeStartNumber.trim(),
          shopName: editBranchTarget.shopName.trim() || editBranchTarget.name.trim(),
          shopNameAr: editBranchTarget.shopNameAr.trim(),
          logoUrl: editBranchTarget.logoUrl.trim(),
          name: editBranchTarget.name.trim(),
          warehouseLocation: editBranchTarget.warehouseLocation.trim(),
          taxGstNumber: editBranchTarget.taxGstNumber.trim(),
          status: editBranchTarget.status,
          isActive: editBranchTarget.status === 'active',
          username: editBranchTarget.username.trim(),
          phone: editBranchTarget.phone.trim(),
          address: editBranchTarget.address.trim(),
          addressAr: editBranchTarget.addressAr.trim(),
        },
        currentUser.name,
        currentUser.role
      );
      setEditBranchTarget(null);
      setSuccessMsg(`Branch updated to "${updated.shopName || updated.name}" — ${updated.name} (${updated.branchCode}). Bills, barcodes & header updated immediately.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update branch details.');
    } finally {
      setSavingBranchEdit(false);
    }
  };

  const handleSaveBranchSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secBranchTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!secNewPwd.trim()) {
      setErrorMsg('Enter a new Branch Password.');
      return;
    }
    if (secNewPwd !== secConfirmPwd) {
      setErrorMsg('New Branch Password and Confirmation do not match.');
      return;
    }
    setSavingBranchSec(true);
    try {
      await erpStore.changeBranchPasswordAndPin(
        secBranchTarget.id,
        {
          currentPassword: secOverrideSuper ? undefined : secCurrentPwd,
          newPassword: secNewPwd.trim(),
          overrideAsSuperAdmin: canManage && secOverrideSuper,
        },
        currentUser.name,
        currentUser.role
      );
      const bName = secBranchTarget.name;
      setSecBranchTarget(null);
      setSecCurrentPwd('');
      setSecNewPwd('');
      setSecConfirmPwd('');
      setSuccessMsg(`Encrypted Branch Password updated for "${bName}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update branch password.');
    } finally {
      setSavingBranchSec(false);
    }
  };

  const handleSaveBranchPrinters = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!printerBranchTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingPrinters(true);
    try {
      await erpStore.saveBranchPrinterConfig(
        printerBranchTarget.id,
        {
          printerConfig: printerBranchTarget.printerConfig,
          barcodePrinterConfig: printerBranchTarget.barcodePrinterConfig,
        },
        currentUser.name,
        currentUser.role
      );
      await Promise.all([
        printerProfileStore.savePrinterProfile(
          'bill',
          {
            printerName:
              printerBranchTarget.printerConfig.printerName ||
              printerBranchTarget.printerConfig.thermalModel ||
              'Epson TM-U220',
            paperSize: printerBranchTarget.printerConfig.defaultPaperSize,
          },
          { branchId: printerBranchTarget.id, scope: 'both', currentUser }
        ),
        printerProfileStore.savePrinterProfile(
          'barcode',
          {
            printerName:
              printerBranchTarget.barcodePrinterConfig.printerName ||
              printerBranchTarget.barcodePrinterConfig.model ||
              'Zebra GC420t',
            printMethod: printerBranchTarget.barcodePrinterConfig.printMethod,
            mediaType: printerBranchTarget.barcodePrinterConfig.mediaType,
            tearDivisionMode: printerBranchTarget.barcodePrinterConfig.tearDivisionMode,
            gapMarkHeight: printerBranchTarget.barcodePrinterConfig.gapMarkHeight,
            cutterMode: printerBranchTarget.barcodePrinterConfig.cutterMode,
          },
          { branchId: printerBranchTarget.id, scope: 'both', currentUser }
        ),
      ]);
      const activeBranchId = erpStore.openedBranchId || erpStore.activeBranchId;
      const shouldSyncGlobalZebra =
        !activeBranchId || activeBranchId === 'ALL' || activeBranchId === printerBranchTarget.id;
      let modeSummary = '';
      if (shouldSyncGlobalZebra && printerBranchTarget.barcodePrinterConfig.printMethod) {
        const savedZebra = await zebraConfigStore.saveToFirestore(
          {
            printMethod: printerBranchTarget.barcodePrinterConfig.printMethod,
            mediaType: printerBranchTarget.barcodePrinterConfig.mediaType,
            tearDivisionMode: printerBranchTarget.barcodePrinterConfig.tearDivisionMode,
            gapMarkHeight: printerBranchTarget.barcodePrinterConfig.gapMarkHeight,
            cutterMode: printerBranchTarget.barcodePrinterConfig.cutterMode,
          },
          currentUser
        );
        const hwRes = await applyZebraPrintMethodToHardware(savedZebra.config);
        modeSummary = hwRes.sent
          ? ` (${hwRes.methodLabel} written to printer NVRAM ^JUS)`
          : ` (${hwRes.methodLabel} synced)`;
      }
      setSuccessMsg(`Saved Printer & Zebra GC420t configuration for "${printerBranchTarget.name}"${modeSummary}.`);
      setPrinterBranchTarget(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save printer configuration.');
    } finally {
      setSavingPrinters(false);
    }
  };

  const handleToggleBranchActive = async (branchId: string, currentActive: boolean) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await erpStore.toggleBranchStatus(branchId, !currentActive, currentUser.name, currentUser.role);
      setSuccessMsg(
        updated.isActive
          ? `Branch "${updated.name}" activated. POS billing, stock, and branch logins enabled.`
          : `Branch "${updated.name}" deactivated. New transactions & branch logins are blocked while historical invoices and reports remain accessible.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update branch status.');
    }
  };

  const handleCreateBranch = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!canManage || isReadOnly) {
      setErrorMsg('Only Admin or Super Admin can create branches.');
      return;
    }
    if (!name.trim() || !username.trim() || !passwordPlain) {
      setErrorMsg('Branch name, username, and password are mandatory.');
      return;
    }
    try {
      const br = erpStore.createBranch(
        {
          branchCode,
          barcodeStartNumber: barcodeStartNumber.trim(),
          shopName: shopName.trim() || name.trim(),
          shopNameAr: shopNameAr.trim(),
          logoUrl: branchLogoUrl.trim(),
          name,
          warehouseLocation,
          taxGstNumber,
          status: newBranchStatus,
          address,
          addressAr: addressAr.trim(),
          phone,
          username,
          passwordPlain,
          permissions: erpStore.branches[0]?.permissions || [],
        },
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(
        br.approvalStatus === 'pending_approval'
          ? `Branch ${br.branchCode} (${br.shopName || br.name}) submitted for Super Admin approval. Real-time notification sent.`
          : `Branch ${br.branchCode} (${br.shopName || br.name}) created with Barcode Series ${br.barcodeStartNumber || `${br.barcodePrefix}000001`}. Bills & barcodes auto-filled.`
      );
      setShopName('');
      setShopNameAr('');
      setShopNameArManual(false);
      setBranchLogoUrl('');
      setName('');
      setWarehouseLocation('');
      setTaxGstNumber('');
      setNewBranchStatus('active');
      setAddress('');
      setAddressAr('');
      setAddressArManual(false);
      setPhone('');
      setUsername('');
      setPasswordPlain('');
      setBranchCode(`BR-${String(erpStore.branches.length + 1).padStart(3, '0')}`);
      setBarcodeStartNumber(erpStore.getNextSuggestedBranchBarcodeStart());
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleApproveBranch = async (br: Branch) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await erpStore.approveBranchCreation(br.id, currentUser);
      setSuccessMsg(`Approved & activated branch "${updated.name}" (${updated.branchCode}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to approve branch.');
    }
  };

  const handleRejectBranchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectBranchTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await erpStore.rejectBranchCreation(rejectBranchTarget.id, rejectBranchReason, currentUser);
      setRejectBranchTarget(null);
      setRejectBranchReason('');
      setSuccessMsg(`Rejected branch "${updated.name}" (${updated.branchCode}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reject branch.');
    }
  };

  const operationalBranches = erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false && b.status !== 'inactive');
  const filteredBranches = erpStore.branches.filter((br) => {
    const isArch = Boolean(br.isDeleted);
    const isAct = !isArch && br.isActive !== false && br.status !== 'inactive';
    if (branchStatusFilter === 'active' && !isAct) return false;
    if (branchStatusFilter === 'inactive' && (isAct || isArch)) return false;
    if (branchStatusFilter === 'archived' && !isArch) return false;
    const q = branchSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      br.name.toLowerCase().includes(q) ||
      br.branchCode.toLowerCase().includes(q) ||
      (br.warehouseLocation || '').toLowerCase().includes(q) ||
      (br.taxGstNumber || '').toLowerCase().includes(q) ||
      (br.managerName || '').toLowerCase().includes(q) ||
      (br.address || '').toLowerCase().includes(q)
    );
  });

  return (
    <div dir={dir} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
              {t('Multi-Branch Enterprise Control & Live Presence')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('Live Branch Presence • Branch-isolated inventory • Independent Branch Printer & Branding Controls')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSupervisorPortal && (
            <button
              type="button"
              data-testid="branch-mgmt-open-supervisor-portal"
              onClick={() => onOpenSupervisorPortal(null)}
              className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold shadow flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {t('Supervisor & Store Portal')}
            </button>
          )}
          {onOpenDriverPortal && (
            <button
              type="button"
              data-testid="branch-mgmt-open-driver-portal"
              onClick={() => onOpenDriverPortal(null)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow flex items-center gap-1.5 transition"
            >
              <Truck className="w-3.5 h-3.5" />
              {t('Driver Cash Portal')}
            </button>
          )}
          <div className="px-3 py-1.5 rounded-xl bg-cyan-600 text-white text-xs font-bold shadow">
            {t('Branches')} (<span className="ltr-keep">{operationalBranches.length}</span>)
          </div>
        </div>
      </div>

      {/* Supervisor & Store Portal + Driver Cash Portal (Housed Inside Branch Management) */}
      {(onOpenSupervisorPortal || onOpenDriverPortal) && (() => {
        const activeSupervisors = erpStore.employees.filter(
          (e) => !e.isDeleted && e.status === 'active' && e.role === 'supervisor'
        );
        const activeDrivers = erpStore.employees.filter(
          (e) => !e.isDeleted && e.status === 'active' && e.role === 'driver'
        );
        return (
          <div
            data-testid="branch-management-portals-panel"
            className="grid grid-cols-1 md:grid-cols-2 gap-3"
          >
            {onOpenSupervisorPortal && (
              <div className="bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-900/60 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-pink-50 dark:bg-pink-950/60 border border-pink-200 dark:border-pink-800 flex items-center justify-center text-pink-700 dark:text-pink-300 shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {t('Supervisor & Store Portal')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('Monitor branch oversight, supervisor store collections & read-only audits')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSupervisorPortal(null)}
                    className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold whitespace-nowrap transition shrink-0"
                  >
                    {t('Open Portal')}
                  </button>
                </div>
                {activeSupervisors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {activeSupervisors.map((sup) => (
                      <button
                        key={sup.id}
                        type="button"
                        onClick={() => onOpenSupervisorPortal(sup.id)}
                        className="px-2.5 py-1 rounded-lg bg-pink-50 dark:bg-pink-950/40 hover:bg-pink-100 dark:hover:bg-pink-900/50 border border-pink-200 dark:border-pink-800 text-pink-800 dark:text-pink-200 text-[11px] font-semibold transition"
                      >
                        {sup.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {onOpenDriverPortal && (
              <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
                      <Truck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {t('Driver Cash Portal')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('Track driver cash pickups, branch cash handovers & submissions')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDriverPortal(null)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap transition shrink-0"
                  >
                    {t('Open Portal')}
                  </button>
                </div>
                {activeDrivers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {activeDrivers.map((drv) => (
                      <button
                        key={drv.id}
                        type="button"
                        onClick={() => onOpenDriverPortal(drv.id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold transition"
                      >
                        {drv.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs flex justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-200 text-xs flex justify-between">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {SINGLE_BRANCH_MODE && erpStore.branches.filter((b) => !b.isDeleted).length >= MAX_ACTIVE_BRANCHES && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            <strong>{t('Offline Single-Branch Mode')}:</strong> {t('1 active branch is configured. Use Edit on your branch card to update shop name, address, logo, password, or printer settings.')}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {canManage && !isReadOnly && (!SINGLE_BRANCH_MODE || erpStore.branches.filter((b) => !b.isDeleted).length < MAX_ACTIVE_BRANCHES) && (
            <form onSubmit={handleCreateBranch} className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                {t('Create New Branch')}
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Name (Displayed on Bills & Barcodes) *')}</label>
                  <input
                    value={shopName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShopName(val);
                      if (!shopNameArManual) {
                        setShopNameAr(val.trim() ? autoTranslateText(val, shopNameSecLang) : '');
                      }
                    }}
                    placeholder={t('e.g. Al-Sadd Mobile Trading')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-300 dark:border-cyan-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Unique Branch ID *')}</label>
                  <input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Name *')}</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Lusail Branch')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                </div>
                <div className="col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="text-slate-600 dark:text-slate-400 font-semibold">
                      {t('Shop Name (Arabic / Other Language — Auto for Bilingual Bills)')}
                    </label>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'ar', label: 'العربية' },
                          { id: 'hi', label: 'हिन्दी' },
                          { id: 'ne', label: 'नेपाली' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setShopNameSecLang(opt.id);
                            setShopNameArManual(false);
                            setAddressArManual(false);
                            const src = shopName.trim() || name.trim();
                            if (src) setShopNameAr(autoTranslateText(src, opt.id));
                            if (address.trim()) setAddressAr(autoTranslateText(address.trim(), opt.id));
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                            shopNameSecLang === opt.id
                              ? 'bg-cyan-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    dir={shopNameSecLang === 'ar' ? 'rtl' : 'ltr'}
                    value={shopNameAr}
                    onChange={(e) => {
                      setShopNameAr(e.target.value);
                      setShopNameArManual(e.target.value.trim().length > 0);
                    }}
                    placeholder={
                      shopNameSecLang === 'ar'
                        ? t('Auto-filled Arabic Shop Title (Editable)')
                        : t('Auto-filled Local Shop Title (Editable)')
                    }
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Warehouse / Location')}</label>
                  <input value={warehouseLocation} onChange={(e) => setWarehouseLocation(e.target.value)} placeholder={t('e.g. Main Store / Floor 2')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Tax / GST / VAT No.')}</label>
                  <input value={taxGstNumber} onChange={(e) => setTaxGstNumber(e.target.value)} placeholder={t('Optional Tax / CR No.')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Phone / Branch Number')}</label>
                  <PhoneNumberInput
                    value={phone}
                    onChange={setPhone}
                    defaultCountryCode={erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                    placeholder="9800961009"
                    ariaLabel={t('Phone / Branch Number')}
                    className="rounded-lg"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Status')}</label>
                  <select
                    value={newBranchStatus}
                    onChange={(e) => setNewBranchStatus(e.target.value as 'active' | 'inactive')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="active">{t('Status: ACTIVE')}</option>
                    <option value="inactive">{t('Status: INACTIVE')}</option>
                  </select>
                </div>
                <div className="col-span-2 p-2.5 rounded-xl bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/70 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="text-slate-700 dark:text-slate-200 font-bold">
                      {t('Branch Barcode Starting Number *')}
                    </label>
                    <span className="text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                      {t('Unique Serial per Branch')}
                    </span>
                  </div>
                  <input
                    data-testid="create-branch-barcode-start"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={barcodeStartNumber}
                    onChange={(e) => setBarcodeStartNumber(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder={t('e.g. 15000001 or 25000001')}
                    className="w-full bg-white dark:bg-slate-950 border border-cyan-300 dark:border-cyan-700 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold ltr-keep"
                  />
                  {(() => {
                    const cleanDigits = barcodeStartNumber.replace(/\D/g, '').trim();
                    const conflict = cleanDigits ? erpStore.findConflictingBranchForBarcodeSeries(cleanDigits) : null;
                    if (conflict) {
                      return (
                        <div className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                          {t('Already used by branch')}: {conflict.shopName || conflict.name} ({conflict.barcodeStartNumber || `${conflict.barcodePrefix}xxxxxx`})
                        </div>
                      );
                    }
                    let previewStart = '';
                    try {
                      const norm = erpStore.normalizeBranchBarcodeStart(cleanDigits);
                      previewStart = norm?.barcodeStartNumber || '';
                    } catch {
                      previewStart = '';
                    }
                    if (!previewStart) {
                      return (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {t('Enter 2-digit prefix (e.g. 15) or 4–12 digit starting barcode (e.g. 15000001). All items in this branch will auto-run from this serial.')}
                        </div>
                      );
                    }
                    const pad = previewStart.length;
                    const n0 = parseInt(previewStart, 10);
                    const s1 = String(n0).padStart(pad, '0');
                    const s2 = String(n0 + 1).padStart(pad, '0');
                    const s3 = String(n0 + 2).padStart(pad, '0');
                    return (
                      <div className="text-[10.5px] font-mono text-emerald-700 dark:text-emerald-300 font-semibold ltr-keep">
                        {t('Auto Running Serial')}: {s1} → {s2} → {s3} ...
                      </div>
                    );
                  })()}
                </div>
                <div className="col-span-2">
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Address (Auto-filled on Bills)')}</label>
                  <input
                    data-testid="create-branch-address-en"
                    value={address}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAddress(val);
                      if (!addressArManual) {
                        setAddressAr(val.trim() ? autoTranslateText(val, shopNameSecLang) : '');
                      }
                    }}
                    placeholder={t('Full Address')}
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="text-slate-600 dark:text-slate-400 font-semibold">
                      {t('Branch Address (Arabic / Other Language — Auto for Bilingual Bills)')}
                    </label>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'ar', label: 'العربية' },
                          { id: 'hi', label: 'हिन्दी' },
                          { id: 'ne', label: 'नेपाली' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setShopNameSecLang(opt.id);
                            setShopNameArManual(false);
                            setAddressArManual(false);
                            const src = shopName.trim() || name.trim();
                            if (src) setShopNameAr(autoTranslateText(src, opt.id));
                            if (address.trim()) setAddressAr(autoTranslateText(address.trim(), opt.id));
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                            shopNameSecLang === opt.id
                              ? 'bg-cyan-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    data-testid="create-branch-address-ar"
                    dir={shopNameSecLang === 'ar' ? 'rtl' : 'ltr'}
                    value={addressAr}
                    onChange={(e) => {
                      setAddressAr(e.target.value);
                      setAddressArManual(e.target.value.trim().length > 0);
                    }}
                    placeholder={
                      shopNameSecLang === 'ar'
                        ? t('Auto-filled Arabic Address (Editable)')
                        : shopNameSecLang === 'hi'
                        ? t('Auto-filled Hindi Address (Editable)')
                        : t('Auto-filled Nepali Address (Editable)')
                    }
                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="col-span-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-400 font-semibold">{t('Branch Logo (Optional — Printed on This Branch Bills Only)')}</span>
                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold cursor-pointer">
                        <Upload className="w-3 h-3" /> {t('Upload')}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              const compact = await compressShopLogoFile(file);
                              setBranchLogoUrl(compact);
                            } catch {
                              setErrorMsg('Invalid image file for branch logo.');
                            }
                          }}
                        />
                      </label>
                      {branchLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setBranchLogoUrl('')}
                          className="px-2 py-1 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 text-[11px]"
                        >
                          {t('Remove')}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {branchLogoUrl && (
                      <img src={branchLogoUrl} alt="Branch Logo" className="w-9 h-9 rounded object-contain bg-white border border-slate-200 p-0.5 shrink-0" />
                    )}
                    <input
                      type="url"
                      value={branchLogoUrl}
                      onChange={(e) => setBranchLogoUrl(e.target.value)}
                      placeholder={t('Or paste Branch Logo URL (optional)')}
                      dir="ltr"
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Username *')}</label>
                  <input value={username} onChange={(e) => setUsername(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Access Password *')}</label>
                  <div className="relative">
                    <input type={showCreatePwd ? 'text' : 'password'} value={passwordPlain} onChange={(e) => setPasswordPlain(e.target.value)} className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'} py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono`} />
                    <button type="button" onClick={() => setShowCreatePwd(!showCreatePwd)} className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-2 text-slate-400 hover:text-slate-700 dark:hover:text-white`} aria-label={t('Toggle password visibility')}>
                      {showCreatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
              <button type="submit" className="w-full py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold shadow">
                {t('Create Branch & Encrypt Credentials')}
              </button>
            </form>
          )}

          <div className={`${canManage && !isReadOnly ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
            {/* Search & Status Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm text-xs">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                  placeholder={t('Search branches by name, code, warehouse, GST, or manager...')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-cyan-500"
                />
              </div>
              <select
                value={branchStatusFilter}
                onChange={(e) => setBranchStatusFilter(e.target.value as any)}
                className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
              >
                <option value="all">{t('All Branches')} ({erpStore.branches.length})</option>
                <option value="active">{t('Active Only')} ({operationalBranches.length})</option>
                <option value="inactive">{t('Deactivated')}</option>
                <option value="archived">{t('Archived (Soft-Deleted)')}</option>
              </select>
            </div>

            {filteredBranches.length === 0 && (
              <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
                {t('No branches match the current search/filter.')}
              </div>
            )}

            {filteredBranches.map((br) => {
              const brSalesList = erpStore.sales.filter((s) => erpStore.isSameBranch(s.branchId, br.id) && s.status === 'posted' && !s.isDeleted);
              const brSales = Number(brSalesList.reduce((a, b) => a + erpStore.getSaleNetRevenue(b), 0).toFixed(2));
              const brPurchases = Number(
                erpStore.purchases
                  .filter((p) => erpStore.isSameBranch(p.branchId, br.id) && p.status === 'posted' && !p.isDeleted)
                  .reduce((a, b) => a + b.totalAmount, 0)
                  .toFixed(2)
              );
              const brProfit = Number(
                brSalesList.reduce((acc, sale) => acc + erpStore.getSaleNetProfit(sale), 0).toFixed(2)
              );
              const brCashIn = erpStore.cashbook.filter((c) => !c.isDeleted && erpStore.isSameBranch(c.branchId, br.id) && c.type === 'cash_in').reduce((s, c) => s + c.amount, 0);
              const brCashOut = erpStore.cashbook.filter((c) => !c.isDeleted && erpStore.isSameBranch(c.branchId, br.id) && c.type === 'cash_out').reduce((s, c) => s + c.amount, 0);
              const brCashBalance = Number((brCashIn - brCashOut).toFixed(2));
              const brMobilesList = erpStore.mobilePhones.filter((m) => !m.isDeleted && erpStore.isSameBranch(m.branchId, br.id) && m.status === 'in_stock');
              const brWatchesList = erpStore.watches.filter((w) => !w.isDeleted && erpStore.isSameBranch(w.branchId, br.id));
              const brAccList = erpStore.accessories.filter((a) => !a.isDeleted && erpStore.isSameBranch(a.branchId, br.id));
              const brMobiles = brMobilesList.length;
              const brWatches = brWatchesList.reduce((s, w) => s + w.stock, 0);
              const brAcc = brAccList.reduce((s, a) => s + a.stock, 0);
              const brStockValue = Number(
                (
                  brMobilesList.reduce((s, m) => s + m.sellingPrice, 0) +
                  brWatchesList.reduce((s, w) => s + w.stock * w.sellingPrice, 0) +
                  brAccList.reduce((s, a) => s + a.stock * a.sellingPrice, 0)
                ).toFixed(2)
              );
              const brSupplierDues = Number(
                erpStore
                  .getBranchSuppliers(br.id)
                  .reduce((s, sup) => {
                    const bal = erpStore.getBranchPartyBalance(sup.id, br.id);
                    return s + (bal < 0 ? Math.abs(bal) : 0);
                  }, 0)
                  .toFixed(2)
              );
              const brCustomerDues = Number(
                erpStore.parties
                  .filter((p) => !p.isDeleted && (p.type === 'customer' || p.type === 'both') && erpStore.isSameBranch(p.branchId, br.id) && p.currentBalance > 0)
                  .reduce((s, p) => s + p.currentBalance, 0)
                  .toFixed(2)
              );
              const presence = erpStore.getBranchPresenceStatus(br.id);
              const isArchived = Boolean(br.isDeleted);
              const isBranchActive = !isArchived && br.isActive !== false && br.status !== 'inactive';

              return (
                <div
                  key={br.id}
                  className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border shadow-sm space-y-3 text-xs ${
                    isArchived
                      ? 'border-slate-300 dark:border-slate-700 opacity-80'
                      : !isBranchActive
                      ? 'border-rose-300 dark:border-rose-800/70'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {br.logoUrl && (
                          <img
                            src={br.logoUrl}
                            alt={br.shopName || br.name}
                            className="w-7 h-7 rounded-md object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
                          />
                        )}
                        <span className="px-2 py-0.5 rounded bg-cyan-50 dark:bg-slate-800 font-mono text-cyan-700 dark:text-cyan-300 font-bold">{br.branchCode}</span>
                        <span className="text-sm font-black text-slate-900 dark:text-white">{br.shopName?.trim() || br.name}</span>
                        {br.shopName?.trim() && br.shopName.trim().toLowerCase() !== br.name.trim().toLowerCase() && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                            {t('Branch')}: {br.name}
                          </span>
                        )}
                        {isArchived ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            <Archive className="w-3 h-3" /> {t('ARCHIVED (HISTORY PRESERVED)')}
                          </span>
                        ) : (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isBranchActive ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400' : 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-400'}`}>
                            {isBranchActive ? t('ACTIVE') : t('DEACTIVE (TRANSACTIONS BLOCKED)')}
                          </span>
                        )}
                        {!isArchived && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              presence.isOnline
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {presence.isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                            {presence.isOnline ? t('LIVE ONLINE') : t('OFFLINE')}
                          </span>
                        )}
                        {!isArchived && br.approvalStatus === 'pending_approval' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                            {t('Pending Admin Approval')}
                          </span>
                        )}
                        {!isArchived && br.approvalStatus === 'rejected' && (
                          <span
                            title={br.rejectionReason || ''}
                            className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700"
                          >
                            {t('Rejected')}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{br.address || t('Address not set')}</span>
                        {br.phone && (
                          <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold ltr-keep">
                            · {t('Tel')}: {br.phone}
                          </span>
                        )}
                        {br.warehouseLocation && (
                          <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-semibold">
                            <MapPin className="w-3 h-3 text-cyan-600" /> {br.warehouseLocation}
                          </span>
                        )}
                        {br.taxGstNumber && (
                          <span className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                            <Receipt className="w-3 h-3 text-indigo-500" /> Tax/GST: {br.taxGstNumber}
                          </span>
                        )}
                        <span>· {t('Barcode Series')}: <span className="font-mono font-bold text-pink-700 dark:text-pink-300 ltr-keep">{erpStore.getBranchBarcodeSeriesLabel(br.id)}</span></span>
                        <span>· {t('User')}: <span className="font-mono text-slate-700 dark:text-slate-300">{br.username}</span></span>
                        <span>· {t('Staff')}: <strong className="text-slate-800 dark:text-slate-200">{presence.assignedEmployeeCount}</strong></span>
                      </div>
                      {isArchived && br.deletedAt && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          Archived on {new Date(br.deletedAt).toLocaleString()} by {br.deletedBy || 'Admin'} — Historical invoices, reports & print configs remain intact.
                        </div>
                      )}
                      {!isArchived && br.approvalStatus === 'rejected' && br.rejectionReason && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                          {t('Rejection Reason')}: {br.rejectionReason}
                        </div>
                      )}
                      {!isArchived && presence.lastHeartbeatAt && (
                        <div className="text-[11px] text-cyan-700 dark:text-cyan-300 font-mono">
                          {t('Terminal')}: {presence.activeUserName || t('Unknown')} · {t('Heartbeat')}: <span className="ltr-keep">{new Date(presence.lastHeartbeatAt).toLocaleString()}</span>
                        </div>
                      )}
                    </div>

                    {/* Exact Branch Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isSuper && !isReadOnly && !isArchived && br.approvalStatus === 'pending_approval' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleApproveBranch(br)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black shadow-sm"
                          >
                            {t('Approve & Activate')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectBranchTarget(br);
                              setRejectBranchReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-black shadow-sm"
                          >
                            {t('Reject')}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenBranch) onOpenBranch(br.id);
                          else erpStore.openBranchWorkspace(br.id, currentUser.name, currentUser.role);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-black flex items-center gap-1 shadow-sm"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        {t('Open Branch')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenBranchReports) onOpenBranchReports(br.id);
                          else erpStore.setActiveBranch(br.id, currentUser.name, currentUser.role);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-bold flex items-center gap-1"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        {t('Branch Reports')}
                      </button>
                      {!isArchived && onOpenBranchBarcode && (
                        <button
                          type="button"
                          onClick={() => onOpenBranchBarcode(br.id)}
                          className="px-3 py-1.5 rounded-lg bg-pink-50 dark:bg-pink-950/60 hover:bg-pink-100 dark:hover:bg-pink-900/60 border border-pink-300 dark:border-pink-700 text-[#7D1747] dark:text-[#F8B4CB] font-bold flex items-center gap-1"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          {t('Barcode')}
                        </button>
                      )}
                      {!isArchived && onOpenShopMoneyExcess && erpStore.getShopMoneyAccessPermissionsForUser(currentUser).view && (
                        <button
                          type="button"
                          onClick={() => onOpenShopMoneyExcess(br.id)}
                          className="px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-200 font-bold flex items-center gap-1"
                        >
                          <Coins className="w-3.5 h-3.5" />
                          {tr.nav.shop_money_access || t('Shop Money Excess')}
                        </button>
                      )}
                      {canManage && !isReadOnly && !isArchived && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setEditAddressArManual(Boolean((br.addressAr || '').trim()));
                              setEditBranchTarget({
                                id: br.id,
                                branchCode: br.branchCode,
                                barcodeStartNumber:
                                  br.barcodeStartNumber ||
                                  (br.barcodePrefix ? `${br.barcodePrefix}000001` : ''),
                                shopName: br.shopName || br.name,
                                shopNameAr: br.shopNameAr || '',
                                logoUrl: br.logoUrl || '',
                                name: br.name,
                                warehouseLocation: br.warehouseLocation || '',
                                taxGstNumber: br.taxGstNumber || '',
                                status: isBranchActive ? 'active' : 'inactive',
                                username: br.username,
                                phone: br.phone || '',
                                address: br.address || '',
                                addressAr:
                                  (br.addressAr || '').trim() ||
                                  (br.address?.trim() ? autoTranslateText(br.address.trim(), 'ar') : ''),
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 font-bold flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {t('Edit Branch')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setSecCurrentPwd('');
                              setSecNewPwd('');
                              setSecConfirmPwd('');
                              setSecOverrideSuper(isSuper);
                              setSecBranchTarget({
                                id: br.id,
                                branchCode: br.branchCode,
                                name: br.name,
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {t('Branch Password')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setPrinterBranchTarget({
                                id: br.id,
                                branchCode: br.branchCode,
                                name: br.name,
                                printerConfig: erpStore.getResolvedPrinterConfig(br.id),
                                barcodePrinterConfig: erpStore.getResolvedBarcodePrinterConfig(br.id),
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 font-bold flex items-center gap-1"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            {t('Printers')}
                          </button>
                          {br.approvalStatus !== 'pending_approval' && br.approvalStatus !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleToggleBranchActive(br.id, isBranchActive)}
                              className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1 transition ${
                                isBranchActive
                                  ? 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              {isBranchActive ? t('Deactivate') : t('Activate')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setDeleteBranchTarget(br);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 font-bold flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {t('Delete Branch')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Per-Branch Financial KPI Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Sales')}</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400 ltr-keep">QAR {brSales.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Purchases')}</span>
                      <span className="font-bold text-cyan-700 dark:text-cyan-300 ltr-keep">
                        {isCostRevealed ? `QAR ${brPurchases.toLocaleString()}` : MASKED_COST_TEXT}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Profit')}</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 ltr-keep">
                        {canSeeProfit
                          ? isTotalSaleProfitVisible
                            ? `QAR ${brProfit.toLocaleString()}`
                            : t('Hidden (OFF)')
                          : t('Restricted')}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Stock')} (<span className="ltr-keep">{brMobiles + brWatches + brAcc}</span>)</span>
                      <span className="font-bold text-slate-900 dark:text-white ltr-keep">
                        {isCostRevealed ? `QAR ${brStockValue.toLocaleString()}` : MASKED_COST_TEXT}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Cash Balance')}</span>
                      <span className="font-bold text-slate-900 dark:text-white ltr-keep">QAR {brCashBalance.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Supplier Dues')}</span>
                      <span className="font-bold text-rose-600 dark:text-rose-400 ltr-keep">QAR {brSupplierDues.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-[9px] font-sans uppercase text-slate-500 block">{t('Customer Dues')}</span>
                      <span className="font-bold text-amber-600 dark:text-amber-400 ltr-keep">QAR {brCustomerDues.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      {/* EDIT BRANCH DETAILS MODAL (IMMUTABLE BRANCH ID) */}
      {editBranchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEditBranch}
            className="bg-white dark:bg-slate-900 border border-blue-400 dark:border-blue-700 rounded-2xl max-w-lg w-full p-6 space-y-4 text-xs my-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {t('Edit Branch Details')} (<span className="ltr-keep">{editBranchTarget.branchCode}</span>)
              </h3>
              <button type="button" onClick={() => setEditBranchTarget(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('Branch ID')} (<span className="font-mono ltr-keep">{editBranchTarget.id}</span>) {t('stays unchanged. Existing invoices, purchases, stock, and ledgers automatically display the updated Branch Name.')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Shop Name (Displayed on Bills, Barcodes & Header) *')}</label>
                <input
                  required
                  value={editBranchTarget.shopName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditBranchTarget({
                      ...editBranchTarget,
                      shopName: val,
                      shopNameAr:
                        !editBranchTarget.shopNameAr.trim() ||
                        editBranchTarget.shopNameAr === autoTranslateText(editBranchTarget.shopName, editShopNameSecLang)
                          ? (val.trim() ? autoTranslateText(val, editShopNameSecLang) : '')
                          : editBranchTarget.shopNameAr,
                    });
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-300 dark:border-cyan-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-black"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="text-slate-600 dark:text-slate-400 font-semibold">{t('Shop Name (Arabic / Other Language)')}</label>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'ar', label: 'العربية' },
                        { id: 'hi', label: 'हिन्दी' },
                        { id: 'ne', label: 'नेपाली' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setEditShopNameSecLang(opt.id);
                          setEditAddressArManual(false);
                          const src = editBranchTarget.shopName.trim() || editBranchTarget.name.trim();
                          const addrSrc = editBranchTarget.address.trim();
                          setEditBranchTarget({
                            ...editBranchTarget,
                            ...(src ? { shopNameAr: autoTranslateText(src, opt.id) } : {}),
                            ...(addrSrc ? { addressAr: autoTranslateText(addrSrc, opt.id) } : {}),
                          });
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                          editShopNameSecLang === opt.id
                            ? 'bg-cyan-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  dir={editShopNameSecLang === 'ar' ? 'rtl' : 'ltr'}
                  value={editBranchTarget.shopNameAr}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, shopNameAr: e.target.value })}
                  placeholder={t('Auto-filled Arabic / Local Shop Title')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Name *')}</label>
                <input
                  required
                  value={editBranchTarget.name}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, name: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Code *')}</label>
                <input
                  required
                  value={editBranchTarget.branchCode}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, branchCode: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Username *')}</label>
                <input
                  required
                  value={editBranchTarget.username}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, username: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Phone / Branch Number')}</label>
                <PhoneNumberInput
                  value={editBranchTarget.phone}
                  onChange={(val) => setEditBranchTarget({ ...editBranchTarget, phone: val })}
                  defaultCountryCode={erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                  placeholder="9800961009"
                  ariaLabel={t('Phone / Branch Number')}
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Warehouse / Location')}</label>
                <input
                  value={editBranchTarget.warehouseLocation}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, warehouseLocation: e.target.value })}
                  placeholder={t('e.g. Main Store / Floor 2')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Tax / GST / VAT Info')}</label>
                <input
                  value={editBranchTarget.taxGstNumber}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, taxGstNumber: e.target.value })}
                  placeholder={t('Tax / GST / CR No.')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Operational Status')}</label>
                <select
                  value={editBranchTarget.status}
                  onChange={(e) => setEditBranchTarget({ ...editBranchTarget, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-bold"
                >
                  <option value="active">{t('ACTIVE (Operational)')}</option>
                  <option value="inactive">{t('INACTIVE (Block New Transactions)')}</option>
                </select>
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Barcode Starting Number')}</label>
                <input
                  data-testid="edit-branch-barcode-start"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={editBranchTarget.barcodeStartNumber}
                  onChange={(e) =>
                    setEditBranchTarget({
                      ...editBranchTarget,
                      barcodeStartNumber: e.target.value.replace(/\D/g, '').slice(0, 12),
                    })
                  }
                  placeholder={t('e.g. 15000001')}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-cyan-300 dark:border-cyan-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold ltr-keep"
                />
                {(() => {
                  const cleanDigits = editBranchTarget.barcodeStartNumber.replace(/\D/g, '').trim();
                  const conflict = cleanDigits
                    ? erpStore.findConflictingBranchForBarcodeSeries(cleanDigits, editBranchTarget.id)
                    : null;
                  if (conflict) {
                    return (
                      <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-1">
                        {t('Already used by branch')}: {conflict.shopName || conflict.name}
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Branch Address (Auto-filled on Bills)')}</label>
                <input
                  data-testid="edit-branch-address-en"
                  value={editBranchTarget.address}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditBranchTarget((prev) =>
                      prev
                        ? {
                            ...prev,
                            address: val,
                            ...(!editAddressArManual
                              ? { addressAr: val.trim() ? autoTranslateText(val, editShopNameSecLang) : '' }
                              : {}),
                          }
                        : prev
                    );
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="text-slate-600 dark:text-slate-400 font-semibold">
                    {t('Branch Address (Arabic / Other Language — Auto for Bilingual Bills)')}
                  </label>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'ar', label: 'العربية' },
                        { id: 'hi', label: 'हिन्दी' },
                        { id: 'ne', label: 'नेपाली' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setEditShopNameSecLang(opt.id);
                          setEditAddressArManual(false);
                          const src = editBranchTarget.shopName.trim() || editBranchTarget.name.trim();
                          const addrSrc = editBranchTarget.address.trim();
                          setEditBranchTarget({
                            ...editBranchTarget,
                            ...(src ? { shopNameAr: autoTranslateText(src, opt.id) } : {}),
                            ...(addrSrc ? { addressAr: autoTranslateText(addrSrc, opt.id) } : {}),
                          });
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                          editShopNameSecLang === opt.id
                            ? 'bg-cyan-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  data-testid="edit-branch-address-ar"
                  dir={editShopNameSecLang === 'ar' ? 'rtl' : 'ltr'}
                  value={editBranchTarget.addressAr}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditAddressArManual(val.trim().length > 0);
                    setEditBranchTarget((prev) => (prev ? { ...prev, addressAr: val } : prev));
                  }}
                  placeholder={
                    editShopNameSecLang === 'ar'
                      ? t('Auto-filled Arabic Address (Editable)')
                      : editShopNameSecLang === 'hi'
                      ? t('Auto-filled Hindi Address (Editable)')
                      : t('Auto-filled Nepali Address (Editable)')
                  }
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs">{t('Branch Logo (Isolated to This Branch Only)')}</div>
                    <div className="text-[10.5px] text-slate-500">{t('Displayed on this branch bills & invoices. Never shown in other branches and never replaces MY ERP SHOP Software Logo.')}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> {t('Upload Branch Logo')}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          try {
                            const compact = await compressShopLogoFile(file);
                            setEditBranchTarget((prev) => (prev ? { ...prev, logoUrl: compact } : prev));
                          } catch {
                            setErrorMsg('Invalid image file for branch logo.');
                          }
                        }}
                      />
                    </label>
                    {editBranchTarget.logoUrl && (
                      <button
                        type="button"
                        onClick={() => setEditBranchTarget({ ...editBranchTarget, logoUrl: '' })}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 text-[11px]"
                      >
                        {t('Remove')}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  {editBranchTarget.logoUrl ? (
                    <img
                      src={editBranchTarget.logoUrl}
                      alt={editBranchTarget.shopName || editBranchTarget.name}
                      className="h-12 max-w-[110px] rounded object-contain bg-white border border-slate-200 p-1 shrink-0"
                    />
                  ) : (
                    <div className="h-12 w-24 rounded border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                      {t('Company Default')}
                    </div>
                  )}
                  <input
                    type="url"
                    value={editBranchTarget.logoUrl}
                    onChange={(e) => setEditBranchTarget({ ...editBranchTarget, logoUrl: e.target.value })}
                    placeholder={t('Or paste Branch Logo URL (leave empty to use Company Logo)')}
                    dir="ltr"
                    className="flex-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditBranchTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingBranchEdit}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-black shadow"
              >
                {savingBranchEdit ? t('Saving...') : t('Save Changes')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CHANGE BRANCH PASSWORD MODAL */}
      {secBranchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveBranchSecurity}
            className="bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs my-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                {t('Change Branch Password')}
              </h3>
              <button type="button" onClick={() => setSecBranchTarget(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-white">
              {secBranchTarget.name} <span className="font-mono text-cyan-600 dark:text-cyan-400 ltr-keep">({secBranchTarget.branchCode})</span>
            </div>

            {canManage && (
              <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={secOverrideSuper}
                  onChange={(e) => setSecOverrideSuper(e.target.checked)}
                  className="accent-amber-600"
                />
                <span>{t('Super Admin Direct Reset (Skip current branch password check)')}</span>
              </label>
            )}

            {!secOverrideSuper && (
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Current Branch Password *')}</label>
                <div className="relative">
                  <input
                    type={showSecCurrentPwd ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    value={secCurrentPwd}
                    onChange={(e) => setSecCurrentPwd(e.target.value)}
                    placeholder={t('Enter existing branch password')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'} py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono`}
                  />
                  <button type="button" onClick={() => setShowSecCurrentPwd(!showSecCurrentPwd)} className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white`} aria-label={t('Toggle current password visibility')}>
                    {showSecCurrentPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('New Branch Access Password (Min 4 chars) *')}</label>
              <div className="relative">
                <input
                  type={showSecNewPwd ? 'text' : 'password'}
                  required
                  autoComplete="off"
                  value={secNewPwd}
                  onChange={(e) => setSecNewPwd(e.target.value)}
                  placeholder={t('Enter new branch password')}
                  className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'} py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono`}
                />
                <button type="button" onClick={() => setShowSecNewPwd(!showSecNewPwd)} className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white`} aria-label={t('Toggle new password visibility')}>
                  {showSecNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {secNewPwd.trim() !== '' && (
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Confirm New Branch Password *')}</label>
                <div className="relative">
                  <input
                    type={showSecConfirmPwd ? 'text' : 'password'}
                    required
                    autoComplete="off"
                    value={secConfirmPwd}
                    onChange={(e) => setSecConfirmPwd(e.target.value)}
                    placeholder={t('Re-enter new branch password')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'} py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono`}
                  />
                  <button type="button" onClick={() => setShowSecConfirmPwd(!showSecConfirmPwd)} className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white`} aria-label={t('Toggle confirm password visibility')}>
                    {showSecConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSecBranchTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingBranchSec}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-black shadow"
              >
                {savingBranchSec ? t('Updating...') : t('Update Branch Password')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PER-BRANCH PRINTER & ZEBRA GC420T CONFIGURATION MODAL */}
      {printerBranchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveBranchPrinters}
            className="bg-white dark:bg-slate-900 border border-purple-400 dark:border-purple-700 rounded-2xl max-w-3xl w-full p-6 space-y-4 text-xs my-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-purple-700 dark:text-purple-300 flex items-center gap-2">
                <Printer className="w-4 h-4" />
                {t('Branch Printer Settings')} — {printerBranchTarget.name} (<span className="ltr-keep">{printerBranchTarget.branchCode}</span>)
              </h3>
              <button type="button" onClick={() => setPrinterBranchTarget(null)} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="font-black text-slate-900 dark:text-white">{t('A4 & Thermal POS Receipt Printer')}</div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">{t('Saved Bill Printer Name')}</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={printerBranchTarget.printerConfig.printerName ?? printerBranchTarget.printerConfig.thermalModel ?? 'Epson TM-U220'}
                    onChange={(e) =>
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        printerConfig: { ...printerBranchTarget.printerConfig, printerName: e.target.value },
                      })
                    }
                    placeholder="e.g. Epson TM-U220 / HP LaserJet A4"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-bold ltr-keep"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">{t('Default Paper Format')}</label>
                  <select
                    value={printerBranchTarget.printerConfig.defaultPaperSize}
                    onChange={(e) => {
                      const val = e.target.value as any;
                      const widthMap: Record<string, 58 | 76 | 80> = { '58mm': 58, '76mm': 76, '80mm': 80 };
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        printerConfig: {
                          ...printerBranchTarget.printerConfig,
                          defaultPaperSize: val,
                          thermalWidthMm: widthMap[val] ?? printerBranchTarget.printerConfig.thermalWidthMm,
                          thermalContentWidthMm: val === '58mm' ? 48 : printerBranchTarget.printerConfig.thermalContentWidthMm,
                        },
                      });
                    }}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-bold"
                  >
                    <option value="A4">{t('A4 Classic Burgundy Invoice (Default)')}</option>
                    <option value="HALF_A4">{t('Half A4 Invoice')}</option>
                    <option value="76mm">{t('Epson POS 76mm Thermal')}</option>
                    <option value="80mm">{t('Thermal 80mm POS')}</option>
                    <option value="58mm">{t('Thermal 58mm Compact')}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">{t('A4 Design Template')}</label>
                  <select
                    value={printerBranchTarget.printerConfig.a4Template}
                    onChange={(e) =>
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        printerConfig: { ...printerBranchTarget.printerConfig, a4Template: e.target.value as any },
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-bold"
                  >
                    <option value="classic_burgundy">{t('Classic Burgundy EN + AR')}</option>
                    <option value="modern">{t('Modern Compact')}</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printerBranchTarget.printerConfig.thermalEnabled}
                    onChange={(e) =>
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        printerConfig: { ...printerBranchTarget.printerConfig, thermalEnabled: e.target.checked },
                      })
                    }
                    className="accent-purple-600"
                  />
                  <span>{t('Enable Optional Thermal Printing (58 / 76 / 80mm)')}</span>
                </label>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Content W (mm)')}</label>
                    <input
                      type="number"
                      min={42}
                      max={78}
                      value={printerBranchTarget.printerConfig.thermalContentWidthMm ?? 48}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          printerConfig: { ...printerBranchTarget.printerConfig, thermalContentWidthMm: Number(e.target.value) || 48 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Font (pt)')}</label>
                    <input
                      type="number"
                      min={7}
                      max={16}
                      step={0.5}
                      value={printerBranchTarget.printerConfig.fontSizePt ?? 10}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          printerConfig: { ...printerBranchTarget.printerConfig, fontSizePt: Number(e.target.value) || 10 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Line Gap')}</label>
                    <input
                      type="number"
                      min={1}
                      max={1.8}
                      step={0.05}
                      value={printerBranchTarget.printerConfig.thermalLineSpacing ?? 1.25}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          printerConfig: { ...printerBranchTarget.printerConfig, thermalLineSpacing: Number(e.target.value) || 1.25 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  <div>
                    <label className="block text-[9.5px] font-bold text-slate-500">{t('Top mm')}</label>
                    <input type="number" step={0.5} value={printerBranchTarget.printerConfig.marginTopMm ?? 2} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, printerConfig: { ...printerBranchTarget.printerConfig, marginTopMm: Number(e.target.value) || 0 } })} className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-base md:text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[9.5px] font-bold text-slate-500">{t('Right mm')}</label>
                    <input type="number" step={0.5} value={printerBranchTarget.printerConfig.marginRightMm ?? 2} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, printerConfig: { ...printerBranchTarget.printerConfig, marginRightMm: Number(e.target.value) || 0 } })} className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-base md:text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[9.5px] font-bold text-slate-500">{t('Bot mm')}</label>
                    <input type="number" step={0.5} value={printerBranchTarget.printerConfig.marginBottomMm ?? 2} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, printerConfig: { ...printerBranchTarget.printerConfig, marginBottomMm: Number(e.target.value) || 0 } })} className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-base md:text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[9.5px] font-bold text-slate-500">{t('Left mm')}</label>
                    <input type="number" step={0.5} value={printerBranchTarget.printerConfig.marginLeftMm ?? 2} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, printerConfig: { ...printerBranchTarget.printerConfig, marginLeftMm: Number(e.target.value) || 0 } })} className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-base md:text-xs font-mono" />
                  </div>
                </div>

                <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printerBranchTarget.printerConfig.boldThermalText !== false}
                    onChange={(e) =>
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        printerConfig: { ...printerBranchTarget.printerConfig, boldThermalText: e.target.checked },
                      })
                    }
                    className="accent-purple-600"
                  />
                  <span>{t('Crisp Pure-Black Bold Thermal Text (#000000)')}</span>
                </label>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="font-black text-slate-900 dark:text-white">{t('Zebra GC420t & Custom Barcode Labels')}</div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">{t('Saved Barcode Printer Name')}</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={printerBranchTarget.barcodePrinterConfig.printerName ?? printerBranchTarget.barcodePrinterConfig.model ?? 'Zebra GC420t'}
                    onChange={(e) =>
                      setPrinterBranchTarget({
                        ...printerBranchTarget,
                        barcodePrinterConfig: {
                          ...printerBranchTarget.barcodePrinterConfig,
                          printerName: e.target.value,
                        },
                      })
                    }
                    placeholder="e.g. Zebra GC420t / Zebra ZD220"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-base md:text-xs font-bold ltr-keep"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Width (mm)')}</label>
                    <input
                      type="number"
                      min={20}
                      max={105}
                      value={printerBranchTarget.barcodePrinterConfig.labelWidthMm}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, labelWidthMm: Number(e.target.value) || 52 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Height (mm)')}</label>
                    <input
                      type="number"
                      min={15}
                      max={80}
                      value={printerBranchTarget.barcodePrinterConfig.labelHeightMm}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, labelHeightMm: Number(e.target.value) || 25 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Gap (mm)')}</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={printerBranchTarget.barcodePrinterConfig.gapMm}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, gapMm: Number(e.target.value) || 2 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Bar Height (px)')}</label>
                    <input
                      type="number"
                      min={14}
                      max={64}
                      value={printerBranchTarget.barcodePrinterConfig.barcodeHeightPx ?? 24}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, barcodeHeightPx: Number(e.target.value) || 24 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Offset X (mm)')}</label>
                    <input
                      type="number"
                      step={0.5}
                      value={printerBranchTarget.barcodePrinterConfig.offsetXmm}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, offsetXmm: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Density (1-15)')}</label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={printerBranchTarget.barcodePrinterConfig.printDensity}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, printDensity: Number(e.target.value) || 10 },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Print Mode')}</label>
                    <select
                      value={printerBranchTarget.barcodePrinterConfig.printMethod || 'DIRECT_THERMAL'}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: {
                            ...printerBranchTarget.barcodePrinterConfig,
                            printMethod: e.target.value as ZebraPrintMethod,
                          },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-semibold"
                    >
                      <option value="DIRECT_THERMAL">{t('Direct Thermal')}</option>
                      <option value="THERMAL_TRANSFER">{t('Thermal Transfer')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Media Type')}</label>
                    <select
                      value={printerBranchTarget.barcodePrinterConfig.mediaType || 'GAP_NOTCH'}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: {
                            ...printerBranchTarget.barcodePrinterConfig,
                            mediaType: e.target.value as ZebraMediaType,
                          },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-semibold"
                    >
                      <option value="GAP_NOTCH">{t('Label with Gaps')}</option>
                      <option value="BLACK_MARK">{t('Black Mark')}</option>
                      <option value="CONTINUOUS">{t('Continuous')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Tear / Division Mode')}</label>
                    <select
                      value={printerBranchTarget.barcodePrinterConfig.tearDivisionMode || 'NONE'}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: {
                            ...printerBranchTarget.barcodePrinterConfig,
                            tearDivisionMode: e.target.value as ZebraTearDivisionMode,
                          },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-semibold"
                    >
                      <option value="NONE">{t('None')}</option>
                      <option value="TEAR_OFF">{t('Tear Off')}</option>
                      <option value="PEEL_OFF">{t('Peel Off')}</option>
                      <option value="CUTTER">{t('Cutter')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Gap / Mark Height')}</label>
                    <input
                      type="number"
                      min={0.01}
                      max={1}
                      step={0.01}
                      value={printerBranchTarget.barcodePrinterConfig.gapMarkHeight ?? 0.12}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: {
                            ...printerBranchTarget.barcodePrinterConfig,
                            gapMarkHeight: Math.max(0.01, Math.min(1, Number(e.target.value) || 0.12)),
                          },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-mono ltr-keep"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">{t('Cutter')}</label>
                    <select
                      value={printerBranchTarget.barcodePrinterConfig.cutterMode || 'NEVER'}
                      onChange={(e) =>
                        setPrinterBranchTarget({
                          ...printerBranchTarget,
                          barcodePrinterConfig: {
                            ...printerBranchTarget.barcodePrinterConfig,
                            cutterMode: e.target.value as ZebraCutterMode,
                          },
                        })
                      }
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-base md:text-xs font-semibold"
                    >
                      <option value="NEVER">{t('Never')}</option>
                      <option value="AFTER_EACH_LABEL">{t('After Each Label')}</option>
                      <option value="AFTER_BATCH">{t('After Batch')}</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2.5 pt-1 text-[11px]">
                  <label className="flex items-center gap-1 cursor-pointer font-semibold">
                    <input type="checkbox" checked={printerBranchTarget.barcodePrinterConfig.showProductName !== false} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, showProductName: e.target.checked } })} className="accent-purple-600" />
                    <span>{t('Name')}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer font-semibold">
                    <input type="checkbox" checked={printerBranchTarget.barcodePrinterConfig.showStorage !== false} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, showStorage: e.target.checked } })} className="accent-purple-600" />
                    <span>{t('Storage')}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer font-semibold">
                    <input type="checkbox" checked={printerBranchTarget.barcodePrinterConfig.showBarcodePrice !== false} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, showBarcodePrice: e.target.checked } })} className="accent-purple-600" />
                    <span>{t('MRP')}</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer font-semibold">
                    <input type="checkbox" checked={printerBranchTarget.barcodePrinterConfig.showPriceCode !== false} onChange={(e) => setPrinterBranchTarget({ ...printerBranchTarget, barcodePrinterConfig: { ...printerBranchTarget.barcodePrinterConfig, showPriceCode: e.target.checked } })} className="accent-purple-600" />
                    <span>{t('Price Code')}</span>
                  </label>
                </div>

                {/* Live Branch 58mm Thermal Mini-Preview + Unified Barcode Sticker Preview */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                  <div className="flex flex-col items-center">
                    <span className="text-[9.5px] font-bold uppercase text-slate-400 mb-1">
                      {t('Branch Thermal Receipt Preview')} (<span className="ltr-keep">{printerBranchTarget.printerConfig.thermalContentWidthMm ?? 48}mm</span>)
                    </span>
                    <div
                      dir="ltr"
                      className={`bg-white text-black border border-black rounded p-1.5 text-center ${printerBranchTarget.printerConfig.boldThermalText !== false ? 'font-bold' : ''}`}
                      style={{
                        width: `${Math.max(42, Math.min(76, printerBranchTarget.printerConfig.thermalContentWidthMm || 48))}mm`,
                        fontSize: `${printerBranchTarget.printerConfig.fontSizePt || 10}pt`,
                        lineHeight: printerBranchTarget.printerConfig.thermalLineSpacing || 1.25,
                      }}
                    >
                      <div className="font-black text-[0.95em]">{printerBranchTarget.name}</div>
                      <div className="border-t border-dashed border-black my-0.5" />
                      <div className="flex justify-between font-mono text-[0.85em]">
                        <span>SAMPLE 256GB</span>
                        <span>1 x 250</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-center">
                    <span className="text-[9.5px] font-bold uppercase text-slate-400 mb-1">
                      {t('Unified Sticker Test Preview')} (<span className="ltr-keep">{printerBranchTarget.barcodePrinterConfig.labelWidthMm}×{printerBranchTarget.barcodePrinterConfig.labelHeightMm}mm</span>)
                    </span>
                    <div ref={branchStickerTestRef} dir="ltr" className="flex justify-center">
                      <UnifiedBarcodeStickerCard
                        item={buildUnifiedStickerItem({
                          branchId: printerBranchTarget.id,
                          branchName: printerBranchTarget.name,
                          nameEn: 'iPhone 15 Pro Max',
                          localName: 'آيفون 15 برو ماكس',
                          ram: '8GB',
                          storage: '256GB',
                          purchasePrice: 3200,
                          sellingPrice: 3650,
                          barcode: 'TEST-0001',
                          itemCode: 'IP15PM-256',
                        })}
                        cfg={{
                          preset: '52x25',
                          widthMm: printerBranchTarget.barcodePrinterConfig.labelWidthMm || 52,
                          heightMm: printerBranchTarget.barcodePrinterConfig.labelHeightMm || 25,
                          fontSizePx: Math.max(7, Math.min(14, Math.round((printerBranchTarget.barcodePrinterConfig.fontSizePt || 8) * 1.12))),
                          barcodeHeightPx: printerBranchTarget.barcodePrinterConfig.barcodeHeightPx || 24,
                          showSellingPrice: printerBranchTarget.barcodePrinterConfig.showBarcodePrice !== false,
                          showPriceCode: printerBranchTarget.barcodePrinterConfig.showPriceCode !== false,
                          showItemCode: printerBranchTarget.barcodePrinterConfig.showItemCode !== false,
                          showSecondaryName: true,
                        } satisfies BarcodeStickerSettings}
                        canViewPricePoints={true}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {calibrateNotice && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-semibold">
                {calibrateNotice}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={async () => {
                  const res = await executeZebraCalibrate({
                    ...globalZebraCfg,
                    widthMm: printerBranchTarget.barcodePrinterConfig.labelWidthMm || globalZebraCfg.widthMm,
                    heightMm: printerBranchTarget.barcodePrinterConfig.labelHeightMm || globalZebraCfg.heightMm,
                    gapMm: printerBranchTarget.barcodePrinterConfig.gapMm ?? globalZebraCfg.gapMm,
                    printMethod: printerBranchTarget.barcodePrinterConfig.printMethod || 'DIRECT_THERMAL',
                    mediaType: printerBranchTarget.barcodePrinterConfig.mediaType || 'GAP_NOTCH',
                    tearDivisionMode: printerBranchTarget.barcodePrinterConfig.tearDivisionMode || 'NONE',
                    gapMarkHeight: printerBranchTarget.barcodePrinterConfig.gapMarkHeight ?? 0.12,
                    cutterMode: printerBranchTarget.barcodePrinterConfig.cutterMode || 'NEVER',
                  });
                  setCalibrateNotice(
                    res.sent
                      ? t('Calibration (~JC) sent to Zebra GC420t via {transport}.', { transport: res.transport })
                      : t('Downloaded Zebra GC420t calibration ZPL (~JC). Send via Zebra Setup Utilities.')
                  );
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> {t('Calibrate (~JC)')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const testItem = buildUnifiedStickerItem({
                    branchId: printerBranchTarget.id,
                    branchName: printerBranchTarget.name,
                    nameEn: 'iPhone 15 Pro Max',
                    localName: 'آيفون 15 برو ماكس',
                    ram: '8GB',
                    storage: '256GB',
                    purchasePrice: 3200,
                    sellingPrice: 3650,
                    barcode: 'TEST-0001',
                    itemCode: 'IP15PM-256',
                  });
                  const res = await printBarcodeBatchWithZebraFallback({
                    entries: [{ item: testItem, copies: 1 }],
                    cfg: {
                      ...globalZebraCfg,
                      widthMm: printerBranchTarget.barcodePrinterConfig.labelWidthMm || globalZebraCfg.widthMm || 52,
                      heightMm: printerBranchTarget.barcodePrinterConfig.labelHeightMm || globalZebraCfg.heightMm || 25,
                      gapMm: printerBranchTarget.barcodePrinterConfig.gapMm ?? globalZebraCfg.gapMm,
                      printMethod: printerBranchTarget.barcodePrinterConfig.printMethod || 'DIRECT_THERMAL',
                      mediaType: printerBranchTarget.barcodePrinterConfig.mediaType || 'GAP_NOTCH',
                    },
                    canViewPricePoints: true,
                    fallbackContainerEl: branchStickerTestRef.current,
                    jobTitle: `Branch-Test-${printerBranchTarget.branchCode}`,
                    printerName: printerBranchTarget.barcodePrinterConfig.printerName || 'Zebra GC420t',
                  });
                  if (res.mode === 'zebra_zpl') {
                    setCalibrateNotice(
                      t('Test label printed directly to {printer} via Zebra Browser Print.', {
                        printer: res.deviceName || 'Zebra GC420t',
                      })
                    );
                  } else if (res.mode === 'network_error') {
                    setCalibrateNotice(
                      res.error ||
                        t('Zebra LAN/Wi-Fi printer unreachable. Print cancelled so labels are not sent to another printer.')
                    );
                  } else {
                    setCalibrateNotice(
                      t('Opened Zebra driver test print for {printer}.', {
                        printer: res.deviceName || 'Zebra GC420t',
                      })
                    );
                  }
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> {t('Test Print')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalibrateNotice(null);
                  setPrinterBranchTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingPrinters}
                className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-black shadow"
              >
                {savingPrinters ? t('Saving...') : t('Save Branch Printers')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADMIN PASSWORD CONFIRMATION MODAL FOR SAFE BRANCH SOFT-DELETE */}
      {deleteBranchTarget && (
        <AdminPasswordConfirmModal
          isOpen={Boolean(deleteBranchTarget)}
          title={t('Archive / Delete Branch (Safe Soft-Delete)')}
          subtitle={t('Requires Admin password verification and zero active operational dependencies.')}
          targetLabel={`${deleteBranchTarget.branchCode} — ${deleteBranchTarget.name}`}
          confirmButtonLabel={t('Verify Password & Archive Branch')}
          currentUser={currentUser}
          dependencyCheck={erpStore.checkBranchDeletionDependencies(deleteBranchTarget.id)}
          onClose={() => setDeleteBranchTarget(null)}
          onConfirmed={async ({ reason, ipAddress }) => {
            const archived = await erpStore.softDeleteBranch(
              deleteBranchTarget.id,
              currentUser.name,
              currentUser.role,
              reason,
              ipAddress
            );
            setSuccessMsg(
              `Branch "${archived.name}" (${archived.branchCode}) safely archived (soft-deleted). Historical invoices, reports, and printer profiles remain intact.`
            );
            setDeleteBranchTarget(null);
          }}
        />
      )}
      {/* ADMIN REJECT PENDING BRANCH CREATION MODAL */}
      {rejectBranchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleRejectBranchSubmit}
            className="bg-white dark:bg-slate-900 border border-rose-400 dark:border-rose-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs my-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300">
                {t('Reject New Branch Request')} — {rejectBranchTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setRejectBranchTarget(null);
                  setRejectBranchReason('');
                }}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('This branch will stay inactive and cannot be selected for live billing. Enter a rejection reason for the audit log and requester alert.')}
            </p>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Rejection Reason *')}</label>
              <textarea
                rows={3}
                required
                autoFocus
                value={rejectBranchReason}
                onChange={(e) => setRejectBranchReason(e.target.value)}
                placeholder={t('e.g. Duplicate branch code or missing shop registration details...')}
                className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setRejectBranchTarget(null);
                  setRejectBranchReason('');
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black shadow"
              >
                {t('Confirm Reject')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ROLE-BASED STAFF BRANCH ASSIGNMENT (Salesman = Single Branch; Supervisor & Driver = ALL BRANCH option) */}
      <div
        data-erp-staff-branch-assignment="true"
        className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-4 shadow-sm space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              {t('Staff Branch Assignment')}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('Salesman: single branch only · Supervisor & Driver: ALL BRANCH or specific branch access.')}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3">{t('Staff Name')}</th>
                <th className="py-2 pr-3">{t('Username')}</th>
                <th className="py-2 pr-3">{t('Role')}</th>
                <th className="py-2 pr-3">{t('Assigned Branch')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {erpStore.employees
                .filter((e) => !e.isDeleted && e.status === 'active' && !isAdminRole(e.role))
                .map((emp) => {
                  const activeBranchesList = erpStore.branches.filter((b) => !b.isDeleted);
                  const supportsAllBranches = emp.role === 'supervisor' || emp.role === 'driver';
                  const hasAllBranches =
                    supportsAllBranches &&
                    activeBranchesList.length > 0 &&
                    activeBranchesList.every((b) => (emp.authorizedBranchIds || []).includes(b.id));
                  const currentVal = hasAllBranches ? 'ALL' : emp.branchId || activeBranchesList[0]?.id || '';
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2 pr-3 font-bold text-slate-900 dark:text-white">{emp.name}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300 font-mono">{emp.username}</td>
                      <td className="py-2 pr-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          {emp.role}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <select
                          aria-label={`Assign branch for ${emp.name}`}
                          value={currentVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === 'ALL' && supportsAllBranches) {
                              const allIds = activeBranchesList.map((b) => b.id);
                              erpStore.saveEmployee(
                                {
                                  ...emp,
                                  branchId: emp.branchId || allIds[0] || erpStore.getDefaultBranchId(),
                                  authorizedBranchIds: allIds,
                                },
                                currentUser.name,
                                currentUser.role
                              );
                            } else {
                              erpStore.saveEmployee(
                                {
                                  ...emp,
                                  branchId: val,
                                  authorizedBranchIds: [val],
                                },
                                currentUser.name,
                                currentUser.role
                              );
                            }
                          }}
                          className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white"
                        >
                          {supportsAllBranches && (
                            <option value="ALL">{t('ALL BRANCH')}</option>
                          )}
                          {activeBranchesList.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.branchCode})
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
