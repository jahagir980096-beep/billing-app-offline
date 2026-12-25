import {
  BranchCashCollection,
  DailyCashVoucher,
  EmployeeUser,
  ModuleId,
  StaffNotification,
} from '../types/erp';
import { isAdminRole } from '../services/security';
import { erpStore } from '../services/erpStore';

const ADMIN_ONLY_MODULES: ModuleId[] = ['settings', 'employees', 'branch_management'];
const DRIVER_ALLOWED_MODULES: ModuleId[] = [
  'dashboard',
  'driver_collection',
  'warranty_collection',
];

const CV_NUMBER_REGEX = /\bCV-\d{4}-\d+\b/i;

export function extractCashVoucherNumber(text?: string): string {
  if (!text) return '';
  return text.match(CV_NUMBER_REGEX)?.[0] || '';
}

export function isCashVoucherNotification(
  n: Pick<
    StaffNotification,
    'title' | 'message' | 'activityName' | 'transactionNumber' | 'currentStatus'
  >
): boolean {
  const combined = `${n.title || ''} ${n.message || ''} ${n.activityName || ''} ${n.transactionNumber || ''} ${n.currentStatus || ''}`.toLowerCase();
  const statusLower = String(n.currentStatus || '').trim().toLowerCase();
  return (
    statusLower === 'voucher issued' ||
    combined.includes('voucher issued') ||
    combined.includes('voucher created') ||
    combined.includes('branch cash voucher') ||
    combined.includes('voucher #cv-') ||
    CV_NUMBER_REGEX.test(combined)
  );
}

export function isCashReceivedNotification(
  n: Pick<
    StaffNotification,
    'title' | 'message' | 'activityName' | 'transactionNumber' | 'currentStatus'
  >
): boolean {
  const combined = `${n.title || ''} ${n.activityName || ''} ${n.transactionNumber || ''} ${n.currentStatus || ''}`.toLowerCase();
  return (
    combined.includes('cash received:') ||
    combined.includes('cash received') ||
    /\bsrv-\d+/i.test(`${combined} ${n.message || ''}`)
  );
}

export function isHandoverPendingNotification(
  n: Pick<StaffNotification, 'title' | 'message' | 'activityName' | 'currentStatus' | 'type'>
): boolean {
  const titleLower = `${n.title || ''} ${n.activityName || ''}`.toLowerCase();
  return (
    n.type === 'driver_cash_submitted' ||
    titleLower.includes('handover pending') ||
    titleLower.includes('handover')
  );
}

export function isDriverCollectedNotification(
  n: Pick<StaffNotification, 'title' | 'message' | 'activityName' | 'transactionNumber' | 'type'>
): boolean {
  const combined = `${n.title || ''} ${n.activityName || ''} ${n.transactionNumber || ''}`.toLowerCase();
  return (
    n.type === 'driver_cash_collected' ||
    combined.includes('driver collected') ||
    /\bdcr-\d+/i.test(combined)
  );
}

export function isClosingNotification(n: Pick<StaffNotification, 'title' | 'type'>): boolean {
  const titleLower = String(n.title || '').toLowerCase();
  return titleLower.includes('closing') || n.type === 'daily_cash_closing';
}

export function buildNotificationDeepLinkId(
  n: Pick<
    StaffNotification,
    'targetRecordId' | 'transactionNumber' | 'title' | 'message' | 'activityName' | 'relatedRequestId'
  >
): string | undefined {
  return (
    n.targetRecordId ||
    n.transactionNumber ||
    extractCashVoucherNumber(`${n.title || ''} ${n.message || ''} ${n.activityName || ''}`) ||
    n.relatedRequestId ||
    undefined
  );
}

export function isBranchAuthorizedForUser(
  branchId: string | undefined,
  user: EmployeeUser,
  directActorIds: Array<string | undefined> = []
): boolean {
  if (isAdminRole(user.role)) return true;
  if (directActorIds.some((id) => Boolean(id) && id === user.id)) return true;
  if (!branchId) return false;

  const canonBranch = erpStore.resolveCanonicalBranchId(branchId);
  const authorizedBranches = erpStore.getAuthorizedBranches(user);
  if (authorizedBranches.some((b) => erpStore.resolveCanonicalBranchId(b.id) === canonBranch)) {
    return true;
  }
  if (user.branchId && erpStore.resolveCanonicalBranchId(user.branchId) === canonBranch) {
    return true;
  }
  return false;
}

