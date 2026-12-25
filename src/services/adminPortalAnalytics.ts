import { erpStore } from './erpStore';
import type { EmployeeUser, PurchaseInvoice, SalesInvoice } from '../types/erp';
import { resolveUserBranchScope } from './supervisorDriverStoreService';
import {
  getQatarMonthKey,
  getQatarTodayYmd,
  getRecordQatarDateKey,
  shiftYmdDate,
} from '../utils/qatarDate';
import { addMoney, roundMoney, subMoney } from '../utils/moneyMath';

export type SalesHistoryDatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export interface AdminPortalKpis {
  todaySalesNet: number;
  todaySalesGross: number;
  todaySalesCount: number;
  totalSalesInvoices: number;
  todayPurchaseTotal: number;
  todayPurchaseCount: number;
  totalPurchaseInvoices: number;
  cashInHand: number;
  cardGrossToday: number;
  cardFeeToday: number;
  cardServiceToday: number;
  cardTipsToday: number;
  cardNetToday: number;
  monthlyNetProfit: number;
  monthlyRevenueNet: number;
  monthlyExpenses: number;
  totalStockUnits: number;
  totalStockValue: number;
  customerOutstanding: number;
  supplierOutstanding: number;
}

export interface AdminSalesHistoryRow {
  id: string;
  invoiceNumber: string;
  date: string;
  time: string;
  branchId: string;
  branchName: string;
  customerName: string;
  productNames: string;
  imeis: string;
  quantity: number;
  cashAmount: number;
  cardAmount: number;
  cardNetAmount: number;
  tipsAmount: number;
  tipsRecipient: string;
  totalAmount: number;
  netRevenue: number;
  paymentMethod: string;
  paymentStatus: 'Paid' | 'Partial' | 'Credit';
  employeeName: string;
  raw: SalesInvoice;
}

export interface AdminPurchaseHistoryRow {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  supplierId: string;
  branchId: string;
  branchName: string;
  date: string;
  time: string;
  productNames: string;
  imeis: string;
  quantity: number;
  purchaseAmount: number;
  paidAmount: number;
  remainingDue: number;
  paymentStatus: 'Paid' | 'Partial' | 'Credit';
  raw: PurchaseInvoice;
}

export interface AdminBranchPerformanceRow {
  branchId: string;
  branchName: string;
  branchCode: string;
  salesInvoices: number;
  salesNet: number;
  purchaseInvoices: number;
  purchaseTotal: number;
  cashCollected: number;
  cardNet: number;
  tipsTotal: number;
  monthlyProfit: number;
  stockUnits: number;
  stockValue: number;
}

export interface AdminEmployeeSalesRow {
  employeeName: string;
  invoiceCount: number;
  salesNet: number;
  cashAmount: number;
  cardAmount: number;
  tipsAmount: number;
}

export interface AdminChartPoint {
  key: string;
  label: string;
  salesNet: number;
  purchaseTotal: number;
  profit: number;
}

export function resolveDatePresetRange(
  preset: SalesHistoryDatePreset,
  todayStr: string = getQatarTodayYmd(),
  customFrom?: string,
  customTo?: string
): { dateFrom: string; dateTo: string } {
  if (preset === 'today') {
    return { dateFrom: todayStr, dateTo: todayStr };
  }
  if (preset === 'yesterday') {
    const y = shiftYmdDate(todayStr, -1);
    return { dateFrom: y, dateTo: y };
  }
  if (preset === 'week') {
    return { dateFrom: shiftYmdDate(todayStr, -6), dateTo: todayStr };
  }
  if (preset === 'month') {
    return { dateFrom: `${todayStr.slice(0, 7)}-01`, dateTo: todayStr };
  }
  return {
    dateFrom: customFrom || todayStr,
    dateTo: customTo || todayStr,
  };
}

