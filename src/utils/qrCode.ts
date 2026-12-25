import {
  BarcodeFormat,
  DataMatrixWriter,
  EncodeHintType,
  QRCodeWriter,
} from '@zxing/library';

// SymbolShapeHint.FORCE_SQUARE = 1 (avoids TS2748 ambient const enum access under isolatedModules)
const DATA_MATRIX_FORCE_SQUARE = 1;

export interface QrMatrixResult {
  size: number;
  modules: boolean[][];
}

const qrWriter = new QRCodeWriter();
const qrMatrixCache = new Map<string, QrMatrixResult>();

const dataMatrixWriter = new DataMatrixWriter();
const dataMatrixCache = new Map<string, QrMatrixResult>();

/**
 * Synchronously generates a crisp square ISO/IEC 16022 ECC 200 DataMatrix (Zebra 2D Matrix)
 * using @zxing/library DataMatrixWriter (NOT a QR code).
 * Cached by payload for smooth scrolling through multi-label print preview lists.
 */
export function generateDataMatrix(rawValue: string): QrMatrixResult {
  const payload = (rawValue || '000001').trim() || '000001';
  const cached = dataMatrixCache.get(payload);
  if (cached) return cached;

  const encodeSquare = (text: string): QrMatrixResult => {
    const hints = new Map<EncodeHintType, unknown>();
    hints.set(EncodeHintType.DATA_MATRIX_SHAPE, DATA_MATRIX_FORCE_SQUARE);
    const bitMatrix = dataMatrixWriter.encode(text, BarcodeFormat.DATA_MATRIX, 0, 0, hints);
    const width = bitMatrix.getWidth();
    const height = bitMatrix.getHeight();
    const size = Math.max(width, height);
    const offsetX = Math.floor((size - width) / 2);
    const offsetY = Math.floor((size - height) / 2);
    const modules: boolean[][] = [];
    for (let y = 0; y < size; y++) {
      const row: boolean[] = [];
      for (let x = 0; x < size; x++) {
        const sx = x - offsetX;
        const sy = y - offsetY;
        row.push(sx >= 0 && sx < width && sy >= 0 && sy < height ? bitMatrix.get(sx, sy) : false);
      }
      modules.push(row);
    }
    return { size, modules };
  };

  try {
    const result = encodeSquare(payload);
    if (dataMatrixCache.size > 300) {
      dataMatrixCache.clear();
    }
    dataMatrixCache.set(payload, result);
    return result;
  } catch {
    const asciiFallback = payload.replace(/[^\x20-\x7E]/g, '') || '000001';
    try {
      const result = encodeSquare(asciiFallback);
      dataMatrixCache.set(payload, result);
      return result;
    } catch {
      return {
        size: 14,
        modules: Array.from({ length: 14 }, (_, y) =>
          Array.from({ length: 14 }, (_, x) => x === 0 || y === 13 || (y === 0 && x % 2 === 0) || (x === 13 && y % 2 === 1))
        ),
      };
    }
  }
}

/**
 * Synchronously generates a crisp boolean 2D QR code matrix using @zxing/library.
 * Cached by payload for smooth scrolling through multi-label print preview lists.
 */
export function generateQrMatrix(rawValue: string): QrMatrixResult {
  const payload = (rawValue || '000001').trim() || '000001';
  const cached = qrMatrixCache.get(payload);
  if (cached) return cached;

  try {
    const hints = new Map<EncodeHintType, unknown>();
    hints.set(EncodeHintType.MARGIN, 0);
    hints.set(EncodeHintType.ERROR_CORRECTION, 'M');
    const bitMatrix = qrWriter.encode(payload, BarcodeFormat.QR_CODE, 0, 0, hints);
    const width = bitMatrix.getWidth();
    const height = bitMatrix.getHeight();
    const size = Math.max(width, height);
    const modules: boolean[][] = [];
    for (let y = 0; y < size; y++) {
      const row: boolean[] = [];
      for (let x = 0; x < size; x++) {
        row.push(x < width && y < height ? bitMatrix.get(x, y) : false);
      }
      modules.push(row);
    }
    const result: QrMatrixResult = { size, modules };
    if (qrMatrixCache.size > 300) {
      qrMatrixCache.clear();
    }
    qrMatrixCache.set(payload, result);
    return result;
  } catch {
    // Minimal deterministic fallback matrix if encoder rejects unusual characters
    const fallbackPayload = payload.replace(/[^\x20-\x7E]/g, '') || '000001';
    try {
      const hints = new Map<EncodeHintType, unknown>();
      hints.set(EncodeHintType.MARGIN, 0);
      hints.set(EncodeHintType.ERROR_CORRECTION, 'L');
      const bitMatrix = qrWriter.encode(fallbackPayload, BarcodeFormat.QR_CODE, 0, 0, hints);
      const size = bitMatrix.getWidth();
      const modules: boolean[][] = Array.from({ length: size }, (_, y) =>
        Array.from({ length: size }, (_, x) => bitMatrix.get(x, y))
      );
      return { size, modules };
    } catch {
      return {
        size: 21,
        modules: Array.from({ length: 21 }, () => Array.from({ length: 21 }, () => false)),
      };
    }
  }
}

/**
 * Strips Arabic / RTL scripts so the Barcode Label Shop/Branch Name is strictly English ONLY
 * across all branches (Mobile, Watch, Perfume, Accessories) and never prints Arabic text in the header.
 */
export function sanitizeEnglishShopName(raw?: string | null): string {
  const input = (raw || '').trim();
  if (!input) return '';
  const stripped = input
    // Remove Arabic, Extended Arabic, Arabic Presentation Forms, and Hebrew ranges
    .replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0590-\u05FF]+/g, ' ')
    // Remove empty parentheses or brackets left after stripping Arabic
    .replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, ' ')
    // Collapse separators left dangling at edges
    .replace(/^\s*[|\/\\·•–—:-]+\s*/, '')
    .replace(/\s*[|\/\\·•–—:-]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Must contain at least one Latin letter or digit to be a valid English shop label
  return /[A-Za-z0-9]/.test(stripped) ? stripped : '';
}

/**
 * Cleans RAM/Storage spec values and returns empty string when empty or not applicable
 * (e.g., Watches, Perfumes, Accessories, "N/A", "None", "-").
 */
export function cleanBarcodeSpecPart(value?: string | null): string {
  const clean = (value || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (
    lower === 'n/a' ||
    lower === 'na' ||
    lower === 'none' ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower === '-' ||
    lower === '--' ||
    lower === '0' ||
    lower === '0gb' ||
    lower === '0 gb'
  ) {
    return '';
  }
  return clean;
}
