import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_BUILD_NUMBER,
  APP_ID,
  APP_VERSION,
  DEFAULT_UPDATE_FEED_URL,
} from '../../config/appVersion';
import {
  __resetAppUpdateServiceForTests,
  installOfflineExeUpdate,
  installOfflineZipUpdate,
  refreshOfflineUpdateState,
  rollbackLastOfflineUpdate,
  validateOfflineExeUpdate,
  validateOfflineZipUpdate,
} from '../appUpdateService';
import { erpStore } from '../erpStore';
import { isLegacyDummyBranch, isLegacyDummyEmployee } from '../../utils/dummySeedGuard';

const require = createRequire(import.meta.url);
const offlineUpdater = require('../../../electron/offlineUpdater.cjs');
const { createDesktopUpdater } = require('../../../electron/updater.cjs');

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeSampleDist(dir: string, versionLabel: string, extraPayload = ''): string {
  const distDir = path.join(dir, `dist-${versionLabel}`);
  fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(distDir, 'index.html'),
    `<!doctype html><html><head><title>MY ERP SHOP v${versionLabel}</title></head><body><div id="root">v${versionLabel}</div><script src="/assets/app.js"></script></body></html>`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(distDir, 'assets', 'app.js'),
    `console.log("MY ERP SHOP v${versionLabel}"); ${extraPayload}`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(distDir, 'assets', 'style.css'),
    `body { --erp-version: "${versionLabel}"; }`,
    'utf8'
  );
  return distDir;
}

function createFakeExe(dir: string, fileName: string, version: string, sizeBytes = 4096): {
  exePath: string;
  ymlPath: string;
  sha512: string;
  sha256: string;
} {
  const exePath = path.join(dir, fileName);
  const buf = Buffer.alloc(sizeBytes, 0x41);
  // Windows PE "MZ" magic header
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  Buffer.from(`MY-ERP-SHOP-INSTALLER-${version}`).copy(buf, 64);
  fs.writeFileSync(exePath, buf);

  const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const ymlPath = path.join(dir, 'latest.yml');
  fs.writeFileSync(
    ymlPath,
    [
      `version: ${version}`,
      'files:',
      `  - url: ${fileName}`,
      `    sha512: ${sha512}`,
      `    size: ${buf.length}`,
      `path: ${fileName}`,
      `sha512: ${sha512}`,
      `releaseDate: '2026-12-02T10:00:00.000Z'`,
      '',
    ].join('\n'),
    'utf8'
  );
  return { exePath, ymlPath, sha512, sha256 };
}

class MockAutoUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  fullChangelog = true;
  logger: unknown = null;
  checkImpl: () => Promise<void> = async () => {};
  downloadImpl: () => Promise<void> = async () => {};
  quitAndInstallSpy = vi.fn();

  setFeedURL() {}
  async checkForUpdates() {
    return this.checkImpl();
  }
  async downloadUpdate() {
    return this.downloadImpl();
  }
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean) {
    return this.quitAndInstallSpy(isSilent, isForceRunAfter);
  }
}

