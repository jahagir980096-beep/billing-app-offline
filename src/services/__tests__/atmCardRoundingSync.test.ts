import { beforeEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  getAdminPortalKpis,
  getAdminSalesHistory,
  getAllBranchesOverviewSummary,
} from '../adminPortalAnalytics';

function setupCleanBranchStore() {
  erpStore.branches = [
    { id: 'br-a', name: 'Magic Phone', shopName: 'Magic Phone', branchCode: '001', isActive: true } as any,
    { id: 'br-b', name: 'Blue Max', shopName: 'Blue Max', branchCode: '002', isActive: true } as any,
  ];
  erpStore.activeBranchId = 'br-a';
  erpStore.openedBranchId = 'br-a';
  erpStore.settings = {
    ...erpStore.settings,
    currency: 'QAR',
    cardProcessingFeePercent: 2.5,
    cardServiceChargeEnabled: true,
    cardServiceChargeQar: 1,
    minProfitQar: 1,
  };
  erpStore.sales = [];
  erpStore.heldInvoices = [];
  erpStore.salesReturns = [];
  erpStore.purchases = [];
  erpStore.purchaseReturns = [];
  erpStore.serviceJobs = [];
  erpStore.cashbook = [];
  erpStore.dailyCashRecords = [];
  erpStore.parties = [];
  erpStore.partyTransactions = [];
  erpStore.stockBatches = [];
  erpStore.mobilePhones = [];
  erpStore.watches = [];
  erpStore.accessories = [
    {
      id: 'acc-round-1',
      branchId: 'br-a',
      nameEn: 'Premium AirPods Pro',
      category: 'Audio',
      barcode: 'BC-RND-01',
      purchasePrice: 400,
      sellingPrice: 700,
      stock: 50,
      minStockAlert: 1,
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
  ];
  erpStore.noStockServices = [];
}

/**
 * Helper: finds an exact Gross Card amount (with 2.5% fee, 1 QAR service charge, and optional Tips)
 * whose unrounded raw Net Balance equals `targetRawNet` to 2 decimals.
 */
function grossForRawNet(targetRawNet: number, tips = 0): number {
  const approx = Math.round(((targetRawNet + 1 + tips) / 0.975) * 100) / 100;
  for (let deltaCents = -5; deltaCents <= 5; deltaCents++) {
    const candidate = Math.round(approx * 100 + deltaCents) / 100;
    const fee = Math.round(candidate * 2.5) / 100;
    const rawNet = Math.round((candidate - fee - 1 - tips) * 100) / 100;
    if (Math.abs(rawNet - targetRawNet) < 0.0001) {
      return candidate;
    }
  }
  throw new Error(`Could not find gross for rawNet=${targetRawNet}, tips=${tips}`);
}

describe('MY ERP SHOP — ATM Card NET BALANCE Whole-QAR Rounding & Cash Closing Synchronization', () => {
  beforeEach(() => {
    setupCleanBranchStore();
  });

  const requiredCases: Array<{
    targetRawNet: number;
    expectedRoundedNet: number;
    tips: number;
    expectedDirection: 'down' | 'up';
  }> = [
    { targetRawNet: 650.14, expectedRoundedNet: 650, tips: 0, expectedDirection: 'down' },
    { targetRawNet: 650.49, expectedRoundedNet: 650, tips: 10, expectedDirection: 'down' },
    { targetRawNet: 650.50, expectedRoundedNet: 651, tips: 0, expectedDirection: 'up' },
    { targetRawNet: 650.51, expectedRoundedNet: 651, tips: 10, expectedDirection: 'up' },
    { targetRawNet: 650.99, expectedRoundedNet: 651, tips: 5, expectedDirection: 'up' },
  ];

  for (const tc of requiredCases) {
    it(`rounds raw NET BALANCE ${tc.targetRawNet.toFixed(2)} -> ${tc.expectedRoundedNet} QAR via 2.5% Card Fee only & syncs all 12 accounting checkpoints`, async () => {
      const gross = grossForRawNet(tc.targetRawNet, tc.tips);
      const originalFee = Math.round(gross * 2.5) / 100;
      const netRoundingDelta = Math.round((tc.expectedRoundedNet - tc.targetRawNet) * 100) / 100;
      const expectedAdjustedFee = Math.round((originalFee - netRoundingDelta) * 100) / 100;

      // 1-6. Settlement preview check (Desktop + Mobile POS engine)
      const calc = erpStore.calculateCardSettlement(gross, undefined, tc.tips);
      expect(calc.roundingValidationError).toBeUndefined();
      expect(calc.cardGrossAmount).toBe(gross);
      expect(calc.cardTipsAmount).toBe(tc.tips); // Tips 100% untouched
      expect(calc.cardServiceChargeAmount).toBe(1); // 1 QAR Real Service Charge 100% untouched
      expect(calc.originalCardFeeAmount).toBe(originalFee);
      expect(calc.cardFeeAmount).toBe(expectedAdjustedFee);
      expect(calc.rawCardNetAmount).toBe(tc.targetRawNet);
      expect(calc.cardNetAmount).toBe(tc.expectedRoundedNet);
      expect(Number.isInteger(calc.cardNetAmount)).toBe(true); // Zero decimal dirhams
      // Mathematical conservation invariant: Gross - AdjustedFee - 1 - Tips === Final Rounded NET
      expect(
        Number((gross - calc.cardFeeAmount - calc.cardServiceChargeAmount - calc.cardTipsAmount).toFixed(2))
      ).toBe(tc.expectedRoundedNet);

      if (tc.expectedDirection === 'up') {
        expect(calc.cardFeeAmount).toBeLessThan(calc.originalCardFeeAmount);
      } else {
        expect(calc.cardFeeAmount).toBeGreaterThan(calc.originalCardFeeAmount);
      }

      // Post actual Sales Invoice into ERP store
      const saleDate = '2026-12-07';
      const inv = await erpStore.postSalesInvoice(
        {
          branchId: 'br-a',
          invoiceNumber: `INV-RND-${Math.round(tc.targetRawNet * 100)}`,
          saleDate,
          saleTime: '11:00 AM',
          type: 'accessory',
          customerName: 'Card Rounding Customer',
          items: [
            {
              itemId: 'acc-round-1',
              itemType: 'accessory',
              nameEn: 'Premium AirPods Pro',
              barcode: 'BC-RND-01',
              quantity: 1,
              unitPrice: gross,
              purchaseCost: 400,
              discount: 0,
              total: gross,
            },
          ],
          subtotal: gross,
          discount: 0,
          tax: 0,
          grandTotal: gross,
          paymentMethod: 'card',
          paidAmount: gross,
          balance: 0,
          cardTipsAmount: tc.tips,
          cardTipsRecipientType: tc.tips > 0 ? 'driver' : undefined,
          cardTipsRecipientName: tc.tips > 0 ? 'Hassan Driver' : undefined,
          status: 'posted',
          createdBy: 'Super Admin',
        } as any,
        'Super Admin',
        'super_admin'
      );

      // 6 & 7. Saved Invoice Final ATM Card NET BALANCE & Card Machine Amount
      expect(inv.cardNetAmount).toBe(tc.expectedRoundedNet);
      expect(inv.cardFeeAmount).toBe(expectedAdjustedFee);
      expect(inv.originalCardFeeAmount).toBe(originalFee);
      expect(inv.cardServiceChargeAmount).toBe(1);
      expect(inv.cardTipsAmount).toBe(tc.tips);

      // 8. Payment Ledger (Cashbook) records Final ATM Card NET BALANCE under 'card' — NOT physical cash
      const cardLedgerEntries = erpStore.cashbook.filter(
        (c) => c.referenceId === inv.id && c.paymentMethod === 'card'
      );
      expect(cardLedgerEntries).toHaveLength(1);
      expect(cardLedgerEntries[0].amount).toBe(tc.expectedRoundedNet);
      const cashLedgerEntries = erpStore.cashbook.filter(
        (c) => c.referenceId === inv.id && c.paymentMethod === 'cash'
      );
      expect(cashLedgerEntries).toHaveLength(0);

      // 9 & 10. Card Collection & Daily Cash Closing Synchronization (Cash Drawer stays 0!)
      const daily = erpStore.computeLiveCashSummary(saleDate, 0, 'br-a', saleDate, 'all');
      expect(daily.cardSalesNet).toBe(tc.expectedRoundedNet);
      expect(daily.cardFeeTotal).toBe(expectedAdjustedFee);
      expect(daily.cardServiceChargeTotal).toBe(1);
      expect(daily.cardTipsTotal).toBe(tc.tips);
      expect(daily.cashSales).toBe(0); // Never mixed into Cash Drawer!
      expect(daily.expectedClosingCash).toBe(0); // Cash in Hand strictly unaffected by Card payment!

      // 11. Sales Report (Admin Portal KPIs, Sales History, All-Branches Overview)
      const kpis = getAdminPortalKpis('br-a', saleDate, '2026-12');
      expect(kpis.cardNetToday).toBe(tc.expectedRoundedNet);
      expect(kpis.todaySalesNet).toBe(tc.expectedRoundedNet);
      expect(kpis.cashInHand).toBe(0);

      const salesHist = getAdminSalesHistory({
        branchId: 'br-a',
        preset: 'today',
        todayStr: saleDate,
      });
      expect(salesHist.totalCardNet).toBe(tc.expectedRoundedNet);
      expect(salesHist.totalNet).toBe(tc.expectedRoundedNet);

      const overview = getAllBranchesOverviewSummary(saleDate, '2026-12');
      const brACard = overview.branches.find((b) => b.branchId === 'br-a')!;
      expect(brACard.cardCollection).toBe(tc.expectedRoundedNet);
      expect(brACard.cashCollection).toBe(0);

      // 12. Profit Report (Net Revenue = Final Rounded NET; Net Profit = Final Rounded NET - COGS)
      const monthly = erpStore.getMonthlyFinancialSummary('2026-12', 'br-a');
      expect(monthly.salesNetRevenue).toBe(tc.expectedRoundedNet);
      expect(monthly.monthlyProfit).toBe(Number((tc.expectedRoundedNet - 400).toFixed(2)));
      expect(erpStore.getSaleNetProfit(inv)).toBe(Number((tc.expectedRoundedNet - 400).toFixed(2)));
    });
  }

  it('returns validation error and blocks posting when 2.5% Card Fee cannot absorb upward rounding adjustment', async () => {
    // 11.79 QAR -> 2.5% fee = 0.29 QAR, 1 QAR service -> rawNet = 10.50 -> rounds UP to 11 (+0.50 > 0.29 fee!)
    const calc = erpStore.calculateCardSettlement(11.79, undefined, 0);
    expect(calc.roundingValidationError).toBeDefined();
    expect(calc.roundingValidationError).toContain('Insufficient 2.5% Card Fee');
    expect(calc.cardFeeAmount).toBeGreaterThanOrEqual(0); // Never negative!

    await expect(
      erpStore.postSalesInvoice(
        {
          branchId: 'br-a',
          invoiceNumber: 'INV-RND-BLOCK',
          saleDate: '2026-12-07',
          saleTime: '11:30 AM',
          type: 'accessory',
          customerName: 'Small Card Customer',
          items: [
            {
              itemId: 'acc-round-1',
              itemType: 'accessory',
              nameEn: 'Premium AirPods Pro',
              barcode: 'BC-RND-01',
              quantity: 1,
              unitPrice: 11.79,
              purchaseCost: 5,
              discount: 0,
              total: 11.79,
            },
          ],
          subtotal: 11.79,
          discount: 0,
          tax: 0,
          grandTotal: 11.79,
          paymentMethod: 'card',
          paidAmount: 11.79,
          balance: 0,
          status: 'posted',
          createdBy: 'Super Admin',
        } as any,
        'Super Admin',
        'super_admin'
      )
    ).rejects.toThrow(/Insufficient 2\.5% Card Fee/i);
  });

  it('syncs old fractional historical card bills (e.g. 700 with 10 tips -> 672, 500 -> 487) to updated whole-QAR settlement while preserving service charge & tips', () => {
    const legacySale500 = {
      id: 'sale-legacy-1',
      branchId: 'br-a',
      invoiceNumber: 'INV-OLD-001',
      saleDate: '2026-11-01',
      paymentMethod: 'card' as const,
      grandTotal: 500,
      paidAmount: 500,
      cardGrossAmount: 500,
      cardFeePercent: 2.5,
      cardFeeAmount: 12.5,
      cardServiceChargeAmount: 1,
      cardTipsAmount: 0,
      cardTotalDeduction: 13.5,
      cardNetAmount: 486.5,
    };
    const bd500 = erpStore.getSaleCardBreakdown(legacySale500);
    expect(bd500.cardNetAmount).toBe(487);
    expect(bd500.cardFeeAmount).toBe(12);
    expect(bd500.cardServiceChargeAmount).toBe(1);
    expect(bd500.cardTotalDeduction).toBe(13);

    const legacySale700WithTips = {
      id: 'sale-legacy-700',
      branchId: 'br-a',
      invoiceNumber: 'INV-OLD-700',
      saleDate: '2026-12-07',
      paymentMethod: 'card' as const,
      grandTotal: 700,
      paidAmount: 700,
      cardGrossAmount: 700,
      cardFeePercent: 2.5,
      cardFeeAmount: 17.5,
      cardServiceChargeAmount: 1,
      cardTipsAmount: 10,
      cardTotalDeduction: 28.5,
      cardNetAmount: 671.5,
    };
    const bd700 = erpStore.getSaleCardBreakdown(legacySale700WithTips);
    expect(bd700.cardNetAmount).toBe(672);
    expect(bd700.cardFeeAmount).toBe(17);
    expect(bd700.cardServiceChargeAmount).toBe(1);
    expect(bd700.cardTipsAmount).toBe(10);
    expect(bd700.cardTotalDeduction).toBe(28);
  });
});
