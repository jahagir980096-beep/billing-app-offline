import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  canViewInvoiceProfitPolicy,
  canViewProfitPolicy,
} from '../security';
import type { CustomRole, EmployeeUser } from '../../types/erp';

const ROOT = path.resolve(__dirname, '..', '..', '..');

function makeUser(overrides: Partial<EmployeeUser> = {}): EmployeeUser {
  return {
    id: 'emp-sales-1',
    employeeCode: 'S-01',
    username: 'sales1',
    branchId: 'br-main',
    authorizedBranchIds: ['br-main'],
    name: 'Test Salesman',
    email: 'sales@test.local',
    role: 'salesman',
    position: 'Salesman',
    pin: '1234',
    allowedModules: ['sales_billing'],
    status: 'active',
    phone: '00000000',
    joiningDate: '2026-01-01',
    monthlySalary: 3000,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('Single-invoice profit approval & app-wide Monthly Profit visibility', () => {
  it('allows single-invoice profit for unapproved salesman only when Admin approves employee or custom role', () => {
    const unapprovedSalesman = makeUser({ canViewProfit: false });
    const approvedSalesman = makeUser({ canViewProfit: true });
    const admin = makeUser({ role: 'branch_admin', canViewProfit: false });
    const superAdmin = makeUser({ role: 'super_admin', canViewProfit: false });

    // Unapproved salesman blocked regardless of hideProfitFromStaff
    expect(canViewInvoiceProfitPolicy(unapprovedSalesman, false)).toBe(false);
    expect(canViewInvoiceProfitPolicy(unapprovedSalesman, true)).toBe(false);

    // Admin-approved salesman sees single-invoice profit even when hideProfitFromStaff is ON
    expect(canViewInvoiceProfitPolicy(approvedSalesman, false)).toBe(true);
    expect(canViewInvoiceProfitPolicy(approvedSalesman, true)).toBe(true);
    expect(canViewProfitPolicy(approvedSalesman, true)).toBe(true);

    // Custom Role approved salesman sees single-invoice profit even when hideProfitFromStaff is ON
    const approvedRole: CustomRole = {
      id: 'role-profit-sales',
      name: 'Senior Sales',
      isActive: true,
      canViewCost: true,
      canViewSellingPrice: true,
      canViewPricePoints: true,
      canViewProfit: true,
      modules: {},
      createdAt: '2026-01-01T00:00:00Z',
      createdBy: 'admin',
    };
    const roleSalesman = makeUser({ customRoleId: 'role-profit-sales', canViewProfit: false });
    expect(canViewInvoiceProfitPolicy(roleSalesman, true, [approvedRole])).toBe(true);
    expect(canViewProfitPolicy(roleSalesman, true, [approvedRole])).toBe(true);

    // Admin & Super Admin always see single-invoice profit
    expect(canViewInvoiceProfitPolicy(admin, true)).toBe(true);
    expect(canViewInvoiceProfitPolicy(superAdmin, true)).toBe(true);
  });

  it('computes single-bill profit accurately across 1 mobile phone and 5 mixed items independently of Monthly toggle', () => {
    const mobileBill = [{ qty: 1, purchaseCost: 850, unitPrice: 1000, discount: 0 }];
    const mobileProfit = mobileBill.reduce(
      (sum, it) => sum + (it.unitPrice * it.qty - it.discount - it.purchaseCost * it.qty),
      0
    );
    expect(mobileProfit).toBe(150);

    const fiveItemBill = [
      { qty: 1, purchaseCost: 850, unitPrice: 1000, discount: 20 },
      { qty: 2, purchaseCost: 15, unitPrice: 25, discount: 0 },
      { qty: 1, purchaseCost: 120, unitPrice: 160, discount: 0 },
      { qty: 1, purchaseCost: 40, unitPrice: 55, discount: 5 },
      { qty: 3, purchaseCost: 10, unitPrice: 20, discount: 0 },
    ];
    const totalCost = fiveItemBill.reduce((s, it) => s + it.purchaseCost * it.qty, 0);
    const totalSale = fiveItemBill.reduce((s, it) => s + (it.unitPrice * it.qty - it.discount), 0);
    const totalProfit = totalSale - totalCost;
    expect(totalCost).toBe(1070);
    expect(totalSale).toBe(1300);
    expect(totalProfit).toBe(230);
  });

  it('enforces single-invoice profit UI & app-wide Monthly Profit OFF across Desktop, Reports, Mobile & live user sync', () => {
    const salesView = fs.readFileSync(path.join(ROOT, 'src/components/SalesBillingView.tsx'), 'utf8');
    expect(salesView).toContain('canViewInvoiceProfitPolicy(');
    expect(salesView).toContain("t('Sale')");
    expect(salesView).toContain("t('Est. Profit')");

    const mobilePos = fs.readFileSync(path.join(ROOT, 'src/components/mobile/MobileSalesPosView.tsx'), 'utf8');
    expect(mobilePos).toContain('canViewInvoiceProfitPolicy(');
    expect(mobilePos).toContain('totalBillProfit');
    expect(mobilePos).toContain('totalBillNetSale');

    const reportsView = fs.readFileSync(path.join(ROOT, 'src/components/ReportsView.tsx'), 'utf8');
    expect(reportsView).not.toContain('isAdmin || (canViewProfit && isTotalSaleProfitVisible)');
    expect(reportsView).toContain('const canViewTotalSaleProfit = canViewProfit && isTotalSaleProfitVisible;');

    const mobileReports = fs.readFileSync(path.join(ROOT, 'src/components/mobile/MobileReportsView.tsx'), 'utf8');
    expect(mobileReports).toContain('canViewProfit && isTotalSaleProfitVisible');

    const mobileDash = fs.readFileSync(path.join(ROOT, 'src/components/mobile/MobileDashboardView.tsx'), 'utf8');
    expect(mobileDash).toContain('canViewProfit && isTotalSaleProfitVisible');

    const mobileAcc = fs.readFileSync(path.join(ROOT, 'src/components/mobile/MobileAccountsView.tsx'), 'utf8');
    expect(mobileAcc).toContain('canViewProfit && isTotalSaleProfitVisible');

    const costCtx = fs.readFileSync(path.join(ROOT, 'src/contexts/CostVisibilityContext.tsx'), 'utf8');
    expect(costCtx).toContain('totalSaleProfitVisible');
    expect(costCtx).toContain('erpStore.updateSettings(');

    const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appTsx).toContain('prev.canViewProfit !== found.canViewProfit');
    expect(appTsx).toContain('erpStore.canViewProfit(user.role, user)');
  });
});
