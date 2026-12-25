import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  CreditCard,
  Plus,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, ModuleId, PaymentMethod } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { canViewProfitAndCost, isReadOnlySupervisor } from '../../services/security';
import { getQatarMonthKey, getRecordQatarDateKey } from '../../utils/qatarDate';
import { addMoney, roundMoney } from '../../utils/moneyMath';

export interface MobileAccountsViewProps {
  currentUser: EmployeeUser;
  onNavigate: (moduleId: ModuleId) => void;
}

export const MobileAccountsView: React.FC<MobileAccountsViewProps> = ({
  currentUser,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const { isTotalSaleProfitVisible } = useCostVisibility();
  const canViewProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canShowMonthlyProfit = canViewProfit && isTotalSaleProfitVisible;
  const todayStr = useShopTodayYmd();
  const monthKey = getQatarMonthKey();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [isVoucherOpen, setIsVoucherOpen] = useState(false);
  const [voucherType, setVoucherType] = useState<'cash_in' | 'cash_out'>('cash_out');
  const [voucherCategory, setVoucherCategory] = useState('shop_supplies');
  const [voucherAmount, setVoucherAmount] = useState('');
  const [voucherMethod, setVoucherMethod] = useState<PaymentMethod>('cash');
  const [voucherDesc, setVoucherDesc] = useState('');
  const [voucherMsg, setVoucherMsg] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setRefreshTick((n) => n + 1)), []);

  const summary = useMemo(() => {
    const branchCashbook = erpStore.filterByBranch(erpStore.cashbook, erpStore.activeBranchId);
    const todayEntries = branchCashbook.filter(
      (c) => getRecordQatarDateKey(c.date, c.createdAt) === todayStr
    );
    const cashInHand = roundMoney(
      branchCashbook.reduce((acc, c) => {
        if (c.paymentMethod !== 'cash') return acc;
        return c.type === 'cash_in'
          ? addMoney(acc, Number(c.amount || 0))
          : roundMoney(acc - Number(c.amount || 0));
      }, 0)
    );
    const todayIncome = roundMoney(
      todayEntries
        .filter((c) => c.type === 'cash_in')
        .reduce((sum, c) => addMoney(sum, Number(c.amount || 0)), 0)
    );
    const todayExpenses = roundMoney(
      todayEntries
        .filter((c) => c.type === 'cash_out')
        .reduce((sum, c) => addMoney(sum, Number(c.amount || 0)), 0)
    );
    const monthly = erpStore.getMonthlyFinancialSummary(monthKey, erpStore.activeBranchId);

    const recentCashbook = [...branchCashbook]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 30);

    return {
      cashInHand,
      todayIncome,
      todayExpenses,
      monthly,
      recentCashbook,
    };
  }, [monthKey, todayStr, refreshTick]);

  const handleSaveVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const amt = roundMoney(Number(voucherAmount || 0));
    if (amt <= 0) {
      setVoucherMsg(t('Enter a valid amount greater than 0.'));
      return;
    }
    try {
      erpStore.addCashbookEntry(
        {
          branchId: activeBranchId,
          type: voucherType,
          category: (voucherCategory.trim() || 'other') as any,
          amount: amt,
          paymentMethod: voucherMethod,
          description: voucherDesc.trim() || `${voucherCategory} (Mobile)`,
          date: todayStr,
          createdBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setVoucherAmount('');
      setVoucherDesc('');
      setVoucherMsg(null);
      setIsVoucherOpen(false);
      setRefreshTick((v) => v + 1);
    } catch (err: any) {
      setVoucherMsg(err?.message || t('Unable to save entry.'));
    }
  };

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-accounts="true">
      {/* Cash in Hand + Monthly Profit Hero */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="erp-m-card p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">{t('Cash in Hand')}</span>
            <Banknote className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-base font-black font-mono text-emerald-700 dark:text-emerald-400 ltr-keep mt-1.5">
            {currency} {summary.cashInHand.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">{t('Live Cashbook')}</div>
        </div>
        <div className="erp-m-card p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500">{t('Monthly Profit')}</span>
            <TrendingUp className="w-4 h-4 text-[#7D1747]" />
          </div>
          <div className="text-base font-black font-mono text-slate-900 dark:text-white ltr-keep mt-1.5">
            {canShowMonthlyProfit ? `${currency} ${summary.monthly.monthlyProfit.toFixed(2)}` : MASKED_COST_TEXT}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5 font-mono ltr-keep">{monthKey}</div>
        </div>
      </div>

      {/* Today Income & Expenses */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="erp-m-card p-3 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <ArrowDownLeft className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-bold text-slate-500">{t("Today's Income")}</div>
            <div className="text-xs font-black font-mono text-emerald-700 dark:text-emerald-400 ltr-keep truncate">
              {currency} {summary.todayIncome.toFixed(2)}
            </div>
          </div>
        </div>
        <div className="erp-m-card p-3 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
            <ArrowUpRight className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-bold text-slate-500">{t("Today's Expenses")}</div>
            <div className="text-xs font-black font-mono text-rose-600 dark:text-rose-400 ltr-keep truncate">
              {currency} {summary.todayExpenses.toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      {/* ATM / Card Breakdown (Canonical 2.5% + 1 QAR Service + Tips = Final Net) */}
      <div className="erp-m-card p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-indigo-600" />
            {t('ATM / Card Summary')} ({monthKey})
          </h4>
          <button
            type="button"
            onClick={() => onNavigate('daily_cash')}
            className="text-[11px] font-bold text-[#7D1747] dark:text-[#E9B7C8]"
          >
            {t('Daily Closing')} →
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono ltr-keep">
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
            <span className="text-[10px] text-slate-500 block font-sans">{t('Gross Card')}</span>
            <strong>{currency} {summary.monthly.atmSummary.grossCardAmount.toFixed(2)}</strong>
          </div>
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
            <span className="text-[10px] text-slate-500 block font-sans">{t('ATM Fee + Service')}</span>
            <strong className="text-rose-600">
              -{currency} {addMoney(summary.monthly.atmSummary.atmDeduction, summary.monthly.atmSummary.serviceCharge).toFixed(2)}
            </strong>
          </div>
          <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/70">
            <span className="text-[10px] text-slate-500 block font-sans">{t('Total Tips')}</span>
            <strong className="text-amber-700 dark:text-amber-400">
              -{currency} {summary.monthly.atmSummary.totalTips.toFixed(2)}
            </strong>
          </div>
          <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
            <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block font-sans">{t('Final Net Received')}</span>
            <strong className="text-emerald-700 dark:text-emerald-300">
              {currency} {summary.monthly.atmSummary.finalNetReceived.toFixed(2)}
            </strong>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-2 gap-2">
        {!isReadOnly && (
          <button
            type="button"
            onClick={() => {
              setVoucherMsg(null);
              setIsVoucherOpen(true);
            }}
            className="min-h-[44px] rounded-2xl bg-[#7D1747] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
          >
            <Plus className="w-4 h-4" />
            {t('Add Income / Expense')}
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('daily_cash')}
          className="min-h-[44px] rounded-2xl bg-slate-800 dark:bg-slate-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm erp-m-tap"
        >
          <Wallet className="w-4 h-4" />
          {t('Daily Cash Closing')}
        </button>
      </div>

      {/* Recent Cashbook Entries */}
      <div>
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 px-0.5 mb-2">
          {t('Recent Cash Book')} ({summary.recentCashbook.length})
        </h4>
        <div className="space-y-2">
          {summary.recentCashbook.length === 0 ? (
            <div className="erp-m-card p-5 text-center text-xs text-slate-500">
              {t('No cashbook entries recorded yet.')}
            </div>
          ) : (
            summary.recentCashbook.map((entry) => {
              const isIn = entry.type === 'cash_in';
              return (
                <div key={entry.id} className="erp-m-card p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {entry.description || entry.category}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 ltr-keep mt-0.5">
                      {entry.date} · {entry.category} · {entry.paymentMethod}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-black font-mono ltr-keep ${
                      isIn ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {isIn ? '+' : '-'}{currency} {Number(entry.amount || 0).toFixed(2)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Add Income / Expense Bottom Sheet */}
      {isVoucherOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setIsVoucherOpen(false)}>
            <form className="erp-m-sheet" onSubmit={handleSaveVoucher} onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('New Cashbook Voucher')}</h3>
                <button type="button" onClick={() => setIsVoucherOpen(false)} className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto">
                {voucherMsg && <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">{voucherMsg}</div>}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVoucherType('cash_out')}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border erp-m-tap ${
                      voucherType === 'cash_out' ? 'bg-rose-600 text-white border-rose-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t('Expense / Cash Out')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoucherType('cash_in')}
                    className={`min-h-[42px] rounded-xl text-xs font-bold border erp-m-tap ${
                      voucherType === 'cash_in' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {t('Income / Cash In')}
                  </button>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Amount')} ({currency}) *</label>
                  <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={voucherAmount} onChange={(e) => setVoucherAmount(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Category')}</label>
                    <input type="text" value={voucherCategory} onChange={(e) => setVoucherCategory(e.target.value)} className="erp-m-input" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Method')}</label>
                    <select value={voucherMethod} onChange={(e) => setVoucherMethod(e.target.value as PaymentMethod)} className="erp-m-input">
                      <option value="cash">{t('Cash')}</option>
                      <option value="card">{t('Card')}</option>
                      <option value="bank_transfer">{t('Bank')}</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Description')}</label>
                  <input type="text" value={voucherDesc} onChange={(e) => setVoucherDesc(e.target.value)} className="erp-m-input" />
                </div>
              </div>
              <div className="px-4 pt-2 pb-1 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button type="button" onClick={() => setIsVoucherOpen(false)} className="min-h-[46px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold erp-m-tap">{t('Cancel')}</button>
                <button type="submit" className="flex-1 min-h-[46px] rounded-2xl bg-emerald-600 text-white text-sm font-black flex items-center justify-center gap-1.5 erp-m-tap">
                  <CheckCircle2 className="w-4 h-4" /> {t('Save Voucher')}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
};