export function getAdminPortalKpis(
  branchId: string,
  todayStr: string = getQatarTodayYmd(),
  monthKey: string = getQatarMonthKey()
): AdminPortalKpis {
  const sales = erpStore
    .filterByBranch(erpStore.sales, branchId)
    .filter((s) => s.status === 'posted' && !s.isDeleted);
  const purchases = erpStore
    .filterByBranch(erpStore.purchases, branchId)
    .filter((p) => p.status === 'posted' && !p.isDeleted);

  const todaySales = sales.filter((s) => getRecordQatarDateKey(s.saleDate, s.createdAt) === todayStr);
  const todayPurchases = purchases.filter(
    (p) => getRecordQatarDateKey(p.purchaseDate, p.createdAt) === todayStr
  );

  const todaySalesNet = roundMoney(
    todaySales.reduce((sum, s) => addMoney(sum, erpStore.getSaleNetRevenue(s)), 0)
  );
  const todaySalesGross = roundMoney(
    todaySales.reduce((sum, s) => addMoney(sum, Number(s.grandTotal || 0)), 0)
  );
  const todayPurchaseTotal = roundMoney(
    todayPurchases.reduce((sum, p) => addMoney(sum, Number(p.totalAmount || 0)), 0)
  );

  let cardGrossToday = 0;
  let cardFeeToday = 0;
  let cardServiceToday = 0;
  let cardTipsToday = 0;
  let cardNetToday = 0;
  todaySales.forEach((s) => {
    const bd = erpStore.getSaleCardBreakdown(s);
    if (!bd.isCardSale) return;
    cardGrossToday = addMoney(cardGrossToday, bd.cardGrossAmount);
    cardFeeToday = addMoney(cardFeeToday, bd.cardFeeAmount);
    cardServiceToday = addMoney(cardServiceToday, bd.cardServiceChargeAmount);
    cardTipsToday = addMoney(cardTipsToday, bd.cardTipsAmount);
    cardNetToday = addMoney(cardNetToday, bd.cardNetAmount);
  });

  const branchCashbook = erpStore.filterByBranch(erpStore.cashbook, branchId);
  const cashInHand = roundMoney(
    branchCashbook.reduce((acc, entry) => {
      if (entry.paymentMethod !== 'cash') return acc;
      return entry.type === 'cash_in'
        ? addMoney(acc, Number(entry.amount || 0))
        : subMoney(acc, Number(entry.amount || 0));
    }, 0)
  );

  const monthly = erpStore.getMonthlyFinancialSummary(monthKey, branchId);

  const mobiles = erpStore
    .filterByBranch(erpStore.mobilePhones, branchId)
    .filter((m) => m.status === 'in_stock');
  const watches = erpStore
    .filterByBranch(erpStore.watches, branchId)
    .filter((w) => Number(w.stock || 0) > 0);
  const accessories = erpStore.filterByBranch(erpStore.accessories, branchId);

  const totalStockUnits =
    mobiles.length +
    watches.reduce((sum, w) => sum + Math.max(0, Number(w.stock || 0)), 0) +
    accessories.reduce((sum, a) => sum + Math.max(0, Number(a.stock || 0)), 0);

  const totalStockValue = roundMoney(
    mobiles.reduce((s, m) => addMoney(s, Number(m.purchasePrice || 0)), 0) +
      watches.reduce(
        (s, w) => addMoney(s, roundMoney(Number(w.purchasePrice || 0) * Math.max(0, Number(w.stock || 0)))),
        0
      ) +
      accessories.reduce(
        (s, a) => addMoney(s, roundMoney(Number(a.purchasePrice || 0) * Math.max(0, Number(a.stock || 0)))),
        0
      )
  );

  const parties = erpStore
    .filterByBranch(erpStore.parties, branchId)
    .filter((p) => !p.isDeleted);
  let customerOutstanding = 0;
  let supplierOutstanding = 0;
  parties.forEach((p) => {
    const bal = Number(p.currentBalance || 0);
    if ((p.type === 'customer' || p.type === 'both') && bal > 0) {
      customerOutstanding = addMoney(customerOutstanding, bal);
    }
    if ((p.type === 'supplier' || p.type === 'both') && bal < 0) {
      supplierOutstanding = addMoney(supplierOutstanding, Math.abs(bal));
    }
  });

  return {
    todaySalesNet,
    todaySalesGross,
    todaySalesCount: todaySales.length,
    totalSalesInvoices: sales.length,
    todayPurchaseTotal,
    todayPurchaseCount: todayPurchases.length,
    totalPurchaseInvoices: purchases.length,
    cashInHand,
    cardGrossToday,
    cardFeeToday,
    cardServiceToday,
    cardTipsToday,
    cardNetToday,
    monthlyNetProfit: monthly.monthlyProfit,
    monthlyRevenueNet: monthly.salesNetRevenue,
    monthlyExpenses: monthly.operatingExpenses,
    totalStockUnits,
    totalStockValue,
    customerOutstanding,
    supplierOutstanding,
  };
}