afterEach(() => {
  __resetAppUpdateServiceForTests();
  if (typeof globalThis.window !== 'undefined') {
    delete (globalThis.window as unknown as { myErpDesktop?: unknown }).myErpDesktop;
  }
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('MY ERP SHOP — Complete Online, Offline ZIP & Offline EXE Software Update System', () => {
  it('1. Online Update: verifies check -> download progress -> SHA-512 verify -> pre-update backup -> install & restart -> post-launch version confirmation', async () => {
    const appDataDir = makeTempDir('erp-online-appdata-');
    const mockAutoUpdater = new MockAutoUpdater();
    const beforeQuit = vi.fn(async () => {});

    const controller = createDesktopUpdater({
      app: {
        getVersion: () => '1.0.2',
        isPackaged: true,
        getPath: () => appDataDir,
      },
      getMainWindow: () => null,
      beforeQuitAndInstall: beforeQuit,
      autoUpdaterOverride: mockAutoUpdater,
      logDir: path.join(appDataDir, 'logs'),
    });

    const fakeInstallerPath = path.join(appDataDir, 'MY-ERP-SHOP-Setup-1.0.3-x64.exe');
    const fakeInstallerBytes = Buffer.from('MZ-MY-ERP-SHOP-Setup-1.0.3-x64-verified-payload');
    fs.writeFileSync(fakeInstallerPath, fakeInstallerBytes);
    const expectedSha512 = crypto.createHash('sha512').update(fakeInstallerBytes).digest('base64');

    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.3',
        releaseDate: '2026-12-02T09:00:00.000Z',
        releaseNotes: 'Online release v1.0.3 improvements',
        files: [{ sha512: expectedSha512, size: fakeInstallerBytes.length }],
      });
    };
    mockAutoUpdater.downloadImpl = async () => {
      mockAutoUpdater.emit('download-progress', {
        percent: 65,
        bytesPerSecond: 4_000_000,
        transferred: 50_700_000,
        total: 78_000_000,
      });
      mockAutoUpdater.emit('update-downloaded', {
        version: '1.0.3',
        sha512: expectedSha512,
        downloadedFile: fakeInstallerPath,
      });
    };

    const checkRes = await controller.checkForUpdates({
      feedUrl: DEFAULT_UPDATE_FEED_URL,
      expectedSha512,
    });
    expect(checkRes.ok).toBe(true);
    expect(controller.getStatus().availableVersion).toBe('1.0.3');

    const dlRes = await controller.downloadUpdate();
    expect(dlRes.ok).toBe(true);
    expect(controller.getStatus().state).toBe('downloaded');
    expect(controller.getStatus().progressPercent).toBe(100);

    // Record backup & pending history before quitAndInstall (as main.cjs does)
    offlineUpdater.recordOnlineInstallAttempt(appDataDir, {
      fromVersion: '1.0.2',
      fromBuildNumber: APP_BUILD_NUMBER,
      toVersion: '1.0.3',
      fileName: 'MY-ERP-SHOP-Setup-1.0.3-x64.exe',
    });

    const installRes = await controller.installAndRestart();
    expect(installRes.ok).toBe(true);
    expect(beforeQuit).toHaveBeenCalledTimes(1);
    await new Promise((r) => setImmediate(r));
    expect(mockAutoUpdater.quitAndInstallSpy).toHaveBeenCalledWith(false, true);

    // Simulate app relaunch on newly installed v1.0.3 binary -> pending history auto-promotes to installed!
    const afterBoot = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.3',
      buildNumber: '20261202.103',
      releaseDate: '2026-12-02',
      releaseNotes: 'Online release v1.0.3 improvements',
    });
    expect(afterBoot.installedVersion).toBe('1.0.3');
    expect(afterBoot.buildNumber).toBe('20261202.103');
    expect(afterBoot.backupStatus).toBe('ready');
    expect(afterBoot.history[0].method).toBe('online');
    expect(afterBoot.history[0].status).toBe('installed');
  });

  it('2. Offline ZIP Update with internet disconnected: packages, validates, blocks tampered/zip-slip archives, creates backup, installs atomically, and serves new bundle', () => {
    // Simulate completely offline computer (no internet, no fetch allowed)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Network call MUST NOT happen during Offline ZIP update!');
    });

    const workDir = makeTempDir('erp-offline-zip-');
    const appDataDir = path.join(workDir, 'userData');
    const packagedDist = writeSampleDist(workDir, '1.0.2');
    const v103Dist = writeSampleDist(workDir, '1.0.3', 'window.__ERP_NEW_FEATURE__ = true;');
    const usbDir = path.join(workDir, 'usb-drive');
    const zipPath = path.join(usbDir, 'MY-ERP-SHOP-Update-v1.0.3.zip');

    // Create distributable USB ZIP update package
    const created = offlineUpdater.createOfflineZipPackage({
      distDir: v103Dist,
      outputZipPath: zipPath,
      version: '1.0.3',
      buildNumber: '20261202.103',
      releaseDate: '2026-12-02',
      releaseNotes: 'Offline USB ZIP release 1.0.3',
    });
    expect(fs.existsSync(created.zipPath)).toBe(true);
    expect(fs.existsSync(created.sha256Path)).toBe(true);

    // Validate offline
    const valid = offlineUpdater.validateOfflineZipPackage(zipPath, {
      currentVersion: '1.0.2',
      currentBuildNumber: APP_BUILD_NUMBER,
    });
    expect(valid.ok).toBe(true);
    expect(valid.manifest?.appId).toBe(APP_ID);
    expect(valid.manifest?.version).toBe('1.0.3');
    expect(valid.manifest?.buildNumber).toBe('20261202.103');
    expect(valid.checks.every((c: { passed: boolean }) => c.passed)).toBe(true);

    // Security check 1: Reject zip-slip path traversal archive
    expect(() =>
      offlineUpdater.buildZipBuffer([
        { name: '../evil.txt', data: Buffer.from('pwn') },
      ])
    ).toThrow(/Path traversal/);

    // Security check 2: Reject tampered file inside ZIP (SHA-256 mismatch)
    const tamperedZipPath = path.join(usbDir, 'tampered.zip');
    const tamperedManifest = {
      ...created.manifest,
    };
    const tamperedZipBuf = offlineUpdater.buildZipBuffer([
      { name: 'update-manifest.json', data: Buffer.from(JSON.stringify(tamperedManifest)) },
      { name: 'dist/index.html', data: Buffer.from('<html>TAMPERED</html>') },
      { name: 'dist/assets/app.js', data: fs.readFileSync(path.join(v103Dist, 'assets', 'app.js')) },
      { name: 'dist/assets/style.css', data: fs.readFileSync(path.join(v103Dist, 'assets', 'style.css')) },
    ]);
    fs.writeFileSync(tamperedZipPath, tamperedZipBuf);
    const tamperedCheck = offlineUpdater.validateOfflineZipPackage(tamperedZipPath, {
      currentVersion: '1.0.2',
    });
    expect(tamperedCheck.ok).toBe(false);
    expect(tamperedCheck.error).toMatch(/SHA-256|Integrity/i);

    // Security check 3: Reject wrong appId package
    const wrongAppZip = path.join(usbDir, 'other-app.zip');
    const wrongManifest = { ...created.manifest, appId: 'com.other.software' };
    fs.writeFileSync(
      wrongAppZip,
      offlineUpdater.buildZipBuffer([
        { name: 'update-manifest.json', data: Buffer.from(JSON.stringify(wrongManifest)) },
        { name: 'dist/index.html', data: fs.readFileSync(path.join(v103Dist, 'index.html')) },
      ])
    );
    expect(offlineUpdater.validateOfflineZipPackage(wrongAppZip).ok).toBe(false);

    // Install verified ZIP completely offline with progress tracking
    const stages: string[] = [];
    const installRes = offlineUpdater.installOfflineZipPackage(zipPath, {
      appDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
      onProgress: (p: { stage: string }) => stages.push(p.stage),
    });

    expect(installRes.ok).toBe(true);
    expect(installRes.rolledBack).toBe(false);
    expect(installRes.version).toBe('1.0.3');
    expect(installRes.buildNumber).toBe('20261202.103');
    expect(installRes.restartRequired).toBe(true);
    expect(stages).toEqual(
      expect.arrayContaining(['validating', 'backing-up', 'extracting', 'verifying', 'installing', 'completed'])
    );

    // Verify Electron startup resolver now points to live-update bundle
    const activeDist = offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.2');
    expect(activeDist.mode).toBe('live-update');
    expect(fs.readFileSync(path.join(activeDist.distDir, 'index.html'), 'utf8')).toContain('v1.0.3');

    // Verify installed metadata, backup status, and history
    const state = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.2',
      buildNumber: APP_BUILD_NUMBER,
    });
    expect(state.installedVersion).toBe('1.0.3');
    expect(state.buildNumber).toBe('20261202.103');
    expect(state.backupStatus).toBe('ready');
    expect(state.backupCount).toBe(1);
    expect(state.lastUpdateMethod).toBe('offline-zip');
    expect(state.history[0].status).toBe('installed');

    // Zero network calls were made!
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('3. Offline EXE Update with internet disconnected: validates PE header & latest.yml SHA-512, rejects corrupt/non-EXE, backs up, launches with shell:false, and confirms version after relaunch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Network call MUST NOT happen during Offline EXE update!');
    });

    const workDir = makeTempDir('erp-offline-exe-');
    const appDataDir = path.join(workDir, 'userData');
    const usbDir = path.join(workDir, 'usb-installer');
    fs.mkdirSync(usbDir, { recursive: true });

    const { exePath } = createFakeExe(usbDir, 'MY-ERP-SHOP-Setup-1.0.4-x64.exe', '1.0.4', 8192);

    // Reject non-EXE and invalid-header files
    const txtFile = path.join(usbDir, 'readme.txt');
    fs.writeFileSync(txtFile, 'not an installer');
    expect(offlineUpdater.validateOfflineExePackage(txtFile, { minSizeBytes: 100 }).ok).toBe(false);

    const fakeHeaderExe = path.join(usbDir, 'broken.exe');
    fs.writeFileSync(fakeHeaderExe, Buffer.from('NO_PE_HEADER_BYTES_00000000000000000000'));
    expect(offlineUpdater.validateOfflineExePackage(fakeHeaderExe, { minSizeBytes: 10 }).ok).toBe(false);

    // Validate real PE EXE + companion latest.yml completely offline
    const valid = offlineUpdater.validateOfflineExePackage(exePath, {
      currentVersion: '1.0.2',
      existingInstallPath: 'C:\\Users\\POS\\AppData\\Local\\Programs\\MY ERP SHOP\\MY ERP SHOP.exe',
      userDataPath: appDataDir,
      minSizeBytes: 1024,
    });
    expect(valid.ok).toBe(true);
    expect(valid.detectedVersion).toBe('1.0.4');
    expect(valid.companionYmlFound).toBe(true);
    expect(valid.companionChecksumVerified).toBe(true);
    expect(valid.appDataPreserved).toBe(true);

    // Launch with injected spawn spy (verifying shell: false & detached: true!)
    const unrefSpy = vi.fn();
    const spawnSpy = vi.fn(() => ({ unref: unrefSpy }));
    const beforeLaunchSpy = vi.fn(async () => {});
    const onLaunchedSpy = vi.fn();

    const launchRes = await offlineUpdater.installOfflineExePackage(exePath, {
      appDataDir,
      fallbackInfo: {
        version: '1.0.2',
        buildNumber: APP_BUILD_NUMBER,
        existingInstallPath: 'C:\\Program Files\\MY ERP SHOP\\MY ERP SHOP.exe',
      },
      minSizeBytes: 1024,
      beforeLaunch: beforeLaunchSpy,
      onLaunched: onLaunchedSpy,
      spawnImpl: spawnSpy,
      platformOverride: 'win32',
    });

    expect(launchRes.ok).toBe(true);
    expect(launchRes.launched).toBe(true);
    expect(beforeLaunchSpy).toHaveBeenCalledTimes(1);
    expect(onLaunchedSpy).toHaveBeenCalledTimes(1);
    expect(spawnSpy).toHaveBeenCalledWith(
      exePath,
      [],
      expect.objectContaining({
        detached: true,
        stdio: 'ignore',
        shell: false,
      })
    );
    expect(unrefSpy).toHaveBeenCalledTimes(1);

    // Version MUST NOT bump prematurely before installer finishes & new EXE launches
    const pendingState = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.2',
      buildNumber: APP_BUILD_NUMBER,
    });
    expect(pendingState.installedVersion).toBe('1.0.2');
    expect(pendingState.backupStatus).toBe('ready');
    expect(pendingState.history[0].status).toBe('pending-installer');

    // Once the upgraded v1.0.4 EXE starts up, version & history reconcile automatically
    const afterUpgradeBoot = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.4',
      buildNumber: '20261203.104',
      releaseDate: '2026-12-03',
      releaseNotes: 'Offline EXE v1.0.4',
    });
    expect(afterUpgradeBoot.installedVersion).toBe('1.0.4');
    expect(afterUpgradeBoot.buildNumber).toBe('20261203.104');
    expect(afterUpgradeBoot.history[0].status).toBe('installed');

    // Reject tampered EXE when latest.yml SHA-512 no longer matches
    const tamperedBytes = fs.readFileSync(exePath);
    tamperedBytes[tamperedBytes.length - 1] ^= 0xff;
    fs.writeFileSync(exePath, tamperedBytes);
    const badCheck = offlineUpdater.validateOfflineExePackage(exePath, { minSizeBytes: 1024 });
    expect(badCheck.ok).toBe(false);
    expect(badCheck.error).toMatch(/SHA-512/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('4, 5 & 6. Preserves ERP database, business records, dummy-branch/worker blocklist, multi-branch isolation, and user login/role permissions across updates', () => {
    const workDir = makeTempDir('erp-data-preserve-');
    const appDataDir = path.join(workDir, 'userData');
    const erpDataDir = path.join(workDir, '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });

    // Seed real multi-branch business data + user roles in .erp-data/sync-state.json
    const originalSyncState = {
      updatedAt: '2026-12-01T10:00:00.000Z',
      collections: {
        branches: [
          { id: 'br-bluemax', code: '006', name: 'BLUE MAX', isActive: true },
          { id: 'br-plaza', code: '002', name: 'PLAZA MALL', isActive: true },
        ],
        users: [
          { id: 'emp-1', name: 'Jahagir', username: 'admin', role: 'super_admin', branchId: 'ALL', isActive: true },
          { id: 'emp-bm-1', name: 'BlueMax Cashier', username: 'bm_sales', role: 'salesman', branchId: 'br-bluemax', isActive: true, allowedModules: ['dashboard', 'sales_billing', 'daily_cash'] },
          { id: 'emp-pm-1', name: 'Plaza Supervisor', username: 'pm_sup', role: 'supervisor', branchId: 'br-plaza', isActive: true, allowedModules: ['dashboard', 'reports'] },
        ],
        sales: [
          { id: 'sale-bm-100', invoiceNo: 'BM-1001', branchId: 'br-bluemax', grandTotal: 1450, paymentMethod: 'Cash' },
          { id: 'sale-pm-200', invoiceNo: 'PM-2001', branchId: 'br-plaza', grandTotal: 890, paymentMethod: 'Card' },
        ],
        mobile_inventory: [
          { id: 'mob-1', branchId: 'br-bluemax', model: 'iPhone 16 Pro', imei1: '356789012345678', stockQty: 3 },
          { id: 'mob-2', branchId: 'br-plaza', model: 'Samsung S25', imei1: '359876543210987', stockQty: 2 },
        ],
        purchases: [{ id: 'pur-1', branchId: 'br-bluemax', grandTotal: 4200 }],
        cashbook: [{ id: 'cb-1', branchId: 'br-bluemax', type: 'Expense', amount: 120 }],
        settings: { shopNameEn: 'MY ERP SHOP', currency: 'QAR', invoicePrefix: 'INV' },
      },
    };
    const syncStatePath = path.join(erpDataDir, 'sync-state.json');
    fs.writeFileSync(syncStatePath, JSON.stringify(originalSyncState, null, 2), 'utf8');
    const originalSyncHash = crypto.createHash('sha256').update(fs.readFileSync(syncStatePath)).digest('hex');

    // Also create a simulated local SQLite / IndexedDB database file inside userData that MUST remain untouched
    const fakeIndexedDb = path.join(appDataDir, 'IndexedDB', 'erp_local.sqlite');
    fs.mkdirSync(path.dirname(fakeIndexedDb), { recursive: true });
    fs.writeFileSync(fakeIndexedDb, 'SQLITE-BUSINESS-LEDGER-DO-NOT-TOUCH-2026', 'utf8');

    // Run Offline ZIP update
    const v103Dist = writeSampleDist(workDir, '1.0.3');
    const zipPath = path.join(workDir, 'update-1.0.3.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: v103Dist,
      outputZipPath: zipPath,
      version: '1.0.3',
      buildNumber: '20261202.103',
    });

    const installRes = offlineUpdater.installOfflineZipPackage(zipPath, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
    });
    expect(installRes.ok).toBe(true);

    // 4. Verify database & business files are byte-for-byte identical after update
    const afterSyncHash = crypto.createHash('sha256').update(fs.readFileSync(syncStatePath)).digest('hex');
    expect(afterSyncHash).toBe(originalSyncHash);
    expect(fs.readFileSync(fakeIndexedDb, 'utf8')).toBe('SQLITE-BUSINESS-LEDGER-DO-NOT-TOUCH-2026');

    // Verify read-only safety snapshot was copied into backup folder without mutating live DB
    expect(fs.existsSync(path.join(installRes.backupPath, 'erp-data-snapshot', 'sync-state.json'))).toBe(true);

    // Verify zero dummy branches or dummy workers reappeared
    const persisted = JSON.parse(fs.readFileSync(syncStatePath, 'utf8'));
    expect(persisted.collections.branches.some((b: { id: string; name: string }) => isLegacyDummyBranch(b))).toBe(false);
    expect(persisted.collections.users.some((u: { id: string; name: string }) => isLegacyDummyEmployee(u))).toBe(false);
    expect(erpStore.branches.some((b) => isLegacyDummyBranch(b))).toBe(false);
    expect(erpStore.employees.some((u) => isLegacyDummyEmployee(u))).toBe(false);

    // 5. Verify strict multi-branch data isolation remains intact
    const blueMaxSales = persisted.collections.sales.filter((s: { branchId: string }) => s.branchId === 'br-bluemax');
    const plazaSales = persisted.collections.sales.filter((s: { branchId: string }) => s.branchId === 'br-plaza');
    expect(blueMaxSales).toHaveLength(1);
    expect(blueMaxSales[0].invoiceNo).toBe('BM-1001');
    expect(plazaSales).toHaveLength(1);
    expect(plazaSales[0].invoiceNo).toBe('PM-2001');

    // 6. Verify login accounts & role permissions remain intact
    const adminAcc = persisted.collections.users.find((u: { username: string }) => u.username === 'admin');
    const salesmanAcc = persisted.collections.users.find((u: { username: string }) => u.username === 'bm_sales');
    const supervisorAcc = persisted.collections.users.find((u: { username: string }) => u.username === 'pm_sup');
    expect(adminAcc.role).toBe('super_admin');
    expect(salesmanAcc.branchId).toBe('br-bluemax');
    expect(salesmanAcc.allowedModules).toEqual(['dashboard', 'sales_billing', 'daily_cash']);
    expect(supervisorAcc.role).toBe('supervisor');
    expect(supervisorAcc.branchId).toBe('br-plaza');
  });

  it('7. Automatic Rollback after simulated failed update + manual rollback restores previous working version and preserves version/build integrity', () => {
    const workDir = makeTempDir('erp-rollback-');
    const appDataDir = path.join(workDir, 'userData');
    const packagedDist = writeSampleDist(workDir, '1.0.2');

    // Step A: Successfully install v1.0.3 first
    const v103Dist = writeSampleDist(workDir, '1.0.3');
    const zip103 = path.join(workDir, 'update-1.0.3.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: v103Dist,
      outputZipPath: zip103,
      version: '1.0.3',
      buildNumber: '20261202.103',
    });
    const ok103 = offlineUpdater.installOfflineZipPackage(zip103, {
      appDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
    });
    expect(ok103.ok).toBe(true);
    expect(ok103.state.installedVersion).toBe('1.0.3');

    // Step B: Attempt v1.0.4 with simulated failure after extraction -> MUST automatically roll back to v1.0.3!
    const v104Dist = writeSampleDist(workDir, '1.0.4');
    const zip104 = path.join(workDir, 'update-1.0.4.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: v104Dist,
      outputZipPath: zip104,
      version: '1.0.4',
      buildNumber: '20261203.104',
    });

    const fail104 = offlineUpdater.installOfflineZipPackage(zip104, {
      appDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
      simulateFailureAfterExtract: true,
    });

    expect(fail104.ok).toBe(false);
    expect(fail104.rolledBack).toBe(true);
    expect(fail104.state.installedVersion).toBe('1.0.3');
    expect(fail104.state.buildNumber).toBe('20261202.103');
    expect(fail104.state.history[0].status).toBe('rolled-back');
    expect(fail104.state.history[0].rolledBack).toBe(true);

    // Active bundle on disk MUST still be working v1.0.3 (NOT broken v1.0.4)
    const activeAfterFail = offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.2');
    expect(activeAfterFail.mode).toBe('live-update');
    expect(fs.readFileSync(path.join(activeAfterFail.distDir, 'index.html'), 'utf8')).toContain('v1.0.3');

    // Step C: Manual rollback from backup restores previous version cleanly
    const manualRb = offlineUpdater.rollbackFromBackup(appDataDir, {
      backupPath: ok103.backupPath,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
    });
    expect(manualRb.ok).toBe(true);
    expect(manualRb.restoredVersion).toBe('1.0.2');
    expect(manualRb.state.installedVersion).toBe('1.0.2');
    expect(manualRb.state.buildNumber).toBe(APP_BUILD_NUMBER);
    expect(offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.2').mode).toBe('packaged');
  });

  it('8. Version & Build Number Management: appUpdateService syncs Update Center & About Software metadata strictly after verified install and never on failure', async () => {
    const workDir = makeTempDir('erp-version-sync-');
    const appDataDir = path.join(workDir, 'userData');
    const [maj, min, pat] = APP_VERSION.split('.').map((n) => Number.parseInt(n, 10) || 0);
    const nextZipVersion = `${maj}.${min}.${pat + 1}`;
    const nextZipBuild = `20261209.${maj}${min}${pat + 1}`;
    const nextExeVersion = `${maj}.${min}.${pat + 2}`;
    const nextDist = writeSampleDist(workDir, nextZipVersion);
    const nextZip = path.join(workDir, `MY-ERP-SHOP-Update-v${nextZipVersion}.zip`);
    offlineUpdater.createOfflineZipPackage({
      distDir: nextDist,
      outputZipPath: nextZip,
      version: nextZipVersion,
      buildNumber: nextZipBuild,
      releaseDate: '2026-12-09',
      releaseNotes: `Verified v${nextZipVersion} release notes for Update Center & About Software`,
    });

    const fallbackInfo = {
      version: APP_VERSION,
      buildNumber: APP_BUILD_NUMBER,
      releaseDate: '2026-12-01',
      releaseNotes: `Base v${APP_VERSION}`,
      existingInstallPath: 'C:\\Program Files\\MY ERP SHOP\\MY ERP SHOP.exe',
    };

    // Wire a real Electron preload bridge backed by offlineUpdater.cjs
    const progressListeners: Array<(p: unknown) => void> = [];
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      myErpDesktop: {
        isDesktop: true,
        phase: 'production-autoupdate',
        platform: 'win32',
        arch: 'x64',
        versions: { electron: '45.5.0', chrome: '134.0.0', node: '22.0.0' },
        ping: async () => ({ ok: true, timestamp: new Date().toISOString() }),
        getAppInfo: async () => {
          const st = offlineUpdater.getInstalledUpdateState(appDataDir, fallbackInfo);
          return {
            appName: 'MY ERP SHOP',
            appId: APP_ID,
            version: st.installedVersion,
            buildNumber: st.buildNumber,
            releaseDate: st.releaseDate,
            releaseNotes: st.releaseNotes,
            activeBundleMode: st.activeBundleMode,
            installPath: st.existingInstallPath,
            userDataPath: st.userDataPath,
            isPackaged: true,
            platform: 'win32',
            arch: 'x64',
          };
        },
        openExternalUrl: async () => ({ ok: true }),
        updater: {
          getStatus: async () => null,
          checkForUpdates: async () => ({ ok: true }),
          downloadUpdate: async () => ({ ok: true }),
          installAndRestart: async () => ({ ok: true }),
          onStatusChange: () => () => {},
          onOpenUpdatesPanel: () => () => {},
          onOfflineProgress: (cb: (p: unknown) => void) => {
            progressListeners.push(cb);
            return () => {};
          },
          getOfflineState: async () => offlineUpdater.getInstalledUpdateState(appDataDir, fallbackInfo),
          validateOfflineZip: async (p: string) =>
            offlineUpdater.validateOfflineZipPackage(p, {
              currentVersion: offlineUpdater.getInstalledUpdateState(appDataDir, fallbackInfo).installedVersion,
            }),
          installOfflineZip: async (p: string) =>
            offlineUpdater.installOfflineZipPackage(p, {
              appDataDir,
              fallbackInfo,
              onProgress: (prog: unknown) => progressListeners.forEach((fn) => fn(prog)),
            }),
          validateOfflineExe: async (p: string) =>
            offlineUpdater.validateOfflineExePackage(p, {
              currentVersion: offlineUpdater.getInstalledUpdateState(appDataDir, fallbackInfo).installedVersion,
              minSizeBytes: 100,
            }),
          installOfflineExe: async () => ({ ok: false, error: 'not invoked here' }),
          rollbackLastUpdate: async () =>
            offlineUpdater.rollbackFromBackup(appDataDir, { fallbackInfo }),
          restartApp: async () => ({ ok: true }),
        },
      },
    };

    // Initial state reflects current base APP_VERSION
    const initial = await refreshOfflineUpdateState();
    expect(initial?.installedVersion).toBe(APP_VERSION);
    expect(initial?.buildNumber).toBe(APP_BUILD_NUMBER);

    // Failed ZIP validation MUST NOT alter version/build
    const badVal = await validateOfflineZipUpdate(path.join(workDir, 'nonexistent.zip'));
    expect(badVal.ok).toBe(false);
    expect((await refreshOfflineUpdateState())?.installedVersion).toBe(APP_VERSION);

    // Valid ZIP validation + installation updates version & build across service (shared by Update Center & About Software)
    const okVal = await validateOfflineZipUpdate(nextZip);
    expect(okVal.ok).toBe(true);
    expect(okVal.manifest?.version).toBe(nextZipVersion);

    const inst = await installOfflineZipUpdate(nextZip);
    expect(inst.ok).toBe(true);
    expect(inst.version).toBe(nextZipVersion);
    expect(inst.buildNumber).toBe(nextZipBuild);

    const syncedAfter = await refreshOfflineUpdateState();
    expect(syncedAfter?.installedVersion).toBe(nextZipVersion);
    expect(syncedAfter?.buildNumber).toBe(nextZipBuild);
    expect(syncedAfter?.releaseNotes).toContain('Update Center & About Software');
    expect(syncedAfter?.backupStatus).toBe('ready');
    expect(syncedAfter?.history[0].status).toBe('installed');

    // Validate EXE path through service bridge too
    const { exePath } = createFakeExe(workDir, `MY-ERP-SHOP-Setup-${nextExeVersion}-x64.exe`, nextExeVersion, 2048);
    const exeVal = await validateOfflineExeUpdate(exePath);
    expect(exeVal.ok).toBe(true);
    expect(exeVal.detectedVersion).toBe(nextExeVersion);
    // Still nextZipVersion until EXE actually completes!
    expect((await refreshOfflineUpdateState())?.installedVersion).toBe(nextZipVersion);

    // Rollback through service bridge restores base APP_VERSION cleanly
    const rb = await rollbackLastOfflineUpdate();
    expect(rb.ok).toBe(true);
    expect(rb.restoredVersion).toBe(APP_VERSION);
    expect((await refreshOfflineUpdateState())?.installedVersion).toBe(APP_VERSION);
  });

  it('9. Phase 5 (All 14 ERP Entities) & Phase 6 (Magic Phone, Blue Max, Bloom New Magic, New Magic Point Trading + Dynamic Test Branch): preserves every record, setting, and strict branch isolation with zero dummy recreation', async () => {
    const { sanitizeBranchList, sanitizeEmployeeList } = await import('../../utils/dummySeedGuard');
    const workDir = makeTempDir('erp-phase5-phase6-');
    // Include spaces in directory names to verify Windows-style path-with-spaces safety
    const appDataDir = path.join(workDir, 'AppData', 'Roaming', 'MY ERP SHOP');
    const erpDataDir = path.join(workDir, 'Isolated Test Copy', '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });

    const preUpdateSnapshot = {
      updatedAt: '2026-12-01T18:00:00.000Z',
      collections: {
        // 1. Branches (4 named real branches + 1 dynamically created branch before update)
        branches: [
          {
            id: 'br-magic-phone',
            branchCode: '001',
            name: 'Magic Phone',
            isActive: true,
            settings: { invoicePrefix: 'MP', receiptPrinter: 'Epson TM-U220', barcodePrinter: 'Zebra GC420t 52x25mm' },
          },
          {
            id: 'br-blue-max',
            branchCode: '006',
            name: 'Blue Max',
            isActive: true,
            settings: { invoicePrefix: 'BM', receiptPrinter: 'Epson TM-U220', barcodePrinter: 'Zebra GC420t 52x25mm' },
          },
          {
            id: 'br-bloom-new-magic',
            branchCode: '007',
            name: 'Bloom New Magic',
            isActive: true,
            settings: { invoicePrefix: 'BNM', receiptPrinter: 'Epson TM-U220', barcodePrinter: 'Zebra GC420t 52x25mm' },
          },
          {
            id: 'br-new-magic-point',
            branchCode: '008',
            name: 'New Magic Point Trading',
            isActive: true,
            settings: { invoicePrefix: 'NMPT', receiptPrinter: 'Epson TM-U220', barcodePrinter: 'Zebra GC420t 52x25mm' },
          },
          {
            id: 'br-dynamic-test-branch',
            branchCode: '099',
            name: 'Dynamic QA Test Branch',
            isActive: true,
            createdDynamically: true,
            settings: { invoicePrefix: 'DYN', customTaxMode: 'EXEMPT', receiptPrinter: 'Epson TM-U220', barcodePrinter: 'Zebra GC420t 52x25mm' },
          },
        ],
        // 2. Sales
        sales: [
          { id: 'sal-mp-1', branchId: 'br-magic-phone', invoiceNo: 'MP-1001', grandTotal: 1250 },
          { id: 'sal-bm-1', branchId: 'br-blue-max', invoiceNo: 'BM-1001', grandTotal: 2100 },
          { id: 'sal-bnm-1', branchId: 'br-bloom-new-magic', invoiceNo: 'BNM-1001', grandTotal: 780 },
          { id: 'sal-nmpt-1', branchId: 'br-new-magic-point', invoiceNo: 'NMPT-1001', grandTotal: 3400 },
          { id: 'sal-dyn-1', branchId: 'br-dynamic-test-branch', invoiceNo: 'DYN-1001', grandTotal: 540 },
        ],
        // 3. Sales Returns
        sales_returns: [
          { id: 'sret-bm-1', branchId: 'br-blue-max', originalInvoiceNo: 'BM-1001', refundAmount: 150 },
          { id: 'sret-dyn-1', branchId: 'br-dynamic-test-branch', originalInvoiceNo: 'DYN-1001', refundAmount: 40 },
        ],
        // 4. Purchases
        purchases: [
          { id: 'pur-mp-1', branchId: 'br-magic-phone', supplierId: 'sup-mp-1', grandTotal: 8500 },
          { id: 'pur-nmpt-1', branchId: 'br-new-magic-point', supplierId: 'sup-nmpt-1', grandTotal: 11200 },
        ],
        // 5. Purchase Returns
        purchase_returns: [
          { id: 'pret-mp-1', branchId: 'br-magic-phone', originalPurchaseId: 'pur-mp-1', creditAmount: 650 },
        ],
        // 6. Stock
        products: [
          { id: 'prod-mp-1', branchId: 'br-magic-phone', barcode: '8801001', name: 'USB-C Fast Charger', stockQty: 42 },
          { id: 'prod-bm-1', branchId: 'br-blue-max', barcode: '8802001', name: 'Tempered Glass 16 Pro', stockQty: 95 },
          { id: 'prod-bnm-1', branchId: 'br-bloom-new-magic', barcode: '8803001', name: 'MagSafe Case', stockQty: 30 },
          { id: 'prod-nmpt-1', branchId: 'br-new-magic-point', barcode: '8804001', name: 'Power Bank 20000mAh', stockQty: 18 },
          { id: 'prod-dyn-1', branchId: 'br-dynamic-test-branch', barcode: '8809901', name: 'Dynamic Branch Headset', stockQty: 12 },
        ],
        // 7. IMEI
        mobile_inventory: [
          { id: 'imei-mp-1', branchId: 'br-magic-phone', model: 'iPhone 16 Pro Max', imei1: '351111111111111', status: 'in_stock' },
          { id: 'imei-bm-1', branchId: 'br-blue-max', model: 'Galaxy S25 Ultra', imei1: '352222222222222', status: 'in_stock' },
          { id: 'imei-bnm-1', branchId: 'br-bloom-new-magic', model: 'Pixel 9 Pro', imei1: '353333333333333', status: 'in_stock' },
          { id: 'imei-nmpt-1', branchId: 'br-new-magic-point', model: 'iPhone 16', imei1: '354444444444444', status: 'in_stock' },
          { id: 'imei-dyn-1', branchId: 'br-dynamic-test-branch', model: 'Redmi Note 14', imei1: '359999999999999', status: 'in_stock' },
        ],
        // 8. Cash Statements
        cash_statements: [
          { id: 'cs-mp-1', branchId: 'br-magic-phone', date: '2026-12-01', openingCash: 1000, closingCash: 2250 },
          { id: 'cs-bm-1', branchId: 'br-blue-max', date: '2026-12-01', openingCash: 1500, closingCash: 3450 },
          { id: 'cs-dyn-1', branchId: 'br-dynamic-test-branch', date: '2026-12-01', openingCash: 500, closingCash: 1000 },
        ],
        // 9. Customers
        customers: [
          { id: 'cust-mp-1', branchId: 'br-magic-phone', name: 'Khalid MP', phone: '+97455000001', balance: 0 },
          { id: 'cust-dyn-1', branchId: 'br-dynamic-test-branch', name: 'Dynamic Customer', phone: '+97455000099', balance: 120 },
        ],
        // 10. Suppliers
        suppliers: [
          { id: 'sup-mp-1', branchId: 'br-magic-phone', name: 'Doha Mobile Wholesale', balance: 4200 },
          { id: 'sup-nmpt-1', branchId: 'br-new-magic-point', name: 'Gulf Telecom Dist', balance: 7100 },
        ],
        // 11. Employees & 12. User Accounts
        employees: [
          { id: 'emp-1', name: 'Jahagir', username: 'admin', email: 'jahagir8525@gmail.com', role: 'super_admin', branchId: 'br-magic-phone', status: 'active' },
          { id: 'emp-mp-1', name: 'Magic Phone Cashier', username: 'mp_cashier', role: 'salesman', branchId: 'br-magic-phone', status: 'active' },
          { id: 'emp-bm-1', name: 'Blue Max Cashier', username: 'bm_cashier', role: 'salesman', branchId: 'br-blue-max', status: 'active' },
          { id: 'emp-bnm-1', name: 'Bloom Manager', username: 'bnm_mgr', role: 'branch_admin', branchId: 'br-bloom-new-magic', status: 'active' },
          { id: 'emp-nmpt-1', name: 'NMPT Supervisor', username: 'nmpt_sup', role: 'supervisor', branchId: 'br-new-magic-point', status: 'active' },
          { id: 'emp-dyn-1', name: 'Dynamic Branch Admin', username: 'dyn_admin', role: 'branch_admin', branchId: 'br-dynamic-test-branch', status: 'active' },
        ],
        // 13. Expenses
        expenses: [
          { id: 'exp-bnm-1', branchId: 'br-bloom-new-magic', category: 'Electricity', amount: 350 },
          { id: 'exp-dyn-1', branchId: 'br-dynamic-test-branch', category: 'Courier', amount: 85 },
        ],
        // 14. Application Settings (Printer, Barcode, Sync, Branch Settings)
        settings: {
          shopNameEn: 'MY ERP SHOP',
          currency: 'QAR',
          printerSettings: {
            receiptPrinter: 'Epson TM-U220',
            directTextReceipt: true,
            barcodePrinter: 'Zebra GC420t',
            barcodeLabelSizeMm: '52x25',
            a4CashClosingFormatLocked: true,
          },
          syncSettings: {
            offlineFirst: true,
            autoLocalBackup: true,
            firestoreDatabaseId: 'ai-studio-af66ee23-59cb-47b5-bf43-211575b07baa',
          },
          branchSettingsMap: {
            'br-magic-phone': { theme: 'compact', defaultTax: 0 },
            'br-blue-max': { theme: 'compact', defaultTax: 0 },
            'br-bloom-new-magic': { theme: 'compact', defaultTax: 0 },
            'br-new-magic-point': { theme: 'compact', defaultTax: 0 },
            'br-dynamic-test-branch': { theme: 'compact', defaultTax: 0, dynamicFlag: true },
          },
        },
      },
    };

    const syncStatePath = path.join(erpDataDir, 'sync-state.json');
    fs.writeFileSync(syncStatePath, JSON.stringify(preUpdateSnapshot, null, 2), 'utf8');
    const preHash = crypto.createHash('sha256').update(fs.readFileSync(syncStatePath)).digest('hex');

    // Protect IndexedDB, Local Storage, and .env files in userData
    const protectedFiles: Array<{ filePath: string; content: string }> = [
      { filePath: path.join(appDataDir, 'IndexedDB', 'https_127.0.0.1_32145.indexeddb.leveldb', '000003.log'), content: 'IDB-RECORDS-INTACT' },
      { filePath: path.join(appDataDir, 'Local Storage', 'leveldb', '000005.ldb'), content: 'LOCALSTORAGE-BRANCH-SETTINGS-INTACT' },
      { filePath: path.join(appDataDir, '.env'), content: 'MY_ERP_TEST_ENV=preserved\n' },
    ];
    for (const pf of protectedFiles) {
      fs.mkdirSync(path.dirname(pf.filePath), { recursive: true });
      fs.writeFileSync(pf.filePath, pf.content, 'utf8');
    }

    // 1. Run Offline ZIP Upgrade v1.0.2 -> v1.0.3
    const v103Dist = writeSampleDist(workDir, '1.0.3');
    const zip103 = path.join(workDir, 'USB Drive', 'MY-ERP-SHOP-Update-v1.0.3.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: v103Dist,
      outputZipPath: zip103,
      version: '1.0.3',
      buildNumber: '20261202.103',
    });
    const upRes = offlineUpdater.installOfflineZipPackage(zip103, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
    });
    expect(upRes.ok).toBe(true);

    // 2. Run Simulated Failed Upgrade v1.0.4 + Automatic Rollback
    const v104Dist = writeSampleDist(workDir, '1.0.4');
    const zip104 = path.join(workDir, 'USB Drive', 'MY-ERP-SHOP-Update-v1.0.4.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: v104Dist,
      outputZipPath: zip104,
      version: '1.0.4',
      buildNumber: '20261203.104',
    });
    const failRes = offlineUpdater.installOfflineZipPackage(zip104, {
      appDataDir,
      erpDataDir,
      fallbackInfo: { version: '1.0.2', buildNumber: APP_BUILD_NUMBER },
      simulateFailureAfterExtract: true,
    });
    expect(failRes.ok).toBe(false);
    expect(failRes.rolledBack).toBe(true);

    // Verify byte-for-byte SHA-256 identity of all 14 entities + all protected userData files!
    const postHash = crypto.createHash('sha256').update(fs.readFileSync(syncStatePath)).digest('hex');
    expect(postHash).toBe(preHash);
    for (const pf of protectedFiles) {
      expect(fs.readFileSync(pf.filePath, 'utf8')).toBe(pf.content);
    }

    const postSnapshot = JSON.parse(fs.readFileSync(syncStatePath, 'utf8'));
    expect(postSnapshot).toEqual(preUpdateSnapshot);

    // Verify all 5 branches (4 named + 1 dynamic) survive post-update startup sanitization intact & strictly isolated
    const { clean: cleanBranches, strippedDummyBranches } = sanitizeBranchList(postSnapshot.collections.branches);
    const { clean: cleanEmployees, strippedDummyEmployees } = sanitizeEmployeeList(
      postSnapshot.collections.employees,
      cleanBranches
    );
    expect(strippedDummyBranches).toHaveLength(0);
    expect(strippedDummyEmployees).toHaveLength(0);
    expect(cleanBranches.map((b) => b.name)).toEqual([
      'Magic Phone',
      'Blue Max',
      'Bloom New Magic',
      'New Magic Point Trading',
      'Dynamic QA Test Branch',
    ]);
    expect(cleanBranches.some((b) => isLegacyDummyBranch(b))).toBe(false);
    expect(cleanEmployees.some((e) => isLegacyDummyEmployee(e))).toBe(false);

    // Strict per-branch isolation audit across all 5 branches
    const requiredBranchIds = [
      'br-magic-phone',
      'br-blue-max',
      'br-bloom-new-magic',
      'br-new-magic-point',
      'br-dynamic-test-branch',
    ];
    for (const branchId of requiredBranchIds) {
      const branchSales = postSnapshot.collections.sales.filter((r: { branchId: string }) => r.branchId === branchId);
      const branchStock = postSnapshot.collections.products.filter((r: { branchId: string }) => r.branchId === branchId);
      const branchImei = postSnapshot.collections.mobile_inventory.filter((r: { branchId: string }) => r.branchId === branchId);
      expect(branchSales).toHaveLength(1);
      expect(branchStock).toHaveLength(1);
      expect(branchImei).toHaveLength(1);
      expect(postSnapshot.collections.settings.branchSettingsMap[branchId]).toBeDefined();
    }
    expect(postSnapshot.collections.settings.branchSettingsMap['br-dynamic-test-branch'].dynamicFlag).toBe(true);
    expect(postSnapshot.collections.settings.printerSettings.receiptPrinter).toBe('Epson TM-U220');
    expect(postSnapshot.collections.settings.printerSettings.barcodePrinter).toBe('Zebra GC420t');
  });

  it('10. Windows File-Lock Resilience (EPERM/EBUSY retry), 1 MB Chunked EXE Hashing, Release Version/Build Sync & Offline History Guard', async () => {
    const workDir = makeTempDir('erp-win-resilience-');

    // A. Verify renameWithRetrySync recovers after transient Windows Defender EPERM & EBUSY locks
    let renameCalls = 0;
    const srcFile = path.join(workDir, 'staging.tmp');
    const dstFile = path.join(workDir, 'live.json');
    fs.writeFileSync(srcFile, '{"ok":true}', 'utf8');
    offlineUpdater.renameWithRetrySync(srcFile, dstFile, {
      maxAttempts: 5,
      baseDelayMs: 1,
      renameImpl: (s: string, d: string) => {
        renameCalls += 1;
        if (renameCalls === 1) {
          const err = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
          throw err;
        }
        if (renameCalls === 2) {
          const err = Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
          throw err;
        }
        fs.renameSync(s, d);
      },
    });
    expect(renameCalls).toBe(3);
    expect(fs.readFileSync(dstFile, 'utf8')).toBe('{"ok":true}');

    // B. Verify rmWithRetrySync recovers after transient EBUSY lock
    const lockedDir = path.join(workDir, 'locked-dir');
    fs.mkdirSync(lockedDir, { recursive: true });
    let rmCalls = 0;
    offlineUpdater.rmWithRetrySync(lockedDir, {
      maxAttempts: 4,
      baseDelayMs: 1,
      rmImpl: (p: string, opts: fs.RmOptions) => {
        rmCalls += 1;
        if (rmCalls === 1) {
          throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
        }
        fs.rmSync(p, opts);
      },
    });
    expect(rmCalls).toBe(2);
    expect(fs.existsSync(lockedDir)).toBe(false);

    // C. Verify constant-memory chunked hashing matches full-buffer crypto across > 1 MB multi-chunk payload
    const largeExePath = path.join(workDir, 'Folder With Spaces', 'MY-ERP-SHOP-Setup-1.0.9-x64.exe');
    fs.mkdirSync(path.dirname(largeExePath), { recursive: true });
    const payload = Buffer.alloc(1_500_000, 0x5c); // ~1.5 MB (> 1 MB chunk boundary)
    payload[0] = 0x4d;
    payload[1] = 0x5a;
    fs.writeFileSync(largeExePath, payload);
    const chunked = offlineUpdater.hashFileChunkedSync(largeExePath);
    expect(chunked.sizeBytes).toBe(payload.length);
    expect(chunked.sha256).toBe(crypto.createHash('sha256').update(payload).digest('hex'));
    expect(chunked.sha512).toBe(crypto.createHash('sha512').update(payload).digest('base64'));
    expect(chunked.magicBytes[0]).toBe(0x4d);
    expect(chunked.magicBytes[1]).toBe(0x5a);

    // D. Verify release-desktop.mjs syncVersionMetadataFiles updates package.json, appVersion.ts & electron/main.cjs together
    const { syncVersionMetadataFiles } = await import('../../../scripts/release-desktop.mjs');
    const mockRepo = path.join(workDir, 'mock-repo');
    fs.mkdirSync(path.join(mockRepo, 'src', 'config'), { recursive: true });
    fs.mkdirSync(path.join(mockRepo, 'electron'), { recursive: true });
    fs.writeFileSync(path.join(mockRepo, 'package.json'), JSON.stringify({ name: 'erp', version: '1.0.2' }, null, 2));
    fs.writeFileSync(
      path.join(mockRepo, 'src', 'config', 'appVersion.ts'),
      "export const APP_VERSION = '1.0.2';\nexport const APP_BUILD_NUMBER = '20261201.102';\nexport const APP_RELEASE_DATE = '2026-12-01';\n"
    );
    fs.writeFileSync(
      path.join(mockRepo, 'electron', 'main.cjs'),
      "const FALLBACK_BUILD_NUMBER = '20261201.102';\nconst FALLBACK_RELEASE_DATE = '2026-12-01';\n"
    );

    const synced = syncVersionMetadataFiles(mockRepo, {
      version: '1.0.3',
      buildNumber: '20261202.103',
      releaseDate: '2026-12-02',
    });
    expect(synced).toEqual({ version: '1.0.3', buildNumber: '20261202.103', releaseDate: '2026-12-02' });
    expect(JSON.parse(fs.readFileSync(path.join(mockRepo, 'package.json'), 'utf8')).version).toBe('1.0.3');
    const updatedAppVer = fs.readFileSync(path.join(mockRepo, 'src', 'config', 'appVersion.ts'), 'utf8');
    expect(updatedAppVer).toContain("APP_VERSION = '1.0.3'");
    expect(updatedAppVer).toContain("APP_BUILD_NUMBER = '20261202.103'");
    expect(updatedAppVer).toContain("APP_RELEASE_DATE = '2026-12-02'");
    const updatedMainCjs = fs.readFileSync(path.join(mockRepo, 'electron', 'main.cjs'), 'utf8');
    expect(updatedMainCjs).toContain("FALLBACK_BUILD_NUMBER = '20261202.103'");
    expect(updatedMainCjs).toContain("FALLBACK_RELEASE_DATE = '2026-12-02'");

    // E. Verify fetchReleaseHistory skips Firestore cleanly when navigator.onLine === false
    const { fetchReleaseHistory } = await import('../appUpdateService');
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false },
    });
    try {
      const offlineHist = await fetchReleaseHistory();
      expect(offlineHist).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav,
      });
    }
  });

  it('11. Same-Semver Newer Packaged EXE Supersedes Stale Offline-ZIP & Removed transfer_service_charges Bundles Without Data Loss', () => {
    const workDir = makeTempDir('erp-stale-zip-supersede-');
    const appDataDir = path.join(workDir, 'userData');
    const packagedDist = writeSampleDist(workDir, '1.0.5');

    // A. Simulate user previously installing an older v1.0.5 Offline ZIP (build 20261203.105)
    const oldZipDist = writeSampleDist(workDir, '1.0.5-old');
    const oldZipPath = path.join(workDir, 'MY-ERP-SHOP-Update-v1.0.5-build-20261203.105.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: oldZipDist,
      outputZipPath: oldZipPath,
      version: '1.0.5',
      buildNumber: '20261203.105',
      releaseDate: '2026-12-03',
      releaseNotes: 'Old v1.0.5 ZIP prior to Branch Transfer removal',
    });

    const installOld = offlineUpdater.installOfflineZipPackage(oldZipPath, {
      appDataDir,
      fallbackInfo: {
        version: '1.0.4',
        buildNumber: '20261202.104',
        existingInstallPath: 'C:\\Users\\POS\\AppData\\Local\\Programs\\MY ERP SHOP\\MY ERP SHOP.exe',
      },
    });
    expect(installOld.ok).toBe(true);

    // Confirm old build initially resolves as live-update if packaged build is the same older build
    const sameOldBuild = offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.5', '20261203.105');
    expect(sameOldBuild.mode).toBe('live-update');

    // Now user installs the NEW v1.0.5 Windows EXE (build 20261205.105) -> MUST supersede stale offline-zip!
    const newerExeResolved = offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.5', '20261205.105');
    expect(newerExeResolved.mode).toBe('packaged');
    expect(newerExeResolved.distDir).toBe(path.resolve(packagedDist));

    const reconciledState = offlineUpdater.getInstalledUpdateState(appDataDir, {
      version: '1.0.5',
      buildNumber: '20261205.105',
      releaseDate: '2026-12-05',
      releaseNotes: 'Clean v1.0.5 EXE without Branch Stock Transfer',
    });
    expect(reconciledState.installedVersion).toBe('1.0.5');
    expect(reconciledState.buildNumber).toBe('20261205.105');
    expect(reconciledState.activeBundleMode).toBe('packaged');
    // Pre-update backup remains intact
    expect(reconciledState.backupCount).toBeGreaterThanOrEqual(1);

    // B. Defense-in-depth: even if buildNumber matches, a stale live-app/dist containing
    // removed `transfer_service_charges` MUST be superseded by clean packaged dist!
    const appDataDir2 = path.join(workDir, 'userData-legacy-marker');
    const legacyDist = writeSampleDist(workDir, '1.0.5-legacy');
    fs.writeFileSync(
      path.join(legacyDist, 'assets', 'app.js'),
      'console.log(collection(db, "transfer_service_charges"));',
      'utf8'
    );
    const legacyZipPath = path.join(workDir, 'MY-ERP-SHOP-Update-v1.0.5-legacy.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: legacyDist,
      outputZipPath: legacyZipPath,
      version: '1.0.5',
      buildNumber: '20261205.105',
      releaseDate: '2026-12-05',
    });
    const installLegacy = offlineUpdater.installOfflineZipPackage(legacyZipPath, {
      appDataDir: appDataDir2,
      fallbackInfo: {
        version: '1.0.4',
        buildNumber: '20261202.104',
        existingInstallPath: 'C:\\Users\\POS\\AppData\\Local\\Programs\\MY ERP SHOP\\MY ERP SHOP.exe',
      },
    });
    expect(installLegacy.ok).toBe(true);
    const supersededLegacy = offlineUpdater.resolveActiveDistDir(appDataDir2, packagedDist, '1.0.5', '20261205.105');
    expect(supersededLegacy.mode).toBe('packaged');

    // C. Genuine NEWER clean Offline ZIP (same semver 1.0.5, newer build 20261206.105) still loads as live-update!
    const appDataDir3 = path.join(workDir, 'userData-newer-clean-zip');
    const newerCleanDist = writeSampleDist(workDir, '1.0.5-clean-next');
    const newerCleanZip = path.join(workDir, 'MY-ERP-SHOP-Update-v1.0.5-build-20261206.105.zip');
    offlineUpdater.createOfflineZipPackage({
      distDir: newerCleanDist,
      outputZipPath: newerCleanZip,
      version: '1.0.5',
      buildNumber: '20261206.105',
      releaseDate: '2026-12-06',
    });
    const installNewer = offlineUpdater.installOfflineZipPackage(newerCleanZip, {
      appDataDir: appDataDir3,
      fallbackInfo: {
        version: '1.0.5',
        buildNumber: '20261205.105',
        existingInstallPath: 'C:\\Users\\POS\\AppData\\Local\\Programs\\MY ERP SHOP\\MY ERP SHOP.exe',
      },
    });
    expect(installNewer.ok).toBe(true);
    const activeCleanNewer = offlineUpdater.resolveActiveDistDir(appDataDir3, packagedDist, '1.0.5', '20261205.105');
    expect(activeCleanNewer.mode).toBe('live-update');

    // D. Verify current source code & Firestore rules have zero transfer_service_charges or BranchTransferView references
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const erpStoreSrc = fs.readFileSync(path.join(repoRoot, 'src', 'services', 'erpStore.ts'), 'utf8');
    const appSrc = fs.readFileSync(path.join(repoRoot, 'src', 'App.tsx'), 'utf8');
    const rulesSrc = fs.readFileSync(path.join(repoRoot, 'firestore.rules'), 'utf8');
    expect(erpStoreSrc).not.toContain('transfer_service_charges');
    expect(erpStoreSrc).not.toContain('BranchTransferView');
    expect(appSrc).not.toContain('Branch Stock Transfer');
    expect(appSrc).not.toContain('branch_transfer');
    expect(rulesSrc).not.toContain('transfer_service_charges');
  });

  it('12. Online ZIP Update -> installAndRestart() relaunches cleanly AND loopback server immediately serves the NEW build with no-store headers (never stale old packaged build)', async () => {
    const { createDesktopUpdater } = await import('../../../electron/updater.cjs');
    const { startDesktopLocalServer } = await import('../../../electron/localServer.cjs');

    const workDir = makeTempDir('erp-online-zip-e2e-');
    const appDataDir = path.join(workDir, 'userData');
    const packagedDist = writeSampleDist(workDir, '1.0.6-OLD-PACKAGED');
    const newDist = writeSampleDist(workDir, '1.0.8-NEW-FEATURES-LIVE');
    fs.writeFileSync(path.join(newDist, 'manifest.json'), JSON.stringify({ name: 'MY ERP SHOP', version: '1.0.8' }));

    const zipPath = path.join(workDir, 'MY-ERP-SHOP-Update-v1.0.8-build-20261207.108.zip');
    const pkgInfo = offlineUpdater.createOfflineZipPackage({
      distDir: newDist,
      outputZipPath: zipPath,
      version: '1.0.8',
      buildNumber: '20261207.108',
      releaseDate: '2026-12-07',
      releaseNotes: 'Verified live update build 1.0.8',
    });
    const zipBytes = fs.readFileSync(zipPath);

    // Start local loopback server with dynamic getDistDir / getRuntimeMeta (just like electron/main.cjs)
    const srv = await startDesktopLocalServer({
      distDir: packagedDist,
      appVersion: '1.0.6',
      buildNumber: '20261206.106',
      activeBundleMode: 'packaged',
      getDistDir: () =>
        offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.6', '20261206.106').distDir,
      getRuntimeMeta: () => {
        const rb = offlineUpdater.resolveActiveDistDir(appDataDir, packagedDist, '1.0.6', '20261206.106');
        const st = offlineUpdater.getInstalledUpdateState(appDataDir, {
          version: '1.0.6',
          buildNumber: '20261206.106',
        });
        return {
          appVersion: st.installedVersion,
          buildNumber: st.buildNumber,
          activeBundleMode: rb.mode,
        };
      },
    } as any);

    try {
      // Before update: loopback serves OLD packaged build v1.0.6
      const beforeHtml = await (await fetch(`${srv.url}/`)).text();
      expect(beforeHtml).toContain('1.0.6-OLD-PACKAGED');

      const relaunchSpy = vi.fn();
      const exitSpy = vi.fn();
      const beforeQuitSpy = vi.fn(async () => {});

      const updater = createDesktopUpdater({
        app: {
          isPackaged: true,
          getVersion: () => '1.0.6',
          getPath: () => appDataDir,
          relaunch: relaunchSpy,
          exit: exitSpy,
        } as any,
        autoUpdaterOverride: { on: () => {}, setFeedURL: () => {} },
        getMainWindow: () => null,
        beforeQuitAndInstall: beforeQuitSpy,
        installOnlineZipFile: (downloadedZip: string) =>
          offlineUpdater.installOfflineZipPackage(downloadedZip, {
            appDataDir,
            fallbackInfo: { version: '1.0.6', buildNumber: '20261206.106' },
          }),
        getEffectiveVersion: () =>
          offlineUpdater.getInstalledUpdateState(appDataDir, {
            version: '1.0.6',
            buildNumber: '20261206.106',
          }).installedVersion,
        fetchImpl: async () =>
          ({
            ok: true,
            status: 200,
            headers: { get: (k: string) => (k.toLowerCase() === 'content-length' ? String(zipBytes.length) : null) },
            arrayBuffer: async () => zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength),
          }) as any,
      } as any);

      // Download & install verified Online ZIP v1.0.8
      const dlRes = await updater.downloadAndInstallOnlineZip({
        zipUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Update-v1.0.8-build-20261207.108.zip`,
        expectedSha256: pkgInfo.sha256,
        version: '1.0.8',
        buildNumber: '20261207.108',
      });
      expect(dlRes.ok).toBe(true);
      expect(dlRes.version).toBe('1.0.8');

      // Clicking "Install & Restart" MUST succeed for SHA-256 verified Online ZIP (no SHA-512 block!)
      const restartRes = await updater.installAndRestart();
      expect(restartRes.ok).toBe(true);
      expect(beforeQuitSpy).toHaveBeenCalledTimes(1);
      await new Promise((r) => setImmediate(r));
      expect(relaunchSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(0);

      // Verify loopback HTTP server now serves the NEW v1.0.8 build with strict no-store cache headers!
      const afterResp = await fetch(`${srv.url}/`);
      const afterHtml = await afterResp.text();
      expect(afterHtml).toContain('1.0.8-NEW-FEATURES-LIVE');
      expect(afterHtml).not.toContain('1.0.6-OLD-PACKAGED');
      expect(afterResp.headers.get('cache-control')).toContain('no-store');

      const manifestResp = await fetch(`${srv.url}/manifest.json`);
      expect(manifestResp.headers.get('cache-control')).toContain('no-store');

      const health = await (await fetch(`${srv.url}/api/health`)).json();
      expect(health.version).toBe('1.0.8');
      expect(health.activeBundleMode).toBe('live-update');
    } finally {
      await srv.close();
    }
  });
});

