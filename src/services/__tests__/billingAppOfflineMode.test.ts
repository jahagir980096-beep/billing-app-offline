import { describe, it, expect } from 'vitest';
import {
  OFFLINE_ONLY_MODE,
  SINGLE_BRANCH_MODE,
  MAX_ACTIVE_BRANCHES,
  APP_BRAND_NAME,
  DEFAULT_SINGLE_BRANCH_ID,
} from '../../config/offlineAppConfig';
import { erpStore } from '../erpStore';
import { OFFICIAL_SOFTWARE_NAME } from '../../components/SoftwareBrandLogo';

describe('Billing App — 100% Offline Single-Branch Mode', () => {
  it('enables offline-only mode, single-branch mode, and Billing App branding', () => {
    expect(OFFLINE_ONLY_MODE).toBe(true);
    expect(SINGLE_BRANCH_MODE).toBe(true);
    expect(MAX_ACTIVE_BRANCHES).toBe(1);
    expect(APP_BRAND_NAME).toBe('Billing App');
    expect(OFFICIAL_SOFTWARE_NAME).toBe('Billing App');
    expect(erpStore.settings.shopNameEn).toBe('Billing App');
    expect(erpStore.settings.strictOnlineSync).toBe(false);
  });

  it('authenticates Super Admin 100% offline', () => {
    const admin = erpStore.authenticateAdmin('jahagir', 'admin1234');
    expect(admin).toBeTruthy();
    expect(admin.role).toBe('super_admin');
    expect(admin.status).toBe('active');
  });

  it('provides 1 default active Main Branch and blocks creating a 2nd branch', () => {
    const activeBranches = erpStore.branches.filter((b) => !b.isDeleted);
    expect(activeBranches.length).toBe(1);
    expect(activeBranches[0].id).toBe(DEFAULT_SINGLE_BRANCH_ID);
    expect(activeBranches[0].branchCode).toBe('BR-001');
    expect(activeBranches[0].isActive).toBe(true);

    expect(() =>
      erpStore.createBranch(
        {
          branchCode: 'BR-002',
          name: 'Second Branch',
          address: 'Test Address',
          phone: '+97450000000',
          username: 'branch2',
          passwordPlain: '1234',
          permissions: [],
        },
        'Jahagir (Super Admin)',
        'super_admin'
      )
    ).toThrow(/Single Branch Mode/i);
  });

  it('exports full offline JSON backup cleanly without cloud dependency', () => {
    const backupJson = erpStore.exportFullDatabase();
    const parsed = JSON.parse(backupJson);
    expect(parsed).toBeTruthy();
    expect(Array.isArray(parsed.database?.branches)).toBe(true);
    expect(parsed.database.branches.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(parsed.database?.employees)).toBe(true);
    expect(parsed.database.employees.some((e: any) => e.role === 'super_admin')).toBe(true);
    expect(erpStore.getPendingSyncCount()).toBe(0);
    expect(erpStore.cloudLoadDiagnostic).toBeNull();
  });
});
