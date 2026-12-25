import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  auditVersionSync,
  computeAndroidVersionCode,
  readCurrentVersionState,
  syncAllVersionFiles,
} from '../../../scripts/version-manager.mjs';
import {
  __resetAppUpdateServiceForTests,
  fetchHostedUpdateManifest,
} from '../appUpdateService';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Android APK readiness & unified Web/PC/Android version sync', () => {
  beforeEach(() => {
    __resetAppUpdateServiceForTests();
  });

  it('configures Capacitor Android shell cleanly without touching PC Electron appId or web design', () => {
    const capConfig = fs.readFileSync(path.join(ROOT, 'capacitor.config.ts'), 'utf8');
    expect(capConfig).toContain("appId: 'com.myshoperp.app'");
    expect(capConfig).toContain("appName: 'MY ERP SHOP'");
    expect(capConfig).toContain("webDir: 'dist'");
    expect(capConfig).toContain("androidScheme: 'https'");

    const stringsXml = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
      'utf8'
    );
    expect(stringsXml).toContain('MY ERP SHOP');
    expect(stringsXml).toContain('com.myshoperp.app');

    const manifestXml = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf8'
    );
    expect(manifestXml).toContain('android:usesCleartextTraffic="false"');
    expect(manifestXml).toContain('android.permission.INTERNET');
    expect(manifestXml).toContain('android.permission.ACCESS_NETWORK_STATE');
    expect(manifestXml).toContain('android.permission.CAMERA');

    const bgColorXml = fs.readFileSync(
      path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values', 'ic_launcher_background.xml'),
      'utf8'
    );
    expect(bgColorXml).toContain('#0F172A');

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('Capacitor');
    expect(indexHtml).toContain('isNativePlatform');
  });

  it('has all 15 adaptive/legacy Android launcher icons generated under android mipmap directories', () => {
    const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
    const files = ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png'];
    for (const d of densities) {
      for (const f of files) {
        const iconPath = path.join(ROOT, 'android', 'app', 'src', 'main', 'res', `mipmap-${d}`, f);
        expect(fs.existsSync(iconPath), `Missing icon: ${iconPath}`).toBe(true);
        expect(fs.statSync(iconPath).size).toBeGreaterThan(500);
      }
    }
  });

  it('keeps Web, PC Desktop, and Android Gradle versions 100% synchronized from package.json', () => {
    const state = readCurrentVersionState(ROOT);
    const audit = auditVersionSync(ROOT);
    expect(audit.ok, `Version audit errors: ${audit.errors.join(' | ')}`).toBe(true);

    const androidCheck = audit.checks.find((c) => c.surface === 'android/app/build.gradle');
    expect(androidCheck?.passed).toBe(true);
    expect(androidCheck?.detail).toContain(`v${state.version}`);
    expect(androidCheck?.detail).toContain(`versionCode ${computeAndroidVersionCode(state.version)}`);

    const tmpRoot = fs.mkdtempSync(path.join('/tmp', 'erp-unified-ver-'));
    fs.mkdirSync(path.join(tmpRoot, 'public'), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, 'android', 'app'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(tmpRoot, 'package.json'));
    fs.copyFileSync(path.join(ROOT, 'public', 'manifest.json'), path.join(tmpRoot, 'public', 'manifest.json'));
    fs.copyFileSync(path.join(ROOT, 'android', 'app', 'build.gradle'), path.join(tmpRoot, 'android', 'app', 'build.gradle'));

    try {
      const synced = syncAllVersionFiles(tmpRoot, {
        version: '1.2.3',
        releaseDate: '2026-12-22',
        releaseNotes: 'Unified 3-platform test',
        appendHistory: true,
      });
      expect(synced.updatedFiles).toContain('package.json');
      expect(synced.updatedFiles).toContain('public/manifest.json');
      expect(synced.updatedFiles).toContain('android/app/build.gradle');

      const gradleAfter = fs.readFileSync(path.join(tmpRoot, 'android', 'app', 'build.gradle'), 'utf8');
      expect(gradleAfter).toContain('versionCode 10203');
      expect(gradleAfter).toContain('versionName "1.2.3"');
      expect(auditVersionSync(tmpRoot).ok).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('uses CORS-safe GitHub Releases REST API fallback for Web & Android when browser direct download redirects fail', async () => {
    const shaHex = 'a'.repeat(64);
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.github.com/repos/jahagir980096-beep/MY-ERP/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.0.26',
            name: 'MY ERP SHOP v1.0.26 (Build 20261222.1026)',
            body: 'Unified Web, PC, and Android APK release',
            published_at: '2026-12-22T12:00:00Z',
            html_url: 'https://github.com/jahagir980096-beep/MY-ERP/releases/tag/v1.0.26',
            assets: [
              {
                name: 'MY-ERP-SHOP-Setup-1.0.26-x64.exe',
                browser_download_url:
                  'https://github.com/jahagir980096-beep/MY-ERP/releases/download/v1.0.26/MY-ERP-SHOP-Setup-1.0.26-x64.exe',
                size: 85000000,
              },
              {
                name: 'MY-ERP-SHOP-Update-v1.0.26-build-20261222.1026.zip',
                browser_download_url:
                  'https://github.com/jahagir980096-beep/MY-ERP/releases/download/v1.0.26/MY-ERP-SHOP-Update-v1.0.26-build-20261222.1026.zip',
                size: 3200000,
                digest: `sha256:${shaHex}`,
              },
              {
                name: 'MY-ERP-SHOP-v1.0.26.apk',
                browser_download_url:
                  'https://github.com/jahagir980096-beep/MY-ERP/releases/download/v1.0.26/MY-ERP-SHOP-v1.0.26.apk',
                size: 9500000,
                digest: `sha256:${shaHex}`,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new TypeError('Failed to fetch (simulated browser CORS redirect block)');
    }) as unknown as typeof fetch;

    const result = await fetchHostedUpdateManifest(
      'https://github.com/jahagir980096-beep/MY-ERP/releases/latest/download',
      mockFetch
    );

    expect(result.ok).toBe(true);
    expect(result.release?.version).toBe('1.0.26');
    expect(result.onlineZip?.fileName).toBe('MY-ERP-SHOP-Update-v1.0.26-build-20261222.1026.zip');
    expect(result.onlineZip?.sha256).toBe(shaHex);
    expect(result.androidApk?.fileName).toBe('MY-ERP-SHOP-v1.0.26.apk');
    expect(result.androidApk?.downloadUrl).toContain('MY-ERP-SHOP-v1.0.26.apk');
    expect(result.androidApk?.sha256).toBe(shaHex);
  });

  it('builds & publishes Windows EXE, Offline ZIP, and Android APK together on the exact same version in CI', () => {
    const workflow = fs.readFileSync(
      path.join(ROOT, '.github', 'workflows', 'publish-github-release.yml'),
      'utf8'
    );
    expect(workflow).toContain('actions/setup-java@v4');
    expect(workflow).toContain('npm run android:icons');
    expect(workflow).toContain('npx cap sync android');
    expect(workflow).toContain('./gradlew assembleRelease');
    expect(workflow).toContain('MY-ERP-SHOP-v${VERSION}.apk');
    expect(workflow).toContain('android/app/build.gradle');
    expect(workflow).toContain('apkDownloadUrl');
    expect(workflow).toContain('[skip ci]');
  });
});
