import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { erpStore } from '../erpStore';
import type { Branch, EmployeeUser, StaffNotification } from '../../types/erp';

describe('Dynamic Per-Branch, Per-Role & Per-Staff Notification Isolation', () => {
  let origBranches: Branch[];
  let origEmployees: EmployeeUser[];
  let origNotifications: StaffNotification[];

  const makeBranch = (id: string, branchCode: string, name: string, shopName: string): Branch => ({
    id,
    branchCode,
    name,
    shopName,
    address: 'Doha, Qatar',
    phone: '+97400000000',
    email: `${branchCode.toLowerCase()}@example.com`,
    managerName: 'Manager',
    currency: 'QAR',
    invoicePrefix: branchCode,
    username: branchCode.toLowerCase(),
    passwordHash: 'test-hash',
    permissions: [],
    isActive: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
  } as unknown as Branch);

  const makeUser = (partial: Partial<EmployeeUser> & Pick<EmployeeUser, 'id' | 'name' | 'role' | 'branchId'>): EmployeeUser => ({
    allowedModules: ['dashboard'],
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    ...partial,
  });

  const branchA = makeBranch('br-test-a', 'BR-A', 'Branch Alpha', 'Alpha Shop');
  const branchB = makeBranch('br-test-b', 'BR-B', 'Branch Beta', 'Beta Shop');
  const branchDynamicC = makeBranch('br-test-c-dynamic', 'BR-C', 'Branch Gamma Dynamic', 'Gamma Shop');

  const superAdmin = makeUser({ id: 'emp-super', name: 'Super Admin', role: 'super_admin', branchId: 'ALL' });
  const salesmanA = makeUser({ id: 'emp-sales-a', name: 'Salesman A', role: 'salesman', branchId: branchA.id });
  const salesmanC = makeUser({ id: 'emp-sales-c', name: 'Salesman C', role: 'salesman', branchId: branchDynamicC.id });
  const driver1 = makeUser({
    id: 'emp-driver-1',
    name: 'Driver One',
    role: 'driver',
    branchId: branchA.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [branchA.id],
  });
  const driver2 = makeUser({
    id: 'emp-driver-2',
    name: 'Driver Two',
    role: 'driver',
    branchId: branchA.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [branchA.id],
  });
  const supervisor1 = makeUser({
    id: 'emp-sup-1',
    name: 'Supervisor One',
    role: 'supervisor',
    branchId: branchA.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [branchA.id],
  });
  const supervisor2 = makeUser({
    id: 'emp-sup-2',
    name: 'Supervisor Two',
    role: 'supervisor',
    branchId: branchA.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [branchA.id],
  });

  beforeEach(() => {
    origBranches = [...erpStore.branches];
    origEmployees = [...erpStore.employees];
    origNotifications = [...erpStore.staffNotifications];

    erpStore.branches = [branchA, branchB, branchDynamicC];
    erpStore.employees = [superAdmin, salesmanA, salesmanC, driver1, driver2, supervisor1, supervisor2];
    erpStore.staffNotifications = [
      {
        id: 'n-branchA-sales',
        type: 'daily_cash_closing',
        title: 'Cash Closing Approved (Branch Alpha)',
        message: 'Approved',
        branchId: branchA.id,
        targetRoles: ['super_admin', 'supervisor', 'salesman'],
        createdAt: '2026-12-16T01:00:00Z',
        read: false,
      },
      {
        id: 'n-branchB-sales',
        type: 'daily_cash_closing',
        title: 'Cash Closing Approved (Branch Beta)',
        message: 'Approved',
        branchId: branchB.id,
        targetRoles: ['super_admin', 'supervisor', 'salesman'],
        createdAt: '2026-12-16T01:01:00Z',
        read: false,
      },
      {
        id: 'n-branchC-sales',
        type: 'daily_cash_closing',
        title: 'Cash Closing Approved (Branch Gamma Dynamic)',
        message: 'Approved',
        branchId: branchDynamicC.id,
        targetRoles: ['super_admin', 'supervisor', 'salesman'],
        createdAt: '2026-12-16T01:02:00Z',
        read: false,
      },
      {
        id: 'n-branchA-admin-only',
        type: 'password_request',
        title: 'Password Reset Request',
        message: 'Reset requested',
        branchId: branchA.id,
        targetBranchIds: [branchA.id],
        targetRoles: ['super_admin', 'branch_admin'],
        createdAt: '2026-12-16T01:03:00Z',
        read: false,
      },
      {
        id: 'n-branchA-driver1-only',
        type: 'warranty_collection',
        title: 'Warranty Pickup Assigned',
        message: 'Pick up warranty item',
        branchId: branchA.id,
        targetBranchIds: [branchA.id],
        targetRoles: ['super_admin', 'driver'],
        targetUserIds: [driver1.id],
        createdAt: '2026-12-16T01:04:00Z',
        read: false,
      },
      {
        id: 'n-branchA-sup1-handover',
        type: 'driver_cash_submitted',
        title: 'Cash Handover Pending Confirmation: Branch Alpha',
        message: 'Handover to Supervisor One',
        branchId: branchA.id,
        targetRoles: ['super_admin', 'supervisor'],
        targetUserIds: [supervisor1.id],
        createdAt: '2026-12-16T01:05:00Z',
        read: false,
      },
      {
        id: 'n-global-admin',
        type: 'staff_creation',
        title: 'New Staff Approval',
        message: 'Global admin notification',
        branchId: 'ALL',
        targetRoles: ['super_admin'],
        createdAt: '2026-12-16T01:06:00Z',
        read: false,
      },
    ];
  });

  afterEach(() => {
    erpStore.branches = origBranches;
    erpStore.employees = origEmployees;
    erpStore.staffNotifications = origNotifications;
  });

  it('strictly isolates Salesman to ONLY their own branch and role (never leaks other branches or admin/driver alerts)', () => {
    const idsA = erpStore.getNotificationsForUser(salesmanA).map((n) => n.id);
    expect(idsA).toEqual(['n-branchA-sales']);

    // Dynamic new branch C gets ONLY branch C notifications
    const idsC = erpStore.getNotificationsForUser(salesmanC).map((n) => n.id);
    expect(idsC).toEqual(['n-branchC-sales']);
  });

  it('strictly isolates Driver One personal notifications from Driver Two and from other branches', () => {
    const d1Ids = erpStore.getNotificationsForUser(driver1).map((n) => n.id);
    const d2Ids = erpStore.getNotificationsForUser(driver2).map((n) => n.id);

    expect(d1Ids).toEqual(['n-branchA-driver1-only']);
    expect(d2Ids).toEqual([]);
  });

  it('strictly isolates Supervisor One personal handover from Supervisor Two and from other branches', () => {
    const s1Ids = erpStore.getNotificationsForUser(supervisor1).map((n) => n.id);
    const s2Ids = erpStore.getNotificationsForUser(supervisor2).map((n) => n.id);

    expect(s1Ids).toEqual(['n-branchA-sales', 'n-branchA-sup1-handover']);
    expect(s2Ids).toEqual(['n-branchA-sales']);
  });

  it('dynamically scopes Super Admin notifications to any selected/opened branch', () => {
    const branchBOnly = erpStore.getNotificationsForUser(superAdmin, { branchId: branchB.id }).map((n) => n.id);
    expect(branchBOnly).toEqual(['n-branchB-sales']);

    const branchCOnly = erpStore.getNotificationsForUser(superAdmin, { branchId: branchDynamicC.id }).map((n) => n.id);
    expect(branchCOnly).toEqual(['n-branchC-sales']);
  });
});
