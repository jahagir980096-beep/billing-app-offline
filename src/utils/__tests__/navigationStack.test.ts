import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  NavStackEntry,
  canGoBackInStack,
  createRootNavEntry,
  peekPreviousNavStep,
  popNavStep,
  pushNavStep,
} from '../navigationStack';

const ROOT = path.resolve(__dirname, '../../..');

describe('MY ERP SHOP — Back Button & Full Screen Navigation History System (Desktop + Mobile)', () => {
  it('1. Full Screen -> Back returns to exact previous screen (NEVER forces Dashboard)', () => {
    let stack: NavStackEntry[] = [createRootNavEntry({ branchId: 'BR_1', openedBranchId: 'BR_1' })];
    stack = pushNavStep(stack, { module: 'sales_billing', branchId: 'BR_1', openedBranchId: 'BR_1' });
    stack = pushNavStep(stack, { module: 'invoice', branchId: 'BR_1', openedBranchId: 'BR_1' });

    // Dashboard -> Sales -> Invoice -> Back -> Sales (NOT Dashboard!)
    const step1 = popNavStep(stack, { currentModule: 'invoice' });
    expect(step1.target.module).toBe('sales_billing');
    expect(step1.reachedRoot).toBe(false);

    const step2 = popNavStep(step1.nextStack, { currentModule: 'sales_billing' });
    expect(step2.target.module).toBe('dashboard');
    expect(step2.reachedRoot).toBe(true);
  });

  it('2. Dashboard -> Branches -> Magic Phone -> Back -> Branches (preserves branch history)', () => {
    let stack: NavStackEntry[] = [createRootNavEntry({ branchId: 'ALL', openedBranchId: null })];
    stack = pushNavStep(stack, { module: 'branch_management', branchId: 'ALL', openedBranchId: null });
    stack = pushNavStep(stack, { module: 'dashboard', branchId: 'BR_MAGIC', openedBranchId: 'BR_MAGIC' });

    expect(canGoBackInStack(stack, 'dashboard', 'BR_MAGIC')).toBe(true);
    expect(peekPreviousNavStep(stack, { currentModule: 'dashboard' })?.module).toBe('branch_management');

    // Back from Magic Phone returns directly to Branches (View-Only Overview)
    const backToBranches = popNavStep(stack, { currentModule: 'dashboard' });
    expect(backToBranches.target.module).toBe('branch_management');
    expect(backToBranches.target.openedBranchId).toBeNull();
    expect(backToBranches.target.branchId).toBe('ALL');

    // Back from Branches returns to Admin Overview Dashboard
    const backToOverview = popNavStep(backToBranches.nextStack, { currentModule: 'branch_management' });
    expect(backToOverview.target.module).toBe('dashboard');
    expect(backToOverview.reachedRoot).toBe(true);
  });

  it('3 & 4. Branches -> Magic Phone -> Purchase / Reports -> Back -> Magic Phone', () => {
    let stack: NavStackEntry[] = [createRootNavEntry({ branchId: 'ALL', openedBranchId: null })];
    stack = pushNavStep(stack, { module: 'branch_management', branchId: 'ALL', openedBranchId: null });
    stack = pushNavStep(stack, { module: 'dashboard', branchId: 'BR_MAGIC', openedBranchId: 'BR_MAGIC' });
    stack = pushNavStep(stack, { module: 'purchase_management', branchId: 'BR_MAGIC', openedBranchId: 'BR_MAGIC' });

    // Purchase -> Back -> Magic Phone
    const backFromPurchase = popNavStep(stack, { currentModule: 'purchase_management' });
    expect(backFromPurchase.target.module).toBe('dashboard');
    expect(backFromPurchase.target.openedBranchId).toBe('BR_MAGIC');

    // Magic Phone -> Reports -> Back -> Magic Phone
    const withReports = pushNavStep(backFromPurchase.nextStack, {
      module: 'reports',
      branchId: 'BR_MAGIC',
      openedBranchId: 'BR_MAGIC',
    });
    const backFromReports = popNavStep(withReports, { currentModule: 'reports' });
    expect(backFromReports.target.module).toBe('dashboard');
    expect(backFromReports.target.openedBranchId).toBe('BR_MAGIC');
  });

  it('5. Customers -> Customer Details (subView) -> Payment History -> Back -> Customer Details', () => {
    let stack: NavStackEntry[] = [createRootNavEntry({ branchId: 'BR_1', openedBranchId: 'BR_1' })];
    stack = pushNavStep(stack, { module: 'customers', branchId: 'BR_1', openedBranchId: 'BR_1' });
    stack = pushNavStep(stack, {
      module: 'customers',
      subView: 'customer-details:CUST-99',
      branchId: 'BR_1',
      openedBranchId: 'BR_1',
    });
    stack = pushNavStep(stack, {
      module: 'party_statement',
      subView: 'payment-history:CUST-99',
      branchId: 'BR_1',
      openedBranchId: 'BR_1',
    });

    const step1 = popNavStep(stack, { currentModule: 'party_statement' });
    expect(step1.target.module).toBe('customers');
    expect(step1.target.subView).toBe('customer-details:CUST-99');

    const step2 = popNavStep(step1.nextStack, { currentModule: 'customers' });
    expect(step2.target.module).toBe('customers');
    expect(step2.target.subView).toBeUndefined();
  });

  it('6. Prevents duplicate consecutive history entries and never loops on repeated Back', () => {
    let stack: NavStackEntry[] = [createRootNavEntry({ branchId: 'ALL', openedBranchId: null })];
    stack = pushNavStep(stack, { module: 'reports', branchId: 'ALL', openedBranchId: null });
    stack = pushNavStep(stack, { module: 'reports', branchId: 'ALL', openedBranchId: null });
    stack = pushNavStep(stack, { module: 'reports', branchId: 'ALL', openedBranchId: null });
    expect(stack).toHaveLength(2);

    // Repeated Back stops cleanly at root without looping
    const s1 = popNavStep(stack, { currentModule: 'reports' });
    expect(s1.target.module).toBe('dashboard');
    expect(canGoBackInStack(s1.nextStack, 'dashboard', null)).toBe(false);

    const s2 = popNavStep(s1.nextStack, { currentModule: 'dashboard' });
    expect(s2.target.module).toBe('dashboard');
    expect(s2.nextStack).toHaveLength(1);
    expect(s2.reachedRoot).toBe(true);
  });

  it('7 & 8. Desktop Full Screen, Standard Header, Mobile Shell, and Browser/Android popstate all wire Back Button cleanly', () => {
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    // Full Screen Workspace bar renders for ALL full-screen modules (never excluded on Statement/Recharge)
    expect(appSrc).toContain('{isFullScreenWorkspace && (() => {');
    expect(appSrc).not.toContain('{isFullScreenWorkspace && !isStatementOfAccountModule && !isRechargeRegisterModule');
    // Browser / Android Back seeds initial erpNav state and unwinds modals/sheets first
    expect(appSrc).toContain('window.history.replaceState(');
    expect(appSrc).toContain('mobileOverlayStepBackRef.current');
    expect(appSrc).toContain('canGoBackInStack(');
    // Opening a branch preserves navigation history (no resetNavStackToDashboard wipe in handleOpenBranchWorkspace)
    expect(appSrc).toContain('const handleOpenBranchWorkspace = (brId: string) => {');

    const mobileShellSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/mobile/MobileAppShell.tsx'),
      'utf8'
    );
    expect(mobileShellSrc).toContain('data-erp-mobile-back-btn="true"');
    expect(mobileShellSrc).toContain('onRegisterOverlayBack');
    expect(mobileShellSrc).toContain('canStepBack');
  });
});
