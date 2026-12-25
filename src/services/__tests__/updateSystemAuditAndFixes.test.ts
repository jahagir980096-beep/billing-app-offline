import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_BUILD_NUMBER,
  APP_VERSION,
  DEFAULT_UPDATE_FEED_URL,
} from '../../config/appVersion';
import {
  ROLLBACK_CONFIRMATION_PROMPT,
  __resetAppUpdateServiceForTests,
  checkForAppUpdates,
  downloadAppUpdate,
  executeSecureRollbackFlow,
  fetchHostedUpdateManifest,
  installAppUpdateAndRestart,
  registerActiveBillingGuard,
  restartApplication,
} from '../appUpdateService';
import {
  stageReleaseArtifacts,
  verifyReleaseArtifacts,
} from '../../../scripts/release-desktop.mjs';

const require = createRequire(import.meta.url);
const offlineUpdater = require('../../../electron/offlineUpdater.cjs');
const {
  createDesktopUpdater,
  computeFileSha512Base64,
  computeFileSha256Hex,
  fetchHostedFeedManifest,
  classifyUpdaterErrorCode,
} = require('../../../electron/updater.cjs');

const ROOT = process.cwd();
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
    path.join(distDir, 'assets', 'main.js'),
    `console.log("MY ERP SHOP v${versionLabel}");`,
    'utf8'
  );
  return distDir;
}

class MockAutoUpdater extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  allowPrerelease = false;
  allowDowngrade = false;
  fullChangelog = false;
  verifyUpdateCodeSignature = false;
  logger: unknown = null;
  checkImpl: () => Promise<void> = async () => {};
  downloadImpl: () => Promise<void> = async () => {};
  quitImpl: () => void = () => {};
  setFeedURL() {}
  async checkForUpdates() {
    return this.checkImpl();
  }
  async downloadUpdate() {
    return this.downloadImpl();
  }
  quitAndInstall() {
    return this.quitImpl();
  }
}

