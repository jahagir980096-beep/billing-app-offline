import type { CashbookEntry, LineItem, SalesReturn } from '../types/erp';

/**
 * Minor-unit (fils: 1 QAR = 100 fils) financial arithmetic utilities.
 * Eliminates IEEE-754 floating-point drift (e.g. 0.1 + 0.2 = 0.30000000000000004
 * and (1.005).toFixed(2) = "1.00") across invoices, returns, ledgers, and P&L reports.
 */

const ROUND_EPSILON = 1e-9;

export function toFils(amount: number): number {
  const n = Number(amount);
  if (!Number.isFinite(n) || n === 0) return 0;
  const sign = n < 0 ? -1 : 1;
  const fils = sign * Math.round(Math.abs(n) * 100 + ROUND_EPSILON);
  return Object.is(fils, -0) ? 0 : fils;
}

export function fromFils(fils: number): number {
  if (!Number.isFinite(fils) || fils === 0) return 0;
  const val = Math.round(fils) / 100;
  return Object.is(val, -0) ? 0 : val;
}

export function roundMoney(amount: number): number {
  return fromFils(toFils(amount));
}

export function addMoney(...amounts: number[]): number {
  let sumFils = 0;
  for (const amt of amounts) {
    sumFils += toFils(amt);
  }
  return fromFils(sumFils);
}

export function subMoney(a: number, b: number): number {
  return fromFils(toFils(a) - toFils(b));
}

export function mulMoney(amount: number, multiplier: number): number {
  const a = Number(amount);
  const m = Number(multiplier);
  if (!Number.isFinite(a) || !Number.isFinite(m)) return 0;
  return roundMoney(a * m);
}

export function calcLineTotal(quantity: number, unitPrice: number, discount = 0): number {
  const qty = Number(quantity);
  const price = Number(unitPrice);
  const disc = Number(discount);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) return 0;
  const grossFils = toFils(qty * price);
  const discFils = Number.isFinite(disc) && disc > 0 ? toFils(disc) : 0;
  return fromFils(Math.max(0, grossFils - discFils));
}

export interface CanonicalInvoiceTotalsInput {
  items: Array<{ quantity: number; unitPrice: number; discount?: number }>;
  globalDiscount?: number;
  discountEnabled?: boolean;
  vatEnabled?: boolean;
  vatRate?: number;
  explicitTax?: number;
}

export interface CanonicalInvoiceTotals {
  lineTotals: number[];
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  grandTotal: number;
}

export function calcInvoiceTotals(input: CanonicalInvoiceTotalsInput): CanonicalInvoiceTotals {
  const discountEnabled = input.discountEnabled !== false;
  const vatEnabled = input.vatEnabled !== false;

  let subtotalFils = 0;
  const lineTotals: number[] = [];

  for (const it of input.items) {
    const lineDisc = discountEnabled ? Math.max(0, Number(it.discount || 0)) : 0;
    const lineTotal = calcLineTotal(it.quantity, it.unitPrice, lineDisc);
    lineTotals.push(lineTotal);
    subtotalFils += toFils(lineTotal);
  }

  const discountFils = discountEnabled
    ? Math.min(subtotalFils, Math.max(0, toFils(input.globalDiscount || 0)))
    : 0;
  const taxableFils = Math.max(0, subtotalFils - discountFils);

  let taxFils = 0;
  if (vatEnabled) {
    if (typeof input.explicitTax === 'number' && Number.isFinite(input.explicitTax)) {
      taxFils = Math.max(0, toFils(input.explicitTax));
    } else if (typeof input.vatRate === 'number' && Number.isFinite(input.vatRate) && input.vatRate > 0) {
      taxFils = Math.max(0, toFils((fromFils(taxableFils) * input.vatRate) / 100));
    }
  }

  const grandTotalFils = taxableFils + taxFils;

  return {
    lineTotals,
    subtotal: fromFils(subtotalFils),
    discount: fromFils(discountFils),
    taxable: fromFils(taxableFils),
    tax: fromFils(taxFils),
    grandTotal: fromFils(grandTotalFils),
  };
}

