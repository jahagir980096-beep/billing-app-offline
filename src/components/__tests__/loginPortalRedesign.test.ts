import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { erpStore } from '../../services/erpStore';
import { hashSecretSync } from '../../services/security';
import { translateUi } from '../../i18n/LanguageContext';
import { Branch, EmployeeUser } from '../../types/erp';

const ROOT = process.cwd();
const LOGIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'LoginScreen.tsx'), 'utf8');
const CSS_SRC = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8');

const makeBranch = (id: string, name: string, code: string, password: string): Branch =>
  ({
    id,
    name,
    branchCode: code,
    location: 'Test City',
    address: 'Main Street',
    phone: '+9779800000000',
    email: `${code.toLowerCase()}@example.com`,
    managerName: 'Manager',
    username: `${code.toLowerCase()}_mgr`,
    passwordHash: hashSecretSync(password),
    permissions: [],
    isActive: true,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  } as unknown as Branch);

const makeUser = (
  id: string,
  username: string,
  role: EmployeeUser['role'],
  branchId: string,
  password: string,
  extra: Partial<EmployeeUser> = {}
): EmployeeUser => ({
  id,
  employeeCode: id.toUpperCase(),
  name: username,
  username,
  role,
  branchId,
  authorizedBranchIds: branchId === 'ALL' ? ['ALL'] : [branchId],
  allowedModules: [],
  passwordHash: hashSecretSync(password),
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});

