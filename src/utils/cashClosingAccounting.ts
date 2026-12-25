import type { CashbookEntry, PurchaseInvoice, PurchaseReturn, SalesReturn } from '../types/erp';
import { addMoney, roundMoney, subMoney } from './moneyMath';

export interface CashClosingExpectedInputs {
  openingCash: number;
  cashSales: number;
  otherCashIn: number;
  purchaseReturnCashReceived: number;
  salesReturnCashRefunds: number;
  cashPurchases: number;
  totalExpenses: number;
  otherCashOut: number;
}

const amount = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? roundMoney(parsed) : 0;
};

export function calculateExpectedClosingCash(inputs: CashClosingExpectedInputs): number {
  const totalIn = addMoney(
    amount(inputs.openingCash),
    amount(inputs.cashSales),
    amount(inputs.otherCashIn),
    amount(inputs.purchaseReturnCashReceived)
  );
  const totalOut = addMoney(
    amount(inputs.salesReturnCashRefunds),
    amount(inputs.cashPurchases),
    amount(inputs.totalExpenses),
    amount(inputs.otherCashOut)
  );
  return subMoney(totalIn, totalOut);
}

export function calculateCashDifference(actualCash: number, expectedCash: number): number {
  return subMoney(amount(actualCash), amount(expectedCash));
}

export function getCashRefundFromSalesReturn(ret: SalesReturn): number {
  if (ret.creditNoteIssued) return 0;
  const method = String(ret.refundMethod || '').trim().toLowerCase();
  if (method !== 'cash' && method !== 'cash_refund' && method !== 'cash refund') return 0;
  if (typeof ret.cashRefundAmount === 'number') {
    return Math.max(0, amount(ret.cashRefundAmount));
  }
  const itemsSum = addMoney(
    ...(ret.items || []).map((it) =>
      Math.max(0, amount(it.total || amount(it.unitPrice) * Number(it.quantity || 0)))
    )
  );
  const effectiveRefund = amount(ret.totalRefund) > 0 ? amount(ret.totalRefund) : itemsSum;
  return Math.max(0, roundMoney(effectiveRefund));
}

export function isConfirmedPurchaseReturn(ret: PurchaseReturn): boolean {
  return ret.status === 'Received' || ret.status === 'Defective';
}

export function getCashReceivedFromPurchaseReturn(
  ret: PurchaseReturn,
  linkedCashbook: CashbookEntry[]
): number {
  if (!isConfirmedPurchaseReturn(ret)) return 0;
  if (typeof ret.cashReceivedAmount === 'number') {
    return Math.max(0, amount(ret.cashReceivedAmount));
  }
  return linkedCashbook
    .filter(
      (entry) =>
        !entry.isDeleted &&
        entry.type === 'cash_in' &&
        ['purchase_return', 'purchase_return_refund'].includes(entry.category) &&
        String(entry.paymentMethod || 'cash').trim().toLowerCase() === 'cash' &&
        entry.referenceId === ret.id
    )
    .reduce((sum, entry) => addMoney(sum, Math.max(0, amount(entry.amount))), 0);
}

export function getConfirmedPurchaseReturnTotal(returns: PurchaseReturn[]): number {
  return returns
    .filter(isConfirmedPurchaseReturn)
    .reduce((sum, ret) => addMoney(sum, Math.max(0, amount(ret.returnAmount))), 0);
}

export function getCreditPurchaseOutstanding(purchase: PurchaseInvoice): number {
  if (purchase.isDeleted || purchase.status !== 'posted' || purchase.goodsReceiptOnly) return 0;
  const total = Math.max(0, amount(purchase.totalAmount));
  const paid = Math.max(0, amount(purchase.paidAmount));
  const derivedBalance = Math.max(0, subMoney(total, paid));
  const explicitBalance = typeof purchase.balance === 'number' ? Math.max(0, amount(purchase.balance)) : undefined;
  if (purchase.paymentType !== 'credit' && (explicitBalance ?? 0) <= 0) return 0;
  if (explicitBalance !== undefined) {
    if (explicitBalance > 0) return explicitBalance;
    if (purchase.paymentType === 'credit' && paid < total) return derivedBalance;
    return 0;
  }
  return derivedBalance;
}
