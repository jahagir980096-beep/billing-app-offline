import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import {
  OFFLINE_ONLY_MODE,
  SINGLE_BRANCH_MODE,
  MAX_ACTIVE_BRANCHES,
  APP_BRAND_NAME,
  DEFAULT_SINGLE_BRANCH_ID,
} from '../../config/offlineAppConfig';
import { DEFAULT_UPDATE_FEED_URL } from '../../config/appVersion';
import { erpStore } from '../erpStore';
import { OFFICIAL_SOFTWARE_NAME } from '../../components/SoftwareBrandLogo';

const require = createRequire(import.meta.url);
const electronUpdaterModule = require('../../../electron/updater.cjs');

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

  it('pins all desktop/web update feeds strictly to billing-app-offline and blocks MY-ERP packages', async () => {
    const expectedFeed = 'https://github.com/jahagir980096-beep/billing-app-offline/releases/latest/download';
    expect(DEFAULT_UPDATE_FEED_URL).toBe(expectedFeed);
    expect(electronUpdaterModule.DEFAULT_UPDATE_FEED_URL).toBe(expectedFeed);

    const builderYml = fs.readFileSync(
      path.resolve(process.cwd(), 'electron/electron-builder.yml'),
      'utf8'
    );
    expect(builderYml).toContain(expectedFeed);
    expect(builderYml).not.toContain('/jahagir980096-beep/MY-ERP/');

    // Verify Electron auto-updater redirects legacy MY-ERP feed URLs and rejects MY-ERP-SHOP installers
    class FakeAutoUpdater extends EventEmitter {
      lastFeedUrl = '';
      setFeedURL(cfg: { url: string }) {
        this.lastFeedUrl = cfg.url;
      }
      async checkForUpdates() {
        return {};
      }
    }

    const fakeAutoUpdater = new FakeAutoUpdater();
    const updater = electronUpdaterModule.createDesktopUpdater({
      app: {
        isPackaged: true,
        getVersion: () => '1.2.0',
        getPath: () => path.resolve(process.cwd(), '.tmp-updater-test'),
      },
      autoUpdaterOverride: fakeAutoUpdater,
      getMainWindow: () => null,
    });

    const checkRes = await updater.checkForUpdates({
      feedUrl: 'https://github.com/jahagir980096-beep/MY-ERP/releases/latest/download',
    });
    expect(checkRes.ok).toBe(true);
    expect(fakeAutoUpdater.lastFeedUrl).toBe(expectedFeed);

    // Simulate foreign MY-ERP installer manifest
    fakeAutoUpdater.emit('update-available', {
      version: '9.9.9',
      path: 'MY-ERP-SHOP-Setup-9.9.9-x64.exe',
      files: [{ url: 'MY-ERP-SHOP-Setup-9.9.9-x64.exe', sha512: 'A'.repeat(88) }],
    });
    const blockedStatus = updater.getStatus();
    expect(blockedStatus.state).toBe('error');
    expect(blockedStatus.lastDiagnosticCode).toBe('WRONG_APP_PACKAGE');
    expect(blockedStatus.availableVersion).toBe('');

    // Simulate valid Billing-App installer manifest
    fakeAutoUpdater.emit('update-available', {
      version: '1.3.0',
      path: 'Billing-App-Setup-1.3.0-x64.exe',
      files: [{ url: 'Billing-App-Setup-1.3.0-x64.exe', sha512: 'B'.repeat(88) }],
    });
    const allowedStatus = updater.getStatus();
    expect(allowedStatus.state).toBe('available');
    expect(allowedStatus.availableVersion).toBe('1.3.0');

    // Simulate foreign MY-ERP online ZIP URL
    const zipBlock = await updater.downloadAndInstallOnlineZip({
      zipUrl: 'https://github.com/jahagir980096-beep/MY-ERP/releases/latest/download/MY-ERP-SHOP-Update-v2.0.0.zip',
      expectedSha256: 'a'.repeat(64),
    });
    expect(zipBlock.ok).toBe(false);
    expect(zipBlock.status.lastDiagnosticCode).toBe('WRONG_APP_PACKAGE');

    fs.rmSync(path.resolve(process.cwd(), '.tmp-updater-test'), { recursive: true, force: true });
  });
});
