import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { erpStore } from '../erpStore';
import {
  ensureRechargeProfitNonStockItem,
  syncRechargeMonthlyProfitToErp,
  voidRechargeMonthlyProfitInErp,
} from '../rechargeService';
import type { RechargeMonthClosing } from '../../types/recharge';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Recharge Monthly Closing Automatic Profit Integration', () => {
  it('creates dynamic Non-Stock Profit Items (zero stock deduction), Automatic Profit Invoice (separate line per type), single Daily Cash entry (zero double-counting), duplicate protection & Admin unlock rollback', () => {
    const origSales = [...erpStore.sales];
    const origCashbook = [...erpStore.cashbook];
    const origAcc = [...erpStore.accessories];
    const origBranches = [...erpStore.branches];

    try {
      erpStore.branches = [
        {
          id: 'br-test-rch',
          name: 'Magic Phone',
          shopName: 'Magic Phone',
          branchCode: 'MP-01',
          isActive: true,
        } as any,
      ];
      erpStore.sales = [];
      erpStore.cashbook = [];
      erpStore.accessories = [];

      const closing: RechargeMonthClosing = {
        id: 'rch_close_br-test-rch_2026-12',
        branchId: 'br-test-rch',
        branchName: 'Magic Phone',
        monthKey: '2026-12',
        invoiceNumber: 'RCH-INV-MP01-202612',
        status: 'CLOSED',
        isLocked: true,
        closedByUserId: 'emp-sales-1',
        closedByUserName: 'Usman',
        closedByRole: 'Salesman',
        closedAt: '2026-12-31T20:00:00Z',
        closingDate: '2026-12-31',
        operatorSummaries: [
          {
            operatorId: 'vodafone',
            operatorName: 'Vodafone',
            openingBalance: 1000,
            moneyAdded: 500,
            totalRecharge: 2000,
            totalCollected: 2000,
            totalProfit: 509,
            closingBalance: 1500,
            transactionCount: 25,
          },
          {
            operatorId: 'ooredoo',
            operatorName: 'Ooredoo',
            openingBalance: 800,
            moneyAdded: 400,
            totalRecharge: 1500,
            totalCollected: 1500,
            totalProfit: 300,
            closingBalance: 1200,
            transactionCount: 18,
          },
        ],
        totalOpeningBalance: 1800,
        totalMoneyAdded: 900,
        totalRechargeSales: 3500,
        totalCollected: 3500,
        totalMonthlyProfit: 809,
        totalClosingBalance: 2700,
        totalTransactions: 43,
        dailyPostId: 'dp-1',
        cashPostId: 'cp-1',
        postedToDailySales: true,
        postedToDailyCash: true,
        updatedAt: '2026-12-31T20:00:00Z',
      };

      const actor = { id: 'emp-sales-1', name: 'Usman', role: 'salesman' as const };

      // 1. First sync: creates Non-Stock items, Automatic Profit Invoice, and ONE Daily Cash entry
      const first = syncRechargeMonthlyProfitToErp(closing, actor);
      expect(first.duplicateInvoicePrevented).toBe(false);
      expect(first.duplicateCashPrevented).toBe(false);

      // Non-Stock Items created in Item Master with zero stock
      expect(first.nonStockItems).toHaveLength(2);
      expect(first.nonStockItems.map((i) => i.nameEn)).toEqual(['Vodafone Profit', 'Ooredoo Profit']);
      first.nonStockItems.forEach((item) => {
        expect(item.noStockServiceWork).toBe(true);
        expect(item.stock).toBe(0);
        expect(item.category).toBe('Recharge Profit');
      });

      // Dynamic future Recharge Type creates its own Non-Stock Profit Item automatically
      const futureItem = ensureRechargeProfitNonStockItem('br-test-rch', 'lyca_mobile', 'Lyca Mobile');
      expect(futureItem.nameEn).toBe('Lyca Mobile Profit');
      expect(futureItem.noStockServiceWork).toBe(true);
      expect(futureItem.stock).toBe(0);

      // Automatic Profit Invoice has separate line items for Vodafone (509) and Ooredoo (300) = 809 QAR
      expect(first.invoice.invoiceNumber).toBe('RCH-INV-MP01-202612');
      expect(first.invoice.grandTotal).toBe(809);
      expect(first.invoice.items).toHaveLength(2);
      expect(first.invoice.items[0].nameEn).toBe('Vodafone Profit');
      expect(first.invoice.items[0].total).toBe(509);
      expect(first.invoice.items[0].isNoStockService).toBe(true);
      expect(first.invoice.items[1].nameEn).toBe('Ooredoo Profit');
      expect(first.invoice.items[1].total).toBe(300);
      expect(first.invoice.items[1].isNoStockService).toBe(true);

      // Daily Cash Closing includes 809 QAR ONCE (ZERO double-counting between sales & cashbook!)
      const cashSummary = erpStore.computeLiveCashSummary('2026-12-31', undefined, 'br-test-rch');
      expect(cashSummary.rechargeDailyProfit).toBe(809);
      expect(cashSummary.expectedClosingCash).toBe(809);

      // 2. Duplicate Protection: second call for the same month NEVER creates a 2nd invoice or 2nd Daily Cash entry
      const second = syncRechargeMonthlyProfitToErp(closing, actor);
      expect(second.duplicateInvoicePrevented).toBe(true);
      expect(second.duplicateCashPrevented).toBe(true);
      expect(erpStore.sales.filter((s) => s.status !== 'cancelled')).toHaveLength(1);
      expect(erpStore.cashbook.filter((c) => !c.isDeleted)).toHaveLength(1);

      // 3. Admin Unlock Rollback cleanly voids the profit invoice & cashbook entry
      voidRechargeMonthlyProfitInErp('br-test-rch', '2026-12', 'Admin correction');
      expect(erpStore.sales[0].status).toBe('cancelled');
      expect(erpStore.cashbook[0].isDeleted).toBe(true);
      const afterVoid = erpStore.computeLiveCashSummary('2026-12-31', undefined, 'br-test-rch');
      expect(afterVoid.rechargeDailyProfit).toBe(0);
      expect(afterVoid.expectedClosingCash).toBe(0);
    } finally {
      erpStore.sales = origSales;
      erpStore.cashbook = origCashbook;
      erpStore.accessories = origAcc;
      erpStore.branches = origBranches;
    }
  });

  it('allows non-admin branch staff to close & bill Recharge and always displays Profit Item Names in Close Month modal', () => {
    const viewSrc = fs.readFileSync(path.join(ROOT, 'src/components/RechargeManagementView.tsx'), 'utf8');

    // Non-admin staff can close month (closedByRole: isAdmin ? 'Admin' : 'Salesman')
    expect(viewSrc).toContain("closedByRole: isAdmin ? 'Admin' : 'Salesman'");
    // Close Month modal always shows each operator's Profit Name (Non-Stock)
    expect(viewSrc).toContain('Automatic Non-Stock Profit Invoice Items');
    expect(viewSrc).toContain('{line.label} Profit');
    expect(viewSrc).toContain('Total Monthly Profit (→ Daily Cash)');
    // Upgraded top header bar present
    expect(viewSrc).toContain('RECHARGE MANAGEMENT');
  });
});