export function findAuthorizedCashVoucherForNotification(
  n: Pick<
    StaffNotification,
    'title' | 'message' | 'activityName' | 'transactionNumber' | 'currentStatus' | 'targetRecordId'
  >,
  user: EmployeeUser
): DailyCashVoucher | null {
  if (!isCashVoucherNotification(n)) return null;
  const rawId = String(n.targetRecordId || '').trim();
  const rawTx = String(n.transactionNumber || '').trim().toLowerCase();
  const combinedText = `${n.title || ''} ${n.message || ''} ${n.activityName || ''}`;
  const cvMatch = extractCashVoucherNumber(combinedText).toLowerCase();

  const candidate =
    (rawId ? erpStore.dailyCashVouchers.find((v) => v.id === rawId) : undefined) ||
    (rawTx
      ? erpStore.dailyCashVouchers.find((v) => String(v.voucherNumber || '').toLowerCase() === rawTx)
      : undefined) ||
    (cvMatch
      ? erpStore.dailyCashVouchers.find((v) => String(v.voucherNumber || '').toLowerCase() === cvMatch)
      : undefined) ||
    erpStore.dailyCashVouchers.find(
      (v) =>
        Boolean(v.voucherNumber) &&
        combinedText.toLowerCase().includes(String(v.voucherNumber).toLowerCase())
    ) ||
    null;

  if (!candidate) return null;
  return isBranchAuthorizedForUser(candidate.branchId, user, [
    candidate.driverId,
    candidate.supervisorId,
  ])
    ? candidate
    : null;
}

export function resolveBranchCashCollectionById(
  rawId: string | undefined,
  relatedRequestId?: string
): BranchCashCollection | undefined {
  const candidates = [rawId, relatedRequestId]
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  if (candidates.length === 0) return undefined;

  for (const key of candidates) {
    const lower = key.toLowerCase();
    const hit = erpStore.branchCashCollections.find(
      (c) =>
        c.id === key ||
        c.closingRecordId === key ||
        String(c.closingRefNumber || '').toLowerCase() === lower ||
        (c.partialCollections || []).some(
          (p) =>
            p.id === key ||
            String(p.receiptRef || '').toLowerCase() === lower
        ) ||
        (c.supervisorReceipts || []).some(
          (r) =>
            r.id === key ||
            String(r.receiveRefNumber || '').toLowerCase() === lower ||
            String(r.voucherNumber || '').toLowerCase() === lower
        )
    );
    if (hit) return hit;
  }
  return undefined;
}

export function isModuleNavigationAuthorized(moduleId: ModuleId, user: EmployeeUser): boolean {
  if (isAdminRole(user.role)) return true;
  if (ADMIN_ONLY_MODULES.includes(moduleId)) return false;
  if (user.role === 'driver' && !DRIVER_ALLOWED_MODULES.includes(moduleId)) {
    return false;
  }
  return true;
}

export function resolveNotificationNavigationTarget(
  n: StaffNotification,
  user: EmployeeUser,
  portalRole?: 'supervisor' | 'driver' | null
): { moduleId: ModuleId; recordId?: string } | null {
  const deepLinkId = buildNotificationDeepLinkId(n);

  // Inside Supervisor portal (real supervisor role or admin inspecting supervisor portal)
  if (portalRole === 'supervisor' || user.role === 'supervisor') {
    return {
      moduleId: 'supervisor_portal',
      recordId: deepLinkId || n.branchId,
    };
  }

  // Inside Driver portal (real driver role or admin inspecting driver portal)
  if (portalRole === 'driver' || user.role === 'driver') {
    if (n.targetModule === 'warranty_collection') {
      return {
        moduleId: 'driver_collection',
        recordId: `warranty:${deepLinkId || ''}`,
      };
    }
    return {
      moduleId: 'driver_collection',
      recordId: deepLinkId,
    };
  }

  // Standard workspace (Super Admin / Owner / Branch Admin / Salesman / Cashier)
  if (!n.targetModule) return null;
  const safeTargetModule: ModuleId =
    n.targetModule === 'driver_collection' ||
    n.targetModule === 'supervisor_portal' ||
    n.targetModule === 'driver_portal'
      ? 'daily_cash'
      : n.targetModule;
  if (!isModuleNavigationAuthorized(safeTargetModule, user)) return null;

  return {
    moduleId: safeTargetModule,
    recordId: deepLinkId,
  };
}
