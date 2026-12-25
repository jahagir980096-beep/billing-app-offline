import { describe, it, expect, beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  mockSetDoc: vi.fn(() => Promise.resolve()),
  mockGetDoc: vi.fn(() => Promise.resolve({ exists: () => false })),
  mockDeleteDoc: vi.fn(() => Promise.resolve()),
  mockOnSnapshot: vi.fn(() => vi.fn()),
}));

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({ currentUser: { uid: 'uid-admin-test', email: 'jahagir8525@gmail.com' } })),
  GoogleAuthProvider: Object.assign(
    vi.fn(function GoogleAuthProviderMock() {
      return { addScope: vi.fn(), setCustomParameters: vi.fn() };
    }),
    { credentialFromResult: vi.fn(() => null) }
  ),
  setPersistence: vi.fn().mockResolvedValue(undefined),
  browserLocalPersistence: {},
  signInAnonymously: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn().mockResolvedValue(null),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  onAuthStateChanged: vi.fn(() => vi.fn()),
}));

vi.mock('../../firebase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../firebase')>();
  return {
    ...actual,
    db: { __mockDb: true },
    auth: { currentUser: { uid: 'uid-admin-test', email: 'jahagir8525@gmail.com' } },
    ensureCloudSession: vi.fn().mockResolvedValue({ uid: 'uid-admin-test' }),
    signInWithGoogleSmart: vi.fn().mockResolvedValue({ user: null }),
    signOutCloudSession: vi.fn().mockResolvedValue(undefined),
    handleFirestoreError: vi.fn(),
  };
});

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  initializeFirestore: vi.fn(() => ({})),
  persistentLocalCache: vi.fn(() => ({})),
  persistentMultipleTabManager: vi.fn(() => ({})),
  collection: vi.fn((_db: any, colName: string) => ({ __col: colName })),
  doc: vi.fn((_db: any, colName: string, docId: string) => ({ __col: colName, __docId: docId })),
  onSnapshot: hoisted.mockOnSnapshot,
  setDoc: hoisted.mockSetDoc,
  deleteDoc: hoisted.mockDeleteDoc,
  getDoc: hoisted.mockGetDoc,
  getDocFromServer: hoisted.mockGetDoc,
  getDocs: vi.fn().mockResolvedValue({ empty: true, forEach: () => {} }),
  query: vi.fn((...args: any[]) => ({ __query: args })),
  where: vi.fn((...args: any[]) => ({ __where: args })),
  orderBy: vi.fn((...args: any[]) => ({ __orderBy: args })),
  limit: vi.fn((n: number) => ({ __limit: n })),
  writeBatch: vi.fn(() => ({ set: vi.fn(), delete: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) })),
}));

vi.mock('../notifySave', () => ({
  triggerSavedToast: vi.fn(),
  emitSaveStatus: vi.fn(),
  clearSaveStatus: vi.fn(),
  registerSaveRetryHandler: vi.fn(),
  setSoundAlertsEnabled: vi.fn(),
  playTone: vi.fn(),
}));

import { initialBranches, initialEmployees } from '../seedData';
import {
  clearDummyGuardTombstonesForTests,
  isLegacyDummyBranch,
  isLegacyDummyEmployee,
  sanitizeBranchList,
  sanitizeEmployeeList,
} from '../../utils/dummySeedGuard';
import { erpStore } from '../erpStore';
import { mergeServerAndLocalCollection } from '../../utils/localFirstSync';
import type { Branch, EmployeeUser } from '../../types/erp';

const REAL_BRANCH_BLUE_MAX: Branch = {
  id: 'br-real-bluemax',
  branchCode: '006',
  name: 'BLUE MAX',
  address: 'Sahaniya, Doha',
  phone: '+974 5000 0006',
  email: 'bluemax@myerpshop.qa',
  managerName: 'Manager A',
  username: 'bluemax_006',
  passwordHash: 'sha256_test',
  permissions: ['dashboard', 'sales_billing'],
  isActive: true,
  status: 'active',
  createdAt: '2026-11-01T08:00:00Z',
};