describe('MY ERP SHOP — Premium Liquid Glass Login Portal Redesign & Auth Safety', () => {
  const origBranches = erpStore.branches;
  const origEmployees = erpStore.employees;
  const origActiveBranch = erpStore.activeBranchId;

  afterEach(() => {
    erpStore.branches = origBranches;
    erpStore.employees = origEmployees;
    erpStore.activeBranchId = origActiveBranch;
  });

  it('renders 4-portal responsive layout (1-col mobile, 2-col tablet, 4-col desktop) with touch targets & zero horizontal overflow', () => {
    expect(LOGIN_SRC).toContain('grid-cols-1 sm:grid-cols-2 lg:grid-cols-4');
    expect(LOGIN_SRC).toContain("t('ADMIN LOGIN')");
    expect(LOGIN_SRC).toContain("t('SALESMAN / STAFF LOGIN')");
    expect(LOGIN_SRC).toContain("t('SUPERVISOR LOGIN')");
    expect(LOGIN_SRC).toContain("t('DRIVER PORTAL')");
    expect(LOGIN_SRC).toContain('min-h-[44px]');
    expect(LOGIN_SRC).toContain('min-h-[46px]');
    expect(LOGIN_SRC).toContain('APP_VERSION');
    expect(LOGIN_SRC).toContain('data-login-autofit="true"');
    expect(LOGIN_SRC).toContain('ResizeObserver');
    expect(LOGIN_SRC).toContain('handleToggleFullscreen');
    expect(CSS_SRC).toContain('overflow-x: clip');
    expect(CSS_SRC).toContain('.login-glass-canvas.login-glass-autofit');
    expect(CSS_SRC).toContain('height: 100dvh;');
    expect(CSS_SRC).toContain('env(safe-area-inset-top)');
    expect(CSS_SRC).toContain('env(safe-area-inset-bottom)');
  });

  it('defines Light & Dark Liquid Glass themes, mobile reduced blur, classic solid fallback, and fast GPU animations (<= 200ms)', () => {
    const start = CSS_SRC.indexOf('PREMIUM APPLE-INSPIRED LIQUID GLASS LOGIN PORTAL');
    expect(start).toBeGreaterThan(-1);
    const loginCss = CSS_SRC.slice(start);

    expect(loginCss).toContain('.login-glass-canvas');
    expect(loginCss).toContain('html.dark .login-glass-canvas');
    expect(loginCss).toContain('.login-glass-stage');
    expect(loginCss).toContain('.login-portal-card--admin');
    expect(loginCss).toContain('.login-portal-card--staff');
    expect(loginCss).toContain('.login-portal-card--supervisor');
    expect(loginCss).toContain('.login-portal-card--driver');
    expect(loginCss).toContain('@media screen and (max-width: 767px)');
    expect(loginCss).toContain('html[data-liquid-glass="reduced"]');
    expect(loginCss).toContain('html[data-liquid-glass="off"]');
    expect(loginCss).toContain('@media (prefers-reduced-motion: reduce)');

    const msValues = Array.from(loginCss.matchAll(/(\d+)ms/g)).map((m) => Number(m[1]));
    expect(msValues.length).toBeGreaterThan(3);
    for (const ms of msValues) {
      expect(ms).toBeLessThanOrEqual(200);
    }
  });

  it('supports English, Arabic RTL, Hindi, and Nepali across all Login Portal phrases', () => {
    const keys = [
      'Login Portal',
      'Business Management System',
      'ADMIN LOGIN',
      'SALESMAN / STAFF LOGIN',
      'SUPERVISOR LOGIN',
      'DRIVER PORTAL',
      'Desktop & Mobile Ready',
      'Secure System',
      'Login Display Settings',
    ];

    for (const key of keys) {
      expect(translateUi('en', key)).toBe(key);
      expect(translateUi('ar', key)).not.toBe(key);
      expect(translateUi('hi', key)).not.toBe(key);
      expect(translateUi('ne', key)).not.toBe(key);
    }
    expect(LOGIN_SRC).toContain('dir={dir}');
    expect(LOGIN_SRC).toContain("isRtl ? 'rotate-180' : ''");
  });

  it('preserves offline-ready Admin, Staff (with Branch Isolation), Supervisor, and Driver authentication', () => {
    const brA = makeBranch('br-a', 'Branch Alpha', 'BRA', 'alpha123');
    const brB = makeBranch('br-b', 'Branch Beta', 'BRB', 'beta123');

    const superAdmin = makeUser('u-sa', 'super_test', 'super_admin', 'ALL', 'saPass123');
    const staffA = makeUser('u-st-a', 'sales_a', 'salesman', 'br-a', 'staffPassA');
    const supervisorA = makeUser('u-sup-a', 'sup_a', 'supervisor', 'br-a', 'supPassA');
    const driverA = makeUser('u-drv-a', 'drv_a', 'driver', 'br-a', 'drvPassA');

    erpStore.branches = [brA, brB];
    erpStore.employees = [superAdmin, staffA, supervisorA, driverA];

    // 1. Admin Auth
    const authedAdmin = erpStore.authenticateAdmin('super_test', 'saPass123');
    expect(authedAdmin.id).toBe('u-sa');
    expect(authedAdmin.role).toBe('super_admin');
    expect(() => erpStore.authenticateAdmin('super_test', 'wrong')).toThrow();

    // 2. Staff Auth + Branch Password + Strict Branch Isolation
    const authedStaff = erpStore.authenticateStaff('br-a', 'alpha123', 'sales_a', 'staffPassA');
    expect(authedStaff.id).toBe('u-st-a');
    expect(erpStore.activeBranchId).toBe('br-a');
    // Wrong branch password blocked
    expect(() => erpStore.authenticateStaff('br-a', 'wrong-branch-pw', 'sales_a', 'staffPassA')).toThrow();
    // Cross-branch login blocked: Branch A staff cannot sign into Branch B!
    expect(() => erpStore.authenticateStaff('br-b', 'beta123', 'sales_a', 'staffPassA')).toThrow();
    // Driver blocked from Staff gate
    expect(() => erpStore.authenticateStaff('br-a', 'alpha123', 'drv_a', 'drvPassA')).toThrow();

    // 3. Supervisor Auth
    const authedSup = erpStore.authenticateSupervisor('sup_a', 'supPassA');
    expect(authedSup.id).toBe('u-sup-a');
    expect(authedSup.role).toBe('supervisor');

    // 4. Driver Auth
    const authedDriver = erpStore.authenticateDriver('drv_a', 'drvPassA');
    expect(authedDriver.id).toBe('u-drv-a');
    expect(authedDriver.role).toBe('driver');
  });
});
