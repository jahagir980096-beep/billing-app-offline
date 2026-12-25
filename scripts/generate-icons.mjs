#!/usr/bin/env node
/**
 * MY ERP SHOP — Multi-Resolution Windows Icon Generator & Binary Verifier
 *
 * Source of truth: public/brand/my-erp-shop-icon-512.png (512x512 official MY ERP SHOP logo)
 * Generates & strictly verifies:
 *   - build/icon.png      (512x512 PNG for Electron / Linux / metadata)
 *   - build/icon.ico      (Multi-resolution Windows ICO: 16, 32, 48, 64, 128, 256 px)
 *   - public/favicon.ico  (Synced multi-resolution ICO so no 48x48-only ICO remains)
 *
 * Usage:
 *   node scripts/generate-icons.mjs                # Generate + verify all icons
 *   node scripts/generate-icons.mjs --verify-only  # Verify existing icons (used pre-build)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

export const REQUIRED_ICO_SIZES = [16, 32, 48, 64, 128, 256];
export const SOURCE_LOGO_REL = path.join('public', 'brand', 'my-erp-shop-icon-512.png');
export const BUILD_ICON_PNG_REL = path.join('build', 'icon.png');
export const BUILD_ICON_ICO_REL = path.join('build', 'icon.ico');
export const PUBLIC_FAVICON_ICO_REL = path.join('public', 'favicon.ico');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Reads exact width & height from a PNG buffer's IHDR chunk.
 * @param {Buffer} buf
 */
export function readPngDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) {
    throw new Error('Buffer is too small to be a valid PNG.');
  }
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG signature.');
  }
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') {
    throw new Error(`Expected PNG IHDR chunk, found "${chunkType}".`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

/**
 * Verifies a PNG file exists and matches expected minimum dimensions.
 * @param {string} pngPath
 * @param {{ minWidth?: number, minHeight?: number }} [opts]
 */
export function verifyPngFile(pngPath, opts = {}) {
  const minW = opts.minWidth ?? 512;
  const minH = opts.minHeight ?? 512;
  if (!fs.existsSync(pngPath)) {
    return { ok: false, error: `PNG file missing: ${pngPath}`, width: 0, height: 0, sizeBytes: 0 };
  }
  const buf = fs.readFileSync(pngPath);
  try {
    const { width, height } = readPngDimensions(buf);
    if (width < minW || height < minH) {
      return {
        ok: false,
        error: `PNG dimensions ${width}x${height} are smaller than required ${minW}x${minH}: ${pngPath}`,
        width,
        height,
        sizeBytes: buf.length,
      };
    }
    return { ok: true, width, height, sizeBytes: buf.length };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      width: 0,
      height: 0,
      sizeBytes: buf.length,
    };
  }
}

/**
 * Binary ICO header & directory parser.
 * Supports both 32-bit DIB/BMP entries (16..128 px) and PNG-in-ICO entries (256 px / Vista+).
 * @param {string} icoPath
 * @param {number[]} [requiredSizes]
 */
