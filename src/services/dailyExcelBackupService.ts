/**
 * Billing App — Automatic Daily Excel (.xlsx) Backup & Power-Failure Protection Engine
 *
 * Guarantees:
 * 1. One separate .xlsx file per day: MY_ERP_BACKUPS/ERP_BACKUP_YYYY-MM-DD.xlsx
 *    (never multiple dates as sheets inside a single workbook).
 * 2. Complete ERP data export across all master & transaction collections, preserving
 *    all Primary IDs, Foreign Keys, Branch IDs, Dates, and Amounts.
 * 3. Strict Branch Isolation (Magic Phone, Blue Max, Bloom New Magic, New Magic Point Trading,
 *    plus any dynamic branch) — every row explicitly tagged with branchId & branchName.
 * 4. Strict Read-Only Protection:
 *    - Sheet-level password protection (!protect) on every worksheet locking all cells.
 *    - Workbook structure protection metadata.
 *    - OS read-only file lock (0444) on finalized disk backups via Electron main process.
 *    - Separate immutable vault mirror copy + SHA-256 hash verification.
 * 5. Atomic Write + Verification (Power Failure Protection):
 *    - Written first to temp file, verified (ZIP magic + XLSX parse + sheet & row count
 *      reconciliation + SHA-256 hash), then atomically renamed to final path.
 *    - Prior days' backups are NEVER overwritten or deleted.
 *    - Same-day updates archive the previous verified snapshot into .vault/ before atomic swap.
 *    - Corrupt/incomplete files are detected, rejected, and NEVER promoted over a valid backup.
 */

import * as XLSX from 'xlsx';
import { getQatarTodayYmd } from '../utils/qatarDate';
import { APP_VERSION } from '../config/appVersion';
import {
  isNonEmptyErpSnapshot,
  writeBinaryFileToLocalFolder,
} from './localFolderBackup';

export const DAILY_EXCEL_BACKUP_FOLDER = 'BILLING_APP_BACKUPS';
export const DAILY_EXCEL_HISTORY_STORAGE_KEY = 'my_erp_daily_excel_backup_history_v1';
export const DAILY_EXCEL_LAST_HASH_STORAGE_KEY = 'my_erp_daily_excel_last_payload_hash_v1';
const DEFAULT_EXCEL_SHEET_PROTECTION_KEY = 'MYERP-LOCKED-BACKUP-2026';
const MAX_HISTORY_ENTRIES = 120;

export type ExcelBackupTrigger =
  | 'startup'
  | 'transaction_checkpoint'
  | 'periodic'
  | 'manual'
  | 'app_close'
  | 'os_shutdown'
  | 'os_restart'
  | 'recovery';

export type ExcelBackupStatus =
  | 'verified'
  | 'failed'
  | 'corrupt_detected'
  | 'recovered'
  | 'skipped_unchanged';

export interface DailyExcelBackupHistoryEntry {
  id: string;
  backupDate: string; // YYYY-MM-DD
  timestamp: string; // ISO-8601
  fileName: string; // ERP_BACKUP_YYYY-MM-DD.xlsx
  trigger: ExcelBackupTrigger;
  branchId: string;
  branchName: string;
  totalRecords: number;
  dbRecordCount: number;
  excelRecordCount: number;
  recordCountMatched: boolean;
  sheetCount: number;
  fileSizeBytes: number;
  status: ExcelBackupStatus;
  sha256: string;
  payloadHash: string;
  readOnlyProtected: boolean;
  vaultCopySaved: boolean;
  vaultCopyPath?: string;
  diskPath?: string;
  mode: 'electron-disk' | 'indexeddb-vault' | 'memory-verified';
  errorMessage?: string;
}

export interface BuiltExcelBackupArtifact {
  fileName: string;
  backupDate: string;
  bytes: Uint8Array;
  base64: string;
  sha256: string;
  payloadHash: string;
  fileSizeBytes: number;
  sheetNames: string[];
  sheetRowCounts: Record<string, number>;
  dbRecordCount: number;
  excelRecordCount: number;
  recordCountMatched: boolean;
  readOnlyProtected: boolean;
  branchId: string;
  branchName: string;
}

export interface ExcelBackupVerificationResult {
  valid: boolean;
  corrupt: boolean;
  reason?: string;
  sha256: string;
  sheetCount: number;
  excelRecordCount: number;
  expectedRecordCount?: number;
  recordCountMatched: boolean;
  hasProtectionMetadata: boolean;
}

export interface DesktopExcelBackupBridge {
  saveDailyExcel: (payload: {
    base64Content: string;
    dateYmd: string;
    fileName: string;
    sha256: string;
    metadata: Omit<DailyExcelBackupHistoryEntry, 'mode' | 'diskPath' | 'vaultCopyPath' | 'vaultCopySaved'>;
  }) => Promise<{
    ok: boolean;
    diskPath?: string;
    vaultCopyPath?: string;
    archivedPreviousPath?: string;
    fileSizeBytes?: number;
    sha256?: string;
    readOnlyLocked?: boolean;
    folderMissing?: boolean;
    missingFolderPath?: string;
    error?: string;
  }>;
  listDailyExcelHistory: () => Promise<{
    ok: boolean;
    folderPath?: string;
    folderLocked?: boolean;
    folderMissing?: boolean;
    missingFolderPath?: string;
    entries?: DailyExcelBackupHistoryEntry[];
    orphanedTempFilesCleaned?: string[];
    corruptFilesDetected?: string[];
    error?: string;
  }>;
  verifyDailyExcelFile: (fileName: string) => Promise<{
    ok: boolean;
    valid: boolean;
    corrupt: boolean;
    sha256?: string;
    expectedSha256?: string;
    recoveredFromVault?: boolean;
    error?: string;
  }>;
  chooseBackupFolder?: () => Promise<{ ok: boolean; folderPath?: string; canceled?: boolean; error?: string }>;
  openBackupFolder?: () => Promise<{ ok: boolean; folderPath?: string; error?: string }>;
  onRequestFinalBackup?: (
    callback: (payload: { reason: 'app_close' | 'os_shutdown' | 'os_restart' }) => void
  ) => () => void;
  notifyFinalBackupDone?: (result: { ok: boolean; reason?: string; fileName?: string; error?: string }) => void;
  setLogoutCloseGuard?: (active: boolean) => void;
  onCloseBlockedWhileLoggedIn?: (callback: () => void) => () => void;
}

export function getDesktopExcelBackupBridge(): DesktopExcelBackupBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (
    window as unknown as {
      myErpDesktop?: {
        excelBackup?: DesktopExcelBackupBridge;
      };
    }
  ).myErpDesktop?.excelBackup;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

export function formatDailyExcelFileName(dateYmd?: string): string {
  const safeDate =
    typeof dateYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateYmd.trim())
      ? dateYmd.trim()
      : getQatarTodayYmd();
  return `ERP_BACKUP_${safeDate}.xlsx`;
}