afterEach(() => {
  __resetAppUpdateServiceForTests();
  vi.restoreAllMocks();
  if (typeof globalThis.window !== 'undefined') {
    delete (globalThis.window as unknown as { myErpDesktop?: unknown }).myErpDesktop;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('MY ERP SHOP — Complete Online & Offline Update System Audit & All 12 Scenarios', () => {
  it('SCENARIO 1 & 12: detects online updates directly from Firebase Hosting manifest/latest.yml (Spark free-plan, zero Firestore dependency) and verifies CORS headers in firebase.json', async () => {
    const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
    const headerSources = (firebaseJson.hosting?.headers || []).map((h: { source: string }) => h.source);
    expect(headerSources).toContain('**/latest*.yml');
    expect(headerSources).toContain('**/release-manifest.json');
    expect(headerSources).toContain('**/*.zip');
    expect(headerSources).toContain('**/*.@(sha256|sha512)');

    const manifestBlock = firebaseJson.hosting.headers.find(
      (h: { source: string }) => h.source === '**/release-manifest.json'
    );
    const corsHeader = manifestBlock.headers.find(
      (h: { key: string }) => h.key === 'Access-Control-Allow-Origin'
    );
    expect(corsHeader?.value).toBe('*');

    const fakeZipSha = 'a'.repeat(64);
    const fakeExeSha = Buffer.from('sha512-valid-digest').toString('base64');
    const mockFetch = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith('/release-manifest.json')) {
        return new Response(
          JSON.stringify({
            version: '1.0.9',
            buildNumber: '20261210.109',
            releaseNotes: 'Spark-friendly online ZIP + EXE release',
            fileName: 'MY-ERP-SHOP-Setup-1.0.9-x64.exe',
            sha512: fakeExeSha,
            sizeBytes: 138_000_000,
            downloadUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Setup-1.0.9-x64.exe`,
            zipFileName: 'MY-ERP-SHOP-Update-v1.0.9-build-20261210.109.zip',
            zipSha256: fakeZipSha,
            zipSizeBytes: 1_550_000,
            zipDownloadUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Update-v1.0.9-build-20261210.109.zip`,
            signingMode: 'unsigned-sha512',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (target.endsWith('/latest.yml')) {
        return new Response(
          [
            'version: 1.0.9',
            'files:',
            '  - url: MY-ERP-SHOP-Setup-1.0.9-x64.exe',
            `    sha512: ${fakeExeSha}`,
            '    size: 138000000',
            'path: MY-ERP-SHOP-Setup-1.0.9-x64.exe',
            `sha512: ${fakeExeSha}`,
            "releaseDate: '2026-12-10T00:00:00.000Z'",
          ].join('\n'),
          { status: 200, headers: { 'content-type': 'text/yaml' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const hosted = await fetchHostedUpdateManifest(DEFAULT_UPDATE_FEED_URL, mockFetch as unknown as typeof fetch);
    expect(hosted.ok).toBe(true);
    expect(hosted.diagnosticCode).toBe('OK');
    expect(hosted.release?.version).toBe('1.0.9');
    expect(hosted.release?.sha512).toBe(fakeExeSha);
    expect(hosted.onlineZip?.sha256).toBe(fakeZipSha);
    expect(hosted.onlineZip?.fileName).toBe('MY-ERP-SHOP-Update-v1.0.9-build-20261210.109.zip');
  });

  it('SCENARIO 2, 6 & 8: downloads Online ZIP over HTTPS, verifies SHA-256, rejects tampered ZIP, cleans up partial download on interruption, retries cleanly, and creates pre-update backup', async () => {
    const tmp = makeTempDir('erp-online-zip-');
    const userDataDir = path.join(tmp, 'userData');
    const erpDataDir = path.join(tmp, '.erp-data');
    fs.mkdirSync(erpDataDir, { recursive: true });
    // Plant branch business data that MUST NEVER be touched by any update
    fs.writeFileSync(path.join(erpDataDir, 'sync-state.json'), JSON.stringify({ branch: 'Al-Khor', salesCount: 42 }), 'utf8');

    const dist107 = writeSampleDist(tmp, '1.0.7');
    const zipPath = path.join(tmp, 'MY-ERP-SHOP-Update-v1.0.7-build-20261207.107.zip');
    const created = offlineUpdater.createOfflineZipPackage({
      distDir: dist107,
      outputZipPath: zipPath,
      version: '1.0.7',
      buildNumber: '20261207.107',
      releaseDate: '2026-12-07',
      releaseNotes: 'Verified Online ZIP v1.0.7',
    });
    const zipBytes = fs.readFileSync(zipPath);
    const validSha256 = computeFileSha256Hex(zipPath);
    expect(validSha256).toBe(created.sha256);

    const mockAuto = new MockAutoUpdater();
    let fetchMode: 'interrupted' | 'tampered' | 'valid' = 'interrupted';

    const updater = createDesktopUpdater({
      app: {
        getVersion: () => '1.0.6',
        isPackaged: true,
        getPath: () => userDataDir,
      },
      getMainWindow: () => null,
      beforeQuitAndInstall: async () => {},
      autoUpdaterOverride: mockAuto,
      logDir: path.join(userDataDir, 'logs'),
      installOnlineZipFile: (downloadedPath: string) =>
        offlineUpdater.installOfflineZipPackage(downloadedPath, {
          appDataDir: userDataDir,
          erpDataDir,
          fallbackInfo: { version: '1.0.6', buildNumber: APP_BUILD_NUMBER },
        }),
      fetchImpl: async () => {
        if (fetchMode === 'interrupted') {
          // Simulate truncated stream (content-length > received bytes)
          const half = zipBytes.subarray(0, Math.floor(zipBytes.length / 2));
          return new Response(half, {
            status: 200,
            headers: { 'content-length': String(zipBytes.length) },
          });
        }
        if (fetchMode === 'tampered') {
          const tampered = Buffer.from(zipBytes);
          tampered[tampered.length - 1] ^= 0xff;
          return new Response(tampered, {
            status: 200,
            headers: { 'content-length': String(tampered.length) },
          });
        }
        return new Response(zipBytes, {
          status: 200,
          headers: { 'content-length': String(zipBytes.length) },
        });
      },
    });

    // A) Interrupted download: fails cleanly, resets progress, cleans up temp files
    const interruptedRes = await updater.downloadAndInstallOnlineZip({
      zipUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Update-v1.0.7.zip`,
      expectedSha256: validSha256,
      version: '1.0.7',
    });
    expect(interruptedRes.ok).toBe(false);
    expect(interruptedRes.diagnosticCode).toBe('DOWNLOAD_INTERRUPTED');
    expect(updater.getStatus().progressPercent).toBe(0);
    expect(updater.getStatus().transferredBytes).toBe(0);
    const downloadsDir = path.join(userDataDir, 'updates', 'online-downloads');
    expect(fs.readdirSync(downloadsDir)).toEqual([]); // zero leftover .part files

    // B) Tampered ZIP: blocked by SHA-256 mismatch
    fetchMode = 'tampered';
    const tamperedRes = await updater.downloadAndInstallOnlineZip({
      zipUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Update-v1.0.7.zip`,
      expectedSha256: validSha256,
      version: '1.0.7',
    });
    expect(tamperedRes.ok).toBe(false);
    expect(tamperedRes.diagnosticCode).toBe('SHA256_MISMATCH');
    expect(updater.getStatus().sha256Verified).toBe(false);

    // C) Retry with valid ZIP: succeeds with SHA-256 verified, pre-update backup created, business data intact!
    fetchMode = 'valid';
    const validRes = await updater.downloadAndInstallOnlineZip({
      zipUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Update-v1.0.7.zip`,
      expectedSha256: validSha256,
      version: '1.0.7',
    });
    expect(validRes.ok).toBe(true);
    expect(validRes.version).toBe('1.0.7');
    expect(validRes.backupPath).toBeTruthy();
    expect(updater.getStatus().sha256Verified).toBe(true);

    // Business data untouched
    const savedBiz = JSON.parse(fs.readFileSync(path.join(erpDataDir, 'sync-state.json'), 'utf8'));
    expect(savedBiz).toEqual({ branch: 'Al-Khor', salesCount: 42 });
  });

  it('SCENARIO 3 & 9: enforces Windows EXE SHA-512 on-disk verification (unsigned in-house mode) and triggers automatic rollback if quitAndInstall fails', async () => {
    const tmp = makeTempDir('erp-exe-sha512-');
    const logDir = path.join(tmp, 'logs');
    const fakeExePath = path.join(tmp, 'MY-ERP-SHOP-Setup-1.0.8-x64.exe');
    fs.writeFileSync(fakeExePath, Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(4096)]));
    const validSha512 = computeFileSha512Base64(fakeExePath);

    const mockAuto = new MockAutoUpdater();
    let backupCalled = false;
    let rollbackCalledWith: string | null = null;

    const controller = createDesktopUpdater({
      app: { getVersion: () => '1.0.6', isPackaged: true, getPath: () => tmp },
      getMainWindow: () => null,
      beforeQuitAndInstall: async () => {},
      createPreUpdateBackup: async () => {
        backupCalled = true;
        return { ok: true, backupPath: path.join(tmp, 'backup-106') };
      },
      onInstallFailureRollback: async ({ reason }: { reason: string }) => {
        rollbackCalledWith = reason;
      },
      autoUpdaterOverride: mockAuto,
      logDir,
    });

    // Wrong SHA-512 on disk -> blocked!
    mockAuto.emit('update-available', {
      version: '1.0.8',
      files: [{ sha512: 'WRONG_HASH_VALUE', size: 4098 }],
    });
    mockAuto.emit('update-downloaded', {
      version: '1.0.8',
      sha512: 'WRONG_HASH_VALUE',
      downloadedFile: fakeExePath,
    });
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().sha512Verified).toBe(false);
    expect(controller.getStatus().lastDiagnosticCode).toBe('SHA512_MISMATCH');

    // Valid SHA-512 on disk -> verified in unsigned in-house mode
    mockAuto.emit('update-available', {
      version: '1.0.8',
      files: [{ sha512: validSha512, size: 4098 }],
    });
    mockAuto.emit('update-downloaded', {
      version: '1.0.8',
      sha512: validSha512,
      downloadedFile: fakeExePath,
    });
    expect(controller.getStatus().state).toBe('downloaded');
    expect(controller.getStatus().sha512Verified).toBe(true);
    expect(controller.getStatus().integrityMode).toBe('sha512-unsigned');

    // Simulate quitAndInstall failure -> pre-update backup runs AND automatic rollback fires!
    mockAuto.quitImpl = () => {
      throw new Error('NSIS elevation cancelled by user');
    };
    const installRes = await controller.installAndRestart();
    expect(installRes.ok).toBe(true); // scheduled via setImmediate
    expect(backupCalled).toBe(true);
    await new Promise((r) => setTimeout(r, 25));
    expect(rollbackCalledWith).toContain('NSIS elevation cancelled');
    expect(controller.getStatus().state).toBe('error');
  });

  it('SCENARIO 4 & 5: accurately handles missing latest.yml and HTTP 404 without interrupting silent POS checks', async () => {
    // Direct fetchHostedFeedManifest on HTTP 404
    const res404 = await fetchHostedFeedManifest(DEFAULT_UPDATE_FEED_URL, {
      fetchImpl: async () => new Response('Site Not Found', { status: 404 }),
    });
    expect(res404.ok).toBe(false);
    expect(res404.httpStatus).toBe(404);
    expect(res404.diagnosticCode).toBe('HTTP_404_MISSING_MANIFEST');

    // release-manifest.json exists, but latest.yml is missing (404)
    const resMissingYml = await fetchHostedFeedManifest(DEFAULT_UPDATE_FEED_URL, {
      fetchImpl: async (url: string | URL) => {
        if (String(url).endsWith('/release-manifest.json')) {
          return new Response(JSON.stringify({ version: '1.0.8', zipFileName: 'u.zip', zipSha256: 'b'.repeat(64) }), {
            status: 200,
          });
        }
        return new Response('Not Found', { status: 404 });
      },
    });
    expect(resMissingYml.ok).toBe(true);
    expect(resMissingYml.diagnosticCode).toBe('MISSING_LATEST_YML');
    expect(resMissingYml.manifest?.latestYmlPresent).toBe(false);

    // Silent background check hitting HTTP 404 must NOT pop red error banner over POS,
    // while recording diagnosticCode for Admin Update Center!
    const tmp = makeTempDir('erp-404-silent-');
    const mockAuto = new MockAutoUpdater();
    mockAuto.checkImpl = async () => {
      throw new Error('HttpError: 404 Not Found latest.yml');
    };
    const ctrl = createDesktopUpdater({
      app: { getVersion: () => '1.0.6', isPackaged: true, getPath: () => tmp },
      getMainWindow: () => null,
      beforeQuitAndInstall: async () => {},
      autoUpdaterOverride: mockAuto,
      logDir: tmp,
    });
    const silentRes = await ctrl.checkForUpdates({ silent: true });
    expect(silentRes.ok).toBe(true);
    expect(silentRes.diagnosticCode).toBe('HTTP_404_MISSING_MANIFEST');
    expect(ctrl.getStatus().state).toBe('idle');
    expect(ctrl.getStatus().errorMessage).toBe('');
    expect(ctrl.getStatus().lastDiagnosticCode).toBe('HTTP_404_MISSING_MANIFEST');

    // Manual check hitting HTTP 404 surfaces clear actionable error
    const manualRes = await ctrl.checkForUpdates({ silent: false });
    expect(manualRes.ok).toBe(false);
    expect(ctrl.getStatus().state).toBe('error');
    expect(ctrl.getStatus().errorMessage).toMatch(/latest\.yml/i);
    expect(classifyUpdaterErrorCode('HttpError: 404 Not Found')).toBe('HTTP_404_MISSING_MANIFEST');
  });

  it('SCENARIO 7, 10 & 11: detects pending updates upon offline branch reconnection, blocks active POS billing interruption, prevents duplicate downloads, and enforces password-protected manual rollback', async () => {
    // 1. Active billing guard prevents interrupting active POS transaction
    let billingActive = true;
    const unregister = registerActiveBillingGuard(() => billingActive);

    const blockedInstall = await installAppUpdateAndRestart();
    expect(blockedInstall.ok).toBe(false);
    expect(blockedInstall.blockedByActiveBilling).toBe(true);
    expect(blockedInstall.error).toMatch(/Active POS billing/i);

    const blockedRestart = await restartApplication();
    expect(blockedRestart.ok).toBe(false);
    expect(blockedRestart.blockedByActiveBilling).toBe(true);

    billingActive = false;
    unregister();

    // 2. Offline branch reconnection listener automatically triggers update check when `online` fires
    const onlineHandlers: Array<() => void> = [];
    let checkCalls = 0;
    let downloadCalls = 0;

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      addEventListener: (evt: string, fn: () => void) => {
        if (evt === 'online') onlineHandlers.push(fn);
      },
      removeEventListener: () => {},
      myErpDesktop: {
        isDesktop: true,
        phase: 'production-autoupdate',
        platform: 'win32',
        arch: 'x64',
        versions: { electron: '45.5.0', chrome: '134.0.0', node: '22.0.0' },
        ping: async () => ({ ok: true, timestamp: new Date().toISOString() }),
        getAppInfo: async () => ({
          appName: 'MY ERP SHOP',
          appId: 'com.myshoperp.desktop',
          version: APP_VERSION,
          buildNumber: APP_BUILD_NUMBER,
          isPackaged: true,
          platform: 'win32',
          arch: 'x64',
        }),
        openExternalUrl: async () => ({ ok: true }),
        updater: {
          getStatus: async () => ({
            state: 'available',
            currentVersion: APP_VERSION,
            availableVersion: '1.0.9',
            releaseDate: '',
            releaseNotes: '',
            feedUrl: DEFAULT_UPDATE_FEED_URL,
            progressPercent: 0,
            bytesPerSecond: 0,
            transferredBytes: 0,
            totalBytes: 0,
            lastCheckedAt: '',
            downloadedFile: '',
            verifiedSha512: 'sha',
            sha512Verified: false,
            signatureVerified: false,
            isPackaged: true,
            updaterReady: true,
            errorMessage: '',
          }),
          checkForUpdates: async () => {
            checkCalls += 1;
            return { ok: true };
          },
          downloadUpdate: async () => {
            downloadCalls += 1;
            await new Promise((r) => setTimeout(r, 40));
            return { ok: true };
          },
          installAndRestart: async () => ({ ok: true }),
          onStatusChange: () => () => {},
          onOpenUpdatesPanel: () => () => {},
          onOfflineProgress: () => () => {},
          getOfflineState: async () => ({
            installedVersion: APP_VERSION,
            buildNumber: APP_BUILD_NUMBER,
            releaseDate: '2026-12-06',
            releaseNotes: '',
            lastUpdateDate: '',
            lastUpdateMethod: '',
            backupStatus: 'ready',
            lastBackupAt: '',
            lastBackupPath: '',
            backupCount: 1,
            activeBundleMode: 'packaged',
            existingInstallPath: '',
            userDataPath: '',
            restartRequired: false,
            history: [],
          }),
        },
      },
    };

    await checkForAppUpdates({
      silent: true,
      fetchImpl: (async () => new Response('Not Found', { status: 404 })) as unknown as typeof fetch,
    });
    expect(onlineHandlers.length).toBe(1);

    // Duplicate concurrent download calls are deduplicated
    const [dl1, dl2] = await Promise.all([downloadAppUpdate(), downloadAppUpdate()]);
    expect(dl1.ok).toBe(true);
    expect(dl2.ok).toBe(true);
    expect(downloadCalls).toBe(1);

    // Firing `online` event after branch reconnects triggers automatic background check
    const beforeOnlineCalls = checkCalls;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Not Found', { status: 404 }));
    onlineHandlers[0]();
    await new Promise((r) => setTimeout(r, 1750));
    expect(checkCalls).toBeGreaterThan(beforeOnlineCalls);

    // 3. Password-protected manual rollback rejects wrong password and requires explicit confirmation
    const wrongPwd = await executeSecureRollbackFlow({
      currentUser: { id: 'u1', name: 'Branch Cashier', role: 'cashier', branchId: 'br-1' },
      password: 'wrong-password',
      verifyPassword: (_u, pwd) => pwd === 'correct-123',
      confirmAction: () => 'YES_ROLLBACK',
      performRollback: async () => ({ ok: true }),
    });
    expect(wrongPwd.ok).toBe(false);
    expect(wrongPwd.stage).toBe('password_failed');

    let promptSeen = '';
    const validRollback = await executeSecureRollbackFlow({
      currentUser: { id: 'u1', name: 'Branch Cashier', role: 'cashier', branchId: 'br-1' },
      password: 'correct-123',
      verifyPassword: (_u, pwd) => pwd === 'correct-123',
      confirmAction: (p) => {
        promptSeen = p;
        return 'YES_ROLLBACK';
      },
      performRollback: async () => ({ ok: true }),
    });
    expect(validRollback.ok).toBe(true);
    expect(validRollback.stage).toBe('completed');
    expect(promptSeen).toBe(ROLLBACK_CONFIRMATION_PROMPT);
  });

  it('SCENARIO 12 (Release Staging): stageReleaseArtifacts includes BOTH EXE SHA-512 and Spark-friendly ZIP SHA-256 metadata in release-manifest.json', () => {
    const tmp = makeTempDir('erp-stage-both-');
    const releaseDir = path.join(tmp, 'release');
    const hostingDir = path.join(tmp, 'firebase-updates', 'updates');
    fs.mkdirSync(releaseDir, { recursive: true });

    const dist = writeSampleDist(tmp, '1.0.9');
    const zipPath = path.join(releaseDir, 'MY-ERP-SHOP-Update-v1.0.9-build-20261209.109.zip');
    const createdZip = offlineUpdater.createOfflineZipPackage({
      distDir: dist,
      outputZipPath: zipPath,
      version: '1.0.9',
      buildNumber: '20261209.109',
      releaseDate: '2026-12-09',
      releaseNotes: 'Combined EXE + ZIP staging test',
    });

    const exeFileName = 'MY-ERP-SHOP-Setup-1.0.9-x64.exe';
    const exePath = path.join(releaseDir, exeFileName);
    const exeBuf = Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(2048)]);
    fs.writeFileSync(exePath, exeBuf);
    fs.writeFileSync(`${exePath}.blockmap`, Buffer.from('blockmap-data'));
    const sha512 = crypto.createHash('sha512').update(exeBuf).digest('base64');
    fs.writeFileSync(
      path.join(releaseDir, 'latest.yml'),
      [
        'version: 1.0.9',
        'files:',
        `  - url: ${exeFileName}`,
        `    sha512: ${sha512}`,
        `    size: ${exeBuf.length}`,
        `path: ${exeFileName}`,
        `sha512: ${sha512}`,
        "releaseDate: '2026-12-09T00:00:00.000Z'",
      ].join('\n'),
      'utf8'
    );

    const verified = verifyReleaseArtifacts(releaseDir, '1.0.9', { requireBlockmap: true, minSizeBytes: 100 });
    const manifest = stageReleaseArtifacts(verified, hostingDir, DEFAULT_UPDATE_FEED_URL);

    expect(manifest.version).toBe('1.0.9');
    expect(manifest.sha512).toBe(sha512);
    expect(manifest.zipFileName).toBe(path.basename(zipPath));
    expect(manifest.zipSha256).toBe(createdZip.sha256);
    expect(manifest.zipDownloadUrl).toBe(`${DEFAULT_UPDATE_FEED_URL}/${path.basename(zipPath)}`);
    expect(fs.existsSync(path.join(hostingDir, path.basename(zipPath)))).toBe(true);
    expect(fs.existsSync(path.join(hostingDir, `${path.basename(zipPath)}.sha256`))).toBe(true);
  });
});
