import { describe, expect, it, beforeEach } from 'vitest';
import { erpStore } from '../erpStore';
import {
  buildNotificationDeepLinkId,
  findAuthorizedCashVoucherForNotification,
  isCashReceivedNotification,
  isCashVoucherNotification,
  isDriverCollectedNotification,
  isHandoverPendingNotification,
  isModuleNavigationAuthorized,
  resolveBranchCashCollectionById,
  resolveNotificationNavigationTarget,
} from '../../utils/notificationRouting';
import type { BranchCashCollection, DailyCashVoucher, EmployeeUser, StaffNotification } from '../../types/erp';

const makeUser = (overrides: Partial<EmployeeUser>): EmployeeUser =>
  ({
    id: overrides.id || 'u-test',
    name: overrides.name || 'Test User',
    username: overrides.username || 'testuser',
    role: overrides.role || 'salesman',
    branchId: overrides.branchId || 'br-sah1',
    authorizedBranchIds: overrides.authorizedBranchIds,
    branchAccessMode: overrides.branchAccessMode,
    status: 'active',
    allowedModules: overrides.allowedModules || ['dashboard', 'daily_cash'],
    createdAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  }) as EmployeeUser;

describe('Notification deep-link routing & role/branch isolation', () => {
  const voucher: DailyCashVoucher = {
    id: 'vch-cv-0003',
    voucherNumber: 'CV-2026-0003',
    branchId: 'br-sah1',
    branchName: 'SAHANIYA 1',
    voucherDate: '2026-12-21',
    totalAmount: 1096.5,
    receivedAmount: 1096.5,
    driverId: 'drv-1',
    driverName: 'Driver One',
    supervisorId: 'sup-1',
    supervisorName: 'INFAD',
    approvalStatus: 'approved',
    createdAt: '2026-12-21T19:19:00.000Z',
    entries: [],
  } as unknown as DailyCashVoucher;

  const collection: BranchCashCollection = {
    id: 'col-sah1-001',
    closingRecordId: 'dc-sah1-001',
    closingRefNumber: 'CLS-2026-001',
    closingDate: '2026-12-21',
    branchId: 'br-sah1',
    branchName: 'SAHANIYA 1',
    closingAmount: 610,
    driverReceivedAmount: 610,
    supervisorReceivedAmount: 0,
    remainingPendingAmount: 0,
    driverId: 'drv-1',
    supervisorId: 'sup-1',
    status: 'handover_pending',
    partialCollections: [
      {
        id: 'pc-1',
        receiptRef: 'DCR-2026-0099',
        amount: 610,
        driverId: 'drv-1',
        driverName: 'Driver One',
        collectedAt: '2026-12-21T16:00:00.000Z',
      },
    ],
    supervisorReceipts: [
      {
        id: 'sr-1',
        receiveRefNumber: 'SRV-2026-0044',
        amount: 610,
        supervisorId: 'sup-1',
        supervisorName: 'INFAD',
        receivedAt: '2026-12-21T18:00:00.000Z',
      },
    ],
    createdAt: '2026-12-21T15:00:00.000Z',
  } as unknown as BranchCashCollection;

  beforeEach(() => {
    erpStore.dailyCashVouchers = [voucher];
    erpStore.branchCashCollections = [collection];
    erpStore.pendingDeepLink = null;
  });

  it('classifies Step 4 Cash Received (SRV) vs Step 5 Branch Cash Voucher (CV) accurately', () => {
    const srvNotif = {
      id: 'n-srv',
      title: 'Cash Received: SRV-2026-0044',
      message: 'Supervisor confirmed QAR 610.00 — ready to create voucher.',
      currentStatus: 'APPROVED',
      targetRecordId: 'col-sah1-001',
      type: 'supervisor_cash_confirmed',
    } as StaffNotification;

    const cvNotif = {
      id: 'n-cv',
      title: 'Branch Cash Voucher Created (SAHANIYA 1)',
      message: 'Voucher #CV-2026-0003 created for total QAR 1096.50.',
      transactionNumber: 'CV-2026-0003',
      currentStatus: 'VOUCHER ISSUED',
      targetRecordId: 'vch-cv-0003',
      type: 'supervisor_cash_confirmed',
    } as StaffNotification;

    expect(isCashReceivedNotification(srvNotif)).toBe(true);
    expect(isCashVoucherNotification(srvNotif)).toBe(false);

    expect(isCashVoucherNotification(cvNotif)).toBe(true);
    expect(isCashReceivedNotification(cvNotif)).toBe(false);
  });

  it('classifies Handover Pending and Driver Collected notifications accurately', () => {
    const handoverNotif = {
      title: 'Cash Handover Pending Confirmation',
      message: 'Driver submitted QAR 610.00',
      type: 'driver_cash_submitted',
    } as StaffNotification;

    const dcrNotif = {
      title: 'Driver Collected Cash (DCR-2026-0099)',
      message: 'Collected QAR 610.00',
      type: 'driver_cash_collected',
    } as StaffNotification;

    expect(isHandoverPendingNotification(handoverNotif)).toBe(true);
    expect(isDriverCollectedNotification(dcrNotif)).toBe(true);
  });

  it('resolves BranchCashCollection by id, closingRecordId, DCR receipt, and SRV receipt', () => {
    expect(resolveBranchCashCollectionById('col-sah1-001')?.id).toBe('col-sah1-001');
    expect(resolveBranchCashCollectionById('dc-sah1-001')?.id).toBe('col-sah1-001');
    expect(resolveBranchCashCollectionById('DCR-2026-0099')?.id).toBe('col-sah1-001');
    expect(resolveBranchCashCollectionById('SRV-2026-0044')?.id).toBe('col-sah1-001');
    expect(resolveBranchCashCollectionById('missing-id', 'col-sah1-001')?.id).toBe('col-sah1-001');
  });

  it('enforces strict branch isolation when resolving Cash Voucher notifications', () => {
    const notif = {
      id: 'n-cv',
      title: 'Branch Cash Voucher Created (SAHANIYA 1)',
      message: 'Closed 2 cash entries; voucher #CV-2026-0003 created for total QAR 1096.50.',
      currentStatus: 'VOUCHER ISSUED',
      targetRecordId: 'wrong-or-pending-id',
      type: 'supervisor_cash_confirmed',
      createdAt: '2026-12-21T19:19:00.000Z',
      read: false,
    } as StaffNotification;

    const superAdmin = makeUser({ id: 'sa-1', role: 'super_admin', branchId: 'ALL' });
    const sameBranchSalesman = makeUser({ id: 'sal-1', role: 'salesman', branchId: 'br-sah1' });
    const otherBranchSalesman = makeUser({ id: 'sal-2', role: 'salesman', branchId: 'br-other' });
    const assignedDriver = makeUser({ id: 'drv-1', role: 'driver', branchId: 'br-other' });

    expect(findAuthorizedCashVoucherForNotification(notif, superAdmin)?.voucherNumber).toBe('CV-2026-0003');
    expect(findAuthorizedCashVoucherForNotification(notif, sameBranchSalesman)?.voucherNumber).toBe('CV-2026-0003');
    expect(findAuthorizedCashVoucherForNotification(notif, otherBranchSalesman)).toBeNull();
    expect(findAuthorizedCashVoucherForNotification(notif, assignedDriver)?.voucherNumber).toBe('CV-2026-0003');
  });

  it('routes Super Admin, Supervisor, Driver, and Salesman notifications to authorized targets', () => {
    const superAdmin = makeUser({ id: 'sa-1', role: 'super_admin', branchId: 'ALL' });
    const supervisor = makeUser({ id: 'sup-1', role: 'supervisor', branchId: 'br-sah1' });
    const driver = makeUser({ id: 'drv-1', role: 'driver', branchId: 'br-sah1' });
    const salesman = makeUser({ id: 'sal-1', role: 'salesman', branchId: 'br-sah1' });

    const handoverNotif = {
      id: 'n-ho',
      title: 'Cash Handover Pending Confirmation',
      message: 'Handover pending',
      targetModule: 'supervisor_portal',
      targetRecordId: 'col-sah1-001',
      type: 'driver_cash_submitted',
      createdAt: '2026-12-21T17:00:00.000Z',
      read: false,
    } as StaffNotification;

    const branchApprovalNotif = {
      id: 'n-br',
      title: 'New Branch Pending Approval',
      message: 'Branch created',
      targetModule: 'branch_management',
      targetRecordId: 'br-new-1',
      type: 'branch_creation',
      createdAt: '2026-12-21T17:00:00.000Z',
      read: false,
    } as StaffNotification;

    const warrantyNotif = {
      id: 'n-war',
      title: 'Warranty Assigned',
      message: 'Pickup warranty item',
      targetModule: 'warranty_collection',
      targetRecordId: 'wt-1',
      type: 'warranty_collection',
      createdAt: '2026-12-21T17:00:00.000Z',
      read: false,
    } as StaffNotification;

    expect(resolveNotificationNavigationTarget(handoverNotif, superAdmin)).toEqual({
      moduleId: 'supervisor_portal',
      recordId: 'col-sah1-001',
    });
    expect(resolveNotificationNavigationTarget(handoverNotif, supervisor)).toEqual({
      moduleId: 'supervisor_portal',
      recordId: 'col-sah1-001',
    });
    expect(resolveNotificationNavigationTarget(branchApprovalNotif, superAdmin)).toEqual({
      moduleId: 'branch_management',
      recordId: 'br-new-1',
    });
    expect(resolveNotificationNavigationTarget(branchApprovalNotif, salesman)).toBeNull();
    expect(resolveNotificationNavigationTarget(warrantyNotif, driver)).toEqual({
      moduleId: 'driver_collection',
      recordId: 'warranty:wt-1',
    });

    expect(isModuleNavigationAuthorized('daily_cash', driver)).toBe(false);
    expect(isModuleNavigationAuthorized('employees', salesman)).toBe(false);
    expect(isModuleNavigationAuthorized('settings', superAdmin)).toBe(true);
    expect(buildNotificationDeepLinkId({
      title: 'Voucher',
      message: 'Created #CV-2026-0003 now',
    })).toBe('CV-2026-0003');
  });
});
