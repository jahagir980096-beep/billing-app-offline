import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { hashSecretSync as hashSecret } from '../security';
import {
  Branch,
  EmployeeUser,
  SalesInvoice,
  PurchaseInvoice,
  AccessoryItem,
} from '../../types/erp';

const ROOT = process.cwd();

const makeBranch = (id: string, name: string, code: string): Branch => ({
  id,
  name,
  branchCode: code,
  address: 'Qatar',
  phone: '+97400000000',
  email: `${code}@erpshop.qa`,
  managerName: 'Manager',
  username: `branch_${code}`,
  passwordHash: hashSecret('branch1234'),
  permissions: ['dashboard', 'sales_billing', 'daily_cash'],
  isActive: true,
  status: 'active',
  createdAt: '2026-12-01T00:00:00.000Z',
});

describe('MY ERP SHOP — 5 High-Priority Bug Fixes Verification', () => {
  const BR_BLUEMAX = 'br-bluemax';
  const BR_MAGIC = 'br-magic';
  const BR_BLOOM = 'br-bloom';

  let adminUser: EmployeeUser;
  let supervisorUser: EmployeeUser;
  let allBranchDriver: EmployeeUser;
  let singleBranchDriver: EmployeeUser;

  beforeEach(() => {
    erpStore.branches = [
      makeBranch(BR_BLUEMAX, 'BLUE MAX-SAHANIYA', '01'),
      makeBranch(BR_MAGIC, 'MAGIC PHONE-SAHANIYA 1', '02'),
      makeBranch(BR_BLOOM, 'BLOOM NEW MAGIC', '03'),
    ];
    erpStore.activeBranchId = 'ALL';
    erpStore.openedBranchId = null;

    adminUser = {
      id: 'emp-admin-1',
      employeeCode: 'EMP-001',
      name: 'Jahagir',
      username: 'jahagir',
      passwordHash: hashSecret('admin1234'),
      role: 'super_admin',
      branchId: '',
      authorizedBranchIds: [],
      allowedModules: ['dashboard', 'daily_cash', 'driver_collection', 'employees'],
      status: 'active',
      sessionVersion: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    supervisorUser = {
      id: 'emp-sup-1',
      employeeCode: 'EMP-010',
      name: 'JAMSED',
      username: 'jamsed',
      passwordHash: hashSecret('sup1234'),
      role: 'supervisor',
      branchId: 'ALL',
      authorizedBranchIds: ['ALL'],
      allowedModules: ['dashboard', 'driver_collection', 'reports'],
      supervisorPermissions: {
        viewAllBranches: true,
        viewBranchCollections: true,
        receiveDriverCash: true,
        approveCashSubmissions: true,
        verifyCashCollections: true,
        receiveWarrantyItems: true,
        manageWarrantyTransfers: true,
        viewCollectionHistory: true,
      },
      status: 'active',
      sessionVersion: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    allBranchDriver = {
      id: 'emp-drv-all',
      employeeCode: 'EMP-012',
      name: 'HAMSA',
      username: 'hamsa',
      passwordHash: hashSecret('drv1234'),
      pin: '1234',
      role: 'driver',
      branchId: 'ALL',
      authorizedBranchIds: ['ALL'],
      allowedModules: ['dashboard', 'driver_collection'],
      status: 'active',
      sessionVersion: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    singleBranchDriver = {
      id: 'emp-drv-single',
      employeeCode: 'EMP-013',
      name: 'Single Branch Driver',
      username: 'single_drv',
      passwordHash: hashSecret('drv5678'),
      pin: '5678',
      role: 'driver',
      branchId: BR_BLUEMAX,
      authorizedBranchIds: [BR_BLUEMAX],
      allowedModules: ['dashboard', 'driver_collection'],
      status: 'active',
      sessionVersion: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    erpStore.employees = [adminUser, supervisorUser, allBranchDriver, singleBranchDriver];
    erpStore.sales = [];
    erpStore.purchases = [];
    erpStore.salesReturns = [];
    erpStore.purchaseReturns = [];
    erpStore.cashbook = [];
    erpStore.dailyCashRecords = [];
    erpStore.serviceJobs = [];
    erpStore.driverCollectionTasks = [];
    erpStore.driverCollections = [];
    erpStore.branchCashCollections = [];
    erpStore.dailyCashVouchers = [];
    erpStore.warrantyCollectionTasks = [];
    erpStore.staffNotifications = [];
    erpStore.mobilePhones = [];
    erpStore.watches = [];
    erpStore.accessories = [];
    erpStore.setSessionScope('super_admin', 'ALL', undefined, true, adminUser.id, adminUser);
  });

  it('Bug 1: Driver Staff Registry uses ACTIVE/INACTIVE (no Off), blocks inactive login & actions, and preserves ID/username/history', async () => {
    const empViewSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/EmployeeManagementView.tsx'),
      'utf8'
    );
    expect(empViewSrc).not.toContain("{isActiveEmp ? t('Off') : t('On')}");
    expect(empViewSrc).toContain('data-erp-driver-status-toggle={emp.id}');

    // Seed an existing collection task for HAMSA
    erpStore.driverCollectionTasks.push({
      id: 'dtk-hist-1',
      taskNumber: 'DCT-2026-0001',
      branchId: BR_MAGIC,
      branchName: 'MAGIC PHONE-SAHANIYA 1',
      invoiceId: 'sale-1',
      invoiceNumber: 'INV-QA-2026-0001',
      customerId: 'party-cash',
      customerName: 'Cash Sale',
      outstandingAmount: 250,
      collectionAmount: 250,
      driverId: allBranchDriver.id,
      driverName: allBranchDriver.name,
      assignedByUserId: adminUser.id,
      assignedByName: adminUser.name,
      assignedAt: '2026-12-14T01:00:00.000Z',
      status: 'assigned',
      auditTrail: [],
      createdAt: '2026-12-14T01:00:00.000Z',
    });

    // Set Driver INACTIVE
    const deactivated = await erpStore.toggleEmployeeStatus(
      allBranchDriver.id,
      'inactive',
      adminUser.name,
      adminUser.role
    );
    expect(deactivated.status).toBe('inactive');
    expect(deactivated.id).toBe(allBranchDriver.id);
    expect(deactivated.employeeCode).toBe('EMP-012');
    expect(deactivated.username).toBe('hamsa');

    // Old collection records remain intact
    expect(erpStore.driverCollectionTasks.some((t) => t.id === 'dtk-hist-1')).toBe(true);

    // Inactive driver cannot perform collection actions
    await expect(
      erpStore.driverCollectAndSubmitTask(
        'dtk-hist-1',
        'collect',
        { collectedCash: 250 },
        deactivated
      )
    ).rejects.toThrow(/Inactive driver accounts/i);

    // Inactive driver cannot verify cash closing collector
    expect(erpStore.verifyCashClosingCollector('driver', 'drv1234', BR_MAGIC, allBranchDriver.id)).toBeNull();

    // Reactivate driver -> ACTIVE again, can perform actions
    const reactivated = await erpStore.toggleEmployeeStatus(
      allBranchDriver.id,
      'active',
      adminUser.name,
      adminUser.role
    );
    expect(reactivated.status).toBe('active');
    expect(erpStore.verifyCashClosingCollector('driver', 'drv1234', BR_MAGIC, allBranchDriver.id)?.id).toBe(
      allBranchDriver.id
    );
    const collected = await erpStore.driverCollectAndSubmitTask(
      'dtk-hist-1',
      'collect',
      { collectedCash: 250 },
      reactivated
    );
    expect(collected.status).toBe('cash_collected');
  });

  it('Bug 2: Driver Portal ALL BRANCHES shows all authorized branches without purging cross-branch tasks, while single-branch drivers stay strictly isolated', () => {
    const portalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/DriverPortalView.tsx'),
      'utf8'
    );
    expect(portalSrc).not.toContain('const br = distinctBranches[0] || erpStore.branches.find');
    expect(portalSrc).toContain('getAuthorizedBranchesForDriver(currentUser)');

    // Seed tasks across all 3 branches for HAMSA
    erpStore.driverCollectionTasks = [
      {
        id: 'dtk-bm',
        taskNumber: 'DCT-2026-0010',
        branchId: BR_BLUEMAX,
        branchName: 'BLUE MAX-SAHANIYA',
        invoiceId: 'inv-bm',
        invoiceNumber: 'INV-BM-1',
        customerId: 'party-cash',
        customerName: 'BM Customer',
        outstandingAmount: 100,
        collectionAmount: 100,
        driverId: allBranchDriver.id,
        driverName: allBranchDriver.name,
        assignedByUserId: adminUser.id,
        assignedByName: adminUser.name,
        assignedAt: '2026-12-14T02:00:00.000Z',
        status: 'assigned',
        auditTrail: [],
        createdAt: '2026-12-14T02:00:00.000Z',
      },
      {
        id: 'dtk-mp',
        taskNumber: 'DCT-2026-0011',
        branchId: BR_MAGIC,
        branchName: 'MAGIC PHONE-SAHANIYA 1',
        invoiceId: 'inv-mp',
        invoiceNumber: 'INV-MP-1',
        customerId: 'party-cash',
        customerName: 'MP Customer',
        outstandingAmount: 350,
        collectionAmount: 350,
        driverId: allBranchDriver.id,
        driverName: allBranchDriver.name,
        assignedByUserId: adminUser.id,
        assignedByName: adminUser.name,
        assignedAt: '2026-12-14T02:05:00.000Z',
        status: 'cash_collected',
        collectedCash: 350,
        auditTrail: [],
        createdAt: '2026-12-14T02:05:00.000Z',
      },
      {
        id: 'dtk-bl',
        taskNumber: 'DCT-2026-0012',
        branchId: BR_BLOOM,
        branchName: 'BLOOM NEW MAGIC',
        invoiceId: 'inv-bl',
        invoiceNumber: 'INV-BL-1',
        customerId: 'party-cash',
        customerName: 'BL Customer',
        outstandingAmount: 500,
        collectionAmount: 500,
        driverId: allBranchDriver.id,
        driverName: allBranchDriver.name,
        assignedByUserId: adminUser.id,
        assignedByName: adminUser.name,
        assignedAt: '2026-12-14T02:10:00.000Z',
        status: 'submitted_to_supervisor',
        collectedCash: 500,
        auditTrail: [],
        createdAt: '2026-12-14T02:10:00.000Z',
      },
    ];

    // Switch session to ALL-branch driver — MUST NOT purge cross-branch tasks!
    erpStore.setSessionScope('driver', 'ALL', ['ALL'], true, allBranchDriver.id, allBranchDriver);
    expect(erpStore.getAuthorizedBranchesForDriver(allBranchDriver).map((b) => b.id)).toEqual([
      BR_BLUEMAX,
      BR_MAGIC,
      BR_BLOOM,
    ]);
    expect(erpStore.driverCollectionTasks).toHaveLength(3);

    // Single-branch driver stays strictly isolated to BLUE MAX only
    expect(erpStore.getAuthorizedBranchesForDriver(singleBranchDriver).map((b) => b.id)).toEqual([BR_BLUEMAX]);
    expect(erpStore.isDriverAuthorizedForBranch(singleBranchDriver, BR_BLUEMAX)).toBe(true);
    expect(erpStore.isDriverAuthorizedForBranch(singleBranchDriver, BR_MAGIC)).toBe(false);
  });

  it('Bug 3: Combined Watch + Mobile Invoice appears in BOTH Watch & Mobile modules with same invoice number, module-sliced items, and zero double-counting', () => {
    const combinedSale: SalesInvoice = {
      id: 'sale-combined-22',
      branchId: BR_MAGIC,
      invoiceNumber: 'INV-QA-2026-0022',
      saleDate: '2026-12-14',
      saleTime: '04:30:40',
      type: 'watch',
      category: 'watch',
      customerId: 'party-cash',
      customerName: 'Cash Sale',
      items: [
        {
          itemId: 'wat-portive-1',
          itemType: 'watch',
          recordCategory: 'watch',
          nameEn: 'WATCH PORTIVE 01',
          quantity: 2,
          unitPrice: 50,
          discount: 0,
          total: 100,
        },
        {
          itemId: 'mob-redmi-13c',
          itemType: 'mobile',
          recordCategory: 'mobile',
          nameEn: 'Redmi 13C 5G (4GB / 128GB)',
          imei1: '5452454',
          quantity: 1,
          unitPrice: 400,
          discount: 0,
          total: 400,
        },
      ],
      subtotal: 500,
      discount: 0,
      tax: 0,
      grandTotal: 500,
      paymentMethod: 'cash',
      paidAmount: 500,
      balance: 0,
      status: 'posted',
      isFinalized: true,
      employeeName: 'Usman',
      createdBy: 'Usman',
      createdAt: '2026-12-14T01:30:40.000Z',
    };
    erpStore.sales = [combinedSale];

    // Appears in BOTH Watch and Mobile modules with identical invoiceNumber
    const watchHistory = erpStore.getSalesByCategory('watch', BR_MAGIC);
    const mobileHistory = erpStore.getSalesByCategory('mobile', BR_MAGIC);
    expect(watchHistory.map((s) => s.invoiceNumber)).toEqual(['INV-QA-2026-0022']);
    expect(mobileHistory.map((s) => s.invoiceNumber)).toEqual(['INV-QA-2026-0022']);
    expect(erpStore.sales).toHaveLength(1); // Zero duplicate invoices

    // Watch slice shows ONLY Watch item (100), Mobile slice shows ONLY Mobile item (400)
    const watchSlice = erpStore.getSaleCategorySlice(combinedSale, 'watch');
    expect(watchSlice.isCombined).toBe(true);
    expect(watchSlice.matchingItems.map((i) => i.nameEn)).toEqual(['WATCH PORTIVE 01']);
    expect(watchSlice.matchingTotal).toBe(100);
    expect(watchSlice.fullTotal).toBe(500);

    const mobileSlice = erpStore.getSaleCategorySlice(combinedSale, 'mobile');
    expect(mobileSlice.isCombined).toBe(true);
    expect(mobileSlice.matchingItems.map((i) => i.nameEn)).toEqual(['Redmi 13C 5G (4GB / 128GB)']);
    expect(mobileSlice.matchingTotal).toBe(400);
    expect(mobileSlice.fullTotal).toBe(500);

    // Cash summary has ZERO double counting across categories
    const allSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'all');
    const watchSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'watch');
    const mobileSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'mobile');
    expect(allSummary.cashSales).toBe(500);
    expect(watchSummary.cashSales).toBe(100);
    expect(mobileSummary.cashSales).toBe(400);
  });

  it('Bug 4: QAR 20 General Accessory Cash Purchase does NOT deduct from Mobile Repairing cash, while Overall Cash deducts QAR 20 strictly once', () => {
    const genAcc: AccessoryItem = {
      id: 'acc-charger-1',
      branchId: BR_MAGIC,
      nameEn: 'Fast Charger USB-C',
      category: 'Charger',
      brand: 'Generic',
      minStockAlert: 2,
      recordCategory: 'general_accessories',
      sku: 'CHG-001',
      barcode: '14009901',
      stock: 10,
      purchasePrice: 20,
      sellingPrice: 35,
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const repairPart: AccessoryItem = {
      id: 'acc-lcd-1',
      branchId: BR_MAGIC,
      nameEn: 'Samsung A14 LCD Screen',
      category: 'Mobile Repairing Spare Parts',
      brand: 'Samsung',
      minStockAlert: 1,
      recordCategory: 'repairing',
      sku: 'LCD-001',
      barcode: '14009902',
      stock: 5,
      purchasePrice: 35,
      sellingPrice: 90,
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    erpStore.accessories = [genAcc, repairPart];

    // Mobile Cash Sale 1100 + Watch Cash Sale 100
    erpStore.sales = [
      {
        id: 'sale-mob-1',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-M-1',
        saleDate: '2026-12-14',
        type: 'mobile',
        category: 'mobile',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'm1', itemType: 'mobile', recordCategory: 'mobile', nameEn: 'Phone', quantity: 1, unitPrice: 1100, discount: 0, total: 1100 }],
        subtotal: 1100,
        discount: 0,
        tax: 0,
        grandTotal: 1100,
        paymentMethod: 'cash',
        paidAmount: 1100,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
      {
        id: 'sale-wat-1',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-W-1',
        saleDate: '2026-12-14',
        type: 'watch',
        category: 'watch',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'w1', itemType: 'watch', recordCategory: 'watch', nameEn: 'Watch', quantity: 1, unitPrice: 100, discount: 0, total: 100 }],
        subtotal: 100,
        discount: 0,
        tax: 0,
        grandTotal: 100,
        paymentMethod: 'cash',
        paidAmount: 100,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T06:10:00.000Z',
      },
    ];

    // QAR 20 Cash Purchase of General Accessory (type === 'accessory', NOT repairing!)
    const cashPur20: PurchaseInvoice = {
      id: 'pur-20',
      branchId: BR_MAGIC,
      invoiceNumber: 'PUR-2026-0020',
      purchaseDate: '2026-12-14',
      type: 'accessory',
      category: 'general_accessories',
      partyId: 'sup-1',
      partyName: 'Local Cash Supplier',
      isFinalized: true,
      employeeName: 'Usman',
      items: [
        {
          itemId: genAcc.id,
          itemType: 'accessory',
          recordCategory: 'general_accessories',
          nameEn: 'Fast Charger USB-C',
          quantity: 1,
          unitPrice: 20,
          unitCost: 20,
          discount: 0,
          total: 20,
        },
      ],
      subtotal: 20,
      discount: 0,
      tax: 0,
      totalAmount: 20,
      paymentMethod: 'cash',
      paidAmount: 20,
      balance: 0,
      status: 'posted',
      createdBy: 'Usman',
      createdAt: '2026-12-14T06:20:00.000Z',
    };
    erpStore.purchases = [cashPur20];

    const repSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'repairing');
    const mobSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'mobile');
    const watSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'watch');
    const allSummary = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'all');

    // Mobile Repairing MUST be 0.00 (NEVER -20.00!)
    expect(repSummary.cashPurchasesOnly).toBe(0);
    expect(repSummary.expectedClosingCash).toBe(0);
    // Mobile & Watch untouched
    expect(mobSummary.cashPurchasesOnly).toBe(0);
    expect(mobSummary.expectedClosingCash).toBe(1100);
    expect(watSummary.cashPurchasesOnly).toBe(0);
    expect(watSummary.expectedClosingCash).toBe(100);
    // Overall Cash deducts QAR 20 strictly once: 1100 + 100 - 20 = 1180
    expect(allSummary.cashPurchasesOnly).toBe(20);
    expect(allSummary.expectedClosingCash).toBe(1180);

    // Now add a genuine Mobile Repairing spare part Cash Purchase of QAR 35
    erpStore.purchases.push({
      id: 'pur-35-rep',
      branchId: BR_MAGIC,
      invoiceNumber: 'PUR-2026-0021',
      purchaseDate: '2026-12-14',
      type: 'accessory',
      category: 'repairing',
      partyId: 'sup-1',
      partyName: 'Spare Parts Supplier',
      isFinalized: true,
      employeeName: 'Usman',
      items: [
        {
          itemId: repairPart.id,
          itemType: 'accessory',
          recordCategory: 'repairing',
          nameEn: 'Samsung A14 LCD Screen',
          quantity: 1,
          unitPrice: 35,
          unitCost: 35,
          discount: 0,
          total: 35,
        },
      ],
      subtotal: 35,
      discount: 0,
      tax: 0,
      totalAmount: 35,
      paymentMethod: 'cash',
      paidAmount: 35,
      balance: 0,
      status: 'posted',
      createdBy: 'Usman',
      createdAt: '2026-12-14T06:30:00.000Z',
    });

    const repSummary2 = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'repairing');
    const allSummary2 = erpStore.computeLiveCashSummary('2026-12-14', 0, BR_MAGIC, '2026-12-14', 'all');
    expect(repSummary2.cashPurchasesOnly).toBe(35);
    expect(repSummary2.expectedClosingCash).toBe(-35);
    expect(allSummary2.cashPurchasesOnly).toBe(55);
    expect(allSummary2.expectedClosingCash).toBe(1145);
  });

  it('Bug 5: Shift Cash Closing sends rich Driver Portal Notification, auto-creates deduplicated Pending Collection Task, and confirms cleanly without duplicate cashbook entry', async () => {
    // Seed QAR 1180 cash sale in MAGIC PHONE
    erpStore.sales = [
      {
        id: 'sale-shift-1',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-S-1',
        saleDate: '2026-12-14',
        type: 'mobile',
        category: 'mobile',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'm1', itemType: 'mobile', recordCategory: 'mobile', nameEn: 'Phone', quantity: 1, unitPrice: 1180, discount: 0, total: 1180 }],
        subtotal: 1180,
        discount: 0,
        tax: 0,
        grandTotal: 1180,
        paymentMethod: 'cash',
        paidAmount: 1180,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
    ];

    erpStore.openedBranchId = BR_MAGIC;
    const closed = erpStore.closeShiftCategoryCash({
      branchId: BR_MAGIC,
      date: '2026-12-14',
      closingCategory: 'all',
      shiftSlot: 'shift_1',
      openingCash: 0,
      actualCountedCash: 1180,
      collectorRole: 'driver',
      collectorUserId: allBranchDriver.id,
      passwordOrPin: 'drv1234',
      operatorName: 'Usman',
      operatorRole: 'salesman',
    });

    // 1. Authorized driver receives rich notification with Branch, Employee, Closing Date, Shift, Cash Amount
    const driverNotifs = erpStore.getNotificationsForUser(allBranchDriver);
    expect(driverNotifs).toHaveLength(1);
    const notif = driverNotifs[0];
    expect(notif.branchName).toBe('MAGIC PHONE-SAHANIYA 1');
    expect(notif.employeeName).toBe('Usman');
    expect(notif.amount).toBe(1180);
    expect(notif.metaItems?.some((m) => m.label === 'Branch' && m.value === 'MAGIC PHONE-SAHANIYA 1')).toBe(true);
    expect(notif.metaItems?.some((m) => m.label === 'Employee' && m.value === 'Usman')).toBe(true);
    expect(notif.metaItems?.some((m) => m.label === 'Closing Date' && m.value === '2026-12-14')).toBe(true);
    expect(notif.metaItems?.some((m) => m.label === 'Shift' && m.value.includes('Shift 1'))).toBe(true);
    expect(notif.metaItems?.some((m) => m.label === 'Cash Amount' && m.value === 'QAR 1180.00')).toBe(true);

    // 2. Unauthorized single-branch driver (BLUE MAX only) does NOT see MAGIC PHONE notification
    expect(erpStore.getNotificationsForUser(singleBranchDriver)).toHaveLength(0);

    // 3. Pending DriverCollectionTask auto-created (no duplicates)
    const tasks = erpStore.driverCollectionTasks.filter((t) => t.invoiceId === closed.id);
    expect(tasks).toHaveLength(1);
    const task = tasks[0];
    expect(task.status).toBe('assigned');
    expect(task.driverId).toBe(allBranchDriver.id);
    expect(task.collectionAmount).toBe(1180);

    // 4. Driver collects -> submits to Supervisor -> Supervisor confirms
    const collected = await erpStore.driverCollectAndSubmitTask(
      task.id,
      'collect',
      { collectedCash: 1180 },
      allBranchDriver
    );
    expect(collected.status).toBe('cash_collected');

    const submitted = await erpStore.driverCollectAndSubmitTask(
      task.id,
      'submit',
      {},
      allBranchDriver
    );
    expect(submitted.status).toBe('submitted_to_supervisor');

    const cashbookBeforeConfirm = erpStore.cashbook.length;
    const confirmed = await erpStore.supervisorConfirmDriverTask(
      task.id,
      'confirm',
      { physicalCashReceived: 1180 },
      supervisorUser
    );
    expect(confirmed.status).toBe('challan_approved');
    expect(closed.ownerApprovalStatus).toBe('approved');
    // Zero duplicate cash_in cashbook entry for Shift Cash Closing handover!
    expect(erpStore.cashbook.length).toBe(cashbookBeforeConfirm);
  });

  it('Audit Regression: Strict driver isolation on closing collector, notification targetRecordId approval, and double-cancel branch voucher reissue', async () => {
    // 1. Single-branch driver (BLUE MAX only) MUST NOT verify closing collector for MAGIC PHONE
    expect(erpStore.verifyCashClosingCollector('driver', 'drv5678', BR_MAGIC)).toBeNull();
    expect(erpStore.verifyCashClosingCollector('driver', 'drv5678', BR_MAGIC, singleBranchDriver.id)).toBeNull();
    expect(erpStore.verifyCashClosingCollector('driver', 'drv5678', BR_BLUEMAX, singleBranchDriver.id)?.id).toBe(
      singleBranchDriver.id
    );

    // Misconfigured single-branch driver with non-existent branch MUST return [] (never leak all branches!)
    const orphanDriver: EmployeeUser = {
      ...singleBranchDriver,
      id: 'emp-drv-orphan',
      branchId: 'br-deleted-999',
      authorizedBranchIds: ['br-deleted-999'],
      branchAccessMode: 'single',
    };
    expect(erpStore.getAuthorizedBranchesForDriver(orphanDriver)).toEqual([]);

    // 2. Shift Cash Closing notification keeps targetRecordId === daily_cash.id so Owner Approve works via NotificationBell
    erpStore.sales = [
      {
        id: 'sale-audit-1',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-AUD-1',
        saleDate: '2026-12-14',
        type: 'mobile',
        category: 'mobile',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'm1', itemType: 'mobile', recordCategory: 'mobile', nameEn: 'Phone', quantity: 1, unitPrice: 500, discount: 0, total: 500 }],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'cash',
        paidAmount: 500,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
    ];
    erpStore.openedBranchId = BR_MAGIC;
    const closed = erpStore.closeShiftCategoryCash({
      branchId: BR_MAGIC,
      date: '2026-12-14',
      closingCategory: 'all',
      shiftSlot: 'shift_1',
      openingCash: 0,
      actualCountedCash: 500,
      collectorRole: 'driver',
      collectorUserId: allBranchDriver.id,
      passwordOrPin: 'drv1234',
      operatorName: 'Usman',
      operatorRole: 'salesman',
    });
    const closingNotif = erpStore.staffNotifications.find((n) => n.type === 'daily_cash_closing');
    expect(closingNotif?.targetRecordId).toBe(closed.id);
    if (closingNotif && closingNotif.actionStatus === 'pending') {
      const msg = await erpStore.executeNotificationAction(closingNotif.id, 'accept', adminUser);
      expect(msg).toMatch(/Approved Closing/i);
      expect(closed.ownerApprovalStatus).toBe('approved');
    }

    // 3. Double-cancel + 3rd reissue of Branch Closing Voucher creates distinct deterministic IDs without collision
    const col = erpStore.branchCashCollections.find((c) => c.id === closed.driverCollectionId)!;
    expect(col).toBeTruthy();
    erpStore.driverRecordBranchCashCollection({
      collectionId: col.id,
      driverUser: allBranchDriver,
      receivedAmount: 500,
      remarks: 'Collected',
    });
    erpStore.driverSubmitBranchCashHandover({
      collectionId: col.id,
      driverUser: allBranchDriver,
      supervisorId: supervisorUser.id,
      supervisorName: supervisorUser.name,
    });
    const recv = erpStore.supervisorReceiveBranchCashOnly({
      collectionId: col.id,
      supervisorUser,
      actualCashReceived: 500,
      remarks: 'Received',
    });
    expect(recv.receiveEntry.receiveRefNumber).toMatch(/^SRV-/);

    const v1 = erpStore.createBranchClosingCashVoucher({
      branchId: BR_MAGIC,
      supervisorUser,
      paymentMode: 'cash',
    }).voucher;
    erpStore.cancelDailyCashVoucherStrict({
      voucherId: v1.id,
      confirmationWord: 'CANCEL',
      password: 'sup1234',
      actorUser: supervisorUser,
      reason: 'First correction',
    });

    const v2 = erpStore.createBranchClosingCashVoucher({
      branchId: BR_MAGIC,
      supervisorUser,
      paymentMode: 'cash',
    }).voucher;
    expect(v2.id).not.toBe(v1.id);
    erpStore.cancelDailyCashVoucherStrict({
      voucherId: v2.id,
      confirmationWord: 'CANCEL',
      password: 'sup1234',
      actorUser: supervisorUser,
      reason: 'Second correction',
    });

    const v3 = erpStore.createBranchClosingCashVoucher({
      branchId: BR_MAGIC,
      supervisorUser,
      paymentMode: 'cash',
    }).voucher;
    expect(v3.id).not.toBe(v1.id);
    expect(v3.id).not.toBe(v2.id);
    expect(v3.approvalStatus).not.toBe('cancelled');
  });

  it('Cash Closing Accounting: ATM/Card Net QAR 682 (Gross 700) NEVER leaks into Credit/Udhar or Other Payment Transactions, while true Credit/Udhar and Bank Transfer stay exact', () => {
    const today = '2026-12-14';
    // 1. ATM/Card sale: Gross 700, Fee+Service = 18 -> Net 682 (plus its cashbook card cash_in entry!)
    erpStore.sales = [
      {
        id: 'sale-atm-700',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-ATM-700',
        saleDate: today,
        type: 'mobile',
        category: 'mobile',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'm1', itemType: 'mobile', recordCategory: 'mobile', nameEn: 'Phone', quantity: 1, unitPrice: 700, discount: 0, total: 700 }],
        subtotal: 700,
        discount: 0,
        tax: 0,
        grandTotal: 700,
        paymentMethod: 'card',
        paidAmount: 700,
        cardGrossAmount: 700,
        cardFeePercent: 2.5,
        cardFeeAmount: 17.5,
        cardServiceChargeAmount: 0.5,
        cardNetAmount: 682,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T07:00:00.000Z',
      },
      {
        id: 'sale-bank-300',
        branchId: BR_MAGIC,
        invoiceNumber: 'INV-BNK-300',
        saleDate: today,
        type: 'watch',
        category: 'watch',
        customerId: 'party-cash',
        customerName: 'Cash Sale',
        items: [{ itemId: 'w1', itemType: 'watch', recordCategory: 'watch', nameEn: 'Watch', quantity: 1, unitPrice: 300, discount: 0, total: 300 }],
        subtotal: 300,
        discount: 0,
        tax: 0,
        grandTotal: 300,
        paymentMethod: 'bank_transfer',
        paidAmount: 300,
        balance: 0,
        status: 'posted',
        isFinalized: true,
        employeeName: 'Usman',
        createdBy: 'Usman',
        createdAt: '2026-12-14T07:10:00.000Z',
      },
    ];
    erpStore.cashbook = [
      {
        id: 'cb-atm-682',
        branchId: BR_MAGIC,
        voucherNumber: 'CB-ATM-1',
        type: 'cash_in',
        category: 'sale',
        amount: 682,
        paymentMethod: 'card',
        referenceId: 'sale-atm-700',
        referenceType: 'sale',
        partyName: 'Cash Sale',
        description: 'Card Sale INV-ATM-700 -> Shop Net 682.00',
        date: today,
        createdBy: 'Usman',
        createdAt: '2026-12-14T07:00:00.000Z',
      },
      {
        id: 'cb-bank-300',
        branchId: BR_MAGIC,
        voucherNumber: 'CB-BNK-1',
        type: 'cash_in',
        category: 'sale',
        amount: 300,
        paymentMethod: 'bank_transfer',
        referenceId: 'sale-bank-300',
        referenceType: 'sale',
        partyName: 'Cash Sale',
        description: 'Bank Sale INV-BNK-300',
        date: today,
        createdBy: 'Usman',
        createdAt: '2026-12-14T07:10:00.000Z',
      },
    ];

    const summary = erpStore.computeLiveCashSummary(today, 0, BR_MAGIC, today, 'all');
    expect(summary.cardSalesTotal).toBe(700);
    expect(summary.cardSalesNet).toBe(682);
    expect(summary.bankSalesTotal).toBe(300);
    // ATM/Card MUST NOT leak into creditSalesTotal OR otherPaymentTransactions, and bank sale MUST NOT double-count!
    expect(summary.creditSalesTotal).toBe(0);
    expect(summary.otherPaymentTransactions).toBe(300);

    // Add a real Credit / Udhar sale of QAR 250 -> ONLY QAR 250 appears in creditSalesTotal
    erpStore.sales.push({
      id: 'sale-credit-250',
      branchId: BR_MAGIC,
      invoiceNumber: 'INV-CRD-250',
      saleDate: today,
      type: 'mobile',
      category: 'mobile',
      customerId: 'party-udhar-1',
      customerName: 'Ali Udhar',
      items: [{ itemId: 'm2', itemType: 'mobile', recordCategory: 'mobile', nameEn: 'Phone 2', quantity: 1, unitPrice: 250, discount: 0, total: 250 }],
      subtotal: 250,
      discount: 0,
      tax: 0,
      grandTotal: 250,
      paymentMethod: 'credit',
      paidAmount: 0,
      balance: 250,
      status: 'posted',
      isFinalized: true,
      employeeName: 'Usman',
      createdBy: 'Usman',
      createdAt: '2026-12-14T07:20:00.000Z',
    });
    const summaryWithCredit = erpStore.computeLiveCashSummary(today, 0, BR_MAGIC, today, 'all');
    expect(summaryWithCredit.creditSalesTotal).toBe(250);
    expect(summaryWithCredit.cardSalesNet).toBe(682);
  });
});
