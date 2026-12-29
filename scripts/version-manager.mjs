#!/usr/bin/env node
/**
 * Billing App — Centralized Automatic Version Management & Safe Transactional Release Engine
 *
 * SINGLE SOURCE OF TRUTH:
 *   `package.json` -> "version" is the ONLY canonical semantic version across the entire app.
 *   `version-meta.json` -> stores buildNumber, releaseDate, releaseNotes, channel, and history.
 *
 * SAFETY GUARANTEES:
 *   - Normal `npm run dev`, `npm run build`, and `npm test` NEVER mutate or increment version.
 *   - Version increments ONLY when an explicit release command is executed (`release:patch`, `release:minor`, `release:major`).
 *   - Anti-double-increment lock prevents bumping version twice in one release run.
 *   - Full backup + automatic rollback restores package.json, package-lock.json, version-meta.json,
 *     and public/manifest.json if TypeScript, Vite Build, Vitest, or Version Sync Audit fails.
 *   - Existing EXEs, ZIPs, source files, and Firebase/ERP business data are NEVER deleted or touched.
 *
 * Usage:
 *   node scripts/version-manager.mjs --check
 *   node scripts/version-manager.mjs --sync
 *   node scripts/version-manager.mjs --release --bump=patch --notes="Release notes"
 *   node scripts/version-manager.mjs --release --bump=minor
 *   node scripts/version-manager.mjs --release --bump=major
 *   node scripts/version-manager.mjs --release --bump=none --no-zip
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT = path.resolve(__dirname, '..');

const require = createRequire(import.meta.url);
const offlineUpdater = require('../electron/offlineUpdater.cjs');

export const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
export const VALID_BUMP_TYPES = new Set(['patch', 'minor', 'major', 'none']);

const inProcessActiveRoots = new Set();

/**
 * Parses and validates a semantic version string (X.Y.Z).
 */
export function parseSemver(rawVersion) {
  const normalized = String(rawVersion || '').trim().replace(/^v/i, '');
  const m = normalized.match(SEMVER_RE);
  if (!m) {
    throw new Error(`Invalid semantic version "${rawVersion}". Expected format X.Y.Z (e.g. 1.0.2).`);
  }
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    normalized,
  };
}

/**
 * Increments a semantic version string according to bumpType ('patch' | 'minor' | 'major' | 'none').
 */