const REAL_BRANCH_PLAZA: Branch = {
  id: 'br-real-plaza',
  branchCode: '002',
  name: 'PLAZA MALL',
  address: 'Asian Town, Doha',
  phone: '+974 5000 0002',
  email: 'plaza@myerpshop.qa',
  managerName: 'Manager B',
  username: 'plaza_002',
  passwordHash: 'sha256_test',
  permissions: ['dashboard', 'sales_billing'],
  isActive: true,
  status: 'active',
  createdAt: '2026-11-02T08:00:00Z',
};

const DUMMY_BRANCH_MAIN: Branch = {
  id: 'br-main',
  branchCode: 'BR-001',
  name: 'Al Sadd Main Branch',
  address: 'Al Sadd Street, Doha, Qatar',
  phone: '+974 4455 7788',
  email: 'alsadd@myshoperp-qatar.com',
  managerName: 'Jahagir',
  username: 'alsadd_main',
  passwordHash: 'sha256_test',
  permissions: ['dashboard'],
  isActive: true,
  status: 'active',
  createdAt: '2026-10-01T08:00:00Z',
};

const DUMMY_BRANCH_PEARL: Branch = {
  id: 'br-pearl',
  branchCode: 'BR-002',
  name: 'The Pearl Showroom',
  address: 'Porto Arabia Tower 4, The Pearl, Doha',
  phone: '+974 4466 8899',
  email: 'pearl@myshoperp-qatar.com',
  managerName: 'Rashid Al-Naimi',
  username: 'pearl_branch',
  passwordHash: 'sha256_test',
  permissions: ['dashboard'],
  isActive: true,
  status: 'active',
  createdAt: '2026-10-15T09:00:00Z',
};

const DUMMY_STAFF_LIST: EmployeeUser[] = [
  {
    id: 'emp-2',
    employeeCode: 'EMP-002',
    username: 'ahmed',
    branchId: 'br-main',
    authorizedBranchIds: ['br-main'],
    name: 'Ahmed Al-Kuwari (Salesman)',
    email: 'ahmed@shop.qa',
    role: 'salesman',
    position: 'Salesman',
    pin: '2222',
    passwordHash: 'sha256_test',
    allowedModules: ['dashboard'],
    status: 'active',
    phone: '+974 6622 3344',
    joiningDate: '2025-04-10',
    idNumber: 'QID-1',
    idExpiryDate: '2027-04-10',
    monthlySalary: 4200,
    createdAt: '2026-10-01T08:05:00Z',
  },
  {
    id: 'emp-4',
    employeeCode: 'EMP-004',
    username: 'supervisor',
    branchId: 'br-main',
    authorizedBranchIds: ['br-main', 'br-pearl'],
    name: 'Suleiman Al-Marri (Supervisor)',
    email: 'supervisor@shop.qa',
    role: 'supervisor',
    position: 'Supervisor',
    pin: '4444',
    passwordHash: 'sha256_test',
    allowedModules: ['dashboard'],
    status: 'active',
    phone: '+974 5511 4422',
    joiningDate: '2025-08-01',
    idNumber: 'QID-2',
    idExpiryDate: '2027-12-01',
    monthlySalary: 5000,
    createdAt: '2026-10-01T08:15:00Z',
  },
  {
    id: 'emp-6',
    employeeCode: 'EMP-006',
    username: 'bilal',
    branchId: 'br-main',
    authorizedBranchIds: ['br-main'],
    name: 'Bilal Hassan (Driver)',
    email: 'bilal.driver@shop.qa',
    role: 'driver',
    position: 'Driver',
    pin: '6666',
    passwordHash: 'sha256_test',
    allowedModules: ['dashboard'],
    status: 'active',
    phone: '+974 3344 5566',
    joiningDate: '2025-09-01',
    idNumber: 'QID-3',
    idExpiryDate: '2026-12-15',
    monthlySalary: 2800,
    createdAt: '2026-10-01T08:25:00Z',
  },
];

