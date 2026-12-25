import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import { hashSecretSync } from '../security';
import type { Branch, EmployeeUser, ShopMoneyAccessRecord } from '../../types/erp';
import { attachSyncMetadata } from '../../utils/localFirstSync';
import { getQatarTodayYmd } from '../../utils/qatarDate';
import { DEFAULT_BRANCH_MODULES } from '../seedData';
import { translations, UI_LANGUAGES_ORDERED } from '../../i18n/translations';
import { translateUi } from '../../i18n/LanguageContext';
import {
  buildShopMoneyPrintDocument,
  SHOP_MONEY_PAPER_SIZES,
} from '../../components/ShopMoneyExcessPrintModal';

const BRANCH_A: Branch = {
  id: 'br-sma-alpha',
  branchCode: 'ALP',
  name: 'Alpha Mobile Branch',
  shopName: 'Alpha Mobile Trading',
  address: 'Doha Alpha St',
  phone: '+97450000001',
  email: 'alpha@example.com',
  managerName: 'Alpha Manager',
  username: 'branch.alpha',
  passwordHash: hashSecretSync('branchA#pass'),
  permissions: ['dashboard', 'sales_billing', 'purchase_management', 'shop_money_access'],
  isActive: true,
  isDeleted: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const BRANCH_B: Branch = {
  id: 'br-sma-beta',
  branchCode: 'BET',
  name: 'Beta Mobile Branch',
  shopName: 'Beta Mobile Trading',
  address: 'Doha Beta St',
  phone: '+97450000002',
  email: 'beta@example.com',
  managerName: 'Beta Manager',
  username: 'branch.beta',
  passwordHash: hashSecretSync('branchB#pass'),
  permissions: ['dashboard', 'sales_billing', 'purchase_management', 'shop_money_access'],
  isActive: true,
  isDeleted: false,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const ADMIN_PASS = 'admin#secret99';
const SALES_A_PASS = 'alpha#sales1';
const SALES_A2_PASS = 'alpha#sales2';
const SALES_B_PASS = 'beta#sales1';

const ADMIN_USER: EmployeeUser = {
  id: 'emp-sma-admin',
  branchId: BRANCH_A.id,
  username: 'admin.sma',
  name: 'Main Admin',
  role: 'super_admin',
  status: 'active',
  passwordHash: hashSecretSync(ADMIN_PASS),
  allowedModules: ['dashboard', 'shop_money_access'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SALESMAN_A: EmployeeUser = {
  id: 'emp-sma-sales-a',
  branchId: BRANCH_A.id,
  username: 'sales.alpha',
  name: 'Alpha Salesman',
  role: 'salesman',
  status: 'active',
  passwordHash: hashSecretSync(SALES_A_PASS),
  // Legacy salesman created before shop_money_access was added to allowedModules
  allowedModules: ['dashboard', 'sales_billing', 'daily_cash'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SALESMAN_A_2: EmployeeUser = {
  id: 'emp-sma-sales-a2',
  branchId: BRANCH_A.id,
  username: 'sales.alpha2',
  name: 'Tariq Alpha Staff',
  role: 'salesman',
  status: 'active',
  passwordHash: hashSecretSync(SALES_A2_PASS),
  allowedModules: ['dashboard', 'sales_billing', 'daily_cash'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SALESMAN_B: EmployeeUser = {
  id: 'emp-sma-sales-b',
  branchId: BRANCH_B.id,
  username: 'sales.beta',
  name: 'Beta Salesman',
  role: 'salesman',
  status: 'active',
  passwordHash: hashSecretSync(SALES_B_PASS),
  allowedModules: ['dashboard', 'sales_billing', 'daily_cash'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SUPERVISOR_A: EmployeeUser = {
  id: 'emp-sma-sup-a',
  branchId: BRANCH_A.id,
  username: 'sup.alpha',
  name: 'Alpha Supervisor',
  role: 'supervisor',
  status: 'active',
  passwordHash: hashSecretSync('sup#pass1'),
  allowedModules: ['dashboard', 'shop_money_access'],
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('Shop Money Excess Register — Full Branch Staff Access, Password-Gated Edit, Isolation & Separate Ledger', () => {
  const originalBranches = [...erpStore.branches];
  const originalEmployees = [...erpStore.employees];
  const originalRecords = [...erpStore.shopMoneyAccessRecords];
  const originalActiveBranch = erpStore.activeBranchId;
  const originalOpenedBranch = erpStore.openedBranchId;
  const originalOfflineOps = [...erpStore.offlineOperations];

  beforeEach(() => {
    erpStore.branches = [BRANCH_A, BRANCH_B];
    erpStore.employees = [ADMIN_USER, SALESMAN_A, SALESMAN_A_2, SALESMAN_B, SUPERVISOR_A];
    erpStore.shopMoneyAccessRecords = [];
    erpStore.offlineOperations = [];
    erpStore.activeBranchId = BRANCH_A.id;
    erpStore.openedBranchId = BRANCH_A.id;
  });

  afterEach(() => {
    erpStore.branches = [...originalBranches];
    erpStore.employees = [...originalEmployees];
    erpStore.shopMoneyAccessRecords = [...originalRecords];
    erpStore.activeBranchId = originalActiveBranch;
    erpStore.openedBranchId = originalOpenedBranch;
    erpStore.offlineOperations = [...originalOfflineOps];
  });

  it('grants FULL own-branch working access to salesmen, all-branch access to Super Admin, and strictly hides/blocks unauthorized roles and users without a valid branch', () => {
    expect(erpStore.getShopMoneyAccessPermissionsForUser(ADMIN_USER)).toEqual({
      view: true,
      create: true,
      edit: true,
      adjust: true,
      print: true,
    });
    expect(erpStore.getShopMoneyAccessPermissionsForUser(SALESMAN_A)).toEqual({
      view: true,
      create: true,
      edit: true,
      adjust: true,
      print: true,
    });
    expect(erpStore.getShopMoneyAccessPermissionsForUser(SALESMAN_B)).toEqual({
      view: true,
      create: true,
      edit: true,
      adjust: true,
      print: true,
    });

    // ALL Branch Staff roles (branch_admin, branch_manager, manager, cashier, accountant, purchase_staff, storekeeper, technician, salesman)
    // MUST have full own-branch working access without Admin approval — even if a legacy Firestore doc had stale create:false!
    const authorizedBranchRoles: EmployeeUser['role'][] = [
      'salesman',
      'branch_admin',
      'branch_manager',
      'manager',
      'cashier',
      'accountant',
      'purchase_staff',
      'storekeeper',
      'technician',
    ];
    for (const role of authorizedBranchRoles) {
      const legacyStaff: EmployeeUser = {
        ...SALESMAN_A,
        id: `emp-auth-${role}`,
        role,
        // Simulate legacy Admin-only doc that previously saved create:false / edit:false / adjust:false
        shopMoneyAccessPermissions: { view: true, create: false, edit: false, adjust: false, print: true },
      };
      expect(erpStore.getShopMoneyAccessPermissionsForUser(legacyStaff)).toEqual({
        view: true,
        create: true,
        edit: true,
        adjust: true,
        print: true,
      });
    }

    // Restricted roles (supervisor, driver) remain STRICTLY HIDDEN & BLOCKED by default
    const deniedRoles: EmployeeUser['role'][] = ['supervisor', 'driver'];
    for (const role of deniedRoles) {
      const otherUser: EmployeeUser = {
        ...SUPERVISOR_A,
        id: `emp-denied-${role}`,
        role,
      };
      expect(erpStore.getShopMoneyAccessPermissionsForUser(otherUser)).toEqual({
        view: false,
        create: false,
        edit: false,
        adjust: false,
        print: false,
      });
      expect(() => erpStore.getShopMoneyAccessRecordsForBranch(otherUser)).toThrow(/Access Denied/i);
    }

    // Explicit Admin grant allows supervisor read-only (view + print only, never write)
    const grantedSupervisor: EmployeeUser = {
      ...SUPERVISOR_A,
      shopMoneyAccessPermissions: { view: true, create: true, edit: true, adjust: true, print: true },
    };
    expect(erpStore.getShopMoneyAccessPermissionsForUser(grantedSupervisor)).toEqual({
      view: true,
      create: false,
      edit: false,
      adjust: false,
      print: true,
    });

    // Any non-Super-Admin user with NO concrete assigned branch ('ALL' or missing/deleted branch) is strictly blocked
    const noBranchSalesman: EmployeeUser = { ...SALESMAN_A, id: 'emp-no-br', branchId: 'ALL' };
    const invalidBranchSalesman: EmployeeUser = { ...SALESMAN_A, id: 'emp-bad-br', branchId: 'br-nonexistent' };
    expect(erpStore.getShopMoneyAccessPermissionsForUser(noBranchSalesman).view).toBe(false);
    expect(erpStore.getShopMoneyAccessPermissionsForUser(invalidBranchSalesman).view).toBe(false);

    // Branch Admin is strictly locked to their own assigned branch (cannot cross into Branch B)
    const branchAdminA: EmployeeUser = {
      ...SALESMAN_A,
      id: 'emp-branch-admin-a',
      role: 'branch_admin',
      branchId: BRANCH_A.id,
    };
    expect(erpStore.resolveShopMoneyAccessBranch(branchAdminA).branchId).toBe(BRANCH_A.id);
    expect(erpStore.resolveShopMoneyAccessBranch(branchAdminA).isLockedToEmployeeBranch).toBe(true);
    expect(() => erpStore.resolveShopMoneyAccessBranch(branchAdminA, BRANCH_B.id)).toThrow(/Cross-branch/i);

    // Explicit view:false revocation still respected for salesman
    const revoked: EmployeeUser = {
      ...SALESMAN_A,
      shopMoneyAccessPermissions: { view: false, create: false, edit: false, adjust: false, print: false },
    };
    expect(erpStore.getShopMoneyAccessPermissionsForUser(revoked)).toEqual({
      view: false,
      create: false,
      edit: false,
      adjust: false,
      print: false,
    });
  });

  it('creates minimal 4-field entries (auto invoice, date, locked branch, excess amount QAR) with zero extra required fields and strict two-branch isolation', async () => {
    const today = getQatarTodayYmd();

    const recA = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 750 },
      SALESMAN_A
    );
    const recB = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 1200 },
      SALESMAN_B
    );

    expect(recA.branchId).toBe(BRANCH_A.id);
    expect(recA.branchName).toBe(BRANCH_A.shopName);
    expect(recA.invoiceNumber).toMatch(/^SMA-ALP-\d{4}-001$/);
    expect(recA.settlementStatus).toBe('PENDING');
    expect(recA.receivedBy).toBe('');
    expect(recA.note).toBe('');
    expect(recA.createdBy).toBe('Alpha Salesman');
    expect(recA.editedBy).toBe('');

    expect(recB.branchId).toBe(BRANCH_B.id);
    expect(recB.branchName).toBe(BRANCH_B.shopName);
    expect(recB.invoiceNumber).toMatch(/^SMA-BET-\d{4}-001$/);
    expect(recB.createdBy).toBe('Beta Salesman');

    const listA = erpStore.getShopMoneyAccessRecordsForBranch(SALESMAN_A);
    const listB = erpStore.getShopMoneyAccessRecordsForBranch(SALESMAN_B);
    expect(listA.map((r) => r.id)).toEqual([recA.id]);
    expect(listB.map((r) => r.id)).toEqual([recB.id]);

    const summaryA = erpStore.getShopMoneyAccessSummaryForBranch(SALESMAN_A);
    const summaryB = erpStore.getShopMoneyAccessSummaryForBranch(SALESMAN_B);
    expect(summaryA.totalShopMoneyAccess).toBe(750);
    expect(summaryA.pendingAmount).toBe(750);
    expect(summaryA.adjustedAmount).toBe(0);

    expect(summaryB.totalShopMoneyAccess).toBe(1200);
    expect(summaryB.pendingAmount).toBe(1200);
    expect(summaryB.adjustedAmount).toBe(0);
  });

  it('requires the logged-in employee own password to edit (F2), rejects wrong or other employee passwords, and tracks Created/Edited/Adjusted By accurately', async () => {
    const today = getQatarTodayYmd();
    const recA = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 500 },
      SALESMAN_A
    );

    // Wrong password -> blocked
    await expect(
      erpStore.updateShopMoneyAccessRecord(recA.id, { amount: 650 }, SALESMAN_A_2, 'wrong-password')
    ).rejects.toThrow(/Incorrect password/i);

    // Another employee's password (Salesman A's password while logged in as Salesman A2) -> blocked!
    await expect(
      erpStore.updateShopMoneyAccessRecord(recA.id, { amount: 650 }, SALESMAN_A_2, SALES_A_PASS)
    ).rejects.toThrow(/Incorrect password/i);

    // Admin password while logged in as Salesman A2 -> blocked!
    await expect(
      erpStore.updateShopMoneyAccessRecord(recA.id, { amount: 650 }, SALESMAN_A_2, ADMIN_PASS)
    ).rejects.toThrow(/Incorrect password/i);

    // Logged-in employee's OWN password -> succeeds and records actual employee name!
    const edited = await erpStore.updateShopMoneyAccessRecord(
      recA.id,
      { amount: 650 },
      SALESMAN_A_2,
      SALES_A2_PASS
    );
    expect(edited.amount).toBe(650);
    expect(edited.createdBy).toBe('Alpha Salesman'); // preserved
    expect(edited.editedBy).toBe('Tariq Alpha Staff'); // actual editor, NEVER Admin!

    // Print allowed for own branch salesman
    expect(erpStore.canPrintShopMoneyAccessRecord(edited.id, SALESMAN_A).allowed).toBe(true);
    expect(erpStore.canPrintShopMoneyAccessRecord(edited.id, SALESMAN_A_2).allowed).toBe(true);

    // Mark as Adjusted by own-branch salesman without any mandatory bill number/product/receiver
    const adjusted = await erpStore.adjustShopMoneyAccessRecord(edited.id, '', SALESMAN_A_2);
    expect(adjusted.settlementStatus).toBe('ADJUSTED');
    expect(adjusted.adjustmentReference).toBe('');
    expect(adjusted.adjustedBy).toBe('Tariq Alpha Staff'); // actual adjuster, NEVER Admin!
    expect(adjusted.adjustmentDate).toBe(today);

    // Summary deducts from Pending Excess and adds to Adjusted, keeping record permanently
    const summary = erpStore.getShopMoneyAccessSummaryForBranch(SALESMAN_A);
    expect(summary.totalShopMoneyAccess).toBe(650);
    expect(summary.pendingAmount).toBe(0);
    expect(summary.adjustedAmount).toBe(650);
    expect(summary.totalRecords).toBe(1);

    // Duplicate adjustment strictly blocked
    await expect(
      erpStore.adjustShopMoneyAccessRecord(edited.id, '', SALESMAN_A)
    ).rejects.toThrow(/already marked as ADJUSTED/i);

    // Editing an already-ADJUSTED record strictly blocked even with correct password
    await expect(
      erpStore.updateShopMoneyAccessRecord(edited.id, { amount: 900 }, SALESMAN_A, SALES_A_PASS)
    ).rejects.toThrow(/cannot be edited/i);
  });

  it('strictly blocks cross-branch view, create, edit (even with valid own password), adjust, and print across branches', async () => {
    const today = getQatarTodayYmd();
    const recB = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 900 },
      SALESMAN_B
    );

    expect(() => erpStore.getShopMoneyAccessRecordsForBranch(SALESMAN_A, BRANCH_B.id)).toThrow(/Cross-branch/i);
    expect(() => erpStore.getShopMoneyAccessRecordsForBranch(SALESMAN_A, 'ALL')).toThrow(/assigned branch/i);

    await expect(
      erpStore.createShopMoneyAccessRecord({ date: today, branchId: BRANCH_B.id, amount: 300 }, SALESMAN_A)
    ).rejects.toThrow(/Cross-branch/i);

    // Even with Salesman A's own valid password, editing Branch B's record is blocked!
    await expect(
      erpStore.updateShopMoneyAccessRecord(recB.id, { amount: 999 }, SALESMAN_A, SALES_A_PASS)
    ).rejects.toThrow(/Cross-branch/i);

    await expect(
      erpStore.adjustShopMoneyAccessRecord(recB.id, '', SALESMAN_A)
    ).rejects.toThrow(/Cross-branch/i);

    expect(erpStore.canPrintShopMoneyAccessRecord(recB.id, SALESMAN_A).allowed).toBe(false);
  });

  it('allows Admin to switch branches via branch switcher and manage each branch separately without merging', async () => {
    const today = getQatarTodayYmd();
    await erpStore.createShopMoneyAccessRecord({ date: today, amount: 400 }, SALESMAN_A);
    await erpStore.createShopMoneyAccessRecord({ date: today, amount: 950 }, SALESMAN_B);

    erpStore.activeBranchId = 'ALL';
    erpStore.openedBranchId = null;
    expect(() => erpStore.resolveShopMoneyAccessBranch(ADMIN_USER)).toThrow(/select a specific branch/i);

    erpStore.openBranchWorkspace(BRANCH_A.id, ADMIN_USER.name, ADMIN_USER.role);
    expect(erpStore.getShopMoneyAccessSummaryForBranch(ADMIN_USER).totalShopMoneyAccess).toBe(400);

    erpStore.openBranchWorkspace(BRANCH_B.id, ADMIN_USER.name, ADMIN_USER.role);
    expect(erpStore.getShopMoneyAccessSummaryForBranch(ADMIN_USER).totalShopMoneyAccess).toBe(950);

    // When Admin actually creates/edits, Admin's own name is recorded (and Admin must also supply own password to edit)
    const adminRec = await erpStore.createShopMoneyAccessRecord({ date: today, amount: 250 }, ADMIN_USER);
    expect(adminRec.branchId).toBe(BRANCH_B.id);
    expect(adminRec.createdBy).toBe('Main Admin');

    const adminEdited = await erpStore.updateShopMoneyAccessRecord(
      adminRec.id,
      { amount: 300 },
      ADMIN_USER,
      ADMIN_PASS
    );
    expect(adminEdited.editedBy).toBe('Main Admin');
    expect(erpStore.getShopMoneyAccessSummaryForBranch(ADMIN_USER).totalShopMoneyAccess).toBe(1250);
  });

  it('generates unique sequential invoice numbers per branch and avoids collisions with offline queued operations', async () => {
    const inv1 = erpStore.generateNextShopMoneyAccessInvoiceNumber(BRANCH_A.id, '2026-12-03');
    expect(inv1).toBe('SMA-ALP-2026-001');

    await erpStore.createShopMoneyAccessRecord({ date: '2026-12-03', amount: 100 }, SALESMAN_A);

    erpStore.offlineOperations.push({
      opId: 'op:shop_money_access:sma-offline-2:persist',
      collection: 'shop_money_access',
      docId: 'sma-offline-2',
      actionType: 'persist',
      branchId: BRANCH_A.id,
      payload: {
        id: 'sma-offline-2',
        branchId: BRANCH_A.id,
        invoiceNumber: 'SMA-ALP-2026-002',
      },
      timestamp: new Date().toISOString(),
      status: 'pending',
      attempts: 0,
    });

    const inv3 = erpStore.generateNextShopMoneyAccessInvoiceNumber(BRANCH_A.id, '2026-12-03');
    expect(inv3).toBe('SMA-ALP-2026-003');
    expect(erpStore.generateNextShopMoneyAccessInvoiceNumber(BRANCH_B.id, '2026-12-03')).toBe('SMA-BET-2026-001');
  });

  it('keeps accounting 100% separate from Sales, Purchases, Cashbook, Daily Cash, Stock, Party Transactions, and Recharge', async () => {
    const today = getQatarTodayYmd();
    const salesBefore = erpStore.sales.length;
    const purchasesBefore = erpStore.purchases.length;
    const cashbookBefore = erpStore.cashbook.length;
    const dailyCashBefore = erpStore.dailyCashRecords.length;
    const partyTxBefore = erpStore.partyTransactions.length;
    const driverColBefore = erpStore.driverCollections.length;
    const stockAdjBefore = erpStore.stockAdjustments.length;
    const mobilesBefore = erpStore.mobilePhones.length;

    const created = await erpStore.createShopMoneyAccessRecord({ date: today, amount: 1500 }, SALESMAN_A);
    await erpStore.updateShopMoneyAccessRecord(created.id, { amount: 1600 }, SALESMAN_A, SALES_A_PASS);
    await erpStore.adjustShopMoneyAccessRecord(created.id, '', SALESMAN_A);

    expect(erpStore.sales.length).toBe(salesBefore);
    expect(erpStore.purchases.length).toBe(purchasesBefore);
    expect(erpStore.cashbook.length).toBe(cashbookBefore);
    expect(erpStore.dailyCashRecords.length).toBe(dailyCashBefore);
    expect(erpStore.partyTransactions.length).toBe(partyTxBefore);
    expect(erpStore.driverCollections.length).toBe(driverColBefore);
    expect(erpStore.stockAdjustments.length).toBe(stockAdjBefore);
    expect(erpStore.mobilePhones.length).toBe(mobilesBefore);
  });

  it('preserves strict Firestore schema keys (including editedBy) and verifies rules, blueprint, and server sync guards', () => {
    const sample: ShopMoneyAccessRecord = {
      id: 'sma-strict-1',
      branchId: BRANCH_A.id,
      branchName: BRANCH_A.shopName || BRANCH_A.name,
      invoiceNumber: 'SMA-ALP-2026-001',
      date: '2026-12-03',
      amount: 500,
      receivedBy: '',
      note: '',
      settlementStatus: 'PENDING',
      adjustmentReference: '',
      adjustmentDate: '',
      adjustedBy: '',
      createdBy: 'Alpha Salesman',
      editedBy: '',
      createdAt: '2026-12-03T08:00:00.000Z',
      updatedAt: '2026-12-03T08:00:00.000Z',
    };

    const synced = attachSyncMetadata('shop_money_access', sample, {
      actorUid: 'uid-test',
      actorRole: 'salesman',
      activeBranchId: BRANCH_A.id,
      isAdmin: false,
    }, { isBranchScoped: true });

    expect(Object.keys(synced).sort()).toEqual(Object.keys(sample).sort());

    const rootDir = path.resolve(__dirname, '../../..');
    const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /shop_money_access/{recordId}');
    expect(rules).toContain('canAccessShopMoneyBranch');
    expect(rules).toContain('isShopMoneyNotRevoked()');
    expect(rules).toContain("shopMoneyEmployeeData().role != 'supervisor'");
    expect(rules).toContain("shopMoneyEmployeeData().role != 'driver'");
    expect(rules).toContain("'editedBy'");
    expect(rules).toContain('allow delete: if false;');

    const blueprint = fs.readFileSync(path.join(rootDir, 'firebase-blueprint.json'), 'utf8');
    expect(blueprint).toContain('"ShopMoneyAccessRecord"');
    expect(blueprint).toContain('"editedBy"');

    const serverSrc = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
    expect(serverSrc).toContain("'shop_money_access'");
    expect(serverSrc).toContain("existingRec.settlementStatus === 'ADJUSTED'");

    // UI button deduplication: NO Top Header or Middle Banner Shop Money Excess buttons in App.tsx;
    // ONLY ONE button per Dashboard view (Admin Overview vs Branch Dashboard) in DashboardView.tsx
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
    expect(appSrc).not.toContain('Mobile Quick Shop Money Excess icon button');
    expect(appSrc).not.toContain('Quick Shop Money Excess Button inside Branch Header');
    expect(appSrc).not.toContain("canAccess('shop_money_access') && activeModule !== 'shop_money_access'");

    const dashSrc = fs.readFileSync(path.join(rootDir, 'src/components/DashboardView.tsx'), 'utf8');
    const dashNavMatches = dashSrc.match(/onNavigate\('shop_money_access'\)/g) || [];
    // Exactly 2 mutually exclusive return branches (Admin Overview header + Branch Dashboard header) -> 1 visible button at a time
    expect(dashNavMatches.length).toBe(2);
    expect(dashSrc).not.toContain('onOpenShopMoneyExcess(br.id)');
  });

  it('allows a Salesman with legacy create:false saved permissions to create and save a real entry in their assigned branch without Admin approval', async () => {
    const today = getQatarTodayYmd();
    const legacySalesman: EmployeeUser = {
      ...SALESMAN_A,
      id: 'emp-sma-legacy-sales-a',
      name: 'Legacy Salesman Alpha',
      shopMoneyAccessPermissions: {
        view: true,
        create: false,
        edit: false,
        adjust: false,
        print: true,
      },
    };
    erpStore.employees = [...erpStore.employees, legacySalesman];

    const saved = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 425.5 },
      legacySalesman
    );
    expect(saved.branchId).toBe(BRANCH_A.id);
    expect(saved.amount).toBe(425.5);
    expect(saved.settlementStatus).toBe('PENDING');
    expect(saved.createdBy).toBe('Legacy Salesman Alpha');

    // Cross-branch still strictly blocked for this salesman
    await expect(
      erpStore.createShopMoneyAccessRecord({ date: today, branchId: BRANCH_B.id, amount: 100 }, legacySalesman)
    ).rejects.toThrow(/Cross-branch/i);
  });

  it('automatically enables shop_money_access on ALL future branches created via createBranch with zero manual setup and strict isolation', async () => {
    expect(DEFAULT_BRANCH_MODULES).toContain('shop_money_access');

    // Admin creates a brand-new dynamic future branch passing empty permissions
    const futureBranch = erpStore.createBranch(
      {
        branchCode: 'FUT',
        name: 'Future Mall Branch',
        shopName: 'Future Mall Trading',
        address: 'Lusail Blvd',
        phone: '+97450009999',
        email: 'future@example.com',
        managerName: 'Future Manager',
        username: 'branch.future',
        passwordPlain: 'future#pass123',
        permissions: [],
      },
      ADMIN_USER.name,
      ADMIN_USER.role
    );

    // Module automatically included in branch.permissions without manual code changes
    expect(futureBranch.permissions).toContain('shop_money_access');

    // Create a salesman assigned strictly to this newly created future branch
    const futureSalesPass = 'future#sales9';
    const futureSalesman: EmployeeUser = {
      id: 'emp-sma-future-sales',
      branchId: futureBranch.id,
      username: 'sales.future',
      name: 'Nabil Future Sales',
      role: 'salesman',
      status: 'active',
      passwordHash: hashSecretSync(futureSalesPass),
      allowedModules: ['dashboard', 'sales_billing'],
      createdAt: new Date().toISOString(),
    };
    erpStore.employees = [...erpStore.employees, futureSalesman];

    // Full own-branch permissions granted automatically
    expect(erpStore.getShopMoneyAccessPermissionsForUser(futureSalesman)).toEqual({
      view: true,
      create: true,
      edit: true,
      adjust: true,
      print: true,
    });

    const today = getQatarTodayYmd();
    await erpStore.createShopMoneyAccessRecord({ date: today, amount: 300 }, SALESMAN_A);
    const futureRec = await erpStore.createShopMoneyAccessRecord(
      { date: today, amount: 880 },
      futureSalesman
    );

    expect(futureRec.branchId).toBe(futureBranch.id);
    expect(futureRec.branchName).toBe('Future Mall Trading');
    expect(futureRec.invoiceNumber).toMatch(/^SMA-FUT-\d{4}-001$/);

    // Own-branch password-verified edit & adjust work seamlessly on future branch
    const editedFuture = await erpStore.updateShopMoneyAccessRecord(
      futureRec.id,
      { amount: 920 },
      futureSalesman,
      futureSalesPass
    );
    expect(editedFuture.amount).toBe(920);
    expect(editedFuture.editedBy).toBe('Nabil Future Sales');

    // Cross-branch isolation strictly holds between existing branches and newly created future branch
    expect(erpStore.getShopMoneyAccessRecordsForBranch(futureSalesman).map((r) => r.id)).toEqual([
      futureRec.id,
    ]);
    expect(erpStore.getShopMoneyAccessRecordsForBranch(SALESMAN_A).some((r) => r.id === futureRec.id)).toBe(false);
    expect(() => erpStore.getShopMoneyAccessRecordsForBranch(futureSalesman, BRANCH_A.id)).toThrow(/Cross-branch/i);

    // Admin switches to the brand-new future branch and sees ONLY its isolated totals
    erpStore.openBranchWorkspace(futureBranch.id, ADMIN_USER.name, ADMIN_USER.role);
    const adminFutureSummary = erpStore.getShopMoneyAccessSummaryForBranch(ADMIN_USER);
    expect(adminFutureSummary.branchId).toBe(futureBranch.id);
    expect(adminFutureSummary.totalShopMoneyAccess).toBe(920);
    expect(adminFutureSummary.pendingAmount).toBe(920);
    expect(adminFutureSummary.adjustedAmount).toBe(0);
  });

  it('provides complete 4-language ERP translations (AR RTL, EN, NE, HI) for every Shop Money Excess UI key with clean placeholder interpolation', () => {
    const langIds = UI_LANGUAGES_ORDERED.map((l) => l.id);
    expect(langIds).toEqual(['ar', 'en', 'ne', 'hi']);
    expect(UI_LANGUAGES_ORDERED.find((l) => l.id === 'ar')?.dir).toBe('rtl');
    expect(UI_LANGUAGES_ORDERED.find((l) => l.id === 'en')?.dir).toBe('ltr');
    expect(UI_LANGUAGES_ORDERED.find((l) => l.id === 'ne')?.dir).toBe('ltr');
    expect(UI_LANGUAGES_ORDERED.find((l) => l.id === 'hi')?.dir).toBe('ltr');

    const enKeys = Object.keys(translations.en.shopMoneyExcess) as Array<
      keyof typeof translations.en.shopMoneyExcess
    >;
    expect(enKeys.length).toBeGreaterThan(80);

    const sampleVars = {
      branch: 'Future Mall Trading',
      invoice: 'SMA-FUT-2026-001',
      amount: '920.00',
      status: 'PENDING',
      from: 1,
      to: 5,
      total: 10,
      current: 1,
      count: 5,
      printer: 'Epson TM-U220',
      date: '2026-12-03',
      code: 'FUT',
      time: '10:30 AM',
    };

    for (const lang of langIds) {
      expect(translations[lang].nav.shop_money_access.trim().length).toBeGreaterThan(0);
      expect(Object.keys(translations[lang].shopMoneyExcess).sort()).toEqual([...enKeys].sort());

      for (const key of enKeys) {
        const rendered = translateUi(lang, `shopMoneyExcess.${String(key)}`, sampleVars);
        expect(rendered.trim().length, `Empty translation for ${lang}.shopMoneyExcess.${String(key)}`).toBeGreaterThan(0);
        expect(rendered, `Missing key fallback for ${lang}.shopMoneyExcess.${String(key)}`).not.toBe(
          `shopMoneyExcess.${String(key)}`
        );
        expect(rendered, `Unreplaced token in ${lang}.shopMoneyExcess.${String(key)}`).not.toMatch(/\{[a-zA-Z]+\}/);
      }
    }

    // Confirm Firestore rules enforce strict dynamic branchId isolation + default-branch-role gating
    const rootDir = path.resolve(__dirname, '../../..');
    const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
    expect(rules).toContain('function canAccessShopMoneyBranch(branchId)');
    expect(rules).toContain('function isDefaultShopMoneyBranchRole(role)');
    expect(rules).toContain('isConcreteBranchId(branchId)');
    expect(rules).toContain('activeSessionData().branchId == branchId');
    expect(rules).toContain('shopMoneyEmployeeData().branchId == branchId');
  });

  it('builds complete Print Options documents across all 5 paper sizes (58mm/76mm/80mm/A5/A4), orientation, copies, and 4 languages for both Receipt and Branch Register', async () => {
    const today = getQatarTodayYmd();
    const rec = await erpStore.createShopMoneyAccessRecord({ date: today, amount: 425.5 }, SALESMAN_A);
    const tEn = (key: string, vars?: Record<string, string | number>) => translateUi('en', key, vars);
    const tAr = (key: string, vars?: Record<string, string | number>) => translateUi('ar', key, vars);

    expect(SHOP_MONEY_PAPER_SIZES).toEqual(['58mm', '76mm', '80mm', 'A5', 'A4']);

    for (const size of SHOP_MONEY_PAPER_SIZES) {
      const receiptDoc = buildShopMoneyPrintDocument(
        {
          mode: 'receipt',
          record: rec,
          branchId: BRANCH_A.id,
          branchName: BRANCH_A.shopName || BRANCH_A.name,
          companyName: 'MY ERP SHOP',
        },
        {
          paperSize: size,
          orientation: size === 'A4' ? 'landscape' : 'portrait',
          copies: 2,
          duplicateForBrowserCopies: true,
          dir: 'ltr',
          t: tEn,
          printedAt: '03 Dec 2026',
        }
      );

      expect(receiptDoc.pageCss).toContain(size);
      expect(receiptDoc.bodyHtml).toContain(rec.invoiceNumber);
      expect(receiptDoc.bodyHtml).toContain('425.50');
      expect(receiptDoc.bodyHtml).toContain('Copy 1 of 2');
      expect(receiptDoc.bodyHtml).toContain('Copy 2 of 2');
      expect(receiptDoc.bodyHtml).toContain('sma-copy-break');
    }

    // Native silent print mode must NOT duplicate DOM copies (Electron passes native copies count)
    const silentDoc = buildShopMoneyPrintDocument(
      {
        mode: 'register',
        records: [rec],
        summary: {
          totalShopMoneyAccess: 425.5,
          pendingAmount: 425.5,
          adjustedAmount: 0,
          totalRecords: 1,
        },
        branchId: BRANCH_A.id,
        branchName: BRANCH_A.shopName || BRANCH_A.name,
        companyName: 'MY ERP SHOP',
      },
      {
        paperSize: 'A4',
        orientation: 'landscape',
        copies: 3,
        duplicateForBrowserCopies: false,
        dir: 'rtl',
        t: tAr,
        printedAt: '03 Dec 2026',
      }
    );

    expect(silentDoc.pageCss).toContain('A4 landscape');
    expect(silentDoc.bodyHtml).toContain('dir="rtl"');
    expect(silentDoc.bodyHtml).toContain(rec.invoiceNumber);
    expect(silentDoc.bodyHtml).not.toContain('sma-copy-break');
  });

  it('locks ShopMoneyAccessView into a single-screen desktop viewport with sticky visible Actions and no clipped Save/Adjust buttons', () => {
    const rootDir = path.resolve(__dirname, '../../..');
    const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
    const viewSrc = fs.readFileSync(path.join(rootDir, 'src/components/ShopMoneyAccessView.tsx'), 'utf8');

    expect(appSrc).toMatch(/FULLSCREEN_MODULES[\s\S]*?'shop_money_access'/);
    expect(appSrc).toContain("const isShopMoneyModule = activeModule === 'shop_money_access';");
    expect(appSrc).toContain('(isShopMoneyModule && viewportSize.width >= 768 && viewportSize.height >= 540)');

    expect(viewSrc).toContain('flex-1 min-h-0 flex flex-col gap-2 p-1.5 sm:p-2.5 overflow-y-auto lg:overflow-hidden');
    expect(viewSrc).toContain('flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch lg:overflow-hidden');
    expect(viewSrc).toContain('sticky end-0 z-10');
    expect(viewSrc).toContain('sticky top-0 z-20');
  });
});
