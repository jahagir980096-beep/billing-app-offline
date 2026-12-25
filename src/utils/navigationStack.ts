import type { ModuleId, SettingsSectionId } from '../types/erp';

export interface NavStackEntry {
  module: ModuleId;
  subView?: string;
  settingsSection?: SettingsSectionId;
  /** Active branch filter when this screen was visited */
  branchId?: string | null;
  /** Opened full-working-mode branch (null = Admin View-Only Overview) */
  openedBranchId?: string | null;
  timestamp: number;
}

const MAX_NAV_STACK = 60;

/**
 * Logical parent module fallback when no previous navigation history entry exists
 * (e.g. deep-linked entry or single-item stack on a non-dashboard screen).
 */
const PARENT_MODULE_FALLBACK: Partial<Record<ModuleId, ModuleId>> = {
  // Sales sub-screens -> Sales Billing / Dashboard
  invoice: 'sales_billing',
  mobile_sales: 'sales_billing',
  watch_sales: 'sales_billing',
  mobile_accessories: 'dashboard',
  watch_module: 'dashboard',
  sales_returns: 'sales_billing',
  sales_return: 'sales_billing',
  // Purchase sub-screens
  mobile_purchase: 'purchase_management',
  watch_purchase: 'purchase_management',
  purchase_returns: 'purchase_management',
  // Inventory sub-screens -> Inventory
  mobile_phones: 'inventory',
  watches: 'inventory',
  barcode_mgmt: 'inventory',
  stock_adjustments: 'inventory',
  stock_checking: 'inventory',
  stock_history: 'inventory',
  // Repair & Service sub-screens
  repair_service: 'mobile_service',
  service_management: 'mobile_service',
  warranty_management: 'mobile_service',
  no_stock_service: 'mobile_repairing',
  // Customer / Supplier / Accounting sub-screens
  customer_dues: 'customers',
  party_statement: 'customers',
  supplier_payments: 'suppliers',
  // Staff / HR / Admin sub-screens
  salary_advance: 'employees',
  role_management: 'employees',
  // Reports sub-screens -> Reports
  sales_reports: 'reports',
  profit_reports: 'reports',
  item_profiles: 'reports',
  // Backup -> Settings
  backup_restore: 'settings',
};

export function getParentModuleFor(
  moduleId: ModuleId,
  canAccess?: (mod: ModuleId) => boolean
): ModuleId {
  if (moduleId === 'dashboard') return 'dashboard';
  const candidate = PARENT_MODULE_FALLBACK[moduleId] || 'dashboard';
  if (candidate !== moduleId && (!canAccess || canAccess(candidate))) {
    return candidate;
  }
  return 'dashboard';
}

export function createRootNavEntry(branchContext?: {
  branchId?: string | null;
  openedBranchId?: string | null;
}): NavStackEntry {
  return {
    module: 'dashboard',
    ...(branchContext?.branchId !== undefined ? { branchId: branchContext.branchId } : {}),
    ...(branchContext?.openedBranchId !== undefined ? { openedBranchId: branchContext.openedBranchId } : {}),
    timestamp: Date.now(),
  };
}

export function isSameNavEntry(a?: NavStackEntry | null, b?: NavStackEntry | null): boolean {
  if (!a || !b) return false;
  return (
    a.module === b.module &&
    (a.subView || '') === (b.subView || '') &&
    (a.settingsSection || '') === (b.settingsSection || '') &&
    (a.openedBranchId || '') === (b.openedBranchId || '') &&
    (a.branchId || '') === (b.branchId || '')
  );
}

/**
 * Returns true if there is a previous screen to navigate back to.
 * Back button should ONLY be visible when this returns true.
 */
export function canGoBackInStack(
  stack: NavStackEntry[],
  activeModule: ModuleId,
  openedBranchId?: string | null
): boolean {
  return stack.length > 1 || activeModule !== 'dashboard' || Boolean(openedBranchId);
}

/**
 * Pushes a new navigation step onto the history stack without duplicating
 * consecutive identical entries. Always keeps Dashboard at the root.
 */