export function verifyIcoFile(icoPath, requiredSizes = REQUIRED_ICO_SIZES) {
  if (!fs.existsSync(icoPath)) {
    return {
      ok: false,
      error: `ICO file missing: ${icoPath}`,
      entries: [],
      sizes: [],
      missingSizes: [...requiredSizes],
      sizeBytes: 0,
    };
  }

  const buf = fs.readFileSync(icoPath);
  if (buf.length < 6) {
    return {
      ok: false,
      error: `ICO file is corrupted (too small: ${buf.length} bytes): ${icoPath}`,
      entries: [],
      sizes: [],
      missingSizes: [...requiredSizes],
      sizeBytes: buf.length,
    };
  }

  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);

  if (reserved !== 0 || type !== 1 || count < 1) {
    return {
      ok: false,
      error: `Invalid Windows ICO header (reserved=${reserved}, type=${type}, count=${count}) in ${icoPath}`,
      entries: [],
      sizes: [],
      missingSizes: [...requiredSizes],
      sizeBytes: buf.length,
    };
  }

  const directoryEnd = 6 + count * 16;
  if (buf.length < directoryEnd) {
    return {
      ok: false,
      error: `Truncated ICO directory table in ${icoPath}`,
      entries: [],
      sizes: [],
      missingSizes: [...requiredSizes],
      sizeBytes: buf.length,
    };
  }

  const entries = [];
  for (let i = 0; i < count; i++) {
    const entryOffset = 6 + i * 16;
    const rawW = buf.readUInt8(entryOffset);
    const rawH = buf.readUInt8(entryOffset + 1);
    const headerWidth = rawW === 0 ? 256 : rawW;
    const headerHeight = rawH === 0 ? 256 : rawH;
    const planes = buf.readUInt16LE(entryOffset + 4);
    const bitCount = buf.readUInt16LE(entryOffset + 6);
    const bytesInRes = buf.readUInt32LE(entryOffset + 8);
    const imageOffset = buf.readUInt32LE(entryOffset + 12);

    if (bytesInRes === 0 || imageOffset < directoryEnd || imageOffset + bytesInRes > buf.length) {
      return {
        ok: false,
        error: `ICO entry #${i} has out-of-bounds image payload (offset=${imageOffset}, size=${bytesInRes}, fileSize=${buf.length})`,
        entries,
        sizes: entries.map((e) => e.actualWidth),
        missingSizes: [...requiredSizes],
        sizeBytes: buf.length,
      };
    }

    const payload = buf.subarray(imageOffset, imageOffset + bytesInRes);
    let format = 'bmp';
    let actualWidth = headerWidth;
    let actualHeight = headerHeight;
    let actualBitDepth = bitCount;

    if (payload.length >= 24 && payload.subarray(0, 8).equals(PNG_SIGNATURE)) {
      format = 'png';
      const dims = readPngDimensions(payload);
      actualWidth = dims.width;
      actualHeight = dims.height;
      actualBitDepth = 32;
    } else if (payload.length >= 40) {
      const headerSize = payload.readUInt32LE(0);
      if (headerSize < 40) {
        return {
          ok: false,
          error: `ICO entry #${i} has invalid DIB BITMAPINFOHEADER size (${headerSize})`,
          entries,
          sizes: entries.map((e) => e.actualWidth),
          missingSizes: [...requiredSizes],
          sizeBytes: buf.length,
        };
      }
      actualWidth = Math.abs(payload.readInt32LE(4));
      // In ICO DIB entries, biHeight is stored as 2x height (XOR + AND masks)
      actualHeight = Math.abs(payload.readInt32LE(8)) / 2;
      actualBitDepth = payload.readUInt16LE(14);
    } else {
      return {
        ok: false,
        error: `ICO entry #${i} payload too small (${payload.length} bytes)`,
        entries,
        sizes: entries.map((e) => e.actualWidth),
        missingSizes: [...requiredSizes],
        sizeBytes: buf.length,
      };
    }

    if (actualWidth !== actualHeight) {
      return {
        ok: false,
        error: `ICO entry #${i} is not square (${actualWidth}x${actualHeight})`,
        entries,
        sizes: entries.map((e) => e.actualWidth),
        missingSizes: [...requiredSizes],
        sizeBytes: buf.length,
      };
    }

    entries.push({
      index: i,
      headerWidth,
      headerHeight,
      actualWidth,
      actualHeight,
      format,
      planes,
      bitDepth: actualBitDepth,
      bytesInRes,
      imageOffset,
    });
  }

  const sizes = Array.from(new Set(entries.map((e) => e.actualWidth))).sort((a, b) => a - b);
  const missingSizes = requiredSizes.filter((s) => !sizes.includes(s));
  const maxSize = sizes.length > 0 ? Math.max(...sizes) : 0;

  if (missingSizes.length > 0) {
    return {
      ok: false,
      error: `ICO ${path.basename(icoPath)} is missing required resolutions [${missingSizes.join(', ')}] (found: [${sizes.join(', ')}])`,
      entries,
      sizes,
      missingSizes,
      maxSize,
      sizeBytes: buf.length,
    };
  }

  if (maxSize < 256) {
    return {
      ok: false,
      error: `ICO ${path.basename(icoPath)} maximum resolution is ${maxSize}x${maxSize}; Electron Builder requires at least 256x256.`,
      entries,
      sizes,
      missingSizes,
      maxSize,
      sizeBytes: buf.length,
    };
  }

  return {
    ok: true,
    entries,
    sizes,
    missingSizes: [],
    maxSize,
    sizeBytes: buf.length,
  };
}

/**
 * Finds an available ImageMagick executable (`magick` or `convert`).
 */
