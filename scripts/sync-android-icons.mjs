#!/usr/bin/env node
/**
 * MY ERP SHOP — Android Launcher Icon Generator & Verifier
 *
 * Uses official source `public/brand/my-erp-shop-icon-512.png` to generate
 * crisp Android mipmap icons (ic_launcher, ic_launcher_round, ic_launcher_foreground)
 * across mdpi, hdpi, xhdpi, xxhdpi, and xxxhdpi densities.
 *
 * Usage:
 *   node scripts/sync-android-icons.mjs
 *   node scripts/sync-android-icons.mjs --verify-only
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SOURCE_ICON = path.join(ROOT, 'public', 'brand', 'my-erp-shop-icon-512.png');
const ANDROID_RES_DIR = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');

const DENSITIES = [
  { folder: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { folder: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { folder: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { folder: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { folder: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
];

function findImageMagick() {
  for (const bin of ['magick', 'convert']) {
    try {
      execFileSync(bin, ['-version'], { stdio: 'ignore' });
      return bin;
    } catch {
      // try next
    }
  }
  return null;
}

export function verifyAndroidIcons(rootDir = ROOT) {
  const resDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');
  const missing = [];
  for (const d of DENSITIES) {
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const p = path.join(resDir, d.folder, file);
      if (!fs.existsSync(p) || fs.statSync(p).size <= 0) {
        missing.push(path.relative(rootDir, p));
      }
    }
  }
  return { ok: missing.length === 0, missing };
}

export function syncAndroidIcons(rootDir = ROOT) {
  const src = path.join(rootDir, 'public', 'brand', 'my-erp-shop-icon-512.png');
  const resDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');
  if (!fs.existsSync(src)) {
    throw new Error(`Missing source brand icon: ${src}`);
  }
  if (!fs.existsSync(resDir)) {
    throw new Error(`Android res directory not found: ${resDir}`);
  }
  const magickBin = findImageMagick();
  if (!magickBin) {
    throw new Error('ImageMagick (convert or magick) is required to generate Android icons.');
  }

  const generated = [];
  for (const d of DENSITIES) {
    const outDir = path.join(resDir, d.folder);
    fs.mkdirSync(outDir, { recursive: true });

    const launcherPath = path.join(outDir, 'ic_launcher.png');
    const roundPath = path.join(outDir, 'ic_launcher_round.png');
    const fgPath = path.join(outDir, 'ic_launcher_foreground.png');

    execFileSync(magickBin, [src, '-resize', `${d.launcher}x${d.launcher}`, launcherPath]);
    fs.copyFileSync(launcherPath, roundPath);

    const innerSize = Math.round(d.foreground * 0.72);
    execFileSync(magickBin, [
      src,
      '-resize',
      `${innerSize}x${innerSize}`,
      '-background',
      'none',
      '-gravity',
      'center',
      '-extent',
      `${d.foreground}x${d.foreground}`,
      fgPath,
    ]);
    generated.push(launcherPath, roundPath, fgPath);
  }
  return { ok: true, count: generated.length };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  const verifyOnly = process.argv.includes('--verify-only');
  if (verifyOnly) {
    const res = verifyAndroidIcons(ROOT);
    if (!res.ok) {
      console.error('[Android Icons] Missing or empty icons:', res.missing.join(', '));
      process.exit(1);
    }
    console.log('[Android Icons] All 15 mipmap launcher icons verified.');
  } else {
    if (!fs.existsSync(ANDROID_RES_DIR) || !fs.existsSync(SOURCE_ICON)) {
      console.error('[Android Icons] Missing source icon or Android res directory.');
      process.exit(1);
    }
    const res = syncAndroidIcons(ROOT);
    console.log(`[Android Icons] Synced ${res.count} MY ERP SHOP Android icons cleanly.`);
  }
}
