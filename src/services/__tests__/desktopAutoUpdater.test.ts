import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_VERSION,
  DEFAULT_UPDATE_FEED_URL,
  SEMVER_REGEX,
  compareSemver,
  formatReleaseDocId,
} from '../../config/appVersion';
import {
  buildPlatformCommand,
  checkVersionSync,
  diagnoseFirebaseHostingError,
  generateLatestYmlFromInstaller,
  parseLatestYml,
  quoteWindowsArg,
  readConfiguredFirebaseProjectId,
  stageReleaseArtifacts,
  verifyPublishedHostingFiles,
  verifyReleaseArtifacts,
} from '../../../scripts/release-desktop.mjs';

const require = createRequire(import.meta.url);
const {
  createDesktopUpdater,
  validateUpdateFeedUrl,
  normalizeReleaseNotes,
  compareSemver: updaterCompareSemver,
} = require('../../../electron/updater.cjs');
const {
  recordOnlineInstallAttempt,
  recordOnlineInstallFailureAndRollback,
} = require('../../../electron/offlineUpdater.cjs');

const ROOT = process.cwd();

class MockAutoUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  allowPrerelease = true;
  allowDowngrade = true;
  fullChangelog = true;
  verifyUpdateCodeSignature = true;
  logger: unknown = null;
  feedConfig: unknown = null;
  checkImpl: () => Promise<void> = async () => {};
  downloadImpl: () => Promise<void> = async () => {};
  quitAndInstallSpy = vi.fn();

  setFeedURL(cfg: unknown) {
    this.feedConfig = cfg;
  }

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

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function createTestHarness(opts?: { version?: string; isPackaged?: boolean }) {
  const logDir = createTempDir('my-erp-updater-logs-');
  tempDirs.push(logDir);

  const mockAutoUpdater = new MockAutoUpdater();
  const sentEvents: Array<Record<string, unknown>> = [];
  const beforeQuitAndInstall = vi.fn(async () => {});

  const fakeApp = {
    getVersion: () => opts?.version ?? '1.0.0',
    isPackaged: opts?.isPackaged ?? true,
    getPath: () => logDir,
  };

  const fakeWindow = {
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (_channel: string, payload: Record<string, unknown>) => {
        sentEvents.push(payload);
      },
    },
  };

  const controller = createDesktopUpdater({
    app: fakeApp,
    getMainWindow: () => fakeWindow,
    beforeQuitAndInstall,
    autoUpdaterOverride: mockAutoUpdater,
    logDir,
  });

  return {
    controller,
    mockAutoUpdater,
    sentEvents,
    beforeQuitAndInstall,
    logDir,
  };
}

