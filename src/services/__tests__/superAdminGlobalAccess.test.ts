import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import type { Branch, EmployeeUser } from '../../types/erp';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Super Admin Global Access & Staff Branch Authorization Fix', () => {
  const BR_MAGIC = 'br-magic-phone';
  const BR_BLUEMAX = 'br-blue-max';

  let snap: {
    branches: Branch[];
    employees: EmployeeUser[];
    activeBranchId: string;
  };

  const mkBranch = (id: string, code: string, name: string): Branch => ({
    id,
    branchCode: code,
    name,
    shopName: name,
    address: 'Doha, Qatar',
    phone: '+974 5500 0000',
    email: `${code.toLowerCase()}@myerpshop.qa`,
    managerName: 'Manager',
    username: code.toLowerCase(),
    passwordHash: 'sha256_hash',
    permissions: [],
    isActive: true,
    createdAt: new Date().toISOString(),
  });

  const superAdminSeed: EmployeeUser = {
    id: 'emp-super-1',
    employeeCode: 'EMP-001',
    name: 'Jahagir (Super Admin)',
    username: 'jahagir',
    phone: '+9779800961009',
    passwordHash: 'sha256_super',
    role: 'super_admin',
    branchId: '',
    authorizedBranchIds: [],
    allowedModules: ['dashboard', 'branch_management', 'employees'],
    status: 'active',
    isDeleted: false,
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    snap = {
      branches: [...erpStore.branches],
      employees: [...erpStore.employees],
      activeBranchId: erpStore.activeBranchId,
    };

    erpStore.branches = [
      mkBranch(BR_MAGIC, 'BR-02', 'MAGIC PHONE-SAHANIYA 1'),
      mkBranch(BR_BLUEMAX, '01', 'BLUE MAX-SAHANIYA'),
    ];
    erpStore.employees = [{ ...superAdminSeed }];
    erpStore.activeBranchId = 'ALL';
  });

  afterEach(() => {
    erpStore.branches = snap.branches;
    erpStore.employees = snap.employees;
    erpStore.activeBranchId = snap.activeBranchId;
  });

  it('1 & 2. Strips legacy BLUE MAX branch from Super Admin on save/hydration while preserving ID & credentials', () => {
    // Attempt saving Super Admin with legacy wrong BLUE MAX branchId
    const saved = erpStore.saveEmployee(
      {
        ...superAdminSeed,
        branchId: BR_BLUEMAX,
        authorizedBranchIds: [BR_BLUEMAX],
      },
      'Jahagir',
      'super_admin'
    );

    expect(saved.branchId).toBe('');
    expect(saved.authorizedBranchIds).toEqual([]);
    expect(saved.employeeCode).toBe('EMP-001');
    expect(saved.username).toBe('jahagir');
    expect(saved.passwordHash).toBe('sha256_super');
    expect(saved.status).toBe('active');
    expect(saved.isDeleted).toBe(false);
  });

  it('3 & 4. Blocks deactivating, deleting, downgrading, or transferring Super Admin', async () => {
    // Cannot deactivate Super Admin
    await expect(
      erpStore.toggleEmployeeStatus(superAdminSeed.id, 'inactive', 'Jahagir', 'super_admin')
    ).rejects.toThrow(/Super Admin cannot be deactivated/i);

    // Cannot delete Super Admin
    expect(erpStore.checkEmployeeDeletionDependencies(superAdminSeed.id).allowed).toBe(false);
    await expect(
      erpStore.softDeleteEmployee(superAdminSeed.id, 'Jahagir', 'super_admin')
    ).rejects.toThrow(/Super Admin cannot be deleted/i);

    // Cannot transfer Super Admin to any branch
    expect(() =>
      erpStore.reassignEmployeeBranch(superAdminSeed.id, BR_BLUEMAX, 'Jahagir', 'super_admin')
    ).toThrow(/Super Admin is not assigned to any branch/i);

    // Regular branch_admin cannot edit or downgrade Super Admin
    expect(() =>
      erpStore.saveEmployee(
        { ...superAdminSeed, role: 'salesman' },
        'Branch Admin',
        'branch_admin'
      )
    ).toThrow(/Only Super Admin can update a Super Admin profile/i);

    // Even Super Admin cannot downgrade or deactivate Super Admin via saveEmployee
    expect(() =>
      erpStore.saveEmployee(
        { ...superAdminSeed, role: 'salesman' },
        'Jahagir',
        'super_admin'
      )
    ).toThrow(/Super Admin role cannot be downgraded/i);

    expect(() =>
      erpStore.saveEmployee(
        { ...superAdminSeed, status: 'inactive' },
        'Jahagir',
        'super_admin'
      )
    ).toThrow(/Super Admin cannot be deactivated/i);
  });

  it('5, 6, 7 & 8. Assigns branches cleanly for Salesman, Supervisor, and Driver with strict branch isolation', () => {
    const salesman = erpStore.saveEmployee(
      {
        id: 'emp-usman',
        employeeCode: 'EMP-008',
        name: 'Usman',
        username: 'usman',
        passwordHash: 'sha256_usman',
        role: 'salesman',
        branchId: BR_MAGIC,
        authorizedBranchIds: [BR_MAGIC],
        allowedModules: ['dashboard', 'sales_billing'],
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      'Jahagir',
      'super_admin'
    );
    expect(salesman.branchId).toBe(BR_MAGIC);
    expect(salesman.authorizedBranchIds).toEqual([BR_MAGIC]);

    const supervisor = erpStore.saveEmployee(
      {
        id: 'emp-sup-1',
        employeeCode: 'EMP-009',
        name: 'Samer Supervisor',
        username: 'samer_sup',
        passwordHash: 'sha256_sup',
        role: 'supervisor',
        branchId: BR_BLUEMAX,
        authorizedBranchIds: [BR_BLUEMAX],
        allowedModules: ['dashboard', 'reports'],
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      'Jahagir',
      'super_admin'
    );
    expect(supervisor.branchId).toBe(BR_BLUEMAX);
    expect(supervisor.authorizedBranchIds).toEqual([BR_BLUEMAX]);

    const driver = erpStore.saveEmployee(
      {
        id: 'emp-drv-1',
        employeeCode: 'EMP-010',
        name: 'Bilal Driver',
        username: 'bilal_drv',
        passwordHash: 'sha256_drv',
        role: 'driver',
        branchId: BR_BLUEMAX,
        authorizedBranchIds: [BR_BLUEMAX],
        allowedModules: ['dashboard', 'driver_collection'],
        status: 'active',
        createdAt: new Date().toISOString(),
      },
      'Jahagir',
      'super_admin'
    );
    expect(driver.branchId).toBe(BR_BLUEMAX);
    expect(driver.authorizedBranchIds).toEqual([BR_BLUEMAX]);

    // Branch transfer strictly replaces staff authorizedBranchIds to the new assigned branch
    const transferred = erpStore.reassignEmployeeBranch(salesman.id, BR_BLUEMAX, 'Jahagir', 'super_admin');
    expect(transferred.branchId).toBe(BR_BLUEMAX);
    expect(transferred.authorizedBranchIds).toEqual([BR_BLUEMAX]);
  });

  it('9 & 10. UI separates Global Admin Profile Card from Branch Employee Registry & firestore.rules enforces Super Admin protection', () => {
    const empViewSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/EmployeeManagementView.tsx'),
      'utf8'
    );
    expect(empViewSrc).toContain('data-erp-global-admin-section="true"');
    expect(empViewSrc).toContain('data-erp-global-admin-card="true"');
    expect(empViewSrc).toContain('GLOBAL ADMIN · ALL BRANCHES');
    expect(empViewSrc).toContain('.filter(\n        (emp) => !isSuperAdmin(emp.role)');

    const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain('function isSuperAdminRoleName(');
    expect(rulesSrc).toContain('function isEffectiveSuperAdmin(');
    expect(rulesSrc).toContain('function isValidSuperAdminProfile(');
    expect(rulesSrc).toContain('allow delete: if false;');
  });
});
