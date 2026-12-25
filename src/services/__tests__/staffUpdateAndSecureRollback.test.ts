import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../config/appVersion';
import type { EmployeeUser, UserRole } from '../../types/erp';
import {
  AUTHORIZED_LOCAL_UPDATE_ROLES,
  canModifySettingSection,
  canUseLocalUpdateCenter,
  hashSecretSync,
  isAdminRole,
  verifySecret,
} from '../security';
import {
  ROLLBACK_CONFIRMATION_PROMPT,
  authorizeRollbackPassword,
  executeSecureRollbackFlow,
} from '../appUpdateService';
import { erpStore } from '../erpStore';

const require = createRequire(import.meta.url);
const offlineUpdater = require('../../../electron/offlineUpdater.cjs');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeSampleDist(dir: string, versionLabel: string): string {
  const distDir = path.join(dir, `dist-${versionLabel}`);
  fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    `<!doctype html><html><head><title>MY ERP SHOP v${versionLabel}</title></head><body><div id="root">v${versionLabel}</div></body></html>`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(distDir, 'assets', 'app.js'),
    `window.__MY_ERP_TEST_VERSION__ = "${versionLabel}";`,
    'utf8'
  );
  return distDir;
}

function makeBranchEmployee(
  overrides: Partial<EmployeeUser> & { id: string; name: string; role: UserRole; branchId: string },
  plainPassword: string
): EmployeeUser {
  return {
    username: overrides.username || overrides.id,
    phone: '55500001',
    status: 'active',
    isDeleted: false,
    passwordHash: hashSecretSync(plainPassword),
    allowedModules: ['dashboard', 'sales_billing', 'inventory'],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('MY ERP SHOP v1.0.5 — Authorized Staff Update Access & Secure Rollback System', () => {
  const FOUR_BRANCHES = [
    { id: 'br-magic-phone', name: 'Magic Phone' },
    { id: 'br-blue-max', name: 'Blue Max' },
    { id: 'br-bloom-new-magic', name: 'Bloom New Magic' },
    { id: 'br-new-magic-point', name: 'New Magic Point Trading' },
  ];

  const NON_ADMIN_ROLES: UserRole[] = [
    'salesman',
    'supervisor',
    'accountant',
    'storekeeper',
    'driver',
  ];

  it('grants local Software Update Center access to all active authorized staff across all 4 branches WITHOUT granting Admin ERP privileges', () => {
    for (const branch of FOUR_BRANCHES) {
      for (const role of NON_ADMIN_ROLES) {
        const emp = makeBranchEmployee(
          {
            id: `emp-${branch.id}-${role}`,
            name: `${branch.name} ${role}`,
            role,
            branchId: branch.id,
          },
          'StaffPass#2026'
        );

        // Authorized staff can open Update Center & install local Offline ZIP updates
        expect(canUseLocalUpdateCenter(emp)).toBe(true);
        expect(AUTHORIZED_LOCAL_UPDATE_ROLES.has(role)).toBe(true);

        // Zero Admin / Super Admin privilege escalation
        expect(isAdminRole(emp.role)).toBe(false);
        expect(canModifySettingSection(emp.role, 'branch_settings')).toBe(false);
        expect(canModifySettingSection(emp.role, 'security')).toBe(false);
        expect(canModifySettingSection(emp.role, 'user_role')).toBe(false);
        expect(canModifySettingSection(emp.role, 'price_code')).toBe(false);
        expect(canModifySettingSection(emp.role, 'data_migration')).toBe(false);
        expect(canModifySettingSection(emp.role, 'general')).toBe(false);
      }
    }

    // Inactive, deleted, or missing users are strictly blocked
    const inactiveStaff = makeBranchEmployee(
      { id: 'emp-inactive', name: 'Inactive Staff', role: 'salesman', branchId: 'br-magic-phone', status: 'inactive' },
      'Pass1234'
    );
    const deletedStaff = makeBranchEmployee(
      { id: 'emp-deleted', name: 'Deleted Staff', role: 'supervisor', branchId: 'br-blue-max', isDeleted: true },
      'Pass1234'
    );
    expect(canUseLocalUpdateCenter(inactiveStaff)).toBe(false);
    expect(canUseLocalUpdateCenter(deletedStaff)).toBe(false);
    expect(canUseLocalUpdateCenter(null)).toBe(false);
    expect(canUseLocalUpdateCenter(undefined)).toBe(false);
  });

  it('Step 1 Password Verification blocks empty, wrong, inactive, and another user passwords while verifying hashed credentials securely', async () => {
    const salesman = makeBranchEmployee(
      { id: 'emp-rollback-salesman', name: 'Ramesh Salesman', role: 'salesman', branchId: 'br-magic-phone' },
      'Ramesh@789'
    );
    const otherBranchStaff = makeBranchEmployee(
      { id: 'emp-rollback-other', name: 'Bilal Supervisor', role: 'supervisor', branchId: 'br-blue-max' },
      'Bilal@456'
    );

    // Ensure password is stored strictly as a hash, never plaintext
    expect(salesman.passwordHash).toMatch(/^sha256_v1_/);
    expect(salesman.passwordHash).not.toContain('Ramesh@789');
    expect(verifySecret('Ramesh@789', salesman.passwordHash)).toBe(true);

    const verifyFn = (u: EmployeeUser, pwd: string) => erpStore.verifyLoggedInEmployeePassword(u, pwd);

    // 1. Empty password -> blocked before confirmation modal
    const confirmSpy = vi.fn(async () => 'YES_ROLLBACK' as const);
    const rollbackSpy = vi.fn(async () => ({ ok: true }));

    const emptyRes = await executeSecureRollbackFlow({
      currentUser: salesman,
      password: '   ',
      verifyPassword: verifyFn,
      confirmAction: confirmSpy,
      performRollback: rollbackSpy,
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.stage).toBe('password_failed');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(rollbackSpy).not.toHaveBeenCalled();

    // 2. Wrong password -> blocked before confirmation modal
    const wrongRes = await executeSecureRollbackFlow({
      currentUser: salesman,
      password: 'WrongPassword!',
      verifyPassword: verifyFn,
      confirmAction: confirmSpy,
      performRollback: rollbackSpy,
    });
    expect(wrongRes.ok).toBe(false);
    expect(wrongRes.stage).toBe('password_failed');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(rollbackSpy).not.toHaveBeenCalled();

    // 3. Another branch user's password -> strictly rejected for logged-in salesman
    const crossUserRes = authorizeRollbackPassword(salesman, 'Bilal@456', verifyFn);
    expect(crossUserRes.ok).toBe(false);
    expect(otherBranchStaff.passwordHash).not.toBe(salesman.passwordHash);

    // 4. Valid logged-in user's password -> passes Step 1
    const okAuth = authorizeRollbackPassword(salesman, 'Ramesh@789', verifyFn);
    expect(okAuth.ok).toBe(true);
  });

  it('Step 2 Confirmation prompts "Do you want to rollback?" and strictly aborts on CANCEL while executing only on YES_ROLLBACK', async () => {
    const supervisor = makeBranchEmployee(
      { id: 'emp-sup-confirm', name: 'Salim Supervisor', role: 'supervisor', branchId: 'br-bloom-new-magic' },
      'Salim#2026'
    );
    const verifyFn = (u: EmployeeUser, pwd: string) => erpStore.verifyLoggedInEmployeePassword(u, pwd);
    const rollbackSpy = vi.fn(async () => ({ ok: true, restoredVersion: '1.0.5' }));

    // CANCEL after valid password -> aborts cleanly with zero side effects
    let seenPrompt = '';
    const cancelFlow = await executeSecureRollbackFlow({
      currentUser: supervisor,
      password: 'Salim#2026',
      verifyPassword: verifyFn,
      confirmAction: (prompt) => {
        seenPrompt = prompt;
        return 'CANCEL';
      },
      performRollback: rollbackSpy,
    });
    expect(seenPrompt).toBe(ROLLBACK_CONFIRMATION_PROMPT);
    expect(seenPrompt).toBe('Do you want to rollback?');
    expect(cancelFlow.ok).toBe(false);
    expect(cancelFlow.stage).toBe('cancelled');
    expect(rollbackSpy).not.toHaveBeenCalled();

    // YES_ROLLBACK after valid password -> proceeds with actor context
    const yesFlow = await executeSecureRollbackFlow({
      currentUser: supervisor,
      password: 'Salim#2026',
      verifyPassword: verifyFn,
      confirmAction: (prompt) => {
        expect(prompt).toBe('Do you want to rollback?');
        return 'YES_ROLLBACK';
      },
      performRollback: rollbackSpy,
    });
    expect(yesFlow.ok).toBe(true);
    expect(yesFlow.stage).toBe('completed');
    expect(rollbackSpy).toHaveBeenCalledTimes(1);
    expect(rollbackSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorName: 'Salim Supervisor',
        actorRole: 'supervisor',
        branchId: 'br-bloom-new-magic',
      })
    );
  });

  it('Offline ZIP SHA-256 verification rejects tampered ZIPs and installs valid ZIPs cleanly with pre-update backup', () => {
    const workDir = makeTempDir('erp-staff-zip-');
    const appDataDir = path.join(workDir, 'appData');
    const erpDataDir = path.join(workDir, '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });
    const businessRecordPath = path.join(erpDataDir, 'sync-state.json');
    fs.writeFileSync(businessRecordPath, JSON.stringify({ branch: 'Magic Phone', salesCount: 42 }), 'utf8');

    const dist105 = writeSampleDist(workDir, '1.0.5');
    const zip105Path = path.join(workDir, 'MY-ERP-SHOP-Update-v1.0.5-build-20261205.105.zip');
    const created = offlineUpdater.createOfflineZipPackage({
      distDir: dist105,
      outputZipPath: zip105Path,
      version: '1.0.5',
      buildNumber: '20261205.105',
      releaseDate: '2026-12-05T10:00:00.000Z',
      releaseNotes: 'Verified v1.0.5 Offline ZIP',
    });
    const pkgSha = created.sha256 || created.packageSha256;
    expect(pkgSha).toMatch(/^[a-f0-9]{64}$/);

    // Tampered ZIP (corrupted byte in payload) must fail SHA-256 integrity validation
    const tamperedZipPath = path.join(workDir, 'tampered.zip');
    const rawBuf = fs.readFileSync(zip105Path);
    const tamperedBuf = Buffer.from(rawBuf);
    tamperedBuf[Math.floor(tamperedBuf.length / 2)] ^= 0xff;
    fs.writeFileSync(tamperedZipPath, tamperedBuf);

    const badValidation = offlineUpdater.validateOfflineZipPackage(tamperedZipPath, {
      currentVersion: '1.0.4',
      currentBuildNumber: '20261201.104',
    });
    expect(badValidation.ok).toBe(false);

    // Valid ZIP passes SHA-256 and installs completely offline
    const goodValidation = offlineUpdater.validateOfflineZipPackage(zip105Path, {
      currentVersion: '1.0.4',
      currentBuildNumber: '20261201.104',
      expectedPackageSha256: pkgSha,
    });
    expect(goodValidation.ok).toBe(true);

    const installRes = offlineUpdater.installOfflineZipPackage(zip105Path, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
    });
    expect(installRes.ok).toBe(true);
    expect(installRes.version).toBe('1.0.5');
    expect(installRes.backupPath).toBeTruthy();

    // Business data in .erp-data stays 100% untouched
    expect(JSON.parse(fs.readFileSync(businessRecordPath, 'utf8'))).toEqual({
      branch: 'Magic Phone',
      salesCount: 42,
    });
  });

  it('Successful Rollback creates pre-rollback safety backup, restores verified previous version, and preserves business data', async () => {
    const workDir = makeTempDir('erp-rollback-ok-');
    const appDataDir = path.join(workDir, 'appData');
    const erpDataDir = path.join(workDir, '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });
    const businessRecordPath = path.join(erpDataDir, 'sync-state.json');
    fs.writeFileSync(businessRecordPath, JSON.stringify({ branch: 'Blue Max', invoices: 128 }), 'utf8');

    const dist105 = writeSampleDist(workDir, '1.0.5');
    const zip105Path = path.join(workDir, 'v105.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist105,
      outputZipPath: zip105Path,
      version: '1.0.5',
      buildNumber: '20261205.105',
    });

    const dist106 = writeSampleDist(workDir, '1.0.6');
    const zip106Path = path.join(workDir, 'v106.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist106,
      outputZipPath: zip106Path,
      version: '1.0.6',
      buildNumber: '20261206.106',
    });

    // Install v1.0.5 then upgrade to v1.0.6
    expect(
      offlineUpdater.installOfflineZipPackage(zip105Path, {
        appDataDir,
        erpDataDir,
        fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
      }).ok
    ).toBe(true);

    expect(
      offlineUpdater.installOfflineZipPackage(zip106Path, {
        appDataDir,
        erpDataDir,
        fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
      }).ok
    ).toBe(true);

    const beforeRollback = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.4',
      buildNumber: '20261201.104',
    });
    expect(beforeRollback.installedVersion).toBe('1.0.6');

    const staff = makeBranchEmployee(
      { id: 'emp-bluemax-staff', name: 'Noor Cashier', role: 'salesman', branchId: 'br-blue-max' },
      'Noor$105'
    );

    // Execute full 3-step secure rollback flow
    const baseFallback = { version: '1.0.4', buildNumber: '20261201.104' };
    const flow = await executeSecureRollbackFlow({
      currentUser: staff,
      password: 'Noor$105',
      verifyPassword: (u, pwd) => erpStore.verifyLoggedInEmployeePassword(u, pwd),
      confirmAction: (prompt) => {
        expect(prompt).toBe('Do you want to rollback?');
        return 'YES_ROLLBACK';
      },
      performRollback: async (actor) =>
        offlineUpdater.rollbackFromBackup(appDataDir, {
          erpDataDir,
          fallbackInfo: baseFallback,
          actorName: actor.actorName,
          actorRole: actor.actorRole,
          branchId: actor.branchId,
          reason: actor.reason,
        }),
    });

    expect(flow.ok).toBe(true);
    expect(flow.stage).toBe('completed');
    expect(flow.result?.ok).toBe(true);
    expect((flow.result as any)?.restoredVersion).toBe('1.0.5');
    expect((flow.result as any)?.preRollbackBackupPath).toBeTruthy();
    expect(fs.existsSync((flow.result as any).preRollbackBackupPath)).toBe(true);

    // Active bundle is cleanly restored to v1.0.5
    const afterRollback = offlineUpdater.getInstalledUpdateState(appDataDir, baseFallback);
    expect(afterRollback.installedVersion).toBe('1.0.5');
    const liveHtml = fs.readFileSync(
      path.join(appDataDir, 'live-app', 'dist', 'index.html'),
      'utf8'
    );
    expect(liveHtml).toContain('MY ERP SHOP v1.0.5');

    // History records actor & branch cleanly
    const latestHistory = afterRollback.history[0];
    expect(latestHistory.status).toBe('rolled-back');
    expect(latestHistory.actorName).toBe('Noor Cashier');
    expect(latestHistory.branchId).toBe('br-blue-max');

    // Business data untouched
    expect(JSON.parse(fs.readFileSync(businessRecordPath, 'utf8'))).toEqual({
      branch: 'Blue Max',
      invoices: 128,
    });
  });

  it('Failed Rollback mid-way automatically recovers current working version from pre-rollback safety backup with zero data loss', () => {
    const workDir = makeTempDir('erp-rollback-recover-');
    const appDataDir = path.join(workDir, 'appData');
    const erpDataDir = path.join(workDir, '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });
    const businessRecordPath = path.join(erpDataDir, 'sync-state.json');
    fs.writeFileSync(businessRecordPath, JSON.stringify({ branch: 'New Magic Point Trading', cashTotal: 9450 }), 'utf8');

    const dist105 = writeSampleDist(workDir, '1.0.5');
    const zip105Path = path.join(workDir, 'v105.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist105,
      outputZipPath: zip105Path,
      version: '1.0.5',
      buildNumber: '20261205.105',
    });

    const dist106 = writeSampleDist(workDir, '1.0.6');
    const zip106Path = path.join(workDir, 'v106.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist106,
      outputZipPath: zip106Path,
      version: '1.0.6',
      buildNumber: '20261206.106',
    });

    offlineUpdater.installOfflineZipPackage(zip105Path, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
    });
    offlineUpdater.installOfflineZipPackage(zip106Path, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
    });

    // Simulate a filesystem failure mid-rollback after removing live-app
    const failedRollback = offlineUpdater.rollbackFromBackup(appDataDir, {
      erpDataDir,
      fallbackInfo: { version: '1.0.4', buildNumber: '20261201.104' },
      actorName: 'Kiran Technician',
      actorRole: 'storekeeper',
      branchId: 'br-new-magic-point',
      simulateFailureDuringRestore: true,
    });

    expect(failedRollback.ok).toBe(false);
    expect(failedRollback.recovered).toBe(true);
    expect(failedRollback.preRollbackBackupPath).toBeTruthy();

    // Current working version v1.0.6 MUST be automatically recovered and intact
    const stateAfterRecovery = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.4',
      buildNumber: '20261201.104',
    });
    expect(stateAfterRecovery.installedVersion).toBe('1.0.6');
    const liveHtml = fs.readFileSync(
      path.join(appDataDir, 'live-app', 'dist', 'index.html'),
      'utf8'
    );
    expect(liveHtml).toContain('MY ERP SHOP v1.0.6');
    expect(stateAfterRecovery.history[0].status).toBe('rollback-recovered');

    // Business data stays 100% intact
    expect(JSON.parse(fs.readFileSync(businessRecordPath, 'utf8'))).toEqual({
      branch: 'New Magic Point Trading',
      cashTotal: 9450,
    });
  });

  it('blocks path traversal and corrupted backup directories before mutating the active software', () => {
    const workDir = makeTempDir('erp-rollback-guard-');
    const appDataDir = path.join(workDir, 'appData');
    const baseFallback = { version: '1.0.4', buildNumber: '20261201.104' };

    const dist105 = writeSampleDist(workDir, '1.0.5');
    const zip105Path = path.join(workDir, 'v105.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist105,
      outputZipPath: zip105Path,
      version: '1.0.5',
      buildNumber: '20261205.105',
    });
    const dist106 = writeSampleDist(workDir, '1.0.6');
    const zip106Path = path.join(workDir, 'v106.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: dist106,
      outputZipPath: zip106Path,
      version: '1.0.6',
      buildNumber: '20261206.106',
    });
    offlineUpdater.installOfflineZipPackage(zip105Path, { appDataDir, fallbackInfo: baseFallback });
    const upgradeRes = offlineUpdater.installOfflineZipPackage(zip106Path, { appDataDir, fallbackInfo: baseFallback });

    // 1. Path traversal attempt outside backupsDir is strictly blocked
    const traversalRes = offlineUpdater.rollbackFromBackup(appDataDir, {
      backupPath: path.join(appDataDir, '..', '..'),
      fallbackInfo: baseFallback,
    });
    expect(traversalRes.ok).toBe(false);
    expect(traversalRes.error).toMatch(/Invalid backup path/i);

    // 2. Corrupted backup (missing dist/index.html) is rejected BEFORE touching live v1.0.6
    fs.unlinkSync(path.join(upgradeRes.backupPath, 'live-app', 'dist', 'index.html'));
    const corruptRes = offlineUpdater.rollbackFromBackup(appDataDir, {
      backupPath: upgradeRes.backupPath,
      fallbackInfo: baseFallback,
    });
    expect(corruptRes.ok).toBe(false);
    expect(corruptRes.error).toMatch(/integrity check/i);

    // Active v1.0.6 bundle remains completely untouched
    expect(offlineUpdater.getInstalledUpdateState(appDataDir, baseFallback).installedVersion).toBe('1.0.6');
  });

  it('preserves centralized semver version lock (>= 1.0.5) and permanent Branch Stock Transfer removal', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.version).toBe(APP_VERSION);
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/components/BranchTransferView.tsx'))).toBe(false);
  });
});
