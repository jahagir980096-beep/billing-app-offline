import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const distIndex = path.join(root, 'dist', 'index.html');

if (fs.existsSync(distIndex)) {
  console.log('[wrangler-build] dist/index.html already exists — proceeding to deploy.');
  process.exit(0);
}

const viteBin = path.join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'vite.cmd' : 'vite'
);

if (!fs.existsSync(viteBin)) {
  console.log('[wrangler-build] Installing dependencies before build...');
  execSync('npm install --no-audit --no-fund', { stdio: 'inherit', cwd: root });
}

console.log('[wrangler-build] Building Vite production assets into ./dist ...');
execSync('npm run build', { stdio: 'inherit', cwd: root });

if (!fs.existsSync(distIndex)) {
  console.error('[wrangler-build] Build finished but dist/index.html was not generated.');
  process.exit(1);
}
