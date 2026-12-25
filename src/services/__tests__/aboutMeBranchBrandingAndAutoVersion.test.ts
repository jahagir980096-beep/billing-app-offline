import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  auditVersionSync,
  computeBuildNumber,
  incrementSemver,
  syncAllVersionFiles,
} from '../../../scripts/version-manager.mjs';

const ROOT = path.resolve(__dirname, '../../..');
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('AboutMe Branch Branding & Automatic Version Change Option', () => {
  it('resolves and saves branch branding in AboutMeView without dummy placeholders or cross-branch leakage', async () => {
    const aboutSrc = fs.readFileSync(path.join(ROOT, 'src/components/AboutMeView.tsx'), 'utf8');

    expect(aboutSrc).toContain('erpStore.updateBranch(');
    expect(aboutSrc).toContain('isGenericShopPlaceholder');
    expect(aboutSrc).toContain('isDummyDefaultAddress');
    expect(aboutSrc).toContain('data-testid="about-branch-selector"');
    expect(aboutSrc).toContain('data-testid="about-shop-name-input"');
    expect(aboutSrc).toContain('data-testid="about-shop-address-input"');
    expect(aboutSrc).toContain('data-testid="about-account-badge"');
    expect(aboutSrc).toContain('data-testid="about-multi-branch-summary"');
    expect(aboutSrc).toContain('resolveUserBranchScope(currentUser, activeBranches)');
    expect(aboutSrc).not.toContain('return activeBranches[0]?.id');

    const supSrc = fs.readFileSync(path.join(ROOT, 'src/components/SupervisorStorePortalView.tsx'), 'utf8');
    const drvSrc = fs.readFileSync(path.join(ROOT, 'src/components/DriverPortalView.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(supSrc).toContain('portalContext="supervisor"');
    expect(drvSrc).toContain('portalContext="driver"');
    expect(appSrc).toContain("portalContext={isAdmin ? 'admin' : 'branch'}");

    // Verify real updateBranch behavior isolates Branch A from Branch B
    const origBranches = [...erpStore.branches];
    try {
      const brA = {
        id: 'br-about-test-a',
        branchCode: 'AT-01',
        name: 'Alpha Branch',
        shopName: 'Alpha Mobile Hub',
        address: 'Main Market Road',
        phone: '+97455110011',
        email: 'alpha@example.com',
        managerName: '',
        username: 'alpha_about_test',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active' as const,
        createdAt: new Date().toISOString(),
      };
      const brB = {
        id: 'br-about-test-b',
        branchCode: 'BT-02',
        name: 'Beta Branch',
        shopName: 'Beta Watch Store',
        address: 'Corniche Plaza',
        phone: '+97455220022',
        email: 'beta@example.com',
        managerName: '',
        username: 'beta_about_test',
        passwordHash: 'hash',
        permissions: [],
        isActive: true,
        status: 'active' as const,
        createdAt: new Date().toISOString(),
      };
      erpStore.branches = [brA as any, brB as any];

      await erpStore.updateBranch(
        brA.id,
        {
          shopName: 'Alpha Smart Phones',
          address: 'Salwa Road 44',
          phone: '+97455119999',
          email: 'sales@alpha.example',
          logoUrl: 'https://example.com/alpha.png',
        },
        'Super Admin',
        'super_admin'
      );

      const updatedA = erpStore.branches.find((b) => b.id === brA.id)!;
      const untouchedB = erpStore.branches.find((b) => b.id === brB.id)!;

      expect(updatedA.shopName).toBe('Alpha Smart Phones');
      expect(updatedA.address).toBe('Salwa Road 44');
      expect(updatedA.phone).toBe('+97455119999');
      expect(updatedA.email).toBe('sales@alpha.example');
      expect(updatedA.logoUrl).toBe('https://example.com/alpha.png');

      // Branch B must remain strictly isolated and untouched
      expect(untouchedB.shopName).toBe('Beta Watch Store');
      expect(untouchedB.address).toBe('Corniche Plaza');
      expect(untouchedB.phone).toBe('+97455220022');
      expect(untouchedB.email).toBe('beta@example.com');
      expect(untouchedB.logoUrl || '').toBe('');
    } finally {
      erpStore.branches = origBranches;
    }
  });

  it('wires Super Admin automatic version change option across AboutMeView, server.ts, and GitHub release workflow without hardcoded version numbers', () => {
    const aboutSrc = fs.readFileSync(path.join(ROOT, 'src/components/AboutMeView.tsx'), 'utf8');
    const serverSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    const workflowSrc = fs.readFileSync(path.join(ROOT, '.github/workflows/publish-github-release.yml'), 'utf8');

    expect(aboutSrc).toContain('data-testid="toggle-auto-version-panel"');
    expect(aboutSrc).toContain('data-testid="auto-version-panel"');
    expect(aboutSrc).toContain('data-testid="auto-version-bump-btn"');
    expect(aboutSrc).toContain('/api/version/bump');
    expect(aboutSrc).not.toContain('1.0.23');

    expect(serverSrc).toContain("app.get('/api/version/state'");
    expect(serverSrc).toContain("app.post('/api/version/bump'");
    expect(serverSrc).toContain('ALLOWED_VERSION_BUMPS');
    expect(serverSrc).toContain('startsWith(__dirname + path.sep)');
    expect(serverSrc).toContain('restoreVersionFiles()');

    expect(workflowSrc).toContain('push:');
    expect(workflowSrc).toContain('- main');
    expect(workflowSrc).toContain('concurrency:');
    expect(workflowSrc).toContain('fetch-depth: 0');
    expect(workflowSrc).toContain('bump:');
    expect(workflowSrc).toContain('release_notes:');
    expect(workflowSrc).toContain('BUMP_TYPE: ${{ github.event.inputs.bump');
    expect(workflowSrc).toContain('EXISTING_GH_TAGS');
    expect(workflowSrc).toContain('while (existingSet.has(nextVersion))');
    expect(workflowSrc).toContain('[skip ci]');
  });

  it('auto-bumps 1.0.23 -> 1.0.24 (and minor/major) cleanly in an isolated temp workspace using version-manager.mjs', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-erp-autobump-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'src', 'config'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'electron'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'public'), { recursive: true });

    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'test-erp', version: '1.0.23' }, null, 2) + '\n');
    fs.writeFileSync(
      path.join(dir, 'package-lock.json'),
      JSON.stringify({ name: 'test-erp', version: '1.0.23', lockfileVersion: 3, packages: { '': { name: 'test-erp', version: '1.0.23' } } }, null, 2) + '\n'
    );
    fs.writeFileSync(
      path.join(dir, 'version-meta.json'),
      JSON.stringify({ buildNumber: '20261221.123', releaseDate: '2026-12-21', releaseNotes: 'Base', channel: 'stable', history: [] }, null, 2) + '\n'
    );
    fs.writeFileSync(path.join(dir, 'public', 'manifest.json'), JSON.stringify({ name: 'MY ERP SHOP', version: '1.0.23' }, null, 2) + '\n');

    fs.copyFileSync(path.join(ROOT, 'src/config/appVersion.ts'), path.join(dir, 'src/config/appVersion.ts'));
    fs.copyFileSync(path.join(ROOT, 'electron/main.cjs'), path.join(dir, 'electron/main.cjs'));
    fs.copyFileSync(path.join(ROOT, 'electron/offlineUpdater.cjs'), path.join(dir, 'electron/offlineUpdater.cjs'));
    fs.copyFileSync(path.join(ROOT, 'electron/updater.cjs'), path.join(dir, 'electron/updater.cjs'));
    fs.copyFileSync(path.join(ROOT, 'electron/electron-builder.yml'), path.join(dir, 'electron/electron-builder.yml'));

    const nextPatch = incrementSemver('1.0.23', 'patch');
    expect(nextPatch).toBe('1.0.24');
    expect(incrementSemver('1.0.23', 'minor')).toBe('1.1.0');
    expect(incrementSemver('1.0.23', 'major')).toBe('2.0.0');

    const buildNumber = computeBuildNumber(nextPatch, '2026-12-22');
    syncAllVersionFiles(dir, {
      version: nextPatch,
      buildNumber,
      releaseDate: '2026-12-22',
      releaseNotes: 'Auto bump test',
      channel: 'stable',
      appendHistory: true,
    });

    const audit = auditVersionSync(dir);
    expect(audit.ok).toBe(true);
    expect(audit.pkgVersion).toBe('1.0.24');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'public/manifest.json'), 'utf8')).version).toBe('1.0.24');
  });
});
