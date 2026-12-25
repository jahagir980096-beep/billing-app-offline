import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { erpStore } from '../erpStore';
import type { Branch, EmployeeUser } from '../../types/erp';

const ROOT = process.cwd();

function makeBranch(id: string, name: string, branchCode: string): Branch {
  return {
    id,
    name,
    branchCode,
    address: 'Doha, Qatar',
    phone: '55000000',
    email: `${id}@example.com`,
    managerName: 'Manager',
    username: id,
    passwordHash: 'test-hash',
    permissions: [],
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeEmp(overrides: Partial<EmployeeUser> & { id: string; name: string; branchId: string }): EmployeeUser {
  return {
    employeeCode: `EMP-${overrides.id}`,
    username: overrides.id,
    role: 'salesman',
    allowedModules: ['dashboard', 'sales_billing'],
    status: 'active',
    approvalStatus: 'approved',
    monthlySalary: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Branch Assigned Staff Salaries & Monthly Profit/Loss in Expenses', () => {
  const MONTH = '2026-12';

  beforeEach(() => {
    erpStore.branches = [
      makeBranch('br-a', 'Branch Alpha', 'ALP'),
      makeBranch('br-b', 'Branch Beta', 'BET'),
    ];
    erpStore.employees = [
      makeEmp({ id: 'sup-1', name: 'Global Owner', branchId: '', role: 'super_admin', monthlySalary: 20000 }),
      makeEmp({ id: 'emp-1', name: 'Ali', branchId: 'br-a', monthlySalary: 3000 }),
      makeEmp({ id: 'emp-2', name: 'Bilal', branchId: 'br-a', monthlySalary: 2500 }),
      makeEmp({ id: 'emp-3', name: 'Tariq', branchId: 'br-a', monthlySalary: 2500 }),
      makeEmp({ id: 'emp-4', name: 'Usman', branchId: 'br-a', monthlySalary: 2000 }),
      makeEmp({ id: 'emp-5', name: 'Zaid', branchId: 'br-b', monthlySalary: 3200 }),
      makeEmp({ id: 'emp-inactive', name: 'Old Staff', branchId: 'br-a', status: 'inactive', monthlySalary: 4000 }),
      makeEmp({ id: 'emp-deleted', name: 'Deleted Staff', branchId: 'br-a', isDeleted: true, monthlySalary: 4000 }),
      makeEmp({ id: 'emp-pending', name: 'Pending Staff', branchId: 'br-a', approvalStatus: 'pending_approval', monthlySalary: 4000 }),
    ];
    erpStore.sales = [];
    erpStore.salesReturns = [];
    erpStore.serviceJobs = [];
    erpStore.cashbook = [];
    erpStore.salaryPayments = [];
    erpStore.advanceLoans = [];
    erpStore.activeBranchId = 'ALL';
    erpStore.openedBranchId = 'ALL';
    erpStore.setSessionScope('super_admin', 'ALL', ['br-a', 'br-b'], true, 'sup-1');
  });

  it('auto-includes all 4 active assigned salesmen salaries for Branch A and strictly isolates Branch B', () => {
    const salA = erpStore.getBranchAssignedStaffSalaries(MONTH, 'br-a');
    expect(salA.staffCount).toBe(4);
    expect(salA.totalMonthlySalary).toBe(10000);
    expect(salA.pendingSalaryTotal).toBe(10000);
    expect(salA.paidSalaryTotal).toBe(0);
    expect(salA.rows.map((r) => r.name)).toEqual(['Ali', 'Bilal', 'Tariq', 'Usman']);

    const salB = erpStore.getBranchAssignedStaffSalaries(MONTH, 'br-b');
    expect(salB.staffCount).toBe(1);
    expect(salB.totalMonthlySalary).toBe(3200);
    expect(salB.rows.map((r) => r.name)).toEqual(['Zaid']);

    const salAll = erpStore.getBranchAssignedStaffSalaries(MONTH, 'ALL');
    expect(salAll.staffCount).toBe(5);
    expect(salAll.totalMonthlySalary).toBe(13200);
    expect(salAll.byBranch).toHaveLength(2);
  });

  it('calculates exact monthly LOSS and PROFIT after rent, electricity, and all assigned staff salaries', () => {
    // Rent 5000 + Electricity 500 = 5500
    erpStore.cashbook = [
      {
        id: 'cb-rent',
        branchId: 'br-a',
        voucherNumber: 'EXP-1',
        type: 'cash_out',
        category: 'rent',
        amount: 5000,
        paymentMethod: 'cash',
        description: 'Shop Rent',
        date: '2026-12-01',
        createdBy: 'Admin',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'cb-elec',
        branchId: 'br-a',
        voucherNumber: 'EXP-2',
        type: 'cash_out',
        category: 'electricity',
        amount: 500,
        paymentMethod: 'cash',
        description: 'Electricity Bill',
        date: '2026-12-02',
        createdBy: 'Admin',
        createdAt: '2026-12-02T10:00:00.000Z',
      },
    ];

    // Gross Profit = 12,000 (less than 5,500 + 10,000 = 15,500 -> LOSS of -3,500)
    erpStore.sales = [
      {
        id: 'sale-1',
        branchId: 'br-a',
        invoiceNumber: 'INV-1',
        saleDate: '2026-12-05',
        saleTime: '12:00 PM',
        type: 'mobile',
        customerName: 'Walk-in',
        paymentMethod: 'cash',
        subtotal: 20000,
        discount: 0,
        tax: 0,
        grandTotal: 20000,
        paidAmount: 20000,
        balance: 0,
        status: 'posted',
        items: [
          {
            itemId: 'i1',
            itemType: 'mobile',
            nameEn: 'Phone',
            quantity: 1,
            unitPrice: 20000,
            purchaseCost: 8000,
            discount: 0,
            total: 20000,
          },
        ],
        createdBy: 'Ali',
        createdAt: '2026-12-05T12:00:00.000Z',
      } as any,
    ];

    const summaryLoss = erpStore.getMonthlyFinancialSummary(MONTH, 'br-a');
    expect(summaryLoss.grossProfit).toBe(12000);
    expect(summaryLoss.nonSalaryExpenses).toBe(5500);
    expect(summaryLoss.paidSalaryExpenses).toBe(0);
    expect(summaryLoss.operatingExpenses).toBe(5500); // Backward-compatible!
    expect(summaryLoss.monthlyProfit).toBe(6500); // Backward-compatible!
    expect(summaryLoss.assignedStaffCount).toBe(4);
    expect(summaryLoss.assignedStaffSalaryTotal).toBe(10000);
    expect(summaryLoss.pendingAssignedSalaryTotal).toBe(10000);
    expect(summaryLoss.totalExpensesWithSalaries).toBe(15500);
    expect(summaryLoss.netProfitAfterAllSalaries).toBe(-3500);
    expect(summaryLoss.isLossAfterSalaries).toBe(true);

    // Add another sale with Gross Profit = 6,000 -> total GP = 18,000 -> PROFIT of +2,500
    erpStore.sales.push({
      ...erpStore.sales[0],
      id: 'sale-2',
      invoiceNumber: 'INV-2',
      grandTotal: 10000,
      subtotal: 10000,
      paidAmount: 10000,
      items: [
        {
          itemId: 'i2',
          itemType: 'mobile',
          nameEn: 'Watch',
          quantity: 1,
          unitPrice: 10000,
          purchaseCost: 4000,
          discount: 0,
          total: 10000,
        },
      ],
    } as any);

    const summaryProfit = erpStore.getMonthlyFinancialSummary(MONTH, 'br-a');
    expect(summaryProfit.grossProfit).toBe(18000);
    expect(summaryProfit.totalExpensesWithSalaries).toBe(15500);
    expect(summaryProfit.netProfitAfterAllSalaries).toBe(2500);
    expect(summaryProfit.isLossAfterSalaries).toBe(false);
  });

  it('automatically moves salesman salary from old branch to new branch when reassigned', () => {
    erpStore.reassignEmployeeBranch('emp-4', 'br-b', 'Global Owner', 'super_admin');

    const salA = erpStore.getBranchAssignedStaffSalaries(MONTH, 'br-a');
    expect(salA.staffCount).toBe(3);
    expect(salA.totalMonthlySalary).toBe(8000);
    expect(salA.rows.map((r) => r.name)).toEqual(['Ali', 'Bilal', 'Tariq']);

    const salB = erpStore.getBranchAssignedStaffSalaries(MONTH, 'br-b');
    expect(salB.staffCount).toBe(2);
    expect(salB.totalMonthlySalary).toBe(5200);
    expect(salB.rows.map((r) => r.name)).toEqual(['Usman', 'Zaid']);

    const salAll = erpStore.getBranchAssignedStaffSalaries(MONTH, 'ALL');
    expect(salAll.staffCount).toBe(5);
    expect(salAll.totalMonthlySalary).toBe(13200); // Zero double-counting
  });

  it('never double-counts salary after payment via payroll or after mid-month branch transfer', () => {
    // Open Branch A before posting salary payment voucher
    erpStore.openedBranchId = 'br-a';
    erpStore.activeBranchId = 'br-a';
    // Pay Ali (3,000) in Branch A
    erpStore.payMonthlySalary(
      {
        branchId: 'br-a',
        employeeId: 'emp-1',
        employeeName: 'Ali',
        month: MONTH,
        baseSalary: 3000,
        workingDays: 30,
        paidLeaveDays: 0,
        unpaidLeaveDays: 0,
        advanceDeduction: 0,
        otherDeductions: 0,
        netPayable: 3000,
        paymentMethod: 'cash',
        paidDate: '2026-12-20',
        paidBy: 'Global Owner',
      },
      'Global Owner',
      'super_admin'
    );

    // Rent 5000 in Branch A
    erpStore.cashbook.push({
      id: 'cb-rent-2',
      branchId: 'br-a',
      voucherNumber: 'EXP-10',
      type: 'cash_out',
      category: 'rent',
      amount: 5000,
      paymentMethod: 'cash',
      description: 'Rent',
      date: '2026-12-01',
      createdBy: 'Admin',
      createdAt: '2026-12-01T10:00:00.000Z',
    });

    const summaryAfterPay = erpStore.getMonthlyFinancialSummary(MONTH, 'br-a');
    expect(summaryAfterPay.nonSalaryExpenses).toBe(5000);
    expect(summaryAfterPay.paidSalaryExpenses).toBe(3000);
    expect(summaryAfterPay.operatingExpenses).toBe(8000);
    expect(summaryAfterPay.assignedStaffSalaryTotal).toBe(10000);
    expect(summaryAfterPay.paidAssignedSalaryTotal).toBe(3000);
    expect(summaryAfterPay.pendingAssignedSalaryTotal).toBe(7000);
    // Total stays EXACTLY 5000 + 3000 + 7000 = 15,000 (NO double counting!)
    expect(summaryAfterPay.totalExpensesWithSalaries).toBe(15000);

    // Now transfer Ali mid-month to Branch B after Branch A already paid him
    erpStore.reassignEmployeeBranch('emp-1', 'br-b', 'Global Owner', 'super_admin');
    const salB = erpStore.getBranchAssignedStaffSalaries(MONTH, 'br-b');
    const aliRow = salB.rows.find((r) => r.employeeId === 'emp-1');
    expect(aliRow).toBeDefined();
    expect(aliRow?.status).toBe('paid');
    expect(aliRow?.pendingAmount).toBe(0);
    expect(aliRow?.paidInOtherBranch).toBe(true);
    expect(aliRow?.paidBranchId).toBe('br-a');
    // Only Zaid's 3,200 is pending in Branch B!
    expect(salB.pendingSalaryTotal).toBe(3200);
  });

  it('renders the Assigned Staff Salaries & Profit/Loss panel in FinancialsView expenses mode with profit masking', () => {
    const finSrc = fs.readFileSync(path.join(ROOT, 'src/components/FinancialsView.tsx'), 'utf8');
    expect(finSrc).toContain('data-erp-assigned-staff-salary-panel="true"');
    expect(finSrc).toContain('erpStore.getMonthlyFinancialSummary(selectedMonth, expenseSummaryBranchScope)');
    expect(finSrc).toContain('SHOP IN LOSS');
    expect(finSrc).toContain('SHOP IN PROFIT');
    expect(finSrc).toContain('canShowProfit');
    expect(finSrc).toContain('MASKED_COST_TEXT');
  });
});
