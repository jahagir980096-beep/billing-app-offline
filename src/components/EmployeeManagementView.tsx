import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Users,
  Shield,
  KeyRound,
  Plus,
  History,
  Lock,
  CheckCircle2,
  X,
  AlertTriangle,
  GitBranch,
  ArrowLeft,
  Eye,
  EyeOff,
  Languages,
  Search,
  Power,
  Trash2,
  Archive,
  Edit3,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import {
  BranchAccessMode,
  CustomRole,
  CustomRoleModulePermission,
  DriverPermissions,
  EmployeeUser,
  Language,
  ModuleId,
  ShopMoneyAccessActionPermissions,
  StockCheckActionPermissions,
  SupervisorPermissions,
  UserRole,
} from '../types/erp';
import { DEFAULT_ASSIGNABLE_ROLES, DEFAULT_USER_PREFERENCES, hashSecretSync, isAdminRole, isReadOnlySupervisor, isSuperAdmin } from '../services/security';
import { resolveUserBranchScope } from '../services/supervisorDriverStoreService';
import { UI_LANGUAGES_ORDERED } from '../i18n/translations';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { AdminPasswordConfirmModal } from './AdminPasswordConfirmModal';
import {
  provisionStaffAuthSecondaryApp,
  sendStaffPasswordResetSecondaryApp,
} from '../services/staffAuthService';
import { PhoneNumberInput } from './PhoneNumberInput';
import { DEFAULT_PHONE_COUNTRY_CODE } from '../utils/phoneCountryCode';
import { hasFormSnapshotChanged, useDirtyCloseGuard } from '../hooks/useCancelGuard';
import { useListFocusScrollRestore } from '../hooks/useListFocusScrollRestore';
import { buildBranchViewKey } from '../utils/viewStateRegistry';

interface EmployeeManagementViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
  initialTab?: 'employees' | 'roles' | 'audit_log';
  onDirtyChange?: (dirty: boolean) => void;
}

const CORE_FOUR_ROLES: { id: UserRole; label: string; desc: string }[] = [
  { id: 'super_admin', label: 'Super Admin / Owner', desc: 'Full unrestricted multi-branch access, cost decode, profit, custom roles & global settings.' },
  { id: 'salesman', label: 'Salesman', desc: 'POS sales billing, customer dues collection, sales returns & branch warranty intake (when enabled).' },
  { id: 'driver', label: 'Driver', desc: 'Branch cash pickup, delivery collection receipts & warranty pickup handovers.' },
  { id: 'supervisor', label: 'Supervisor (Read-Only)', desc: 'Read-only monitoring across allowed modules plus physical cash/warranty receipt verification.' },
];

const ALL_MODULES: { id: ModuleId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'sales_billing', label: 'Sales / Billing' },
  { id: 'mobile_accessories', label: 'Mobile Department' },
  { id: 'watch_module', label: 'Watch' },
  { id: 'mobile_repairing', label: 'Mobile Repairing' },
  { id: 'mobile_service', label: 'Warranty Paper Creator' },
  { id: 'purchase_management', label: 'Purchase Management' },
  { id: 'purchase_returns', label: 'Purchase Returns' },
  { id: 'sales_returns', label: 'Sales Returns' },
  { id: 'inventory', label: 'Advanced Stock Master' },
  { id: 'stock_checking', label: 'Stock Checking / Shortage' },
  { id: 'barcode_mgmt', label: 'Barcode' },
  { id: 'warranty_collection', label: 'Warranty Collection' },
  { id: 'customers', label: 'Customers' },
  { id: 'suppliers', label: 'Suppliers & Statements' },
  { id: 'customer_dues', label: 'Customer Dues Collection' },
  { id: 'supplier_payments', label: 'Supplier Payment Vouchers' },
  { id: 'party_statement', label: 'Statement of Account' },
  { id: 'supervisor_portal', label: 'Supervisor & Store Portal' },
  { id: 'driver_collection', label: 'Driver Cash Collection' },
  { id: 'cashbook', label: 'Cash Book' },
  { id: 'daily_cash', label: 'Daily Cash Closing' },
  { id: 'recharge_management', label: 'Recharge Management' },
  { id: 'shop_money_access', label: 'Shop Money Access' },
  { id: 'warranty_diary', label: 'Receipt / Return Diary' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'employees', label: 'Employees' },
  { id: 'salary_advance', label: 'Salary & Advance' },
  { id: 'branch_management', label: 'Branch Management' },
  { id: 'reports', label: 'Reports' },
  { id: 'stock_history', label: 'Stock History' },
  { id: 'role_management', label: 'Role & Permission Matrix' },
  { id: 'settings', label: 'Company & Currency Settings' },
  { id: 'audit_logs', label: 'Audit Logs' },
  { id: 'backup_restore', label: 'Backup & Restore' },
  { id: 'about_me', label: 'About & Owner Info' },
];

const EMPTY_CUSTOM_PERM: CustomRoleModulePermission = {
  view: false,
  add: false,
  edit: false,
  delete: false,
  approve: false,
  print: false,
};

