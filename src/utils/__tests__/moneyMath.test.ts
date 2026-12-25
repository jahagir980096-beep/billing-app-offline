import { describe, expect, it } from 'vitest';
import {
  addMoney,
  calcInvoiceTotals,
  calcLineTotal,
  computeSalesReturnPnlImpact,
  fromFils,
  isOperatingExpenseCashOut,
  mulMoney,
  roundMoney,
  subMoney,
  sumOperatingExpenses,
  toFils,
} from '../moneyMath';

describe('moneyMath — minor-unit (fils) financial precision', () => {
  it('eliminates IEEE-754 floating-point drift on 0.1 + 0.2 and 1.005 rounding', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(1.004)).toBe(1);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(-0)).toBe(0);
    expect(toFils(19.99)).toBe(1999);
    expect(fromFils(1999)).toBe(19.99);
  });

  it('computes exact multi-line totals, discounts, VAT, and grand total without drift', () => {
    expect(calcLineTotal(3, 33.33, 0)).toBe(99.99);
    expect(calcLineTotal(2, 10.005, 0.01)).toBe(20);

    const totals = calcInvoiceTotals({
      items: [
        { quantity: 1, unitPrice: 0.1, discount: 0 },
        { quantity: 1, unitPrice: 0.2, discount: 0 },
        { quantity: 3, unitPrice: 100.33, discount: 0.99 },
      ],
      globalDiscount: 0.3,
      discountEnabled: true,
      vatEnabled: true,
      vatRate: 5,
    });

    expect(totals.subtotal).toBe(300.3);
    expect(totals.discount).toBe(0.3);
    expect(totals.taxable).toBe(300);
    expect(totals.tax).toBe(15);
    expect(totals.grandTotal).toBe(315);
  });

  it('zeros discounts and VAT cleanly when master switches are OFF', () => {
    const totals = calcInvoiceTotals({
      items: [{ quantity: 2, unitPrice: 50, discount: 10 }],
      globalDiscount: 5,
      discountEnabled: false,
      vatEnabled: false,
      explicitTax: 12,
    });

    expect(totals.lineTotals).toEqual([100]);
    expect(totals.subtotal).toBe(100);
    expect(totals.discount).toBe(0);
    expect(totals.tax).toBe(0);
    expect(totals.grandTotal).toBe(100);
  });

  it('keeps arithmetic consistent across subtraction and multiplication', () => {
    expect(subMoney(100.1, 0.2)).toBe(99.9);
    expect(mulMoney(19.99, 3)).toBe(59.97);
  });
});

describe('P&L accounting parity — Sales Returns & Operating Expenses (BUG-002)', () => {
  it('nets profit to 0.00 when a good-restock full return reverses a QAR 100 sale (cost QAR 80)', () => {
    const originalSaleRev = 100;
    const originalSaleCogs = 80;
    const originalGrossProfit = subMoney(originalSaleRev, originalSaleCogs); // +20

    const returnImpact = computeSalesReturnPnlImpact([
      {
        condition: 'good_restock',
        totalRefund: 100,
        items: [
          {
            itemId: 'w-1',
            nameEn: 'Casio Watch',
            quantity: 1,
            unitPrice: 100,
            purchaseCost: 80,
            discount: 0,
            total: 100,
          },
        ],
      },
    ]);

    expect(returnImpact.totalReturnRevenue).toBe(100);
    expect(returnImpact.restockedCogs).toBe(80);
    expect(returnImpact.profitReduction).toBe(20);

    // ReportsView formula: (rev - returnRev) - (cogs - restockedCogs)
    const reportNetRev = subMoney(originalSaleRev, returnImpact.totalReturnRevenue);
    const reportNetCogs = subMoney(originalSaleCogs, returnImpact.restockedCogs);
    const reportGrossProfit = subMoney(reportNetRev, reportNetCogs);

    // DashboardView formula: originalGrossProfit - profitReduction
    const dashboardGrossProfit = subMoney(originalGrossProfit, returnImpact.profitReduction);

    expect(reportGrossProfit).toBe(0);
    expect(dashboardGrossProfit).toBe(0);
    expect(reportGrossProfit).toBe(dashboardGrossProfit);
  });

  it('records full item cost loss (-80) when a damaged/faulty return cannot be restocked', () => {
    const originalGrossProfit = 20; // sold 100, cost 80
    const returnImpact = computeSalesReturnPnlImpact([
      {
        condition: 'damaged',
        totalRefund: 100,
        items: [
          {
            itemId: 'w-1',
            nameEn: 'Casio Watch',
            quantity: 1,
            unitPrice: 100,
            purchaseCost: 80,
            discount: 0,
            total: 100,
          },
        ],
      },
    ]);

    expect(returnImpact.totalReturnRevenue).toBe(100);
    expect(returnImpact.restockedCogs).toBe(0);
    expect(returnImpact.profitReduction).toBe(100);
    expect(subMoney(originalGrossProfit, returnImpact.profitReduction)).toBe(-80);
  });

  it('includes salary & tea_expense in operating expenses while excluding refund, purchase, supplier_payment, and staff_advance', () => {
    const entries = [
      { type: 'cash_out' as const, category: 'rent', amount: 500 },
      { type: 'cash_out' as const, category: 'salary', amount: 1200 },
      { type: 'cash_out' as const, category: 'tea_expense', amount: 25.5 },
      { type: 'cash_out' as const, category: 'refund', amount: 100 },
      { type: 'cash_out' as const, category: 'purchase', amount: 400 },
      { type: 'cash_out' as const, category: 'supplier_payment', amount: 300 },
      { type: 'cash_out' as const, category: 'staff_advance', amount: 200 },
      { type: 'cash_in' as const, category: 'sale', amount: 900 },
      { type: 'cash_out' as const, category: 'rent', amount: 999, isDeleted: true },
    ];

    expect(isOperatingExpenseCashOut(entries[1])).toBe(true);
    expect(isOperatingExpenseCashOut(entries[3])).toBe(false);
    expect(isOperatingExpenseCashOut(entries[6])).toBe(false);
    expect(sumOperatingExpenses(entries)).toBe(1725.5);
  });
});
