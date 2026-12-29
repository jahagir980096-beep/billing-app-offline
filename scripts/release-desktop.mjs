#!/usr/bin/env node
/**
 * Billing App — Automated Desktop Release Builder, Verifier & Firebase Hosting Stager
 *
 * Usage (on your Windows build machine):
 *   node scripts/release-desktop.mjs --version 1.0.2
 *   node scripts/release-desktop.mjs --version 1.0.2 --deploy
 *   node scripts/release-desktop.mjs --verify-only
 *   node scripts/release-desktop.mjs --check-hosting
 *   node scripts/release-desktop.mjs --verify-live
 *
 * What this script does:
 * 1. Validates strict semantic version (X.Y.Z)
 * 2. Syncs version into package.json and src/config/appVersion.ts
 * 3. Runs `npm run build` and `electron-builder` using Windows Node 20.12+ safe execution (no EINVAL)
 * 4. Verifies `release/latest.yml`, `.exe`, and `.blockmap`, recomputes SHA-512 base64, and asserts exact match
 * 5. Stages `latest.yml`, `.exe`, `.blockmap`, and `release-manifest.json` into `firebase-updates/updates/`
 *    WITHOUT deleting any previous versions/installers
 * 6. Runs read-only Firebase Hosting auth & IAM permission preflight before deploying — NEVER force-deploys
 *    and NEVER creates or modifies Firebase projects or billing settings automatically
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const offlineUpdater = require('../electron/offlineUpdater.cjs');

const ROOT = process.cwd();
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const PROJECT_ID_RE = /^[a-z0-9][a-z0-9-]{4,62}$/;
const ALLOWED_COMMANDS = new Set(['npm', 'npx', 'firebase', 'electron-builder', 'node']);
const UNSAFE_WIN_ARG_RE = /[\r\n\0&|<>%^;`"']/;
const DEFAULT_FEED_URL = 'https://github.com/jahagir980096-beep/billing-app-offline/releases/latest/download';
const DEFAULT_PROJECT_ID = '';
const PRODUCTION_MIN_INSTALLER_BYTES = 5 * 1024 * 1024; // 5 MB sanity floor to catch broken/stub .exe builds

export function parseArgs(argv) {
  let version = '';
  let deploy = false;
  let skipBuild = false;
  let verifyOnly = false;
  let checkHosting = false;
  let verifyLive = false;
  let packageZip = false;
  let generateLatestYml = false;
  let buildNumber = '';
  let releaseNotes = '';
  let projectId = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version' && argv[i + 1]) {
      version = String(argv[i + 1]).trim().replace(/^v/i, '');
      i += 1;
    } else if (arg.startsWith('--version=')) {
      version = arg.slice('--version='.length).trim().replace(/^v/i, '');
    } else if (arg === '--build-number' && argv[i + 1]) {
      buildNumber = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith('--build-number=')) {
      buildNumber = arg.slice('--build-number='.length).trim();
    } else if (arg === '--notes' && argv[i + 1]) {
      releaseNotes = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith('--notes=')) {
      releaseNotes = arg.slice('--notes='.length).trim();
    } else if (arg === '--project' && argv[i + 1]) {
      projectId = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith('--project=')) {
      projectId = arg.slice('--project='.length).trim();
    } else if (arg === '--deploy') {
      deploy = true;
    } else if (arg === '--skip-build') {
      skipBuild = true;
    } else if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--check-hosting') {
      checkHosting = true;
    } else if (arg === '--verify-live') {
      verifyLive = true;
    } else if (arg === '--package-zip') {
      packageZip = true;
    } else if (arg === '--generate-latest-yml') {
      generateLatestYml = true;
    }
  }
  return {
    version,
    deploy,
    skipBuild,
    verifyOnly,
    checkHosting,
    verifyLive,
    packageZip,
    generateLatestYml,
    buildNumber,
    releaseNotes,
    projectId,
  };
}

/**
 * Safely quotes a single argument for cmd.exe /d /s /c on Windows while rejecting shell metacharacters.
 */
export function quoteWindowsArg(arg) {
  const str = String(arg);
  if (UNSAFE_WIN_ARG_RE.test(str)) {
    throw new Error(`Unsafe character in Windows command argument: "${str}"`);
  }
  if (!str || /[\s\t]/.test(str)) {
    return `"${str}"`;
  }
  return str;
}

/**
 * Builds a Node.js >= 20.12.0 (CVE-2024-27980) safe spawn specification.
 * Never passes `.cmd` directly to spawnSync(..., { shell: false }), eliminating Windows EINVAL errors.
 */