describe('Dummy Branch & Dummy Worker Permanent Removal + Anti-Reseed Guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearDummyGuardTombstonesForTests();
    (erpStore as any).purgedDummyDocKeys?.clear?.();
    erpStore.isOnline = true;
    vi.spyOn(erpStore as any, 'persistDoc').mockResolvedValue(undefined);
    vi.spyOn(erpStore as any, 'pushServerSyncState').mockResolvedValue(undefined);
    erpStore.branches = [];
    erpStore.employees = [...initialEmployees];
    erpStore.mobilePhones = [];
    erpStore.watches = [];
    erpStore.accessories = [];
    erpStore.stockBatches = [];
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.heldInvoices = [];
    erpStore.serviceJobs = [];
    erpStore.dailyCashRecords = [];
    erpStore.paymentVouchers = [];
    erpStore.driverCollectionTasks = [];
    erpStore.warrantyCollectionTasks = [];
    erpStore.advanceLoans = [];
    erpStore.offlineOperations = [];
    erpStore.activeBranchId = 'ALL';
    erpStore.openedBranchId = null;
  });

  it('seedData contains zero dummy branches and zero dummy workers while preserving the real Super Admin owner', () => {
    expect(initialBranches).toHaveLength(0);
    expect(initialEmployees).toHaveLength(1);
    expect(initialEmployees[0].id).toBe('emp-1');
    expect(initialEmployees[0].role).toBe('super_admin');
    expect(initialEmployees[0].email).toBe('jahagir8525@gmail.com');
    expect(initialEmployees[0].authorizedBranchIds).toEqual([]);
    expect(isLegacyDummyEmployee(initialEmployees[0])).toBe(false);
  });

  it('migrateBranches and migrateEmployees never auto-reseed dummy branches or dummy workers when given empty lists', () => {
    const migratedBranches = (erpStore as any).migrateBranches([]);
    expect(migratedBranches).toEqual([]);

    const migratedEmployees = (erpStore as any).migrateEmployees([]);
    expect(migratedEmployees).toHaveLength(1);
    expect(migratedEmployees[0].id).toBe('emp-1');
    expect(migratedEmployees[0].role).toBe('super_admin');
  });

  it('strips legacy dummy branches & dummy workers from hydrated snapshots and triggers Firestore soft-delete purge', () => {
    const hydratedBranches: Branch[] = (erpStore as any).migrateBranches([
      DUMMY_BRANCH_MAIN,
      DUMMY_BRANCH_PEARL,
      REAL_BRANCH_BLUE_MAX,
      REAL_BRANCH_PLAZA,
    ]);
    erpStore.branches = hydratedBranches;

    expect(hydratedBranches.map((b) => b.id)).toEqual(['br-real-bluemax', 'br-real-plaza']);
    expect(hydratedBranches.some((b) => isLegacyDummyBranch(b))).toBe(false);

    const genuineStaff: EmployeeUser = {
      id: 'emp-real-100',
      employeeCode: 'EMP-100',
      username: 'ahmed_khan',
      branchId: 'br-real-bluemax',
      authorizedBranchIds: ['br-real-bluemax', 'br-pearl'],
      name: 'Ahmed Khan',
      email: 'ahmed.khan@bluemax.qa',
      role: 'salesman',
      position: 'Counter Salesman',
      pin: '9999',
      passwordHash: 'sha256_test',
      allowedModules: ['dashboard', 'sales_billing'],
      status: 'active',
      phone: '+974 5512 3456',
      joiningDate: '2026-11-01',
      idNumber: 'QID-REAL-1',
      idExpiryDate: '2028-11-01',
      monthlySalary: 3500,
      createdAt: '2026-11-01T08:00:00Z',
    };

    const hydratedEmployees: EmployeeUser[] = (erpStore as any).migrateEmployees([
      initialEmployees[0],
      ...DUMMY_STAFF_LIST,
      genuineStaff,
    ]);
    erpStore.employees = hydratedEmployees;

    expect(hydratedEmployees.map((e) => e.id)).toEqual(['emp-1', 'emp-real-100']);
    // Blocked dummy branch reference `br-pearl` was stripped from genuine staff's authorizedBranchIds
    expect(hydratedEmployees[1].authorizedBranchIds).toEqual(['br-real-bluemax']);

    // Verify Firestore soft-delete cleanup was scheduled with isDeleted: true (no hard deleteDoc on branches/users)
    const setDocCalls = hoisted.mockSetDoc.mock.calls;
    const softDeletedBranchIds = setDocCalls
      .filter((c: any) => c[0]?.__col === 'branches' && c[1]?.isDeleted === true && c[1]?.isActive === false)
      .map((c: any) => c[0]?.__docId);
    const softDeletedUserIds = setDocCalls
      .filter((c: any) => c[0]?.__col === 'users' && c[1]?.isDeleted === true && c[1]?.status === 'inactive')
      .map((c: any) => c[0]?.__docId);

    expect(softDeletedBranchIds).toEqual(expect.arrayContaining(['br-main', 'br-pearl']));
    expect(softDeletedUserIds).toEqual(expect.arrayContaining(['emp-2', 'emp-4', 'emp-6']));
  });

  it('deleting a genuine branch or worker enforces persistent tombstones so stale caches never resurrect them', async () => {
    erpStore.branches = [REAL_BRANCH_BLUE_MAX, REAL_BRANCH_PLAZA];
    erpStore.activeBranchId = 'br-real-plaza';

    const genuineWorker: EmployeeUser = {
      id: 'emp-real-200',
      employeeCode: 'EMP-200',
      username: 'salim_sales',
      branchId: 'br-real-bluemax',
      authorizedBranchIds: ['br-real-bluemax'],
      name: 'Salim Real Worker',
      email: 'salim@bluemax.qa',
      role: 'salesman',
      position: 'Salesman',
      pin: '1111',
      passwordHash: 'sha256_test',
      allowedModules: ['dashboard', 'sales_billing'],
      status: 'active',
      phone: '+974 5500 1111',
      joiningDate: '2026-11-05',
      idNumber: 'QID-REAL-2',
      idExpiryDate: '2028-11-05',
      monthlySalary: 3200,
      createdAt: '2026-11-05T08:00:00Z',
    };
    erpStore.employees = [{ ...initialEmployees[0] }, genuineWorker];

    // Non-admin / supervisor cannot delete
    await expect(
      erpStore.softDeleteBranch('br-real-plaza', 'Sup', 'supervisor', 'test')
    ).rejects.toThrow();
    await expect(
      erpStore.softDeleteEmployee('emp-real-200', 'Sales', 'salesman', 'test')
    ).rejects.toThrow();

    // Super Admin cannot delete primary Super Admin owner
    await expect(
      erpStore.softDeleteEmployee('emp-1', 'Jahagir', 'super_admin', 'test')
    ).rejects.toThrow(/Super Admin/i);

    // Super Admin deletes branch & worker cleanly
    const archivedBr = await erpStore.softDeleteBranch('br-real-plaza', 'Jahagir', 'super_admin', 'Closed branch');
    expect(archivedBr.isDeleted).toBe(true);
    expect(archivedBr.isActive).toBe(false);
    expect(erpStore.activeBranchId).toBe('br-real-bluemax');

    const archivedEmp = await erpStore.softDeleteEmployee('emp-real-200', 'Jahagir', 'super_admin', 'Left company');
    expect(archivedEmp.isDeleted).toBe(true);
    expect(archivedEmp.status).toBe('inactive');

    // Simulate a stale offline/relay payload trying to bring them back as active
    const afterStaleBranches = sanitizeBranchList([
      REAL_BRANCH_BLUE_MAX,
      { ...REAL_BRANCH_PLAZA, isDeleted: false, isActive: true, status: 'active' },
    ]).clean;
    const plazaAfterStale = afterStaleBranches.find((b) => b.id === 'br-real-plaza');
    expect(plazaAfterStale?.isDeleted).toBe(true);
    expect(plazaAfterStale?.isActive).toBe(false);

    const afterStaleEmployees = sanitizeEmployeeList([
      initialEmployees[0],
      { ...genuineWorker, isDeleted: false, status: 'active' },
    ]).clean;
    const salimAfterStale = afterStaleEmployees.find((e) => e.id === 'emp-real-200');
    expect(salimAfterStale?.isDeleted).toBe(true);
    expect(salimAfterStale?.status).toBe('inactive');

    // Stale Firestore cache snapshot also cannot un-delete them in mergeServerAndLocalCollection
    const cacheMerge = mergeServerAndLocalCollection<Branch>({
      colName: 'branches',
      serverDocs: [REAL_BRANCH_BLUE_MAX, { ...REAL_BRANCH_PLAZA, isDeleted: false, isActive: true }],
      localDocs: erpStore.branches,
      pendingOps: [],
      allowedBranchIds: null,
      isBranchScoped: false,
      isServerFromCache: true,
      hasHydratedFromServerBefore: true,
      resolveBranch: (r) => r || '',
    });
    expect(cacheMerge.merged.find((b) => b.id === 'br-real-plaza')?.isDeleted).toBe(true);
  });

  it('preserves historical invoices and readable branch names for removed dummy branches without resurrecting them', () => {
    erpStore.branches = (erpStore as any).migrateBranches([
      DUMMY_BRANCH_MAIN,
      DUMMY_BRANCH_PEARL,
      REAL_BRANCH_BLUE_MAX,
    ]);
    erpStore.sales = [
      {
        id: 'sale-hist-1',
        invoiceNumber: 'INV-HIST-001',
        branchId: 'br-main',
        employeeId: 'emp-2',
        employeeName: 'Ahmed Al-Kuwari (Salesman)',
        grandTotal: 450,
        status: 'posted',
      } as any,
    ];

    // Dummy branches are NOT in active selectable branches
    expect(erpStore.branches.map((b) => b.id)).toEqual(['br-real-bluemax']);
    expect(erpStore.getAuthorizedBranches(initialEmployees[0]).map((b) => b.id)).toEqual(['br-real-bluemax']);

    // Historical invoice stays intact and readable
    expect(erpStore.sales).toHaveLength(1);
    expect(erpStore.sales[0].employeeName).toBe('Ahmed Al-Kuwari (Salesman)');
    expect(erpStore.getBranchName('br-main')).toBe('Al Sadd Main Branch');
    expect(erpStore.getBranchName('br-pearl')).toBe('The Pearl Showroom');
    expect(erpStore.getBranchName('br-real-bluemax')).toBe('BLUE MAX');
  });

  it('allows creating genuine new branches and genuine new workers normally', () => {
    erpStore.branches = [REAL_BRANCH_BLUE_MAX];
    erpStore.employees = [{ ...initialEmployees[0] }];

    const createdBranch = erpStore.createBranch(
      {
        branchCode: '007',
        name: 'BLOOM NEW MAGIC',
        address: 'Al Wakrah, Doha',
        phone: '+974 5000 0007',
        email: 'bloom@myerpshop.qa',
        managerName: 'Nabeel',
        username: 'bloom_007',
        passwordPlain: 'bloom1234',
        permissions: ['dashboard', 'sales_billing'],
        status: 'active',
      },
      'Jahagir (Super Admin)',
      'super_admin'
    );

    expect(createdBranch.id).toBeTruthy();
    expect(isLegacyDummyBranch(createdBranch)).toBe(false);
    expect(erpStore.branches.some((b) => b.id === createdBranch.id && !b.isDeleted)).toBe(true);

    const createdStaff = erpStore.saveEmployee(
      {
        id: `emp-real-${Date.now()}`,
        employeeCode: 'EMP-301',
        username: 'nabeel_bloom',
        branchId: createdBranch.id,
        authorizedBranchIds: [createdBranch.id],
        name: 'Nabeel Counter Staff',
        email: 'nabeel@myerpshop.qa',
        role: 'salesman',
        position: 'Salesman',
        pin: '1234',
        passwordHash: 'sha256_test',
        allowedModules: ['dashboard', 'sales_billing'],
        status: 'active',
        phone: '+974 5000 3001',
        joiningDate: '2026-12-01',
        idNumber: 'QID-3001',
        idExpiryDate: '2028-12-01',
        monthlySalary: 3500,
        createdAt: new Date().toISOString(),
      },
      'Jahagir (Super Admin)',
      'super_admin'
    );

    expect(createdStaff.id).toBeTruthy();
    expect(isLegacyDummyEmployee(createdStaff)).toBe(false);
    expect(erpStore.employees.some((e) => e.id === createdStaff.id && !e.isDeleted)).toBe(true);
  });
});