export function pushNavStep(
  stack: NavStackEntry[],
  next: Omit<NavStackEntry, 'timestamp'>
): NavStackEntry[] {
  const base = stack.length > 0 ? stack : [createRootNavEntry()];
  const candidate: NavStackEntry = {
    module: next.module,
    ...(next.subView ? { subView: next.subView } : {}),
    ...(next.settingsSection ? { settingsSection: next.settingsSection } : {}),
    ...(next.branchId !== undefined ? { branchId: next.branchId } : {}),
    ...(next.openedBranchId !== undefined ? { openedBranchId: next.openedBranchId } : {}),
    timestamp: Date.now(),
  };
  const top = base[base.length - 1];
  if (isSameNavEntry(top, candidate)) {
    return base;
  }
  const updated = [...base, candidate];
  if (updated.length > MAX_NAV_STACK) {
    // Always preserve index 0 (root dashboard) while trimming oldest intermediate steps
    return [updated[0], ...updated.slice(updated.length - (MAX_NAV_STACK - 1))];
  }
  return updated;
}

/**
 * Pops strictly ONE step back from the navigation history stack.
 * When no previous screen exists on a non-dashboard module, returns cleanly
 * to the appropriate parent module (or Dashboard) without breaking or looping.
 */
export function popNavStep(
  stack: NavStackEntry[],
  options?: {
    currentModule?: ModuleId;
    canAccess?: (mod: ModuleId) => boolean;
  }
): {
  nextStack: NavStackEntry[];
  target: NavStackEntry;
  reachedRoot: boolean;
} {
  if (stack.length <= 1) {
    const active = options?.currentModule || stack[0]?.module || 'dashboard';
    if (active !== 'dashboard') {
      const parentModule = getParentModuleFor(active, options?.canAccess);
      const target: NavStackEntry = {
        module: parentModule,
        ...(stack[0]?.branchId !== undefined ? { branchId: stack[0].branchId } : {}),
        ...(stack[0]?.openedBranchId !== undefined ? { openedBranchId: stack[0].openedBranchId } : {}),
        timestamp: Date.now(),
      };
      const nextStack =
        parentModule === 'dashboard'
          ? [target]
          : [createRootNavEntry(), target];
      return {
        nextStack,
        target,
        reachedRoot: parentModule === 'dashboard',
      };
    }
    const root = stack[0] || createRootNavEntry();
    return {
      nextStack: [root],
      target: root,
      reachedRoot: true,
    };
  }
  const nextStack = stack.slice(0, -1);
  const target = nextStack[nextStack.length - 1];
  return {
    nextStack,
    target,
    reachedRoot: nextStack.length === 1 && target.module === 'dashboard',
  };
}

export function peekPreviousNavStep(
  stack: NavStackEntry[],
  options?: {
    currentModule?: ModuleId;
    canAccess?: (mod: ModuleId) => boolean;
  }
): NavStackEntry | null {
  if (stack.length > 1) {
    return stack[stack.length - 2];
  }
  const active = options?.currentModule || stack[0]?.module;
  if (active && active !== 'dashboard') {
    return {
      module: getParentModuleFor(active, options?.canAccess),
      timestamp: Date.now(),
    };
  }
  return null;
}

export const MODULE_DISPLAY_LABELS: Partial<Record<ModuleId, string>> = {
  dashboard: 'Dashboard',
  sales_billing: 'POST SALE',
  invoice: 'POST SALE',
  mobile_sales: 'Mobile Sales',
  watch_sales: 'Watch Sales',
  mobile_accessories: 'Mobile Department',
  watch_module: 'Watch Department',
  mobile_repairing: 'Mobile Repairing',
  mobile_service: 'Service & Warranty',
  no_stock_service: 'No-Stock Service',
  purchase_management: 'Purchase',
  mobile_purchase: 'Mobile Purchase',
  watch_purchase: 'Watch Purchase',
  purchase_returns: 'Purchase Returns',
  sales_returns: 'Sales Returns',
  inventory: 'Inventory / Stock',
  stock_checking: 'Stock Checking',
  barcode_mgmt: 'Barcode Manager',
  stock_adjustments: 'Stock Adjustments',
  stock_history: 'Stock History',
  customers: 'Customers',
  suppliers: 'Suppliers',
  customer_dues: 'Customer Dues',
  supplier_payments: 'Payment Vouchers',
  party_statement: 'Statement of Account',
  driver_collection: 'Driver Collection',
  warranty_collection: 'Warranty Collection',
  cashbook: 'Cash Book',
  daily_cash: 'Daily Cash Closing',
  recharge_management: 'Recharge Management',
  shop_money_access: 'Shop Money Access',
  warranty_diary: 'Warranty Diary',
  expenses: 'Expenses',
  employees: 'Employees',
  salary_advance: 'Salary & Advance',
  branch_management: 'Branch Management',
  reports: 'Reports',
  role_management: 'Roles & Permissions',
  settings: 'Settings',
  audit_logs: 'Audit Logs',
  backup_restore: 'Backup & Restore',
  about_me: 'About',
};
