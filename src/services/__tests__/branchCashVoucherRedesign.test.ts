import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import { hashSecretSync } from '../security';
import { buildBranchWiseCashReceiveLedgers, getQatarDateTimeParts } from '../supervisorDriverStoreService';
import type { Branch, EmployeeUser } from '../../types/erp';

function makeBranch(id: string, name: string, code: string): Branch {
  return {
    id,
    name,
    branchCode: code,
    shopName: name,
    shopNameAr: 'ماجيك فون',
    phone: '+974 31598532',
    email: `${code.toLowerCase()}@myerpshop.qa`,
    managerName: 'Manager',
    username: code.toLowerCase(),
    passwordHash: hashSecretSync('Branch@123'),
    address: 'Doha, Qatar',
    status: 'active',
    isActive: true,
    permissions: ['dashboard', 'daily_cash'],
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeSupervisor(): EmployeeUser {
  return {
    id: 'emp_sup_redesign',
    name: 'Supervisor Test',
    username: 'sup_redesign',
    email: 'sup@myerpshop.qa',
    phone: '+974 55000001',
    passwordHash: hashSecretSync('Sup@123'),
    role: 'supervisor',
    branchId: 'ALL',
    allowedBranchIds: ['br_magic', 'br_bluemax'],
    permissions: [],
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as EmployeeUser;
}

describe('Branch Cash Voucher Redesign — Combined Voucher & Isolation', () => {
  beforeEach(() => {
    erpStore.branches = [
      makeBranch('br_magic', 'MAGIC PHONE', 'MP01'),
      makeBranch('br_bluemax', 'BLUE MAX', 'BM01'),
    ];
    erpStore.dailyCashRecords = [];
    erpStore.branchCashCollections = [];
    erpStore.dailyCashVouchers = [];
  });

  it('combines only checked pending entries of selected branch into ONE Combined Voucher and keeps unchecked entries PENDING', () => {
    const sup = makeSupervisor();
    const today = getQatarDateTimeParts().date;

    const createReceivedEntry = (
      branchId: string,
      salesman: string,
      amount: number,
      notes: string,
      shiftSlot: 'shift_1' | 'shift_2' = 'shift_1',
      entryDate: string = today,
    ) => {
      const dc = erpStore.openDailyCash(0, salesman, 'cashier', notes, branchId, 'all', shiftSlot, entryDate);
      erpStore.closeDailyCash(dc.id, amount, notes, salesman, 'cashier');
      const col = erpStore.branchCashCollections.find((c) => c.closingRecordId === dc.id)!;
      const recv = erpStore.supervisorReceiveBranchCashOnly({
        collectionId: col.id,
        actualCashReceived: amount,
        paymentMode: 'cash',
        remarks: notes,
        supervisorUser: sup,
      });
      return { col, entry: recv.receiveEntry };
    };

    // MAGIC PHONE has 3 pending entries (210, 350, 480)
    const m1 = createReceivedEntry('br_magic', 'Staff 1', 210, 'Cash Collection 1', 'shift_1', today);
    const m2 = createReceivedEntry('br_magic', 'Staff 2', 350, 'Cash Collection 2', 'shift_2', today);
    const m3 = createReceivedEntry('br_magic', 'Staff 3', 480, 'Store Collection 3', 'shift_1', '2026-12-22');

    // BLUE MAX has 1 pending entry (560) — must remain completely isolated
    const b1 = createReceivedEntry('br_bluemax', 'BM Staff', 560, 'Blue Max Cash', 'shift_1', today);

    // User ticks entry 1 & 2 ONLY (210 + 350 = 560), leaves entry 3 unchecked
    const { voucher, closedEntries } = erpStore.createBranchClosingCashVoucher({
      branchId: 'br_magic',
      receiveEntryIds: [m1.entry.id, m2.entry.id],
      voucherDate: today,
      paymentMode: 'cash',
      remarks: 'Combined Selected Bills',
      supervisorUser: sup,
    });

    expect(closedEntries).toHaveLength(2);
    expect(voucher.branchId).toBe('br_magic');
    expect(voucher.isBranchClosingVoucher).toBe(true);
    expect(voucher.supervisorReceivedAmount).toBe(560);
    expect(voucher.includedReceiveDetails).toHaveLength(2);
    expect(voucher.includedReceiveDetails!.map((d) => d.closingRefNumber)).toEqual(
      expect.arrayContaining([m1.col.closingRefNumber, m2.col.closingRefNumber]),
    );

    // Check ledgers afterwards: MAGIC PHONE keeps entry 3 (480) PENDING; BLUE MAX keeps 560 PENDING untouched
    const ledgers = buildBranchWiseCashReceiveLedgers(
      erpStore.branches,
      erpStore.branchCashCollections,
      erpStore.dailyCashVouchers,
    );
    const magicLedger = ledgers.find((l) => l.branchId === 'br_magic')!;
    const blueMaxLedger = ledgers.find((l) => l.branchId === 'br_bluemax')!;

    expect(magicLedger.openEntriesCount).toBe(1);
    expect(magicLedger.openTotalReceived).toBe(480);
    expect(magicLedger.openEntries[0].id).toBe(m3.entry.id);
    expect(magicLedger.voucheredCount).toBe(1);
    expect(magicLedger.voucheredTotal).toBe(560);

    expect(blueMaxLedger.openEntriesCount).toBe(1);
    expect(blueMaxLedger.openTotalReceived).toBe(560);
    expect(blueMaxLedger.openEntries[0].id).toBe(b1.entry.id);
    expect(blueMaxLedger.voucheredCount).toBe(0);
  });

  it('prevents mixing entries from another branch into a branch voucher', () => {
    const sup = makeSupervisor();
    const today = getQatarDateTimeParts().date;

    const dcMagic = erpStore.openDailyCash(0, 'M', 'cashier', 'M1', 'br_magic', 'all', 'shift_1', today);
    erpStore.closeDailyCash(dcMagic.id, 100, 'M1', 'M', 'cashier');
    const colMagic = erpStore.branchCashCollections.find((c) => c.closingRecordId === dcMagic.id)!;
    const recvMagic = erpStore.supervisorReceiveBranchCashOnly({
      collectionId: colMagic.id,
      actualCashReceived: 100,
      paymentMode: 'cash',
      supervisorUser: sup,
    });

    const dcBm = erpStore.openDailyCash(0, 'B', 'cashier', 'B1', 'br_bluemax', 'all', 'shift_1', today);
    erpStore.closeDailyCash(dcBm.id, 250, 'B1', 'B', 'cashier');
    const colBm = erpStore.branchCashCollections.find((c) => c.closingRecordId === dcBm.id)!;
    const recvBm = erpStore.supervisorReceiveBranchCashOnly({
      collectionId: colBm.id,
      actualCashReceived: 250,
      paymentMode: 'cash',
      supervisorUser: sup,
    });

    // Attempting to include BLUE MAX entry ID while creating MAGIC PHONE voucher must ignore the cross-branch ID
    const { voucher, closedEntries } = erpStore.createBranchClosingCashVoucher({
      branchId: 'br_magic',
      receiveEntryIds: [recvMagic.receiveEntry.id, recvBm.receiveEntry.id],
      supervisorUser: sup,
    });

    expect(closedEntries).toHaveLength(1);
    expect(voucher.supervisorReceivedAmount).toBe(100);
    expect(voucher.branchId).toBe('br_magic');
    expect(erpStore.branchCashCollections.find((c) => c.id === colBm.id)?.voucherId).toBeUndefined();
  });

  it('SupervisorStorePortalView renders unified BranchSelectorBoxes across all modules and localizes Module 9 with t()', () => {
    const viewPath = path.resolve(process.cwd(), 'src/components/SupervisorStorePortalView.tsx');
    const driverPath = path.resolve(process.cwd(), 'src/components/DriverPortalView.tsx');
    const dashPath = path.resolve(process.cwd(), 'src/components/DashboardView.tsx');
    const storePath = path.resolve(process.cwd(), 'src/services/erpStore.ts');
    const src = fs.readFileSync(viewPath, 'utf8');
    const driverSrc = fs.readFileSync(driverPath, 'utf8');
    const dashSrc = fs.readFileSync(dashPath, 'utf8');
    const storeSrc = fs.readFileSync(storePath, 'utf8');

    expect(src).toContain("activeModule === 'daily_vouchers'");
    expect(src).toContain('<BranchSelectorBoxes');
    expect(src).toContain('allBranchBoxData');
    expect(src).toContain('closedDailyCashSig');
    expect(src).toContain("t('Pending Vouchers')");
    expect(src).toContain("t('Completed Vouchers')");
    expect(src).toContain("t('Voucher Time:')");
    expect(src).toContain("t('CREATE ALL VOUCHER')");
    expect(src).toContain("t('Branch Summary')");
    expect(src).toContain("t('Selected Voucher Preview')");
    expect(src).toContain("t('PENDING')");
    expect(src).toContain("t('COMPLETED')");
    expect(src).toContain("t('Included Bills & Receipts')");
    expect(src).toContain('#8E335C');
    expect(src).toContain('#78284C');
    expect(src).toContain('activeVoucherCoverage');
    expect(src).toContain('pendingRowsByBranch');

    expect(driverSrc).toContain('<BranchSelectorBoxes');
    expect(driverSrc).toContain('closedDailyCashSig');
    expect(driverSrc).toContain('branchFilterMode');
    expect(driverSrc).toContain('activeBranchFilter');
    expect(driverSrc).toContain('selectedMultiBranchIds');
    expect(driverSrc).toContain('onToggleMultiple');
    expect(driverSrc).not.toContain('value={selectedBranchId}\n                onChange={(e) => setSelectedBranchId');
    expect(driverSrc).not.toContain('value={manualBranchId}\n                    onChange={(e) => setManualBranchId');
    expect(dashSrc).toContain('<BranchSelectorBoxes');
    expect(dashSrc).toContain('erpStore.branchCashCollections');
    expect(storeSrc).toContain('Math.max(linkedCollection.driverReceivedAmount || 0, linkedCollection.supervisorReceivedAmount || 0)');

    const drvColSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DriverCollectionView.tsx'), 'utf8');
    expect(drvColSrc).toContain('erpStore.branchCashCollections');
    expect(drvColSrc).toContain('driverCashSummary');
    expect(drvColSrc).toContain("activeTab === 'branch_cash'");
    expect(drvColSrc).toContain('<OfficialCashVoucherModal');
    expect(drvColSrc).toContain('closedDailyCashSig');
    expect(drvColSrc).toContain('reconcileClosedDailyCashCollections');
  });

  it('OfficialCashVoucherModal removes Included Cash Receipts from printing, replaces QRs. with QAR., and uses bold side headers with thin/normal values', () => {
    const modalPath = path.resolve(process.cwd(), 'src/components/OfficialCashVoucherModal.tsx');
    const src = fs.readFileSync(modalPath, 'utf8');

    expect(src).not.toContain('Included Cash Receipts');
    expect(src).not.toContain('Included Receipts (');
    expect(src).not.toContain('QRs.');
    expect(src).toContain('The Sum of {cur}.');
    expect(src).toContain('The Sum of ${cur}.');
    expect(src).toContain("const thermalIncludedHtml = '';");
    expect(src).toContain("const officialIncludedHtml = '';");
    expect(src).toContain("const detailedIncludedHtml = '';");
    expect(src).toContain('.field-row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 6px 0; border-bottom: 1px dotted #9E0B57; font-size: 13px; font-weight: 700; }');
    expect(src).toContain('.field-val { flex: 1; text-align: center; color: #111; font-weight: 400;');
    expect(src).toContain('.field-val-em { flex: 1; text-align: center; color: #111; font-weight: 400;');
    expect(src).toContain('.sig-box { border: 1.5px solid #9E0B57; margin-top: 10px; padding: 10px 14px 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; text-align: center; font-size: 12px; font-weight: 700; }');
    expect(src).toContain('.field-lbl { display: flex; justify-content: space-between; font-weight: 700; font-size: 9.5px; }');
    expect(src).toContain('<span className="font-bold">Received from Mr./Messrs.</span>');
    expect(src).toContain('<div className="font-bold">Receiver Sign.');
    expect(src).toContain('grid-cols-3 gap-4 text-center text-xs font-normal');
    // Excel export & Epson TM-U220 preserved
    expect(src).toContain('wsDetails');
    expect(src).toContain('buildEpsonTmU220VoucherText');
  });
});
