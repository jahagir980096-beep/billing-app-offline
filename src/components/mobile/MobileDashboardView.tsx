import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Banknote,
  BarChart3,
  Barcode,
  Boxes,
  ClipboardCheck,
  CreditCard,
  Package,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  Cloud,
  CloudOff,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, ModuleId } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { useCostVisibility, MASKED_COST_TEXT } from '../../contexts/CostVisibilityContext';
import { useShopTodayYmd } from '../../hooks/useShopToday';
import { getQatarMonthKey, getRecordQatarDateKey } from '../../utils/qatarDate';
import { addMoney, roundMoney } from '../../utils/moneyMath';
import { triggerMobileTapFeedback } from '../../utils/mobileHaptics';
import { canViewProfitAndCost } from '../../services/security';

export interface MobileDashboardViewProps {
  currentUser: EmployeeUser;
  canAccess: (moduleId: ModuleId) => boolean;
  onNavigate: (moduleId: ModuleId) => void;
  onOpenGlobalSearch: () => void;
}

export const MobileDashboardView: React.FC<MobileDashboardViewProps> = ({
  currentUser,
  canAccess,
  onNavigate,
  onOpenGlobalSearch,
}) => {
  const { t, isRtl } = useLanguage();
  const { isTotalSaleProfitVisible, isCostRevealed } = useCostVisibility();
  const canViewProfit = canViewProfitAndCost(currentUser, erpStore.settings.hideProfitFromStaff, erpStore.customRoles);
  const canShowMonthlyProfit = canViewProfit && isTotalSaleProfitVisible;
  const todayStr = useShopTodayYmd();
  const monthKey = getQatarMonthKey();
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId = erpStore.activeBranchId;

  const [storeTick, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const branchProfile = useMemo(() => {
    if (activeBranchId === 'ALL') return null;
    return erpStore.getBranchProfile(activeBranchId);
  }, [activeBranchId, storeTick]);

  const shopName = branchProfile?.shopName || erpStore.settings.shopNameEn || 'MY ERP SHOP';
  const branchName =
    activeBranchId === 'ALL'
      ? t('All Branches')
      : branchProfile?.branchName || erpStore.getBranchName(activeBranchId);

  const metrics = useMemo(() => {
    const branchSales = erpStore
      .filterByBranch(erpStore.sales, activeBranchId)
      .filter((s) => s.status === 'posted');
    const branchPurchases = erpStore
      .filterByBranch(erpStore.purchases, activeBranchId)
      .filter((p) => p.status === 'posted' && !p.isDeleted);
    const branchMobiles = erpStore
      .filterByBranch(erpStore.mobilePhones, activeBranchId)
      .filter((m) => m.status === 'in_stock');
    const branchWatches = erpStore
      .filterByBranch(erpStore.watches, activeBranchId)
      .filter((w) => Number(w.stock || 0) > 0);
    const branchAccessories = erpStore.filterByBranch(erpStore.accessories, activeBranchId);
    const branchParties = erpStore
      .filterByBranch(erpStore.parties, activeBranchId)
      .filter((p) => !p.isDeleted);
    const branchCashbook = erpStore.filterByBranch(erpStore.cashbook, activeBranchId);

    const todaySalesList = branchSales.filter(
      (s) => getRecordQatarDateKey(s.saleDate, s.createdAt) === todayStr
    );
    const todayPurchasesList = branchPurchases.filter(
      (p) => getRecordQatarDateKey(p.purchaseDate, p.createdAt) === todayStr
    );

    const todaySalesNet = roundMoney(
      todaySalesList.reduce((sum, s) => addMoney(sum, erpStore.getSaleNetRevenue(s)), 0)
    );
    const todayPurchaseTotal = roundMoney(
      todayPurchasesList.reduce((sum, p) => addMoney(sum, Number(p.totalAmount || 0)), 0)
    );

    // Card collection (net after 2.5% + 1 QAR + Tips)
    let todayCardNet = 0;
    let todayCardGross = 0;
    let todayCardTips = 0;
    todaySalesList.forEach((s) => {
      const bd = erpStore.getSaleCardBreakdown(s);
      if (bd.isCardSale) {
        todayCardNet = addMoney(todayCardNet, bd.cardNetAmount);
        todayCardGross = addMoney(todayCardGross, bd.cardGrossAmount);
        todayCardTips = addMoney(todayCardTips, bd.cardTipsAmount);
      }
    });

    // Cash in Hand (cashbook live net balance for branch)
    const cashInHand = roundMoney(
      branchCashbook.reduce((acc, entry) => {
        if (entry.paymentMethod !== 'cash') return acc;
        return entry.type === 'cash_in'
          ? addMoney(acc, Number(entry.amount || 0))
          : roundMoney(acc - Number(entry.amount || 0));
      }, 0)
    );

    // Monthly Profit (canonical erpStore.getMonthlyFinancialSummary)
    const monthlySummary = erpStore.getMonthlyFinancialSummary(monthKey, activeBranchId);

    // Total Stock Quantity
    const mobileStockQty = branchMobiles.length;
    const watchStockQty = branchWatches.reduce((sum, w) => sum + Math.max(0, Number(w.stock || 0)), 0);
    const accStockQty = branchAccessories.reduce((sum, a) => sum + Math.max(0, Number(a.stock || 0)), 0);
    const totalStockUnits = mobileStockQty + watchStockQty + accStockQty;

    // Customer Due & Supplier Due
    let customerDue = 0;
    let supplierDue = 0;
    branchParties.forEach((p) => {
      const bal = Number(p.currentBalance || 0);
      if (p.type === 'customer' && bal > 0) customerDue = addMoney(customerDue, bal);
      if (p.type === 'supplier' && bal < 0) supplierDue = addMoney(supplierDue, Math.abs(bal));
      if (p.type === 'both') {
        if (bal > 0) customerDue = addMoney(customerDue, bal);
        if (bal < 0) supplierDue = addMoney(supplierDue, Math.abs(bal));
      }
    });

    const recentSales = [...todaySalesList]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 5);

    return {
      todaySalesNet,
      todaySalesCount: todaySalesList.length,
      todayPurchaseTotal,
      todayPurchaseCount: todayPurchasesList.length,
      cashInHand,
      todayCardNet,
      todayCardGross,
      todayCardTips,
      monthlyProfit: monthlySummary.monthlyProfit,
      totalStockUnits,
      customerDue,
      supplierDue,
      recentSales,
    };
  }, [activeBranchId, monthKey, todayStr, storeTick]);

  const fmt = (val: number) =>
    `${currency} ${Number(val || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const kpiCards: Array<{
    id: string;
    label: string;
    value: string;
    sub: string;
    icon: React.FC<{ className?: string }>;
    accent: string;
    targetModule: ModuleId;
  }> = [
    {
      id: 'today_sales',
      label: t("Today's Sales"),
      value: fmt(metrics.todaySalesNet),
      sub: `${metrics.todaySalesCount} ${t('Bills')}`,
      icon: ShoppingBag,
      accent: 'from-[#7D1747] to-[#A61E5E]',
      targetModule: 'sales_billing',
    },
    {
      id: 'today_purchase',
      label: t("Today's Purchase"),
      value: isCostRevealed ? fmt(metrics.todayPurchaseTotal) : MASKED_COST_TEXT,
      sub: `${metrics.todayPurchaseCount} ${t('Bills')}`,
      icon: ShoppingCart,
      accent: 'from-sky-600 to-cyan-600',
      targetModule: 'purchase_management',
    },
    {
      id: 'cash_in_hand',
      label: t('Cash in Hand'),
      value: fmt(metrics.cashInHand),
      sub: t('Live Cashbook'),
      icon: Banknote,
      accent: 'from-emerald-600 to-teal-600',
      targetModule: 'daily_cash',
    },
    {
      id: 'card_collection',
      label: t('Card Collection'),
      value: fmt(metrics.todayCardNet),
      sub:
        metrics.todayCardTips > 0
          ? `${t('Tips')}: ${metrics.todayCardTips.toFixed(2)}`
          : `${t('Gross')}: ${metrics.todayCardGross.toFixed(2)}`,
      icon: CreditCard,
      accent: 'from-indigo-600 to-violet-600',
      targetModule: 'daily_cash',
    },
    {
      id: 'monthly_profit',
      label: t('Monthly Profit'),
      value: canShowMonthlyProfit ? fmt(metrics.monthlyProfit) : MASKED_COST_TEXT,
      sub: monthKey,
      icon: TrendingUp,
      accent: 'from-amber-600 to-orange-600',
      targetModule: 'reports',
    },
    {
      id: 'total_stock',
      label: t('Total Stock'),
      value: `${metrics.totalStockUnits.toLocaleString('en-US')} ${t('Units')}`,
      sub: t('In Stock Now'),
      icon: Boxes,
      accent: 'from-fuchsia-600 to-pink-600',
      targetModule: 'inventory',
    },
    {
      id: 'customer_due',
      label: t('Customer Due'),
      value: fmt(metrics.customerDue),
      sub: t('Receivable'),
      icon: Users,
      accent: 'from-rose-600 to-red-600',
      targetModule: 'customers',
    },
    {
      id: 'supplier_due',
      label: t('Supplier Due'),
      value: fmt(metrics.supplierDue),
      sub: t('Payable'),
      icon: Wallet,
      accent: 'from-slate-700 to-slate-900',
      targetModule: 'suppliers',
    },
  ];

  const quickActions: Array<{
    id: string;
    label: string;
    icon: React.FC<{ className?: string }>;
    color: string;
    onClick: () => void;
    visible: boolean;
  }> = [
    {
      id: 'new_sale',
      label: t('New Sale'),
      icon: Plus,
      color: 'bg-[#7D1747] text-white',
      onClick: () => onNavigate('sales_billing'),
      visible: canAccess('sales_billing'),
    },
    {
      id: 'new_purchase',
      label: t('New Purchase'),
      icon: ShoppingCart,
      color: 'bg-sky-600 text-white',
      onClick: () => onNavigate('purchase_management'),
      visible: canAccess('purchase_management'),
    },
    {
      id: 'stock_search',
      label: t('Stock Search'),
      icon: Search,
      color: 'bg-amber-600 text-white',
      onClick: () => onNavigate('inventory'),
      visible: canAccess('inventory'),
    },
    {
      id: 'recharge',
      label: t('Recharge'),
      icon: Smartphone,
      color: 'bg-fuchsia-600 text-white',
      onClick: () => onNavigate('recharge_management'),
      visible: canAccess('recharge_management'),
    },
    {
      id: 'daily_cash',
      label: t('Cash Closing'),
      icon: Wallet,
      color: 'bg-teal-600 text-white',
      onClick: () => onNavigate('daily_cash'),
      visible: canAccess('daily_cash'),
    },
    {
      id: 'shop_money',
      label: t('Shop Money'),
      icon: Banknote,
      color: 'bg-emerald-700 text-white',
      onClick: () => onNavigate('shop_money_access'),
      visible: canAccess('shop_money_access'),
    },
    {
      id: 'mobile_repair',
      label: t('Repair Entry'),
      icon: Wrench,
      color: 'bg-rose-600 text-white',
      onClick: () => onNavigate('repair_service'),
      visible: canAccess('repair_service') || canAccess('mobile_service'),
    },
    {
      id: 'warranty_diary',
      label: t('Warranty'),
      icon: ShieldCheck,
      color: 'bg-sky-700 text-white',
      onClick: () => onNavigate('warranty_diary'),
      visible: canAccess('warranty_diary'),
    },
    {
      id: 'barcode_scan',
      label: t('Barcode'),
      icon: Barcode,
      color: 'bg-[#7D1747] text-white',
      onClick: () => onNavigate('barcode_mgmt'),
      visible: canAccess('barcode_mgmt'),
    },
    {
      id: 'cashbook',
      label: t('Accounts'),
      icon: CreditCard,
      color: 'bg-emerald-600 text-white',
      onClick: () => onNavigate('cashbook'),
      visible: canAccess('cashbook'),
    },
    {
      id: 'add_customer',
      label: t('Customers'),
      icon: UserPlus,
      color: 'bg-cyan-600 text-white',
      onClick: () => onNavigate('customers'),
      visible: canAccess('customers'),
    },
    {
      id: 'add_supplier',
      label: t('Suppliers'),
      icon: Users,
      color: 'bg-indigo-600 text-white',
      onClick: () => onNavigate('suppliers'),
      visible: canAccess('suppliers'),
    },
    {
      id: 'reports',
      label: t('Reports'),
      icon: BarChart3,
      color: 'bg-purple-600 text-white',
      onClick: () => onNavigate('reports'),
      visible: canAccess('reports'),
    },
    {
      id: 'stock_checking',
      label: t('Stock Check'),
      icon: ClipboardCheck,
      color: 'bg-orange-600 text-white',
      onClick: () => onNavigate('stock_checking'),
      visible: canAccess('stock_checking'),
    },
    {
      id: 'global_search',
      label: t('Search ERP'),
      icon: Package,
      color: 'bg-slate-700 text-white',
      onClick: onOpenGlobalSearch,
      visible: true,
    },
    {
      id: 'settings',
      label: t('Settings'),
      icon: Settings,
      color: 'bg-slate-600 text-white',
      onClick: () => onNavigate('settings'),
      visible: canAccess('settings'),
    },
  ].filter((a) => a.visible);

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-4 space-y-4" data-erp-mobile-dashboard="true">
      {/* Welcome Hero Card */}
      <div className="rounded-3xl p-4 bg-gradient-to-br from-[#4A102D] via-[#7D1747] to-[#5E1438] text-white shadow-lg relative overflow-hidden">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#F8E9EF]/85 uppercase tracking-wider">
              {t('Welcome back')}, {currentUser.name}
            </p>
            <h2 className="text-lg font-black leading-tight truncate mt-0.5">{shopName}</h2>
            <p className="text-xs text-[#F8E9EF]/90 font-medium truncate mt-0.5">
              {branchName} · <span className="font-mono ltr-keep">{todayStr}</span>
            </p>
          </div>
          <span
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
              erpStore.isOnline
                ? 'bg-emerald-500/20 border-emerald-300/40 text-emerald-100'
                : 'bg-amber-500/25 border-amber-300/40 text-amber-100'
            }`}
          >
            {erpStore.isOnline ? <Cloud className="w-3 h-3" /> : <CloudOff className="w-3 h-3" />}
            {erpStore.isOnline ? t('Live Sync') : t('Offline')}
          </span>
        </div>

        {/* Hero Primary CTA */}
        {canAccess('sales_billing') && (
          <button
            type="button"
            onClick={() => {
              triggerMobileTapFeedback('tap');
              onNavigate('sales_billing');
            }}
            className="mt-3.5 w-full min-h-[44px] rounded-2xl bg-white/16 hover:bg-white/24 border border-white/25 px-4 py-2.5 flex items-center justify-between font-bold text-sm erp-m-tap"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="w-4 h-4" />
              {t('Start Fast POS Sale')}
            </span>
            <ArrowUpRight className={`w-4 h-4 ${isRtl ? '-scale-x-100' : ''}`} />
          </button>
        )}
      </div>

      {/* Quick Actions Grid (Placed AT THE TOP for fast 1-tap branch access across all branches) */}
      <div>
        <div className="flex items-center justify-between px-0.5 mb-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {t('Quick Actions')}
          </h3>
          <span className="text-[10px] font-bold text-[#7D1747] dark:text-[#E9B7C8]">
            {quickActions.length} {t('Modules')}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => {
                  triggerMobileTapFeedback('tap');
                  act.onClick();
                }}
                className="erp-m-card erp-m-tap py-2.5 px-1.5 flex flex-col items-center justify-center gap-1.5 text-center min-h-[76px]"
              >
                <span className={`w-9 h-9 rounded-2xl ${act.color} flex items-center justify-center shadow-sm`}>
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 leading-tight line-clamp-2">
                  {act.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 8 Live KPI Cards (Sales, Purchase, Cash, Stock — Placed BELOW Quick Actions) */}
      <div>
        <div className="flex items-center justify-between px-0.5 mb-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {t('Live Business Overview')}
          </h3>
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 ltr-keep">
            {todayStr}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                data-erp-mobile-kpi={card.id}
                onClick={() => {
                  triggerMobileTapFeedback('tap');
                  if (canAccess(card.targetModule)) {
                    onNavigate(card.targetModule);
                  }
                }}
                className="erp-m-card erp-m-tap p-3 text-left flex flex-col justify-between min-h-[96px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-tight">
                    {card.label}
                  </span>
                  <span
                    className={`w-7 h-7 rounded-xl bg-gradient-to-br ${card.accent} text-white flex items-center justify-center shrink-0 shadow-sm`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-sm font-black text-slate-900 dark:text-white font-mono ltr-keep truncate">
                    {card.value}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {card.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent Today's Sales */}
      <div>
        <div className="flex items-center justify-between px-0.5 mb-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {t("Today's Recent Sales")}
          </h3>
          {canAccess('sales_billing') && (
            <button
              type="button"
              onClick={() => onNavigate('sales_billing')}
              className="text-[11px] font-bold text-[#7D1747] dark:text-[#E9B7C8]"
            >
              {t('View All')}
            </button>
          )}
        </div>
        {metrics.recentSales.length === 0 ? (
          <div className="erp-m-card p-4 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('No sales recorded yet today for this branch.')}
          </div>
        ) : (
          <div className="space-y-2">
            {metrics.recentSales.map((sale) => (
              <button
                key={sale.id}
                type="button"
                onClick={() => canAccess('sales_billing') && onNavigate('sales_billing')}
                className="erp-m-card erp-m-tap w-full p-3 flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {sale.customerName || t('Walk-in Customer')}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono ltr-keep mt-0.5">
                    {sale.invoiceNumber} · {String(sale.paymentMethod || 'cash').toUpperCase()}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-black text-emerald-700 dark:text-emerald-400 font-mono ltr-keep">
                    {fmt(erpStore.getSaleNetRevenue(sale))}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {sale.items?.length || 0} {t('items')}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