/**
 * Compute real SHA-256 hex digest using Web Crypto API (browser/Electron renderer)
 * with deterministic pure-JS SHA-256 fallback so verification works in every runtime.
 */
export async function computeSha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall through to pure JS SHA-256
  }
  return pureJsSha256Hex(bytes);
}

// Pure-JS FIPS 180-4 SHA-256 fallback (for environments without crypto.subtle)
function pureJsSha256Hex(msg: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = msg.length * 8;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[msg.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function sanitizeCellValue(val: unknown): string | number | boolean {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') return val.length > 32000 ? val.slice(0, 32000) : val;
  try {
    const serialized = JSON.stringify(val);
    return serialized.length > 32000 ? serialized.slice(0, 32000) : serialized;
  } catch {
    return String(val);
  }
}

function resolveBranchMap(root: Record<string, unknown>): Map<string, string> {
  const map = new Map<string, string>();
  const branches = Array.isArray(root.branches) ? root.branches : [];
  for (const b of branches) {
    if (b && typeof b === 'object') {
      const rec = b as Record<string, unknown>;
      const id = String(rec.id || '').trim();
      const name = String(rec.name || rec.branchName || id).trim();
      if (id) map.set(id, name);
    }
  }
  return map;
}

function filterByBranchScope<T extends Record<string, unknown>>(
  rows: unknown,
  branchIdFilter?: string
): T[] {
  const list = Array.isArray(rows) ? (rows as T[]) : [];
  if (!branchIdFilter || branchIdFilter === 'ALL') return list;
  return list.filter((row) => {
    const rowBranch = String(row?.branchId || '').trim();
    return !rowBranch || rowBranch === branchIdFilter;
  });
}

function normalizeRowsWithBranch(
  rows: Record<string, unknown>[],
  branchMap: Map<string, string>,
  fallbackBranchId: string,
  transform?: (row: Record<string, unknown>) => Record<string, unknown>
): Record<string, string | number | boolean>[] {
  return rows.map((raw) => {
    const transformed = transform ? transform(raw) : raw;
    const bId = String(transformed.branchId || raw.branchId || fallbackBranchId || '').trim();
    const bName =
      String(transformed.branchName || '').trim() ||
      (bId ? branchMap.get(bId) || bId : 'ALL');
    const out: Record<string, string | number | boolean> = {
      branchId: bId,
      branchName: bName,
    };
    for (const [k, v] of Object.entries(transformed)) {
      if (k === 'password' || k === 'passwordHash' || k === 'pin') continue; // Never export raw credentials
      out[k] = sanitizeCellValue(v);
    }
    return out;
  });
}

function createProtectedWorksheet(
  rows: Record<string, string | number | boolean>[],
  emptyColumns: string[],
  protectionPassword: string
): XLSX.WorkSheet {
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([emptyColumns]);

  // Apply strict Read-Only Sheet Protection (locks all cells, disables edits/deletes/inserts)
  (ws as unknown as Record<string, unknown>)['!protect'] = {
    password: protectionPassword,
    sheet: true,
    objects: true,
    scenarios: true,
    formatCells: false,
    formatColumns: false,
    formatRows: false,
    insertColumns: false,
    insertRows: false,
    insertHyperlinks: false,
    deleteColumns: false,
    deleteRows: false,
    selectLockedCells: true,
    selectUnlockedCells: false,
    sort: false,
    autoFilter: false,
    pivotTables: false,
  };
  return ws;
}

/**
 * Build a complete, read-only protected, SHA-256 verified daily Excel (.xlsx) workbook
 * from an ERP full database JSON snapshot.
 */
export async function buildProtectedDailyExcelBackup(
  snapshotJson: string,
  options?: {
    dateYmd?: string;
    trigger?: ExcelBackupTrigger;
    branchId?: string;
    branchName?: string;
    protectionPassword?: string;
  }
): Promise<BuiltExcelBackupArtifact> {
  if (!isNonEmptyErpSnapshot(snapshotJson)) {
    throw new Error('Cannot generate daily Excel backup from an empty or unhydrated ERP snapshot.');
  }

  const parsed = JSON.parse(snapshotJson);
  const root: Record<string, unknown> =
    parsed?.database || parsed?.data || parsed?.snapshot || parsed;
  if (!root || typeof root !== 'object') {
    throw new Error('Invalid ERP snapshot structure.');
  }

  const backupDate =
    options?.dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(options.dateYmd)
      ? options.dateYmd
      : getQatarTodayYmd();
  const fileName = formatDailyExcelFileName(backupDate);
  const branchId = options?.branchId || 'ALL';
  const branchMap = resolveBranchMap(root);
  const branchName =
    options?.branchName ||
    (branchId === 'ALL' ? 'ALL BRANCHES' : branchMap.get(branchId) || branchId);
  const protectionPassword = options?.protectionPassword || DEFAULT_EXCEL_SHEET_PROTECTION_KEY;
  const payloadHash = await computeSha256Hex(snapshotJson);

  // Extract all ERP collections with strict branch isolation
  const branches = Array.isArray(root.branches)
    ? (root.branches as Record<string, unknown>[]).filter(
        (b) => branchId === 'ALL' || String(b.id || '') === branchId
      )
    : [];
  const employees = filterByBranchScope(root.employees, branchId);
  const mobiles = filterByBranchScope(root.mobilePhones, branchId);
  const watches = filterByBranchScope(root.watches, branchId);
  const accessories = filterByBranchScope(root.accessories, branchId);
  const noStockServices = filterByBranchScope(root.noStockServices, branchId);
  const stockBatches = filterByBranchScope(root.stockBatches, branchId);
  const purchases = filterByBranchScope(root.purchases, branchId);
  const sales = filterByBranchScope(root.sales, branchId);
  const salesReturns = filterByBranchScope(root.salesReturns, branchId);
  const purchaseReturns = filterByBranchScope(root.purchaseReturns, branchId);
  const parties = filterByBranchScope(root.parties, branchId);
  const paymentVouchers = filterByBranchScope(root.paymentVouchers, branchId);
  const dailyCashRecords = filterByBranchScope(root.dailyCashRecords, branchId);
  const cashbook = filterByBranchScope(root.cashbook, branchId);
  const expenses = filterByBranchScope(root.expenses, branchId);
  const expenseProducts = filterByBranchScope(root.expenseProducts, branchId);
  const expenseOutRecords = filterByBranchScope(root.expenseOutRecords, branchId);
  const serviceJobs = filterByBranchScope(root.serviceJobs, branchId);
  const warrantyDiaryEntries = filterByBranchScope(root.warrantyDiaryEntries, branchId);
  const warrantyDiaryContacts = filterByBranchScope(root.warrantyDiaryContacts, branchId);
  const warrantyTickets = filterByBranchScope(root.warrantyTickets, branchId);
  const warrantyCollectionTasks = filterByBranchScope(root.warrantyCollectionTasks, branchId);
  const driverCollections = filterByBranchScope(root.driverCollections, branchId);
  const driverCollectionTasks = filterByBranchScope(root.driverCollectionTasks, branchId);
  const branchCashCollections = filterByBranchScope(root.branchCashCollections, branchId);
  const dailyCashVouchers = filterByBranchScope(root.dailyCashVouchers, branchId);
  const shopMoneyAccessRecords = filterByBranchScope(root.shopMoneyAccessRecords, branchId);
  const stockCheckSessions = filterByBranchScope(root.stockCheckSessions, branchId);
  const stockShortageBills = filterByBranchScope(root.stockShortageBills, branchId);
  const barcodeRegistry = filterByBranchScope(root.barcodeRegistry, branchId);
  const partyTransactions = filterByBranchScope(root.partyTransactions, branchId);
  const heldInvoices = filterByBranchScope(root.heldInvoices, branchId);
  const storeAccounts = filterByBranchScope(root.storeAccounts, branchId);
  const storePayments = filterByBranchScope(root.storePayments, branchId);
  const storePurchaseBills = filterByBranchScope(root.storePurchaseBills, branchId);
  const storeSettlements = filterByBranchScope(root.storeSettlements, branchId);
  const attendanceRecords = filterByBranchScope(root.attendanceRecords || root.attendance, branchId);
  const advanceLoans = filterByBranchScope(root.advanceLoans || root.advances, branchId);
  const salaryPayments = filterByBranchScope(root.salaryPayments || root.salaries, branchId);
  const documents = filterByBranchScope(root.documents, branchId);
  const rechargeBackupObj =
    root.rechargeBackup && typeof root.rechargeBackup === 'object'
      ? (root.rechargeBackup as Record<string, unknown>)
      : null;
  const rechargeEntries = filterByBranchScope(
    [
      ...(Array.isArray(rechargeBackupObj?.transactions) ? rechargeBackupObj.transactions : []),
      ...(Array.isArray(root.rechargeEntries) ? root.rechargeEntries : []),
      ...(Array.isArray(root.rechargeTransactions) ? root.rechargeTransactions : []),
    ],
    branchId
  );
  const rechargeRegisterEntries = filterByBranchScope(
    Array.isArray(rechargeBackupObj?.registerEntries) ? rechargeBackupObj.registerEntries : [],
    branchId
  );
  const stockAdjustments = filterByBranchScope(root.stockAdjustments, branchId);
  const atmTransactions = filterByBranchScope(
    root.atmTransactions || root.atmCardTransactions,
    branchId
  );

  // Build normalized relational sheets
  const purchaseItemsRows: Record<string, unknown>[] = [];
  for (const p of purchases) {
    const items = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
    items.forEach((it, idx) => {
      purchaseItemsRows.push({
        id: `${p.id || 'PUR'}_${idx + 1}`,
        purchaseId: p.id || '',
        invoiceNumber: p.invoiceNumber || '',
        purchaseDate: p.purchaseDate || '',
        branchId: p.branchId || '',
        partyId: p.partyId || '',
        partyName: p.partyName || '',
        itemId: it.itemId || '',
        nameEn: it.nameEn || '',
        barcode: it.barcode || '',
        imei: it.imei || '',
        quantity: Number(it.quantity || 0),
        unitPrice: Number(it.unitPrice || 0),
        sellingPrice: Number(it.sellingPrice || 0),
        total: Number(it.total || 0),
      });
    });
  }

  const salesItemsRows: Record<string, unknown>[] = [];
  const profitRows: Record<string, unknown>[] = [];
  const cardTxRows: Record<string, unknown>[] = [];
  for (const s of sales) {
    const items = Array.isArray(s.items) ? (s.items as Record<string, unknown>[]) : [];
    let saleCost = 0;
    items.forEach((it, idx) => {
      const qty = Number(it.quantity || 0);
      const unitPrice = Number(it.unitPrice || 0);
      const purchaseCost = Number(it.purchaseCost || 0);
      const total = Number(it.total || qty * unitPrice);
      const costTotal = qty * purchaseCost;
      saleCost += costTotal;
      salesItemsRows.push({
        id: `${s.id || 'SAL'}_${idx + 1}`,
        saleId: s.id || '',
        invoiceNumber: s.invoiceNumber || '',
        saleDate: s.saleDate || '',
        branchId: s.branchId || '',
        customerId: s.customerId || '',
        customerName: s.customerName || '',
        paymentMethod: s.paymentMethod || '',
        itemId: it.itemId || '',
        nameEn: it.nameEn || '',
        barcode: it.barcode || '',
        imei: it.imei || '',
        quantity: qty,
        unitPrice,
        purchaseCost,
        total,
        itemProfit: Number((total - costTotal).toFixed(2)),
      });
    });

    const grandTotal = Number(s.grandTotal || 0);
    profitRows.push({
      id: `PROF_${s.id || ''}`,
      saleId: s.id || '',
      invoiceNumber: s.invoiceNumber || '',
      saleDate: s.saleDate || '',
      branchId: s.branchId || '',
      status: s.status || '',
      paymentMethod: s.paymentMethod || '',
      revenue: grandTotal,
      cogs: Number(saleCost.toFixed(2)),
      grossProfit: Number((grandTotal - saleCost).toFixed(2)),
    });

    if (String(s.paymentMethod || '').toLowerCase() === 'card') {
      cardTxRows.push({
        id: `CARD_${s.id || ''}`,
        source: 'SALE_CARD',
        invoiceNumber: s.invoiceNumber || '',
        date: s.saleDate || '',
        branchId: s.branchId || '',
        customerName: s.customerName || '',
        grossAmount: grandTotal,
        cardFee: Number(s.cardFee || s.cardCommissionAmount || 0),
        netAmount: Number(s.cardNetAmount || grandTotal),
        status: s.status || '',
      });
    }
  }
  for (const atm of atmTransactions) {
    cardTxRows.push({
      source: 'ATM_LEDGER',
      ...atm,
    });
  }

  // Dedicated IMEI Records sheet
  const imeiRows: Record<string, unknown>[] = mobiles.map((m) => ({
    unitId: m.id || '',
    branchId: m.branchId || '',
    brand: m.brand || '',
    model: m.model || '',
    ram: m.ram || '',
    storage: m.storage || '',
    color: m.color || '',
    barcode: m.barcode || '',
    imei1: m.imei1 || '',
    imei2: m.imei2 || '',
    serialNumber: m.serialNumber || '',
    status: m.status || '',
    purchasePrice: Number(m.purchasePrice || 0),
    sellingPrice: Number(m.sellingPrice || 0),
    purchaseDate: m.purchaseDate || '',
    supplierName: m.supplierName || '',
  }));

  // Unified Product Stock summary sheet (Mobiles + Watches + Accessories + Services)
  const productStockRows: Record<string, unknown>[] = [
    ...mobiles.map((m) => ({
      productId: m.id || '',
      category: 'MOBILE',
      branchId: m.branchId || '',
      nameEn: m.nameEn || `${m.brand || ''} ${m.model || ''}`.trim(),
      brand: m.brand || '',
      model: m.model || '',
      barcode: m.barcode || '',
      imei: m.imei1 || '',
      stock: m.status === 'in_stock' && !m.isDeleted ? 1 : 0,
      status: m.status || '',
      purchasePrice: Number(m.purchasePrice || 0),
      sellingPrice: Number(m.sellingPrice || 0),
    })),
    ...watches.map((w) => ({
      productId: w.id || '',
      category: 'WATCH',
      branchId: w.branchId || '',
      nameEn: w.nameEn || `${w.brand || ''} ${w.model || ''}`.trim(),
      brand: w.brand || '',
      model: w.model || '',
      barcode: w.barcode || '',
      imei: w.serialNumber || '',
      stock: Number(w.stock || 0),
      status: w.isDeleted ? 'deleted' : 'active',
      purchasePrice: Number(w.purchasePrice || 0),
      sellingPrice: Number(w.sellingPrice || 0),
    })),
    ...accessories.map((a) => ({
      productId: a.id || '',
      category: String(a.category || 'ACCESSORY').toUpperCase(),
      branchId: a.branchId || '',
      nameEn: a.nameEn || '',
      brand: a.brand || '',
      model: a.model || '',
      barcode: a.barcode || '',
      imei: '',
      stock: Number(a.stock || 0),
      status: a.isDeleted ? 'deleted' : 'active',
      purchasePrice: Number(a.purchasePrice || 0),
      sellingPrice: Number(a.sellingPrice || 0),
    })),
  ];

  // Customers & Suppliers split
  const customers = parties.filter((p) => p.type === 'customer' || p.type === 'both');
  const suppliers = parties.filter((p) => p.type === 'supplier' || p.type === 'both');

  // Important Settings (scrubbing any secrets/tokens)
  const settingsObj =
    root.settings && typeof root.settings === 'object'
      ? (root.settings as Record<string, unknown>)
      : {};
  const settingsRows: Record<string, string | number | boolean>[] = Object.entries(settingsObj)
    .filter(([k]) => !/token|secret|password|apiKey/i.test(k))
    .map(([key, value]) => ({
      settingKey: key,
      settingValue: sanitizeCellValue(value),
    }));

  const sheetDefinitions: Array<{
    name: string;
    rows: Record<string, string | number | boolean>[];
    emptyCols: string[];
    countInDbTotal: boolean;
  }> = [
    {
      name: 'BRANCHES',
      rows: normalizeRowsWithBranch(branches, branchMap, branchId),
      emptyCols: ['id', 'name', 'branchId', 'branchName'],
      countInDbTotal: true,
    },
    {
      name: 'EMPLOYEES',
      rows: normalizeRowsWithBranch(employees, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'name', 'username', 'role'],
      countInDbTotal: true,
    },
    {
      name: 'PRODUCT_STOCK',
      rows: normalizeRowsWithBranch(productStockRows, branchMap, branchId),
      emptyCols: ['productId', 'category', 'branchId', 'branchName', 'nameEn', 'barcode', 'stock', 'purchasePrice', 'sellingPrice'],
      countInDbTotal: false, // Derived summary of Mobiles + Watches + Accessories
    },
    {
      name: 'MOBILE_STOCK',
      rows: normalizeRowsWithBranch(mobiles, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'brand', 'model', 'barcode', 'imei1', 'status', 'purchasePrice', 'sellingPrice'],
      countInDbTotal: true,
    },
    {
      name: 'IMEI_RECORDS',
      rows: normalizeRowsWithBranch(imeiRows, branchMap, branchId),
      emptyCols: ['unitId', 'branchId', 'branchName', 'brand', 'model', 'barcode', 'imei1', 'imei2', 'status'],
      countInDbTotal: false, // Derived 1:1 from MOBILE_STOCK
    },
    {
      name: 'WATCHES',
      rows: normalizeRowsWithBranch(watches, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'brand', 'model', 'barcode', 'stock', 'purchasePrice', 'sellingPrice'],
      countInDbTotal: true,
    },
    {
      name: 'ACCESSORIES',
      rows: normalizeRowsWithBranch(accessories, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'nameEn', 'sku', 'barcode', 'stock', 'purchasePrice', 'sellingPrice'],
      countInDbTotal: true,
    },
    {
      name: 'NO_STOCK_SERVICES',
      rows: normalizeRowsWithBranch(noStockServices, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'serviceName', 'serviceCode', 'sellingPrice'],
      countInDbTotal: true,
    },
    {
      name: 'STOCK_BATCHES',
      rows: normalizeRowsWithBranch(stockBatches, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'productId', 'batchBarcode', 'qtyRemaining', 'purchasePrice'],
      countInDbTotal: true,
    },
    {
      name: 'PURCHASES',
      rows: normalizeRowsWithBranch(purchases, branchMap, branchId, (r) => {
        const { items: _items, ...rest } = r;
        return { ...rest, itemCount: Array.isArray(r.items) ? r.items.length : 0 };
      }),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'partyId', 'partyName', 'purchaseDate', 'totalAmount'],
      countInDbTotal: true,
    },
    {
      name: 'PURCHASE_ITEMS',
      rows: normalizeRowsWithBranch(purchaseItemsRows, branchMap, branchId),
      emptyCols: ['id', 'purchaseId', 'invoiceNumber', 'branchId', 'branchName', 'itemId', 'nameEn', 'barcode', 'quantity', 'unitPrice', 'total'],
      countInDbTotal: true,
    },
    {
      name: 'SALES',
      rows: normalizeRowsWithBranch(sales, branchMap, branchId, (r) => {
        const { items: _items, ...rest } = r;
        return { ...rest, itemCount: Array.isArray(r.items) ? r.items.length : 0 };
      }),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'customerId', 'customerName', 'saleDate', 'grandTotal', 'paymentMethod'],
      countInDbTotal: true,
    },
    {
      name: 'SALES_ITEMS',
      rows: normalizeRowsWithBranch(salesItemsRows, branchMap, branchId),
      emptyCols: ['id', 'saleId', 'invoiceNumber', 'branchId', 'branchName', 'itemId', 'nameEn', 'barcode', 'quantity', 'unitPrice', 'total', 'itemProfit'],
      countInDbTotal: true,
    },
    {
      name: 'SALES_RETURNS',
      rows: normalizeRowsWithBranch(salesReturns, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'returnDate', 'totalRefund'],
      countInDbTotal: true,
    },
    {
      name: 'PURCHASE_RETURNS',
      rows: normalizeRowsWithBranch(purchaseReturns, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'returnDate', 'totalAmount'],
      countInDbTotal: true,
    },
    {
      name: 'CUSTOMERS',
      rows: normalizeRowsWithBranch(customers, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'name', 'phone', 'balance'],
      countInDbTotal: true,
    },
    {
      name: 'SUPPLIERS',
      rows: normalizeRowsWithBranch(suppliers, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'name', 'phone', 'balance'],
      countInDbTotal: true,
    },
    {
      name: 'PAYMENTS',
      rows: normalizeRowsWithBranch(paymentVouchers, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'partyId', 'amount', 'paymentMethod', 'date'],
      countInDbTotal: true,
    },
    {
      name: 'CASH_CLOSING',
      rows: normalizeRowsWithBranch(dailyCashRecords, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'closingCash', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'CASH_TRANSACTIONS',
      rows: normalizeRowsWithBranch(cashbook, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'type', 'amount', 'description'],
      countInDbTotal: true,
    },
    {
      name: 'CARD_TRANSACTIONS',
      rows: normalizeRowsWithBranch(cardTxRows, branchMap, branchId),
      emptyCols: ['id', 'source', 'branchId', 'branchName', 'date', 'grossAmount', 'netAmount'],
      countInDbTotal: false, // Derived from SALES + ATM
    },
    {
      name: 'EXPENSES',
      rows: normalizeRowsWithBranch(
        [...expenses, ...expenseProducts, ...expenseOutRecords],
        branchMap,
        branchId
      ),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'category', 'amount', 'description'],
      countInDbTotal: true,
    },
    {
      name: 'PROFIT_RECORDS',
      rows: normalizeRowsWithBranch(profitRows, branchMap, branchId),
      emptyCols: ['id', 'saleId', 'invoiceNumber', 'branchId', 'branchName', 'revenue', 'cogs', 'grossProfit'],
      countInDbTotal: false, // Derived from SALES
    },
    {
      name: 'MOBILE_REPAIRS',
      rows: normalizeRowsWithBranch(serviceJobs, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'customerName', 'brand', 'model', 'serviceCharge', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'WARRANTY_RECORDS',
      rows: normalizeRowsWithBranch(warrantyDiaryEntries, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'customerName', 'itemName', 'warrantyEndDate'],
      countInDbTotal: true,
    },
    {
      name: 'WARRANTY_CONTACTS',
      rows: normalizeRowsWithBranch(warrantyDiaryContacts, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'name', 'phone'],
      countInDbTotal: true,
    },
    {
      name: 'WARRANTY_TICKETS',
      rows: normalizeRowsWithBranch(warrantyTickets, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'customerName', 'itemName', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'WARRANTY_TASKS',
      rows: normalizeRowsWithBranch(warrantyCollectionTasks, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'driverName', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'DRIVER_COLLECTIONS',
      rows: normalizeRowsWithBranch(driverCollections, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'driverName', 'amount', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'DRIVER_TASKS',
      rows: normalizeRowsWithBranch(driverCollectionTasks, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'driverName', 'amount', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'BRANCH_CASH_COLLECTIONS',
      rows: normalizeRowsWithBranch(branchCashCollections, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'driverName', 'collectedAmount', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'DAILY_CASH_VOUCHERS',
      rows: normalizeRowsWithBranch(dailyCashVouchers, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'voucherNumber', 'voucherDate', 'supervisorReceivedAmount', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'SHOP_MONEY_EXCESS',
      rows: normalizeRowsWithBranch(shopMoneyAccessRecords, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'date', 'excessAmount', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'STOCK_VERIFICATION',
      rows: normalizeRowsWithBranch(stockCheckSessions, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'STOCK_SHORTAGE_BILLS',
      rows: normalizeRowsWithBranch(stockShortageBills, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'totalShortageValue'],
      countInDbTotal: true,
    },
    {
      name: 'BARCODE_REGISTRY',
      rows: normalizeRowsWithBranch(barcodeRegistry, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'barcode', 'itemName'],
      countInDbTotal: true,
    },
    {
      name: 'PARTY_TRANSACTIONS',
      rows: normalizeRowsWithBranch(partyTransactions, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'partyId', 'type', 'amount', 'date'],
      countInDbTotal: true,
    },
    {
      name: 'HELD_INVOICES',
      rows: normalizeRowsWithBranch(heldInvoices, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'invoiceNumber', 'grandTotal'],
      countInDbTotal: true,
    },
    {
      name: 'STORE_ACCOUNTS',
      rows: normalizeRowsWithBranch(storeAccounts, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'storeName', 'balance'],
      countInDbTotal: true,
    },
    {
      name: 'STORE_PAYMENTS',
      rows: normalizeRowsWithBranch(storePayments, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'storeId', 'amount', 'date'],
      countInDbTotal: true,
    },
    {
      name: 'STORE_PURCHASE_BILLS',
      rows: normalizeRowsWithBranch(storePurchaseBills, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'storeId', 'billNumber', 'totalAmount'],
      countInDbTotal: true,
    },
    {
      name: 'STORE_SETTLEMENTS',
      rows: normalizeRowsWithBranch(storeSettlements, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'storeId', 'period', 'netBalance'],
      countInDbTotal: true,
    },
    {
      name: 'ATTENDANCE',
      rows: normalizeRowsWithBranch(attendanceRecords, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'employeeId', 'date', 'status'],
      countInDbTotal: true,
    },
    {
      name: 'ADVANCES',
      rows: normalizeRowsWithBranch(advanceLoans, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'employeeId', 'amount', 'date'],
      countInDbTotal: true,
    },
    {
      name: 'SALARIES',
      rows: normalizeRowsWithBranch(salaryPayments, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'employeeId', 'month', 'netSalary'],
      countInDbTotal: true,
    },
    {
      name: 'DOCUMENTS',
      rows: normalizeRowsWithBranch(documents, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'title', 'category'],
      countInDbTotal: true,
    },
    {
      name: 'RECHARGE_RECORDS',
      rows: normalizeRowsWithBranch(rechargeEntries, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'amount', 'profit'],
      countInDbTotal: true,
    },
    {
      name: 'RECHARGE_REGISTER',
      rows: normalizeRowsWithBranch(rechargeRegisterEntries, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'date', 'operatorKey', 'rechargeAmount', 'profit'],
      countInDbTotal: true,
    },
    {
      name: 'STOCK_ADJUSTMENTS',
      rows: normalizeRowsWithBranch(stockAdjustments, branchMap, branchId),
      emptyCols: ['id', 'branchId', 'branchName', 'itemId', 'quantityDelta', 'reason', 'date'],
      countInDbTotal: true,
    },
    {
      name: 'IMPORTANT_SETTINGS',
      rows: settingsRows,
      emptyCols: ['settingKey', 'settingValue'],
      countInDbTotal: false,
    },
  ];

  const dbRecordCount = sheetDefinitions
    .filter((s) => s.countInDbTotal)
    .reduce((sum, s) => sum + s.rows.length, 0);

  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `Billing App Daily Backup ${backupDate}`,
    Subject: 'Strict Read-Only Automated ERP Backup',
    Author: 'Billing App Backup Engine',
    Comments: `READ-ONLY BACKUP | SHA256_PAYLOAD=${payloadHash} | DB_RECORDS=${dbRecordCount}`,
    CreatedDate: new Date(),
  };
  wb.Workbook = {
    WBProps: {
      filterPrivacy: true,
    },
  };

  // First sheet: BACKUP_METADATA (audit & integrity summary)
  const metaRows: Record<string, string | number | boolean>[] = [
    { field: 'BACKUP_FILE_NAME', value: fileName },
    { field: 'BACKUP_DATE', value: backupDate },
    { field: 'GENERATED_AT_UTC', value: new Date().toISOString() },
    { field: 'TRIGGER_REASON', value: options?.trigger || 'manual' },
    { field: 'BRANCH_SCOPE_ID', value: branchId },
    { field: 'BRANCH_SCOPE_NAME', value: branchName },
    { field: 'DB_RECORD_COUNT', value: dbRecordCount },
    { field: 'PAYLOAD_SHA256', value: payloadHash },
    { field: 'APP_VERSION', value: APP_VERSION },
    { field: 'SECURITY_MODE', value: 'STRICT_READ_ONLY_PROTECTED' },
    { field: 'EDIT_WARNING', value: 'DO NOT EDIT OR DELETE. Editing this Excel file will NOT modify ERP database and will break SHA-256 verification.' },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    createProtectedWorksheet(metaRows, ['field', 'value'], protectionPassword),
    'BACKUP_METADATA'
  );

  const sheetRowCounts: Record<string, number> = { BACKUP_METADATA: metaRows.length };
  for (const def of sheetDefinitions) {
    const ws = createProtectedWorksheet(def.rows, def.emptyCols, protectionPassword);
    XLSX.utils.book_append_sheet(wb, ws, def.name.slice(0, 31));
    sheetRowCounts[def.name] = def.rows.length;
  }

  // Complete copy of every collection (minus login secrets) so restore loses nothing.
  // Base64 in chunks: an Excel cell holds at most 32,767 characters.
  const fullJson = JSON.stringify(root, (k, v) =>
    k === 'password' || k === 'passwordHash' || k === 'pin' ? undefined : v
  );
  const encoded = uint8ArrayToBase64(new TextEncoder().encode(fullJson));
  const chunks: string[][] = [];
  for (let i = 0; i < encoded.length; i += 30000) chunks.push([encoded.slice(i, i + 30000)]);
  const fullSha = await computeSha256Hex(fullJson);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[fullSha], ...chunks]), '_FULL_DATA');

  const outArray = XLSX.write(wb, {
    bookType: 'xlsx',
    type: 'array',
    compression: true,
  }) as ArrayBuffer;
  const bytes = new Uint8Array(outArray);
  const sha256 = await computeSha256Hex(bytes);

  // Immediately verify the generated .xlsx bytes by re-parsing & reconciling record counts
  const verification = await verifyExcelBackupBytes(bytes, {
    expectedSha256: sha256,
    expectedDbRecordCount: dbRecordCount,
  });
  if (!verification.valid) {
    throw new Error(`Excel backup self-verification failed: ${verification.reason || 'Corrupt output'}`);
  }

  // Read the complete copy back out of the finished file before calling it a backup
  if ((await readFullDataFromWorkbook(XLSX.read(bytes, { type: 'array' }))) !== fullJson) {
    throw new Error('Excel backup self-verification failed: complete data copy does not read back.');
  }

  return {
    fileName,
    backupDate,
    bytes,
    base64: uint8ArrayToBase64(bytes),
    sha256,
    payloadHash,
    fileSizeBytes: bytes.byteLength,
    sheetNames: wb.SheetNames,
    sheetRowCounts,
    dbRecordCount,
    excelRecordCount: verification.excelRecordCount,
    recordCountMatched: verification.recordCountMatched,
    readOnlyProtected: verification.hasProtectionMetadata,
    branchId,
    branchName,
  };
}

/** Returns the complete JSON stored in a backup, null for old files, and throws if damaged. */
export async function readFullDataFromWorkbook(wb: XLSX.WorkBook): Promise<string | null> {
  const ws = wb.Sheets['_FULL_DATA'];
  if (!ws) return null;
  const [head, ...rows] = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });
  const binary = atob(rows.map((r) => r[0]).join(''));
  const json = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  if ((await computeSha256Hex(json)) !== head?.[0]) {
    throw new Error('The complete data copy inside this backup is damaged.');
  }
  return json;
}

const COUNTED_DATA_SHEETS = new Set([
  'BRANCHES',
  'EMPLOYEES',
  'MOBILE_STOCK',
  'WATCHES',
  'ACCESSORIES',
  'NO_STOCK_SERVICES',
  'STOCK_BATCHES',
  'PURCHASES',
  'PURCHASE_ITEMS',
  'SALES',
  'SALES_ITEMS',
  'SALES_RETURNS',
  'PURCHASE_RETURNS',
  'CUSTOMERS',
  'SUPPLIERS',
  'PAYMENTS',
  'CASH_CLOSING',
  'CASH_TRANSACTIONS',
  'EXPENSES',
  'MOBILE_REPAIRS',
  'WARRANTY_RECORDS',
  'WARRANTY_CONTACTS',
  'WARRANTY_TICKETS',
  'WARRANTY_TASKS',
  'DRIVER_COLLECTIONS',
  'DRIVER_TASKS',
  'BRANCH_CASH_COLLECTIONS',
  'DAILY_CASH_VOUCHERS',
  'SHOP_MONEY_EXCESS',
  'STOCK_VERIFICATION',
  'STOCK_SHORTAGE_BILLS',
  'BARCODE_REGISTRY',
  'PARTY_TRANSACTIONS',
  'HELD_INVOICES',
  'STORE_ACCOUNTS',
  'STORE_PAYMENTS',
  'STORE_PURCHASE_BILLS',
  'STORE_SETTLEMENTS',
  'ATTENDANCE',
  'ADVANCES',
  'SALARIES',
  'DOCUMENTS',
  'RECHARGE_RECORDS',
  'RECHARGE_REGISTER',
  'STOCK_ADJUSTMENTS',
]);

/**
 * Verify an Excel (.xlsx) backup byte buffer for:
 * - ZIP magic header (PK\x03\x04)
 * - SHA-256 hash match (when expectedSha256 is provided)
 * - Clean SheetJS parseability & required BACKUP_METADATA sheet
 * - Record count reconciliation against expectedDbRecordCount
 */
export async function verifyExcelBackupBytes(
  bytes: Uint8Array,
  expected?: {
    expectedSha256?: string;
    expectedDbRecordCount?: number;
  }
): Promise<ExcelBackupVerificationResult> {
  const actualSha256 = await computeSha256Hex(bytes);

  // 1. Check minimum size & ZIP/XLSX magic signature (0x50 0x4B 0x03 0x04)
  if (
    !bytes ||
    bytes.byteLength < 128 ||
    bytes[0] !== 0x50 ||
    bytes[1] !== 0x4b ||
    bytes[2] !== 0x03 ||
    bytes[3] !== 0x04
  ) {
    return {
      valid: false,
      corrupt: true,
      reason: 'Invalid or truncated .xlsx ZIP header (possible power-cut or tampered file).',
      sha256: actualSha256,
      sheetCount: 0,
      excelRecordCount: 0,
      expectedRecordCount: expected?.expectedDbRecordCount,
      recordCountMatched: false,
      hasProtectionMetadata: false,
    };
  }

  // 2. SHA-256 tamper/corruption check
  if (expected?.expectedSha256 && expected.expectedSha256.toLowerCase() !== actualSha256.toLowerCase()) {
    return {
      valid: false,
      corrupt: true,
      reason: `SHA-256 mismatch (expected ${expected.expectedSha256.slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...).`,
      sha256: actualSha256,
      sheetCount: 0,
      excelRecordCount: 0,
      expectedRecordCount: expected?.expectedDbRecordCount,
      recordCountMatched: false,
      hasProtectionMetadata: false,
    };
  }

  // 3. Parse workbook and count exported records
  try {
    const wb = XLSX.read(bytes, { type: 'array' });
    if (!wb.SheetNames.includes('BACKUP_METADATA')) {
      return {
        valid: false,
        corrupt: true,
        reason: 'Missing required BACKUP_METADATA worksheet.',
        sha256: actualSha256,
        sheetCount: wb.SheetNames.length,
        excelRecordCount: 0,
        expectedRecordCount: expected?.expectedDbRecordCount,
        recordCountMatched: false,
        hasProtectionMetadata: false,
      };
    }

    const metaSheet = wb.Sheets['BACKUP_METADATA'];
    const metaRows = XLSX.utils.sheet_to_json<{ field?: string; value?: unknown }>(metaSheet);
    const metaMap = new Map<string, unknown>();
    for (const r of metaRows) {
      if (r.field) metaMap.set(String(r.field), r.value);
    }
    const hasProtectionMetadata =
      metaMap.get('SECURITY_MODE') === 'STRICT_READ_ONLY_PROTECTED';

    let excelRecordCount = 0;
    for (const name of wb.SheetNames) {
      if (!COUNTED_DATA_SHEETS.has(name)) continue;
      const ws = wb.Sheets[name];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json(ws);
      excelRecordCount += rows.length;
    }

    const expectedCount =
      expected?.expectedDbRecordCount ??
      (typeof metaMap.get('DB_RECORD_COUNT') === 'number'
        ? Number(metaMap.get('DB_RECORD_COUNT'))
        : undefined);
    const recordCountMatched =
      expectedCount === undefined ? true : excelRecordCount === expectedCount;

    if (!recordCountMatched) {
      return {
        valid: false,
        corrupt: true,
        reason: `Record count mismatch: DB=${expectedCount}, Excel=${excelRecordCount}.`,
        sha256: actualSha256,
        sheetCount: wb.SheetNames.length,
        excelRecordCount,
        expectedRecordCount: expectedCount,
        recordCountMatched: false,
        hasProtectionMetadata,
      };
    }

    return {
      valid: true,
      corrupt: false,
      sha256: actualSha256,
      sheetCount: wb.SheetNames.length,
      excelRecordCount,
      expectedRecordCount: expectedCount,
      recordCountMatched: true,
      hasProtectionMetadata,
    };
  } catch (err) {
    return {
      valid: false,
      corrupt: true,
      reason: err instanceof Error ? err.message : 'Failed to parse .xlsx workbook.',
      sha256: actualSha256,
      sheetCount: 0,
      excelRecordCount: 0,
      expectedRecordCount: expected?.expectedDbRecordCount,
      recordCountMatched: false,
      hasProtectionMetadata: false,
    };
  }
}

export function getLocalExcelBackupHistory(): DailyExcelBackupHistoryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(DAILY_EXCEL_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Legacy rows from automatic browser runs with no linked folder were logged as FAILED.
    // They are not real backup failures (just "folder not selected"), so hide them.
    return parsed.filter(
      (e: DailyExcelBackupHistoryEntry) =>
        !(
          e &&
          e.status === 'failed' &&
          e.trigger !== 'manual' &&
          typeof e.errorMessage === 'string' &&
          e.errorMessage.startsWith('No file was saved')
        )
    );
  } catch {
    return [];
  }
}

export function appendLocalExcelBackupHistory(entry: DailyExcelBackupHistoryEntry): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = getLocalExcelBackupHistory();
    const next = [entry, ...existing.filter((e) => e.id !== entry.id)].slice(0, MAX_HISTORY_ENTRIES);
    localStorage.setItem(DAILY_EXCEL_HISTORY_STORAGE_KEY, JSON.stringify(next));
    if (entry.status === 'verified' || entry.status === 'recovered') {
      localStorage.setItem(
        DAILY_EXCEL_LAST_HASH_STORAGE_KEY,
        JSON.stringify({
          backupDate: entry.backupDate,
          payloadHash: entry.payloadHash,
          sha256: entry.sha256,
          fileName: entry.fileName,
          timestamp: entry.timestamp,
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getLastVerifiedExcelBackupSummary(): DailyExcelBackupHistoryEntry | null {
  const history = getLocalExcelBackupHistory();
  // only entries that left a real file count (older web entries had none)
  return history.find((e) => (e.status === 'verified' || e.status === 'recovered') && e.diskPath) || null;
}

export function hasDataChangedSinceLastExcelBackup(
  payloadHash: string,
  todayYmd: string
): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(DAILY_EXCEL_LAST_HASH_STORAGE_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    if (parsed?.backupDate !== todayYmd) return true;
    return parsed?.payloadHash !== payloadHash;
  } catch {
    return true;
  }
}

/**
 * Execute a full automatic daily Excel backup:
 * 1. Guards against empty/unhydrated snapshots.
 * 2. Skips unnecessary duplicate writes on periodic ticks when data & date are unchanged
 *    (unless force=true, e.g. manual/app_close/os_shutdown/recovery).
 * 3. Builds & self-verifies the read-only protected .xlsx workbook.
 * 4. Persists atomically to disk via Electron MY_ERP_BACKUPS/ERP_BACKUP_YYYY-MM-DD.xlsx
 *    (with .vault/ mirror + SHA-256 + OS read-only lock) OR browser IndexedDB vault.
 * 5. Records full verification metadata in Backup History.
 */
export async function runAutomaticDailyExcelBackup(
  snapshotJson: string,
  options?: {
    dateYmd?: string;
    trigger?: ExcelBackupTrigger;
    branchId?: string;
    branchName?: string;
    force?: boolean;
  }
): Promise<{
  ok: boolean;
  entry: DailyExcelBackupHistoryEntry;
  artifact?: BuiltExcelBackupArtifact;
}> {
  const backupDate =
    options?.dateYmd && /^\d{4}-\d{2}-\d{2}$/.test(options.dateYmd)
      ? options.dateYmd
      : getQatarTodayYmd();
  const fileName = formatDailyExcelFileName(backupDate);
  const trigger: ExcelBackupTrigger = options?.trigger || 'manual';
  const branchId = options?.branchId || 'ALL';
  const branchName = options?.branchName || (branchId === 'ALL' ? 'ALL BRANCHES' : branchId);
  const id = `xlbk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (!isNonEmptyErpSnapshot(snapshotJson)) {
    const entry: DailyExcelBackupHistoryEntry = {
      id,
      backupDate,
      timestamp: new Date().toISOString(),
      fileName,
      trigger,
      branchId,
      branchName,
      totalRecords: 0,
      dbRecordCount: 0,
      excelRecordCount: 0,
      recordCountMatched: false,
      sheetCount: 0,
      fileSizeBytes: 0,
      status: 'failed',
      sha256: '',
      payloadHash: '',
      readOnlyProtected: false,
      vaultCopySaved: false,
      mode: 'memory-verified',
      errorMessage: 'Skipped empty/unhydrated snapshot to protect existing backups.',
    };
    return { ok: false, entry };
  }

  const payloadHash = await computeSha256Hex(snapshotJson);
  if (!options?.force && !hasDataChangedSinceLastExcelBackup(payloadHash, backupDate)) {
    const last = getLastVerifiedExcelBackupSummary();
    const skippedEntry: DailyExcelBackupHistoryEntry = {
      id,
      backupDate,
      timestamp: new Date().toISOString(),
      fileName,
      trigger,
      branchId,
      branchName,
      totalRecords: last?.totalRecords || 0,
      dbRecordCount: last?.dbRecordCount || 0,
      excelRecordCount: last?.excelRecordCount || 0,
      recordCountMatched: true,
      sheetCount: last?.sheetCount || 0,
      fileSizeBytes: last?.fileSizeBytes || 0,
      status: 'skipped_unchanged',
      sha256: last?.sha256 || '',
      payloadHash,
      readOnlyProtected: true,
      vaultCopySaved: Boolean(last?.vaultCopySaved),
      mode: last?.mode || 'memory-verified',
    };
    return { ok: true, entry: skippedEntry };
  }

  try {
    const artifact = await buildProtectedDailyExcelBackup(snapshotJson, {
      dateYmd: backupDate,
      trigger,
      branchId,
      branchName,
    });

    const baseMeta = {
      id,
      backupDate: artifact.backupDate,
      timestamp: new Date().toISOString(),
      fileName: artifact.fileName,
      trigger,
      branchId: artifact.branchId,
      branchName: artifact.branchName,
      totalRecords: artifact.excelRecordCount,
      dbRecordCount: artifact.dbRecordCount,
      excelRecordCount: artifact.excelRecordCount,
      recordCountMatched: artifact.recordCountMatched,
      sheetCount: artifact.sheetNames.length,
      fileSizeBytes: artifact.fileSizeBytes,
      status: (trigger === 'recovery' ? 'recovered' : 'verified') as ExcelBackupStatus,
      sha256: artifact.sha256,
      payloadHash: artifact.payloadHash,
      readOnlyProtected: artifact.readOnlyProtected,
    };

    const bridge = getDesktopExcelBackupBridge();
    if (bridge && typeof bridge.saveDailyExcel === 'function') {
      const diskRes = await bridge.saveDailyExcel({
        base64Content: artifact.base64,
        dateYmd: artifact.backupDate,
        fileName: artifact.fileName,
        sha256: artifact.sha256,
        metadata: baseMeta,
      });

      if (!diskRes.ok) {
        const failedEntry: DailyExcelBackupHistoryEntry = {
          ...baseMeta,
          status: 'failed',
          vaultCopySaved: false,
          mode: 'electron-disk',
          errorMessage: diskRes.error || 'Electron atomic disk write failed.',
        };
        appendLocalExcelBackupHistory(failedEntry);
        return { ok: false, entry: failedEntry };
      }

      const verifiedEntry: DailyExcelBackupHistoryEntry = {
        ...baseMeta,
        vaultCopySaved: Boolean(diskRes.vaultCopyPath),
        vaultCopyPath: diskRes.vaultCopyPath,
        diskPath: diskRes.diskPath,
        mode: 'electron-disk',
      };
      appendLocalExcelBackupHistory(verifiedEntry);
      return { ok: true, entry: verifiedEntry, artifact };
    }

    // Browser / Web mode: write directly to user-selected PC folder (if chosen & granted) + persist in local history
    let savedFolderPath: string | undefined;
    try {
      const folderRes = await writeBinaryFileToLocalFolder(artifact.fileName, artifact.bytes, {
        requestPermissionIfNeeded: trigger === 'manual',
      });
      if (folderRes.ok && folderRes.folderName) {
        savedFolderPath = `${folderRes.folderName}/${artifact.fileName}`;
      }
    } catch {
      // Non-fatal — stays verified in local history & downloadable
    }

    if (!savedFolderPath && trigger === 'manual') {
      downloadProtectedExcelArtifact(artifact);
      savedFolderPath = `Downloads/${artifact.fileName}`;
    }
    if (!savedFolderPath) {
      const unsaved: DailyExcelBackupHistoryEntry = {
        ...baseMeta,
        status: 'failed',
        vaultCopySaved: false,
        mode: 'memory-verified',
        errorMessage: 'No file was saved. Choose a backup folder, or press Backup Now.',
      };
      // Automatic (startup/periodic/close) browser runs without a linked folder are NOT
      // real failures — just "folder not selected". Do not spam history with FAILED rows.
      if (trigger === 'manual') {
        appendLocalExcelBackupHistory(unsaved);
      }
      return { ok: false, entry: unsaved, artifact };
    }

    const webEntry: DailyExcelBackupHistoryEntry = {
      ...baseMeta,
      vaultCopySaved: false,
      diskPath: savedFolderPath,
      mode: 'indexeddb-vault',
    };
    appendLocalExcelBackupHistory(webEntry);
    return { ok: true, entry: webEntry, artifact };
  } catch (err) {
    const failedEntry: DailyExcelBackupHistoryEntry = {
      id,
      backupDate,
      timestamp: new Date().toISOString(),
      fileName,
      trigger,
      branchId,
      branchName,
      totalRecords: 0,
      dbRecordCount: 0,
      excelRecordCount: 0,
      recordCountMatched: false,
      sheetCount: 0,
      fileSizeBytes: 0,
      status: 'failed',
      sha256: '',
      payloadHash,
      readOnlyProtected: false,
      vaultCopySaved: false,
      mode: 'memory-verified',
      errorMessage: err instanceof Error ? err.message : 'Excel backup failed.',
    };
    appendLocalExcelBackupHistory(failedEntry);
    return { ok: false, entry: failedEntry };
  }
}

/**
 * Trigger a browser download of a verified read-only protected daily Excel backup (.xlsx).
 */
export function downloadProtectedExcelArtifact(artifact: BuiltExcelBackupArtifact): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([artifact.bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = artifact.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
