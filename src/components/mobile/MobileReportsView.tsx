import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Calendar,
  GitBranch,
  Printer,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { getQatarMonthKey, getRecordQatarDateKey } from '../../utils/qatarDate';
import { addMoney, roundMoney } from '../../utils/moneyMath';
import { UnifiedPrintHeader } from '../UnifiedPrintHeader';
import { printElementInHiddenIframe } from '../../utils/directPrint';
import { computeMobileStockCalculation } from '../../services/mobileWebStockService';
import { canViewProfitAndCost } from '../../services/security';

export interface MobileReportsViewProps {
  currentUser: EmployeeUser;
}

type ReportTab = 'sales' | 'purchase' | 'stock' | 'profit' | 'branch';

export const MobileReportsView: React.FC<MobileReportsViewProps> = ({ currentUser }) => {
  const { t, dir } = useLanguage();
  const { isTotalSaleProfitVisible, isCostRevealed } = useCostVisibility();
  const canViewProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canShowMonthlyProfit = canViewProfit && isTotalSaleProfitVisible;
  const todayStr = useShopTodayYmd();
  const monthKey = getQatarMonthKey();
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId = erpStore.activeBranchId;

  const [tab, setTab] = useState<ReportTab>('sales');
  const [dateFrom, setDateFrom] = useState<string>(todayStr);
  const [dateTo, setDateTo] = useState<string>(todayStr);
  const [storeTick, setStoreTick] = useState(0);
  const printRef = useRef<HTMLDivElement>(null);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const reportData = useMemo(() => {
    const sales = erpStore
      .filterByBranch(erpStore.sales, activeBranchId)
      .filter((s) => s.status === 'posted')
      .filter((s) => {
        const d = getRecordQatarDateKey(s.saleDate, s.createdAt);
        return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
      });

    const purchases = erpStore
      .filterByBranch(erpStore.purchases, activeBranchId)
      .filter((p) => p.status === 'posted' && !p.isDeleted)
      .filter((p) => {
        const d = getRecordQatarDateKey(p.purchaseDate, p.createdAt);
        return (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);
      });

    const salesNetTotal = roundMoney(
      sales.reduce((sum, s) => addMoney(sum, erpStore.getSaleNetRevenue(s)), 0)
    );
    const purchaseTotal = roundMoney(
      purchases.reduce((sum, p) => addMoney(sum, Number(p.totalAmount || 0)), 0)
    );

    const mobileCalc = computeMobileStockCalculation(activeBranchId);
    const watches = erpStore.filterByBranch(erpStore.watches, activeBranchId).filter((w) => !w.isDeleted && Number(w.stock || 0) > 0);
    const accessories = erpStore.filterByBranch(erpStore.accessories, activeBranchId).filter((a) => !a.isDeleted);
    const stockValue = roundMoney(
      mobileCalc.totalCostValuation +
        watches.reduce((s, w) => addMoney(s, Number(w.purchasePrice || 0) * Math.max(0, Number(w.stock || 0))), 0) +
        accessories.reduce((s, a) => addMoney(s, Number(a.purchasePrice || 0) * Math.max(0, Number(a.stock || 0))), 0)
    );
    const stockUnits =
      mobileCalc.availableStock +
      watches.reduce((s, w) => s + Math.max(0, Number(w.stock || 0)), 0) +
      accessories.reduce((s, a) => s + Math.max(0, Number(a.stock || 0)), 0);

    const monthlyProfit = erpStore.getMonthlyFinancialSummary(monthKey, activeBranchId);
    const branchRows = erpStore.getBranchWiseSalesAndCollectionReport(dateFrom || todayStr, dateTo || todayStr);

    return {
      sales,
      purchases,
      salesNetTotal,
      purchaseTotal,
      stockValue,
      stockUnits,
      mobileCalc,
      monthlyProfit,
      branchRows,
    };
  }, [activeBranchId, dateFrom, dateTo, monthKey, todayStr, storeTick]);

  const handlePrint = () => {
    if (!printRef.current) return;
    printElementInHiddenIframe(printRef.current, {
      title: `BILLING-APP-Report-${tab}-${dateFrom}`,
      pageCss: 'size: A4 portrait; margin: 10mm;',
      dir,
    });
  };

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-reports="true">
      {/* Report Type Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto erp-m-no-scrollbar pb-0.5">
        {(
          [
            { id: 'sales', label: t('Sales'), icon: ShoppingBag },
            { id: 'purchase', label: t('Purchase'), icon: ShoppingCart },
            { id: 'stock', label: t('Stock'), icon: Boxes },
            { id: 'profit', label: t('Profit'), icon: TrendingUp },
            { id: 'branch', label: t('Branches'), icon: GitBranch },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 erp-m-tap ${
                tab === item.id ? 'bg-[#0F766E] text-white shadow-sm' : 'erp-m-card text-slate-700 dark:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Date Range + Print Controls */}
      <div className="erp-m-card p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mb-0.5">
              <Calendar className="w-3 h-3" /> {t('From')}
            </label>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="erp-m-input py-1.5 min-h-[38px] text-xs font-mono ltr-keep" />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-500 flex items-center gap-1 mb-0.5">
              <Calendar className="w-3 h-3" /> {t('To')}
            </label>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="erp-m-input py-1.5 min-h-[38px] text-xs font-mono ltr-keep" />
          </div>
        </div>
        <button
          type="button"
          onClick={handlePrint}
          className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 erp-m-tap"
        >
          <Printer className="w-3.5 h-3.5" />
          {t('Print Report')}
        </button>
      </div>

      {/* Printable Report Body with UnifiedPrintHeader */}
      <div ref={printRef} className="space-y-2.5">
        <UnifiedPrintHeader
          printOnly
          documentTitle={`${t('Mobile ERP Report')} — ${tab.toUpperCase()}`}
          subtitle={`${dateFrom} to ${dateTo}`}
          branchId={activeBranchId}
        />

        {tab === 'sales' && (
          <>
            <div className="erp-m-card p-3.5 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500">{t('Net Sales Revenue')}</div>
                <div className="text-lg font-black font-mono text-[#0F766E] dark:text-[#99F6E4] ltr-keep">
                  {currency} {reportData.salesNetTotal.toFixed(2)}
                </div>
              </div>
              <div className="text-right text-xs font-mono text-slate-500 ltr-keep">
                {reportData.sales.length} {t('Invoices')}
              </div>
            </div>
            {reportData.sales.slice(0, 40).map((s) => (
              <div key={s.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{s.customerName}</div>
                  <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                    {s.invoiceNumber} · {s.saleDate} · {s.paymentMethod}
                  </div>
                </div>
                <div className="text-xs font-black font-mono text-emerald-700 dark:text-emerald-400 ltr-keep shrink-0">
                  {currency} {erpStore.getSaleNetRevenue(s).toFixed(2)}
                </div>
              </div>
            ))}
          </>
        )}

        {tab === 'purchase' && (
          <>
            <div className="erp-m-card p-3.5 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold text-slate-500">{t('Total Purchases')}</div>
                <div className="text-lg font-black font-mono text-sky-700 dark:text-sky-400 ltr-keep">
                  {isCostRevealed ? `${currency} ${reportData.purchaseTotal.toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>
              <div className="text-right text-xs font-mono text-slate-500 ltr-keep">
                {reportData.purchases.length} {t('Bills')}
              </div>
            </div>
            {reportData.purchases.slice(0, 40).map((p) => (
              <div key={p.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.partyName}</div>
                  <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                    {p.invoiceNumber} · {p.purchaseDate}
                  </div>
                </div>
                <div className="text-xs font-black font-mono ltr-keep shrink-0">
                  {isCostRevealed ? `${currency} ${Number(p.totalAmount || 0).toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>
            ))}
          </>
        )}

        {tab === 'stock' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="erp-m-card p-4">
                <div className="text-[11px] font-bold text-slate-500">{t('Total Units in Stock')}</div>
                <div className="text-xl font-black font-mono text-slate-900 dark:text-white ltr-keep mt-1">
                  {reportData.stockUnits}
                </div>
              </div>
              <div className="erp-m-card p-4">
                <div className="text-[11px] font-bold text-slate-500">{t('Stock Cost Value')}</div>
                <div className="text-lg font-black font-mono text-[#0F766E] dark:text-[#99F6E4] ltr-keep mt-1">
                  {isCostRevealed ? `${currency} ${reportData.stockValue.toFixed(2)}` : MASKED_COST_TEXT}
                </div>
              </div>
            </div>
            <div className="erp-m-card p-3.5 space-y-2 text-xs">
              <div className="font-extrabold text-slate-900 dark:text-white">{t('Mobile Stock Summary')}</div>
              <div className="grid grid-cols-4 gap-1.5 text-center font-mono ltr-keep">
                <div className="p-2 rounded-lg bg-emerald-500/10">
                  <div className="text-[9px] font-sans font-bold text-emerald-700 dark:text-emerald-300">{t('Available')}</div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">{reportData.mobileCalc.availableStock}</div>
                </div>
                <div className="p-2 rounded-lg bg-sky-500/10">
                  <div className="text-[9px] font-sans font-bold text-sky-700 dark:text-sky-300">{t('Sold')}</div>
                  <div className="text-sm font-black text-sky-700 dark:text-sky-300">{reportData.mobileCalc.soldStock}</div>
                </div>
                <div className="p-2 rounded-lg bg-amber-500/10">
                  <div className="text-[9px] font-sans font-bold text-amber-700 dark:text-amber-300">{t('Returned')}</div>
                  <div className="text-sm font-black text-amber-700 dark:text-amber-300">{reportData.mobileCalc.salesReturn}</div>
                </div>
                <div className="p-2 rounded-lg bg-rose-500/10">
                  <div className="text-[9px] font-sans font-bold text-rose-700 dark:text-rose-300">{t('Damaged')}</div>
                  <div className="text-sm font-black text-rose-700 dark:text-rose-300">{reportData.mobileCalc.damagedStock}</div>
                </div>
              </div>
              <div className="flex justify-between text-[11px] font-mono ltr-keep pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                <span className="font-sans text-slate-500">{t('Mobile Stock Cost Value')}:</span>
                <strong className="text-[#0F766E] dark:text-[#99F6E4]">
                  {isCostRevealed ? `${currency} ${reportData.mobileCalc.totalCostValuation.toFixed(2)}` : MASKED_COST_TEXT}
                </strong>
              </div>
            </div>
          </div>
        )}

        {tab === 'profit' && (
          <div className="erp-m-card p-4 space-y-2 text-xs font-mono ltr-keep">
            <div className="flex items-center gap-1.5 font-sans font-extrabold text-sm text-slate-900 dark:text-white mb-1">
              <BarChart3 className="w-4 h-4 text-[#0F766E]" />
              {t('Monthly Profit Summary')} ({monthKey})
            </div>
            <div className="flex justify-between"><span>{t('Net Sales Revenue')}:</span><strong>{currency} {reportData.monthlyProfit.salesNetRevenue.toFixed(2)}</strong></div>
            <div className="flex justify-between"><span>{t('COGS')}:</span><strong>{isCostRevealed ? `${currency} ${reportData.monthlyProfit.totalCogs.toFixed(2)}` : MASKED_COST_TEXT}</strong></div>
            <div className="flex justify-between"><span>{t('Gross Profit')}:</span><strong>{canShowMonthlyProfit ? `${currency} ${reportData.monthlyProfit.grossProfit.toFixed(2)}` : MASKED_COST_TEXT}</strong></div>
            <div className="flex justify-between"><span>{t('Operating Expenses')}:</span><strong className="text-rose-600">-{currency} {reportData.monthlyProfit.operatingExpenses.toFixed(2)}</strong></div>
            <div className="flex justify-between text-base font-black text-emerald-700 dark:text-emerald-400 pt-2 border-t border-slate-200 dark:border-slate-700">
              <span>{t('Net Monthly Profit')}:</span>
              <span>{canShowMonthlyProfit ? `${currency} ${reportData.monthlyProfit.monthlyProfit.toFixed(2)}` : MASKED_COST_TEXT}</span>
            </div>
          </div>
        )}

        {tab === 'branch' && (
          <div className="space-y-2">
            {reportData.branchRows.map((row) => (
              <div key={row.branchId} className="erp-m-card p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {row.branchName} ({row.branchCode})
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 ltr-keep">
                    {row.invoiceCount} {t('bills')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono ltr-keep">
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                    <span className="text-[9.5px] text-slate-500 block font-sans">{t('Net Sales')}</span>
                    <strong>{currency} {row.totalSales.toFixed(2)}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                    <span className="text-[9.5px] text-slate-500 block font-sans">{t('Cash')}</span>
                    <strong className="text-emerald-600">{currency} {row.cashCollected.toFixed(2)}</strong>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                    <span className="text-[9.5px] text-slate-500 block font-sans">{t('Card/Bank')}</span>
                    <strong className="text-indigo-600">{currency} {row.cardBankOther.toFixed(2)}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
