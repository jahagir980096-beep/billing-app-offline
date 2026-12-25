import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_BUILD_NUMBER, APP_ID, APP_VERSION, DEFAULT_UPDATE_FEED_URL } from '../../config/appVersion';
import {
  __resetAppUpdateServiceForTests,
  checkForAppUpdates,
  refreshOfflineUpdateState,
  resolveUpdateVersionSummary,
} from '../appUpdateService';
import {
  REQUIRED_ICO_SIZES,
  verifyAllIcons,
  verifyIcoFile,
} from '../../../scripts/generate-icons.mjs';

const require = createRequire(import.meta.url);
const offlineUpdater = require('../../../electron/offlineUpdater.cjs');
const { createDesktopUpdater } = require('../../../electron/updater.cjs');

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
  setFeedURL() {}
  async checkForUpdates() {
    return this.checkImpl();
  }
  async downloadUpdate() {}
  quitAndInstall() {}
}

afterEach(() => {
  __resetAppUpdateServiceForTests();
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

describe('MY ERP SHOP v1.0.5 — Icon, Offline ZIP Manifest & Version Detection Permanent Fixes', () => {
  it('PART 1: verifies build/icon.ico & public/favicon.ico contain all 6 Windows layers (16..256), build/icon.png is 512x512, and rejects 48x48-only ICO', () => {
    const check = verifyAllIcons(ROOT);
    expect(check.ok).toBe(true);
    expect(check.errors).toEqual([]);
    expect(check.buildPng.width).toBe(512);
    expect(check.buildPng.height).toBe(512);
    expect(check.buildIco.sizes).toEqual(REQUIRED_ICO_SIZES);
    expect(check.buildIco.maxSize).toBe(256);
    expect(check.faviconIco.sizes).toEqual(REQUIRED_ICO_SIZES);

    // Ensure official logo was preserved byte-for-byte in build/icon.png
    const srcHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(ROOT, 'public', 'brand', 'my-erp-shop-icon-512.png')))
      .digest('hex');
    const buildPngHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(ROOT, 'build', 'icon.png')))
      .digest('hex');
    expect(buildPngHash).toBe(srcHash);

    // Ensure electron-builder.yml wires build/icon.ico for app, installer, uninstaller & header
    const builderYml = fs.readFileSync(path.join(ROOT, 'electron', 'electron-builder.yml'), 'utf8');
    expect(builderYml).toContain('icon: build/icon.ico');
    expect(builderYml).toContain('installerIcon: build/icon.ico');
    expect(builderYml).toContain('uninstallerIcon: build/icon.ico');
    expect(builderYml).toContain('installerHeaderIcon: build/icon.ico');

    // Negative test: synthesize a 48x48-only ICO and prove verifyIcoFile rejects it
    const tmp = makeTempDir('erp-ico-neg-');
    const smallIco = path.join(tmp, 'only48.ico');
    const dib = Buffer.alloc(40 + 48 * 48 * 4, 0);
    dib.writeUInt32LE(40, 0);
    dib.writeInt32LE(48, 4);
    dib.writeInt32LE(96, 8); // 2x height per ICO DIB spec
    dib.writeUInt16LE(1, 12);
    dib.writeUInt16LE(32, 14);
    const header = Buffer.alloc(6 + 16);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(1, 4);
    header.writeUInt8(48, 6);
    header.writeUInt8(48, 7);
    header.writeUInt16LE(1, 10);
    header.writeUInt16LE(32, 12);
    header.writeUInt32LE(dib.length, 14);
    header.writeUInt32LE(22, 18);
    fs.writeFileSync(smallIco, Buffer.concat([header, dib]));

    const badIco = verifyIcoFile(smallIco);
    expect(badIco.ok).toBe(false);
    expect(badIco.maxSize).toBe(48);
    expect(badIco.missingSizes).toContain(256);
  });

  it('PART 3: auto-validates generated Offline ZIPs, supports single-folder-wrapped & BOM manifests, rejects source ZIPs / duplicates / fileCount mismatch, and keeps backward compatibility', () => {
    const tmp = makeTempDir('erp-zip-hardening-');
    const appDataDir = path.join(tmp, 'userData');
    const dist106 = writeSampleDist(tmp, '1.0.6');
    const outZip = path.join(tmp, 'MY-ERP-SHOP-Update-v1.0.6.zip');

    // 1. Generator writes update-manifest.json at root and auto-validates
    const created = offlineUpdater.createOfflineZipPackage({
      distDir: dist106,
      outputZipPath: outZip,
      version: '1.0.6',
      buildNumber: '20261204.106',
      releaseDate: '2026-12-04',
      releaseNotes: 'Verified v1.0.6 offline package',
    });
    expect(created.selfValidated).toBe(true);
    expect(created.manifest.targetArch).toBe('x64');
    const rootEntries = offlineUpdater.readZipEntries(fs.readFileSync(outZip));
    expect(rootEntries.has('update-manifest.json')).toBe(true);

    // 2. Single-folder-wrapped ZIP (common Windows Explorer re-zip) with UTF-8 BOM validates & installs safely
    const wrappedZip = path.join(tmp, 'wrapped-v1.0.6.zip');
    const bomManifestBuf = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      rootEntries.get('update-manifest.json'),
    ]);
    const wrappedEntries = [
      { name: 'MY-ERP-SHOP-Update-v1.0.6/update-manifest.json', data: bomManifestBuf },
    ];
    for (const [k, v] of rootEntries.entries()) {
      if (k === 'update-manifest.json') continue;
      wrappedEntries.push({ name: `MY-ERP-SHOP-Update-v1.0.6/${k}`, data: v });
    }
    fs.writeFileSync(wrappedZip, offlineUpdater.buildZipBuffer(wrappedEntries));

    const wrappedVal = offlineUpdater.validateOfflineZipPackage(wrappedZip, {
      currentVersion: '1.0.5',
    });
    expect(wrappedVal.ok).toBe(true);
    expect(wrappedVal.manifest?.version).toBe('1.0.6');

    const wrappedInstall = offlineUpdater.installOfflineZipPackage(wrappedZip, {
      appDataDir,
      fallbackInfo: { version: '1.0.5', buildNumber: APP_BUILD_NUMBER },
    });
    expect(wrappedInstall.ok).toBe(true);
    expect(wrappedInstall.version).toBe('1.0.6');

    // 3. Source code archive (package.json + src/) rejected with clear diagnostic error
    const sourceZip = path.join(tmp, 'MY-ERP-SHOP-v1.0.5-source.zip');
    fs.writeFileSync(
      sourceZip,
      offlineUpdater.buildZipBuffer([
        { name: 'my-shop-erp-v1.0.5/package.json', data: Buffer.from('{"version":"1.0.5"}') },
        { name: 'my-shop-erp-v1.0.5/src/App.tsx', data: Buffer.from('export default function App() {}') },
      ])
    );
    const sourceCheck = offlineUpdater.validateOfflineZipPackage(sourceZip);
    expect(sourceCheck.ok).toBe(false);
    expect(sourceCheck.error).toContain('update-manifest.json is missing');
    expect(sourceCheck.error).toMatch(/source code archive/i);

    // 4. Duplicate manifest entry & fileCount mismatch rejected
    const dupManifest = {
      ...created.manifest,
      fileCount: created.manifest.files.length + 1,
      files: [...created.manifest.files, created.manifest.files[0]],
    };
    const dupZip = path.join(tmp, 'dup-manifest.zip');
    const rootEntriesList = Array.from(rootEntries.entries() as Iterable<[string, Buffer]>);
    fs.writeFileSync(
      dupZip,
      offlineUpdater.buildZipBuffer([
        { name: 'update-manifest.json', data: Buffer.from(JSON.stringify(dupManifest)) },
        ...rootEntriesList
          .filter(([k]) => k !== 'update-manifest.json')
          .map(([name, data]) => ({ name, data })),
      ])
    );
    const dupCheck = offlineUpdater.validateOfflineZipPackage(dupZip);
    expect(dupCheck.ok).toBe(false);
    expect(dupCheck.error).toMatch(/duplicate path/i);

    // 5. Backward compatibility with existing MY ERP SHOP release/*.zip packages (when present locally/in CI)
    const releaseDir = path.join(ROOT, 'release');
    if (fs.existsSync(releaseDir)) {
      const existingZips = fs
        .readdirSync(releaseDir)
        .filter((f) => f.startsWith('MY-ERP-SHOP-Update-v') && f.endsWith('.zip'));
      for (const zipName of existingZips) {
        const check = offlineUpdater.validateOfflineZipPackage(path.join(releaseDir, zipName));
        expect(check.ok).toBe(true);
      }
    }
  });

  it('PART 4: prevents stale v1.0.3 binary version or stale v1.0.2 cloud release from overriding live v1.0.5 version detection', async () => {
    // 1. electron/updater.cjs respects getEffectiveVersion (live ZIP v1.0.5 over packaged v1.0.3 EXE)
    const logDir = makeTempDir('erp-v105-updater-');
    const mockAuto = new MockAutoUpdater();
    let liveEffectiveVersion = '1.0.5';

    const desktopController = createDesktopUpdater({
      app: {
        getVersion: () => '1.0.3', // older installed EXE
        isPackaged: true,
        getPath: () => logDir,
      },
      getMainWindow: () => null,
      beforeQuitAndInstall: async () => {},
      getEffectiveVersion: () => liveEffectiveVersion,
      autoUpdaterOverride: mockAuto,
      logDir,
    });

    expect(desktopController.getStatus().currentVersion).toBe('1.0.5');

    // Feed advertising older v1.0.4 MUST be ignored as not-available because live effective version is 1.0.5
    mockAuto.checkImpl = async () => {
      mockAuto.emit('checking-for-update');
      mockAuto.emit('update-available', {
        version: '1.0.4',
        files: [{ sha512: 'hash-104', size: 70_000_000 }],
      });
    };
    await desktopController.checkForUpdates();
    expect(desktopController.getStatus().state).toBe('not-available');
    expect(desktopController.getStatus().availableVersion).toBe('');
    expect(desktopController.getStatus().currentVersion).toBe('1.0.5');

    // Feed advertising genuinely newer v1.0.6 MUST be surfaced as available
    mockAuto.checkImpl = async () => {
      mockAuto.emit('checking-for-update');
      mockAuto.emit('update-available', {
        version: '1.0.6',
        files: [{ sha512: 'hash-106', size: 75_000_000 }],
      });
    };
    await desktopController.checkForUpdates();
    expect(desktopController.getStatus().state).toBe('available');
    expect(desktopController.getStatus().availableVersion).toBe('1.0.6');

    // 2. appUpdateService NEVER downgrades live-update version when desktopStatus reports stale 1.0.3
    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      myErpDesktop: {
        isDesktop: true,
        phase: 'production-autoupdate',
        platform: 'win32',
        arch: 'x64',
        versions: { electron: '45.5.0', chrome: '134.0.0', node: '22.0.0' },
        ping: async () => ({ ok: true, timestamp: new Date().toISOString() }),
        getAppInfo: async () => ({
          appName: 'MY ERP SHOP',
          appId: APP_ID,
          version: APP_VERSION,
          buildNumber: APP_BUILD_NUMBER,
          isPackaged: true,
          platform: 'win32',
          arch: 'x64',
        }),
        openExternalUrl: async () => ({ ok: true }),
        updater: {
          getStatus: async () => ({
            state: 'not-available',
            currentVersion: '1.0.3', // stale packaged binary version
            availableVersion: '',
            releaseDate: '',
            releaseNotes: '',
            feedUrl: DEFAULT_UPDATE_FEED_URL,
            progressPercent: 0,
            bytesPerSecond: 0,
            transferredBytes: 0,
            totalBytes: 0,
            lastCheckedAt: new Date().toISOString(),
            downloadedFile: '',
            verifiedSha512: '',
            sha512Verified: false,
            signatureVerified: false,
            integrityMode: 'sha512-unsigned',
            isPackaged: true,
            updaterReady: true,
            errorMessage: '',
            logFilePath: '',
          }),
          checkForUpdates: async () => ({
            ok: true,
            status: {
              state: 'not-available',
              currentVersion: '1.0.3',
              availableVersion: '',
              releaseDate: '',
              releaseNotes: '',
              feedUrl: DEFAULT_UPDATE_FEED_URL,
              progressPercent: 0,
              bytesPerSecond: 0,
              transferredBytes: 0,
              totalBytes: 0,
              lastCheckedAt: new Date().toISOString(),
              downloadedFile: '',
              verifiedSha512: '',
              sha512Verified: false,
              signatureVerified: false,
              integrityMode: 'sha512-unsigned',
              isPackaged: true,
              updaterReady: true,
              errorMessage: '',
              logFilePath: '',
            },
          }),
          downloadUpdate: async () => ({ ok: true }),
          installAndRestart: async () => ({ ok: true }),
          onStatusChange: () => () => {},
          onOpenUpdatesPanel: () => () => {},
          onOfflineProgress: () => () => {},
          getOfflineState: async () => ({
            installedVersion: APP_VERSION,
            buildNumber: APP_BUILD_NUMBER,
            releaseDate: '2026-12-03',
            releaseNotes: `Live v${APP_VERSION} bundle`,
            lastUpdateDate: new Date().toISOString(),
            lastUpdateMethod: 'offline-zip',
            backupStatus: 'ready',
            lastBackupAt: new Date().toISOString(),
            lastBackupPath: 'C:\\Backups\\prev',
            backupCount: 1,
            activeBundleMode: 'live-update',
            existingInstallPath: 'C:\\Program Files\\MY ERP SHOP\\MY ERP SHOP.exe',
            userDataPath: 'C:\\Users\\POS\\AppData\\Roaming\\MY ERP SHOP',
            restartRequired: false,
            history: [],
          }),
          validateOfflineZip: async () => ({ ok: false }),
          installOfflineZip: async () => ({ ok: false }),
          validateOfflineExe: async () => ({ ok: false }),
          installOfflineExe: async () => ({ ok: false }),
          rollbackLastUpdate: async () => ({ ok: false }),
          restartApp: async () => ({ ok: true }),
        },
      },
    };

    await refreshOfflineUpdateState();
    const offlineStaleFeedFetch = (async () =>
      new Response('Not Found', { status: 404 })) as unknown as typeof fetch;
    const snap = await checkForAppUpdates({
      silent: true,
      force: false,
      fetchImpl: offlineStaleFeedFetch,
    });
    expect(snap.currentVersion).toBe(APP_VERSION);

    // 3. Stale v1.0.2 cloud metadata NEVER displays as Latest Available when a newer version is installed
    const summary = resolveUpdateVersionSummary({
      currentVersion: snap.currentVersion,
      availableVersion: snap.availableVersion,
      hasNewerVersion: snap.hasNewerVersion,
      latestRelease: {
        id: 'current',
        version: '1.0.2',
        channel: 'stable',
        status: 'active',
        title: 'MY ERP SHOP v1.0.2',
        releaseNotes: 'Older release',
        feedUrl: DEFAULT_UPDATE_FEED_URL,
        downloadUrl: `${DEFAULT_UPDATE_FEED_URL}/MY-ERP-SHOP-Setup-1.0.2-x64.exe`,
        sha512: 'old',
        fileSizeBytes: 80_000_000,
        mandatory: false,
        signatureRequired: false,
        publisherName: 'MY ERP SHOP',
        minSupportedVersion: '1.0.0',
        publishedBy: 'Admin',
        publishedByRole: 'super_admin',
        publishedAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      desktopStatus: snap.desktopStatus,
    });
    expect(summary.installedVersion).toBe(APP_VERSION);
    expect(summary.latestAvailableVersion).toBe(APP_VERSION);
    expect(summary.hasNewerVersion).toBe(false);
    expect(summary.isCloudReleaseStaleOlder).toBe(true);

    // 4. Verify single-source-of-truth consistency across package.json, version-meta.json, public/manifest.json (and release-metadata.json when present)
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const versionMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'version-meta.json'), 'utf8'));
    const pwaManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8'));
    expect(pkg.version).toBe(APP_VERSION);
    expect(pwaManifest.version).toBe(APP_VERSION);
    expect(versionMeta.buildNumber).toBe(APP_BUILD_NUMBER);
    const releaseMetaPath = path.join(ROOT, 'release', 'release-metadata.json');
    if (fs.existsSync(releaseMetaPath)) {
      const releaseMeta = JSON.parse(fs.readFileSync(releaseMetaPath, 'utf8'));
      expect(releaseMeta.version).toBe(APP_VERSION);
      expect(releaseMeta.buildNumber).toBe(APP_BUILD_NUMBER);
    }

    liveEffectiveVersion = '1.0.6';
    expect(desktopController.getStatus().currentVersion).toBe('1.0.6');
  });
});