export function getAdminSalesHistory(options: {
  branchId: string;
  preset: SalesHistoryDatePreset;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  todayStr?: string;
}): {
  rows: AdminSalesHistoryRow[];
  totalGross: number;
  totalNet: number;
  totalCash: number;
  totalCardGross: number;
  totalCardNet: number;
  totalTips: number;
  totalQty: number;
} {
  const { dateFrom, dateTo } = resolveDatePresetRange(
    options.preset,
    options.todayStr || getQatarTodayYmd(),
    options.dateFrom,
    options.dateTo
  );
  const q = (options.search || '').trim().toLowerCase();

  const sales = erpStore
    .filterByBranch(erpStore.sales, options.branchId)
    .filter((s) => s.status === 'posted' && !s.isDeleted)
    .filter((s) => {
      const d = getRecordQatarDateKey(s.saleDate, s.createdAt);
      return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const rows: AdminSalesHistoryRow[] = [];
  let totalGross = 0;
  let totalNet = 0;
  let totalCash = 0;
  let totalCardGross = 0;
  let totalCardNet = 0;
  let totalTips = 0;
  let totalQty = 0;

  sales.forEach((s) => {
    const items = s.items || [];
    const productNames = items.map((i) => i.nameEn).filter(Boolean).join(', ') || '—';
    const imeis = items.map((i) => i.imei1 || i.serialNumber).filter(Boolean).join(', ') || '—';
    const quantity = items.reduce((sum, i) => sum + Math.max(0, Number(i.quantity || 0)), 0);

    const bd = erpStore.getSaleCardBreakdown(s);
    let cashAmount = 0;
    let cardAmount = 0;
    if (s.paymentMethod === 'cash') {
      cashAmount = roundMoney(Number(s.paidAmount || s.grandTotal || 0));
    } else if (s.paymentMethod === 'split' && s.splitPayment) {
      cashAmount = roundMoney(Number(s.splitPayment.cash || 0));
      cardAmount = roundMoney(Number(s.splitPayment.card || 0));
    } else if (bd.isCardSale) {
      cardAmount = bd.cardGrossAmount;
    }

    const totalAmount = roundMoney(Number(s.grandTotal || 0));
    const paid = roundMoney(Number(s.paidAmount || 0));
    const balance = roundMoney(Number(s.balance || 0));
    const paymentStatus: 'Paid' | 'Partial' | 'Credit' =
      balance <= 0.01 ? 'Paid' : paid > 0.01 ? 'Partial' : 'Credit';

    const row: AdminSalesHistoryRow = {
      id: s.id,
      invoiceNumber: s.invoiceNumber,
      date: getRecordQatarDateKey(s.saleDate, s.createdAt),
      time: s.saleTime || s.invoiceTime || (s.createdAt ? s.createdAt.slice(11, 16) : '—'),
      branchId: s.branchId,
      branchName: s.branchName || erpStore.getBranchName(s.branchId),
      customerName: s.customerName || 'Walk-in Customer',
      productNames,
      imeis,
      quantity,
      cashAmount,
      cardAmount,
      cardNetAmount: bd.isCardSale ? bd.cardNetAmount : 0,
      tipsAmount: bd.cardTipsAmount,
      tipsRecipient: s.cardTipsRecipientName || s.cardTipsRecipientType || '',
      totalAmount,
      netRevenue: erpStore.getSaleNetRevenue(s),
      paymentMethod: s.paymentMethod,
      paymentStatus,
      employeeName: s.employeeName || s.createdBy || '—',
      raw: s,
    };

    if (q) {
      const hay = `${row.invoiceNumber} ${row.customerName} ${row.productNames} ${row.imeis} ${row.employeeName} ${row.branchName}`.toLowerCase();
      if (!hay.includes(q)) return;
    }

    rows.push(row);
    totalGross = addMoney(totalGross, row.totalAmount);
    totalNet = addMoney(totalNet, row.netRevenue);
    totalCash = addMoney(totalCash, row.cashAmount);
    totalCardGross = addMoney(totalCardGross, row.cardAmount);
    totalCardNet = addMoney(totalCardNet, row.cardNetAmount);
    totalTips = addMoney(totalTips, row.tipsAmount);
    totalQty += row.quantity;
  });

  return {
    rows,
    totalGross,
    totalNet,
    totalCash,
    totalCardGross,
    totalCardNet,
    totalTips,
    totalQty,
  };
}

export function getAdminPurchaseHistory(options: {
  branchId: string;
  supplierId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}): {
  rows: AdminPurchaseHistoryRow[];
  totalPurchase: number;
  totalPaid: number;
  totalDue: number;
  totalQty: number;
} {
  const q = (options.search || '').trim().toLowerCase();
  const purchases = erpStore
    .filterByBranch(erpStore.purchases, options.branchId)
    .filter((p) => p.status === 'posted' && !p.isDeleted)
    .filter((p) => {
      if (options.supplierId && options.supplierId !== 'ALL' && p.partyId !== options.supplierId) {
        return false;
      }
      const d = getRecordQatarDateKey(p.purchaseDate, p.createdAt);
      return (!options.dateFrom || d >= options.dateFrom) && (!options.dateTo || d <= options.dateTo);
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const rows: AdminPurchaseHistoryRow[] = [];
  let totalPurchase = 0;
  let totalPaid = 0;
  let totalDue = 0;
  let totalQty = 0;

  purchases.forEach((p) => {
    const items = p.items || [];
    const productNames = items.map((i) => i.nameEn).filter(Boolean).join(', ') || '—';
    const imeis = items.map((i) => i.imei1 || i.serialNumber).filter(Boolean).join(', ') || '—';
    const quantity = items.reduce((sum, i) => sum + Math.max(0, Number(i.quantity || 0)), 0);
    const purchaseAmount = roundMoney(Number(p.totalAmount || 0));
    const paidAmount = roundMoney(Number(p.paidAmount || 0));
    const remainingDue = Math.max(0, roundMoney(Number(p.balance ?? subMoney(purchaseAmount, paidAmount))));
    const paymentStatus: 'Paid' | 'Partial' | 'Credit' =
      remainingDue <= 0.01 ? 'Paid' : paidAmount > 0.01 ? 'Partial' : 'Credit';

    const row: AdminPurchaseHistoryRow = {
      id: p.id,
      invoiceNumber: p.invoiceNumber,
      supplierName: p.partyName || '—',
      supplierId: p.partyId || '',
      branchId: p.branchId,
      branchName: p.branchName || erpStore.getBranchName(p.branchId),
      date: getRecordQatarDateKey(p.purchaseDate, p.createdAt),
      time: p.purchaseTime || (p.createdAt ? p.createdAt.slice(11, 16) : '—'),
      productNames,
      imeis,
      quantity,
      purchaseAmount,
      paidAmount,
      remainingDue,
      paymentStatus,
      raw: p,
    };

    if (q) {
      const hay = `${row.invoiceNumber} ${row.supplierName} ${row.productNames} ${row.imeis} ${row.branchName}`.toLowerCase();
      if (!hay.includes(q)) return;
    }

    rows.push(row);
    totalPurchase = addMoney(totalPurchase, row.purchaseAmount);
    totalPaid = addMoney(totalPaid, row.paidAmount);
    totalDue = addMoney(totalDue, row.remainingDue);
    totalQty += row.quantity;
  });

  return { rows, totalPurchase, totalPaid, totalDue, totalQty };
}

export function getAdminBranchPerformance(
  dateFrom: string,
  dateTo: string,
  allowedBranchIds?: string[]
): AdminBranchPerformanceRow[] {
  const monthKey = (dateTo || getQatarTodayYmd()).slice(0, 7);
  const branches = erpStore.branches.filter((b) => {
    if (b.isDeleted) return false;
    if (allowedBranchIds && allowedBranchIds.length > 0) {
      return allowedBranchIds.some((id) => erpStore.isSameBranch(b.id, id));
    }
    return true;
  });

  return branches.map((br) => {
    const salesHist = getAdminSalesHistory({
      branchId: br.id,
      preset: 'custom',
      dateFrom,
      dateTo,
    });
    const purchHist = getAdminPurchaseHistory({
      branchId: br.id,
      dateFrom,
      dateTo,
    });
    const kpis = getAdminPortalKpis(br.id, dateTo, monthKey);

    return {
      branchId: br.id,
      branchName: br.shopName || br.name,
      branchCode: br.branchCode || '',
      salesInvoices: salesHist.rows.length,
      salesNet: salesHist.totalNet,
      purchaseInvoices: purchHist.rows.length,
      purchaseTotal: purchHist.totalPurchase,
      cashCollected: salesHist.totalCash,
      cardNet: salesHist.totalCardNet,
      tipsTotal: salesHist.totalTips,
      monthlyProfit: kpis.monthlyNetProfit,
      stockUnits: kpis.totalStockUnits,
      stockValue: kpis.totalStockValue,
    };
  });
}

export function getAdminEmployeeSalesReport(
  branchId: string,
  dateFrom: string,
  dateTo: string
): AdminEmployeeSalesRow[] {
  const hist = getAdminSalesHistory({ branchId, preset: 'custom', dateFrom, dateTo });
  const map = new Map<string, AdminEmployeeSalesRow>();

  hist.rows.forEach((row) => {
    const key = (row.employeeName || 'Unknown').trim() || 'Unknown';
    const existing = map.get(key) || {
      employeeName: key,
      invoiceCount: 0,
      salesNet: 0,
      cashAmount: 0,
      cardAmount: 0,
      tipsAmount: 0,
    };
    existing.invoiceCount += 1;
    existing.salesNet = addMoney(existing.salesNet, row.netRevenue);
    existing.cashAmount = addMoney(existing.cashAmount, row.cashAmount);
    existing.cardAmount = addMoney(existing.cardAmount, row.cardNetAmount);
    existing.tipsAmount = addMoney(existing.tipsAmount, row.tipsAmount);
    map.set(key, existing);
  });

  return Array.from(map.values()).sort((a, b) => b.salesNet - a.salesNet);
}

export function getAdminDailyChartSeries(
  branchId: string,
  days = 7,
  endDate: string = getQatarTodayYmd()
): AdminChartPoint[] {
  const points: AdminChartPoint[] = [];
  const sales = erpStore
    .filterByBranch(erpStore.sales, branchId)
    .filter((s) => s.status === 'posted' && !s.isDeleted);
  const purchases = erpStore
    .filterByBranch(erpStore.purchases, branchId)
    .filter((p) => p.status === 'posted' && !p.isDeleted);

  for (let i = days - 1; i >= 0; i -= 1) {
    const dayKey = shiftYmdDate(endDate, -i);
    const daySales = sales.filter((s) => getRecordQatarDateKey(s.saleDate, s.createdAt) === dayKey);
    const dayPurchases = purchases.filter(
      (p) => getRecordQatarDateKey(p.purchaseDate, p.createdAt) === dayKey
    );
    const salesNet = roundMoney(
      daySales.reduce((sum, s) => addMoney(sum, erpStore.getSaleNetRevenue(s)), 0)
    );
    const purchaseTotal = roundMoney(
      dayPurchases.reduce((sum, p) => addMoney(sum, Number(p.totalAmount || 0)), 0)
    );
    const dayProfit = roundMoney(
      daySales.reduce((sum, s) => addMoney(sum, erpStore.getSaleNetProfit(s)), 0)
    );
    points.push({
      key: dayKey,
      label: dayKey.slice(5), // MM-DD
      salesNet,
      purchaseTotal,
      profit: dayProfit,
    });
  }
  return points;
}

export function getAdminMonthlyChartSeries(
  branchId: string,
  months = 6,
  anchorMonthKey: string = getQatarMonthKey()
): AdminChartPoint[] {
  const [yStr, mStr] = anchorMonthKey.split('-');
  const baseYear = Number(yStr) || new Date().getFullYear();
  const baseMonth = Number(mStr) || new Date().getMonth() + 1;
  const purchases = erpStore
    .filterByBranch(erpStore.purchases, branchId)
    .filter((p) => p.status === 'posted' && !p.isDeleted);

  const points: AdminChartPoint[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const d = new Date(Date.UTC(baseYear, baseMonth - 1 - offset, 1));
    const mk = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const summary = erpStore.getMonthlyFinancialSummary(mk, branchId);
    const monthPurchase = roundMoney(
      purchases
        .filter((p) => getRecordQatarDateKey(p.purchaseDate, p.createdAt).startsWith(mk))
        .reduce((sum, p) => addMoney(sum, Number(p.totalAmount || 0)), 0)
    );
    points.push({
      key: mk,
      label: mk.slice(2), // YY-MM
      salesNet: summary.salesNetRevenue,
      purchaseTotal: monthPurchase,
      profit: summary.monthlyProfit,
    });
  }
  return points;
}

export function exportAdminRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>
): void {
  if (typeof document === 'undefined') return;
  const esc = (v: string | number) => {
    const str = String(v ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface AdminBranchOverviewCard {
  branchId: string;
  branchName: string;
  branchCode: string;
  isActive: boolean;
  todaySales: number;
  todayPurchase: number;
  cashCollection: number;
  cardCollection: number;
  cardTips: number;
  totalInvoices: number;
  branchStock: number;
  customerDue: number;
  supplierDue: number;
}

export interface AllBranchesOverviewSummary {
  totalSales: number;
  totalPurchase: number;
  totalCashCollection: number;
  totalCardCollection: number;
  totalInvoices: number;
  totalCustomerDue: number;
  totalSupplierDue: number;
  totalStockUnits: number;
  branches: AdminBranchOverviewCard[];
}

/**
 * Computes the top-level "ALL BRANCHES – TOTAL SALES" summary and dynamic per-branch
 * overview cards for all authorized active branches in erpStore.branches.
 */
export function getAllBranchesOverviewSummary(
  todayStr: string = getQatarTodayYmd(),
  monthKey: string = getQatarMonthKey(),
  allowedBranchIds?: string[]
): AllBranchesOverviewSummary {
  const activeBranches = erpStore.branches.filter((b) => {
    if (b.isDeleted) return false;
    if (allowedBranchIds && allowedBranchIds.length > 0) {
      return allowedBranchIds.some((id) => erpStore.isSameBranch(b.id, id));
    }
    return true;
  });

  let totalSales = 0;
  let totalPurchase = 0;
  let totalCashCollection = 0;
  let totalCardCollection = 0;
  let totalInvoices = 0;
  let totalCustomerDue = 0;
  let totalSupplierDue = 0;
  let totalStockUnits = 0;

  const branches: AdminBranchOverviewCard[] = activeBranches.map((br) => {
    const kpi = getAdminPortalKpis(br.id, todayStr, monthKey);
    const todayHist = getAdminSalesHistory({
      branchId: br.id,
      preset: 'today',
      todayStr,
    });

    const card: AdminBranchOverviewCard = {
      branchId: br.id,
      branchName: br.shopName || br.name,
      branchCode: br.branchCode || '',
      isActive: br.isActive !== false,
      todaySales: kpi.todaySalesNet,
      todayPurchase: kpi.todayPurchaseTotal,
      cashCollection: todayHist.totalCash,
      cardCollection: kpi.cardNetToday,
      cardTips: kpi.cardTipsToday,
      totalInvoices: kpi.todaySalesCount,
      branchStock: kpi.totalStockUnits,
      customerDue: kpi.customerOutstanding,
      supplierDue: kpi.supplierOutstanding,
    };

    totalSales = addMoney(totalSales, card.todaySales);
    totalPurchase = addMoney(totalPurchase, card.todayPurchase);
    totalCashCollection = addMoney(totalCashCollection, card.cashCollection);
    totalCardCollection = addMoney(totalCardCollection, card.cardCollection);
    totalInvoices += card.totalInvoices;
    totalCustomerDue = addMoney(totalCustomerDue, card.customerDue);
    totalSupplierDue = addMoney(totalSupplierDue, card.supplierDue);
    totalStockUnits += card.branchStock;

    return card;
  });

  return {
    totalSales,
    totalPurchase,
    totalCashCollection,
    totalCardCollection,
    totalInvoices,
    totalCustomerDue,
    totalSupplierDue,
    totalStockUnits,
    branches,
  };
}

export interface AdminSupervisorPortalCard {
  userId: string;
  name: string;
  username: string;
  phone: string;
  branchScopeLabel: string;
  allowedBranchCount: number;
  cashReceivedTotal: number;
  pendingHandoversCount: number;
  pendingHandoversAmount: number;
  openVoucherEntriesCount: number;
  openVoucherEntriesAmount: number;
  vouchersCreatedCount: number;
  vouchersCreatedTotal: number;
  storePaymentsCount: number;
  storePaymentsTotal: number;
}

export interface AdminDriverPortalCard {
  userId: string;
  name: string;
  username: string;
  phone: string;
  branchScopeLabel: string;
  allowedBranchCount: number;
  cashCollectedTotal: number;
  cashInHandAmount: number;
  handoverPendingCount: number;
  handoverPendingAmount: number;
  completedHandoversCount: number;
  completedHandoversAmount: number;
  pendingPickupsCount: number;
  pendingPickupsAmount: number;
}

export interface AdminRolePortalsSummary {
  supervisors: AdminSupervisorPortalCard[];
  drivers: AdminDriverPortalCard[];
  totals: {
    supervisorCashReceived: number;
    supervisorPendingHandovers: number;
    supervisorVouchersCount: number;
    driverCashCollected: number;
    driverCashInHand: number;
    driverPendingPickups: number;
  };
}

function formatScopeLabel(user: EmployeeUser): { label: string; count: number; allowedSet: Set<string>; isAll: boolean } {
  const scope = resolveUserBranchScope(user, erpStore.branches);
  const allowedSet = new Set<string>(scope.allowedBranchIds.map((id: string) => erpStore.resolveCanonicalBranchId(id)));
  if (scope.mode === 'all') {
    return {
      label: `All Branches (${scope.allowedBranchIds.length})`,
      count: scope.allowedBranchIds.length,
      allowedSet,
      isAll: true,
    };
  }
  if (scope.allowedBranchIds.length === 1) {
    return {
      label: erpStore.getBranchName(scope.allowedBranchIds[0]),
      count: 1,
      allowedSet,
      isAll: false,
    };
  }
  return {
    label: `${scope.allowedBranchIds.length} Branches`,
    count: scope.allowedBranchIds.length,
    allowedSet,
    isAll: false,
  };
}

export function getAdminRolePortalsSummary(): AdminRolePortalsSummary {
  const activeEmployees = erpStore.employees.filter((e) => !e.isDeleted && e.status === 'active');
  const collections = erpStore.branchCashCollections.filter((c) => c.status !== 'cancelled');
  const vouchers = erpStore.dailyCashVouchers.filter((v) => v.approvalStatus !== 'cancelled');
  const storePayments = erpStore.storePayments.filter((p) => p.status !== 'cancelled');

  const supervisors: AdminSupervisorPortalCard[] = activeEmployees
    .filter((e) => e.role === 'supervisor')
    .map((sup) => {
      const sc = formatScopeLabel(sup);
      const inBranchScope = (branchId?: string) =>
        sc.isAll || (branchId ? sc.allowedSet.has(erpStore.resolveCanonicalBranchId(branchId)) : false);

      let cashReceivedTotal = 0;
      let pendingHandoversCount = 0;
      let pendingHandoversAmount = 0;
      let openVoucherEntriesCount = 0;
      let openVoucherEntriesAmount = 0;

      collections.forEach((col) => {
        if (!inBranchScope(col.branchId)) return;
        const unconfirmed = roundMoney(Math.max(0, Number(col.driverReceivedAmount || 0) - Number(col.supervisorReceivedAmount || 0)));
        if (
          col.status === 'handover_pending' ||
          (unconfirmed > 0.009 && (col.handoverTargetSupervisorId === sup.id || !col.handoverTargetSupervisorId))
        ) {
          if (col.status === 'handover_pending') {
            pendingHandoversCount += 1;
            pendingHandoversAmount = addMoney(pendingHandoversAmount, unconfirmed);
          }
        }
        const entries = col.supervisorReceipts || [];
        if (entries.length > 0) {
          entries.forEach((entry) => {
            const byThisSup = entry.supervisorId === sup.id || entry.supervisorName === sup.name;
            if (byThisSup) {
              cashReceivedTotal = addMoney(cashReceivedTotal, Number(entry.receivedAmount || 0));
            }
            if (!entry.voucherId && byThisSup) {
              openVoucherEntriesCount += 1;
              openVoucherEntriesAmount = addMoney(openVoucherEntriesAmount, Number(entry.receivedAmount || 0));
            }
          });
        } else if (col.supervisorId === sup.id || col.supervisorName === sup.name) {
          cashReceivedTotal = addMoney(cashReceivedTotal, Number(col.supervisorReceivedAmount || 0));
        }
      });

      const supVouchers = vouchers.filter(
        (v) =>
          inBranchScope(v.branchId) &&
          (v.supervisorId === sup.id || v.supervisorName === sup.name || v.confirmedById === sup.id || v.confirmedBy === sup.name)
      );
      const vouchersCreatedTotal = roundMoney(
        supVouchers.reduce((sum, v) => addMoney(sum, Number(v.supervisorReceivedAmount ?? v.driverReceivedAmount ?? 0)), 0)
      );

      const supPayments = storePayments.filter(
        (p) =>
          inBranchScope(p.branchId) &&
          (p.createdByUserId === sup.id || p.createdByName === sup.name)
      );
      const storePaymentsTotal = roundMoney(
        supPayments.reduce((sum, p) => addMoney(sum, Number(p.amount || 0)), 0)
      );

      return {
        userId: sup.id,
        name: sup.name,
        username: sup.username || '',
        phone: sup.phone || '',
        branchScopeLabel: sc.label,
        allowedBranchCount: sc.count,
        cashReceivedTotal: roundMoney(cashReceivedTotal),
        pendingHandoversCount,
        pendingHandoversAmount: roundMoney(pendingHandoversAmount),
        openVoucherEntriesCount,
        openVoucherEntriesAmount: roundMoney(openVoucherEntriesAmount),
        vouchersCreatedCount: supVouchers.length,
        vouchersCreatedTotal,
        storePaymentsCount: supPayments.length,
        storePaymentsTotal,
      };
    });

  const drivers: AdminDriverPortalCard[] = activeEmployees
    .filter((e) => e.role === 'driver')
    .map((drv) => {
      const sc = formatScopeLabel(drv);
      const inBranchScope = (branchId?: string) =>
        sc.isAll || (branchId ? sc.allowedSet.has(erpStore.resolveCanonicalBranchId(branchId)) : false);

      let cashCollectedTotal = 0;
      let cashInHandAmount = 0;
      let handoverPendingCount = 0;
      let handoverPendingAmount = 0;
      let completedHandoversCount = 0;
      let completedHandoversAmount = 0;
      let pendingPickupsCount = 0;
      let pendingPickupsAmount = 0;

      collections.forEach((col) => {
        if (!inBranchScope(col.branchId)) return;
        const isThisDriver =
          col.driverId === drv.id ||
          col.driverName === drv.name ||
          (col.partialCollections || []).some((p) => p.driverId === drv.id) ||
          (col.supervisorReceipts || []).some((r) => r.driverId === drv.id);

        if (col.status === 'pending_collection' || col.status === 'partial_collected') {
          if (!col.driverId || isThisDriver) {
            const rem = roundMoney(Math.max(0, Number(col.remainingPendingAmount || 0)));
            if (rem > 0.009) {
              pendingPickupsCount += 1;
              pendingPickupsAmount = addMoney(pendingPickupsAmount, rem);
            }
          }
        }

        if (!isThisDriver) return;

        const drvRecv = roundMoney(Number(col.driverReceivedAmount || 0));
        const supRecv = roundMoney(Number(col.supervisorReceivedAmount || 0));
        const unconfirmed = roundMoney(Math.max(0, drvRecv - supRecv));

        cashCollectedTotal = addMoney(cashCollectedTotal, drvRecv);
        if (unconfirmed > 0.009) {
          cashInHandAmount = addMoney(cashInHandAmount, unconfirmed);
          if (col.status === 'handover_pending') {
            handoverPendingCount += 1;
            handoverPendingAmount = addMoney(handoverPendingAmount, unconfirmed);
          }
        }
        if (supRecv > 0.009) {
          completedHandoversCount += 1;
          completedHandoversAmount = addMoney(completedHandoversAmount, supRecv);
        }
      });

      return {
        userId: drv.id,
        name: drv.name,
        username: drv.username || '',
        phone: drv.phone || '',
        branchScopeLabel: sc.label,
        allowedBranchCount: sc.count,
        cashCollectedTotal: roundMoney(cashCollectedTotal),
        cashInHandAmount: roundMoney(cashInHandAmount),
        handoverPendingCount,
        handoverPendingAmount: roundMoney(handoverPendingAmount),
        completedHandoversCount,
        completedHandoversAmount: roundMoney(completedHandoversAmount),
        pendingPickupsCount,
        pendingPickupsAmount: roundMoney(pendingPickupsAmount),
      };
    });

  return {
    supervisors,
    drivers,
    totals: {
      supervisorCashReceived: roundMoney(supervisors.reduce((s, x) => addMoney(s, x.cashReceivedTotal), 0)),
      supervisorPendingHandovers: roundMoney(supervisors.reduce((s, x) => addMoney(s, x.pendingHandoversAmount), 0)),
      supervisorVouchersCount: supervisors.reduce((s, x) => s + x.vouchersCreatedCount, 0),
      driverCashCollected: roundMoney(drivers.reduce((s, x) => addMoney(s, x.cashCollectedTotal), 0)),
      driverCashInHand: roundMoney(drivers.reduce((s, x) => addMoney(s, x.cashInHandAmount), 0)),
      driverPendingPickups: roundMoney(drivers.reduce((s, x) => addMoney(s, x.pendingPickupsAmount), 0)),
    },
  };
}


