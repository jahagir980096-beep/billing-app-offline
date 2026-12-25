import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  __resetAppUpdateServiceForTests,
  checkForAppUpdates,
  performOneClickDirectUpdate,
  registerActiveBillingGuard,
} from '../appUpdateService';

const ROOT = path.resolve(__dirname, '..', '..', '..');

describe('1-Click Direct Update & Auto-Restart + Login Header Update Control', () => {
  beforeEach(() => {
    __resetAppUpdateServiceForTests();
  });

  afterEach(() => {
    if (typeof globalThis !== 'undefined' && (globalThis as any).window) {
      delete (globalThis as any).window.myErpDesktop;
      if ((globalThis as any).window === globalThis) {
        delete (globalThis as any).window;
      }
    }
    vi.restoreAllMocks();
  });

  it('downloads, SHA-256 verifies, installs Online ZIP, and immediately auto-restarts Desktop app in 1 click', async () => {
    const sha256Hex = 'b'.repeat(64);
    const downloadOnlineZipMock = vi.fn(async () => ({
      ok: true,
      version: '9.9.9',
      buildNumber: '20261223.9999',
      restartRequired: true,
      status: {
        state: 'downloaded' as const,
        availableVersion: '9.9.9',
        updatePackageKind: 'zip' as const,
        sha256Verified: true,
        progressPercent: 100,
      },
    }));
    const installAndRestartMock = vi.fn(async () => ({
      ok: true,
      restartedForZip: true,
      status: { state: 'installing' as const, availableVersion: '9.9.9' },
    }));
    const restartAppMock = vi.fn(async () => ({ ok: true }));

    if (typeof (globalThis as any).window === 'undefined') {
      (globalThis as any).window = globalThis;
    }
    (globalThis as any).window.myErpDesktop = {
      isDesktop: true,
      getAppInfo: vi.fn(async () => ({
        version: '1.10.1',
        buildNumber: '20261223.1101',
        isPackaged: true,
      })),
      updater: {
        getStatus: vi.fn(async () => ({ ok: true, isPackaged: true, currentVersion: '1.10.1' })),
        getOfflineState: vi.fn(async () => null),
        checkForUpdates: vi.fn(async () => ({
          ok: true,
          status: { state: 'available', availableVersion: '9.9.9', currentVersion: '1.10.1' },
        })),
        downloadOnlineZip: downloadOnlineZipMock,
        installAndRestart: installAndRestartMock,
        restartApp: restartAppMock,
        onStatus: () => () => {},
        onStatusChange: () => () => {},
        onOfflineProgress: () => () => {},
      },
    };

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('release-manifest.json')) {
        return new Response(
          JSON.stringify({
            version: '9.9.9',
            buildNumber: '20261223.9999',
            releaseDate: '2026-12-23',
            releaseNotes: 'Direct 1-click update test',
            zipFileName: 'MY-ERP-SHOP-Update-v9.9.9-build-20261223.9999.zip',
            zipDownloadUrl:
              'https://github.com/jahagir980096-beep/MY-ERP/releases/latest/download/MY-ERP-SHOP-Update-v9.9.9-build-20261223.9999.zip',
            zipSha256: sha256Hex,
            zipSizeBytes: 2500000,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    await checkForAppUpdates({ force: true, fetchImpl: mockFetch });
    const res = await performOneClickDirectUpdate({ forceCheck: false });

    expect(res.ok).toBe(true);
    expect(res.action).toBe('downloaded-and-restarting');
    expect(res.version).toBe('9.9.9');
    expect(downloadOnlineZipMock).toHaveBeenCalledTimes(1);
    expect(installAndRestartMock).toHaveBeenCalledTimes(1);
  });

  it('never interrupts active POS billing during 1-click update & restart', async () => {
    const unreg = registerActiveBillingGuard(() => true);
    try {
      const res = await performOneClickDirectUpdate({ forceCheck: false });
      expect(res.ok).toBe(false);
      expect(res.action).toBe('blocked-billing');
      expect(res.blockedByActiveBilling).toBe(true);
    } finally {
      unreg();
    }
  });

  it('renders non-intrusive top-right Update button on LoginScreen and wires 1-click Update & Restart in Banner & Panel', () => {
    const loginSrc = fs.readFileSync(path.join(ROOT, 'src/components/LoginScreen.tsx'), 'utf8');
    const bannerSrc = fs.readFileSync(path.join(ROOT, 'src/components/DesktopUpdateBanner.tsx'), 'utf8');
    const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/DesktopUpdatesPanel.tsx'), 'utf8');

    expect(loginSrc).toContain('login-header-update-btn');
    expect(loginSrc).toContain('login-header-update-popover');
    expect(loginSrc).toContain('performOneClickDirectUpdate');

    expect(bannerSrc).toContain('performOneClickDirectUpdate');
    expect(panelSrc).toContain('performOneClickDirectUpdate');
  });
});
