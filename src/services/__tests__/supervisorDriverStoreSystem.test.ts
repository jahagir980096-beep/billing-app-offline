import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { getAdminRolePortalsSummary } from '../adminPortalAnalytics';
import { hashSecretSync } from '../security';
import {
  amountToEnglishWordsQar,
  buildBranchStockCheckRows,
  buildBranchWiseCashReceiveLedgers,
  buildEpsonTmU220VoucherText,
  buildFallbackDailyCashRecordFromCollection,
  buildZebraVoucherZpl,
  canUserAccessBranch,
  computeDriverCashMetrics,
  computeStoreLedger,
  computeStoreSettlementPreview,
  generateNextReceiptBookNumber,
  getQatarDateTimeParts,
  resolveClosingPaymentBreakdown,
  resolveUserBranchScope,
  resolveVoucherSerialNumber,
  splitQarRiyalsDirhams,
} from '../supervisorDriverStoreService';
import {
  buildEpsonTmU220VoucherEscPosBytes,
  escapeVoucherHtml,
  sanitizeVoucherImageUrl,
} from '../../components/OfficialCashVoucherModal';
import { PORTAL_TRANSLATIONS, translatePortal, translatePortalText, type PortalTranslationKey } from '../../i18n/portalTranslations';
import type { Branch, EmployeeUser } from '../../types/erp';

