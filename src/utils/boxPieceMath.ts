/**
 * Pure Box & Piece Stock Conversion & Formatting Utilities
 *
 * Canonical rule across the entire ERP:
 * - Inventory stock is ALWAYS stored in canonical base pieces (PCS) to guarantee
 *   zero double-counting across Purchases, Sales, Transfers, Returns, Stock Checking,
 *   Stock Master, and Reports.
 * - When a product defines `piecesPerBox > 1`, staff can purchase, store, view,
 *   and sell by Box OR loose Piece, with exact automatic conversion.
 */

export type StockUnitMode = 'piece' | 'box';

export interface BoxPieceBreakdown {
  fullBoxes: number;
  loosePieces: number;
  totalPieces: number;
  piecesPerBox: number;
  hasBoxConfig: boolean;
  /** Compact display label, e.g. "2 Box + 3 PCS (27 PCS)" or "15 PCS" */
  formattedLabel: string;
  /** Short badge label, e.g. "2B + 3P" or "15 PCS" */
  shortLabel: string;
}

/** Sanitize user-entered pieces-per-box (returns 0 if not configured / invalid). */
export function normalizePiecesPerBox(raw?: number | string | null): number {
  const n = Math.floor(Number(raw || 0));
  if (!Number.isFinite(n) || n <= 1) return 0;
  return n;
}

/** Calculate total pieces from box quantity and pieces-per-box. */
export function calculateTotalPiecesFromBoxes(
  boxQty: number,
  piecesPerBox: number
): number {
  const cleanBoxes = Math.max(0, Math.floor(Number(boxQty) || 0));
  const cleanPpb = Math.max(1, Math.floor(Number(piecesPerBox) || 1));
  return cleanBoxes * cleanPpb;
}

/**
 * Resolve canonical stock piece quantity for a Purchase or Sales line item.
 * Prevents double-counting by deriving ONE canonical integer piece count.
 */
export function resolveCanonicalPieceQty(params: {
  unit?: string;
  unitMode?: StockUnitMode;
  quantity?: number;
  boxQty?: number;
  piecesPerBox?: number;
  convertedQty?: number;
}): number {
  const isBoxMode =
    params.unitMode === 'box' ||
    String(params.unit || '').trim().toUpperCase() === 'BOX';
  const ppb = normalizePiecesPerBox(params.piecesPerBox);

  if (isBoxMode && ppb > 1) {
    const boxes = Math.max(
      0,
      Math.floor(Number(params.boxQty ?? params.quantity ?? 0))
    );
    if (boxes > 0) {
      return boxes * ppb;
    }
  }

  const conv = Math.floor(Number(params.convertedQty || 0));
  if (conv > 0) return conv;

  const qty = Math.floor(Number(params.quantity || 0));
  return Math.max(0, qty);
}

/** Split total available pieces into full boxes + loose pieces. */
export function splitPiecesToBoxesAndLoose(
  totalPiecesRaw: number,
  piecesPerBoxRaw?: number | null
): BoxPieceBreakdown {
  const totalPieces = Math.max(0, Math.floor(Number(totalPiecesRaw) || 0));
  const ppb = normalizePiecesPerBox(piecesPerBoxRaw);

  if (ppb <= 1) {
    return {
      fullBoxes: 0,
      loosePieces: totalPieces,
      totalPieces,
      piecesPerBox: 0,
      hasBoxConfig: false,
      formattedLabel: `${totalPieces} PCS`,
      shortLabel: `${totalPieces} PCS`,
    };
  }

  const fullBoxes = Math.floor(totalPieces / ppb);
  const loosePieces = totalPieces % ppb;

  let formattedLabel = '';
  let shortLabel = '';
  if (fullBoxes > 0 && loosePieces > 0) {
    formattedLabel = `${fullBoxes} Box + ${loosePieces} PCS (${totalPieces} PCS)`;
    shortLabel = `${fullBoxes}B+${loosePieces}P`;
  } else if (fullBoxes > 0) {
    formattedLabel = `${fullBoxes} Box (${totalPieces} PCS)`;
    shortLabel = `${fullBoxes} Box`;
  } else {
    formattedLabel = `${loosePieces} PCS`;
    shortLabel = `${loosePieces} PCS`;
  }

  return {
    fullBoxes,
    loosePieces,
    totalPieces,
    piecesPerBox: ppb,
    hasBoxConfig: true,
    formattedLabel,
    shortLabel,
  };
}
