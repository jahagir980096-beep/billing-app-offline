import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  APP_BUILD_NUMBER,
  APP_RELEASE_DATE,
  APP_VERSION,
} from '../../config/appVersion';
import {
  auditVersionSync,
  computeBuildNumber,
  incrementSemver,
  parseSemver,
  ROOT,
  runTransactionalRelease,
  syncAllVersionFiles,
} from '../../../scripts/version-manager.mjs';

const tempDirs: string[] = [];

function createIsolatedWorkspaceCopy(initialVersion = '1.0.2'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-erp-ver-test-'));
  tempDirs.push(dir);

  fs.mkdirSync(path.join(dir, 'src', 'config'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'electron'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'release'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'package.json'),
    `${JSON.stringify({ name: 'my-erp-shop-test', version: initialVersion }, null, 2)}\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'package-lock.json'),
    `${JSON.stringify(
      {
        name: 'my-erp-shop-test',
        version: initialVersion,
        lockfileVersion: 3,
        packages: {
          '': {
            name: 'my-erp-shop-test',
            version: initialVersion,
          },
        },
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'version-meta.json'),
    `${JSON.stringify(
      {
        buildNumber: '20261201.102',
        releaseDate: '2026-12-01',
        releaseNotes: 'Baseline release',
        channel: 'stable',
        history: [
          {
            version: initialVersion,
            buildNumber: '20261201.102',
            releaseDate: '2026-12-01',
            notes: 'Baseline release',
          },
        ],
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'public', 'manifest.json'),
    `${JSON.stringify({ name: 'MY ERP SHOP', version: initialVersion }, null, 2)}\n`,
    'utf8'
  );

  // Copy real Single-Source-of-Truth files so auditVersionSync checks realistic structure
  fs.copyFileSync(
    path.join(ROOT, 'src', 'config', 'appVersion.ts'),
    path.join(dir, 'src', 'config', 'appVersion.ts')
  );
  fs.copyFileSync(
    path.join(ROOT, 'electron', 'main.cjs'),
    path.join(dir, 'electron', 'main.cjs')
  );
  fs.copyFileSync(
    path.join(ROOT, 'electron', 'offlineUpdater.cjs'),
    path.join(dir, 'electron', 'offlineUpdater.cjs')
  );
  fs.copyFileSync(
    path.join(ROOT, 'electron', 'updater.cjs'),
    path.join(dir, 'electron', 'updater.cjs')
  );
  fs.copyFileSync(
    path.join(ROOT, 'electron', 'electron-builder.yml'),
    path.join(dir, 'electron', 'electron-builder.yml')
  );

  // Seed dummy dist/ + existing older release artifact to confirm old files are NEVER deleted
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><html><body>MY ERP SHOP</body></html>', 'utf8');
  fs.writeFileSync(path.join(dir, 'release', 'MY-ERP-SHOP-Setup-1.0.0-x64.exe'), 'LEGACY_EXE_KEEP', 'utf8');

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('MY ERP SHOP — Centralized Automatic Version Management System', () => {
  it('enforces package.json as Single Source of Truth across all live workspace surfaces', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'version-meta.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'manifest.json'), 'utf8'));

    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_BUILD_NUMBER).toBe(meta.buildNumber);
    expect(APP_RELEASE_DATE).toBe(meta.releaseDate);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[''].version).toBe(pkg.version);
    expect(manifest.version).toBe(pkg.version);
    expect('version' in meta).toBe(false);

    const audit = auditVersionSync(ROOT);
    expect(audit.ok).toBe(true);
    expect(audit.errors).toEqual([]);
    expect(audit.checks.length).toBeGreaterThanOrEqual(8);
  });

  it('never triggers automatic version bumps during normal dev, build, lint, or test commands', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    for (const scriptName of ['dev', 'start', 'build', 'lint', 'test']) {
      const cmd = String(pkg.scripts[scriptName] || '');
      expect(cmd).not.toContain('version-manager');
      expect(cmd).not.toContain('release:patch');
      expect(cmd).not.toContain('release:minor');
      expect(cmd).not.toContain('release:major');
    }
  });

  it('computes semantic increments and deterministic build numbers accurately', () => {
    expect(parseSemver('v1.0.2')).toEqual({ major: 1, minor: 0, patch: 2, normalized: '1.0.2' });
    expect(incrementSemver('1.0.2', 'patch')).toBe('1.0.3');
    expect(incrementSemver('1.0.2', 'minor')).toBe('1.1.0');
    expect(incrementSemver('1.0.2', 'major')).toBe('2.0.0');
    expect(incrementSemver('1.0.2', 'none')).toBe('1.0.2');
    expect(computeBuildNumber('1.0.3', '2026-12-02')).toBe('20261202.103');
    expect(() => parseSemver('1.0')).toThrow(/Invalid semantic version/);
    expect(() => incrementSemver('1.0.2', 'invalid')).toThrow(/Invalid bump type/);
  });

  it('executes a transactional patch release once, syncs every file, preserves legacy artifacts, and packages verified Offline ZIP', () => {
    const workDir = createIsolatedWorkspaceCopy('1.0.2');
    const executedCommands: string[] = [];

    const result = runTransactionalRelease({
      rootDir: workDir,
      bump: 'patch',
      releaseDate: '2026-12-02',
      releaseNotes: 'Automated patch release verification',
      buildZip: true,
      commandRunner: (cmd: string, args: string[]) => {
        executedCommands.push(`${cmd} ${args.join(' ')}`);
      },
    });

    expect(result.ok).toBe(true);
    expect(result.rolledBack).toBe(false);
    expect(result.previousVersion).toBe('1.0.2');
    expect(result.version).toBe('1.0.3');
    expect(result.buildNumber).toBe('20261202.103');
    expect(executedCommands).toEqual(['npx tsc --noEmit', 'npm run build', 'npx vitest run']);

    // Verify all version surfaces are synchronized at 1.0.3
    const audit = auditVersionSync(workDir);
    expect(audit.ok).toBe(true);
    expect(audit.pkgVersion).toBe('1.0.3');

    const pkg = JSON.parse(fs.readFileSync(path.join(workDir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(workDir, 'package-lock.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(workDir, 'public', 'manifest.json'), 'utf8'));
    const meta = JSON.parse(fs.readFileSync(path.join(workDir, 'version-meta.json'), 'utf8'));
    expect(pkg.version).toBe('1.0.3');
    expect(lock.version).toBe('1.0.3');
    expect(lock.packages[''].version).toBe('1.0.3');
    expect(manifest.version).toBe('1.0.3');
    expect(meta.buildNumber).toBe('20261202.103');
    expect(meta.history[0].version).toBe('1.0.3');

    // Verify Offline Update ZIP + release-metadata.json generated AND old EXE untouched
    expect(result.offlineZip).toBeTruthy();
    expect(fs.existsSync(result.offlineZip!.zipPath)).toBe(true);
    expect(fs.existsSync(result.offlineZip!.sha256Path)).toBe(true);
    expect(fs.existsSync(path.join(workDir, 'release', 'MY-ERP-SHOP-Setup-1.0.0-x64.exe'))).toBe(true);

    const releaseMeta = JSON.parse(fs.readFileSync(result.releaseMetadataPath!, 'utf8'));
    expect(releaseMeta.version).toBe('1.0.3');
    expect(releaseMeta.windowsInstallerExpectedFile).toBe('MY-ERP-SHOP-Setup-1.0.3-x64.exe');
  });

  it('automatically rolls back ALL version files if TypeScript, Build, or Vitest fails during release', () => {
    const workDir = createIsolatedWorkspaceCopy('1.0.2');
    const origPkg = fs.readFileSync(path.join(workDir, 'package.json'), 'utf8');
    const origLock = fs.readFileSync(path.join(workDir, 'package-lock.json'), 'utf8');
    const origMeta = fs.readFileSync(path.join(workDir, 'version-meta.json'), 'utf8');
    const origManifest = fs.readFileSync(path.join(workDir, 'public', 'manifest.json'), 'utf8');

    let caughtError: any = null;
    try {
      runTransactionalRelease({
        rootDir: workDir,
        bump: 'patch',
        releaseDate: '2026-12-02',
        buildZip: true,
        commandRunner: (cmd: string, args: string[]) => {
          if (args.includes('vitest')) {
            throw new Error('Simulated test failure');
          }
        },
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeTruthy();
    expect(caughtError.failedStep).toBe('test');
    expect(caughtError.rolledBack).toBe(true);
    expect(caughtError.restoredVersion).toBe('1.0.2');

    // Every single version file must be restored byte-for-byte
    expect(fs.readFileSync(path.join(workDir, 'package.json'), 'utf8')).toBe(origPkg);
    expect(fs.readFileSync(path.join(workDir, 'package-lock.json'), 'utf8')).toBe(origLock);
    expect(fs.readFileSync(path.join(workDir, 'version-meta.json'), 'utf8')).toBe(origMeta);
    expect(fs.readFileSync(path.join(workDir, 'public', 'manifest.json'), 'utf8')).toBe(origManifest);
    expect(fs.existsSync(path.join(workDir, 'release', 'release-metadata.json'))).toBe(false);
  });

  it('blocks concurrent/double version increments when an active release lock exists', () => {
    const workDir = createIsolatedWorkspaceCopy('1.0.2');
    fs.mkdirSync(path.join(workDir, '.erp-backups'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, '.erp-backups', '.release-in-progress.json'),
      JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), startedAtMs: Date.now() }),
      'utf8'
    );

    expect(() =>
      runTransactionalRelease({
        rootDir: workDir,
        bump: 'patch',
        commandRunner: () => {},
      })
    ).toThrow(/Double version increment blocked/);

    // Version must remain untouched
    const pkg = JSON.parse(fs.readFileSync(path.join(workDir, 'package.json'), 'utf8'));
    expect(pkg.version).toBe('1.0.2');
  });

  it('syncAllVersionFiles keeps package-lock, version-meta, and manifest in lockstep', () => {
    const workDir = createIsolatedWorkspaceCopy('1.0.2');
    const synced = syncAllVersionFiles(workDir, {
      version: '1.1.0',
      releaseDate: '2026-12-03',
      releaseNotes: 'Minor feature release',
      appendHistory: true,
    });
    expect(synced.version).toBe('1.1.0');
    expect(synced.buildNumber).toBe('20261203.110');
    expect(auditVersionSync(workDir).ok).toBe(true);
  });

  it('exports MY-ERP-SHOP-v<version>.zip excluding node_modules, caches, and .env secrets', async () => {
    const { exportProjectZip } = await import('../../../scripts/export-project-zip.mjs');
    const workDir = createIsolatedWorkspaceCopy('1.0.3');
    fs.mkdirSync(path.join(workDir, 'node_modules', 'dummy'), { recursive: true });
    fs.writeFileSync(path.join(workDir, 'node_modules', 'dummy', 'index.js'), 'module.exports = 1;', 'utf8');
    fs.writeFileSync(path.join(workDir, '.env'), 'SECRET_KEY=do_not_export', 'utf8');
    fs.writeFileSync(path.join(workDir, '.env.example'), 'PORT=3000\n', 'utf8');

    const exported = exportProjectZip(workDir);
    expect(exported.fileName).toBe('MY-ERP-SHOP-v1.0.3.zip');
    expect(fs.existsSync(exported.zipPath)).toBe(true);
    expect(fs.existsSync(exported.shaPath)).toBe(true);
    expect(exported.includedPaths).toContain('package.json');
    expect(exported.includedPaths).toContain('package-lock.json');
    expect(exported.includedPaths).toContain('version-meta.json');
    expect(exported.includedPaths).toContain('.env.example');
    expect(exported.includedPaths.some((p) => p.includes('node_modules'))).toBe(false);
    expect(exported.includedPaths.some((p) => p === '.env')).toBe(false);
  });
});