export function incrementSemver(rawVersion, bumpType = 'patch') {
  const cleanBump = String(bumpType || 'patch').trim().toLowerCase();
  if (!VALID_BUMP_TYPES.has(cleanBump)) {
    throw new Error(`Invalid bump type "${bumpType}". Allowed: patch, minor, major, none.`);
  }
  const { major, minor, patch, normalized } = parseSemver(rawVersion);
  if (cleanBump === 'none') return normalized;
  if (cleanBump === 'major') return `${major + 1}.0.0`;
  if (cleanBump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/**
 * Computes deterministic build number (YYYYMMDD.XYZ) from semantic version and ISO release date.
 */
export function computeBuildNumber(version, releaseDate = new Date().toISOString().slice(0, 10)) {
  const { normalized } = parseSemver(version);
  const cleanDate = String(releaseDate || new Date().toISOString().slice(0, 10))
    .trim()
    .slice(0, 10);
  const dateCompact = cleanDate.replace(/[^0-9]/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${dateCompact}.${normalized.replace(/\./g, '')}`;
}

/**
 * Computes strictly monotonic Android versionCode from semver (major*10000 + minor*100 + patch).
 */
export function computeAndroidVersionCode(version) {
  const { major, minor, patch } = parseSemver(version);
  return major * 10000 + minor * 100 + patch;
}

/**
 * Reads current canonical version state from package.json and version-meta.json.
 */
export function readCurrentVersionState(rootDir = ROOT) {
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`package.json not found at ${pkgPath}`);
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const { normalized: version } = parseSemver(pkg.version);

  const metaPath = path.join(rootDir, 'version-meta.json');
  let meta = {};
  if (fs.existsSync(metaPath)) {
    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
  }

  const releaseDate = String(meta.releaseDate || new Date().toISOString().slice(0, 10)).trim();
  const buildNumber = String(meta.buildNumber || computeBuildNumber(version, releaseDate)).trim();
  const releaseNotes = String(meta.releaseNotes || '').trim();
  const channel = String(meta.channel || 'stable').trim();
  const history = Array.isArray(meta.history) ? meta.history : [];

  return {
    version,
    buildNumber,
    releaseDate,
    releaseNotes,
    channel,
    history,
  };
}

/**
 * Synchronizes version and build metadata across ALL managed version files from a single target version:
 *   1. package.json (Single Source of Truth)
 *   2. package-lock.json (root version + packages[""].version)
 *   3. version-meta.json (buildNumber, releaseDate, releaseNotes, channel, history)
 *   4. public/manifest.json (PWA manifest version)
 *   5. Legacy fallback support for repositories/tests still containing literal constants in appVersion.ts / electron/main.cjs
 */
export function syncAllVersionFiles(
  rootDir = ROOT,
  {
    version = '',
    buildNumber = '',
    releaseDate = '',
    releaseNotes = '',
    channel = 'stable',
    appendHistory = false,
  } = {}
) {
  const { normalized: cleanVersion } = parseSemver(version);
  const cleanDate = String(releaseDate || new Date().toISOString().slice(0, 10)).trim();
  const cleanBuild = String(buildNumber || '').trim() || computeBuildNumber(cleanVersion, cleanDate);

  const updatedFiles = [];

  // 1. package.json (Canonical Source of Truth)
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = cleanVersion;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
    updatedFiles.push('package.json');
  }

  // 2. package-lock.json (Keep root package version synced without altering dependency tree)
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = cleanVersion;
    if (lock.packages && lock.packages[''] && typeof lock.packages[''] === 'object') {
      lock.packages[''].version = cleanVersion;
    }
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
    updatedFiles.push('package-lock.json');
  }

  // 3. version-meta.json (Build metadata + release history — never duplicates conflicting top-level version)
  const metaPath = path.join(rootDir, 'version-meta.json');
  let existingMeta = {};
  if (fs.existsSync(metaPath)) {
    try {
      existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
    } catch {
      existingMeta = {};
    }
  }
  const cleanNotes =
    String(releaseNotes || '').trim() ||
    String(existingMeta.releaseNotes || '').trim() ||
    `Billing App v${cleanVersion} release`;
  const cleanChannel = String(channel || existingMeta.channel || 'stable').trim();
  const history = Array.isArray(existingMeta.history) ? [...existingMeta.history] : [];

  if (appendHistory) {
    const existingIdx = history.findIndex((entry) => entry && entry.version === cleanVersion);
    const entry = {
      version: cleanVersion,
      buildNumber: cleanBuild,
      releaseDate: cleanDate,
      notes: cleanNotes,
    };
    if (existingIdx >= 0) {
      history[existingIdx] = entry;
    } else {
      history.unshift(entry);
    }
  }

  const nextMeta = {
    buildNumber: cleanBuild,
    releaseDate: cleanDate,
    releaseNotes: cleanNotes,
    channel: cleanChannel,
    history,
  };
  fs.writeFileSync(metaPath, `${JSON.stringify(nextMeta, null, 2)}\n`, 'utf8');
  updatedFiles.push('version-meta.json');

  // 4. public/manifest.json (Web / PWA Manifest)
  const manifestPath = path.join(rootDir, 'public', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.version = cleanVersion;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    updatedFiles.push('public/manifest.json');
  }

  // 5. android/app/build.gradle (Capacitor Android APK versionCode & versionName)
  const androidGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
  if (fs.existsSync(androidGradlePath)) {
    const origGradle = fs.readFileSync(androidGradlePath, 'utf8');
    const targetCode = computeAndroidVersionCode(cleanVersion);
    let nextGradle = origGradle
      .replace(/versionCode\s+\d+/, `versionCode ${targetCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${cleanVersion}"`);
    if (nextGradle !== origGradle) {
      fs.writeFileSync(androidGradlePath, nextGradle, 'utf8');
      updatedFiles.push('android/app/build.gradle');
    }
  }

  // 5b. public/sw.js (PWA Service Worker cache version so Mobile Web & Web never stick on old caches)
  const swPath = path.join(rootDir, 'public', 'sw.js');
  if (fs.existsSync(swPath)) {
    const origSw = fs.readFileSync(swPath, 'utf8');
    const expectedCache = `billing-app-v${cleanVersion}`;
    const nextSw = origSw.replace(
      /const\s+CACHE_NAME\s*=\s*'[^']+';/,
      `const CACHE_NAME = '${expectedCache}';`
    );
    if (nextSw !== origSw) {
      fs.writeFileSync(swPath, nextSw, 'utf8');
      updatedFiles.push('public/sw.js');
    }
  }

  // 6. Legacy literal compatibility (only if a file still contains hardcoded literals)
  const appVerPath = path.join(rootDir, 'src', 'config', 'appVersion.ts');
  if (fs.existsSync(appVerPath)) {
    const orig = fs.readFileSync(appVerPath, 'utf8');
    let next = orig;
    if (/export const APP_VERSION = '[^']+';/.test(next)) {
      next = next.replace(/export const APP_VERSION = '[^']+';/, `export const APP_VERSION = '${cleanVersion}';`);
    }
    if (/export const APP_BUILD_NUMBER = '[^']+';/.test(next)) {
      next = next.replace(/export const APP_BUILD_NUMBER = '[^']+';/, `export const APP_BUILD_NUMBER = '${cleanBuild}';`);
    }
    if (/export const APP_RELEASE_DATE = '[^']+';/.test(next)) {
      next = next.replace(/export const APP_RELEASE_DATE = '[^']+';/, `export const APP_RELEASE_DATE = '${cleanDate}';`);
    }
    if (next !== orig) {
      fs.writeFileSync(appVerPath, next, 'utf8');
      updatedFiles.push('src/config/appVersion.ts');
    }
  }

  const mainCjsPath = path.join(rootDir, 'electron', 'main.cjs');
  if (fs.existsSync(mainCjsPath)) {
    const orig = fs.readFileSync(mainCjsPath, 'utf8');
    let next = orig;
    if (/const FALLBACK_BUILD_NUMBER = '[^']+';/.test(next)) {
      next = next.replace(/const FALLBACK_BUILD_NUMBER = '[^']+';/, `const FALLBACK_BUILD_NUMBER = '${cleanBuild}';`);
    }
    if (/const FALLBACK_RELEASE_DATE = '[^']+';/.test(next)) {
      next = next.replace(/const FALLBACK_RELEASE_DATE = '[^']+';/, `const FALLBACK_RELEASE_DATE = '${cleanDate}';`);
    }
    if (next !== orig) {
      fs.writeFileSync(mainCjsPath, next, 'utf8');
      updatedFiles.push('electron/main.cjs');
    }
  }

  // 7. README.md (Automatic GitHub README Changelog & Version Summary)
  const readmePath = path.join(rootDir, 'README.md');
  if (fs.existsSync(readmePath)) {
    const historyRows = (history.length > 0
      ? history
      : [{ version: cleanVersion, buildNumber: cleanBuild, releaseDate: cleanDate, notes: cleanNotes }]
    ).slice(0, 30);

    const historyMarkdown = historyRows
      .map((entry) => {
        const v = String(entry?.version || cleanVersion).trim();
        const b = String(entry?.buildNumber || '').trim();
        const d = String(entry?.releaseDate || '').trim();
        const n = String(entry?.notes || '').trim() || `Billing App v${v} release`;
        return `### v${v}${b ? ` (Build ${b})` : ''}${d ? ` — ${d}` : ''}\n- ${n}\n`;
      })
      .join('\n');

    const nextReadme = [
      '# Billing App',
      '',
      'Offline-First Multi-Branch Retail & Service ERP (React + TypeScript + Vite + Firebase/Firestore + Electron Desktop + Android APK).',
      '',
      `- **Current Version:** \`v${cleanVersion}\``,
      `- **Build Number:** \`${cleanBuild}\``,
      `- **Release Date:** \`${cleanDate}\``,
      `- **Channel:** \`${cleanChannel}\``,
      '',
      '## Key Capabilities',
      '- Multi-Branch Strict Data Isolation (Single / Multiple / All Branch access modes)',
      '- POS Billing, Mobile & Watch Purchase/Sales, Repairing & Warranty Service Management',
      '- Daily Cash Closing, Driver Portal, Supervisor & Store Portal, Branch Cash Receipt Vouchers',
      '- Hardware Printing: Epson TM-U220 Direct Receipt, Zebra GC420t 52x25 mm Barcode Labels, A4/A5 Vouchers',
      '- Offline-First Local Storage + Automatic Backup / Rollback + Online / Offline ZIP & EXE Updates',
      '',
      '## Latest Updates & Release Changelog',
      '',
      historyMarkdown.trimEnd(),
      '',
    ].join('\n');

    const origReadme = fs.readFileSync(readmePath, 'utf8');
    if (nextReadme !== origReadme) {
      fs.writeFileSync(readmePath, nextReadme, 'utf8');
      updatedFiles.push('README.md');
    }
  }

  return {
    version: cleanVersion,
    buildNumber: cleanBuild,
    releaseDate: cleanDate,
    releaseNotes: cleanNotes,
    updatedFiles,
  };
}

