#!/usr/bin/env node
/**
 * MY ERP SHOP — Cross-Platform Windows x64 NSIS EXE Builder (Wine-Free Linux Support)
 *
 * Uses official electron-builder + native Linux makensis + pure-JS resedit +
 * electron-builder's own pure-JS UninstallerReader (when wine is unavailable on Linux)
 * to produce bit-accurate, verified:
 *   - release/MY-ERP-SHOP-Setup-<version>-x64.exe
 *   - release/MY-ERP-SHOP-Setup-<version>-x64.exe.blockmap
 *   - release/latest.yml
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const builder = require('electron-builder');
const { WineVmManager } = require('app-builder-lib/out/vm/WineVm');
const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil');

function hasWineBinary() {
  if (process.platform === 'win32') return true;
  const check = spawnSync('which', ['wine'], { stdio: 'ignore' });
  return check.status === 0;
}

if (process.platform !== 'win32' && !hasWineBinary()) {
  const originalExecWine = WineVmManager.prototype.execWine;
  WineVmManager.prototype.execWine = async function patchedExecWine(params) {
    const targetFile = params && typeof params === 'object' ? params.file : '';
    const appArgs = params && typeof params === 'object' ? params.appArgs : [];
    if (
      typeof targetFile === 'string' &&
      targetFile.toLowerCase().endsWith('.exe') &&
      Array.isArray(appArgs) &&
      appArgs.length === 0
    ) {
      const outDir = path.dirname(targetFile);
      const uninstallerPath = path.join(outDir, `${path.basename(targetFile, 'exe')}__uninstaller.exe`);
      console.log(
        `[NSIS UninstallerReader] Extracting NSIS uninstaller natively (wine-free): ${path.basename(uninstallerPath)}`
      );
      await UninstallerReader.exec(targetFile, uninstallerPath);
      return '';
    }
    return originalExecWine.call(this, params);
  };
}

async function main() {
  const createdFiles = await builder.build({
    targets: builder.Platform.WINDOWS.createTarget(['nsis'], builder.Arch.x64),
    config: path.resolve(process.cwd(), 'electron', 'electron-builder.yml'),
    publish: 'never',
  });
  console.log('\n[MY ERP SHOP] Windows x64 NSIS build artifacts:');
  for (const file of createdFiles) {
    console.log(`  - ${file}`);
  }
}

main().catch((err) => {
  console.error('\n[BUILD ERROR]', err);
  process.exit(1);
});