export function buildPlatformCommand(cmd, args = [], options = {}) {
  if (!ALLOWED_COMMANDS.has(cmd)) {
    throw new Error(`Disallowed release command: "${cmd}"`);
  }

  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const execPath = options.execPath || process.execPath;
  const rootDir = options.rootDir || ROOT;
  const existsSync = options.existsSync || fs.existsSync;
  const isWin = platform === 'win32';

  // Prefer direct Node execution for npm when invoked via `npm run ...` (zero cmd.exe / zero EINVAL)
  if (cmd === 'npm' && env.npm_execpath && /\.(c|m)?js$/i.test(env.npm_execpath) && existsSync(env.npm_execpath)) {
    return {
      executable: execPath,
      args: [env.npm_execpath, ...args],
      spawnOptions: { shell: false },
      display: `npm ${args.join(' ')}`,
    };
  }

  // Prefer direct Node execution for local electron-builder CLI (zero npx.cmd / zero EINVAL)
  if (cmd === 'electron-builder') {
    const candidates = [
      path.join(rootDir, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js'),
      path.join(rootDir, 'node_modules', 'electron-builder', 'cli.js'),
    ];
    const localCli = candidates.find((candidate) => existsSync(candidate));
    if (localCli) {
      return {
        executable: execPath,
        args: [localCli, ...args],
        spawnOptions: { shell: false },
        display: `electron-builder ${args.join(' ')}`,
      };
    }
  }

  if (isWin) {
    const comspec = env.ComSpec || env.COMSPEC || 'cmd.exe';
    const baseExec =
      cmd === 'npm' || cmd === 'npx' || cmd === 'firebase' || cmd === 'electron-builder'
        ? `${cmd}.cmd`
        : cmd;
    const commandLine = [baseExec, ...args.map(quoteWindowsArg)].join(' ');
    return {
      executable: comspec,
      args: ['/d', '/s', '/c', commandLine],
      spawnOptions: {
        shell: false,
        windowsVerbatimArguments: true,
      },
      display: `${baseExec} ${args.join(' ')}`,
    };
  }

  return {
    executable: cmd,
    args,
    spawnOptions: { shell: false },
    display: `${cmd} ${args.join(' ')}`,
  };
}

function executeCommand(cmd, args, { capture = false } = {}) {
  const spec = buildPlatformCommand(cmd, args);
  if (!capture) {
    console.log(`\n> ${spec.display}`);
  }
  const res = spawnSync(spec.executable, spec.args, {
    cwd: ROOT,
    stdio: capture ? 'pipe' : 'inherit',
    encoding: capture ? 'utf8' : undefined,
    ...spec.spawnOptions,
  });
  return {
    spec,
    status: res.status ?? 1,
    error: res.error || null,
    stdout: typeof res.stdout === 'string' ? res.stdout : '',
    stderr: typeof res.stderr === 'string' ? res.stderr : '',
  };
}

function hasCommand(cmd) {
  const res = executeCommand(cmd, ['--version'], { capture: true });
  return !res.error && res.status === 0;
}

function runCommand(cmd, args) {
  const res = executeCommand(cmd, args, { capture: false });
  if (res.error) {
    throw new Error(`Failed to execute "${res.spec.display}": ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`Command failed with exit code ${res.status}: ${res.spec.display}`);
  }
}

export function readConfiguredFirebaseProjectId(rootDir = ROOT) {
  const configPath = path.join(rootDir, 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const pid = String(cfg.projectId || '').trim();
      if (pid && PROJECT_ID_RE.test(pid)) {
        return pid;
      }
    } catch {
      // Fall through to default
    }
  }
  return DEFAULT_PROJECT_ID;
}

export function resolveFeedUrlForProject(projectId) {
  const cleanId = String(projectId || '').trim();
  if (!cleanId || cleanId === DEFAULT_PROJECT_ID) {
    return DEFAULT_FEED_URL;
  }
  return `https://${cleanId}.web.app/updates`;
}

/**
 * Classifies Firebase Hosting auth / 403 / IAM permission errors honestly without guessing or force-deploying.
 */
export function diagnoseFirebaseHostingError(outputText, projectId = DEFAULT_PROJECT_ID) {
  const text = String(outputText || '');
  if (/No authorized accounts|Failed to authenticate|not logged in|run "?firebase login"?/i.test(text)) {
    return {
      code: 'NOT_LOGGED_IN',
      isPermissionError: false,
      summary: 'Firebase CLI is not logged in on this computer.',
      remediation:
        'Run `firebase login` with your authorized Google account first, then re-run `--check-hosting`.',
    };
  }
  if (
    /403|PERMISSION_DENIED|firebasehosting\.versions\.create|firebasehosting\.sites|caller does not have permission|not authorized to access|not listed in your Firebase projects/i.test(
      text
    )
  ) {
    return {
      code: 'HOSTING_403_PERMISSION_DENIED',
      isPermissionError: true,
      summary: `HTTP 403 / Permission Denied for Firebase Hosting on project "${projectId}" (missing firebasehosting.versions.create / Firebase Hosting Admin role).`,
      remediation: [
        `Project "${projectId}" is managed as a Google AI Studio Starter-Tier project where your personal Gmail account does not have Firebase Hosting Admin IAM permission.`,
        'No files were deleted and no Firebase project or billing settings were modified.',
        'Your verified local release files (latest.yml, .exe, .blockmap) remain safely staged in firebase-updates/updates/.',
        'To enable Hosting deploy, either grant Firebase Hosting Admin IAM role on this project (requires project ownership/upgrade in Google Cloud Console) OR choose a user-owned Firebase Hosting project explicitly.',
      ].join(' '),
    };
  }
  if (/Hosting site.*not found|404/i.test(text)) {
    return {
      code: 'HOSTING_SITE_NOT_FOUND',
      isPermissionError: false,
      summary: `Firebase Hosting site is not initialized or not found on project "${projectId}".`,
      remediation:
        'Verify Firebase Hosting is enabled for the target project in Firebase Console before deploying.',
    };
  }
  return {
    code: 'HOSTING_CHECK_FAILED',
    isPermissionError: false,
    summary: `Firebase Hosting check failed for project "${projectId}".`,
    remediation: text.trim().slice(0, 400) || 'Run `firebase login` and check network connectivity.',
  };
}

function getFirebaseRunner() {
  if (hasCommand('firebase')) {
    return { cmd: 'firebase', prefixArgs: [] };
  }
  return { cmd: 'npx', prefixArgs: ['--yes', 'firebase-tools'] };
}

/**
 * Read-only preflight that checks Firebase CLI auth and Hosting IAM permissions BEFORE attempting deploy.
 * Never creates projects, never modifies billing/config, and never force-deploys.
 */
export function checkFirebaseHostingPermission(projectId) {
  const runner = getFirebaseRunner();
  const hasEnvAuth =
    Boolean(process.env.FIREBASE_TOKEN && process.env.FIREBASE_TOKEN.trim()) ||
    Boolean(
      process.env.GOOGLE_APPLICATION_CREDENTIALS &&
        fs.existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)
    );

  // 1. Check CLI login state (skip login:list when non-interactive env token or service account is set)
  if (!hasEnvAuth) {
    const loginRes = executeCommand(runner.cmd, [...runner.prefixArgs, 'login:list'], { capture: true });
    const loginOutput = `${loginRes.stdout}\n${loginRes.stderr}`;
    if (loginRes.error || loginRes.status !== 0 || /No authorized accounts/i.test(loginOutput)) {
      return {
        ok: false,
        projectId,
        diagnosis: diagnoseFirebaseHostingError(loginOutput || loginRes.error?.message || 'not logged in', projectId),
      };
    }
  }

  // 2. Check whether target project is accessible in this Firebase CLI account
  const projectsRes = executeCommand(
    runner.cmd,
    [...runner.prefixArgs, 'projects:list', '--non-interactive', '--json'],
    {
      capture: true,
    }
  );
  const projectsOutput = `${projectsRes.stdout}\n${projectsRes.stderr}`;
  if (projectsRes.error || projectsRes.status !== 0) {
    return {
      ok: false,
      projectId,
      diagnosis: diagnoseFirebaseHostingError(projectsOutput || projectsRes.error?.message || '', projectId),
    };
  }

  try {
    const parsed = JSON.parse(projectsRes.stdout || '{}');
    const list = Array.isArray(parsed.result) ? parsed.result : [];
    const found = list.some((p) => p && (p.projectId === projectId || p.project === projectId));
    if (!found) {
      return {
        ok: false,
        projectId,
        diagnosis: diagnoseFirebaseHostingError(
          `Project "${projectId}" is not listed in your Firebase projects (HTTP 403 / no IAM access).`,
          projectId
        ),
      };
    }
  } catch {
    // Continue to hosting:sites:list check if JSON output had CLI banners
  }

  // 3. Check Hosting sites read permission on target project
  const sitesRes = executeCommand(
    runner.cmd,
    [...runner.prefixArgs, 'hosting:sites:list', '--project', projectId, '--json'],
    { capture: true }
  );
  const sitesOutput = `${sitesRes.stdout}\n${sitesRes.stderr}`;
  if (sitesRes.error || sitesRes.status !== 0) {
    return {
      ok: false,
      projectId,
      diagnosis: diagnoseFirebaseHostingError(sitesOutput || sitesRes.error?.message || '', projectId),
    };
  }

  return {
    ok: true,
    projectId,
    runner,
    diagnosis: {
      code: 'OK',
      isPermissionError: false,
      summary: `Firebase CLI authenticated with Hosting access to project "${projectId}".`,
      remediation: '',
    },
  };
}

export function parseLatestYml(content) {
  const sha512Match = content.match(/^sha512:\s*([^\r\n]+)/m);
  const fileSha512Match = content.match(/^\s+sha512:\s*([^\r\n]+)/m);
  const pathMatch = content.match(/^path:\s*([^\r\n]+)/m);
  const sizeMatch = content.match(/^\s*size:\s*(\d+)/m);
  const versionMatch = content.match(/^version:\s*([^\r\n]+)/m);
  const releaseDateMatch = content.match(/^releaseDate:\s*([^\r\n]+)/m);
  const topSha512 = sha512Match ? sha512Match[1].trim().replace(/^['"]|['"]$/g, '') : '';
  const nestedSha512 = fileSha512Match ? fileSha512Match[1].trim().replace(/^['"]|['"]$/g, '') : '';
  return {
    version: versionMatch ? versionMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
    fileName: pathMatch ? pathMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
    sha512: topSha512 || nestedSha512,
    fileEntrySha512: nestedSha512 || topSha512,
    sizeBytes: sizeMatch ? Number.parseInt(sizeMatch[1], 10) : 0,
    releaseDate: releaseDateMatch ? releaseDateMatch[1].trim().replace(/^['"]|['"]$/g, '') : '',
  };
}

export function computeFileSha512Base64(filePath) {
  const hash = crypto.createHash('sha512');
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  let sizeBytes = 0;
  const fd = fs.openSync(filePath, 'r');
  try {
    while (true) {
      const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead <= 0) break;
      hash.update(chunk.subarray(0, bytesRead));
      sizeBytes += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }
  return {
    sha512: hash.digest('base64'),
    sizeBytes,
  };
}

/**
 * Generates an `electron-updater`-compliant `latest.yml` manifest with verified
 * base64 SHA-512 checksum and exact byte size from an existing Windows NSIS `.exe` installer.
 * @param {string} exePath
 * @param {string} version
 * @param {{ outputDir?: string, releaseDate?: string }} [options]
 */
export function generateLatestYmlFromInstaller(exePath, version, options = {}) {
  const cleanVersion = String(version || '').trim().replace(/^v/i, '');
  if (!SEMVER_RE.test(cleanVersion)) {
    throw new Error(`Invalid semantic version for latest.yml: "${version}"`);
  }
  const absExe = path.resolve(exePath);
  if (!fs.existsSync(absExe)) {
    throw new Error(`Windows installer not found at ${absExe}`);
  }
  const fileName = path.basename(absExe);
  if (!fileName.toLowerCase().endsWith('.exe')) {
    throw new Error(`Expected a Windows .exe installer, received "${fileName}"`);
  }
  const { sha512, sizeBytes } = computeFileSha512Base64(absExe);
  const releaseDate = String(options.releaseDate || new Date().toISOString()).trim();
  const content = [
    `version: ${cleanVersion}`,
    'files:',
    `  - url: ${fileName}`,
    `    sha512: ${sha512}`,
    `    size: ${sizeBytes}`,
    `path: ${fileName}`,
    `sha512: ${sha512}`,
    `releaseDate: '${releaseDate}'`,
    '',
  ].join('\n');

  const outDir = options.outputDir ? path.resolve(options.outputDir) : path.dirname(absExe);
  fs.mkdirSync(outDir, { recursive: true });
  const latestYmlPath = path.join(outDir, 'latest.yml');
  fs.writeFileSync(latestYmlPath, content, 'utf8');

  return {
    latestYmlPath,
    fileName,
    version: cleanVersion,
    sha512,
    sizeBytes,
    releaseDate,
    content,
  };
}

/**
 * Synchronizes version, buildNumber, and releaseDate cleanly across package.json,
 * src/config/appVersion.ts, and electron/main.cjs so Electron EXE & Offline ZIP
 * builds never drift out of sync.
 */
export function syncVersionMetadataFiles(rootDir, { version, buildNumber = '', releaseDate = '', releaseNotes = '' }) {
  const cleanVersion = String(version || '').trim().replace(/^v/i, '');
  if (!SEMVER_RE.test(cleanVersion)) {
    throw new Error(`Invalid semantic version: "${version}"`);
  }
  const cleanDate = String(releaseDate || new Date().toISOString().slice(0, 10)).trim();
  const cleanBuild =
    String(buildNumber || '').trim() ||
    `${cleanDate.replace(/-/g, '')}.${cleanVersion.replace(/\./g, '')}`;

  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = cleanVersion;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  }

  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.version = cleanVersion;
    if (lock.packages && lock.packages[''] && typeof lock.packages[''] === 'object') {
      lock.packages[''].version = cleanVersion;
    }
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
  }

  const metaPath = path.join(rootDir, 'version-meta.json');
  if (fs.existsSync(metaPath)) {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
    meta.buildNumber = cleanBuild;
    meta.releaseDate = cleanDate;
    if (releaseNotes) meta.releaseNotes = String(releaseNotes).trim();
    fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
  }

  const manifestPath = path.join(rootDir, 'public', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.version = cleanVersion;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  // Backward-compatible support for legacy hardcoded literals if present
  const appVerPath = path.join(rootDir, 'src', 'config', 'appVersion.ts');
  if (fs.existsSync(appVerPath)) {
    const orig = fs.readFileSync(appVerPath, 'utf8');
    let src = orig;
    src = src.replace(/export const APP_VERSION = '[^']+';/, `export const APP_VERSION = '${cleanVersion}';`);
    src = src.replace(
      /export const APP_BUILD_NUMBER = '[^']+';/,
      `export const APP_BUILD_NUMBER = '${cleanBuild}';`
    );
    src = src.replace(
      /export const APP_RELEASE_DATE = '[^']+';/,
      `export const APP_RELEASE_DATE = '${cleanDate}';`
    );
    if (src !== orig) {
      fs.writeFileSync(appVerPath, src, 'utf8');
    }
  }

  const mainCjsPath = path.join(rootDir, 'electron', 'main.cjs');
  if (fs.existsSync(mainCjsPath)) {
    const orig = fs.readFileSync(mainCjsPath, 'utf8');
    let mainSrc = orig;
    mainSrc = mainSrc.replace(
      /const FALLBACK_BUILD_NUMBER = '[^']+';/,
      `const FALLBACK_BUILD_NUMBER = '${cleanBuild}';`
    );
    mainSrc = mainSrc.replace(
      /const FALLBACK_RELEASE_DATE = '[^']+';/,
      `const FALLBACK_RELEASE_DATE = '${cleanDate}';`
    );
    if (mainSrc !== orig) {
      fs.writeFileSync(mainCjsPath, mainSrc, 'utf8');
    }
  }

  return { version: cleanVersion, buildNumber: cleanBuild, releaseDate: cleanDate };
}

export function checkVersionSync(rootDir = ROOT) {
  const pkgPath = path.join(rootDir, 'package.json');
  const appVerPath = path.join(rootDir, 'src', 'config', 'appVersion.ts');

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const pkgVersion = String(pkg.version || '').trim();

  if (!SEMVER_RE.test(pkgVersion)) {
    throw new Error(`Invalid package.json version: "${pkgVersion}". Expected X.Y.Z.`);
  }

  let appVersion = pkgVersion;
  if (fs.existsSync(appVerPath)) {
    const src = fs.readFileSync(appVerPath, 'utf8');
    const importsPkg = /import\s+\w+\s+from\s+['"]\.\.\/\.\.\/package\.json['"]/.test(src);
    if (importsPkg) {
      appVersion = pkgVersion;
    } else {
      const m = src.match(/export const APP_VERSION = '([^']+)';/);
      appVersion = m ? m[1].trim() : '';
    }
  }

  if (appVersion && appVersion !== pkgVersion) {
    throw new Error(
      `Version mismatch: package.json (${pkgVersion}) !== src/config/appVersion.ts (${appVersion}).`
    );
  }

  const lockPath = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    if (lock.version && lock.version !== pkgVersion) {
      throw new Error(
        `Version mismatch: package.json (${pkgVersion}) !== package-lock.json (${lock.version}).`
      );
    }
  }

  const manifestPath = path.join(rootDir, 'public', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (manifest.version && manifest.version !== pkgVersion) {
      throw new Error(
        `Version mismatch: package.json (${pkgVersion}) !== public/manifest.json (${manifest.version}).`
      );
    }
  }

  return { pkgVersion, appVersion: appVersion || pkgVersion };
}

export function verifyReleaseArtifacts(releaseDir, expectedVersion = '', options = {}) {
  const { requireBlockmap = false, minSizeBytes = 0 } = options;
  const latestYmlPath = path.join(releaseDir, 'latest.yml');
  if (!fs.existsSync(latestYmlPath)) {
    throw new Error(`latest.yml not found at ${latestYmlPath}. Run electron-builder on Windows first.`);
  }

  const latestContent = fs.readFileSync(latestYmlPath, 'utf8');
  const meta = parseLatestYml(latestContent);
  if (!meta.version || !SEMVER_RE.test(meta.version)) {
    throw new Error(`Invalid or missing version in latest.yml: "${meta.version}"`);
  }
  if (expectedVersion && meta.version !== expectedVersion) {
    throw new Error(
      `latest.yml version (${meta.version}) does not match expected version (${expectedVersion}).`
    );
  }
  if (!meta.fileName || /[/\\]|\.\./.test(meta.fileName) || !meta.fileName.toLowerCase().endsWith('.exe')) {
    throw new Error(`Invalid or missing installer filename (\`path:\`) in latest.yml: "${meta.fileName}"`);
  }
  if (!meta.sha512) {
    throw new Error('Could not read `sha512:` checksum from latest.yml.');
  }
  if (meta.fileEntrySha512 && meta.fileEntrySha512 !== meta.sha512) {
    throw new Error('Inconsistent SHA-512 entries inside latest.yml (`files[0].sha512` !== `sha512`).');
  }

  const exePath = path.join(releaseDir, meta.fileName);
  const blockmapPath = path.join(releaseDir, `${meta.fileName}.blockmap`);
  if (!fs.existsSync(exePath)) {
    throw new Error(`Installer binary missing at ${exePath}`);
  }

  const computed = computeFileSha512Base64(exePath);
  if (minSizeBytes > 0 && computed.sizeBytes < minSizeBytes) {
    throw new Error(
      `Installer binary ${meta.fileName} is too small (${computed.sizeBytes} bytes < ${minSizeBytes} bytes). This indicates an incomplete/broken NSIS build.`
    );
  }
  if (computed.sha512 !== meta.sha512) {
    throw new Error(
      `SHA-512 integrity check FAILED for ${meta.fileName}!\n  latest.yml: ${meta.sha512}\n  computed  : ${computed.sha512}`
    );
  }
  if (meta.sizeBytes > 0 && computed.sizeBytes !== meta.sizeBytes) {
    throw new Error(
      `File size mismatch for ${meta.fileName}: latest.yml=${meta.sizeBytes}, actual=${computed.sizeBytes}`
    );
  }

  const hasBlockmap = fs.existsSync(blockmapPath) && fs.statSync(blockmapPath).size > 0;
  if (requireBlockmap && !hasBlockmap) {
    throw new Error(
      `Delta blockmap file missing or empty at ${blockmapPath}. Ensure electron-builder NSIS build completed cleanly.`
    );
  }

  return {
    latestYmlPath,
    exePath,
    blockmapPath: hasBlockmap ? blockmapPath : null,
    meta: {
      ...meta,
      sizeBytes: computed.sizeBytes,
    },
  };
}

export function stageReleaseArtifacts(verified, hostingUpdatesDir, feedUrl = DEFAULT_FEED_URL, options = {}) {
  fs.mkdirSync(hostingUpdatesDir, { recursive: true });
  const normalizedFeed = String(feedUrl || DEFAULT_FEED_URL).replace(/\/+$/, '');

  // Non-destructive staging: NEVER deletes older installer binaries or previous blockmaps
  fs.copyFileSync(verified.latestYmlPath, path.join(hostingUpdatesDir, 'latest.yml'));
  fs.copyFileSync(verified.exePath, path.join(hostingUpdatesDir, verified.meta.fileName));
  if (verified.blockmapPath) {
    fs.copyFileSync(
      verified.blockmapPath,
      path.join(hostingUpdatesDir, `${verified.meta.fileName}.blockmap`)
    );
  }

  // Optional: stage verified Spark-friendly Online/Offline ZIP package alongside EXE if provided or found for same version
  let zipInfo = null;
  const candidateZipPath =
    typeof options.zipPath === 'string' && options.zipPath.trim()
      ? path.resolve(options.zipPath.trim())
      : '';
  let resolvedZipPath = candidateZipPath && fs.existsSync(candidateZipPath) ? candidateZipPath : '';

  if (!resolvedZipPath && options.autoDetectZip !== false) {
    const releaseDir = path.dirname(verified.exePath);
    try {
      const prefix = `Billing-App-Update-v${verified.meta.version}-build-`;
      const matches = fs
        .readdirSync(releaseDir)
        .filter((f) => f.startsWith(prefix) && f.endsWith('.zip'))
        .map((f) => {
          const full = path.join(releaseDir, f);
          return { full, mtimeMs: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      if (matches.length > 0) {
        resolvedZipPath = matches[0].full;
      }
    } catch {
      resolvedZipPath = '';
    }
  }

  if (resolvedZipPath && fs.existsSync(resolvedZipPath)) {
    const zipVal = offlineUpdater.validateOfflineZipPackage(resolvedZipPath);
    if (zipVal.ok && zipVal.manifest && zipVal.manifest.version === verified.meta.version) {
      const zipFileName = path.basename(resolvedZipPath);
      fs.copyFileSync(resolvedZipPath, path.join(hostingUpdatesDir, zipFileName));
      const shaFile = `${resolvedZipPath}.sha256`;
      if (fs.existsSync(shaFile)) {
        fs.copyFileSync(shaFile, path.join(hostingUpdatesDir, `${zipFileName}.sha256`));
      } else {
        fs.writeFileSync(
          path.join(hostingUpdatesDir, `${zipFileName}.sha256`),
          `${zipVal.packageSha256}  ${zipFileName}\n`,
          'utf8'
        );
      }
      zipInfo = {
        zipFileName,
        zipSha256: zipVal.packageSha256,
        zipSizeBytes: zipVal.sizeBytes,
        zipDownloadUrl: `${normalizedFeed}/${zipFileName}`,
        buildNumber: zipVal.manifest.buildNumber || '',
        releaseNotes: zipVal.manifest.releaseNotes || '',
      };
    }
  }

  const manifest = {
    version: verified.meta.version,
    buildNumber: zipInfo?.buildNumber || String(options.buildNumber || ''),
    releaseNotes: zipInfo?.releaseNotes || String(options.releaseNotes || ''),
    firestoreDocId: `v${verified.meta.version.replace(/[^a-zA-Z0-9_-]+/g, '_')}`,
    fileName: verified.meta.fileName,
    sha512: verified.meta.sha512,
    sizeBytes: verified.meta.sizeBytes,
    blockmapFile: verified.blockmapPath ? `${verified.meta.fileName}.blockmap` : null,
    feedUrl: normalizedFeed,
    downloadUrl: `${normalizedFeed}/${verified.meta.fileName}`,
    ...(zipInfo
      ? {
          zipFileName: zipInfo.zipFileName,
          zipSha256: zipInfo.zipSha256,
          zipSizeBytes: zipInfo.zipSizeBytes,
          zipDownloadUrl: zipInfo.zipDownloadUrl,
        }
      : {}),
    signingMode: process.env.CSC_LINK ? 'signed' : 'unsigned-sha512',
    sha512Verified: true,
    verifiedAt: new Date().toISOString(),
  };

  fs.writeFileSync(
    path.join(hostingUpdatesDir, 'release-manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  );

  return manifest;
}

/**
 * Verifies that `latest.yml`, `.exe`, and `.blockmap` are actually live and returning HTTP 200 on Hosting.
 * @param {string} feedUrl
 * @param {{ version?: string, sha512?: string } | null} [expectedManifest]
 * @param {typeof fetch} [fetchImpl]
 */
export async function verifyPublishedHostingFiles(feedUrl, expectedManifest = null, fetchImpl = fetch) {
  const base = String(feedUrl || DEFAULT_FEED_URL).replace(/\/+$/, '');
  const latestUrl = `${base}/latest.yml`;
  const latestResp = await fetchImpl(latestUrl, { method: 'GET', cache: 'no-store' });
  if (!latestResp.ok) {
    return {
      ok: false,
      httpStatus: latestResp.status,
      latestUrl,
      error: `Remote latest.yml returned HTTP ${latestResp.status} at ${latestUrl}`,
    };
  }
  const ymlText = await latestResp.text();
  const parsed = parseLatestYml(ymlText);
  if (!parsed.version || !parsed.fileName || !parsed.sha512) {
    return {
      ok: false,
      httpStatus: latestResp.status,
      latestUrl,
      error: 'Remote latest.yml is missing version, path, or sha512 fields.',
    };
  }
  if (expectedManifest && parsed.version !== expectedManifest.version) {
    return {
      ok: false,
      httpStatus: latestResp.status,
      latestUrl,
      error: `Remote latest.yml version (${parsed.version}) does not match staged version (${expectedManifest.version}).`,
    };
  }
  if (expectedManifest && parsed.sha512 !== expectedManifest.sha512) {
    return {
      ok: false,
      httpStatus: latestResp.status,
      latestUrl,
      error: 'Remote latest.yml SHA-512 does not match staged release SHA-512.',
    };
  }

  const exeUrl = `${base}/${parsed.fileName}`;
  const blockmapUrl = `${base}/${parsed.fileName}.blockmap`;
  const exeHead = await fetchImpl(exeUrl, { method: 'HEAD' });
  const blockmapHead = await fetchImpl(blockmapUrl, { method: 'HEAD' });

  return {
    ok: exeHead.ok && blockmapHead.ok,
    httpStatus: latestResp.status,
    latestUrl,
    exeUrl,
    exeStatus: exeHead.status,
    blockmapUrl,
    blockmapStatus: blockmapHead.status,
    remoteMeta: parsed,
    error: !exeHead.ok
      ? `Installer .exe returned HTTP ${exeHead.status} at ${exeUrl}`
      : !blockmapHead.ok
        ? `Blockmap returned HTTP ${blockmapHead.status} at ${blockmapUrl}`
        : '',
  };
}

async function deployFirebaseHosting(projectId, feedUrl, manifest) {
  console.log(`\n[PREFLIGHT] Checking Firebase CLI authentication & Hosting permission for "${projectId}"...`);
  const preflight = checkFirebaseHostingPermission(projectId);
  if (!preflight.ok) {
    console.error('\n============================================================');
    console.error('FIREBASE HOSTING DEPLOY BLOCKED — PERMISSION CHECK FAILED');
    console.error('============================================================');
    console.error(`Project ID : ${projectId}`);
    console.error(`Error Code : ${preflight.diagnosis.code}`);
    console.error(`Reason     : ${preflight.diagnosis.summary}`);
    console.error(`Next Steps : ${preflight.diagnosis.remediation}`);
    console.error('============================================================\n');
    process.exitCode = 1;
    return false;
  }

  const { runner } = preflight;
  const deployRes = executeCommand(
    runner.cmd,
    [...runner.prefixArgs, 'deploy', '--only', 'hosting', '--project', projectId],
    { capture: false }
  );

  if (deployRes.error || deployRes.status !== 0) {
    const diag = diagnoseFirebaseHostingError(
      deployRes.error?.message || `exit code ${deployRes.status}`,
      projectId
    );
    console.error(`\n[DEPLOY FAILED] ${diag.summary}`);
    console.error(`[GUIDANCE] ${diag.remediation}\n`);
    process.exitCode = 1;
    return false;
  }

  console.log(`\n[POST-DEPLOY] Verifying live HTTPS files at ${feedUrl}...`);
  const liveCheck = await verifyPublishedHostingFiles(feedUrl, manifest);
  if (!liveCheck.ok) {
    console.error(`[POST-DEPLOY WARNING] ${liveCheck.error}`);
    process.exitCode = 1;
    return false;
  }

  console.log(
    `[VERIFIED LIVE] latest.yml (v${liveCheck.remoteMeta.version}), .exe (HTTP ${liveCheck.exeStatus}), .blockmap (HTTP ${liveCheck.blockmapStatus}) are LIVE!`
  );
  return true;
}

async function main() {
  const {
    version: argVersion,
    deploy,
    skipBuild,
    verifyOnly,
    checkHosting,
    verifyLive,
    packageZip,
    generateLatestYml,
    buildNumber: argBuildNumber,
    releaseNotes: argReleaseNotes,
    projectId: argProjectId,
  } = parseArgs(process.argv.slice(2));

  const configuredProjectId = readConfiguredFirebaseProjectId(ROOT);
  const targetProjectId = argProjectId || process.env.FIREBASE_HOSTING_PROJECT_ID || configuredProjectId;
  if (!packageZip && !PROJECT_ID_RE.test(targetProjectId)) {
    throw new Error(`Invalid Firebase project ID: "${targetProjectId}".`);
  }
  const feedUrl = PROJECT_ID_RE.test(targetProjectId) ? resolveFeedUrlForProject(targetProjectId) : DEFAULT_FEED_URL;
  const releaseDir = path.join(ROOT, 'release');
  const hostingUpdatesDir = path.join(ROOT, 'firebase-updates', 'updates');

  if (packageZip) {
    const { pkgVersion } = checkVersionSync(ROOT);
    const targetVersion = argVersion || pkgVersion;
    if (!SEMVER_RE.test(targetVersion)) {
      throw new Error(`Invalid version for Offline ZIP package: "${targetVersion}"`);
    }
    const versionMetaPath = path.join(ROOT, 'version-meta.json');
    const appVerPath = path.join(ROOT, 'src', 'config', 'appVersion.ts');
    let defaultBuild = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.${targetVersion.replace(/\./g, '')}`;
    let defaultReleaseDate = new Date().toISOString().slice(0, 10);
    let defaultNotes = `Billing App v${targetVersion} Offline ZIP Update Package`;
    if (fs.existsSync(versionMetaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(versionMetaPath, 'utf8'));
        if (meta?.buildNumber) defaultBuild = String(meta.buildNumber).trim();
        if (meta?.releaseDate) defaultReleaseDate = String(meta.releaseDate).trim();
        if (meta?.releaseNotes) defaultNotes = String(meta.releaseNotes).trim();
      } catch {
        // fallback to computed build
      }
    } else if (fs.existsSync(appVerPath)) {
      const src = fs.readFileSync(appVerPath, 'utf8');
      const bMatch = src.match(/export const APP_BUILD_NUMBER = '([^']+)';/);
      if (bMatch && bMatch[1]) defaultBuild = bMatch[1].trim();
    }
    const targetBuild = argBuildNumber || defaultBuild;
    const notes = argReleaseNotes || defaultNotes;

    if (!skipBuild) {
      runCommand('npm', ['run', 'build']);
    }

    const distDir = path.join(ROOT, 'dist');
    const safeBuildSlug = targetBuild.replace(/[^a-zA-Z0-9._-]/g, '_');
    const outputZipPath = path.join(
      releaseDir,
      `Billing-App-Update-v${targetVersion}-build-${safeBuildSlug}.zip`
    );

    const created = offlineUpdater.createOfflineZipPackage({
      distDir,
      outputZipPath,
      version: targetVersion,
      buildNumber: targetBuild,
      releaseDate: defaultReleaseDate,
      releaseNotes: notes,
    });

    const verified = offlineUpdater.validateOfflineZipPackage(created.zipPath);
    if (!verified.ok) {
      throw new Error(`Generated Offline ZIP failed self-verification: ${verified.error}`);
    }

    // Keep release/release-metadata.json synchronized with the newly verified Offline ZIP
    const releaseMetaPath = path.join(releaseDir, 'release-metadata.json');
    try {
      const existingMeta = fs.existsSync(releaseMetaPath)
        ? JSON.parse(fs.readFileSync(releaseMetaPath, 'utf8'))
        : {};
      const updatedMeta = {
        ...existingMeta,
        appName: 'Billing App',
        appId: 'com.billingapp.offline',
        version: created.manifest.version,
        buildNumber: created.manifest.buildNumber,
        releaseDate: created.manifest.releaseDate,
        releaseNotes: created.manifest.releaseNotes,
        channel: existingMeta.channel || 'stable',
        generatedAt: new Date().toISOString(),
        windowsInstallerExpectedFile: `Billing-App-Setup-${created.manifest.version}-x64.exe`,
        offlineZip: {
          fileName: path.basename(created.zipPath),
          zipPath: created.zipPath,
          sha256Path: created.sha256Path,
          sha256: created.sha256,
          sizeBytes: created.sizeBytes,
          fileCount: created.manifest.fileCount,
        },
      };
      fs.writeFileSync(releaseMetaPath, `${JSON.stringify(updatedMeta, null, 2)}\n`, 'utf8');
    } catch (syncErr) {
      console.warn('[WARN] Could not update release/release-metadata.json:', syncErr);
    }

    console.log('\n============================================================');
    console.log('Billing App — Offline ZIP Update Package CREATED & VERIFIED');
    console.log('============================================================');
    console.log(`Version        : v${created.manifest.version}`);
    console.log(`Build Number   : ${created.manifest.buildNumber}`);
    console.log(`Files Packed   : ${created.manifest.fileCount}`);
    console.log(`ZIP Package    : ${created.zipPath}`);
    console.log(`SHA-256 File   : ${created.sha256Path}`);
    console.log(`Package Size   : ${(created.sizeBytes / (1024 * 1024)).toFixed(2)} MB (${created.sizeBytes} bytes)`);
    console.log(`Package SHA256 : ${created.sha256}`);
    console.log('Distribution   : Copy both the .zip and .zip.sha256 files to USB/pen drive.');
    console.log('Installation   : Admin Settings -> Software Update -> Offline ZIP Update.');
    console.log('============================================================\n');
    return;
  }

  if (checkHosting) {
    const result = checkFirebaseHostingPermission(targetProjectId);
    console.log('\n============================================================');
    console.log('Billing App — Firebase Hosting Permission Check');
    console.log('============================================================');
    console.log(`Target Project : ${targetProjectId}`);
    console.log(`Update Feed    : ${feedUrl}`);
    console.log(`Status         : ${result.ok ? 'READY TO DEPLOY' : result.diagnosis.code}`);
    console.log(`Details        : ${result.diagnosis.summary}`);
    if (result.diagnosis.remediation) {
      console.log(`Action Needed  : ${result.diagnosis.remediation}`);
    }
    console.log('============================================================\n');
    if (!result.ok) {
      process.exitCode = 1;
    }
    return;
  }

  if (verifyLive) {
    const live = await verifyPublishedHostingFiles(feedUrl);
    console.log('\n============================================================');
    console.log('Billing App — Live Hosting Manifest Verification');
    console.log('============================================================');
    console.log(`Feed URL : ${feedUrl}`);
    console.log(`Status   : ${live.ok ? 'LIVE & VERIFIED' : 'NOT READY'}`);
    if (live.ok) {
      console.log(`Version  : v${live.remoteMeta.version}`);
      console.log(`EXE      : HTTP ${live.exeStatus} (${live.exeUrl})`);
      console.log(`Blockmap : HTTP ${live.blockmapStatus} (${live.blockmapUrl})`);
      console.log(`SHA-512  : ${live.remoteMeta.sha512}`);
    } else {
      console.log(`Error    : ${live.error}`);
      process.exitCode = 1;
    }
    console.log('============================================================\n');
    return;
  }

  if (generateLatestYml) {
    const { pkgVersion } = checkVersionSync(ROOT);
    const targetVersion = argVersion || pkgVersion;
    const expectedExe = path.join(releaseDir, `Billing-App-Setup-${targetVersion}-x64.exe`);
    const generated = generateLatestYmlFromInstaller(expectedExe, targetVersion, { outputDir: releaseDir });
    const verified = verifyReleaseArtifacts(releaseDir, targetVersion, {
      requireBlockmap: false,
      minSizeBytes: PRODUCTION_MIN_INSTALLER_BYTES,
    });
    const manifest = stageReleaseArtifacts(verified, hostingUpdatesDir, feedUrl);
    console.log('\n============================================================');
    console.log('Billing App — latest.yml GENERATED, VERIFIED & STAGED');
    console.log('============================================================');
    console.log(`Version        : ${generated.version}`);
    console.log(`latest.yml     : ${generated.latestYmlPath}`);
    console.log(`Installer      : ${generated.fileName}`);
    console.log(`Size (bytes)   : ${generated.sizeBytes}`);
    console.log(`SHA-512        : ${generated.sha512}`);
    console.log(`Blockmap       : ${manifest.blockmapFile || 'NOT FOUND (rebuild with electron-builder on Windows for delta blockmap)'}`);
    console.log(`Staged Dir     : ${hostingUpdatesDir}`);
    console.log('============================================================\n');
    if (deploy) {
      await deployFirebaseHosting(targetProjectId, feedUrl, manifest);
    }
    return;
  }

  if (verifyOnly) {
    const { pkgVersion } = checkVersionSync(ROOT);
    const verified = verifyReleaseArtifacts(releaseDir, argVersion || pkgVersion, {
      requireBlockmap: true,
      minSizeBytes: PRODUCTION_MIN_INSTALLER_BYTES,
    });
    const manifest = stageReleaseArtifacts(verified, hostingUpdatesDir, feedUrl);

    console.log('\n============================================================');
    console.log('Billing App — Release Verification PASSED (SHA-512 Verified)');
    console.log('============================================================');
    console.log(`Version        : ${manifest.version}`);
    console.log(`Firestore Doc  : app_releases/${manifest.firestoreDocId}`);
    console.log(`Installer      : ${manifest.fileName}`);
    console.log(`Blockmap       : ${manifest.blockmapFile || 'NOT FOUND'}`);
    console.log(`Size (bytes)   : ${manifest.sizeBytes} (${(manifest.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
    console.log(`SHA-512        : ${manifest.sha512}`);
    console.log(`Staged Dir     : ${hostingUpdatesDir}`);
    console.log(`Feed URL       : ${manifest.feedUrl}`);
    console.log(`Download URL   : ${manifest.downloadUrl}`);
    console.log('============================================================\n');
    return;
  }

  const version = argVersion;
  if (!version || !SEMVER_RE.test(version)) {
    console.error(
      'Error: Please provide a valid semantic version, e.g. --version 1.0.2 (or use --verify-only / --check-hosting / --verify-live).'
    );
    process.exit(1);
  }

  // 1 & 2. Sync version, buildNumber, and releaseDate across package.json, appVersion.ts & electron/main.cjs
  const syncedMeta = syncVersionMetadataFiles(ROOT, {
    version,
    buildNumber: argBuildNumber,
    releaseDate: new Date().toISOString().slice(0, 10),
  });
  console.log(
    `Synced release metadata -> v${syncedMeta.version} (Build ${syncedMeta.buildNumber}, Date ${syncedMeta.releaseDate})`
  );

  // 3. Build web bundle + Windows NSIS installer (--publish never prevents accidental publish)
  if (!skipBuild) {
    if (!process.env.CSC_LINK) {
      console.warn(
        '\n[NOTICE] CSC_LINK is not set. Building unsigned in-house Windows installer (verifyUpdateCodeSignature: false). Mandatory HTTPS + SHA-512 verification remains enforced.\n'
      );
    }
    runCommand('npm', ['run', 'icons:verify']);
    runCommand('npm', ['run', 'build']);
    runCommand('electron-builder', [
      '--win',
      'nsis',
      '--x64',
      '--config',
      'electron/electron-builder.yml',
      '--publish',
      'never',
    ]);
  }

  // 4. Verify SHA-512 integrity, blockmap & installer size, then stage non-destructively
  const verified = verifyReleaseArtifacts(releaseDir, version, {
    requireBlockmap: true,
    minSizeBytes: PRODUCTION_MIN_INSTALLER_BYTES,
  });
  const manifest = stageReleaseArtifacts(verified, hostingUpdatesDir, feedUrl);

  console.log('\n============================================================');
  console.log('Billing App — Release Artifacts Verified & Staged Locally');
  console.log('============================================================');
  console.log(`Version        : ${manifest.version}`);
  console.log(`Firestore Doc  : app_releases/${manifest.firestoreDocId}`);
  console.log(`Installer      : ${manifest.fileName}`);
  console.log(`Blockmap       : ${manifest.blockmapFile || 'NOT FOUND'}`);
  console.log(`Size (bytes)   : ${manifest.sizeBytes} (${(manifest.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`SHA-512        : ${manifest.sha512}`);
  console.log(`Staged Dir     : ${hostingUpdatesDir}`);
  console.log(`Feed URL       : ${manifest.feedUrl}`);
  console.log(`Download URL   : ${manifest.downloadUrl}`);
  console.log('============================================================\n');

  if (deploy) {
    const deployed = await deployFirebaseHosting(targetProjectId, feedUrl, manifest);
    if (deployed) {
      console.log(
        '\nFirebase Hosting deployed & verified! Now publish this version inside ERP -> Settings -> Software Updates (Admin).'
      );
    }
  } else {
    console.log(
      `Next Step 1: Check Hosting permissions first: node scripts/release-desktop.mjs --check-hosting --project ${targetProjectId}`
    );
    console.log(
      `Next Step 2: Deploy staged files: node scripts/release-desktop.mjs --version ${version} --skip-build --deploy`
    );
    console.log(
      'Next Step 3: Open Billing App as Admin -> Settings -> Software Updates -> Publish New Release.'
    );
  }
}

const isDirectEntry =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectEntry) {
  main().catch((err) => {
    console.error(`\n[RELEASE ERROR] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