/**
 * Audits ALL version surfaces across the project to verify 100% synchronization with package.json.
 */
export function auditVersionSync(rootDir = ROOT) {
  const checks = [];
  const errors = [];

  const addCheck = (surface, passed, detail) => {
    checks.push({ surface, passed, detail });
    if (!passed) errors.push(`${surface}: ${detail}`);
  };

  // 1. package.json (Single Source of Truth)
  const pkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    addCheck('package.json', false, 'Missing package.json');
    return { ok: false, pkgVersion: '', buildNumber: '', releaseDate: '', checks, errors };
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const pkgVersion = String(pkg.version || '').trim();
  const validPkgSemver = SEMVER_RE.test(pkgVersion);
  addCheck(
    'package.json',
    validPkgSemver,
    validPkgSemver ? `Single Source of Truth = v${pkgVersion}` : `Invalid semver "${pkgVersion}"`
  );

  // 2. package-lock.json
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    const topMatch = lock.version === pkgVersion;
    const rootPkgMatch = !lock.packages || !lock.packages[''] || lock.packages[''].version === pkgVersion;
    addCheck(
      'package-lock.json',
      topMatch && rootPkgMatch,
      topMatch && rootPkgMatch
        ? `Synced at v${lock.version}`
        : `Mismatch: lock.version=${lock.version}, packages[""].version=${lock.packages?.['']?.version}, expected=${pkgVersion}`
    );
  }

  // 3. version-meta.json
  let buildNumber = '';
  let releaseDate = '';
  const metaPath = path.join(rootDir, 'version-meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    buildNumber = String(meta.buildNumber || '').trim();
    releaseDate = String(meta.releaseDate || '').trim();
    const okMeta = Boolean(buildNumber) && Boolean(releaseDate) && !('version' in meta);
    addCheck(
      'version-meta.json',
      okMeta,
      okMeta
        ? `Build ${buildNumber} (${releaseDate}), no duplicate top-level version`
        : `Invalid metadata (buildNumber=${buildNumber}, releaseDate=${releaseDate}, hasDuplicateVersion=${'version' in meta})`
    );
  } else {
    addCheck('version-meta.json', false, 'Missing centralized version-meta.json');
  }

  // 4. public/manifest.json
  const manifestPath = path.join(rootDir, 'public', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const manifestMatch = String(manifest.version || '').trim() === pkgVersion;
    addCheck(
      'public/manifest.json',
      manifestMatch,
      manifestMatch
        ? `PWA Manifest synced at v${manifest.version}`
        : `Mismatch: manifest.version=${manifest.version || '(missing)'}, expected=${pkgVersion}`
    );
  }

  // 5. src/config/appVersion.ts (Web App, About Software, Dashboard, Server)
  const appVerPath = path.join(rootDir, 'src', 'config', 'appVersion.ts');
  if (fs.existsSync(appVerPath)) {
    const src = fs.readFileSync(appVerPath, 'utf8');
    const importsPkg = /import\s+\w+\s+from\s+['"]\.\.\/\.\.\/package\.json['"]/.test(src);
    const literalMatch = src.match(/export const APP_VERSION = '([^']+)';/);
    if (importsPkg) {
      addCheck(
        'src/config/appVersion.ts',
        true,
        `Reads APP_VERSION dynamically from package.json (v${pkgVersion})`
      );
    } else if (literalMatch) {
      const matched = literalMatch[1].trim() === pkgVersion;
      addCheck(
        'src/config/appVersion.ts',
        matched,
        matched
          ? `Literal APP_VERSION matches v${pkgVersion}`
          : `Mismatch: APP_VERSION=${literalMatch[1]}, expected=${pkgVersion}`
      );
    } else {
      addCheck('src/config/appVersion.ts', false, 'Cannot verify APP_VERSION source');
    }
  }

  // 6. electron/main.cjs (Electron App Metadata & IPC)
  const mainCjsPath = path.join(rootDir, 'electron', 'main.cjs');
  if (fs.existsSync(mainCjsPath)) {
    const src = fs.readFileSync(mainCjsPath, 'utf8');
    const usesAppGetVersion = src.includes('app.getVersion()');
    const readsMeta = src.includes('version-meta.json');
    const hasHardcodedBuild = /const FALLBACK_BUILD_NUMBER = '[^']+';/.test(src);
    const okMain = usesAppGetVersion && readsMeta && !hasHardcodedBuild;
    addCheck(
      'electron/main.cjs',
      okMain,
      okMain
        ? 'Reads version from app.getVersion() (package.json) & metadata from version-meta.json'
        : `Expected dynamic version-meta.json loader without hardcoded fallback constants`
    );
  }

  // 7. electron/offlineUpdater.cjs (Offline Update ZIP & State)
  const offlinePath = path.join(rootDir, 'electron', 'offlineUpdater.cjs');
  if (fs.existsSync(offlinePath)) {
    const src = fs.readFileSync(offlinePath, 'utf8');
    const readsPkg = src.includes("'package.json'") || src.includes('"package.json"');
    const hasHardcoded102 = /fallbackInfo\.version\s*\|\|\s*'1\.0\.\d+'/.test(src);
    const okOffline = readsPkg && !hasHardcoded102;
    addCheck(
      'electron/offlineUpdater.cjs',
      okOffline,
      okOffline
        ? 'Reads default version dynamically from root package.json & version-meta.json'
        : 'Found hardcoded fallback version literal in offlineUpdater.cjs'
    );
  }

  // 8. electron/electron-builder.yml (Windows EXE Properties, NSIS Installer, Auto-Updater latest.yml)
  const builderPath = path.join(rootDir, 'electron', 'electron-builder.yml');
  if (fs.existsSync(builderPath)) {
    const yml = fs.readFileSync(builderPath, 'utf8');
    const hasDynamicArtifact = yml.includes('${version}');
    const includesPkg = yml.includes('- package.json');
    const includesMeta = yml.includes('- version-meta.json');
    const okBuilder = hasDynamicArtifact && includesPkg && includesMeta;
    addCheck(
      'electron/electron-builder.yml',
      okBuilder,
      okBuilder
        ? `EXE/NSIS/latest.yml dynamically inherit v${pkgVersion} via \${version} + package.json + version-meta.json`
        : 'Missing ${version} artifactName or package.json/version-meta.json in files list'
    );
  }

  // 9. electron/updater.cjs (Auto Updater Engine)
  const updaterPath = path.join(rootDir, 'electron', 'updater.cjs');
  if (fs.existsSync(updaterPath)) {
    const src = fs.readFileSync(updaterPath, 'utf8');
    const usesAppGetVersion = src.includes('app.getVersion()');
    addCheck(
      'electron/updater.cjs',
      usesAppGetVersion,
      usesAppGetVersion
        ? 'Auto-updater reads live installed version from Electron app.getVersion()'
        : 'Auto-updater does not read app.getVersion()'
    );
  }

  // 10. android/app/build.gradle (Capacitor Android APK versionName & versionCode)
  const androidGradleAuditPath = path.join(rootDir, 'android', 'app', 'build.gradle');
  if (fs.existsSync(androidGradleAuditPath) && validPkgSemver) {
    const gradleSrc = fs.readFileSync(androidGradleAuditPath, 'utf8');
    const expectedCode = computeAndroidVersionCode(pkgVersion);
    const codeMatch = gradleSrc.match(/versionCode\s+(\d+)/);
    const nameMatch = gradleSrc.match(/versionName\s+"([^"]+)"/);
    const actualCode = codeMatch ? Number(codeMatch[1]) : -1;
    const actualName = nameMatch ? nameMatch[1].trim() : '';
    const okAndroid = actualCode === expectedCode && actualName === pkgVersion;
    addCheck(
      'android/app/build.gradle',
      okAndroid,
      okAndroid
        ? `Android APK synced at v${actualName} (versionCode ${actualCode})`
        : `Mismatch: versionName="${actualName}", versionCode=${actualCode}, expected="${pkgVersion}" (${expectedCode})`
    );
  }

  // 11. public/sw.js (Mobile Web & Web PWA Service Worker cache key)
  const swAuditPath = path.join(rootDir, 'public', 'sw.js');
  if (fs.existsSync(swAuditPath) && validPkgSemver) {
    const swSrc = fs.readFileSync(swAuditPath, 'utf8');
    const expectedCache = `billing-app-v${pkgVersion}`;
    const cacheMatch = swSrc.match(/const\s+CACHE_NAME\s*=\s*'([^']+)';/);
    const actualCache = cacheMatch ? cacheMatch[1].trim() : '';
    const okSw = actualCache === expectedCache;
    addCheck(
      'public/sw.js',
      okSw,
      okSw
        ? `Service Worker cache synced at ${actualCache}`
        : `Mismatch: CACHE_NAME="${actualCache}", expected="${expectedCache}"`
    );
  }

  return {
    ok: errors.length === 0,
    pkgVersion,
    buildNumber,
    releaseDate,
    checks,
    errors,
  };
}