function findImageMagickBinary() {
  const candidates = process.platform === 'win32' ? ['magick', 'convert'] : ['magick', 'convert'];
  for (const bin of candidates) {
    try {
      const out = execFileSync(bin, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (/ImageMagick/i.test(out)) {
        return bin;
      }
    } catch {
      // Try next binary
    }
  }
  return null;
}

/**
 * Generates build/icon.png, build/icon.ico (16, 32, 48, 64, 128, 256),
 * and syncs public/favicon.ico from public/brand/my-erp-shop-icon-512.png.
 * @param {string} [rootDir]
 */
export function generateAndVerifyIcons(rootDir = ROOT) {
  const sourcePng = path.join(rootDir, SOURCE_LOGO_REL);
  const buildDir = path.join(rootDir, 'build');
  const buildIconPng = path.join(rootDir, BUILD_ICON_PNG_REL);
  const buildIconIco = path.join(rootDir, BUILD_ICON_ICO_REL);
  const publicFaviconIco = path.join(rootDir, PUBLIC_FAVICON_ICO_REL);

  const srcCheck = verifyPngFile(sourcePng, { minWidth: 512, minHeight: 512 });
  if (!srcCheck.ok) {
    throw new Error(`Official MY ERP SHOP source logo check failed: ${srcCheck.error}`);
  }

  fs.mkdirSync(buildDir, { recursive: true });
  fs.copyFileSync(sourcePng, buildIconPng);

  const magickBin = findImageMagickBinary();
  if (!magickBin) {
    throw new Error(
      'ImageMagick (`magick` or `convert`) is required to regenerate multi-resolution build/icon.ico. Install ImageMagick or keep the pre-generated verified build/icon.ico in place.'
    );
  }

  // Generate standard Windows ICO containing 256 (PNG-in-ICO) + 128, 64, 48, 32, 16 (32-bit BGRA DIB)
  // This format is 100% compatible with Electron Builder, rcedit, NSIS MUI_ICON, and Windows Explorer/Taskbar.
  const tmpIco = `${buildIconIco}.tmp`;
  const sizeList = [...REQUIRED_ICO_SIZES].sort((a, b) => b - a).join(',');
  execFileSync(
    magickBin,
    [sourcePng, '-background', 'none', '-filter', 'Lanczos', '-define', `icon:auto-resize=${sizeList}`, `ICO:${tmpIco}`],
    { stdio: 'pipe' }
  );

  const tmpCheck = verifyIcoFile(tmpIco, REQUIRED_ICO_SIZES);
  if (!tmpCheck.ok) {
    try {
      fs.rmSync(tmpIco, { force: true });
    } catch {
      // ignore
    }
    throw new Error(`Generated ICO failed binary verification: ${tmpCheck.error}`);
  }

  fs.renameSync(tmpIco, buildIconIco);
  fs.copyFileSync(buildIconIco, publicFaviconIco);

  return verifyAllIcons(rootDir);
}

/**
 * Verifies all required icon files exist and meet Electron Builder + Windows specs.
 * @param {string} [rootDir]
 */
export function verifyAllIcons(rootDir = ROOT) {
  const sourcePng = verifyPngFile(path.join(rootDir, SOURCE_LOGO_REL), { minWidth: 512, minHeight: 512 });
  const buildPng = verifyPngFile(path.join(rootDir, BUILD_ICON_PNG_REL), { minWidth: 512, minHeight: 512 });
  const buildIco = verifyIcoFile(path.join(rootDir, BUILD_ICON_ICO_REL), REQUIRED_ICO_SIZES);
  const faviconIco = verifyIcoFile(path.join(rootDir, PUBLIC_FAVICON_ICO_REL), REQUIRED_ICO_SIZES);

  const ok = Boolean(sourcePng.ok && buildPng.ok && buildIco.ok && faviconIco.ok);
  const errors = [
    !sourcePng.ok ? `source logo: ${sourcePng.error}` : null,
    !buildPng.ok ? `build/icon.png: ${buildPng.error}` : null,
    !buildIco.ok ? `build/icon.ico: ${buildIco.error}` : null,
    !faviconIco.ok ? `public/favicon.ico: ${faviconIco.error}` : null,
  ].filter(Boolean);

  return {
    ok,
    errors,
    sourcePng,
    buildPng,
    buildIco,
    faviconIco,
  };
}

// CLI entry point
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const verifyOnly = process.argv.includes('--verify-only');
  try {
    const result = verifyOnly ? verifyAllIcons(ROOT) : generateAndVerifyIcons(ROOT);
    if (!result.ok) {
      console.error('[MY ERP Icons] FAILED:');
      for (const err of result.errors) {
        console.error(`  - ${err}`);
      }
      process.exit(1);
    }
    console.log(`[MY ERP Icons] ${verifyOnly ? 'Verified' : 'Generated & Verified'} successfully:`);
    console.log(
      `  - build/icon.png:      ${result.buildPng.width}x${result.buildPng.height} PNG (${result.buildPng.sizeBytes} bytes)`
    );
    console.log(
      `  - build/icon.ico:      [${result.buildIco.sizes.join(', ')}] px (${result.buildIco.entries.length} layers, ${result.buildIco.sizeBytes} bytes)`
    );
    console.log(
      `  - public/favicon.ico:  [${result.faviconIco.sizes.join(', ')}] px (${result.faviconIco.entries.length} layers, ${result.faviconIco.sizeBytes} bytes)`
    );
  } catch (err) {
    console.error('[MY ERP Icons] Error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