/**
 * Cash-out categories that are NOT operating expenses in P&L:
 * - supplier_payment / purchase: inventory/payable settlements (COGS is recognized at sale)
 * - refund: sales return outflow (accounted as revenue reduction + restocked COGS credit)
 * - staff_advance: recoverable employee receivable/loan (not an expense until deducted/written off)
 * - branch_transfer / cash_transfer: internal cash movement
 */
export const NON_OPERATING_CASH_OUT_CATEGORIES = new Set<string>([
  'supplier_payment',
  'purchase',
  'refund',
  'staff_advance',
  'branch_transfer',
  'cash_transfer',
]);

export function isOperatingExpenseCashOut(
  entry: Pick<CashbookEntry, 'type' | 'category' | 'isDeleted'>
): boolean {
  if (entry.isDeleted) return false;
  if (entry.type !== 'cash_out') return false;
  const cat = String(entry.category || '').trim().toLowerCase();
  return !NON_OPERATING_CASH_OUT_CATEGORIES.has(cat);
}

export function sumOperatingExpenses(
  cashbook: Array<Pick<CashbookEntry, 'type' | 'category' | 'amount' | 'isDeleted'>>
): number {
  let totalFils = 0;
  for (const entry of cashbook) {
    if (isOperatingExpenseCashOut(entry)) {
      totalFils += toFils(entry.amount);
    }
  }
  return fromFils(totalFils);
}

export interface SalesReturnPnlImpact {
  /** Total refunded/credited sales revenue across matching returns */
  totalReturnRevenue: number;
  /** COGS recovered back into sellable inventory (good_restock only) */
  restockedCogs: number;
  /** Net reduction in gross/net profit = totalReturnRevenue - restockedCogs */
  profitReduction: number;
}

/**
 * Canonical P&L adjustment for Sales Returns shared by Dashboard & Profit Reports.
 * - Good restock return: reduces revenue by refund amount AND recovers returned items' COGS,
 *   so net profit drops by (refund - cost), NOT by full refund.
 * - Damaged / faulty return: reduces revenue by refund amount with 0 COGS recovery,
 *   so the unrecoverable item cost is accurately reflected as a loss.
 */
export function computeSalesReturnPnlImpact(
  salesReturns: Array<Pick<SalesReturn, 'items' | 'totalRefund' | 'condition'>>,
  itemFilter?: (item: LineItem) => boolean
): SalesReturnPnlImpact {
  let returnRevFils = 0;
  let restockedCogsFils = 0;

  for (const ret of salesReturns) {
    const items = Array.isArray(ret.items) ? ret.items : [];
    const matchingItems = itemFilter ? items.filter(itemFilter) : items;

    if (itemFilter) {
      if (matchingItems.length === 0) continue;
      for (const it of matchingItems) {
        const qty = Math.max(0, Number(it.quantity) || 0);
        const lineAmt =
          Number.isFinite(Number(it.total)) && Number(it.total) > 0
            ? Number(it.total)
            : mulMoney(Number(it.unitPrice || 0), qty);
        returnRevFils += toFils(lineAmt);
        if (ret.condition === 'good_restock') {
          restockedCogsFils += toFils(mulMoney(Number(it.purchaseCost || 0), qty));
        }
      }
    } else {
      const itemsSumFils = matchingItems.reduce((sum, it) => {
        const qty = Math.max(0, Number(it.quantity) || 0);
        const lineAmt =
          Number.isFinite(Number(it.total)) && Number(it.total) > 0
            ? Number(it.total)
            : mulMoney(Number(it.unitPrice || 0), qty);
        return sum + toFils(lineAmt);
      }, 0);
      const refundFils =
        Number.isFinite(Number(ret.totalRefund)) && Number(ret.totalRefund) > 0
          ? toFils(Number(ret.totalRefund))
          : itemsSumFils;
      returnRevFils += refundFils;

      if (ret.condition === 'good_restock') {
        for (const it of matchingItems) {
          const qty = Math.max(0, Number(it.quantity) || 0);
          restockedCogsFils += toFils(mulMoney(Number(it.purchaseCost || 0), qty));
        }
      }
    }
  }

  return {
    totalReturnRevenue: fromFils(returnRevFils),
    restockedCogs: fromFils(restockedCogsFils),
    profitReduction: fromFils(returnRevFils - restockedCogsFils),
  };
}