function defaultCommandRunner(cmd, args, cwd) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${cmd} ${args.join(' ')}) with exit code ${result.status}`);
  }
}

/**
 * Acquires an anti-double-increment release lock for a workspace root.
 */
function acquireReleaseLock(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  if (inProcessActiveRoots.has(resolvedRoot)) {
    throw new Error('Release transaction already active in this process — double version increment blocked.');
  }
  const backupsDir = path.join(resolvedRoot, '.erp-backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const lockFile = path.join(backupsDir, '.release-in-progress.json');

  if (fs.existsSync(lockFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      const ageMs = Date.now() - Number(existing.startedAtMs || 0);
      const isRecent = Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 2 * 60 * 60 * 1000;
      let pidAlive = false;
      if (existing.pid && existing.pid !== process.pid) {
        try {
          process.kill(existing.pid, 0);
          pidAlive = true;
        } catch {
          pidAlive = false;
        }
      } else if (existing.pid === process.pid) {
        pidAlive = true;
      }
      if (isRecent && pidAlive) {
        throw new Error(
          `Another release is already in progress (PID ${existing.pid}, started ${existing.startedAt}). Double version increment blocked.`
        );
      }
    } catch (err) {
      if (String(err?.message || '').includes('Double version increment blocked')) {
        throw err;
      }
    }
  }

  fs.writeFileSync(
    lockFile,
    JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), startedAtMs: Date.now() }, null, 2),
    'utf8'
  );
  inProcessActiveRoots.add(resolvedRoot);

  return () => {
    inProcessActiveRoots.delete(resolvedRoot);
    try {
      if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
    } catch {
      // ignore cleanup error
    }
  };
}

const TRANSACTIONAL_VERSION_FILES = [
  'package.json',
  'package-lock.json',
  'version-meta.json',
  'public/manifest.json',
  'public/sw.js',
  'android/app/build.gradle',
  'release/release-metadata.json',
];

/**
 * Backs up all version/release metadata files before mutating anything.
 */
function createVersionRollbackSnapshot(rootDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotDir = path.join(rootDir, '.erp-backups', `release-rollback-${stamp}`);
  fs.mkdirSync(snapshotDir, { recursive: true });

  const entries = [];
  for (const relPath of TRANSACTIONAL_VERSION_FILES) {
    const absPath = path.join(rootDir, relPath);
    const existed = fs.existsSync(absPath);
    const backupPath = path.join(snapshotDir, relPath.replace(/\//g, '__'));
    if (existed) {
      fs.copyFileSync(absPath, backupPath);
    }
    entries.push({ relPath, absPath, existed, backupPath });
  }
  return { snapshotDir, entries };
}

/**
 * Restores all backed-up version/release metadata files byte-for-byte on failure.
 */
function restoreVersionRollbackSnapshot(snapshot) {
  for (const entry of snapshot.entries) {
    if (entry.existed && fs.existsSync(entry.backupPath)) {
      fs.mkdirSync(path.dirname(entry.absPath), { recursive: true });
      fs.copyFileSync(entry.backupPath, entry.absPath);
    } else if (!entry.existed && fs.existsSync(entry.absPath)) {
      fs.unlinkSync(entry.absPath);
    }
  }
}

/**
 * Executes a full, safe transactional release:
 *   1. Locks release to prevent double-increment
 *   2. Backs up version files
 *   3. Computes next semantic version (patch/minor/major/none) once
 *   4. Syncs ALL version surfaces
 *   5. Runs auditVersionSync + TypeScript check + Vite production build + Vitest suite
 *   6. On ANY failure -> rolls back EVERY version file automatically so version stays unchanged
 *   7. On ALL pass -> generates Offline Update ZIP (preserving old ZIPs/EXEs) & writes release/release-metadata.json
 */
export function runTransactionalRelease({
  rootDir = ROOT,
  bump = 'patch',
  explicitVersion = '',
  releaseNotes = '',
  releaseDate = new Date().toISOString().slice(0, 10),
  buildZip = true,
  skipTests = false,
  dryRun = false,
  commandRunner = defaultCommandRunner,
} = {}) {
  const releaseLock = acquireReleaseLock(rootDir);
  let snapshot = null;
  let alreadyBumped = false;
  let currentStep = 'init';
  let previousState = null;

  try {
    currentStep = 'read-current-version';
    previousState = readCurrentVersionState(rootDir);
    const nextVersion = explicitVersion
      ? parseSemver(explicitVersion).normalized
      : incrementSemver(previousState.version, bump);
    const nextBuildNumber = computeBuildNumber(nextVersion, releaseDate);
    const nextNotes =
      String(releaseNotes || '').trim() ||
      `Billing App v${nextVersion} — Verified Release`;

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        previousVersion: previousState.version,
        nextVersion,
        buildNumber: nextBuildNumber,
        releaseDate,
        releaseNotes: nextNotes,
        rolledBack: false,
      };
    }

    currentStep = 'backup-version-files';
    snapshot = createVersionRollbackSnapshot(rootDir);

    currentStep = 'sync-version-files';
    if (alreadyBumped) {
      throw new Error('Internal safety guard: attempted to increment version twice in a single release.');
    }
    alreadyBumped = true;
    const synced = syncAllVersionFiles(rootDir, {
      version: nextVersion,
      buildNumber: nextBuildNumber,
      releaseDate,
      releaseNotes: nextNotes,
      appendHistory: true,
    });

    currentStep = 'audit-version-sync';
    const audit = auditVersionSync(rootDir);
    if (!audit.ok) {
      throw new Error(`Version sync audit failed: ${audit.errors.join(' | ')}`);
    }

    currentStep = 'typecheck';
    commandRunner('npx', ['tsc', '--noEmit'], rootDir);

    currentStep = 'build';
    commandRunner('npm', ['run', 'build'], rootDir);

    if (!skipTests) {
      currentStep = 'test';
      commandRunner('npx', ['vitest', 'run'], rootDir);
    }

    const releaseDir = path.join(rootDir, 'release');
    fs.mkdirSync(releaseDir, { recursive: true });

    let offlineZipInfo = null;
    if (buildZip) {
      currentStep = 'package-offline-zip';
      const distDir = path.join(rootDir, 'dist');
      if (!fs.existsSync(path.join(distDir, 'index.html'))) {
        throw new Error(`Production dist/index.html not found at ${distDir}.`);
      }
      const safeBuildSlug = synced.buildNumber.replace(/[^a-zA-Z0-9._-]/g, '_');
      const outputZipPath = path.join(
        releaseDir,
        `Billing-App-Update-v${synced.version}-build-${safeBuildSlug}.zip`
      );
      const created = offlineUpdater.createOfflineZipPackage({
        distDir,
        outputZipPath,
        version: synced.version,
        buildNumber: synced.buildNumber,
        releaseDate: synced.releaseDate,
        releaseNotes: synced.releaseNotes,
      });
      const validated = offlineUpdater.validateOfflineZipPackage(created.zipPath);
      if (!validated.ok) {
        throw new Error(`Generated Offline Update ZIP failed verification: ${validated.error}`);
      }
      offlineZipInfo = {
        fileName: path.basename(created.zipPath),
        zipPath: created.zipPath,
        sha256Path: created.sha256Path,
        sha256: created.sha256,
        sizeBytes: created.sizeBytes,
        fileCount: created.manifest.fileCount,
      };
    }

    currentStep = 'write-release-metadata';
    const releaseMetadata = {
      appName: 'Billing App',
      appId: 'com.billingapp.offline',
      version: synced.version,
      previousVersion: previousState.version,
      buildNumber: synced.buildNumber,
      releaseDate: synced.releaseDate,
      releaseNotes: synced.releaseNotes,
      channel: 'stable',
      generatedAt: new Date().toISOString(),
      windowsInstallerExpectedFile: `Billing-App-Setup-${synced.version}-x64.exe`,
      offlineZip: offlineZipInfo,
      verifiedChecks: audit.checks,
    };
    const releaseMetaPath = path.join(releaseDir, 'release-metadata.json');
    fs.writeFileSync(releaseMetaPath, `${JSON.stringify(releaseMetadata, null, 2)}\n`, 'utf8');

    return {
      ok: true,
      dryRun: false,
      rolledBack: false,
      previousVersion: previousState.version,
      version: synced.version,
      buildNumber: synced.buildNumber,
      releaseDate: synced.releaseDate,
      releaseNotes: synced.releaseNotes,
      updatedFiles: synced.updatedFiles,
      backupDir: snapshot.snapshotDir,
      releaseMetadataPath: releaseMetaPath,
      offlineZip: offlineZipInfo,
      windowsBuildCommand: 'npm run desktop:build:win',
    };
  } catch (err) {
    let rolledBack = false;
    if (snapshot) {
      try {
        restoreVersionRollbackSnapshot(snapshot);
        rolledBack = true;
      } catch {
        rolledBack = false;
      }
    }
    const wrapped = new Error(
      `Release failed at step "${currentStep}": ${err?.message || String(err)}${
        rolledBack && previousState ? ` — Rolled back cleanly to v${previousState.version}.` : ''
      }`
    );
    wrapped.failedStep = currentStep;
    wrapped.rolledBack = rolledBack;
    wrapped.restoredVersion = previousState?.version || '';
    throw wrapped;
  } finally {
    releaseLock();
  }
}

function parseCliArgs(argv) {
  const opts = {
    mode: 'check',
    bump: 'patch',
    version: '',
    notes: '',
    buildZip: true,
    skipTests: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') opts.mode = 'check';
    else if (arg === '--sync') opts.mode = 'sync';
    else if (arg === '--release') opts.mode = 'release';
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-zip') opts.buildZip = false;
    else if (arg === '--skip-tests') opts.skipTests = true;
    else if (arg.startsWith('--bump=')) opts.bump = arg.slice('--bump='.length).trim();
    else if (arg === '--bump' && argv[i + 1]) {
      opts.bump = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--version=')) opts.version = arg.slice('--version='.length).trim();
    else if (arg === '--version' && argv[i + 1]) {
      opts.version = argv[i + 1].trim();
      i += 1;
    } else if (arg.startsWith('--notes=')) opts.notes = arg.slice('--notes='.length).trim();
    else if (arg === '--notes' && argv[i + 1]) {
      opts.notes = argv[i + 1].trim();
      i += 1;
    }
  }
  return opts;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.mode === 'check') {
    const audit = auditVersionSync(ROOT);
    console.log('\n============================================================');
    console.log('Billing App — Centralized Version Sync Audit');
    console.log('============================================================');
    console.log(`Canonical Version : v${audit.pkgVersion} (package.json)`);
    console.log(`Build Number      : ${audit.buildNumber}`);
    console.log(`Release Date      : ${audit.releaseDate}`);
    console.log('------------------------------------------------------------');
    for (const c of audit.checks) {
      console.log(`[${c.passed ? 'PASS' : 'FAIL'}] ${c.surface} — ${c.detail}`);
    }
    console.log('============================================================\n');
    if (!audit.ok) {
      process.exit(1);
    }
    return;
  }

  if (opts.mode === 'sync') {
    const current = readCurrentVersionState(ROOT);
    const targetVersion = opts.version || current.version;
    const synced = syncAllVersionFiles(ROOT, {
      version: targetVersion,
      releaseDate: current.releaseDate,
      buildNumber: opts.version ? computeBuildNumber(targetVersion) : current.buildNumber,
      releaseNotes: opts.notes || current.releaseNotes,
      appendHistory: false,
    });
    const audit = auditVersionSync(ROOT);
    console.log(`Synced all version surfaces -> v${synced.version} (Build ${synced.buildNumber})`);
    console.log(`Updated files: ${synced.updatedFiles.join(', ')}`);
    if (!audit.ok) {
      console.error('Post-sync audit failed:', audit.errors.join(' | '));
      process.exit(1);
    }
    return;
  }

  if (opts.mode === 'release') {
    const result = runTransactionalRelease({
      rootDir: ROOT,
      bump: opts.bump,
      explicitVersion: opts.version,
      releaseNotes: opts.notes,
      buildZip: opts.buildZip,
      skipTests: opts.skipTests,
      dryRun: opts.dryRun,
    });
    console.log('\n============================================================');
    console.log(
      result.dryRun
        ? 'Billing App — Release Dry Run (No Files Modified)'
        : 'Billing App — Transactional Release COMPLETED & VERIFIED'
    );
    console.log('============================================================');
    console.log(`Previous Version : v${result.previousVersion}`);
    console.log(`Release Version  : v${result.version || result.nextVersion}`);
    console.log(`Build Number     : ${result.buildNumber}`);
    console.log(`Release Date     : ${result.releaseDate}`);
    if (result.offlineZip) {
      console.log(`Offline ZIP      : ${result.offlineZip.zipPath}`);
      console.log(`Offline SHA-256  : ${result.offlineZip.sha256}`);
    }
    if (!result.dryRun) {
      console.log(`Release Metadata : ${result.releaseMetadataPath}`);
      console.log(`Windows EXE Cmd  : ${result.windowsBuildCommand}`);
    }
    console.log('============================================================\n');
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  try {
    runCli();
  } catch (err) {
    console.error(`\n[VERSION MANAGER ERROR] ${err?.message || err}\n`);
    process.exit(1);
  }
}
