import * as XLSX from 'xlsx';
import { StockCheckItem } from '../types/erp';
import { printHtmlInHiddenIframe } from './directPrint';
import { formatProductDisplayName } from './productSpecFormat';

export type StockCheckMode = 'system' | 'manual';

export interface StockCheckExportOptions {
  items: StockCheckItem[];
  mode: StockCheckMode;
  branchName: string;
  shopName: string;
  sessionNumber?: string;
  checkedBy?: string;
  dateStr: string;
  rowsPerColumn?: number;
  columnsPerPage?: number;
}

export interface StockCheckColumnBlock {
  blockIndex: number;
  startSn: number;
  endSn: number;
  items: Array<{ sn: number; item: StockCheckItem }>;
}

/**
 * Splits items into fixed-size column blocks (default 40 items per column, supports 30-45)
 * for clean column-by-column display, dense Excel grids, and multi-column PDF/Print sheets.
 */
export function buildStockCheckColumnBlocks(
  items: StockCheckItem[],
  rowsPerColumn = 40
): StockCheckColumnBlock[] {
  const safeRows = Math.max(20, Math.min(45, Math.round(rowsPerColumn) || 40));
  const blocks: StockCheckColumnBlock[] = [];
  for (let i = 0; i < items.length; i += safeRows) {
    const slice = items.slice(i, i + safeRows).map((item, offset) => ({
      sn: i + offset + 1,
      item,
    }));
    blocks.push({
      blockIndex: blocks.length,
      startSn: i + 1,
      endSn: i + slice.length,
      items: slice,
    });
  }
  return blocks;
}