export const EmployeeManagementView: React.FC<EmployeeManagementViewProps> = ({
  currentUser,
  onBack,
  initialTab = 'employees',
  onDirtyChange,
}) => {
  const { t, dir, isRtl, translateRole } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const canManageUsers = isAdminRole(currentUser.role) && !isReadOnly;

  const [activeTab, setActiveTab] = useState<'employees' | 'roles' | 'audit_log'>(initialTab);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeUser | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form State
  const [empCode, setEmpCode] = useState('');
  const [empUsername, setEmpUsername] = useState('');
  const [empName, setEmpName] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empBranchId, setEmpBranchId] = useState(erpStore.getDefaultBranchId());
  const [empBranchAccessMode, setEmpBranchAccessMode] = useState<BranchAccessMode>('single');
  const [empAuthBranches, setEmpAuthBranches] = useState<string[]>([erpStore.getDefaultBranchId()]);
  const [empRole, setEmpRole] = useState<UserRole>('salesman');
  const [empPassword, setEmpPassword] = useState('');
  const [showEmpPassword, setShowEmpPassword] = useState(false);
  const [empPreferredLang, setEmpPreferredLang] = useState<Language>('en');
  const [supPerms, setSupPerms] = useState<SupervisorPermissions>({
    viewAllBranches: true,
    viewBranchCollections: true,
    receiveDriverCash: true,
    verifyCashCollections: true,
    approveCashSubmissions: true,
    approveDailyClosing: true,
    manageStoreAccounts: true,
    recordStorePayments: true,
    recordStorePurchases: true,
    manageSettlements: true,
    viewBranchStock: true,
    editBranchStock: false,
    printVouchers: true,
    receiveWarrantyItems: true,
    manageWarrantyTransfers: true,
    viewCollectionHistory: true,
  });
  const [driverPerms, setDriverPerms] = useState<DriverPermissions>({
    collectCash: true,
    submitHandover: true,
    viewAllAssignedBranches: true,
    viewReports: true,
    printReceipts: true,
  });
  const [stockCheckPerms, setStockCheckPerms] = useState<StockCheckActionPermissions>({
    save: true,
    saveDraft: true,
    submitForApproval: true,
    approve: false,
    reject: false,
    cancel: true,
    edit: true,
    viewHistory: true,
  });
  const [shopMoneyPerms, setShopMoneyPerms] = useState<ShopMoneyAccessActionPermissions>({
    view: true,
    create: true,
    edit: true,
    adjust: true,
    print: true,
  });
  const [empCanEditPrice, setEmpCanEditPrice] = useState(true);
  const [empCanEditCost, setEmpCanEditCost] = useState(false);
  const [empCanViewCost, setEmpCanViewCost] = useState(true);
  const [empCanViewSelling, setEmpCanViewSelling] = useState(true);
  const [empCanViewPricePoints, setEmpCanViewPricePoints] = useState(true);
  const [empCanViewProfit, setEmpCanViewProfit] = useState(false);
  const [empCustomRoleId, setEmpCustomRoleId] = useState('');
  const [empIdNumber, setEmpIdNumber] = useState('');
  const [empIdExpiry, setEmpIdExpiry] = useState('');
  const [empSalary, setEmpSalary] = useState<number>(3500);
  const [empStatus, setEmpStatus] = useState<'active' | 'inactive'>('active');
  const [allowedModules, setAllowedModules] = useState<ModuleId[]>([
    'dashboard',
    'sales_billing',
    'barcode_mgmt',
    'customers',
    'customer_dues',
    'suppliers',
    'supplier_payments',
    'sales_returns',
    'stock_checking',
    'daily_cash',
    'about_me',
  ]);
  const [reassignTarget, setReassignTarget] = useState<{ emp: EmployeeUser; newBranchId: string } | null>(null);

  // Centralized & Branch-Wise Staff Filter State (100% Dynamic Branches)
  const [staffBranchFilter, setStaffBranchFilter] = useState<string>('ALL');
  const [staffRoleFilter, setStaffRoleFilter] = useState<string>('ALL');
  const [staffStatusFilter, setStaffStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('active');
  const [staffSearch, setStaffSearch] = useState('');
  const [deleteEmpTarget, setDeleteEmpTarget] = useState<EmployeeUser | null>(null);
  const [rejectEmpTarget, setRejectEmpTarget] = useState<EmployeeUser | null>(null);
  const [rejectEmpReason, setRejectEmpReason] = useState('');
  const [resetPwdTarget, setResetPwdTarget] = useState<EmployeeUser | null>(null);
  const [resetPwdNew, setResetPwdNew] = useState('');
  const [resetPwdConfirm, setResetPwdConfirm] = useState('');
  const [showResetNew, setShowResetNew] = useState(false);
  const [resetPwdBusy, setResetPwdBusy] = useState(false);

  // Consume deep-link from NotificationBell / ToastContainer (open exact Staff approval/record)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('employees');
    if (!link?.recordId) return;
    const rawId = String(link.recordId).trim();
    const matched = erpStore.employees.find(
      (e) => e.id === rawId || String(e.username || '').toLowerCase() === rawId.toLowerCase()
    );
    if (!matched) return;
    setActiveTab('employees');
    setStaffBranchFilter('ALL');
    setStaffRoleFilter('ALL');
    if (matched.isDeleted || matched.approvalStatus === 'pending_approval' || matched.status === 'inactive') {
      setStaffStatusFilter('all');
    }
    setStaffSearch(matched.username || matched.name || '');
  }, [erpStore.pendingDeepLink]);

  // Custom Role Management State (Super Admin Only)
  const isSuper = isSuperAdmin(currentUser.role);
  const [customRoleModalOpen, setCustomRoleModalOpen] = useState(false);
  const [editingCustomRole, setEditingCustomRole] = useState<CustomRole | null>(null);
  const [cRoleName, setCRoleName] = useState('');
  const [cRoleDesc, setCRoleDesc] = useState('');
  const [cRoleActive, setCRoleActive] = useState(true);
  const [cRoleViewCost, setCRoleViewCost] = useState(false);
  const [cRoleViewSelling, setCRoleViewSelling] = useState(true);
  const [cRoleViewPricePoints, setCRoleViewPricePoints] = useState(true);
  const [cRoleViewProfit, setCRoleViewProfit] = useState(false);
  const [cRoleModules, setCRoleModules] = useState<Partial<Record<ModuleId, CustomRoleModulePermission>>>({});

  const openNewCustomRoleModal = () => {
    setEditingCustomRole(null);
    setCRoleName('');
    setCRoleDesc('');
    setCRoleActive(true);
    setCRoleViewCost(false);
    setCRoleViewSelling(true);
    setCRoleViewPricePoints(true);
    setCRoleViewProfit(false);
    setCRoleModules({
      dashboard: { ...EMPTY_CUSTOM_PERM, view: true },
      about_me: { ...EMPTY_CUSTOM_PERM, view: true },
    });
    setCustomRoleModalOpen(true);
  };

  const openEditCustomRoleModal = (role: CustomRole) => {
    setEditingCustomRole(role);
    setCRoleName(role.name);
    setCRoleDesc(role.description || '');
    setCRoleActive(role.isActive);
    setCRoleViewCost(Boolean(role.canViewCost));
    setCRoleViewSelling(role.canViewSellingPrice !== false);
    setCRoleViewPricePoints(role.canViewPricePoints !== false);
    setCRoleViewProfit(Boolean(role.canViewProfit));
    setCRoleModules(JSON.parse(JSON.stringify(role.modules || {})));
    setCustomRoleModalOpen(true);
  };

  const toggleCustomModuleAction = (modId: ModuleId, action: keyof CustomRoleModulePermission) => {
    setCRoleModules((prev) => {
      const cur = prev[modId] || { ...EMPTY_CUSTOM_PERM };
      const nextVal = !cur[action];
      const updated = { ...cur, [action]: nextVal };
      if (action !== 'view' && nextVal) updated.view = true;
      return { ...prev, [modId]: updated };
    });
  };

  const handleSaveCustomRoleForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const saved = await erpStore.saveCustomRole(
        {
          id: editingCustomRole?.id,
          name: cRoleName,
          description: cRoleDesc,
          isActive: cRoleActive,
          modules: cRoleModules,
          canViewCost: cRoleViewCost,
          canViewSellingPrice: cRoleViewSelling,
          canViewPricePoints: cRoleViewPricePoints,
          canViewProfit: cRoleViewProfit,
        },
        currentUser.name,
        currentUser.role
      );
      setCustomRoleModalOpen(false);
      setSuccessMsg(`Custom Role "${saved.name}" saved cleanly.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save custom role.');
    }
  };

  const handleDeleteCustomRole = async (role: CustomRole) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await erpStore.deleteCustomRole(role.id, currentUser.name, currentUser.role);
      setSuccessMsg(`Custom Role "${role.name}" deleted.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to delete custom role.');
    }
  };

  const handleToggleModule = (modId: ModuleId) => {
    setAllowedModules((prev) => {
      const nextHas = !prev.includes(modId);
      if (modId === 'shop_money_access') {
        setShopMoneyPerms((cur) => ({
          ...cur,
          view: nextHas,
          ...(nextHas ? {} : { create: false, edit: false, adjust: false, print: false }),
        }));
      }
      return nextHas ? [...prev, modId] : prev.filter((m) => m !== modId);
    });
  };

  const applyDefaultModulesForRole = (role: UserRole) => {
    setEmpRole(role);
    if (role === 'super_admin' || role === 'owner') {
      setAllowedModules(ALL_MODULES.map((m) => m.id));
      setStockCheckPerms({ save: true, saveDraft: true, submitForApproval: true, approve: true, reject: true, cancel: true, edit: true, viewHistory: true });
      setShopMoneyPerms({ view: true, create: true, edit: true, adjust: true, print: true });
    } else if (role === 'supervisor') {
      setAllowedModules(['dashboard', 'supervisor_portal', 'reports', 'inventory', 'stock_history', 'stock_checking', 'barcode_mgmt', 'driver_collection', 'warranty_collection', 'daily_cash', 'shop_money_access', 'about_me']);
      setStockCheckPerms({ save: false, saveDraft: false, submitForApproval: false, approve: false, reject: false, cancel: false, edit: false, viewHistory: true });
      setShopMoneyPerms({ view: true, create: false, edit: false, adjust: false, print: true });
      setEmpBranchAccessMode('all');
    } else if (role === 'driver') {
      setAllowedModules(['dashboard', 'driver_collection', 'daily_cash', 'about_me']);
      setStockCheckPerms({ save: false, saveDraft: false, submitForApproval: false, approve: false, reject: false, cancel: false, edit: false, viewHistory: false });
      setShopMoneyPerms({ view: false, create: false, edit: false, adjust: false, print: false });
      setEmpBranchAccessMode('all');
    } else {
      setAllowedModules(['dashboard', 'sales_billing', 'mobile_accessories', 'watch_module', 'barcode_mgmt', 'customers', 'customer_dues', 'sales_returns', 'inventory', 'stock_checking', 'suppliers', 'daily_cash', 'shop_money_access', 'about_me']);
      setStockCheckPerms({ save: true, saveDraft: true, submitForApproval: true, approve: false, reject: false, cancel: true, edit: true, viewHistory: true });
      setShopMoneyPerms({ view: true, create: true, edit: true, adjust: true, print: true });
      setEmpBranchAccessMode('single');
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!canManageUsers) {
      setErrorMsg(t('Only Admin or Super Admin can create/edit staff profiles.'));
      return;
    }

    if (!empName.trim()) {
      setErrorMsg(t('Please enter staff full name.'));
      return;
    }
    if (!editingEmp && empPassword.trim().length < 6) {
      setErrorMsg(t('Please set a login password (minimum 6 characters) for the new staff account.'));
      return;
    }

    const selectedCRole = empCustomRoleId ? erpStore.customRoles.find((r) => r.id === empCustomRoleId) : undefined;
    const id = editingEmp?.id || `emp-${Date.now()}`;
    const allActiveBranchIds = erpStore.branches.filter((b) => !b.isDeleted).map((b) => b.id);
    const isPortalMultiRole = empRole === 'supervisor' || empRole === 'driver';
    const effectiveMode: BranchAccessMode = isPortalMultiRole ? empBranchAccessMode : 'single';
    const normalizedPrimaryBranch =
      empBranchId && empBranchId !== 'ALL' ? empBranchId : erpStore.getDefaultBranchId();

    let resolvedBranchId = normalizedPrimaryBranch;
    let mergedBranches: string[] = [normalizedPrimaryBranch];

    if (isPortalMultiRole) {
      if (effectiveMode === 'all') {
        resolvedBranchId = 'ALL';
        mergedBranches = allActiveBranchIds.length > 0 ? allActiveBranchIds : [normalizedPrimaryBranch];
      } else if (effectiveMode === 'multiple') {
        const cleanedMulti = Array.from(
          new Set(
            empAuthBranches.filter((bid) => bid && bid !== 'ALL' && allActiveBranchIds.includes(bid))
          )
        );
        if (cleanedMulti.length === 0) {
          setErrorMsg(t('Please select at least one authorized branch for Multiple Branch access.'));
          return;
        }
        resolvedBranchId = cleanedMulti[0];
        mergedBranches = cleanedMulti;
      } else {
        resolvedBranchId = normalizedPrimaryBranch;
        mergedBranches = [normalizedPrimaryBranch];
      }
    } else {
      mergedBranches = Array.from(
        new Set([normalizedPrimaryBranch, ...empAuthBranches.filter((bid) => bid && bid !== 'ALL')])
      );
    }

    const syncedSupPerms: SupervisorPermissions | undefined =
      empRole === 'supervisor'
        ? {
            ...supPerms,
            viewAllBranches: effectiveMode === 'all',
          }
        : editingEmp?.supervisorPermissions;

    const syncedDriverPerms: DriverPermissions | undefined =
      empRole === 'driver'
        ? {
            ...driverPerms,
            viewAllAssignedBranches: effectiveMode === 'all',
          }
        : editingEmp?.driverPermissions;

    let provisionedUid = editingEmp?.uid;
    let authNote = '';

    // Secondary Firebase App Instance provisioning for new staff (Admin session is NEVER logged out or switched)
    if (!editingEmp && empEmail.trim() && empPassword.trim().length >= 6) {
      const secRes = await provisionStaffAuthSecondaryApp(empEmail.trim(), empPassword.trim());
      if (secRes.provisioned && secRes.uid) {
        provisionedUid = secRes.uid;
        authNote = ' Firebase Auth provisioned via isolated Secondary App (Admin session untouched).';
      }
    }

    const user: EmployeeUser = {
      ...(editingEmp || {}),
      id,
      uid: provisionedUid,
      employeeCode: empCode.trim() || `EMP-${String(erpStore.employees.length + 1).padStart(3, '0')}`,
      username: empUsername.trim() || empName.trim().toLowerCase().replace(/\s+/g, '.'),
      branchId: resolvedBranchId,
      branchAccessMode: effectiveMode,
      authorizedBranchIds: mergedBranches,
      name: empName.trim(),
      email: empEmail.trim(),
      phone: empPhone.trim(),
      role: empRole,
      customRoleId: selectedCRole?.id || undefined,
      customRoleName: selectedCRole?.name || undefined,
      passwordHash: empPassword.trim() ? hashSecretSync(empPassword.trim()) : editingEmp?.passwordHash,
      sessionVersion:
        editingEmp && empPassword.trim()
          ? (editingEmp.sessionVersion || 1) + 1
          : editingEmp?.sessionVersion || 1,
      idNumber: empIdNumber.trim() || undefined,
      idExpiryDate: empIdExpiry || undefined,
      monthlySalary: empSalary,
      canEditSellingPrice: empCanEditPrice,
      canEditCostPrice: empCanEditCost,
      canViewCostPrice: empCanViewCost,
      canViewSellingPrice: empCanViewSelling,
      canViewPricePoints: empCanViewPricePoints,
      canViewProfit: empCanViewProfit,
      allowedModules,
      preferredLanguage: empPreferredLang,
      preferences: {
        ...(editingEmp?.preferences || DEFAULT_USER_PREFERENCES),
        uiLanguage: empPreferredLang,
      },
      supervisorPermissions: syncedSupPerms,
      driverPermissions: syncedDriverPerms,
      stockCheckPermissions: stockCheckPerms,
      shopMoneyAccessPermissions: shopMoneyPerms,
      status: empStatus,
      createdAt: editingEmp?.createdAt || new Date().toISOString(),
    };

    try {
      const savedEmp = erpStore.saveEmployee(user, currentUser.name, currentUser.role);
      setIsAddOpen(false);
      setEditingEmp(null);
      setEmpPassword('');
      setSuccessMsg(
        savedEmp.approvalStatus === 'pending_approval'
          ? `Submitted "${savedEmp.name}" (${selectedCRole ? selectedCRole.name : savedEmp.role}) for Super Admin approval. Real-time notification sent.${authNote}`
          : `Saved employee "${savedEmp.name}" (${selectedCRole ? selectedCRole.name : savedEmp.role}).${authNote}`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save employee.');
    }
  };

  const handleApproveEmployee = async (emp: EmployeeUser) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await erpStore.approveEmployeeAccount(emp.id, currentUser);
      setSuccessMsg(`Approved & activated "${updated.name}" (${updated.role}).`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to approve employee.');
    }
  };

  const handleRejectEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectEmpTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await erpStore.rejectEmployeeAccount(rejectEmpTarget.id, rejectEmpReason, currentUser);
      setRejectEmpTarget(null);
      setRejectEmpReason('');
      setSuccessMsg(`Rejected account "${updated.name}".`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reject employee.');
    }
  };

  const handleToggleEmployeeStatus = async (emp: EmployeeUser) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const nextStatus: 'active' | 'inactive' = emp.status === 'active' ? 'inactive' : 'active';
      const updated = await erpStore.toggleEmployeeStatus(
        emp.id,
        nextStatus,
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(
        nextStatus === 'active'
          ? `Employee "${updated.name}" activated.`
          : `Employee "${updated.name}" deactivated — active sessions immediately invalidated while all historical invoices remain preserved.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to toggle employee status.');
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdTarget) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    if (resetPwdNew.trim().length < 4) {
      setErrorMsg('New staff password must be at least 4 characters.');
      return;
    }
    if (resetPwdNew !== resetPwdConfirm) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }
    setResetPwdBusy(true);
    try {
      await erpStore.resetEmployeePasswordSecure(
        resetPwdTarget.id,
        resetPwdNew.trim(),
        currentUser.name,
        currentUser.role
      );
      let emailNote = '';
      if (resetPwdTarget.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetPwdTarget.email)) {
        const res = await sendStaffPasswordResetSecondaryApp(resetPwdTarget.email);
        if (res.sent) emailNote = ` Firebase Auth reset email sent to ${resetPwdTarget.email} via Secondary App.`;
      }
      setSuccessMsg(
        `Password updated for "${resetPwdTarget.name}" (active sessions invalidated; Admin session unaffected).${emailNote}`
      );
      setResetPwdTarget(null);
      setResetPwdNew('');
      setResetPwdConfirm('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to reset staff password.');
    } finally {
      setResetPwdBusy(false);
    }
  };

  const handleReassignConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget) return;
    setErrorMsg(null);
    try {
      if (
        reassignTarget.newBranchId === 'ALL' &&
        (reassignTarget.emp.role === 'supervisor' || reassignTarget.emp.role === 'driver')
      ) {
        const allIds = erpStore.branches.filter((b) => !b.isDeleted).map((b) => b.id);
        erpStore.saveEmployee(
          {
            ...reassignTarget.emp,
            branchId: 'ALL',
            branchAccessMode: 'all',
            authorizedBranchIds: allIds,
            supervisorPermissions:
              reassignTarget.emp.role === 'supervisor'
                ? {
                    viewAllBranches: true,
                    viewBranchCollections: true,
                    receiveDriverCash: true,
                    verifyCashCollections: true,
                    approveCashSubmissions: true,
                    receiveWarrantyItems: true,
                    manageWarrantyTransfers: true,
                    viewCollectionHistory: true,
                    ...(reassignTarget.emp.supervisorPermissions || {}),
                  }
                : reassignTarget.emp.supervisorPermissions,
            driverPermissions:
              reassignTarget.emp.role === 'driver'
                ? {
                    collectCash: true,
                    submitHandover: true,
                    viewAllAssignedBranches: true,
                    viewReports: true,
                    printReceipts: true,
                    ...(reassignTarget.emp.driverPermissions || {}),
                  }
                : reassignTarget.emp.driverPermissions,
          },
          currentUser.name,
          currentUser.role
        );
        setSuccessMsg(`Assigned ${reassignTarget.emp.name} to ALL BRANCHES (${allIds.length} branches). Portal & Firebase rules updated.`);
        setReassignTarget(null);
        return;
      }
      const updated = erpStore.reassignEmployeeBranch(
        reassignTarget.emp.id,
        reassignTarget.newBranchId,
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(
        `Reassigned ${updated.name} to ${erpStore.getBranchName(reassignTarget.newBranchId)}. Monthly salary automatically moved to the new branch's expenses & P&L; historical sales and past paid salary records remain preserved.`
      );
      setReassignTarget(null);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleStartEdit = (emp: EmployeeUser) => {
    setEditingEmp(emp);
    setEmpCode(emp.employeeCode || '');
    setEmpUsername(emp.username || '');
    setEmpName(emp.name);
    setEmpEmail(emp.email || '');
    setEmpPhone(emp.phone || '');
    const resolvedScope = resolveUserBranchScope(emp, erpStore.branches);
    setEmpBranchId(
      emp.branchId && emp.branchId !== 'ALL'
        ? emp.branchId
        : resolvedScope.allowedBranchIds[0] || erpStore.getDefaultBranchId()
    );
    setEmpBranchAccessMode(resolvedScope.mode);
    setEmpAuthBranches(
      resolvedScope.allowedBranchIds.length
        ? resolvedScope.allowedBranchIds
        : [erpStore.getDefaultBranchId(emp.branchId)]
    );
    setEmpRole(emp.role);
    setEmpCustomRoleId(emp.customRoleId || '');
    setEmpPassword('');
    setShowEmpPassword(false);
    setEmpPreferredLang(emp.preferredLanguage || emp.preferences?.uiLanguage || 'en');
    setSupPerms({
      viewAllBranches: resolvedScope.mode === 'all',
      viewBranchCollections: true,
      receiveDriverCash: true,
      verifyCashCollections: true,
      approveCashSubmissions: true,
      approveDailyClosing: true,
      manageStoreAccounts: true,
      recordStorePayments: true,
      recordStorePurchases: true,
      manageSettlements: true,
      viewBranchStock: true,
      editBranchStock: false,
      printVouchers: true,
      receiveWarrantyItems: true,
      manageWarrantyTransfers: true,
      viewCollectionHistory: true,
      ...(emp.supervisorPermissions || {}),
    });
    setDriverPerms({
      collectCash: true,
      submitHandover: true,
      viewAllAssignedBranches: resolvedScope.mode === 'all',
      viewReports: true,
      printReceipts: true,
      ...(emp.driverPermissions || {}),
    });
    setStockCheckPerms(
      emp.stockCheckPermissions || erpStore.getStockCheckPermissionsForUser(emp)
    );
    setShopMoneyPerms(erpStore.getShopMoneyAccessPermissionsForUser(emp));
    setEmpCanEditPrice(emp.canEditSellingPrice !== false);
    setEmpCanEditCost(Boolean(emp.canEditCostPrice));
    setEmpCanViewCost(emp.canViewCostPrice !== false);
    setEmpCanViewSelling(emp.canViewSellingPrice !== false);
    setEmpCanViewPricePoints(emp.canViewPricePoints !== false);
    setEmpCanViewProfit(Boolean(emp.canViewProfit));
    setEmpIdNumber(emp.idNumber || '');
    setEmpIdExpiry(emp.idExpiryDate || '');
    setEmpSalary(emp.monthlySalary || 3500);
    setEmpStatus(emp.status);
    setAllowedModules(emp.allowedModules || []);
    setIsAddOpen(true);
  };

  const today = getQatarTodayYmd();

  const empInitialSnapshotRef = useRef<Record<string, unknown> | null>(null);
  const customRoleInitialSnapshotRef = useRef<Record<string, unknown> | null>(null);

  const currentEmpSnapshot = useMemo(
    () => ({
      empCode: empCode.trim(),
      empUsername: empUsername.trim(),
      empName: empName.trim(),
      empEmail: empEmail.trim(),
      empPhone: empPhone.trim(),
      empBranchId,
      empAuthBranches: [...empAuthBranches].sort().join(','),
      empRole,
      empPassword,
      empPreferredLang,
      supPerms: JSON.stringify(supPerms),
      stockCheckPerms: JSON.stringify(stockCheckPerms),
      shopMoneyPerms: JSON.stringify(shopMoneyPerms),
      empCanEditPrice,
      empCanEditCost,
      empCanViewCost,
      empCanViewSelling,
      empCanViewPricePoints,
      empCanViewProfit,
      empCustomRoleId,
      empIdNumber: empIdNumber.trim(),
      empIdExpiry,
      empSalary,
      empStatus,
      allowedModules: [...allowedModules].sort().join(','),
    }),
    [
      empCode,
      empUsername,
      empName,
      empEmail,
      empPhone,
      empBranchId,
      empAuthBranches,
      empRole,
      empPassword,
      empPreferredLang,
      supPerms,
      stockCheckPerms,
      shopMoneyPerms,
      empCanEditPrice,
      empCanEditCost,
      empCanViewCost,
      empCanViewSelling,
      empCanViewPricePoints,
      empCanViewProfit,
      empCustomRoleId,
      empIdNumber,
      empIdExpiry,
      empSalary,
      empStatus,
      allowedModules,
    ]
  );

  useEffect(() => {
    if (isAddOpen) {
      if (!empInitialSnapshotRef.current) {
        empInitialSnapshotRef.current = currentEmpSnapshot;
      }
    } else {
      empInitialSnapshotRef.current = null;
    }
  }, [isAddOpen, currentEmpSnapshot]);

  const currentCustomRoleSnapshot = useMemo(
    () => ({
      cRoleName: cRoleName.trim(),
      cRoleDesc: cRoleDesc.trim(),
      cRoleActive,
      cRoleViewCost,
      cRoleViewSelling,
      cRoleViewPricePoints,
      cRoleViewProfit,
      cRoleModules: JSON.stringify(cRoleModules),
    }),
    [cRoleName, cRoleDesc, cRoleActive, cRoleViewCost, cRoleViewSelling, cRoleViewPricePoints, cRoleViewProfit, cRoleModules]
  );

  useEffect(() => {
    if (customRoleModalOpen) {
      if (!customRoleInitialSnapshotRef.current) {
        customRoleInitialSnapshotRef.current = currentCustomRoleSnapshot;
      }
    } else {
      customRoleInitialSnapshotRef.current = null;
    }
  }, [customRoleModalOpen, currentCustomRoleSnapshot]);

  const isEmpModalDirty =
    isAddOpen && empInitialSnapshotRef.current !== null && hasFormSnapshotChanged(currentEmpSnapshot, empInitialSnapshotRef.current);
  const isCustomRoleDirty =
    customRoleModalOpen &&
    customRoleInitialSnapshotRef.current !== null &&
    hasFormSnapshotChanged(currentCustomRoleSnapshot, customRoleInitialSnapshotRef.current);
  const isReassignDirty = Boolean(reassignTarget && reassignTarget.newBranchId !== reassignTarget.emp.branchId);
  const isResetPwdDirty = Boolean(resetPwdTarget && (resetPwdNew.trim() || resetPwdConfirm.trim()));
  const isRejectDirty = Boolean(rejectEmpTarget && rejectEmpReason.trim());

  const staffTableRef = useRef<HTMLDivElement>(null);

  const { requestClose: requestCloseEmpModal } = useDirtyCloseGuard({
    isOpen: isAddOpen,
    isDirty: isEmpModalDirty,
    onClose: () => {
      setIsAddOpen(false);
      setEditingEmp(null);
      setEmpPassword('');
    },
  });

  const { requestClose: requestCloseCustomRoleModal } = useDirtyCloseGuard({
    isOpen: customRoleModalOpen && isSuper,
    isDirty: isCustomRoleDirty,
    onClose: () => setCustomRoleModalOpen(false),
  });

  const { requestClose: requestCloseReassignModal } = useDirtyCloseGuard({
    isOpen: Boolean(reassignTarget),
    isDirty: isReassignDirty,
    onClose: () => setReassignTarget(null),
  });

  const { requestClose: requestCloseResetPwdModal } = useDirtyCloseGuard({
    isOpen: Boolean(resetPwdTarget),
    isDirty: isResetPwdDirty,
    onClose: () => {
      if (!resetPwdBusy) {
        setResetPwdTarget(null);
        setResetPwdNew('');
        setResetPwdConfirm('');
      }
    },
  });

  const { requestClose: requestCloseRejectModal } = useDirtyCloseGuard({
    isOpen: Boolean(rejectEmpTarget),
    isDirty: isRejectDirty,
    onClose: () => {
      setRejectEmpTarget(null);
      setRejectEmpReason('');
    },
  });

  useEffect(() => {
    onDirtyChange?.(isEmpModalDirty || isCustomRoleDirty || isReassignDirty || isResetPwdDirty || isRejectDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isEmpModalDirty, isCustomRoleDirty, isReassignDirty, isResetPwdDirty, isRejectDirty, onDirtyChange]);

  const globalAdminAccounts = useMemo(
    () => erpStore.employees.filter((emp) => !emp.isDeleted && isSuperAdmin(emp.role)),
    [erpStore.employees, erpStore.storeVersion]
  );

  const baseScopedStaff = useMemo(
    () =>
      (isSuper || isReadOnly ? erpStore.employees : erpStore.filterByBranch(erpStore.employees)).filter(
        (emp) => !isSuperAdmin(emp.role)
      ),
    [erpStore.employees, erpStore.storeVersion, isSuper, isReadOnly]
  );

  const filteredEmployees = useMemo(
    () =>
      baseScopedStaff.filter((emp) => {
        const isArch = Boolean(emp.isDeleted);
        const isAct = !isArch && emp.status === 'active';
        if (staffBranchFilter !== 'ALL' && !erpStore.isSameBranch(emp.branchId, staffBranchFilter)) {
          return false;
        }
        if (staffRoleFilter !== 'ALL' && emp.role !== staffRoleFilter) {
          return false;
        }
        if (staffStatusFilter === 'active' && !isAct) return false;
        if (staffStatusFilter === 'inactive' && (isAct || isArch)) return false;
        if (staffStatusFilter === 'archived' && !isArch) return false;
        const q = staffSearch.trim().toLowerCase();
        if (!q) return true;
        return (
          emp.name.toLowerCase().includes(q) ||
          (emp.employeeCode || '').toLowerCase().includes(q) ||
          (emp.username || '').toLowerCase().includes(q) ||
          (emp.archivedUsername || '').toLowerCase().includes(q) ||
          (emp.phone || '').toLowerCase().includes(q) ||
          erpStore.getBranchName(emp.branchId).toLowerCase().includes(q)
        );
      }),
    [baseScopedStaff, staffBranchFilter, staffRoleFilter, staffStatusFilter, staffSearch]
  );

  // Separate Role Portal Groups: Supervisor Group, Driver Group, and Branch Salesmen/Staff Group
  const supervisorEmployees = useMemo(
    () => filteredEmployees.filter((e) => e.role === 'supervisor'),
    [filteredEmployees]
  );
  const driverEmployees = useMemo(
    () => filteredEmployees.filter((e) => e.role === 'driver'),
    [filteredEmployees]
  );
  const branchSalesEmployees = useMemo(
    () => filteredEmployees.filter((e) => e.role !== 'supervisor' && e.role !== 'driver'),
    [filteredEmployees]
  );

  const staffListRestore = useListFocusScrollRestore({
    viewKey: buildBranchViewKey(erpStore.activeBranchId || currentUser.branchId, 'employees_registry'),
    items: filteredEmployees,
    getItemKey: (e) => e.id,
    containerRef: staffTableRef,
    isOverlayOpen: Boolean(isAddOpen || reassignTarget || resetPwdTarget || deleteEmpTarget || rejectEmpTarget || customRoleModalOpen),
    onActivateItem: (emp) => {
      if (!canManageUsers || emp.isDeleted) return;
      handleStartEdit(emp);
    },
  });

  return (
    <div dir={dir} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-white dark:bg-slate-800/60 rounded-3xl border border-slate-200 dark:border-slate-700/60 shadow-sm backdrop-blur">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <div>
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-lg bg-pink-500/15 text-pink-600 dark:text-pink-400 flex items-center justify-center font-bold">
                <Users className="w-4 h-4" />
              </span>
              <h2 className="text-xl font-black text-slate-900 dark:text-white">{t('Staff, Roles & Access Control')}</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t('4 core default roles (Super Admin, Salesman, Driver, Supervisor) • Password-Only Authentication • Branch Authorization')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
            <button type="button" onClick={() => setActiveTab('employees')} className={`px-3 py-1.5 rounded-lg transition ${activeTab === 'employees' ? 'bg-pink-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
              {t('Staff Profiles')}
            </button>
            <button type="button" onClick={() => setActiveTab('roles')} className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1 ${activeTab === 'roles' ? 'bg-pink-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
              <Shield className="w-3.5 h-3.5" /> {t('Roles & Custom Roles')}
            </button>
            <button type="button" onClick={() => setActiveTab('audit_log')} className={`px-3 py-1.5 rounded-lg transition flex items-center gap-1 ${activeTab === 'audit_log' ? 'bg-pink-600 text-white shadow' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'}`}>
              <History className="w-3.5 h-3.5" /> {t('Audit Logs')}
            </button>
          </div>

          <button
            type="button"
            disabled={!canManageUsers}
            onClick={() => {
              setEditingEmp(null);
              setEmpCode('');
              setEmpUsername('');
              setEmpName('');
              setEmpEmail('');
              setEmpPhone('');
              setEmpPassword('');
              setShowEmpPassword(false);
              setEmpPreferredLang('en');
              const defaultBr = erpStore.getDefaultBranchId();
              setEmpBranchId(defaultBr);
              setEmpAuthBranches([defaultBr]);
              setEmpCustomRoleId('');
              setEmpCanEditPrice(true);
              setEmpCanEditCost(false);
              setEmpCanViewCost(true);
              setEmpCanViewSelling(true);
              setEmpCanViewPricePoints(true);
              setEmpCanViewProfit(false);
              setEmpIdNumber('');
              setEmpIdExpiry('');
              setEmpSalary(3500);
              applyDefaultModulesForRole('salesman');
              setIsAddOpen(true);
            }}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl shadow-lg transition"
          >
            <Plus className="w-4 h-4" /> {t('Add Employee')}
          </button>
        </div>
      </div>

      {isReadOnly && (
        <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-500/40 rounded-2xl text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{t('Supervisor Read-Only Mode: Modifying staff accounts or role permissions is disabled.')}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/80 border border-rose-400 rounded-2xl text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/80 border border-emerald-400 rounded-2xl text-xs text-emerald-700 dark:text-emerald-200 flex items-center justify-between">
          <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* 1. EMPLOYEES LIST (Centralized & Branch-Wise Dynamic Directory) */}
      {activeTab === 'employees' && (
        <div className="space-y-4">
          {/* Dynamic Branch / Role / Status Filter & Search Bar */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shadow-sm flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={staffSearch}
                onChange={(e) => setStaffSearch(e.target.value)}
                placeholder={t('Search staff by Name, Employee ID, Username, Phone, or Branch...')}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-pink-500"
              />
            </div>
            <select
              value={staffBranchFilter}
              onChange={(e) => setStaffBranchFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
            >
              <option value="ALL">{t('All Branches')} ({erpStore.branches.filter((b) => !b.isDeleted).length})</option>
              {erpStore.branches
                .filter((br) => !br.isDeleted)
                .map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name} ({br.branchCode}){br.isActive === false ? ' [Deactive]' : ''}
                  </option>
                ))}
            </select>
            <select
              value={staffRoleFilter}
              onChange={(e) => setStaffRoleFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
            >
              <option value="ALL">{t('All Staff Roles')}</option>
              <option value="salesman">{t('Salesman')}</option>
              <option value="supervisor">{t('Supervisor')}</option>
              <option value="driver">{t('Driver')}</option>
              <option value="branch_admin">{t('Branch Admin')}</option>
              <option value="accountant">{t('Accountant')}</option>
              <option value="storekeeper">{t('Storekeeper')}</option>
            </select>
            <select
              value={staffStatusFilter}
              onChange={(e) => setStaffStatusFilter(e.target.value as any)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold"
            >
              <option value="all">{t('All Statuses')} ({baseScopedStaff.length})</option>
              <option value="active">{t('Active')}</option>
              <option value="inactive">{t('Deactivated')}</option>
              <option value="archived">{t('Archived (Soft-Deleted)')}</option>
            </select>
          </div>

          {/* Dedicated Global Admin Profile Card (Super Admin is Global Owner — NOT a Branch Employee) */}
          {globalAdminAccounts.length > 0 && (
            <div
              data-erp-global-admin-section="true"
              className="rounded-2xl border border-[#7D1747]/30 dark:border-[#E9B7C8]/25 bg-gradient-to-br from-[#7D1747]/6 via-white to-amber-50/40 dark:from-[#4A102D]/40 dark:via-slate-800/80 dark:to-slate-900/70 p-4 shadow-sm space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-xs text-[#7D1747] dark:text-[#F8B4CB] uppercase tracking-wider flex items-center gap-2">
                  <Shield className="w-4 h-4" />
                  {t('Global Admin Profile (All Branches Owner)')}
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#7D1747] text-white">
                  <Lock className="w-3 h-3" /> {t('GLOBAL ADMIN · ALL BRANCHES')}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {globalAdminAccounts.map((adminAcc) => (
                  <div
                    key={`global-admin-${adminAcc.id}`}
                    data-erp-global-admin-card="true"
                    className="p-4 rounded-2xl bg-white/90 dark:bg-slate-900/70 border border-[#7D1747]/20 dark:border-slate-700 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#7D1747] to-amber-600 text-white flex items-center justify-center font-black text-sm shrink-0">
                          {adminAcc.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-black text-slate-900 dark:text-white text-sm truncate">
                            {adminAcc.name}
                          </h3>
                          <span className="text-[10px] uppercase font-black text-[#7D1747] dark:text-[#F8B4CB]">
                            {t('GLOBAL ADMIN')} • {t('ALL BRANCHES')}
                          </span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                        {t('Active')}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-mono">
                        {t('ID')}: <span className="ltr-keep">{adminAcc.employeeCode || adminAcc.id}</span> • {t('User')}:{' '}
                        <span className="text-cyan-700 dark:text-cyan-300 ltr-keep">@{adminAcc.username || adminAcc.employeeCode}</span>
                      </div>
                      {adminAcc.phone && (
                        <div>
                          {t('Tel')}: <span className="ltr-keep">{adminAcc.phone}</span>
                        </div>
                      )}
                      {adminAcc.idNumber && (
                        <div>
                          {t('QID / ID')}: <span className="ltr-keep">{adminAcc.idNumber}</span>
                          {adminAcc.idExpiryDate && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800">
                              {t('Exp')}: <span className="ltr-keep">{adminAcc.idExpiryDate}</span>
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 font-mono text-cyan-700 dark:text-cyan-300">
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{t('Password Auth: Encrypted (SHA-256)')}</span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        <Lock className="w-3 h-3" /> {t('Protected Global Owner · No Branch Lock · Cannot Deactivate or Delete')}
                      </span>
                      {isSuper && (
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            setResetPwdNew('');
                            setResetPwdConfirm('');
                            setShowResetNew(false);
                            setResetPwdTarget(adminAcc);
                          }}
                          className="px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-950 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[10px] font-bold flex items-center gap-1"
                        >
                          <KeyRound className="w-3 h-3" /> {t('Change Password')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Dedicated Role Portal Group 1: Supervisor Portal Group (ALL BRANCHES) */}
          <div className="bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/70 dark:from-indigo-950/35 dark:via-slate-900 dark:to-violet-950/25 border border-indigo-200 dark:border-indigo-800/60 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="font-black text-xs text-indigo-950 dark:text-indigo-200 uppercase tracking-wider">
                  {t('Supervisor Portal Group (All Branches)')} (<span className="ltr-keep">{supervisorEmployees.length}</span>)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                  {t('Cash Closing Approval · Warranty Approval · All Branches')}
                </span>
                {canManageUsers && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEmp(null);
                      setEmpCode('');
                      setEmpUsername('');
                      setEmpName('');
                      setEmpEmail('');
                      setEmpPhone('');
                      setEmpPassword('');
                      setShowEmpPassword(false);
                      setEmpBranchId('ALL');
                      applyDefaultModulesForRole('supervisor');
                      setIsAddOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10.5px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> {t('Add Supervisor')}
                  </button>
                )}
              </div>
            </div>

            {supervisorEmployees.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-2 px-3 rounded-xl bg-white/70 dark:bg-slate-900/50 border border-dashed border-indigo-200 dark:border-indigo-800/50">
                {t('No Supervisors in this group yet. Click "+ Add Supervisor" to create a Supervisor Portal account.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {supervisorEmployees.map((emp) => {
                  const isArchived = Boolean(emp.isDeleted);
                  const isActiveEmp = !isArchived && emp.status === 'active';
                  return (
                    <div
                      key={`sup-card-${emp.id}`}
                      className={`p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-indigo-200/80 dark:border-indigo-800/50 space-y-2 ${!isActiveEmp ? 'opacity-70' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white truncate">{emp.name}</div>
                          <div className="text-[10.5px] font-mono text-indigo-600 dark:text-indigo-300 ltr-keep">
                            @{emp.username || emp.employeeCode || emp.id} · {emp.employeeCode || emp.id}
                          </div>
                          {emp.phone && <div className="text-[10px] font-mono text-slate-500 ltr-keep">{emp.phone}</div>}
                        </div>
                        <span className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${isActiveEmp ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-700'}`}>
                          {isArchived ? t('Archived') : isActiveEmp ? t('Active') : t('Inactive')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 truncate max-w-[170px]">
                          {(() => {
                            const scope = resolveUserBranchScope(emp, erpStore.branches);
                            if (scope.mode === 'all') return t('ALL BRANCHES');
                            if (scope.allowedBranchIds.length === 1) {
                              return erpStore.getBranchName(scope.allowedBranchIds[0]);
                            }
                            return `${scope.allowedBranchIds.length} ${t('Branches')}`;
                          })()}
                        </span>
                        {canManageUsers && !isArchived && (
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => handleStartEdit(emp)} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{t('Edit')}</button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setResetPwdNew('');
                                setResetPwdConfirm('');
                                setShowResetNew(false);
                                setResetPwdTarget(emp);
                              }}
                              className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                            >
                              {t('Password')}
                            </button>
                            <div
                              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden"
                              role="group"
                              aria-label={t('Status')}
                            >
                              <button
                                type="button"
                                disabled={isActiveEmp}
                                onClick={() => {
                                  if (!isActiveEmp) handleToggleEmployeeStatus(emp);
                                }}
                                className={`px-2 py-0.5 text-[10px] font-black uppercase transition ${
                                  isActiveEmp
                                    ? 'bg-emerald-600 text-white cursor-default'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60'
                                }`}
                              >
                                {t('Active')}
                              </button>
                              <button
                                type="button"
                                disabled={!isActiveEmp}
                                onClick={() => {
                                  if (isActiveEmp) handleToggleEmployeeStatus(emp);
                                }}
                                className={`px-2 py-0.5 text-[10px] font-black uppercase transition ${
                                  !isActiveEmp
                                    ? 'bg-rose-600 text-white cursor-default'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                                }`}
                              >
                                {t('Inactive')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dedicated Role Portal Group 2: Driver Portal Group (ALL BRANCHES) */}
          <div className="bg-gradient-to-br from-teal-50/90 via-white to-emerald-50/70 dark:from-teal-950/35 dark:via-slate-900 dark:to-emerald-950/25 border border-teal-200 dark:border-teal-800/60 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span className="font-black text-xs text-teal-950 dark:text-teal-200 uppercase tracking-wider">
                  {t('Driver Portal Group (All Branches)')} (<span className="ltr-keep">{driverEmployees.length}</span>)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300">
                  {t('Driver Collection Portal · All Branches')}
                </span>
                {canManageUsers && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEmp(null);
                      setEmpCode('');
                      setEmpUsername('');
                      setEmpName('');
                      setEmpEmail('');
                      setEmpPhone('');
                      setEmpPassword('');
                      setShowEmpPassword(false);
                      setEmpBranchId('ALL');
                      applyDefaultModulesForRole('driver');
                      setIsAddOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[10.5px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> {t('Add Driver')}
                  </button>
                )}
              </div>
            </div>

            {driverEmployees.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-2 px-3 rounded-xl bg-white/70 dark:bg-slate-900/50 border border-dashed border-teal-200 dark:border-teal-800/50">
                {t('No Drivers in this group yet. Click "+ Add Driver" to create a Driver Portal account.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {driverEmployees.map((emp) => {
                  const isArchived = Boolean(emp.isDeleted);
                  const isActiveEmp = !isArchived && emp.status === 'active';
                  return (
                    <div
                      key={`drv-card-${emp.id}`}
                      className={`p-3 rounded-xl bg-white dark:bg-slate-900/80 border border-teal-200/80 dark:border-teal-800/50 space-y-2 ${!isActiveEmp ? 'opacity-70' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 dark:text-white truncate">{emp.name}</div>
                          <div className="text-[10.5px] font-mono text-teal-600 dark:text-teal-300 ltr-keep">
                            @{emp.username || emp.employeeCode || emp.id} · {emp.employeeCode || emp.id}
                          </div>
                          {emp.phone && <div className="text-[10px] font-mono text-slate-500 ltr-keep">{emp.phone}</div>}
                        </div>
                        <span className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${isActiveEmp ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-700'}`}>
                          {isArchived ? t('Archived') : isActiveEmp ? t('Active') : t('Inactive')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300 truncate max-w-[170px]">
                          {(() => {
                            const scope = resolveUserBranchScope(emp, erpStore.branches);
                            if (scope.mode === 'all') return t('ALL BRANCHES');
                            if (scope.allowedBranchIds.length === 1) {
                              return erpStore.getBranchName(scope.allowedBranchIds[0]);
                            }
                            return `${scope.allowedBranchIds.length} ${t('Branches')}`;
                          })()}
                        </span>
                        {canManageUsers && !isArchived && (
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => handleStartEdit(emp)} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{t('Edit')}</button>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setResetPwdNew('');
                                setResetPwdConfirm('');
                                setShowResetNew(false);
                                setResetPwdTarget(emp);
                              }}
                              className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                            >
                              {t('Password')}
                            </button>
                            <div
                              className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden"
                              role="group"
                              aria-label={t('Driver Status')}
                              data-erp-driver-status-toggle={emp.id}
                            >
                              <button
                                type="button"
                                disabled={isActiveEmp}
                                onClick={() => {
                                  if (!isActiveEmp) handleToggleEmployeeStatus(emp);
                                }}
                                className={`px-2 py-0.5 text-[10px] font-black uppercase transition ${
                                  isActiveEmp
                                    ? 'bg-emerald-600 text-white cursor-default'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60'
                                }`}
                              >
                                {t('Active')}
                              </button>
                              <button
                                type="button"
                                disabled={!isActiveEmp}
                                onClick={() => {
                                  if (isActiveEmp) handleToggleEmployeeStatus(emp);
                                }}
                                className={`px-2 py-0.5 text-[10px] font-black uppercase transition ${
                                  !isActiveEmp
                                    ? 'bg-rose-600 text-white cursor-default'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                                }`}
                              >
                                {t('Inactive')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dedicated Role Portal Group 3: Branch Salesmen & Staff Registry */}
          <div className="bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <Shield className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                {t('Branch Salesmen & Staff Registry')} (<span className="ltr-keep">{branchSalesEmployees.length}</span> {t('Staff')})
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('Deactivated & archived staff lose login/session immediately while historical invoice snapshots stay preserved')}
              </span>
            </div>
            <div
              ref={staffTableRef}
              onScroll={staffListRestore.handleContainerScroll}
              onKeyDown={staffListRestore.handleListKeyDown}
              className="overflow-x-auto"
            >
              <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                  <tr>
                    <th className="p-2.5">{t('Employee ID')}</th>
                    <th className="p-2.5">{t('Name')}</th>
                    <th className="p-2.5">{t('Username')}</th>
                    <th className="p-2.5">{t('Branch Name')}</th>
                    <th className="p-2.5">{t('Role')}</th>
                    <th className="p-2.5">{t('Status')}</th>
                    <th className="p-2.5">{t('Date Created')}</th>
                    <th className="p-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
                  {branchSalesEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500">
                        {t('No branch salesmen match your current filters.')}
                      </td>
                    </tr>
                  ) : (
                    branchSalesEmployees.map((emp) => {
                      const br = erpStore.branches.find((b) => b.id === emp.branchId);
                      const isArchived = Boolean(emp.isDeleted);
                      const isActiveEmp = !isArchived && emp.status === 'active';
                      const isSelectedRow = staffListRestore.selectedKey === emp.id;
                      return (
                        <tr
                          key={`auth-row-${emp.id}`}
                          tabIndex={0}
                          data-erp-row-key={emp.id}
                          data-erp-nav-row="true"
                          onClick={() => staffListRestore.captureItemPosition(emp.id)}
                          className={`focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500 ${
                            isSelectedRow
                              ? 'bg-pink-50/70 dark:bg-pink-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-700/20'
                          } ${!isActiveEmp ? 'opacity-70' : ''}`}
                        >
                          <td className="p-2.5 font-mono text-slate-600 dark:text-slate-300 ltr-keep">
                            {emp.employeeCode || emp.id}
                          </td>
                          <td className="p-2.5">
                            <div className="font-bold text-slate-900 dark:text-white">{emp.name}</div>
                            {emp.phone && <div className="text-[10px] text-slate-500 font-mono ltr-keep">{emp.phone}</div>}
                          </td>
                          <td className="p-2.5 font-mono text-cyan-700 dark:text-cyan-300 ltr-keep">
                            {isArchived
                              ? `@${emp.archivedUsername || emp.employeeCode || 'archived'}`
                              : `@${emp.username || emp.employeeCode || emp.id}`}
                          </td>
                          <td className="p-2.5 text-slate-800 dark:text-slate-200 font-semibold">
                            {br?.name || erpStore.getBranchName(emp.branchId)}
                            {br?.branchCode && (
                              <span className="ml-1 text-[10px] font-mono text-slate-500">({br.branchCode})</span>
                            )}
                          </td>
                          <td className="p-2.5 font-bold uppercase text-[10px] text-pink-600 dark:text-pink-400">
                            {emp.customRoleName ? emp.customRoleName : translateRole(emp.role)}
                          </td>
                          <td className="p-2.5">
                            {isArchived ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                <Archive className="w-3 h-3" /> {t('Archived')}
                              </span>
                            ) : emp.approvalStatus === 'pending_approval' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                                {t('Pending Approval')}
                              </span>
                            ) : emp.approvalStatus === 'rejected' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                                  {t('Rejected')}
                                </span>
                                {emp.rejectionReason && (
                                  <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 max-w-[150px] truncate" title={emp.rejectionReason}>
                                    {emp.rejectionReason}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                  isActiveEmp
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                }`}
                              >
                                {isActiveEmp ? t('Active') : t('Inactive')}
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 ltr-keep">
                            {emp.createdAt ? new Date(emp.createdAt).toLocaleDateString() : '—'}
                          </td>
                          <td className="p-2.5">
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {isSuper && !isReadOnly && !isArchived && emp.approvalStatus === 'pending_approval' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveEmployee(emp)}
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                                  >
                                    {t('Approve')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectEmpTarget(emp);
                                      setRejectEmpReason('');
                                    }}
                                    className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold"
                                  >
                                    {t('Reject')}
                                  </button>
                                </>
                              )}
                              {canManageUsers && !isArchived && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit(emp)}
                                    title={t('Edit Employee')}
                                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-white text-[10px] font-bold flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" /> {t('Edit')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setReassignTarget({ emp, newBranchId: emp.branchId })}
                                    title={t('Transfer Branch')}
                                    className="px-2 py-1 rounded-lg bg-cyan-50 dark:bg-cyan-950 hover:bg-cyan-100 text-cyan-700 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-700 text-[10px] font-bold flex items-center gap-1"
                                  >
                                    <GitBranch className="w-3 h-3" /> {t('Transfer')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setErrorMsg(null);
                                      setResetPwdNew('');
                                      setResetPwdConfirm('');
                                      setShowResetNew(false);
                                      setResetPwdTarget(emp);
                                    }}
                                    title={t('Reset Password')}
                                    className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-[10px] font-bold flex items-center gap-1"
                                  >
                                    <KeyRound className="w-3 h-3" /> {t('Password')}
                                  </button>
                                  {emp.approvalStatus !== 'pending_approval' && emp.approvalStatus !== 'rejected' && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleEmployeeStatus(emp)}
                                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${
                                        isActiveEmp
                                          ? 'bg-orange-50 dark:bg-orange-950/60 hover:bg-orange-100 border-orange-300 dark:border-orange-700 text-orange-700 dark:text-orange-300'
                                          : 'bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      <Power className="w-3 h-3" />
                                      {isActiveEmp ? t('Deactivate') : t('Activate')}
                                    </button>
                                  )}
                                  {!isSuperAdmin(emp.role) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setErrorMsg(null);
                                        setDeleteEmpTarget(emp);
                                      }}
                                      className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[10px] font-bold flex items-center gap-1"
                                    >
                                      <Trash2 className="w-3 h-3" /> {t('Delete')}
                                    </button>
                                  )}
                                </>
                              )}
                              {isArchived && (
                                <span className="text-[10px] text-slate-400 italic">
                                  {t('Archived')} {emp.deletedAt ? new Date(emp.deletedAt).toLocaleDateString() : ''}
                                </span>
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
          </div>

          {/* Card Overview Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredEmployees.map((emp) => {
              const delCheck = erpStore.checkEmployeeDeletionDependencies(emp.id);
              const idExpired = emp.idExpiryDate && emp.idExpiryDate < today;
              const isArchived = Boolean(emp.isDeleted);
              return (
                <div key={emp.id} className={`p-5 rounded-3xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:border-pink-400 dark:hover:border-pink-500/50 shadow-sm transition flex flex-col justify-between space-y-4 ${isArchived ? 'opacity-70' : ''}`}>
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-pink-500 to-rose-600 text-white flex items-center justify-center font-black text-sm">
                          {emp.name.charAt(0)}
                        </div>
                        <div>
                          <h3 className="font-bold text-slate-900 dark:text-white text-sm">{emp.name}</h3>
                          <span className="text-[10px] uppercase font-bold text-pink-600 dark:text-pink-400">
                            {emp.customRoleName ? `${emp.customRoleName} (${translateRole(emp.role)})` : translateRole(emp.role)} • {erpStore.getBranchName(emp.branchId)}
                          </span>
                        </div>
                      </div>

                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isArchived ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300' : emp.status === 'active' ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' : 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'}`}>
                        {isArchived ? t('Archived') : t(emp.status)}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <div className="font-mono text-slate-700 dark:text-slate-300">
                        {t('ID')}: <span className="ltr-keep">{emp.employeeCode || emp.id}</span> • {t('User')}: <span className="text-cyan-600 dark:text-cyan-300 ltr-keep">{isArchived ? emp.archivedUsername || 'archived' : emp.username || emp.employeeCode || '—'}</span>
                      </div>
                      {emp.phone && <div>{t('Tel')}: <span className="ltr-keep">{emp.phone}</span></div>}
                      {emp.idNumber && (
                        <div className="flex items-center gap-1.5">
                          <span>{t('QID / ID')}: <span className="ltr-keep">{emp.idNumber}</span></span>
                          {emp.idExpiryDate && (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${idExpired ? 'bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40' : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300'}`}>
                              {t('Exp')}: <span className="ltr-keep">{emp.idExpiryDate}</span>
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 font-mono text-cyan-700 dark:text-cyan-300">
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{t('Password Auth: Encrypted (SHA-256)')}</span>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700/60">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                        {t('Allowed Modules')} ({isSuperAdmin(emp.role) ? t('All Modules') : emp.allowedModules?.length || 0})
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {isSuperAdmin(emp.role) ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                            {t('Full Super Admin Permissions')}
                          </span>
                        ) : (
                          emp.allowedModules?.slice(0, 5).map((m) => (
                            <span key={m} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[9px]">
                              {t(ALL_MODULES.find((am) => am.id === m)?.label || m.replace(/_/g, ' '))}
                            </span>
                          ))
                        )}
                        {!isSuperAdmin(emp.role) && (emp.allowedModules?.length || 0) > 5 && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[9px]">
                            +{(emp.allowedModules?.length || 0) - 5} {t('more')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-2">
                    <span title={delCheck.blockers[0] || t('Clear for archival')} className="text-[10px] text-slate-500 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> {isArchived ? t('Archived') : delCheck.allowed ? t('Clear') : t('Protected')}
                    </span>
                    {!isArchived && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canManageUsers}
                          onClick={() => setReassignTarget({ emp, newBranchId: emp.branchId })}
                          className="px-2.5 py-1.5 bg-cyan-50 dark:bg-cyan-950 hover:bg-cyan-100 dark:hover:bg-cyan-900 disabled:opacity-40 text-cyan-700 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-500/30 rounded-xl text-[11px] font-bold flex items-center gap-1 transition"
                        >
                          <GitBranch className="w-3 h-3" /> {t('Branch')}
                        </button>
                        <button
                          type="button"
                          disabled={!canManageUsers}
                          onClick={() => handleStartEdit(emp)}
                          className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 disabled:opacity-40 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold transition"
                        >
                          {t('Edit Role & Modules')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. ROLES & CUSTOM ROLE MANAGEMENT */}
      {activeTab === 'roles' && (
        <div className="space-y-6">
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-3">
              {t('Default System Roles (Strictly 4 Assignable Roles)')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {CORE_FOUR_ROLES.map((r) => {
                const count = erpStore.employees.filter((e) => !e.isDeleted && e.role === r.id).length;
                return (
                  <div key={r.id} className="p-5 bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-slate-900 dark:text-white text-sm">{t(r.label)}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-cyan-50 dark:bg-slate-900 text-cyan-700 dark:text-cyan-300 text-[10px] font-mono font-bold">
                        <span className="ltr-keep">{count}</span> {t('Users')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t(r.desc)}</p>
                    {r.id === 'supervisor' && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-300 flex items-center gap-1 pt-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> {t('Read-Only monitoring + cash/warranty receipt checks.')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-600" />
                  {t('Custom Role Management')} {isSuper ? t('(Super Admin Control)') : t('(Super Admin Only)')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('Create custom roles with granular module View/Add/Edit/Delete/Approve/Print & Cost/Selling/Profit visibility rules. Never grants full admin automatically.')}
                </p>
              </div>
              {isSuper && (
                <button
                  type="button"
                  onClick={openNewCustomRoleModal}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow"
                >
                  <Plus className="w-4 h-4" /> {t('Create Custom Role')}
                </button>
              )}
            </div>

            {erpStore.customRoles.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
                {t('No custom roles created yet. Click "Create Custom Role" to configure a tailored staff permission profile.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {erpStore.customRoles.map((cr) => {
                  const enabledCount = Object.values(cr.modules || {}).filter((m) => m?.view).length;
                  const assignedCount = erpStore.employees.filter((e) => !e.isDeleted && e.customRoleId === cr.id).length;
                  return (
                    <div key={cr.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-sm text-slate-900 dark:text-white">{cr.name}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${cr.isActive ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-200 text-slate-600'}`}>
                              {cr.isActive ? t('Active') : t('Inactive')}
                            </span>
                          </div>
                          {cr.description && <p className="text-[11px] text-slate-500 mt-0.5">{cr.description}</p>}
                        </div>
                        <span className="text-[10px] font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded">
                          <span className="ltr-keep">{assignedCount}</span> {t('Staff')}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                          <span className="ltr-keep">{enabledCount}</span> {t('Modules')}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${cr.canViewCost ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'}`}>
                          {t('Cost')}: {cr.canViewCost ? t('Allowed') : t('Hidden')}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${cr.canViewSellingPrice ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'}`}>
                          {t('Sell')}: {cr.canViewSellingPrice ? t('Allowed') : t('Hidden')}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${cr.canViewPricePoints !== false ? 'bg-cyan-50 border-cyan-200 text-cyan-700' : 'bg-slate-100 border-slate-200 text-slate-500'}`}>
                          {t('Price Pts')}: {cr.canViewPricePoints !== false ? t('Allowed') : t('Hidden')}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${cr.canViewProfit ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-100 border-slate-200 text-slate-500'}`}>
                          {t('Profit')}: {cr.canViewProfit ? t('Allowed') : t('Hidden')}
                        </span>
                      </div>

                      {isSuper && (
                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => openEditCustomRoleModal(cr)}
                            className="px-3 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100"
                          >
                            {t('Edit Matrix')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomRole(cr)}
                            className="px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 text-xs font-bold hover:bg-rose-100"
                          >
                            {t('Delete')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. AUDIT LOG TAB */}
      {activeTab === 'audit_log' && (
        <div className="space-y-4">
          {/* Immutable Branch & Staff Governance Audit Ledger (erp_audit_logs) */}
          <div className="bg-white dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto shadow-sm">
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white text-xs flex justify-between">
              <span>{t('Branch & Staff Governance Audit Log (Append-Only)')}</span>
              <span className="text-slate-500 dark:text-slate-400">
                <span className="ltr-keep">{erpStore.erpAuditLogs.length}</span> {t('Governance Events')}
              </span>
            </div>
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-slate-50 dark:bg-slate-800/80 uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="p-3">{t('Timestamp')}</th>
                  <th className="p-3">{t('Action Type')}</th>
                  <th className="p-3">{t('Target')}</th>
                  <th className="p-3">{t('Performed By')}</th>
                  <th className="p-3">{t('IP / Context')}</th>
                  <th className="p-3">{t('Reason / Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
                {erpStore.erpAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-slate-500">
                      {t('No branch or staff governance events logged yet.')}
                    </td>
                  </tr>
                ) : (
                  erpStore.erpAuditLogs.slice(0, 80).map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                      <td className="p-3 font-mono text-slate-500 dark:text-slate-400 ltr-keep">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="p-3 font-bold text-rose-600 dark:text-rose-300 font-mono ltr-keep">
                        {log.actionType}
                      </td>
                      <td className="p-3 text-slate-900 dark:text-white font-semibold">
                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 mr-1.5">
                          {log.targetType}
                        </span>
                        {log.targetName || log.targetId}
                      </td>
                      <td className="p-3 text-emerald-600 dark:text-emerald-400 font-semibold">{log.performedBy}</td>
                      <td className="p-3 font-mono text-[11px] text-slate-500 ltr-keep">{log.ipAddress || 'client-session'}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        <div>{log.reason || '—'}</div>
                        {log.beforeAfterSummary && (
                          <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                            {log.beforeAfterSummary}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-white dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-x-auto shadow-sm">
            <div className="p-4 border-b border-slate-200 dark:border-slate-700 font-bold text-slate-900 dark:text-white text-xs flex justify-between">
              <span>{t('Tamper-Evident Security Audit Trail')}</span>
              <span className="text-slate-500 dark:text-slate-400"><span className="ltr-keep">{erpStore.auditLogs.length}</span> {t('Events Logged')}</span>
            </div>
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-slate-50 dark:bg-slate-800/80 uppercase font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="p-3">{t('Timestamp')}</th>
                  <th className="p-3">{t('Action')}</th>
                  <th className="p-3">{t('Module')}</th>
                  <th className="p-3">{t('Details')}</th>
                  <th className="p-3">{t('Operator')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
                {erpStore.auditLogs.slice(0, 80).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition">
                    <td className="p-3 font-mono text-slate-500 dark:text-slate-400 ltr-keep">{new Date(log.timestamp).toLocaleString()}</td>
                    <td className="p-3 font-bold text-cyan-600 dark:text-cyan-300 font-mono ltr-keep">{log.action}</td>
                    <td className="p-3 uppercase text-slate-500 dark:text-slate-400 font-semibold">{log.module}</td>
                    <td className="p-3 text-slate-900 dark:text-white font-medium">{log.details}</td>
                    <td className="p-3 text-emerald-600 dark:text-emerald-400 font-semibold">{log.performedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Employee Modal */}
      {isAddOpen && createPortal(
        <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-4">
          <form onSubmit={handleSaveEmployee} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">{editingEmp ? t('Edit Staff Profile & Permissions') : t('Add New Staff Member')}</h3>
              <button type="button" onClick={requestCloseEmpModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Full Name')} *</label>
                <input type="text" value={empName} onChange={(e) => setEmpName(e.target.value)} placeholder="e.g. Tariq Al-Mansoor" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" required />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Login Username / Staff ID')} *</label>
                <input type="text" value={empUsername} onChange={(e) => setEmpUsername(e.target.value)} placeholder="e.g. ahmed" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Enterprise Role (4 Core Roles)')}</label>
                <select value={empRole} onChange={(e) => applyDefaultModulesForRole(e.target.value as UserRole)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  {CORE_FOUR_ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{t(r.label)}</option>
                  ))}
                  {!DEFAULT_ASSIGNABLE_ROLES.includes(empRole) && (
                    <option value={empRole} disabled>
                      {t('Legacy')}: {translateRole(empRole)}
                    </option>
                  )}
                </select>
              </div>

              {editingEmp ? (
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Primary Branch')}</label>
                  <select value={empBranchId} onChange={(e) => setEmpBranchId(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                    {erpStore.branches
                      .filter((b) => !b.isDeleted)
                      .map((b) => (
                        <option key={b.id} value={b.id}>{b.name} ({b.branchCode})</option>
                      ))}
                  </select>
                </div>
              ) : (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-3 py-2 text-[11px] text-indigo-800 dark:text-indigo-200 flex items-center">
                  {t('Assign Branch from Branch Management after creating staff.')}
                </div>
              )}

              <div>
                <label className="text-cyan-700 dark:text-cyan-400 block mb-1 font-bold">
                  {editingEmp ? t('New Password (Leave blank to keep)') : t('Login Password *')}
                </label>
                <div className="relative">
                  <input
                    type={showEmpPassword ? 'text' : 'password'}
                    value={empPassword}
                    onChange={(e) => setEmpPassword(e.target.value)}
                    placeholder={editingEmp ? '••••••' : t('Min 6 chars')}
                    className={`w-full bg-slate-50 dark:bg-slate-950 border border-cyan-400 dark:border-cyan-500/60 rounded-xl py-2 ${isRtl ? 'pr-3 pl-9' : 'pl-3 pr-9'} text-base md:text-xs text-slate-900 dark:text-white font-mono`}
                    required={!editingEmp}
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmpPassword((s) => !s)}
                    aria-label={showEmpPassword ? t('Hide password') : t('Show password')}
                    className={`absolute ${isRtl ? 'left-2.5' : 'right-2.5'} top-2 text-slate-400 hover:text-slate-700 dark:hover:text-white`}
                  >
                    {showEmpPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold flex items-center gap-1">
                  <Languages className="w-3.5 h-3.5 text-cyan-600" /> {t('Preferred Language')}
                </label>
                <select
                  value={empPreferredLang}
                  onChange={(e) => setEmpPreferredLang(e.target.value as Language)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                >
                  {UI_LANGUAGES_ORDERED.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.nativeLabel} ({l.label})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Phone')}</label>
                <PhoneNumberInput
                  value={empPhone}
                  onChange={setEmpPhone}
                  defaultCountryCode={erpStore.settings.defaultWhatsappCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                  placeholder="9800961009"
                  ariaLabel={t('Phone')}
                />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Monthly Salary (QAR)')}</label>
                <input type="number" step="100" value={empSalary} onChange={(e) => setEmpSalary(parseFloat(e.target.value) || 0)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Status')}</label>
                <select value={empStatus} onChange={(e) => setEmpStatus(e.target.value as any)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  <option value="active">{t('Active')}</option>
                  <option value="inactive">{t('Inactive')}</option>
                </select>
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('QID / ID Number')}</label>
                <input type="text" value={empIdNumber} onChange={(e) => setEmpIdNumber(e.target.value)} placeholder="29400000000" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" />
              </div>

              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('ID Expiry Date')}</label>
                <input type="date" value={empIdExpiry} onChange={(e) => setEmpIdExpiry(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
              </div>

              {isSuper && (
                <div>
                  <label className="text-indigo-700 dark:text-indigo-300 block mb-1 font-semibold">{t('Custom Role Override (Optional)')}</label>
                  <select
                    value={empCustomRoleId}
                    onChange={(e) => setEmpCustomRoleId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                  >
                    <option value="">-- {t('Use Standard Role Permissions')} --</option>
                    {erpStore.customRoles
                      .filter((r) => r.isActive || r.id === empCustomRoleId)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} {!r.isActive ? `(${t('Inactive')})` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="sm:col-span-3 grid grid-cols-2 sm:grid-cols-6 gap-1.5 pt-2">
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanEditPrice} onChange={(e) => setEmpCanEditPrice(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('Edit Selling Price')}</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanEditCost} onChange={(e) => setEmpCanEditCost(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('Edit Cost Price')}</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanViewCost} onChange={(e) => setEmpCanViewCost(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('View Cost Price')}</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanViewSelling} onChange={(e) => setEmpCanViewSelling(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('View Selling Price')}</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanViewPricePoints} onChange={(e) => setEmpCanViewPricePoints(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('View Price Points')}</span>
                </label>
                <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={empCanViewProfit} onChange={(e) => setEmpCanViewProfit(e.target.checked)} className="rounded accent-cyan-500" />
                  <span>{t('View Profit / Loss')}</span>
                </label>
              </div>
            </div>

            {/* Granular Stock Checking Action Permissions (Section 12) */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
              <label className="text-indigo-700 dark:text-indigo-300 font-black uppercase text-[11px] block">
                {t('Stock Checking & Approval Permissions (8 Actions)')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-2 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/60 text-[11px]">
                {(
                  [
                    ['save', 'Save'],
                    ['saveDraft', 'Save Draft'],
                    ['submitForApproval', 'Submit Approval'],
                    ['approve', 'Approve / Accept'],
                    ['reject', 'Reject'],
                    ['cancel', 'Cancel'],
                    ['edit', 'Edit Counts'],
                    ['viewHistory', 'View History'],
                  ] as [keyof StockCheckActionPermissions, string][]
                ).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-1.5 cursor-pointer text-slate-800 dark:text-slate-200 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(stockCheckPerms[k])}
                      onChange={(e) => setStockCheckPerms((p) => ({ ...p, [k]: e.target.checked }))}
                      className="rounded accent-indigo-600"
                    />
                    <span>{t(lbl)}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* PART 2: 3-Mode Admin Branch Permission Management (Single / Multiple / All) for Supervisor & Driver */}
            {(empRole === 'supervisor' || empRole === 'driver') && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-blue-700 dark:text-blue-400 font-black uppercase text-[11px] flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5" />{' '}
                    {empRole === 'supervisor'
                      ? t('Supervisor Branch Permission Mode (Portal + Firebase Sync)')
                      : t('Driver Branch Permission Mode (Portal + Firebase Sync)')}
                  </label>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {empBranchAccessMode === 'all'
                      ? t('All active branches authorized')
                      : empBranchAccessMode === 'multiple'
                      ? `${empAuthBranches.length} ${t('selected branches')}`
                      : t('Strict Single Branch Lock')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['single', '1. Single Branch', 'Only one primary branch'],
                      ['multiple', '2. Multiple Selected Branches', 'Choose specific branches'],
                      ['all', '3. All Branches', 'Combined + Individual access'],
                    ] as [BranchAccessMode, string, string][]
                  ).map(([modeVal, title, desc]) => {
                    const active = empBranchAccessMode === modeVal;
                    return (
                      <button
                        key={modeVal}
                        type="button"
                        onClick={() => {
                          setEmpBranchAccessMode(modeVal);
                          const allIds = erpStore.branches.filter((b) => !b.isDeleted).map((b) => b.id);
                          if (modeVal === 'all') {
                            setEmpAuthBranches(allIds);
                            if (empRole === 'supervisor') setSupPerms((p) => ({ ...p, viewAllBranches: true }));
                            if (empRole === 'driver') setDriverPerms((p) => ({ ...p, viewAllAssignedBranches: true }));
                          } else if (modeVal === 'single') {
                            const primary =
                              empBranchId && empBranchId !== 'ALL' ? empBranchId : erpStore.getDefaultBranchId();
                            setEmpBranchId(primary);
                            setEmpAuthBranches([primary]);
                            if (empRole === 'supervisor') setSupPerms((p) => ({ ...p, viewAllBranches: false }));
                            if (empRole === 'driver') setDriverPerms((p) => ({ ...p, viewAllAssignedBranches: false }));
                          } else {
                            const primary =
                              empBranchId && empBranchId !== 'ALL' ? empBranchId : erpStore.getDefaultBranchId();
                            setEmpBranchId(primary);
                            setEmpAuthBranches((prev) =>
                              prev.filter((x) => x !== 'ALL').length > 0 ? prev.filter((x) => x !== 'ALL') : [primary]
                            );
                            if (empRole === 'supervisor') setSupPerms((p) => ({ ...p, viewAllBranches: false }));
                            if (empRole === 'driver') setDriverPerms((p) => ({ ...p, viewAllAssignedBranches: false }));
                          }
                        }}
                        className={`text-left p-2.5 rounded-xl border transition ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-blue-400'
                        }`}
                      >
                        <div className="font-extrabold text-[11px]">{t(title)}</div>
                        <div className={`text-[10px] mt-0.5 ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                          {t(desc)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {empBranchAccessMode === 'single' && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                      {t('Select Single Authorized Branch')}
                    </label>
                    <select
                      value={empBranchId === 'ALL' ? erpStore.getDefaultBranchId() : empBranchId}
                      onChange={(e) => {
                        setEmpBranchId(e.target.value);
                        setEmpAuthBranches([e.target.value]);
                      }}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs"
                    >
                      {erpStore.branches
                        .filter((b) => !b.isDeleted)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.branchCode})
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {empBranchAccessMode === 'multiple' && (
                  <div className="p-2.5 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/60 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-blue-900 dark:text-blue-200">
                        {t('Select Authorized Branches (Multiple)')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setEmpAuthBranches(erpStore.branches.filter((b) => !b.isDeleted).map((b) => b.id))
                        }
                        className="text-[10.5px] font-bold text-blue-600 hover:underline"
                      >
                        {t('Select All')}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {erpStore.branches
                        .filter((b) => !b.isDeleted)
                        .map((b) => {
                          const checked = empAuthBranches.includes(b.id);
                          return (
                            <label
                              key={b.id}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer text-[11px] ${
                                checked
                                  ? 'bg-blue-600/10 border-blue-500 text-blue-900 dark:text-blue-200 font-bold'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setEmpAuthBranches((prev) =>
                                    prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id]
                                  )
                                }
                                className="accent-blue-600"
                              />
                              <span>
                                {b.name} ({b.branchCode})
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editingEmp && empRole !== 'supervisor' && empRole !== 'driver' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <label className="text-slate-700 dark:text-slate-300 font-bold block">{t('Authorized Login Branches')}</label>
                <div className="flex flex-wrap gap-2">
                  {erpStore.branches
                    .filter((b) => !b.isDeleted)
                    .map((b) => {
                    const checked = empAuthBranches.includes(b.id) || empBranchId === b.id;
                    return (
                      <label key={b.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={empBranchId === b.id}
                          onChange={() =>
                            setEmpAuthBranches((prev) =>
                              prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id]
                            )
                          }
                          className="accent-cyan-500"
                        />
                        <span className="text-slate-800 dark:text-slate-200">{b.name} ({b.branchCode})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Expanded Supervisor & Store Portal Granular Permissions */}
            {empRole === 'supervisor' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <label className="text-emerald-700 dark:text-emerald-400 font-black uppercase text-[11px] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" /> {t('Supervisor & Store Portal Permissions')}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSupPerms({
                        viewAllBranches: empBranchAccessMode === 'all',
                        viewBranchCollections: true,
                        receiveDriverCash: true,
                        verifyCashCollections: true,
                        approveCashSubmissions: true,
                        approveDailyClosing: true,
                        manageStoreAccounts: true,
                        recordStorePayments: true,
                        recordStorePurchases: true,
                        manageSettlements: true,
                        viewBranchStock: true,
                        editBranchStock: true,
                        printVouchers: true,
                        receiveWarrantyItems: true,
                        manageWarrantyTransfers: true,
                        viewCollectionHistory: true,
                      })
                    }
                    className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                  >
                    {t('Enable All')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 text-[11px]">
                  {(
                    [
                      ['viewBranchCollections', '1. View Branch Cash Collections'],
                      ['receiveDriverCash', '2. Receive Physical Driver Cash'],
                      ['verifyCashCollections', '3. Verify Cash Collections'],
                      ['approveCashSubmissions', '4. Approve / Dispute Cash Handovers'],
                      ['approveDailyClosing', '5. Approve Daily Cash Closings'],
                      ['manageStoreAccounts', '6. Manage Store Accounts'],
                      ['recordStorePayments', '7. Record Store Payments'],
                      ['recordStorePurchases', '8. Record Store Purchase Bills'],
                      ['manageSettlements', '9. Weekly & Monthly Settlements'],
                      ['viewBranchStock', '10. View Branch Stock Checking'],
                      ['editBranchStock', '11. Edit / Adjust Branch Stock'],
                      ['printVouchers', '12. Print Official Cash Vouchers'],
                      ['receiveWarrantyItems', '13. Receive & Verify Warranty Items'],
                      ['manageWarrantyTransfers', '14. Manage Warranty Transfers'],
                      ['viewCollectionHistory', '15. View Full Transaction History'],
                    ] as [keyof SupervisorPermissions, string][]
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 p-1.5 rounded-lg cursor-pointer hover:bg-white dark:hover:bg-slate-900">
                      <input
                        type="checkbox"
                        checked={Boolean(supPerms[key])}
                        onChange={(e) =>
                          setSupPerms((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="rounded accent-emerald-600"
                      />
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{t(label)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Driver Portal Granular Permissions */}
            {empRole === 'driver' && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <label className="text-pink-700 dark:text-pink-400 font-black uppercase text-[11px] flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" /> {t('Driver Cash Collection Portal Permissions')}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDriverPerms({
                        collectCash: true,
                        submitHandover: true,
                        viewAllAssignedBranches: empBranchAccessMode === 'all',
                        viewReports: true,
                        printReceipts: true,
                      })
                    }
                    className="text-[11px] text-pink-600 dark:text-pink-400 font-bold hover:underline"
                  >
                    {t('Enable All')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2.5 rounded-xl bg-pink-50/50 dark:bg-pink-950/20 border border-pink-200 dark:border-pink-800/60 text-[11px]">
                  {(
                    [
                      ['collectCash', '1. Collect Branch Cash (Full / Partial)'],
                      ['submitHandover', '2. Submit Cash Handover to Supervisor'],
                      ['viewReports', '3. View Driver Collection Reports'],
                      ['printReceipts', '4. Print Collection Receipts & Vouchers'],
                    ] as [keyof DriverPermissions, string][]
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 p-1.5 rounded-lg cursor-pointer hover:bg-white dark:hover:bg-slate-900">
                      <input
                        type="checkbox"
                        checked={Boolean(driverPerms[key])}
                        onChange={(e) =>
                          setDriverPerms((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="rounded accent-pink-600"
                      />
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{t(label)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Granular Shop Money Access Permissions */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <label className="text-teal-700 dark:text-teal-400 font-black uppercase text-[11px] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" /> {t('Shop Money Access Granular Permissions')}
                </label>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t('Full branch access enabled by default; Edit (F2) verifies employee password')}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 p-2.5 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/60 text-[11px]">
                {(
                  [
                    ['view', 'View Branch Records'],
                    ['create', 'Create Entry (F5)'],
                    ['edit', 'Edit Entry (F2)'],
                    ['adjust', 'Mark as Adjusted'],
                    ['print', 'Print Receipt'],
                  ] as [keyof ShopMoneyAccessActionPermissions, string][]
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 p-1.5 rounded-lg cursor-pointer hover:bg-white dark:hover:bg-slate-900">
                    <input
                      type="checkbox"
                      checked={Boolean(shopMoneyPerms[key])}
                      onChange={(e) =>
                        setShopMoneyPerms((prev) => ({
                          ...prev,
                          [key]: e.target.checked,
                          ...(e.target.checked && key !== 'view' ? { view: true } : {}),
                        }))
                      }
                      className="rounded accent-teal-600"
                    />
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{t(label)}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Module Permissions */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('Module Access Permissions')}</label>
                <button type="button" onClick={() => setAllowedModules(ALL_MODULES.map((m) => m.id))} className="text-[11px] text-cyan-600 dark:text-cyan-400 hover:underline font-bold">
                  {t('Select All')}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]">
                {ALL_MODULES.map((mod) => {
                  const isChecked = allowedModules.includes(mod.id);
                  return (
                    <label key={mod.id} className={`flex items-center gap-2 p-1.5 rounded-lg cursor-pointer transition ${isChecked ? 'bg-pink-50 dark:bg-slate-800 text-pink-900 dark:text-white font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                      <input type="checkbox" checked={isChecked} onChange={() => handleToggleModule(mod.id)} className="rounded accent-pink-500" />
                      <span className="truncate">{t(mod.label)}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={requestCloseEmpModal}
                className="px-4 py-2.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition"
              >
                {t('Cancel')}
              </button>
              <button type="submit" className="flex-1 py-2.5 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold text-xs rounded-xl shadow-lg transition">
                {t('Save Employee Profile & Update Permissions')}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Non-Destructive Branch Reassignment Modal */}
      {reassignTarget && createPortal(
        <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <form onSubmit={handleReassignConfirm} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-cyan-600 dark:text-cyan-400 font-bold text-sm">
                <GitBranch className="w-4 h-4" />
                {t('Reassign Branch')} — {reassignTarget.emp.name}
              </div>
              <button type="button" onClick={requestCloseReassignModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('Branch accounts and Staff Personal Accounts are strictly separated. Changing branch automatically moves this staff member\'s monthly salary to the new branch\'s Expenses & Profit/Loss, while historical branch sales, paid salaries, and advances remain completely preserved.')}
            </p>
            <div>
              <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('New Primary Branch')}</label>
              <select
                value={reassignTarget.newBranchId}
                onChange={(e) => setReassignTarget({ ...reassignTarget, newBranchId: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
              >
                {(reassignTarget.emp.role === 'supervisor' || reassignTarget.emp.role === 'driver') && (
                  <option value="ALL">{t('ALL BRANCH')} ({t('All Active Branches')})</option>
                )}
                {erpStore.branches
                  .filter((b) => !b.isDeleted)
                  .map((b) => (
                    <option key={b.id} value={b.id}>{b.name} ({b.branchCode})</option>
                  ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={requestCloseReassignModal} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold shadow">
                {t('Confirm Branch Reassignment')}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* Custom Role Builder Modal (Super Admin Only) */}
      {customRoleModalOpen && isSuper && createPortal(
        <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
          <form onSubmit={handleSaveCustomRoleForm} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-xs">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-base text-slate-900 dark:text-white">
                <Shield className="w-5 h-5 text-indigo-600" />
                {editingCustomRole ? `${t('Edit Custom Role')}: ${editingCustomRole.name}` : t('Create Custom Role')}
              </div>
              <button type="button" onClick={requestCloseCustomRoleModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">{t('Role Name')} *</label>
                  <input
                    type="text"
                    required
                    value={cRoleName}
                    onChange={(e) => setCRoleName(e.target.value)}
                    placeholder="e.g. Senior Counter Staff"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-bold">{t('Description')}</label>
                  <input
                    type="text"
                    value={cRoleDesc}
                    onChange={(e) => setCRoleDesc(e.target.value)}
                    placeholder={t('Optional notes...')}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input type="checkbox" checked={cRoleActive} onChange={(e) => setCRoleActive(e.target.checked)} className="rounded accent-indigo-600" />
                    <span>{t('Role Is Active')}</span>
                  </label>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex flex-wrap gap-4">
                <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={cRoleViewCost} onChange={(e) => setCRoleViewCost(e.target.checked)} className="rounded accent-indigo-600" />
                  <span>{t('Can View Purchase Cost')}</span>
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={cRoleViewSelling} onChange={(e) => setCRoleViewSelling(e.target.checked)} className="rounded accent-indigo-600" />
                  <span>{t('Can View Selling Price')}</span>
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={cRoleViewPricePoints} onChange={(e) => setCRoleViewPricePoints(e.target.checked)} className="rounded accent-indigo-600" />
                  <span>{t('Can View Price Points (Cipher)')}</span>
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={cRoleViewProfit} onChange={(e) => setCRoleViewProfit(e.target.checked)} className="rounded accent-indigo-600" />
                  <span>{t('Can View Profit & Loss')}</span>
                </label>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase">
                    <tr>
                      <th className="px-3 py-2">{t('Module')}</th>
                      <th className="px-2 py-2 text-center">{t('View')}</th>
                      <th className="px-2 py-2 text-center">{t('Add')}</th>
                      <th className="px-2 py-2 text-center">{t('Edit')}</th>
                      <th className="px-2 py-2 text-center">{t('Delete')}</th>
                      <th className="px-2 py-2 text-center">{t('Approve')}</th>
                      <th className="px-2 py-2 text-center">{t('Print')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {ALL_MODULES.map((mod) => {
                      const p = cRoleModules[mod.id] || EMPTY_CUSTOM_PERM;
                      return (
                        <tr key={mod.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{t(mod.label)}</td>
                          {(['view', 'add', 'edit', 'delete', 'approve', 'print'] as (keyof CustomRoleModulePermission)[]).map((act) => (
                            <td key={act} className="px-2 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(p[act])}
                                onChange={() => toggleCustomModuleAction(mod.id, act)}
                                className="rounded accent-indigo-600 cursor-pointer"
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50 dark:bg-slate-800/50">
              <button type="button" onClick={requestCloseCustomRoleModal} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                {t('Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black shadow">
                {t('Save Custom Role')}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* RESET STAFF PASSWORD MODAL (Session-Safe via Secondary Firebase App) */}
      {resetPwdTarget && createPortal(
        <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-4">
          <form
            onSubmit={handleConfirmResetPassword}
            className="bg-white dark:bg-slate-900 border border-amber-400 dark:border-amber-700 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                {t('Reset Staff Password')} — {resetPwdTarget.name}
              </h3>
              <button type="button" onClick={requestCloseResetPwdModal} className="text-slate-400 hover:text-slate-900 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('Updates encrypted login credentials and immediately invalidates active staff sessions without affecting your Admin login.')}
            </p>
            <div className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('New Password *')}</label>
                <div className="relative">
                  <input
                    type={showResetNew ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={resetPwdNew}
                    onChange={(e) => setResetPwdNew(e.target.value)}
                    placeholder={t('Enter new password (min 4 chars)')}
                    className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 pl-3 pr-10 py-2 text-slate-900 dark:text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetNew((s) => !s)}
                    className="absolute right-3 top-2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    {showResetNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Confirm New Password *')}</label>
                <input
                  type={showResetNew ? 'text' : 'password'}
                  required
                  minLength={4}
                  value={resetPwdConfirm}
                  onChange={(e) => setResetPwdConfirm(e.target.value)}
                  placeholder={t('Confirm new password')}
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={resetPwdBusy}
                onClick={requestCloseResetPwdModal}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={resetPwdBusy}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-black shadow"
              >
                {resetPwdBusy ? t('Updating...') : t('Update Password')}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* ADMIN PASSWORD CONFIRMATION MODAL FOR SAFE STAFF SOFT-DELETE */}
      {deleteEmpTarget && (
        <AdminPasswordConfirmModal
          isOpen={Boolean(deleteEmpTarget)}
          title={t('Archive / Delete Employee (Safe Soft-Delete)')}
          subtitle={t('Requires Admin password confirmation. Historical invoices, attendance, and print snapshots remain intact.')}
          targetLabel={`${deleteEmpTarget.employeeCode || deleteEmpTarget.id} — ${deleteEmpTarget.name} (@${deleteEmpTarget.username || deleteEmpTarget.employeeCode})`}
          confirmButtonLabel={t('Verify Password & Archive Staff')}
          currentUser={currentUser}
          dependencyCheck={erpStore.checkEmployeeDeletionDependencies(deleteEmpTarget.id)}
          onClose={() => setDeleteEmpTarget(null)}
          onConfirmed={async ({ reason, ipAddress }) => {
            const archived = await erpStore.softDeleteEmployee(
              deleteEmpTarget.id,
              currentUser.name,
              currentUser.role,
              reason,
              ipAddress
            );
            setSuccessMsg(
              `Employee "${archived.name}" safely archived (soft-deleted). Active sessions invalidated and login username released while historical snapshots remain preserved.`
            );
            setDeleteEmpTarget(null);
          }}
        />
      )}
      {/* ADMIN REJECT PENDING EMPLOYEE / SUPERVISOR / DRIVER ACCOUNT MODAL */}
      {rejectEmpTarget && createPortal(
        <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 sm:p-4">
          <form
            onSubmit={handleRejectEmployeeSubmit}
            className="bg-white dark:bg-slate-900 border border-rose-400 dark:border-rose-700 rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-black text-rose-700 dark:text-rose-300">
                {t('Reject Staff Account Request')} — {rejectEmpTarget.name}
              </h3>
              <button
                type="button"
                onClick={requestCloseRejectModal}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('This account will remain inactive and blocked from signing in. Provide a clear rejection reason for audit & real-time notification.')}
            </p>
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Rejection Reason *')}</label>
              <textarea
                rows={3}
                required
                autoFocus
                value={rejectEmpReason}
                onChange={(e) => setRejectEmpReason(e.target.value)}
                placeholder={t('e.g. Role assignment not authorized for this branch...')}
                className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={requestCloseRejectModal}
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
        </div>,
        document.body
      )}
    </div>
  );
};