function makeBranch(id: string, name: string, code: string): Branch {
  return {
    id,
    name,
    branchCode: code,
    shopName: `${name} Trading W.L.L`,
    shopNameAr: 'ماجيك فون للتجارة',
    phone: '+974 31598532',
    email: `${code.toLowerCase()}@myerpshop.qa`,
    managerName: 'Branch Manager',
    username: code.toLowerCase(),
    passwordHash: hashSecretSync('Branch@123'),
    address: 'Doha, Qatar',
    status: 'active',
    isActive: true,
    permissions: ['dashboard', 'daily_cash'],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeUser(overrides: Partial<EmployeeUser> & { rawPassword?: string }): EmployeeUser {
  const { rawPassword, ...rest } = overrides;
  return {
    id: rest.id || 'u-test',
    employeeCode: rest.employeeCode || 'EMP-001',
    username: rest.username || 'test.user',
    name: rest.name || 'Test User',
    role: rest.role || 'salesman',
    branchId: rest.branchId || 'br-magic',
    status: 'active',
    canEditSellingPrice: true,
    canEditCostPrice: false,
    allowedModules: ['dashboard', 'daily_cash'],
    passwordHash: hashSecretSync(rawPassword || 'Pass@1234'),
    createdAt: '2026-01-01T00:00:00.000Z',
    ...rest,
  };
}

describe('MY ERP SHOP — Complete Supervisor, Driver & Store Management System (Part 22 Audit Suite)', () => {
  const b1 = makeBranch('br-magic', 'Magic Phone', 'BR-MP');
  const b2 = makeBranch('br-bluemax', 'Blue Max', 'BR-BM');
  const b3 = makeBranch('br-newmagic', 'New Magic Point', 'BR-NM');

  const salesmanB1 = makeUser({
    id: 'sal-b1',
    name: 'Ahmed Ali',
    role: 'salesman',
    branchId: b1.id,
    rawPassword: 'Sales@123',
  });

  const driverAll = makeUser({
    id: 'drv-all',
    name: 'Jahangir Driver',
    role: 'driver',
    branchId: 'ALL',
    branchAccessMode: 'all',
    authorizedBranchIds: [b1.id, b2.id, b3.id],
    driverPermissions: {
      collectCash: true,
      submitHandover: true,
      viewAllAssignedBranches: true,
      viewReports: true,
      printReceipts: true,
    },
    rawPassword: 'Driver@123',
  });

  const driverMulti = makeUser({
    id: 'drv-multi',
    name: 'Multi Branch Driver',
    role: 'driver',
    branchId: b1.id,
    branchAccessMode: 'multiple',
    authorizedBranchIds: [b1.id, b2.id],
    rawPassword: 'Driver@123',
  });

  const driverSingle = makeUser({
    id: 'drv-single',
    name: 'Single Branch Driver',
    role: 'driver',
    branchId: b1.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [b1.id],
    rawPassword: 'Driver@123',
  });

  const supAll = makeUser({
    id: 'sup-all',
    name: 'Supervisor All',
    role: 'supervisor',
    branchId: 'ALL',
    branchAccessMode: 'all',
    authorizedBranchIds: [b1.id, b2.id, b3.id],
    supervisorPermissions: {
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
    },
    rawPassword: 'Super@123',
  });

  const supMulti = makeUser({
    id: 'sup-multi',
    name: 'Supervisor Two Branches',
    role: 'supervisor',
    branchId: b1.id,
    branchAccessMode: 'multiple',
    authorizedBranchIds: [b1.id, b2.id],
    supervisorPermissions: {
      viewAllBranches: false,
      viewBranchCollections: true,
      receiveDriverCash: true,
      verifyCashCollections: true,
      approveCashSubmissions: true,
      receiveWarrantyItems: true,
      manageWarrantyTransfers: true,
      viewCollectionHistory: true,
    },
    rawPassword: 'Super@123',
  });

  const supSingle = makeUser({
    id: 'sup-single',
    name: 'Supervisor One Branch',
    role: 'supervisor',
    branchId: b1.id,
    branchAccessMode: 'single',
    authorizedBranchIds: [b1.id],
    rawPassword: 'Super@123',
  });

  beforeEach(() => {
    erpStore.branches = [b1, b2, b3];
    erpStore.employees = [salesmanB1, driverAll, driverMulti, driverSingle, supAll, supMulti, supSingle];
    erpStore.dailyCashRecords = [];
    erpStore.branchCashCollections = [];
    erpStore.dailyCashVouchers = [];
    erpStore.storeAccounts = [];
    erpStore.storePayments = [];
    erpStore.storePurchaseBills = [];
    erpStore.storeSettlements = [];
    erpStore.portalActivityLogs = [];
    erpStore.staffNotifications = [];
    erpStore.mobilePhones = [];
    erpStore.watches = [];
    erpStore.accessories = [];
    erpStore.sales = [];
    erpStore.stockCheckSessions = [];
  });

  describe('1. Admin Branch Permission Management (Single / Multiple / All) & Branch Isolation', () => {
    it('enforces All, Multiple, and Single branch access for Supervisor and Driver accurately', () => {
      const sAll = resolveUserBranchScope(supAll, erpStore.branches);
      expect(sAll.mode).toBe('all');
      expect(sAll.canSelectAll).toBe(true);
      expect(sAll.allowedBranchIds).toEqual([b1.id, b2.id, b3.id]);
      expect(erpStore.getLockedBranchIdForUser(supAll)).toBeNull();
      expect(erpStore.getAuthorizedBranches(supAll).map((b) => b.id)).toEqual([b1.id, b2.id, b3.id]);

      const sMulti = resolveUserBranchScope(supMulti, erpStore.branches);
      expect(sMulti.mode).toBe('multiple');
      expect(sMulti.canSelectAll).toBe(true);
      expect(sMulti.allowedBranchIds).toEqual([b1.id, b2.id]);
      expect(canUserAccessBranch(supMulti, b2.id, erpStore.branches)).toBe(true);
      expect(canUserAccessBranch(supMulti, b3.id, erpStore.branches)).toBe(false);

      const sSingle = resolveUserBranchScope(supSingle, erpStore.branches);
      expect(sSingle.mode).toBe('single');
      expect(sSingle.canSelectAll).toBe(false);
      expect(sSingle.allowedBranchIds).toEqual([b1.id]);
      expect(erpStore.getLockedBranchIdForUser(supSingle)).toBe(b1.id);
      expect(canUserAccessBranch(supSingle, b2.id, erpStore.branches)).toBe(false);

      const dAll = resolveUserBranchScope(driverAll, erpStore.branches);
      expect(dAll.mode).toBe('all');
      expect(dAll.allowedBranchIds).toHaveLength(3);

      const dMulti = resolveUserBranchScope(driverMulti, erpStore.branches);
      expect(dMulti.mode).toBe('multiple');
      expect(dMulti.allowedBranchIds).toEqual([b1.id, b2.id]);
      expect(canUserAccessBranch(driverMulti, b3.id, erpStore.branches)).toBe(false);

      const dSingle = resolveUserBranchScope(driverSingle, erpStore.branches);
      expect(dSingle.mode).toBe('single');
      expect(dSingle.allowedBranchIds).toEqual([b1.id]);
      expect(canUserAccessBranch(driverSingle, b2.id, erpStore.branches)).toBe(false);
    });

    it('keeps standard salesman strictly locked to a single branch with zero regression', () => {
      const salesScope = resolveUserBranchScope(salesmanB1, erpStore.branches);
      expect(salesScope.mode).toBe('single');
      expect(salesScope.allowedBranchIds).toEqual([b1.id]);
      expect(erpStore.getLockedBranchIdForUser(salesmanB1)).toBe(b1.id);
      expect(canUserAccessBranch(salesmanB1, b2.id, erpStore.branches)).toBe(false);
    });
  });

  describe('2. End-to-End Cash Flow: Salesman Closing -> Notifications -> Driver Partial/Full Collection -> Supervisor Confirm -> Auto Voucher', () => {
    it('runs complete lifecycle with partial collection, discrepancy validation, and duplicate voucher prevention', () => {
      const todayYmd = getQatarDateTimeParts().date;

      // Step 1: Salesman opens & closes Daily Cash on Magic Phone branch (QAR 5,000)
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift open', b1.id, 'all', 'shift_1', todayYmd);
      const closed = erpStore.closeDailyCash(opened.id, 5000, 'Evening closing', salesmanB1.name, salesmanB1.role);

      expect(closed.closingRefNumber).toMatch(/^CC-\d{4}-\d{4}$/);
      expect(closed.driverCollectionId).toBeTruthy();
      expect(erpStore.branchCashCollections).toHaveLength(1);

      const col = erpStore.branchCashCollections[0];
      expect(col.closingAmount).toBe(5000);
      expect(col.remainingPendingAmount).toBe(5000);
      expect(col.status).toBe('pending_collection');

      // Real-time notification emitted to Drivers & Supervisors
      const driverNotifs = erpStore.getNotificationsForUser(driverAll);
      expect(driverNotifs.some((n) => n.branchId === b1.id && n.title.includes('Daily Cash Closing Ready'))).toBe(true);
      const supNotifs = erpStore.getNotificationsForUser(supAll);
      expect(supNotifs.some((n) => n.branchId === b1.id && n.title.includes('Daily Cash Closing Ready'))).toBe(true);

      // Unauthorized driver (assigned only to b3) cannot collect from b1
      const driverB3Only = makeUser({
        id: 'drv-b3',
        role: 'driver',
        branchId: b3.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b3.id],
      });
      expect(() =>
        erpStore.driverRecordBranchCashCollection({
          collectionId: col.id,
          receivedAmount: 1000,
          driverUser: driverB3Only,
        })
      ).toThrow(/Access Denied/i);

      // Step 2: Driver Partial Collection (QAR 4,000 received -> QAR 1,000 remains pending)
      const afterPartial = erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 4000,
        remarks: 'First partial pickup',
        driverUser: driverAll,
      });
      expect(afterPartial.status).toBe('partial_collected');
      expect(afterPartial.driverReceivedAmount).toBe(4000);
      expect(afterPartial.remainingPendingAmount).toBe(1000);
      expect(afterPartial.partialCollections).toHaveLength(1);
      expect(afterPartial.collectionRefNumber).toMatch(/^DCR-\d{4}-\d{4}$/);

      // Driver metrics reflect QAR 1,000 pending and QAR 4,000 cash in hand
      const midMetrics = computeDriverCashMetrics(erpStore.branchCashCollections, [], todayYmd);
      expect(midMetrics.pendingCollectionAmount).toBe(1000);
      expect(midMetrics.cashInHandAmount).toBe(4000);

      // Step 3: Driver collects remaining QAR 1,000 -> status becomes driver_received
      const afterFull = erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 1000,
        remarks: 'Remaining balance collected',
        driverUser: driverAll,
      });
      expect(afterFull.status).toBe('driver_received');
      expect(afterFull.driverReceivedAmount).toBe(5000);
      expect(afterFull.remainingPendingAmount).toBe(0);
      expect(afterFull.partialCollections).toHaveLength(2);

      // Step 4: Driver submits handover to Supervisor
      const afterHandover = erpStore.driverSubmitBranchCashHandover({
        collectionId: col.id,
        supervisorId: supAll.id,
        notes: 'Handing over QAR 5,000 cash',
        driverUser: driverAll,
      });
      expect(afterHandover.status).toBe('handover_pending');

      // Step 5: Supervisor mismatch without reason MUST fail
      expect(() =>
        erpStore.supervisorConfirmBranchCashHandover({
          collectionId: col.id,
          actualCashReceived: 4900,
          supervisorUser: supAll,
        })
      ).toThrow(/Mandatory reason/i);

      // Step 6: Supervisor confirms exact QAR 5,000 -> Automatic Cash Receipt Voucher generated
      const { collection: confirmedCol, voucher } = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 5000,
        paymentMode: 'cash',
        remarks: 'Counted & verified',
        supervisorUser: supAll,
      });

      expect(confirmedCol.status).toBe('completed');
      expect(confirmedCol.voucherNumber).toBe(voucher.voucherNumber);
      expect(voucher.voucherNumber).toMatch(/^CV-\d{4}-\d{4}$/);
      expect(voucher.receiptBookNumber).toBeTruthy();
      expect(voucher.supervisorReceivedAmount).toBe(5000);
      expect(voucher.remainingAmount).toBe(0);
      expect(erpStore.dailyCashVouchers).toHaveLength(1);

      // Step 7: Calling confirm again MUST NOT create a duplicate voucher
      const secondCall = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 5000,
        supervisorUser: supAll,
      });
      expect(secondCall.voucher.id).toBe(voucher.id);
      expect(erpStore.dailyCashVouchers).toHaveLength(1);
    });
  });

  describe('3. Edit Password Security (Part 5) & Strict CANCEL Security (Part 6)', () => {
    it('enforces logged-in user password for edit with old/new history and strict CANCEL without deleting record', () => {
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift open', b1.id);
      erpStore.closeDailyCash(opened.id, 2500, 'Close', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections[0];
      erpStore.driverRecordBranchCashCollection({ collectionId: col.id, receivedAmount: 2500, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: col.id, supervisorId: supAll.id, driverUser: driverAll });
      const { voucher } = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 2500,
        supervisorUser: supAll,
      });

      // Wrong password rejected
      expect(() =>
        erpStore.editDailyCashVoucherWithPassword({
          voucherId: voucher.id,
          password: 'WrongPassword!',
          actorUser: supAll,
          reason: 'Update remarks',
          updates: { remarks: 'Updated note' },
        })
      ).toThrow(/Invalid password/i);

      // Correct logged-in user password succeeds & logs old/new diff + timestamp
      const edited = erpStore.editDailyCashVoucherWithPassword({
        voucherId: voucher.id,
        password: 'Super@123',
        actorUser: supAll,
        reason: 'Corrected settlement note',
        updates: { remarks: 'Verified cash bag #12' },
      });
      expect(edited.remarks).toBe('Verified cash bag #12');
      expect(edited.editHistory).toHaveLength(1);
      expect(edited.editHistory[0].editedByName).toBe(supAll.name);
      expect(edited.editHistory[0].fieldChanges.some((c) => c.field === 'Remarks' && c.newValue === 'Verified cash bag #12')).toBe(true);

      // Strict CANCEL rejects lowercase "cancel" or wrong password
      expect(() =>
        erpStore.cancelDailyCashVoucherStrict({
          voucherId: voucher.id,
          confirmationWord: 'cancel',
          reason: 'Duplicate entry',
          password: 'Super@123',
          actorUser: supAll,
        })
      ).toThrow(/CANCEL/);

      expect(() =>
        erpStore.cancelDailyCashVoucherStrict({
          voucherId: voucher.id,
          confirmationWord: 'CANCEL',
          reason: 'Duplicate entry',
          password: 'BadPassword',
          actorUser: supAll,
        })
      ).toThrow(/Password verification failed/i);

      // Valid strict CANCEL marks status CANCELLED, preserves record (no hard delete), reverses collection link
      const cancelled = erpStore.cancelDailyCashVoucherStrict({
        voucherId: voucher.id,
        confirmationWord: 'CANCEL',
        reason: 'Counted wrong bundle',
        password: 'Super@123',
        actorUser: supAll,
      });
      expect(cancelled.approvalStatus).toBe('cancelled');
      expect(cancelled.cancelInfo?.confirmationWord).toBe('CANCEL');
      expect(cancelled.cancelInfo?.reason).toBe('Counted wrong bundle');
      expect(erpStore.dailyCashVouchers.some((v) => v.id === voucher.id)).toBe(true);
      expect(col.status).toBe('handover_pending');
      expect(col.voucherId).toBeUndefined();
    });
  });

  describe('4. Store Account, Store Payments, Purchase Bills, Store Ledger & Weekly/Monthly Settlement (Zero Auto-Adjust)', () => {
    it('keeps Driver/Supervisor Cash separate from Store Payable and blocks unremarked receipt discrepancies', () => {
      const storeAcc = erpStore.createStoreAccount({
        storeName: 'Magic Phone Wholesale Store',
        branchId: 'ALL',
        openingBalance: 10000,
        isMainStore: true,
        actorUser: supAll,
      });

      // Driver collects QAR 5,000 & Supervisor receives QAR 5,000 — MUST NOT reduce Store Payable!
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift', b1.id, 'all', 'shift_1', '2026-12-10');
      erpStore.closeDailyCash(opened.id, 5000, 'Daily close', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections[0];
      erpStore.driverRecordBranchCashCollection({ collectionId: col.id, receivedAmount: 5000, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: col.id, supervisorId: supAll.id, driverUser: driverAll });
      erpStore.supervisorConfirmBranchCashHandover({ collectionId: col.id, actualCashReceived: 5000, supervisorUser: supAll });

      // Record Purchase Bill of QAR 8,000
      const bill = erpStore.recordStorePurchaseBill({
        storeAccountId: storeAcc.id,
        branchId: b1.id,
        invoiceNumber: 'INV-ST-1001',
        purchaseDate: '2026-12-10',
        items: [{ productName: 'iPhone 16 Pro Case', quantity: 100, unitPrice: 80 }],
        actorUser: supAll,
      });
      expect(bill.billAmount).toBe(8000);

      // Before any Store Payment: Payable = Opening (10,000) + Purchases (8,000) - Store Payments (0) = 18,000
      const ledgerBeforePay = computeStoreLedger(storeAcc, erpStore.storePurchaseBills, erpStore.storePayments);
      expect(ledgerBeforePay.totalPurchaseBills).toBe(8000);
      expect(ledgerBeforePay.totalActualStorePayments).toBe(0);
      expect(ledgerBeforePay.remainingPayable).toBe(18000);

      // Record Actual Store Payment of QAR 6,000
      const pay = erpStore.recordStorePaymentEntry({
        storeAccountId: storeAcc.id,
        branchId: b1.id,
        paymentDate: '2026-12-12',
        amount: 6000,
        paymentMethod: 'cash',
        receiptNumber: 'STR-551',
        actorUser: supAll,
      });
      expect(pay.paymentNumber).toMatch(/^STP-\d{4}-\d{4}$/);

      // After Store Payment: Payable = 10,000 + 8,000 - 6,000 = 12,000
      const ledgerAfterPay = computeStoreLedger(storeAcc, erpStore.storePurchaseBills, erpStore.storePayments);
      expect(ledgerAfterPay.totalActualStorePayments).toBe(6000);
      expect(ledgerAfterPay.remainingPayable).toBe(12000);

      // Weekly Settlement Preview detects discrepancy when Store Receipt says QAR 5,500 vs Actual Store Payment QAR 6,000
      const preview = computeStoreSettlementPreview({
        storeAccount: storeAcc,
        periodStart: '2026-12-08',
        periodEnd: '2026-12-14',
        branchCollections: erpStore.branchCashCollections,
        vouchers: erpStore.dailyCashVouchers,
        purchaseBills: erpStore.storePurchaseBills,
        storePayments: erpStore.storePayments,
        storeReceiptAmount: 5500,
      });
      expect(preview.actualStorePayments).toBe(6000);
      expect(preview.receiptDifference).toBe(-500);
      expect(preview.hasDiscrepancy).toBe(true);

      // Saving settlement with discrepancy WITHOUT remarks MUST throw (zero silent auto-adjustment)
      expect(() =>
        erpStore.saveStoreSettlementRecord({
          periodType: 'weekly',
          storeAccountId: storeAcc.id,
          branchId: b1.id,
          periodStart: '2026-12-08',
          periodEnd: '2026-12-14',
          openingBalance: preview.openingBalance,
          periodCashCollection: preview.periodCashCollection,
          supervisorReceivedCash: preview.supervisorReceivedCash,
          actualStorePayments: preview.actualStorePayments,
          periodPurchaseBills: preview.periodPurchaseBills,
          previousOutstanding: preview.previousOutstanding,
          currentOutstanding: preview.currentOutstanding,
          storeReceiptNumber: 'SR-901',
          storeReceiptAmount: 5500,
          receiptDifference: preview.receiptDifference,
          voucherNumbers: preview.voucherNumbers,
          actorUser: supAll,
        })
      ).toThrow(/Auto-adjustment is disabled/i);

      // Saving with explicit discrepancy remarks succeeds and flags status='discrepancy'
      const savedSettlement = erpStore.saveStoreSettlementRecord({
        periodType: 'weekly',
        storeAccountId: storeAcc.id,
        branchId: b1.id,
        periodStart: '2026-12-08',
        periodEnd: '2026-12-14',
        openingBalance: preview.openingBalance,
        periodCashCollection: preview.periodCashCollection,
        supervisorReceivedCash: preview.supervisorReceivedCash,
        actualStorePayments: preview.actualStorePayments,
        periodPurchaseBills: preview.periodPurchaseBills,
        previousOutstanding: preview.previousOutstanding,
        currentOutstanding: preview.currentOutstanding,
        storeReceiptNumber: 'SR-901',
        storeReceiptAmount: 5500,
        receiptDifference: preview.receiptDifference,
        differenceRemarks: 'QAR 500 pending receipt verification with Main Store cashier',
        voucherNumbers: preview.voucherNumbers,
        actorUser: supAll,
      });
      expect(savedSettlement.status).toBe('discrepancy');
      expect(savedSettlement.settlementNumber).toMatch(/^STL-W-\d{4}-\d{4}$/);
    });
  });

  describe('5. Branch Stock Checking Isolation & Multi-Printer Voucher Formats (Epson TM-U220 / Zebra GC420t / Bilingual)', () => {
    it('scopes Branch Stock Checking strictly to authorized branches and generates valid Epson/Zebra/Amount-in-Words outputs', () => {
      erpStore.accessories = [
        { id: 'acc-1', branchId: b1.id, nameEn: 'AirPods Pro', itemCode: 'AP-01', barcode: '1001', category: 'Audio', stock: 2, minStockAlert: 5, purchasePrice: 400, sellingPrice: 550 } as any,
        { id: 'acc-2', branchId: b2.id, nameEn: 'MagSafe Charger', itemCode: 'MS-02', barcode: '1002', category: 'Chargers', stock: 10, minStockAlert: 3, purchasePrice: 90, sellingPrice: 150 } as any,
        { id: 'acc-3', branchId: b3.id, nameEn: 'Secret B3 Item', itemCode: 'B3-99', barcode: '1003', category: 'Cases', stock: 50, minStockAlert: 5, purchasePrice: 20, sellingPrice: 50 } as any,
      ];

      // Supervisor authorized for b1 & b2 ONLY cannot see b3 stock!
      const rows = buildBranchStockCheckRows({
        branches: erpStore.branches,
        allowedBranchIds: [b1.id, b2.id],
        isAllMode: false,
        selectedBranchFilter: 'ALL',
        mobiles: [],
        watches: [],
        accessories: erpStore.accessories,
        sales: [],
        stockCheckSessions: [],
      });
      expect(rows).toHaveLength(2);
      expect(rows.some((r) => r.branchId === b3.id)).toBe(false);
      expect(rows.find((r) => r.id === 'acc_acc-1')?.isLowStock).toBe(true);
      expect(rows.find((r) => r.id === 'acc_acc-2')?.isLowStock).toBe(false);

      // Currency words & Riyal/Dirham split
      expect(splitQarRiyalsDirhams(5250.75)).toEqual({ riyals: '5,250', dirhams: '75' });
      expect(amountToEnglishWordsQar(5000)).toBe('Five Thousand Qatari Riyals Only');
      expect(amountToEnglishWordsQar(125.5)).toBe('One Hundred Twenty Five Qatari Riyals and Fifty Dirhams Only');

      // Epson TM-U220 Direct Text-Only & Zebra GC420t 52x25mm ZPL
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift', b1.id);
      erpStore.closeDailyCash(opened.id, 5000, 'Close', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections[0];
      erpStore.driverRecordBranchCashCollection({ collectionId: col.id, receivedAmount: 5000, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: col.id, supervisorId: supAll.id, driverUser: driverAll });
      const { voucher } = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 5000,
        supervisorUser: supAll,
      });

      const epsonText = buildEpsonTmU220VoucherText(voucher, erpStore.settings);
      expect(epsonText).toContain('CASH RECEIPT VOUCHER');
      expect(epsonText).toContain(voucher.voucherNumber);
      expect(epsonText).toContain('QAR 5000.00');

      const zpl = buildZebraVoucherZpl(voucher);
      expect(zpl).toContain('^XA');
      expect(zpl).toContain('^PW416');
      expect(zpl).toContain('^LL200');
      expect(zpl).toContain('^BCN');
      expect(zpl).toContain(voucher.voucherNumber);
      expect(zpl).toContain('^XZ');
    });
  });

  describe('6. Phase 2 Audit Fix: 5,000 QAR Closing -> 4,000 Partial Handover -> 1,000 Remaining Collection -> Full Reversal', () => {
    it('preserves remaining 1,000 QAR after confirming 4,000 QAR partial handover, allows 2nd collection, and prevents duplicate vouchers', () => {
      const todayYmd = getQatarDateTimeParts().date;

      // 1. Branch closes 5,000 QAR
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift 1', b1.id, 'all', 'shift_1', todayYmd);
      const closed = erpStore.closeDailyCash(opened.id, 5000, 'Daily closing 5000', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections[0];
      expect(col.closingAmount).toBe(5000);
      expect(col.remainingPendingAmount).toBe(5000);

      // 2. Driver collects first partial 4,000 QAR and submits handover for 4,000 QAR
      erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 4000,
        remarks: 'First partial 4000',
        driverUser: driverAll,
      });
      const submitted1 = erpStore.driverSubmitBranchCashHandover({
        collectionId: col.id,
        supervisorId: supAll.id,
        notes: 'Handing over partial 4000',
        driverUser: driverAll,
      });
      expect(submitted1.status).toBe('handover_pending');
      expect(submitted1.pendingHandoverAmount).toBe(4000);
      expect(submitted1.remainingPendingAmount).toBe(1000);
      expect(submitted1.activeHandoverBatchId).toBeTruthy();

      // Even while partial batch is handover_pending, Driver KPI must STILL show 1,000 QAR remaining pending!
      const metricsDuringPartialHandover = computeDriverCashMetrics(erpStore.branchCashCollections, [], todayYmd);
      expect(metricsDuringPartialHandover.pendingCollectionAmount).toBe(1000);

      // 3. Supervisor confirms first 4,000 QAR handover
      const batch1Id = submitted1.activeHandoverBatchId!;
      const confirm1 = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 4000,
        paymentMode: 'cash',
        remarks: 'Confirmed first partial 4000',
        supervisorUser: supAll,
      });
      expect(confirm1.voucher.id).toContain(batch1Id);
      expect(confirm1.voucher.supervisorReceivedAmount).toBe(4000);
      expect(confirm1.voucher.remainingAmount).toBe(1000);
      expect(confirm1.collection.supervisorReceivedAmount).toBe(4000);
      expect(confirm1.collection.remainingPendingAmount).toBe(1000);
      expect(confirm1.collection.status).toBe('partial_collected');
      expect(confirm1.collection.voucherIds).toEqual([confirm1.voucher.id]);

      // Linked Daily Cash reflects 4,000 collected & partial_collected status
      const dcAfterFirst = erpStore.dailyCashRecords.find((d) => d.id === closed.id);
      expect(dcAfterFirst?.totalCashCollected).toBe(4000);
      expect(dcAfterFirst?.driverCollectionStatus).toBe('partial_collected');

      // 4. Multi-device / offline retry idempotency: confirming same batch again returns exact same voucher, zero duplicates
      const duplicateAttempt = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 4000,
        handoverBatchId: batch1Id,
        supervisorUser: supAll,
      });
      expect(duplicateAttempt.voucher.id).toBe(confirm1.voucher.id);
      expect(erpStore.dailyCashVouchers).toHaveLength(1);

      // 5. Driver collects remaining 1,000 QAR from branch and submits 2nd handover
      const afterSecondCollect = erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 1000,
        remarks: 'Final 1000 collected',
        driverUser: driverAll,
      });
      expect(afterSecondCollect.driverReceivedAmount).toBe(5000);
      expect(afterSecondCollect.remainingPendingAmount).toBe(0);
      expect(afterSecondCollect.status).toBe('driver_received');

      const submitted2 = erpStore.driverSubmitBranchCashHandover({
        collectionId: col.id,
        supervisorId: supAll.id,
        notes: 'Handing over final 1000',
        driverUser: driverAll,
      });
      expect(submitted2.pendingHandoverAmount).toBe(1000);

      // 6. Supervisor confirms final 1,000 QAR -> status becomes completed with 2 distinct vouchers
      const confirm2 = erpStore.supervisorConfirmBranchCashHandover({
        collectionId: col.id,
        actualCashReceived: 1000,
        paymentMode: 'cash',
        remarks: 'Final 1000 verified',
        supervisorUser: supAll,
      });
      expect(confirm2.collection.status).toBe('completed');
      expect(confirm2.collection.supervisorReceivedAmount).toBe(5000);
      expect(confirm2.collection.remainingPendingAmount).toBe(0);
      expect(confirm2.collection.voucherIds).toEqual([confirm1.voucher.id, confirm2.voucher.id]);
      expect(erpStore.dailyCashVouchers).toHaveLength(2);
      expect(erpStore.dailyCashRecords.find((d) => d.id === closed.id)?.totalCashCollected).toBe(5000);
      expect(erpStore.dailyCashRecords.find((d) => d.id === closed.id)?.driverCollectionStatus).toBe('completed');

      // 7. Strict CANCEL on Voucher #2 reverses collection + daily_cash balances cleanly
      const cancelledV2 = erpStore.cancelDailyCashVoucherStrict({
        voucherId: confirm2.voucher.id,
        confirmationWord: 'CANCEL',
        reason: 'Re-counting final 1000 bundle',
        password: 'Super@123',
        actorUser: supAll,
      });
      expect(cancelledV2.approvalStatus).toBe('cancelled');
      expect(col.supervisorReceivedAmount).toBe(4000);
      expect(col.voucherIds).toEqual([confirm1.voucher.id]);
      expect(col.voucherId).toBe(confirm1.voucher.id);
      expect(col.status).toBe('handover_pending');
      expect(col.pendingHandoverAmount).toBe(1000);
      expect(erpStore.dailyCashRecords.find((d) => d.id === closed.id)?.totalCashCollected).toBe(4000);
      expect(erpStore.dailyCashRecords.find((d) => d.id === closed.id)?.driverCollectionStatus).toBe('handover_pending');
    });

    it('reconciles StorePurchaseBill.paidAmount accurately in Store Ledger & Settlement without double-counting and reverses on CANCEL', () => {
      const storeAcc = erpStore.createStoreAccount({
        storeName: 'Doha Central Wholesale',
        branchId: 'ALL',
        openingBalance: 10000,
        actorUser: supAll,
      });

      // Bill of 8,000 QAR with 2,000 QAR paid at purchase
      const bill = erpStore.recordStorePurchaseBill({
        storeAccountId: storeAcc.id,
        branchId: b1.id,
        invoiceNumber: 'INV-PAID-2000',
        purchaseDate: '2026-12-12',
        items: [{ productName: 'Samsung S25 Screen', quantity: 40, unitPrice: 200 }],
        paidAmount: 2000,
        actorUser: supAll,
      });
      expect(bill.billAmount).toBe(8000);
      expect(bill.paidAmount).toBe(2000);
      expect(bill.remainingBalance).toBe(6000);

      // Ledger: Opening 10,000 + Purchase 8,000 - Bill Paid 2,000 = 16,000 Payable
      const ledger1 = computeStoreLedger(storeAcc, erpStore.storePurchaseBills, erpStore.storePayments);
      expect(ledger1.totalPurchaseBills).toBe(8000);
      expect(ledger1.totalActualStorePayments).toBe(2000);
      expect(ledger1.remainingPayable).toBe(16000);

      const preview1 = computeStoreSettlementPreview({
        storeAccount: storeAcc,
        periodStart: '2026-12-08',
        periodEnd: '2026-12-14',
        branchCollections: [],
        vouchers: [],
        purchaseBills: erpStore.storePurchaseBills,
        storePayments: erpStore.storePayments,
      });
      expect(preview1.actualStorePayments).toBe(2000);
      expect(preview1.currentOutstanding).toBe(16000);

      // Cancelling the purchase bill reverses both billAmount and paidAmount cleanly
      erpStore.cancelStorePurchaseBillStrict({
        billId: bill.id,
        confirmationWord: 'CANCEL',
        reason: 'Wrong supplier invoice entered',
        password: 'Super@123',
        actorUser: supAll,
      });
      const ledgerAfterCancel = computeStoreLedger(storeAcc, erpStore.storePurchaseBills, erpStore.storePayments);
      expect(ledgerAfterCancel.totalPurchaseBills).toBe(0);
      expect(ledgerAfterCancel.totalActualStorePayments).toBe(0);
      expect(ledgerAfterCancel.remainingPayable).toBe(10000);
    });
  });

  describe('7. Phase 1 & 3 Audit Fix: Firestore Security Rules, Branch Query Scoping & Offline/LAN Sync Verification', () => {
    const repoRoot = process.cwd();
    const rulesSrc = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');
    const storeSrc = fs.readFileSync(path.join(repoRoot, 'src/services/erpStore.ts'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(repoRoot, 'server.ts'), 'utf8');

    it('enforces server-verified active_sessions, anti-self-escalation on users, supervisor-only cash confirmation, and branch isolation in firestore.rules', () => {
      // Session verification against /users/{userId}
      expect(rulesSrc).toContain('function isVerifiedNonAdminSessionDoc(data)');
      expect(rulesSrc).toContain('isVerifiedNonAdminSessionDoc(data)');
      // Non-admin user self-privilege-escalation block
      expect(rulesSrc).toContain("'branchAccessMode'");
      expect(rulesSrc).toContain("'authorizedBranchIds'");
      expect(rulesSrc).toContain("'supervisorPermissions'");
      expect(rulesSrc).toContain("'driverPermissions'");
      // Supervisor-only confirmation protection on branch_cash_collections
      expect(rulesSrc).toContain('function isSupervisorProtectedCashCollectionMutation()');
      expect(rulesSrc).toContain('(!isSupervisorProtectedCashCollectionMutation() || isSupervisorOrAdminActor())');
      // Store collections branch access + immutable branchId
      expect(rulesSrc).toContain('function canWritePortalBranchOrAll(branchId)');
      expect(rulesSrc).toContain('incoming().branchId == existing().branchId');
      // Core ERP collections enforce branch isolation
      for (const coreCol of ['sales', 'purchases', 'daily_cash', 'cashbook', 'mobile_inventory', 'watch_inventory', 'accessory_inventory']) {
        expect(rulesSrc).toMatch(new RegExp(`match /${coreCol}/\\{[a-zA-Z0-9_]+\\}`));
      }
      expect(rulesSrc).toContain('canAccessPortalBranch(existing().branchId)');
    });

    it('registers all 7 portal collections in erpStore.ts branchScopedCollections, boundedHistoryCollections, and server.ts ALLOWED_SYNC_COLLECTIONS', () => {
      const sevenCols = [
        'branch_cash_collections',
        'daily_cash_vouchers',
        'store_accounts',
        'store_payments',
        'store_purchase_bills',
        'store_settlements',
        'portal_activity_logs',
      ];
      for (const col of sevenCols) {
        expect(storeSrc).toContain(`'${col}'`);
        expect(serverSrc).toContain(`'${col}'`);
      }
      // portal_activity_logs must be in CREATE_ONLY_COLLECTIONS & SILENT_PERSIST_COLLECTIONS
      const createOnlyMatch = storeSrc.match(/CREATE_ONLY_COLLECTIONS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
      expect(createOnlyMatch?.[1]).toContain("'portal_activity_logs'");
      const silentPersistMatch = storeSrc.match(/SILENT_PERSIST_COLLECTIONS\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
      expect(silentPersistMatch?.[1]).toContain("'portal_activity_logs'");
      const branchScopedMatch = storeSrc.match(/branchScopedCollections\s*=\s*new Set\(\[([\s\S]*?)\]\)/);
      for (const col of sevenCols) {
        expect(branchScopedMatch?.[1]).toContain(`'${col}'`);
      }
    });
  });

  describe('8. Phase 4 & 5 Audit Fix: Voucher HTML XSS Safety, A4 Landscape, Real Epson/Zebra Wiring, 4-Language Translations, Logout & Navigation', () => {
    const repoRoot = process.cwd();
    const modalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OfficialCashVoucherModal.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    const supSrc = fs.readFileSync(path.join(repoRoot, 'src/components/SupervisorStorePortalView.tsx'), 'utf8');
    const drvSrc = fs.readFileSync(path.join(repoRoot, 'src/components/DriverPortalView.tsx'), 'utf8');

    it('escapes HTML/XSS payloads, sanitizes logo URLs, enforces A4 landscape, and wires real Epson TM-U220 & Zebra GC420t engines', () => {
      expect(escapeVoucherHtml('<script>alert("xss")</script> & "test"')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &quot;test&quot;',
      );
      expect(sanitizeVoucherImageUrl('javascript:alert(1)')).toBe('');
      expect(sanitizeVoucherImageUrl('https://example.com/logo.png')).toBe('https://example.com/logo.png');
      expect(sanitizeVoucherImageUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');

      const escPos = buildEpsonTmU220VoucherEscPosBytes('CASH RECEIPT VOUCHER\nQAR 5000.00');
      expect(escPos[0]).toBe(0x1b);
      expect(escPos[1]).toBe(0x40);
      expect(escPos[escPos.length - 4]).toBe(0x1d);
      expect(escPos[escPos.length - 3]).toBe(0x56);

      expect(modalSrc).toContain('@page { size: A4 landscape; margin: 10mm; }');
      expect(modalSrc).toContain('dispatchEpsonTmU220EscPos');
      expect(modalSrc).toContain('zebraPrinterTransport.sendRawZpl');
      expect(modalSrc).toContain('JsBarcode');
    });

    it('provides genuine 4-language translations (EN/AR/HI/NE), clean Firestore session logout, Back/Forward navigation, and preserves F2-F11', () => {
      const keys = Object.keys(PORTAL_TRANSLATIONS.en) as PortalTranslationKey[];
      expect(keys.length).toBeGreaterThanOrEqual(40);
      for (const k of keys) {
        expect(translatePortal('en', k).trim().length).toBeGreaterThan(0);
        expect(translatePortal('ar', k).trim().length).toBeGreaterThan(0);
        expect(translatePortal('hi', k).trim().length).toBeGreaterThan(0);
        expect(translatePortal('ne', k).trim().length).toBeGreaterThan(0);
      }
      // Verify Arabic, Hindi, Nepali actually translate portal titles instead of falling back to English
      expect(translatePortal('ar', 'sup_portal_title')).not.toBe(translatePortal('en', 'sup_portal_title'));
      expect(translatePortal('hi', 'sup_portal_title')).not.toBe(translatePortal('en', 'sup_portal_title'));
      expect(translatePortal('ne', 'sup_portal_title')).not.toBe(translatePortal('en', 'sup_portal_title'));
      expect(translatePortal('ar', 'drv_portal_title')).not.toBe(translatePortal('en', 'drv_portal_title'));
      expect(translatePortal('hi', 'drv_portal_title')).not.toBe(translatePortal('en', 'drv_portal_title'));
      expect(translatePortal('ne', 'drv_portal_title')).not.toBe(translatePortal('en', 'drv_portal_title'));

      // Logout clears Firestore active session (consolidated in handleRequestLogout and passed to both Driver & Supervisor portals)
      const logoutClearCount = (appSrc.match(/erpStore\.clearActiveFirestoreSession\(\)/g) || []).length;
      expect(logoutClearCount).toBeGreaterThanOrEqual(2);
      expect(appSrc).toContain('onLogout={handleRequestLogout}');

      // Back & Forward navigation wired in both portals
      expect(supSrc).toContain('handleNavBack');
      expect(supSrc).toContain('handleNavForward');
      expect(drvSrc).toContain('handleNavBack');
      expect(drvSrc).toContain('handleNavForward');

      // Full-page UI phrases genuinely translate into Arabic, Hindi, and Nepali (not left in English)
      const uiSamples = [
        'Total Sales',
        'Cash Closing',
        'Driver Collected',
        'Store Balance',
        'Quick Actions',
        'Pending Collection',
        'Cash in Hand',
        'Confirm Collection',
        'pending_collection',
        'completed',
      ];
      for (const sample of uiSamples) {
        const ar = translatePortalText('ar', sample);
        const hi = translatePortalText('hi', sample);
        const ne = translatePortalText('ne', sample);
        expect(ar).not.toBe(sample);
        expect(hi).not.toBe(sample);
        expect(ne).not.toBe(sample);
        expect(ar).not.toBe(hi);
        expect(ar).not.toBe(ne);
      }

      // Zero-lag mobile drawer scroll-lock (overflow:hidden, no position:fixed reflow) and GPU slide-in in both portals
      for (const src of [supSrc, drvSrc]) {
        expect(src).toContain("bodyEl.style.overflow = 'hidden'");
        expect(src).toContain("bodyEl.style.overscrollBehavior = 'none'");
        expect(src).not.toContain("bodyEl.style.position = 'fixed'");
        expect(src).toContain('transform-gpu');
        expect(src).toContain('touch-none');
        expect(src).toContain('overscroll-contain');
        expect(src).toContain('translatePortalText');
      }
      expect(appSrc).toContain('touch-none lg:hidden');
    });

    it('syncs closeShiftCategoryCash to branch_cash_collections, portal_activity_logs, ToastContainer, and auto-reconciles missed closings without duplicates', () => {
      const todayYmd = getQatarDateTimeParts().date;
      const adminUser = makeUser({
        id: 'adm-1',
        name: 'Owner Admin',
        role: 'super_admin',
        branchId: 'ALL',
        rawPassword: 'Admin@123',
      });
      erpStore.employees = [...erpStore.employees, adminUser];

      const closed = erpStore.closeShiftCategoryCash({
        branchId: b1.id,
        date: todayYmd,
        closingCategory: 'all',
        shiftSlot: 'full_day',
        openingCash: 0,
        actualCountedCash: 3500,
        discrepancyReason: 'Verified evening cash',
        collectorRole: 'driver',
        collectorUserId: driverAll.id,
        passwordOrPin: 'Driver@123',
        operatorName: salesmanB1.name,
        operatorRole: salesmanB1.role,
      });

      // Deterministic collection ID linked immediately
      expect(closed.driverCollectionId).toBe(`bcc-${closed.id}`);
      expect(erpStore.branchCashCollections.some((c) => c.id === `bcc-${closed.id}` && c.closingAmount === 3500)).toBe(true);

      // Portal activity log recorded for Supervisor real-time feed
      expect(erpStore.portalActivityLogs.some((a) => a.eventType === 'daily_cash_closing' && a.branchId === b1.id)).toBe(true);

      // Real-time notification relevant to All/Multi/Single authorized users & blocked for unauthorized branch
      const notif = erpStore.staffNotifications.find((n) => n.type === 'daily_cash_closing' && n.branchId === b1.id);
      expect(notif).toBeTruthy();
      expect(erpStore.isNotificationRelevantToUser(notif!, adminUser)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, supAll)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, supMulti)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, supSingle)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, driverAll)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, driverMulti)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(notif!, driverSingle)).toBe(true);

      const supOnlyB3 = makeUser({
        id: 'sup-b3',
        name: 'Supervisor B3 Only',
        role: 'supervisor',
        branchId: b3.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b3.id],
      });
      expect(erpStore.isNotificationRelevantToUser(notif!, supOnlyB3)).toBe(false);

      // Self-healing reconciliation: simulate a daily_cash record closed before branch_cash_collections synced
      erpStore.branchCashCollections = [];
      const createdFirst = erpStore.reconcileClosedDailyCashCollections([b1.id], false);
      expect(createdFirst).toBe(1);
      expect(erpStore.branchCashCollections).toHaveLength(1);
      expect(erpStore.branchCashCollections[0].id).toBe(`bcc-${closed.id}`);

      // Second reconciliation must be strictly idempotent (zero duplicates)
      const createdSecond = erpStore.reconcileClosedDailyCashCollections([b1.id], false);
      expect(createdSecond).toBe(0);
      expect(erpStore.branchCashCollections).toHaveLength(1);

      // ToastContainer mounted in both portals and delegates to 3-mode relevance check
      const toastSrc = fs.readFileSync(path.join(repoRoot, 'src/components/ToastContainer.tsx'), 'utf8');
      expect(toastSrc).toContain('erpStore.isNotificationRelevantToUser');
      expect(toastSrc).toContain("erp:action-toast");
      const toastMountsInApp = (appSrc.match(/<ToastContainer\b/g) || []).length;
      expect(toastMountsInApp).toBeGreaterThanOrEqual(4);
    });

    it('resolves complete Cash/ATM/DP/Credit/Total Sales closing breakdown and wires CashClosingPrintModal & Hindi/Nepali switching in both portals and Settings', () => {
      const todayYmd = getQatarDateTimeParts().date;
      const nowIso = `${todayYmd}T12:00:00.000Z`;
      erpStore.sales = [
        {
          id: 'sale-cash-1',
          invoiceNumber: 'INV-CASH-1',
          branchId: b1.id,
          saleDate: todayYmd,
          createdAt: nowIso,
          paymentMethod: 'cash',
          grandTotal: 4500,
          paidAmount: 4500,
          balance: 0,
          status: 'posted',
          items: [],
        } as any,
        {
          id: 'sale-card-1',
          invoiceNumber: 'INV-CARD-1',
          branchId: b1.id,
          saleDate: todayYmd,
          createdAt: nowIso,
          paymentMethod: 'card',
          grandTotal: 3000,
          paidAmount: 3000,
          balance: 0,
          cardGrossAmount: 3000,
          cardFeePercent: 2,
          cardFeeAmount: 60,
          cardTotalDeduction: 60,
          cardNetAmount: 2940,
          status: 'posted',
          items: [],
        } as any,
        {
          id: 'sale-bank-1',
          invoiceNumber: 'INV-BANK-1',
          branchId: b1.id,
          saleDate: todayYmd,
          createdAt: nowIso,
          paymentMethod: 'bank_transfer',
          grandTotal: 1200,
          paidAmount: 1200,
          balance: 0,
          status: 'posted',
          items: [],
        } as any,
        {
          id: 'sale-credit-1',
          invoiceNumber: 'INV-CREDIT-1',
          branchId: b1.id,
          saleDate: todayYmd,
          createdAt: nowIso,
          paymentMethod: 'credit',
          grandTotal: 500,
          paidAmount: 0,
          balance: 500,
          status: 'posted',
          items: [],
        } as any,
      ];

      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift A', b1.id, 'all', 'full_day', todayYmd);
      erpStore.closeDailyCash(opened.id, 4500, 'Full evening close', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections.find((c) => c.closingRecordId === opened.id)!;
      expect(col).toBeTruthy();
      expect(col.closingAmount).toBe(4500);
      expect(col.atmGrossAmount).toBe(3000);
      expect(col.atmNetAmount).toBe(2940);
      expect(col.atmFeeAmount).toBe(60);
      expect(col.bankTransferAmount).toBe(1200);
      expect(col.creditSalesAmount).toBe(500);
      expect(col.totalSalesAmount).toBe(9140);

      // Breakdown resolved from live DailyCashRecord
      const liveBd = resolveClosingPaymentBreakdown(col, erpStore.dailyCashRecords);
      expect(liveBd.record?.id).toBe(opened.id);
      expect(liveBd.cashAmount).toBe(4500);
      expect(liveBd.atmNet).toBe(2940);
      expect(liveBd.atmGross).toBe(3000);
      expect(liveBd.atmFee).toBe(60);
      expect(liveBd.bankTransfer).toBe(1200);
      expect(liveBd.dpTotal).toBe(1200);
      expect(liveBd.creditUdhar).toBe(500);
      expect(liveBd.totalSales).toBe(9140);
      expect(liveBd.combinedCashAtmDp).toBe(8640);

      // Snapshot fallback still works even when DailyCashRecord is absent (e.g., offline mobile portal)
      const fallbackBd = resolveClosingPaymentBreakdown(col, []);
      expect(fallbackBd.record).toBeNull();
      expect(fallbackBd.cashAmount).toBe(4500);
      expect(fallbackBd.atmNet).toBe(2940);
      expect(fallbackBd.dpTotal).toBe(1200);
      expect(fallbackBd.creditUdhar).toBe(500);
      expect(fallbackBd.combinedCashAtmDp).toBe(8640);

      const fallbackRecord = buildFallbackDailyCashRecordFromCollection(col, fallbackBd);
      expect(fallbackRecord.actualCountedCash).toBe(4500);
      expect(fallbackRecord.cardSalesNet).toBe(2940);
      expect(fallbackRecord.bankSalesTotal).toBe(1200);
      expect(fallbackRecord.creditSalesTotal).toBe(500);

      // Both Driver and Supervisor portals wire CashClosingPrintModal + breakdown + LanguageContext
      for (const src of [supSrc, drvSrc]) {
        expect(src).toContain('CashClosingPrintModal');
        expect(src).toContain('buildCashClosingPayloadFromContext');
        expect(src).toContain('resolveClosingPaymentBreakdown');
        expect(src).toContain('useLanguage');
        expect(src).toContain('नेपाली');
        expect(src).toContain('हिन्दी');
      }

      // SettingsView switches live LanguageContext & Devanagari font is loaded
      const settingsSrc = fs.readFileSync(path.join(repoRoot, 'src/components/SettingsView.tsx'), 'utf8');
      const indexHtml = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
      expect(settingsSrc).toContain('setGlobalLanguage');
      expect(indexHtml).toContain('Noto+Sans+Devanagari');

      // Closing slip & status phrases translate genuinely into Arabic, Hindi (Devanagari), and Nepali (Devanagari)
      const closingPhrases = [
        'Closing Slip',
        'View Closing Slip',
        'Closing Slip Breakdown',
        'ATM / Card',
        'DP / Bank & Dues',
        'Credit / Udhar',
        'Total (Cash + ATM + DP)',
        'Display Language',
        'Waiting for Collection',
        'pending_approval',
      ];
      const devanagariRegex = /[\u0900-\u097F]/;
      const arabicRegex = /[\u0600-\u06FF]/;
      for (const phrase of closingPhrases) {
        const ar = translatePortalText('ar', phrase);
        const hi = translatePortalText('hi', phrase);
        const ne = translatePortalText('ne', phrase);
        expect(ar).not.toBe(phrase);
        expect(hi).not.toBe(phrase);
        expect(ne).not.toBe(phrase);
        expect(arabicRegex.test(ar)).toBe(true);
        expect(devanagariRegex.test(hi)).toBe(true);
        expect(devanagariRegex.test(ne)).toBe(true);
      }
    });
  });

  describe('9. Manual Branch-Wise Cash Receive & Consolidated Voucher Closing (No Auto Voucher)', () => {
    it('records cash receive entries without auto-creating vouchers, aggregates branch-wise & person-wise totals, closes branch into ONE voucher, isolates other branches, and reopens on CANCEL', () => {
      const todayYmd = getQatarDateTimeParts().date;
      const driver2 = makeUser({
        id: 'drv-second',
        name: 'Driver Samir',
        role: 'driver',
        branchId: 'ALL',
        branchAccessMode: 'all',
        authorizedBranchIds: [b1.id, b2.id, b3.id],
        rawPassword: 'Driver2@123',
      });
      erpStore.employees = [...erpStore.employees, driver2];

      // Branch 1 — Closing 1 (4,000 QAR collected by Driver All)
      const dcB1a = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift 1', b1.id, 'all', 'shift_1', todayYmd);
      erpStore.closeDailyCash(dcB1a.id, 4000, 'Branch 1 Shift 1', salesmanB1.name, salesmanB1.role);
      const colB1a = erpStore.branchCashCollections.find((c) => c.closingRecordId === dcB1a.id)!;
      erpStore.driverRecordBranchCashCollection({ collectionId: colB1a.id, receivedAmount: 4000, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: colB1a.id, supervisorId: supAll.id, driverUser: driverAll });

      // Supervisor receives cash ONLY — NO automatic voucher created!
      const recv1 = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: colB1a.id,
        actualCashReceived: 4000,
        paymentMode: 'cash',
        remarks: 'Received shift 1 cash',
        supervisorUser: supAll,
      });
      expect(recv1.receiveEntry.receiveRefNumber).toMatch(/^SRV-/);
      expect(recv1.receiveEntry.receivedAmount).toBe(4000);
      expect(erpStore.dailyCashVouchers).toHaveLength(0);

      // Branch 1 — Closing 2 (2,500 QAR collected by Driver Samir)
      const dcB1b = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift 2', b1.id, 'all', 'shift_2', todayYmd);
      erpStore.closeDailyCash(dcB1b.id, 2500, 'Branch 1 Shift 2', salesmanB1.name, salesmanB1.role);
      const colB1b = erpStore.branchCashCollections.find((c) => c.closingRecordId === dcB1b.id)!;
      erpStore.driverRecordBranchCashCollection({ collectionId: colB1b.id, receivedAmount: 2500, driverUser: driver2 });
      erpStore.driverSubmitBranchCashHandover({ collectionId: colB1b.id, supervisorId: supAll.id, driverUser: driver2 });
      const recv2 = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: colB1b.id,
        actualCashReceived: 2500,
        paymentMode: 'cash',
        remarks: 'Received shift 2 cash',
        supervisorUser: supAll,
      });
      expect(recv2.receiveEntry.receiveRefNumber).toMatch(/^SRV-/);
      expect(recv2.receiveEntry.receiveRefNumber).not.toBe(recv1.receiveEntry.receiveRefNumber);
      expect(erpStore.dailyCashVouchers).toHaveLength(0);

      // Branch 2 — Closing 1 (3,200 QAR collected by Driver All) — must stay strictly isolated from Branch 1!
      const dcB2 = erpStore.openDailyCash(0, 'Salesman B2', 'cashier', 'Shift 1', b2.id, 'all', 'shift_1', todayYmd);
      erpStore.closeDailyCash(dcB2.id, 3200, 'Branch 2 Closing', 'Salesman B2', 'cashier');
      const colB2 = erpStore.branchCashCollections.find((c) => c.closingRecordId === dcB2.id)!;
      erpStore.driverRecordBranchCashCollection({ collectionId: colB2.id, receivedAmount: 3200, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: colB2.id, supervisorId: supAll.id, driverUser: driverAll });
      const recvB2 = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: colB2.id,
        actualCashReceived: 3200,
        paymentMode: 'cash',
        supervisorUser: supAll,
      });
      expect(recvB2.receiveEntry.receivedAmount).toBe(3200);
      expect(erpStore.dailyCashVouchers).toHaveLength(0);

      // Verify Branch-Wise Ledger & Person-Wise Totals ("किसने कितना पैसा दिया")
      const ledgersBefore = buildBranchWiseCashReceiveLedgers(
        erpStore.branches,
        erpStore.branchCashCollections,
        erpStore.dailyCashVouchers,
      );
      const b1Ledger = ledgersBefore.find((l) => l.branchId === b1.id)!;
      const b2Ledger = ledgersBefore.find((l) => l.branchId === b2.id)!;
      expect(b1Ledger.openEntriesCount).toBe(2);
      expect(b1Ledger.openTotalReceived).toBe(6500);
      expect(b1Ledger.personBreakdown).toHaveLength(2);
      expect(b1Ledger.personBreakdown.find((p) => p.personName === driverAll.name)?.totalAmount).toBe(4000);
      expect(b1Ledger.personBreakdown.find((p) => p.personName === driver2.name)?.totalAmount).toBe(2500);

      expect(b2Ledger.openEntriesCount).toBe(1);
      expect(b2Ledger.openTotalReceived).toBe(3200);

      // Supervisor clicks "Close & Create Voucher" for Branch 1 ONLY -> creates ONE consolidated voucher for 6,500 QAR
      const { voucher: b1Voucher, closedEntries } = erpStore.createBranchClosingCashVoucher({
        branchId: b1.id,
        voucherDate: '2026-12-15',
        paymentMode: 'cash',
        remarks: 'Branch 1 Weekly Closing Voucher',
        supervisorUser: supAll,
      });
      expect(closedEntries).toHaveLength(2);
      expect(b1Voucher.isBranchClosingVoucher).toBe(true);
      expect(b1Voucher.branchId).toBe(b1.id);
      expect(b1Voucher.voucherDate).toBe('2026-12-15');
      expect(b1Voucher.supervisorReceivedAmount).toBe(6500);
      expect(b1Voucher.includedReceiveDetails).toHaveLength(2);
      expect(b1Voucher.includedReceiveDetails!.map((d) => d.receiveRefNumber)).toContain(recv1.receiveEntry.receiveRefNumber);
      expect(b1Voucher.includedReceiveDetails!.map((d) => d.receiveRefNumber)).toContain(recv2.receiveEntry.receiveRefNumber);
      expect(erpStore.dailyCashVouchers).toHaveLength(1);

      // Epson TM-U220 receipt text includes consolidated receipt lines & total
      const epsonText = buildEpsonTmU220VoucherText(b1Voucher, erpStore.settings);
      expect(epsonText).toContain('INCLUDED RECEIPTS (2)');
      expect(epsonText).toContain(recv1.receiveEntry.receiveRefNumber);
      expect(epsonText).toContain(recv2.receiveEntry.receiveRefNumber);
      expect(epsonText).toContain('TOTAL VOUCHER');
      expect(epsonText).toContain('QAR 6500.00');

      // Double-vouchering Branch 1 immediately must throw (no open entries left)
      expect(() =>
        erpStore.createBranchClosingCashVoucher({
          branchId: b1.id,
          supervisorUser: supAll,
        }),
      ).toThrow(/No open received cash entries/i);

      // Branch 1 now has 0 open entries & 6,500 vouchered; Branch 2 is STILL untouched with 3,200 open!
      const ledgersAfter = buildBranchWiseCashReceiveLedgers(
        erpStore.branches,
        erpStore.branchCashCollections,
        erpStore.dailyCashVouchers,
      );
      expect(ledgersAfter.find((l) => l.branchId === b1.id)!.openEntriesCount).toBe(0);
      expect(ledgersAfter.find((l) => l.branchId === b1.id)!.voucheredTotal).toBe(6500);
      expect(ledgersAfter.find((l) => l.branchId === b2.id)!.openEntriesCount).toBe(1);
      expect(ledgersAfter.find((l) => l.branchId === b2.id)!.openTotalReceived).toBe(3200);

      // Strict CANCEL on Branch 1 consolidated voucher cleanly reopens both SRV entries without losing received cash!
      const cancelled = erpStore.cancelDailyCashVoucherStrict({
        voucherId: b1Voucher.id,
        confirmationWord: 'CANCEL',
        reason: 'Wrong voucher date selected',
        password: 'Super@123',
        actorUser: supAll,
      });
      expect(cancelled.approvalStatus).toBe('cancelled');
      const ledgersReopened = buildBranchWiseCashReceiveLedgers(
        erpStore.branches,
        erpStore.branchCashCollections,
        erpStore.dailyCashVouchers,
      );
      const b1Reopened = ledgersReopened.find((l) => l.branchId === b1.id)!;
      expect(b1Reopened.openEntriesCount).toBe(2);
      expect(b1Reopened.openTotalReceived).toBe(6500);

      // Re-issuing Branch 1 voucher with corrected date succeeds cleanly
      const { voucher: reissued } = erpStore.createBranchClosingCashVoucher({
        branchId: b1.id,
        voucherDate: '2026-12-16',
        supervisorUser: supAll,
      });
      expect(reissued.id).not.toBe(b1Voucher.id);
      expect(reissued.voucherDate).toBe('2026-12-16');
      expect(reissued.supervisorReceivedAmount).toBe(6500);

      // UI & Modal wiring checks
      const repoRoot = process.cwd();
      const supSrc = fs.readFileSync(path.join(repoRoot, 'src/components/SupervisorStorePortalView.tsx'), 'utf8');
      const modalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OfficialCashVoucherModal.tsx'), 'utf8');
      expect(supSrc).toContain('erpStore.supervisorReceiveBranchCashOnly(');
      expect(supSrc).toContain('erpStore.createBranchClosingCashVoucher(');
      expect(supSrc).toContain('handleConfirmSupervisorCash');
      expect(supSrc).toContain("'branch_voucher_closing'");
      expect(modalSrc).toContain('includedReceiveDetails');
      expect(modalSrc).toContain('wsDetails');
      expect(modalSrc).toContain('buildEpsonTmU220VoucherText');
    });
  });

  describe('13. Voucher Auto Serial (No Dummy 14736), 76mm Thermal POS Layout, Desktop Scroll & Single-Branch Stock Checking', () => {
    it('generates clean automatic sequential serial numbers starting at 0001 and strips legacy dummy 14736', () => {
      expect(generateNextReceiptBookNumber([])).toBe('0001');
      expect(generateNextReceiptBookNumber(['14736', '14737'])).toBe('0001');
      expect(generateNextReceiptBookNumber(['0001', '0002'])).toBe('0003');

      expect(resolveVoucherSerialNumber({ voucherNumber: 'CV-2026-0001', receiptBookNumber: '14736' })).toBe('0001');
      expect(resolveVoucherSerialNumber({ voucherNumber: 'CV-2026-0014', receiptBookNumber: undefined })).toBe('0014');
      expect(resolveVoucherSerialNumber({ voucherNumber: 'CV-2026-0002', receiptBookNumber: '0002' })).toBe('0002');
    });

    it('excludes deleted/orphan branch IDs (e.g. br-main / removed dummy branches) and isolates single selected branch in Branch Stock Checking', () => {
      const deletedDummy = { ...makeBranch('br-dummy-old', 'BLUE MAX', 'BM'), isDeleted: true };
      erpStore.branches = [b1, b2, deletedDummy];
      erpStore.accessories = [
        { id: 'acc-b1', branchId: b1.id, nameEn: 'Branch 1 Cable', itemCode: 'C1', barcode: '9001', category: 'Cables', stock: 8, minStockAlert: 3, purchasePrice: 10, sellingPrice: 25 } as any,
        { id: 'acc-b2', branchId: b2.id, nameEn: 'Branch 2 Case', itemCode: 'C2', barcode: '9002', category: 'Cases', stock: 4, minStockAlert: 3, purchasePrice: 15, sellingPrice: 40 } as any,
        { id: 'acc-orphan', branchId: 'br-main', nameEn: 'Orphan Legacy Item', itemCode: 'ORPH', barcode: '9003', category: 'Old', stock: 1, minStockAlert: 2, purchasePrice: 5, sellingPrice: 10 } as any,
        { id: 'acc-deleted', branchId: deletedDummy.id, nameEn: 'Deleted Dummy Item', itemCode: 'DEL', barcode: '9004', category: 'Old', stock: 5, minStockAlert: 2, purchasePrice: 5, sellingPrice: 10 } as any,
      ];

      const allActiveRows = buildBranchStockCheckRows({
        branches: erpStore.branches,
        allowedBranchIds: [b1.id, b2.id],
        isAllMode: true,
        selectedBranchFilter: 'ALL',
        mobiles: [],
        watches: [],
        accessories: erpStore.accessories,
        sales: [],
        stockCheckSessions: [],
      });
      expect(allActiveRows.map((r) => r.branchId).sort()).toEqual([b1.id, b2.id].sort());
      expect(allActiveRows.some((r) => r.branchId === 'br-main' || r.branchId === deletedDummy.id)).toBe(false);

      const singleBranchRows = buildBranchStockCheckRows({
        branches: [b1, b2],
        allowedBranchIds: [b1.id, b2.id],
        isAllMode: false,
        selectedBranchFilter: b2.id,
        mobiles: [],
        watches: [],
        accessories: erpStore.accessories,
        sales: [],
        stockCheckSessions: [],
      });
      expect(singleBranchRows).toHaveLength(1);
      expect(singleBranchRows[0].branchId).toBe(b2.id);
      expect(singleBranchRows[0].branchName).toBe(b2.shopName);
    });

    it('renders dedicated 76mm/80mm/58mm thermal preview + constrained print CSS, fixes desktop scroll CSS/containers, and wires stock branch picker', () => {
      const repoRoot = process.cwd();
      const modalSrc = fs.readFileSync(path.join(repoRoot, 'src/components/OfficialCashVoucherModal.tsx'), 'utf8');
      const cssSrc = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
      const supSrc = fs.readFileSync(path.join(repoRoot, 'src/components/SupervisorStorePortalView.tsx'), 'utf8');
      const drvSrc = fs.readFileSync(path.join(repoRoot, 'src/components/DriverPortalView.tsx'), 'utf8');
      const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');

      // 1. Live Thermal POS preview & width-constrained print CSS for 58mm/76mm/80mm + both templates
      expect(modalSrc).toContain('isThermalTarget');
      expect(modalSrc).toContain('Thermal POS Paper Layout');
      expect(modalSrc).toContain("printerTarget === 'thermal_76mm' ? '72mm'");
      expect(modalSrc).toContain('html, body { width: ${contentWidthMm}; max-width: ${contentWidthMm};');
      expect(modalSrc).toContain('resolveVoucherSerialNumber(voucher)');
      expect(modalSrc).toContain('flex-1 min-h-0');

      // 2. Desktop mouse wheel scrolling fix (overflow-x: clip + bounded h-[100dvh] / h-full portals)
      expect(cssSrc).toContain('overflow-x: clip;');
      expect(appSrc).toContain('h-[100dvh] flex flex-col overflow-hidden');
      expect(supSrc).toContain('className="h-full flex flex-col overflow-hidden');
      expect(drvSrc).toContain('className="h-full flex flex-col overflow-hidden');

      // 3. Single-branch selector inside Branch Stock Checking + clean serial in Module 9
      expect(supSrc).toContain('stockSelectedBranchId');
      expect(supSrc).toContain('effectiveStockBranchId');
      expect(supSrc).toContain('resolveVoucherSerialNumber(v)');

      // 4. Dashboard right-side voucher card must NOT be stuck/sticky while scrolling + easy 3-step guide & 1-tap notification actions
      expect(supSrc).not.toContain('sticky top-16');
      expect(supSrc).toContain('Easy 3-Step Cash & Voucher Flow');
      expect(supSrc).toContain('Create Voucher Now');
      expect(supSrc).toContain('Receive Cash Now');
      expect(supSrc).toContain('Open / Print Voucher');
      expect(drvSrc).toContain('Open Voucher');

      // 5. Full-width compact Branch Cash Status + Today's Cash Flow & Quick Actions placed directly below Cash Receipt Voucher
      const voucherIdx = supSrc.indexOf("CASH RECEIPT VOUCHER");
      const cashFlowIdx = supSrc.indexOf("Today's Cash Flow");
      const quickActionsIdx = supSrc.indexOf("Quick Actions");
      const branchStatusIdx = supSrc.indexOf("Branch Cash Status");
      expect(branchStatusIdx).toBeGreaterThan(-1);
      expect(voucherIdx).toBeGreaterThan(branchStatusIdx);
      expect(cashFlowIdx).toBeGreaterThan(voucherIdx);
      expect(quickActionsIdx).toBeGreaterThan(cashFlowIdx);

      // 6. Toggleable Notification Popup Panel + Bell toggle + X Close button in both Supervisor and Driver portals
      for (const src of [supSrc, drvSrc]) {
        expect(src).toContain('const [notifPanelOpen, setNotifPanelOpen] = useState(false);');
        expect(src).toContain('setNotifPanelOpen((v) => !v);');
        expect(src).toContain('aria-expanded={notifPanelOpen}');
        expect(src).toContain('onClick={() => setNotifPanelOpen(false)}');
        expect(src).toContain('role="dialog"');
      }
    });
  });

  describe('11. Salesman Real-Time Approval/Cash Notifications (Per-User Unread) & Admin Grouped Portals (Branches / Supervisors / Drivers)', () => {
    it('delivers populated approval/receive/voucher notifications to Salesman and isolates unread state when Supervisor marks all read', () => {
      const todayYmd = getQatarDateTimeParts().date;
      erpStore.setSessionScope(supAll.role, 'ALL', undefined, true, supAll.id, supAll);

      // 1. Salesman closes Daily Cash (QAR 1,180)
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift 1', b1.id, 'all', 'full_day', todayYmd);
      const closed = erpStore.closeDailyCash(opened.id, 1180, 'Evening closing', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections.find((c) => c.closingRecordId === closed.id)!;

      // 2. Supervisor approves Daily Cash -> Salesman receives notification with full metadata (no '-' blanks)
      erpStore.approveDailyCash(closed.id, supAll.name, supAll.role);
      const approvalNotif = erpStore.staffNotifications.find(
        (n) => n.type === 'daily_cash_closing' && n.targetRecordId === closed.id && n.title.includes('Cash Closing Approved'),
      );
      expect(approvalNotif).toBeTruthy();
      expect(approvalNotif!.branchName).toBe(b1.name);
      expect(approvalNotif!.amount).toBe(1180);
      expect(approvalNotif!.metaItems && approvalNotif!.metaItems.length).toBeGreaterThanOrEqual(4);
      expect(erpStore.isNotificationRelevantToUser(approvalNotif!, salesmanB1)).toBe(true);
      expect(erpStore.isNotificationReadByUser(approvalNotif!, salesmanB1)).toBe(false);
      // Actor (Supervisor) already marked as read so they don't get redundant unread badge
      expect(erpStore.isNotificationReadByUser(approvalNotif!, supAll)).toBe(true);

      // 3. Driver collects cash -> submits handover -> Supervisor receives cash (SRV) -> creates voucher (CV)
      erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 1180,
        remarks: 'Full cash collected',
        driverUser: driverAll,
      });
      erpStore.driverSubmitBranchCashHandover({
        collectionId: col.id,
        supervisorId: supAll.id,
        notes: 'Handover to supervisor',
        driverUser: driverAll,
      });
      const recv = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: col.id,
        actualCashReceived: 1180,
        paymentMode: 'cash',
        remarks: 'Received from driver',
        supervisorUser: supAll,
      });
      const voucherRes = erpStore.createBranchClosingCashVoucher({
        branchId: b1.id,
        paymentMode: 'cash',
        remarks: 'Branch closing voucher',
        supervisorUser: supAll,
      });

      const srvNotif = erpStore.staffNotifications.find((n) => n.title.includes(recv.receiveEntry.receiveRefNumber));
      const cvNotif = erpStore.staffNotifications.find((n) => n.title.includes(voucherRes.voucher.voucherNumber));
      expect(srvNotif).toBeTruthy();
      expect(cvNotif).toBeTruthy();

      // Salesman in branch B1 receives SRV & CV notifications as UNREAD
      expect(erpStore.isNotificationRelevantToUser(srvNotif!, salesmanB1)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(cvNotif!, salesmanB1)).toBe(true);
      expect(erpStore.isNotificationReadByUser(srvNotif!, salesmanB1)).toBe(false);
      expect(erpStore.isNotificationReadByUser(cvNotif!, salesmanB1)).toBe(false);

      // Salesman in another branch (B2) MUST NOT see B1's notifications
      const salesmanB2 = makeUser({
        id: 'sal-b2',
        name: 'Salesman B2',
        role: 'salesman',
        branchId: b2.id,
      });
      expect(erpStore.isNotificationRelevantToUser(approvalNotif!, salesmanB2)).toBe(false);
      expect(erpStore.isNotificationRelevantToUser(srvNotif!, salesmanB2)).toBe(false);
      expect(erpStore.isNotificationRelevantToUser(cvNotif!, salesmanB2)).toBe(false);

      // 4. Supervisor clicks "Mark All Read" -> MUST NOT clear Salesman's unread status!
      erpStore.markAllNotificationsReadForUser(supAll);
      expect(erpStore.isNotificationReadByUser(approvalNotif!, supAll)).toBe(true);
      expect(erpStore.isNotificationReadByUser(srvNotif!, supAll)).toBe(true);
      expect(erpStore.isNotificationReadByUser(approvalNotif!, salesmanB1)).toBe(false);
      expect(erpStore.isNotificationReadByUser(srvNotif!, salesmanB1)).toBe(false);
      expect(erpStore.isNotificationReadByUser(cvNotif!, salesmanB1)).toBe(false);

      // 5. Salesman marks one notification read -> only that notification becomes read for Salesman
      erpStore.markNotificationRead(approvalNotif!.id, salesmanB1.name, salesmanB1.id);
      expect(erpStore.isNotificationReadByUser(approvalNotif!, salesmanB1)).toBe(true);
      expect(erpStore.isNotificationReadByUser(srvNotif!, salesmanB1)).toBe(false);
    });

    it('computes accurate Admin grouped Supervisor & Driver portal metrics and wires 3 grouped sections + Admin portal navigation', () => {
      const todayYmd = getQatarDateTimeParts().date;
      const opened = erpStore.openDailyCash(0, salesmanB1.name, salesmanB1.role, 'Shift 1', b1.id, 'all', 'full_day', todayYmd);
      erpStore.closeDailyCash(opened.id, 2000, 'Closing 2000', salesmanB1.name, salesmanB1.role);
      const col = erpStore.branchCashCollections[0];
      erpStore.driverRecordBranchCashCollection({ collectionId: col.id, receivedAmount: 2000, driverUser: driverAll });
      erpStore.driverSubmitBranchCashHandover({ collectionId: col.id, supervisorId: supAll.id, driverUser: driverAll });
      erpStore.supervisorReceiveBranchCashOnly({
        collectionId: col.id,
        actualCashReceived: 2000,
        paymentMode: 'cash',
        supervisorUser: supAll,
      });
      erpStore.createBranchClosingCashVoucher({
        branchId: b1.id,
        paymentMode: 'cash',
        supervisorUser: supAll,
      });

      const summary = getAdminRolePortalsSummary();
      const supCard = summary.supervisors.find((s) => s.userId === supAll.id);
      const drvCard = summary.drivers.find((d) => d.userId === driverAll.id);
      expect(supCard).toBeTruthy();
      expect(supCard!.cashReceivedTotal).toBe(2000);
      expect(supCard!.vouchersCreatedCount).toBe(1);
      expect(supCard!.vouchersCreatedTotal).toBe(2000);

      expect(drvCard).toBeTruthy();
      expect(drvCard!.cashCollectedTotal).toBe(2000);
      expect(drvCard!.completedHandoversAmount).toBe(2000);
      expect(drvCard!.cashInHandAmount).toBe(0);

      // Verify Desktop & Mobile Admin portals render all 3 distinct groups and App.tsx mounts both portals for Admin
      const repoRoot = process.cwd();
      const desktopAdminSrc = fs.readFileSync(path.join(repoRoot, 'src/components/admin/DesktopAdminPortalView.tsx'), 'utf8');
      const mobileAdminSrc = fs.readFileSync(path.join(repoRoot, 'src/components/admin/MobileAdminPortalView.tsx'), 'utf8');
      const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
      const bellSrc = fs.readFileSync(path.join(repoRoot, 'src/components/NotificationBell.tsx'), 'utf8');

      expect(desktopAdminSrc).toContain('data-erp-portal-group="branches"');
      expect(desktopAdminSrc).toContain('data-erp-portal-group="supervisors"');
      expect(desktopAdminSrc).toContain('data-erp-portal-group="drivers"');
      expect(mobileAdminSrc).toContain('data-erp-mobile-portal-group="branches"');
      expect(mobileAdminSrc).toContain('data-erp-mobile-portal-group="supervisors"');
      expect(mobileAdminSrc).toContain('data-erp-mobile-portal-group="drivers"');
      for (const adminSrc of [desktopAdminSrc, mobileAdminSrc]) {
        expect(adminSrc).toContain('onOpenSupervisorPortal');
        expect(adminSrc).toContain('onOpenDriverPortal');
      }

      expect(appSrc).toContain("activeModule === 'driver_portal'");
      expect(appSrc).toContain('inspectedSupervisor={isAdmin ? inspectedSupervisorUser : null}');
      expect(appSrc).toContain('inspectedDriver={isAdmin ? inspectedDriverUser : null}');
      expect(appSrc).toContain('portal:supervisor:');
      expect(appSrc).toContain('portal:driver:');
      expect(bellSrc).toContain('isNotificationReadByUser');
    });

    it('ensures Driver Collection is open for salesmen and counter staff without false supervisor blockage', async () => {
      const repoRoot = process.cwd();
      const driverColSrc = fs.readFileSync(path.join(repoRoot, 'src/components/DriverCollectionView.tsx'), 'utf8');
      const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
      const { canSupervisorConfirmDriver } = await import('../security');

      // DriverCollectionView allows non-supervisors (salesman, accountant, cashier) to view collections
      expect(driverColSrc).toContain('const canViewCollections =\n    isAdminRole(currentUser.role) || !isSupervisor || !supPerms || supPerms.viewBranchCollections !== false;');
      expect(driverColSrc).toContain('canConfirmTask =\n    isAdminRole(currentUser.role) ||\n    !isSupervisor ||');
      expect(driverColSrc).toContain('canConfirmHandover =\n    isAdminRole(currentUser.role) ||\n    !isSupervisor ||');

      // App.tsx canAccess includes driver_collection for salesman
      expect(appSrc).toContain("moduleId === 'driver_collection'");

      // canSupervisorConfirmDriver allows salesman, accountant, cashier, and admin
      expect(canSupervisorConfirmDriver('salesman')).toBe(true);
      expect(canSupervisorConfirmDriver('accountant')).toBe(true);
      expect(canSupervisorConfirmDriver('cashier')).toBe(true);
      expect(canSupervisorConfirmDriver('branch_admin')).toBe(true);
      expect(canSupervisorConfirmDriver('super_admin')).toBe(true);
      expect(canSupervisorConfirmDriver('supervisor', true)).toBe(true);
      expect(canSupervisorConfirmDriver('supervisor', false)).toBe(false);
      expect(canSupervisorConfirmDriver('driver')).toBe(false);
    });
  });

  describe('12. Supervisor Cash Closing Auto-Approval, Collection Lifecycle & Cross-Branch Handover Visibility', () => {
    it('moves Closing through Pending Collection -> Collected -> Handover Pending -> Auto-Approved by Supervisor with zero stale Admin pending notifications', async () => {
      const todayYmd = getQatarDateTimeParts().date;
      const supB2 = makeUser({
        id: 'sup-b2-only',
        name: 'Branch 2 Supervisor',
        role: 'supervisor',
        branchId: b2.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b2.id],
        rawPassword: 'SupB2@123',
      });
      const supB1 = makeUser({
        id: 'sup-b1-only',
        name: 'INFAD',
        role: 'supervisor',
        branchId: b1.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b1.id],
        rawPassword: 'Infad@123',
      });
      const adminUser = makeUser({
        id: 'adm-super',
        name: 'Jahagir',
        role: 'super_admin',
        branchId: 'ALL',
        rawPassword: 'Admin@123',
      });
      // Place supB2 BEFORE supB1 to ensure default supervisor lookup never leaks to wrong branch!
      erpStore.employees = [supB2, supB1, driverAll, salesmanB1, adminUser];
      erpStore.setSessionScope(salesmanB1.role, b1.id, undefined, true, salesmanB1.id, salesmanB1);

      const closed = erpStore.closeShiftCategoryCash({
        branchId: b1.id,
        date: todayYmd,
        closingCategory: 'all',
        shiftSlot: 'full_day',
        openingCash: 610,
        actualCountedCash: 610,
        collectorRole: 'driver',
        collectorUserId: driverAll.id,
        passwordOrPin: 'Driver@123',
        operatorName: salesmanB1.name,
        operatorRole: salesmanB1.role,
      });

      expect(closed.ownerApprovalStatus).toBe('pending_approval');
      expect(closed.driverCollectionStatus).toBe('pending_collection');

      const closingNotif = erpStore.staffNotifications.find(
        (n) => n.type === 'daily_cash_closing' && n.targetRecordId === closed.id,
      );
      expect(closingNotif).toBeTruthy();
      expect(erpStore.canUserActOnNotification(closingNotif!, supB1)).toBe(true);
      expect(erpStore.canUserActOnNotification(closingNotif!, adminUser)).toBe(true);
      expect(erpStore.canUserActOnNotification(closingNotif!, supB2)).toBe(false);

      // Driver collects cash -> status updates to driver_received (Collected)
      const col = erpStore.branchCashCollections.find((c) => c.id === closed.driverCollectionId)!;
      expect(col).toBeTruthy();
      erpStore.driverRecordBranchCashCollection({
        collectionId: col.id,
        receivedAmount: 610,
        driverUser: driverAll,
      });
      expect(closed.driverCollectionStatus).toBe('driver_received');
      expect(closed.ownerApprovalStatus).toBe('pending_approval');

      // Driver submits handover without explicit supervisorId -> targets branch-authorized supB1 (INFAD), NOT supB2
      erpStore.driverSubmitBranchCashHandover({
        collectionId: col.id,
        driverUser: driverAll,
      });
      expect(closed.driverCollectionStatus).toBe('handover_pending');
      expect(col.handoverTargetSupervisorId).toBe(supB1.id);
      const handoverNotif = erpStore.staffNotifications.find((n) => n.type === 'driver_cash_submitted' && n.targetRecordId === col.id);
      expect(handoverNotif).toBeTruthy();
      expect(erpStore.isNotificationRelevantToUser(handoverNotif!, supB1)).toBe(true);
      expect(erpStore.isNotificationRelevantToUser(handoverNotif!, supB2)).toBe(false);

      // Supervisor receives cash -> automatically approves DailyCashRecord & clears Admin pending closing notification
      erpStore.supervisorReceiveBranchCashOnly({
        collectionId: col.id,
        actualCashReceived: 610,
        paymentMode: 'cash',
        supervisorUser: supB1,
      });
      await new Promise((r) => setTimeout(r, 10));

      expect(closed.ownerApprovalStatus).toBe('approved');
      expect(closed.approvedBy).toBe('INFAD');
      expect(closed.handoverConfirmedAt).toBeTruthy();
      expect(closed.totalCashCollected).toBe(610);
      expect(closed.driverCollectionStatus).toBe('supervisor_received');
      expect(erpStore.canUserActOnNotification(closingNotif!, adminUser)).toBe(false);
      expect(erpStore.canUserActOnNotification(closingNotif!, supB1)).toBe(false);

      // Voucher issuance moves collection to completed and keeps closing approved
      erpStore.createBranchClosingCashVoucher({
        branchId: b1.id,
        paymentMode: 'cash',
        supervisorUser: supB1,
      });
      expect(closed.driverCollectionStatus).toBe('completed');
      expect(closed.ownerApprovalStatus).toBe('approved');
    });

    it('auto-approves stale pending closings during bidirectional reconciliation and supports branch-isolated direct Supervisor closing handover', () => {
      const todayYmd = getQatarDateTimeParts().date;
      const supB1 = makeUser({
        id: 'sup-b1-dir',
        name: 'INFAD',
        role: 'supervisor',
        branchId: b1.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b1.id],
        rawPassword: 'Infad@123',
      });
      const supB2 = makeUser({
        id: 'sup-b2-dir',
        name: 'Other Sup',
        role: 'supervisor',
        branchId: b2.id,
        branchAccessMode: 'single',
        authorizedBranchIds: [b2.id],
        rawPassword: 'Other@123',
      });
      erpStore.employees = [supB1, supB2, salesmanB1];

      // Direct Supervisor collector verification honors branch isolation
      expect(erpStore.verifyCashClosingCollector('supervisor', 'Other@123', b1.id)).toBeNull();
      const verifiedSup = erpStore.verifyCashClosingCollector('supervisor', 'Infad@123', b1.id, supB1.id);
      expect(verifiedSup?.id).toBe(supB1.id);
      expect(verifiedSup?.roleLabel).toBe('Supervisor');

      const directClosed = erpStore.closeShiftCategoryCash({
        branchId: b1.id,
        date: todayYmd,
        closingCategory: 'all',
        shiftSlot: 'shift_1',
        openingCash: 450,
        actualCountedCash: 450,
        collectorRole: 'supervisor',
        collectorUserId: supB1.id,
        passwordOrPin: 'Infad@123',
        operatorName: salesmanB1.name,
        operatorRole: salesmanB1.role,
      });
      expect(directClosed.ownerApprovalStatus).toBe('approved');
      expect(directClosed.approvedBy).toBe('INFAD');
      expect(directClosed.driverCollectionStatus).toBe('supervisor_received');

      // Bidirectional reconciliation repairs out-of-order hydrated DailyCashRecord when collection is already completed
      const staleRec = erpStore.openDailyCash(300, salesmanB1.name, salesmanB1.role, 'Shift 2', b1.id, 'all', 'shift_2', todayYmd);
      erpStore.closeDailyCash(staleRec.id, 300, undefined, salesmanB1.name, salesmanB1.role);
      const staleCol = erpStore.branchCashCollections.find((c) => c.closingRecordId === staleRec.id)!;
      staleRec.ownerApprovalStatus = 'pending_approval';
      staleRec.approvedBy = undefined;
      staleCol.supervisorReceivedAmount = 300;
      staleCol.driverReceivedAmount = 300;
      staleCol.remainingPendingAmount = 0;
      staleCol.supervisorName = 'INFAD';
      staleCol.status = 'completed';

      erpStore.reconcileClosedDailyCashCollections([b1.id], false);
      expect(staleRec.ownerApprovalStatus).toBe('approved');
      expect(staleRec.approvedBy).toBe('INFAD');
      expect(staleRec.driverCollectionStatus).toBe('completed');
    });
  });
});




