import { describe, expect, it } from 'vitest';
import type { CashbookEntry, PurchaseInvoice, PurchaseReturn, SalesReturn } from '../src/types/erp';
import {
  calculateCashDifference,
  calculateExpectedClosingCash,
  getCashReceivedFromPurchaseReturn,
  getConfirmedPurchaseReturnTotal,
  getCashRefundFromSalesReturn,
  getCreditPurchaseOutstanding,
} from '../src/utils/cashClosingAccounting';

describe('cash closing accounting', () => {
it('expected closing cash contains only real cash in and cash out', () => {
  expect(
    calculateExpectedClosingCash({
      openingCash: 100,
      cashSales: 250,
      otherCashIn: 20,
      purchaseReturnCashReceived: 15,
      salesReturnCashRefunds: 10,
      cashPurchases: 60,
      totalExpenses: 12,
      otherCashOut: 8,
    }),
  ).toBe(295);
});

it('cash difference is actual minus expected', () => {
  expect(calculateCashDifference(290, 295)).toBe(-5);
});

it('sales return total is not mistaken for a cash refund', () => {
  const cashReturn = { totalRefund: 42.5, refundMethod: 'cash', creditNoteIssued: false } as SalesReturn;
  const cardReturn = { totalRefund: 80, refundMethod: 'card', creditNoteIssued: false } as SalesReturn;
  const creditNote = { totalRefund: 25, refundMethod: 'cash', creditNoteIssued: true } as SalesReturn;
  expect(getCashRefundFromSalesReturn(cashReturn)).toBe(42.5);
  expect(getCashRefundFromSalesReturn(cardReturn)).toBe(0);
  expect(getCashRefundFromSalesReturn(creditNote)).toBe(0);
});

it('purchase return total and actual cash received remain separate, including legacy cashbook fallback', () => {
  const returned = { id: 'pret-new', status: 'Received', returnAmount: 100, cashReceivedAmount: 35 } as PurchaseReturn;
  const legacy = { id: 'pret-old', status: 'Received', returnAmount: 70 } as PurchaseReturn;
  const pending = { id: 'pret-pending', status: 'Pending Supplier Confirmation', returnAmount: 60, cashReceivedAmount: 60 } as PurchaseReturn;
  const linked = [{
    id: 'cb-1', type: 'cash_in', category: 'purchase_return', paymentMethod: 'cash', referenceId: 'pret-old', amount: 20,
  }, {
    id: 'cb-legacy', type: 'cash_in', category: 'purchase_return_refund', paymentMethod: 'cash', referenceId: 'pret-old', amount: 7,
  }] as CashbookEntry[];
  expect(getConfirmedPurchaseReturnTotal([returned, legacy, pending])).toBe(170);
  expect(getCashReceivedFromPurchaseReturn(returned, [])).toBe(35);
  expect(getCashReceivedFromPurchaseReturn(legacy, linked)).toBe(27);
  expect(getCashReceivedFromPurchaseReturn(pending, [])).toBe(0);
});

it('credit purchase balance is reported separately from cash purchase and uses unpaid balance', () => {
  const partialCredit = {
    id: 'pur-1', status: 'posted', paymentType: 'credit', totalAmount: 100, paidAmount: 30, balance: 70,
  } as PurchaseInvoice;
  const paidCredit = {
    id: 'pur-2', status: 'posted', paymentType: 'credit', totalAmount: 100, paidAmount: 100, balance: 0,
  } as PurchaseInvoice;
  const legacyCreditNoBalanceField = {
    id: 'pur-3', status: 'posted', paymentType: 'credit', totalAmount: 200, paidAmount: 50,
  } as PurchaseInvoice;
  expect(getCreditPurchaseOutstanding(partialCredit)).toBe(70);
  expect(getCreditPurchaseOutstanding(paidCredit)).toBe(0);
  expect(getCreditPurchaseOutstanding(legacyCreditNoBalanceField)).toBe(150);
});

it('uses integer-cent moneyMath precision without floating-point drift', () => {
  expect(
    calculateExpectedClosingCash({
      openingCash: 0.1,
      cashSales: 0.2,
      otherCashIn: 0,
      purchaseReturnCashReceived: 10.15,
      salesReturnCashRefunds: 0.05,
      cashPurchases: 0,
      totalExpenses: 0.1,
      otherCashOut: 0,
    }),
  ).toBe(10.3);
  expect(calculateCashDifference(10.3, 10.1)).toBe(0.2);
});
});