function escapeHtml(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSpreadsheetCell(val: string): string {
  const trimmed = val.trimStart();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${val}`;
  }
  return val;
}

function resolveDisplayCode(it: StockCheckItem): string {
  return (it.barcode || it.itemCode || it.itemId || '').trim();
}

function resolveSystemCountValue(it: StockCheckItem): number {
  return it.physicalCount !== null && it.physicalCount !== undefined ? it.physicalCount : it.systemStock;
}

function resolveSystemDiffValue(it: StockCheckItem): number {
  return resolveSystemCountValue(it) - it.systemStock;
}

function formatDiffLabel(diff: number): string {
  if (diff === 0) return '0';
  return diff > 0 ? `+${diff}` : String(diff);
}

/**
 * Builds the dense Excel workbook (.xlsx) strictly for Stock Checking:
 * - Sheet 1 ("Stock Check Grid"): Clean column-by-column 2-block grid (40-45 rows per page)
 * - Sheet 2 ("All Items"): Flat compact table for Excel filtering/sorting
 * Manual Check leaves Stock Count completely blank; System Check auto-populates quantities.
 */
export function buildStockCheckingWorkbook(options: StockCheckExportOptions): XLSX.WorkBook {
  const {
    items,
    mode,
    branchName,
    shopName,
    sessionNumber,
    checkedBy,
    dateStr,
  } = options;
  const rowsPerColumn = Math.max(30, Math.min(45, Math.round(options.rowsPerColumn || 40)));
  const columnsPerPage = Math.max(1, Math.min(2, Math.round(options.columnsPerPage || 2)));
  const isManual = mode === 'manual';

  const blocks = buildStockCheckColumnBlocks(items, rowsPerColumn);
  const gridRows: (string | number)[][] = [];
  const rowHeights: Array<{ hpt: number }> = [];

  const titleModeLabel = isManual
    ? 'MANUAL CHECK (BLANK COUNT SHEET)'
    : 'SYSTEM CHECK (AUTO-POPULATED STOCK)';

  // Compact top banner rows
  gridRows.push([
    sanitizeSpreadsheetCell(`${shopName} — STOCK CHECKING SHEET (${titleModeLabel})`),
  ]);
  rowHeights.push({ hpt: 18 });

  gridRows.push([
    sanitizeSpreadsheetCell(
      `Branch: ${branchName} | Date: ${dateStr}${sessionNumber ? ` | Ref: ${sessionNumber}` : ''}${
        checkedBy ? ` | Staff: ${checkedBy}` : ''
      } | Items: ${items.length} | Layout: ${rowsPerColumn} rows/col`
    ),
  ]);
  rowHeights.push({ hpt: 14 });

  const blockHeaders = isManual
    ? ['#', 'Barcode / Code', 'Product Name', 'Physical Count']
    : ['#', 'Barcode / Code', 'Product Name', 'Sys', 'Count', 'Diff'];

  const emptyBlockRow = blockHeaders.map(() => '');

  const totalPages = Math.max(1, Math.ceil(blocks.length / columnsPerPage));

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const pageBlocks: Array<StockCheckColumnBlock | null> = [];
    for (let c = 0; c < columnsPerPage; c++) {
      pageBlocks.push(blocks[pageIdx * columnsPerPage + c] || null);
    }

    if (pageIdx > 0) {
      gridRows.push([]);
      rowHeights.push({ hpt: 6 });
    }

    // Header row for this page's column blocks
    const headerRow: (string | number)[] = [];
    pageBlocks.forEach((_, cIdx) => {
      if (cIdx > 0) headerRow.push(''); // narrow spacer column between column blocks
      headerRow.push(...blockHeaders);
    });
    gridRows.push(headerRow);
    rowHeights.push({ hpt: 16 });

    const maxRowsInPage = Math.max(
      1,
      ...pageBlocks.map((b) => (b ? b.items.length : 0))
    );

    for (let r = 0; r < maxRowsInPage; r++) {
      const rowData: (string | number)[] = [];
      pageBlocks.forEach((blk, cIdx) => {
        if (cIdx > 0) rowData.push('');
        const entry = blk?.items[r];
        if (!entry) {
          rowData.push(...emptyBlockRow);
          return;
        }
        const { sn, item } = entry;
        const codeStr = sanitizeSpreadsheetCell(resolveDisplayCode(item));
        const nameStr = sanitizeSpreadsheetCell(formatProductDisplayName(item.productName, item.ram, item.storage));

        if (isManual) {
          // Manual Check Mode: stock count cell is strictly blank
          rowData.push(sn, codeStr, nameStr, '');
        } else {
          const countVal = resolveSystemCountValue(item);
          const diffVal = countVal - item.systemStock;
          rowData.push(sn, codeStr, nameStr, item.systemStock, countVal, diffVal);
        }
      });
      gridRows.push(rowData);
      rowHeights.push({ hpt: 13.5 });
    }
  }

  const wsGrid = XLSX.utils.aoa_to_sheet(gridRows);
  const singleBlockCols = isManual
    ? [{ wch: 4.5 }, { wch: 15 }, { wch: 30 }, { wch: 13 }]
    : [{ wch: 4.5 }, { wch: 14 }, { wch: 26 }, { wch: 6.5 }, { wch: 7 }, { wch: 6.5 }];
  const allCols: Array<{ wch: number }> = [];
  for (let c = 0; c < columnsPerPage; c++) {
    if (c > 0) allCols.push({ wch: 2.2 });
    allCols.push(...singleBlockCols);
  }
  wsGrid['!cols'] = allCols;
  wsGrid['!rows'] = rowHeights;

  // Compact landscape print margins for Excel printing (fits 40-45 rows per page cleanly)
  (wsGrid as any)['!margins'] = {
    left: 0.25,
    right: 0.25,
    top: 0.3,
    bottom: 0.3,
    header: 0.15,
    footer: 0.15,
  };
  (wsGrid as any)['!pageSetup'] = {
    orientation: 'landscape',
    paperSize: 9, // A4
    fitToWidth: 1,
    fitToHeight: 0,
  };

  // Sheet 2: Compact flat table for easy Excel filtering/sorting
  const flatRows: (string | number)[][] = [
    isManual
      ? ['#', 'Barcode / Code', 'Product Name', 'Category', 'Physical Count', 'Remarks']
      : ['#', 'Barcode / Code', 'Product Name', 'Category', 'System Stock', 'Physical Count', 'Short', 'Excess', 'Status'],
    ...items.map((it, idx) => {
      const codeStr = sanitizeSpreadsheetCell(resolveDisplayCode(it));
      const nameStr = sanitizeSpreadsheetCell(formatProductDisplayName(it.productName, it.ram, it.storage));
      const catStr = sanitizeSpreadsheetCell(it.category || '');
      if (isManual) {
        return [idx + 1, codeStr, nameStr, catStr, '', ''];
      }
      const cnt = resolveSystemCountValue(it);
      const diff = cnt - it.systemStock;
      const shortQ = diff < 0 ? Math.abs(diff) : 0;
      const excessQ = diff > 0 ? diff : 0;
      const st = shortQ > 0 ? 'Short Stock' : excessQ > 0 ? 'Excess Stock' : 'Stock OK';
      return [idx + 1, codeStr, nameStr, catStr, it.systemStock, cnt, shortQ, excessQ, st];
    }),
  ];
  const wsFlat = XLSX.utils.aoa_to_sheet(flatRows);
  wsFlat['!cols'] = isManual
    ? [{ wch: 5 }, { wch: 16 }, { wch: 34 }, { wch: 16 }, { wch: 14 }, { wch: 18 }]
    : [{ wch: 5 }, { wch: 16 }, { wch: 34 }, { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 13 }];
  wsFlat['!rows'] = flatRows.map((_, i) => ({ hpt: i === 0 ? 17 : 13.5 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsGrid, 'Stock Check Grid');
  XLSX.utils.book_append_sheet(wb, wsFlat, 'All Items');
  return wb;
}

export function exportStockCheckingExcel(options: StockCheckExportOptions): string {
  const wb = buildStockCheckingWorkbook(options);
  const safeBranch = (options.branchName || 'Branch').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const modeTag = options.mode === 'manual' ? 'ManualCheck' : 'SystemCheck';
  const fileName = `StockCheck_${modeTag}_${safeBranch}_${options.dateStr}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

// ---------------------------------------------------------------------------
// ISO/IEC 15417 Code 128B Vector Barcode Encoder (Zero external dependencies)
// Renders razor-sharp scannable Zebra-style bars in both PDF & A4 Print HTML
// ---------------------------------------------------------------------------

const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

/**
 * Encodes an ASCII string into ISO/IEC 15417 Code 128 bar/space module widths.
 * Automatically uses double-density Code 128C for numeric barcodes (half the bars,
 * much cleaner and sharper on A4 sheets) and Code 128B for alphanumeric codes.
 */
export function encodeCode128BModules(rawValue: string): { widths: number[]; totalModules: number } | null {
  const clean = String(rawValue || '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  if (!clean) return null;

  const isPureDigits = /^\d{4,}$/.test(clean);
  const codes: number[] = [];

  if (isPureDigits) {
    // Code 128C packs 2 digits per symbol for crisp, spacious, non-smudged bars
    codes.push(105); // Start Code C
    let i = 0;
    while (i + 1 < clean.length) {
      codes.push(parseInt(clean.slice(i, i + 2), 10));
      i += 2;
    }
    if (i < clean.length) {
      codes.push(100); // Switch to Code B for trailing single digit
      codes.push(clean.charCodeAt(i) - 32);
    }
  } else {
    codes.push(104); // Start Code B
    for (let i = 0; i < clean.length; i++) {
      codes.push(clean.charCodeAt(i) - 32);
    }
  }

  let checksum = codes[0];
  for (let i = 1; i < codes.length; i++) {
    checksum += codes[i] * i;
  }
  codes.push(checksum % 103);
  codes.push(106); // Stop code

  const widths: number[] = [];
  let totalModules = 0;
  for (const code of codes) {
    const pat = CODE128_PATTERNS[code];
    if (!pat) continue;
    for (let j = 0; j < pat.length; j++) {
      const w = Number(pat[j]);
      widths.push(w);
      totalModules += w;
    }
  }
  return totalModules > 0 ? { widths, totalModules } : null;
}

/**
 * Builds a crisp, compact, centered inline SVG Code 128 barcode for A4 browser printing.
 */
function buildCode128SvgHtml(codeValue: string): string {
  const encoded = encodeCode128BModules(codeValue);
  if (!encoded) return '';
  const quietModules = 10;
  const viewW = encoded.totalModules + quietModules * 2;
  const viewH = 22;
  let x = quietModules;
  const rects: string[] = [];
  for (let i = 0; i < encoded.widths.length; i++) {
    const w = encoded.widths[i];
    if (i % 2 === 0) {
      rects.push(`<rect x="${x}" y="0" width="${w}" height="${viewH}" fill="#000000"/>`);
    }
    x += w;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="xMidYMid meet" class="sc-bc-svg" aria-label="${escapeHtml(codeValue)}"><rect x="0" y="0" width="${viewW}" height="${viewH}" fill="#ffffff"/>${rects.join('')}</svg>`;
}

/**
 * Generates clean, crisp, full-width A4 Portrait print HTML for Stock Checking
 * with a compact, scannable Code 128 barcode column right next to Barcode / Code.
 */
export function buildStockCheckingDensePrintHtml(options: StockCheckExportOptions): string {
  const {
    items,
    mode,
    branchName,
    shopName,
    sessionNumber,
    checkedBy,
    dateStr,
  } = options;
  const rowsPerPage = 28;
  const isManual = mode === 'manual';

  const blocks = buildStockCheckColumnBlocks(items, rowsPerPage);
  const totalPages = Math.max(1, blocks.length);
  const modeTitle = isManual
    ? 'MANUAL CHECK — BLANK COUNT SHEET'
    : 'SYSTEM CHECK — AUTO-POPULATED SHEET';

  const pagesHtml: string[] = [];

  for (let p = 0; p < totalPages; p++) {
    const blk = blocks[p];
    const rowsHtml = blk
      ? blk.items
          .map(({ sn, item }) => {
            const rawCode = resolveDisplayCode(item);
            const code = escapeHtml(rawCode);
            const barcodeSvg = buildCode128SvgHtml(rawCode);
            const name = escapeHtml(formatProductDisplayName(item.productName, item.ram, item.storage));
            if (isManual) {
              return `<tr>
                <td class="c-sn">${sn}</td>
                <td class="c-code">${code}</td>
                <td class="c-bc">${barcodeSvg}</td>
                <td class="c-name">${name}</td>
                <td class="c-blank"></td>
              </tr>`;
            }
            const cnt = resolveSystemCountValue(item);
            const diff = resolveSystemDiffValue(item);
            const diffCls = diff < 0 ? 'c-neg' : diff > 0 ? 'c-pos' : 'c-zero';
            return `<tr>
              <td class="c-sn">${sn}</td>
              <td class="c-code">${code}</td>
              <td class="c-bc">${barcodeSvg}</td>
              <td class="c-name">${name}</td>
              <td class="c-num">${item.systemStock}</td>
              <td class="c-num c-bold">${cnt}</td>
              <td class="c-num ${diffCls}">${escapeHtml(formatDiffLabel(diff))}</td>
            </tr>`;
          })
          .join('')
      : '';

    const firstSn = blk?.startSn ?? 0;
    const lastSn = blk?.endSn ?? 0;

    pagesHtml.push(`
      <section class="sc-page ${p < totalPages - 1 ? 'sc-page-break' : ''}">
        <header class="sc-header">
          <div class="sc-h-left">
            <span class="sc-shop">${escapeHtml(shopName)}</span>
            <span class="sc-sep">|</span>
            <span class="sc-mode">${escapeHtml(modeTitle)}</span>
          </div>
          <div class="sc-h-right">
            <span>Branch: <strong>${escapeHtml(branchName)}</strong></span>
            ${sessionNumber ? `<span>Ref: <strong>${escapeHtml(sessionNumber)}</strong></span>` : ''}
            <span>Date: <strong>${escapeHtml(dateStr)}</strong></span>
            <span>Items: <strong>${firstSn}-${lastSn} / ${items.length}</strong></span>
            <span>Page <strong>${p + 1}/${totalPages}</strong></span>
          </div>
        </header>
        <table class="sc-grid">
          <colgroup>
            ${
              isManual
                ? `<col style="width:5%;" /><col style="width:16%;" /><col style="width:19%;" /><col style="width:46%;" /><col style="width:14%;" />`
                : `<col style="width:5%;" /><col style="width:15%;" /><col style="width:18%;" /><col style="width:42%;" /><col style="width:6.5%;" /><col style="width:7%;" /><col style="width:6.5%;" />`
            }
          </colgroup>
          <thead>
            <tr>
              <th class="c-sn">#</th>
              <th class="c-left">Barcode / Code</th>
              <th class="c-center">Scan Barcode</th>
              <th class="c-left">Product Name</th>
              ${
                isManual
                  ? `<th class="c-center">Stock Count</th>`
                  : `<th class="c-num">Sys</th><th class="c-num">Count</th><th class="c-num">Diff</th>`
              }
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <footer class="sc-footer">
          <span>Checked By: ${escapeHtml(checkedBy || '____________________')}</span>
          <span>Verified By: ________________________</span>
          <span>Signature &amp; Date: ________________________</span>
        </footer>
      </section>
    `);
  }

  return `
    <style>
      .sc-page {
        width: 100%;
        font-family: Arial, Helvetica, sans-serif;
        color: #000000;
        background: #ffffff;
        box-sizing: border-box;
      }
      .sc-page-break {
        page-break-after: always;
        break-after: page;
      }
      .sc-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: baseline;
        gap: 6px;
        border-bottom: 1.5pt solid #000000;
        padding-bottom: 4px;
        margin-bottom: 6px;
        font-size: 9.5px;
      }
      .sc-shop {
        font-weight: 800;
        font-size: 12px;
        text-transform: uppercase;
      }
      .sc-sep {
        margin: 0 5px;
        color: #555;
      }
      .sc-mode {
        font-weight: 700;
        font-size: 9.5px;
        padding: 1.5px 6px;
        border: 1px solid #000;
        letter-spacing: 0.02em;
      }
      .sc-h-right {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        font-size: 9px;
        white-space: nowrap;
      }
      .sc-grid {
        width: 100%;
        border-collapse: collapse;
        table-layout: fixed;
        font-size: 9.5px;
        line-height: 1.2;
      }
      .sc-grid th, .sc-grid td {
        border: 0.75pt solid #111111;
        padding: 3px 4px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        vertical-align: middle;
      }
      .sc-grid thead th {
        background: #e5e7eb;
        font-weight: 700;
        font-size: 9px;
        text-transform: uppercase;
        padding: 4.5px 4px;
      }
      .sc-grid tbody tr {
        height: 24px;
      }
      .sc-grid tbody tr:nth-child(even) td:not(.c-blank):not(.c-bc) {
        background: #f8fafc;
      }
      .c-sn { text-align: center; font-family: monospace; font-weight: 700; color: #111; }
      .c-code { font-family: monospace; font-weight: 700; text-align: left; }
      .c-bc { background: #ffffff !important; padding: 3px 6px !important; text-align: center; }
      .sc-bc-svg { max-width: 105px; width: auto; height: 15px; margin: 0 auto; display: block; shape-rendering: crispEdges; }
      .c-name { text-align: left; font-weight: 600; }
      .c-left { text-align: left; }
      .c-center { text-align: center; }
      .c-num { text-align: right; font-family: monospace; font-variant-numeric: tabular-nums; font-size: 10px; }
      .c-bold { font-weight: 700; }
      .c-blank { background: #ffffff !important; }
      .c-neg { color: #b91c1c; font-weight: 700; }
      .c-pos { color: #1d4ed8; font-weight: 700; }
      .c-zero { color: #166534; }
      .sc-footer {
        display: flex;
        justify-content: space-between;
        margin-top: 8px;
        padding-top: 4px;
        border-top: 0.75pt solid #333;
        font-size: 9px;
      }
    </style>
    ${pagesHtml.join('')}
  `;
}

export function printStockCheckingDenseSheet(options: StockCheckExportOptions): void {
  const html = buildStockCheckingDensePrintHtml(options);
  const modeTag = options.mode === 'manual' ? 'Manual-Check' : 'System-Check';
  printHtmlInHiddenIframe(html, {
    title: `Stock-Checking-${modeTag}-${options.branchName}-${options.dateStr}`,
    pageCss: 'size: A4 portrait; margin: 7mm 7mm;',
    dir: 'ltr',
    excludeGlobalStyles: true,
  });
}

// ---------------------------------------------------------------------------
// Direct Vector PDF 1.4 Generator (Full-Width A4 + Scannable Code 128B Bars)
// ---------------------------------------------------------------------------

function cleanPdfAscii(raw: string | number | null | undefined, maxChars?: number): string {
  const clean = String(raw ?? '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return maxChars && clean.length > maxChars
    ? `${clean.slice(0, Math.max(1, maxChars - 1))}.`
    : clean;
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Draws a crisp, compact ISO/IEC 15417 Code 128 vector barcode centered inside a PDF cell.
 * Capped bar height (~13 pt) and module width (max 0.68 pt) with generous white quiet zones
 * so bars never look oversized or smudged, while scanning cleanly on Zebra/USB/camera scanners.
 */
function drawPdfCode128Barcode(
  cmds: string[],
  codeValue: string,
  cellX: number,
  cellBottomY: number,
  cellW: number,
  cellH: number
): void {
  const encoded = encodeCode128BModules(codeValue);
  if (!encoded) return;

  const padX = 5;
  const padY = 4.5;
  const quietModules = 10;
  const availW = Math.max(20, cellW - padX * 2);
  const barH = Math.max(9.5, Math.min(13.5, cellH - padY * 2));
  const totalWithQuiet = encoded.totalModules + quietModules * 2;
  // Cap module width so short barcodes stay neat & slender instead of thick black blocks
  const moduleW = Math.min(0.68, availW / totalWithQuiet);
  const actualBarsW = encoded.totalModules * moduleW;
  const startX = cellX + (cellW - actualBarsW) / 2;
  const barY = cellBottomY + (cellH - barH) / 2;

  // Crisp pure white background behind barcode for maximum scanner contrast
  cmds.push('1 1 1 rg');
  cmds.push(
    `${(cellX + 0.6).toFixed(2)} ${(cellBottomY + 0.6).toFixed(2)} ${(cellW - 1.2).toFixed(2)} ${(cellH - 1.2).toFixed(2)} re f`
  );
  cmds.push('0 0 0 rg');

  let curX = startX;
  for (let i = 0; i < encoded.widths.length; i++) {
    const wPts = encoded.widths[i] * moduleW;
    if (i % 2 === 0) {
      cmds.push(`${curX.toFixed(3)} ${barY.toFixed(2)} ${wPts.toFixed(3)} ${barH.toFixed(2)} re f`);
    }
    curX += wPts;
  }
}

/**
 * Generates a real, self-contained vector PDF 1.4 binary (Uint8Array) of the full-width
 * A4 Stock Checking sheet with a compact, scannable Code 128 barcode column next to Barcode / Code.
 */
export function buildStockCheckingPdfBytes(options: StockCheckExportOptions): Uint8Array {
  const {
    items,
    mode,
    branchName,
    shopName,
    sessionNumber,
    checkedBy,
    dateStr,
  } = options;
  const isManual = mode === 'manual';

  // Full-width A4 Portrait dimensions in PDF points (1 pt = 1/72 inch)
  const pageW = 595.28;
  const pageH = 841.89;
  const marginL = 20;
  const marginR = 20;
  const marginT = 22;
  const marginB = 20;
  const headerH = 34;
  const footerH = 18;
  const tableHeaderH = 20;

  const usableW = pageW - marginL - marginR; // 555.28 pt full A4 width
  const gridTopY = pageH - marginT - headerH;
  const gridBottomY = marginB + footerH;
  const availRowsH = gridTopY - tableHeaderH - gridBottomY;

  // Clean, compact, readable row height (~24.5pt) with neat centered scannable barcodes
  const rowsPerPage = 29;
  const rowH = Number((availRowsH / rowsPerPage).toFixed(2));
  const fontSize = 8.6;
  const headerFontSize = 8.2;

  const blocks = buildStockCheckColumnBlocks(items, rowsPerPage);
  const totalPages = Math.max(1, blocks.length);
  const modeLabel = isManual ? 'MANUAL CHECK (BLANK COUNT)' : 'SYSTEM CHECK (AUTO-POPULATED)';

  // Full-width A4 column layout with slim, neat Scannable Barcode column right beside Barcode/Code
  const colDefs = isManual
    ? [
        { label: '#', ratio: 0.05, align: 'center' as const },
        { label: 'Barcode / Code', ratio: 0.16, align: 'left' as const },
        { label: 'Scan Barcode', ratio: 0.19, align: 'center' as const },
        { label: 'Product Name', ratio: 0.46, align: 'left' as const },
        { label: 'Stock Count', ratio: 0.14, align: 'center' as const },
      ]
    : [
        { label: '#', ratio: 0.05, align: 'center' as const },
        { label: 'Barcode / Code', ratio: 0.15, align: 'left' as const },
        { label: 'Scan Barcode', ratio: 0.18, align: 'center' as const },
        { label: 'Product Name', ratio: 0.42, align: 'left' as const },
        { label: 'Sys', ratio: 0.065, align: 'right' as const },
        { label: 'Count', ratio: 0.07, align: 'right' as const },
        { label: 'Diff', ratio: 0.065, align: 'right' as const },
      ];

  const colWidths = colDefs.map((c) => c.ratio * usableW);
  const approxCharWidth = (fs: number) => fs * 0.53;

  const drawText = (
    cmds: string[],
    text: string,
    x: number,
    y: number,
    fs: number,
    bold = false,
    align: 'left' | 'right' | 'center' = 'left',
    cellW = 0,
    maxChars?: number
  ) => {
    const cleaned = cleanPdfAscii(text, maxChars);
    if (!cleaned) return;
    let drawX = x;
    if (align === 'right' && cellW > 0) {
      const estW = cleaned.length * approxCharWidth(fs);
      drawX = Math.max(x + 2, x + cellW - estW - 3.5);
    } else if (align === 'center' && cellW > 0) {
      const estW = cleaned.length * approxCharWidth(fs);
      drawX = Math.max(x + 2, x + (cellW - estW) / 2);
    } else {
      drawX = x + 3.5;
    }
    const escaped = escapePdfLiteral(cleaned);
    cmds.push(
      `BT /${bold ? 'F2' : 'F1'} ${fs.toFixed(1)} Tf ${drawX.toFixed(2)} ${y.toFixed(2)} Td (${escaped}) Tj ET`
    );
  };

  const pageStreams: string[] = [];

  for (let p = 0; p < totalPages; p++) {
    const cmds: string[] = [];
    const blk = blocks[p] || null;
    const firstSn = blk?.startSn ?? 0;
    const lastSn = blk?.endSn ?? 0;

    // Header title (Row 1) + Branch/Meta (Row 2) + crisp bottom rule
    cmds.push('0 0 0 rg 0 0 0 RG');
    drawText(
      cmds,
      `${shopName.toUpperCase()}  —  STOCK CHECKING (${modeLabel})`,
      marginL - 3.5,
      pageH - marginT - 11,
      11,
      true
    );
    drawText(
      cmds,
      `Branch: ${branchName}${sessionNumber ? `  |  Ref: ${sessionNumber}` : ''}  |  Date: ${dateStr}`,
      marginL - 3.5,
      pageH - marginT - 24,
      8.5,
      false
    );
    drawText(
      cmds,
      `Items: ${firstSn}-${lastSn} / ${items.length}  |  Page ${p + 1} / ${totalPages}`,
      marginL,
      pageH - marginT - 24,
      8.5,
      true,
      'right',
      usableW
    );
    cmds.push(
      `1.2 w ${marginL.toFixed(2)} ${(gridTopY + 4).toFixed(2)} m ${(pageW - marginR).toFixed(2)} ${(gridTopY + 4).toFixed(2)} l S`
    );

    if (blk && blk.items.length > 0) {
      const startX = marginL;
      const numRows = blk.items.length;
      const totalBlockH = tableHeaderH + numRows * rowH;
      const bottomY = gridTopY - totalBlockH;

      // Shaded table header background
      cmds.push('0.89 0.91 0.94 rg');
      cmds.push(
        `${startX.toFixed(2)} ${(gridTopY - tableHeaderH).toFixed(2)} ${usableW.toFixed(2)} ${tableHeaderH.toFixed(2)} re f`
      );

      // Subtle zebra stripes for even rows (skip blank count column in manual mode)
      const stripeW = isManual ? usableW - colWidths[colWidths.length - 1] : usableW;
      cmds.push('0.965 0.975 0.985 rg');
      for (let r = 0; r < numRows; r++) {
        if (r % 2 === 1) {
          const ry = gridTopY - tableHeaderH - (r + 1) * rowH;
          cmds.push(`${startX.toFixed(2)} ${ry.toFixed(2)} ${stripeW.toFixed(2)} ${rowH.toFixed(2)} re f`);
        }
      }

      // Crisp gridlines (outer + horizontal + vertical)
      cmds.push('0 0 0 rg 0.15 0.15 0.15 RG 0.55 w');
      cmds.push(
        `${startX.toFixed(2)} ${gridTopY.toFixed(2)} m ${(startX + usableW).toFixed(2)} ${gridTopY.toFixed(2)} l S`
      );
      cmds.push(
        `${startX.toFixed(2)} ${(gridTopY - tableHeaderH).toFixed(2)} m ${(startX + usableW).toFixed(2)} ${(gridTopY - tableHeaderH).toFixed(2)} l S`
      );
      for (let r = 1; r <= numRows; r++) {
        const y = gridTopY - tableHeaderH - r * rowH;
        cmds.push(`${startX.toFixed(2)} ${y.toFixed(2)} m ${(startX + usableW).toFixed(2)} ${y.toFixed(2)} l S`);
      }
      let vx = startX;
      cmds.push(`${vx.toFixed(2)} ${gridTopY.toFixed(2)} m ${vx.toFixed(2)} ${bottomY.toFixed(2)} l S`);
      for (const cw of colWidths) {
        vx += cw;
        cmds.push(`${vx.toFixed(2)} ${gridTopY.toFixed(2)} m ${vx.toFixed(2)} ${bottomY.toFixed(2)} l S`);
      }

      // Header labels
      cmds.push('0 0 0 rg');
      let hx = startX;
      const headerTextY = gridTopY - tableHeaderH + (tableHeaderH - headerFontSize) / 2 + 1.5;
      colDefs.forEach((col, ci) => {
        drawText(cmds, col.label, hx, headerTextY, headerFontSize, true, col.align, colWidths[ci]);
        hx += colWidths[ci];
      });

      // Data rows (with scannable Code 128B vector barcode right beside Barcode/Code)
      blk.items.forEach(({ sn, item }, rIdx) => {
        const rowBottomY = gridTopY - tableHeaderH - (rIdx + 1) * rowH;
        const textY = rowBottomY + (rowH - fontSize) / 2 + 1.4;
        const codeMaxChars = Math.max(10, Math.floor((colWidths[1] - 7) / approxCharWidth(fontSize)));
        const nameMaxChars = Math.max(18, Math.floor((colWidths[3] - 7) / approxCharWidth(fontSize)));

        const rawCode = resolveDisplayCode(item);
        const rawName = formatProductDisplayName(item.productName, item.ram, item.storage);

        let rx = startX;
        // Col 0: #
        drawText(cmds, String(sn), rx, textY, fontSize, true, 'center', colWidths[0]);
        rx += colWidths[0];

        // Col 1: Barcode / Code
        drawText(cmds, rawCode, rx, textY, fontSize, true, 'left', colWidths[1], codeMaxChars);
        rx += colWidths[1];

        // Col 2: Scannable Code 128B Vector Barcode
        drawPdfCode128Barcode(cmds, rawCode, rx, rowBottomY, colWidths[2], rowH);
        rx += colWidths[2];

        // Col 3: Product Name
        drawText(cmds, rawName, rx, textY, fontSize, false, 'left', colWidths[3], nameMaxChars);
        rx += colWidths[3];

        if (!isManual) {
          const cnt = resolveSystemCountValue(item);
          const diff = cnt - item.systemStock;
          drawText(cmds, String(item.systemStock), rx, textY, fontSize, false, 'right', colWidths[4]);
          rx += colWidths[4];
          drawText(cmds, String(cnt), rx, textY, fontSize, true, 'right', colWidths[5]);
          rx += colWidths[5];
          drawText(cmds, formatDiffLabel(diff), rx, textY, fontSize, diff !== 0, 'right', colWidths[6]);
        }
        // In Manual Check Mode, Col 4 (Stock Count) is intentionally left 100% blank!
      });
    }

    // Footer signature strip
    cmds.push('0 0 0 rg 0.25 0.25 0.25 RG 0.6 w');
    cmds.push(
      `${marginL.toFixed(2)} ${(marginB + footerH - 2).toFixed(2)} m ${(pageW - marginR).toFixed(2)} ${(marginB + footerH - 2).toFixed(2)} l S`
    );
    drawText(
      cmds,
      `Checked By: ${checkedBy || '____________________'}`,
      marginL - 3.5,
      marginB + 3,
      8.2,
      false
    );
    drawText(
      cmds,
      'Verified By: ______________________',
      marginL,
      marginB + 3,
      8.2,
      false,
      'center',
      usableW
    );
    drawText(
      cmds,
      'Signature & Date: ______________________',
      marginL,
      marginB + 3,
      8.2,
      false,
      'right',
      usableW
    );

    pageStreams.push(cmds.join('\n'));
  }

  // Assemble PDF 1.4 document with exact byte offsets
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let byteOffset = 0;
  const offsets: number[] = [0]; // object 0 is free

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const writeObj = (objNum: number, body: string) => {
    offsets[objNum] = byteOffset;
    pushStr(`${objNum} 0 obj\n${body}\nendobj\n`);
  };

  const pageObjNums: number[] = [];
  const firstPageObjNum = 5;
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjNums.push(firstPageObjNum + i * 2 + 1);
  }

  // 1: Catalog
  writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  // 2: Pages
  writeObj(
    2,
    `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`
  );
  // 3 & 4: Standard Helvetica & Helvetica-Bold fonts
  writeObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  writeObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  // Content stream + Page object pairs
  pageStreams.forEach((streamStr, idx) => {
    const contentObjNum = firstPageObjNum + idx * 2;
    const pageObjNum = contentObjNum + 1;
    const streamLen = encoder.encode(streamStr).length;
    writeObj(contentObjNum, `<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);
    writeObj(
      pageObjNum,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    );
  });

  const xrefStart = byteOffset;
  const totalObjs = offsets.length;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < totalObjs; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  const result = new Uint8Array(byteOffset);
  let pos = 0;
  for (const chunk of chunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  return result;
}

export function exportStockCheckingPdf(options: StockCheckExportOptions): string {
  const pdfBytes = buildStockCheckingPdfBytes(options);
  const safeBranch = (options.branchName || 'Branch').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const modeTag = options.mode === 'manual' ? 'ManualCheck' : 'SystemCheck';
  const fileName = `StockCheck_${modeTag}_${safeBranch}_${options.dateStr}.pdf`;

  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fileName;
}