describe('MY ERP SHOP — Windows Desktop Auto-Update System', () => {
  it('keeps package.json, src/config/appVersion.ts, electron-builder.yml, and firebase.json consistent & data-safe', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.version).toBe(APP_VERSION);
    expect(pkg.main).toBe('electron/main.cjs');
    expect(pkg.dependencies['electron-updater']).toBeTruthy();
    expect(pkg.devDependencies.electron).toBeTruthy();
    expect(pkg.devDependencies['electron-builder']).toBeTruthy();
    expect(pkg.scripts['desktop:build:win']).toContain('--publish never');
    expect(pkg.scripts['desktop:verify-release']).toContain('--verify-only');

    const syncCheck = checkVersionSync(ROOT);
    expect(syncCheck.pkgVersion).toBe(APP_VERSION);
    expect(syncCheck.appVersion).toBe(APP_VERSION);

    const builderYml = fs.readFileSync(
      path.join(ROOT, 'electron', 'electron-builder.yml'),
      'utf8'
    );
    expect(builderYml).toContain('appId: com.myshoperp.desktop');
    expect(builderYml).toContain('deleteAppDataOnUninstall: false');
    expect(builderYml).toContain('verifyUpdateCodeSignature: false');
    expect(builderYml).toContain('generateUpdatesFilesForAllChannels: true');
    expect(builderYml).toContain('differentialPackage: true');
    expect(builderYml).toContain('target: nsis');
    expect(builderYml).toContain(`url: ${DEFAULT_UPDATE_FEED_URL}`);

    const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
    expect(firebaseJson.hosting.public).toBe('firebase-updates');
    const headersJson = JSON.stringify(firebaseJson.hosting.headers);
    expect(headersJson).toContain('no-cache');
    expect(headersJson).toContain('immutable');
  });

  it('strictly validates HTTPS-only public update feed URLs and blocks insecure or private hosts', () => {
    expect(validateUpdateFeedUrl(DEFAULT_UPDATE_FEED_URL)).toEqual({
      ok: true,
      url: DEFAULT_UPDATE_FEED_URL,
    });
    expect(validateUpdateFeedUrl('http://intricate-hull-0kpm1.web.app/updates').ok).toBe(false);
    expect(validateUpdateFeedUrl('https://localhost/updates').ok).toBe(false);
    expect(validateUpdateFeedUrl('https://127.0.0.1/updates').ok).toBe(false);
    expect(validateUpdateFeedUrl('https://192.168.1.50/updates').ok).toBe(false);
    expect(validateUpdateFeedUrl('https://10.0.0.8/updates').ok).toBe(false);
    expect(validateUpdateFeedUrl('https://user:pass@intricate-hull-0kpm1.web.app/updates').ok).toBe(
      false
    );
    expect(validateUpdateFeedUrl('').ok).toBe(false);

    expect(normalizeReleaseNotes('<b>Cash Closing</b> fix')).toBe('Cash Closing fix');
  });

  it('enforces manual user consent (autoDownload=false, autoInstallOnAppQuit=false) and completes check -> progress -> download -> install & restart', async () => {
    const { controller, mockAutoUpdater, beforeQuitAndInstall, logDir } = createTestHarness();

    expect(mockAutoUpdater.autoDownload).toBe(false);
    expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(mockAutoUpdater.allowDowngrade).toBe(false);

    const fakeInstallerPath = path.join(logDir, 'MY-ERP-SHOP-Setup-1.0.1-x64.exe');
    const fakeInstallerBytes = Buffer.from('MZ-MY-ERP-SHOP-Setup-1.0.1-x64-verified-payload');
    fs.writeFileSync(fakeInstallerPath, fakeInstallerBytes);
    const expectedHash = crypto.createHash('sha512').update(fakeInstallerBytes).digest('base64');

    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.1',
        releaseDate: '2026-12-01T10:00:00.000Z',
        releaseNotes: 'Cash closing & barcode improvements',
        files: [{ sha512: expectedHash, size: fakeInstallerBytes.length }],
      });
    };

    const checkRes = await controller.checkForUpdates({
      feedUrl: DEFAULT_UPDATE_FEED_URL,
      expectedSha512: expectedHash,
    });
    expect(checkRes.ok).toBe(true);
    expect(controller.getStatus().state).toBe('available');
    expect(controller.getStatus().availableVersion).toBe('1.0.1');

    // Cannot install before downloading
    const prematureInstall = await controller.installAndRestart();
    expect(prematureInstall.ok).toBe(false);

    mockAutoUpdater.downloadImpl = async () => {
      mockAutoUpdater.emit('download-progress', {
        percent: 42.5,
        bytesPerSecond: 2_500_000,
        transferred: 35_700_000,
        total: 84_000_000,
      });
      expect(controller.getStatus().state).toBe('downloading');
      expect(controller.getStatus().progressPercent).toBe(42.5);

      mockAutoUpdater.emit('update-downloaded', {
        version: '1.0.1',
        sha512: expectedHash,
        downloadedFile: fakeInstallerPath,
      });
    };

    const dlRes = await controller.downloadUpdate();
    expect(dlRes.ok).toBe(true);
    expect(controller.getStatus().state).toBe('downloaded');
    expect(controller.getStatus().progressPercent).toBe(100);

    const installRes = await controller.installAndRestart();
    expect(installRes.ok).toBe(true);
    expect(beforeQuitAndInstall).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setImmediate(resolve));
    expect(mockAutoUpdater.quitAndInstallSpy).toHaveBeenCalledWith(false, true);

    // Persistent log file verified on disk and via getLogs()
    const logs = controller.getLogs();
    expect(logs.logFilePath).toBe(path.join(logDir, 'updater.log'));
    expect(fs.existsSync(logs.logFilePath)).toBe(true);
    expect(logs.entries.some((e: { message: string }) => e.message.includes('v1.0.1'))).toBe(true);
  });

  it('guarantees multi-PC independence: updating PC-A never triggers download or restart on PC-B', async () => {
    const pcA = createTestHarness({ version: '1.0.0' });
    const pcB = createTestHarness({ version: '1.0.0' });

    const emitAvailable = (mock: MockAutoUpdater) => async () => {
      mock.emit('checking-for-update');
      mock.emit('update-available', {
        version: '1.0.2',
        releaseNotes: 'POS speed improvement',
        files: [{ sha512: 'hash-1-0-2', size: 70_000_000 }],
      });
    };

    pcA.mockAutoUpdater.checkImpl = emitAvailable(pcA.mockAutoUpdater);
    pcB.mockAutoUpdater.checkImpl = emitAvailable(pcB.mockAutoUpdater);

    await pcA.controller.checkForUpdates();
    await pcB.controller.checkForUpdates();

    expect(pcA.controller.getStatus().state).toBe('available');
    expect(pcB.controller.getStatus().state).toBe('available');

    // Only PC-A clicks Download and Install & Restart
    pcA.mockAutoUpdater.downloadImpl = async () => {
      pcA.mockAutoUpdater.emit('update-downloaded', {
        version: '1.0.2',
        sha512: 'hash-1-0-2',
      });
    };
    await pcA.controller.downloadUpdate();
    await pcA.controller.installAndRestart();
    await new Promise((resolve) => setImmediate(resolve));

    expect(pcA.mockAutoUpdater.quitAndInstallSpy).toHaveBeenCalledTimes(1);
    // PC-B must NEVER auto-download or auto-restart
    expect(pcB.mockAutoUpdater.quitAndInstallSpy).not.toHaveBeenCalled();
    expect(pcB.controller.getStatus().state).toBe('available');
    expect(pcB.controller.getStatus().currentVersion).toBe('1.0.0');
  });

  it('keeps offline silent background checks completely non-intrusive (no error banner, logs to disk)', async () => {
    const { controller, mockAutoUpdater } = createTestHarness();

    mockAutoUpdater.checkImpl = async () => {
      throw new Error('net::ERR_INTERNET_DISCONNECTED');
    };

    const res = await controller.checkForUpdates({ silent: true });
    expect(res.ok).toBe(true);
    expect(res.offline).toBe(true);
    expect(controller.getStatus().state).not.toBe('error');
    expect(controller.getStatus().errorMessage).toBe('');

    const logs = controller.getLogs();
    expect(
      logs.entries.some(
        (e: { level: string; message: string }) =>
          e.level === 'error' && e.message.includes('ERR_INTERNET_DISCONNECTED')
      )
    ).toBe(true);
  });

  it('blocks tampered SHA-512 hash and digital signature failures while keeping current version active', async () => {
    const { controller, mockAutoUpdater } = createTestHarness();

    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.3',
        files: [{ sha512: 'TAMPERED_HASH', size: 1000 }],
      });
    };

    await controller.checkForUpdates({ expectedSha512: 'EXPECTED_ADMIN_SHA512' });
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().errorMessage).toContain('SHA-512');
    expect(controller.getStatus().currentVersion).toBe('1.0.0');

    // Signature failure during download
    mockAutoUpdater.emit(
      'error',
      new Error('New version is not signed by the application owner (Authenticode signature mismatch)')
    );
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().errorMessage).toContain('Digital signature verification failed');
    expect(controller.getStatus().currentVersion).toBe('1.0.0');
  });

  it('recovers cleanly if download fails or quitAndInstall throws (never stuck in installing)', async () => {
    const { controller, mockAutoUpdater } = createTestHarness();

    // 1. Download failure
    mockAutoUpdater.downloadImpl = async () => {
      throw new Error('ECONNRESET socket hang up');
    };
    const dlFail = await controller.downloadUpdate();
    expect(dlFail.ok).toBe(false);
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().errorMessage).toContain('current version remains active');

    // 2. quitAndInstall failure recovery
    mockAutoUpdater.downloadImpl = async () => {
      mockAutoUpdater.emit('update-downloaded', { version: '1.0.4', sha512: 'ok-hash' });
    };
    await controller.downloadUpdate();
    expect(controller.getStatus().state).toBe('downloaded');

    mockAutoUpdater.quitAndInstallSpy.mockImplementation(() => {
      throw new Error('NSIS elevation cancelled by user');
    });

    const installRes = await controller.installAndRestart();
    expect(installRes.ok).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().errorMessage).toContain('NSIS elevation cancelled');
  });

  it('verifies release-desktop.mjs SHA-512 integrity check and non-destructive staging', () => {
    const tmpRoot = createTempDir('my-erp-release-verify-');
    tempDirs.push(tmpRoot);

    const releaseDir = path.join(tmpRoot, 'release');
    const hostingDir = path.join(tmpRoot, 'firebase-updates', 'updates');
    fs.mkdirSync(releaseDir, { recursive: true });
    fs.mkdirSync(hostingDir, { recursive: true });

    // Pre-existing older installer that MUST NOT be deleted
    const olderExe = path.join(hostingDir, 'MY-ERP-SHOP-Setup-0.9.9-x64.exe');
    fs.writeFileSync(olderExe, 'legacy-installer-bytes');

    const exeFileName = 'MY-ERP-SHOP-Setup-1.0.1-x64.exe';
    const exeBuffer = Buffer.from('MZ-mock-windows-nsis-installer-payload-1.0.1');
    const realSha512 = crypto.createHash('sha512').update(exeBuffer).digest('base64');

    fs.writeFileSync(path.join(releaseDir, exeFileName), exeBuffer);
    fs.writeFileSync(path.join(releaseDir, `${exeFileName}.blockmap`), Buffer.from('mock-blockmap'));
    fs.writeFileSync(
      path.join(releaseDir, 'latest.yml'),
      [
        'version: 1.0.1',
        'files:',
        `  - url: ${exeFileName}`,
        `    sha512: ${realSha512}`,
        `    size: ${exeBuffer.length}`,
        `path: ${exeFileName}`,
        `sha512: ${realSha512}`,
        "releaseDate: '2026-12-01T12:00:00.000Z'",
        '',
      ].join('\n'),
      'utf8'
    );

    const parsed = parseLatestYml(fs.readFileSync(path.join(releaseDir, 'latest.yml'), 'utf8'));
    expect(parsed.version).toBe('1.0.1');
    expect(parsed.sha512).toBe(realSha512);

    const verified = verifyReleaseArtifacts(releaseDir, '1.0.1');
    expect(verified.meta.sha512).toBe(realSha512);
    expect(verified.blockmapPath).toBe(path.join(releaseDir, `${exeFileName}.blockmap`));

    const manifest = stageReleaseArtifacts(verified, hostingDir);
    expect(manifest.version).toBe('1.0.1');
    expect(fs.existsSync(olderExe)).toBe(true); // Older installer preserved!
    expect(fs.existsSync(path.join(hostingDir, 'latest.yml'))).toBe(true);
    expect(fs.existsSync(path.join(hostingDir, exeFileName))).toBe(true);
    expect(fs.existsSync(path.join(hostingDir, `${exeFileName}.blockmap`))).toBe(true);
    expect(fs.existsSync(path.join(hostingDir, 'release-manifest.json'))).toBe(true);

    // Tamper 1 byte in installer binary -> verifyReleaseArtifacts MUST fail!
    const tampered = Buffer.from(exeBuffer);
    tampered[tampered.length - 1] ^= 0xff;
    fs.writeFileSync(path.join(releaseDir, exeFileName), tampered);
    expect(() => verifyReleaseArtifacts(releaseDir, '1.0.1')).toThrow(
      /SHA-512 integrity check FAILED/
    );
  });

  it('fixes Windows Node 20.12+ EINVAL by never spawning .cmd directly with shell:false and rejecting unsafe args', () => {
    const winNpmViaCmd = buildPlatformCommand('npm', ['run', 'build'], {
      platform: 'win32',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      existsSync: () => false,
    });
    expect(winNpmViaCmd.executable.toLowerCase()).toContain('cmd.exe');
    expect(winNpmViaCmd.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    expect(winNpmViaCmd.args[3]).toBe('npm.cmd run build');
    expect(winNpmViaCmd.spawnOptions.shell).toBe(false);
    expect(winNpmViaCmd.spawnOptions.windowsVerbatimArguments).toBe(true);

    const winNpmViaNode = buildPlatformCommand('npm', ['run', 'build'], {
      platform: 'win32',
      execPath: 'C:\\Program Files\\nodejs\\node.exe',
      env: { npm_execpath: 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js' },
      existsSync: (p: string) => p.endsWith('npm-cli.js'),
    });
    expect(winNpmViaNode.executable).toBe('C:\\Program Files\\nodejs\\node.exe');
    expect(winNpmViaNode.args[0]).toContain('npm-cli.js');
    expect(winNpmViaNode.spawnOptions.shell).toBe(false);

    const winFirebase = buildPlatformCommand('firebase', ['deploy', '--only', 'hosting', '--project', 'intricate-hull-0kpm1'], {
      platform: 'win32',
      env: { ComSpec: 'cmd.exe' },
      existsSync: () => false,
    });
    expect(winFirebase.executable).toBe('cmd.exe');
    expect(winFirebase.args[3]).toBe('firebase.cmd deploy --only hosting --project intricate-hull-0kpm1');

    expect(() => quoteWindowsArg('1.0.2 & calc.exe')).toThrow(/Unsafe character/);
    expect(() => buildPlatformCommand('powershell', ['-Command', 'dir'])).toThrow(/Disallowed release command/);
  });

  it('accurately diagnoses Firebase Hosting HTTP 403 / Starter-Tier permission errors and preserves existing project config', () => {
    expect(readConfiguredFirebaseProjectId(ROOT)).toBe('intricate-hull-0kpm1');

    const permDiag = diagnoseFirebaseHostingError(
      'HTTP Error: 403, The caller does not have permission (firebasehosting.versions.create)',
      'intricate-hull-0kpm1'
    );
    expect(permDiag.code).toBe('HOSTING_403_PERMISSION_DENIED');
    expect(permDiag.isPermissionError).toBe(true);
    expect(permDiag.summary).toContain('403');
    expect(permDiag.remediation).toContain('intricate-hull-0kpm1');

    const loginDiag = diagnoseFirebaseHostingError('No authorized accounts, run "firebase login"', 'intricate-hull-0kpm1');
    expect(loginDiag.code).toBe('NOT_LOGGED_IN');
    expect(loginDiag.isPermissionError).toBe(false);
  });

  it('generates Firestore-rules-compliant release document IDs without dots and stays above 1.0.1', () => {
    const firestoreIsValidId = /^[a-zA-Z0-9_-]+$/;
    expect(SEMVER_REGEX.test(APP_VERSION)).toBe(true);
    expect(compareSemver(APP_VERSION, '1.0.1')).toBe(1);
    expect(updaterCompareSemver('1.0.2', '1.0.1')).toBe(1);

    const docId = formatReleaseDocId('1.0.2');
    expect(docId).toBe('v1_0_2');
    expect(firestoreIsValidId.test(docId)).toBe(true);
    expect(docId.includes('.')).toBe(false);
    expect(formatReleaseDocId('v1.0.1')).toBe('v1_0_1');
  });

  it('hardens electron/updater.cjs against downgrade, missing SHA-512 bypass, and surfaces HTTP 403/404 clearly', async () => {
    const { controller, mockAutoUpdater } = createTestHarness({ version: '1.0.1' });

    // 1. Same or older version must be ignored as not-available
    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.1',
        files: [{ sha512: 'validhash', size: 70_000_000 }],
      });
    };
    await controller.checkForUpdates();
    expect(controller.getStatus().state).toBe('not-available');
    expect(controller.getStatus().availableVersion).toBe('');

    // 2. Missing SHA-512 in update-available MUST be blocked (no empty-hash bypass)
    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.2',
        files: [{ sha512: '', size: 70_000_000 }],
      });
    };
    await controller.checkForUpdates({ expectedSha512: 'ADMIN_SHA512' });
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().errorMessage).toContain('SHA-512');

    // 3. HTTP 403 and 404 friendly diagnostics include clear context
    mockAutoUpdater.emit('error', new Error('HttpError: 403 Forbidden'));
    expect(controller.getStatus().errorMessage).toContain('HTTP 403');
    mockAutoUpdater.emit('error', new Error('HttpError: 404 Not Found'));
    expect(controller.getStatus().errorMessage).toContain('latest.yml');
  });

  it('enforces blockmap presence, minimum binary size in production verify, and validates live Hosting endpoints', async () => {
    const tmpRoot = createTempDir('my-erp-release-strict-');
    tempDirs.push(tmpRoot);
    const releaseDir = path.join(tmpRoot, 'release');
    fs.mkdirSync(releaseDir, { recursive: true });

    const exeName = 'MY-ERP-SHOP-Setup-1.0.2-x64.exe';
    const stubBuf = Buffer.from('MZ-stub-189kb');
    const stubSha = crypto.createHash('sha512').update(stubBuf).digest('base64');
    fs.writeFileSync(path.join(releaseDir, exeName), stubBuf);
    fs.writeFileSync(
      path.join(releaseDir, 'latest.yml'),
      `version: 1.0.2\nfiles:\n  - url: ${exeName}\n    sha512: ${stubSha}\n    size: ${stubBuf.length}\npath: ${exeName}\nsha512: ${stubSha}\n`,
      'utf8'
    );

    // Rejects broken small installer when minSizeBytes is enforced
    expect(() =>
      verifyReleaseArtifacts(releaseDir, '1.0.2', { minSizeBytes: 5 * 1024 * 1024 })
    ).toThrow(/too small/i);

    // Rejects missing .blockmap when requireBlockmap is enforced
    expect(() =>
      verifyReleaseArtifacts(releaseDir, '1.0.2', { requireBlockmap: true })
    ).toThrow(/blockmap/i);

    // Live hosting verification helper: passes when latest.yml, .exe, .blockmap all return 200
    const fakeFetchOk = vi.fn(async (url: string) => {
      if (url.endsWith('/latest.yml')) {
        return {
          ok: true,
          status: 200,
          text: async () => `version: 1.0.2\npath: ${exeName}\nsha512: ${stubSha}\n`,
        };
      }
      return { ok: true, status: 200, text: async () => '' };
    });
    const okLive = await verifyPublishedHostingFiles(
      DEFAULT_UPDATE_FEED_URL,
      { version: '1.0.2', sha512: stubSha },
      fakeFetchOk as unknown as typeof fetch
    );
    expect(okLive.ok).toBe(true);
    expect(okLive.exeStatus).toBe(200);
    expect(okLive.blockmapStatus).toBe(200);

    // Live hosting verification helper: fails clearly on HTTP 404
    const fakeFetch404 = vi.fn(async () => ({ ok: false, status: 404, text: async () => 'Not Found' }));
    const failLive = await verifyPublishedHostingFiles(
      DEFAULT_UPDATE_FEED_URL,
      null,
      fakeFetch404 as unknown as typeof fetch
    );
    expect(failLive.ok).toBe(false);
    expect(failLive.httpStatus).toBe(404);
  });

  it('supports unsigned in-house updates while strictly enforcing on-disk SHA-512 verification (blocks 1-byte tampering)', async () => {
    const tmpDir = createTempDir('my-erp-unsigned-sha512-');
    tempDirs.push(tmpDir);

    const installerPath = path.join(tmpDir, 'MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    const validBytes = Buffer.from('MZ-MY-ERP-SHOP-UNSIGNED-INHOUSE-INSTALLER-1.0.5-PAYLOAD');
    const validSha512 = crypto.createHash('sha512').update(validBytes).digest('base64');
    fs.writeFileSync(installerPath, validBytes);

    const { controller, mockAutoUpdater } = createTestHarness({ version: '1.0.3' });

    // Unsigned in-house mode disables only Authenticode signature check; manual consent & downgrade guard remain locked
    expect(mockAutoUpdater.verifyUpdateCodeSignature).toBe(false);
    expect(mockAutoUpdater.autoDownload).toBe(false);
    expect(mockAutoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(mockAutoUpdater.allowDowngrade).toBe(false);

    mockAutoUpdater.checkImpl = async () => {
      mockAutoUpdater.emit('checking-for-update');
      mockAutoUpdater.emit('update-available', {
        version: '1.0.5',
        files: [{ sha512: validSha512, size: validBytes.length }],
      });
    };
    await controller.checkForUpdates({ expectedSha512: validSha512 });
    expect(controller.getStatus().state).toBe('available');
    expect(controller.getStatus().sha512Verified).toBe(false);

    // 1. Valid on-disk installer matching SHA-512 succeeds cleanly
    mockAutoUpdater.downloadImpl = async () => {
      mockAutoUpdater.emit('update-downloaded', {
        version: '1.0.5',
        sha512: validSha512,
        downloadedFile: installerPath,
      });
    };
    const okDl = await controller.downloadUpdate();
    expect(okDl.ok).toBe(true);
    expect(controller.getStatus().state).toBe('downloaded');
    expect(controller.getStatus().sha512Verified).toBe(true);
    expect(controller.getStatus().signatureVerified).toBe(false);
    expect(controller.getStatus().integrityMode).toBe('sha512-unsigned');

    // 2. Tamper 1 byte of the downloaded installer on disk -> MUST reject & block install!
    const tamperedBytes = Buffer.from(validBytes);
    tamperedBytes[tamperedBytes.length - 1] ^= 0xff;
    fs.writeFileSync(installerPath, tamperedBytes);

    const { controller: controller2, mockAutoUpdater: mock2 } = createTestHarness({ version: '1.0.3' });
    mock2.checkImpl = async () => {
      mock2.emit('checking-for-update');
      mock2.emit('update-available', {
        version: '1.0.5',
        files: [{ sha512: validSha512, size: validBytes.length }],
      });
    };
    await controller2.checkForUpdates({ expectedSha512: validSha512 });

    mock2.downloadImpl = async () => {
      mock2.emit('update-downloaded', {
        version: '1.0.5',
        sha512: validSha512,
        downloadedFile: installerPath,
      });
    };
    await controller2.downloadUpdate();
    expect(controller2.getStatus().state).toBe('error');
    expect(controller2.getStatus().sha512Verified).toBe(false);
    expect(controller2.getStatus().downloadedFile).toBe('');
    expect(controller2.getStatus().errorMessage).toContain('SHA-512');

    // Blocked installer MUST NOT be installable
    const blockedInstall = await controller2.installAndRestart();
    expect(blockedInstall.ok).toBe(false);
    expect(mock2.quitAndInstallSpy).not.toHaveBeenCalled();
  });

  it('prevents Section 27 version conflict (stale v1.0.2 cloud record never overrides v1.0.5) and keeps balanced calm dark mode tokens', async () => {
    const { resolveUpdateVersionSummary } = await import('../appUpdateService');

    const baseRelease = {
      id: 'current',
      version: '1.0.2',
      channel: 'stable' as const,
      status: 'active' as const,
      title: 'MY ERP SHOP v1.0.2',
      releaseNotes: 'Old v1.0.2 notes',
      feedUrl: DEFAULT_UPDATE_FEED_URL,
      downloadUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Setup-1.0.2-x64.exe`,
      sha512: 'oldhash',
      fileSizeBytes: 80_000_000,
      mandatory: false,
      signatureRequired: false,
      publisherName: 'MY ERP SHOP',
      minSupportedVersion: '1.0.0',
      publishedBy: 'Admin',
      publishedByRole: 'super_admin' as const,
      publishedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };

    // 1. Stale active v1.0.2 cloud record while running v1.0.5 -> must show v1.0.5 everywhere, NEVER v1.0.2
    const staleActive = resolveUpdateVersionSummary({
      currentVersion: '1.0.5',
      availableVersion: '',
      hasNewerVersion: false,
      latestRelease: baseRelease,
      desktopStatus: null,
    });
    expect(staleActive.installedVersion).toBe('1.0.5');
    expect(staleActive.latestAvailableVersion).toBe('1.0.5');
    expect(staleActive.newerAvailableVersion).toBe('');
    expect(staleActive.hasNewerVersion).toBe(false);
    expect(staleActive.isCloudReleaseStaleOlder).toBe(true);
    expect(staleActive.isCloudRolloutPaused).toBe(false);

    // 2. Stale paused v1.0.2 cloud record while running v1.0.5 -> must NOT report paused rollout
    const stalePaused = resolveUpdateVersionSummary({
      currentVersion: '1.0.5',
      availableVersion: '',
      hasNewerVersion: false,
      latestRelease: { ...baseRelease, status: 'paused' },
      desktopStatus: null,
    });
    expect(stalePaused.latestAvailableVersion).toBe('1.0.5');
    expect(stalePaused.isCloudRolloutPaused).toBe(false);
    expect(stalePaused.hasNewerVersion).toBe(false);

    // 3. Genuinely newer v1.0.6 active cloud release -> surfaces v1.0.6 cleanly
    const newerActive = resolveUpdateVersionSummary({
      currentVersion: '1.0.5',
      availableVersion: '1.0.6',
      hasNewerVersion: true,
      latestRelease: { ...baseRelease, version: '1.0.6', status: 'active' },
      desktopStatus: null,
    });
    expect(newerActive.installedVersion).toBe('1.0.5');
    expect(newerActive.latestAvailableVersion).toBe('1.0.6');
    expect(newerActive.newerAvailableVersion).toBe('1.0.6');
    expect(newerActive.hasNewerVersion).toBe(true);

    // 4. DesktopUpdatesPanel contains zero hardcoded 1.0.2 placeholders/examples
    const panelSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'DesktopUpdatesPanel.tsx'),
      'utf8'
    );
    expect(panelSrc).not.toContain('1.0.2');

    // 5. Dark mode uses balanced uniform dark-slate surfaces (no pitch-black #070d19 / #0b1220) & calm text tokens
    const cssSrc = fs.readFileSync(path.join(ROOT, 'src', 'index.css'), 'utf8');
    expect(cssSrc).toContain('--color-slate-950: #1d2635;');
    expect(cssSrc).toContain('--color-slate-900: #232e40;');
    expect(cssSrc).toContain('--color-slate-500: #99a8be;');
    expect(cssSrc).not.toContain('#070d19');
    expect(cssSrc).not.toContain('#0b1220');
  });

  it('generates valid latest.yml matching SHA-512 and exact byte size via generateLatestYmlFromInstaller', () => {
    const dir = createTempDir('my-erp-gen-yml-');
    tempDirs.push(dir);
    const exePath = path.join(dir, 'MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    const blockmapPath = `${exePath}.blockmap`;
    fs.writeFileSync(exePath, Buffer.from('MZ-dummy-nsis-installer-payload-v1.0.5-verified'));
    fs.writeFileSync(blockmapPath, Buffer.from('blockmap-data-v1.0.5'));

    const generated = generateLatestYmlFromInstaller(exePath, '1.0.5', { outputDir: dir });
    expect(fs.existsSync(generated.latestYmlPath)).toBe(true);
    expect(generated.fileName).toBe('MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    expect(generated.sizeBytes).toBe(fs.statSync(exePath).size);

    const parsed = parseLatestYml(fs.readFileSync(generated.latestYmlPath, 'utf8'));
    expect(parsed.version).toBe('1.0.5');
    expect(parsed.fileName).toBe('MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    expect(parsed.sha512).toBe(generated.sha512);
    expect(parsed.sizeBytes).toBe(generated.sizeBytes);

    const verified = verifyReleaseArtifacts(dir, '1.0.5');
    expect(verified.meta.fileName).toBe('MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    expect(verified.meta.sha512).toBe(generated.sha512);
  });

  it('enforces mandatory on-disk SHA-512 verification, pre-update backup gate, and automatic rollback on install failure', async () => {
    const logDir = createTempDir('my-erp-updater-safety-');
    tempDirs.push(logDir);

    const mockAutoUpdater = new MockAutoUpdater();
    const beforeQuitAndInstall = vi.fn(async () => {});
    const createPreUpdateBackup = vi.fn<
      () => Promise<{ ok: boolean; backupPath?: string; error?: string }>
    >(async () => ({ ok: false, error: 'Disk full during backup' }));
    const onInstallFailureRollback = vi.fn(async () => ({ ok: true }));

    const controller = createDesktopUpdater({
      app: { getVersion: () => '1.0.4', isPackaged: true, getPath: () => logDir },
      getMainWindow: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: () => {} } }),
      beforeQuitAndInstall,
      createPreUpdateBackup,
      onInstallFailureRollback,
      autoUpdaterOverride: mockAutoUpdater,
    });

    // 1. Missing downloadedFile on disk must fail SHA-512 verification (cannot silently pass)
    mockAutoUpdater.emit('update-downloaded', {
      version: '1.0.5',
      sha512: 'fake-sha512',
      downloadedFile: path.join(logDir, 'non-existent-installer.exe'),
    });
    expect(controller.getStatus().state).toBe('error');
    expect(controller.getStatus().sha512Verified).toBe(false);

    // 2. Valid downloadedFile with matching SHA-512 unlocks downloaded state
    const validFile = path.join(logDir, 'MY-ERP-SHOP-Setup-1.0.5-x64.exe');
    const payload = Buffer.from('verified-windows-installer-v1.0.5');
    fs.writeFileSync(validFile, payload);
    const validSha512 = crypto.createHash('sha512').update(payload).digest('base64');

    mockAutoUpdater.emit('update-downloaded', {
      version: '1.0.5',
      sha512: validSha512,
      downloadedFile: validFile,
    });
    expect(controller.getStatus().state).toBe('downloaded');
    expect(controller.getStatus().sha512Verified).toBe(true);

    // 3. If pre-update backup fails, installAndRestart aborts BEFORE quitAndInstall
    const blockedRes = await controller.installAndRestart();
    expect(blockedRes.ok).toBe(false);
    expect(createPreUpdateBackup).toHaveBeenCalledTimes(1);
    expect(beforeQuitAndInstall).not.toHaveBeenCalled();
    expect(mockAutoUpdater.quitAndInstallSpy).not.toHaveBeenCalled();

    // 4. When pre-update backup succeeds but quitAndInstall throws inside setImmediate, onInstallFailureRollback runs automatically
    mockAutoUpdater.emit('update-downloaded', {
      version: '1.0.5',
      sha512: validSha512,
      downloadedFile: validFile,
    });
    createPreUpdateBackup.mockResolvedValueOnce({ ok: true, backupPath: path.join(logDir, 'backup-1') });
    mockAutoUpdater.quitAndInstallSpy.mockImplementationOnce(() => {
      throw new Error('NSIS elevation cancelled');
    });

    const installHandoverRes = await controller.installAndRestart();
    expect(installHandoverRes.ok).toBe(true);
    expect(beforeQuitAndInstall).toHaveBeenCalledTimes(1);

    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(onInstallFailureRollback).toHaveBeenCalledTimes(1);
    expect(onInstallFailureRollback).toHaveBeenCalledWith(
      expect.objectContaining({
        availableVersion: '1.0.5',
        reason: 'NSIS elevation cancelled',
      })
    );
    expect(controller.getStatus().state).toBe('error');
  });

  it('records online pre-update backup and restores automatically via recordOnlineInstallFailureAndRollback', () => {
    const appDataDir = createTempDir('my-erp-appdata-online-rb-');
    tempDirs.push(appDataDir);

    // Seed an active live-app bundle at appDataDir/live-app/dist (matching getUpdatePaths)
    const liveDistDir = path.join(appDataDir, 'live-app', 'dist');
    fs.mkdirSync(liveDistDir, { recursive: true });
    const liveIndex = path.join(liveDistDir, 'index.html');
    fs.writeFileSync(liveIndex, '<html><body>MY ERP SHOP v1.0.4</body></html>', 'utf8');

    const backupRes = recordOnlineInstallAttempt(appDataDir, {
      fromVersion: '1.0.4',
      fromBuildNumber: '20261202.104',
      toVersion: '1.0.5',
      fileName: 'MY-ERP-SHOP-Setup-1.0.5-x64.exe',
      fallbackInfo: { version: '1.0.4', buildNumber: '20261202.104' },
    });
    expect(backupRes.ok).toBe(true);
    expect(backupRes.backupPath).toBeTruthy();

    // Simulate partial corruption before installer failure
    fs.writeFileSync(liveIndex, '<html>CORRUPTED</html>', 'utf8');

    const rbRes = recordOnlineInstallFailureAndRollback(appDataDir, {
      fallbackInfo: { version: '1.0.4', buildNumber: '20261202.104' },
      toVersion: '1.0.5',
      reason: 'Simulated quitAndInstall crash',
    });
    expect(rbRes.ok).toBe(true);
    expect(rbRes.restoredVersion).toBe('1.0.4');

    // Verify original live-app bundle restored & history recorded rollback
    expect(fs.readFileSync(liveIndex, 'utf8')).toContain('v1.0.4');
    const history = JSON.parse(
      fs.readFileSync(path.join(appDataDir, 'update-history.json'), 'utf8')
    );
    expect(history[0].status).toBe('rolled-back');
    expect(history[0].rolledBack).toBe(true);
  });

  it('configures .firebaserc and firebase.json with proper MIME types and cache rules for /updates/', () => {
    const firebasercPath = path.join(ROOT, '.firebaserc');
    expect(fs.existsSync(firebasercPath)).toBe(true);
    const firebaserc = JSON.parse(fs.readFileSync(firebasercPath, 'utf8'));
    expect(firebaserc.projects?.default).toBe('intricate-hull-0kpm1');
    expect(readConfiguredFirebaseProjectId()).toBe('intricate-hull-0kpm1');

    const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
    expect(firebaseJson.hosting?.public).toBe('firebase-updates');
    expect(firebaseJson.hosting?.cleanUrls).toBe(false);
    expect(firebaseJson.hosting?.trailingSlash).toBe(false);

    const headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> =
      firebaseJson.hosting?.headers || [];
    const ymlRule = headers.find((h) => h.source.includes('latest*.yml'));
    expect(ymlRule).toBeTruthy();
    expect(ymlRule?.headers.some((h) => h.key === 'Cache-Control' && h.value.includes('no-cache'))).toBe(true);
    expect(ymlRule?.headers.some((h) => h.key === 'Content-Type' && h.value.includes('text/yaml'))).toBe(true);

    const binRule = headers.find((h) => h.source.includes('exe|blockmap'));
    expect(binRule).toBeTruthy();
    expect(binRule?.headers.some((h) => h.key === 'Content-Type' && h.value === 'application/octet-stream')).toBe(true);
  });
});

